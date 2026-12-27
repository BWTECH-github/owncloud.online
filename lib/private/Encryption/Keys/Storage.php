<?php
/**
 * @author Björn Schießle <bjoern@schiessle.org>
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
 *   - do not save a file whose key could not be stored
 *   - keep the existing keys until the new ones are stored completely
 *   - a key that cannot be read is an error, not a missing key
 *   - keep the keys of other files that have the same path on another external storage
 *   - find keys that earlier versions stored in the wrong place
 *   - move the keys if an external storage gets another name
 */

namespace OC\Encryption\Keys;

use OC\Encryption\Util;
use OC\Files\Filesystem;
use OC\Files\View;
use OCP\Encryption\Keys\IStorage;
use OCP\IUserSession;
use OC\User\NoUserException;
use OC_Util;

class Storage implements IStorage {
	// hidden file which indicate that the folder is a valid key storage
	public const KEY_STORAGE_MARKER = '.oc_key_storage';

	/**
	 * Im Schlüsselordner einer Datei liegt je Verschlüsselungsmodul ein Ordner mit ihren Schlüsseln. Weitere Schlüssel
	 * für denselben Pfad stehen daneben, der Name ihres Ordners hat dann zusätzlich diese Endung.
	 */
	private const OTHER_KEYS = '/\.other-[0-9a-f]{12}$/';

	/** @var View */
	private $view;

	/** @var Util */
	private $util;

	// base dir where all the file related keys are stored
	/** @var string */
	private $keys_base_dir;

	// root of the key storage default is empty which means that we use the data folder
	/** @var string */
	private $root_dir;

	/** @var string */
	private $encryption_base_dir;

	/** @var array */
	private $keyCache = [];

	/** @var string */
	private $currentUser = null;

	/** @var bool tryOtherFileKeys() läuft */
	private $isTryingOtherKeys = false;

	/** @var string|null Ordner, aus dem getFileKey() dabei liest. Leer: erst einmal nur merken, was gesucht wird */
	private $otherKeys = null;

	/** @var array Pfad und Verschlüsselungsmodul, nach denen getFileKey() dabei zuletzt gefragt wurde */
	private $requestedKeys = [];

	/**
	 * @param View $view view
	 * @param Util $util encryption util class
	 * @param IUserSession $session user session
	 */
	public function __construct(View $view, Util $util, IUserSession $session) {
		$this->view = $view;
		$this->util = $util;

		$this->encryption_base_dir = '/files_encryption';
		$this->keys_base_dir = $this->encryption_base_dir .'/keys';
		$this->root_dir = $this->util->getKeyStorageRoot();

		if ($session !== null && $session->getUser() !== null) {
			$this->currentUser = $session->getUser()->getUID();
		}
	}

	/**
	 * @inheritdoc
	 */
	public function getUserKey($uid, $keyId, $encryptionModuleId) {
		$path = $this->constructUserKeyPath($encryptionModuleId, $keyId, $uid);
		return $this->getKey($path);
	}

	/**
	 * @inheritdoc
	 */
	public function getFileKey($path, $keyId, $encryptionModuleId) {
		$realFile = OC_Util::stripPartialFileExtension($path);
		if ($this->otherKeys !== null) {
			$this->requestedKeys = [$realFile, $encryptionModuleId];
			if ($this->otherKeys === '') {
				throw new \RuntimeException('Still looking for other keys');
			}
			return $this->getKey($this->otherKeys . $keyId);
		}
		$keyDir = $this->getFileKeyDir($encryptionModuleId, $realFile);
		$key = $this->getKey($keyDir . $keyId);

		if ($key === '' && $realFile !== $path) {
			// Check if the part file has keys and use them, if no normal keys
			// exist. This is required to fix copyBetweenStorage() when we
			// rename a .part file over storage borders.
			$keyDir = $this->getFileKeyDir($encryptionModuleId, $path);
			$key = $this->getKey($keyDir . $keyId);
		}

		return $key;
	}

