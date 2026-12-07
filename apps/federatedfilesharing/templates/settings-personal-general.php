<?php
/**
 * Die Verbund-Kennung im Profil.
 *
 * Der Entwurf (Screen 8) führt sie als Feldpaar mit einer Kopieren-Aktion.
 * Die Knöpfe zum Teilen über GNU Social, Diaspora, Twitter und Facebook sind
 * ersatzlos entfallen — sie stammen aus einer Zeit, in der das Verteilen der
 * eigenen Kennung über soziale Netze vorgesehen war, und schickten dabei
 * Kennung und Servernamen an fremde Dienste. Wer sie weitergeben will,
 * kopiert sie.
 *
 * Modified by BW-Tech GmbH for owncloud.online.
 *
 * @var \OCP\IL10N $l
 * @var array $_
 */
script('federatedfilesharing', 'settings-personal-general');
style('federatedfilesharing', 'settings-personal-general');
?>

<?php if ($_['outgoingServer2serverShareEnabled']): ?>
	<div id="fileSharingSettings" class="section oco-karte">
		<h2 class="app-name oco-karte-titel"><?php p($l->t('Federated Cloud')); ?></h2>

		<div class="oco-feldpaar oco-verbund">
			<label for="oco-cloudid"><?php p($l->t('Your Federated Cloud ID:')); ?></label>
			<div class="oco-verbund-zeile">
				<?php /* Mehrzeilig und schreibgeschützt: die Kennung bricht um,
						 statt im einzeiligen Feld neben „Kopieren“ abgeschnitten
						 zu werden. Auswählen und Kopieren gehen wie vorher. */ ?>
				<textarea id="oco-cloudid" readonly="readonly" rows="1"
					spellcheck="false"><?php p($_['cloudId']); ?></textarea>
				<button type="button" class="oco-verbund-kopieren"
						data-wert="<?php p($_['cloudId']); ?>">
					<?php p($l->t('Copy')); ?>
				</button>
			</div>
			<p class="oco-verbund-status" role="status" aria-live="polite"></p>
		</div>
	</div>
<?php endif; ?>
