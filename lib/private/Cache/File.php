<?php
/**
 * @author Joas Schilling <coding@schilljs.com>
 * @author Lukas Reschke <lukas@statuscode.ch>
 * @author Roeland Jago Douma <rullzer@owncloud.com>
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
 * Modified by BW-Tech GmbH on 2026-12-26.
 * Changes:
 *   - size of all entries, from the file cache and counted in the folder
 *   - allow chunk cache on public-link uploads
 */

namespace OC\Cache;

use OC\Files\Filesystem;
use OC\Files\View;
use OCP\ICache;
use OCP\Security\ISecureRandom;

class File implements ICache {
	/** @var View */
	protected $storage;

	/**
	 * Returns the cache storage for the logged in user
	 *
	 * @return \OC\Files\View cache storage
	 * @throws \OC\ForbiddenException
	 * @throws \OC\User\NoUserException
	 */
	protected function getStorage() {
		if (isset($this->storage)) {
			return $this->storage;
		}

		$uid = null;
		if (\OC_User::isLoggedIn()) {
			$uid = \OC::$server->getUserSession()->getUser()->getUID();
		} else {
			// Public / anonymous context (e.g. a chunked upload through a public
			// share link served by public.php/webdav): there is no login session,
			// but setupFS() has mounted the share owner's filesystem. Fall back to
			// that owner's cache so chunked uploads work on public links too. The
			// owner is derived from the server-mounted filesystem root (set from
			// the share token), never from client input.
			$root = Filesystem::getRoot();
			if (\is_string($root) && \preg_match('#^/([^/]+)/files(?:/|$)#', $root, $m)) {
				$uid = $m[1];
			}
		}

		if ($uid === null) {
			\OCP\Util::writeLog('core', 'Can\'t get cache storage, user not logged in', \OCP\Util::ERROR);
			throw new \OC\ForbiddenException('Can\t get cache storage, user not logged in');
		}

		$rootView = new View();
		Filesystem::initMountPoints($uid);
		if (!$rootView->file_exists('/' . $uid . '/cache')) {
			$rootView->mkdir('/' . $uid . '/cache');
		}
		$this->storage = new View('/' . $uid . '/cache');
		return $this->storage;
	}

	/**
	 * @param string $key
	 * @return mixed|null
	 * @throws \OC\ForbiddenException
	 */
	public function get($key) {
		$result = null;
		if ($this->hasKey($key)) {
			$storage = $this->getStorage();
			$result = $storage->file_get_contents($key);
		}
		return $result;
	}

	/**
	 * Returns the size of the stored/cached data
	 *
	 * @param string $key
	 * @return int
	 */
	public function size($key) {
		$result = 0;
		if ($this->hasKey($key)) {
			$storage = $this->getStorage();
			$result = $storage->filesize($key);
		}
		return $result;
	}

	/**
	 * @param string $key
	 * @param mixed $value
	 * @param int $ttl
	 * @return bool|mixed
	 * @throws \OC\ForbiddenException
	 */
	public function set($key, $value, $ttl = 0) {
		$storage = $this->getStorage();
		$result = false;
		// unique id to avoid chunk collision, just in case
		$uniqueId = \OC::$server->getSecureRandom()->generate(
			16,
			ISecureRandom::CHAR_DIGITS . ISecureRandom::CHAR_LOWER . ISecureRandom::CHAR_UPPER
		);

		// use part file to prevent hasKey() to find the key
		// while it is being written
		$keyPart = $key . '.' . $uniqueId . '.part';
		if ($storage and $storage->file_put_contents($keyPart, $value)) {
			if ($ttl === 0) {
				$ttl = 86400; // 60*60*24
			}
			$result = $storage->touch($keyPart, \time() + $ttl);
			$result &= $storage->rename($keyPart, $key);
		}
		return $result;
	}

	/**
	 * @param string $key
	 * @return bool
	 * @throws \OC\ForbiddenException
	 */
	public function hasKey($key) {
		$storage = $this->getStorage();
		if ($storage && $storage->is_file($key) && $storage->isReadable($key)) {
			return true;
		}
		return false;
	}

