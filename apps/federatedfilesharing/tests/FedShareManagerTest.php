<?php
/**
 * @author Viktar Dubiniuk <dubiniuk@owncloud.com>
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

namespace OCA\FederatedFileSharing\Tests;

use OC\Files\Filesystem;
use OC\Files\Storage\Temporary;
use OCA\FederatedFileSharing\Address;
use OCA\FederatedFileSharing\AddressHandler;
use OCA\FederatedFileSharing\FederatedShareProvider;
use OCA\FederatedFileSharing\FedShareManager;
use OCA\FederatedFileSharing\Notifications;
use OCA\FederatedFileSharing\Ocm\Permissions;
use OCP\Activity\IEvent;
use OCP\Activity\IManager as ActivityManager;
use OCP\Files\StorageInvalidException;
use OCP\Files\StorageNotAvailableException;
use OCP\IUserManager;
use OCP\Notification\IAction;
use OCP\Notification\IManager as NotificationManager;
use OCP\Notification\INotification;
use OCP\Share\IShare;
use Symfony\Component\EventDispatcher\EventDispatcherInterface;

/**
 * Class FedShareManagerTest
 *
 * @package OCA\FederatedFileSharing\Tests
 * @group DB
 */
class FedShareManagerTest extends TestCase {
	/** @var FederatedShareProvider | \PHPUnit\Framework\MockObject\MockObject */
	private $federatedShareProvider;

	/** @var Notifications | \PHPUnit\Framework\MockObject\MockObject */
	private $notifications;

	/** @var IUserManager | \PHPUnit\Framework\MockObject\MockObject */
	private $userManager;

	/** @var ActivityManager | \PHPUnit\Framework\MockObject\MockObject */
	private $activityManager;

	/** @var NotificationManager | \PHPUnit\Framework\MockObject\MockObject */
	private $notificationManager;

	/** @var FedShareManager | \PHPUnit\Framework\MockObject\MockObject */
	private $fedShareManager;

	/** @var AddressHandler | \PHPUnit\Framework\MockObject\MockObject */
	private $addressHandler;

	/** @var EventDispatcherInterface | \PHPUnit\Framework\MockObject\MockObject */
	private $eventDispatcher;

	protected function setUp(): void {
		parent::setUp();

		$this->federatedShareProvider = $this->getMockBuilder(
			FederatedShareProvider::class
		)->disableOriginalConstructor()->getMock();
		$this->notifications = $this->getMockBuilder(Notifications::class)
			->disableOriginalConstructor()->getMock();
		$this->userManager = $this->getMockBuilder(IUserManager::class)
			->getMock();
		$this->activityManager = $this->getMockBuilder(ActivityManager::class)
			->getMock();
		$this->notificationManager = $this->getMockBuilder(NotificationManager::class)
			->getMock();
		$this->addressHandler = $this->getMockBuilder(AddressHandler::class)
			->disableOriginalConstructor()->getMock();

		$this->eventDispatcher = $this->getMockBuilder(EventDispatcherInterface::class)
			->getMock();

		$this->fedShareManager = $this->getMockBuilder(FedShareManager::class)
			->setConstructorArgs(
				[
					$this->federatedShareProvider,
					$this->notifications,
					$this->userManager,
					$this->activityManager,
					$this->notificationManager,
					$this->addressHandler,
					$this->eventDispatcher
				]
			)
			->setMethods(['getFile'])
			->getMock();
	}

	public function testCreateShare() {
		$shareWith = 'Bob';
		$owner = 'Alice';
		$ownerFederatedId = 'server2';
		$sharedByFederatedId = 'server3';
		$sharedBy = 'Steve';
		$ownerAddress = new Address("$owner@$ownerFederatedId");
		$sharedByAddress = new Address("$sharedBy@$sharedByFederatedId");
		$remoteId = 42;
		$name = 'file.ext';
		$token = 'idk';

		$event = $this->getMockBuilder(IEvent::class)->getMock();
		$event->method($this->anything())
			->willReturnSelf();
		$event->expects($this->any())
			->method($this->anything())
			->willReturnSelf();

		$this->activityManager->expects($this->once())
			->method('generateEvent')
			->willReturn($event);

		$action = $this->getMockBuilder(IAction::class)->getMock();
		$action->method($this->anything())->willReturnSelf();
		$notification = $this->getMockBuilder(INotification::class)->getMock();
		$notification->method('createAction')->willReturn($action);
		$notification->method($this->anything())
			->willReturnSelf();

		$this->notificationManager->expects($this->once())
			->method('createNotification')
			->willReturn($notification);

		$this->fedShareManager->createShare(
			$ownerAddress,
			$sharedByAddress,
			$shareWith,
			$remoteId,
			$name,
			$token
		);
	}

