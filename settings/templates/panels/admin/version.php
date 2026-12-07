<?php
/**
 * Die Fassung dieser Instanz (Screen 8f).
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 *
 * @var array $_
 * @var \OCP\IL10N $l
 */

$kanal = (string)($_['channel'] ?? '');
$updaterAktiv = !empty($_['updaterAktiv']);
?>
<div class="section oco-karte oco-version">
	<h2 class="oco-karte-titel">
		<?php p($l->t('Version')); ?>
		<?php /* Der Chip sagt, woher diese Instanz ihre Aktualisierungen
				 bezieht - nicht, ob sie aktuell ist. Das weiß an dieser
				 Stelle niemand, und ein Chip „Aktuell", der nur geraten ist,
				 wäre schlimmer als keiner. */ ?>
		<?php if ($kanal !== ''): ?>
			<span class="oco-chip oco-chip--neutral oco-version-kanal"><?php p($kanal); ?></span>
		<?php endif; ?>
	</h2>

	<p class="oco-version-nummer"><?php p($_['name']); ?> <?php p($_['version']); ?><?php if (!empty($_['edition'])) {
		p(' (' . $_['edition'] . ')');
	} ?></p>

	<?php /* Derselbe Herkunftsvermerk wie in den persönlichen Einstellungen;
			 vorher stand hier ein zweiter Wortlaut („ownCloud-Gemeinschaft“
			 gegen „ownCloud-Community“) ohne Verweis auf den Quellcode. */
	include __DIR__ . '/../personal/settings.development.notice.php'; ?>

	<?php if ($kanal === 'git'): ?>
		<p class="oco-karte-text"><?php p($l->t('This installation runs from a working copy — there are no updates to fetch.')); ?></p>
	<?php elseif (!$updaterAktiv): ?>
		<p class="oco-karte-text"><?php p($l->t('The update check is switched off in the configuration.')); ?></p>
	<?php else: ?>
		<?php /* Geprüft wird in der Karte „Updater" desselben Bereichs; hier
				 steht nur der Weg dorthin, damit es nicht zwei Prüfungen mit
				 womöglich zwei Antworten gibt. */ ?>
		<p class="oco-karte-text"><?php p($l->t('The update check runs in the "Updater" card on this page.')); ?></p>
	<?php endif; ?>
</div>