	/**
	 * Lässt sich eine Datei mit ihren üblichen Schlüsseln nicht öffnen, ist sie noch nicht verloren: Für denselben Pfad
	 * kann es mehrere Schlüssel geben (siehe copyKeys()), und bis 11.1.4 landeten manche an der falschen Stelle (siehe
	 * Util::getFormerKeyOwners()). Passende Schlüssel stehen danach auch dort, wo sie hingehören.
	 *
	 * @param callable $attempt liest die Datei und wirft eine Ausnahme, wenn der Schlüssel nicht passt. Bei jedem
	 *                          Aufruf bekommt das Verschlüsselungsmodul von getFileKey() andere Schlüssel.
	 * @param \Throwable $reason warum es mit den üblichen Schlüsseln nicht ging
	 * @return mixed was $attempt zurückgibt
	 * @throws \Throwable $reason, wenn kein Schlüssel passt
	 */
	public function tryOtherFileKeys(callable $attempt, \Throwable $reason) {
		if ($this->isTryingOtherKeys) {
			throw $reason;
		}
		$this->isTryingOtherKeys = true;
		$this->requestedKeys = [];
		try {
			// Den Schlüssel einer früheren Version sucht das Modul zum Beispiel unter dem Pfad der Datei
			$this->attemptWithKeys('', $attempt);
			foreach ($this->findOtherKeys(...$this->requestedKeys) as $otherKeys) {
				$result = $this->attemptWithKeys($otherKeys, $attempt);
				if ($result !== null) {
					$this->keepOtherKeys($otherKeys);
					return $result[0];
				}
			}
		} finally {
			$this->isTryingOtherKeys = false;
		}
		throw $reason;
	}

	/**
	 * @return array|null das Ergebnis von $attempt, null, wenn es eine Ausnahme gab
	 */
	private function attemptWithKeys(string $otherKeys, callable $attempt): ?array {
		$this->otherKeys = $otherKeys;
		try {
			return [$attempt()];
		} catch (\Exception $e) {
			return null;
		} finally {
			$this->otherKeys = null;
		}
	}

	private function findOtherKeys($path = null, $encryptionModuleId = ''): \Generator {
		if ($path === null) {
			return;
		}
		foreach ($this->getOtherKeySets($this->getPathToKeys($path)) as $folder) {
			if (\strpos(\basename($folder), $encryptionModuleId . '.') === 0) {
				yield $folder;
			}
		}
		foreach ($this->getFormerPathsToKeys($path, true) as $formerPath) {
			foreach ($this->getSubFolders($formerPath) as $folder) {
				if (\strpos(\basename($folder) . '.', $encryptionModuleId . '.') === 0) {
					yield $folder;
				}
			}
		}
	}

	/**
	 * Schlüssel aus einem fremden Bereich dorthin übernehmen, wo sie hingehören: Sonst verschwänden sie mit dem Konto,
	 * dem der Bereich gehört.
	 */
	private function keepOtherKeys(string $otherKeys) {
		$targetPath = $this->getPathToKeys($this->requestedKeys[0]);
		if (\strpos($otherKeys, $targetPath) === 0) {
			return;
		}
		try {
			$this->addKeySet($otherKeys, $targetPath);
		} catch (\Exception $e) {
			// die Datei ist lesbar, das nächste Mal klappt es vielleicht
			\OC::$server->getLogger()->logException($e, ['app' => 'core']);
		}
	}

	/**
	 * @inheritdoc
	 */
	public function getSystemUserKey($keyId, $encryptionModuleId) {
		$path = $this->constructUserKeyPath($encryptionModuleId, $keyId, null);
		return $this->getKey($path);
	}

	/**
	 * @inheritdoc
	 */
	public function setUserKey($uid, $keyId, $key, $encryptionModuleId) {
		$path = $this->constructUserKeyPath($encryptionModuleId, $keyId, $uid);
		return $this->setKey($path, $key);
	}

