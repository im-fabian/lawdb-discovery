<?php
declare(strict_types=1);

require_once __DIR__ . '/quelldatei-lib.php';

header('Content-Type: text/html; charset=UTF-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: private, no-store');

$manifest = lawdb_load_manifest();
$filesMeta = is_array($manifest['files'] ?? null) ? $manifest['files'] : [];
$exportsDir = lawdb_exports_dir();

$availableExports = [];
foreach (LAWDB_EXPORT_KEYS as $key => $info) {
    $path = $exportsDir . '/' . $info['filename'];
    if (@is_readable($path)) {
        $meta = is_array($filesMeta[$key] ?? null) ? $filesMeta[$key] : [];
        $size = isset($meta['size']) && is_int($meta['size']) ? $meta['size'] : (int) @filesize($path);
        $availableExports[$key] = [
            'label' => $info['label'],
            'description' => $info['description'],
            'filename' => $info['download_name'],
            'through' => is_string($meta['through'] ?? null) ? $meta['through'] : '',
            'size' => $size,
            'sha256' => is_string($meta['sha256'] ?? null) ? $meta['sha256'] : '',
        ];
    }
}

$error = '';
$success = '';
$emailInput = '';
$attestChecked = false;

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
    $emailInput = trim((string) ($_POST['email'] ?? ''));
    $attestChecked = isset($_POST['attest']) && $_POST['attest'] === '1';
    $honeypot = trim((string) ($_POST['website'] ?? ''));
    $csrf = (string) ($_POST['token'] ?? '');

    if ($honeypot !== '') {
        // Spam-Bot still abweisen
        $success = 'Wenn die angegebene Adresse zu einer anerkannten Bildungseinrichtung gehört, wurde ein Download-Link versendet.';
    } elseif (lawdb_cfg('MAIL_SIGNATURE_SECRET') === '') {
        error_log('LawDB Discovery: MAIL_SIGNATURE_SECRET ist nicht konfiguriert.');
        $error = 'Der Versand ist derzeit noch nicht vollständig konfiguriert.';
    } elseif (!lawdb_verify_form_token($csrf)) {
        $error = 'Das Formular ist abgelaufen. Bitte lade die Seite neu und versuche es erneut.';
    } elseif (!$attestChecked) {
        $error = 'Bitte bestätige, dass du die Daten ausschließlich zu wissenschaftlichen Zwecken nutzt.';
    } elseif (!filter_var($emailInput, FILTER_VALIDATE_EMAIL)) {
        $error = 'Bitte gib eine gültige E-Mail-Adresse an.';
    } elseif (!$availableExports) {
        $error = 'Aktuell liegen noch keine exportierten Quelldateien bereit.';
    } elseif (!lawdb_is_university_email($emailInput)) {
        $error = 'Diese E-Mail-Domain konnte über die Universitäts-API nicht als anerkannte Bildungseinrichtung verifiziert werden.';
    } else {
        $expiresAt = time() + LAWDB_LINK_TTL;
        $baseUrl = lawdb_base_url();
        $lines = [
            'Guten Tag,',
            '',
            'hier sind deine persönlichen Download-Links für die komprimierten Quelldateien von LawDB Discovery (Nutzung ausschließlich zu wissenschaftlichen Zwecken):',
            '',
        ];
        foreach ($availableExports as $key => $meta) {
            $signed = lawdb_sign_token($emailInput, $key, $expiresAt);
            $url = $baseUrl . '/download.php?t=' . rawurlencode($signed['t']) . '&s=' . rawurlencode($signed['s']);
            $stand = $meta['through'] !== '' ? ' · Stand: ' . $meta['through'] : '';
            $lines[] = $meta['label'] . ' (' . lawdb_format_bytes($meta['size']) . $stand . ')';
            $lines[] = $url;
            if ($meta['sha256'] !== '') {
                $lines[] = 'SHA-256: ' . $meta['sha256'];
            }
            $lines[] = '';
        }
        $lines[] = 'Die Links sind bis ' . date('d.m.Y H:i', $expiresAt) . ' Uhr gültig. Bitte gib sie nicht an Dritte weiter.';
        $lines[] = '';
        $lines[] = 'Viele Grüße';
        $lines[] = 'LawDB Discovery Tools';

        try {
            lawdb_send_mail($emailInput, 'Dein Download-Link · LawDB Discovery Quelldateien', implode("\n", $lines));
            $success = 'Vielen Dank. Die Download-Links wurden an ' . $emailInput . ' versendet und sind 24 Stunden gültig.';
            $emailInput = '';
            $attestChecked = false;
        } catch (Throwable $e) {
            error_log('LawDB Discovery Mail-Fehler: ' . $e->getMessage());
            $error = 'Der E-Mail-Versand ist derzeit fehlgeschlagen. Bitte versuche es später erneut.';
        }
    }
}

