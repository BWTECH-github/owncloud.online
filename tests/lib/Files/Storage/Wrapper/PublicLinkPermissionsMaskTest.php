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

namespace Test\Files\Storage\Wrapper;

use OC\Files\Storage\Temporary;
use OC\Files\Storage\Wrapper\PublicLinkPermissionsMask;
use OCP\Constants;

/**
 * Die Rechte eines öffentlichen Links gelten für die Dateien des Besitzers.
 * Die Chunks, die der Server im Ordner cache/ zwischenlagert, muss er auch
 * dann wieder entfernen können, wenn der Link nichts löschen darf.
 */
class PublicLinkPermissionsMaskTest extends \Test\Files\Storage\Storage {
	private const CHUNK = 'file.txt-chunking-42-2-0';

	/**
	 * @var Temporary
	 */
	private $sourceStorage;

	public function setUp(): void {
		parent::setUp();
		$this->sourceStorage = new Temporary([]);
		$this->instance = $this->getMaskedStorage(Constants::PERMISSION_ALL);
	}

	public function tearDown(): void {
		$this->sourceStorage->cleanUp();
		parent::tearDown();
	}

	private function getMaskedStorage($mask, $mountPoint = '/alice/', $cacheDir = '/alice/cache/') {
		return new PublicLinkPermissionsMask([
			'storage' => $this->sourceStorage,
			'mask' => $mask,
			'mountPoint' => $mountPoint,
			'cacheDir' => $cacheDir,
		]);
	}

	public function linkPermissionsProvider() {
		return [
			'upload only' => [Constants::PERMISSION_CREATE | Constants::PERMISSION_SHARE],
			'view and upload' => [Constants::PERMISSION_READ | Constants::PERMISSION_CREATE | Constants::PERMISSION_SHARE],
			'view only' => [Constants::PERMISSION_READ | Constants::PERMISSION_SHARE],
		];
	}

	/**
	 * @dataProvider linkPermissionsProvider
	 */
	public function testChunksInTheCacheOfTheOwnerCanBeRemoved($mask) {
		$this->sourceStorage->mkdir('cache');
		$this->sourceStorage->file_put_contents('cache/' . self::CHUNK, 'chunk');
		$this->sourceStorage->file_put_contents('cache/file.txt-chunking-42-size', '5');
		$storage = $this->getMaskedStorage($mask);

		$this->assertTrue($storage->isDeletable('cache/' . self::CHUNK));
		$this->assertTrue($storage->unlink('cache/' . self::CHUNK));
		$this->assertTrue($storage->unlink('cache/file.txt-chunking-42-size'));
		$this->assertFalse($this->sourceStorage->file_exists('cache/' . self::CHUNK));
		$this->assertFalse($this->sourceStorage->file_exists('cache/file.txt-chunking-42-size'));
	}

	public function ownerFilesProvider() {
		return [
			['files', 'files/' . self::CHUNK],
			['files/cache', 'files/cache/' . self::CHUNK],
			['cachefiles', 'cachefiles/' . self::CHUNK],
			['files_versions', 'files_versions/' . self::CHUNK],
			['uploads', 'uploads/' . self::CHUNK],
		];
	}

	/**
	 * @dataProvider ownerFilesProvider
	 */
	public function testFilesOfTheOwnerStayProtected($folder, $file) {
		$this->sourceStorage->mkdir('files');
		$this->sourceStorage->mkdir($folder);
		$this->sourceStorage->file_put_contents($file, 'content');
		$storage = $this->getMaskedStorage(Constants::PERMISSION_CREATE | Constants::PERMISSION_SHARE);

		$this->assertFalse($storage->isDeletable($file));
		$this->assertFalse($storage->unlink($file));
		$this->assertTrue($this->sourceStorage->file_exists($file));
	}

	public function testTheCacheFolderItselfStaysProtected() {
		$this->sourceStorage->mkdir('cache');
		$storage = $this->getMaskedStorage(Constants::PERMISSION_CREATE | Constants::PERMISSION_SHARE);

		$this->assertFalse($storage->isDeletable('cache'));
		$this->assertFalse($storage->unlink('cache'));
		$this->assertFalse($storage->rmdir('cache'));
		$this->assertTrue($this->sourceStorage->is_dir('cache'));
	}

