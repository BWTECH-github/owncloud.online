<?php
/**
 * Rückweg der Fehler- und Sonderseiten ohne Schale. $_['wege'] = [[Adresse, Beschriftung], …];
 * ohne sie angemeldet zu Start, sonst zur Anmeldung.
 */
$urlGenerator = \OC::$server->getURLGenerator();
// Die Serverfehlerseite erscheint auch, wenn Datenbank oder Sitzung ausgefallen sind:
// dann darf die Frage nach der Anmeldung die Seite nicht selbst zum Absturz bringen.
try {
	$angemeldet = \OC::$server->getUserSession()->isLoggedIn();
} catch (\Throwable $e) {
	$angemeldet = false;
}
$wege = $_['wege'] ?? ($angemeldet
	? [[\OC_Util::getDefaultPageUrl(), $l->t('Back to Start')]]
	: [[$urlGenerator->linkToRoute('core.login.showLoginForm'), $l->t('Go to login')]]);
?>
<p class="oco-fehlerseite-wege">
	<?php foreach ($wege as $weg): ?>
		<a href="<?php p($weg[0]); ?>"><?php p($weg[1]); ?></a>
	<?php endforeach; ?>
</p>