	/**
	 * @inheritdoc
	 */
	public function setFileKey($path, $keyId, $key, $encryptionModuleId) {
		$keyDir = $this->getFileKeyDir($encryptionModuleId, $path);
		if (!$this->setKey($keyDir . $keyId, $key)) {
			// Kein Modul prüft das Ergebnis. Der Upload gälte als gelungen, aber ohne den Schlüssel
			// könnte die Datei niemand mehr öffnen. Den Pfad bekäme auch der Besucher eines Links zu sehen.
			throw new \RuntimeException('Could not store the encryption key of the file');
		}
		return true;
	}

	/**
	 * @inheritdoc
	 */
	public function setSystemUserKey($keyId, $key, $encryptionModuleId) {
		$path = $this->constructUserKeyPath($encryptionModuleId, $keyId, null);
		return $this->setKey($path, $key);
	}

	/**
	 * @inheritdoc
	 */
	public function deleteUserKey($uid, $keyId, $encryptionModuleId) {
		try {
			$path = $this->constructUserKeyPath($encryptionModuleId, $keyId, $uid);
			return !$this->view->file_exists($path) || $this->view->unlink($path);
		} catch (NoUserException $e) {
			// this exception can come from initMountPoints() from setupUserMounts()
			// for a deleted user.
			//
			// It means, that:
			// - we are not running in alternative storage mode because we don't call
			// initMountPoints() in that mode
			// - the keys were in the user's home but since the user was deleted, the
			// user's home is gone and so are the keys
			//
			// So there is nothing to do, just ignore.
			return true;
		}
	}

	/**
	 * @inheritdoc
	 */
	public function deleteFileKey($path, $keyId, $encryptionModuleId) {
		$keyDir = $this->getFileKeyDir($encryptionModuleId, $path);
		return !$this->view->file_exists($keyDir . $keyId) || $this->view->unlink($keyDir . $keyId);
	}

	/**
	 * Die Verschlüsselungsmodule tauschen so ihre Schlüssel aus, die weiteren für denselben Pfad bleiben.
	 *
	 * @inheritdoc
	 */
	public function deleteAllFileKeys($path) {
		$keyDir = $this->getFileKeyDir('', $path);
		if (!$this->view->file_exists($keyDir) || $this->mustKeepKeys($path)) {
			return true;
		}
		if ($this->getOtherKeySets($keyDir) === []) {
			return $this->view->deleteAll($keyDir);
		}
		$result = true;
		foreach ($this->getUsualKeySets($keyDir) as $folder) {
			$result = $this->view->deleteAll($folder) && $result;
		}
		return $result;
	}

	/**
	 * Eine Datei oder ein Ordner ist gelöscht oder heißt jetzt anders: alle Schlüssel für den alten Pfad entfernen, es
	 * sei denn, dort liegen auch die anderer Dateien.
	 *
	 * @param string $path relative to data/
	 * @return bool
	 */
	public function removeKeys($path) {
		$keyDir = $this->getPathToKeys($path);
		return !$this->view->file_exists($keyDir) || $this->mustKeepKeys($path) || $this->view->deleteAll($keyDir);
	}

	/**
	 * @inheritdoc
	 */
	public function deleteSystemUserKey($keyId, $encryptionModuleId) {
		$path = $this->constructUserKeyPath($encryptionModuleId, $keyId, null);
		return !$this->view->file_exists($path) || $this->view->unlink($path);
	}

	/**
	 * @inheritdoc
	 */

	public function deleteAltUserStorageKeys($uid) {
		if (\OC::$server->getEncryptionManager()->isEnabled()) {
			/**
			 * If the key storage is not the default
			 * location, then we need to remove the keys
			 * in the alternate key location
			 */
			$keyStorageRoot = $this->util->getKeyStorageRoot();
			if ($keyStorageRoot !== '') {
				$this->view->rmdir($keyStorageRoot . '/' . $uid);
				return true;
			}

			return false;
		}
		return false;
	}

	/**
	 * construct path to users key
	 *
	 * @param string $encryptionModuleId
	 * @param string $keyId
	 * @param string $uid
	 * @return string
	 */
	protected function constructUserKeyPath($encryptionModuleId, $keyId, $uid) {
		if ($uid === null) {
			$path = $this->root_dir . '/' . $this->encryption_base_dir . '/' . $encryptionModuleId . '/' . $keyId;
		} else {
			$this->setupUserMounts($uid);
			$path = $this->root_dir . '/' . $uid . $this->encryption_base_dir . '/'
				. $encryptionModuleId . '/' . $uid . '.' . $keyId;
		}

		return \OC\Files\Filesystem::normalizePath($path);
	}

