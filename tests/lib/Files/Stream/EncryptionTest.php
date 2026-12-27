<?php

namespace Test\Files\Stream;

use OC\Files\Cache\CacheEntry;
use OC\Files\Stream\Close;
use OC\Files\Stream\Quota;
use OC\Files\View;
use OC\User\Manager;
use OCP\Files\Cache\ICache;
use Test\TestCase;

class EncryptionTest extends TestCase {
	/** @var  \OCP\Encryption\IEncryptionModule | \PHPUnit\Framework\MockObject\MockObject  */
	private $encryptionModule;

	/** @var \OC\Files\Storage\Storage | \PHPUnit\Framework\MockObject\MockObject */
	private $storage;

	/** @var \OC\Files\Storage\Wrapper\Encryption | \PHPUnit\Framework\MockObject\MockObject */
	private $encryptionStorage;

	/**
	 * @param string $fileName
	 * @param string $mode
	 * @param integer $unencryptedSize
	 * @return resource
	 */
	protected function getStream($fileName, $mode, $unencryptedSize, $wrapper = '\OC\Files\Stream\Encryption', $usePartFile = true, $space = null) {
		\clearstatcache();
		$size = \filesize($fileName);
		$source = \fopen($fileName, $mode);
		if ($space !== null) {
			$source = Quota::wrap($source, $space);
		}
		$internalPath = $fileName;
		$fullPath = $fileName;
		$header = [];
		$uid = '';
		$this->encryptionModule = $this->buildMockModule();
		$storage = $this->getMockBuilder('\OC\Files\Storage\Storage')
			->disableOriginalConstructor()->getMock();
		$encStorage = $this->getMockBuilder('\OC\Files\Storage\Wrapper\Encryption')
			->disableOriginalConstructor()->getMock();
		$storage->method('usePartFile')->willReturn($usePartFile);
		$this->storage = $storage;
		$this->encryptionStorage = $encStorage;
		$config = $this->getMockBuilder('\OCP\IConfig')
			->disableOriginalConstructor()
			->getMock();
		$arrayCache = $this->createMock('OC\Memcache\ArrayCache');
		$groupManager = $this->getMockBuilder('\OC\Group\Manager')
			->disableOriginalConstructor()
			->getMock();
		$file = $this->getMockBuilder('\OC\Encryption\File')
			->disableOriginalConstructor()
			->setMethods(['getAccessList'])
			->getMock();
		$file->expects($this->any())->method('getAccessList')->willReturn([]);

		$userManager = $this->createMock(Manager::class);
		$util = $this->getMockBuilder('\OC\Encryption\Util')
			->setMethods(['getUidAndFilename'])
			->setConstructorArgs([new View(), $userManager, $groupManager, $config, $arrayCache])
			->getMock();
		$util->expects($this->any())
			->method('getUidAndFilename')
			->willReturn(['user1', $internalPath]);

		return $wrapper::wrap(
			$source,
			$internalPath,
			$fullPath,
			$header,
			$uid,
			$this->encryptionModule,
			$storage,
			$encStorage,
			$util,
			$file,
			$mode,
			$size,
			$unencryptedSize,
			8192,
			$wrapper
		);
	}

