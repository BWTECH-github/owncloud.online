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
 * Was der Server daneben selbst verwaltet, darf nicht daran scheitern: die
 * Chunks in cache/ entfernen, die frühere Fassung in files_versions/ ablegen
 * und die Schlüssel in files_encryption/ schreiben.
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
	 * Ein Link auf eine einzelne Datei darf sie ändern, aber nichts anlegen. Ohne
	 * den Ordner für die frühere Fassung wäre der bisherige Inhalt verloren.
	 */
	public function testEarlierVersionOfASharedFileCanBeKept() {
		$this->sourceStorage->mkdir('files');
		$this->sourceStorage->mkdir('files/Reports');
		$this->sourceStorage->file_put_contents('files/Reports/plan.txt', 'first');
		$storage = $this->getMaskedStorage(
			Constants::PERMISSION_READ | Constants::PERMISSION_UPDATE | Constants::PERMISSION_SHARE
		);

		$this->assertTrue($storage->mkdir('files_versions'));
		$this->assertTrue($storage->mkdir('files_versions/Reports'));
		$this->assertTrue($storage->isCreatable('files_versions/Reports'));
		$this->assertTrue($storage->copy('files/Reports/plan.txt', 'files_versions/Reports/plan.txt.v1700000000'));
		$this->assertSame('first', $this->sourceStorage->file_get_contents('files_versions/Reports/plan.txt.v1700000000'));

		// neben der geteilten Datei bleibt es dabei: nichts Neues
		$this->assertFalse($storage->mkdir('files/Reports/new'));
		$this->assertFalse($storage->copy('files/Reports/plan.txt', 'files/Reports/copy.txt'));
	}

	/**
	 * Vorhandene Fassungen ändert der Server über einen Link nicht.
	 */
	public function testEarlierVersionsStayUnchanged() {
		$this->sourceStorage->mkdir('files_versions');
		$this->sourceStorage->file_put_contents('files_versions/plan.txt.v1700000000', 'first');
		$storage = $this->getMaskedStorage(Constants::PERMISSION_CREATE | Constants::PERMISSION_SHARE);

		$this->assertFalse($storage->file_put_contents('files_versions/plan.txt.v1700000000', 'other'));
		$this->assertFalse($storage->rename('files_versions/plan.txt.v1700000000', 'files_versions/moved'));
		$this->assertFalse($storage->unlink('files_versions/plan.txt.v1700000000'));
		$this->assertSame('first', $this->sourceStorage->file_get_contents('files_versions/plan.txt.v1700000000'));
	}

	public function keyFolderProvider() {
		$places = [
			'home of the owner' => ['/alice/', 'files_encryption'],
			'system-wide storage' => ['/', 'files_encryption'],
			'separate place for the keys' => ['/', 'keys/alice/files_encryption'],
		];
		$masks = [
			'upload only' => Constants::PERMISSION_CREATE | Constants::PERMISSION_SHARE,
			'edit a single file' => Constants::PERMISSION_READ | Constants::PERMISSION_UPDATE | Constants::PERMISSION_SHARE,
		];
		$cases = [];
		foreach ($places as $place => $arguments) {
			foreach ($masks as $link => $mask) {
				$cases["$place, $link"] = [...$arguments, $mask];
			}
		}
		return $cases;
	}

	/**
	 * Lässt sich der Schlüssel nicht ablegen, kann niemand die Datei je wieder öffnen.
	 *
	 * @dataProvider keyFolderProvider
	 */
	public function testKeysCanBeStoredAndRemoved($mountPoint, $folder, $mask) {
		$path = '';
		foreach (\explode('/', $folder) as $part) {
			$path = \ltrim("$path/$part", '/');
			$this->sourceStorage->mkdir($path);
		}
		$storage = $this->getMaskedStorage($mask, $mountPoint);

		$this->assertTrue($storage->mkdir("$folder/keys"));
		$this->assertNotFalse($storage->file_put_contents("$folder/keys/fileKey", 'old'));
		$this->assertNotFalse($storage->file_put_contents("$folder/keys/fileKey", 'new'));
		$this->assertTrue($storage->rename("$folder/keys/fileKey", "$folder/keys/moved"));
		$this->assertTrue($storage->copy("$folder/keys/moved", "$folder/keys/copied"));
		$this->assertSame('new', $this->sourceStorage->file_get_contents("$folder/keys/copied"));
		$this->assertTrue($storage->unlink("$folder/keys/moved"));
		$this->assertTrue($storage->rmdir("$folder/keys"));
		$this->assertFalse($this->sourceStorage->file_exists("$folder/keys"));
	}

	public function serverFolderNamesProvider() {
		return [['cache'], ['files_encryption'], ['files_versions']];
	}

	/**
	 * Ein Ordner unter den Dateien des Besitzers gehört ihm, auch wenn er so
	 * heißt wie einer, den der Server verwaltet.
	 *
	 * @dataProvider serverFolderNamesProvider
	 */
	public function testFolderOfTheOwnerWithTheSameNameStaysProtected($name) {
		foreach (['/alice/' => "files/$name", '/alice/files/external/' => $name] as $mountPoint => $folder) {
			$this->sourceStorage->mkdir('files');
			$this->sourceStorage->mkdir($folder);
			$this->sourceStorage->file_put_contents("$folder/photo.jpg", 'content');
			$storage = $this->getMaskedStorage(Constants::PERMISSION_READ | Constants::PERMISSION_SHARE, $mountPoint);

			$this->assertFalse($storage->isCreatable($folder));
			$this->assertFalse($storage->mkdir("$folder/new"));
			$this->assertFalse($storage->touch("$folder/new"));
			$this->assertFalse($storage->file_put_contents("$folder/new", 'data'));
			$this->assertFalse($storage->file_put_contents("$folder/photo.jpg", 'data'));
			$this->assertFalse($storage->copy("$folder/photo.jpg", "$folder/new"));
			$this->assertFalse($storage->rename("$folder/photo.jpg", "$folder/new"));
			$this->assertFalse($storage->unlink("$folder/photo.jpg"));
			$this->assertFalse($storage->rmdir($folder));
			$this->assertFalse($this->sourceStorage->file_exists("$folder/new"));
			$this->assertSame('content', $this->sourceStorage->file_get_contents("$folder/photo.jpg"));
		}
	}

	/**
	 * Aus einem Ordner des Servers darf nichts zu den Dateien des Besitzers
	 * gelangen, was der Link dort nicht anlegen dürfte.
	 */
	public function testMovingOutOfAServerFolderFollowsTheMask() {
		$this->sourceStorage->mkdir('files');
		$this->sourceStorage->mkdir('files_encryption');
		$this->sourceStorage->file_put_contents('files_encryption/key', 'secret');
		$storage = $this->getMaskedStorage(Constants::PERMISSION_READ | Constants::PERMISSION_SHARE);

		$this->assertFalse($storage->rename('files_encryption/key', 'files/key'));
		$this->assertFalse($storage->copy('files_encryption/key', 'files/key'));
		$this->assertFalse($storage->rename('files_encryption/key', 'files_encryption/../files/key'));
		$this->assertFalse($this->sourceStorage->file_exists('files/key'));
		$this->assertTrue($this->sourceStorage->file_exists('files_encryption/key'));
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
