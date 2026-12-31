<?php
/**
 * @author Björn Schießle <bjoern@schiessle.org>
 * @author Joas Schilling <coding@schilljs.com>
 * @author Morris Jobke <hey@morrisjobke.de>
 * @author Robin Appelman <icewind@owncloud.com>
 * @author Roeland Jago Douma <rullzer@owncloud.com>
 * @author Stefan Weil <sw@weilnetz.de>
 * @author Thomas Müller <thomas.mueller@tmit.eu>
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

namespace OCA\Files_Trashbin\Tests;

use OC\Files\ObjectStore\ObjectStoreStorage;
use OC\Files\Filesystem;
use OC\Files\Storage\Temporary;
use OC\Files\Storage\Wrapper\Encryption;
use OC\Files\Storage\Wrapper\Quota;
use OC\Files\Storage\Wrapper\Wrapper;
use OC\Files\View;
use OCA\DAV\Connector\Sabre\Exception\Forbidden;
use OCP\Files\Storage;
use OCP\Files\StorageNotAvailableException;
use OCP\Lock\ILockingProvider;
use OCP\Lock\LockedException;
use Test\Files\Storage\RemoteStorage;
use Test\TestCase;
use Test\Traits\UserTrait;

/**
 * Class Storage
 *
 * @group DB
 *
 * @package OCA\Files_Trashbin\Tests
 */
class StorageTest extends TestCase {
	use UserTrait;

	/**
	 * @var string
	 */
	private $user;

	/**
	 * @var View
	 */
	private $rootView;

	/**
	 * @var View
	 */
	private $userView;

	protected function setUp(): void {
		parent::setUp();

		\OC_Hook::clear();
		\OCA\Files_Trashbin\Trashbin::registerHooks();

		// the encryption wrapper does some twisted stuff with moveFromStorage...
		// we need to register it here so that the tested behavior is closer to reality
		\OC::$server->getEncryptionManager()->setupStorage();

		$this->user = self::getUniqueID('user');
		$this->createUser($this->user, $this->user);

		// this will setup the FS
		self::loginAsUser($this->user);

		\OCA\Files_Trashbin\Storage::setupStorage();

		$this->rootView = new View('/');
		$this->userView = new View('/' . $this->user . '/files/');
		$this->userView->file_put_contents('test.txt', 'foo');

		$this->userView->mkdir('folder');
		$this->userView->file_put_contents('folder/inside.txt', 'bar');
	}

	protected function tearDown(): void {
		\OC\Files\Filesystem::getLoader()->removeStorageWrapper('oc_trashbin');
		$this->logout();
		\OC_Hook::clear();
		\OC\Files\Filesystem::getLoader()->removeStorageWrapper('oc_encryption');
		parent::tearDown();
	}

	/**
	 * Test that deleting a file puts it into the trashbin.
	 */
	public function testSingleStorageDeleteFile() {
		$this->assertTrue($this->userView->file_exists('test.txt'));
		$this->userView->unlink('test.txt');
		list($storage, ) = $this->userView->resolvePath('test.txt');
		$storage->getScanner()->scan(''); // make sure we check the storage
		$this->assertFalse($this->userView->getFileInfo('test.txt'));

		// check if file is in trashbin
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/files/');
		$this->assertCount(1, $results);
		$name = $results[0]->getName();
		$this->assertEquals('test.txt', \substr($name, 0, \strrpos($name, '.')));
	}

	/**
	 * Test that deleting a folder puts it into the trashbin.
	 */
	public function testSingleStorageDeleteFolder() {
		$this->assertTrue($this->userView->file_exists('folder/inside.txt'));
		$this->userView->rmdir('folder');
		list($storage, ) = $this->userView->resolvePath('folder/inside.txt');
		$storage->getScanner()->scan(''); // make sure we check the storage
		$this->assertFalse($this->userView->getFileInfo('folder'));

		// check if folder is in trashbin
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/files/');
		$this->assertCount(1, $results);
		$name = $results[0]->getName();
		$this->assertEquals('folder', \substr($name, 0, \strrpos($name, '.')));

		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/files/' . $name . '/');
		$this->assertCount(1, $results);
		$name = $results[0]->getName();
		$this->assertEquals('inside.txt', $name);
	}

	/**
	 * Test that deleting a file from another mounted storage properly
	 * lands in the trashbin. This is a cross-storage situation because
	 * the trashbin folder is in the root storage while the mounted one
	 * isn't.
	 */
	public function testCrossStorageDeleteFile() {
		$storage2 = new Temporary([]);
		\OC\Files\Filesystem::mount($storage2, [], $this->user . '/files/substorage');

		$this->userView->file_put_contents('substorage/subfile.txt', 'foo');
		$storage2->getScanner()->scan('');
		$this->assertTrue($storage2->file_exists('subfile.txt'));
		$this->userView->unlink('substorage/subfile.txt');

		$storage2->getScanner()->scan('');
		$this->assertFalse($this->userView->getFileInfo('substorage/subfile.txt'));
		$this->assertFalse($storage2->file_exists('subfile.txt'));

		// check if file is in trashbin
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/files');
		$this->assertCount(1, $results);
		$name = $results[0]->getName();
		$this->assertEquals('subfile.txt', \substr($name, 0, \strrpos($name, '.')));
	}

	/**
	 * Test that deleting a folder from another mounted storage properly
	 * lands in the trashbin. This is a cross-storage situation because
	 * the trashbin folder is in the root storage while the mounted one
	 * isn't.
	 */
	public function testCrossStorageDeleteFolder() {
		$storage2 = new Temporary([]);
		\OC\Files\Filesystem::mount($storage2, [], $this->user . '/files/substorage');

		$this->userView->mkdir('substorage/folder');
		$this->userView->file_put_contents('substorage/folder/subfile.txt', 'bar');
		$storage2->getScanner()->scan('');
		$this->assertTrue($storage2->file_exists('folder/subfile.txt'));
		$this->userView->rmdir('substorage/folder');

		$storage2->getScanner()->scan('');
		$this->assertFalse($this->userView->getFileInfo('substorage/folder'));
		$this->assertFalse($storage2->file_exists('folder/subfile.txt'));

		// check if folder is in trashbin
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/files');
		$this->assertCount(1, $results);
		$name = $results[0]->getName();
		$this->assertEquals('folder', \substr($name, 0, \strrpos($name, '.')));

		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/files/' . $name . '/');
		$this->assertCount(1, $results);
		$name = $results[0]->getName();
		$this->assertEquals('subfile.txt', $name);
	}

