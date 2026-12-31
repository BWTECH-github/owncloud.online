<?php
/**
 * Copyright (c) 2012 Robin Appelman <icewind@owncloud.com>
 * This file is licensed under the Affero General Public License version 3 or
 * later.
 * See the COPYING-README file.
 */

namespace Test\Files\Cache;

use OC\Files\Filesystem;
use OC\Files\Storage\DAV;
use OC\Files\Storage\Temporary;
use OCP\Files\StorageInvalidException;
use OCP\Files\StorageNotAvailableException;

/**
 * Class UpdaterTest
 *
 * @group DB
 *
 * @package Test\Files\Cache
 */
class UpdaterTest extends \Test\TestCase {
	/**
	 * @var \OC\Files\Storage\Storage
	 */
	protected $storage;

	/**
	 * @var \OC\Files\Cache\Cache
	 */
	protected $cache;

	/**
	 * @var \OC\Files\View
	 */
	protected $view;

	/**
	 * @var \OC\Files\Cache\Updater
	 */
	protected $updater;

	protected function setUp(): void {
		parent::setUp();

		self::loginAsUser();

		$this->storage = new Temporary([]);
		$this->updater = $this->storage->getUpdater();
		$this->cache = $this->storage->getCache();
	}

	protected function tearDown(): void {
		Filesystem::clearMounts();

		self::logout();
		parent::tearDown();
	}

	public function testNewFile() {
		$this->storage->file_put_contents('foo.txt', 'bar');
		$this->assertFalse($this->cache->inCache('foo.txt'));

		$this->updater->update('foo.txt');

		$this->assertTrue($this->cache->inCache('foo.txt'));
		$cached = $this->cache->get('foo.txt');
		$this->assertEquals(3, $cached['size']);
		$this->assertEquals('text/plain', $cached['mimetype']);
	}

	public function testNewFolderWithSubfolders() {
		$this->storage->file_put_contents('bar.txt', 'bar');
		$this->storage->getScanner()->scan('');
		$this->storage->mkdir('folder');
		$this->storage->mkdir('folder/sub');
		$this->storage->file_put_contents('folder/foo.txt', 'qwerty');
		$this->storage->file_put_contents('folder/sub/foo.txt', '1234567890');

		$this->updater->update('folder', null, true);

		$this->assertEquals(10, $this->cache->get('folder/sub/foo.txt')['size']);
		$this->assertEquals(10, $this->cache->get('folder/sub')['size']);
		$this->assertEquals(16, $this->cache->get('folder')['size']);
		$this->assertEquals(19, $this->cache->get('')['size']);
	}

	public function testUpdatedFile() {
		$this->storage->file_put_contents('foo.txt', 'bar');
		$this->updater->update('foo.txt');

		$cached = $this->cache->get('foo.txt');
		$this->assertEquals(3, $cached['size']);
		$this->assertEquals('text/plain', $cached['mimetype']);

		$this->storage->file_put_contents('foo.txt', 'qwerty');

		$cached = $this->cache->get('foo.txt');
		$this->assertEquals(3, $cached['size']);

		$this->updater->update('/foo.txt');

		$cached = $this->cache->get('foo.txt');
		$this->assertEquals(6, $cached['size']);
	}

	public function dataNewContent() {
		return [
			'other size' => ['qwerty'],
			'same size' => ['qux'],
			'empty' => [''],
		];
	}

	/**
	 * Mit dem alten ETag hielt jeder andere Rechner seine Fassung für aktuell und überschrieb die neue später.
	 *
	 * @dataProvider dataNewContent
	 */
	public function testNewContentWithTheSameMTimeGetsANewETag(string $content) {
		$this->storage->mkdir('folder');
		$this->updater->update('folder');
		$this->storage->file_put_contents('folder/foo.txt', 'bar');
		$this->storage->touch('folder/foo.txt', 1700000000);
		$this->updater->update('folder/foo.txt');
		$before = $this->cache->get('folder/foo.txt');
		$folderBefore = $this->cache->get('folder');

		$this->storage->file_put_contents('folder/foo.txt', $content);
		$this->storage->touch('folder/foo.txt', 1700000000);
		$this->updater->update('folder/foo.txt');

		$after = $this->cache->get('folder/foo.txt');
		$this->assertSame($before['fileid'], $after['fileid']);
		$this->assertEquals(1700000000, $after['mtime']);
		$this->assertEquals(\strlen($content), $after['size']);
		$this->assertNotEmpty($after['etag']);
		$this->assertNotSame($before['etag'], $after['etag']);
		$this->assertNotSame($folderBefore['etag'], $this->cache->get('folder')['etag']);
	}

