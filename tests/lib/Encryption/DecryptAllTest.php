<?php
/**
 * @author Björn Schießle <schiessle@owncloud.com>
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
 * Modified by BW-Tech GmbH on 2026-12-29.
 * Changes:
 *   - cover accounts whose key cannot be opened
 *   - doctrine/dbal:3 (#41450)
 */

namespace Test\Encryption;

use Doctrine\DBAL\Result;
use OC\Encryption\DecryptAll;
use OC\Encryption\Exceptions\DecryptionFailedException;
use OC\Encryption\Manager;
use OC\Files\Cache\Cache;
use OC\Files\FileInfo;
use OC\Files\ObjectStore\ObjectStoreStorage;
use OC\Files\View;
use OC\User\AccountMapper;
use OC\User\AccountTermMapper;
use OC\User\SyncService;
use OCA\Files_Sharing\SharedStorage;
use OCP\DB\QueryBuilder\IExpressionBuilder;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\Encryption\IEncryptionModule;
use OCP\IConfig;
use OCP\IDBConnection;
use OCP\ILogger;
use OCP\IUser;
use OCP\IUserManager;
use OCP\UserInterface;
use OCP\Util\UserSearch;
use Symfony\Component\Console\Formatter\OutputFormatterInterface;
use Symfony\Component\Console\Helper\ProgressBar;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Output\NullOutput;
use Symfony\Component\Console\Output\OutputInterface;
use Test\TestCase;
use Test\Traits\UserTrait;

/**
 * Class DecryptAllTest
 *
 * @group DB
 *
 * @package Test\Encryption
 */
class DecryptAllTest extends TestCase {
	use UserTrait;
	/** @var \PHPUnit\Framework\MockObject\MockObject | IUserManager */
	protected $userManager;

	/** @var \PHPUnit\Framework\MockObject\MockObject | Manager */
	protected $encryptionManager;

	/** @var \PHPUnit\Framework\MockObject\MockObject | View */
	protected $view;

	/** @var \PHPUnit\Framework\MockObject\MockObject | ILogger */
	protected $logger;

	/** @var  \PHPUnit\Framework\MockObject\MockObject | \Symfony\Component\Console\Input\InputInterface */
	protected $inputInterface;

	/** @var  \PHPUnit\Framework\MockObject\MockObject | \Symfony\Component\Console\Output\OutputInterface */
	protected $outputInterface;

	/** @var  \PHPUnit\Framework\MockObject\MockObject | \OCP\UserInterface */
	protected $userInterface;

	/** @var  DecryptAll */
	protected $instance;

	public function setUp(): void {
		parent::setUp();

		$this->userManager = $this->getMockBuilder(IUserManager::class)
			->disableOriginalConstructor()->getMock();
		$this->encryptionManager = $this->getMockBuilder(Manager::class)
			->disableOriginalConstructor()->getMock();
		$this->view = $this->getMockBuilder(View::class)
			->disableOriginalConstructor()->getMock();
		$this->logger = $this->getMockBuilder(ILogger::class)
			->disableOriginalConstructor()->getMock();
		$this->inputInterface = $this->getMockBuilder(InputInterface::class)
			->disableOriginalConstructor()->getMock();
		$this->outputInterface = $this->getMockBuilder(OutputInterface::class)
			->disableOriginalConstructor()->getMock();
		$this->userInterface = $this->getMockBuilder(UserInterface::class)
			->disableOriginalConstructor()->getMock();

		$outputFormatterInterface = $this->createMock(OutputFormatterInterface::class);
		$outputFormatterInterface->expects($this->any())->method('isDecorated')
			->willReturn(false);
		$this->outputInterface->expects($this->any())->method('getFormatter')
			->willReturn($outputFormatterInterface);

		$this->instance = new DecryptAll($this->encryptionManager, $this->userManager, $this->view, $this->logger);

		self::invokePrivate($this->instance, 'input', [$this->inputInterface]);
		self::invokePrivate($this->instance, 'output', [$this->outputInterface]);
	}

