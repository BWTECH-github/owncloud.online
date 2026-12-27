<?php
/**
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-07-02.
 * Changes:
 *   - cut per-request hot-path costs across session, cache, storage and status
 */

namespace Test\Files\Storage\Wrapper;

use OC\Encryption\Util;
use OC\Files\Cache\Cache;
use OC\Files\Mount\MountPoint;
use OC\Files\Storage\Temporary;
use OC\Files\Storage\Wrapper\Encryption;
use OC\Files\Storage\Wrapper\PermissionsMask;
use OC\Files\Stream\Close;
use OC\Files\Stream\Quota;
use OC\Files\View;
use OC\User\Manager;
use PHPUnit\Framework\MockObject\MockObject;
use Test\Files\Storage\Storage;
use Test\Files\Storage\RemoteStorage;

class EncryptionTest extends Storage {
	/**
	 * block size will always be 8192 for a PHP stream
	 * @see https://bugs.php.net/bug.php?id=21641
	 * @var integer
	 */
	protected $headerSize = 8192;

	/**
	 * @var Temporary
	 */
	private $sourceStorage;

	/**
	 * @var Encryption | MockObject
	 */
	protected $instance;

	/**
	 * @var \OC\Encryption\Keys\Storage | MockObject
	 */
	private $keyStore;

	/**
	 * @var Util | MockObject
	 */
	private $util;

	/**
	 * @var \OC\Encryption\Manager | MockObject
	 */
	private $encryptionManager;

	/**
	 * @var \OCP\Encryption\IEncryptionModule | MockObject
	 */
	private $encryptionModule;

	/**
	 * @var \OC\Encryption\Update | MockObject
	 */
	private $update;

	/**
	 * @var Cache | MockObject
	 */
	private $cache;

	/**
	 * @var \OC\Log | MockObject
	 */
	private $logger;

	/**
	 * @var \OC\Encryption\File | MockObject
	 */
	private $file;

	/**
	 * @var \OC\Files\Mount\MountPoint | MockObject
	 */
	private $mount;

	/**
	 * @var \OC\Files\Mount\Manager | MockObject
	 */
	private $mountManager;

	/**
	 * @var \OC\Group\Manager | MockObject
	 */
	private $groupManager;

	/**
	 * @var \OCP\IConfig | MockObject
	 */
	private $config;

	/** @var  \OC\Memcache\ArrayCache | MockObject */
	private $arrayCache;

	/** @var  integer dummy unencrypted size */
	private $dummySize = -1;

	protected function setUp(): void {
		parent::setUp();

		$mockModule = $this->buildMockModule();
		$this->encryptionManager = $this->getMockBuilder(\OC\Encryption\Manager::class)
			->disableOriginalConstructor()
			->setMethods(['getEncryptionModule', 'isEnabled'])
			->getMock();
		$this->encryptionManager->expects($this->any())
			->method('getEncryptionModule')
			->willReturn($mockModule);

		$this->arrayCache = $this->createMock(\OC\Memcache\ArrayCache::class);
		$this->config = $this->getMockBuilder(\OCP\IConfig::class)
			->disableOriginalConstructor()
			->getMock();
		$this->groupManager = $this->getMockBuilder(\OC\Group\Manager::class)
			->disableOriginalConstructor()
			->getMock();

		$userManager = $this->createMock(Manager::class);

		$this->util = $this->getMockBuilder(Util::class)
			->setMethods(['getUidAndFilename', 'isFile', 'isExcluded', 'getEncryptionModuleId'])
			->setConstructorArgs([new View(), $userManager, $this->groupManager, $this->config, $this->arrayCache])
			->getMock();
		$this->util->expects($this->any())
			->method('getUidAndFilename')
			->willReturnCallback(function ($path) {
				return ['user1', $path];
			});

		$this->file = $this->getMockBuilder(\OC\Encryption\File::class)
			->disableOriginalConstructor()
			->setMethods(['getAccessList'])
			->getMock();
		$this->file->expects($this->any())->method('getAccessList')->willReturn([]);

		$this->logger = $this->createMock(\OC\Log::class);

		$this->sourceStorage = new Temporary([]);

		$this->keyStore = $this->getMockBuilder(\OC\Encryption\Keys\Storage::class)
			->disableOriginalConstructor()->getMock();

		$this->update = $this->getMockBuilder(\OC\Encryption\Update::class)
			->disableOriginalConstructor()->getMock();

		$this->mount = $this->getMockBuilder(\OC\Files\Mount\MountPoint::class)
			->disableOriginalConstructor()
			->setMethods(['getOption'])
			->getMock();
		$this->mount->expects($this->any())->method('getOption')->willReturnCallback(function ($option, $default) {
			if ($option === 'encrypt' && $default === true) {
				global $mockedMountPointEncryptionEnabled;
				if ($mockedMountPointEncryptionEnabled !== null) {
					return $mockedMountPointEncryptionEnabled;
				}
			}
			return true;
		});

		$this->cache = $this->getMockBuilder(Cache::class)
			->disableOriginalConstructor()->getMock();
		$this->cache->expects($this->any())
			->method('get')
			->willReturnCallback(function ($path) {
				return ['encrypted' => false, 'path' => $path];
			});

		$this->mountManager = $this->getMockBuilder(\OC\Files\Mount\Manager::class)
			->disableOriginalConstructor()->getMock();
		$this->mountManager->expects($this->any())->method('findByStorageId')->willReturn([]);

		$this->instance = $this->getMockBuilder(Encryption::class)
			->setConstructorArgs(
				[
					[
						'storage' => $this->sourceStorage,
						'root' => 'foo',
						'mountPoint' => '/',
						'mount' => $this->mount
					],
					$this->encryptionManager, $this->util, $this->logger, $this->file, null, $this->keyStore, $this->update, $this->mountManager, $this->arrayCache
				]
			)
			->setMethods(['getMetaData', 'getCache', 'getEncryptionModule'])
			->getMock();

		$this->instance->expects($this->any())
			->method('getMetaData')
			->willReturnCallback(function ($path) {
				return ['encrypted' => true, 'size' => $this->dummySize, 'path' => $path];
			});

		$this->instance->expects($this->any())
			->method('getCache')
			->willReturn($this->cache);

		$this->instance->expects($this->any())
			->method('getEncryptionModule')
			->willReturn($mockModule);
	}

