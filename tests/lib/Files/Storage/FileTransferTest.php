<?php
/**
 * @copyright Copyright (c) 2026, BW-Tech GmbH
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
 */

namespace Test\Files\Storage;

use OC\Files\Storage\FileTransfer;
use OC\Files\Storage\Temporary;
use OCP\Files\StorageNotAvailableException;
use OCP\ILogger;
use Test\TestCase;

/**
 * @group DB
 */
class FileTransferTest extends TestCase {
	private const CONTENT = '0123456789';

	/** @var RemoteStorage */
	private $source;
	/** @var RemoteStorage */
	private $target;

	protected function setUp(): void {
		parent::setUp();
		$this->source = new RemoteStorage();
		$this->source->file_put_contents('file.txt', self::CONTENT);
		$this->target = new RemoteStorage();
	}

	private function copy(): bool {
		return FileTransfer::copy($this->source, 'file.txt', $this->target, 'copy.txt');
	}

	public function dataTarget() {
		return ['with part files' => [true], 'without part files' => [false]];
	}

	/**
	 * @dataProvider dataTarget
	 */
	public function testCopy(bool $partFiles) {
		$this->target->partFiles = $partFiles;
		$this->assertTrue($this->copy());
		$this->assertSame(self::CONTENT, $this->target->file_get_contents('copy.txt'));
	}

	/**
	 * Eine abgerissene Leitung sieht aus wie das Ende der Datei.
	 *
	 * @dataProvider dataTarget
	 */
	public function testTornReadLeavesNothingBehind(bool $partFiles) {
		$this->target->partFiles = $partFiles;
		$this->source->tornReads['file.txt'] = 4;
		$this->assertFalse($this->copy());
		$this->assertFalse($this->target->file_exists('copy.txt'));
	}

	public function testTornReadKeepsTheExistingFile() {
		$this->target->file_put_contents('copy.txt', 'existing');
		$this->target->partFiles = false;
		$this->source->tornReads['file.txt'] = 4;
		$this->assertFalse($this->copy());
		$this->assertSame('existing', $this->target->file_get_contents('copy.txt'));
	}

	/**
	 * @dataProvider dataTarget
	 */
	public function testUnreadableSourceKeepsTheExistingFile(bool $partFiles) {
		$this->target->file_put_contents('copy.txt', 'existing');
		$this->target->partFiles = $partFiles;
		$this->source->unreadable[] = 'file.txt';
		// in einem Ordner mit vielen Dateien ist das der einzige Hinweis, an welcher es liegt
		$logger = $this->createMock(ILogger::class);
		$logger->expects($this->once())->method('error')->with($this->stringContains('"file.txt"'));
		$original = \OC::$server->getLogger();
		self::invokePrivate(\OC::$server, 'logger', [$logger]);
		try {
			$this->assertFalse($this->copy());
		} finally {
			self::invokePrivate(\OC::$server, 'logger', [$original]);
		}
		$this->assertSame('existing', $this->target->file_get_contents('copy.txt'));
	}

	public function testTargetCannotBeOpened() {
		$this->target->unreadable[] = 'copy.txt';
		$this->assertFalse($this->copy());
	}

	/**
	 * Den Grund kennt nur der Speicher selbst, er muss bis zum Nutzer durchkommen.
	 */
	public function testTargetRefusesTheContent() {
		$this->target->file_put_contents('copy.txt', 'existing');
		$this->target->partFiles = false;
		$this->target->commitError = new \Exception('no space left');
		try {
			$this->copy();
			$this->fail('The error must be reported');
		} catch (\Exception $e) {
			$this->assertSame($this->target->commitError, $e);
		}
		$this->assertSame('existing', $this->target->file_get_contents('copy.txt'));
	}

	/**
	 * Eine verschlüsselte Datei, die so kopiert wird, wie sie auf der Platte liegt, ist länger als angegeben.
	 */
	public function testMoreThanTheGivenSize() {
		$source = $this->getMockBuilder(RemoteStorage::class)->setMethods(['filesize'])->getMock();
		$source->file_put_contents('file.txt', self::CONTENT);
		$source->method('filesize')->willReturn(3);
		$this->source = $source;
		$this->assertTrue($this->copy());
		$this->assertSame(self::CONTENT, $this->target->file_get_contents('copy.txt'));
	}

	/**
	 * Google-Dokumente werden erst beim Abruf in ein anderes Format gebracht und sind dann auch kürzer.
	 */
	public function testExportedFileHasNoKnownSize() {
		$source = $this->getMockBuilder(RemoteStorage::class)->setMethods(['stat'])->getMock();
		$source->file_put_contents('file.txt', self::CONTENT);
		$source->method('stat')->willReturn(['size' => 1024, 'mtime' => 1700000000, 'exported' => true]);
		$this->source = $source;
		$this->assertTrue($this->copy());
		$this->assertSame(self::CONTENT, $this->target->file_get_contents('copy.txt'));
	}

	public function testLocalSourceIsNotMeasured() {
		$source = $this->getMockBuilder(Temporary::class)->setMethods(['filesize'])->getMock();
		$source->file_put_contents('file.txt', self::CONTENT);
		$source->expects($this->never())->method('filesize');
		$this->assertTrue(FileTransfer::copy($source, 'file.txt', $this->target, 'copy.txt'));
	}

	public function testEarlyEnd() {
		$this->source->tornReads['file.txt'] = 4;
		$stream = FileTransfer::failOnEarlyEnd($this->source->fopen('file.txt', 'r'), $this->source, 'file.txt');
		$this->expectException(StorageNotAvailableException::class);
		\stream_get_contents($stream);
	}

	public function testNoEarlyEnd() {
		$stream = FileTransfer::failOnEarlyEnd($this->source->fopen('file.txt', 'r'), $this->source, 'file.txt');
		$this->assertSame(self::CONTENT, \stream_get_contents($stream));
		\fclose($stream);
	}
}