$formToken = lawdb_form_token();
?><!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="description" content="Download-Zugang zu den komprimierten Parquet-Quelldateien von LawDB Discovery für Bildungseinrichtungen.">
  <title>Zugriff auf Quelldatei · LawDB Discovery</title>
  <link rel="stylesheet" href="discovery.css">
  <style>
    .source-card{max-width:760px;background:white;border:1px solid var(--rule);border-radius:6px;padding:clamp(18px,3vw,36px);margin:24px 0}
    .source-form{display:grid;gap:18px;margin-top:20px}
    .source-check{display:flex;align-items:flex-start;gap:10px;font:400 15px/1.45 system-ui,sans-serif;letter-spacing:0;color:var(--ink);cursor:pointer}
    .source-check input{width:18px;height:18px;min-height:18px;margin-top:3px;accent-color:var(--teal);flex-shrink:0}
    .source-submit{justify-self:start;background:var(--teal);color:white;border-color:var(--teal);padding:11px 20px;font-weight:600}
    .source-submit:hover{background:#00544b}
    .source-msg{padding:12px 16px;border-radius:5px;margin-top:16px;font-size:15px}
    .source-msg.ok{background:var(--sea);border-left:3px solid var(--teal);color:var(--ink)}
    .source-msg.err{background:#fcf3ec;border-left:3px solid var(--rust);color:var(--ink)}
    .source-list{list-style:none;padding:0;margin:16px 0 0;display:grid;gap:12px}
    .source-list li{border-top:1px solid var(--rule);padding-top:12px}
    .source-list code{font-size:12px;color:var(--quiet);word-break:break-all}
    .hp{position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden}
  </style>
</head>
<body>
<header>
  <div class="wrap mast">
    <a class="brand" href="./" aria-label="LawDB Discovery Startseite"><svg width="38" height="36" viewBox="0 0 38 36" aria-hidden="true">
      <path d="M2 28L12 19L20 22L35 4M2 20L12 11L20 14L29 3M10 29L20 32L36 13" fill="none" stroke="currentColor" stroke-width="3"/>
    </svg>LawDB <i>Discovery</i></a>
  </div>
  <nav class="wrap" aria-label="Navigation">
    <a href="./">← Zurück zum Explorer</a>
    <a href="quelldatei.php" aria-current="page">Zugriff auf Quelldatei</a>
  </nav>
</header>
<main class="wrap">
  <section id="intro">
    <span class="tag">Forschung &amp; Lehre</span>
    <h1>Zugriff auf Quelldatei</h1>
    <p>Angehörige anerkannter Hochschulen und Bildungseinrichtungen können den aktuellen, als gzip-komprimierte Parquet-Dateien vorgespeicherten Datenbestand von LawDB Discovery für wissenschaftliche Zwecke anfordern.</p>
  </section>

  <section class="source-card" aria-label="Anfrageformular">
    <h2>Download-Links per E-Mail anfordern</h2>
    <p class="note">Deine E-Mail-Domain wird live gegen die Universitäts-Domainliste geprüft (Subdomains wie <code>student.uni-mannheim.de</code> sind zulässig). Die Prüfung wird beim Öffnen des Download-Links erneut ausgeführt.</p>

    <?php if ($success !== ''): ?>
      <div class="source-msg ok" role="status"><?= lawdb_escape($success) ?></div>
    <?php endif; ?>
    <?php if ($error !== ''): ?>
      <div class="source-msg err" role="alert"><?= lawdb_escape($error) ?></div>
    <?php endif; ?>

    <form class="source-form" method="post" action="quelldatei.php" novalidate>
      <input type="hidden" name="token" value="<?= lawdb_escape($formToken) ?>">
      <div class="hp" aria-hidden="true">
        <label>Website<input type="text" name="website" tabindex="-1" autocomplete="off"></label>
      </div>

      <label>
        Hochschul-E-Mail-Adresse
        <input type="email" name="email" required maxlength="254" autocomplete="email"
               placeholder="name@student.uni-mannheim.de"
               value="<?= lawdb_escape($emailInput) ?>">
      </label>

      <label class="source-check">
        <input type="checkbox" name="attest" value="1" required<?= $attestChecked ? ' checked' : '' ?>>
        <span>Ich versichere, dass ich die bereitgestellten Daten ausschließlich zu wissenschaftlichen Zwecken nutze und die Download-Links nicht an Dritte weitergebe.</span>
      </label>

      <button class="source-submit" type="submit">Download-Links anfordern</button>
    </form>
  </section>

  <section class="source-card" aria-label="Verfügbare Exporte">
    <h3>Aktuell verfügbare Dateien</h3>
    <?php if (!$availableExports): ?>
      <p class="note">Es liegen derzeit noch keine veröffentlichten Exportdateien vor.</p>
    <?php else: ?>
      <ul class="source-list">
        <?php foreach ($availableExports as $meta): ?>
          <li>
            <strong><?= lawdb_escape($meta['label']) ?></strong><br>
            <span class="note">
              <?= lawdb_escape($meta['description']) ?><br>
              Datei: <code><?= lawdb_escape($meta['filename']) ?></code>
              · <?= lawdb_escape(lawdb_format_bytes($meta['size'])) ?>
              <?php if ($meta['through'] !== ''): ?>
                · Datenstand: <?= lawdb_escape($meta['through']) ?>
              <?php endif; ?>
            </span>
            <?php if ($meta['sha256'] !== ''): ?>
              <div><code>SHA-256: <?= lawdb_escape($meta['sha256']) ?></code></div>
            <?php endif; ?>
          </li>
        <?php endforeach; ?>
      </ul>
    <?php endif; ?>
  </section>
</main>
<footer class="wrap"><a href="https://lawdb.eu/">LawDB.eu ↗</a><span>Europäische Rechtsprechung · Explorative Textanalyse</span><div class="row"><a href="quelldatei.php">Zugriff auf Quelldatei</a><a href="https://github.com/im-fabian/lawdb-discovery">GitHub ↗</a><a href="https://lawdb.eu/impressum">Impressum</a><a href="https://lawdb.eu/datenschutz">Datenschutzerklärung</a></div></footer>
</body>
</html>
