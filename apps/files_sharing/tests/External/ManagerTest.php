<?php
/**
 * @author Joas Schilling <coding@schilljs.com>
 * @author Lukas Reschke <lukas@statuscode.ch>
 * @author Robin Appelman <icewind@owncloud.com>
 * @author Thomas Müller <thomas.mueller@tmit.eu>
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
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-06-09.
 * Changes:
 *   - support federation between systems in subdirectories (#41599)
 *   - Undefined array key "password" (#41499)
 *   - doctrine/dbal:3 (#41450)
 */

namespace OCA\Files_Sharing\Tests\External;

use Doctrine\DBAL\Result;
use OC\Files\Storage\StorageFactory;
use OCA\Files_Sharing\External\Manager;
use OCA\Files_Sharing\External\MountProvider;
use OCA\Files_Sharing\Tests\TestCase;
use OCP\Http\Client\IClient;
use OCP\Http\Client\IClientService;
use OCP\Http\Client\IResponse;
use OCP\Share\Events\AcceptShare;
use OCP\Share\Events\DeclineShare;
use OCP\Share\Events\ShareEvent;
use PHPUnit\Framework\MockObject\MockObject;
use Symfony\Component\EventDispatcher\EventDispatcherInterface;
use Symfony\Component\EventDispatcher\GenericEvent;
use Test\Traits\UserTrait;
use OCP\Files\Mount\IMountPoint;
use OCA\Files_Sharing\External\Mount;
use OCA\Files_Sharing\External\Storage;

/**
 * Class ManagerTest
 *
 * @group DB
 *
 * @package OCA\Files_Sharing\Tests\External
 */
class ManagerTest extends TestCase {
	use UserTrait;

	/** @var Manager **/
	private $manager;

	/** @var \OC\Files\Mount\Manager */
	private $mountManager;

	/** @var MockObject */
	private $eventDispatcher;

	private $uid;

	/**
	 * @var \OCP\IUser
	 */
	private $user;
	private $mountProvider;

	protected function setUp(): void {
		parent::setUp();

		$this->uid = self::getUniqueID('user');
		$this->createUser($this->uid);
		$this->user = \OC::$server->getUserManager()->get($this->uid);
		$this->mountManager = new \OC\Files\Mount\Manager();
		$this->eventDispatcher = $eventDispatcher = $this->createMock(EventDispatcherInterface::class);

		/** @var EventDispatcherInterface $eventDispatcher */
		$this->manager = new Manager(
			\OC::$server->getDatabaseConnection(),
			$this->mountManager,
			new StorageFactory(),
			\OC::$server->getNotificationManager(),
			$eventDispatcher,
			$this->uid
		);
		$this->mountProvider = new MountProvider(\OC::$server->getDatabaseConnection(), function () {
			return $this->manager;
		});
	}

	private function setupMounts(): void {
		$mounts = $this->mountProvider->getMountsForUser($this->user, new StorageFactory());
		foreach ($mounts as $mount) {
			$this->mountManager->addMount($mount);
		}
	}