	public function testDecryptAllFailsToDecrypt() {
		/** @var DecryptAll | \PHPUnit\Framework\MockObject\MockObject |  $instance */
		$instance = $this->getMockBuilder(DecryptAll::class)
			->setConstructorArgs(
				[
					$this->encryptionManager,
					$this->userManager,
					$this->view,
					$this->logger
				]
			)
			->setMethods(['prepareEncryptionModules', 'decryptAllUsersFiles'])
			->getMock();

		$instance->expects($this->once())
			->method('decryptAllUsersFiles')
			->with('user1');

		self::invokePrivate($instance, 'failed', [['user1' => [['path' => 'a.txt', 'exception' => new \Exception('Missing file')]]]]);
		$this->assertTrue($instance->decryptAll($this->inputInterface, $this->outputInterface, 'user1'));
		$this->assertTrue($instance->hasFailed());
	}

	/**
	 * Lässt sich der Schlüssel eines Kontos nicht öffnen, endete der Lauf dort mit
	 * „all files could be decrypted successfully!“, und die übrigen Konten blieben verschlüsselt.
	 */
	public function testAMissingKeySkipsOnlyItsAccount(): void {
		/** @var DecryptAll | \PHPUnit\Framework\MockObject\MockObject $instance */
		$instance = $this->getMockBuilder(DecryptAll::class)
			->setConstructorArgs([$this->encryptionManager, $this->userManager, $this->view, $this->logger])
			->setMethods(['prepareEncryptionModules', 'decryptUsersFiles'])
			->getMock();
		$users = \array_map(function ($uid) {
			$user = $this->createMock(IUser::class);
			$user->method('getUID')->willReturn($uid);
			return $user;
		}, ['user1', 'user2', 'user3']);
		$this->userManager->method('countSeenUsers')->willReturn(3);
		$this->userManager->method('callForSeenUsers')->willReturnCallback(function ($callback) use ($users) {
			foreach ($users as $user) {
				if ($callback($user) === false) {
					break;
				}
			}
		});
		$instance->method('prepareEncryptionModules')->willReturnCallback(fn ($uid) => $uid !== 'user2');
		$decrypted = [];
		$instance->method('decryptUsersFiles')->willReturnCallback(function ($uid, $progress, $message) use (&$decrypted) {
			$decrypted[] = $message;
		});
		$written = '';
		$this->outputInterface->method('writeln')->willReturnCallback(function ($line) use (&$written) {
			$written .= $line . "\n";
		});
		$config = \OC::$server->getConfig();
		$config->setAppValue('encryption', 'userSpecificKey', '1');
		try {
			$this->assertTrue($instance->decryptAll($this->inputInterface, $this->outputInterface));
		} finally {
			$config->deleteAppValue('encryption', 'userSpecificKey');
		}

		$this->assertSame(['user1 (1 of 3)', 'user3 (3 of 3)'], $decrypted);
		$this->assertTrue($instance->hasFailed());
		$this->assertStringNotContainsString('successfully', $written);
		$this->assertStringContainsString('/user2/ - The key of this account could not be opened', $written);
	}

	public function dataDecryptAll() {
		return [
			[true, 'user1', true],
			[false, 'user1', true],
			[true, '0', true],
			[false, '0', true],
			[true, '', false],
		];
	}

	/**
	 * @dataProvider dataDecryptAll
	 * @param bool $prepareResult
	 * @param string $user
	 * @param bool $userExistsChecked
	 */
	public function testDecryptAll($prepareResult, $user, $userExistsChecked) {
		if ($userExistsChecked) {
			$this->userManager->expects($this->once())->method('userExists')->willReturn(true);
		} else {
			$this->userManager->expects($this->never())->method('userExists');
		}
		/** @var DecryptAll | \PHPUnit\Framework\MockObject\MockObject |  $instance */
		$instance = $this->getMockBuilder(DecryptAll::class)
			->setConstructorArgs(
				[
					$this->encryptionManager,
					$this->userManager,
					$this->view,
					$this->logger
				]
			)
			->setMethods(['prepareEncryptionModules', 'decryptAllUsersFiles'])
			->getMock();

		\OC::$server->getAppConfig()->setValue('encryption', 'useMasterKey', '1');

		$instance->expects($this->once())
			->method('prepareEncryptionModules')
			->with($user)
			->willReturn($prepareResult);

		if ($prepareResult) {
			$instance->expects($this->once())
				->method('decryptAllUsersFiles')
				->with($user);
		} else {
			$instance->expects($this->never())->method('decryptAllUsersFiles');
		}

		$this->assertSame($prepareResult, $instance->decryptAll($this->inputInterface, $this->outputInterface, $user));
		$this->assertFalse($instance->hasFailed());

		\OC::$server->getAppConfig()->deleteKey('encryption', 'useMasterKey');
	}