	/**
	 * @return MockObject
	 */
	protected function buildMockModule() {
		$this->encryptionModule = $this->getMockBuilder(\OCP\Encryption\IEncryptionModule::class)
			->disableOriginalConstructor()
			->setMethods(['getId', 'getDisplayName', 'begin', 'end', 'encrypt', 'decrypt', 'update', 'shouldEncrypt', 'getUnencryptedBlockSize', 'isReadable', 'encryptAll', 'prepareDecryptAll', 'isReadyForUser'])
			->getMock();

		$this->encryptionModule->expects($this->any())->method('getId')->willReturn('UNIT_TEST_MODULE');
		$this->encryptionModule->expects($this->any())->method('getDisplayName')->willReturn('Unit test module');
		$this->encryptionModule->expects($this->any())->method('begin')->willReturn([]);
		$this->encryptionModule->expects($this->any())->method('end')->willReturn('');
		$this->encryptionModule->expects($this->any())->method('encrypt')->willReturnArgument(0);
		$this->encryptionModule->expects($this->any())->method('decrypt')->willReturnArgument(0);
		$this->encryptionModule->expects($this->any())->method('update')->willReturn(true);
		$this->encryptionModule->expects($this->any())->method('shouldEncrypt')->willReturn(true);
		$this->encryptionModule->expects($this->any())->method('getUnencryptedBlockSize')->willReturn(8192);
		$this->encryptionModule->expects($this->any())->method('isReadable')->willReturn(true);
		return $this->encryptionModule;
	}

	/**
	 * @dataProvider dataTestGetMetaData
	 *
	 * @param string $path
	 * @param array $metaData
	 * @param bool $encrypted
	 * @param bool $unencryptedSizeSet
	 * @param int $storedUnencryptedSize
	 * @param array $expected
	 */
	public function testGetMetaData($path, $metaData, $encrypted, $unencryptedSizeSet, $storedUnencryptedSize, $expected) {
		$sourceStorage = $this->getMockBuilder(\OC\Files\Storage\Storage::class)
			->disableOriginalConstructor()->getMock();

		$cache = $this->getMockBuilder(Cache::class)
			->disableOriginalConstructor()->getMock();
		$cache->expects($this->any())
			->method('get')
			->willReturnCallback(
				function ($path) use ($encrypted) {
					return ['encrypted' => $encrypted, 'path' => $path, 'size' => 0, 'fileid' => 1];
				}
			);

		$this->instance = $this->getMockBuilder(Encryption::class)
			->setConstructorArgs(
				[
					[
						'storage' => $sourceStorage,
						'root' => 'foo',
						'mountPoint' => '/',
						'mount' => $this->mount
					],
					$this->encryptionManager, $this->util, $this->logger, $this->file, null, $this->keyStore, $this->update, $this->mountManager, $this->arrayCache
				]
			)
			->setMethods(['getCache', 'verifyUnencryptedSize'])
			->getMock();

		if ($unencryptedSizeSet) {
			self::invokePrivate($this->instance, 'unencryptedSize', [[$path => $storedUnencryptedSize]]);
		}

		$fileEntry = $this->getMockBuilder(Cache::class)
			->disableOriginalConstructor()->getMock();
		$sourceStorage->expects($this->once())->method('getMetaData')->with($path)
			->willReturn($metaData);
		$sourceStorage->expects($this->any())
			->method('getCache')
			->with($path)
			->willReturn($fileEntry);

		if (isset($metaData['fileid'])) {
			$fileId = $metaData['fileid'];
		} else {
			$fileId = null;
		}

		$fileEntry->expects($this->any())
			->method('get')
			->with($fileId);

		$this->instance->expects($this->any())->method('getCache')->willReturn($cache);
		$this->instance->expects($this->any())->method('verifyUnencryptedSize')
			->with($path, 0)->willReturn($expected['size']);

		$result = $this->instance->getMetaData($path);
		if (isset($expected['encrypted'])) {
			$this->assertSame($expected['encrypted'], (bool)$result['encrypted']);

			if (isset($expected['encryptedVersion'])) {
				$this->assertSame($expected['encryptedVersion'], $result['encryptedVersion']);
			}
		}
		$this->assertSame($expected['size'], $result['size']);
	}

	public function dataTestGetMetaData() {
		return [
			['/test.txt', ['size' => 42, 'encrypted' => 2, 'encryptedVersion' => 2, 'fileid' => 1], true, true, 12, ['size' => 12, 'encrypted' => true, 'encryptedVersion' => 2]],
			['/test.txt', [], true, true, 12, ['size' => 12]],
			['/test.txt', ['size' => 42, 'encrypted' => 0, 'fileid' => 1], false, false, 12, ['size' => 42, 'encrypted' => false]],
			['/test.txt', ['size' => 42, 'encrypted' => false, 'fileid' => 1], true, false, 12, ['size' => 12, 'encrypted' => true]]
		];
	}

	public function testFilesize() {
		$cache = $this->getMockBuilder(Cache::class)
			->disableOriginalConstructor()->getMock();
		$cache->expects($this->any())
			->method('get')
			->willReturn(['encrypted' => true, 'path' => '/test.txt', 'size' => 0, 'fileid' => 1]);

		$this->instance = $this->getMockBuilder(Encryption::class)
			->setConstructorArgs(
				[
					[
						'storage' => $this->sourceStorage,
						'root' => 'foo',
						'mountPoint' => '/',
						'mount' => $this->mount
					],
					$this->encryptionManager, $this->util, $this->logger, $this->file, null, $this->keyStore, $this->update, $this->mountManager, $this->arrayCache
				]
			)
			->setMethods(['getCache', 'verifyUnencryptedSize'])
			->getMock();

		$this->instance->expects($this->any())->method('getCache')->willReturn($cache);
		$this->instance->expects($this->any())->method('verifyUnencryptedSize')
			->willReturn(42);

		$this->assertSame(
			42,
			$this->instance->filesize('/test.txt')
		);
	}

	/**
	 * @dataProvider dataTestVerifyUnencryptedSize
	 *
	 * @param int $encryptedSize
	 * @param int $unencryptedSize
	 * @param bool $failure
	 * @param int $expected
	 */
	public function testVerifyUnencryptedSize($encryptedSize, $unencryptedSize, $failure, $expected) {
		$sourceStorage = $this->getMockBuilder(\OC\Files\Storage\Storage::class)
			->disableOriginalConstructor()->getMock();

		$this->instance = $this->getMockBuilder(Encryption::class)
			->setConstructorArgs(
				[
					[
						'storage' => $sourceStorage,
						'root' => 'foo',
						'mountPoint' => '/',
						'mount' => $this->mount
					],
					$this->encryptionManager, $this->util, $this->logger, $this->file, null, $this->keyStore, $this->update, $this->mountManager, $this->arrayCache
				]
			)
			->setMethods(['fixUnencryptedSize'])
			->getMock();

		$sourceStorage->expects($this->once())->method('filesize')->willReturn($encryptedSize);

		$this->instance->expects($this->any())->method('fixUnencryptedSize')
			->with('/test.txt', $encryptedSize, $unencryptedSize)
			->willReturnCallback(
				function () use ($failure, $expected) {
					if ($failure) {
						throw new \Exception();
					} else {
						return $expected;
					}
				}
			);

		$this->assertSame(
			$expected,
			self::invokePrivate($this->instance, 'verifyUnencryptedSize', ['/test.txt', $unencryptedSize])
		);
	}

