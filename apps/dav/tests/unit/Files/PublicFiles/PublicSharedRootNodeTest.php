<?php
/**
 * @author Thomas Müller <thomas.mueller@tmit.eu>
 *
 * @copyright Copyright (c) 2019, ownCloud GmbH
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

use OCA\DAV\Connector\Sabre\Exception\InvalidPath;
use OCA\DAV\Files\PublicFiles\PublicSharedRootNode;
use OCA\DAV\Files\PublicFiles\SharedFolder;
use OCP\Constants;
use OCP\Files\Folder;
use OCP\Files\NotFoundException;
use OCP\IRequest;
use OCP\Share\IShare;
use Test\TestCase;

class PublicSharedRootNodeTest extends TestCase {
	/**
	 */
	public function testNoLongerExistingResource() {
		$this->expectException(\Sabre\DAV\Exception\NotFound::class);

		$share = $this->createMock(IShare::class);
		$request = $this->createMock(IRequest::class);
		$share->method('getNode')->willThrowException(new NotFoundException());

		$publicSharedRoot = new PublicSharedRootNode($share, $request);
		$publicSharedRoot->getChildren();
	}

	public function testNoChildrenOnGetForPublicUpload() {
		$share = $this->createMock(IShare::class);
		$request = $this->createMock(IRequest::class);
		$share->method('getPermissions')->willReturn(Constants::PERMISSION_CREATE);
		$request->method('getMethod')->willReturn('GET');

		$publicSharedRoot = new PublicSharedRootNode($share, $request);
		$children = $publicSharedRoot->getChildren();
		$this->assertEmpty($children);
	}

	/**
	 * Namen, die der Kern für sich reserviert, entstehen auch über einen
	 * öffentlichen Link nicht: Unter ".part" führt der Datei-Cache keinen
	 * Eintrag, die Datei wäre unsichtbar und zählte nicht zum Kontingent.
	 *
	 * @dataProvider reservedNames
	 */
	public function testCreateFileRefusesReservedNames(string $name) {
		$this->expectException(InvalidPath::class);

		$this->rootNodeFor($this->folderThatMustStayEmpty())->createFile($name, 'data');
	}

	/**
	 * @dataProvider reservedNames
	 */
	public function testCreateDirectoryRefusesReservedNames(string $name) {
		$this->expectException(InvalidPath::class);

		$this->rootNodeFor($this->folderThatMustStayEmpty())->createDirectory($name);
	}

	/**
	 * @dataProvider reservedNames
	 */
	public function testSubFolderRefusesReservedNamesForFiles(string $name) {
		$this->expectException(InvalidPath::class);

		(new SharedFolder($this->folderThatMustStayEmpty(), $this->createMock(IShare::class)))->createFile($name, 'data');
	}

	/**
	 * @dataProvider reservedNames
	 */
	public function testSubFolderRefusesReservedNamesForFolders(string $name) {
		$this->expectException(InvalidPath::class);

		(new SharedFolder($this->folderThatMustStayEmpty(), $this->createMock(IShare::class)))->createDirectory($name);
	}

	public function reservedNames(): array {
		return [
			'Teil-Datei' => ['upload.part'],
			'Teil-Datei einer Übertragung' => ['bild.jpg.ocTransferId123456.part'],
			'Teil-Datei, andere Endung' => ['upload.filepart'],
			'leer' => ['  '],
		];
	}

	private function folderThatMustStayEmpty(): Folder {
		$folder = $this->createMock(Folder::class);
		$folder->method('getPath')->willReturn('/owner/files/public');
		$folder->expects($this->never())->method('newFile');
		$folder->expects($this->never())->method('newFolder');
		return $folder;
	}

	private function rootNodeFor(Folder $folder): PublicSharedRootNode {
		$share = $this->createMock(IShare::class);
		$share->method('getNodeType')->willReturn('folder');
		$share->method('getNode')->willReturn($folder);
		return new PublicSharedRootNode($share, $this->createMock(IRequest::class));
	}
}
