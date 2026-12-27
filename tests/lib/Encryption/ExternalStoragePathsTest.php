<?php
/**
 * @copyright Copyright (c) 2026, BW-Tech GmbH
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

namespace Test\Encryption;

use OC\Encryption\File;
use OC\Encryption\Util;
use OC\Files\External\PersonalMount;
use OC\Files\External\Service\GlobalStoragesService;
use OC\Files\External\StorageConfig;
use OC\Files\Filesystem;
use OC\Files\Mount\MountPoint;
use OC\Files\Storage\Home;
use OC\Files\Storage\Temporary;
use OC\Files\View;
use OC\Group\Manager as GroupManager;
use OC\User\Manager as UserManager;
use OCA\Files_Sharing\SharedStorage;
use OCP\App\IAppManager;
use OCP\Files\External\Auth\AuthMechanism;
use OCP\Files\External\Backend\Backend;
use OCP\Files\Node;
use OCP\IConfig;
use OCP\Share\IShare;
use PHPUnit\Framework\MockObject\MockObject;
use Test\TestCase;
use Test\Traits\UserTrait;

/**
 * Welche Dateien liegen auf einem externen Speicher, und wessen Schlüssel sind das?
 *
 * @group DB
 *
 * @package Test\Encryption
 */
class ExternalStoragePathsTest extends TestCase {
	use UserTrait;

	/** @var Util */
	private $util;

	protected function setUp(): void {
		parent::setUp();
		foreach (['anna', 'bernd', 'carla'] as $user) {
			$this->createUser($user, $user);
		}
		// lädt beim ersten Aufruf die Apps, danach gibt es nur noch die eine
		Filesystem::getMountManager();
		$appManager = $this->createMock(IAppManager::class);
		$appManager->method('isEnabledForUser')->willReturnCallback(static function ($app) {
			return $app === 'files_external';
		});
		$this->overwriteService('AppManager', $appManager);
		$this->mockSystemMounts([]);

		$groupManager = $this->createMock(GroupManager::class);
		$groupManager->method('isInGroup')->willReturnCallback(static function ($user, $group) {
			return $user === 'bernd' && $group === 'chefs';
		});
		$this->util = new Util(new View(), $this->createMock(UserManager::class), $groupManager, $this->createMock(IConfig::class));
	}

	protected function tearDown(): void {
		$this->restoreService('GlobalStoragesService');
		$this->restoreService('AppManager');
		Filesystem::tearDown();
		parent::tearDown();
	}

	/**
	 * @param array $mounts Name, Anmeldeart, Einstellungen, Benutzer, Gruppen
	 */
	private function mockSystemMounts(array $mounts): void {
		$storages = [];
		foreach ($mounts as $mount) {
			[$name, $authMechanism, $options, $users, $groups] = $mount + [1 => 'password::password', 2 => [], 3 => [], 4 => []];
			$storage = new StorageConfig(\count($storages) + 1);
			$storage->setMountPoint($name);
			$auth = $this->createMock(AuthMechanism::class);
			$auth->method('getIdentifier')->willReturn($authMechanism);
			$storage->setAuthMechanism($auth);
			$storage->setBackend($this->createMock(Backend::class));
			$storage->setBackendOptions($options);
			$storage->setApplicableUsers($users);
			$storage->setApplicableGroups($groups);
			$storages[] = $storage;
		}
		$service = $this->createMock(GlobalStoragesService::class);
		$service->method('getStorages')->willReturn($storages);
		$this->restoreService('GlobalStoragesService');
		$this->overwriteService('GlobalStoragesService', $service);
	}

	/**
	 * @return MockObject der eingehängte Speicher
	 */
	private function mount(string $path, string $class = MountPoint::class, string $storageClass = Temporary::class): MockObject {
		$storage = $this->createMock($storageClass);
		$storage->method('instanceOfStorage')->willReturnCallback(static function ($class) use ($storageClass) {
			return \is_a($storageClass, $class, true);
		});
		$storage->method('getOwner')->willReturn(\explode('/', $path)[1]);
		$mount = $this->createMock($class);
		$mount->method('getMountPoint')->willReturn($path);
		$mount->method('getInternalPath')->willReturnCallback(static function ($file) use ($path) {
			return \substr($file, \strlen($path));
		});
		$mount->method('getStorage')->willReturn($storage);
		Filesystem::getMountManager()->addMount($mount);
		return $storage;
	}

