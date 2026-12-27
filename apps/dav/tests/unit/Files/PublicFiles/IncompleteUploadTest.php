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
 *
 */

namespace OCA\DAV\Tests\Unit\Files\PublicFiles;

use OCA\DAV\Files\PublicFiles\PublicSharedRootNode;
use OCA\DAV\Files\PublicFiles\SharedFolder;
use OCP\Files\Folder;
use OCP\IRequest;
use OCP\Share\IShare;
use Sabre\DAV\Collection;
use Sabre\DAV\Exception\BadRequest;
use Test\TestCase;

/**
 * Neue Dateien über einen Ordnerlink. Die Namensprüfung davor sucht den Speicher des Ordners.
 *
 * @group DB
 */
class IncompleteUploadTest extends TestCase {
	/** @var array */
	private $server;

	protected function setUp(): void {
		parent::setUp();
		$this->server = $_SERVER;
	}

	protected function tearDown(): void {
		$_SERVER = $this->server;
		parent::tearDown();
	}

	public function folderKinds(): array {
		return ['oberste Ebene des Links' => [false], 'Unterordner' => [true]];
	}

	private function folderNode(Folder $folder, bool $subFolder): Collection {
		$share = $this->createMock(IShare::class);
		$share->method('getNodeType')->willReturn('folder');
		$share->method('getNode')->willReturn($folder);
		return $subFolder ? new SharedFolder($folder, $share) : new PublicSharedRootNode($share, $this->createMock(IRequest::class));
	}

	/**
	 * @dataProvider folderKinds
	 */
	public function testIncompleteUploadCreatesNoFile(bool $subFolder): void {
		$_SERVER = ['REQUEST_METHOD' => 'PUT', 'CONTENT_LENGTH' => '400'] + $_SERVER;
		$folder = $this->createMock(Folder::class);
		$folder->method('getPath')->willReturn('/owner/files/public');
		$folder->expects($this->never())->method('newFile');

		$this->expectException(BadRequest::class);
		$this->expectExceptionMessage('expected filesize 400 got 4');
		$this->folderNode($folder, $subFolder)->createFile('neu.txt', \fopen('data:text/plain,halb', 'r'));
	}
}