	public function testAddShare(): void {
		$shareData1 = [
			'remote' => 'http://localhost',
			'token' => 'token1',
			'password' => '',
			'name' => '/SharedFolder',
			'owner' => 'foobar',
			'accepted' => false,
			'user' => $this->uid,
		];
		$shareData2 = $shareData1;
		$shareData2['token'] = 'token2';
		$shareData3 = $shareData1;
		$shareData3['token'] = 'token3';

		// Add a share for "user"
		$this->assertNull(\call_user_func_array([$this->manager, 'addShare'], $shareData1));
		$openShares = $this->manager->getOpenShares();
		$this->assertCount(1, $openShares);
		$this->assertExternalShareEntry($shareData1, $openShares[0], 1, '{{TemporaryMountPointName#' . $shareData1['name'] . '}}');

		$this->setupMounts();
		$this->assertNotMount('SharedFolder');
		$this->assertNotMount('{{TemporaryMountPointName#' . $shareData1['name'] . '}}');

		// Add a second share for "user" with the same name
		$this->assertNull(\call_user_func_array([$this->manager, 'addShare'], $shareData2));
		$openShares = $this->manager->getOpenShares();
		$this->assertCount(2, $openShares);
		$this->assertExternalShareEntry($shareData1, $openShares[0], 1, '{{TemporaryMountPointName#' . $shareData1['name'] . '}}');
		// New share falls back to "-1" appendix, because the name is already taken
		$this->assertExternalShareEntry($shareData2, $openShares[1], 2, '{{TemporaryMountPointName#' . $shareData2['name'] . '}}-1');

		$this->setupMounts();
		$this->assertNotMount('SharedFolder');
		$this->assertNotMount('{{TemporaryMountPointName#' . $shareData1['name'] . '}}');
		$this->assertNotMount('{{TemporaryMountPointName#' . $shareData1['name'] . '}}-1');

		$called = [];
		\OC::$server->getEventDispatcher()->addListener('remoteshare.accepted', function ($event) use (&$called) {
			$called[] = 'remoteshare.accepted';
			\array_push($called, $event);
		});

		$this->eventDispatcher
			->method('dispatch')
			->withConsecutive(
				[
					$this->callback(
						function ($event) use ($openShares) {
							return $this->verifyShareEvent($event, $openShares[0], AcceptShare::class);
						}
					),
					AcceptShare::class
				],
				[
					$this->callback(
						function (GenericEvent $e) use ($openShares) {
							if ($e->getArgument('sharedItem') !== '/SharedFolder') {
								return false;
							}
							if ($e->getArgument('shareAcceptedFrom') !== 'foobar') {
								return false;
							}
							if ($e->getArgument('remoteUrl') !== 'http://localhost') {
								return false;
							}
							if ($e->getArgument('shareId') !== $openShares[0]['id']) {
								return false;
							}
							if ($e->getArgument('shareRecipient') !== $this->uid) {
								return false;
							}
							return true;
						}
					),
					'remoteshare.accepted'
				]
			);

		// Accept the first share
		$this->manager->acceptShare($openShares[0]['id']);

		// Check remaining shares - Accepted
		$acceptedShares = self::invokePrivate($this->manager, 'getShares', [true]);
		$this->assertCount(1, $acceptedShares);
		$shareData1['accepted'] = true;
		$this->assertExternalShareEntry($shareData1, $acceptedShares[0], 1, $shareData1['name']);
		// Check remaining shares - Open
		$openShares = $this->manager->getOpenShares();
		$this->assertCount(1, $openShares);
		$this->assertExternalShareEntry($shareData2, $openShares[0], 2, '{{TemporaryMountPointName#' . $shareData2['name'] . '}}-1');

		$this->setupMounts();
		$this->assertMount($shareData1['name']);
		$this->assertNotMount('{{TemporaryMountPointName#' . $shareData1['name'] . '}}');
		$this->assertNotMount('{{TemporaryMountPointName#' . $shareData1['name'] . '}}-1');

		// Add another share for "user" with the same name
		$this->assertNull(\call_user_func_array([$this->manager, 'addShare'], $shareData3));
		$openShares = $this->manager->getOpenShares();
		$this->assertCount(2, $openShares);
		$this->assertExternalShareEntry($shareData2, $openShares[0], 2, '{{TemporaryMountPointName#' . $shareData2['name'] . '}}-1');
		// New share falls back to the original name (no "-\d", because the name is not taken)
		$this->assertExternalShareEntry($shareData3, $openShares[1], 3, '{{TemporaryMountPointName#' . $shareData3['name'] . '}}');

		$this->setupMounts();
		$this->assertMount($shareData1['name']);
		$this->assertNotMount('{{TemporaryMountPointName#' . $shareData1['name'] . '}}');
		$this->assertNotMount('{{TemporaryMountPointName#' . $shareData1['name'] . '}}-1');

		$event2 = new GenericEvent(
			null,
			[
				'sharedItem' => '/SharedFolder',
				'shareAcceptedFrom' => 'foobar',
				'remoteUrl' => 'http://localhost',
			]
		);

		$this->eventDispatcher
			->method('dispatch')
			->withConsecutive(
				[
					$this->callback(
						function ($event) use ($openShares) {
							return $this->verifyShareEvent($event, $openShares[1], DeclineShare::class);
						}
					),
					DeclineShare::class
				],
				[$event2, 'remoteshare.declined']
			);

		// Decline the third share
		$this->manager->declineShare($openShares[1]['id']);

		$this->setupMounts();
		$this->assertMount($shareData1['name']);
		$this->assertNotMount('{{TemporaryMountPointName#' . $shareData1['name'] . '}}');
		$this->assertNotMount('{{TemporaryMountPointName#' . $shareData1['name'] . '}}-1');

		// Check remaining shares - Accepted
		$acceptedShares = self::invokePrivate($this->manager, 'getShares', [true]);
		$this->assertCount(1, $acceptedShares);
		$shareData1['accepted'] = true;
		$this->assertExternalShareEntry($shareData1, $acceptedShares[0], 1, $shareData1['name']);
		// Check remaining shares - Open
		$openShares = $this->manager->getOpenShares();
		$this->assertCount(1, $openShares);
		$this->assertExternalShareEntry($shareData2, $openShares[0], 2, '{{TemporaryMountPointName#' . $shareData2['name'] . '}}-1');

		$this->setupMounts();
		$this->assertMount($shareData1['name']);
		$this->assertNotMount('{{TemporaryMountPointName#' . $shareData1['name'] . '}}');
		$this->assertNotMount('{{TemporaryMountPointName#' . $shareData1['name'] . '}}-1');

		$this->eventDispatcher
			->method('dispatch')
			->withConsecutive(
				[
					$this->callback(
						function ($event) use ($openShares) {
							return $this->verifyShareEvent($event, $openShares[0], DeclineShare::class);
						}
					),
					DeclineShare::class
				],
				[
					$this->callback(
						function ($event) use ($acceptedShares) {
							return $this->verifyShareEvent($event, $acceptedShares[0], DeclineShare::class);
						}
					),
					DeclineShare::class
				],
			);

		$this->manager->removeUserShares($this->uid);
		$this->assertEmpty(self::invokePrivate($this->manager, 'getShares', [null]), 'Asserting all shares for the user have been deleted');

		$this->mountManager->clear();
		self::invokePrivate($this->manager, 'setupMounts');
		$this->assertNotMount($shareData1['name']);
		$this->assertNotMount('{{TemporaryMountPointName#' . $shareData1['name'] . '}}');
		$this->assertNotMount('{{TemporaryMountPointName#' . $shareData1['name'] . '}}-1');
	}

