<?php
/**
 * Copyright (c) 2011, Robin Appelman <icewind1991@gmail.com>
 * This file is licensed under the Affero General Public License version 3 or later.
 * See the COPYING-README file.
 *
 * Modified by BW-Tech GmbH for the owncloud.online redesign branch.
 */

/**
 * Die Unternavigation der Einstellungen - die EINZIGE Stelle im Code, an der
 * diese Liste ausgezeichnet wird.
 *
 * Eingebunden wird sie auf zwei Wegen:
 *   1. settings/templates/settingsPage.php ruft $this->inc('settingsNavigation')
 *      unmittelbar auf - die Einstellungsseite baut sie selbst.
 *   2. Fuer eine FREMDE App-Seite (heute nur der Markt) rendert
 *      lib/private/TemplateLayout.php diese Vorlage vor und reicht das
 *      Ergebnis als $_['subnav'] an core/templates/layout.user.php weiter,
 *      das es als Geschwister von #content ausgibt.
 *
 * Warum der Umweg ueber das Layout und nicht ein inc() in der Markt-Vorlage:
 * die Vue-Anwendung des Marktes montiert auf '.app-market', und dieser Waehler
 * trifft #content selbst. Beim Montieren wird das Element ERSETZT - alles,
 * was darin steht, waere danach weg. Die Spalte muss also ausserhalb stehen,
 * und dorthin kommt nur das Layout.
 *
 * Beim Vorrendern in TemplateLayout ist die App 'settings' anzugeben, sonst
 * bliebe $l auf dem Katalog der fremden App stehen und die Texte kaemen still
 * auf Englisch heraus (lib/private/Template/Base.php, load()).
 *
 * Die Daten holt die Vorlage selbst - sie kann sie nicht uebergeben bekommen.
 * Base::load() macht array_merge($additionalParams, $this->vars); die
 * Variablen der AEUSSEREN Vorlage gewinnen also gegen alles, was an inc()
 * uebergeben wird. Was hier ankommt, sind daher nur 'type' und 'sectionid'
 * der Einstellungsseite - auf einer fremden App-Seite fehlen beide, und genau
 * daran erkennt der Bauer, dass er die Aktivmarkierung ueber die laufende App
 * setzen muss.
 *
 * Die Klasse .oco-subnav steht hier im Markup und nicht mehr im JS: sie ist
 * tragend, nicht schmueckend. Ohne sie faellt #app-navigation auf das
 * position: fixed aus core/css/apps.css zurueck, und
 * core/js/owncloud-online-shell.js wuerde die Spalte in die Seitenleiste
 * umhaengen.
 */

/** @var \OCP\IL10N $l */

$ocoNav = \OC\Settings\NavigationBuilder::ausServer()->baue(
	isset($_['type']) ? (string)$_['type'] : '',
	isset($_['sectionid']) ? (string)$_['sectionid'] : '',
	isset($_['laufendeApp']) ? (string)$_['laufendeApp'] : ''
);

$ocoEintrag = static function (array $item): void {
	$aktiv = !empty($item['active']);
	// Das Symbol kommt entweder als Pfad (dann als Hintergrundbild) oder als
	// blosser Name (dann als Klasse icon-*). Der Markt liefert einen PFAD -
	// ohne die Fallunterscheidung stuende dort icon-/market/img/market.svg.
	$pfadSymbol = \strpos($item['icon'], '/', 1) !== false;
	?>
	<li class="<?php p($aktiv ? ' active ' : '') ?>">
		<?php if ($pfadSymbol): ?>
			<a class="svg <?php p($aktiv ? ' active ' : '') ?>" style="background-image: url(<?php p($item['icon']) ?>)"<?php if ($aktiv) {
				print_unescaped(' aria-current="page"');
			} ?> href="<?php p($item['link']); ?>"><?php p($item['name']) ?></a>
		<?php else: ?>
			<a class="svg <?php p($aktiv ? ' active ' : '') ?> icon-<?php p($item['icon']) ?>"<?php if ($aktiv) {
				print_unescaped(' aria-current="page"');
			} ?> href="<?php p($item['link']); ?>"><?php p($item['name']) ?></a>
		<?php endif; ?>
	</li>
	<?php
};
?>
<nav id="app-navigation" class="oco-subnav" aria-label="<?php p($l->t('Settings')); ?>">
	<ul class="with-icon">
		<!-- Personal Navigation Settings -->
		<li class="divider"><?php p($l->t('Personal')); ?></li>
		<?php foreach ($ocoNav['personalNav'] as $ocoItem) {
			$ocoEintrag($ocoItem);
		} ?>

		<!-- Admin Navigation Settings -->
		<?php if (!empty($ocoNav['adminNav'])): ?>
			<li class="divider"><?php p($l->t('Admin')); ?></li>
			<?php foreach ($ocoNav['adminNav'] as $ocoItem) {
				$ocoEintrag($ocoItem);
			} ?>
		<?php endif; ?>
	</ul>
</nav>
