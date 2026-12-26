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
use OC\Files\Filesystem;
use OC\Files\Mount\MountPoint;
use OC\Files\Storage\Temporary;
use OC\Share20\DefaultShareProvider;
use OCP\Constants;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\Files\Config\IMountProvider;
use OCP\Files\External\Auth\AuthMechanism;
use OCP\Files\External\Backend\Backend;
use OCP\Files\Node;
use OCP\Files\Storage\IStorageFactory;
use OCP\ILogger;
use OCP\IUser;
use OCP\Migration\IOutput;
use OCP\Share;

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
 * Speicher mit echten Dateien unter der ID, die sich eine eigene Einhängung vor
 * dem Update mit jeder Einhängung desselben Kontos am fremden Dienst teilte.
 */
class StorageUnderTheSharedId extends Temporary {
	/** @var string */
	private $id;

	public function __construct($arguments) {
		parent::__construct($arguments);
		$this->id = $arguments['id'];
	}

	public function getId() {
		return $this->id;
	}
}

/** Speicher, der sich hier nicht bauen lässt, etwa weil PHP eine Erweiterung fehlt */
class StorageThatCannotBeBuilt extends Temporary {
	public function __construct($arguments) {
		throw new \Exception('php-smbclient is missing');
	}
}

/**
 * Übernahme des Dateicaches bestehender eigener Einhängungen unter die
 * Speicher-ID mit der Kennung ihres Besitzers: gegen die echten Tabellen der
 * Einhängungen, oc_storages, oc_filecache, oc_mounts und oc_share.
 *
 * @group DB
 */
class PersonalStorageIdMigrationTest extends \Test\TestCase {
	private const HOST = 'dav.kennung-test.invalid';
	private const A = 'cache-konto-a';
	private const B = 'cache-konto-b';
	private const C = 'cache-konto-c';
	private const GROUP = 'cache-gruppe';
	private const BACKEND = 'personalid_test_dav';
	private const APP_BACKEND = 'personalid_test_app';
	private const BROKEN_BACKEND = 'personalid_test_broken';
	private const LOGON = 'password::sessioncredentials';

	private DBConfigService $mounts;
	/** @var int[] */
	private array $mountIds = [];
	/** @var string[] */
	private array $storageIds = [];
	/** @var string[] */
	private array $warnings = [];
	/** @var IMountProvider[]|null Anbieter von Einhängungen, die der Kern vor dem Test kannte */
	private ?array $mountProviders = null;

	protected function setUp(): void {
		parent::setUp();
		$backends = \OC::$server->getStoragesBackendService();
		$classes = [
			self::BACKEND => '\OC\Files\Storage\DAV',
			self::APP_BACKEND => StorageWithItsOwnId::class,
			self::BROKEN_BACKEND => StorageThatCannotBeBuilt::class,
		];
		foreach ($classes as $identifier => $class) {
			if ($backends->getBackend($identifier) === null) {
				$backend = new class() extends Backend {
				};
				$backend->setIdentifier($identifier)->setStorageClass($class)->addAuthScheme(AuthMechanism::SCHEME_PASSWORD);
				$backends->registerBackend($backend);
			}
		}
		foreach ([self::A, self::B, self::C] as $userId) {
			\OC::$server->getUserManager()->get($userId)?->delete();
			\OC::$server->getUserManager()->createUser($userId, 'Cache-Test-2026!');
		}
		$this->mounts = new DBConfigService(\OC::$server->getDatabaseConnection(), \OC::$server->getCrypto());
	}

	protected function tearDown(): void {
		self::logout();
		if ($this->mountProviders !== null) {
			self::invokePrivate(\OC::$server->getMountProviderCollection(), 'providers', [$this->mountProviders]);
		}
		foreach ($this->mountIds as $mountId) {
			$this->mounts->removeMount($mountId);
		}
		$query = \OC::$server->getDatabaseConnection()->getQueryBuilder();
		$query->delete('mounts')->where($query->expr()->like('mount_point', $query->createNamedParameter('/cache-konto-%')));
		$query->execute();
		$query = \OC::$server->getDatabaseConnection()->getQueryBuilder();
		$query->delete('share')->where($query->expr()->like('uid_owner', $query->createNamedParameter('cache-konto-%')));
		$query->execute();
		// Auch ein Test, der vor seinen Prüfungen abbricht, hinterlässt dem nächsten keine umbenannte Speicherzeile
		foreach ([self::A, self::B, self::C] as $userId) {
			$this->storageIds[] = $this->ownId($userId);
		}
		foreach (\array_unique($this->storageIds) as $storageId) {
			Storage::remove($storageId);
		}
		\OC::$server->getGroupManager()->get(self::GROUP)?->delete();
		foreach ([self::A, self::B, self::C] as $userId) {
			\OC::$server->getUserManager()->get($userId)?->delete();
		}
		parent::tearDown();
	}

