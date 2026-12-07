<?php
script('settings', 'panels/profile');
vendor_script('strengthify/jquery.strengthify');
vendor_style('strengthify/strengthify');
if ($_['enableAvatars']) {
	vendor_script('jcrop/js/jquery.Jcrop');
	vendor_style('jcrop/css/jquery.Jcrop');
}
?>
<?php /* --- Kontokarte -----------------------------------------------------
	 Der Entwurf zeigt Bild, Namen und E-Mail in EINER Karte: das Bild links,
	 die beiden Angaben rechts daneben. Im Kern waren das drei eigenstaendige
	 Abschnitte untereinander - jeder mit eigenem Rahmen.

	 Die Formulare bleiben getrennt: jedes sendet fuer sich, und die Skripte
	 der Einstellungsseite sprechen sie ueber ihre Kennung an. Nur die Huelle
	 ist neu - sie traegt jetzt die Karte, die Formulare tragen sie nicht mehr.
	 ------------------------------------------------------------------- */ ?>
<div class="section oco-account">
<?php if ($_['enableAvatars']): ?>
<form id="avatar" class="oco-account-part oco-account-avatar" method="post" action="<?php p(\OC::$server->getURLGenerator()->linkToRoute('core.avatar.postAvatar')); ?>">
	<h2 class="app-name"><?php p($l->t('Profile picture')); ?></h2>
	<div id="displayavatar">
		<div class="avatardiv"></div>
		<div class="warning hidden"></div>
		<?php if ($_['avatarChangeSupported']): ?>
		<?php /* Der Nutzer sah hier "2 upload sachen die ich nicht verstehe":
				 drei Knoepfe, die nur ein Symbol trugen und ihren Namen
				 ausschliesslich im title fuehrten. Jeder sagt jetzt sichtbar,
				 was er tut.

				 tabindex und role am <label>: gemessen war der Hochladeweg mit
				 der Tastatur GAR NICHT erreichbar - das Label ist von Haus aus
				 kein Bedienelement, und das zugehoerige Dateifeld traegt
				 .hiddenuploadfield (0x0), was Chrome aus der Tabfolge nimmt.
				 Die Leertaste bedient core/js/owncloud-online-screens.js. */ ?>
		<label for="uploadavatar" class="inlineblock button icon-upload" id="uploadavatarbutton" role="button" tabindex="0"><?php p($l->t('Upload new')); ?></label>
		<?php /* Waren <div class="button">: ohne Rolle, ohne Fokus, ohne Namen -
				 nur ein title, den die Tastatur gar nicht erreicht. Als <button>
				 mit sichtbarem Text ist beides geloest; die Klassen bleiben,
				 weil settings/js/personal.js und das Blatt daran haengen.
				 aria-label und title sind entfallen: der sichtbare Text ist
				 jetzt der Name, ein zweiter waere doppelt (und ein aria-label,
				 das vom sichtbaren Text abweicht, bricht WCAG 2.5.3). */ ?>
		<button type="button" class="inlineblock button icon-folder" id="selectavatar"><?php p($l->t('Select from Files')); ?></button>
		<button type="button" class="hidden button icon-delete" id="removeavatar"><?php p($l->t('Remove image')); ?></button>
		<input type="file" name="files[]" id="uploadavatar" class="hiddenuploadfield">
		<p><em><?php p($l->t('png or jpg, max. 20 MB')); ?></em></p>
		<?php else: ?>
		<?php p($l->t('Picture provided by original account')); ?>
		<?php endif; ?>
	</div>

	<div id="cropper" class="hidden">
		<button type="button" class="inlineblock button" id="abortcropperbutton"><?php p($l->t('Cancel')); ?></button>
		<button type="button" class="inlineblock button primary" id="sendcropperbutton"><?php p($l->t('Choose as profile picture')); ?></button>
	</div>
</form>
<?php endif;

if ($_['displayNameChangeSupported']) {
	?>
<form id="displaynameform" class="oco-account-part" autocapitalize="none">
	<h2>
		<label for="displayName"><?php echo $l->t('Full name'); ?></label>
	</h2>
	<input type="text" id="displayName" name="displayName"
		value="<?php p($_['displayName'])?>"
		autocomplete="name" autocorrect="off" />
	<?php /* role/aria-live stehen statisch in der Vorlage: Vorlesegeraete merken
			 sich eine Live-Region beim Einfuegen ins Dokument - wer sie erst mit
			 der Meldung setzt (OC.msg), verliert die erste Meldung (4.1.3). */ ?>
	<span class="msg" role="status" aria-live="polite"></span>
	<input type="hidden" id="oldDisplayName" name="oldDisplayName" value="<?php p($_['displayName'])?>" />
</form>
<?php
} else {
	?>
<div id="displaynameform" class="oco-account-part">
	<h2><?php echo $l->t('Full name'); ?></h2>
	<span><?php if (isset($_['displayName'][0])) {
		p($_['displayName']);
	} else {
		p($l->t('No display name set'));
	} ?></span>
</div>
<?php
}
?>

