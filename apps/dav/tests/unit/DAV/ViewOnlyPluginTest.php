<?php
/**
 * @author Piotr Mrowczynski piotr@owncloud.com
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
namespace OCA\DAV\Tests\unit\DAV;

use OCA\DAV\DAV\ViewOnlyPlugin;
use OCA\Files_Sharing\SharedStorage;
use OCA\DAV\Connector\Sabre\File as DavFile;
use OCA\DAV\Connector\Sabre\Directory as DavDirectory;
use OCP\Files\FileInfo;
use OCP\Files\Mount\IMountManager;
use OCP\Files\Mount\IMountPoint;
use OCP\Files\Storage\IStorage;
use OCP\Files\StorageNotAvailableException;
use OCP\ILogger;
use OCP\Share\IAttributes;
use OCP\Share\IShare;
use Sabre\DAV\Exception\ServiceUnavailable;
use Sabre\DAV\Server;
use Sabre\DAV\Tree;
use Test\TestCase;
use Sabre\HTTP\RequestInterface;
use OCA\DAV\Connector\Sabre\Exception\Forbidden;

class ViewOnlyPluginTest extends TestCase {
	/** @var ViewOnlyPlugin */
	private $plugin;
	/** @var Tree | \PHPUnit\Framework\MockObject\MockObject */
	private $tree;
	/** @var RequestInterface | \PHPUnit\Framework\MockObject\MockObject */
	private $request;
	/** @var Server | \PHPUnit\Framework\MockObject\MockObject */
	private $server;

	public function setUp(): void {
		$this->plugin = new ViewOnlyPlugin(
			$this->createMock(ILogger::class)
		);
		$this->request = $this->createMock(RequestInterface::class);
		$this->tree = $this->createMock(Tree::class);

		$server = $this->createMock(Server::class);
		$server->tree = $this->tree;
		$this->server = $server;

		$this->plugin->initialize($server);
	}

	public function testCanGetNonDav() {
		$this->request->expects($this->once())->method('getPath')->willReturn('files/test/target');
		$this->tree->method('getNodeForPath')->willReturn(null);

		$this->assertTrue($this->plugin->checkViewOnly($this->request));
	}

	public function testCanGetNonFileInfo() {
		$this->request->expects($this->once())->method('getPath')->willReturn('files/test/target');
		$davNode = $this->createMock(DavFile::class);
		$this->tree->method('getNodeForPath')->willReturn($davNode);

		$davNode->method('getNode')->willReturn(null);

		$this->assertTrue($this->plugin->checkViewOnly($this->request));
	}

	public function testCanGetNonShared() {
		$this->request->expects($this->once())->method('getPath')->willReturn('files/test/target');
		$davNode = $this->createMock(DavFile::class);
		$this->tree->method('getNodeForPath')->willReturn($davNode);

		$fileInfo = $this->createMock(FileInfo::class);
		$davNode->method('getNode')->willReturn($fileInfo);

		$storage = $this->createMock(IStorage::class);
		$fileInfo->method('getStorage')->willReturn($storage);
		$storage->method('instanceOfStorage')->with(SharedStorage::class)->willReturn(false);

		$this->assertTrue($this->plugin->checkViewOnly($this->request));
	}

	public function testUnavailableStorageAnswersServiceUnavailable() {
		$this->request->expects($this->once())->method('getPath')->willReturn('files/test/extern/datei.txt');
		$davNode = $this->createMock(DavFile::class);
		$this->tree->method('getNodeForPath')->willReturn($davNode);

		$davNode->method('getNode')->willThrowException(new StorageNotAvailableException());

		$this->expectException(ServiceUnavailable::class);
		$this->expectExceptionMessage('Storage is temporarily not available');
		$this->plugin->checkViewOnly($this->request);
	}

	public function providesDataForCanGet() {
		return [
			// has attribute permissions-download enabled - can get file
			[ $this->createMock(FileInfo::class), true, true],
			// has no attribute permissions-download - can get file
			[ $this->createMock(FileInfo::class), null, true],
			// has attribute permissions-download disabled- cannot get the file
			[ $this->createMock(FileInfo::class), false, false],
		];
	}

	/**
	 * @dataProvider providesDataForCanGet
	 */
	public function testCanGet($nodeInfo, $attrEnabled, $expectCanDownloadFile) {
		$this->request->expects($this->once())->method('getPath')->willReturn('files/test/target');

		$davNode = $this->createMock(DavFile::class);
		$this->tree->method('getNodeForPath')->willReturn($davNode);

		$davNode->method('getNode')->willReturn($nodeInfo);

		$storage = $this->createMock(SharedStorage::class);
		$share = $this->createMock(IShare::class);
		$nodeInfo->method('getStorage')->willReturn($storage);
		$storage->method('instanceOfStorage')->with(SharedStorage::class)->willReturn(true);
		$storage->method('getShare')->willReturn($share);

		$extAttr = $this->createMock(IAttributes::class);
		$share->method('getAttributes')->willReturn($extAttr);
		$extAttr->method('getAttribute')->with('permissions', 'download')->willReturn($attrEnabled);

		if (!$expectCanDownloadFile) {
			$this->expectException(Forbidden::class);
		}
		$this->plugin->checkViewOnly($this->request);
	}
	/**
	 * Speicher einer Freigabe mit (true), ohne (false) bzw. ohne Angabe (null) zum
	 * Download; 'eigen' = eigener Speicher des Benutzers.
	 */
	private function storageFor($download, $shareId = '7') {
		if ($download === 'eigen') {
			$storage = $this->createMock(IStorage::class);
			$storage->method('instanceOfStorage')->willReturn(false);
			return $storage;
		}
		$storage = $this->createMock(SharedStorage::class);
		$storage->method('instanceOfStorage')->willReturn(true);
		$share = $this->createMock(IShare::class);
		$share->method('getId')->willReturn($shareId);
		$attributes = $this->createMock(IAttributes::class);
		$attributes->method('getAttribute')->with('permissions', 'download')->willReturn($download);
		$share->method('getAttributes')->willReturn($attributes);
		$storage->method('getShare')->willReturn($share);
		return $storage;
	}

	private function davNode($class, $storage, $type, $internalPath = 'a.txt') {
		$info = $this->createMock(FileInfo::class);
		$info->method('getStorage')->willReturn($storage);
		$info->method('getType')->willReturn($type);
		$info->method('getInternalPath')->willReturn($internalPath);
		$info->method('getPath')->willReturn('/ben/files/quelle');
		$node = $this->createMock($class);
		$node->method('getFileInfo')->willReturn($info);
		return $node;
	}

	/** COPY/MOVE von files/ben/quelle nach files/ben/ziel/kopie */
	private function copyOrMove($source, $destinationParent) {
		$this->request->method('getPath')->willReturn('files/ben/quelle');
		$this->server->method('getCopyAndMoveInfo')->willReturn(['destination' => 'files/ben/ziel/kopie']);
		$this->tree->method('getNodeForPath')->willReturnMap([
			['files/ben/quelle', $source],
			['files/ben/ziel', $destinationParent],
		]);
	}

	/**
	 * Eine Kopie in den eigenen Speicher war ein Download: Danach ließ sich die
	 * Datei trotz „Download nicht erlaubt“ per GET holen.
	 */
	public function testCopyOfViewOnlyFileIntoOwnStorageIsForbidden() {
		$this->copyOrMove(
			$this->davNode(DavFile::class, $this->storageFor(false), FileInfo::TYPE_FILE),
			$this->davNode(DavDirectory::class, $this->storageFor('eigen'), FileInfo::TYPE_FOLDER, '')
		);
		$this->expectException(Forbidden::class);
		$this->plugin->checkViewOnlyCopy($this->request);
	}

	public function testCopyOfDownloadableShareIsAllowed() {
		$this->copyOrMove(
			$this->davNode(DavFile::class, $this->storageFor(true), FileInfo::TYPE_FILE),
			$this->davNode(DavDirectory::class, $this->storageFor('eigen'), FileInfo::TYPE_FOLDER, '')
		);
		$this->assertTrue($this->plugin->checkViewOnlyCopy($this->request));
	}

	public function testCopyInsideTheSameViewOnlyShareIsAllowed() {
		$this->copyOrMove(
			$this->davNode(DavFile::class, $this->storageFor(false, '7'), FileInfo::TYPE_FILE),
			$this->davNode(DavDirectory::class, $this->storageFor(false, '7'), FileInfo::TYPE_FOLDER, 'unter')
		);
		$this->assertTrue($this->plugin->checkViewOnlyCopy($this->request));
	}

	public function testCopyOfFolderContainingViewOnlyShareIsForbidden() {
		$mount = $this->createMock(IMountPoint::class);
		$mount->method('getStorage')->willReturn($this->storageFor(false));
		$mountManager = $this->createMock(IMountManager::class);
		$mountManager->method('findIn')->with('/ben/files/quelle')->willReturn([$mount]);
		$plugin = new ViewOnlyPlugin($this->createMock(ILogger::class), $mountManager);
		$plugin->initialize($this->server);
		$this->copyOrMove(
			$this->davNode(DavDirectory::class, $this->storageFor('eigen'), FileInfo::TYPE_FOLDER, 'quelle'),
			$this->davNode(DavDirectory::class, $this->storageFor('eigen'), FileInfo::TYPE_FOLDER, '')
		);
		$this->expectException(Forbidden::class);
		$plugin->checkViewOnlyCopy($this->request);
	}

	public function testMoveOutOfViewOnlyShareIsForbidden() {
		$this->copyOrMove(
			$this->davNode(DavFile::class, $this->storageFor(false), FileInfo::TYPE_FILE, 'a.txt'),
			$this->davNode(DavDirectory::class, $this->storageFor('eigen'), FileInfo::TYPE_FOLDER, '')
		);
		$this->expectException(Forbidden::class);
		$this->plugin->checkViewOnlyMove($this->request);
	}

	/** Der Empfänger verschiebt die Freigabe selbst wie bisher (nur der Einhängepunkt wandert). */
	public function testMoveOfTheShareItselfIsAllowed() {
		$this->copyOrMove(
			$this->davNode(DavDirectory::class, $this->storageFor(false), FileInfo::TYPE_FOLDER, ''),
			$this->davNode(DavDirectory::class, $this->storageFor('eigen'), FileInfo::TYPE_FOLDER, '')
		);
		$this->assertTrue($this->plugin->checkViewOnlyMove($this->request));
	}
}
