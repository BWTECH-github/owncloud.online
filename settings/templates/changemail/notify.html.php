<?php
/**
 * Mitteilung an die bisherige Adresse nach der Änderung (HTML-Fassung, Klartext: notify.php).
 */
$sprache = $l->getLanguageCode();
$lKern = \OC::$server->getL10N('core', $sprache);
print_unescaped((new \OC_Template('core', 'html.mail.header', '', true, $sprache))->fetchPage());
?>
<p style="margin:0 0 16px;"><?php p($lKern->t('Hello,')); ?></p>

<p style="margin:0 0 20px;">
	<?php p(\str_replace('{mailAddress}', $_['mailAddress'], $l->t('Email address changed to {mailAddress} successfully.'))); ?>
</p>
<?php
print_unescaped((new \OC_Template('core', 'html.mail.end', '', true, $sprache))->fetchPage());