	public function dataTestVerifyUnencryptedSize() {
		return [
			[120, 80, false, 80],
			[120, 120, false, 80],
			[120, -1, false, 80],
			[120, -1, true, -1]
		];
	}

	/**
	 * @dataProvider dataTestCopyAndRename
	 *
	 * @param string $source
	 * @param string $target
	 * @param $encryptionEnabled
	 * @param boolean $renameKeysReturn
	 */
	public function testRename(
		$source,
		$target,
		$encryptionEnabled,
		$renameKeysReturn
	) {
		if ($encryptionEnabled) {
			$this->keyStore
				->expects($this->once())
				->method('copyKeys')
				->willReturn($renameKeysReturn);
		} else {
			$this->keyStore
				->expects($this->never())->method('copyKeys');
		}
		$this->util->expects($this->any())
			->method('isFile')->willReturn(true);
		$this->encryptionManager->expects($this->once())
			->method('isEnabled')->willReturn($encryptionEnabled);

		$this->instance->mkdir($source);
		$this->instance->mkdir(\dirname($target));
		$this->instance->rename($source, $target);
	}

	public function testCopyEncryption() {
		$this->instance->file_put_contents('source.txt', 'bar');
		$this->instance->copy('source.txt', 'target.txt');
		$this->assertSame('bar', $this->instance->file_get_contents('target.txt'));
		$targetMeta = $this->instance->getMetaData('target.txt');
		$sourceMeta = $this->instance->getMetaData('source.txt');
		$this->assertSame($sourceMeta['encrypted'], $targetMeta['encrypted']);
		$this->assertSame($sourceMeta['size'], $targetMeta['size']);
	}
	
	public function testCopyFileToFile() {
		$storage = $this->getMockBuilder(\OC\Files\Storage\Storage::class)
			->disableOriginalConstructor()->getMock();

		$userManager = $this->createMock(Manager::class);
		$util = $this->getMockBuilder(Util::class)
			->setConstructorArgs(
				[
					new View(),
					$userManager,
					$this->groupManager,
					$this->config,
					$this->arrayCache
				]
			)->getMock();

		/** @var Encryption |MockObject  $instance */
		$instance = $this->getMockBuilder(Encryption::class)
			->setConstructorArgs(
				[
					[
						'storage' => $storage,
						'root' => 'foo',
						'mountPoint' => '/mountPoint',
						'mount' => $this->mount
					],
					$this->encryptionManager,
					$this->util,
					$this->logger,
					$this->file,
					null,
					$this->keyStore,
					$this->update,
					$this->mountManager,
					$this->arrayCache
				]
			)
			->setMethods(['copyFromStorage', 'isVersion', 'unlink'])
			->getMock();

		$util->expects($this->any())->method('isExcluded')-> willReturn(false);

		$instance->expects($this->once())->method('unlink')
			->with('test.txt');
		$instance->expects($this->any())->method('isVersion')
			->willReturn(false);
		$instance->expects($this->once())->method('copyFromStorage')
			->with($instance, 'test.txt.v1', 'test.txt')
			->willReturn(true);

		$result = $instance->copy('test.txt.v1', 'test.txt');

		$this->assertSame(true, $result);
	}

	public function testCopyVersionToFile() {
		$storage = $this->getMockBuilder(\OC\Files\Storage\Storage::class)
			->disableOriginalConstructor()->getMock();

		$userManager = $this->createMock(Manager::class);
		$util = $this->getMockBuilder(Util::class)
			->setConstructorArgs(
				[
					new View(),
					$userManager,
					$this->groupManager,
					$this->config,
					$this->arrayCache
				]
			)->getMock();

		/** @var Encryption |MockObject  $instance */
		$instance = $this->getMockBuilder(Encryption::class)
			->setConstructorArgs(
				[
					[
						'storage' => $storage,
						'root' => 'foo',
						'mountPoint' => '/mountPoint',
						'mount' => $this->mount
					],
					$this->encryptionManager,
					$this->util,
					$this->logger,
					$this->file,
					null,
					$this->keyStore,
					$this->update,
					$this->mountManager,
					$this->arrayCache
				]
			)
			->setMethods(['copyFromStorage', 'isVersion', 'unlink'])
			->getMock();

		$util->expects($this->any())->method('isExcluded')-> willReturn(false);

		$instance->expects($this->never())->method('unlink');
		$instance->expects($this->once())->method('isVersion')
			->willReturn(true);
		$instance->expects($this->once())->method('copyFromStorage')
			->with($instance, 'test.txt.v1', 'test.txt')
			->willReturn(true);

		$result = $instance->copy('test.txt.v1', 'test.txt');

		$this->assertSame(true, $result);
	}

	/**
	 * data provider for testCopyTesting() and dataTestCopyAndRename()
	 *
	 * @return array
	 */
	public function dataTestCopyAndRename() {
		return [
			['source', 'target', true, false, false],
			['source', 'target', true, true, false],
			['source', '/subFolder/target', true, false, false],
			['source', '/subFolder/target', true, true, true],
			['source', '/subFolder/target', false, true, false],
		];
	}

	public function testIsLocal() {
		$this->encryptionManager->expects($this->once())
			->method('isEnabled')->willReturn(true);
		$this->assertFalse($this->instance->isLocal());
	}

	/**
	 * @dataProvider dataTestRmdir
	 *
	 * @param string $path
	 * @param boolean $rmdirResult
	 * @param boolean $isExcluded
	 * @param boolean $encryptionEnabled
	 */
	public function testRmdir($path, $rmdirResult, $isExcluded, $encryptionEnabled) {
		$sourceStorage = $this->getMockBuilder(\OC\Files\Storage\Storage::class)
			->disableOriginalConstructor()->getMock();

		$util = $this->getMockBuilder(Util::class)->disableOriginalConstructor()->getMock();

		$sourceStorage->expects($this->once())->method('rmdir')->willReturn($rmdirResult);
		$util->expects($this->any())->method('isExcluded')-> willReturn($isExcluded);
		$this->encryptionManager->expects($this->any())->method('isEnabled')->willReturn($encryptionEnabled);

		$encryptionStorage = new Encryption(
			[
						'storage' => $sourceStorage,
						'root' => 'foo',
						'mountPoint' => '/mountPoint',
						'mount' => $this->mount
					],
			$this->encryptionManager,
			$util,
			$this->logger,
			$this->file,
			null,
			$this->keyStore,
			$this->update
		);

		if ($rmdirResult === true && $isExcluded === false && $encryptionEnabled === true) {
			$this->keyStore->expects($this->once())->method('deleteAllFileKeys')->with('/mountPoint' . $path);
		} else {
			$this->keyStore->expects($this->never())->method('deleteAllFileKeys');
		}

		$encryptionStorage->rmdir($path);
	}