	public function testAddShareAccepted(): void {
		$shareData1 = [
			'remote' => 'http://localhost',
			'token' => 'token1',
			'password' => '',
			'name' => '/SharedFolder',
			'owner' => 'foobar',
			'accepted' => true,
			'user' => $this->uid,
		];

		// Add an accepted share for "user"
		\call_user_func_array([$this->manager, 'addShare'], $shareData1);
		$this->setupMounts();
		$this->assertMount($shareData1['name']);
		$this->manager->removeUserShares($this->uid);
	}

	/**
	 * Verify that a share event matches a given share
	 *
	 */
	protected function verifyShareEvent(ShareEvent $event, $share, $expectedClass): bool {
		return $share['remote_id'] == $event->getRemoteId() && \get_class($event) === $expectedClass;
	}

	/**
	 * @param array $expected
	 * @param array $actual
	 * @param int $share
	 * @param string $mountPoint
	 */
	protected function assertExternalShareEntry($expected, $actual, $share, $mountPoint): void {
		$this->assertEquals($expected['remote'], $actual['remote'], 'Asserting remote of a share #' . $share);
		$this->assertEquals($expected['token'], $actual['share_token'], 'Asserting token of a share #' . $share);
		$this->assertEquals($expected['name'], $actual['name'], 'Asserting name of a share #' . $share);
		$this->assertEquals($expected['owner'], $actual['owner'], 'Asserting owner of a share #' . $share);
		$this->assertEquals($expected['accepted'], (int) $actual['accepted'], 'Asserting accept of a share #' . $share);
		$this->assertEquals($expected['user'], $actual['user'], 'Asserting user of a share #' . $share);
		$this->assertEquals($mountPoint, $actual['mountpoint'], 'Asserting mountpoint of a share #' . $share);
	}

	private function assertMount($mountPoint): void {
		$mountPoint = \rtrim($mountPoint, '/');
		$mount = $this->mountManager->find($this->getFullPath($mountPoint));
		$this->assertInstanceOf(Mount::class, $mount);
		$this->assertInstanceOf(IMountPoint::class, $mount);
		$this->assertEquals($this->getFullPath($mountPoint), \rtrim($mount->getMountPoint(), '/'));
		$storage = $mount->getStorage();
		$this->assertInstanceOf(Storage::class, $storage);
	}

	private function assertNotMount($mountPoint): void {
		$mountPoint = \rtrim($mountPoint, '/');
		$mount = $this->mountManager->find($this->getFullPath($mountPoint));
		if ($mount) {
			$this->assertInstanceOf(IMountPoint::class, $mount);
			$this->assertNotEquals($this->getFullPath($mountPoint), \rtrim($mount->getMountPoint(), '/'));
		} else {
			$this->assertNull($mount);
		}
	}

	private function getFullPath($path): string {
		return '/' . $this->uid . '/files' . $path;
	}

	public function testRemoveShare(): void {
		/*$shareData1 = [
			'remote' => 'http://localhost',
			'token' => 'token1',
			'password' => '',
			'name' => '/SharedFolder',
			'owner' => 'foobar',
			'accepted' => false,
			'user' => $this->uid,
		];
		$shareData2 = $shareData1;
		$shareData2['token'] = 'token2';
		$shareData3 = $shareData1;
		$shareData3['token'] = 'token3';

		// Add a share for "user"
		$this->assertNull(call_user_func_array([$this->manager, 'addShare'], $shareData1));
		$openShares = $this->manager->getOpenShares();
		$this->assertCount(1, $openShares);
		$this->assertExternalShareEntry($shareData1, $openShares[0], 1, '{{TemporaryMountPointName#' . $shareData1['name'] . '}}');

		$this->setupMounts();
		$this->assertNotMount('SharedFolder');
		$this->assertNotMount('{{TemporaryMountPointName#' . $shareData1['name'] . '}}');*/

		$this->mountManager = $this->createMock(\OC\Files\Mount\Manager::class);
		$idbConnection = $this->createMock(\OCP\IDBConnection::class);
		$prepare = $this->createMock(\Doctrine\DBAL\Statement::class);
		$result = $this->createMock(Result::class);
		$result->method('fetchAssociative')->willReturn(false);
		$prepare->method('executeQuery')->willReturn($result);
		$prepare->method('executeStatement')->willReturn(1);
		$idbConnection->method('prepare')->willReturn($prepare);
		$storageFactory = $this->createMock(\OCP\Files\Storage\IStorageFactory::class);
		$this->manager = new Manager(
			$idbConnection,
			$this->mountManager,
			$storageFactory,
			\OC::$server->getNotificationManager(),
			\OC::$server->getEventDispatcher(),
			$this->uid
		);

		$mountpointobj = $this->createMock(\OC\Files\Mount\MountPoint::class);
		$this->mountManager->method('find')
			->willReturn($mountpointobj);
		$storage = $this->createMock(\OC\Files\Storage\Storage::class);
		$fileCache = $this->createMock(\OC\Files\Cache\Cache::class);
		$storage->method('getCache')
			->willReturn($fileCache);
		$mountpointobj->method('getStorage')
			->willReturn($storage);

		$iqueryBuilder = $this->createMock(\OCP\DB\QueryBuilder\IQueryBuilder::class);
		$iqueryBuilder->method('select')
			->willReturn($iqueryBuilder);
		$iqueryBuilder->method('from')
			->willReturn($iqueryBuilder);
		$iqueryBuilder->method('where')
			->willReturn($iqueryBuilder);
		$iqueryBuilder->method('delete')
			->willReturn($iqueryBuilder);
		$expressionBuilder = $this->createMock(\OCP\DB\QueryBuilder\IExpressionBuilder::class);
		$iqueryBuilder->method('expr')
			->willReturn($expressionBuilder);
		$idbConnection->method('getQueryBuilder')
			->willReturn($iqueryBuilder);

		$called = [];
		\OC::$server->getEventDispatcher()->addListener('\OCA\Files_Sharing::unshareEvent', function ($event) use (&$called) {
			$called[] = '\OCA\Files_Sharing::unshareEvent';
			\array_push($called, $event);
		});

		$this->manager->removeShare('/SharedFolder');
		$this->assertSame('\OCA\Files_Sharing::unshareEvent', $called[0]);
		$this->assertArrayHasKey('user', $called[1]);
	}