	/**
	 * @dataProvider dataProviderStreamOpen()
	 */
	public function testStreamOpen(
		$mode,
		$fullPath,
		$fileExists,
		$expectedSharePath,
		$expectedSize,
		$expectedUnencryptedSize,
		$expectedReadOnly
	) {
		// build mocks
		$encryptionModuleMock = $this->getMockBuilder('\OCP\Encryption\IEncryptionModule')
		->disableOriginalConstructor()->getMock();
		$encryptionModuleMock->expects($this->once())
			->method('getUnencryptedBlockSize')->willReturn(99);
		$encryptionModuleMock->expects($this->once())
			->method('begin')->willReturn(true);

		$storageMock = $this->getMockBuilder('\OC\Files\Storage\Storage')
			->disableOriginalConstructor()->getMock();
		$storageMock->expects($this->once())->method('file_exists')->willReturn($fileExists);

		$fileMock = $this->getMockBuilder('\OC\Encryption\File')
			->disableOriginalConstructor()->getMock();
		$fileMock->expects($this->once())->method('getAccessList')
			->will($this->returnCallback(function ($sharePath) use ($expectedSharePath) {
				$this->assertSame($expectedSharePath, $sharePath);
				return [];
			}));

		$utilMock = $this->getMockBuilder('\OC\Encryption\Util')
			->disableOriginalConstructor()->getMock();
		$utilMock->expects($this->any())
			->method('getHeaderSize')
			->willReturn(8192);

		// get a instance of the stream wrapper
		$streamWrapper = $this->getMockBuilder('\OC\Files\Stream\Encryption')
			->setMethods(['loadContext', 'writeHeader', 'skipHeader'])->disableOriginalConstructor()->getMock();
		$streamWrapper->expects($this->once())
			->method('loadContext')
			->with('ocencryption')
			->willReturn(['sourceFileOfRename' => 'dummyfile']);

		// set internal properties of the stream wrapper
		$stream = new \ReflectionClass('\OC\Files\Stream\Encryption');
		$encryptionModule = $stream->getProperty('encryptionModule');
		$encryptionModule->setAccessible(true);
		$encryptionModule->setValue($streamWrapper, $encryptionModuleMock);
		$encryptionModule->setAccessible(false);
		$storage = $stream->getProperty('storage');
		$storage->setAccessible(true);
		$storage->setValue($streamWrapper, $storageMock);
		$storage->setAccessible(false);
		$file = $stream->getProperty('file');
		$file->setAccessible(true);
		$file->setValue($streamWrapper, $fileMock);
		$file->setAccessible(false);
		$util = $stream->getProperty('util');
		$util->setAccessible(true);
		$util->setValue($streamWrapper, $utilMock);
		$util->setAccessible(false);
		$fullPathP = $stream->getProperty('fullPath');
		$fullPathP->setAccessible(true);
		$fullPathP->setValue($streamWrapper, $fullPath);
		$fullPathP->setAccessible(false);
		$header = $stream->getProperty('header');
		$header->setAccessible(true);
		$header->setValue($streamWrapper, []);
		$header->setAccessible(false);
		self::invokePrivate($streamWrapper, 'signed', [true]);

		// call stream_open, that's the method we want to test
		$dummyVar = 'foo';
		$streamWrapper->stream_open('', $mode, '', $dummyVar);

		// check internal properties
		$size = $stream->getProperty('size');
		$size->setAccessible(true);
		$this->assertSame(
			$expectedSize,
			$size->getValue($streamWrapper)
		);
		$size->setAccessible(false);

		$unencryptedSize = $stream->getProperty('unencryptedSize');
		$unencryptedSize->setAccessible(true);
		$this->assertSame(
			$expectedUnencryptedSize,
			$unencryptedSize->getValue($streamWrapper)
		);
		$unencryptedSize->setAccessible(false);

		$readOnly = $stream->getProperty('readOnly');
		$readOnly->setAccessible(true);
		$this->assertSame(
			$expectedReadOnly,
			$readOnly->getValue($streamWrapper)
		);
		$readOnly->setAccessible(false);
	}

	public function dataProviderStreamOpen() {
		return [
			['r', '/foo/bar/test.txt', true, '/foo/bar/test.txt', null, null, true],
			['r', '/foo/bar/test.txt', false, '/foo/bar', null, null, true],
			['w', '/foo/bar/test.txt', true, '/foo/bar/test.txt', 8192, 0, false],
		];
	}

	public function testWriteRead() {
		$fileName = \tempnam("/tmp", "FOO");
		$stream = $this->getStream($fileName, 'w+', 0);
		$this->assertEquals(6, \fwrite($stream, 'foobar'));
		\fclose($stream);

		$stream = $this->getStream($fileName, 'r', 6);
		$this->assertEquals('foobar', \fread($stream, 100));
		\fclose($stream);

		$stream = $this->getStream($fileName, 'r+', 6);
		$this->assertEquals(3, \fwrite($stream, 'bar'));
		\fclose($stream);

		$stream = $this->getStream($fileName, 'r', 6);
		$this->assertEquals('barbar', \fread($stream, 100));
		\fclose($stream);

		\unlink($fileName);
	}