	/**
	 * test decrypt all call with a user who doesn't exists
	 */
	public function testDecryptAllWrongUser() {
		$this->userManager->expects($this->once())->method('userExists')->willReturn(false);
		$this->outputInterface->expects($this->once())->method('writeln')
			->with('User "user1" does not exist. Please check the username and try again');

		$this->assertFalse(
			$this->instance->decryptAll($this->inputInterface, $this->outputInterface, 'user1')
		);
	}

	public function dataTrueFalse() {
		return [
			[true],
			[false],
		];
	}

	/**
	 * @dataProvider dataTrueFalse
	 * @param bool $success
	 */
	public function testPrepareEncryptionModules($success) {
		$user = 'user1';

		$dummyEncryptionModule = $this->getMockBuilder(IEncryptionModule::class)
			->disableOriginalConstructor()->getMock();

		$dummyEncryptionModule->expects($this->once())
			->method('prepareDecryptAll')
			->with($this->inputInterface, $this->outputInterface, $user)
			->willReturn($success);

		$callback = function () use ($dummyEncryptionModule) {
			return $dummyEncryptionModule;
		};
		$moduleDescription = [
			'id' => 'id',
			'displayName' => 'displayName',
			'callback' => $callback
		];

		$this->encryptionManager->expects($this->once())
			->method('getEncryptionModules')
			->willReturn([$moduleDescription]);

		$this->assertSame(
			$success,
			self::invokePrivate($this->instance, 'prepareEncryptionModules', [$user])
		);
	}

	public function testNoUsersSeen() {
		static::createUser('user1', 'user1');
		/** @var DecryptAll | \PHPUnit\Framework\MockObject\MockObject |  $instance */
		$instance = $this->getMockBuilder(DecryptAll::class)
			->setConstructorArgs(
				[
					$this->encryptionManager,
					$this->userManager,
					$this->view,
					$this->logger
				]
			)
			->setMethods(['decryptUsersFiles'])
			->getMock();

		self::invokePrivate($instance, 'input', [$this->inputInterface]);
		self::invokePrivate($instance, 'output', [$this->outputInterface]);

		$function = function (IUser $user) {
			$users[] = $user->getUID();
		};

		$this->userManager->expects($this->once())
			->method('countSeenUsers')
			->willReturn(0);

		$result = self::invokePrivate($instance, 'decryptAllUsersFiles', []);
		$this->assertEquals(false, $result);
	}

	/**
	 * @dataProvider dataTestDecryptAllUsersFiles
	 */
	public function testDecryptAllUsersFiles($user) {
		/** @var DecryptAll | \PHPUnit\Framework\MockObject\MockObject |  $instance */
		$instance = $this->getMockBuilder(DecryptAll::class)
			->setConstructorArgs(
				[
					$this->encryptionManager,
					$this->userManager,
					$this->view,
					$this->logger
				]
			)
			->setMethods(['decryptUsersFiles', 'prepareEncryptionModules'])
			->getMock();

		self::invokePrivate($instance, 'input', [$this->inputInterface]);
		self::invokePrivate($instance, 'output', [$this->outputInterface]);

		if (empty($user)) {
			$progress = new ProgressBar($this->outputInterface);
			$this->userManager->expects($this->once())
				->method('countSeenUsers')
				->willReturn(2);
			$this->userManager->expects($this->once())
				->method('callForSeenUsers')
				->will($this->returnCallback(function () use ($instance, $progress) {
					self::invokePrivate($instance, 'decryptUsersFiles', ['user1', $progress, '']);
					self::invokePrivate($instance, 'decryptUsersFiles', ['user2', $progress, '']);
				}));
			$instance
				->expects($this->exactly(2))
				->method('decryptUsersFiles')
				->withConsecutive(
					['user1'],
					['user2'],
				);
			\OC::$server->getConfig()->setAppValue('encryption', 'userSpecificKey', '0');
		} else {
			\OC::$server->getConfig()->setAppValue('encryption', 'userSpecificKey', '1');
			$iUser = $this->createMock(IUser::class);
			$iUser->expects($this->once())
				->method('getUID')
				->willReturn($user);
			$this->userManager->expects($this->once())
				->method('get')
				->willReturn($iUser);
			if ($user === 'userfails') {
				$instance->expects($this->once())
					->method('prepareEncryptionModules')
					->willReturn(false);
			} else {
				$instance->expects($this->once())
					->method('decryptUsersFiles')
					->with($user);
				$instance->expects($this->once())
					->method('prepareEncryptionModules')
					->willReturn(true);
			}
		}

		$result = self::invokePrivate($instance, 'decryptAllUsersFiles', [$user]);
		if ($user !== 'userfails') {
			$this->assertEquals(true, $result);
		} else {
			$this->assertFalse($result);
		}
		$this->assertSame($user === 'userfails', $instance->hasFailed());
	}

