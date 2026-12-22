<?php
declare(strict_types=1);

/**
 * Gemeinsame Hilfsfunktionen für public/quelldatei.php und public/download.php.
 * Kein Datenbankzugriff erforderlich.
 */

const LAWDB_EXPORT_KEYS = [
    'corpus' => [
        'label' => 'Analysekorpus für Themen und Formulierungen',
        'filename' => 'corpus.parquet.gz',
        'download_name' => 'lawdb-discovery-corpus.parquet.gz',
        'description' => 'Der monatliche Korpus enthält Metadaten und den Textauszug für die Themenanalyse (text). '
            . 'Ab Version 2 enthält er auch den Volltext (full_text) und die für die Formulierungsanalyse verwendeten Entscheidungsgründe (reasons_text). '
            . 'Je Gericht enthält genau eine Zeile in der Spalte phrase_catalog ein JSON-Objekt mit der Versionsnummer, den Katalogen für Entscheidungsgründe (reasons) und Volltexte (all) sowie den Auswahlgründen.',
    ],
    'full' => [
        'label' => 'Volltexte (komplette Urteilstexte)',
        'filename' => 'full.parquet.gz',
        'download_name' => 'lawdb-discovery-full.parquet.gz',
        'description' => 'Ungekürzte deutsche Urteilsvolltexte inklusive Metadaten aus der Textstellen-Pipeline.',
    ],
];

const LAWDB_LINK_TTL = 86400; // 24 Stunden Gültigkeit für den E-Mail-Link

/**
 * Parst eine einfache .env-Datei ohne Shell-Ausführung.
 * @return array<string, string>
 */
function lawdb_parse_env(string $path): array
{
    $values = [];
    if (!@is_readable($path)) {
        return $values;
    }
    $lines = @file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if ($lines === false) {
        return $values;
    }
    foreach ($lines as $line) {
        $trimmed = trim($line);
        if ($trimmed === '' || str_starts_with($trimmed, '#')) {
            continue;
        }
        $pos = strpos($trimmed, '=');
        if ($pos === false) {
            continue;
        }
        $key = trim(substr($trimmed, 0, $pos));
        $val = trim(substr($trimmed, $pos + 1));
        if ($key === '') {
            continue;
        }
        $len = strlen($val);
        if ($len >= 2 && (($val[0] === '"' && $val[$len - 1] === '"') || ($val[0] === "'" && $val[$len - 1] === "'"))) {
            $val = substr($val, 1, -1);
        }
        $values[$key] = $val;
    }
    return $values;
}

/**
 * Lädt Mail- und Export-Konfiguration aus .env.mail (im Repo-Hauptverzeichnis)
 * oder fallback-weise aus DISCOVERY_HOME/.env.
 * @return array<string, string>
 */
function lawdb_config(): array
{
    static $config = null;
    if ($config !== null) {
        return $config;
    }
    $repoRoot = dirname(__DIR__);
    $candidates = [
        $repoRoot . '/.env.mail',
    ];
    $discoveryHome = getenv('DISCOVERY_HOME');
    if (is_string($discoveryHome) && $discoveryHome !== '') {
        $candidates[] = rtrim($discoveryHome, '/') . '/.env';
    }
    $home = getenv('HOME');
    if (is_string($home) && $home !== '') {
        $candidates[] = rtrim($home, '/') . '/www/.discovery/.env';
    }
    $merged = [];
    foreach (array_reverse($candidates) as $file) {
        $parsed = lawdb_parse_env($file);
        if ($parsed) {
            $merged = array_merge($merged, $parsed);
        }
    }
    $config = $merged;
    return $config;
}

function lawdb_cfg(string $key, string $default = ''): string
{
    $cfg = lawdb_config();
    if (array_key_exists($key, $cfg) && $cfg[$key] !== '') {
        return $cfg[$key];
    }
    $env = getenv($key);
    if (is_string($env) && $env !== '') {
        return $env;
    }
    return $default;
}

