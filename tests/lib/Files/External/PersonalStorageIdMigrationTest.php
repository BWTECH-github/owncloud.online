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

namespace Test\Files\External;

use OC\Files\Cache\Storage;
use OC\Files\External\PersonalStorageId;
use OC\Files\External\PersonalStorageIdMigration;
use OC\Files\External\Service\DBConfigService;
use OC\Files\Storage\Temporary;
use OCP\Files\External\Auth\AuthMechanism;
use OCP\Files\External\Backend\Backend;
use OCP\ILogger;
use OCP\Migration\IOutput;

/**
 * Speicherklasse einer App, die ihre Speicher-ID selbst regelt - wie wnd und
 * files_external_s3, deren eigene Einhängungen schon eine ID mit Besitzer tragen.
 */
class StorageWithItsOwnId extends Temporary {
	public function getId() {
		return 'amazon_user::cache-konto-a::kennung-test-bucket@s3.example:443';
	}
}

/**
 * Übernahme des Dateicaches bestehender eigener Einhängungen unter die
 * Speicher-ID mit der Kennung ihres Besitzers: gegen die echten Tabellen der
 * Einhängungen, oc_storages und oc_mounts.
 *
 * @group DB
 */
class PersonalStorageIdMigrationTest extends \Test\TestCase {
	private const HOST = 'dav.kennung-test.invalid';
	private const A = 'cache-konto-a';
	private const B = 'cache-konto-b';
	private const BACKEND = 'personalid_test_dav';
	private const APP_BACKEND = 'personalid_test_app';

	private DBConfigService $mounts;
	/** @var int[] */
	private array $mountIds = [];
	/** @var string[] */
	private array $storageIds = [];
	/** @var string[] */
	private array $warnings = [];

	protected function setUp(): void {
		parent::setUp();
		$backends = \OC::$server->getStoragesBackendService();
		foreach ([self::BACKEND => '\OC\Files\Storage\DAV', self::APP_BACKEND => StorageWithItsOwnId::class] as $identifier => $class) {
			if ($backends->getBackend($identifier) === null) {
				$backend = new class() extends Backend {
				};
				$backend->setIdentifier($identifier)->setStorageClass($class)->addAuthScheme(AuthMechanism::SCHEME_PASSWORD);
				$backends->registerBackend($backend);
			}
		}
		foreach ([self::A, self::B] as $userId) {
			\OC::$server->getUserManager()->get($userId)?->delete();
			\OC::$server->getUserManager()->createUser($userId, 'Cache-Test-2026!');
		}
		$this->mounts = new DBConfigService(\OC::$server->getDatabaseConnection(), \OC::$server->getCrypto());
	}

	protected function tearDown(): void {
		foreach ($this->mountIds as $mountId) {
			$this->mounts->removeMount($mountId);
		}
		$query = \OC::$server->getDatabaseConnection()->getQueryBuilder();
		$query->delete('mounts')->where($query->expr()->like('mount_point', $query->createNamedParameter('/cache-konto-%')));
		$query->execute();
		foreach (\array_unique($this->storageIds) as $storageId) {
			Storage::remove($storageId);
		}
		foreach ([self::A, self::B] as $userId) {
			\OC::$server->getUserManager()->get($userId)?->delete();
		}
		parent::tearDown();
	}

	/** Einhängung der Verwaltung (ohne Besitzer) oder eigene Einhängung von $owner */
	private function addMount(?string $owner, string $account = 'alice', string $auth = 'password::password', string $backend = self::BACKEND, string $root = 'daten'): int {
		$type = $owner === null ? DBConfigService::MOUNT_TYPE_ADMIN : DBConfigService::MOUNT_TYPE_PERSONAl;
		$mountId = $this->mounts->addMount('/Laufwerk', $backend, $auth, 100, $type);
		foreach (['host' => self::HOST, 'root' => $root, 'secure' => 'true', 'user' => $account, 'password' => 'geheim'] as $key => $value) {
			$this->mounts->setConfig($mountId, $key, $value);
		}
		if ($owner !== null) {
			$this->mounts->addApplicable($mountId, DBConfigService::APPLICABLE_TYPE_USER, $owner);
		}
		$this->mountIds[] = $mountId;
		return $mountId;
	}

