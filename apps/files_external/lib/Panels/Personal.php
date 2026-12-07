<?php
/**
 * @author Tom Needham <tom@owncloud.com>
 *
 * @copyright Copyright (c) 2018, ownCloud GmbH
 * @license AGPL-3.0
 *
 * This code is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License, version 3,
 * as published by the Free Software Foundation.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License, version 3,
 * along with this program.  If not, see <http://www.gnu.org/licenses/>
 *
 */
namespace OCA\Files_External\Panels;

use OC\Encryption\Manager;
use OCP\Files\External\IStoragesBackendService;
use OCP\Files\External\Service\IUserGlobalStoragesService;
use OCP\Files\External\Service\IUserStoragesService;
use OCP\IConfig;
use OCP\Settings\ISettings;
use OCP\Template;

class Personal implements ISettings {
	/** @var IStoragesBackendService */
	protected $backendService;
	/** @var IUserStoragesService */
	protected $userStorages;
	/** @var IUserGlobalStoragesService */
	protected $userGlobalStorages;
	/** @var Manager */
	protected $encManager;
	/** @var IConfig */
	protected $config;

	public function __construct(
		IStoragesBackendService $backendService,
		IUserStoragesService $userStorages,
		IConfig $config,
		Manager $encManager,
		IUserGlobalStoragesService $userGlobalStorages
	) {
		$this->backendService = $backendService;
		$this->userStorages = $userStorages;
		$this->userGlobalStorages = $userGlobalStorages;
		$this->config = $config;
		$this->encManager = $encManager;
	}

	public function getPriority() {
		return 0;
	}

	public function getSectionID() {
		return 'storage';
	}

	public function getPanel() {
		$enabled = ($this->config->getAppValue('core', 'enable_external_storage', 'no') === 'yes'
			&& $this->backendService->isUserMountingAllowed());
		$storages = $this->userStorages->getStorages();
		// Abgeschaltet und nichts Eigenes eingehängt: dann gibt es hier nichts
		// zu tun und nichts zu erklären. Eine Karte, die nur mitteilt, dass
		// etwas aus ist, entfällt (wie bei federatedfilesharing,
		// settings-personal-sharing-empty.php); ohne Ausgabe liefert
		// SettingsPageController die Karte gar nicht erst aus. Wer eigene
		// Speicher hatte, liest weiter, warum sie fehlen.
		if (!$enabled && empty($storages)) {
			return null;
		}
		$tmpl = new Template('files_external', 'settings');
		$tmpl->assign('enableExternalStorage', $enabled);
		$tmpl->assign('encryptionEnabled', $this->encManager->isEnabled());
		$tmpl->assign('visibilityType', IStoragesBackendService::VISIBILITY_PERSONAL);
		$tmpl->assign('storages', $storages);
		// Platzhalter nur, wenn die Tabelle sichtbar ist: oben die vom Admin
		// vorgegebenen Speicher, darunter die eigenen (wie loadStorages).
		$placeholders = [];
		if ($enabled) {
			$coreL10n = \OC::$server->getL10N('core');
			$placeholders = \array_merge(
				StoragePlaceholders::rows(
					$this->userGlobalStorages->getUniqueStorages(),
					StoragePlaceholders::SOURCE_USERGLOBAL,
					true,
					$coreL10n
				),
				StoragePlaceholders::rows($storages, StoragePlaceholders::SOURCE_CHANGEABLE, true, $coreL10n)
			);
		}
		$tmpl->assign('placeholders', $placeholders);
		$tmpl->assign('dependencies', \OC_Mount_Config::dependencyMessage($this->backendService->getBackends()));
		$tmpl->assign('backends', $this->backendService->getAvailableBackends());
		$tmpl->assign('authMechanisms', $this->backendService->getAuthMechanisms());
		$tmpl->assign('allowUserMounting', $enabled);
		$tmpl->assign('allowUserMountSharing', $this->config->getAppValue('core', 'allow_user_mount_sharing', 'yes') === 'yes');
		return $tmpl;
	}
}