	/**
	 * Nur das Entfernen ist ausgenommen: Anlegen und Ändern folgen weiter den
	 * Rechten des Links.
	 */
	public function testWritingToTheCacheFollowsTheMask() {
		$this->sourceStorage->mkdir('cache');
		$this->sourceStorage->file_put_contents('cache/' . self::CHUNK, 'chunk');
		$storage = $this->getMaskedStorage(Constants::PERMISSION_READ | Constants::PERMISSION_SHARE);

		$this->assertFalse($storage->touch('cache/new'));
		$this->assertFalse($storage->file_put_contents('cache/new', 'data'));
		$this->assertFalse($storage->file_put_contents('cache/' . self::CHUNK, 'other'));
		$this->assertFalse($storage->mkdir('cache/folder'));
		$this->assertFalse($this->sourceStorage->file_exists('cache/new'));
		$this->assertEquals('chunk', $this->sourceStorage->file_get_contents('cache/' . self::CHUNK));
	}

	/**
	 * Mit cache_path liegt der Ordner auf einem eigenen Speicher unter
	 * /<Besitzer>/cache/, die Chunks stehen dort ohne Präfix.
	 */
	public function testCacheOnItsOwnStorage() {
		$this->sourceStorage->file_put_contents(self::CHUNK, 'chunk');
		$storage = $this->getMaskedStorage(Constants::PERMISSION_CREATE | Constants::PERMISSION_SHARE, '/alice/cache/');

		$this->assertTrue($storage->isDeletable(self::CHUNK));
		$this->assertTrue($storage->unlink(self::CHUNK));
		$this->assertFalse($this->sourceStorage->file_exists(self::CHUNK));
	}

	public function otherStoragesProvider() {
		return [
			'external storage of the owner' => ['/alice/files/external/'],
			'folder named cache in the files of the owner' => ['/alice/files/cache/'],
			'home of another user' => ['/bob/'],
			'cache of another user' => ['/bob/cache/'],
		];
	}

	/**
	 * @dataProvider otherStoragesProvider
	 */
	public function testOtherStoragesStayProtected($mountPoint) {
		$this->sourceStorage->mkdir('cache');
		$this->sourceStorage->file_put_contents('cache/' . self::CHUNK, 'chunk');
		$this->sourceStorage->file_put_contents(self::CHUNK, 'chunk');
		$storage = $this->getMaskedStorage(Constants::PERMISSION_CREATE | Constants::PERMISSION_SHARE, $mountPoint);

		$this->assertFalse($storage->isDeletable('cache/' . self::CHUNK));
		$this->assertFalse($storage->unlink('cache/' . self::CHUNK));
		$this->assertFalse($storage->unlink(self::CHUNK));
		$this->assertTrue($this->sourceStorage->file_exists('cache/' . self::CHUNK));
		$this->assertTrue($this->sourceStorage->file_exists(self::CHUNK));
	}

	public function testWithoutCacheFolderNothingIsExempt() {
		$this->sourceStorage->mkdir('cache');
		$this->sourceStorage->file_put_contents('cache/' . self::CHUNK, 'chunk');
		$storage = new PublicLinkPermissionsMask([
			'storage' => $this->sourceStorage,
			'mask' => Constants::PERMISSION_CREATE | Constants::PERMISSION_SHARE,
		]);

		$this->assertFalse($storage->unlink('cache/' . self::CHUNK));
		$this->assertTrue($this->sourceStorage->file_exists('cache/' . self::CHUNK));
	}

	/**
	 * Ein Pfad, der aus dem Ordner wieder hinausführt, gehört nicht dazu.
	 */
	public function testPathsLeavingTheCacheStayProtected() {
		$this->sourceStorage->mkdir('cache');
		$this->sourceStorage->mkdir('files');
		$this->sourceStorage->file_put_contents('files/photo.jpg', 'content');
		$storage = $this->getMaskedStorage(Constants::PERMISSION_CREATE | Constants::PERMISSION_SHARE);

		$this->assertFalse($storage->isDeletable('cache/../files/photo.jpg'));
		$this->assertFalse($storage->unlink('cache/../files/photo.jpg'));
		$this->assertTrue($this->sourceStorage->file_exists('files/photo.jpg'));
	}

	/**
	 * Darf der Link löschen, ändert sich für die Dateien des Besitzers nichts.
	 */
	public function testDeletePermissionOfTheLinkStillApplies() {
		$this->sourceStorage->mkdir('files');
		$this->sourceStorage->file_put_contents('files/photo.jpg', 'content');
		$storage = $this->getMaskedStorage(Constants::PERMISSION_ALL);

		$this->assertTrue($storage->isDeletable('files/photo.jpg'));
		$this->assertTrue($storage->unlink('files/photo.jpg'));
		$this->assertFalse($this->sourceStorage->file_exists('files/photo.jpg'));
	}
}
