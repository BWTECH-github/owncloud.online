<?php
/**
 * @author Björn Schießle <bjoern@schiessle.org>
 * @author Jan-Christoph Borchardt <hey@jancborchardt.net>
 * @author Joas Schilling <coding@schilljs.com>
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
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-12-27.
 * Changes:
 *   - tell files on an external storage from files whose name only starts with its name
 *   - recognise external storages where the same path stands for different files
 *   - know where earlier versions put the keys of a file
 *   - find the keys of shared files that are on an external storage of the owner
 *   - PHP 8.4 compatibility and owncloud.online design integration
 */

namespace OC\Encryption;

use OC\Encryption\Exceptions\EncryptionHeaderKeyExistsException;
use OC\Encryption\Exceptions\EncryptionHeaderToLargeException;
use OC\Encryption\Exceptions\ModuleDoesNotExistsException;
use OC\Files\External\LegacyUtil;
use OC\Files\External\PersonalMount;
use OC\Files\Filesystem;
use OC\Files\View;
use OCP\Encryption\IEncryptionModule;
use OCP\Files\IHomeStorage;
use OCP\Files\NotFoundException;
use OCP\IConfig;
use OCP\IUser;

class Util {
	public const HEADER_START = 'HBEGIN';
	public const HEADER_END = 'HEND';
	public const HEADER_PADDING_CHAR = '-';

	public const HEADER_ENCRYPTION_MODULE_KEY = 'oc_encryption_module';

	public const ID = 'OC_DEFAULT_MODULE';

	/** Anmeldearten externer Speicher, bei denen alle Benutzer mit demselben Konto arbeiten */
	private const SAME_LOGIN_FOR_ALL = [
		'null::null',
		'builtin::builtin',
		'password::password',
		'password::global',
		'publickey::rsa',
		'oauth1::oauth1',
		'oauth2::oauth2',
		'openstack::openstack',
		'openstack::rackspace',
		'amazons3::accesskey',
		'wnd::hardcoded_config',
		'wnd::global_credentials',
	];

	/** So viele Empfänger einer Freigabe durchsucht getFormerKeyOwners() höchstens */
	private const MAX_RECIPIENTS = 50;

	/**
	 * block size will always be 8192 for a PHP stream
	 * @see https://bugs.php.net/bug.php?id=21641
	 * @var integer
	 */
	protected $headerSize = 8192;

	/**
	 * block size will always be 8192 for a PHP stream
	 * @see https://bugs.php.net/bug.php?id=21641
	 * @var integer
	 */
	protected $blockSize = 8192;

	/** @var View */
	protected $rootView;

	/** @var array */
	protected $ocHeaderKeys;

	/** @var \OC\User\Manager */
	protected $userManager;

	/** @var IConfig */
	protected $config;

	/** @var array paths excluded from encryption */
	protected $excludedPaths;

	/** @var \OC\Group\Manager $manager */
	protected $groupManager;

	/**
	 *
	 * @param View $rootView
	 * @param \OC\User\Manager $userManager
	 * @param \OC\Group\Manager $groupManager
	 * @param IConfig $config
	 */
	public function __construct(
		View $rootView,
		\OC\User\Manager $userManager,
		\OC\Group\Manager $groupManager,
		IConfig $config
	) {
		$this->ocHeaderKeys = [
			self::HEADER_ENCRYPTION_MODULE_KEY
		];

		$this->rootView = $rootView;
		$this->userManager = $userManager;
		$this->groupManager = $groupManager;
		$this->config = $config;

		$this->excludedPaths[] = 'files_encryption';
		// contains certificates
		$this->excludedPaths[] = 'files_external';
		$this->excludedPaths[] = 'avatars';
		$this->excludedPaths[] = 'avatar.png';
		$this->excludedPaths[] = 'avatar.jpg';
	}

	/**
	 * read encryption module ID from header
	 *
	 * @param array $header
	 * @return string
	 * @throws ModuleDoesNotExistsException
	 */
	public function getEncryptionModuleId(?array $header = null) {
		$id = '';
		$encryptionModuleKey = self::HEADER_ENCRYPTION_MODULE_KEY;

		if (isset($header[$encryptionModuleKey])) {
			$id = $header[$encryptionModuleKey];
		} elseif (isset($header['cipher'])) {
			if (\class_exists('\OCA\Encryption\Crypto\Encryption')) {
				// fall back to default encryption if the user migrated from
				// ownCloud <= 8.0 with the old encryption
				$id = self::ID;
			} else {
				throw new ModuleDoesNotExistsException('Default encryption module missing');
			}
		}

		return $id;
	}