	public function providerDecryptAllUsersFilesUsersSeen() {
		return [
			[true],
			[false]
		];
	}

	/**
	 * @dataProvider providerDecryptAllUsersFilesUsersSeen
	 */
	public function testDecryptAllUsersFilesUsersSeen($prepareEncryptionModulesReturn) {
		$user1 = [
			'id' => 1,
			'email' => null,
			'user_id' => 'user1',
			'lower_user_id' => 'user1',
			'display_name' => 'user1',
			'quota' => null,
			'last_login' => '1527174420',
			'backend' => 'OC\User\Database',
			'home' => '',
			'state' => 1
		];

		$iConfig = $this->createMock(IConfig::class);
		$idbConnection = $this->createMock(IDBConnection::class);
		$iqueryBuilder = $this->createMock(IQueryBuilder::class);
		$iexpressionBuilder = $this->createMock(IExpressionBuilder::class);
		$resultStatement = $this->createMock(Result::class);
		$resultStatement
			->method('fetchAssociative')
			->willReturnOnConsecutiveCalls(
				['count' => '1'],
				$user1,
				$user1,
			);
		$resultStatement
			->method('free');
		$iexpressionBuilder
			->method('gt')
			->willReturn('2');
		$iqueryBuilder
			->method('select')
			->willReturn($iqueryBuilder);
		$iqueryBuilder
			->method('from')
			->willReturn($iqueryBuilder);
		$iqueryBuilder->expects($this->any())
			->method('where')
			->willReturn($iqueryBuilder);
		$iqueryBuilder->expects($this->any())
			->method('expr')
			->willReturn($iexpressionBuilder);
		$iqueryBuilder->expects($this->any())
			->method('execute')
			->willReturn($resultStatement);
		$idbConnection->expects($this->any())
			->method('getQueryBuilder')
			->willReturn($iqueryBuilder);

		$accountTermMapper = $this->createMock(AccountTermMapper::class);
		$accountMapper = new AccountMapper($iConfig, $idbConnection, $accountTermMapper);
		$utilSearch = $this->createMock(UserSearch::class);
		$syncService = $this->createMock(SyncService::class);

		$iUsers = [$this->createMock(IUser::class), $this->createMock(IUser::class)];
		$iUsers[0]->expects($this->any())
			->method('getUID')
			->willReturn('user1');
		$iUsers[1]->expects($this->any())
			->method('getUID')
			->willReturn('user2');

		$userManager = new \OC\User\Manager($iConfig, $this->logger, $accountMapper, $syncService, $utilSearch);
		$user = '';
		/** @var DecryptAll | \PHPUnit\Framework\MockObject\MockObject |  $instance */
		$instance = $this->getMockBuilder(DecryptAll::class)
			->setConstructorArgs(
				[
					$this->encryptionManager,
					$userManager,
					$this->view,
					$this->logger
				]
			)
			->setMethods(['decryptUsersFiles', 'prepareEncryptionModules'])
			->getMock();

		self::invokePrivate($instance, 'input', [$this->inputInterface]);
		self::invokePrivate($instance, 'output', [$this->outputInterface]);

		\OC::$server->getAppConfig()->setValue('encryption', 'userSpecificKey', '1');

		if (empty($user)) {
			$instance->expects($this->any())
				->method('prepareEncryptionModules')
				->willReturn($prepareEncryptionModulesReturn);
		}

		$result = self::invokePrivate($instance, 'decryptAllUsersFiles', [$user]);
		$this->assertTrue($result);
	}

	public function dataTestDecryptAllUsersFiles() {
		return [
			['user1'],
			['userfails'],
			['']
		];
	}

