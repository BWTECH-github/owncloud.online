<?php
/**
 * Gemeinsamer Kopf aller HTML-Mails im Entwurf von owncloud.online.
 *
 * Vorher trug jede Vorlage ihren eigenen Rahmen - zwei Bauarten nebeneinander
 * (farbige Kopfzelle bzw. 4-Pixel-Streifen), beide in Verdana auf blankem
 * Weiss. Der Rahmen steht jetzt an einer Stelle; die Vorlagen liefern nur noch
 * ihren Text.
 *
 * E-Mail-Programme koennen kein var(), kein Flexbox und kein externes Blatt -
 * die Werte stehen deshalb als Zahlen im Markup. Sie stammen aus
 * core/css/owncloud-tokens.css und muessen bei einer Aenderung dort mitziehen:
 *
 *   #F5F7FA  --oco-canvas          Flaeche hinter der Karte
 *   #ffffff  --oco-surface         Karte
 *   #e3e8ef  --oco-border          Rand der Karte
 *   #1f2733  --oco-text-primary    Fliesstext (12,9:1 auf Weiss)
 *   #00806b  --oco-teal-ink        Verweise (4,88:1 auf Weiss)
 *
 * Der Streifen ueber dem Logo behaelt getMailHeaderColor(): darueber faerbt die
 * Theming-App die Mails, und das soll sie weiter koennen.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 */
/**
 * Das Logo kommt als Anhang mit, nicht ueber eine Adresse der Instanz.
 *
 * Eine absolute Adresse setzt voraus, dass der Empfaenger den Server erreicht -
 * hinter dem Firmennetz, im Webmailer oder bei selbst ausgestelltem Zertifikat
 * ist das nicht der Fall, und die Mail kam am 15.09.2026 genau deshalb mit
 * leerem Bildrahmen an. OC\Mail\Message::setHtmlBody() erkennt diesen Marker
 * und haengt die Datei an; die Konstante dort traegt denselben Wert.
 */
$logoUrl = 'cid:' . \OC\Mail\Message::LOGO_CID;
/**
 * Die Sprache der Mail.
 *
 * $l ist das Objekt des aufrufenden Blattes (Base.php setzt es vor dem
 * Einbinden) und traegt damit die Sprache des Empfaengers, nicht die des
 * Absenders. Ohne lang-Angabe liest eine Sprachausgabe die Mail in ihrer
 * Standardsprache vor - deutscher Text mit englischer Aussprache (WCAG 3.1.1).
 */
$sprache = \method_exists($l, 'getLanguageCode') ? (string)$l->getLanguageCode() : '';
if ($sprache === '') {
	$sprache = 'en';
}
// ownCloud schreibt Sprachcodes mit Unterstrich (de_DE, zh_TW) und teils mit
// @-Variante (sr@latin), lang erwartet BCP 47 mit Bindestrich. Dieselbe
// Umwandlung wie lib/private/TemplateLayout.php, damit Mail und Weboberfläche
// dasselbe Tag tragen.
$sprache = \str_replace(['_', '@'], '-', $sprache);
?>
<!DOCTYPE html>
<html lang="<?php p($sprache); ?>">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<?php /* Ohne <title> hat das Dokument keinen Namen: wer die Mail im Browser
		 öffnet oder vorlesen lässt, bekommt nur die Adresse genannt
		 (WCAG 2.4.2). Den Betreff kennt der Rahmen nicht; der Name der
		 Instanz sagt zumindest, woher sie kommt. */ ?>
<title><?php p($theme->getName()); ?></title>
</head>
<body style="margin:0;padding:0;">
<?php /* Verweise stehen mitten in uebersetzten Saetzen und koennen dort kein
		 eigenes style-Attribut bekommen - deshalb dieser Block. Wer ihn
		 entfernt (manche Programme tun das), sieht die Standardfarbe seines
		 Programms; der Rest der Mail bleibt davon unberuehrt. */ ?>
<style type="text/css">
	a { color: #00806b; }
	a:visited { color: #00584a; }
</style>
<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="border-collapse:collapse;background-color:#F5F7FA;">
<tr>
<td align="center" style="padding:24px 12px;">
<?php /* Höchstens 600 Pixel, auf dem Telefon die volle Breite. Mit
		 width:600px rollte die Mail bei 390 Pixeln waagerecht, und der Text
		 war rechts abgeschnitten (gemessen: scrollWidth 624 bei 390).
		 Outlook unter Windows (Word-Darstellung) kennt kein max-width, liest
		 aber width:100% aus dem Stil - die Karte liefe dort über das ganze
		 Lesefenster. Die bedingte Hülle hält sie für Outlook auf 600; alle
		 anderen Programme sehen in ihr nur einen Kommentar. Geschlossen wird
		 sie in html.mail.end.php. */ ?>
<!--[if mso]><table role="presentation" cellspacing="0" cellpadding="0" border="0" width="600" align="center"><tr><td><![endif]-->
<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="600" style="width:100%;max-width:600px;border-collapse:collapse;background-color:#ffffff;border:1px solid #e3e8ef;border-radius:12px;">
<tr>
<td style="height:6px;line-height:6px;font-size:0;background-color:<?php p($theme->getMailHeaderColor()); ?>;border-radius:12px 12px 0 0;">&nbsp;</td>
</tr>
<tr>
<td align="center" style="padding:28px 32px 18px;">
<img src="<?php p($logoUrl); ?>" alt="<?php p($theme->getName()); ?>" style="display:block;margin:0 auto;border:0;max-width:210px;height:auto;">
</td>
</tr>
<tr>
<td style="padding:0 32px 4px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.55;color:#1f2733;">
