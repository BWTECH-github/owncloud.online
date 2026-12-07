<div id="controls">
	<form id="newuser" autocomplete="off" autocapitalize="none">
		<?php /* Jedes Feld trägt seine Beschriftung sichtbar über sich (Feldpaar,
				 MASSSTAB 3.2). Vorher stand dort nur ein Platzhalter: er
				 verschwand beim Tippen, danach war nicht mehr zu sehen, welches
				 Feld welches ist (WCAG 3.3.2).
				 Passwort und E-Mail wechseln sich ab (Schalter „Passwort für neue
				 Benutzer festlegen“, settings/js/users/users.js): versteckt wird
				 das ganze Feldpaar, damit keine Beschriftung ohne Feld stehen
				 bleibt. Pflicht ist das jeweils sichtbare Feld. */
			$setPassword = ($_['set_password'] ?? 'false') === 'true'; ?>
		<div class="oco-feldpaar">
			<label for="newusername"><?php p($l->t('Username'))?></label>
			<input id="newusername" type="text" aria-required="true"
				autocomplete="off" autocorrect="off" />
		</div>
		<div class="oco-feldpaar<?php if (!$setPassword) {
			p(' hidden');
		} ?>">
			<label for="newuserpassword"><?php p($l->t('Password'))?></label>
			<input type="password" id="newuserpassword" aria-required="true"
				autocomplete="new-password" autocorrect="off" />
		</div>
		<div class="oco-feldpaar<?php if ($setPassword) {
			p(' hidden');
		} ?>">
			<label for="newemail"><?php p($l->t('Email'))?></label>
			<input id="newemail" type="text" aria-required="true"
				autocomplete="off" autocorrect="off" />
		</div>
		<?php /* Die Gruppenwahl ist ein Knopf, der eine Liste oeffnet - nur
				 stand das nirgends. Ohne Rolle und tabindex war sie mit der
				 Tastatur nicht erreichbar: ein Konto liess sich anlegen, eine
				 Gruppe dazu nicht auswaehlen.
				 Sie ist das einzige freiwillige Feld der Zeile und trägt
				 „(optional)“ - wie im ganzen Kern sind unmarkierte Felder Pflicht
				 (WCAG 3.3.2). Die Beschriftung steht wie bei den Textfeldern über
				 dem Feld; im Feld steht die Auswahl („Keine Gruppe“, „Technik“).
				 Ein <label> kann keinen Knopf beschriften, deshalb ein span. Den
				 Namen bildet UserList._updateGroupListLabel() aus data-name und
				 der Auswahl („Gruppen (optional): Technik“, WCAG 2.5.3). */
			$groupsOptionalLabel = $l->t('Groups') . ' ' . \OC::$server->getL10N('core')->t('(optional)'); ?>
		<div class="oco-feldpaar">
			<span class="oco-feldpaar-titel"><?php p($groupsOptionalLabel)?></span>
			<div class="groups"><div class="groupsListContainer multiselect button" role="button" tabindex="0"
				 aria-haspopup="listbox" aria-expanded="false"
				 aria-label="<?php p($groupsOptionalLabel)?>"
				 data-name="<?php p($groupsOptionalLabel)?>"><span class="title groupsList"></span><span class="icon-triangle-s"></span></div></div>
		</div>
		<input type="submit" class="button" value="<?php p($l->t('Create'))?>" />
	</form>
	<?php if ((bool)$_['recoveryAdminEnabled']): ?>
	<?php /* Wie die Felder der Anlegezeile mit sichtbarer Beschriftung. */ ?>
	<div class="recoveryPassword oco-feldpaar">
		<label for="recoveryPassword"><?php p($l->t('Admin Recovery Password'))?></label>
		<input id="recoveryPassword"
			   type="password"
			   title="<?php p($l->t('Enter the recovery password in order to recover the users files during password change'))?>"
			   alt="<?php p($l->t('Enter the recovery password in order to recover the users files during password change'))?>"/>
	</div>
	<?php endif; ?>
</div>
