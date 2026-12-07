<?php
/**
 * Bestätigung einer neuen E-Mail-Adresse (HTML-Fassung, Klartext: email.php).
 * Rahmen aus core/templates/html.mail.header.php und html.mail.end.php, Knopf aus
 * html.mail.button.php - wie die übrigen Mails von owncloud.online.
 */
$sprache = $l->getLanguageCode();
$lKern = \OC::$server->getL10N('core', $sprache);
print_unescaped((new \OC_Template('core', 'html.mail.header', '', true, $sprache))->fetchPage());
?>
<p style="margin:0 0 16px;"><?php p($lKern->t('Hello,')); ?></p>

<p style="margin:0 0 20px;">
	<?php p($l->t('Please confirm the new email address for your account at %s.', [$theme->getName()])); ?>
</p>
<?php
print_unescaped($this->inc('html.mail.button', [
	'app' => 'core',
	'url' => $_['link'],
	'label' => $l->t('Confirm email address'),
	'hint' => $lKern->t('If the button does not work, open this address:'),
]));
print_unescaped((new \OC_Template('core', 'html.mail.end', '', true, $sprache))->fetchPage());
