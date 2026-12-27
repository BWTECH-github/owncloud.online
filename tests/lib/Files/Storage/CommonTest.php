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

/**
 * Class CommonTest
 *
 * @group DB
 *
 * @package Test\Files\Storage
 */
class CommonTest extends Storage {
	/**
	 * @var string tmpDir
	 */
	private $tmpDir;
	protected function setUp(): void {
		parent::setUp();

		$this->tmpDir = \OC::$server->getTempManager()->getTemporaryFolder();
		$this->instance=new \OC\Files\Storage\CommonTest(['datadir'=>$this->tmpDir]);
	}

	protected function tearDown(): void {
		\OC_Helper::rmdirr($this->tmpDir);
		parent::tearDown();
	}

	/**
	 * @return RemoteStorage ein Ordner mit zwei Dateien und einem Unterordner
	 */
	private function getRemoteFolder() {
		$storage = new RemoteStorage();
		$storage->mkdir('folder');
		$storage->mkdir('folder/sub');
		$storage->file_put_contents('folder/first.txt', 'first file');
		$storage->file_put_contents('folder/sub/second.txt', 'second file');
		$storage->touch('folder/first.txt', 1234567890);
		return $storage;
	}

	public function dataIncompleteFolders() {
		return [
			'reading a file ends early' => ['tornReads', ['folder/sub/second.txt' => 3]],
			'a file cannot be opened' => ['unreadable', ['folder/sub/second.txt']],
			'a sub folder cannot be opened' => ['unreadable', ['folder/sub']],
			'the folder cannot be opened' => ['unreadable', ['folder']],
		];
	}

	/**
	 * Erst wenn alles angekommen ist, darf das Original weg. Und was am Ziel steht, ist vollständig.
	 *
	 * @dataProvider dataIncompleteFolders
	 */
	public function testFailedMoveKeepsTheOriginal(string $fault, array $value) {
		$source = $this->getRemoteFolder();
		$source->$fault = $value;
		$this->assertFalse((bool)$this->instance->moveFromStorage($source, 'folder', 'moved'));
		$source->$fault = [];
		$this->assertSame('first file', $source->file_get_contents('folder/first.txt'));
		$this->assertSame('second file', $source->file_get_contents('folder/sub/second.txt'));
		$this->assertFalse($this->instance->file_exists('moved'));
	}

	public function testMoveFromStorage() {
		$source = $this->getRemoteFolder();
		$this->assertTrue((bool)$this->instance->moveFromStorage($source, 'folder', 'moved'));
		$this->assertFalse($source->file_exists('folder'));
		$this->assertSame('first file', $this->instance->file_get_contents('moved/first.txt'));
		$this->assertSame('second file', $this->instance->file_get_contents('moved/sub/second.txt'));
		$source->file_put_contents('single.txt', 'single');
		$source->touch('single.txt', 1234567890);
		$this->assertTrue((bool)$this->instance->moveFromStorage($source, 'single.txt', 'single.txt'));
		$this->assertEquals(1234567890, $this->instance->filemtime('single.txt'));
	}

	/**
	 * Lässt sich das Original nicht ganz löschen, ist die Kopie der einzige Ort mit allen Dateien.
	 */
	public function testSourceCannotDeleteEverything() {
		$source = $this->getRemoteFolder();
		$source->undeletable[] = 'folder/sub/second.txt';
		$this->assertFalse((bool)$this->instance->moveFromStorage($source, 'folder', 'moved'));
		$this->assertFalse($source->file_exists('folder/first.txt'));
		$this->assertSame('first file', $this->instance->file_get_contents('moved/first.txt'));
		$this->assertSame('second file', $this->instance->file_get_contents('moved/sub/second.txt'));
	}

	public function testCopyOfAnUnreadableFolderKeepsTheTarget() {
		$storage = $this->getRemoteFolder();
		$storage->mkdir('target');
		$storage->file_put_contents('target/existing.txt', 'existing');
		$storage->unreadable[] = 'folder';
		$this->assertFalse($storage->copy('folder', 'target'));
		$this->assertSame('existing', $storage->file_get_contents('target/existing.txt'));
	}