	public function providesData() {
		return[
			['called', \OC\Files\Storage\Local::class],
			['exception', \OC\Files\Storage\Local::class],
			['exception2', \OC\Files\Storage\Local::class],
			['skip', SharedStorage::class],
			['skip', \OCA\Files_Sharing\External\Storage::class],
		];
	}
	/**
	 * @param $throwsExceptionInDecrypt
	 * @dataProvider providesData
	 */
	public function testDecryptUsersFiles($decryptBehavior, $storageClass) {
		$storage = $this->createMock($storageClass);
		$storage->expects($this->any())
			->method('instanceOfStorage')
			->will($this->returnCallback(function ($className) use ($storage) {
				return ($storage instanceof $className);
			}));

		/** @var DecryptAll | \PHPUnit\Framework\MockObject\MockObject  $instance */
		$instance = $this->getMockBuilder(DecryptAll::class)
			->setConstructorArgs(
				[
					$this->encryptionManager,
					$this->userManager,
					$this->view,
					$this->logger
				]
			)
			->setMethods(['decryptFile'])
			->getMock();

		if ($decryptBehavior !== 'skip') {
			$this->view
				->expects($this->exactly(2))
				->method('getDirectoryContent')
				->withConsecutive(
					['/user1/files'],
					['/user1/files/foo'],
				)
				->willReturnOnConsecutiveCalls(
					[
						new FileInfo('path', $storage, 'intPath', ['name' => 'foo', 'type'=>'dir'], null),
						new FileInfo('path', $storage, 'intPath', ['name' => 'bar', 'type'=>'file', 'encrypted'=>true], null)
					],
					[
						new FileInfo('path', $storage, 'intPath', ['name' => 'subfile', 'type'=>'file', 'encrypted'=>true], null)
					]
				);
		} else {
			$this->view
				->method('getDirectoryContent')
				->with('/user1/files')
				->willReturn(
					[
						new FileInfo('path', $storage, 'intPath', ['name' => 'foo', 'type'=>'dir'], null),
						new FileInfo('path', $storage, 'intPath', ['name' => 'bar', 'type'=>'file', 'encrypted'=>true], null)
					]
				);
		}

		$this->view->expects($this->any())->method('is_dir')
			->willReturnCallback(
				function ($path) {
					// "files" ist Startpunkt des Durchlaufs, "files_versions"
					// und "files_trashbin" gibt es in diesem Fall nicht
					if ($path === '/user1/files' || $path === '/user1/files/foo') {
						return true;
					}
					return false;
				}
			);

		if (($decryptBehavior === 'exception') || ($decryptBehavior === 'exception2')) {
			$instance->expects($this->exactly(2))
				->method('decryptFile')
				->withConsecutive(['/user1/files/bar'])
				->willThrowException(new \Exception());
			if ($decryptBehavior === 'exception2') {
				self::invokePrivate($instance, 'failed', [['user1' => [['path' => 'a.txt', 'exception' => new \Exception('Missing file')]]]]);
			}
		} elseif ($decryptBehavior === 'skip') {
			$instance->expects($this->never())
				->method('decryptFile');
		} else {
			$instance->expects($this->exactly(2))
				->method('decryptFile')
				->withConsecutive(
					['/user1/files/bar'],
					['/user1/files/foo/subfile'],
				);
		}

		$progressBar = new ProgressBar(new NullOutput());

		self::invokePrivate($instance, 'decryptUsersFiles', ['user1', $progressBar, '']);
	}

	/**
	 * files_versions und files_trashbin müssen mit entschlüsselt werden, sonst
	 * blockieren ihre verbliebenen "encrypted"-Kennzeichen encryption:disable.
	 */
	public function testDecryptUsersFilesAlsoCoversVersionsAndTrashbin() {
		/** @var DecryptAll | \PHPUnit\Framework\MockObject\MockObject  $instance */
		$instance = $this->getMockBuilder(DecryptAll::class)
			->setConstructorArgs(
				[
					$this->encryptionManager,
					$this->userManager,
					$this->view,
					$this->logger
				]
			)
			->setMethods(['decryptFile'])
			->getMock();

		// alle drei Ordner der obersten Ebene existieren für diesen Nutzer
		$this->view->expects($this->any())->method('is_dir')
			->willReturnCallback(function ($path) {
				return \in_array($path, [
					'/user1/files',
					'/user1/files_versions',
					'/user1/files_trashbin',
				], true);
			});

		$storage = $this->createMock(\OC\Files\Storage\Local::class);
		$storage->expects($this->any())->method('instanceOfStorage')->willReturn(false);

		$visited = [];
		$this->view->expects($this->exactly(3))
			->method('getDirectoryContent')
			->willReturnCallback(function ($root) use (&$visited) {
				$visited[] = $root;
				return [];
			});

		$progressBar = new ProgressBar(new NullOutput());
		self::invokePrivate($instance, 'decryptUsersFiles', ['user1', $progressBar, '']);

		\sort($visited);
		$this->assertEquals(
			['/user1/files', '/user1/files_trashbin', '/user1/files_versions'],
			$visited
		);
	}

