<?php
/**
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-06-25.
 * Changes:
 *   - unified BW-TECH signature footer, drop casual Cheers sign-off
 *
 * Modified by BW-Tech GmbH on 2026-09-15.
 * Changes:
 *   - follow the HTML mail: same salutation, same order, same labels
 *
 * Diese Fassung bekommt die Rohwerte, nicht die fuer HTML maskierten
 * (MailNotifications::createMailBody) - in einer reinen Textmail stuenden
 * sonst Entitaeten.
 */
print_unescaped($l->t('Hello,'));
print_unescaped("\n\n");
print_unescaped($l->t('%s has shared "%s" with you.', [$_['user_displayname'], $_['filename']]));
print_unescaped("\n\n");
print_unescaped($l->t('Open the share:'));
print_unescaped("\n" . $_['link'] . "\n\n");
if (isset($_['password'])) {
	print_unescaped($l->t('Password: %s', [$_['password']]));
	print_unescaped("\n");
}
if (isset($_['expiration'])) {
	print_unescaped($l->t('Expires on: %s', [$_['expiration']]));
	print_unescaped("\n");
}
if (isset($_['personal_note'])) {
	// TRANSLATORS personal note in share notification email
	print_unescaped("\n" . $l->t('Personal note from the sender'));
	print_unescaped(":\n" . $_['personal_note'] . "\n");
}
print_unescaped("\n");
?>
<?php print_unescaped($this->inc('plain.mail.footer'));