	/**
	 * Die Pruefung fuer jeden spaeteren Zugriff auf eine Freigabe und fuer jedes
	 * Ziel einer Weiterleitung. Bewusst Adressen statt Namen, siehe
	 * providesRemoteAddress().
	 *
	 * @dataProvider providesAccessTargets
	 */
	public function testGetAllowedAddresses(string $url, ?array $expected): void {
		$this->assertSame($expected, $this->manager->getAllowedAddresses($url));
	}

	public function providesAccessTargets(): array {
		return [
			'oeffentliche Adresse' => ['https://8.8.8.8/public.php/webdav/x', ['8.8.8.8']],
			'öffentliche Adresse, Web-Port ausgeschrieben' => ['https://8.8.8.8:443/x', ['8.8.8.8']],
			'öffentliche Adresse, Port 80 über https' => ['https://8.8.8.8:80/x', ['8.8.8.8']],
			'öffentliche Adresse, anderer Port' => ['https://8.8.8.8:8443/x', null],
			'öffentliche Adresse, Port eines Überwachungsdienstes' => ['http://8.8.8.8:19999/api/v1/info', null],
			'oeffentliche IPv6-Adresse' => ['https://[2001:4860:4860::8888]/x', ['2001:4860:4860::8888']],
			'Rueckschleife' => ['http://127.0.0.1/x', null],
			'Rueckschleife, IPv6' => ['http://[::1]/x', null],
			'Metadatendienst' => ['http://169.254.169.254/latest/meta-data/', null],
			'privates Netz' => ['https://10.0.0.5/x', null],
			'privates Netz in IPv6-Schreibweise' => ['http://[::ffff:192.168.1.1]/x', null],
			'Anbieter-NAT' => ['http://100.64.0.1/x', null],
			'Kurzschreibweise einer Adresse' => ['http://2130706433/x', null],
			'localhost' => ['http://localhost/x', null],
			'anderes Schema' => ['file:///etc/passwd', null],
			'gopher' => ['gopher://8.8.8.8/x', null],
			'ohne Schema' => ['8.8.8.8/x', null],
			'kein Rechner' => ['http:///x', null],
			'Klammern um einen Namen' => ['http://[ab.be]/x', null],
			'Klammern um eine IPv4-Adresse' => ['http://[8.8.8.8]/x', null],
			'NAT64 für den lokalen Gebrauch' => ['http://[64:ff9b:1::7f00:1]/x', null],
			'Teredo' => ['http://[2001::1]/x', null],
			'früher standortlokal' => ['http://[fec0::1]/x', null],
			'übersetzte IPv4-Adresse' => ['http://[::ffff:0:7f00:1]/x', null],
		];
	}

	/**
	 * Legt fest, was der Auflöser antwortet und welche Adressen dieser Rechner hat.
	 *
	 * @param array<string, string[]> $hosts
	 * @param string[] $ownAddresses
	 */
	private function presetNetwork(array $hosts, array $ownAddresses = []): void {
		$property = new \ReflectionProperty(Manager::class, 'resolvedHosts');
		$property->setAccessible(true);
		$property->setValue($this->manager, $hosts);
		$property = new \ReflectionProperty(Manager::class, 'ownAddresses');
		$property->setAccessible(true);
		$property->setValue($this->manager, \array_map('inet_pton', $ownAddresses));
	}

	/**
	 * Setzt trusted_domains für die Dauer eines Aufrufs.
	 */
	private function withTrustedDomains(array $domains, callable $do): void {
		$config = \OC::$server->getConfig();
		$before = $config->getSystemValue('trusted_domains', null);
		$config->setSystemValue('trusted_domains', $domains);
		try {
			$do();
		} finally {
			if ($before === null) {
				$config->deleteSystemValue('trusted_domains');
			} else {
				$config->setSystemValue('trusted_domains', $before);
			}
		}
	}

