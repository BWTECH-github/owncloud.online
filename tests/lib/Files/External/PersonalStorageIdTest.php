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
use OC\Files\External\ConfigAdapter;
use OC\Files\External\LegacyUtil;
use OC\Files\External\PersonalStorageId;
use OC\Files\External\Service\DBConfigService;
use OC\Files\External\Service\UserGlobalStoragesService;
use OC\Files\External\Service\UserStoragesService;
use OC\Files\External\StorageConfig;
use OC\Files\Filesystem;
use OC\Files\View;
use OCP\Files\External\Auth\AuthMechanism;
use OCP\Files\External\Backend\Backend;
use OCP\Files\External\IStorageConfig;

/**
 * Eigene Einhängungen der Benutzer und der Dateicache. Der Kern liefert Namen,
 * Größen und Zeiten aus dem Dateicache, ohne den fremden Dienst zu fragen („nie
 * auf Änderungen prüfen“, Suche), und der Dateicache hängt an der Speicher-ID.
 * Nennt die nur das Konto am fremden Dienst, öffnet eine eigene Einhängung mit
 * fremdem Kontonamen und falschem Kennwort den Dateicache der anderen - und ihr
 * Löschen entfernt ihn. Der Dienst hier ist nicht erreichbar: Was die Tests
 * sehen, kommt aus dem Dateicache.
 *
 * @group DB
 */
class PersonalStorageIdTest extends \Test\TestCase {
	private const HOST = 'dav.cache-test.invalid';
	private const ACCOUNT = 'alice';
	private const A = 'cache-konto-a';
	private const B = 'cache-konto-b';
	/** Speicherart für diese Tests: WebDAV des Kerns, auch ohne die App files_external */
	private const BACKEND = 'personalid_test_dav';
	private const OTHER_BACKEND = 'personalid_test_other';

	private int $configId = 990100;
	/** @var int[] */
	private array $mountIds = [];

