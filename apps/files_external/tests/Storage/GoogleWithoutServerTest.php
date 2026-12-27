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

namespace OCA\Files_External\Tests\Storage;

use Google\Service\Drive;
use Google\Service\Drive\DriveFile;
use Google\Service\Drive\FileList;
use Google\Service\Drive\Resource\Files;
use OCA\Files_External\Lib\Storage\Google;
use Test\TestCase;

/**
 * Was sich ohne Konto bei Google prüfen lässt.
 */
class GoogleWithoutServerTest extends TestCase {
	/** @var Files|\PHPUnit\Framework\MockObject\MockObject */
	private $files;
	/** @var Google */
	private $storage;

	protected function setUp(): void {
		parent::setUp();
		$client = new \Google_Client();
		$drive = new Drive($client);
		$this->files = $this->createMock(Files::class);
		$this->files->method('listFiles')->willReturn(new FileList(['files' => []]));
		$drive->files = $this->files;
		$this->storage = (new \ReflectionClass(Google::class))->newInstanceWithoutConstructor();
		foreach (['client' => $client, 'service' => $drive, 'root' => '', 'driveFiles' => [
			'' => new DriveFile(['id' => 'root', 'mimeType' => Google::FOLDER]),
			'report' => new DriveFile(['id' => '1', 'mimeType' => Google::DOCUMENT, 'size' => '1024']),
			'report.odt' => new DriveFile(['id' => '2', 'mimeType' => 'application/vnd.oasis.opendocument.text', 'size' => '1024']),
		]] as $property => $value) {
			self::invokePrivate($this->storage, $property, [$value]);
		}
	}

	public function testOnlyGoogleDocumentsAreExported() {
		$this->assertTrue($this->storage->stat('report')['exported']);
		$this->assertFalse($this->storage->stat('report.odt')['exported']);
	}

	public function testStoredFile() {
		$this->files->expects($this->once())->method('create')->willReturn(new DriveFile(['id' => '3', 'mimeType' => 'text/plain', 'size' => '7']));
		$stream = $this->storage->fopen('new.txt', 'w');
		\fwrite($stream, 'content');
		$this->assertTrue(\fclose($stream));
		$this->assertTrue($this->storage->file_exists('new.txt'));
	}

	/**
	 * Gibt es den Ordner bei Google nicht mehr, lässt sich darin nichts speichern. Wer das nicht erfährt,
	 * löscht beim Verschieben das Original.
	 */
	public function testMissingFolder() {
		$this->files->expects($this->never())->method('create');
		$stream = $this->storage->fopen('missing/new.txt', 'w');
		\fwrite($stream, 'content');
		$this->expectException(\RuntimeException::class);
		\fclose($stream);
	}
}