	private function sharedId(string $account = 'alice', string $root = 'daten'): string {
		return 'webdav::' . $account . '@' . self::HOST . '//' . $root . '/';
	}

	private function ownId(string $owner, string $account = 'alice', string $root = 'daten'): string {
		return PersonalStorageId::idFor($owner, $this->sharedId($account, $root));
	}

	/** Speicherzeile anlegen, wie der Kern es beim ersten Zugriff tut */
	private function addStorage(string $storageId): int {
		// Der Kern merkt sich Speicherzeilen je Prozess, auch die eines früheren Tests
		Storage::remove($storageId);
		$this->storageIds[] = $storageId;
		return (new Storage($storageId))->getNumericId();
	}

	private function numericId(string $storageId): ?int {
		$this->storageIds[] = $storageId;
		$query = \OC::$server->getDatabaseConnection()->getQueryBuilder();
		$query->select('numeric_id')->from('storages')
			->where($query->expr()->eq('id', $query->createNamedParameter(Storage::adjustStorageId($storageId))));
		$result = $query->execute();
		$numericId = $result->fetchOne();
		$result->free();
		return $numericId === false ? null : (int)$numericId;
	}

	/** Der Speicher ist laut oc_mounts bei $userId unter $mountPoint eingehängt */
	private function addMountCacheEntry(int $numericId, string $userId, string $mountPoint): void {
		\OC::$server->getDatabaseConnection()->insertIfNotExist('*PREFIX*mounts', [
			'storage_id' => $numericId,
			'root_id' => 990000 + $numericId,
			'user_id' => $userId,
			'mount_point' => '/' . $userId . '/files/' . $mountPoint . '/',
		], ['root_id', 'user_id']);
	}

	private function migrate(): void {
		$logger = $this->createMock(ILogger::class);
		$logger->method('warning')->willReturnCallback(function ($message) {
			$this->warnings[] = $message;
		});
		(new PersonalStorageIdMigration(
			\OC::$server->getDatabaseConnection(),
			$this->mounts,
			\OC::$server->getStoragesBackendService(),
			\OC::$server->getUserManager(),
			$logger
		))->run($this->createMock(IOutput::class));
	}

	public function testOwnMountTakesItsFileCacheAlong(): void {
		$this->addMount(self::A);
		$numericId = $this->addStorage($this->sharedId());
		$this->addMountCacheEntry($numericId, self::A, 'Laufwerk');

		$this->migrate();

		$this->assertSame($numericId, $this->numericId($this->ownId(self::A)), 'Datei-IDs, Freigaben und Tags hängen an der numeric_id');
		$this->assertNull($this->numericId($this->sharedId()));
		$this->assertSame([], $this->warnings);
	}

	public function testAdminMountKeepsTheFileCacheItSharedWithAnOwnMount(): void {
		$own = $this->addMount(self::B);
		$admin = $this->addMount(null);
		$numericId = $this->addStorage($this->sharedId());

		$this->migrate();

		$this->assertSame($numericId, $this->numericId($this->sharedId()));
		$this->assertNull($this->numericId($this->ownId(self::B)), 'die eigene Einhängung beginnt leer');
		$this->assertCount(1, $this->warnings);
		$this->assertStringContainsString('admin mount ' . $admin, $this->warnings[0]);
		$this->assertStringContainsString((string)$own, $this->warnings[0]);
	}

	public function testFileCacheMountedElsewhereStaysWhereItIs(): void {
		// Etwa eine Einhängung der Verwaltung mit „$user“ oder den Anmeldedaten der Anmeldung:
		// Ihre ID lässt sich nicht berechnen, oc_mounts kennt ihre Benutzer
		$this->addMount(self::B);
		$numericId = $this->addStorage($this->sharedId());
		$this->addMountCacheEntry($numericId, self::A, 'Team');

		$this->migrate();

		$this->assertSame($numericId, $this->numericId($this->sharedId()));
		$this->assertNull($this->numericId($this->ownId(self::B)));
		$this->assertCount(1, $this->warnings);
		$this->assertStringContainsString('/' . self::A . '/files/Team/', $this->warnings[0]);
	}

