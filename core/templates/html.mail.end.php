<?php
/**
 * Gegenstueck zu html.mail.header.php: schliesst die Karte und setzt die
 * Signatur darunter. Der Trennstrich (#e8ecf2 = --oco-border-section) hebt sie
 * vom Text ab, ohne einen zweiten Kasten aufzumachen.
 *
 * Die Signatur kommt ueber $this->inc() dazu und nicht ueber ein frisches
 * OC_Template: inc() reicht die Sprache des aufrufenden Blattes weiter. Bei
 * einer Freigabemail ist das die Sprache des Empfaengers - ein neues Objekt
 * bekaeme die des Absenders und schriebe "Best regards" unter einen deutschen
 * Text.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 */
?>
</td>
</tr>
<tr>
<td style="padding:20px 32px 0;">
<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="border-collapse:collapse;">
<tr><td style="height:1px;line-height:1px;font-size:0;background-color:#e8ecf2;">&nbsp;</td></tr>
</table>
</td>
</tr>
<tr>
<td style="padding:18px 32px 28px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:1.5;color:#5b6675;">
<?php /* 'app' => 'core' ist nicht redundant: inc() laedt das Blatt im
		 Template-Objekt des Aufrufers, und das gehoert bei einer Mail aus
		 einer App dieser App. Ohne die Angabe sucht der Rahmen die Signatur
		 unter apps-external/<app>/templates und bricht mit "template file not
		 found: template:html.mail.footer" ab - gemessen an der Gast-Einladung
		 am 15.09.2026. Die Sprache bleibt erhalten: load() baut das
		 l10n-Objekt mit getLanguageCode() des aufrufenden Blattes neu. */ ?>
<?php print_unescaped($this->inc('html.mail.footer', ['app' => 'core'])); ?>
</td>
</tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td>
</tr>
</table>
</body>
</html>