	protected function setUp(): void {
		parent::setUp();
		$backends = \OC::$server->getStoragesBackendService();
		foreach ([self::BACKEND => '\OC\Files\Storage\DAV', self::OTHER_BACKEND => '\OC\Files\Storage\Temporary'] as $identifier => $class) {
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
		$this->removeStorages();
	}

	protected function tearDown(): void {
		self::logout();
		$mounts = new DBConfigService(\OC::$server->getDatabaseConnection(), \OC::$server->getCrypto());
		foreach ($this->mountIds as $mountId) {
			$mounts->removeMount($mountId);
		}
		$this->removeStorages();
		foreach ([self::A, self::B] as $userId) {
			\OC::$server->getUserManager()->get($userId)?->delete();
		}
		parent::tearDown();
	}

	private function removeStorages(): void {
		Storage::remove($this->sharedId());
		foreach ([self::A, self::B] as $userId) {
			Storage::remove('personal::' . $userId . '::' . $this->sharedId());
		}
	}

	private function sharedId(): string {
		return 'webdav::' . self::ACCOUNT . '@' . self::HOST . '//daten/';
	}

	private function numericId(string $storageId): ?int {
		$query = \OC::$server->getDatabaseConnection()->getQueryBuilder();
		$query->select('numeric_id')->from('storages')
			->where($query->expr()->eq('id', $query->createNamedParameter(Storage::adjustStorageId($storageId))));
		$result = $query->execute();
		$numericId = $result->fetchOne();
		$result->free();
		return $numericId === false ? null : (int)$numericId;
	}

	private function options(string $password): array {
		return ['host' => self::HOST, 'root' => 'daten', 'secure' => true, 'user' => self::ACCOUNT, 'password' => $password];
	}

	/** Einhängung der Verwaltung (ohne Besitzer) oder eigene Einhängung von $owner */
	private function config(?string $owner, string $password, $auth = 'password::password', string $backend = self::BACKEND): StorageConfig {
		$backends = \OC::$server->getStoragesBackendService();
		$config = new StorageConfig(++$this->configId);
		$config->setMountPoint('/Laufwerk');
		$config->setBackend($backends->getBackend($backend));
		$config->setAuthMechanism(\is_string($auth) ? $backends->getAuthMechanism($auth) : $auth);
		$config->setBackendOptions($this->options($password));
		$config->setMountOptions(['filesystem_check_changes' => 0]);
		$config->setType($owner === null ? IStorageConfig::MOUNT_TYPE_ADMIN : IStorageConfig::MOUNT_TYPE_PERSONAl);
		if ($owner !== null) {
			$config->setApplicableUsers([$owner]);
		}
		return $config;
	}

	/**
	 * Einhängungen, wie der Kern sie für $userId aufbaut.
	 *
	 * @param StorageConfig[] $global
	 * @param StorageConfig[] $personal
	 * @return \OCP\Files\Mount\IMountPoint[]
	 */
	private function mounts(string $userId, array $global, array $personal): array {
		$userService = $this->createMock(UserStoragesService::class);
		$userService->method('getStorages')->willReturn($personal);
		$globalService = $this->createMock(UserGlobalStoragesService::class);
		$globalService->method('getUniqueStorages')->willReturn($global);
		$adapter = new ConfigAdapter(\OC::$server->getConfig(), $userService, $globalService, \OC::$server->getSession());

		return $adapter->getMountsForUser(\OC::$server->getUserManager()->get($userId), Filesystem::getLoader());
	}

	/** Der fremde Dienst ist eingelesen: zwei Dateien stehen im Dateicache dieser Einhängung */
	private function scan(string $userId, array $global, array $personal): void {
		$cache = $this->mounts($userId, $global, $personal)['/Laufwerk']->getStorage()->getCache();
		$entry = ['mtime' => 1790000000, 'storage_mtime' => 1790000000, 'permissions' => 31];
		$cache->put('', $entry + ['mimetype' => 'httpd/unix-directory', 'size' => 4096, 'etag' => 'wurzel']);
		$cache->put('gehalt.xlsx', $entry + ['mimetype' => 'application/octet-stream', 'size' => 2048, 'etag' => 'e1']);
		$cache->put('kuendigung.docx', $entry + ['mimetype' => 'application/octet-stream', 'size' => 2048, 'etag' => 'e2']);
	}

	/**
	 * Was $userId unter /Laufwerk sieht und findet; die Einhängung hat „nie auf
	 * Änderungen prüfen“ gewählt.
	 *
	 * @return array{listing: string[], search: string[]}
	 */
	private function seenBy(string $userId, array $global, array $personal): array {
		self::loginAsUser($userId);
		foreach ($this->mounts($userId, $global, $personal) as $mount) {
			Filesystem::getMountManager()->addMount($mount);
		}
		$view = new View('/' . $userId . '/files');
		$names = static fn (array $infos): array => \array_values(\array_map(static fn ($info) => $info->getName(), $infos));
		try {
			$listing = $names($view->getDirectoryContent('/Laufwerk'));
		} catch (\Exception $e) {
			// Ohne Eintrag im eigenen Dateicache fragt der Kern den Dienst, und der ist nicht erreichbar
			$listing = [];
		}
		$seen = ['listing' => $listing, 'search' => $names($view->search('gehalt'))];
		self::logout();

		return $seen;
	}

	public function testOwnMountWithAForeignAccountShowsNothingFromTheFileCacheOfAnAdminMount(): void {
		$this->scan(self::A, [$this->config(null, 'richtig')], []);

		// Konto B trägt dasselbe Konto mit falschem Kennwort in eine eigene Einhängung ein
		$seen = $this->seenBy(self::B, [], [$this->config(self::B, 'falsch')]);

		$this->assertSame(['listing' => [], 'search' => []], $seen);
	}

	public function testOwnMountShowsNothingFromTheFileCacheOfAnotherUsersOwnMount(): void {
		$this->scan(self::A, [], [$this->config(self::A, 'richtig')]);

		$seen = $this->seenBy(self::B, [], [$this->config(self::B, 'falsch')]);

		$this->assertSame(['listing' => [], 'search' => []], $seen);
	}

	public function testOwnerStillSeesHisOwnFileCache(): void {
		$this->scan(self::A, [], [$this->config(self::A, 'richtig')]);

		$seen = $this->seenBy(self::A, [], [$this->config(self::A, 'richtig')]);

		$this->assertSame(['gehalt.xlsx', 'kuendigung.docx'], $seen['listing']);
		$this->assertSame(['gehalt.xlsx'], $seen['search']);
	}

	public function testAdminMountKeepsOneFileCacheForAllUsers(): void {
		// Von der Verwaltung hinterlegte Anmeldedaten gelten für alle: ein gemeinsamer Dateicache, wie bisher
		$this->scan(self::A, [$this->config(null, 'richtig')], []);

		$seen = $this->seenBy(self::B, [$this->config(null, 'richtig')], []);

		$this->assertSame(['gehalt.xlsx', 'kuendigung.docx'], $seen['listing']);
	}

	public function testOwnMountGetsAStorageIdWithItsOwner(): void {
		$storage = $this->mounts(self::B, [], [$this->config(self::B, 'falsch')])['/Laufwerk']->getStorage();

		$this->assertSame('personal::' . self::B . '::' . $this->sharedId(), $storage->getId());
		$this->assertSame($storage->getId(), PersonalStorageId::idFor(self::B, $this->sharedId()));
	}

	public function testAccountTakenFromTheLogonKeepsTheSharedStorageId(): void {
		// Das Konto ist der Anmeldename: Hier kann niemand ein fremdes eintragen
		$auth = $this->createMock(AuthMechanism::class);
		$auth->method('getIdentifier')->willReturn('password::sessioncredentials');
		$auth->method('wrapStorage')->willReturnArgument(0);

		$storage = $this->mounts(self::B, [], [$this->config(self::B, 'geheim', $auth)])['/Laufwerk']->getStorage();

		$this->assertSame($this->sharedId(), $storage->getId());
	}

	public function testStorageClassesOfAppsAreLeftAlone(): void {
		// Speicherklassen von Apps (etwa wnd, files_external_s3) regeln ihre Speicher-ID selbst
		$storage = $this->mounts(self::B, [], [$this->config(self::B, 'geheim', 'password::password', self::OTHER_BACKEND)])['/Laufwerk']->getStorage();

		$this->assertStringStartsWith('local::', $storage->getId());
	}

	public function testOwnerCannotLookLikeAnotherOne(): void {
		$this->assertNotSame(PersonalStorageId::idFor('a::b', 'c'), PersonalStorageId::idFor('a', 'b::c'));
		$this->assertStringStartsWith('personal::', PersonalStorageId::idFor('a', 'smb::alice@host//daten/'));
	}

	public function testRemovingAnOwnMountLeavesTheFileCacheOfTheAdminMount(): void {
		$this->scan(self::A, [$this->config(null, 'richtig')], []);
		$numericId = $this->numericId($this->sharedId());
		$this->assertNotNull($numericId);
		// Konto B legt eine eigene Einhängung mit demselben Konto an und löscht sie wieder
		$service = \OC::$server->getUserStoragesService();
		$service->setUser(\OC::$server->getUserManager()->get(self::B));
		$own = $service->addStorage($service->createStorage('/Laufwerk', self::BACKEND, 'password::password', $this->options('falsch')));
		$this->mountIds[] = $own->getId();

		$service->removeStorage($own->getId());
		$service->resetUser();

		$this->assertSame($numericId, $this->numericId($this->sharedId()), 'der Dateicache der Verwaltung bleibt');
		$cache = $this->mounts(self::A, [$this->config(null, 'richtig')], [])['/Laufwerk']->getStorage()->getCache();
		$this->assertTrue($cache->inCache('gehalt.xlsx'));
	}

	public function testStatusCheckOfAnOwnMountLeavesTheAvailabilityOfTheAdminMount(): void {
		$this->scan(self::A, [$this->config(null, 'richtig')], []);
		$available = static fn (string $id): ?bool => Storage::getStorageById(Storage::adjustStorageId($id)) === null
			? null
			: (int)Storage::getStorageById(Storage::adjustStorageId($id))['available'] === 1;
		$this->assertTrue($available($this->sharedId()));

		// Prüfung in den Einstellungen von Konto B: Der Dienst lehnt ab bzw. ist nicht erreichbar
		try {
			LegacyUtil::getBackendStatus('\OC\Files\Storage\DAV', $this->options('falsch'), false, false, self::B);
		} catch (\Exception $e) {
			// der Dienst ist nicht erreichbar
		}

		$this->assertTrue($available($this->sharedId()), 'die Einhängung der Verwaltung bleibt erreichbar');
		$this->assertFalse($available('personal::' . self::B . '::' . $this->sharedId()), 'gemerkt ist der Ausfall bei Konto B');
	}
}
