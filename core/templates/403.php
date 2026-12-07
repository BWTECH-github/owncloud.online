<?php
// @codeCoverageIgnoreStart
if (!isset($_)) {//also provide standalone error page
	require_once '../../lib/base.php';
	
	$tmpl = new OC_Template('', '403', 'guest');
	$tmpl->printPage();
	exit;
}
// @codeCoverageIgnoreEnd
?>
<?php print_unescaped($this->inc('error.part', [
	'app' => 'core',
	'fehler' => [[
		$l->t('Access forbidden'),
		isset($_['file'])
			? $l->t('You do not have access to “%s”.', [$_['file']])
			: $l->t('Your account does not have permission for this page.')
	]],
])); ?>
