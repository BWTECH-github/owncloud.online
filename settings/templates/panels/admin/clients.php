<?php
/**
 * Die Anwendungen für Rechner und Telefon (Screen 8f).
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 *
 * @var array $_
 * @var \OCP\IL10N $l
 */

$clients = (array)($_['clients'] ?? []);
$verweise = [
	'desktop' => ['name' => $l->t('Desktop'), 'icon' => 'icon-desktop'],
	'ios' => ['name' => 'iOS', 'icon' => 'icon-phone'],
	'android' => ['name' => 'Android', 'icon' => 'icon-phone'],
];

// Eine Karte ohne einen einzigen Verweis hat nichts zu sagen.
$vorhanden = \array_filter($clients, static function ($adresse) {
	return $adresse !== '';
});
if (empty($vorhanden)) {
	return;
}
?>
<div class="section oco-karte oco-clients">
	<h2 class="oco-karte-titel"><?php p($l->t('Apps for your team')); ?></h2>
	<p class="oco-karte-text">
		<?php p($l->t('Desktop synchronisation for Windows, macOS and Linux, and the apps for iOS and Android.')); ?>
	</p>
	<div class="oco-clients-reihe">
		<?php foreach ($verweise as $schluessel => $angabe):
			if (empty($clients[$schluessel])) {
				continue;
			} ?>
			<a class="oco-btn-outline" href="<?php p($clients[$schluessel]); ?>"
			   target="_blank" rel="noreferrer noopener">
				<span class="<?php p($angabe['icon']); ?>" aria-hidden="true"></span>
				<?php p($angabe['name']); ?>
			</a>
		<?php endforeach; ?>
	</div>
</div>