function lawdb_exports_dir(): string
{
    $configured = lawdb_cfg('DISCOVERY_EXPORTS_DIR');
    if ($configured !== '') {
        return rtrim($configured, '/');
    }
    $discoveryHome = lawdb_cfg('DISCOVERY_HOME');
    if ($discoveryHome !== '') {
        return rtrim($discoveryHome, '/') . '/exports';
    }
    $home = getenv('HOME');
    if (is_string($home) && $home !== '') {
        return rtrim($home, '/') . '/www/.discovery/exports';
    }
    return dirname(__DIR__, 2) . '/.discovery/exports';
}

/**
 * @return array<string, mixed>
 */
function lawdb_load_manifest(): array
{
    $path = lawdb_exports_dir() . '/manifest.json';
    if (!@is_readable($path)) {
        return ['files' => []];
    }
    $raw = @file_get_contents($path);
    if ($raw === false) {
        return ['files' => []];
    }
    $decoded = json_decode($raw, true);
    if (!is_array($decoded) || !is_array($decoded['files'] ?? null)) {
        return ['files' => []];
    }
    return $decoded;
}

function lawdb_format_bytes(int $bytes): string
{
    if ($bytes < 1024) {
        return $bytes . ' B';
    }
    $units = ['KB', 'MB', 'GB', 'TB'];
    $value = $bytes / 1024;
    foreach ($units as $unit) {
        if ($value < 1024 || $unit === 'TB') {
            return number_format($value, 1, ',', '.') . ' ' . $unit;
        }
        $value /= 1024;
    }
    return number_format($value, 1, ',', '.') . ' TB';
}

function lawdb_base64url_encode(string $data): string
{
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function lawdb_base64url_decode(string $data): string|false
{
    $padded = strtr($data, '-_', '+/');
    $rem = strlen($padded) % 4;
    if ($rem > 0) {
        $padded .= str_repeat('=', 4 - $rem);
    }
    return base64_decode($padded, true);
}

/**
 * Erzeugt ein signiertes Token (E-Mail, Ablaufzeitpunkt, Export-Typ).
 * @return array{t: string, s: string}
 */
function lawdb_sign_token(string $email, string $fileKey, int $expiresAt): array
{
    $secret = lawdb_cfg('MAIL_SIGNATURE_SECRET');
    if ($secret === '') {
        throw new RuntimeException('MAIL_SIGNATURE_SECRET fehlt.');
    }
    $payloadJson = json_encode(
        ['e' => strtolower(trim($email)), 'f' => $fileKey, 'exp' => $expiresAt],
        JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR
    );
    $encoded = lawdb_base64url_encode($payloadJson);
    $sig = lawdb_base64url_encode(hash_hmac('sha256', $encoded, $secret, true));
    return ['t' => $encoded, 's' => $sig];
}

/**
 * Prüft ein signiertes Token auf Integrität, Ablaufzeitpunkt und erlaubten Dateityp.
 * @return array{e: string, f: string, exp: int}|null
 */
function lawdb_verify_token(string $encoded, string $sig): ?array
{
    $secret = lawdb_cfg('MAIL_SIGNATURE_SECRET');
    if ($secret === '' || $encoded === '' || $sig === '') {
        return null;
    }
    $expected = lawdb_base64url_encode(hash_hmac('sha256', $encoded, $secret, true));
    if (!hash_equals($expected, $sig)) {
        return null;
    }
    $raw = lawdb_base64url_decode($encoded);
    if ($raw === false) {
        return null;
    }
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        return null;
    }
    $email = $data['e'] ?? null;
    $fileKey = $data['f'] ?? null;
    $exp = $data['exp'] ?? null;
    if (!is_string($email) || !is_string($fileKey) || !is_int($exp)) {
        return null;
    }
    if (!array_key_exists($fileKey, LAWDB_EXPORT_KEYS)) {
        return null;
    }
    if ($exp < time()) {
        return null;
    }
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        return null;
    }
    return ['e' => strtolower(trim($email)), 'f' => $fileKey, 'exp' => $exp];
}

/**
 * Erzeugt ein kurzlebiges, zustandsloses CSRF-Token für das Anfrageformular.
 */
