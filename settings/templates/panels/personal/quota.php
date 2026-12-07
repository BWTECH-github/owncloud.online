<?php
/**
 * Die Speicheranzeige (Screen 8d).
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */

/** @var array $_ */
/** @var \OCP\IL10N $l */

$papierkorbAnteil = (float)($_['trash_relative'] ?? 0);
$papierkorbBytes = (int)($_['trash_bytes'] ?? 0);
$versionenBytes = (int)($_['versions_bytes'] ?? 0);
$erweitern = (string)($_['upgrade_url'] ?? '');
$kategorien = (array)($_['kategorien'] ?? []);
$ordner = (array)($_['groessteOrdner'] ?? []);
$belegt = (int)($_['used_bytes'] ?? 0);

// Die Namen der Kategorien stehen hier, nicht in der Auswertung: dort gehoert
// kein uebersetzter Text hin.
$namen = [
	'document' => $l->t('Documents'),
	'image' => $l->t('Images'),
	'video' => $l->t('Videos'),
	'other' => $l->t('Other'),
];

// Die Anteile fuer den Segmentbalken. Bezug war frueher die Summe der
// Kategorien - dadurch war der Balken IMMER randvoll, auch wenn nur 82 KB
// von 5 GB belegt waren, und sah aus wie ein voller Speicher. Bezug ist
// jetzt dasselbe Kontingent wie beim Balken darueber, damit beide denselben
// Massstab haben. Ohne Kontingent (unbegrenzt) gibt es keinen Massstab; dann
// bleibt die Summe der Kategorien der Bezug und der Balken zeigt nur noch
// die Zusammensetzung.
$summe = 0;
foreach ($kategorien as $eintrag) {
	$summe += (int)$eintrag['bytes'];
}
$kontingent = (int)($_['total_bytes'] ?? 0);
$bezug = ($_['quota'] !== \OCP\Files\FileInfo::SPACE_UNLIMITED && $kontingent > 0)
	? $kontingent
	: $summe;
