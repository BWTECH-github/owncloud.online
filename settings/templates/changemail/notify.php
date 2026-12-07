<?php
// Klartext wie die übrigen Mails: Anrede, Satz, gemeinsame Fußzeile (HTML: notify.html.php).
echo \OC::$server->getL10N('core', $l->getLanguageCode())->t('Hello,') . "\n\n";
echo \str_replace('{mailAddress}', $_['mailAddress'], $l->t('Email address changed to {mailAddress} successfully.')) . "\n\n";
print_unescaped((new \OC_Template('core', 'plain.mail.footer'))->fetchPage());
