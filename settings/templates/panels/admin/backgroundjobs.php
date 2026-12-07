<?php
script('settings', 'panels/backgroundjobs');
/**
 * @var array $_
 * @var \OCP\IL10N $l
 */
?>
<div class="section oco-karte oco-cron" id="backgroundjobs">
	<h2 class="app-name has-documentation"><?php p($l->t('Cron'));?></h2>
	<?php if ($_['cron_log']): ?>
	<p class="cronlog inlineblock">
		<?php if ($_['lastcron'] !== false):
			$relative_time = relative_modified_date($_['lastcron']);
			$absolute_time = OC_Util::formatDate($_['lastcron']);
			if (\time() - $_['lastcron'] <= 3600): ?>
				<span class="status success"></span>
				<span class="crondate" title="<?php p($absolute_time);?>">
					<?php p($l->t("Last cron job execution: %s.", [$relative_time]));?>
				</span>
			<?php else: ?>
				<span class="status error"></span>
				<span class="crondate" title="<?php p($absolute_time);?>">
					<?php p($l->t("Last cron job execution: %s. Something seems wrong.", [$relative_time]));?>
				</span>
			<?php endif;
	else: ?>
			<span class="status error"></span>
			<?php p($l->t("Cron was not executed yet!"));
	endif; ?>
	</p>
	<?php endif; ?>
	<a target="_blank" rel="noreferrer" class="icon-info"
		title="<?php p($l->t('Open documentation'));?>"
		aria-label="<?php p($l->t('Open documentation'));?>"
		href="<?php p(link_to_docs(\OCP\Constants::DOCS_ADMIN_BACKGROUND_JOBS)); ?>"></a>
	<?php /* Der Entwurf (Screen 8f) zeigt die drei Betriebsarten als eine
			 Reihe statt als Liste untereinander, und darunter nur den Hinweis
			 zur gewaehlten. Die Auswahl bleibt, was sie war: drei
			 Optionsfelder mit einem Namen - nur ihre Beschriftungen sehen aus
			 wie Segmente. Welcher Hinweis erscheint, entscheidet das Blatt
			 anhand des gewaehlten Feldes; ohne Skript, damit er auch dann
			 umspringt, wenn das Speichern fehlschlaegt. */ ?>
	<div class="oco-segmentwahl">
		<input type="radio" name="mode" class="radio" value="ajax"
			   id="backgroundjobs_ajax" <?php if ($_['backgroundjobs_mode'] === "ajax") {
			   	print_unescaped('checked="checked"');
			   } ?>>
		<label for="backgroundjobs_ajax">AJAX</label>

		<input type="radio" name="mode" class="radio" value="webcron"
			   id="backgroundjobs_webcron" <?php if ($_['backgroundjobs_mode'] === "webcron") {
			   	print_unescaped('checked="checked"');
			   } ?>>
		<label for="backgroundjobs_webcron">Webcron</label>

		<input type="radio" name="mode" class="radio" value="cron"
			   id="backgroundjobs_cron" <?php if ($_['backgroundjobs_mode'] === "cron") {
			   	print_unescaped('checked="checked"');
			   } ?>>
		<label for="backgroundjobs_cron">Cron</label>
	</div>

	<p class="oco-wahl-hinweis" data-fuer="ajax">
		<?php p($l->t("Execute one task with each page loaded")); ?>
	</p>
	<p class="oco-wahl-hinweis" data-fuer="webcron">
		<?php p($l->t("cron.php is registered at a webcron service to call cron.php every 15 minutes over http.")); ?>
	</p>
	<p class="oco-wahl-hinweis" data-fuer="cron">
		<?php p($l->t("Use system's cron service to call the cron.php file every 15 minutes.")); ?>
	</p>
</div>
