<?php
declare(strict_types=1);

require_once __DIR__ . '/quelldatei-lib.php';

function lawdb_render_error(int $status, string $title, string $message): never
{
    http_response_code($status);
    header('Content-Type: text/html; charset=UTF-8');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: private, no-store');
    ?><!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title><?= lawdb_escape($title) ?> · LawDB Discovery</title>
  <link rel="stylesheet" href="discovery.css">
</head>
<body>
<header>
  <div class="wrap mast">
    <a class="brand" href="./" aria-label="LawDB Discovery Startseite"><svg width="38" height="36" viewBox="0 0 38 36" aria-hidden="true">
      <path d="M2 28L12 19L20 22L35 4M2 20L12 11L20 14L29 3M10 29L20 32L36 13" fill="none" stroke="currentColor" stroke-width="3"/>
    </svg>LawDB <i>Discovery</i></a>
  </div>
</header>
<main class="wrap">
  <section id="intro">
    <span class="tag">Download</span>
    <h1><?= lawdb_escape($title) ?></h1>
    <p><?= lawdb_escape($message) ?></p>
    <p style="margin-top:20px"><a href="quelldatei.php">Neuen Download-Link anfordern</a></p>
  </section>
</main>
</body>
</html><?php
    exit;
}

$token = (string) ($_GET['t'] ?? '');
$sig = (string) ($_GET['s'] ?? '');

$payload = lawdb_verify_token($token, $sig);
if ($payload === null) {
    lawdb_render_error(
        403,
        'Link ungültig oder abgelaufen',
        'Dieser Download-Link ist ungültig oder abgelaufen. Bitte fordere auf der Unterseite einen neuen Link an.'
    );
}

// Live-Prüfung der Universitäts-Domain beim Abruf erneut durchführen (ohne Datenbank).
if (!lawdb_is_university_email($payload['e'])) {
    lawdb_render_error(
        403,
        'Domain nicht verifiziert',
        'Die hinterlegte E-Mail-Domain konnte aktuell nicht als Bildungseinrichtung verifiziert werden.'
    );
}

$info = LAWDB_EXPORT_KEYS[$payload['f']];
$path = lawdb_exports_dir() . '/' . $info['filename'];
if (!@is_file($path) || !@is_readable($path)) {
    lawdb_render_error(
        404,
        'Datei nicht verfügbar',
        'Die angeforderte Quelldatei liegt derzeit nicht bereit.'
    );
}

$size = @filesize($path);
if ($size === false) {
    lawdb_render_error(500, 'Fehler beim Lesen', 'Die Dateigröße konnte nicht ermittelt werden.');
}

// Auslieferung ohne Output-Buffering, damit auch große Parquet-Dateien speicherschonend gestreamt werden.
while (ob_get_level() > 0) {
    ob_end_clean();
}
set_time_limit(0);

header('Content-Type: application/gzip');
header('Content-Disposition: attachment; filename="' . $info['download_name'] . '"');
header('Content-Length: ' . $size);
header('X-Content-Type-Options: nosniff');
header('Cache-Control: private, no-store');

$handle = @fopen($path, 'rb');
if ($handle === false) {
    lawdb_render_error(500, 'Fehler beim Lesen', 'Die Datei konnte nicht geöffnet werden.');
}
while (!feof($handle)) {
    $chunk = fread($handle, 1024 * 1024);
    if ($chunk === false) {
        break;
    }
    echo $chunk;
    flush();
}
fclose($handle);
