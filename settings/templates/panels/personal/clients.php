<div id="clientsbox" class="section clientsbox">
	<h2 class="app-name"><?php p($l->t('Get the apps to sync your files'));?></h2>
	<a href="<?php p($_['clients']['desktop']); ?>" rel="noreferrer" target="_blank">
		<img src="<?php print_unescaped(image_path('core', 'desktopapp.svg')); ?>"
		alt="<?php p($l->t('Desktop client'));?>" />
	</a>
	<a href="<?php p($_['clients']['android']); ?>" rel="noreferrer" target="_blank">
		<img src="<?php print_unescaped(image_path('core', 'googleplay.png')); ?>"
		alt="<?php p($l->t('Android app'));?>" />
	</a>
	<a href="<?php p($_['clients']['ios']); ?>" rel="noreferrer" target="_blank">
		<img src="<?php print_unescaped(image_path('core', 'appstore.svg')); ?>"
		alt="<?php p($l->t('iOS app'));?>" />
	</a>
	<?php if (OC_Util::getEditionString() === OC_Util::EDITION_COMMUNITY): ?>
		<p>
			<?php /* Die Adressen muessen zeichengenau zum Schluessel im
					 Textkatalog passen - sonst findet t() nichts und der
					 Satz bleibt englisch stehen. Genau das war hier der
					 Fall: die Vorlage zeigte zweimal owncloud.online, der
					 Katalog fuehrt den Entwicklungslink auf GitHub. */ ?>
			<?php print_unescaped($l->t('If you want to support the project
			<a href="https://github.com/BWTECH-github/owncloud.online"
			target="_blank" rel="noreferrer">join development</a>
			or
			<a href="https://bw.tech"
			target="_blank" rel="noreferrer">spread the word</a>!'));?>
		</p>
	<?php endif; ?>
	<?php if (OC_APP::isEnabled('firstrunwizard')) {
		?>
		<?php /* Kein Verweis, sondern ein Schalter: role=button meldet das richtig,
				 die Leertaste ruestet js.js nach (Hausregel Anker-als-Knopf). */ ?>
		<p><a class="button" href="#" role="button" id="showWizard"><?php p($l->t('Show First Run Wizard again')); ?></a></p>
	<?php
	}?>
</div>