	public function testAcceptShare() {
		$this->fedShareManager->expects($this->once())
			->method('getFile')
			->willReturn(['/file','http://file']);

		$share = $this->getMockBuilder(IShare::class)->getMock();
		$share->method('getNodeId')->willReturn(42);
		// Der Speicher der Datei kann gerade ausgefallen sein
		$share->expects($this->never())->method('getNode');

		$event = $this->getMockBuilder(IEvent::class)->getMock();
		$event->method($this->anything())
			->willReturnSelf();
		$event->expects($this->any())
			->method($this->anything())
			->willReturnSelf();

		$this->activityManager->expects($this->once())
			->method('generateEvent')
			->willReturn($event);

		$this->fedShareManager->acceptShare($share);
	}

	public function testDeclineShare() {
		$this->fedShareManager->expects($this->once())
			->method('getFile')
			->willReturn(['/file','http://file']);

		$share = $this->getMockBuilder(IShare::class)->getMock();
		$share->method('getNodeId')->willReturn(42);
		// Der Speicher der Datei kann gerade ausgefallen sein
		$share->expects($this->never())->method('getNode');
		$share->method('getShareOwner')
			->willReturn('Alice');
		$share->method('getSharedBy')
			->willReturn('Bob');

		$this->notifications->expects($this->once())
			->method('sendDeclineShare');

		$event = $this->getMockBuilder(IEvent::class)->getMock();
		$event->method($this->anything())
			->willReturnSelf();
		$event->expects($this->any())
			->method($this->anything())
			->willReturnSelf();

		$this->activityManager->expects($this->once())
			->method('generateEvent')
			->willReturn($event);

		$this->fedShareManager->declineShare($share);
	}

	public function answerProvider(): array {
		return [
			'accepted' => ['acceptShare', 0],
			'declined' => ['declineShare', 1],
		];
	}

	/**
	 * Hat der Besitzer die Datei schon gelöscht, gilt die Antwort des anderen Servers trotzdem.
	 * In seinen Aktivitäten stünde sonst, die Freigabe von „/“ sei abgelehnt.
	 *
	 * @dataProvider answerProvider
	 */
	public function testAnswerForADeletedFile(string $answer, int $removed): void {
		$uid = self::getUniqueID('owner');
		$this->createUser($uid, $uid);
		self::loginAsUser($uid);
		$share = $this->getMockBuilder(IShare::class)->getMock();
		$share->method('getNodeId')->willReturn(2147483647);
		$share->method('getShareOwner')->willReturn($uid);
		$share->method('getSharedBy')->willReturn($uid);
		$this->federatedShareProvider->expects($this->exactly($removed))->method('removeShareFromTable')->with($share);
		$this->activityManager->expects($this->never())->method('publish');

		try {
			$manager = new FedShareManager(
				$this->federatedShareProvider,
				$this->notifications,
				$this->userManager,
				$this->activityManager,
				$this->notificationManager,
				$this->addressHandler,
				$this->eventDispatcher
			);
			$manager->$answer($share);
		} finally {
			self::logout();
		}
	}

	public function outageProvider(): array {
		return [
			'does not respond' => [new StorageNotAvailableException('connection lost')],
			'refuses the login' => [new StorageInvalidException('401 Unauthorized')],
		];
	}