?>
<div class="section oco-karte oco-speicher">
	<h2 class="oco-karte-titel"><?php p($l->t('Storage')); ?></h2>

	<p class="oco-speicher-kopf">
		<?php if ($_['quota'] === \OCP\Files\FileInfo::SPACE_UNLIMITED): ?>
			<strong><?php p($_['usage']); ?></strong>
			<span><?php p($l->t('used')); ?></span>
		<?php else: ?>
			<strong><?php p($_['usage']); ?></strong>
			<span><?php p($l->t('of %s used (%s %%)', [$_['total_human'], $_['usage_relative']])); ?></span>
		<?php endif; ?>
	</p>

	<div id="quota" class="oco-quota-balken"
		 role="progressbar"
		 aria-valuemin="0" aria-valuemax="100"
		 aria-valuenow="<?php p((int)$_['usage_relative']); ?>"
		 aria-label="<?php p($l->t('Storage usage')); ?>">
		<div style="width:<?php p($_['usage_relative']);?>%"
			<?php if ($_['usage_relative'] > 80): ?> class="quota-warning" <?php endif; ?>>
			<p id="quotatext" class="hidden-visually">
				<?php if ($_['quota'] === \OCP\Files\FileInfo::SPACE_UNLIMITED): ?>
					<?php p($l->t('You are using %s', [$_['usage']]));?>
				<?php else: ?>
					<?php p($l->t('You are using %s of %s (%s %%)', [$_['usage'], $_['total_human'], $_['usage_relative']]));?>
				<?php endif ?>
			</p>
		</div>
		<?php if ($papierkorbAnteil > 0): ?>
			<?php /* Der zweite Abschnitt steht im Fluss hinter dem belegten -
					 eine eigene Position braucht er nicht. */ ?>
			<div class="oco-quota-trash" style="width:<?php p($papierkorbAnteil); ?>%"></div>
		<?php endif; ?>
	</div>

	<?php if ($summe > 0): ?>
		<?php /* Woraus der belegte Platz besteht. Der Balken traegt die
				 Kategorien als Segmente, die Legende darunter die Zahlen -
				 Farbe allein sagt nichts (WCAG 1.4.1). */ ?>
		<div class="oco-segmentbalken" aria-hidden="true">
			<?php foreach ($kategorien as $eintrag):
				$anteil = $bezug > 0 ? \round(((int)$eintrag['bytes'] / $bezug) * 100, 2) : 0;
				// Ein Segment unter einem Zehntelprozent waere unsichtbar; ein
				// Haarstrich zeigt wenigstens, dass es die Kategorie gibt.
				// Geprueft wird die Byte-Zahl, NICHT der gerundete Anteil: der
				// ist bei winziger Belegung selbst schon 0 und haette die
				// Untergrenze nie ausgeloest.
				if ((int)$eintrag['bytes'] > 0 && $anteil < 0.1) {
					$anteil = 0.1;
				} ?>
				<span class="oco-segment oco-segment--<?php p($eintrag['schluessel']); ?>"
					  style="width:<?php p($anteil); ?>%"></span>
			<?php endforeach; ?>
		</div>
		<ul class="oco-legende">
			<?php foreach ($kategorien as $eintrag): ?>
				<li>
					<span class="oco-legende-punkt oco-segment--<?php p($eintrag['schluessel']); ?>"></span>
					<span class="oco-legende-name"><?php p($namen[$eintrag['schluessel']] ?? $eintrag['schluessel']); ?></span>
					<span class="oco-legende-wert"><?php p(\OC_Helper::humanFileSizeForDisplay((int)$eintrag['bytes'])); ?></span>
				</li>
			<?php endforeach; ?>
		</ul>
	<?php endif; ?>

	<?php if ($papierkorbBytes > 0 || $versionenBytes > 0): ?>
		<?php /* Papierkorb und Versionen zaehlen nicht auf das Kontingent,
				 belegen aber Platz. Der Entwurf fuehrt beide getrennt auf. */ ?>
		<ul class="oco-speicher-extra">
			<?php if ($papierkorbBytes > 0): ?>
				<li>
					<span class="oco-legende-name"><?php p($l->t('Trash bin')); ?></span>
					<span class="oco-legende-wert"><?php p($_['trash_human']); ?></span>
				</li>
			<?php endif; ?>
			<?php if ($versionenBytes > 0): ?>
				<li>
					<span class="oco-legende-name"><?php p($l->t('File versions')); ?></span>
					<span class="oco-legende-wert"><?php p($_['versions_human']); ?></span>
				</li>
			<?php endif; ?>
		</ul>
		<p class="oco-quota-note"><?php p($l->t('Not counted towards your quota.')); ?></p>
	<?php endif; ?>

	<?php if ($erweitern !== ''): ?>
		<a class="oco-quota-upgrade oco-btn-primary" href="<?php p($erweitern); ?>"
		   target="_blank" rel="noreferrer noopener">
			<?php p($l->t('Upgrade storage')); ?>
		</a>
	<?php endif; ?>
</div>

<?php if (!empty($ordner)): ?>
<div class="section oco-karte oco-groesste-ordner">
	<h2 class="oco-karte-titel"><?php p($l->t('Largest folders')); ?></h2>
	<ul class="oco-ordnerliste">
		<?php foreach ($ordner as $eintrag): ?>
			<li>
				<span class="oco-ordner-name">
					<span class="icon-folder" aria-hidden="true"></span>
					<a href="<?php p(\OC::$server->getURLGenerator()->linkToRoute('files.view.index', ['dir' => '/' . $eintrag['name']])); ?>"><?php p($eintrag['name']); ?></a>
				</span>
				<span class="oco-ordner-wert"><?php p(\OC_Helper::humanFileSizeForDisplay((int)$eintrag['bytes'])); ?></span>
			</li>
		<?php endforeach; ?>
	</ul>
</div>
<?php endif; ?>

<?php if ($belegt > 0): ?>
<div class="section oco-karte oco-karte--tipp">
	<h2 class="oco-karte-titel"><?php p($l->t('Free up space')); ?></h2>
	<ul class="oco-tipp-liste">
		<li><?php p($l->t('Empty the trash bin — deleted files stay there until you remove them.')); ?></li>
		<li><?php p($l->t('Delete old file versions you no longer need.')); ?></li>
		<li><?php p($l->t('Check the largest folders above for files you can archive.')); ?></li>
	</ul>
</div>
<?php endif; ?>
