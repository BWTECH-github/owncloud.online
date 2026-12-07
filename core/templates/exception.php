<?php
/** @var array $_ */
/** @var \OCP\IL10N $l */

style('core', ['styles', 'header']);
// Fenstertitel und h1 nennen den Fehler (WCAG 2.4.2, 1.3.1), siehe error.part.php
$this->assign('pageTitle', $l->t('Internal Server Error'));
?>
<div class="oco-fehlerseite">
	<h1 class="oco-fehlerseite-titel"><?php p($l->t('Internal Server Error')) ?></h1>
	<p class="oco-fehlerseite-text"><?php p($l->t('The server encountered an internal error and was unable to complete your request.')) ?></p>
	<p class="oco-fehlerseite-text"><?php p($l->t('Please contact the server administrator if this error reappears multiple times and include the technical details below in your report.')) ?></p>
	<?php /* Der Link steht mitten im uebersetzten Satz und oeffnet ein neues Fenster (3.2.2).
			 Diese Seite laedt kein shell.js, das den Hinweis sonst nachtraegt - also haengen
			 wir ihn hier an den Linktext, ohne den Uebersetzungsschluessel zu aendern. */ ?>
	<p class="oco-fehlerseite-text"><?php print_unescaped(\str_replace(
		'</a>',
		'<span class="hidden-visually"> ' . $l->t('(opens in a new window)') . '</span></a>',
		$l->t('More details can be found in the <a target="_blank" rel="noreferrer" href="%s">server log</a>.', [link_to_docs(\OCP\Constants::DOCS_ADMIN_LOG_FILES)])
	)); ?></p>

	<h2 class="oco-fehlerseite-untertitel"><?php p($l->t('Technical details')) ?></h2>
	<ul class="oco-fehlerseite-technik">
		<li><?php p($l->t('Remote Address: %s', $_['remoteAddr'])) ?></li>
		<li><?php p($l->t('Request ID: %s', $_['requestID'])) ?></li>
		<?php if ($_['debugMode']): ?>
			<li><?php p($l->t('Type: %s', $_['errorClass'])) ?></li>
			<li><?php p($l->t('Code: %s', $_['errorCode'])) ?></li>
			<li><?php p($l->t('Message: %s', $_['errorMsg'])) ?></li>
			<li><?php p($l->t('File: %s', $_['file'])) ?></li>
			<li><?php p($l->t('Line: %s', $_['line'])) ?></li>
		<?php endif; ?>
	</ul>

	<?php if ($_['debugMode']): ?>
		<h2 class="oco-fehlerseite-untertitel"><?php p($l->t('Trace')) ?></h2>
		<pre class="oco-fehlerseite-trace"><?php p($_['trace']) ?></pre>
	<?php endif; ?>
	<?php print_unescaped($this->inc('error.wege', ['app' => 'core'])); ?>
</div>