	public function targetsOfAShare(): array {
		$share = 'https://partner.example:8443/cloud';
		return [
			'Port der Freigabe' => ['https://partner.example:8443/x', $share, true],
			'Port der Freigabe, andere Schreibweise des Namens' => ['https://PARTNER.example.:8443/x', $share, true],
			'Web-Port desselben Rechners' => ['https://partner.example/x', $share, true],
			'Web-Port eines anderen Rechners' => ['http://other.example/x', $share, true],
			'anderer Port desselben Rechners' => ['https://partner.example:8444/x', $share, false],
			// Die Gegenstelle hat ihre Freigabe unter dem Port angeboten, den sie
			// erreichen will, und leitet jetzt auf einen anderen Rechner weiter.
			'Port der Freigabe, anderer Rechner' => ['https://other.example:8443/x', $share, false],
			'Port der Freigabe, Adresse statt Name' => ['https://8.8.8.8:8443/x', $share, false],
			// Ohne Zertifikat könnte der Name inzwischen auf einen anderen
			// Rechner zeigen.
			'Port der Freigabe, unverschlüsselt' => ['http://partner.example:8443/x', $share, false],
			'Freigabe unverschlüsselt unter eigenem Port' => ['http://partner.example:8080/x', 'http://partner.example:8080', false],
			'eigener Port ohne Freigabe' => ['https://partner.example:8443/x', null, false],
			'interne Adresse unter dem Port der Freigabe' => ['https://127.0.0.1:8443/x', 'https://127.0.0.1:8443', false],
		];
	}

	/**
	 * Der Port, unter dem eine Freigabe eingetragen ist, gilt nur für ihren
	 * eigenen Rechner und nur über https. Sonst wählte ihn die Gegenstelle: Sie
	 * bietet eine Freigabe unter Port 19999 an und leitet auf den Port 19999
	 * dieses Servers weiter.
	 *
	 * @dataProvider targetsOfAShare
	 */
	public function testPortOfTheShareIsOnlyForItsOwnHost(string $url, ?string $share, bool $allowed): void {
		$this->presetNetwork([
			'partner.example' => ['8.8.8.8'],
			'partner.example.' => ['8.8.8.8'],
			'other.example' => ['8.8.8.8'],
		]);
		$this->assertSame($allowed ? ['8.8.8.8'] : null, $this->manager->getAllowedAddresses($url, $share));
	}

	/**
	 * Geprüft wird der Name, den der HTTP-Client anfragt. "fass.example" und
	 * "xn--fa-hia.example" sind zwei Rechner, auch wenn beide als "faß.example"
	 * eingegeben sein können.
	 */
	public function testInternationalNamesAreCheckedAsTheyAreCalled(): void {
		$this->presetNetwork([
			'fass.example' => ['8.8.8.8'],
			'xn--fa-hia.example' => ['10.0.0.5'],
			'xn--mnchen-3ya.example' => ['8.8.4.4'],
		]);
		$this->assertNull($this->manager->getAllowedAddresses('https://faß.example/x'), 'another host than the one that is called was checked');
		$this->assertSame(['8.8.4.4'], $this->manager->getAllowedAddresses('https://münchen.example/x'));
		$this->assertSame(
			['8.8.4.4'],
			$this->manager->getAllowedAddresses('https://xn--mnchen-3ya.example:8443/x', 'https://münchen.example:8443')
		);
	}

	public function requestsToThisMachine(): array {
		$partner = 'https://partner.example';
		$neighbour = 'https://neighbour.example';
		return [
			// eine zweite Instanz auf demselben Rechner
			'Freigabe einer Instanz auf diesem Rechner' => ['https://neighbour.example/x', $neighbour, true],
			'Weiterleitung zwischen zwei Namen dieses Rechners' => ['https://renamed.example/x', $neighbour, true],
			'Freigabe dieser Instanz selbst' => ['https://this.example/x', 'https://this.example', true],
			'Freigabe dieser Instanz selbst, unverschlüsselt' => ['http://this.example/x', 'http://this.example', true],
			// Dienste dieses Rechners halten die Anfrage für eine von innen
			'Weiterleitung von außen auf die Adresse' => ['http://8.8.4.4/server-status', $partner, false],
			'Weiterleitung von außen auf den Namen dieser Instanz' => ['https://this.example/server-status', $partner, false],
			'Weiterleitung von außen auf einen Nachbarn' => ['https://neighbour.example/server-status', $partner, false],
			'fremder Name, hierher umgezogen, unverschlüsselt' => ['http://neighbour.example/server-status', 'http://neighbour.example', false],
			'Name mit Adressen drinnen und draußen' => ['http://both.example/server-status', 'http://both.example', false],
			'Weiterleitung von einem Namen mit Adressen drinnen und draußen' => ['https://this.example/server-status', 'https://both.example', false],
			'ohne Freigabe' => ['https://neighbour.example/x', null, false],
		];
	}

	/**
	 * @dataProvider requestsToThisMachine
	 */
	public function testRequestsToThisMachine(string $url, ?string $share, bool $allowed): void {
		$this->presetNetwork([
			'partner.example' => ['8.8.8.8'],
			'neighbour.example' => ['8.8.4.4'],
			'renamed.example' => ['8.8.4.4', '2001:4860:4860::8844'],
			'this.example' => ['8.8.4.4'],
			'both.example' => ['8.8.8.8', '8.8.4.4'],
		], ['127.0.0.1', '8.8.4.4', '2001:4860:4860::8844']);
		$this->withTrustedDomains(['localhost', '8.8.4.4', 'this.example'], function () use ($url, $share, $allowed) {
			$addresses = $this->manager->getAllowedAddresses($url, $share);
			$this->assertSame($allowed, $addresses !== null, \json_encode($addresses));
		});
	}

