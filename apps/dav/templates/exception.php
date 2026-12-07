<?php
/** @var array $_ */
/** @var \OCP\IL10N $l */

style('core', ['styles', 'header']);
?>
<div class="oco-fehlerseite">
	<h2 class="oco-fehlerseite-titel"><?php p($_['title']) ?></h2>
	<?php if (isset($_['hint']) && $_['hint']): ?>
		<p class="oco-fehlerseite-text"<?php if (!empty($_['hintLang'])): ?> lang="<?php p($_['hintLang']) ?>"<?php endif; ?>><?php p($_['hint']) ?></p>
	<?php endif;?>

	<h3 class="oco-fehlerseite-untertitel"><?php p($l->t('Technical details')) ?></h3>
	<ul class="oco-fehlerseite-technik">
		<?php if (!empty($_['detail'])): ?>
		<li lang="en"><?php p($_['detail']) ?></li>
		<?php endif;?>
		<li><?php p($l->t('Remote Address: %s', $_['remoteAddr'])) ?></li>
		<li><?php p($l->t('Request ID: %s', $_['requestID'])) ?></li>
	</ul>
	<?php print_unescaped($this->inc('error.wege', ['app' => 'core'])); ?>
</div>
