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
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-12-26.
 * Changes:
 *   - size of all entries, from the file cache and counted in the folder
 */

namespace Test\Cache;

use Test\Traits\UserTrait;

/**
 * Class FileCacheTest
 *
 * @group DB
 *
 * @package Test\Cache
 */
class FileCacheTest extends TestCache {
	use UserTrait;

	/**
	 * @var string
	 * */
	private $user;
	/**
	 * @var string
	 * */
	private $datadir;
	/**
	 * @var \OC\Files\Storage\Storage
	 * */
	private $storage;
	/**
	 * @var \OC\Files\View
	 * */
	private $rootView;

	protected function setUp(): void {
		parent::setUp();

		//clear all proxies and hooks so we can do clean testing
		\OC_Hook::clear('OC_Filesystem');

		//set up temporary storage
		$this->storage = \OC\Files\Filesystem::getStorage('/');
		\OC\Files\Filesystem::clearMounts();
		$storage = new \OC\Files\Storage\Temporary([]);
		\OC\Files\Filesystem::mount($storage, [], '/');
		$datadir = \str_replace('local::', '', $storage->getId());
		$config = \OC::$server->getConfig();
		$this->datadir = $config->getSystemValue('cachedirectory', \OC::$SERVERROOT.'/data/cache');
		$config->setSystemValue('cachedirectory', $datadir);

		//login
		$this->createUser('test', 'test');

		$this->user = \OC_User::getUser();
		\OC_User::setUserId('test');

		//set up the users dir
		$this->rootView = new \OC\Files\View('');
		$this->rootView->mkdir('/test');

		$this->instance=new \OC\Cache\File();

		// forces creation of cache folder for subsequent tests
		$this->instance->set('hack', 'hack');
	}

	protected function tearDown(): void {
		if ($this->instance->get('hack') !== null) {
			$this->instance->remove('hack');
		}

		parent::tearDown();

		\OC_User::setUserId($this->user);
		\OC::$server->getConfig()->setSystemValue('cachedirectory', $this->datadir);

		// Restore the original mount point
		\OC\Files\Filesystem::clearMounts();
		\OC\Files\Filesystem::mount($this->storage, [], '/');
	}

	private function setupMockStorage() {
		$mockStorage = $this->getMockBuilder('\OC\Files\Storage\Local')
			->setMethods(['filemtime', 'unlink'])
			->setConstructorArgs([['datadir' => \OC::$server->getTempManager()->getTemporaryFolder()]])
			->getMock();

		\OC\Files\Filesystem::mount($mockStorage, [], '/test/cache');

		return $mockStorage;
	}

	public function testGarbageCollectOldKeys() {
		$mockStorage = $this->setupMockStorage();

		$mockStorage->expects($this->atLeastOnce())
			->method('filemtime')
			->will($this->returnValue(100));
		$mockStorage->expects($this->once())
			->method('unlink')
			->with('key1')
			->will($this->returnValue(true));

		$this->instance->set('key1', 'value1');
		$this->instance->gc();
	}

	public function testGarbageCollectLeaveRecentKeys() {
		$mockStorage = $this->setupMockStorage();

		$mockStorage->expects($this->atLeastOnce())
			->method('filemtime')
			->will($this->returnValue(\time() + 3600));
		$mockStorage->expects($this->never())
			->method('unlink')
			->with('key1');
		$this->instance->set('key1', 'value1');
		$this->instance->gc();
	}

	public function lockExceptionProvider() {
		return [
			[new \OCP\Lock\LockedException('key1')],
			[new \OCP\Files\LockNotAcquiredException('key1', 1)],
		];
	}

	/**
	 * @dataProvider lockExceptionProvider
	 */
	public function testGarbageCollectIgnoreLockedKeys($testException) {
		$mockStorage = $this->setupMockStorage();

		$mockStorage->expects($this->atLeastOnce())
			->method('filemtime')
			->will($this->returnValue(100));
		$mockStorage->expects($this->atLeastOnce())
			->method('unlink')
			->will($this->onConsecutiveCalls(
				$this->throwException($testException),
				$this->returnValue(true)
			));

		$this->instance->set('key1', 'value1');
		$this->instance->set('key2', 'value2');

		$this->instance->gc();
	}

	public function testTotalSizeAddsUpAllEntries() {
		$this->instance->set('key1', 'value1');
		$this->instance->set('key2', \str_repeat('x', 1000));

		// "hack" aus setUp() liegt auch im Ordner
		$this->assertEquals(1010, $this->instance->getTotalSize());
		$this->assertEquals(1010, $this->instance->getTotalSize(true));

		$this->instance->remove('key2');
		$this->assertEquals(10, $this->instance->getTotalSize());
		$this->assertEquals(10, $this->instance->getTotalSize(true));
	}

	/**
	 * Der Datei-Cache kennt nur, was über ihn geschrieben und gelöscht wurde.
	 * Gezählt wird dagegen, was im Ordner liegt: auch Teil-Dateien laufender
	 * Schreibvorgänge, und nichts, was am Server vorbei entfernt wurde.
	 */
	public function testTotalSizeRecountLooksAtTheFolderItself() {
		$this->instance->set('key1', 'value1');
		$this->instance->set('key2', \str_repeat('x', 1000));
		list($storage, $folder) = $this->rootView->resolvePath('/test/cache');

		$storage->file_put_contents($folder . '/key3.AbCdEfGhIjKlMnOp.part', \str_repeat('y', 300));
		$storage->unlink($folder . '/key2');

		$this->assertEquals(1010, $this->instance->getTotalSize());
		$this->assertEquals(310, $this->instance->getTotalSize(true));
	}

	/**
	 * Führt der Datei-Cache für den Ordner keine Summe, wird gezählt.
	 */
	public function testTotalSizeWithoutSizeInTheFileCache() {
		$this->instance->set('key1', 'value1');
		list($storage, $folder) = $this->rootView->resolvePath('/test/cache');
		$cache = $storage->getCache();
		$cache->update($cache->getId($folder), ['size' => -1]);

		$this->assertEquals(10, $this->instance->getTotalSize());
	}

	/**
	 * Was gc() entfernt, zählt danach nicht mehr - weder im Ordner noch im
	 * Datei-Cache. Die Zeit wird gesetzt statt abgewartet.
	 */
	public function testGarbageCollectFreesTheSpaceOfExpiredEntries() {
		$this->instance->set('key1', 'value1');
		$this->instance->set('key2', \str_repeat('x', 1000));
		list($storage, $folder) = $this->rootView->resolvePath('/test/cache');
		$storage->touch($folder . '/key2', 1000000000);

		$this->instance->gc();

		$this->assertFalse($this->instance->hasKey('key2'));
		$this->assertTrue($this->instance->hasKey('key1'));
		$this->assertEquals(10, $this->instance->getTotalSize());
		$this->assertEquals(10, $this->instance->getTotalSize(true));
	}
}