	/**
	 * create header for encrypted file
	 *
	 * @param array $headerData
	 * @param IEncryptionModule $encryptionModule
	 * @return string
	 * @throws EncryptionHeaderToLargeException if header has to many arguments
	 * @throws EncryptionHeaderKeyExistsException if header key is already in use
	 */
	public function createHeader(array $headerData, IEncryptionModule $encryptionModule) {
		$header = self::HEADER_START . ':' . self::HEADER_ENCRYPTION_MODULE_KEY . ':' . $encryptionModule->getId() . ':';
		foreach ($headerData as $key => $value) {
			if (\in_array($key, $this->ocHeaderKeys)) {
				throw new EncryptionHeaderKeyExistsException($key);
			}
			$header .= $key . ':' . $value . ':';
		}
		$header .= self::HEADER_END;

		if (\strlen($header) > $this->getHeaderSize()) {
			throw new EncryptionHeaderToLargeException();
		}

		$paddedHeader = \str_pad($header, $this->headerSize, self::HEADER_PADDING_CHAR, STR_PAD_RIGHT);

		return $paddedHeader;
	}

	/**
	 * go recursively through a dir and collect all files and sub files.
	 *
	 * @param string $dir relative to the users files folder
	 * @return array with list of files relative to the users files folder
	 */
	public function getAllFiles($dir) {
		$result = [];
		$dirList = [$dir];

		while ($dirList) {
			$dir = \array_pop($dirList);
			$content = $this->rootView->getDirectoryContent($dir);

			foreach ($content as $c) {
				if ($c->getType() === 'dir') {
					$dirList[] = $c->getPath();
				} else {
					$result[] =  $c->getPath();
				}
			}
		}

		return $result;
	}

	/**
	 * check if it is a file uploaded by the user stored in data/user/files
	 * or a metadata file
	 *
	 * @param string $path relative to the data/ folder
	 * @return boolean
	 */
	public function isFile($path) {
		$parts = \explode('/', Filesystem::normalizePath($path), 4);
		if (isset($parts[2]) && $parts[2] === 'files') {
			return true;
		}
		return false;
	}

	/**
	 * return size of encryption header
	 *
	 * @return integer
	 */
	public function getHeaderSize() {
		return $this->headerSize;
	}

	/**
	 * return size of block read by a PHP stream
	 *
	 * @return integer
	 */
	public function getBlockSize() {
		return $this->blockSize;
	}

	/**
	 * get the owner and the path for the file relative to the owners files folder
	 *
	 * @param string $path
	 * @return array
	 * @throws \BadMethodCallException
	 */
	public function getUidAndFilename($path) {
		list($storage, $internalPath) = $this->rootView->resolvePath($path);

		$absMountPoint = $this->rootView->getMountPoint($path);
		$parts = \explode('/', $absMountPoint);
		// strip the first 2 directories (expected to be "/<user>/files/path/to/files")
		// so mountPoint is expected to be "/files/path/to..."
		$mountPoint = \implode('/', \array_slice($parts, 2));
		if ($mountPoint !== '') {
			$originalPath = "/{$mountPoint}/{$internalPath}";
		} else {
			$originalPath = "/{$internalPath}";
		}

		if ($storage->instanceOfStorage('\OCA\Files_Sharing\ISharedStorage')) {
			// TODO: Improve sharedStorage detection.
			// Note that ISharedStorage doesn't enforce any method
			if ($storage->instanceOfStorage('\OCA\Files_Sharing\SharedStorage')) {
				// local sharing
				$share = $storage->getShare();
				// where the owner has the file: strip "/<user>" as above. The internal path
				// would lack "files/<name>" if the owner has it on an external storage
				$sharedPath = \implode('/', \array_slice(\explode('/', $share->getNode()->getPath()), 2));
				$originalPath = "/{$sharedPath}/{$internalPath}";
			} else {
				// remote sharing
				// FIXME: The original owner is a remote one who won't be present locally.
				// However, keeping the previous behavior, we'll use the target user (obtained
				// from the path) as owner. Fixing this properly requires heavy refactoring since
				// the code requires the keys to have an owner and it isn't possible to return null
				// to mark there is no local owner for the keys, or that the keys aren't
				// locally available
				return [$parts[1], $originalPath];
			}
		}

		$checkingPath = "/{$internalPath}";
		$ownerUid = null;
		while ($ownerUid === null) {
			try {
				$ownerUid = $storage->getOwner($checkingPath);
			} catch (NotFoundException $e) {
				// if the path doesn't exist, try the parent.
				$checkingPath = \dirname($checkingPath);
			}
		}

		return [$ownerUid, $originalPath];
	}

