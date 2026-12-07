<?php
/*
 * Wartungsseite: eigene Überschrift, Text in Absätzen (WCAG 1.3.1) statt eines
 * einzelnen Listenpunkts mit <br><br>, Fenstertitel „Wartungsmodus - …“ (2.4.2).
 * „Maintenance mode“ ist in den Einstellungen in allen Sprachen übersetzt.
 */
$maintenanceTitle = \OC::$server->getL10N('settings')->t('Maintenance mode');
$this->assign('pageTitle', $maintenanceTitle);
?>
<div class="update">
	<h1 class="title"><?php p($maintenanceTitle); ?></h1>
	<p class="infogroup"><?php p($l->t('This %s instance is currently in maintenance mode, which may take a while.', [$theme->getName()])) ?></p>
	<p class="infogroup"><?php p($l->t('This page will refresh itself when the %s instance is available again.', [$theme->getName()])) ?></p>
	<p class="infogroup"><?php p($l->t('Contact your system administrator if this message persists or appeared unexpectedly.')) ?></p>
	<p class="infogroup"><?php p($l->t('Thank you for your patience.')); ?></p>
</div>