	public function testRewind() {
		$fileName = \tempnam("/tmp", "FOO");
		$stream = $this->getStream($fileName, 'w+', 0);
		$this->assertEquals(6, \fwrite($stream, 'foobar'));
		$this->assertTrue(\rewind($stream));
		$this->assertEquals('foobar', \fread($stream, 100));
		$this->assertTrue(\rewind($stream));
		$this->assertEquals(3, \fwrite($stream, 'bar'));
		\fclose($stream);

		$stream = $this->getStream($fileName, 'r', 6);
		$this->assertEquals('barbar', \fread($stream, 100));
		\fclose($stream);

		\unlink($fileName);
	}

	public function testSeek() {
		$fileName = \tempnam("/tmp", "FOO");
		$stream = $this->getStream($fileName, 'w+', 0);
		$this->assertEquals(6, \fwrite($stream, 'foobar'));
		$this->assertEquals(0, \fseek($stream, 3));
		$this->assertEquals(6, \fwrite($stream, 'foobar'));
		\fclose($stream);

		$stream = $this->getStream($fileName, 'r', 9);
		$this->assertEquals('foofoobar', \fread($stream, 100));
		$this->assertEquals(-1, \fseek($stream, 10));
		$this->assertEquals(0, \fseek($stream, 9));
		$this->assertEquals(-1, \fseek($stream, -10, SEEK_CUR));
		$this->assertEquals(0, \fseek($stream, -9, SEEK_CUR));
		$this->assertEquals(-1, \fseek($stream, -10, SEEK_END));
		$this->assertEquals(0, \fseek($stream, -9, SEEK_END));
		\fclose($stream);

		\unlink($fileName);
	}

	public function dataFilesProvider() {
		return [
			['lorem-big.txt'],
			['block-aligned.txt'],
			['block-aligned-plus-one.txt'],
			['string-zero.txt'],
			['string-zero-6073.txt'],
			['string-zero-2269944.txt'],
		];
	}

	/**
	 * @dataProvider dataFilesProvider
	 */
	public function testWriteReadBigFile($testFile) {
		$expectedData = \file_get_contents(\OC::$SERVERROOT . '/tests/data/' . $testFile);
		// write it
		$fileName = \tempnam("/tmp", "FOO");
		$stream = $this->getStream($fileName, 'w+', 0);
		// while writing the file from the beginning to the end we should never try
		// to read parts of the file. This should only happen for write operations
		// in the middle of a file
		$this->encryptionModule->expects($this->never())->method('decrypt');
		\fwrite($stream, $expectedData);
		\fclose($stream);

		// read it all
		$stream = $this->getStream($fileName, 'r', \strlen($expectedData));
		$data = \stream_get_contents($stream);
		\fclose($stream);

		$this->assertEquals($expectedData, $data);

		// another read test with a loop like we do in several places:
		$stream = $this->getStream($fileName, 'r', \strlen($expectedData));
		$data = '';
		while (!\feof($stream)) {
			$data .= \fread($stream, 8192);
		}
		\fclose($stream);

		$this->assertEquals($expectedData, $data);

		\unlink($fileName);
	}

	/**
	 * simulate a non-seekable storage
	 *
	 * @dataProvider dataFilesProvider
	 */
	public function testWriteToNonSeekableStorage($testFile) {
		$wrapper = $this->getMockBuilder('\OC\Files\Stream\Encryption')
			->setMethods(['parentSeekStream'])->getMock();
		$wrapper->expects($this->any())->method('parentSeekStream')->willReturn(false);

		$expectedData = \file_get_contents(\OC::$SERVERROOT . '/tests/data/' . $testFile);
		// write it
		$fileName = \tempnam("/tmp", "FOO");
		$stream = $this->getStream($fileName, 'w+', 0, '\Test\Files\Stream\DummyEncryptionWrapper');
		// while writing the file from the beginning to the end we should never try
		// to read parts of the file. This should only happen for write operations
		// in the middle of a file
		$this->encryptionModule->expects($this->never())->method('decrypt');
		\fwrite($stream, $expectedData);
		\fclose($stream);

		// read it all
		$stream = $this->getStream($fileName, 'r', \strlen($expectedData), '\Test\Files\Stream\DummyEncryptionWrapper');
		$data = \stream_get_contents($stream);
		\fclose($stream);

		$this->assertEquals($expectedData, $data);

		// another read test with a loop like we do in several places:
		$stream = $this->getStream($fileName, 'r', \strlen($expectedData));
		$data = '';
		while (!\feof($stream)) {
			$data .= \fread($stream, 8192);
		}
		\fclose($stream);

		$this->assertEquals($expectedData, $data);

		\unlink($fileName);
	}