	/**
	 * Test that deleted folder appear in the trashbin of both owner and recipient
	 */
	public function testDeleteFolderAsRecipient() {
		$this->userView->mkdir('share');
		$this->userView->mkdir('share/folder');
		$this->userView->file_put_contents('share/folder/test.txt', 'Yarrr! Content!');

		$originalFileId = $this->userView->getFileInfo('share/folder/test.txt')->getId();

		$recipientUser = self::getUniqueID('recipient_');
		\OC::$server->getUserManager()->createUser($recipientUser, $recipientUser);

		$node = \OC::$server->getUserFolder($this->user)->get('share');
		$share = \OC::$server->getShareManager()->newShare();
		$share->setNode($node)
			->setShareType(\OCP\Share::SHARE_TYPE_USER)
			->setSharedBy($this->user)
			->setSharedWith($recipientUser)
			->setPermissions(\OCP\Constants::PERMISSION_ALL);
		\OC::$server->getShareManager()->createShare($share);

		self::loginAsUser($recipientUser);

		// delete as recipient
		$recipientView = new View('/' . $recipientUser . '/files');
		$recipientView->rmdir('share/folder');

		// check if folder is in trashbin for owner
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/files/');
		$this->assertCount(1, $results);
		$name = $results[0]->getName();
		$this->assertEquals('folder', \substr($name, 0, \strrpos($name, '.')));

		// check if file is in trashbin for owner and has the same file id
		$info = $this->rootView->getFileInfo($this->user . '/files_trashbin/files/' . $name . '/test.txt');
		$this->assertNotNull($info);
		$this->assertEquals($originalFileId, $info->getId());

		// check if folder is in trashbin for recipient
		$results = $this->rootView->getDirectoryContent($recipientUser . '/files_trashbin/files/');
		$this->assertCount(1, $results);
		$name = $results[0]->getName();
		$this->assertEquals('folder', \substr($name, 0, \strrpos($name, '.')));

		// check if file has a copy in trashbin for recipient (different file id)
		$info = $this->rootView->getFileInfo($recipientUser . '/files_trashbin/files/' . $name . '/test.txt');
		$this->assertNotNull($info);
		$this->assertNotEquals($originalFileId, $info->getId());
	}

	/**
	 * Test that deleted folder appear only in the trashbin of owner when recipient
	 * has a read-only access home storage
	 */
	public function testDeleteFolderAsReadOnlyRecipient() {
		$readOnlyGroups = \OC::$server->getConfig()->getAppValue('core', 'read_only_groups', null);
		\OC::$server->getConfig()->setAppValue('core', 'read_only_groups', '["rogroup"]');

		$this->userView->mkdir('share');
		$this->userView->mkdir('share/folder');
		$this->userView->file_put_contents('share/folder/test.txt', 'Yarrr! Content!');

		$originalFileId = $this->userView->getFileInfo('share/folder/test.txt')->getId();

		$recipientUser = self::getUniqueID('recipient_');
		$recipientUserObject = \OC::$server->getUserManager()->createUser($recipientUser, $recipientUser);
		$roGroupObject = \OC::$server->getGroupManager()->createGroup('rogroup');
		$roGroupObject->addUser($recipientUserObject);

		$node = \OC::$server->getUserFolder($this->user)->get('share');
		$share = \OC::$server->getShareManager()->newShare();
		$share->setNode($node)
			->setShareType(\OCP\Share::SHARE_TYPE_USER)
			->setSharedBy($this->user)
			->setSharedWith($recipientUser)
			->setPermissions(\OCP\Constants::PERMISSION_ALL);
		\OC::$server->getShareManager()->createShare($share);

		self::loginAsUser($recipientUser);

		// delete as recipient
		$recipientView = new View('/' . $recipientUser . '/files');
		$recipientView->rmdir('share/folder');

		// check if folder is in trashbin for owner
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/files/');
		$this->assertCount(1, $results);
		$name = $results[0]->getName();
		$this->assertEquals('folder', \substr($name, 0, \strrpos($name, '.')));

		// check if file is in trashbin for owner and has the same file id
		$info = $this->rootView->getFileInfo($this->user . '/files_trashbin/files/' . $name . '/test.txt');
		$this->assertNotNull($info);
		$this->assertEquals($originalFileId, $info->getId());

		// check that folder is NOT in trashbin for recipient
		$this->assertFalse($this->rootView->file_exists($recipientUser . '/files_trashbin'));

		\OC::$server->getConfig()->setAppValue('core', 'read_only_groups', $readOnlyGroups);
		$roGroupObject->delete();
	}

	/**
	 * Test that deleted versions properly land in the trashbin.
	 */
	public function testDeleteVersionsOfFile() {
		$this->markTestSkippedIfStorageHasOwnVersioning();
		\OCA\Files_Versions\Hooks::connectHooks();

		// trigger a version (multiple would not work because of the expire logic)
		$this->userView->file_put_contents('test.txt', 'v1');

		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/');
		$this->assertCount(1, $results);

		$this->userView->unlink('test.txt');

		// rescan trash storage
		list($rootStorage, ) = $this->rootView->resolvePath($this->user . '/files_trashbin');
		$rootStorage->getScanner()->scan('');

		// check if versions are in trashbin
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/versions');
		$this->assertCount(1, $results);
		$name = $results[0]->getName();
		$this->assertEquals('test.txt.v', \substr($name, 0, \strlen('test.txt.v')));

		// versions deleted
		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/');
		$this->assertCount(0, $results);
	}

	/**
	 * Test that deleted versions properly land in the trashbin.
	 */
	public function testDeleteVersionsOfFolder() {
		$this->markTestSkippedIfStorageHasOwnVersioning();
		\OCA\Files_Versions\Hooks::connectHooks();

		// trigger a version (multiple would not work because of the expire logic)
		$this->userView->file_put_contents('folder/inside.txt', 'v1');

		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/folder/');
		$this->assertCount(1, $results);

		$this->userView->rmdir('folder');

		// rescan trash storage
		list($rootStorage, ) = $this->rootView->resolvePath($this->user . '/files_trashbin');
		$rootStorage->getScanner()->scan('');

		// check if versions are in trashbin
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/versions');
		$this->assertCount(1, $results);
		$name = $results[0]->getName();
		$this->assertEquals('folder.d', \substr($name, 0, \strlen('folder.d')));

		// check if versions are in trashbin
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/versions/' . $name . '/');
		$this->assertCount(1, $results);
		$name = $results[0]->getName();
		$this->assertEquals('inside.txt.v', \substr($name, 0, \strlen('inside.txt.v')));

		// versions deleted
		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/folder/');
		$this->assertCount(0, $results);
		// empty folder should be deleted
		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/');
		$this->assertCount(0, $results);
	}

	public function testDeleteVersionsOfFilesInFolder() {
		$this->markTestSkippedIfStorageHasOwnVersioning();
		\OCA\Files_Versions\Hooks::connectHooks();

		// trigger a version (multiple would not work because of the expire logic)
		$this->userView->file_put_contents('folder/inside.txt', 'v1');

		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/folder/');
		$this->assertCount(1, $results);

		$this->userView->unlink('folder/inside.txt');

		// rescan trash storage
		list($rootStorage, ) = $this->rootView->resolvePath($this->user . '/files_trashbin');
		$rootStorage->getScanner()->scan('');

		// check if versions are in trashbin
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/versions');
		$this->assertCount(1, $results);
		$name = $results[0]->getName();
		$this->assertEquals('inside.txt.v', \substr($name, 0, \strlen('inside.txt.v')));

		// versions deleted
		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/folder/');
		$this->assertCount(0, $results);
		// empty folder should be deleted
		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/');
		$this->assertCount(0, $results);
	}

	public function testDeleteVersionsOfFilesInFolder2() {
		$this->markTestSkippedIfStorageHasOwnVersioning();
		\OCA\Files_Versions\Hooks::connectHooks();

		// trigger a version (multiple would not work because of the expire logic)
		$this->userView->file_put_contents('folder/inside.txt', 'v1');
		$this->userView->file_put_contents('folder/digidoo.txt', 'v1');
		$this->userView->file_put_contents('folder/digidoo.txt', 'v2');

		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/folder/');
		$this->assertCount(2, $results);

		$this->userView->unlink('folder/inside.txt');

		// rescan trash storage
		list($rootStorage, ) = $this->rootView->resolvePath($this->user . '/files_trashbin');
		$rootStorage->getScanner()->scan('');

		// check if versions are in trashbin
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/versions');
		$this->assertCount(1, $results);
		$name = $results[0]->getName();
		$this->assertEquals('inside.txt.v', \substr($name, 0, \strlen('inside.txt.v')));

		// versions deleted
		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/folder/');
		$this->assertCount(1, $results);
		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/');
		$this->assertCount(1, $results);
	}

