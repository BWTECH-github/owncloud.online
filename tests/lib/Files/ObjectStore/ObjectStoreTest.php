<?php
/**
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
 * Modified by BW-Tech GmbH on 2026-12-27.
 * Changes:
 *   - tests for an object store that does not accept the content
 */

namespace Test\Files\ObjectStore;

use OC\Files\Cache\CacheEntry;
use OC\Files\Cache\Updater;
use OC\Files\ObjectStore\NoopScanner;
use OC\Files\ObjectStore\ObjectStoreStorage;
use OCP\Files\FileInfo;
use OCP\Files\NotFoundException;
use OCP\Files\ObjectStore\IObjectStore;
use OCP\Files\ObjectStore\IVersionedObjectStorage;
use Test\TestCase;

// ToDo: phpunit9 createMock will no longer allow an array of interface names.
//       A dummy interface has been created here for the tests.
//       Find a better solution.
interface IObjectStoreTest extends IObjectStore, IVersionedObjectStorage {
}

/**
 * Class ObjectStoreTest
 *
 * @group DB
 *
 * @package Test\Files\ObjectStore
 */
class ObjectStoreTest extends TestCase {
	/** @var IObjectStoreTest | \PHPUnit\Framework\MockObject\MockObject */
	private $impl;
	/** @var ObjectStoreStorage | \PHPUnit\Framework\MockObject\MockObject */
	private $objectStore;

	public function setUp(): void {
		parent::setUp();
		$this->impl = $this->createMock(IObjectStoreTest::class);
		$this->impl->expects($this->any())
			->method('getStorageId')
			->willReturn('object-store-test');

		$this->objectStore = $this->getMockBuilder(ObjectStoreStorage::class)
			->setMethods(['convertInternalPathToGlobalPath'])
			->setConstructorArgs([[
				'objectstore' => $this->impl
			]])
			->getMock();
		$this->objectStore->method('convertInternalPathToGlobalPath')->willReturn(['user', 'foor/bar/file.png']);
	}

	public function testMkDir() {
		$this->assertTrue($this->objectStore->mkdir('test'));
		$cacheData = $this->objectStore->getCache()->get('test');
		$this->assertInstanceOf(CacheEntry::class, $cacheData);
		$this->assertEquals('test', $cacheData->getPath());
		$this->assertEquals('httpd/unix-directory', $cacheData->getMimeType());
	}

	/**
	 * @depends testMkDir
	 */
	public function testRmdir() {
		$this->assertTrue($this->objectStore->rmdir('test'));
		$this->assertFalse($this->objectStore->file_exists('test'));
	}

	public function testGetAndPutContents() {
		$this->impl->expects($this->once())->method('writeObject');
		$this->assertEquals(5, $this->objectStore->file_put_contents('test.txt', 'lorem'));

		$stream = $this->createStreamFor('123456');

		$this->impl->expects($this->once())->method('readObject')->willReturn($stream);
		$this->assertEquals('123456', $this->objectStore->file_get_contents('test.txt'));
	}

	/**
	 * Eine vorhandene Datei muss einen gescheiterten Upload unverändert überstehen.
	 */
	public function testFailedOverwriteKeepsTheFile() {
		$this->objectStore->file_put_contents('test.txt', 'lorem');
		$before = $this->objectStore->getCache()->get('test.txt');
		$this->impl->method('writeObject')->willThrowException(new \Exception('no answer'));

		$caught = null;
		try {
			$this->objectStore->file_put_contents('test.txt', 'a longer text');
		} catch (\Exception $e) {
			$caught = $e;
		}
		$this->assertSame('no answer', $caught->getMessage());
		$this->assertTrue($this->objectStore->file_exists('test.txt'));
		$this->assertEquals($before, $this->objectStore->getCache()->get('test.txt'));
	}