	/**
	 * Wie bei S3: Der Speicher bekommt den Inhalt erst beim Schließen.
	 *
	 * @return resource
	 */
	private function getStreamToBufferingStorage(?\Exception $commitError, array &$stored, ?int $space = null) {
		$tmpFile = \OC::$server->getTempManager()->getTemporaryFile();
		Close::registerCallback($tmpFile, static function ($tmpFile) use ($commitError, &$stored) {
			if ($commitError !== null) {
				throw $commitError;
			}
			$stored[] = \file_get_contents($tmpFile);
		});
		return $this->getStream('close://' . $tmpFile, 'w', 0, '\OC\Files\Stream\Encryption', false, $space);
	}

	/**
	 * end() stellt Schlüssel und Fassungsnummer auf den neuen Inhalt um. Bekommt der Speicher ihn
	 * nicht, darf auch das nicht geschehen.
	 */
	public function testDiscardedStreamIsNotFinished() {
		$stored = [];
		$stream = $this->getStreamToBufferingStorage(null, $stored);
		$this->encryptionModule->expects($this->never())->method('end');
		$this->encryptionStorage->expects($this->never())->method('updateUnencryptedSize');
		\fwrite($stream, 'half');

		Close::discard($stream);
		$this->assertSame([], $stored);
	}

	public function dataVersionAfterClosing() {
		return [
			'storage takes the content' => [null, false],
			'storage refuses the content' => [new \Exception('no space left'), true],
		];
	}

	/**
	 * Die Fassungsnummer steckt in der Signatur jedes Blocks. Mit einer falschen lässt sich die
	 * unveränderte Datei nicht mehr öffnen.
	 *
	 * @dataProvider dataVersionAfterClosing
	 */
	public function testVersionAfterClosing(?\Exception $commitError, bool $restored) {
		$stored = [];
		$stream = $this->getStreamToBufferingStorage($commitError, $stored);
		$cache = $this->createMock(ICache::class);
		$cache->method('get')->willReturn(new CacheEntry(['fileid' => 5, 'encrypted' => 3, 'encryptedVersion' => 3]));
		$cache->expects($restored ? $this->once() : $this->never())
			->method('update')
			->with(5, ['encrypted' => 3, 'encryptedVersion' => 3]);
		$this->storage->method('getCache')->willReturn($cache);
		\fwrite($stream, 'complete');

		$caught = null;
		try {
			\fclose($stream);
		} catch (\Exception $e) {
			$caught = $e;
		}
		$this->assertSame($commitError, $caught);
		$this->assertCount($restored ? 0 : 1, $stored);
	}

	/**
	 * Ohne seinen Schlüssel ist der neue Inhalt wertlos. Der Speicher darf ihn nicht bekommen,
	 * auch nicht, wenn PHP den Strom am Ende selbst schließt.
	 */
	public function testContentWithoutKeyIsDiscarded() {
		$stored = [];
		$stream = $this->getStreamToBufferingStorage(null, $stored);
		$cache = $this->createMock(ICache::class);
		$cache->method('get')->willReturn(new CacheEntry(['fileid' => 5, 'encrypted' => 3, 'encryptedVersion' => 3]));
		$cache->expects($this->once())
			->method('update')
			->with(5, ['encrypted' => 3, 'encryptedVersion' => 3]);
		$this->storage->method('getCache')->willReturn($cache);
		$keyError = new \RuntimeException('Could not store the encryption key of the file');
		$this->encryptionModule->expects($this->once())->method('end')->willThrowException($keyError);
		\fwrite($stream, 'complete');

		$caught = null;
		try {
			\fclose($stream);
		} catch (\Exception $e) {
			$caught = $e;
		}
		unset($stream);
		\gc_collect_cycles();
		$this->assertSame($keyError, $caught);
		$this->assertSame([], $stored);
	}