	/**
	 * Hinter einem Router zeigt der eigene Name oft auf eine interne Adresse.
	 * Eine Freigabe an ein Konto desselben Servers geht trotzdem - und nur sie.
	 */
	public function testOwnInstanceBehindAnInternalAddress(): void {
		$this->presetNetwork([
			'this.example' => ['192.168.1.10'],
			'intranet.example' => ['192.168.1.11'],
			'partner.example' => ['8.8.8.8'],
		], ['127.0.0.1', '192.168.1.10']);
		$this->withTrustedDomains(['localhost', '192.168.1.10', 'this.example:8443', 'this.example'], function () {
			$allowed = function (string $url, ?string $share): ?array {
				return $this->manager->getAllowedAddresses($url, $share);
			};
			$this->assertSame(['192.168.1.10'], $allowed('https://this.example/x', 'https://this.example'));
			$this->assertSame(['192.168.1.10'], $allowed('https://this.example:8443/x', 'https://this.example:8443'));

			$this->assertNull($allowed('http://this.example/x', 'http://this.example'), 'not encrypted');
			$this->assertNull($allowed('https://this.example/x', 'https://partner.example'), 'redirected from outside');
			$this->assertNull($allowed('https://this.example/x', null), 'no share');
			$this->assertNull($allowed('https://192.168.1.10/x', 'https://192.168.1.10'), 'an address is not a name');
			$this->assertNull($allowed('https://localhost/x', 'https://localhost'), 'localhost is not the name of an instance');
			$this->assertNull($allowed('https://intranet.example/x', 'https://intranet.example'), 'another machine');
		});
	}

	/**
	 * Für den Nutzer sieht ein abgewiesenes Ziel aus wie ein ausgefallener
	 * Server. Der Betreiber findet den Grund im Protokoll, je Ziel einmal.
	 */
	public function testRefusedTargetIsLoggedOnce(): void {
		$logged = [];
		$logger = $this->createMock(\OCP\ILogger::class);
		$logger->method('warning')->willReturnCallback(static function ($message, $context) use (&$logged) {
			$logged[] = [$message, $context];
		});
		$this->presetNetwork(['partner.example' => ['10.0.0.5']]);
		// getLogger() merkt sich den Protokollschreiber, ein ausgetauschter
		// Dienst käme dort nicht an.
		$property = new \ReflectionProperty(\OC\Server::class, 'logger');
		$property->setAccessible(true);
		$before = \OC::$server->getLogger();
		$property->setValue(\OC::$server, $logger);
		try {
			$this->manager->getAllowedAddresses('https://user:secret@partner.example/a');
			$this->manager->getAllowedAddresses('https://partner.example/b');
			$this->manager->getAllowedAddresses('https://8.8.8.8:19999/c');
			$this->manager->getAllowedAddresses('https://8.8.8.8/d');
		} finally {
			$property->setValue(\OC::$server, $before);
		}

		$this->assertCount(2, $logged);
		$this->assertStringContainsString('https://partner.example:443', $logged[0][0]);
		$this->assertStringContainsString('sharing.federation.allowLocalRemotes', $logged[0][0]);
		$this->assertStringNotContainsString('secret', $logged[0][0]);
		$this->assertStringContainsString('https://8.8.8.8:19999', $logged[1][0]);
		$this->assertSame(['app' => 'files_sharing'], $logged[0][1]);
	}

	/**
	 * Die Probe einer neuen Gegenstelle geht an die Adresse, die geprüft wurde.
	 */
	public function testProbeIsBoundToTheCheckedAddress(): void {
		$checks = [];
		$response = $this->createMock(IResponse::class);
		$response->method('getBody')->willReturn('{"version":"10.0.0"}');
		$client = $this->createMock(IClient::class);
		$client->method('get')->willReturnCallback(function ($url, $options) use (&$checks, $response) {
			$checks[] = \is_callable($options[\OC\Http\Client\Client::REMOTE_CHECK] ?? null)
				? $options[\OC\Http\Client\Client::REMOTE_CHECK]($url)
				: 'no check';
			return $response;
		});
		$clientService = $this->createMock(IClientService::class);
		$clientService->method('newClient')->willReturn($client);

		$this->assertSame('https', $this->manager->testRemoteUrl($clientService, '8.8.8.8'));
		$this->assertNotEmpty($checks);
		foreach ($checks as $check) {
			$this->assertSame(['8.8.8.8'], $check);
		}
	}

	/**
	 * Mit der Freigabe des Betreibers sind auch interne Ziele erlaubt; gebunden
	 * wird dann nicht.
	 */
	public function testGetAllowedAddressesWithLocalRemotesAllowed(): void {
		$config = \OC::$server->getConfig();
		$before = $config->getSystemValue('sharing.federation.allowLocalRemotes', null);
		$config->setSystemValue('sharing.federation.allowLocalRemotes', true);
		try {
			$this->assertSame([], $this->manager->getAllowedAddresses('http://127.0.0.1:8080/x'));
			$this->assertNull($this->manager->getAllowedAddresses('ftp://127.0.0.1/x'));
		} finally {
			if ($before === null) {
				$config->deleteSystemValue('sharing.federation.allowLocalRemotes');
			} else {
				$config->setSystemValue('sharing.federation.allowLocalRemotes', $before);
			}
		}
	}

	/**
	 * Bewusst Adressen statt Namen: Seit Manager::isRemoteAllowed() das Ziel
	 * prueft, wuerde ein Name hier den Aufloeser des Testrechners befragen -
	 * die Pruefung haenge dann an Netz und DNS des Laeufers. Eine oeffentlich
	 * routbare Adresse fuehrt durch dieselbe Wegstrecke, ohne zu fragen.
	 */
	public function providesRemoteAddress() {
		return [
			[
				'8.8.8.8',
			],
			[
				'8.8.8.8/cloud',
			],
			[
				'8.8.8.8/cloud/',
			],
		];
	}

