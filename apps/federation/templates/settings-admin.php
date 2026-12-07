<?php
/** @var array $_ */

use OCA\Federation\TrustedServers;

/** @var \OCP\IL10N $l */
script('federation', 'settings-admin');
style('federation', 'settings-admin')
?>
<div id="ocFederationSettings" class="section">
	<h2 class="app-name"><?php p($l->t('Federation')); ?></h2>
	<em><?php p($l->t('Federation allows you to connect with other trusted servers to exchange the user directory. For example this will be used to auto-complete external users for federated sharing.')); ?></em>

	<p>
		<input id="autoAddServers" type="checkbox" class="checkbox" <?php if ($_['autoAddServers']) {
			p('checked');
		} ?> />
		<label for="autoAddServers"><?php p($l->t('Add server automatically once a federated share was created successfully')); ?></label>
	</p>

	<h3><?php p($l->t('Trusted Servers')); ?></h3>
	<?php /* Nach „+ Server hinzufügen“ erscheint das Feld mit sichtbarer
			 Beschriftung darüber (Feldpaar). Vorher trug es nur den Platzhalter
			 „Server“, der beim Tippen verschwand (WCAG 3.3.2). div statt p: ein
			 Absatz kann kein Feldpaar enthalten. */ ?>
	<div id="ocFederationAddServer">
		<button id="ocFederationAddServerButton" class="oco-btn-primary"><?php p($l->t('+ Add server')); ?></button>
		<div class="oco-feldpaar hidden">
			<label for="serverUrl"><?php p($l->t('Server')); ?></label>
			<input id="serverUrl" type="text" value="" name="server_url"/>
		</div>
		<button id="ocFederationSubmit" class="hidden"><?php p($l->t('Add')); ?></button>
		<span class="msg" role="status" aria-live="polite"></span>
	</div>
	<?php $lCore = \OC::$server->getL10N('core'); ?>
	<ul id="listOfTrustedServers">
		<?php foreach ($_['trustedServers'] as $trustedServer) {
			?>
			<?php
			// Zustand als Text in einer Statusmarke, nicht nur als Farbpunkt
			// (WCAG 1.4.1, 1.1.1).
			$status = (int)$trustedServer['status'];
			if ($status === TrustedServers::STATUS_OK) {
				$statusClass = 'ok';
				$statusText = $l->t('Connected');
			} elseif ($status === TrustedServers::STATUS_PENDING) {
				$statusClass = 'pending';
				$statusText = $l->t('Connection pending');
			} elseif ($status === TrustedServers::STATUS_ACCESS_REVOKED) {
				$statusClass = 'revoked';
				$statusText = $l->t('Access revoked');
			} else {
				$statusClass = 'error';
				$statusText = $l->t('Connection failed');
			} ?>
			<li id="<?php p($trustedServer['id']); ?>">
				<span class="oco-fedurl"><?php p($trustedServer['url']); ?></span>
				<span class="oco-chip oco-fedstatus oco-fedstatus--<?php p($statusClass); ?>"><?php p($statusText); ?></span>
				<?php /* Ein Knopf statt eines span: das Löschsymbol war mit der
						 Tastatur nicht erreichbar und hatte keinen Namen. */ ?>
				<button type="button" class="icon icon-delete"
					aria-label="<?php p($lCore->t('Delete') . ': ' . $trustedServer['url']); ?>"></button>
			</li>
		<?php
		} ?>
	</ul>

</div>

