<?php
/**
 * @var array $_
 * @var \OCP\IL10N $l
 * @var OC_Defaults $theme
 */
$levelLabels = [
	$l->t('Everything (fatal issues, errors, warnings, info, debug)'),
	$l->t('Info, warnings, errors and fatal issues'),
	$l->t('Warnings, errors and fatal issues'),
	$l->t('Errors and fatal issues'),
	$l->t('Fatal issues only'),
];
?>
<?php if ($_['showLog'] && $_['doesLogFileExist']):
	script('settings', 'panels/logviewer');
	?>
	<div class="section">
		<h2 class="app-name"><?php p($l->t('Log')); ?></h2>
		<?php /* Fünf Optionsfelder statt einer Auswahlliste: Eine Auswahl kann
				 nicht umbrechen, „Warnungen, Fehler und fatale Probleme“ wurde
				 bei 320–360 px unter dem Pfeil abgeschnitten. Die Gruppe trägt
				 den bisherigen Namen „What to log“ als legend (OC-WCAG-008). */ ?>
		<fieldset id="loglevel" class="oco-optionsgruppe">
			<legend><?php p($l->t('What to log')); ?></legend>
			<?php for ($i = 0; $i < 5; $i++): ?>
			<p>
				<input type="radio" name="loglevel" class="radio" value="<?php p($i) ?>"
					   id="loglevel_<?php p($i) ?>" <?php if ($i == $_['loglevel']) {
					   	print_unescaped('checked="checked"');
					   } ?>>
				<label for="loglevel_<?php p($i) ?>"><?php p($levelLabels[$i]) ?></label>
			</p>
			<?php endfor; ?>
		</fieldset>
		<?php /* Die Zeile trug weder Klasse noch Live-Region: sie bekam beim
				 Speichern gar keine Formatierung, und eine Sprachausgabe
				 erfuhr vom Ergebnis nichts. role="alert", weil hier seit der
				 Fehlerbehandlung auch Ablehnungen landen (WCAG 4.1.3). */ ?>
		<p><span id="log_level_save_msg" class="msg" role="alert" aria-live="assertive" aria-atomic="true"></span></p>
		<br/>
		<?php if ($_['logFileSize'] > 0): ?>
			<a href="<?php print_unescaped($_['urlGenerator']->linkToRoute('settings.LogSettings.download')); ?>"
			   class="button" id="downloadLog"
			><?php p($l->t('Download logfile (%s)', [\OC_Helper::humanFileSizeForDisplay($_['logFileSize'])])); ?></a>
		<?php endif; ?>
		<?php if ($_['logFileSize'] > (100 * 1024 * 1024)): ?>
			<br>
			<em>
				<?php p($l->t('The logfile is bigger than 100 MB. Downloading it may take some time!')); ?>
			</em>
		<?php endif; ?>

		<?php /* Protokollansicht: Die Einträge holt panels/logviewer.js von
			/settings/admin/log/entries. Der Filter nach Stufe nutzt die Texte der
			Logstufe oben, er zeigt die gewählte Stufe und alles darüber. */ ?>
		<div id="log-viewer" class="log-viewer">
			<h3 id="log-viewer-heading"><?php p($l->t('Log entries')); ?></h3>
			<form id="log-viewer-filter" class="log-viewer-filter" role="search" aria-labelledby="log-viewer-heading">
				<div class="log-viewer-field">
					<label for="log-viewer-level"><?php p($l->t('Level')); ?></label>
					<select id="log-viewer-level" name="level">
						<option value=""><?php p($levelLabels[0]); ?></option>
						<?php for ($i = 1; $i < 5; $i++): ?>
							<option value="<?php p($i); ?>"><?php p($levelLabels[$i]); ?></option>
						<?php endfor; ?>
					</select>
				</div>
				<div class="log-viewer-field">
					<label for="log-viewer-app"><?php p($l->t('App')); ?></label>
					<input type="text" id="log-viewer-app" name="app" list="log-viewer-apps" autocomplete="off" spellcheck="false">
					<datalist id="log-viewer-apps"></datalist>
				</div>
				<div class="log-viewer-field">
					<label for="log-viewer-search"><?php p($l->t('Search')); ?></label>
					<input type="search" id="log-viewer-search" name="search" autocomplete="off" spellcheck="false">
				</div>
				<button type="submit" id="log-viewer-refresh"><?php p($l->t('Refresh')); ?></button>
			</form>
			<p id="log-viewer-status" class="log-viewer-status" role="status" aria-live="polite"></p>
			<?php /* Die Rollen stehen ausdrücklich da: Schmal zeigt settings.css die
				Einträge als Karten (display: block/flex), und Safari verwirft die
				Tabellensemantik sonst. */ ?>
			<div class="log-viewer-scroll">
				<table id="log-viewer-table" class="grid log-viewer-table" role="table" aria-labelledby="log-viewer-heading">
					<thead role="rowgroup">
						<tr role="row">
							<th scope="col" role="columnheader" class="log-viewer-time"><?php p($l->t('Time')); ?></th>
							<th scope="col" role="columnheader" class="log-viewer-level"><?php p($l->t('Level')); ?></th>
							<th scope="col" role="columnheader" class="log-viewer-app"><?php p($l->t('App')); ?></th>
							<th scope="col" role="columnheader" class="log-viewer-message"><?php p($l->t('Message')); ?></th>
							<th scope="col" role="columnheader" class="log-viewer-user"><?php p($l->t('User')); ?></th>
							<th scope="col" role="columnheader" class="log-viewer-request"><?php p($l->t('Request')); ?></th>
						</tr>
					</thead>
					<tbody role="rowgroup"></tbody>
				</table>
			</div>
			<?php /* Fehler stehen getrennt vom Status direkt über „Mehr laden“: Dort
				sieht man sie auch am Ende einer langen Liste, und role=alert sagt sie
				sofort an. */ ?>
			<p id="log-viewer-error" class="log-viewer-error" role="alert"></p>
			<button type="button" id="log-viewer-more" class="hidden"><?php p($l->t('Load more')); ?></button>
		</div>
	</div>
<?php endif; ?>
