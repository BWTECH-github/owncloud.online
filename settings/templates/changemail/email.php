<?php
// Klartext wie die übrigen Mails: Anrede, Satz, gemeinsame Fußzeile (HTML: email.html.php).
echo \OC::$server->getL10N('core', $l->getLanguageCode())->t('Hello,') . "\n\n";
echo \str_replace('{link}', $_['link'], $l->t('Use the following link to confirm your changes to the email address: {link}')) . "\n\n";
print_unescaped((new \OC_Template('core', 'plain.mail.footer'))->fetchPage());
