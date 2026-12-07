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
 */
print_unescaped($l->t('Hello,'));
print_unescaped("\n\n");
print_unescaped($l->t('%s has shared "%s" with you.', [$_['user_displayname'], $_['filename']]));
print_unescaped("\n\n");
print_unescaped($l->t('Open the share:'));
print_unescaped("\n" . $_['link'] . "\n\n");
if (isset($_['expiration'])) {
	print_unescaped($l->t('Expires on: %s', [$_['expiration']]));
	print_unescaped("\n");
}
print_unescaped("\n");
?>
<?php print_unescaped($this->inc('plain.mail.footer'));