	/** Einhängung der Verwaltung (ohne Besitzer) oder eigene Einhängung von $owner */
	private function addMount(?string $owner, string $account = 'alice', string $auth = 'password::password', string $backend = self::BACKEND, string $root = 'daten', string $mountPoint = '/Laufwerk'): int {
		$type = $owner === null ? DBConfigService::MOUNT_TYPE_ADMIN : DBConfigService::MOUNT_TYPE_PERSONAl;
		$mountId = $this->mounts->addMount($mountPoint, $backend, $auth, 100, $type);
		foreach (['host' => self::HOST, 'root' => $root, 'secure' => 'true', 'user' => $account, 'password' => 'geheim'] as $key => $value) {
			$this->mounts->setConfig($mountId, $key, $value);
		}
		if ($owner !== null) {
			$this->mounts->addApplicable($mountId, DBConfigService::APPLICABLE_TYPE_USER, $owner);
		}
		$this->mountIds[] = $mountId;
		return $mountId;
	}

	/**
	 * Einhängung der Verwaltung mit den Anmeldedaten der Anmeldung: Ihre
	 * Speicher-ID kennt erst die Anfrage des angemeldeten Benutzers
	 */
	private function addLogonMount(string $mountPoint, int $applicableType = DBConfigService::APPLICABLE_TYPE_GLOBAL, ?string $applicable = null): void {
		$mountId = $this->addMount(null, 'alice', self::LOGON, self::BACKEND, 'daten', $mountPoint);
		$this->mounts->addApplicable($mountId, $applicableType, $applicable);
	}

	private function sharedId(string $account = 'alice', string $root = 'daten'): string {
		return 'webdav::' . $account . '@' . self::HOST . '//' . $root . '/';
	}

	private function ownId(string $owner, string $account = 'alice', string $root = 'daten'): string {
		return PersonalStorageId::idFor($owner, $this->sharedId($account, $root));
	}