	public function getUserWithAccessToMountPoint($users, $groups) {
		$result = [];
		if (\in_array('all', $users)) {
			$result = \OCP\User::getUsers();
		} else {
			$result = \array_merge($result, $users);
			foreach ($groups as $group) {
				$g = \OC::$server->getGroupManager()->get($group);
				if ($g !== null) {
					$users = \array_values(\array_map(function (IUser $u) {
						return $u->getUID();
					}, $g->getUsers()));
					$result = \array_merge($result, $users);
				}
			}
		}

		return $result;
	}

	/**
	 * check if the file is stored on a system wide mount point
	 * @param string $path relative to /data/user with leading '/'
	 * @param string $uid
	 * @return boolean
	 */
	public function isSystemWideMountPoint($path, $uid) {
		if (\OCP\App::isEnabled("files_external") && !$this->belongsToUser($path, $uid)) {
			$mounts = LegacyUtil::getSystemMountPoints();
			foreach ($mounts as $mount) {
				if ($this->isOnMountPoint($path, $mount['mountpoint'])) {
					if ($this->isMountPointApplicableToUser($mount, $uid)) {
						return true;
					}
				}
			}
		}
		return false;
	}

	/**
	 * Eigene Dateien und Dateien auf einem selbst eingehängten Speicher. Der geht einem gleichnamigen vor, den der
	 * Administrator eingehängt hat.
	 */
	private function belongsToUser($path, $uid): bool {
		$mount = $this->rootView->getMount('/' . $uid . $path);
		if ($mount === null) {
			return false;
		}
		$storage = $mount->getStorage();
		return $mount instanceof PersonalMount || ($storage !== null && $storage->instanceOfStorage(IHomeStorage::class));
	}

	/**
	 * Auf dem Speicher „Daten“ liegt „Daten/Plan.txt“, aber nicht „Datenblatt.txt“.
	 *
	 * @param string $path relative to /data/user with leading '/'
	 * @param string $mountPoint name of the mount point without leading '/'
	 * @return bool
	 */
	public function isOnMountPoint($path, $mountPoint): bool {
		return \strpos(\rtrim($path, '/') . '/', \rtrim('/files/' . $mountPoint, '/') . '/') === 0;
	}

	/**
	 * Die Schlüssel aller Speicher, die der Administrator eingehängt hat, liegen in einem gemeinsamen Bereich, geordnet
	 * nach dem Pfad der Datei. Bei Home-Laufwerken oder gleichnamigen Speichern verschiedener Gruppen steht derselbe
	 * Pfad aber bei jedem Benutzer für eine andere Datei. Im Zweifel true.
	 *
	 * @param string $path relative to /data/user with leading '/'
	 * @param string $uid
	 * @return bool
	 */
	public function isPathAmbiguous($path, $uid): bool {
		if (!\OCP\App::isEnabled('files_external') || $this->belongsToUser($path, $uid)) {
			return false;
		}
		$isOnMount = $isAmbiguous = false;
		$numberOfMounts = 0;
		foreach (LegacyUtil::getSystemMountPoints() as $mount) {
			if ($this->isOnMountPoint($path, $mount['mountpoint'])) {
				$isOnMount = $isOnMount || $this->isMountPointApplicableToUser($mount, $uid);
			} elseif (\strpos('/files/' . $mount['mountpoint'] . '/', \rtrim($path, '/') . '/') !== 0) {
				// auch nicht innerhalb des Ordners eingehängt
				continue;
			}
			$isAmbiguous = $isAmbiguous
				|| $numberOfMounts++ > 0
				|| !\in_array($mount['authMechanism'], self::SAME_LOGIN_FOR_ALL, true)
				|| \strpos(\serialize($mount['options']), '$user') !== false;
		}
		return $isOnMount && $isAmbiguous;
	}