	public function dataTestRmdir() {
		return [
			['/file.txt', true, true, true],
			['/file.txt', false, true, true],
			['/file.txt', true, false, true],
			['/file.txt', false, false, true],
			['/file.txt', true, true, false],
			['/file.txt', false, true, false],
			['/file.txt', true, false, false],
			['/file.txt', false, false, false],
		];
	}

	/**
	 * @dataProvider dataTestCopyKeys
	 *
	 * @param boolean $excluded
	 * @param boolean $expected
	 */
	public function testCopyKeys($excluded, $expected) {
		$this->util->expects($this->once())
			->method('isExcluded')
			->willReturn($excluded);

		if ($excluded) {
			$this->keyStore->expects($this->never())->method('copyKeys');
		} else {
			$this->keyStore->expects($this->once())->method('copyKeys')->willReturn(true);
		}

		$this->assertSame(
			$expected,
			self::invokePrivate($this->instance, 'copyKeys', ['/source', '/target'])
		);
	}

	public function dataTestCopyKeys() {
		return [
			[true, false],
			[false, true],
		];
	}

	/**
	 * @dataProvider dataTestGetHeader
	 *
	 * @param string $path
	 * @param bool $strippedPathExists
	 * @param string $strippedPath
	 */
	public function testGetHeader($path, $strippedPathExists, $strippedPath) {
		$sourceStorage = $this->getMockBuilder(\OC\Files\Storage\Storage::class)
			->disableOriginalConstructor()->getMock();

		$userManager = $this->createMock(Manager::class);
		$util = $this->getMockBuilder(Util::class)
			->setConstructorArgs(
				[
					new View(),
					$userManager,
					$this->groupManager,
					$this->config,
					$this->arrayCache
				]
			)->getMock();
		$instance = $this->getMockBuilder(Encryption::class)
			->setConstructorArgs(
				[
					[
						'storage' => $sourceStorage,
						'root' => 'foo',
						'mountPoint' => '/',
						'mount' => $this->mount
					],
					$this->encryptionManager, $util, $this->logger, $this->file, null, $this->keyStore, $this->update, $this->mountManager, $this->arrayCache
				]
			)
			->setMethods(['readFirstBlock', 'parseRawHeader'])
			->getMock();

		$instance->expects($this->once())->method(('parseRawHeader'))
			->willReturn([Util::HEADER_ENCRYPTION_MODULE_KEY => 'OC_DEFAULT_MODULE']);

		if ($strippedPathExists) {
			$instance->expects($this->once())->method('readFirstBlock')
				->with($strippedPath)->willReturn('');
		} else {
			$instance->expects($this->once())->method('readFirstBlock')
				->with($path)->willReturn('');
		}

		$sourceStorage->expects($this->once())
			->method('file_exists')
			->with($strippedPath)
			->willReturn($strippedPathExists);
		self::invokePrivate($instance, 'getHeader', [$path]);
	}

	public function dataTestGetHeader() {
		return [
			['/foo/bar.txt', false, '/foo/bar.txt'],
			['/foo/bar.txt.part', false, '/foo/bar.txt'],
			['/foo/bar.txt.ocTransferId7437493.part', false, '/foo/bar.txt'],
			['/foo/bar.txt.part', true, '/foo/bar.txt'],
			['/foo/bar.txt.ocTransferId7437493.part', true, '/foo/bar.txt'],
		];
	}

	/**
	 * test if getHeader adds the default module correctly to the header for
	 * legacy files
	 *
	 * @dataProvider dataTestGetHeaderAddLegacyModule
	 */
	public function testGetHeaderAddLegacyModule($header, $isEncrypted, $exists, $expected) {
		$sourceStorage = $this->getMockBuilder(\OC\Files\Storage\Storage::class)
			->disableOriginalConstructor()->getMock();

		$sourceStorage->expects($this->once())
			->method('file_exists')
			->willReturnCallback(function ($path) use ($exists) {
				return $exists;
			});

		$userManager = $this->createMock(Manager::class);
		$util = $this->getMockBuilder(Util::class)
			->setConstructorArgs([new View(), $userManager, $this->groupManager, $this->config, $this->arrayCache])
			->getMock();

		$cache = $this->getMockBuilder(Cache::class)
			->disableOriginalConstructor()->getMock();
		$cache->expects($this->any())
			->method('get')
			->willReturnCallback(function ($path) use ($isEncrypted) {
				return ['encrypted' => $isEncrypted, 'path' => $path];
			});

		$instance = $this->getMockBuilder(Encryption::class)
			->setConstructorArgs(
				[
					[
						'storage' => $sourceStorage,
						'root' => 'foo',
						'mountPoint' => '/',
						'mount' => $this->mount
					],
					$this->encryptionManager, $util, $this->logger, $this->file, null, $this->keyStore, $this->update, $this->mountManager, $this->arrayCache
				]
			)
			->setMethods(['readFirstBlock', 'parseRawHeader', 'getCache'])
			->getMock();

		$instance->expects($this->any())
			->method(('parseRawHeader'))
			->willReturn($header);

		$instance->expects($this->any())
			->method('getCache')
			->willReturn($cache);

		$result = self::invokePrivate($instance, 'getHeader', ['test.txt']);
		$this->assertSameSize($expected, $result);
		foreach ($result as $key => $value) {
			$this->assertArrayHasKey($key, $expected);
			$this->assertSame($expected[$key], $value);
		}
	}

	public function dataTestGetHeaderAddLegacyModule() {
		return [
			[['cipher' => 'AES-128'], true, true, ['cipher' => 'AES-128', Util::HEADER_ENCRYPTION_MODULE_KEY => 'OC_DEFAULT_MODULE']],
			[[], true, false, []],
			[[], true, true, [Util::HEADER_ENCRYPTION_MODULE_KEY => 'OC_DEFAULT_MODULE']],
			[[], false, true, []],
		];
	}

	/**
	 * @dataProvider dataTestParseRawHeader
	 */
	public function testParseRawHeader($rawHeader, $expected) {
		$instance = new Encryption(
			[
						'storage' => $this->sourceStorage,
						'root' => 'foo',
						'mountPoint' => '/',
						'mount' => $this->mount
					],
			$this->encryptionManager,
			$this->util,
			$this->logger,
			$this->file,
			null,
			$this->keyStore,
			$this->update,
			$this->mountManager,
			$this->arrayCache
		);

		$result = self::invokePrivate($instance, 'parseRawHeader', [$rawHeader]);
		$this->assertSameSize($expected, $result);
		foreach ($result as $key => $value) {
			$this->assertArrayHasKey($key, $expected);
			$this->assertSame($expected[$key], $value);
		}
	}

