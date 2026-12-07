<?php
/** @var $_ array */
/** @var $l \OCP\IL10N */
/** @var $theme OC_Theme */
// @codeCoverageIgnoreStart
if (!isset($_)) {//also provide standalone error page
	require_once '../../lib/base.php';
	
	$tmpl = new OC_Template('', '404', 'guest');
	$tmpl->printPage();
	exit;
}
// @codeCoverageIgnoreEnd
?>
<?php print_unescaped($this->inc('error.part', [
	'app' => 'core',
	'fehler' => $_['fehler'] ?? [[
		$l->t('File not found'),
		$l->t('The specified document has not been found on the server.')
	]],
])); ?>