	/** Speicherzeile und Wurzel im Dateicache anlegen, wie der Kern es beim ersten Zugriff tut */
	private function addStorage(string $storageId, bool $scanned = true): int {
		// Der Kern merkt sich Speicherzeilen je Prozess, auch die eines früheren Tests
		Storage::remove($storageId);
		$this->storageIds[] = $storageId;
		$numericId = (new Storage($storageId))->getNumericId();
		if ($scanned) {
			$query = \OC::$server->getDatabaseConnection()->getQueryBuilder();
			$query->insert('filecache')->values(\array_map([$query, 'createNamedParameter'], [
				'fileid' => $this->fileId($numericId),
				'storage' => $numericId,
				'path' => '',
				'path_hash' => \md5(''),
				'parent' => -1,
				'name' => '',
			]));
			$query->execute();
		}
		return $numericId;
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

	/** Datei-ID im Speicher: die seiner Wurzel oder die einer Datei darin */
	private function fileId(int $numericId, int $file = 0): int {
		return 990000 + 100 * $numericId + $file;
	}

	/**
	 * Zeile in oc_mounts: Der Speicher ist bei $userId unter $mountPoint
	 * eingehängt - als Ganzes oder, beim Empfänger einer Freigabe, mit der
	 * geteilten Datei $fileId
	 */
	private function addMountCacheEntry(int $numericId, string $userId, string $mountPoint, ?int $fileId = null): void {
		\OC::$server->getDatabaseConnection()->insertIfNotExist('*PREFIX*mounts', [
			'storage_id' => $numericId,
			'root_id' => $fileId ?? $this->fileId($numericId),
			'user_id' => $userId,
			'mount_point' => '/' . $userId . '/files/' . $mountPoint . '/',
		], ['root_id', 'user_id']);
	}

	/**
	 * Zeile in oc_share, wie der Kern sie anlegt: $owner hat die Datei $fileId
	 * geteilt, beim Empfänger heißt sie $target. $groupShare nennt die
	 * Gruppenfreigabe, zu der ein Mitglied seinen eigenen Eintrag hat.
	 */
	private function addShare(int $fileId, int $type, ?string $recipient, string $target, string $owner = self::A, ?int $groupShare = null): int {
		$connection = \OC::$server->getDatabaseConnection();
		$query = $connection->getQueryBuilder();
		$query->insert('share')->values(\array_map([$query, 'createNamedParameter'], [
			'share_type' => $type,
			'share_with' => $recipient,
			'uid_owner' => $owner,
			'uid_initiator' => $owner,
			'parent' => $groupShare,
			'item_type' => 'folder',
			'item_source' => (string)$fileId,
			'file_source' => $fileId,
			'file_target' => $target,
			'permissions' => Constants::PERMISSION_READ,
			'stime' => 1766700000,
		]));
		$query->execute();
		return (int)$connection->lastInsertId('*PREFIX*share');
	}

	/** Freigabe über die Freigabeverwaltung des Kerns */
	private function share(Node $node, int $type, string $recipient): void {
		$manager = \OC::$server->getShareManager();
		$share = $manager->newShare();
		$share->setNode($node)
			->setSharedBy(self::A)
			->setShareType($type)
			->setSharedWith($recipient)
			->setPermissions(Constants::PERMISSION_READ);
		$manager->createShare($share);
	}

	/**
	 * Der Kern hängt bis zum Ende des Tests ein, was ein externer Speicher und
	 * files_sharing dazu beitragen: $storage als eigene Einhängung „Laufwerk“
	 * von $owner und bei jedem Benutzer, was mit ihm geteilt ist. Die Liste der
	 * Anbieter ist je Prozess: Andere Tests hinterlassen sie leer oder mit
	 * files_sharing mehrfach.
	 */
	private function mountOwnStorageAndShares(Temporary $storage, string $owner): void {
		$ownMount = new class($storage, $owner) implements IMountProvider {
			public function __construct(private Temporary $storage, private string $owner) {
			}

			public function getMountsForUser(IUser $user, IStorageFactory $loader) {
				return $user->getUID() === $this->owner
					? [new MountPoint($this->storage, '/' . $this->owner . '/files/Laufwerk', null, $loader)]
					: [];
			}
		};
		$shares = new \OCA\Files_Sharing\MountProvider(\OC::$server->getConfig(), \OC::$server->getShareManager(), \OC::$server->getLogger());
		$collection = \OC::$server->getMountProviderCollection();
		$this->mountProviders ??= self::invokePrivate($collection, 'providers');
		self::invokePrivate($collection, 'providers', [[$ownMount, $shares]]);
	}

	/**
	 * Zeilen des Speichers in oc_mounts
	 *
	 * @return array<string, array{0: int, 1: string}> Benutzer => Datei-ID und Ort, mit denen er den Speicher eingehängt hat
	 */
	private function mountCacheEntries(int $numericId): array {
		$query = \OC::$server->getDatabaseConnection()->getQueryBuilder();
		$query->select('user_id', 'root_id', 'mount_point')->from('mounts')
			->where($query->expr()->eq('storage_id', $query->createNamedParameter($numericId, IQueryBuilder::PARAM_INT)))
			->orderBy('user_id');
		$result = $query->execute();
		$rows = $result->fetchAllAssociative();
		$result->free();
		$entries = [];
		foreach ($rows as $row) {
			$entries[$row['user_id']] = [(int)$row['root_id'], $row['mount_point']];
		}
		return $entries;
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

	public static function scannedOrNot(): array {
		return ['Wurzel im Dateicache' => [true], 'Wurzel unbekannt' => [false]];
	}

	/**
	 * @dataProvider scannedOrNot
	 */
	public function testFileCacheMountedElsewhereStaysWhereItIs(bool $scanned): void {
		// Etwa eine Einhängung der Verwaltung mit „$user“ oder den Anmeldedaten der Anmeldung:
		// Ihre ID lässt sich nicht berechnen, oc_mounts kennt ihre Benutzer
		$this->addMount(self::B);
		$this->addLogonMount('/Team', DBConfigService::APPLICABLE_TYPE_GROUP, self::GROUP);
		$numericId = $this->addStorage($this->sharedId(), $scanned);
		$this->addMountCacheEntry($numericId, self::A, 'Team');

		$this->migrate();

		$this->assertSame($numericId, $this->numericId($this->sharedId()));
		$this->assertNull($this->numericId($this->ownId(self::B)));
		$this->assertCount(1, $this->warnings);
		$this->assertStringContainsString('/' . self::A . '/files/Team/', $this->warnings[0]);
	}

	public function testOwnMountWithSharesTakesItsFileCacheAlong(): void {
		$this->addMount(self::A);
		$numericId = $this->addStorage($this->sharedId());
		$this->addMountCacheEntry($numericId, self::A, 'Laufwerk');
		// Wer eine Freigabe empfängt, hat in oc_mounts eine Zeile mit dem Speicher der geteilten Datei
		$folder = $this->fileId($numericId, 1);
		$this->addShare($folder, Share::SHARE_TYPE_USER, self::B, '/Projekt');
		$this->addMountCacheEntry($numericId, self::B, 'Projekt', $folder);
		$subfolder = $this->fileId($numericId, 2);
		$this->addShare($subfolder, Share::SHARE_TYPE_USER, self::C, '/Eingang/Berichte');
		$this->addMountCacheEntry($numericId, self::C, 'Eingang/Berichte', $subfolder);

		$this->migrate();

		$this->assertSame($numericId, $this->numericId($this->ownId(self::A)), 'Datei-IDs, Freigaben und Tags hängen an der numeric_id');
		$this->assertNull($this->numericId($this->sharedId()));
		$this->assertSame([], $this->warnings);
	}

	public function testOwnMountSharedWithAGroupTakesItsFileCacheAlong(): void {
		$this->addMount(self::A);
		$numericId = $this->addStorage($this->sharedId());
		$this->addMountCacheEntry($numericId, self::A, 'Laufwerk');
		// Die ganze Einhängung ist geteilt: Die Zeilen der Mitglieder nennen die Wurzel des Speichers wie eine Einhängung
		$root = $this->fileId($numericId);
		$groupShare = $this->addShare($root, Share::SHARE_TYPE_GROUP, self::GROUP, '/Laufwerk');
		$this->addMountCacheEntry($numericId, self::B, 'Laufwerk', $root);
		// C hat die Freigabe bei sich umbenannt: eigener Eintrag zur Gruppenfreigabe
		$this->addShare($root, DefaultShareProvider::SHARE_TYPE_USERGROUP, self::C, '/Von Alice', self::A, $groupShare);
		$this->addMountCacheEntry($numericId, self::C, 'Von Alice', $root);

		$this->migrate();

		$this->assertSame($numericId, $this->numericId($this->ownId(self::A)));
		$this->assertNull($this->numericId($this->sharedId()));
		$this->assertSame([], $this->warnings);
	}

	/**
	 * Mit den Zeilen, die Kern und files_sharing selbst schreiben: Dateien im
	 * Speicher, Freigaben der Freigabeverwaltung, Einhängen bei Besitzer und
	 * Empfängern.
	 */
	public function testOwnMountKeepsItsFileCacheAfterRecipientsMountedItsShares(): void {
		if (!\class_exists(\OCA\Files_Sharing\MountProvider::class)) {
			$this->markTestSkipped('files_sharing is not enabled');
		}
		$this->addMount(self::A);
		$group = \OC::$server->getGroupManager()->createGroup(self::GROUP);
		$this->assertNotNull($group);
		$group->addUser(\OC::$server->getUserManager()->get(self::C));
		// Vor dem Update: Die eigene Einhängung von A verwendet noch die gemeinsame ID
		$this->mountOwnStorageAndShares(new StorageUnderTheSharedId(['id' => $this->sharedId()]), self::A);
		// A legt darin einen Ordner an, teilt ihn mit B und die ganze Einhängung mit einer Gruppe
		self::loginAsUser(self::A);
		$this->assertTrue(Filesystem::mkdir('Laufwerk/Projekt'));
		$drive = \OC::$server->getUserFolder(self::A)->get('Laufwerk');
		$folder = \OC::$server->getUserFolder(self::A)->get('Laufwerk/Projekt');
		$this->share($folder, Share::SHARE_TYPE_USER, self::B);
		$this->share($drive, Share::SHARE_TYPE_GROUP, self::GROUP);
		// Mit der nächsten Anfrage eines jeden steht in oc_mounts, was er eingehängt hat
		foreach ([self::A, self::B, self::C] as $userId) {
			self::loginAsUser($userId);
		}
		self::logout();
		$numericId = $this->numericId($this->sharedId());
		$this->assertSame(
			[
				self::A => [$drive->getId(), '/' . self::A . '/files/Laufwerk/'],
				self::B => [$folder->getId(), '/' . self::B . '/files/Projekt/'],
				self::C => [$drive->getId(), '/' . self::C . '/files/Laufwerk/'],
			],
			$this->mountCacheEntries($numericId),
			'neben dem Besitzer stehen beide Empfänger mit seinem Speicher in oc_mounts'
		);

		$this->migrate();

		$this->assertSame($numericId, $this->numericId($this->ownId(self::A)), 'Datei-IDs, Freigaben und Tags hängen an der numeric_id');
		$this->assertNull($this->numericId($this->sharedId()));
		$this->assertSame([], $this->warnings);
	}

	public static function sharesOfTheWholeDrive(): array {
		return [
			// Den Namen einer Freigabe wählt, wer teilt - auch den eines Laufwerks der Verwaltung
			'group share with the name of the mount' => [Share::SHARE_TYPE_GROUP, self::GROUP, '/Team'],
			'group share with another name' => [Share::SHARE_TYPE_GROUP, self::GROUP, '/Laufwerk'],
			'share for the same account with the name of the mount' => [Share::SHARE_TYPE_USER, self::B, '/Team'],
			'share for the same account with another name' => [Share::SHARE_TYPE_USER, self::B, '/Laufwerk'],
			'share for someone else' => [Share::SHARE_TYPE_USER, self::C, '/Team'],
			'public link' => [Share::SHARE_TYPE_LINK, null, '/Team'],
		];
	}

	/**
	 * @dataProvider sharesOfTheWholeDrive
	 */
	public function testFileCacheMountedElsewhereStaysWhereItIsNextToShares(int $type, ?string $recipient, string $target): void {
		$this->addMount(self::A);
		$numericId = $this->addStorage($this->sharedId());
		$this->addMountCacheEntry($numericId, self::A, 'Laufwerk');
		// Eine Freigabe aus der eigenen Einhängung samt der Zeile ihres Empfängers zählt nicht
		$folder = $this->fileId($numericId, 1);
		$this->addShare($folder, Share::SHARE_TYPE_USER, self::C, '/Projekt');
		$this->addMountCacheEntry($numericId, self::C, 'Projekt', $folder);
		// B hat den Speicher wirklich eingehängt, und A hat auch die Wurzel des Speichers geteilt
		$this->addLogonMount('/Team');
		$this->addMountCacheEntry($numericId, self::B, 'Team');
		$this->addShare($this->fileId($numericId), $type, $recipient, $target);

		$this->migrate();

		$this->assertSame($numericId, $this->numericId($this->sharedId()));
		$this->assertNull($this->numericId($this->ownId(self::A)), 'die eigene Einhängung beginnt leer');
		$this->assertCount(1, $this->warnings);
		$this->assertStringContainsString("'/" . self::B . "/files/Team/'", $this->warnings[0]);
	}

	public function testMountOfTheOwnerItselfIsNotTakenForItsShare(): void {
		$this->addMount(self::A);
		// A hat denselben Speicher auch von der Verwaltung und diese Einhängung mit einer Gruppe geteilt
		$this->addLogonMount('/Abteilung');
		$numericId = $this->addStorage($this->sharedId());
		$this->addMountCacheEntry($numericId, self::A, 'Abteilung');
		$this->addShare($this->fileId($numericId), Share::SHARE_TYPE_GROUP, self::GROUP, '/Abteilung');

		$this->migrate();

		$this->assertSame($numericId, $this->numericId($this->sharedId()));
		$this->assertNull($this->numericId($this->ownId(self::A)));
		$this->assertCount(1, $this->warnings);
	}

	public function testStorageSomeoneElseSharesFromStaysWhereItIs(): void {
		$this->addMount(self::A);
		$numericId = $this->addStorage($this->sharedId());
		$this->addMountCacheEntry($numericId, self::A, 'Laufwerk');
		// C hat aus dem Speicher geteilt und keine dieser eigenen Einhängungen: C nutzt ihn über eine andere
		$folder = $this->fileId($numericId, 1);
		$this->addShare($folder, Share::SHARE_TYPE_USER, self::B, '/Projekt', self::C);
		$this->addMountCacheEntry($numericId, self::B, 'Projekt', $folder);

		$this->migrate();

		$this->assertSame($numericId, $this->numericId($this->sharedId()));
		$this->assertNull($this->numericId($this->ownId(self::A)));
		$this->assertCount(1, $this->warnings);
		$this->assertStringContainsString("'" . self::C . "'", $this->warnings[0]);
	}

	/**
	 * Wer sich länger nicht angemeldet hat, steht in oc_mounts noch mit dem, was
	 * er beim letzten Mal eingehängt hatte.
	 */
	public static function leftovers(): array {
		return [
			'folder whose share has expired' => [self::B, 'Projekt', 1, null],
			'whole drive whose share has expired' => [self::B, 'Von A', 0, null],
			'folder with the name of a mount' => [self::B, 'Team', 1, self::B],
			'whole drive with the name of a mount for someone else' => [self::B, 'Team', 0, self::C],
			'own mount under its former name' => [self::A, 'Alter Name', 0, null],
		];
	}

	/**
	 * @dataProvider leftovers
	 */
	public function testLeftoversInTheMountCacheDoNotCount(string $userId, string $mountPoint, int $file, ?string $teamMountFor): void {
		$this->addMount(self::A);
		if ($teamMountFor !== null) {
			$this->addLogonMount('/Team', DBConfigService::APPLICABLE_TYPE_USER, $teamMountFor);
		}
		$numericId = $this->addStorage($this->sharedId());
		$this->addMountCacheEntry($numericId, $userId, $mountPoint, $this->fileId($numericId, $file));

		$this->migrate();

		$this->assertSame($numericId, $this->numericId($this->ownId(self::A)), 'Datei-IDs, Freigaben und Tags hängen an der numeric_id');
		$this->assertNull($this->numericId($this->sharedId()));
		$this->assertSame([], $this->warnings);
	}

	public function testOwnMountThatCannotBeSetUpIsReported(): void {
		$broken = $this->addMount(self::B, 'alice', 'password::password', self::BROKEN_BACKEND);
		$this->addMount(self::A);
		$numericId = $this->addStorage($this->sharedId());
		$this->addMountCacheEntry($numericId, self::A, 'Laufwerk');

		$this->migrate();

		$this->assertSame($numericId, $this->numericId($this->ownId(self::A)), 'die anderen ziehen trotzdem um');
		$this->assertCount(1, $this->warnings);
		$this->assertStringContainsString($broken . ' (' . self::B . '): php-smbclient is missing', $this->warnings[0]);
	}

	public function testOwnMountOfAnotherUserThatKeepsTheSharedIdKeepsTheFileCache(): void {
		$own = $this->addMount(self::A);
		// B hat dasselbe Konto mit den Anmeldedaten der Anmeldung eingehängt: Diese Einhängung behält die gemeinsame ID
		$this->addMount(self::B, 'alice', self::LOGON);
		$numericId = $this->addStorage($this->sharedId());
		$this->addMountCacheEntry($numericId, self::A, 'Laufwerk');
		$this->addMountCacheEntry($numericId, self::B, 'Laufwerk');
		// A hat außerdem aus seiner Einhängung geteilt
		$folder = $this->fileId($numericId, 1);
		$this->addShare($folder, Share::SHARE_TYPE_USER, self::C, '/Projekt');
		$this->addMountCacheEntry($numericId, self::C, 'Projekt', $folder);

		$this->migrate();

		$this->assertSame($numericId, $this->numericId($this->sharedId()));
		$this->assertNull($this->numericId($this->ownId(self::A)), 'die eigene Einhängung beginnt leer');
		$this->assertCount(1, $this->warnings);
		$this->assertStringContainsString("'/" . self::B . "/files/Laufwerk/'", $this->warnings[0]);
		$this->assertStringContainsString($own . ' (' . self::A . ')', $this->warnings[0]);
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

	public function testShareOutOfTheYoungerOwnMountIsNoOtherUse(): void {
		$oldest = $this->addMount(self::A);
		$younger = $this->addMount(self::B);
		$numericId = $this->addStorage($this->sharedId());
		$this->addMountCacheEntry($numericId, self::A, 'Laufwerk');
		$this->addMountCacheEntry($numericId, self::B, 'Laufwerk');
		$folder = $this->fileId($numericId, 1);
		$this->addShare($folder, Share::SHARE_TYPE_USER, self::C, '/Projekt', self::B);
		$this->addMountCacheEntry($numericId, self::C, 'Projekt', $folder);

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
		$this->addMount(self::A, 'alice', self::LOGON);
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