	public function testDecryptFile() {
		$path = 'test.txt';

		/** @var DecryptAll | \PHPUnit\Framework\MockObject\MockObject  $instance */
		$instance = $this->getMockBuilder(DecryptAll::class)
			->setConstructorArgs(
				[
					$this->encryptionManager,
					$this->userManager,
					$this->view,
					$this->logger
				]
			)
			->setMethods(['getTimestamp'])
			->getMock();

		$instance->expects($this->any())->method('getTimestamp')->willReturn(42);

		$this->view->expects($this->once())
			->method('copy')
			->with($path, $path . '.decrypted.42.part');
		$this->view->expects($this->once())
			->method('rename')
			->with($path . '.decrypted.42.part', $path);
		$storage = $this->createMock('\OC\Files\Storage\Storage');
		$fileCache = $this->createMock(Cache::class);
		$fileCache->expects($this->once())
			->method('put')
			->with('test.txt', ['encrypted' => 0]);
		$storage->expects($this->once())
			->method('getCache')
			->willReturn($fileCache);
		$this->view->expects($this->once())
			->method('resolvePath')
			->willReturn([$storage, 'test.txt']);

		$this->assertTrue(
			self::invokePrivate($instance, 'decryptFile', [$path])
		);
	}

	/**
	 * Versionen dürfen nicht per View::copy() entschlüsselt werden: der
	 * Verschlüsselungs-Wrapper kopiert innerhalb von files_versions 1:1, der
	 * Inhalt bliebe verschlüsselt. Erwartet wird entschlüsseltes Lesen und
	 * unverschlüsseltes Schreiben über Streams.
	 */
	public function testDecryptFileStreamsVersionsInsteadOfCopy() {
		$path = '/user1/files_versions/test.txt.v1234';
		$target = $path . '.decrypted.42.part';

		/** @var DecryptAll | \PHPUnit\Framework\MockObject\MockObject  $instance */
		$instance = $this->getMockBuilder(DecryptAll::class)
			->setConstructorArgs(
				[
					$this->encryptionManager,
					$this->userManager,
					$this->view,
					$this->logger
				]
			)
			->setMethods(['getTimestamp'])
			->getMock();
		$instance->expects($this->any())->method('getTimestamp')->willReturn(42);

		$in = \fopen('php://memory', 'w+');
		\fwrite($in, 'klartext der version');
		\rewind($in);
		$tmpFile = \OC::$server->getTempManager()->getTemporaryFile();
		$out = \fopen($tmpFile, 'w');
		$closedOnRename = null;

		$this->view->expects($this->never())->method('copy');
		$this->view->expects($this->exactly(2))
			->method('fopen')
			->willReturnCallback(function ($file, $mode) use ($path, $target, $in, $out) {
				if ($file === $path && $mode === 'r') {
					return $in;
				}
				if ($file === $target && $mode === 'w') {
					return $out;
				}
				return false;
			});
		$this->view->expects($this->once())
			->method('rename')
			->with($target, $path)
			->willReturnCallback(function () use ($out, &$closedOnRename) {
				// erst nach dem Schließen umbenennen, sonst ist der
				// Dateicache des Ziels noch nicht fortgeschrieben
				$closedOnRename = !\is_resource($out);
				return true;
			});
		$storage = $this->createMock('\OC\Files\Storage\Storage');
		$fileCache = $this->createMock(Cache::class);
		$fileCache->expects($this->once())
			->method('put')
			->with('files_versions/test.txt.v1234', ['encrypted' => 0]);
		$storage->expects($this->once())
			->method('getCache')
			->willReturn($fileCache);
		$this->view->expects($this->once())
			->method('resolvePath')
			->willReturn([$storage, 'files_versions/test.txt.v1234']);

		$this->assertTrue(
			self::invokePrivate($instance, 'decryptFile', [$path])
		);
		$this->assertTrue($closedOnRename);
		$this->assertSame('klartext der version', \file_get_contents($tmpFile));
	}