function lawdb_form_token(): string
{
    $secret = lawdb_cfg('MAIL_SIGNATURE_SECRET');
    if ($secret === '') {
        return '';
    }
    $ts = (string) time();
    $sig = lawdb_base64url_encode(hash_hmac('sha256', 'form:' . $ts, $secret, true));
    return $ts . '.' . $sig;
}

function lawdb_verify_form_token(string $token): bool
{
    $secret = lawdb_cfg('MAIL_SIGNATURE_SECRET');
    if ($secret === '' || !str_contains($token, '.')) {
        return false;
    }
    [$ts, $sig] = explode('.', $token, 2);
    if (!ctype_digit($ts)) {
        return false;
    }
    $age = time() - (int) $ts;
    if ($age < 0 || $age > 7200) {
        return false;
    }
    $expected = lawdb_base64url_encode(hash_hmac('sha256', 'form:' . $ts, $secret, true));
    return hash_equals($expected, $sig);
}

/**
 * Führt eine Live-Abfrage gegen die konfigurierte university-domains-list-api durch
 * (ohne lokalen Cache). Erlaubt Subdomains an Punktgrenzen, z. B.
 * student.uni-mannheim.de -> uni-mannheim.de.
 */
function lawdb_is_university_email(string $email): bool
{
    $email = strtolower(trim($email));
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        return false;
    }
    $at = strrpos($email, '@');
    if ($at === false) {
        return false;
    }
    $domain = substr($email, $at + 1);
    if ($domain === '' || !str_contains($domain, '.')) {
        return false;
    }

    $apiBase = lawdb_cfg('UNI_DOMAINS_API_URL');
    if ($apiBase === '' || !filter_var($apiBase, FILTER_VALIDATE_URL)) {
        error_log('LawDB Discovery: UNI_DOMAINS_API_URL fehlt oder ist ungültig.');
        return false;
    }

    // Alle möglichen Suffixe von spezifisch nach allgemein bilden:
    // student.uni-mannheim.de -> [student.uni-mannheim.de, uni-mannheim.de]
    $parts = explode('.', $domain);
    $candidates = [];
    for ($i = 0; $i < count($parts) - 1; $i++) {
        $candidates[] = implode('.', array_slice($parts, $i));
    }

    $ctx = stream_context_create([
        'http' => [
            'timeout' => 8,
            'user_agent' => 'LawDB-Discovery/1.0',
            'ignore_errors' => true,
        ],
    ]);

    foreach ($candidates as $candidate) {
        $url = $apiBase . rawurlencode($candidate);
        $raw = @file_get_contents($url, false, $ctx);
        if ($raw === false) {
            error_log('LawDB Discovery: Live-Abfrage der Universitäts-API fehlgeschlagen für ' . $candidate);
            continue;
        }
        $res = json_decode($raw, true);
        if (!is_array($res)) {
            continue;
        }
        foreach ($res as $entry) {
            if (!is_array($entry) || !is_array($entry['domains'] ?? null)) {
                continue;
            }
            foreach ($entry['domains'] as $listed) {
                if (!is_string($listed)) {
                    continue;
                }
                $listed = strtolower(trim($listed));
                if ($listed !== '' && ($domain === $listed || str_ends_with($domain, '.' . $listed))) {
                    return true;
                }
            }
        }
    }

    return false;
}

/**
 * Minimaler SMTP-Client (STARTTLS/SSL + AUTH LOGIN, UTF-8) ohne externe Bibliotheken.
 */
function lawdb_smtp_expect($socket, array $expectedCodes): string
{
    $response = '';
    while (($line = fgets($socket, 515)) !== false) {
        $response .= $line;
        if (strlen($line) >= 4 && $line[3] === ' ') {
            break;
        }
    }
    $code = (int) substr($response, 0, 3);
    if (!in_array($code, $expectedCodes, true)) {
        throw new RuntimeException('SMTP-Antwort unerwartet: ' . trim($response));
    }
    return $response;
}