	/**
	 * read key from hard disk
	 *
	 * @param string $path to key
	 * @return string
	 */
	private function getKey($path) {
		$key = '';

		if ($this->view->file_exists($path)) {
			if (isset($this->keyCache[$path])) {
				$key =  $this->keyCache[$path];
			} else {
				$key = $this->view->file_get_contents($path);
				if (!\is_string($key)) {
					// Ein leerer Schlüssel hieße für die Module „gibt es noch nicht“: Sie legten einen neuen an
					// und überschrieben damit den einzigen, der die vorhandenen Dateien öffnet
					throw new \RuntimeException('Could not read an encryption key');
				}
				$this->keyCache[$path] = $key;
			}
		}

		return $key;
	}

	/**
	 * write key to disk
	 *
	 *
	 * @param string $path path to key directory
	 * @param string $key key
	 * @return bool
	 */
	private function setKey($path, $key) {
		$this->keySetPreparation(\dirname($path));

		// Überschrieben wäre der alte Schlüssel sofort weg. Ist die Platte voll, käme der neue
		// nicht nach, und niemand könnte die Datei je wieder öffnen.
		$temporaryPath = $path . '.ocTransferId' . \random_int(0, \mt_getrandmax()) . '.part';
		$result = $this->view->file_put_contents($temporaryPath, $key);

		// Speicher mit eingeschränkten Rechten (öffentliche Links) melden nur true statt der Anzahl
		$isStored = $key !== '' && ($result === true || $result === \strlen($key));
		if ($isStored && $this->view->rename($temporaryPath, $path)) {
			$this->keyCache[$path] = $key;
			return true;
		}

		if ($this->view->file_exists($temporaryPath)) {
			$this->view->unlink($temporaryPath);
		}
		return false;
	}

	/**
	 * get path to key folder for a given file
	 *
	 * @param string $encryptionModuleId
	 * @param string $path path to the file, relative to data/
	 * @return string
	 */
	private function getFileKeyDir($encryptionModuleId, $path) {
		return Filesystem::normalizePath($this->getPathToKeys($path) . $encryptionModuleId . '/', false);
	}

	/**
	 * move keys, only those the encryption modules work with. Further keys for the same path stay where they are
	 *
	 * @param string $source
	 * @param string $target
	 * @return boolean
	 */
	public function renameKeys($source, $target) {
		$this->keyCache = [];
		$sourcePath = $this->getPathToKeys($source);
		$targetPath = $this->getPathToKeys($target);

		if ($this->view->file_exists($sourcePath)) {
			if ($this->getOtherKeySets($sourcePath) !== [] || $this->getOtherKeySets($targetPath) !== []) {
				return $this->renameUsualKeys($sourcePath, $targetPath);
			}
			$this->keySetPreparation(\dirname($targetPath));
			return $this->view->rename($sourcePath, $targetPath);
		}

		return true;
	}

	private function renameUsualKeys($sourcePath, $targetPath) {
		foreach ($this->getUsualKeySets($sourcePath) as $folder) {
			$this->keySetPreparation(\rtrim($targetPath, '/'));
			if (!$this->replaceKeys($folder, $targetPath . \basename($folder) . '/')) {
				return false;
			}
			$this->view->deleteAll($folder);
		}
		if ($this->getSubFolders($sourcePath) === []) {
			$this->view->deleteAll($sourcePath);
		}
		return true;
	}

