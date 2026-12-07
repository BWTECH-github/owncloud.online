<?php
/**
 * @author BW-Tech GmbH
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 *
 * This code is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License, version 3,
 * as published by the Free Software Foundation.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License, version 3,
 * along with this program.  If not, see <http://www.gnu.org/licenses/>
 *
 */

namespace OCA\files_external\Migrations;

use OC\Files\External\PersonalStorageIdMigration;
use OC\Files\External\Service\DBConfigService;
use OCP\Migration\IOutput;
use OCP\Migration\ISimpleMigration;

/**
 * 0.10.1: Eigene Einhängungen der Benutzer bekommen eine Speicher-ID mit der
 * Kennung ihres Besitzers (\OC\Files\External\PersonalStorageId). Bisher
 * teilten sie Dateicache und Datei-IDs mit jeder Einhängung desselben Kontos
 * am fremden Dienst - auch mit falschem Kennwort. Der bestehende Dateicache
 * zieht mit um.
 */
class Version20261126000000 implements ISimpleMigration {
	public function run(IOutput $out) {
		$server = \OC::$server;
		if (!$server->getSystemConfig()->getValue('installed', false)) {
			// Neuinstallation: nichts zu übernehmen
			return;
		}

		(new PersonalStorageIdMigration(
			$server->getDatabaseConnection(),
			new DBConfigService($server->getDatabaseConnection(), $server->getCrypto()),
			$server->getStoragesBackendService(),
			$server->getUserManager(),
			$server->getLogger()
		))->run($out);
	}
}
