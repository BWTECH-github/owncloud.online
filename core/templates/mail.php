<?php
/**
 * Benachrichtigung ueber eine Freigabe per oeffentlichem Link.
 *
 * Rahmen, Schrift und Farben stehen in html.mail.header.php und
 * html.mail.end.php - hier steht nur der Text.
 *
 * Der Satz trug den Verweis frueher mitten im uebersetzten Text ("View it!").
 * Er steht jetzt als Schaltflaeche darunter, und die Angaben zur Freigabe -
 * Passwort, Ablauf - stehen in einem eigenen Block statt als Reihe von
 * Saetzen mit <br><br> dazwischen.
 *
 * ACHTUNG: user_displayname, filename und personal_note kommen bereits fuer
 * HTML maskiert herein (MailNotifications::createMailBody, siehe die
 * Begruendung dort). Sie duerfen hier nicht noch einmal durch p() laufen,
 * sonst stehen Entitaeten in der Mail.
 */
print_unescaped($this->inc('html.mail.header'));
?>
<p style="margin:0 0 16px;"><?php p($l->t('Hello,')); ?></p>

<p style="margin:0 0 20px;">
	<?php print_unescaped($l->t('%s has shared <strong>%s</strong> with you.', [$_['user_displayname'], $_['filename']])); ?>
</p>
<?php
print_unescaped($this->inc('html.mail.button', [
	'url' => $_['link'],
	'label' => $l->t('Open the share'),
	'hint' => $l->t('If the button does not work, open this address:'),
]));

$angaben = [];
if (isset($_['password'])) {
	// Rohwert - p() maskiert ihn hier.
	$angaben[] = [$l->t('Password'), $_['password']];
}
if (isset($_['expiration'])) {
	$angaben[] = [$l->t('Expires on'), $_['expiration']];
}
if ($angaben !== []) {
	?>
<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="border-collapse:collapse;background-color:#F5F7FA;border-radius:8px;">
<tr>
<td style="padding:14px 18px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.6;color:#1f2733;">
<?php foreach ($angaben as $nummer => [$name, $wert]) { ?>
	<?php if ($nummer > 0) { ?><br><br><?php } ?>
	<strong><?php p($name); ?></strong><br><?php p($wert); ?>
<?php } ?>
</td>
</tr>
</table>
	<?php
}

if (isset($_['personal_note'])) {
	// TRANSLATORS personal note in share notification email
	?>
<p style="margin:20px 0 0;padding:0 0 0 14px;border-left:3px solid #e3e8ef;color:#5b6675;">
	<strong style="color:#1f2733;"><?php p($l->t('Personal note from the sender')); ?></strong><br>
	<?php print_unescaped($_['personal_note']); ?>
</p>
	<?php
}

print_unescaped($this->inc('html.mail.end'));