	/**
	 * Test that deleted versions properly land in the trashbin when deleting as share recipient.
	 */
	public function testDeleteVersionsOfFileAsRecipient() {
		$this->markTestSkippedIfStorageHasOwnVersioning();
		\OCA\Files_Versions\Hooks::connectHooks();

		$this->userView->mkdir('share');
		// trigger a version (multiple would not work because of the expire logic)
		$this->userView->file_put_contents('share/test.txt', 'v1');
		$this->userView->file_put_contents('share/test.txt', 'v2');

		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/share/');
		$this->assertCount(1, $results);

		$recipientUser = self::getUniqueID('recipient_');
		\OC::$server->getUserManager()->createUser($recipientUser, $recipientUser);

		$node = \OC::$server->getUserFolder($this->user)->get('share');
		$share = \OC::$server->getShareManager()->newShare();
		$share->setNode($node)
			->setShareType(\OCP\Share::SHARE_TYPE_USER)
			->setSharedBy($this->user)
			->setSharedWith($recipientUser)
			->setPermissions(\OCP\Constants::PERMISSION_ALL);
		\OC::$server->getShareManager()->createShare($share);

		self::loginAsUser($recipientUser);

		// delete as recipient
		$recipientView = new View('/' . $recipientUser . '/files');
		$recipientView->unlink('share/test.txt');

		// rescan trash storage for both users
		list($rootStorage, ) = $this->rootView->resolvePath($this->user . '/files_trashbin');
		$rootStorage->getScanner()->scan('');

		// check if versions are in trashbin for both users
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/versions');
		$this->assertCount(1, $results, 'Versions in owner\'s trashbin');
		$name = $results[0]->getName();
		$this->assertEquals('test.txt.v', \substr($name, 0, \strlen('test.txt.v')));

		$results = $this->rootView->getDirectoryContent($recipientUser . '/files_trashbin/versions');
		$this->assertCount(1, $results, 'Versions in recipient\'s trashbin');
		$name = $results[0]->getName();
		$this->assertEquals('test.txt.v', \substr($name, 0, \strlen('test.txt.v')));

		// versions deleted
		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/share/');
		$this->assertCount(0, $results);
	}

	/**
	 * Test that deleted versions properly land in the trashbin when deleting as share recipient.
	 */
	public function testDeleteVersionsOfFolderAsRecipient() {
		$this->markTestSkippedIfStorageHasOwnVersioning();
		\OCA\Files_Versions\Hooks::connectHooks();

		$this->userView->mkdir('share');
		$this->userView->mkdir('share/folder');
		// trigger a version (multiple would not work because of the expire logic)
		$this->userView->file_put_contents('share/folder/test.txt', 'v1');
		$this->userView->file_put_contents('share/folder/test.txt', 'v2');

		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/share/folder/');
		$this->assertCount(1, $results);

		$recipientUser = self::getUniqueID('recipient_');
		\OC::$server->getUserManager()->createUser($recipientUser, $recipientUser);

		$node = \OC::$server->getUserFolder($this->user)->get('share');
		$share = \OC::$server->getShareManager()->newShare();
		$share->setNode($node)
			->setShareType(\OCP\Share::SHARE_TYPE_USER)
			->setSharedBy($this->user)
			->setSharedWith($recipientUser)
			->setPermissions(\OCP\Constants::PERMISSION_ALL);
		\OC::$server->getShareManager()->createShare($share);

		self::loginAsUser($recipientUser);

		// delete as recipient
		$recipientView = new View('/' . $recipientUser . '/files');
		$recipientView->rmdir('share/folder');

		// rescan trash storage
		list($rootStorage, ) = $this->rootView->resolvePath($this->user . '/files_trashbin');
		$rootStorage->getScanner()->scan('');

		// check if versions are in trashbin for owner
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/versions');
		$this->assertCount(1, $results);
		$name = $results[0]->getName();
		$this->assertEquals('folder.d', \substr($name, 0, \strlen('folder.d')));

		// check if file versions are in trashbin for owner
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/versions/' . $name . '/');
		$this->assertCount(1, $results);
		$name = $results[0]->getName();
		$this->assertEquals('test.txt.v', \substr($name, 0, \strlen('test.txt.v')));

		// check if versions are in trashbin for recipient
		$results = $this->rootView->getDirectoryContent($recipientUser . '/files_trashbin/versions');
		$this->assertCount(1, $results);
		$name = $results[0]->getName();
		$this->assertEquals('folder.d', \substr($name, 0, \strlen('folder.d')));

		// check if file versions are in trashbin for recipient
		$results = $this->rootView->getDirectoryContent($recipientUser . '/files_trashbin/versions/' . $name . '/');
		$this->assertCount(1, $results);
		$name = $results[0]->getName();
		$this->assertEquals('test.txt.v', \substr($name, 0, \strlen('test.txt.v')));

		// versions deleted
		$results = $this->rootView->getDirectoryContent($recipientUser . '/files_versions/share/folder/');
		$this->assertCount(0, $results);
	}

	/**
	 * Test that versions are not auto-trashed when moving a file between
	 * storages. This is because rename() between storages would call
	 * unlink() which should NOT trigger the version deletion logic.
	 */
	public function testKeepFileAndVersionsWhenMovingFileBetweenStorages() {
		$this->markTestSkippedIfStorageHasOwnVersioning();
		\OCA\Files_Versions\Hooks::connectHooks();

		$storage2 = new Temporary([]);
		\OC\Files\Filesystem::mount($storage2, [], $this->user . '/files/substorage');

		// trigger a version (multiple would not work because of the expire logic)
		$this->userView->file_put_contents('test.txt', 'v1');

		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/files');
		$this->assertCount(0, $results);

		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/');
		$this->assertCount(1, $results);

		// move to another storage
		$this->userView->rename('test.txt', 'substorage/test.txt');
		$this->assertTrue($this->userView->file_exists('substorage/test.txt'));

		// rescan trash storage
		list($rootStorage, ) = $this->rootView->resolvePath($this->user . '/files_trashbin');
		$rootStorage->getScanner()->scan('');

		// versions were moved too
		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/substorage');
		$this->assertCount(1, $results);

		// check that nothing got trashed by the rename's unlink() call
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/files');
		$this->assertCount(0, $results);

		// check that versions were moved and not trashed
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/versions/');
		$this->assertCount(0, $results);
	}

	/**
	 * Test that versions are not auto-trashed when moving a file between
	 * storages. This is because rename() between storages would call
	 * unlink() which should NOT trigger the version deletion logic.
	 */
	public function testKeepFileAndVersionsWhenMovingFolderBetweenStorages() {
		$this->markTestSkippedIfStorageHasOwnVersioning();
		\OCA\Files_Versions\Hooks::connectHooks();

		$storage2 = new Temporary([]);
		\OC\Files\Filesystem::mount($storage2, [], $this->user . '/files/substorage');

		// trigger a version (multiple would not work because of the expire logic)
		$this->userView->file_put_contents('folder/inside.txt', 'v1');

		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/files');
		$this->assertCount(0, $results);

		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/folder/');
		$this->assertCount(1, $results);

		// move to another storage
		$this->userView->rename('folder', 'substorage/folder');
		$this->assertTrue($this->userView->file_exists('substorage/folder/inside.txt'));

		// rescan trash storage
		list($rootStorage, ) = $this->rootView->resolvePath($this->user . '/files_trashbin');
		$rootStorage->getScanner()->scan('');

		// versions were moved too
		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/substorage/folder/');
		$this->assertCount(1, $results);

		// check that nothing got trashed by the rename's unlink() call
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/files');
		$this->assertCount(0, $results);

		// check that versions were moved and not trashed
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/versions/');
		$this->assertCount(0, $results);
	}

