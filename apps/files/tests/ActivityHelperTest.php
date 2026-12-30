<?php
/**
 * @author Vincent Petry <pvince81@owncloud.com>
 *
 * @copyright Copyright (c) 2018, ownCloud GmbH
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

use OC\Files\Filesystem;
use OC\Files\Storage\Temporary;
use OCA\Files\ActivityHelper;
use OCP\Files\StorageNotAvailableException;
use OCP\ITagManager;
use OCP\ITags;
use Test\Traits\UserTrait;

/**
 * Class ActivityHelperTest
 *
 * @group DB
 */
class ActivityHelperTest extends \Test\TestCase {
	use UserTrait;

	/**
	 * @var ITagManager
	 */
	private $tagManager;

	/**
	 * @var ITags
	 */
	private $tags;

	/**
	 * @var ActivityHelper
	 */
	private $helper;

	/**
	 * @var string
	 */
	private $user;

	protected function setUp(): void {
		parent::setUp();

		$this->tags = $this->createMock(ITags::class);

		$this->user = self::getUniqueID('files_activityhelpertest_user_');

		// because \OC::$server->getUserFolder()
		$this->createUser($this->user);
		self::loginAsUser($this->user);

		$this->tagManager = $this->createMock(ITagManager::class);
		$this->tagManager->expects($this->once())
			->method('load')
			->with('files', [], false, $this->user)
			->willReturn($this->tags);

		$this->helper = new ActivityHelper($this->tagManager);
	}

	/**
	 */
	public function testGetFavoriteFilePathsNoFavorites() {
		$this->expectException(\RuntimeException::class);
		$this->expectExceptionMessage('No favorites');

		$this->tags->method('getFavorites')->willReturn([]);
		$this->helper->getFavoriteFilePaths($this->user);
	}

	/**
	 */
	public function testGetFavoriteFilePathsTooManyFavorites() {
		$this->expectException(\RuntimeException::class);
		$this->expectExceptionMessage('Too many favorites');

		$tooManyFavorites = [];
		for ($i = 0; $i < ActivityHelper::FAVORITE_LIMIT + 1; $i++) {
			$tooManyFavorites[] = [];
		}

		$this->tags->method('getFavorites')->willReturn($tooManyFavorites);

		$this->helper->getFavoriteFilePaths($this->user);
	}

	public function testGetFavoriteFilePaths() {
		$userFolder = \OC::$server->getUserFolder();
		$fav1 = $userFolder->newFolder('fav1');
		$fav2 = $userFolder->newFile('fav2.txt');
		$userFolder->newFolder('nonfav1');
		$userFolder->newFolder('nonfav2');

		$favorites = [
			$fav1->getId(),
			$fav2->getId(),
			$fav2->getId() + 999, // nonexistent
		];

		$this->tags->method('getFavorites')->willReturn($favorites);

		$result = $this->helper->getFavoriteFilePaths($this->user);

		$this->assertEquals(['/fav1', '/fav2.txt'], $result['items']);
		$this->assertEquals(['/fav1'], $result['folders']);
	}

	/**
	 */
	public function testGetFavoriteFilePathsMissingFolder() {
		$this->expectException(\RuntimeException::class);
		$this->expectExceptionMessage('No favorites');

		$userFolder = \OC::$server->getUserFolder();
		$aFolder = $userFolder->newFolder('x');

		$favorites = [
			// nonexistent
			$aFolder->getId() + 999,
		];

		$this->tags->method('getFavorites')->willReturn($favorites);

		$result = $this->helper->getFavoriteFilePaths($this->user);
	}

	/**
	 * Der Speicher eines Favoriten antwortet nicht mehr: Die übrigen gibt es
	 * trotzdem.
	 */
	public function testGetFavoriteFilePathsWithoutTheUnavailableOnes() {
		$external = new class([]) extends Temporary {
			/** @var bool */
			public $down = false;

			public function file_exists($path) {
				if ($this->down) {
					throw new StorageNotAvailableException();
				}
				return parent::file_exists($path);
			}
		};
		$external->mkdir('folder');
		$external->getScanner()->scan('');
		Filesystem::mount($external, [], "/{$this->user}/files/external");
		$userFolder = \OC::$server->getUserFolder();
		$local = $userFolder->newFile('local.txt');
		$this->tags->method('getFavorites')->willReturn([
			$userFolder->get('external/folder')->getId(),
			$local->getId(),
		]);
		$external->down = true;

		$result = $this->helper->getFavoriteFilePaths($this->user);

		$this->assertSame(['/local.txt'], $result['items']);
	}
}
