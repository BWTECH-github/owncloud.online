<?php
/**
 * Passwort ändern (Screen 8, Karte „Sicherheit").
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 *
 * @var array $_
 * @var \OCP\IL10N $l
 */

if (empty($_['passwordChangeSupported'])) {
	return;
}

// Dasselbe Skript wie bisher: es hängt an #passwordform und spricht den
// unveränderten Endpunkt an.
script('jquery-showpassword');

// strengthify MUSS hier mitgeladen werden. Der Handler in
// settings/js/panels/profile.js ruft $('#pass2').strengthify(...); ohne das
// Vendor-Skript ist das kein Aufruf, sondern ein TypeError — und in jQuery
// 2.1.4 reißt eine Ausnahme in einem ready-Handler alle danach registrierten
// mit. Auf dieser Seite wären das die Sitzungsliste, die App-Passwörter und
// das CORS-Panel: sie hätten sich schlicht nicht mehr aufgebaut. Das
// Profil-Template lädt beide Dateien aus genau demselben Grund.
vendor_script('strengthify/jquery.strengthify');
vendor_style('strengthify/strengthify');
?>
<?php /* method="post" ist kein Schmuck: ohne Angabe sendet ein Formular als
		 GET, und die Eingabetaste haette damit das Passwort in die Adresszeile
		 geschrieben. Gesendet wird ohnehin ueber das Skript; das Attribut ist
		 der Fallschirm fuer den Fall, dass es nicht geladen wird. */ ?>
<form id="passwordform" class="section oco-karte" method="post" autocapitalize="none">
	<h2 class="oco-karte-titel"><?php p($l->t('Password')); ?></h2>

	<div class="oco-feldpaar">
		<label for="pass1"><?php p($l->t('Current password')); ?></label>
		<input type="password" id="pass1" name="oldpassword" aria-required="true"
			   autocomplete="current-password" autocorrect="off">
	</div>

	<div class="oco-feldpaar">
		<label for="pass2"><?php p($l->t('New password')); ?></label>
		<div class="oco-feldreihe">
			<input type="password" id="pass2" name="personal-password" aria-required="true"
				   autocomplete="new-password" autocorrect="off">
			<button type="button" id="pass2-zeigen" class="oco-passwort-knopf icon-toggle"
					aria-controls="pass2" aria-pressed="false"
					aria-label="<?php p($l->t('Show password')); ?>"></button>
		</div>
	</div>

	<?php /* Rückmeldungen haben EINEN festen Platz neben dem Knopf. Vorher
			 standen sie als eigene Elemente vor den Feldern; sobald eine
			 erschien, brachen die Felder um – je nach Breite und Zoom anders.
			 Beide Live-Regionen stehen leer in der Vorlage und werden nur
			 befüllt: Eine Region, die erst mit ihrer Meldung erscheint, sagt
			 manche Sprachausgabe nicht an (WCAG 4.1.3). Fehler als alert,
			 Laden und Erfolg als status. */ ?>
	<div class="oco-passwort-aktion">
		<input id="passwordbutton" type="submit" class="oco-btn-primary"
			   value="<?php p($l->t('Change password')); ?>">
		<div class="oco-passwort-meldung">
			<p class="msg error" id="password-error" role="alert" aria-atomic="true"></p>
			<p class="msg" id="password-changed" role="status" aria-live="polite" aria-atomic="true"></p>
		</div>
	</div>
</form>