	public function testKeepFileAndVersionsWhenMovingFileInFolderBetweenStorages() {
		$this->markTestSkippedIfStorageHasOwnVersioning();
		\OCA\Files_Versions\Hooks::connectHooks();

		$storage2 = new Temporary([]);
		\OC\Files\Filesystem::mount($storage2, [], $this->user . '/files/substorage');

		// trigger a version (multiple would not work because of the expire logic)
		$this->userView->file_put_contents('folder/inside.txt', 'v1');

		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/files');
		$this->assertCount(0, $results);

		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/folder/');
		$this->assertCount(1, $results);

		// move to another storage
		$this->userView->mkdir('substorage/folder');
		$this->userView->rename('folder/inside.txt', 'substorage/folder/inside.txt');
		$this->assertTrue($this->userView->file_exists('substorage/folder/inside.txt'));

		// rescan trash storage
		list($rootStorage, ) = $this->rootView->resolvePath($this->user . '/files_trashbin');
		$rootStorage->getScanner()->scan('');

		// versions were moved too
		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/substorage/folder/');
		$this->assertCount(1, $results);
		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/folder/');
		$this->assertCount(0, $results);
		// empty version folder should have been removed
		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/');
		$this->assertCount(1, $results);
		$this->assertSame('substorage', $results[0]->getName());

		// check that nothing got trashed by the rename's unlink() call
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/files');
		$this->assertCount(0, $results);

		// check that versions were moved and not trashed
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/versions/');
		$this->assertCount(0, $results);
	}

	public function testKeepFileAndVersionsWhenMovingFileInFolderBetweenStorages2() {
		$this->markTestSkippedIfStorageHasOwnVersioning();
		\OCA\Files_Versions\Hooks::connectHooks();

		$storage2 = new Temporary([]);
		\OC\Files\Filesystem::mount($storage2, [], $this->user . '/files/substorage');

		// trigger a version (multiple would not work because of the expire logic)
		$this->userView->file_put_contents('folder/inside.txt', 'v1');
		$this->userView->file_put_contents('folder/digidoo.txt', 'v1');
		$this->userView->file_put_contents('folder/digidoo.txt', 'v2');

		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/files');
		$this->assertCount(0, $results);

		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/folder/');
		$this->assertCount(2, $results);

		// move to another storage
		$this->userView->mkdir('substorage/folder');
		$this->userView->rename('folder/inside.txt', 'substorage/folder/inside.txt');
		$this->assertTrue($this->userView->file_exists('substorage/folder/inside.txt'));

		// rescan trash storage
		list($rootStorage, ) = $this->rootView->resolvePath($this->user . '/files_trashbin');
		$rootStorage->getScanner()->scan('');

		// versions were moved too
		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/substorage/folder/');
		$this->assertCount(1, $results);
		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/folder/');
		$this->assertCount(1, $results);
		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/');
		$this->assertCount(2, $results);  // "folder" and "substorage"

		// check that nothing got trashed by the rename's unlink() call
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/files');
		$this->assertCount(0, $results);

		// check that versions were moved and not trashed
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/versions/');
		$this->assertCount(0, $results);
	}

	/**
	 * Test that the owner receives a backup of the file that was moved
	 * out of the shared folder
	 */
	public function testOwnerBackupWhenMovingFileOutOfShare() {
		$this->markTestSkippedIfStorageHasOwnVersioning();
		\OCA\Files_Versions\Hooks::connectHooks();

		$this->userView->mkdir('share');
		$this->userView->mkdir('share/sub');
		// trigger a version (multiple would not work because of the expire logic)
		$this->userView->file_put_contents('share/test.txt', 'v1');
		$this->userView->file_put_contents('share/test.txt', 'v2');

		$this->userView->file_put_contents('share/sub/testsub.txt', 'v1');
		$this->userView->file_put_contents('share/sub/testsub.txt', 'v2');

		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/share/');
		$this->assertCount(2, $results);
		$results = $this->rootView->getDirectoryContent($this->user . '/files_versions/share/sub');
		$this->assertCount(1, $results);

		$recipientUser = self::getUniqueID('recipient_');
		$user2 = \OC::$server->getUserManager()->createUser($recipientUser, $recipientUser);

		$node = \OC::$server->getUserFolder($this->user)->get('share');
		$share = \OC::$server->getShareManager()->newShare();
		$share->setNode($node)
			->setShareType(\OCP\Share::SHARE_TYPE_USER)
			->setSharedBy($this->user)
			->setSharedWith($recipientUser)
			->setPermissions(\OCP\Constants::PERMISSION_ALL);
		\OC::$server->getShareManager()->createShare($share);

		self::loginAsUser($recipientUser);

		// delete as recipient
		$recipientHome = \OC::$server->getUserFolder($recipientUser);

		// rename received share folder to catch potential issues if using the wrong name in the code
		$recipientHome->get('share')->move($recipientHome->getPath() . '/share_renamed');
		$recipientHome->get('share_renamed/test.txt')->move($recipientHome->getPath() . '/test.txt');
		$recipientHome->get('share_renamed/sub')->move($recipientHome->getPath() . '/sub');

		$this->assertTrue($recipientHome->nodeExists('test.txt'));
		$this->assertTrue($recipientHome->nodeExists('sub'));

		// check if file and versions are in trashbin for owner
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/files');
		$this->assertCount(2, $results, 'Files in owner\'s trashbin');
		// grab subdir name
		$subDirName = $results[0]->getName();
		$name = $results[1]->getName();
		$this->assertEquals('test.txt.d', \substr($name, 0, \strlen('test.txt.d')));

		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/versions');
		$this->assertCount(2, $results, 'Versions in owner\'s trashbin');
		// note: entry 0 is the "sub" entry for versions
		$name = $results[1]->getName();
		$this->assertEquals('test.txt.v', \substr($name, 0, \strlen('test.txt.v')));

		// check if sub-file and versions are in trashbin for owner
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/files/' . $subDirName);
		$this->assertCount(1, $results, 'Subfile in owner\'s trashbin');
		$this->assertEquals('testsub.txt', $results[0]->getName());

		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/versions/' . $subDirName);
		$this->assertCount(1, $results, 'Versions in owner\'s trashbin');
		$name = $results[0]->getName();
		$this->assertEquals('testsub.txt.v', \substr($name, 0, \strlen('testsub.txt.v')));

		$this->logout();
		$user2->delete();
	}

	/**
	 * Delete should fail if the source file can't be deleted.
	 */
	public function testSingleStorageDeleteFileFail() {
		/**
		 * @var \OC\Files\Storage\Temporary | \PHPUnit\Framework\MockObject\MockObject $storage
		 */
		$storage = $this->getMockBuilder('\OC\Files\Storage\Temporary')
			->setConstructorArgs([[]])
			->setMethods(['rename', 'unlink', 'moveFromStorage'])
			->getMock();

		$storage->expects($this->any())
			->method('rename')
			->will($this->returnValue(false));
		$storage->expects($this->any())
			->method('moveFromStorage')
			->will($this->returnValue(false));
		$storage->expects($this->any())
			->method('unlink')
			->will($this->returnValue(false));

		$cache = $storage->getCache();

		Filesystem::mount($storage, [], '/' . $this->user);
		$storage->mkdir('files');
		$this->userView->file_put_contents('test.txt', 'foo');
		$this->assertTrue($storage->file_exists('files/test.txt'));
		$this->assertFalse($this->userView->unlink('test.txt'));
		$this->assertTrue($storage->file_exists('files/test.txt'));
		$this->assertTrue($cache->inCache('files/test.txt'));

		// file should not be in the trashbin
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/files/');
		$this->assertCount(0, $results);
	}