	public function testUpdatingAFolderKeepsTheETagsOfItsFiles() {
		$this->storage->mkdir('folder');
		$this->storage->file_put_contents('folder/foo.txt', 'bar');
		$this->updater->update('folder');
		$file = $this->cache->get('folder/foo.txt')['etag'];
		$folder = $this->cache->get('folder')['etag'];

		$this->updater->update('folder');

		$this->assertSame($file, $this->cache->get('folder/foo.txt')['etag']);
		$this->assertSame($folder, $this->cache->get('folder')['etag']);
	}

	public function dataRemoteETags() {
		return [
			'new one' => ['second', 'second'],
			'unchanged' => ['first', 'first'],
			'none' => ['', 'first'],
		];
	}

	/**
	 * @dataProvider dataRemoteETags
	 */
	public function testRemoteServerDecidesAboutTheETag(string $remote, string $expected) {
		$storage = new class([]) extends Temporary {
			public $remoteETag = 'first';
			public function instanceOfStorage($class) {
				return $class === DAV::class || parent::instanceOfStorage($class);
			}
			public function getETag($path) {
				return $this->remoteETag;
			}
		};
		$updater = $storage->getUpdater();
		$storage->file_put_contents('foo.txt', 'bar');
		$storage->touch('foo.txt', 1700000000);
		$updater->update('foo.txt');
		$this->assertSame('first', $storage->getCache()->get('foo.txt')['etag']);

		$storage->remoteETag = $remote;
		$storage->file_put_contents('foo.txt', 'qwerty');
		$storage->touch('foo.txt', 1700000000);
		$updater->update('foo.txt');

		$this->assertSame($expected, $storage->getCache()->get('foo.txt')['etag']);
	}

	public function testParentSize() {
		$this->storage->getScanner()->scan('');

		$parentCached = $this->cache->get('');
		$this->assertEquals(0, $parentCached['size']);

		$this->storage->file_put_contents('foo.txt', 'bar');

		$parentCached = $this->cache->get('');
		$this->assertEquals(0, $parentCached['size']);

		$this->updater->update('foo.txt');

		$parentCached = $this->cache->get('');
		$this->assertEquals(3, $parentCached['size']);

		$this->storage->file_put_contents('foo.txt', 'qwerty');

		$parentCached = $this->cache->get('');
		$this->assertEquals(3, $parentCached['size']);

		$this->updater->update('foo.txt');

		$parentCached = $this->cache->get('');
		$this->assertEquals(6, $parentCached['size']);

		$this->storage->unlink('foo.txt');

		$parentCached = $this->cache->get('');
		$this->assertEquals(6, $parentCached['size']);

		$this->updater->remove('foo.txt');

		$parentCached = $this->cache->get('');
		$this->assertEquals(0, $parentCached['size']);
	}

	public function testMove() {
		$this->storage->file_put_contents('foo.txt', 'qwerty');
		$this->updater->update('foo.txt');

		$this->assertTrue($this->cache->inCache('foo.txt'));
		$this->assertFalse($this->cache->inCache('bar.txt'));
		$cached = $this->cache->get('foo.txt');

		$this->storage->rename('foo.txt', 'bar.txt');

		$this->assertTrue($this->cache->inCache('foo.txt'));
		$this->assertFalse($this->cache->inCache('bar.txt'));

		$this->updater->renameFromStorage($this->storage, 'foo.txt', 'bar.txt');

		$this->assertFalse($this->cache->inCache('foo.txt'));
		$this->assertTrue($this->cache->inCache('bar.txt'));

		$cachedTarget = $this->cache->get('bar.txt');
		$this->assertEquals($cached['etag'], $cachedTarget['etag']);
		$this->assertEquals($cached['mtime'], $cachedTarget['mtime']);
		$this->assertEquals($cached['size'], $cachedTarget['size']);
		$this->assertEquals($cached['fileid'], $cachedTarget['fileid']);
	}

	public function testMoveNonExistingOverwrite() {
		$this->storage->file_put_contents('bar.txt', 'qwerty');
		$this->updater->update('bar.txt');

		$cached = $this->cache->get('bar.txt');

		$this->updater->renameFromStorage($this->storage, 'foo.txt', 'bar.txt');

		$this->assertFalse($this->cache->inCache('foo.txt'));
		$this->assertTrue($this->cache->inCache('bar.txt'));

		$cachedTarget = $this->cache->get('bar.txt');
		$this->assertEquals($cached['etag'], $cachedTarget['etag']);
		$this->assertEquals($cached['mtime'], $cachedTarget['mtime']);
		$this->assertEquals($cached['size'], $cachedTarget['size']);
		$this->assertEquals($cached['fileid'], $cachedTarget['fileid']);
	}