	/**
	 * Versionen im Papierkorb behandelt der Wrapper nicht als Version, dort
	 * bleibt es beim normalen Kopieren.
	 */
	public function testIsVersion() {
		$instance = new DecryptAll(
			$this->encryptionManager,
			$this->userManager,
			$this->view,
			$this->logger
		);
		$this->assertTrue(self::invokePrivate($instance, 'isVersion', ['/user1/files_versions/a.txt.v1']));
		$this->assertTrue(self::invokePrivate($instance, 'isVersion', ['/user1/files_versions/sub/a.txt.v1']));
		$this->assertFalse(self::invokePrivate($instance, 'isVersion', ['/user1/files/files_versions/a.txt']));
		$this->assertFalse(self::invokePrivate($instance, 'isVersion', ['/user1/files_trashbin/versions/a.txt.v1.d2']));
		$this->assertFalse(self::invokePrivate($instance, 'isVersion', ['/user1/files_versions']));
	}

	public function providesSilentFailures(): array {
		return [
			// [Rückgabe von copy(), Rückgabe von rename(), wird rename() überhaupt erreicht]
			'copy scheitert still' => [false, true, false],
			'rename scheitert still' => [true, false, true],
		];
	}

	/**
	 * copy() und rename() melden manche Fehler nur über den Rückgabewert. Dann darf
	 * die Datei nicht als entschlüsselt gelten: kein encrypted=0 im Dateicache, die
	 * halbe Kopie wird entfernt, der Aufrufer bekommt eine Ausnahme.
	 *
	 * @dataProvider providesSilentFailures
	 */
	public function testDecryptFileKeepsTheFlagWhenCopyOrRenameFailSilently(bool $copyResult, bool $renameResult, bool $renameReached): void {
		$path = '/user1/files_trashbin/files/test.txt.d1234';
		$target = $path . '.decrypted.42.part';

		/** @var DecryptAll | \PHPUnit\Framework\MockObject\MockObject  $instance */
		$instance = $this->getMockBuilder(DecryptAll::class)
			->setConstructorArgs([$this->encryptionManager, $this->userManager, $this->view, $this->logger])
			->setMethods(['getTimestamp'])
			->getMock();
		$instance->expects($this->any())->method('getTimestamp')->willReturn(42);

		$this->view->expects($this->once())->method('copy')->with($path, $target)->willReturn($copyResult);
		$this->view->expects($renameReached ? $this->once() : $this->never())
			->method('rename')->with($target, $path)->willReturn($renameResult);
		// der Dateicache wird nicht angefasst
		$this->view->expects($this->never())->method('resolvePath');
		$this->view->expects($this->once())->method('file_exists')->with($target)->willReturn(true);
		// entfernt wird nur die Kopie, nie die Quelle
		$this->view->expects($this->once())->method('unlink')->with($target);

		try {
			$this->invokePrivate($instance, 'decryptFile', [$path]);
			$this->fail('decryptFile() muss den stillen Fehlschlag melden');
		} catch (\RuntimeException $e) {
			$this->assertStringContainsString($path, $e->getMessage());
		}
	}

	/**
	 * Wirft das Entschlüsseln etwas anderes als DecryptionFailedException, bleibt
	 * keine halbe Kopie liegen und der Fehler geht unverändert an den Aufrufer.
	 */
	public function testDecryptFileRemovesThePartialCopyOnAnyError(): void {
		$path = '/user1/files_trashbin/files/test.txt.d1234';
		$target = $path . '.decrypted.42.part';

		/** @var DecryptAll | \PHPUnit\Framework\MockObject\MockObject  $instance */
		$instance = $this->getMockBuilder(DecryptAll::class)
			->setConstructorArgs([$this->encryptionManager, $this->userManager, $this->view, $this->logger])
			->setMethods(['getTimestamp'])
			->getMock();
		$instance->expects($this->any())->method('getTimestamp')->willReturn(42);

		$error = new \ValueError('fread(): Argument #2 ($length) must be greater than 0');
		$this->view->expects($this->once())->method('copy')->willThrowException($error);
		$this->view->expects($this->never())->method('rename');
		$this->view->expects($this->never())->method('resolvePath');
		$this->view->expects($this->once())->method('file_exists')->with($target)->willReturn(true);
		$this->view->expects($this->once())->method('unlink')->with($target);

		try {
			$this->invokePrivate($instance, 'decryptFile', [$path]);
			$this->fail('Der Fehler muss weitergereicht werden');
		} catch (\ValueError $e) {
			$this->assertSame($error, $e);
		}
	}