function lawdb_smtp_cmd($socket, string $command, array $expectedCodes): string
{
    fwrite($socket, $command . "\r\n");
    return lawdb_smtp_expect($socket, $expectedCodes);
}

function lawdb_encode_header(string $text): string
{
    if (preg_match('/[^\x20-\x7E]/', $text)) {
        return '=?UTF-8?B?' . base64_encode($text) . '?=';
    }
    return $text;
}

function lawdb_send_mail(string $to, string $subject, string $body): void
{
    $host = lawdb_cfg('MAIL_HOST');
    $port = (int) lawdb_cfg('MAIL_PORT', '587');
    $encryption = strtolower(lawdb_cfg('MAIL_ENCRYPTION', 'tls'));
    $username = lawdb_cfg('MAIL_USERNAME');
    $password = lawdb_cfg('MAIL_PASSWORD');
    $fromAddress = lawdb_cfg('MAIL_FROM_ADDRESS', $username);
    $fromName = lawdb_cfg('MAIL_FROM_NAME', 'LawDB Discovery Tools');

    if ($host === '' || $fromAddress === '' || $password === '') {
        throw new RuntimeException('SMTP-Konfiguration unvollständig.');
    }

    $remote = ($encryption === 'ssl' ? 'ssl://' : 'tcp://') . $host . ':' . $port;
    $errno = 0;
    $errstr = '';
    $socket = @stream_socket_client($remote, $errno, $errstr, 15, STREAM_CLIENT_CONNECT);
    if (!$socket) {
        throw new RuntimeException("SMTP-Verbindung fehlgeschlagen ($errno): $errstr");
    }
    stream_set_timeout($socket, 15);

    try {
        lawdb_smtp_expect($socket, [220]);
        $ehloHost = $_SERVER['SERVER_NAME'] ?? 'lawdb.eu';
        if (!preg_match('/^[a-zA-Z0-9.-]+$/', $ehloHost)) {
            $ehloHost = 'lawdb.eu';
        }
        lawdb_smtp_cmd($socket, 'EHLO ' . $ehloHost, [250]);

        if ($encryption === 'tls') {
            lawdb_smtp_cmd($socket, 'STARTTLS', [220]);
            $ok = stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT | STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT);
            if (!$ok) {
                throw new RuntimeException('STARTTLS konnte nicht aufgebaut werden.');
            }
            lawdb_smtp_cmd($socket, 'EHLO ' . $ehloHost, [250]);
        }

        if ($username !== '') {
            lawdb_smtp_cmd($socket, 'AUTH LOGIN', [334]);
            lawdb_smtp_cmd($socket, base64_encode($username), [334]);
            lawdb_smtp_cmd($socket, base64_encode($password), [235]);
        }

        lawdb_smtp_cmd($socket, 'MAIL FROM:<' . $fromAddress . '>', [250]);
        lawdb_smtp_cmd($socket, 'RCPT TO:<' . $to . '>', [250, 251]);
        lawdb_smtp_cmd($socket, 'DATA', [354]);

        $headers = [
            'From: ' . lawdb_encode_header($fromName) . ' <' . $fromAddress . '>',
            'To: <' . $to . '>',
            'Subject: ' . lawdb_encode_header($subject),
            'Date: ' . date('r'),
            'MIME-Version: 1.0',
            'Content-Type: text/plain; charset=UTF-8',
            'Content-Transfer-Encoding: 8bit',
        ];
        $normalizedBody = str_replace(["\r\n", "\r"], "\n", $body);
        $normalizedBody = preg_replace('/^\./m', '..', $normalizedBody) ?? $normalizedBody;
        $payload = implode("\r\n", $headers) . "\r\n\r\n" . str_replace("\n", "\r\n", $normalizedBody) . "\r\n.";
        lawdb_smtp_cmd($socket, $payload, [250]);
        @fwrite($socket, "QUIT\r\n");
    } finally {
        fclose($socket);
    }
}

function lawdb_base_url(): string
{
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    $scheme = $https ? 'https' : 'http';
    $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
    $dir = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/');
    return $scheme . '://' . $host . $dir;
}

function lawdb_escape(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}