	public function dataTestParseRawHeader() {
		return [
			[\str_pad('HBEGIN:oc_encryption_module:0:HEND', $this->headerSize, '-', STR_PAD_RIGHT)
				, [Util::HEADER_ENCRYPTION_MODULE_KEY => '0']],
			[\str_pad('HBEGIN:oc_encryption_module:0:custom_header:foo:HEND', $this->headerSize, '-', STR_PAD_RIGHT)
				, ['custom_header' => 'foo', Util::HEADER_ENCRYPTION_MODULE_KEY => '0']],
			[\str_pad('HelloWorld', $this->headerSize, '-', STR_PAD_RIGHT), []],
			['', []],
			[\str_pad('HBEGIN:oc_encryption_module:0', $this->headerSize, '-', STR_PAD_RIGHT)
				, []],
			[\str_pad('oc_encryption_module:0:HEND', $this->headerSize, '-', STR_PAD_RIGHT)
				, []],
		];
	}

	public function dataCopyBetweenStorage() {
		return [
			[true, true, true],
			[true, false, false],
			[false, true, false],
			[false, false, false],
		];
	}

	public function testCopyBetweenStorageMinimumEncryptedVersion() {
		$storage2 = $this->getMockBuilder('OCP\Files\Storage')
			->disableOriginalConstructor()
			->getMock();

		$sourceInternalPath = $targetInternalPath = 'file.txt';
		$preserveMtime = $isRename = false;

		$storage2->expects($this->any())
			->method('fopen')
			->willReturnCallback(function ($path, $mode) {
				$temp = \OC::$server->getTempManager();
				return \fopen($temp->getTemporaryFile(), $mode);
			});
		$cache = $this->createMock('\OCP\Files\Cache\ICache');
		$cache->expects($this->once())
			->method('get')
			->with($sourceInternalPath)
			->willReturn(['encryptedVersion' => 0]);
		$storage2->expects($this->once())
			->method('getCache')
			->willReturn($cache);
		$this->encryptionManager->expects($this->any())
			->method('isEnabled')
			->willReturn(true);
		global $mockedMountPointEncryptionEnabled;
		$mockedMountPointEncryptionEnabled = true;

		$expectedCachePut = [
			'encrypted' => true,
		];
		$expectedCachePut['encryptedVersion'] = 1;

		$this->cache->expects($this->once())
			->method('put')
			->with($sourceInternalPath, $expectedCachePut);

		self::invokePrivate($this->instance, 'copyBetweenStorage', [$storage2, $sourceInternalPath, $targetInternalPath, $preserveMtime, $isRename]);

		$this->assertFalse(false);
	}

	/**
	 * @dataProvider dataCopyBetweenStorage
	 *
	 * @param bool $encryptionEnabled
	 * @param bool $mountPointEncryptionEnabled
	 * @param bool $expectedEncrypted
	 */
	public function testCopyBetweenStorage($encryptionEnabled, $mountPointEncryptionEnabled, $expectedEncrypted) {
		$storage2 = $this->getMockBuilder('OCP\Files\Storage')
			->disableOriginalConstructor()
			->getMock();

		$sourceInternalPath = $targetInternalPath = 'file.txt';
		$preserveMtime = $isRename = false;

		$storage2->expects($this->any())
			->method('fopen')
			->willReturnCallback(function ($path, $mode) {
				$temp = \OC::$server->getTempManager();
				return \fopen($temp->getTemporaryFile(), $mode);
			});
		if ($expectedEncrypted) {
			$cache = $this->createMock('\OCP\Files\Cache\ICache');
			$cache->expects($this->once())
				->method('get')
				->with($sourceInternalPath)
				->willReturn(['encryptedVersion' => 12345]);
			$storage2->expects($this->once())
				->method('getCache')
				->willReturn($cache);
		}
		$this->encryptionManager->expects($this->any())
			->method('isEnabled')
			->willReturn($encryptionEnabled);
		// FIXME can not overwrite the return after definition
		//		$this->mount
		//			->method('getOption')
		//			->withConsecutive('encrypt', true)
		//			->willReturn($mountPointEncryptionEnabled);
		global $mockedMountPointEncryptionEnabled;
		$mockedMountPointEncryptionEnabled = $mountPointEncryptionEnabled;

		$expectedCachePut = [
			'encrypted' => $expectedEncrypted,
			'encryptedVersion' => 0
		];
		if ($expectedEncrypted === true) {
			$expectedCachePut['encryptedVersion'] = 12345;
		}

		$this->arrayCache->expects($this->never())->method('set');

		$this->cache->expects($this->once())
			->method('put')
			->with($sourceInternalPath, $expectedCachePut);

		self::invokePrivate($this->instance, 'copyBetweenStorage', [$storage2, $sourceInternalPath, $targetInternalPath, $preserveMtime, $isRename]);

		$this->assertFalse(false);
	}

	public function dataSpaceForContent() {
		return [
			'enough' => [6, 6, ['foobar']],
			'too little' => [5, false, []],
			'none' => [0, false, []],
		];
	}

	/**
	 * Die Platte ist voll: Die Zahl der Bytes, die noch hineingingen, hielt der Aufrufer für einen Erfolg.
	 *
	 * @dataProvider dataSpaceForContent
	 */
	public function testFilePutContentsIsCompleteOrFails(int $space, $expected, array $expectedStored) {
		$stored = [];
		$tmpFile = \OC::$server->getTempManager()->getTemporaryFile();
		Close::registerCallback($tmpFile, static function ($tmpFile) use (&$stored) {
			$stored[] = \file_get_contents($tmpFile);
		});
		$wrapper = $this->getMockBuilder(Encryption::class)
			->disableOriginalConstructor()
			->setMethods(['fopen'])
			->getMock();
		$wrapper->method('fopen')->willReturn(Quota::wrap(\fopen('close://' . $tmpFile, 'w'), $space));

		$this->assertSame($expected, $wrapper->file_put_contents('foo.txt', 'foobar'));
		$this->assertSame($expectedStored, $stored);
	}

	/**
	 * @return Encryption auf $storage, dessen Modul jedes Öffnen mit $refusal ablehnt
	 */
	private function getRefusingInstance(\OCP\Files\Storage $storage, ?\Exception $refusal): Encryption {
		$module = $this->createMock(\OCP\Encryption\IEncryptionModule::class);
		$module->method('shouldEncrypt')->willReturn(true);
		$module->method('getUnencryptedBlockSize')->willReturn(8192);
		$refusal === null ? $module->method('begin')->willReturn([]) : $module->method('begin')->willThrowException($refusal);
		return $this->getInstanceWithModule($storage, $module, $this->cache);
	}

