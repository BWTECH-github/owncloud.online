<?php
/**
 * Die Schaltflaeche der HTML-Mails.
 *
 * Aufruf aus einem Mailblatt:
 *
 *   print_unescaped($this->inc('html.mail.button', [
 *       'app'   => 'core',
 *       'url'   => $_['link'],
 *       'label' => $l->t('Open the share'),
 *   ]));
 *
 * Die Beschriftung kommt fertig uebersetzt herein und nicht als Schluessel:
 * inc() mit 'app' => 'core' tauscht im eingebundenen Blatt auch das
 * l10n-Objekt gegen das des Kerns aus, ein $l->t() hier wuerde die Texte einer
 * App also nie finden.
 *
 * Gebaut als Tabelle, weil Outlook Polsterung an einem <a> ignoriert. Rand und
 * Flaeche tragen dieselbe Farbe, damit ein Programm ohne Hintergrundfarben
 * trotzdem eine Schaltflaeche zeigt. Farben wie im Mailkopf aus
 * core/css/owncloud-tokens.css: #00806b (--oco-teal-ink) auf Weiss ist 4,88:1.
 *
 * Die Tabelle steht auf border-collapse:separate (Abstand 0 über
 * cellspacing): im zusammengefassten Rahmenmodell übergehen Browser und
 * Webmail das border-radius der Zelle für den Rahmen, nicht aber für die
 * Fläche - der Knopf hatte einen eckigen Rahmen mit weißen Kerben in den
 * Ecken. Outlook rundet ohnehin nicht und zeigt ihn eckig.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 */
?>
<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="border-collapse:separate;margin:0 0 24px;">
<tr>
<td align="center" style="border-radius:6px;background-color:#00806b;border:1px solid #00806b;">
<a href="<?php p($_['url']); ?>" style="display:inline-block;padding:12px 24px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;font-weight:600;line-height:1.2;color:#ffffff;text-decoration:none;"><?php p($_['label']); ?></a>
</td>
</tr>
</table>
<p style="margin:0 0 24px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:1.5;color:#5b6675;">
<?php p($_['hint']); ?><br>
<a href="<?php p($_['url']); ?>" style="color:#00806b;word-break:break-all;"><?php p($_['url']); ?></a>
</p>