	public function dataPathsOfSharedFiles() {
		return [
			'folder of the owner' => ['/anna/files/Ordner', 'files/Ordner', 'plan.txt', '/files/Ordner/plan.txt'],
			'folder on an external storage' => ['/anna/files/Daten/Ordner', 'Ordner', 'plan.txt', '/files/Daten/Ordner/plan.txt'],
			'whole external storage' => ['/anna/files/Daten', '', 'plan.txt', '/files/Daten/plan.txt'],
			'file on an external storage' => ['/anna/files/Daten/plan.txt', 'plan.txt', '', '/files/Daten/plan.txt'],
		];
	}

	/**
	 * Holt sich der Empfänger eine Datei aus der Freigabe zu sich nach Hause, sucht er ihre Schlüssel beim Besitzer.
	 *
	 * @dataProvider dataPathsOfSharedFiles
	 */
	public function testPathOfSharedFile(string $path, string $internalPath, string $file, string $expected) {
		$node = $this->createMock(Node::class);
		$node->method('getPath')->willReturn($path);
		$node->method('getInternalPath')->willReturn($internalPath);
		$share = $this->createMock(IShare::class);
		$share->method('getNode')->willReturn($node);
		$storage = $this->mount('/bernd/files/Geteilt/', MountPoint::class, SharedStorage::class);
		$storage->method('getShare')->willReturn($share);

		$this->assertSame($expected, Filesystem::normalizePath($this->util->getUidAndFilename("/bernd/files/Geteilt/$file")[1]));
	}

	public function dataIsSystemWideMountPoint() {
		return [
			'file on it' => ['/files/Daten/plan.txt', 'anna', true],
			'the storage itself' => ['/files/Daten', 'anna', true],
			'file with a similar name' => ['/files/Datenblatt.txt', 'anna', false],
			'file in a folder with a similar name' => ['/files/Daten alt/plan.txt', 'anna', false],
			'storage in a folder' => ['/files/Projekte/Extern/plan.txt', 'anna', true],
			'folder with a storage in it' => ['/files/Projekte/plan.txt', 'anna', false],
			'version of a file on it' => ['/files_versions/Daten/plan.txt.v1', 'anna', false],
			'storage of a group' => ['/files/Chefs/plan.txt', 'bernd', true],
			'storage of another group' => ['/files/Chefs/plan.txt', 'anna', false],
			'storage of a user' => ['/files/Annas/plan.txt', 'anna', true],
			'storage of another user' => ['/files/Annas/plan.txt', 'bernd', false],
		];
	}

	/**
	 * @dataProvider dataIsSystemWideMountPoint
	 */
	public function testIsSystemWideMountPoint(string $path, string $user, bool $expected) {
		$this->mockSystemMounts([['Daten'], ['Projekte/Extern'], ['Chefs', 3 => [], 4 => ['chefs']], ['Annas', 3 => ['anna']]]);

		$this->assertSame($expected, $this->util->isSystemWideMountPoint($path, $user));
	}

	/**
	 * Der gemeinsame Bereich ist nur für Speicher des Administrators da, auch wenn es einen mit demselben Namen gibt.
	 */
	public function testOwnFilesAndStoragesAreNotSystemWide() {
		$this->mockSystemMounts([['Daten'], ['Projekte']]);
		$this->mount('/anna/', MountPoint::class, Home::class);
		$this->mount('/anna/files/Projekte/', PersonalMount::class);
		$this->mount('/bernd/files/Projekte/');

		$this->assertFalse($this->util->isSystemWideMountPoint('/files/Daten/plan.txt', 'anna'));
		$this->assertFalse($this->util->isSystemWideMountPoint('/files/Projekte/plan.txt', 'anna'));
		$this->assertTrue($this->util->isSystemWideMountPoint('/files/Projekte/plan.txt', 'bernd'));
		$this->assertFalse($this->util->isPathAmbiguous('/files/Projekte/plan.txt', 'anna'));
	}