	private function getInstanceWithModule(\OCP\Files\Storage $storage, \OCP\Encryption\IEncryptionModule $module, Cache $cache): Encryption {
		global $mockedMountPointEncryptionEnabled;
		$mockedMountPointEncryptionEnabled = true;
		$manager = $this->getMockBuilder(\OC\Encryption\Manager::class)
			->disableOriginalConstructor()
			->onlyMethods(['getEncryptionModule', 'isEnabled'])
			->getMock();
		$manager->method('isEnabled')->willReturn(true);
		$manager->method('getEncryptionModule')->willReturn($module);
		$this->util->method('isExcluded')->willReturn(false);
		$instance = $this->getMockBuilder(Encryption::class)
			->setConstructorArgs([
				['storage' => $storage, 'root' => 'foo', 'mountPoint' => '/', 'mount' => $this->mount],
				$manager, $this->util, $this->logger, $this->file, null, $this->keyStore, $this->update, $this->mountManager, $this->arrayCache
			])
			->onlyMethods(['getCache'])
			->getMock();
		$instance->method('getCache')->willReturn($cache);
		return $instance;
	}

	/**
	 * Cache mit genau einem Eintrag, der sich ändern lässt
	 */
	private function getCacheWithEntry(array $entry): Cache {
		$entry = new \ArrayObject($entry + ['fileid' => 7, 'path' => 'foo.txt']);
		$cache = $this->createMock(Cache::class);
		$cache->method('get')->willReturnCallback(static function () use ($entry) {
			return new \OC\Files\Cache\CacheEntry($entry->getArrayCopy());
		});
		$cache->method('update')->willReturnCallback(static function ($id, array $data) use ($entry) {
			foreach ($data as $key => $value) {
				$entry[$key] = $value;
			}
		});
		return $cache;
	}

	public function dataFilesThatAreOnlyMarkedAsEncrypted() {
		$content = 'written before encryption was switched on';
		return [
			'size got lost' => [$content, 0, 'please try again', false],
			'size was calculated' => [\str_repeat('0123456789', 3000), 3 * 6126, 'please try again', false],
			'size is right' => [$content, \strlen($content), null, false],
			'could be a damaged file' => [$content, 12, 'no encryption header', true],
			'nothing left on the storage' => ['', 12, 'no encryption header', true],
		];
	}

	/**
	 * Bis 11.1.4 galten Fassungen offener Dateien als verschlüsselt, ebenso daraus wiederhergestellte Dateien
	 *
	 * @dataProvider dataFilesThatAreOnlyMarkedAsEncrypted
	 */
	public function testFileThatIsOnlyMarkedAsEncrypted(string $content, int $size, ?string $error, bool $marked) {
		$cache = $this->getCacheWithEntry(['encrypted' => true, 'encryptedVersion' => 1, 'size' => $size]);
		$storage = $this->getMockBuilder(RemoteStorage::class)->onlyMethods(['getCache'])->getMock();
		$storage->method('getCache')->willReturn($cache);
		$storage->file_put_contents('foo.txt', $content);
		$module = $this->createMock(\OCP\Encryption\IEncryptionModule::class);
		$module->expects($this->never())->method('decrypt');
		$instance = $this->getInstanceWithModule($storage, $module, $cache);

		try {
			$read = \stream_get_contents($instance->fopen('foo.txt', 'r'));
			$this->assertNull($error);
			$this->assertSame($content, $read);
		} catch (\RuntimeException $e) {
			$this->assertNotNull($error, $e->getMessage());
			$this->assertStringContainsString($error, $e->getMessage());
		}

		$this->assertSame($marked, $cache->get('foo.txt')['encrypted']);
		if (!$marked) {
			$this->assertSame(\strlen($content), $cache->get('foo.txt')['size']);
			$this->assertSame(\strlen($content), $instance->filesize('foo.txt'));
			$this->assertSame($content, \stream_get_contents($instance->fopen('foo.txt', 'r')));
		}
	}

	/**
	 * Der Inhalt ist nicht verschlüsselt, also ist die Größe auf dem Speicher auch die richtige
	 */
	public function testSizeOfAFileThatIsOnlyMarkedAsEncrypted() {
		$cache = $this->getCacheWithEntry(['encrypted' => true, 'encryptedVersion' => 1, 'size' => 11]);
		$storage = new RemoteStorage();
		$storage->file_put_contents('foo.txt', 'old content');
		$module = $this->createMock(\OCP\Encryption\IEncryptionModule::class);
		$module->expects($this->never())->method('decrypt');

		$this->assertSame(11, $this->getInstanceWithModule($storage, $module, $cache)->filesize('foo.txt'));
	}

	/**
	 * ownCloud 7 und älter schrieb verschlüsselte Dateien ohne Kopf
	 */
	public function testFileWithoutHeaderFromAnOldInstallation() {
		$content = \str_repeat('0123456789', 1000);
		$cache = $this->getCacheWithEntry(['encrypted' => true, 'encryptedVersion' => 1, 'size' => \strlen($content)]);
		$storage = $this->getMockBuilder(RemoteStorage::class)->onlyMethods(['getCache'])->getMock();
		$storage->method('getCache')->willReturn($cache);
		$storage->file_put_contents('foo.txt', \implode('', \array_map(static function ($block) {
			return \base64_encode($block) . '00iv00' . \str_repeat('i', 16) . 'xx';
		}, \str_split($content, 6126))));
		$module = $this->createMock(\OCP\Encryption\IEncryptionModule::class);
		$module->method('getUnencryptedBlockSize')->willReturn(6126);
		$module->method('decrypt')->willReturnCallback(static function ($block) {
			return \base64_decode(\substr($block, 0, -24));
		});

		$this->assertSame($content, \stream_get_contents($this->getInstanceWithModule($storage, $module, $cache)->fopen('foo.txt', 'r')));
	}

	public function dataRefusedWrites() {
		return [
			'written directly, stream' => [true, 'fopen', 'w'],
			'written directly, content' => [true, 'file_put_contents', 'new content'],
			'handed over when closing, stream' => [false, 'fopen', 'w'],
			'handed over when closing, content' => [false, 'file_put_contents', 'new content'],
		];
	}

	/**
	 * Zum Schreiben geöffnet ist eine Datei leer. Lehnte das Modul danach ab, etwa weil der Sitzung der Schlüssel
	 * fehlt, war der alte Inhalt verloren.
	 *
	 * @dataProvider dataRefusedWrites
	 */
	public function testRefusedWriteKeepsTheExistingFile(bool $partFiles, string $method, string $argument) {
		$storage = new RemoteStorage();
		$storage->partFiles = $partFiles;
		$storage->file_put_contents('foo.txt', 'old content');
		$refusal = new \Exception('No key in this session');
		$instance = $this->getRefusingInstance($storage, $refusal);

		foreach (['foo.txt', 'new.txt'] as $path) {
			try {
				$instance->$method($path, $argument);
				$this->fail('The refusal must be reported');
			} catch (\Exception $e) {
				$this->assertSame($refusal, $e);
			}
		}

		$this->assertSame('old content', $storage->file_get_contents('foo.txt'));
		$this->assertFalse($storage->file_exists('new.txt'));
	}

	public function dataFilesThatCannotBeOpened() {
		return [
			'not writable' => [\OCP\Constants::PERMISSION_READ, []],
			'not even readable' => [\OCP\Constants::PERMISSION_ALL, ['foo.txt']],
		];
	}