	/**
	 * Hat der Benutzer innerhalb dieses Ordners selbst einen Speicher eingehängt?
	 *
	 * @param string $path relative to /data
	 * @return bool
	 */
	public function containsPersonalMount($path): bool {
		foreach (Filesystem::getMountManager()->findIn($path) as $mount) {
			if ($mount instanceof PersonalMount) {
				return true;
			}
		}
		return false;
	}

	/**
	 * In wessen Bereich die Schlüssel einer Datei noch liegen können. Bis 11.1.4 landeten sie an falscher Stelle, wenn
	 * der Name einer eigenen Datei so begann wie der eines Speichers des Administrators (im gemeinsamen Bereich) und
	 * wenn jemand über eine Freigabe auf einen externen Speicher schrieb (in seinem eigenen).
	 *
	 * @param string $path relative to /data
	 * @param string|null $uid angemeldeter Benutzer
	 * @param bool $includeRecipients auch die Empfänger von Freigaben – das kann dauern
	 * @return \Generator Benutzer, null steht für den gemeinsamen Bereich
	 */
	public function getFormerKeyOwners($path, $uid, $includeRecipients = false): \Generator {
		list($owner, $filename) = $this->getUidAndFilename($path);
		if (\strpos($filename, '/files/') !== 0) {
			return;
		}
		yield $this->isSystemWideMountPoint($filename, $owner) ? $owner : null;

		$storage = $this->rootView->getMount('/' . $owner . $filename)?->getStorage();
		if ($storage === null || $storage->instanceOfStorage(IHomeStorage::class)) {
			return;
		}
		if ($uid !== null && $uid !== $owner) {
			yield $uid;
		}
		if ($includeRecipients) {
			$recipients = \OCP\Share::getUsersSharingFile(\substr($filename, \strlen('/files')), $owner)['users'];
			yield from \array_slice(\array_diff(\array_unique($recipients), [$owner, $uid]), 0, self::MAX_RECIPIENTS);
		}
	}

	/**
	 * check if mount point is applicable to user
	 *
	 * @param array $mount contains $mount['applicable']['users'], $mount['applicable']['groups']
	 * @param string $uid
	 * @return boolean
	 */
	private function isMountPointApplicableToUser($mount, $uid) {
		$acceptedUids = ['all', $uid];
		// check if mount point is applicable for the user
		$intersection = \array_intersect($acceptedUids, $mount['applicable']['users']);
		if (!empty($intersection)) {
			return true;
		}
		// check if mount point is applicable for group where the user is a member
		foreach ($mount['applicable']['groups'] as $gid) {
			if ($this->groupManager->isInGroup($uid, $gid)) {
				return true;
			}
		}
		return false;
	}

	/**
	 * check if it is a path which is excluded by ownCloud from encryption
	 *
	 * @param string $path
	 * @return boolean
	 */
	public function isExcluded($path) {
		$normalizedPath = Filesystem::normalizePath($path);
		$root = \explode('/', $normalizedPath, 4);
		if (\count($root) > 1) {
			// detect alternative key storage root
			$rootDir = $this->getKeyStorageRoot();
			if ($rootDir !== '' &&
				\strpos(
					Filesystem::normalizePath($path),
					Filesystem::normalizePath($rootDir)
				) === 0
			) {
				return true;
			}

			//detect system wide folders
			if (\in_array($root[1], $this->excludedPaths)) {
				return true;
			}

			// detect user specific folders
			if ($this->userManager->userExists($root[1])
				&& \in_array($root[2], $this->excludedPaths)) {
				return true;
			}
		}
		return false;
	}

	/**
	 * check if recovery key is enabled for user
	 *
	 * @param string $uid
	 * @return boolean
	 */
	public function recoveryEnabled($uid) {
		$enabled = $this->config->getUserValue($uid, 'encryption', 'recovery_enabled', '0');

		return ($enabled === '1') ? true : false;
	}

	/**
	 * set new key storage root
	 *
	 * @param string $root new key store root relative to the data folder
	 */
	public function setKeyStorageRoot($root) {
		$this->config->setAppValue('core', 'encryption_key_storage_root', $root);
	}

	/**
	 * get key storage root
	 *
	 * @return string key storage root
	 */
	public function getKeyStorageRoot() {
		return $this->config->getAppValue('core', 'encryption_key_storage_root', '');
	}
}