	/**
	 * @dataProvider providesRemoteAddress
	 */
	public function testRemoteWithValidHttps($remoteAddress): void {
		$client = $this->getMockBuilder(IClient::class)
			->disableOriginalConstructor()->getMock();
		$response = $this->getMockBuilder(IResponse::class)
			->disableOriginalConstructor()->getMock();
		$response
			->expects($this->exactly(3))
			->method('getBody')
			->willReturnOnConsecutiveCalls('{}', 'Certainly not a JSON string', '{"installed":true,"maintenance":false,"version":"8.1.0.8","versionstring":"8.1.0","edition":""}');
		$client
			->method('get')
			->willReturn($response);

		$clientService = $this->createMock(IClientService::class);
		$clientService
			->expects($this->exactly(3))
			->method('newClient')
			->willReturn($client);

		$this->assertEquals('https', $this->manager->testRemoteUrl($clientService, $remoteAddress));
	}

	/**
	 * @dataProvider providesRemoteAddress
	 */
	public function testRemoteWithWorkingHttp($remoteAddress): void {
		$client = $this->getMockBuilder(IClient::class)
			->disableOriginalConstructor()->getMock();
		$response = $this->getMockBuilder(IResponse::class)
			->disableOriginalConstructor()->getMock();
		$client
			->method('get')
			->willReturn($response);
		$response
			->expects($this->exactly(6))
			->method('getBody')
			->willReturnOnConsecutiveCalls('{}', 'Certainly not a JSON string', 'Certainly not a JSON string', 'Certainly not a JSON string', 'Certainly not a JSON string', '{"installed":true,"maintenance":false,"version":"8.1.0.8","versionstring":"8.1.0","edition":""}');

		$clientService = $this->createMock(IClientService::class);
		$clientService
			->expects($this->exactly(6))
			->method('newClient')
			->willReturn($client);

		$this->assertEquals('http', $this->manager->testRemoteUrl($clientService, $remoteAddress));
	}

	public function testRemoteWithInvalidRemote(): void {
		$client = $this->getMockBuilder(IClient::class)
			->disableOriginalConstructor()->getMock();
		$response = $this->getMockBuilder(IResponse::class)
			->disableOriginalConstructor()->getMock();
		$client
			->method('get')
			->willReturn($response);
		$response
			->expects($this->exactly(7))
			->method('getBody')
			->willReturnOnConsecutiveCalls(
				'{}', // connectivity call
				'Certainly not a JSON string',
				'Certainly not a JSON string',
				'Certainly not a JSON string',
				'Certainly not a JSON string',
				'Certainly not a JSON string',
				'Certainly not a JSON string',
			);
		$clientService = $this->createMock(IClientService::class);
		$clientService
			->expects($this->exactly(7))
			->method('newClient')
			->willReturn($client);

		$this->assertFalse($this->manager->testRemoteUrl($clientService, '8.8.8.8'));
	}

	public function providesForbiddenRemote() {
		return [
			'Loopback mit Port' => ['127.0.0.1:18130'],
			'Loopback ohne Port' => ['127.0.0.1'],
			'privates Netz' => ['10.0.0.5'],
			'privates Netz, anderer Bereich' => ['192.168.178.42'],
			'Link-Local' => ['169.254.169.254'],
			'IPv6-Loopback' => ['[::1]'],
			'fremder Port' => ['owncloud.com:22'],
			'fremder Port, hoch' => ['owncloud.com:8080'],
			// Kurzschreibweisen einer IPv4-Adresse. Sie sehen wie Namen aus,
			// sind aber keine - und genau daran haengt, dass hier NICHT der
			// Aufloeser gefragt wird: gemessen kostete jede dieser Eingaben
			// vorher 10 s Wartezeit auf einer unangemeldeten Route.
			'IPv4 kurz' => ['127.1'],
			'IPv4 als Zahl' => ['2130706433'],
			'IPv4 oktal' => ['0177.0.0.1'],
			'Link-Local als Zahl' => ['2852039166'],
			// Einwortname des eigenen Netzes - braucht ebenfalls keine Frage.
			'Einwortname' => ['localhost'],
			// Anbieter-NAT nach RFC 6598. FILTER_FLAG_NO_PRIV_RANGE deckt den
			// Bereich nicht ab; gemessen kam er vorher durch.
			'Anbieter-NAT' => ['100.64.0.1'],
			'Vergleichsnetz' => ['198.18.0.1'],
			'Mehrfachsendung' => ['224.0.0.1'],
			// Dieselbe Rueckschleife in IPv6-Schreibweisen.
			'IPv4 in IPv6' => ['[::ffff:127.0.0.1]'],
			'6to4 auf Loopback' => ['[2002:7f00:1::]'],
			'NAT64 auf Loopback' => ['[64:ff9b::7f00:1]'],
			'IPv6 Link-Local' => ['[fe80::1]'],
			'IPv6 lokal eindeutig' => ['[fd00::1]'],
		];
	}

