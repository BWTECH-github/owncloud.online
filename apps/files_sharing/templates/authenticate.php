<?php
/** @var $_ array */
/** @var $l \OCP\IL10N */
style('files_sharing', 'authenticate');
script('files_sharing', 'authenticate');
// Fenstertitel „Passwort erforderlich - owncloud.online“ (WCAG 2.4.2). Der Name der
// Freigabe bleibt bis zur Eingabe verborgen; der Text ist im Kern übersetzt.
$this->assign('pageTitle', \OC::$server->getL10N('core')->t('Password required'));
?>
<form method="post" autocapitalize="none">
	<fieldset id="password-protected-share">
		<?php /* Der Hinweis stand unter der Bedingung "kein Fehlversuch" und
				 verschwand deshalb genau dann, wenn er am noetigsten war: nach
				 einer falschen Eingabe sagte die Seite nur noch "Das Passwort
				 ist falsch" und nannte nicht mehr, wofuer das Passwort
				 ueberhaupt gilt. Er steht jetzt immer; die Fehlermeldung tritt
				 daneben, nicht an seine Stelle. Nebenbei fiel das verirrte
				 "</>" hinter dem Text weg. */ ?>
		<legend>
			<div class="warning-info"><?php p($l->t('This share is password-protected')); ?></div>
		</legend>
		<p>
			<label for="password"
				   class="infield"><?php p($l->t('Password')); ?></label>
			<input type="hidden" name="requesttoken"
				   value="<?php p($_['requesttoken']) ?>"/>
			<input type="password" name="password" id="password" aria-required="true"
				   placeholder="<?php p($l->t('Password')); ?>" value=""
				   autocomplete="off" autocorrect="off" autofocus<?php if (isset($_['wrongpw'])): ?>
				   aria-invalid="true" aria-describedby="password-wrong"<?php endif; ?>/>
		</p>
	</fieldset>

	<div class="submit-wrap">
		<?php if (isset($_['throttled'])): ?>
			<?php /* Gesperrt nach zu vielen Fehlversuchen; der Text kommt aus der
					 Richtlinie und nennt die Wartezeit. Gestaltet wie der
					 Wartehinweis der Anmeldeseite (#body-login .warning.login-throttle).
					 Feld und Knopf bleiben bedienbar: Wie lange die Sperre noch
					 läuft, weiß diese Seite nicht, und ein gesperrtes Formular käme
					 erst durch erneutes Aufrufen des Links wieder frei. Ein Versuch
					 während der Sperre führt wieder hierher. */ ?>
			<div class="warning login-throttle" id="password-throttle" role="alert">
				<span class="login-throttle-icon" aria-hidden="true">
					<svg width="22" height="22" viewBox="0 0 24 24" fill="none" focusable="false"
						 stroke="currentColor" stroke-width="2"
						 stroke-linecap="round" stroke-linejoin="round">
						<circle cx="12" cy="12" r="9"></circle>
						<path d="M12 7v5l3 2"></path>
					</svg>
				</span>
				<span class="login-throttle-body">
					<span class="login-throttle-text"><?php p($_['throttled']); ?></span>
				</span>
			</div>
		<?php elseif (isset($_['wrongpw'])): ?>
			<?php /* role=alert: die Meldung wird angesagt, das Feld verweist auf sie. */ ?>
			<div class="warning" id="password-wrong" role="alert"><?php p($l->t('The password is wrong. Try again.')); ?></div>
		<?php endif; ?>

		<button type="submit" id="password-submit">
			<span><?php p($l->t('Proceed')); ?></span>
			<div class="loading-spinner">
				<div></div>
				<div></div>
				<div></div>
				<div></div>
			</div>
		</button>
	</div>
</form>