	/**
	 * Der Eintrag in den Aktivitäten braucht einen Link, aber keinen Speicher, der antwortet.
	 *
	 * @dataProvider outageProvider
	 */
	public function testLinkToAFileOnAnUnusableStorage(\Exception $outage): void {
		$uid = self::getUniqueID('owner');
		$this->createUser($uid, $uid);
		self::loginAsUser($uid);
		$storage = new class([]) extends Temporary {
			public $outage;
			public function is_dir($path) {
				if ($this->outage !== null) {
					throw $this->outage;
				}
				return parent::is_dir($path);
			}
		};
		$storage->file_put_contents('plan.txt', 'content');
		$storage->getScanner()->scan('');
		Filesystem::mount($storage, [], "/$uid/files/external");
		$fileId = $storage->getCache()->getId('plan.txt');
		$storage->outage = $outage;

		try {
			$manager = new FedShareManager(
				$this->federatedShareProvider,
				$this->notifications,
				$this->userManager,
				$this->activityManager,
				$this->notificationManager,
				$this->addressHandler,
				$this->eventDispatcher
			);
			[$file, $link] = self::invokePrivate($manager, 'getFile', [$uid, $fileId]);
		} finally {
			self::logout();
		}
		$this->assertSame('/external/plan.txt', $file);
		$this->assertStringContainsString('dir=%2Fexternal&scrollto=', $link);
	}

	public function testUnshare() {
		$shareRow = [
			'id' => 42,
			'remote' => 'peer',
			'remote_id' => 142,
			'share_token' => 'abc',
			'password' => '',
			'name' => 'McGee',
			'owner' => 'Alice',
			'user' => 'Bob',
			'mountpoint' => '/mount/',
			'accepted' => 1
		];
		$this->federatedShareProvider
			->method('unshare')
			->willReturn($shareRow);

		$notification = $this->getMockBuilder(INotification::class)->getMock();
		$notification->method($this->anything())
			->willReturnSelf();

		$this->notificationManager->expects($this->once())
			->method('createNotification')
			->willReturn($notification);

		$event = $this->getMockBuilder(IEvent::class)->getMock();
		$event->method($this->anything())
			->willReturnSelf();
		$event->expects($this->any())
			->method($this->anything())
			->willReturnSelf();

		$this->activityManager->expects($this->once())
			->method('generateEvent')
			->willReturn($event);

		$this->fedShareManager->unshare($shareRow['id'], $shareRow['share_token']);
	}

	public function testReshareUndo() {
		$share = $this->getMockBuilder(IShare::class)
			->disableOriginalConstructor()->getMock();
		$this->federatedShareProvider->expects($this->once())
			->method('removeShareFromTable')
			->with($share);
		$this->fedShareManager->undoReshare($share);
	}

	public function testIsFederatedReShare() {
		$shareInitiator = 'user';
		$share = $this->getMockBuilder(IShare::class)
			->disableOriginalConstructor()->getMock();
		$share->expects($this->any())
			->method('getSharedBy')
			->willReturn($shareInitiator);

		$nodeMock = $this->getMockBuilder('OCP\Files\Node')
			->disableOriginalConstructor()->getMock();
		$share->expects($this->once())
			->method('getNode')
			->willReturn($nodeMock);

		$otherShare = $this->getMockBuilder(IShare::class)
			->disableOriginalConstructor()->getMock();
		$otherShare->expects($this->any())
			->method('getSharedWith')
			->willReturn($shareInitiator);

		$this->federatedShareProvider->expects($this->once())
			->method('getSharesByPath')
			->willReturn([$share, $otherShare]);

		$isFederatedShared = $this->fedShareManager->isFederatedReShare($share);
		$this->assertEquals(
			true,
			$isFederatedShared
		);
	}

	public function providesPermissions(): \Generator {
		$read = Permissions::toOcPermissions(['read']);
		$readWrite = Permissions::toOcPermissions(['read', 'write']);
		$readShare = Permissions::toOcPermissions(['read', 'share']);
		$readWriteShare = Permissions::toOcPermissions(['read', 'write', 'share']);

		yield 'read -> write is not allowed' => [$read, $readWrite, false];
		yield 'write -> read is allowed' => [$readWrite, $read, true];
		yield 'read+share -> write is not allowed' => [$readShare, $readWrite, false];
		yield 'write+share -> read is allowed' => [$readWriteShare, $read, true];
	}

	/**
	 * @dataProvider providesPermissions
	 */
	public function testGrantingHigherPermission(int $currentPermissions, int $newPermissions, bool $allowed): void {
		$share = $this->getMockBuilder(IShare::class)
			->disableOriginalConstructor()->getMock();
		$share->method('getPermissions')->willReturn($currentPermissions);

		$this->federatedShareProvider->expects($allowed ? $this->once() : $this->never())
			->method('update')
			->with($share);

		$this->fedShareManager->updatePermissions($share, $newPermissions);
	}
}