	/**
	 * copy keys if a file was renamed
	 *
	 * Gehören die Schlüssel am Ziel womöglich zu einer anderen Datei mit demselben Pfad, bleiben sie stehen, und die der
	 * umbenannten Datei kommen daneben. Verdrängt, ließe sich die andere nie wieder öffnen.
	 *
	 * @param string $source
	 * @param string $target
	 * @return boolean
	 */
	public function copyKeys($source, $target) {
		$this->keyCache = [];
		$sourcePath = $this->getPathToKeys($source);
		$targetPath = $this->getPathToKeys($target);
		$result = true;

		if ($this->view->file_exists($sourcePath)) {
			if ($this->mustKeepKeys($source) || $this->mustKeepKeys($target)) {
				$result = $this->addKeys($sourcePath, $targetPath, $source);
			} else {
				$this->keySetPreparation(\dirname($targetPath));
				$result = $this->view->file_exists($targetPath)
					? $this->replaceKeys($sourcePath, $targetPath)
					: $this->view->copy($sourcePath, $targetPath);
			}
		}

		if ($result && !$this->isTemporary($source)) {
			foreach ($this->getFormerPathsToKeys($source) as $formerPath) {
				$result = $this->addKeys($formerPath, $targetPath, $source) && $result;
			}
		}

		return $result;
	}

	/**
	 * Ein externer Speicher bekommt einen anderen Namen oder kommt in einen anderen Ordner. Seine Schlüssel liegen unter
	 * dem Namen, dort fände sie danach niemand mehr. Die alten bleiben: Unter dem alten Namen kann es noch einen Speicher
	 * oder einen Ordner geben.
	 *
	 * @param string|null $uid Benutzer, der den Speicher selbst eingehängt hat, null beim Administrator
	 * @param string $oldName with leading '/'
	 * @param string $newName with leading '/'
	 * @return bool
	 */
	public function copyMountPointKeys($uid, $oldName, $newName) {
		return $this->addKeys($this->getKeyPath($uid, '/files' . $oldName), $this->getKeyPath($uid, '/files' . $newName));
	}

	/**
	 * Schlüssel hinzufügen, ohne vorhandene zu verdrängen.
	 *
	 * @param string $sourcePath
	 * @param string $targetPath
	 * @param string|null $file die Datei oder der Ordner dazu, relative to data/. Von einem Ordner kommen nur die Schlüssel
	 *                          der Dateien mit, die es darin gibt: In den gemeinsamen Bereichen liegen unter seinem Pfad
	 *                          auch die aus gleichnamigen Ordnern anderer Benutzer.
	 * @return bool
	 */
	private function addKeys($sourcePath, $targetPath, $file = null) {
		$result = true;
		$existingNames = null;
		foreach ($this->getSubFolders($sourcePath) as $folder) {
			if ($this->isKeySet($folder)) {
				$result = $this->addKeySet($folder, $targetPath, $file) && $result;
				continue;
			}
			$name = \basename($folder);
			if ($file !== null) {
				$existingNames ??= $this->getNamesInFolder($file);
				if (!isset($existingNames[\OC_Util::normalizeUnicode($name)])) {
					continue;
				}
			}
			$result = $this->addKeys($folder, $targetPath . $name . '/', $file === null ? null : $file . '/' . $name) && $result;
		}
		return $result;
	}

	/**
	 * @param string $sourcePath Ordner mit den Schlüsseln eines Verschlüsselungsmoduls
	 * @param string $targetPath Schlüsselordner der Zieldatei
	 * @param string|null $file
	 * @return bool
	 */
	private function addKeySet($sourcePath, $targetPath, $file = null) {
		$module = \preg_replace(self::OTHER_KEYS, '', \basename($sourcePath));
		$fingerprint = $this->getFingerprint($sourcePath);
		$usualPath = $targetPath . $module . '/';
		if (!$this->view->file_exists($usualPath)) {
			$this->keySetPreparation(\rtrim($targetPath, '/'));
			return $this->view->copy($sourcePath, $usualPath);
		}
		if ($fingerprint === $this->getFingerprint($usualPath)) {
			return true;
		}
		if ($file !== null && OC_Util::stripPartialFileExtension($file) !== $file) {
			// Die Verschlüsselungs-App verpackt den Schlüssel bis 3.0.4 bei jedem Speichern neu. Unter eigenem Namen
			// käme jedes Mal ein weiterer dazu.
			$fingerprint = \md5('upload ' . $this->util->getUidAndFilename($file)[0]);
		}
		return $this->replaceKeys($sourcePath, $targetPath . $module . '.other-' . \substr($fingerprint, 0, 12) . '/');
	}