	public function testFailedUploadOfANewFile() {
		$this->impl->method('writeObject')->willThrowException(new \Exception('no answer'));
		try {
			$this->objectStore->file_put_contents('new.txt', 'lorem');
			$this->fail('The error must be reported');
		} catch (\Exception $e) {
			$this->assertSame('no answer', $e->getMessage());
		}
		$this->assertFalse($this->objectStore->file_exists('new.txt'));
	}

	public function testOverwriteChangesTheEntry() {
		$this->objectStore->file_put_contents('test.txt', 'lorem');
		$before = $this->objectStore->getCache()->get('test.txt');
		// der bisherige Inhalt wird zum Überschreiben nicht gebraucht
		$this->impl->expects($this->never())->method('readObject');
		$this->objectStore->file_put_contents('test.txt', 'a longer text');
		$after = $this->objectStore->getCache()->get('test.txt');
		$this->assertSame($before->getId(), $after->getId());
		$this->assertSame(13, $after->getSize());
		$this->assertNotSame($before->getEtag(), $after->getEtag());
	}

	/**
	 * Ohne den bisherigen Inhalt ersetzte das Angehängte die ganze Datei.
	 */
	public function testAppendToAnUnreadableFile() {
		$this->objectStore->file_put_contents('test.txt', 'lorem');
		$this->impl->method('readObject')->willThrowException(new \Exception('no answer'));
		$this->impl->expects($this->never())->method('writeObject');
		$this->assertFalse($this->objectStore->fopen('test.txt', 'a'));
	}

	public function testAppend() {
		$this->objectStore->file_put_contents('test.txt', 'lorem');
		$this->impl->method('readObject')->willReturn($this->createStreamFor('lorem'));
		$written = null;
		$this->impl->method('writeObject')->willReturnCallback(function ($urn, $stream) use (&$written) {
			$written = \stream_get_contents($stream);
		});
		$stream = $this->objectStore->fopen('test.txt', 'a');
		\fwrite($stream, ' ipsum');
		\fclose($stream);
		$this->assertSame('lorem ipsum', $written);
	}

	/**
	 * Reißt das Lesen ab, müssen die Einträge weiter auf den alten Bucket zeigen.
	 */
	public function testFailedMoveToAnotherBucket() {
		$sourceImpl = $this->createMock(IObjectStoreTest::class);
		$sourceImpl->method('getStorageId')->willReturn('object-store-test-source');
		$sourceImpl->method('readObject')->willReturn($this->createStreamFor('lor'));
		$source = $this->getMockBuilder(ObjectStoreStorage::class)
			->setMethods(['getBucket'])->setConstructorArgs([['objectstore' => $sourceImpl]])->getMock();
		$source->method('getBucket')->willReturn('bucket1');
		$target = $this->getMockBuilder(ObjectStoreStorage::class)
			->setMethods(['getBucket'])->setConstructorArgs([['objectstore' => $this->impl]])->getMock();
		$target->method('getBucket')->willReturn('bucket2');
		$source->file_put_contents('moved.txt', 'lorem');
		$id = $source->getCache()->getId('moved.txt');

		$sourceImpl->expects($this->never())->method('deleteObject');
		$this->impl->expects($this->never())->method('writeObject');
		$this->assertFalse((bool)$target->moveFromStorage($source, 'moved.txt', 'moved.txt'));
		$this->assertSame($id, $source->getCache()->getId('moved.txt'));
		$this->assertFalse($target->file_exists('moved.txt'));
	}

	public function testGetScanner() {
		$this->assertInstanceOf(NoopScanner::class, $this->objectStore->getScanner());
	}
	public function providersFreeSpace() {
		return [
			[100, 10, FileInfo::SPACE_UNKNOWN],
			[100, -1, FileInfo::SPACE_UNKNOWN],
			[100, 110, FileInfo::SPACE_UNKNOWN],
			[null, 10, FileInfo::SPACE_UNKNOWN],
			[null, 10, FileInfo::SPACE_UNKNOWN]
		];
	}