	public function testOldestOwnMountKeepsTheFileCacheSharedByOwnMounts(): void {
		$oldest = $this->addMount(self::A);
		$younger = $this->addMount(self::B);
		$numericId = $this->addStorage($this->sharedId());
		$this->addMountCacheEntry($numericId, self::A, 'Laufwerk');
		$this->addMountCacheEntry($numericId, self::B, 'Laufwerk');

		$this->migrate();

		$this->assertSame($numericId, $this->numericId($this->ownId(self::A)));
		$this->assertNull($this->numericId($this->ownId(self::B)), 'die jüngere Einhängung beginnt leer');
		$this->assertNull($this->numericId($this->sharedId()));
		$this->assertCount(1, $this->warnings);
		$this->assertStringContainsString($oldest . ' (' . self::A . ')', $this->warnings[0]);
		$this->assertStringContainsString($younger . ' (' . self::B . ')', $this->warnings[0]);
	}

	public function testSecondRunChangesNothing(): void {
		$this->addMount(self::A);
		$this->addMount(self::B);
		$numericId = $this->addStorage($this->sharedId());
		$this->migrate();
		$this->warnings = [];
		// Die jüngere Einhängung hat inzwischen ihren eigenen, leeren Speicher
		$younger = $this->addStorage($this->ownId(self::B));

		$this->migrate();

		$this->assertSame($numericId, $this->numericId($this->ownId(self::A)));
		$this->assertSame($younger, $this->numericId($this->ownId(self::B)));
		$this->assertNull($this->numericId($this->sharedId()));
		$this->assertSame([], $this->warnings);
	}

	public function testExistingNewIdIsNeverOverwritten(): void {
		$this->addMount(self::A);
		$shared = $this->addStorage($this->sharedId());
		$current = $this->addStorage($this->ownId(self::A));

		$this->migrate();

		$this->assertSame($current, $this->numericId($this->ownId(self::A)));
		$this->assertSame($shared, $this->numericId($this->sharedId()));
		$this->assertCount(1, $this->warnings);
	}

	public function testAccountTakenFromTheLogonIsLeftAlone(): void {
		$this->addMount(self::A, 'alice', 'password::sessioncredentials');
		$numericId = $this->addStorage($this->sharedId());

		$this->migrate();

		$this->assertSame($numericId, $this->numericId($this->sharedId()));
		$this->assertNull($this->numericId($this->ownId(self::A)));
		$this->assertSame([], $this->warnings);
	}

	public function testAdminMountsAreLeftAlone(): void {
		$this->addMount(null);
		$numericId = $this->addStorage($this->sharedId());

		$this->migrate();

		$this->assertSame($numericId, $this->numericId($this->sharedId()));
		$this->assertSame([], $this->warnings);
	}

	public function testStorageClassesOfAppsAreNotRenamedAgain(): void {
		// wnd 2.0.14 und files_external_s3 3.0.2 haben ihre eigenen Einhängungen schon umbenannt
		$this->addMount(self::A, 'alice', 'password::password', self::APP_BACKEND);
		$appId = (new StorageWithItsOwnId([]))->getId();
		$numericId = $this->addStorage($appId);

		$this->migrate();

		$this->assertSame($numericId, $this->numericId($appId));
		$this->assertNull($this->numericId(PersonalStorageId::idFor(self::A, $appId)));
		$this->assertSame([], $this->warnings);
	}

	public function testUserPlaceholderStandsForTheOwner(): void {
		$this->addMount(self::A, 'alice', 'password::password', self::BACKEND, 'home/$user');
		$numericId = $this->addStorage($this->sharedId('alice', 'home/' . self::A));

		$this->migrate();

		$this->assertSame($numericId, $this->numericId($this->ownId(self::A, 'alice', 'home/' . self::A)));
	}

	public function testMountOfADeletedUserIsSkipped(): void {
		$this->addMount('cache-konto-geloescht');
		$numericId = $this->addStorage($this->sharedId());

		$this->migrate();

		$this->assertSame($numericId, $this->numericId($this->sharedId()));
		$this->assertSame([], $this->warnings);
	}
}
