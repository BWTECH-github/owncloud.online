<?php
/**
 * @var array $_
 * @var \OCP\IL10N $l
 * @var OC_Defaults $theme
 */

/*
 * Eine Wertliste statt der Rohschlüssel von status.php: dort kam false als
 * leere Zelle an und true als „1" – ein abgeschalteter Wartungsmodus war von
 * einem fehlenden Wert nicht zu unterscheiden. dt/dd verbinden jeden Wert mit
 * seinem Namen auch für die Sprachausgabe (WCAG 1.3.1).
 */
$janein = static function ($wert) use ($l) {
	return $wert ? $l->t('Yes') : $l->t('No');
};
?>
<div class="section">
	<h2 class="app-name"><?php p($l->t('System Status'));?></h2>
	<dl class="oco-wertliste">
		<div>
			<dt><?php p($l->t('Maintenance mode')); ?></dt>
			<dd><?php p($janein($_['maintenance'])); ?></dd>
		</div>
		<div>
			<dt><?php p($l->t('Database update required')); ?></dt>
			<dd><?php p($janein($_['needsDbUpgrade'])); ?></dd>
		</div>
		<?php if ($_['hostname'] !== ''): ?>
		<div>
			<dt><?php p($l->t('Server name')); ?></dt>
			<dd><?php p($_['hostname']); ?></dd>
		</div>
		<?php endif; ?>
	</dl>
</div>