	/**
	 * Delete should fail if the source folder can't be deleted.
	 */
	public function testSingleStorageDeleteFolderFail() {
		/**
		 * @var \OC\Files\Storage\Temporary | \PHPUnit\Framework\MockObject\MockObject $storage
		 */
		$storage = $this->getMockBuilder('\OC\Files\Storage\Temporary')
			->setConstructorArgs([[]])
			->setMethods(['rename', 'unlink', 'rmdir'])
			->getMock();

		$storage->expects($this->any())
			->method('rmdir')
			->will($this->returnValue(false));

		$cache = $storage->getCache();

		Filesystem::mount($storage, [], '/' . $this->user);
		$storage->mkdir('files');
		$this->userView->mkdir('folder');
		$this->userView->file_put_contents('folder/test.txt', 'foo');
		$this->assertTrue($storage->file_exists('files/folder/test.txt'));
		$this->assertFalse($this->userView->rmdir('files/folder'));
		$this->assertTrue($storage->file_exists('files/folder'));
		$this->assertTrue($storage->file_exists('files/folder/test.txt'));
		$this->assertTrue($cache->inCache('files/folder'));
		$this->assertTrue($cache->inCache('files/folder/test.txt'));

		// file should not be in the trashbin
		$results = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/files/');
		$this->assertCount(0, $results);
	}

	/**
	 * @dataProvider dataTestShouldMoveToTrash
	 */
	public function testShouldMoveToTrash($mountPoint, $path, $userExists, $expected) {
		$tmpStorage = $this->getMockBuilder('\OC\Files\Storage\Temporary')
			->disableOriginalConstructor()->getMock();
		$userManager = $this->getMockBuilder('OCP\IUserManager')
			->disableOriginalConstructor()->getMock();
		$userManager->expects($this->any())
			->method('userExists')->willReturn($userExists);
		$storage = new \OCA\Files_Trashbin\Storage(
			['mountPoint' => $mountPoint, 'storage' => $tmpStorage],
			$userManager
		);

		$this->assertSame(
			$expected,
			self::invokePrivate($storage, 'shouldMoveToTrash', [$path])
		);
	}

	public function dataTestShouldMoveToTrash() {
		return [
			['/schiesbn/', '/files/test.txt', true, true],
			['/schiesbn/', '/files/test.txt', false, false],
			['/schiesbn/', '/test.txt', true, false],
			['/schiesbn/', '/test.txt', false, false],
		];
	}

	/**
	 * Test that deleting a file doesn't error when nobody is logged in
	 */
	public function testSingleStorageDeleteFileLoggedOut() {
		$this->logout();

		if (!$this->userView->file_exists('test.txt')) {
			$this->markTestSkipped(
				'Skipping since the current home storage backend requires the user to be logged in'
			);
		} else {
			$this->assertNotNull(
				$this->userView->unlink('test.txt')
			);
		}
	}

	/**
	 * @return RemoteStorage ein Speicher am anderen Ende einer Leitung, eingehängt unter „substorage“
	 */
	private function mountRemoteStorage() {
		$storage = new RemoteStorage();
		$storage->file_put_contents('subfile.txt', '0123456789');
		$storage->mkdir('subfolder');
		$storage->file_put_contents('subfolder/first.txt', 'first');
		$storage->file_put_contents('subfolder/second.txt', 'second');
		$storage->getScanner()->scan('');
		Filesystem::mount($storage, [], $this->user . '/files/substorage');
		return $storage;
	}

	/**
	 * @return string[] was der Papierkorb anzeigt, der Name im Papierkorb => der ursprüngliche
	 */
	private function getTrashedFiles($folder = '') {
		$names = [];
		foreach ($this->rootView->getDirectoryContent($this->user . '/files_trashbin/files/' . $folder) as $info) {
			$names[$info->getName()] = \preg_replace('/\.d\d+$/', '', $info->getName());
		}
		return $names;
	}

	public function dataTornReads() {
		return [
			'file' => ['subfile.txt', 'tornReads', ['subfile.txt' => 4]],
			'file in a folder' => ['subfolder', 'tornReads', ['subfolder/second.txt' => 2]],
			'file in a folder cannot be opened' => ['subfolder', 'unreadable', ['subfolder/second.txt']],
			'folder cannot be opened' => ['subfolder', 'unreadable', ['subfolder']],
		];
	}

	/**
	 * Reißt die Verbindung beim Kopieren in den Papierkorb ab, bleibt das Original stehen.
	 *
	 * @dataProvider dataTornReads
	 */
	public function testIncompleteCopyKeepsTheOriginal($path, $fault, array $value) {
		$storage = $this->mountRemoteStorage();
		$storage->$fault = $value;
		$this->assertFalse($this->userView->unlink("substorage/$path"));
		$storage->$fault = [];
		$this->assertSame('0123456789', $storage->file_get_contents('subfile.txt'));
		$this->assertSame('first', $storage->file_get_contents('subfolder/first.txt'));
		$this->assertSame('second', $storage->file_get_contents('subfolder/second.txt'));
		$this->assertNotFalse($this->userView->getFileInfo("substorage/$path"));
		$this->assertSame([], $this->getTrashedFiles());
		list($trash, $internalPath) = $this->rootView->resolvePath($this->user . '/files_trashbin/files');
		$trash->getScanner()->scan($internalPath);
		$this->assertSame([], $this->getTrashedFiles());
	}

	/**
	 * Eine Datei darin ist noch geöffnet. Was schon gelöscht ist, muss im Papierkorb zu finden sein.
	 */
	public function testPartlyDeletedFolderIsListedInTheTrashBin() {
		$storage = $this->mountRemoteStorage();
		$storage->undeletable[] = 'subfolder/second.txt';
		$this->assertFalse($this->userView->rmdir('substorage/subfolder'));
		$this->assertFalse($storage->file_exists('subfolder/first.txt'));
		$trashed = $this->getTrashedFiles();
		$this->assertSame(['subfolder'], \array_values($trashed));
		$this->assertSame(['first.txt', 'second.txt'], \array_values($this->getTrashedFiles(\key($trashed))));
		// ohne Eintrag in der Datenbank ließe er sich nicht wiederherstellen
		$this->assertArrayHasKey('subfolder', \OCA\Files_Trashbin\Trashbin::getLocations($this->user));
	}

	/**
	 * Die Verbindung reißt erst ab, wenn das Original gelöscht werden soll.
	 */
	public function testConnectionLostWhileDeleting() {
		$storage = $this->getMockBuilder(RemoteStorage::class)->setMethods(['unlink'])->getMock();
		$storage->method('unlink')->willThrowException(new StorageNotAvailableException('connection lost'));
		$storage->file_put_contents('subfile.txt', '0123456789');
		$storage->getScanner()->scan('');
		Filesystem::mount($storage, [], $this->user . '/files/substorage');
		try {
			$this->userView->unlink('substorage/subfile.txt');
			$this->fail('The error must be reported');
		} catch (StorageNotAvailableException $e) {
			$this->assertSame('connection lost', $e->getMessage());
		}
		$this->assertSame(['subfile.txt'], \array_values($this->getTrashedFiles()));
	}