	public function dataStorageWithoutSpace() {
		return [
			'not even the header' => [100, 10, true],
			// der letzte Block wird erst beim Schließen geschrieben
			'the header only' => [8192, 10, false],
			'half of the last block' => [8192 + 5, 10, false],
			'a block in the middle' => [8192 + 8192 + 5, 4 * 6126, true],
		];
	}

	/**
	 * Kopf und verschlüsselte Blöcke sieht nur dieser Strom. Nimmt der Speicher sie nicht ganz an,
	 * darf der Aufrufer nicht glauben, seine Datei sei gespeichert.
	 *
	 * @dataProvider dataStorageWithoutSpace
	 */
	public function testContentThatDoesNotFitIsDiscarded(int $space, int $length, bool $noticedWhileWriting) {
		$stored = [];
		$stream = $this->getStreamToBufferingStorage(null, $stored, $space);
		$cache = $this->createMock(ICache::class);
		$cache->method('get')->willReturn(new CacheEntry(['fileid' => 5, 'encrypted' => 3, 'encryptedVersion' => 3]));
		$this->storage->method('getCache')->willReturn($cache);
		$this->encryptionModule->expects($this->never())->method('end');
		$this->encryptionStorage->expects($this->never())->method('updateUnencryptedSize');
		$written = \fwrite($stream, \str_repeat('x', $length));

		$caught = null;
		try {
			\fclose($stream);
		} catch (\Exception $e) {
			$caught = $e;
		}
		unset($stream);
		\gc_collect_cycles();
		$this->assertInstanceOf(\RuntimeException::class, $caught);
		$this->assertStringContainsString('no space left', $caught->getMessage());
		$this->assertSame([], $stored);
		$this->assertSame($noticedWhileWriting, $written < $length);
	}

	/**
	 * @return \PHPUnit\Framework\MockObject\MockObject
	 */
	protected function buildMockModule() {
		$encryptionModule = $this->getMockBuilder('\OCP\Encryption\IEncryptionModule')
			->disableOriginalConstructor()
			->setMethods(['getId', 'getDisplayName', 'begin', 'end', 'encrypt', 'decrypt', 'update', 'shouldEncrypt', 'getUnencryptedBlockSize', 'isReadable', 'encryptAll', 'prepareDecryptAll', 'isReadyForUser'])
			->getMock();

		$encryptionModule->expects($this->any())->method('getId')->willReturn('UNIT_TEST_MODULE');
		$encryptionModule->expects($this->any())->method('getDisplayName')->willReturn('Unit test module');
		$encryptionModule->expects($this->any())->method('begin')->willReturn([]);
		$encryptionModule->expects($this->any())->method('end')->willReturn('');
		$encryptionModule->expects($this->any())->method('isReadable')->willReturn(true);
		$encryptionModule->expects($this->any())->method('encrypt')->willReturnCallback(function ($data) {
			// simulate different block size by adding some padding to the data
			if (isset($data[6125])) {
				return \str_pad($data, 8192, 'X');
			}
			// last block
			return $data;
		});
		$encryptionModule->expects($this->any())->method('decrypt')->willReturnCallback(function ($data) {
			if (isset($data[8191])) {
				return \substr($data, 0, 6126);
			}
			// last block
			return $data;
		});
		$encryptionModule->expects($this->any())->method('update')->willReturn(true);
		$encryptionModule->expects($this->any())->method('shouldEncrypt')->willReturn(true);
		$encryptionModule->expects($this->any())->method('getUnencryptedBlockSize')->willReturn(6126);
		return $encryptionModule;
	}
}