<?php
if ($_['mailAddressChangeSupported']) {
	?>
<form id="emailform" class="oco-account-part" autocapitalize="none">
	<h2>
		<label for="email"><?php p($l->t('Email')); ?></label>
	</h2>
	<input type="email" name="email" id="email" value="<?php p($_['email']); ?>"
		placeholder="<?php p($l->t('Your email address')); ?>"
		autocomplete="email" autocorrect="off" />
	<?php /* Hauptaktion der Karte: sichtbar als gefuellte Pille, nicht als eine
			 weisse Pille unter mehreren. Gemessen trugen die Knoepfe dieser
			 Seiten drei verschiedene Hoehen (36 / 38 / 40) und keiner war als
			 Hauptaktion erkennbar - der Nutzer bat um "buttons modern".
			 Dieses Feld trug ueberhaupt keine Klasse. */ ?>
	<input id="emailbutton" class="oco-btn-primary" type="button" value="<?php if (isset($_['email'][0])) {
		echo $l->t('Change email');
	} else {
		echo $l->t('Set email');
	} ?>" />
	<span class="msg" role="status" aria-live="polite"></span><br />
	<em><?php p($l->t('For password recovery and notifications')); ?></em>
</form>
<?php
} else {
	?>
<div id="emailform" class="oco-account-part">
	<h2><?php echo $l->t('Email'); ?></h2>
	<span><?php if (isset($_['email'][0])) {
		p($_['email']);
	} else {
		p($l->t('No email address set'));
	} ?></span>
</div>
<?php
}
?>

<?php /* --- Benutzername und Gruppen -----------------------------------------
	 Beides waren eigene Karten mit eigenem Rahmen - und beide fast leer:
	 gemessen 275 x 94 bzw. 275 x 98 Pixel Karte fuer eine Zeile Text, in
	 einer 459 Pixel breiten Spalte. Rechts daneben standen 184 Pixel Nichts,
	 und untereinander verbrauchten sie zwei Kartenhoehen (Nutzerbefund:
	 "beides ist relativ klein, kriegen wir das nebeneinander, sodass nicht
	 unnoetig Platz verbraucht wird").

	 Sie sind jetzt Teile der Kontokarte, wo sie hingehoeren: Name, E-Mail,
	 Benutzername und Gruppen sind ein Konto. Damit verschwinden zwei Karten
	 ganz - sie werden nicht ausgeblendet - und die Kontokarte faellt im
	 Raster neben "Federated Cloud", genau wie gewuenscht.

	 Die Kennungen bleiben: core/js/owncloud-online-screens.js liest die
	 Gruppen ueber "#groups p", settings/css/settings.css setzt beide.
	 -------------------------------------------------------------------- */ ?>
<div id="username" class="oco-account-part">
	<h2><?php p($l->t('Username')); ?></h2>
	<p><?php p($_['username']); ?></p>
</div>

<?php /* Die Gruppen als Chipreihe, wie im Entwurf (Screen 8): nur Anzeige,
		 keine Aufzählung im Fließtext. */ ?>
<div id="groups" class="oco-account-part oco-gruppen">
	<h2><?php p($l->t('Groups')); ?></h2>
	<?php if (\count($_['groups']) > 0) {
		?>
		<div class="oco-gruppen-chips">
			<?php foreach ($_['groups'] as $group): ?>
				<span class="oco-chip oco-chip--neutral"><?php p($group->getDisplayName()); ?></span>
			<?php endforeach; ?>
		</div>
	<?php
	} else {
		?>
		<p><?php p($l->t('You are not a member of any groups.')); ?></p>
	<?php
	} ?>
</div>

</div><!-- oco-account -->

<?php /* Das Passwort wird jetzt unter „Sicherheit" geändert
		 (settings/Panels/Personal/Password.php) - so führt es der Entwurf.
		 Hier stand es zwischen E-Mail-Adresse und Gruppen, an einer Stelle,
		 an der es niemand vermutet, der sein Passwort wechseln will. */ ?>

<?php /* Die Sprachauswahl steht jetzt im eigenen Abschnitt "Sprache und
		 Region" (settings/Panels/Personal/Locale.php), wie es der Entwurf
		 vorsieht. Hier stand sie mitten im Profilformular zwischen Passwort
		 und Benachrichtigungen - und waere seit dem neuen Abschnitt doppelt
		 vorhanden gewesen. */ ?>

<?php
if (!empty($_['legal_privacy_policy']) || !empty($_['legal_imprint'])) {
	?><div id="legal" class="section">
        <h2 class="legal"><?php p($l->t('Legal'));?></h2>
        <?php if (!empty($_['legal_imprint'])) { ?>
        <p>
                <label for="legal_imprint"><?php p($l->t('Our imprint conditions:')); ?></label> <a id="legal_imprint" href="<?php p($_['legal_imprint']) ?>" target="_blank" rel="noopener noreferrer"><?php p($_['legal_imprint']) ?></a>
        </p>
        <?php } if (!empty($_['legal_privacy_policy'])) { ?>
        <p>
                <label for="legal_privacy_policy"><?php p($l->t('Our Privacy Policy conditions:')); ?></label> <a id="legal_privacy_policy" href="<?php p($_['legal_privacy_policy']) ?>" target="_blank" rel="noopener noreferrer"><?php p($_['legal_privacy_policy']) ?></a>
        </p>
        <?php } ?>
</div>
<?php
}
?>
