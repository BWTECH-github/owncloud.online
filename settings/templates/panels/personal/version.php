<?php /* Dieselbe Angabe wie die Karte „Version“ der Verwaltung
		 (panels/admin/version.php): Name, Fassung, Ausgabe und der
		 Herkunftsvermerk in einem Wortlaut. Vorher standen hier „11.1.1
		 (bwtech)“ und ein anderer Satz als dort. Kanal und Aktualisierung
		 betreffen nur die Verwaltung. */
$edition = OC_Util::getEditionString(); ?>
<div class="section oco-karte oco-version">
	<h2 class="oco-karte-titel"><?php p($l->t('Version'));?></h2>
	<p class="oco-version-nummer"><?php p($theme->getName()); ?> <?php p(OC_Util::getVersionString()); ?><?php if ($edition !== '') {
		p(' (' . $edition . ')');
	} ?></p>
	<?php include('settings.development.notice.php'); ?>
</div>
