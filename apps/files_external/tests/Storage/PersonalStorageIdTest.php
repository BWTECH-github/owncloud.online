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

namespace OCA\Files_External\Tests\Storage;

use OC\Files\External\PersonalStorageId;
use OC\Files\Storage\DAV;
use OCA\Files_External\Lib\Storage\OwnCloud;
use OCA\Files_External\Lib\Storage\SFTP;
use OCA\Files_External\Lib\Storage\SMB;
use OCA\Files_External\Lib\Storage\SMB2;

/**
 * Die Speicherklassen dieser App bilden ihre Speicher-ID aus dem Konto am
 * fremden Dienst. In der eigenen Einhängung eines Benutzers gehört seine
 * Kennung dazu (\OC\Files\External\PersonalStorageId), sonst teilte sie den
 * Dateicache mit jeder Einhängung desselben Kontonamens.
 */
class PersonalStorageIdTest extends \Test\TestCase {
	public static function storageProvider(): array {
		$account = ['user' => 'alice', 'password' => 'geheim'];
		return [
			'WebDAV' => [DAV::class, $account + ['host' => 'dav.example.invalid', 'root' => 'daten', 'secure' => true], 'webdav::alice@dav.example.invalid//daten/'],
			'owncloud.online' => [OwnCloud::class, $account + ['host' => 'https://cloud.example.invalid', 'root' => 'daten', 'secure' => true], null],
			'SFTP' => [SFTP::class, $account + ['host' => 'sftp.example.invalid', 'root' => 'daten'], 'sftp::alice@sftp.example.invalid//daten/'],
			'SMB' => [SMB::class, $account + ['host' => 'smb.example.invalid', 'share' => 'daten', 'root' => ''], 'smb::alice@smb.example.invalid//daten//'],
		];
	}

	/**
	 * @dataProvider storageProvider
	 */
	public function testOwnMountGetsAStorageIdWithItsOwner(string $class, array $params, ?string $sharedId): void {
		$shared = new $class($params);
		$anna = new $class($params);
		PersonalStorageId::apply($anna, 'anna');
		$ben = new $class($params);
		PersonalStorageId::apply($ben, 'ben');

		if ($sharedId !== null) {
			$this->assertSame($sharedId, $shared->getId(), 'ohne Besitzer bleibt die ID, wie sie war');
		}
		$this->assertSame('personal::anna::' . $shared->getId(), $anna->getId());
		$this->assertNotSame($anna->getId(), $ben->getId());
	}

	public function testMountOfTheAdministrationKeepsItsId(): void {
		$params = ['user' => 'alice', 'password' => 'geheim', 'host' => 'smb.example.invalid', 'share' => 'daten', 'root' => ''];
		$storage = new SMB($params);
		PersonalStorageId::apply($storage, '');

		$this->assertSame('smb::alice@smb.example.invalid//daten//', $storage->getId());
	}

	public function testCollaborativeSmbSharesItsFileCacheOnPurpose(): void {
		// Nur für die Verwaltung: ein Dateicache für alle, das Dienstkonto liest ein
		$params = ['user' => 'alice', 'password' => 'geheim', 'host' => 'smb.example.invalid', 'share' => 'daten', 'root' => '',
			'service-account' => 'dienst', 'service-account-password' => 'geheim'];
		$storage = new SMB2($params);
		PersonalStorageId::apply($storage, 'anna');

		$this->assertStringStartsWith('smb2::', $storage->getId());
	}
}