	private function getFingerprint($path): string {
		$keys = [];
		$handle = $this->view->opendir($path);
		while (\is_resource($handle) && ($name = \readdir($handle)) !== false) {
			if (!Filesystem::isIgnoredDir($name)) {
				$keys[$name] = \md5((string)$this->view->file_get_contents($path . $name));
			}
		}
		\ksort($keys);
		return \md5(\serialize($keys));
	}

	/**
	 * Liegen unter diesem Pfad auch Schlüssel anderer Dateien?
	 *
	 * @param string $path relative to data/
	 * @return bool
	 */
	private function mustKeepKeys($path) {
		if ($this->isTemporary($path)) {
			return false;
		}
		list($owner, $filename) = $this->util->getUidAndFilename($path);
		return $this->util->isPathAmbiguous($filename, $owner) || $this->util->containsPersonalMount('/' . $owner . $filename);
	}

	/**
	 * Zwischendatei eines Uploads oder Schlüssel, die gerade ausgetauscht werden: Den Namen gibt es kein zweites Mal.
	 */
	private function isTemporary($path): bool {
		return OC_Util::stripPartialFileExtension($path) !== $path || \preg_match('/\.keys\d+\.old$/', $path) === 1;
	}

	/**
	 * @param string $path relative to data/
	 * @param bool $includeRecipients
	 * @return \Generator vorhandene Schlüsselordner in den Bereichen, in denen frühere Versionen sie abgelegt haben können
	 */
	private function getFormerPathsToKeys($path, $includeRecipients = false): \Generator {
		$filename = $this->util->getUidAndFilename($path)[1];
		foreach ($this->util->getFormerKeyOwners($path, $this->currentUser, $includeRecipients) as $owner) {
			try {
				$folder = $this->getKeyPath($owner, $filename);
			} catch (NoUserException $e) {
				continue;
			}
			if ($this->view->file_exists($folder)) {
				yield $folder;
			}
		}
	}

	/**
	 * @return string[] sortiert, die üblichen Schlüssel eines Verschlüsselungsmoduls stehen vor seinen weiteren
	 */
	private function getSubFolders($path): array {
		$folders = [];
		$handle = $this->view->is_dir($path) ? $this->view->opendir($path) : false;
		while (\is_resource($handle) && ($name = \readdir($handle)) !== false) {
			if (!Filesystem::isIgnoredDir($name) && $this->view->is_dir($path . $name)) {
				$folders[] = $path . $name . '/';
			}
		}
		\usort($folders, static function ($a, $b) {
			return \strcmp(\rtrim($a, '/'), \rtrim($b, '/'));
		});
		return $folders;
	}

	private function getOtherKeySets($path): array {
		return \array_filter($this->getSubFolders($path), static function ($folder) {
			return \preg_match(self::OTHER_KEYS, \rtrim($folder, '/')) === 1;
		});
	}

	private function getUsualKeySets($path): array {
		return \array_filter($this->getSubFolders($path), static function ($folder) {
			return \preg_match(self::OTHER_KEYS, \rtrim($folder, '/')) !== 1;
		});
	}

	/**
	 * Schlüssel stecken als Dateien in Ordnern, die nach ihrem Verschlüsselungsmodul heißen. Alle Ordner darüber gehören
	 * zum Pfad der Datei und enthalten nur Ordner.
	 */
	private function isKeySet($path): bool {
		$handle = $this->view->opendir($path);
		while (\is_resource($handle) && ($name = \readdir($handle)) !== false) {
			if (!Filesystem::isIgnoredDir($name)) {
				return !$this->view->is_dir($path . $name);
			}
		}
		return false;
	}