	public function testUpdateStorageMTime() {
		$this->storage->mkdir('sub');
		$this->storage->mkdir('sub2');
		$this->storage->file_put_contents('sub/foo.txt', 'qwerty');

		$this->updater->update('sub');
		$this->updater->update('sub/foo.txt');
		$this->updater->update('sub2');

		$cachedSourceParent = $this->cache->get('sub');
		$cachedSource = $this->cache->get('sub/foo.txt');

		$this->storage->rename('sub/foo.txt', 'sub2/bar.txt');

		// simulate storage having a different mtime
		$testmtime = 1433323578;

		// source storage mtime change
		$this->storage->touch('sub', $testmtime);

		// target storage mtime change
		$this->storage->touch('sub2', $testmtime);
		// some storages (like Dropbox) change storage mtime on rename
		$this->storage->touch('sub2/bar.txt', $testmtime);

		$this->updater->renameFromStorage($this->storage, 'sub/foo.txt', 'sub2/bar.txt');

		$cachedTargetParent = $this->cache->get('sub2');
		$cachedTarget = $this->cache->get('sub2/bar.txt');

		$this->assertEquals($cachedSource['mtime'], $cachedTarget['mtime'], 'file mtime preserved');

		$this->assertNotEquals($cachedTarget['storage_mtime'], $cachedTarget['mtime'], 'mtime is not storage_mtime for moved file');

		$this->assertEquals($testmtime, $cachedTarget['storage_mtime'], 'target file storage_mtime propagated');
		$this->assertNotEquals($testmtime, $cachedTarget['mtime'], 'target file mtime changed, not from storage');

		$this->assertEquals($testmtime, $cachedTargetParent['storage_mtime'], 'target parent storage_mtime propagated');
		$this->assertNotEquals($testmtime, $cachedTargetParent['mtime'], 'target folder mtime changed, not from storage');
	}

	/**
	 * Mit „.“ fragte eine Freigabe den Speicher nach „<Ordner>/.“, das beantwortet S3 mit einem Fehler.
	 */
	public function testStorageIsAskedForTheRootFolderByItsPath() {
		$storage = new class([]) extends Temporary {
			public $paths = [];
			public function filemtime($path) {
				$this->paths[] = $path;
				return 1700000000;
			}
		};
		$storage->getScanner()->scan('');
		$storage->file_put_contents('foo.txt', 'bar');
		$storage->paths = [];

		$storage->getUpdater()->update('foo.txt');

		$this->assertSame(['foo.txt', ''], $storage->paths);
		$this->assertSame(1700000000, $storage->getCache()->get('')['storage_mtime']);
	}

	public function outageProvider(): array {
		return [
			'does not respond' => [new StorageNotAvailableException('connection lost')],
			'refuses the login' => [new StorageInvalidException('401 Unauthorized')],
		];
	}

	/**
	 * Die Datei ist gelöscht, gleich danach fällt der Speicher aus. Ohne neue ETags der Ordner darüber
	 * erführe kein anderer Rechner davon.
	 *
	 * @dataProvider outageProvider
	 */
	public function testChangeRightBeforeAnOutageIsStillPropagated(\Exception $outage) {
		$storage = new class([]) extends Temporary {
			public $outage;
			public function filemtime($path) {
				if ($this->outage !== null) {
					throw $this->outage;
				}
				return parent::filemtime($path);
			}
		};
		$storage->mkdir('folder');
		$storage->file_put_contents('folder/foo.txt', 'bar');
		$storage->getScanner()->scan('');
		$cache = $storage->getCache();
		$etag = $cache->get('')->getEtag();

		$storage->unlink('folder/foo.txt');
		$storage->outage = $outage;
		$storage->getUpdater()->remove('folder/foo.txt');

		$this->assertFalse($cache->inCache('folder/foo.txt'));
		$this->assertSame(0, $cache->get('folder')->getSize());
		$this->assertNotSame($etag, $cache->get('')->getEtag());
	}

	public function testNewFileDisabled() {
		$this->storage->file_put_contents('foo.txt', 'bar');
		$this->assertFalse($this->cache->inCache('foo.txt'));

		$this->updater->disable();
		$this->updater->update('/foo.txt');

		$this->assertFalse($this->cache->inCache('foo.txt'));
	}

