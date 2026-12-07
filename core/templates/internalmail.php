<?php
/**
 * Benachrichtigung ueber eine Freigabe an einen Benutzer dieser Instanz.
 *
 * Gleicher Aufbau wie mail.php; hier gibt es kein Passwort, weil der
 * Empfaenger ein Konto auf der Instanz hat.
 *
 * ACHTUNG: user_displayname und filename kommen bereits fuer HTML maskiert
 * herein (MailNotifications::createMailBody, Begruendung dort) und duerfen
 * nicht noch einmal durch p() laufen.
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

if (isset($_['expiration'])) {
	?>
<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="border-collapse:collapse;background-color:#F5F7FA;border-radius:8px;">
<tr>
<td style="padding:14px 18px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.6;color:#1f2733;">
	<strong><?php p($l->t('Expires on')); ?></strong><br><?php p($_['expiration']); ?>
</td>
</tr>
</table>
	<?php
}

print_unescaped($this->inc('html.mail.end'));