	/**
	 * @param string $folder relative to data/
	 * @return array Namen der Dateien und Ordner darin als Schlüssel
	 */
	private function getNamesInFolder($folder): array {
		list($storage, $internalPath) = $this->view->resolvePath($folder);
		if (!$storage->is_dir($internalPath)) {
			return [];
		}
		$names = [];
		$handle = $storage->opendir($internalPath);
		if (!\is_resource($handle)) {
			throw new \RuntimeException('Could not read the content of a folder');
		}
		while (($name = \readdir($handle)) !== false) {
			$names[\OC_Util::normalizeUnicode($name)] = true;
		}
		return $names;
	}

	/**
	 * Die Schlüssel einer vorhandenen Datei durch Kopien anderer ersetzen. copy() löscht das Ziel, bevor es
	 * schreibt – bei voller Platte verlöre die Datei ihre Schlüssel, ohne neue zu bekommen.
	 *
	 * @param string $sourcePath
	 * @param string $targetPath
	 * @return bool
	 */
	private function replaceKeys($sourcePath, $targetPath) {
		// Lange Dateinamen gekürzt, mehr als 255 Zeichen nimmt kein Dateisystem
		$name = \mb_strcut(OC_Util::basename($targetPath), 0, 200, 'UTF-8');
		$prefix = \dirname($targetPath) . '/' . $name . '.keys' . \random_int(0, \mt_getrandmax());
		$newPath = $prefix . '.new/';
		$oldPath = $prefix . '.old/';
		$exists = $this->view->file_exists($targetPath);

		if ($this->view->copy($sourcePath, $newPath) && (!$exists || $this->view->rename($targetPath, $oldPath))) {
			if ($this->view->rename($newPath, $targetPath)) {
				if ($exists) {
					$this->view->deleteAll($oldPath);
				}
				return true;
			}
			if ($exists) {
				$this->view->rename($oldPath, $targetPath);
			}
		}

		if ($this->view->file_exists($newPath)) {
			$this->view->deleteAll($newPath);
		}
		return false;
	}

	/**
	 * get system wide path and detect mount points
	 *
	 * @param string $path
	 * @return string
	 */
	protected function getPathToKeys($path) {
		list($owner, $relativePath) = $this->util->getUidAndFilename($path);
		$systemWideMountPoint = $this->util->isSystemWideMountPoint($relativePath, $owner);

		return $this->getKeyPath($systemWideMountPoint ? null : $owner, $relativePath);
	}

	/**
	 * @param string|null $owner Benutzer, null für den gemeinsamen Bereich der Speicher, die der Administrator eingehängt hat
	 * @param string $relativePath with leading '/'
	 * @return string
	 */
	private function getKeyPath($owner, $relativePath) {
		if ($owner === null) {
			// in case of system wide mount points the keys are stored directly in the data directory
			$path = $this->root_dir . '/' . $this->keys_base_dir . $relativePath . '/';
		} else {
			$this->setupUserMounts($owner);
			$path = $this->root_dir . '/' . $owner . $this->keys_base_dir . $relativePath . '/';
		}

		return Filesystem::normalizePath($path, false);
	}

	/**
	 * Make preparations to filesystem for saving a key file
	 *
	 * @param string $path relative to the views root
	 */
	protected function keySetPreparation($path) {
		// If the file resides within a subdirectory, create it
		if (!$this->view->file_exists($path)) {
			$sub_dirs = \explode('/', \ltrim($path, '/'));
			$dir = '';
			foreach ($sub_dirs as $sub_dir) {
				$dir .= '/' . $sub_dir;
				if (!$this->view->is_dir($dir)) {
					$this->view->mkdir($dir);
				}
			}
		}
	}

	/**
	 * Setup the mounts of the given user if different than
	 * the current user.
	 *
	 * This is needed because in many cases the keys are stored
	 * within the user's home storage.
	 *
	 * @param string $uid user id
	 */
	protected function setupUserMounts($uid) {
		if ($this->root_dir !== '') {
			// this means that the keys are stored outside of the user's homes,
			// so we don't need to mount anything
			return;
		}
		if ($uid !== null && $uid !== '' && $uid !== $this->currentUser) {
			\OC\Files\Filesystem::initMountPoints($uid);
		}
	}
}
