<?php
/**
 * @author Frank Boettcher <f.boettcher@bw.tech>
 *
 * @license AGPL-3.0
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-08-06.
 * Changes:
 *   - correct the WCAG headers and the select2 focus-ring comment
 *   - give the external storage controls an accessible name
 *   - Accessibility at ownCloud.online - WACG-AA Check
 *   - label every storage cell (data-label) for the stacked row layout
 *   - placeholder rows while the storages load, recheck button in the status cell
 */

	use OCP\Files\External\Auth\AuthMechanism;
	use OCP\Files\External\Backend\Backend;
	use OCP\Files\External\IStoragesBackendService;

	$l->t("Enable encryption");
	$l->t("Set read-only");
	$l->t("Enable previews");
	$l->t("Enable sharing");
	$l->t("Check for changes");
	$l->t("Never");
	$l->t("Once every direct access");

	script('files_external', 'settings');
	style('files_external', 'settings');

	// load custom JS
	foreach ($_['backends'] as $backend) {
		/** @var Backend $backend */
		$scripts = $backend->getCustomJs();
		foreach ($scripts as $script) {
			if (\is_array($script)) {
				list($appName, $tmpScript) = $script;
			} else {
				$appName = 'files_external';
				$tmpScript = $script;
			}
			script($appName, $tmpScript);
		}
	}

	foreach ($_['authMechanisms'] as $authMechanism) {
		/** @var AuthMechanism $authMechanism */
		$scripts = $authMechanism->getCustomJs();
		foreach ($scripts as $script) {
			script('files_external', $script);
		}
	}

	?>
