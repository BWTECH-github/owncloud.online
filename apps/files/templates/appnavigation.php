<div id="app-navigation">
	<ul class="with-icon">
		<?php foreach ($_['navigationItems'] as $item) {
			?>
		<li data-id="<?php p($item['id']) ?>" class="nav-<?php p($item['id']) ?>">
			<?php /* Die Beschriftung steht in einem eigenen <span>.
					Als nackter Textknoten war sie ein anonymer Flex-Kasten, und
					ein solcher nimmt kein text-overflow an: die vorhandene
					Kuerzungsregel (core/css/owncloud-online-shell.css,
					li > a span) griff hier deshalb nie. Gekuerzt hat allein der
					Anker - und der schneidet hart ab, ohne Auslassungspunkte.
					Gemessen an „Geteilt über einen Link“: Textbreite 138,7 px bei
					133 px Platz, scrollWidth 221 gegen clientWidth 215.
					Der Titel haelt den vollen Text erreichbar, falls doch
					einmal gekuerzt wird. */ ?>
			<?php /* Ohne Ziel waere der Eintrag ein Anker auf "#": nicht als
					Bedienelement erkennbar und ohne Rolle (WCAG 4.1.2) -
					gemessen sieben Stueck je Dateiseite. Das Ziel liefert
					jetzt der Controller (ViewController::getNavigationItems,
					?view=<kennung>); der Rueckfall bleibt als Fallschirm
					stehen und traegt dann wenigstens die Rolle. */ ?>
			<?php $ocoZiel = !empty($item['href']) ? $item['href'] : '#'; ?>
			<a href="<?php p($ocoZiel) ?>"<?php print_unescaped($ocoZiel === '#' ? ' role="button"' : ''); ?>
				title="<?php p($item['name']) ?>"
				class="nav-icon-<?php p($item['icon'] !== '' ? $item['icon'] : $item['id']) ?> svg">
				<span><?php p($item['name']); ?></span>
			</a>
		</li>
		<?php
		} ?>
	</ul>
</div>