	public function testMoveCrossStorage() {
		$storage2 = new Temporary([]);
		$cache2 = $storage2->getCache();
		Filesystem::mount($storage2, [], '/bar');
		$this->storage->file_put_contents('foo.txt', 'qwerty');

		$this->updater->update('foo.txt');

		$this->assertTrue($this->cache->inCache('foo.txt'));
		$this->assertFalse($cache2->inCache('bar.txt'));
		$cached = $this->cache->get('foo.txt');

		// "rename"
		$storage2->file_put_contents('bar.txt', 'qwerty');
		$this->storage->unlink('foo.txt');

		$this->assertTrue($this->cache->inCache('foo.txt'));
		$this->assertFalse($cache2->inCache('bar.txt'));

		$storage2->getUpdater()->renameFromStorage($this->storage, 'foo.txt', 'bar.txt');

		$this->assertFalse($this->cache->inCache('foo.txt'));
		$this->assertTrue($cache2->inCache('bar.txt'));

		$cachedTarget = $cache2->get('bar.txt');
		$this->assertEquals($cached['mtime'], $cachedTarget['mtime']);
		$this->assertEquals($cached['size'], $cachedTarget['size']);
		$this->assertEquals($cached['etag'], $cachedTarget['etag']);
		$this->assertEquals($cached['fileid'], $cachedTarget['fileid']);
	}

	public function testMoveFolderCrossStorage() {
		$storage2 = new Temporary([]);
		$cache2 = $storage2->getCache();
		Filesystem::mount($storage2, [], '/bar');
		$this->storage->mkdir('foo');
		$this->storage->mkdir('foo/bar');
		$this->storage->file_put_contents('foo/foo.txt', 'qwerty');
		$this->storage->file_put_contents('foo/bar.txt', 'foo');
		$this->storage->file_put_contents('foo/bar/bar.txt', 'qwertyuiop');

		$this->storage->getScanner()->scan('');

		$this->assertTrue($this->cache->inCache('foo'));
		$this->assertTrue($this->cache->inCache('foo/foo.txt'));
		$this->assertTrue($this->cache->inCache('foo/bar.txt'));
		$this->assertTrue($this->cache->inCache('foo/bar'));
		$this->assertTrue($this->cache->inCache('foo/bar/bar.txt'));
		$cached = [];
		$cached[] = $this->cache->get('foo');
		$cached[] = $this->cache->get('foo/foo.txt');
		$cached[] = $this->cache->get('foo/bar.txt');
		$cached[] = $this->cache->get('foo/bar');
		$cached[] = $this->cache->get('foo/bar/bar.txt');

		// add extension to trigger the possible mimetype change
		$storage2->moveFromStorage($this->storage, 'foo', 'foo.b');
		$storage2->getUpdater()->renameFromStorage($this->storage, 'foo', 'foo.b');

		$this->assertFalse($this->cache->inCache('foo'));
		$this->assertFalse($this->cache->inCache('foo/foo.txt'));
		$this->assertFalse($this->cache->inCache('foo/bar.txt'));
		$this->assertFalse($this->cache->inCache('foo/bar'));
		$this->assertFalse($this->cache->inCache('foo/bar/bar.txt'));
		$this->assertTrue($cache2->inCache('foo.b'));
		$this->assertTrue($cache2->inCache('foo.b/foo.txt'));
		$this->assertTrue($cache2->inCache('foo.b/bar.txt'));
		$this->assertTrue($cache2->inCache('foo.b/bar'));
		$this->assertTrue($cache2->inCache('foo.b/bar/bar.txt'));

		$cachedTarget = [];
		$cachedTarget[] = $cache2->get('foo.b');
		$cachedTarget[] = $cache2->get('foo.b/foo.txt');
		$cachedTarget[] = $cache2->get('foo.b/bar.txt');
		$cachedTarget[] = $cache2->get('foo.b/bar');
		$cachedTarget[] = $cache2->get('foo.b/bar/bar.txt');

		foreach ($cached as $i => $old) {
			$new = $cachedTarget[$i];
			$this->assertEquals($old['mtime'], $new['mtime']);
			$this->assertEquals($old['size'], $new['size']);
			$this->assertEquals($old['etag'], $new['etag']);
			$this->assertEquals($old['fileid'], $new['fileid']);
			$this->assertEquals($old['mimetype'], $new['mimetype']);
		}
	}
}