<form id="files_external" class="section" data-encryption-enabled="<?php echo $_['encryptionEnabled']?'true': 'false'; ?>">
	<h2 class="app-name"><?php p($l->t('External Storage')); ?></h2>

	<?php if ($_['visibilityType'] === IStoragesBackendService::VISIBILITY_ADMIN): ?>
	<p>
		<input type="checkbox" name="enableExternalStorage" id="enableExternalStorageCheckbox" class="checkbox"
			   value="1" <?php if ($_['enableExternalStorage']) {
			   	print_unescaped('checked="checked"');
			   } ?> />
		<label for="enableExternalStorageCheckbox">
			<?php p($l->t('Enable external storage'));?>
		</label>
	</p>
	<?php endif; ?>
	<?php /* Nur für Benutzer: die Verwaltung sieht den Zustand am Schalter
	         darüber und schaltet ihn dort selbst - der Satz „durch den
	         Administrator deaktiviert“ stand ihr direkt darunter und blieb
	         auch nach dem Einschalten stehen. */ ?>
	<?php if (!$_['enableExternalStorage'] && $_['visibilityType'] !== IStoragesBackendService::VISIBILITY_ADMIN): ?>
	<p><?php p($l->t('External storage has been disabled by the administrator')); ?></p>
	<?php endif; ?>

	<div id="files_external_settings" class=" <?php if (!$_['enableExternalStorage']) {
		print('hidden');
	} ?>">

	<?php if (isset($_['dependencies']) and ($_['dependencies']<>'')) {
		print_unescaped(''.$_['dependencies'].'');
	} ?>
	<table id="externalStorage" class="grid" data-admin='<?php print_unescaped(\json_encode($_['visibilityType'] === IStoragesBackendService::VISIBILITY_ADMIN)); ?>'>
		<thead>
			<tr>
				<?php /* scope=col an jeder Kopfzelle (1.3.1); die beiden Aktionsspalten
				         trugen nur ein Leerzeichen und heissen jetzt, was in ihnen steht -
				         sichtbar bleibt die Spalte leer. */ ?>
				<th scope="col"><span class="hidden-visually"><?php p($l->t('Status')); ?></span></th>
				<th scope="col"><?php p($l->t('Folder name')); ?></th>
				<th scope="col"><?php p($l->t('External storage')); ?></th>
				<th scope="col"><?php p($l->t('Authentication')); ?></th>
				<th scope="col"><?php p($l->t('Configuration')); ?></th>
				<?php if ($_['visibilityType'] === IStoragesBackendService::VISIBILITY_ADMIN) {
					print_unescaped('<th scope="col">'.$l->t('Available for').'</th>');
				} ?>
				<th scope="col"><span class="hidden-visually"><?php p($l->t('Advanced settings')); ?></span></th>
				<th scope="col"><span class="hidden-visually"><?php p($l->t('Delete')); ?></span></th>
			</tr>
		</thead>
		<tbody>
			<?php /* Platzhalter, bis die Speicher per AJAX da sind (Panels/
			        StoragePlaceholders.php): gleiche Zellen und Felder wie die
			        echten Zeilen, damit nichts darunter springt. Unsichtbar bis
			        auf den Ladekreisel, inert und ohne Namen für Vorleser;
			        js/settings.js (loadStorages) tauscht sie je Anfrage aus. */ ?>
			<?php foreach ($_['placeholders'] ?? [] as $placeholder): ?>
			<tr class="oco-speicher-platzhalter" data-source="<?php p($placeholder['source']); ?>" aria-hidden="true" inert>
				<td class="status"><span class="icon-loading-small"></span></td>
				<td class="mountPoint" data-label="<?php p($l->t('Folder name')); ?>"><input type="text" disabled></td>
				<td class="backend" data-label="<?php p($l->t('External storage')); ?>"><?php p($placeholder['backend']); ?></td>
				<td class="authentication" data-label="<?php p($l->t('Authentication')); ?>"><?php if ($placeholder['authText'] !== null): ?><?php p($placeholder['authText']); ?><?php else: ?><select disabled></select><?php endif; ?></td>
				<td class="configuration" data-label="<?php p($l->t('Configuration')); ?>"><?php foreach ($placeholder['fields'] as $field): ?><?php if ($field['type'] === 'checkbox'): ?><div><label><input type="checkbox" disabled><?php p($field['label']); ?></label></div><?php else: ?><div class="oco-feldpaar<?php if ($field['wide']): ?> oco-field-wide<?php endif; ?>"><label><?php p($field['label']); ?></label><input type="text" disabled></div><?php endif; ?><?php endforeach; ?></td>
				<?php if ($_['visibilityType'] === IStoragesBackendService::VISIBILITY_ADMIN): ?>
				<td class="applicable" data-label="<?php p($l->t('Available for')); ?>"><input type="text" disabled></td>
				<?php endif; ?>
				<td class="mountOptionsToggle"></td>
				<td class="remove"></td>
			</tr>
			<?php endforeach; ?>
			<tr id="addMountPoint"
			<?php if ($_['visibilityType'] === IStoragesBackendService::VISIBILITY_PERSONAL && $_['allowUserMounting'] === false): ?>
				style="display: none;"
			<?php endif; ?>
			>
				<?php /* Leer: angelegte Zeilen bekommen hier den Knopf der
				        Neuprüfung (js/settings.js, newStorage). */ ?>
				<td class="status"></td>
				<?php /* data-label traegt die Beschriftung, die css/settings.css ueber
				        jedes Feld einer angelegten Zeile schreibt: die Zeile ist dort
				        ein Raster aus mehreren Reihen, die Spaltenkoepfe stehen nur
				        noch fuer Screenreader im thead. Ein Attribut statt eines
				        Elements, weil js/settings.js Zelleninhalte per .text()
				        ersetzt (td.backend, td.configuration) - ein Kind-Element
				        ginge dabei verloren, das Attribut bleibt, auch in jeder
				        geklonten Zeile. */ ?>
				<td class="mountPoint" data-label="<?php p($l->t('Folder name')); ?>">
					<?php /* OC-WCAG-066: barrierefreier Name fuer das Ordnernamen-Feld
					        (SC 3.3.2 / 4.1.2). Ein placeholder ist KEIN Name, und die
					        Spaltenueberschrift <th> geht nicht in die Namensberechnung
					        eines Formularelements ein.

					        Bewusst ein UMSCHLIESSENDES Label statt label[for=...]:
					        js/settings.js klont diese Zeile als neue Vorlage und laesst
					        die Datenzeile samt Eingabefeld stehen (nur td.backend wird
					        per .text() geleert). Eine feste id waere danach in jeder
					        angelegten Speicherzeile erneut vorhanden - doppelte ids,
					        und label[for] traefe nur noch die erste. Die implizite
					        Verknuepfung ueberlebt das Klonen dagegen unveraendert. */ ?>
					<?php /* Sichtbar steht die Beschriftung über dem Feld (data-label,
					        css/settings.css), auch in der Zeile zum Hinzufügen; der
					        Platzhalter war dort die einzige Beschriftung (WCAG 3.3.2). */ ?>
					<label>
						<span class="hidden-visually"><?php p($l->t('Folder name')); ?></span>
						<input type="text" name="mountPoint" value="">
					</label>
				</td>
				<td class="backend" data-label="<?php p($l->t('External storage')); ?>">
					<?php /* OC-WCAG-001: barrierefreier Name fuer die Backend-Auswahl.
					        Das Label muss in DIESER Zelle bleiben - js/settings.js
					        ersetzt beim Anlegen einer Speicherzeile den kompletten
					        Zelleninhalt per .text(), sodass Label und Select gemeinsam
					        verschwinden. Ausserhalb platziert bliebe in jeder Datenzeile
					        ein verwaistes label[for="selectBackend"] zurueck. */ ?>
					<label for="selectBackend" class="hidden-visually"><?php p($l->t('External storage')); ?></label>
					<select id="selectBackend" class="selectBackend" data-configurations='<?php p(\json_encode($_['backends'])); ?>'>
						<option value="" disabled selected
							style="display:none;">
							<?php p($l->t('Add storage')); ?>
						</option>
						<?php
							$sortedBackends = \array_filter($_['backends'], function ($backend) use ($_) {
								return $backend->isVisibleFor($_['visibilityType']);
							});
							\uasort($sortedBackends, function ($a, $b) {
								return \strcasecmp($a->getText(), $b->getText());
							});

	?>
						<?php
		$canCreateNewLocalStorage = \OC::$server->getConfig()->getSystemValue('files_external_allow_create_new_local', false);

	?>
						<?php foreach ($sortedBackends as $backend): ?>
							<?php if ($backend->getDeprecateTo()) {
								continue;
							} // ignore deprecated backends?>
							<?php if (!$canCreateNewLocalStorage && $backend->getIdentifier() == "local") {
								continue;
							} // if the "files_external_allow_create_new_local" config param isn't set to to true?>
							<option value="<?php p($backend->getIdentifier()); ?>"><?php p($backend->getText()); ?></option>
						<?php endforeach; ?>
					</select>
				</td>
				<td class="authentication" data-label="<?php p($l->t('Authentication')); ?>" data-mechanisms='<?php p(\json_encode($_['authMechanisms'])); ?>'></td>
				<td class="configuration" data-label="<?php p($l->t('Configuration')); ?>"></td>
				<?php if ($_['visibilityType'] === IStoragesBackendService::VISIBILITY_ADMIN): ?>
					<?php /* width:100% statt 20em: select2 uebernimmt die Breite aus dem
					        style-Attribut (Vorgabe width "copy") in seinen Behaelter. Mit
					        festen 20em war das Feld schmaler als sein eigener Platzhalter
					        und zwang die Tabelle in die Breite. */ ?>
					<td class="applicable" data-label="<?php p($l->t('Available for')); ?>">
						<input type="hidden" class="applicableUsers" style="width:100%;" value="" />
					</td>
				<?php endif; ?>
				<?php /* Zahnrad und Papierkorb sind echte Knöpfe (WCAG 2.1.1): per Tab
				        erreichbar, Enter/Leertaste lösen aus. Der Name steht am Knopf,
				        das Bild darin ist reine Zierde (alt=""). */ ?>
				<td class="mountOptionsToggle hidden">
					<button type="button" class="mountOptionsButton"
						aria-haspopup="true" aria-expanded="false"
						title="<?php p($l->t('Advanced settings')); ?>"
						aria-label="<?php p($l->t('Advanced settings')); ?>">
						<img class="svg" alt=""
							src="<?php print_unescaped(image_path('core', 'actions/settings.svg')); ?>"
						/>
					</button>
					<input type="hidden" class="mountOptions" value="" />
				</td>
				<td class="hidden">
					<button type="button" class="removeButton"
						title="<?php p($l->t('Delete')); ?>"
						aria-label="<?php p($l->t('Delete')); ?>">
						<img class="svg" alt=""
							src="<?php print_unescaped(image_path('core', 'actions/delete.svg')); ?>"
						/>
					</button>
				</td>
			</tr>
		</tbody>
	</table>
	<br />

	<?php if ($_['visibilityType'] === IStoragesBackendService::VISIBILITY_ADMIN): ?>
		<br />
		<input type="checkbox" name="allowUserMounting" id="allowUserMounting" class="checkbox"
			value="1" <?php if ($_['allowUserMounting'] == 'yes') {
				print_unescaped(' checked="checked"');
			} ?> />
		<label for="allowUserMounting"><?php p($l->t('Allow users to mount external storage')); ?></label> <span id="userMountingMsg" class="msg" role="status" aria-live="polite"></span>

		<p id="userMountingBackends"<?php if ($_['allowUserMounting'] != 'yes'): ?> class="hidden"<?php endif; ?>>
			<?php p($l->t('Allow users to mount the following external storage')); ?><br />
			<?php
				$userBackends = \array_filter($_['backends'], function ($backend) {
					return $backend->isAllowedVisibleFor(IStoragesBackendService::VISIBILITY_PERSONAL);
				});
		\uasort($userBackends, function ($a, $b) {
			return \strcasecmp($a->getText(), $b->getText());
		});
		?>
			<?php $i = 0;
			foreach ($userBackends as $backend): ?>
				<?php if ($deprecateTo = $backend->getDeprecateTo()): ?>
					<input type="hidden" id="allowUserMountingBackends<?php p($i); ?>" name="allowUserMountingBackends[]" value="<?php p($backend->getIdentifier()); ?>" data-deprecate-to="<?php p($deprecateTo->getIdentifier()); ?>" />
				<?php else: ?>
					<input type="checkbox" id="allowUserMountingBackends<?php p($i); ?>" class="checkbox" name="allowUserMountingBackends[]" value="<?php p($backend->getIdentifier()); ?>" <?php if ($backend->isVisibleFor(IStoragesBackendService::VISIBILITY_PERSONAL)) {
						print_unescaped(' checked="checked"');
					} ?> />
					<label for="allowUserMountingBackends<?php p($i); ?>"><?php p($backend->getText()); ?></label> <br />
				<?php endif; ?>
				<?php $i++; ?>
			<?php endforeach; ?>
			<br/>
			<input type="checkbox" name="allowUserMountSharing" id="allowUserMountSharing" class="checkbox"
				value="1" <?php if ($_['allowUserMountSharing']) {
					print_unescaped(' checked="checked"');
				} ?> />
			<label for="allowUserMountSharing"><?php p($l->t('Allow sharing on user-mounted external storages')); ?></label> <span id="userMountSharingMsg" class="msg" role="status" aria-live="polite"></span>
		</p>
	<?php else: ?>
		<input type="hidden" name="allowUserMountSharing" id="allowUserMountSharing"
			value="<?php p($_['allowUserMountSharing']) ?>" />
	<?php endif; ?>
	</div>
</form>