	/**
	 * Der Speicher selbst lässt das Schreiben nicht zu, zum Beispiel ein Link ohne Schreibrecht
	 *
	 * @dataProvider dataFilesThatCannotBeOpened
	 */
	public function testStorageRefusesToOpenAnExistingFile(int $permissions, array $unreadable) {
		$storage = new RemoteStorage();
		$storage->file_put_contents('foo.txt', 'old content');
		$instance = $this->getRefusingInstance(new PermissionsMask(['storage' => $storage, 'mask' => $permissions]), null);
		$warnings = [];
		\set_error_handler(static function ($errno, $errstr) use (&$warnings) {
			$warnings[] = $errstr;
			return true;
		});
		try {
			$storage->unreadable = $unreadable;
			$this->assertFalse($instance->fopen('foo.txt', 'w'));
			$this->assertFalse($instance->file_put_contents('foo.txt', 'new content'));
		} finally {
			\restore_error_handler();
		}
		$this->assertSame([], $warnings);
		$storage->unreadable = [];
		$this->assertSame('old content', $storage->file_get_contents('foo.txt'));
	}

	public function testExistingFileIsReplaced() {
		$storage = new RemoteStorage();
		$storage->file_put_contents('foo.txt', \str_repeat('old content', 2000));

		$this->assertSame(11, $this->getRefusingInstance($storage, null)->file_put_contents('foo.txt', 'new content'));

		$content = $storage->file_get_contents('foo.txt');
		$this->assertStringStartsWith('HBEGIN:', $content);
		$this->assertStringNotContainsString('old', $content);
	}

	public function dataFailedMoves() {
		return [
			'reading a file ends early' => ['tornReads', ['folder/sub/second.txt' => 3]],
			'a file cannot be opened' => ['unreadable', ['folder/sub/second.txt']],
			'a sub folder cannot be opened' => ['unreadable', ['folder/sub']],
			'the folder cannot be opened' => ['unreadable', ['folder']],
		];
	}

	/**
	 * Mit Verschlüsselung kopiert der Wrapper selbst. Auch hier darf das Original erst weg, wenn alles
	 * angekommen ist, und am Ziel bleibt nichts Halbes liegen.
	 *
	 * @dataProvider dataFailedMoves
	 */
	public function testFailedMoveKeepsTheOriginal(string $fault, array $value) {
		$this->encryptionManager->method('isEnabled')->willReturn(true);
		$source = $this->getMockBuilder(RemoteStorage::class)->setMethods(['getCache'])->getMock();
		$source->method('getCache')->willReturn($this->cache);
		$source->mkdir('folder');
		$source->mkdir('folder/sub');
		$source->file_put_contents('folder/first.txt', 'first file');
		$source->file_put_contents('folder/sub/second.txt', 'second file');
		$source->$fault = $value;

		$this->assertFalse((bool)$this->instance->moveFromStorage($source, 'folder', 'moved'));
		$source->$fault = [];
		$this->assertSame('first file', $source->file_get_contents('folder/first.txt'));
		$this->assertSame('second file', $source->file_get_contents('folder/sub/second.txt'));
		$this->assertFalse($this->sourceStorage->file_exists('moved'));
	}

	public function dataCopyBetweenStorageRenameSourceWithoutVersion() {
		return [
			'Teildaten ohne encryptedVersion' => [['encrypted' => true, 'size' => 12]],
			'kein Eintrag' => [false],
		];
	}

	/**
	 * Überschreibt ein Empfänger eine einzeln geteilte Datei, ist die Quelle die .part-Datei in seinem
	 * Home: Der Cache kennt dafür nur Teildaten ohne encryptedVersion oder nichts. Ergebnis wie bisher
	 * (Version 1 für die Quelle), aber ohne PHP-Warnung im Protokoll.
	 *
	 * @dataProvider dataCopyBetweenStorageRenameSourceWithoutVersion
	 *
	 * @param array|false $sourceInfo
	 */
	public function testCopyBetweenStorageRenameSourceWithoutVersion($sourceInfo) {
		$storage2 = $this->getMockBuilder('OCP\Files\Storage')
			->disableOriginalConstructor()
			->getMock();

		$sourceInternalPath = 'file.txt.ocTransferId123.part';
		$targetInternalPath = 'file.txt';

		$storage2->expects($this->any())
			->method('fopen')
			->willReturnCallback(function ($path, $mode) {
				$temp = \OC::$server->getTempManager();
				return \fopen($temp->getTemporaryFile(), $mode);
			});
		$sourceCache = $this->createMock('\OCP\Files\Cache\ICache');
		$sourceCache->expects($this->atLeastOnce())
			->method('get')
			->with($sourceInternalPath)
			->willReturn($sourceInfo);
		$sourceCache->expects($this->once())
			->method('put')
			->with($sourceInternalPath, ['encrypted' => true, 'encryptedVersion' => 1]);
		$storage2->expects($this->any())
			->method('getCache')
			->willReturn($sourceCache);
		$this->encryptionManager->expects($this->any())
			->method('isEnabled')
			->willReturn(true);
		global $mockedMountPointEncryptionEnabled;
		$mockedMountPointEncryptionEnabled = true;

		$this->cache->expects($this->never())->method('put');

		$warnings = [];
		\set_error_handler(function ($errno, $errstr) use (&$warnings) {
			$warnings[] = $errstr;
			return true;
		}, E_WARNING | E_NOTICE);
		try {
			$result = self::invokePrivate($this->instance, 'copyBetweenStorage', [$storage2, $sourceInternalPath, $targetInternalPath, false, true]);
		} finally {
			\restore_error_handler();
		}

		$this->assertTrue($result);
		$this->assertSame([], $warnings);
	}