	/**
	 * Gegenprobe zum SSRF-Fund: Der oeffentliche Weg /testremote darf den Server
	 * nicht zum Portscanner im eigenen Netz machen. Geprueft wird nicht nur die
	 * Rueckgabe, sondern dass ueberhaupt KEINE Verbindung entsteht - newClient()
	 * darf nie gerufen werden. Ohne Manager::isRemoteAllowed() schlaegt genau
	 * diese Erwartung fehl.
	 *
	 * @dataProvider providesForbiddenRemote
	 * @param string $remoteAddress
	 */
	public function testRemoteRefusesLocalAndOddPorts($remoteAddress): void {
		$clientService = $this->createMock(IClientService::class);
		$clientService
			->expects($this->never())
			->method('newClient');

		$this->assertFalse($this->manager->testRemoteUrl($clientService, $remoteAddress));
	}

	public function providesHostNameShape() {
		return [
			// Diese Formen duerfen den Aufloeser erreichen.
			['owncloud.com', true],
			['cloud.example.org', true],
			['a-b.example.co.uk', true],
			['owncloud.com.', true],
			// kein Rechnername nach Norm, im DNS aber möglich und in Gebrauch
			['my_cloud.example.org', true],
			['_cloud.example.org', true],
			// Diese nicht - jede Frage waere verschenkte Wartezeit auf einer
			// unangemeldeten Route.
			['127.1', false],
			['0177.0.0.1', false],
			['2130706433', false],
			['localhost', false],
			['beispiel.123', false],
			['beispiel.a', false],
			['beispiel.a_b', false],
			['-anfang.example.org', false],
			['ende-.example.org', false],
			['leer..example.org', false],
			[\str_repeat('a', 250) . '.example.org', false],
		];
	}

	/**
	 * Das Tor vor der Namensaufloesung. Es entscheidet ueber die Wartezeit
	 * einer oeffentlichen Route, deshalb hat es eigene Proben.
	 *
	 * @dataProvider providesHostNameShape
	 * @param string $host
	 * @param bool $expected
	 */
	public function testHostNameShape($host, $expected): void {
		$method = new \ReflectionMethod(Manager::class, 'isPossibleHostName');
		$method->setAccessible(true);
		$this->assertSame($expected, $method->invoke($this->manager, $host), $host);
	}

	public function providesAddressReachability() {
		return [
			// Oeffentlich routbar.
			['8.8.8.8', true],
			['1.1.1.1', true],
			['93.184.216.34', true],
			['2606:4700:4700::1111', true],
			// Nicht routbar oder zurueck in das eigene Netz.
			['0.0.0.0', false],
			['10.1.2.3', false],
			['100.64.0.1', false],
			['100.127.255.255', false],
			['100.128.0.1', true],
			['127.0.0.1', false],
			['169.254.169.254', false],
			['172.16.0.1', false],
			['172.32.0.1', true],
			['192.0.0.1', false],
			['192.0.2.1', false],
			['192.168.1.1', false],
			['198.18.0.1', false],
			['198.20.0.1', true],
			['198.51.100.1', false],
			['203.0.113.1', false],
			['224.0.0.1', false],
			['240.0.0.1', false],
			['255.255.255.255', false],
			['::', false],
			['::1', false],
			['::ffff:127.0.0.1', false],
			['::ffff:8.8.8.8', true],
			['2002:7f00:1::', false],
			['64:ff9b::7f00:1', false],
			['fc00::1', false],
			['fd00::1', false],
			['fe80::1', false],
			['ff02::1', false],
			['2001:db8::1', false],
			// Sonderbereiche von IPv6, die in einem Netz geroutet sein können
			['fec0::1', false],
			['64:ff9b:1::7f00:1', false],
			['64:ff9b:1::808:808', false],
			['::ffff:0:7f00:1', false],
			['100:0:0:1::1', false],
			['2001::1', false],
			['2001:0:4136:e378:8000:63bf:3fff:fdd2', false],
			['2001:1ff:ffff::1', false],
			['3fff::1', false],
			['5f00::1', false],
			// vergebene Netze direkt dahinter und gewöhnliche öffentliche Adressen
			['2001:200::1', true],
			['2001:4860:4860::8888', true],
			['2606:4700:4700::1111', true],
			['kein.name', false],
		];
	}

	/**
	 * @dataProvider providesAddressReachability
	 * @param string $address
	 * @param bool $expected
	 */
	public function testPublicAddress($address, $expected): void {
		$method = new \ReflectionMethod(Manager::class, 'isPublicAddress');
		$method->setAccessible(true);
		$this->assertSame($expected, $method->invoke($this->manager, $address), $address);
	}

	public function testRemoteIsCleanedUp(): void {
		$client = $this->createMock(IClient::class);
		$response = $this->createMock(IResponse::class);
		$response
			->expects($this->exactly(3))
			->method('getBody')
			->will($this->onConsecutiveCalls('{}', 'Certainly not a JSON string', '{"installed":true,"maintenance":false,"version":"8.1.0.8","versionstring":"8.1.0","edition":""}'));
		$client
			->method('get')
			->withConsecutive(
				['http://owncloud.com/status.php'],
				['https://owncloud.com/ocs-provider/'],
				['https://owncloud.com/ocs-provider/index.php']
			)
			->willReturn($response);

		$clientService = $this->createMock(IClientService::class);
		$clientService
			->expects($this->exactly(3))
			->method('newClient')
			->willReturn($client);
		$response = $this->manager->testRemoteUrl($clientService, 'owncloud.com?app=files#anchor');
		$this->assertEquals('https', $response);
	}
}