	/**
	 * Das Original ist gelöscht, erst die nächste Frage bleibt ohne Antwort. Die Kopie ist dann das Einzige,
	 * was von der Datei übrig ist, und muss im Papierkorb zu finden sein.
	 */
	public function testConnectionLostRightAfterDeleting() {
		$storage = new class() extends RemoteStorage {
			public $isCut = false;

			public function unlink($path) {
				$this->isCut = parent::unlink($path);
				return $this->isCut;
			}

			public function file_exists($path) {
				if ($this->isCut) {
					throw new StorageNotAvailableException('connection lost');
				}
				return parent::file_exists($path);
			}
		};
		$storage->file_put_contents('subfile.txt', '0123456789');
		$storage->getScanner()->scan('');
		Filesystem::mount($storage, [], $this->user . '/files/substorage');
		try {
			$this->userView->unlink('substorage/subfile.txt');
			$this->fail('The error must be reported');
		} catch (StorageNotAvailableException $e) {
			$this->assertSame('connection lost', $e->getMessage());
		}
		$this->assertSame(['subfile.txt'], \array_values($this->getTrashedFiles()));
		$this->assertArrayHasKey('subfile.txt', \OCA\Files_Trashbin\Trashbin::getLocations($this->user));
	}

	/**
	 * Der Speicher antwortet, lehnt das Löschen aber ab. Die Datei bleibt, wo sie ist, und steht nicht außerdem
	 * im Papierkorb.
	 */
	public function testRefusedDeletionLeavesNoCopyInTheTrashBin() {
		$storage = $this->getMockBuilder(RemoteStorage::class)->setMethods(['unlink'])->getMock();
		$storage->method('unlink')->willThrowException(new Forbidden('Forbidden'));
		$storage->file_put_contents('subfile.txt', '0123456789');
		$storage->getScanner()->scan('');
		Filesystem::mount($storage, [], $this->user . '/files/substorage');
		try {
			$this->userView->unlink('substorage/subfile.txt');
			$this->fail('The error must be reported');
		} catch (Forbidden $e) {
			$this->assertSame('0123456789', $storage->file_get_contents('subfile.txt'));
		}
		list($trash, $internalPath) = $this->rootView->resolvePath($this->user . '/files_trashbin/files');
		$trash->getScanner()->scan($internalPath);
		$this->assertSame([], $this->getTrashedFiles());
	}

	/**
	 * Von einem Ordner kann schon etwas fehlen, wenn der Speicher eine Datei darin nicht löschen lässt.
	 */
	public function testFolderWithARefusedDeletionIsListedInTheTrashBin() {
		$storage = new class() extends RemoteStorage {
			public function rmdir($path) {
				$this->unlink($path . '/first.txt');
				throw new Forbidden('Forbidden');
			}
		};
		$storage->mkdir('subfolder');
		$storage->file_put_contents('subfolder/first.txt', 'first');
		$storage->file_put_contents('subfolder/second.txt', 'second');
		$storage->getScanner()->scan('');
		Filesystem::mount($storage, [], $this->user . '/files/substorage');
		try {
			$this->userView->rmdir('substorage/subfolder');
			$this->fail('The error must be reported');
		} catch (Forbidden $e) {
			$this->assertFalse($storage->file_exists('subfolder/first.txt'));
		}
		$trashed = $this->getTrashedFiles();
		$this->assertSame(['subfolder'], \array_values($trashed));
		$this->assertSame(['first.txt', 'second.txt'], \array_values($this->getTrashedFiles(\key($trashed))));
	}

	public function dataMovesAcrossStorages() {
		return [
			'file into another storage' => ['test.txt', 'substorage/moved.txt'],
			'folder into another storage' => ['folder', 'substorage/moved'],
			'file from another storage' => ['substorage/subfile.txt', 'moved.txt'],
			'folder from another storage' => ['substorage/subfolder', 'moved'],
		];
	}

	/**
	 * Zwischen zwei Speichern heißt Verschieben Kopieren und Löschen. Das Original ist damit umgezogen und
	 * steht nicht auch noch im Papierkorb.
	 *
	 * @dataProvider dataMovesAcrossStorages
	 */
	public function testMoveAcrossStoragesLeavesNothingInTheTrashBin($source, $target) {
		$storage = new RemoteStorage();
		$storage->file_put_contents('subfile.txt', '0123456789');
		$storage->mkdir('subfolder');
		$storage->file_put_contents('subfolder/inside.txt', '0123456789');
		$storage->getScanner()->scan('');
		Filesystem::mount($storage, [], $this->user . '/files/substorage');

		$this->assertTrue((bool)$this->userView->rename($source, $target));

		$this->assertFalse($this->userView->file_exists($source));
		$this->assertTrue($this->userView->file_exists($target));
		$this->assertSame([], $this->getTrashedFiles());
	}

	public function dataFailedMoves() {
		return [
			'connection lost' => ['substorage/subfile.txt', 'moved.txt', new StorageNotAvailableException('connection lost')],
			'file cannot be read' => ['substorage/subfile.txt', 'moved.txt', null],
			'name is too long' => ['folder/inside.txt', \str_repeat('x', 300), null],
		];
	}

	/**
	 * Verschieben und danach löschen, beides in einer Anfrage oder in einem Hintergrundjob: Auch nach einem
	 * gescheiterten Verschieben landet Gelöschtes im Papierkorb.
	 *
	 * @dataProvider dataFailedMoves
	 */
	public function testFailedMoveDoesNotTurnOffTheTrashBin($source, $target, ?\Exception $error) {
		$storage = new class() extends RemoteStorage {
			public $error;

			public function fopen($path, $mode) {
				if ($this->error !== null) {
					throw $this->error;
				}
				return parent::fopen($path, $mode);
			}
		};
		$storage->file_put_contents('subfile.txt', '0123456789');
		$storage->getScanner()->scan('');
		$storage->unreadable = ['subfile.txt'];
		$storage->error = $error;
		Filesystem::mount($storage, [], $this->user . '/files/substorage');

		$moved = false;
		try {
			$moved = $this->userView->rename($source, $target);
		} catch (\Exception $e) {
			// so oder so ist nichts verschoben
		}
		$this->assertFalse($moved);

		$this->assertTrue($this->userView->unlink('test.txt'));
		$this->assertSame(['test.txt'], \array_values($this->getTrashedFiles()));
	}

	/**
	 * Der erste Versuch scheitert, der zweite in derselben Anfrage nicht mehr.
	 */
	public function testSecondAttemptToDeleteUsesTheTrashBin() {
		$storage = new class() extends RemoteStorage {
			public $isRefusing = true;

			public function unlink($path) {
				if ($this->isRefusing) {
					throw new Forbidden('Forbidden');
				}
				return parent::unlink($path);
			}
		};
		$storage->file_put_contents('subfile.txt', '0123456789');
		$storage->getScanner()->scan('');
		Filesystem::mount($storage, [], $this->user . '/files/substorage');
		try {
			$this->userView->unlink('substorage/subfile.txt');
			$this->fail('The error must be reported');
		} catch (Forbidden $e) {
			$storage->isRefusing = false;
		}
		$this->assertTrue($this->userView->unlink('substorage/subfile.txt'));
		$this->assertSame(['subfile.txt'], \array_values($this->getTrashedFiles()));
	}