	public function dataIsPathAmbiguous() {
		return [
			'one storage, one login' => [[['Daten']], false],
			'no login' => [[['Daten', 'null::null']], false],
			'every user has a login of their own' => [[['Daten', 'password::sessioncredentials']], true],
			'unknown kind of login' => [[['Daten', 'app::something']], true],
			'every user has a folder of their own' => [[['Daten', 'password::password', ['host' => 'fs', 'root' => 'home/$user']]], true],
			'two storages with this name' => [[['Daten', 3 => ['anna']], ['Daten', 3 => ['bernd']]], true],
			'another storage in it' => [[['Daten'], ['Daten/Akten/Alt', 3 => ['bernd']]], true],
			'in another storage' => [[['Daten/Akten'], ['Daten', 3 => ['bernd']]], true],
			'other names' => [[['Daten'], ['Daten alt', 'password::sessioncredentials'], ['Heim', 'password::sessioncredentials'], ['Daten/Bilder']], false],
			'not for this user' => [[['Daten', 'password::sessioncredentials', 3 => ['bernd']]], false],
			'none' => [[], false],
		];
	}

	/**
	 * @dataProvider dataIsPathAmbiguous
	 */
	public function testIsPathAmbiguous(array $mounts, bool $expected) {
		$mounts = \array_map(static function ($mount) {
			return $mount + [1 => 'password::password', 2 => []];
		}, $mounts);
		$this->mockSystemMounts($mounts);

		$this->assertSame($expected, $this->util->isPathAmbiguous('/files/Daten/Akten', 'anna'));
	}

	/**
	 * Bis 11.1.4 landeten manche Schlüssel im falschen Bereich. null steht für den gemeinsamen.
	 */
	public function testGetFormerKeyOwners() {
		$this->mockSystemMounts([['Daten']]);
		$this->mount('/anna/', MountPoint::class, Home::class);
		$this->mount('/anna/files/Daten/');
		$this->mount('/anna/files/Eigener/', PersonalMount::class);
		$getOwners = function (string $path, ?string $user): array {
			return \iterator_to_array($this->util->getFormerKeyOwners($path, $user), false);
		};

		$this->assertSame([null], $getOwners('/anna/files/Datenblatt.txt', 'bernd'));
		$this->assertSame(['anna', 'bernd'], $getOwners('/anna/files/Daten/plan.txt', 'bernd'));
		$this->assertSame(['anna'], $getOwners('/anna/files/Daten/plan.txt', 'anna'));
		$this->assertSame([null, 'bernd'], $getOwners('/anna/files/Eigener/plan.txt', 'bernd'));
		$this->assertSame([null], $getOwners('/anna/files/Eigener/plan.txt', null));
		$this->assertSame([], $getOwners('/anna/files_versions/Datenblatt.txt.v1', 'anna'));
	}

	/**
	 * Wer den Speicher „Daten“ hat, darf deshalb nicht auch „Datenblatt.txt“ lesen.
	 */
	public function testAccessListOfAFileWithASimilarName() {
		$this->mockSystemMounts([['Daten', 3 => ['bernd']]]);
		self::loginAsUser('anna');
		$view = new View('/anna/files');
		$view->file_put_contents('Datenblatt.txt', 'content');

		$this->assertSame(['users' => ['anna'], 'public' => false], (new File($this->util))->getAccessList('/anna/files/Datenblatt.txt'));
	}

	public function testContainsPersonalMount() {
		$this->mount('/anna/files/Projekte/Extern/', PersonalMount::class);
		$this->mount('/anna/files/Bilder/Chefs/');

		$this->assertTrue($this->util->containsPersonalMount('/anna/files/Projekte'));
		$this->assertFalse($this->util->containsPersonalMount('/anna/files/Projekte/Extern'));
		$this->assertFalse($this->util->containsPersonalMount('/anna/files/Projekt'));
		$this->assertFalse($this->util->containsPersonalMount('/anna/files/Bilder'));
	}
}
