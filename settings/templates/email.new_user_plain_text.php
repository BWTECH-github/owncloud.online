<?php
/**
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-06-25.
 * Changes:
 *   - load shared footer from core in settings invite emails
 *   - unified BW-TECH signature footer, drop casual Cheers sign-off
 */
// Derselbe Inhalt wie die HTML-Fassung (email.new_user.php): Anrede, Konto, Link zum Passwortsetzen.
print_unescaped(\OC::$server->getL10N('core', $l->getLanguageCode())->t('Hello,') . "\n\n");
print_unescaped($l->t('You now have an account at %s.', [$theme->getName()]) . "\n");
print_unescaped($l->t('Your username: %s', [$_['username']]) . "\n\n");
print_unescaped($l->t('Set your password: %s', [$_['url']]) . "\n\n");

?>
<?php /* footer lives in core/templates; load it explicitly (inc() would look in the settings app) */ ?>
<?php print_unescaped((new \OC_Template('core', 'plain.mail.footer'))->fetchPage());