	/**
	 * Test to verify the fileid after the decryptFile method should be same
	 */
	/**
	 * Eine Datei, die nur als verschlüsselt vermerkt war: Der Wrapper lehnt den ersten Zugriff ab und berichtigt den Eintrag
	 *
	 * @dataProvider dataTrueFalse
	 */
	public function testDecryptFileThatWasOnlyMarkedAsEncrypted(bool $corrected): void {
		$info = $this->createMock(\OC\Files\FileInfo::class);
		$info->method('isEncrypted')->willReturn(!$corrected);
		$this->view->method('copy')->willThrowException(new \RuntimeException('try again'));
		$this->view->method('getFileInfo')->with('/user/files_versions/test.txt.v1')->willReturn($info);
		$this->view->expects($this->never())->method('rename');
		$instance = new DecryptAll($this->encryptionManager, $this->userManager, $this->view, $this->logger);
		if (!$corrected) {
			$this->expectExceptionMessage('try again');
		}
		$this->view->method('fopen')->willThrowException(new \RuntimeException('try again'));

		$this->assertFalse(self::invokePrivate($instance, 'decryptFile', ['/user/files_versions/test.txt.v1']));
	}

	public function testDecryptFileForFileId() {
		$this->createUser('user1', 'user1');
		//To create /user1/files folder
		\OC::$server->getUserFolder('user1');

		$view = new View('/');
		$view->touch('/user1/files/test.txt');
		$this->markTestSkippedIfStorageHasOwnVersioning($view, '/user1/files/test.txt');
		$fileInfo = $view->getFileInfo('/user1/files/test.txt');

		$path = '/user1/files/test.txt';

		/** @var DecryptAll | \PHPUnit\Framework\MockObject\MockObject  $instance */
		$instance = $this->getMockBuilder(DecryptAll::class)
			->setConstructorArgs(
				[
					$this->encryptionManager,
					$this->userManager,
					$view,
					$this->logger
				]
			)
			->setMethods(['getTimestamp'])
			->getMock();

		$instance->expects($this->any())->method('getTimestamp')->willReturn(42);

		$this->assertTrue(
			self::invokePrivate($instance, 'decryptFile', [$path])
		);

		$view1 = new View('/');
		$newFileInfo = $view1->getFileInfo($path);
		$this->assertEquals($newFileInfo->getId(), $fileInfo->getId());
	}

	public function testDecryptFileFailure() {
		$path = 'test.txt';

		/** @var DecryptAll | \PHPUnit\Framework\MockObject\MockObject  $instance */
		$instance = $this->getMockBuilder(DecryptAll::class)
			->setConstructorArgs(
				[
					$this->encryptionManager,
					$this->userManager,
					$this->view,
					$this->logger
				]
			)
			->setMethods(['getTimestamp'])
			->getMock();

		$instance->expects($this->any())->method('getTimestamp')->willReturn(42);

		$this->view->expects($this->once())
			->method('copy')
			->with($path, $path . '.decrypted.42.part')
			->willReturnCallback(function () {
				throw new DecryptionFailedException();
			});

		$this->view->expects($this->never())->method('rename');
		$this->view->expects($this->once())
			->method('file_exists')
			->with($path . '.decrypted.42.part')
			->willReturn(true);
		$this->view->expects($this->once())
			->method('unlink')
			->with($path . '.decrypted.42.part');

		$this->assertFalse(
			self::invokePrivate($instance, 'decryptFile', [$path])
		);
	}

	/**
	 * This method is added for objectStore, as objectStore cannot preserve fileid.
	 * @param View $view
	 * @param $path
	 */
	private function markTestSkippedIfStorageHasOwnVersioning(View $view, $path) {
		list($storage, $internalPath) = $view->resolvePath($path);
		if ($storage->instanceOfStorage(ObjectStoreStorage::class)) {
			$this->markTestSkipped();
		}
	}
}
