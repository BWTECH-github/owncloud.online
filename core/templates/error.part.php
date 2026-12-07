<?php
/**
 * Gemeinsamer Inhalt der Fehler- und Sonderseiten: Überschrift, ein Satz, ein Rückweg.
 *
 * $_['fehler'] Liste [[Überschrift, Satz oder ''], …] – meist genau ein Eintrag
 * $_['schale'] true, wenn die Seite in der Schale steht (Layout „user“): dann als
 *              Leerzustand der Ansicht mit großem Knopf „Zurück zu Start“
 * $_['wege']   ohne Schale: Rückwege statt des Standardwegs (error.wege.php)
 *
 * Der Fenstertitel nennt den Fehler (WCAG 2.4.2), ohne Schlusspunkt. Ohne Schale
 * ist die Fehlerüberschrift die h1 der Seite; die Marke im Kopf ist dann keine
 * Überschrift mehr (layout.guest.php). In der Schale bleibt sie h2 unter der h1
 * der Kopfleiste.
 */
if (empty($_['pageTitle']) && !empty($_['fehler'][0][0])) {
	$this->assign('pageTitle', \rtrim((string)$_['fehler'][0][0], '. '));
}
?>
<?php if (!empty($_['schale'])): ?>
<div id="app-content">
	<div id="emptycontent" class="oco-fehlerseite">
		<div class="icon-error" aria-hidden="true"></div>
		<?php foreach ($_['fehler'] as $fehler): ?>
			<h2><?php p($fehler[0]); ?></h2>
			<?php if ($fehler[1] !== ''): ?>
				<p><?php p($fehler[1]); ?></p>
			<?php endif; ?>
		<?php endforeach; ?>
		<div class="oco-empty-actions">
			<a class="oco-btn-primary oco-btn-gross" href="<?php p(\OC_Util::getDefaultPageUrl()); ?>"><?php p($l->t('Back to Start')); ?></a>
		</div>
	</div>
</div>
<?php else: ?>
<div class="oco-fehlerseite">
	<?php foreach ($_['fehler'] as $fehler): ?>
		<h1 class="oco-fehlerseite-titel"><?php p($fehler[0]); ?></h1>
		<?php if ($fehler[1] !== ''): ?>
			<p class="oco-fehlerseite-text"><?php p($fehler[1]); ?></p>
		<?php endif; ?>
	<?php endforeach; ?>
	<?php print_unescaped($this->inc('error.wege', ['app' => 'core'])); ?>
</div>
<?php endif; ?>