	/**
	 * @dataProvider dataTestCopyBetweenStorageVersions
	 *
	 * @param string $sourceInternalPath
	 * @param string $targetInternalPath
	 * @param bool $copyResult
	 * @param bool $encrypted
	 */
	public function testCopyBetweenStorageVersions($sourceInternalPath, $targetInternalPath, $copyResult, $encrypted) {
		$sourceStorage = $this->getMockBuilder('OCP\Files\Storage')
			->disableOriginalConstructor()
			->getMock();

		$targetStorage = $this->getMockBuilder('OCP\Files\Storage')
			->disableOriginalConstructor()
			->getMock();

		$cache = $this->getMockBuilder(Cache::class)
			->disableOriginalConstructor()->getMock();

		// Größe und Verschlüsselung der Quelle stehen im Cache des Quellspeichers
		$sourceCache = $this->getMockBuilder(Cache::class)
			->disableOriginalConstructor()->getMock();
		$sourceStorage->expects($this->any())->method('getCache')
			->willReturn($sourceCache);

		$mountPoint = '/mountPoint';

		/** @var Encryption |MockObject  $instance */
		$instance = $this->getMockBuilder(Encryption::class)
			->setConstructorArgs(
				[
					[
						'storage' => $targetStorage,
						'root' => 'foo',
						'mountPoint' => $mountPoint,
						'mount' => $this->mount
					],
					$this->encryptionManager,
					$this->util,
					$this->logger,
					$this->file,
					null,
					$this->keyStore,
					$this->update,
					$this->mountManager,
					$this->arrayCache
				]
			)
			->setMethods(['updateUnencryptedSize', 'getCache'])
			->getMock();

		$targetStorage->expects($this->once())->method('copyFromStorage')
			->with($sourceStorage, $sourceInternalPath, $targetInternalPath)
			->willReturn($copyResult);

		// wie Home::getCache(): der Cache des Ziels, gleich welcher Speicher übergeben wird
		$instance->expects($this->any())->method('getCache')
			->willReturn($cache);
		$cache->expects($this->never())->method('get');

		$this->arrayCache->expects($this->once())->method('set')
			->with('encryption_copy_version_' . $sourceInternalPath, true);

		if ($copyResult) {
			$sourceCache->expects($this->once())->method('get')
				->with($sourceInternalPath)
				->willReturn(['encrypted' => $encrypted, 'encryptedVersion' => $encrypted ? 3 : 0, 'size' => 42]);
			// eine 1:1-Kopie ist so verschlüsselt wie ihre Quelle, auch bei eingeschalteter Verschlüsselung
			$this->encryptionManager->method('isEnabled')->willReturn(true);
			$cache->expects($this->once())->method('put')
				->with($targetInternalPath, ['encrypted' => $encrypted, 'encryptedVersion' => $encrypted ? 3 : 0]);
			if ($encrypted) {
				$instance->expects($this->once())->method('updateUnencryptedSize')
					->with($mountPoint . $targetInternalPath, 42);
			} else {
				$instance->expects($this->never())->method('updateUnencryptedSize');
			}
		} else {
			$instance->expects($this->never())->method('updateUnencryptedSize');
		}

		$result = self::invokePrivate(
			$instance,
			'copyBetweenStorage',
			[
				$sourceStorage,
				$sourceInternalPath,
				$targetInternalPath,
				false,
				false
			]
		);

		$this->assertSame($copyResult, $result);
	}

	public function dataTestCopyBetweenStorageVersions() {
		return [
			['/files/foo.txt', '/files_versions/foo.txt.768743', true, true],
			['/files/foo.txt', '/files_versions/foo.txt.768743', true, false],
			['/files/foo.txt', '/files_versions/foo.txt.768743', false, true],
			['/files/foo.txt', '/files_versions/foo.txt.768743', false, false],
			['/files_versions/foo.txt.6487634', '/files/foo.txt', true, true],
			['/files_versions/foo.txt.6487634', '/files/foo.txt', true, false],
			['/files_versions/foo.txt.6487634', '/files/foo.txt', false, true],
			['/files_versions/foo.txt.6487634', '/files/foo.txt', false, false],

		];
	}

	/**
	 * @dataProvider dataTestIsVersion
	 * @param string $path
	 * @param bool $expected
	 */
	public function testIsVersion($path, $expected) {
		$this->assertSame(
			$expected,
			self::invokePrivate($this->instance, 'isVersion', [$path])
		);
	}

	public function dataTestIsVersion() {
		return [
			['files_versions/foo', true],
			['/files_versions/foo', true],
			['//files_versions/foo', true],
			['files/versions/foo', false],
			['files/files_versions/foo', false],
			['files_versions_test/foo', false],
		];
	}

	/**
	 * @dataProvider dataTestFopenRawEncrypted
	 * @param bool $isEncrypted
	 */
	public function testFOpenRawEncrypted($isEncrypted) {
		$cache = $this->getMockBuilder(Cache::class)
			->disableOriginalConstructor()->getMock();
		$cache->expects($this->any())
			->method('get')
			->willReturnCallback(function ($path) use ($isEncrypted) {
				return ['encrypted' => $isEncrypted, 'path' => $path];
			});
		$sourceStorage = $this->getMockBuilder(\OC\Files\Storage\Storage::class)
			->disableOriginalConstructor()->getMock();

		$sourceStorage->method('file_exists')
			->willReturn(true);
		// with encryption disabled and an unencrypted cache entry, fopen takes the
		// fast passthrough and never probes the source storage cache or the header
		$sourceStorage->expects($isEncrypted ? $this->once() : $this->never())
			->method('getCache')
			->willReturn($cache);

		$this->instance = $this->getMockBuilder(Encryption::class)
			->setConstructorArgs(
				[
					[
						'storage' => $sourceStorage,
						'root' => 'foo',
						'mountPoint' => '/',
						'mount' => $this->mount
					],
					$this->encryptionManager, $this->util, $this->logger, $this->file, null, $this->keyStore, $this->update, $this->mountManager, $this->arrayCache
				]
			)
			->setMethods(['readFirstBlock', 'parseRawHeader', 'getCache'])
			->getMock();

		$this->instance->expects($this->any())
			->method('getCache')
			->willReturn($cache);

		$this->instance->method('readFirstBlock')->willReturn('HBEGIN:oc_encryption_module:someModule:HEND');
		$this->util->method('getEncryptionModuleId')->willReturn('someModule');
		$this->util->method('isExcluded')->willReturn(false);
		$res = $this->instance->fopen('test', 'r');
		$this->assertFalse(\is_resource($res));
	}

	public function dataTestFopenRawEncrypted() {
		return [
			[true],
			[false]
		];
	}

	public function testCopyFromStorageWithMultipleMounts() {
		$mount = $this->createMock(MountPoint::class);
		$mount->expects($this->once())->method('getMountPoint');

		$mountManager = $this->getMockBuilder(\OC\Files\Mount\Manager::class)
			->disableOriginalConstructor()->getMock();
		$mountManager->expects($this->once())->method('findByStorageId')->willReturn([$mount, $mount]);

		$sourceStorage = $this->getMockBuilder(\OC\Files\Storage\Storage::class)
			->disableOriginalConstructor()->getMock();
		$sourceStorage->expects($this->once())->method('is_dir')->willReturn(true);

		$instance = $this->getMockBuilder(Encryption::class)
			->setConstructorArgs(
				[
					[
						'storage' => $sourceStorage,
						'root' => 'foo',
						'mountPoint' => '/',
						'mount' => $this->mount
					],
					$this->encryptionManager, $this->util, $this->logger, $this->file, null, $this->keyStore, $this->update, $mountManager, $this->arrayCache
				]
			)
			->setMethods(['getCache', 'verifyUnencryptedSize', 'copyKeys', 'getFullPath', 'mkdir'])
			->getMock();
		$instance->expects($this->once())->method('copyKeys');
		$instance->expects($this->once())->method('getFullPath');

		$instance->copyFromStorage($sourceStorage, 'files/text.txt', '/files/groupshare/text.txt');
	}
}
