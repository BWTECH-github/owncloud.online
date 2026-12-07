<?php
/**
 * @author Vincent Petry <pvince81@owncloud.com>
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
namespace OCA\Files_Sharing\Tests;

use OCP\Notification\IManager as INotificationManager;
use OCP\Share\IManager as IShareManager;
use OCP\Share\IShare;
use OCP\Share\Exceptions\ShareNotFound;
use OCA\Files_Sharing\Notifier;
use OCP\Notification\INotification;
use OCP\Notification\IAction;
use OCP\IGroupManager;
use OCP\IUserManager;
use OCP\IConfig;
use OCP\IUser;

class NotifierTest extends \Test\TestCase {
	/**
	 * @var Notifier
	 */
	private $notifier;

	/** @var INotificationManager */
	private $notificationManager;

	/** @var IShareManager */
	private $shareManager;

	/** @var IGroupManager */
	private $groupManager;

	/** @var IUserManager */
	private $userManager;

	/** @var IConfig */
	private $config;

	/** @var array|false what the file cache knows about the shared file */
	private $fileRow;

	/** @var int[] file ids the notifier asked the file cache for */
	private $askedFileIds = [];

	/**
	 * The notifier looks the shared file up in the file cache
	 */
	private function createConnection() {
		$rows = function () {
			return $this->fileRow;
		};
		$result = new class($rows) {
			private $rows;

			public function __construct(\Closure $rows) {
				$this->rows = $rows;
			}

			public function fetchAssociative() {
				return ($this->rows)();
			}

			public function free(): void {
			}
		};

		$expr = $this->createMock(\OCP\DB\QueryBuilder\IExpressionBuilder::class);
		$expr->method('eq')->willReturn('condition');
		$query = $this->createMock(\OCP\DB\QueryBuilder\IQueryBuilder::class);
		$query->method('select')->willReturnSelf();
		$query->method('from')->with('filecache', 'f')->willReturnSelf();
		$query->method('innerJoin')->with('f', 'storages', 's', 'condition')->willReturnSelf();
		$query->method('where')->willReturnSelf();
		$query->method('expr')->willReturn($expr);
		$query->method('createNamedParameter')->willReturnCallback(function ($value) {
			$this->askedFileIds[] = $value;
			return ':id';
		});
		$query->method('execute')->willReturn($result);

		$connection = $this->createMock(\OCP\IDBConnection::class);
		$connection->method('getQueryBuilder')->willReturn($query);
		return $connection;
	}

	public function setUp(): void {
		parent::setUp();

		$this->fileRow = ['path' => 'files/folder', 'id' => 'home::owner'];
		$this->askedFileIds = [];

		$this->notificationManager = $this->getMockBuilder(INotificationManager::class)
			->disableOriginalConstructor()
			->getMock();
		$this->shareManager = $this->getMockBuilder(IShareManager::class)
			->disableOriginalConstructor()
			->getMock();

		$this->groupManager = $this->getMockBuilder(IGroupManager::class)
			->disableOriginalConstructor()
			->getMock();

		$this->userManager = $this->getMockBuilder(IUserManager::class)
			->disableOriginalConstructor()
			->getMock();

		$this->config = $this->getMockBuilder(IConfig::class)
			->disableOriginalConstructor()
			->getMock();

		$this->notifier = new Notifier(
			\OC::$server->getL10NFactory(),
			$this->notificationManager,
			$this->shareManager,
			$this->groupManager,
			$this->userManager,
			$this->config,
			$this->createConnection()
		);
	}

	/**
	 */
	public function testPrepareInvalidApp() {
		$this->expectException(\InvalidArgumentException::class);

		$notification = $this->createMock(INotification::class);
		$notification->method('getApp')->willReturn('another');
		$notification->method('getObjectType')->willReturn('local_share');
		$this->notifier->prepare($notification, 'en_US');
	}

	/**
	 */
	public function testPrepareInvalidSubject() {
		$this->expectException(\InvalidArgumentException::class);

		$notification = $this->createMock(INotification::class);
		$notification->method('getApp')->willReturn('files_sharing');
		$notification->method('getObjectType')->willReturn('invalid_object');
		$notification->method('getSubject')->willReturn('invalid_subject');
		$this->notifier->prepare($notification, 'en_US');
	}

	public function providesPrepare() {
		return [
			// without behalf
			[
				'local_share',
				['owner', 'owner', 'folder'],
				'"owner" shared "folder" with you',
			],
			// with behalf
			[
				'local_share',
				['owner', 'alf', 'folder'],
				'"owner" shared "folder" with you (on behalf of "alf")',
			],
			// auto-accepted share
			[
				'local_share_accepted',
				['owner', 'behalf_user', 'folder'],
				'"owner" shared "folder" with you (on behalf of "behalf_user")',
			],
		];
	}

	/**
	 * @dataProvider providesPrepare
	 */
	public function testPrepare($subject, $subjectParams, $expectedSubject) {
		$share = $this->createMock(IShare::class);
		$share->method('getShareType')->willReturn(\OCP\Share::SHARE_TYPE_USER);

		$this->shareManager->method('getShareById')->willReturn($share);

		$notification = $this->createMock(INotification::class);

		$notification->method('getApp')->willReturn('files_sharing');
		$notification->method('getObjectType')->willReturn('local_share');
		$notification->method('getSubject')->willReturn($subject);
		$notification->method('getSubjectParameters')->willReturn($subjectParams);
		// duplicate the same subject parameters for the message
		$notification->method('getMessage')->willReturn($subject);
		$notification->method('getMessageParameters')->willReturn($subjectParams);

		$action1 = $this->createMock(IAction::class);
		$action1->method('getLabel')->willReturn('accept');
		$action1->expects($this->once())
			->method('setParsedLabel')
			->with('Accept')
			->will($this->returnSelf());

		$action2 = $this->createMock(IAction::class);
		$action2->method('getLabel')->willReturn('decline');
		$action2->expects($this->once())
			->method('setParsedLabel')
			->with('Decline')
			->will($this->returnSelf());
		$action2->expects($this->never())
			->method('setPrimary');

		$actions = [$action1, $action2];
		$notification->method('getActions')->willReturn($actions);

		$notification->expects($this->once())
			->method('setParsedSubject')
			->with($expectedSubject);
		$notification->expects($this->once())
			->method('setParsedMessage');

		$notification->expects($this->any())
			->method('addParsedAction')
			->withConsecutive([$action1], [$action2]);

		$notification = $this->notifier->prepare($notification, 'en_US');
	}

	/**
	 * A share that is valid right away is announced by its subject alone:
	 * no message below it and nothing to accept or decline
	 */
	public function testPrepareHintWithoutMessage() {
		$share = $this->createMock(IShare::class);
		$share->method('getShareType')->willReturn(\OCP\Share::SHARE_TYPE_USER);
		$this->shareManager->method('getShareById')->willReturn($share);

		$notification = $this->createMock(INotification::class);
		$notification->method('getApp')->willReturn('files_sharing');
		$notification->method('getObjectType')->willReturn('local_share');
		$notification->method('getSubject')->willReturn('local_share_accepted');
		$notification->method('getSubjectParameters')->willReturn(['owner', 'owner', 'folder']);
		$notification->method('getMessage')->willReturn('');
		$notification->method('getMessageParameters')->willReturn([]);
		$notification->method('getActions')->willReturn([]);

		$notification->expects($this->once())
			->method('setParsedSubject')
			->with('"owner" shared "folder" with you');
		$notification->expects($this->never())
			->method('setParsedMessage');
		$notification->expects($this->never())
			->method('addParsedAction');

		$this->notifier->prepare($notification, 'en_US');
	}

	public function providesOutdatedShares() {
		return [
			// the owner deleted the file: its cache entry is gone
			'file gone' => ['local_share_accepted', \OCP\Share::STATE_ACCEPTED, false],
			// the owner deleted the file: it lies in the trash bin of a home storage
			'file in trash bin' => ['local_share_accepted', \OCP\Share::STATE_ACCEPTED, ['path' => 'files_trashbin/files/folder.d1700000000', 'id' => 'home::owner']],
			// same on an object store used as primary storage
			'file in trash bin, object store' => ['local_share_accepted', \OCP\Share::STATE_ACCEPTED, ['path' => 'files_trashbin/files/folder.d1700000000', 'id' => 'object::user:owner']],
			// a request to accept leads nowhere either
			'request, file in trash bin' => ['local_share', \OCP\Share::STATE_PENDING, ['path' => 'files_trashbin/files/folder.d1700000000', 'id' => 'home::owner']],
			// the recipient removed the share on their side
			'removed by the recipient' => ['local_share_accepted', \OCP\Share::STATE_REJECTED, ['path' => 'files/folder', 'id' => 'home::owner']],
		];
	}

	/**
	 * @dataProvider providesOutdatedShares
	 */
	public function testPrepareOutdatedShare($subject, $state, $fileRow) {
		$this->expectException(\InvalidArgumentException::class);
		$this->fileRow = $fileRow;

		$share = $this->createMock(IShare::class);
		$share->method('getShareType')->willReturn(\OCP\Share::SHARE_TYPE_USER);
		$share->method('getState')->willReturn($state);
		$share->method('getNodeId')->willReturn(4000);
		$this->shareManager->method('getShareById')->willReturn($share);

		$notification = $this->createMock(INotification::class);
		$notification->method('getApp')->willReturn('files_sharing');
		$notification->method('getObjectType')->willReturn('local_share');
		$notification->method('getSubject')->willReturn($subject);
		$notification->expects($this->never())
			->method('setParsedSubject');

		$this->notificationManager->expects($this->once())
			->method('markProcessed')
			->with($notification);

		$this->notifier->prepare($notification, 'en_US');
	}

	public function providesReachableFiles() {
		return [
			'home storage' => [['path' => 'files/folder/report.txt', 'id' => 'home::owner']],
			'object store' => [['path' => 'files/report.txt', 'id' => 'object::user:owner']],
			// an external storage keeps its files at any path
			'external storage' => [['path' => 'report.txt', 'id' => 'smb::server//share/']],
		];
	}

	/**
	 * @dataProvider providesReachableFiles
	 */
	public function testPrepareAsksForTheSharedFile($fileRow) {
		$this->fileRow = $fileRow;

		$share = $this->createMock(IShare::class);
		$share->method('getShareType')->willReturn(\OCP\Share::SHARE_TYPE_USER);
		$share->method('getState')->willReturn(\OCP\Share::STATE_ACCEPTED);
		$share->method('getNodeId')->willReturn(4000);
		$this->shareManager->method('getShareById')->willReturn($share);

		$notification = $this->createMock(INotification::class);
		$notification->method('getApp')->willReturn('files_sharing');
		$notification->method('getObjectType')->willReturn('local_share');
		$notification->method('getSubject')->willReturn('local_share_accepted');
		$notification->method('getSubjectParameters')->willReturn(['owner', 'owner', 'report.txt']);
		$notification->method('getMessage')->willReturn('');
		$notification->method('getActions')->willReturn([]);
		$notification->expects($this->once())
			->method('setParsedSubject')
			->with('"owner" shared "report.txt" with you');
		$this->notificationManager->expects($this->never())
			->method('markProcessed');

		$this->notifier->prepare($notification, 'en_US');

		$this->assertSame([4000], $this->askedFileIds);
	}

	public function testPrepareWithGroup() {
		$share = $this->createMock(IShare::class);
		$share->method('getShareType')->willReturn(\OCP\Share::SHARE_TYPE_GROUP);
		$share->method('getSharedWith')->willReturn('big group 1');

		$this->shareManager->method('getShareById')->willReturn($share);

		$notification = $this->createMock(INotification::class);

		$notification->method('getApp')->willReturn('files_sharing');
		$notification->method('getObjectType')->willReturn('local_share');
		$notification->method('getSubject')->willReturn('local_share');
		$notification->method('getSubjectParameters')->willReturn(['owner', 'owner', 'folder']);
		// duplicate the same subject parameters for the message
		$notification->method('getMessage')->willReturn('local_share');
		$notification->method('getMessageParameters')->willReturn(['owner', 'owner', 'folder']);
		$notification->method('getUser')->willReturn('user1');

		$action1 = $this->createMock(IAction::class);
		$action1->method('getLabel')->willReturn('accept');
		$action1->expects($this->once())
			->method('setParsedLabel')
			->with('Accept')
			->will($this->returnSelf());

		$action2 = $this->createMock(IAction::class);
		$action2->method('getLabel')->willReturn('decline');
		$action2->expects($this->once())
			->method('setParsedLabel')
			->with('Decline')
			->will($this->returnSelf());
		$action2->expects($this->never())
			->method('setPrimary');

		$actions = [$action1, $action2];
		$notification->method('getActions')->willReturn($actions);

		$notification->expects($this->once())
			->method('setParsedSubject')
			->with('"owner" shared "folder" with you');
		$notification->expects($this->once())
			->method('setParsedMessage');

		$notification->expects($this->any())
			->method('addParsedAction')
			->withConsecutive([$action1], [$action2]);

		$this->groupManager->expects($this->once())
			->method('isInGroup')
			->with($this->equalTo('user1'), $this->equalTo('big group 1'))
			->willReturn(true);

		$this->notificationManager->expects($this->never())
			->method('markProcessed');

		$notification = $this->notifier->prepare($notification, 'en_US');
	}

	public function providesPrepareWithConfig() {
		return [
			// without behalf
			[
				'local_share',
				['owner', 'owner', 'folder'],
				['displayname owner', 'displayname owner'],
				['email@owner', 'email@owner'],
				'id',
				'"displayname owner (owner)" shared "folder" with you',
			],
			[
				'local_share',
				['owner', 'owner', 'folder'],
				['displayname owner', 'displayname owner'],
				['email@owner', 'email@owner'],
				'email',
				'"displayname owner (email@owner)" shared "folder" with you',
			],
			[
				'local_share',
				['owner', 'owner', 'folder'],
				['displayname owner', 'displayname owner'],
				['email@owner', 'email@owner'],
				'',
				'"displayname owner" shared "folder" with you',
			],
			// with behalf
			[
				'local_share',
				['owner', 'alf', 'folder'],
				['displayname owner', 'da1f'],
				['email@owner', 'a1f@ex.com'],
				'id',
				'"displayname owner (owner)" shared "folder" with you (on behalf of "da1f (alf)")',
			],
			[
				'local_share',
				['owner', 'alf', 'folder'],
				['displayname owner', 'da1f'],
				['email@owner', 'a1f@ex.com'],
				'email',
				'"displayname owner (email@owner)" shared "folder" with you (on behalf of "da1f (a1f@ex.com)")',
			],
			[
				'local_share',
				['owner', 'alf', 'folder'],
				['displayname owner', 'da1f'],
				['email@owner', 'a1f@ex.com'],
				'',
				'"displayname owner" shared "folder" with you (on behalf of "da1f")',
			],
		];
	}

	/**
	 * @dataProvider providesPrepareWithConfig
	 */
	public function testPrepareWithCustomConfig($subject, $subjectParams, $displaynames, $emails, $extraField, $expectedSubject) {
		$user1 = $this->createMock(IUser::class);
		$user1->method('getDisplayName')->willReturn($displaynames[0]);
		$user1->method('getEMailAddress')->willReturn($emails[0]);

		$user2 = $this->createMock(IUser::class);
		$user2->method('getDisplayName')->willReturn($displaynames[1]);
		$user2->method('getEMailAddress')->willReturn($emails[1]);

		$this->userManager->method('get')
			->will($this->returnValueMap([
				[$subjectParams[0], false, $user1],
				[$subjectParams[1], false, $user2],
		]));

		$this->config->method('getAppValue')
			->will($this->returnValueMap([
				['core', 'user_additional_info_field', '', $extraField]
		]));

		$share = $this->createMock(IShare::class);
		$share->method('getShareType')->willReturn(\OCP\Share::SHARE_TYPE_USER);

		$this->shareManager->method('getShareById')->willReturn($share);

		$notification = $this->createMock(INotification::class);

		$notification->method('getApp')->willReturn('files_sharing');
		$notification->method('getObjectType')->willReturn('local_share');
		$notification->method('getSubject')->willReturn($subject);
		$notification->method('getSubjectParameters')->willReturn($subjectParams);
		// duplicate the same subject parameters for the message
		$notification->method('getMessage')->willReturn($subject);
		$notification->method('getMessageParameters')->willReturn($subjectParams);

		$action1 = $this->createMock(IAction::class);
		$action1->method('getLabel')->willReturn('accept');
		$action1->expects($this->once())
			->method('setParsedLabel')
			->with('Accept')
			->will($this->returnSelf());

		$action2 = $this->createMock(IAction::class);
		$action2->method('getLabel')->willReturn('decline');
		$action2->expects($this->once())
			->method('setParsedLabel')
			->with('Decline')
			->will($this->returnSelf());
		$action2->expects($this->never())
			->method('setPrimary');

		$actions = [$action1, $action2];
		$notification->method('getActions')->willReturn($actions);

		$notification->expects($this->once())
			->method('setParsedSubject')
			->with($expectedSubject);
		$notification->expects($this->once())
			->method('setParsedMessage');

		$notification->expects($this->any())
			->method('addParsedAction')
			->withConsecutive([$action1], [$action2]);

		$notification = $this->notifier->prepare($notification, 'en_US');
	}

	/**
	 */
	public function testPrepareShareWithGroupNotMemberAnyLonger() {
		$this->expectException(\InvalidArgumentException::class);

		$share = $this->createMock(IShare::class);
		$share->method('getShareType')->willReturn(\OCP\Share::SHARE_TYPE_GROUP);
		$share->method('getSharedWith')->willReturn('big group 1');

		$this->shareManager->method('getShareById')->willReturn($share);

		$notification = $this->createMock(INotification::class);

		$notification->method('getApp')->willReturn('files_sharing');
		$notification->method('getObjectType')->willReturn('local_share');
		$notification->method('getSubject')->willReturn('local_share');
		$notification->method('getSubjectParameters')->willReturn(['owner', 'owner', 'folder']);
		$notification->method('getUser')->willReturn('user1');

		$this->groupManager->expects($this->once())
			->method('isInGroup')
			->with($this->equalTo('user1'), $this->equalTo('big group 1'))
			->willReturn(false);

		$this->notificationManager->expects($this->once())
			->method('markProcessed')
			->with($this->identicalTo($notification));

		$this->notifier->prepare($notification, 'en_US');
	}

	/**
	 */
	public function testPrepareMissingShare() {
		$this->expectException(\InvalidArgumentException::class);

		$this->shareManager->method('getShareById')
			->will($this->throwException(new ShareNotFound()));

		$notification = $this->createMock(INotification::class);

		$notification->method('getApp')->willReturn('files_sharing');
		$notification->method('getObjectType')->willReturn('local_share');
		$notification->method('getSubject')->willReturn('local_share');
		$notification->method('getSubjectParameters')->willReturn(['owner', 'owner', 'folder']);
		$notification->method('getUser')->willReturn('user1');

		$this->notificationManager->expects($this->once())
			->method('markProcessed')
			->with($this->identicalTo($notification));

		$this->notifier->prepare($notification, 'en_US');
	}
}
