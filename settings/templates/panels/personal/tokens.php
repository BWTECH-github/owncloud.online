<?php
script('settings', 'panels/tokens');
script('settings', 'panels/authtoken');
script('settings', 'panels/authtoken_collection');
script('settings', 'panels/authtoken_view');
?>
<?php /* --- Reihenfolge -----------------------------------------------------
	 Die App-Passwörter stehen VOR den Sitzungen.

	 Die Sitzungsliste wächst mit jeder Anmeldung und hat kein Ende: auf der
	 Prüfinstanz war sie gemessen 59 286 px hoch, die Karte darunter lag
	 damit rund 59 000 px unter dem Seitenanfang und war praktisch nicht mehr
	 erreichbar. Die App-Passwörter sind dagegen eine kurze Karte mit einer
	 Handlung („Neuen App-Passcode erstellen").

	 Die Reihenfolge steht HIER und nirgends sonst: beide Abschnitte kommen
	 aus DIESER einen Vorlage, aus EINEM Panel (settings/Panels/Personal/
	 Tokens.php). Panel-Prioritäten ordnen Panels, nicht Karten innerhalb
	 eines Panels — dort zu suchen wäre die falsche Stelle gewesen.
	 Kein Ablauf ist berührt: settings/js/panels/authtoken_view.js wählt
	 seine Ansicht über die Kennung (#sessions bzw. #apppasswords), nicht
	 über die Reihenfolge im Baum.
	 ------------------------------------------------------------------- */ ?>
<div id="apppasswords" class="section">
	<h2 class="app-name"><?php p($l->t('App passwords / tokens'));?></h2>
	<span class="hidden-when-empty"><?php p($l->t("You've linked these apps."));?></span>
	<table>
		<thead class="hidden-when-empty">
			<tr>
				<th scope="col"><?php p($l->t('Name'));?></th>
				<th scope="col"><?php p($l->t('Most recent activity'));?></th>
				<th scope="col"><span class="hidden-visually"><?php p($l->t('Actions')); ?></span></th>
			</tr>
		</thead>
		<tbody class="token-list icon-loading">
		</tbody>
	</table>
	<p><?php p($l->t('App passwords or tokens are passcodes that give an app or device permissions to access your %s account.', [$theme->getName()]));?></p>
	<p><?php p($l->t('Use them as a security measure to hide your actual password which you may only want to use for web interface login.'));?></p>
	<div id="app-password-form">
		<label for="app-password-name"><?php p($l->t('App name')); ?></label>
		<input id="app-password-name" type="text" placeholder="<?php p($l->t('App name')); ?>">
		<button id="add-app-password" class="button oco-btn-primary"><?php p($l->t('Create new app passcode')); ?></button>
	</div>
	<div id="app-password-result" class="hidden">
		<span><?php p($l->t('Use the credentials below to configure your app or device.')); ?></span>
		<div class="app-password-row">
			<label class="app-password-label" for="new-app-login-name"><?php p($l->t('Username')); ?></label>
			<input id="new-app-login-name" type="text" readonly="readonly"/>
		</div>
		<div class="app-password-row">
			<label class="app-password-label" for="new-app-password"><?php p($l->t('Password / Token')); ?></label>
			<input id="new-app-password" type="text" readonly="readonly"/>
			<button id="app-password-hide" class="button"><?php p($l->t('Done')); ?></button>
		</div>
	</div>
	<div>
		<br/>
		<p><?php p($l->t('To access your files through WebDAV, please use the following URL:'));?></p>
		<p><code><?php p(\OCP\Util::linkToRemote('webdav')); ?></code></p>
	</div>
</div>
<div id="sessions" class="section">
	<h2><?php p($l->t('Sessions'));?></h2>
	<span class="hidden-when-empty"><?php p($l->t('These are the web, desktop and mobile clients currently logged in to your %s.', $theme->getName()));?></span>
	<table>
		<thead class="token-list-header">
		<tr>
			<th scope="col"><?php p($l->t('Browser'));?></th>
			<th scope="col"><?php p($l->t('Most recent activity'));?></th>
			<th scope="col"><span class="hidden-visually"><?php p($l->t('Actions')); ?></span></th>
		</tr>
		</thead>
		<tbody class="token-list icon-loading">
		</tbody>
	</table>
</div>