	/**
	 * Einträge, deren Schlüssel aus $prefix und einer Zahl besteht (z. B. die Chunks
	 * einer Übertragung), mit ihrer Größe. Liest das Verzeichnis einmal, statt jeden
	 * denkbaren Schlüssel einzeln abzufragen. Teil-Dateien laufender Schreibvorgänge
	 * (.part) und Zahlen mit führender Null zählen nicht.
	 *
	 * @param string $prefix
	 * @return array<int, int|float> Zahl hinter dem Präfix => Größe in Bytes
	 * @throws \OC\ForbiddenException
	 */
	public function getNumberedKeys($prefix) {
		// Die Namen im Ordner sind über die View immer NFC; der Präfix kann roh aus der URL kommen (macOS: NFD)
		$prefix = \OC_Util::normalizeUnicode($prefix);
		$storage = $this->getStorage();
		$result = [];
		if ($storage && $storage->is_dir('/')) {
			$dh = $storage->opendir('/');
			if (\is_resource($dh)) {
				$length = \strlen($prefix);
				while (($file = \readdir($dh)) !== false) {
					if (\strncmp($file, $prefix, $length) !== 0) {
						continue;
					}
					$number = \substr($file, $length);
					if (\preg_match('/^(0|[1-9][0-9]{0,8})$/', $number) === 1
						&& $storage->is_file($file) && $storage->isReadable($file)
					) {
						$size = $storage->filesize($file);
						$result[(int)$number] = \is_numeric($size) ? 0 + $size : 0;
					}
				}
				\closedir($dh);
			}
		}
		return $result;
	}

	/**
	 * Platz, den alle Einträge zusammen belegen.
	 *
	 * Ohne $recount kommt die Summe aus dem Datei-Cache: eine Abfrage statt eines
	 * Durchlaufs über den Ordner. Der Datei-Cache kennt aber nur, was über ihn
	 * geschrieben und gelöscht wurde. Mit $recount zählen die Dateien im Ordner
	 * selbst, auch Teil-Dateien laufender Schreibvorgänge (.part) - teurer, dafür
	 * unabhängig davon, ob am Server vorbei aufgeräumt wurde.
	 *
	 * @param bool $recount
	 * @return int|float Größe in Bytes
	 * @throws \OC\ForbiddenException
	 */
	public function getTotalSize($recount = false) {
		$storage = $this->getStorage();
		if (!$recount) {
			$info = $storage->getFileInfo('/', false);
			if ($info === false) {
				// den Ordner gibt es nicht
				return 0;
			}
			$size = $info->getSize();
			if (\is_numeric($size) && $size >= 0) {
				return 0 + $size;
			}
			// der Datei-Cache führt für den Ordner keine Summe: zählen
		}
		$total = 0;
		if ($storage->is_dir('/')) {
			$dh = $storage->opendir('/');
			if (\is_resource($dh)) {
				while (($file = \readdir($dh)) !== false) {
					if ($file !== '.' && $file !== '..') {
						$size = $storage->filesize('/' . $file);
						if (\is_numeric($size) && $size > 0) {
							$total += $size;
						}
					}
				}
				\closedir($dh);
			}
		}
		return $total;
	}

	/**
	 * @param string $key
	 * @return bool|mixed
	 * @throws \OC\ForbiddenException
	 */
	public function remove($key) {
		$storage = $this->getStorage();
		if (!$storage) {
			return false;
		}
		return $storage->unlink($key);
	}

	/**
	 * @param string $prefix
	 * @return bool
	 * @throws \OC\ForbiddenException
	 */
	public function clear($prefix = '') {
		$storage = $this->getStorage();
		if ($storage and $storage->is_dir('/')) {
			$dh = $storage->opendir('/');
			if (\is_resource($dh)) {
				while (($file = \readdir($dh)) !== false) {
					if ($file != '.' and $file != '..' and ($prefix === '' || \strpos($file, $prefix) === 0)) {
						$storage->unlink('/' . $file);
					}
				}
			}
		}
		return true;
	}

	/**
	 * Runs GC
	 * @throws \OC\ForbiddenException
	 */
	public function gc() {
		$storage = $this->getStorage();
		if ($storage and $storage->is_dir('/')) {
			// extra hour safety, in case of stray part chunks that take longer to write,
			// because touch() is only called after the chunk was finished
			$now = \time() - 3600;
			$dh = $storage->opendir('/');
			if (!\is_resource($dh)) {
				return null;
			}
			while (($file = \readdir($dh)) !== false) {
				if ($file != '.' and $file != '..') {
					try {
						$mtime = $storage->filemtime('/' . $file);
						if ($mtime < $now) {
							$storage->unlink('/' . $file);
						}
					} catch (\OCP\Lock\LockedException $e) {
						// ignore locked chunks
						\OC::$server->getLogger()->debug('Could not cleanup locked chunk "' . $file . '"', ['app' => 'core']);
					} catch (\OCP\Files\ForbiddenException $e) {
						\OC::$server->getLogger()->debug('Could not cleanup forbidden chunk "' . $file . '"', ['app' => 'core']);
					} catch (\OCP\Files\LockNotAcquiredException $e) {
						\OC::$server->getLogger()->debug('Could not cleanup locked chunk "' . $file . '"', ['app' => 'core']);
					}
				}
			}
		}
	}
}