	/**
	 * @dataProvider providersFreeSpace
	 * @param int $availableStorage
	 * @param int $usedStorage
	 * @param int $expected
	 */
	public function testFreeSpace($availableStorage, $usedStorage, $expected) {
		$objectStore = $this->getMockBuilder(ObjectStoreStorage::class)
			->onlyMethods([])
			->setConstructorArgs([[
				'objectstore' => $this->impl,
				'availableStorage' => $availableStorage
			]])
			->getMock();
		$free = $objectStore->free_space('test');
		$this->assertEquals($expected, $free);
	}

	public function testUnlink() {
		$this->impl->expects($this->once())->method('writeObject');
		$this->assertTrue($this->objectStore->touch('to-unlink.txt'));

		$this->impl->expects($this->once())->method('deleteObject');
		$this->assertTrue($this->objectStore->unlink('to-unlink.txt'));
	}

	/**
	 * @dataProvider providersPathAndMime
	 * @param string $expectedMime
	 * @param string $path
	 */
	public function testGetMime($expectedMime, $path) {
		$this->assertTrue($this->objectStore->touch($path));
		$this->assertEquals($expectedMime, $this->objectStore->getMimeType($path));
	}

	public function providersPathAndMime() {
		return [
			['image/jpeg', 'sample.jpeg'],
		];
	}

	public function testRename() {
		$this->assertTrue($this->objectStore->touch('alice.txt'));
		$this->assertTrue($this->objectStore->rename('alice.txt', 'bob.txt'));
		$this->assertFalse($this->objectStore->file_exists('alice.txt'));
		$this->assertTrue($this->objectStore->file_exists('bob.txt'));
	}

	public function testMoveFromStorageWithSelf() {
		$this->objectStore = $this->getMockBuilder(ObjectStoreStorage::class)
			->setMethods(['copy'])
			->setConstructorArgs([[ 'objectstore' => $this->impl]])
			->getMock();

		$this->objectStore->expects($this->once())->method('copy')->willReturn(true);
		$sourceInternalPath = 'text.txt';
		$targetInternalPath = 'foo/bar.txt';
		$this->assertEquals(true, $this->objectStore->moveFromStorage($this->objectStore, $sourceInternalPath, $targetInternalPath));
	}

	public function testMoveFromStorageWithObjectStore() {
		$sourceStorage = new ObjectStoreStorage([
			'objectstore' => $this->impl
		]);

		$this->objectStore = $this->getMockBuilder(ObjectStoreStorage::class)
			->setMethods(['getUpdater'])
			->setConstructorArgs([['objectstore' => $this->impl]])
			->getMock();

		$updater = $this->createMock(Updater::class);
		$this->objectStore->expects($this->once())->method('getUpdater')->willReturn($updater);
		$sourceInternalPath = 'text.txt';
		$targetInternalPath = 'foo/bar.txt';
		$this->assertEquals(true, $this->objectStore->moveFromStorage($sourceStorage, $sourceInternalPath, $targetInternalPath));
	}

	/**
	 * @dataProvider providesMethods
	 */
	public function testGetVersionsOfUnknownFile($method, $ignore = false) {
		$this->expectException(\OCP\Files\NotFoundException::class);

		if ($ignore) {
			throw new NotFoundException();
		}
		$this->impl->expects($this->never())->method($method)->willReturn([]);
		$this->assertEquals([], $this->objectStore->$method('unknown-file.txt', '1'));
	}

	/**
	 * @dataProvider providesMethods
	 */
	public function testGetVersions($method) {
		$path = 'file-with-versions.txt';
		$this->assertTrue($this->objectStore->touch($path));
		$this->impl->expects($this->once())->method($method)->willReturn([]);
		$this->assertEquals([], $this->objectStore->$method($path, '1'));
	}

	public function providesMethods() {
		return [
			'saveVersion' => ['saveVersion', true],
			'getVersions' => ['getVersions'],
			'getVersion' => ['getVersion'],
			'getContentOfVersion' => ['getContentOfVersion'],
			'restoreVersion' => ['restoreVersion'],
		];
	}
}
