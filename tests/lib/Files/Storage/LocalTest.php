<?php
/**
 * ownCloud
 *
 * @author Robin Appelman
 * @copyright Copyright (c) 2012 Robin Appelman icewind@owncloud.com
 *
 * This library is free software; you can redistribute it and/or
 * modify it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE
 * License as published by the Free Software Foundation; either
 * version 3 of the License, or any later version.
 *
 * This library is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU AFFERO GENERAL PUBLIC LICENSE for more details.
 *
 * You should have received a copy of the GNU Affero General Public
 * License along with this library.  If not, see <http://www.gnu.org/licenses/>.
 *
 */

namespace Test\Files\Storage;

use OC\Files\Storage\Local;
use org\bovigo\vfs\vfsStream;
use org\bovigo\vfs\visitor\vfsStreamStructureVisitor;

/**
 * Class LocalTest
 *
 * @group DB
 *
 * @package Test\Files\Storage
 */
class LocalTest extends Storage {
	/**
	 * @var string tmpDir
	 */
	private $tmpDir;

	/** @var Local */
	protected $instance;

	protected function setUp(): void {
		parent::setUp();

		$this->tmpDir = \OC::$server->getTempManager()->getTemporaryFolder();
		$this->instance = new \OC\Files\Storage\Local(['datadir' => $this->tmpDir]);
	}

	protected function tearDown(): void {
		\OC_Helper::rmdirr($this->tmpDir);
		parent::tearDown();
	}

	public function testStableEtag() {
		$this->instance->file_put_contents('test.txt', 'foobar');
		$etag1 = $this->instance->getETag('test.txt');
		$etag2 = $this->instance->getETag('test.txt');
		$this->assertEquals($etag1, $etag2);
	}

	public function testEtagChange() {
		$this->instance->file_put_contents('test.txt', 'foo');
		$this->instance->touch('test.txt', \time() - 2);
		$etag1 = $this->instance->getETag('test.txt');
		$this->instance->file_put_contents('test.txt', 'bar');
		$etag2 = $this->instance->getETag('test.txt');
		$this->assertNotEquals($etag1, $etag2);
	}

	/**
	 * Auf eine andere Platte wird ein Ordner kopiert. Bricht das ab, bleibt dort nichts Halbes liegen.
	 */
	public function testFailedMoveToAnotherDisk() {
		if (!\is_writable('/dev/shm') || \stat('/dev/shm')['dev'] === \stat($this->tmpDir)['dev']) {
			$this->markTestSkipped('No second disk available');
		}
		$otherDisk = '/dev/shm/' . self::getUniqueID('oc_');
		\mkdir($otherDisk);
		$source = \rtrim($this->tmpDir, '/') . '/folder';
		\mkdir($source);
		\file_put_contents("$source/file.txt", 'content');
		$storage = $this->getMockBuilder(Local::class)
			->setMethods(['copy'])->setConstructorArgs([['datadir' => '/']])->getMock();
		$storage->expects($this->once())->method('copy')->willReturnCallback(function ($from, $to) {
			\mkdir($to);
			\file_put_contents("$to/half.txt", 'con');
			return false;
		});
		try {
			$this->assertFalse((bool)$storage->rename($source, "$otherDisk/folder"));
			$this->assertStringEqualsFile("$source/file.txt", 'content');
			$this->assertFileDoesNotExist("$otherDisk/folder");
		} finally {
			\OC_Helper::rmdirr($otherDisk);
		}
	}

	/**
	 * Bei voller Platte schreibt copy(), so weit es geht, und meldet erst dann den Fehler.
	 */
	public function testCopyToAFullDisk() {
		$files = ['source.txt' => '0123456789', 'existing.txt' => 'existing'];
		$disk = vfsStream::setup('disk', null, $files)->url();
		$storage = new Local(['datadir' => $disk]);
		self::invokePrivate($storage, 'allowSymlinks', [true]);
		vfsStream::setQuota(\strlen(\implode('', $files)) + 5);
		try {
			$this->assertFalse($storage->copy('source.txt', 'new.txt'));
			$this->assertFalse($storage->copy('source.txt', 'existing.txt'));
			$this->assertSame(['disk' => $files], vfsStream::inspect(new vfsStreamStructureVisitor())->getStructure());

			vfsStream::setQuota(-1);
			$this->assertTrue($storage->copy('source.txt', 'new.txt'));
			$this->assertTrue($storage->copy('source.txt', 'existing.txt'));
			$this->assertEquals(
				['disk' => ['source.txt' => '0123456789', 'existing.txt' => '0123456789', 'new.txt' => '0123456789']],
				vfsStream::inspect(new vfsStreamStructureVisitor())->getStructure()
			);
		} finally {
			vfsStream::setQuota(-1);
		}
	}

	/**
	 */
	public function testInvalidArgumentsEmptyArray() {
		$this->expectException(\InvalidArgumentException::class);

		new \OC\Files\Storage\Local([]);
	}

	/**
	 */
	public function testInvalidArgumentsNoArray() {
		$this->expectException(\InvalidArgumentException::class);

		new \OC\Files\Storage\Local(null);
	}

	/**
	 */
	public function testDisallowSymlinksOutsideDatadir() {
		$subDir1 = $this->tmpDir . 'sub1';
		$subDir2 = $this->tmpDir . 'sub2';
		$sym = $this->tmpDir . 'sub1/sym';
		\mkdir($subDir1);
		\mkdir($subDir2);

		\symlink($subDir2, $sym);

		$storage = new \OC\Files\Storage\Local(['datadir' => $subDir1]);

		$this->assertRefusedWithoutPaths(static function () use ($storage) {
			$storage->file_put_contents('sym/foo', 'bar');
		});
	}

	/**
	 * Der Text geht an den Nutzer, der Ort der Dateien nur ins Protokoll
	 */
	private function assertRefusedWithoutPaths(callable $access) {
		try {
			$access();
		} catch (\OCP\Files\ForbiddenException $e) {
			$this->assertStringNotContainsString('/', $e->getMessage());
			$this->assertStringContainsString(\rtrim($this->tmpDir, '/'), $e->getPrevious()->getMessage());
			return;
		}
		$this->fail('the access was not refused');
	}

	public function testAllowSymlinksInsideDatadir() {
		$subDir1 = $this->tmpDir . 'sub1';
		$subDir2 = $this->tmpDir . 'sub1/sub2';
		$sym = $this->tmpDir . 'sub1/sym';
		\mkdir($subDir1);
		\mkdir($subDir2);

		\symlink($subDir2, $sym);

		$storage = new \OC\Files\Storage\Local(['datadir' => $subDir1]);

		$numBytes = $storage->file_put_contents('sym/foo', 'bar');
		$this->assertIsInt($numBytes);
	}

	/**
	 */
	public function testBrokenSymlink() {
		$linkTarget = $this->tmpDir . 'link_target';
		$linkName = $this->tmpDir . 'broken_symlink';

		\mkdir($linkTarget);
		\symlink($linkTarget, $linkName);
		\rmdir($linkTarget);

		$this->assertRefusedWithoutPaths(function () {
			$this->instance->getSourcePath('broken_symlink');
		});
	}
}
