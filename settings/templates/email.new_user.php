<?php
/**
 * Willkommensmail fuer ein neu angelegtes Konto.
 *
 * Rahmen, Schrift und Farben stehen in core/templates/html.mail.header.php und
 * html.mail.end.php. Sie werden hier ueber OC_Template geholt, weil $this->inc()
 * in den Vorlagen der Einstellungen suchen wuerde und sie dort nicht liegen.
 * Die Sprache wird mitgegeben, sonst stuende unter einem deutschen Text die
 * englische Signatur.
 */
$sprache = $l->getLanguageCode();
print_unescaped((new \OC_Template('core', 'html.mail.header', '', true, $sprache))->fetchPage());

$lKern = \OC::$server->getL10N('core', $sprache);
?>
<p style="margin:0 0 16px;"><?php p($lKern->t('Hello,')); ?></p>

<p style="margin:0 0 20px;">
	<?php p($l->t('You now have an account at %s.', [$theme->getName()])); ?><br>
	<?php p($l->t('Your username: %s', [$_['username']])); ?>
</p>
<?php
print_unescaped($this->inc('html.mail.button', [
	'app' => 'core',
	'url' => $_['url'],
	'label' => $l->t('Set password'),
	'hint' => $lKern->t('If the button does not work, open this address:'),
]));

print_unescaped((new \OC_Template('core', 'html.mail.end', '', true, $sprache))->fetchPage());
