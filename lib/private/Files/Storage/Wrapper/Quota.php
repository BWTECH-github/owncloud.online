<?php
/**
 * @author Jörn Friedrich Dreyer <jfd@butonic.de>
 * @author Morris Jobke <hey@morrisjobke.de>
 * @author Robin Appelman <icewind@owncloud.com>
 * @author Robin McCorkell <robin@mccorkell.me.uk>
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
 *   - refuse content that does not fit before the existing file is emptied
 *   - overwriting a file gives its own space back
 *   - what the server stores next to the files, such as encryption keys, is not limited
 */

namespace OC\Files\Storage\Wrapper;

use OCP\Files\Cache\ICacheEntry;
use OCP\Files\FileInfo;
use OC\Files\Filesystem;
use OC_Util;

class Quota extends Wrapper {
	/**
	 * @var int $quota
	 */
	protected $quota;

	/**
	 * @var string $sizeRoot
	 */
	protected $sizeRoot;

	/** @var string $mountPoint */
	protected $mountPoint;

	/**
	 * @param array $parameters
	 */
	public function __construct($parameters) {
		parent::__construct($parameters);
		$this->quota = $parameters['quota'];
		$this->sizeRoot = isset($parameters['root']) ? $parameters['root'] : '';
		$this->mountPoint = $parameters['mountPoint'] ?? '';
	}

	/**
	 * @return int quota value
	 */
	public function getQuota() {
		return $this->quota;
	}

	/**
	 * @param string $path
	 * @param \OC\Files\Storage\Storage $storage
	 */
	protected function getSize($path, $storage = null) {
		if ($storage === null) {
			$cache = $this->getCache();
		} else {
			$cache = $storage->getCache();
		}
		$data = $cache->get($path);
		if ($data instanceof ICacheEntry and isset($data['size'])) {
			return $data['size'];
		} else {
			return FileInfo::SPACE_NOT_COMPUTED;
		}
	}

	/**
	 * Get free space as limited by the quota
	 *
	 * @param string $path
	 * @return int
	 */
	public function free_space($path) {
		if ($this->quota < 0) {
			return $this->storage->free_space($path);
		} else {
			$used = $this->getSize($this->sizeRoot);
			if ($used < 0) {
				return FileInfo::SPACE_NOT_COMPUTED;
			} else {
				$free = $this->storage->free_space($path);
				$quotaFree = \max($this->quota - $used, 0);
				// if free space is known
				if ($free >= 0) {
					$free = \min($free, $quotaFree);
				} else {
					$free = $quotaFree;
				}
				return $free;
			}
		}
	}

	/**
	 * Zum Kontingent zählen die Dateien und ihre Fassungen. Was der Server sonst im Home ablegt,
	 * begrenzt es nicht: Vorschaubilder, Teile von Uploads und vor allem Schlüssel, denn ohne sie
	 * ließen sich auch die vorhandenen Dateien nicht mehr öffnen.
	 *
	 * @param string $path
	 * @return bool
	 */
	private function isLimited($path) {
		$path = \ltrim($path, '/');
		return \strpos($path, 'files/') === 0 || \strpos($path, 'files_versions/') === 0;
	}

	/**
	 * @param int|float $size negative if it is not known
	 * @param int|float $released size of the file that is replaced, negative if there is none
	 * @return bool
	 */
	private function fits($size, $released = 0) {
		$free = $this->free_space('');
		return $free < 0 || $size <= $free + \max(0, $released);
	}

	/**
	 * see http://php.net/manual/en/function.file_put_contents.php
	 *
	 * @param string $path
	 * @param string $data
	 * @return bool
	 */
	public function file_put_contents($path, $data) {
		if ($this->isLimited($path) && !$this->fits(\strlen($data), $this->getSize($path))) {
			return false;
		}
		return $this->storage->file_put_contents($path, $data);
	}

	/**
	 * see http://php.net/manual/en/function.copy.php
	 *
	 * @param string $source
	 * @param string $target
	 * @return bool
	 */
	public function copy($source, $target) {
		if ($this->isLimited($target) && !$this->fits($this->getSize($source))) {
			return false;
		}
		return $this->storage->copy($source, $target);
	}

	/**
	 * see http://php.net/manual/en/function.fopen.php
	 *
	 * @param string $path
	 * @param string $mode
	 * @return resource
	 */
	public function fopen($path, $mode) {
		$source = $this->storage->fopen($path, $mode);
		// only apply quota for files, not metadata, trash or others
		if (!$source || $mode === 'r' || $mode === 'rb' || \strpos(\ltrim($path, '/'), 'files/') !== 0) {
			return $source;
		}

		$used = FileInfo::SPACE_NOT_COMPUTED;
		$free = $this->free_space('');
		// if it's a .part file, check if we're trying to overwrite a file
		if ($this->isPartFile($path)) {
			$strippedPath = OC_Util::stripPartialFileExtension($path);
			$used = $this->getSize($strippedPath);

			$view = new \OC\Files\View();
			$fullPath = Filesystem::normalizePath("{$this->mountPoint}/{$strippedPath}", true, true, true);

			$fInfo = $view->getFileInfo($fullPath);
			if ($fInfo && $fInfo->isShared()) {
				$free = $view->free_space($fullPath);
				$used = $fInfo->getSize();
			}
		} elseif ($mode[0] === 'w') {
			// Speicher ohne Zwischendatei: Mit dem neuen Inhalt entfällt der bisherige
			$used = $this->getSize($path);
		}

		if ($free < 0) {
			return $source;
		}
		if ($used >= 0) {
			// if we're overwriting a file, add the size of that file to the available space
			// so it's possible to overwrite in case the quota is limited
			$free += $used;
		}
		return \OC\Files\Stream\Quota::wrap($source, $free);
	}

	/**
	 * Checks whether the given path is a part file
	 *
	 * @param string $path Path that may identify a .part file
	 * @return string File path without .part extension
	 * @note this is needed for reusing keys
	 */
	private function isPartFile($path) {
		$extension = \pathinfo($path, PATHINFO_EXTENSION);

		return ($extension === 'part');
	}

	/**
	 * @param \OCP\Files\Storage $sourceStorage
	 * @param string $sourceInternalPath
	 * @param string $targetInternalPath
	 * @return bool
	 */
	public function copyFromStorage(\OCP\Files\Storage $sourceStorage, $sourceInternalPath, $targetInternalPath) {
		if ($this->isLimited($targetInternalPath) && !$this->fits($this->getSize($sourceInternalPath, $sourceStorage))) {
			return false;
		}
		return $this->storage->copyFromStorage($sourceStorage, $sourceInternalPath, $targetInternalPath);
	}

	/**
	 * @param \OCP\Files\Storage $sourceStorage
	 * @param string $sourceInternalPath
	 * @param string $targetInternalPath
	 * @return bool
	 */
	public function moveFromStorage(\OCP\Files\Storage $sourceStorage, $sourceInternalPath, $targetInternalPath) {
		// Hier zählt auch der Papierkorb: Was von einem anderen Speicher kommt, belegt neuen Platz
		$isKey = \strpos(\ltrim($targetInternalPath, '/'), 'files_encryption/') === 0;
		if (!$isKey && !$this->fits($this->getSize($sourceInternalPath, $sourceStorage))) {
			return false;
		}
		return $this->storage->moveFromStorage($sourceStorage, $sourceInternalPath, $targetInternalPath);
	}
}