	/**
	 * @return string[] alles, was im Ordner liegt, auch vergessene Zwischendateien
	 */
	private function listFolder(\OCP\Files\Storage $storage, string $folder): array {
		$names = [];
		$dir = $storage->opendir($folder);
		while (($name = \readdir($dir)) !== false) {
			if ($name !== '.' && $name !== '..') {
				$names[] = $name;
			}
		}
		\closedir($dir);
		\sort($names);
		return $names;
	}

	public function dataExistingTargets() {
		return ['in the root folder' => [''], 'in a sub folder' => ['sub/']];
	}

	/**
	 * Eine vorhandene Datei bleibt, bis der neue Inhalt vollständig ist.
	 *
	 * @dataProvider dataExistingTargets
	 */
	public function testCopyOverAnExistingFile(string $folder) {
		$source = new RemoteStorage();
		$source->file_put_contents('file.txt', '0123456789');
		foreach ([$this->instance, $source] as $target) {
			$target->mkdir('sub');
			$target->file_put_contents($folder . 'target.txt', 'existing');
			$before = $this->listFolder($target, $folder);

			$source->tornReads['file.txt'] = 4;
			$this->assertFalse((bool)$target->copyFromStorage($source, 'file.txt', $folder . 'target.txt'));
			$this->assertSame('existing', $target->file_get_contents($folder . 'target.txt'));
			$this->assertSame($before, $this->listFolder($target, $folder));

			$source->tornReads = [];
			$this->assertTrue((bool)$target->copyFromStorage($source, 'file.txt', $folder . 'target.txt'));
			$this->assertSame('0123456789', $target->file_get_contents($folder . 'target.txt'));
			$this->assertSame($before, $this->listFolder($target, $folder));
		}
	}

	/**
	 * Ändern erlaubt, anlegen nicht: Dann geht es nur direkt.
	 */
	public function testCopyOverAnExistingFileInAReadOnlyFolder() {
		$storage = $this->getMockBuilder(RemoteStorage::class)->setMethods(['isCreatable', 'rename'])->getMock();
		$storage->method('isCreatable')->willReturn(false);
		$storage->expects($this->never())->method('rename');
		$storage->file_put_contents('file.txt', '0123456789');
		$storage->file_put_contents('target.txt', 'existing');
		$this->assertTrue($storage->copy('file.txt', 'target.txt'));
		$this->assertSame('0123456789', $storage->file_get_contents('target.txt'));
	}

	/**
	 * Manche Speicher löschen die alte Datei vor dem Umbenennen. Scheitert es dann, gibt es den Inhalt
	 * nur noch in der Zwischendatei.
	 */
	public function testTheOnlyCopyIsNotDeleted() {
		$storage = $this->getMockBuilder(RemoteStorage::class)->setMethods(['rename'])->getMock();
		$storage->method('rename')->willReturnCallback(static function ($from, $to) use ($storage) {
			$storage->unlink($to);
			return false;
		});
		$storage->file_put_contents('file.txt', '0123456789');
		$storage->file_put_contents('target.txt', 'existing');
		$this->assertFalse($storage->copy('file.txt', 'target.txt'));
		$names = $this->listFolder($storage, '');
		$this->assertCount(2, $names);
		$this->assertStringEndsWith('.part', $names[0]);
		$this->assertSame('0123456789', $storage->file_get_contents($names[0]));
	}

	public function testIncompleteCopyOfAFolderIsRemoved() {
		$storage = $this->getRemoteFolder();
		$storage->tornReads['folder/sub/second.txt'] = 3;
		$this->assertFalse($storage->copy('folder', 'copy'));
		$this->assertSame(['folder'], $this->listFolder($storage, ''));
	}

	public function testPutContentsWithoutAStream() {
		$storage = new RemoteStorage();
		$storage->unreadable[] = 'refused.txt';
		$this->assertFalse($storage->file_put_contents('refused.txt', 'content'));
	}
}