	/**
	 * Klappt es erst im zweiten Anlauf, zieht der Eintrag des Originals trotzdem in den Papierkorb um. Darin muss dann
	 * stehen, wie die Datei dort verschlüsselt ist, sonst lässt sie sich nicht mehr lesen.
	 */
	public function testEntryIsUpdatedIfTheOriginalIsDeletedAtTheSecondAttempt() {
		$storage = new class() extends RemoteStorage {
			private $isRefusing = true;

			public function unlink($path) {
				if ($this->isRefusing) {
					$this->isRefusing = false;
					return false;
				}
				return parent::unlink($path);
			}
		};
		$storage->file_put_contents('subfile.txt', '0123456789');
		$storage->getScanner()->scan('');
		Filesystem::mount($storage, [], $this->user . '/files/substorage');
		// an die Stelle der echten Hülle für die Verschlüsselung tritt diese
		Filesystem::getLoader()->removeStorageWrapper('oc_encryption');
		$trash = new class(['storage' => new Temporary([])]) extends Wrapper {
			public $updated = [];

			public function instanceOfStorage($class) {
				return $class === Encryption::class || parent::instanceOfStorage($class);
			}

			public function updateMovedFiles($sourceStorage) {
				$this->updated[] = $sourceStorage->file_exists('subfile.txt');
			}
		};
		Filesystem::mount($trash, [], $this->user . '/files_trashbin');

		$this->assertTrue($this->userView->unlink('substorage/subfile.txt'));

		$this->assertSame([false], $trash->updated);
		$this->assertSame(['subfile.txt'], \array_values($this->getTrashedFiles()));
	}

	public function dataNoRoomInTheTrashBin() {
		return [
			'file is larger than the free space' => ['subfile.txt', 5],
			'folder is larger than the free space' => ['subfolder', 5],
			// mit dem Zeitpunkt der Löschung wären es mehr als 255 Zeichen
			'name is too long' => [\str_repeat('n', 250), 1000],
		];
	}

	/**
	 * Hier hilft auch kein zweiter Versuch: Bliebe das Original stehen, ließe es sich nie mehr löschen.
	 *
	 * @dataProvider dataNoRoomInTheTrashBin
	 */
	public function testDeleteWithoutACopy($path, $quota) {
		$storage = $this->mountRemoteStorage();
		if (!$storage->file_exists($path)) {
			$storage->file_put_contents($path, '0123456789');
			$storage->getScanner()->scan('');
		}
		$trash = new Quota(['storage' => new Temporary([]), 'quota' => $quota]);
		$trash->getScanner()->scan('');
		Filesystem::mount($trash, [], $this->user . '/files_trashbin');
		// Zum zu langen Namen meldet PHP eine Warnung. Der Dateiscan (occ) macht daraus eine Ausnahme, und
		// seine Tests lassen diese Einstellung stehen
		\set_error_handler(static function () {
			return true;
		});
		try {
			$this->userView->unlink("substorage/$path");
		} finally {
			\restore_error_handler();
		}
		$this->assertFalse($storage->file_exists($path));
		$this->assertSame([], $this->getTrashedFiles());
	}

	/**
	 * Über einen Link löscht jemand, der nicht angemeldet ist. Die Fassungen gehören in den Papierkorb
	 * des Besitzers und nirgendwohin sonst.
	 */
	public function testVersionsWhenNobodyIsLoggedIn() {
		$this->markTestSkippedIfStorageHasOwnVersioning();
		\OCA\Files_Versions\Hooks::connectHooks();
		$this->userView->file_put_contents('test.txt', 'v1');
		$this->assertCount(1, $this->rootView->getDirectoryContent($this->user . '/files_versions/'));

		// ohne Benutzernamen landeten sie in diesem Ordner, wo sie niemand findet und niemand löscht
		$this->rootView->mkdir('/files_trashbin');
		$this->rootView->mkdir('/files_trashbin/versions');
		\OC_User::setUserId(null);
		try {
			$this->assertTrue($this->userView->unlink('test.txt'));
			$this->assertSame([], $this->rootView->getDirectoryContent('/files_trashbin/versions'));
		} finally {
			$this->rootView->deleteAll('/files_trashbin');
		}
		$this->assertSame(['test.txt'], \array_values($this->getTrashedFiles()));
		$versions = $this->rootView->getDirectoryContent($this->user . '/files_trashbin/versions');
		$this->assertCount(1, $versions);
		$this->assertStringStartsWith('test.txt.v', $versions[0]->getName());
		$this->assertCount(0, $this->rootView->getDirectoryContent($this->user . '/files_versions/'));
	}

	/**
	 * @param string $user
	 * @param string $name Name vor der Löschung
	 * @return string[] früherer Ort => Inhalt
	 */
	private function getTrashedContents($user, $name) {
		$contents = [];
		foreach ($this->rootView->getDirectoryContent($user . '/files_trashbin/files') as $entry) {
			$this->assertMatchesRegularExpression('/^' . \preg_quote($name, '/') . '\.d\d+$/', $entry->getName());
			$location = \OCA\Files_Trashbin\Trashbin::getLocation($user, $name, \substr($entry->getName(), \strlen($name) + 2));
			$path = $user . '/files_trashbin/files/' . $entry->getName();
			$contents[\ltrim($location, '/')] = $this->rootView->file_get_contents($this->rootView->is_dir($path) ? $path . '/inside.txt' : $path);
		}
		\ksort($contents);
		return $contents;
	}

	public function dataSameNames() {
		return ['files' => ['same.txt'], 'folders' => ['same']];
	}

	/**
	 * Im Papierkorb unterscheidet nur die Sekunde der Löschung gleichnamige Dateien. Sechs dauern zusammen keine
	 * sechs Sekunden, es treffen also immer mehrere aufeinander.
	 *
	 * @dataProvider dataSameNames
	 */
	public function testSameNameInTheSameSecond($name) {
		$expected = [];
		for ($i = 0; $i < 6; $i++) {
			$this->userView->mkdir("p$i");
			$this->userView->mkdir("p$i/same");
			$this->userView->file_put_contents("p$i/same.txt", "same.txt $i");
			$this->userView->file_put_contents("p$i/same/inside.txt", "same $i");
			$expected["p$i"] = "$name $i";
		}
		foreach (\array_keys($expected) as $folder) {
			$this->assertTrue($name === 'same' ? $this->userView->rmdir("$folder/$name") : $this->userView->unlink("$folder/$name"));
		}

		$this->assertSame($expected, $this->getTrashedContents($this->user, $name));
	}

	/**
	 * Sperrt einen Namen im Papierkorb wie eine andere Anfrage, die gerade löscht.
	 *
	 * @param string $user
	 * @param string $name mit der Sekunde der Löschung
	 * @return callable hebt die Sperre wieder auf
	 */
	private function lockName($user, $name) {
		$provider = \OC::$server->getLockingProvider();
		list($storage, ) = $this->rootView->resolvePath($user . '/files_trashbin');
		$path = 'files_trashbin::files_trashbin/files/' . $name;
		$storage->acquireLock($path, ILockingProvider::LOCK_EXCLUSIVE, $provider);
		return static function () use ($storage, $path, $provider) {
			$storage->releaseLock($path, ILockingProvider::LOCK_EXCLUSIVE, $provider);
		};
	}

	/**
	 * Eine andere Anfrage löscht gerade eine Datei desselben Namens und ist noch nicht fertig.
	 */
	public function testNameInTheTrashBinIsBeingTaken() {
		$release = [];
		for ($second = \time(); \count($release) < 4; $second++) {
			$release[] = $this->lockName($this->user, 'test.txt.d' . $second);
		}
		$this->assertTrue($this->userView->unlink('test.txt'));

		$this->assertSame(['test.txt.d' . $second => 'test.txt'], $this->getTrashedFiles());

		// Danach ist der Name wieder frei, sonst bliebe er bis zum Ende der Anfrage gesperrt
		$release[] = $this->lockName($this->user, 'test.txt.d' . $second);
		\array_map('call_user_func', $release);
	}

