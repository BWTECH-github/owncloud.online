<?php
/**
 * Sprache und Region.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */

/** @var array $_ */
/** @var \OCP\IL10N $l */

$sprachen = $_['languages'] ?? [];
$aktiv = $_['activeLanguage'] ?? '';
$zonen = $_['timezones'] ?? [];
$zone = $_['timezone'] ?? '';
$vorschau = $_['preview'] ?? [];
?>
<div class="oco-karten-paar">
<div class="section oco-karte oco-locale-section">
	<h2 class="oco-karte-titel"><?php p($l->t('Language')); ?></h2>

	<?php if (empty($sprachen)): ?>
		<p class="oco-dash-empty"><?php p($l->t('No entries')); ?></p>
	<?php else: ?>
		<div class="oco-feldpaar">
			<label for="oco-language"><?php p($l->t('Language')); ?></label>
			<select id="oco-language" name="lang" class="oco-select">
				<?php foreach ($sprachen as $sprache): ?>
					<option value="<?php p($sprache['code']); ?>"
						<?php if ($sprache['code'] === $aktiv) {
							print_unescaped(' selected="selected"');
						} ?>><?php p($sprache['name']); ?></option>
				<?php endforeach; ?>
			</select>
		</div>
	<?php endif; ?>

	<?php /* Die Zeitzone stand bis hierher nirgends: sie wurde bei der
			 Anmeldung aus dem Browser uebernommen und war danach nicht mehr
			 einzusehen. Wer sich einmal von unterwegs angemeldet hat, sah
			 seine Zeitstempel fortan in einer fremden Zone. */ ?>
	<?php if (!empty($zonen)): ?>
		<div class="oco-feldpaar">
			<label for="oco-timezone"><?php p($l->t('Time zone')); ?></label>
			<select id="oco-timezone" name="timezone" class="oco-select">
				<?php foreach ($zonen as $gebiet => $eintraege): ?>
					<optgroup label="<?php p(\str_replace('_', ' ', $gebiet)); ?>">
						<?php foreach ($eintraege as $eintrag): ?>
							<option value="<?php p($eintrag['id']); ?>"
								<?php if ($eintrag['id'] === $zone) {
									print_unescaped(' selected="selected"');
								} ?>><?php p($eintrag['name']); ?></option>
						<?php endforeach; ?>
					</optgroup>
				<?php endforeach; ?>
			</select>
		</div>
	<?php endif; ?>

	<span class="oco-locale-status" role="status" aria-live="polite"></span>

	<?php if (\OC_Util::getEditionString() === \OC_Util::EDITION_COMMUNITY): ?>
		<p class="oco-locale-hinweis">
			<a href="https://explore.transifex.com/owncloud-org/"
			   target="_blank" rel="noreferrer noopener">
				<?php p($l->t('Help translate')); ?>
			</a>
		</p>
	<?php endif; ?>
</div>

<?php /* Die Vorschau rechnet nicht selbst - sie fragt dieselbe
		 Uebersetzungsschicht, die auch die Dateiliste fragt. Was hier steht,
		 steht deshalb auch dort. */ ?>
<div class="section oco-karte oco-formatvorschau">
	<h2 class="oco-karte-titel"><?php p($l->t('Formats — preview')); ?></h2>
	<p class="oco-karte-text"><?php p($l->t('This is how dates, times and numbers appear throughout the interface.')); ?></p>
	<ul class="oco-legende">
		<li>
			<span class="oco-legende-name"><?php p($l->t('Date, long')); ?></span>
			<span class="oco-legende-wert"><?php p($vorschau['date_long'] ?? ''); ?></span>
		</li>
		<li>
			<span class="oco-legende-name"><?php p($l->t('Date, short')); ?></span>
			<span class="oco-legende-wert"><?php p($vorschau['date_short'] ?? ''); ?></span>
		</li>
		<li>
			<span class="oco-legende-name"><?php p($l->t('Time')); ?></span>
			<span class="oco-legende-wert"><?php p($vorschau['time'] ?? ''); ?></span>
		</li>
		<?php if (($vorschau['number'] ?? '') !== ''): ?>
		<li>
			<span class="oco-legende-name"><?php p($l->t('Numbers')); ?></span>
			<span class="oco-legende-wert"><?php p($vorschau['number']); ?></span>
		</li>
		<?php endif; ?>
	</ul>
</div>
</div><!-- oco-karten-paar -->