	/**
	 * Eine Kopie ohne Eintrag und ein Eintrag ohne Kopie belegen den Namen genauso. Die vielen Einträge stehen
	 * für jemanden, der in kurzer Zeit sehr viele gleichnamige Dateien löscht.
	 */
	public function testNameInTheTrashBinIsTaken() {
		$first = \time();
		$this->rootView->mkdir($this->user . '/files_trashbin');
		$this->rootView->mkdir($this->user . '/files_trashbin/files');
		for ($i = 0; $i < 3; $i++) {
			$this->rootView->file_put_contents($this->user . '/files_trashbin/files/test.txt.d' . ($first + $i), "older $i");
		}
		for (; $i < 150; $i++) {
			\OCA\Files_Trashbin\Trashbin::insertTrashEntry($this->user, 'test.txt', 'other', $first + $i);
		}

		$this->assertTrue($this->userView->unlink('test.txt'));

		$path = $this->user . '/files_trashbin/files/test.txt.d';
		$this->assertSame('foo', $this->rootView->file_get_contents($path . ($first + 150)));
		$this->assertSame('.', \OCA\Files_Trashbin\Trashbin::getLocation($this->user, 'test.txt', $first + 150));
		for ($i = 0; $i < 3; $i++) {
			$this->assertSame("older $i", $this->rootView->file_get_contents($path . ($first + $i)));
		}
	}

	/**
	 * Lässt sich kein Name sperren, etwa weil der Dienst für die Sperren ausfällt, wird nicht endlos gesucht und
	 * nichts gelöscht.
	 */
	public function testNoFreeNameInTheTrashBin() {
		$provider = $this->createMock(ILockingProvider::class);
		$provider->expects($this->exactly(100))
			->method('acquireLock')
			->willThrowException(new LockedException('test'));
		$this->overwriteService('LockingProvider', $provider);
		try {
			$this->userView->unlink('test.txt');
			$this->fail('LockedException expected');
		} catch (LockedException $e) {
			// so erwartet
		} finally {
			$this->restoreService('LockingProvider');
		}

		$this->assertSame('foo', $this->userView->file_get_contents('test.txt'));
		$this->assertSame([], $this->getTrashedFiles());
	}

	/**
	 * @return string Konto, mit dem der Ordner "share" geteilt ist, darin zwei gleichnamige Dateien
	 */
	private function shareFolderWithSameNames() {
		foreach (['share', 'share/a', 'share/b'] as $folder) {
			$this->userView->mkdir($folder);
		}
		$this->userView->file_put_contents('share/a/same.txt', 'a');
		$this->userView->file_put_contents('share/b/same.txt', 'b');
		$recipient = self::getUniqueID('recipient_');
		\OC::$server->getUserManager()->createUser($recipient, $recipient);
		$manager = \OC::$server->getShareManager();
		$manager->createShare($manager->newShare()
			->setNode(\OC::$server->getUserFolder($this->user)->get('share'))
			->setShareType(\OCP\Share::SHARE_TYPE_USER)
			->setSharedBy($this->user)
			->setSharedWith($recipient)
			->setPermissions(\OCP\Constants::PERMISSION_ALL));
		self::loginAsUser($recipient);
		return $recipient;
	}

	/**
	 * Der Name muss in beiden Papierkörben frei sein, in dem des Besitzers und in dem des Kontos, das löscht.
	 */
	public function testSameNameInTheSameSecondAsRecipient() {
		$recipient = $this->shareFolderWithSameNames();
		$view = new View('/' . $recipient . '/files');
		$view->file_put_contents('same.txt', 'own');

		foreach (['same.txt', 'share/a/same.txt', 'share/b/same.txt'] as $path) {
			$this->assertTrue($view->unlink($path));
		}

		$this->assertSame(['.' => 'own', 'share/a' => 'a', 'share/b' => 'b'], $this->getTrashedContents($recipient, 'same.txt'));
		$this->assertSame(['share/a' => 'a', 'share/b' => 'b'], $this->getTrashedContents($this->user, 'same.txt'));
	}

	/**
	 * Ist der Name nur im Papierkorb des Kontos belegt, das löscht, darf er in dem des Besitzers nicht gesperrt
	 * bleiben. Umgekehrt gilt auch dann die nächste Sekunde.
	 */
	public function testNameIsBeingTakenInTheOtherTrashBin() {
		$recipient = $this->shareFolderWithSameNames();
		$view = new View('/' . $recipient . '/files');
		$release = [];
		for ($second = \time(); \count($release) < 4; $second++) {
			$release[] = $this->lockName($recipient, 'same.txt.d' . $second);
		}
		\OCA\Files_Trashbin\Trashbin::insertTrashEntry($this->user, 'same.txt', 'other', $second);
		$second++;
		$this->assertTrue($view->unlink('share/a/same.txt'));

		$this->assertSame(['same.txt.d' . $second => 'same.txt'], $this->getTrashedFiles());
		for (; \count($release) < 10; $second--) {
			$release[] = $this->lockName($this->user, 'same.txt.d' . $second);
		}
		\array_map('call_user_func', $release);
	}

	/**
	 * Fällt der Dienst für die Sperren mittendrin aus, bleibt der Name im ersten Papierkorb nicht gesperrt.
	 */
	public function testLocksFailWhileANameIsReserved() {
		$recipient = $this->shareFolderWithSameNames();
		$view = new View('/' . $recipient . '/files');
		$locked = [];
		$provider = $this->createMock(ILockingProvider::class);
		$provider->expects($this->exactly(2))->method('acquireLock')->willReturnCallback(static function ($path) use (&$locked) {
			if ($locked !== []) {
				throw new \RuntimeException('no connection');
			}
			$locked[$path] = true;
		});
		$provider->method('releaseLock')->willReturnCallback(static function ($path) use (&$locked) {
			unset($locked[$path]);
		});
		$this->overwriteService('LockingProvider', $provider);
		try {
			$view->unlink('share/a/same.txt');
			$this->fail('RuntimeException expected');
		} catch (\RuntimeException $e) {
			$this->assertSame('no connection', $e->getMessage());
		} finally {
			$this->restoreService('LockingProvider');
		}

		$this->assertSame([], $locked);
		$this->assertSame('a', $this->userView->file_get_contents('share/a/same.txt'));
	}

	/**
	 * Verschiebt jemand etwas aus einer Freigabe heraus, bekommt der Besitzer eine Kopie in seinen Papierkorb.
	 */
	public function testOwnerBackupsWithTheSameName() {
		$recipient = $this->shareFolderWithSameNames();
		$view = new View('/' . $recipient . '/files');

		$this->assertTrue((bool)$view->rename('share/a/same.txt', 'a.txt'));
		$this->assertTrue((bool)$view->rename('share/b/same.txt', 'b.txt'));

		$this->assertSame(['share/a' => 'a', 'share/b' => 'b'], $this->getTrashedContents($this->user, 'same.txt'));
	}

	private function markTestSkippedIfStorageHasOwnVersioning() {
		/** @var Storage $storage */
		list($storage, $internalPath) = $this->userView->resolvePath('folder/inside.txt');
		if ($storage->instanceOfStorage(ObjectStoreStorage::class)) {
			$this->markTestSkipped();
		}
	}
}
