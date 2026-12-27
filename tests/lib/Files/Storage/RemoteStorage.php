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
 */

namespace Test\Files\Storage;

use OC\Files\Storage\CommonTest as CommonStorage;
use OC\Files\Stream\Close;
use OC\Files\Stream\Quota;

/**
 * Verhält sich wie ein Speicher am anderen Ende einer Leitung, und zwar auch dann, wenn etwas schiefgeht.
 */
class RemoteStorage extends CommonStorage {
	/**
	 * @var bool false: wie S3, Google Drive und Freigaben anderer Server. Geschriebenes sammelt sich in
	 *      einer lokalen Datei und wird erst beim Schließen übernommen
	 */
	public $partFiles = true;

	/** @var \Exception|null Fehler, mit dem das Übernehmen scheitert */
	public $commitError;

	/** @var array<string, int> Pfad => Zahl der Bytes, nach denen das Lesen abreißt */
	public $tornReads = [];

	/** @var string[] Dateien und Ordner, die sich nicht öffnen lassen */
	public $unreadable = [];

	/** @var string[] Dateien, die sich nicht überschreiben lassen */
	public $unwritable = [];

	/** @var int|null so viele Bytes passen noch in eine Datei, null für beliebig viele */
	public $room;

	/** @var string[] Dateien, die sich nicht löschen lassen */
	public $undeletable = [];

	public function __construct($params = []) {
		$params['datadir'] = \OC::$server->getTempManager()->getTemporaryFolder();
		parent::__construct($params);
	}

	public function usePartFile() {
		return $this->partFiles;
	}

	public function opendir($path) {
		return \in_array($path, $this->unreadable, true) ? false : parent::opendir($path);
	}

	public function fopen($path, $mode) {
		if (\in_array($path, $this->unreadable, true)) {
			return false;
		}
		if ($mode[0] === 'r') {
			$source = parent::fopen($path, $mode);
			// Eine abgerissene Leitung meldet PHP nicht als Fehler, es kommt nur nichts mehr
			return isset($this->tornReads[$path]) ? $this->tear($source, $this->tornReads[$path]) : $source;
		}
		if (\in_array($path, $this->unwritable, true)) {
			return false;
		}
		if ($this->partFiles) {
			$target = parent::fopen($path, $mode);
			return $this->room === null ? $target : Quota::wrap($target, $this->room);
		}
		$tmpFile = \OC::$server->getTempManager()->getTemporaryFile();
		Close::registerCallback($tmpFile, function ($tmpFile) use ($path) {
			if ($this->commitError !== null) {
				throw $this->commitError;
			}
			$target = parent::fopen($path, 'w');
			\fwrite($target, \file_get_contents($tmpFile));
			\fclose($target);
		});
		return \fopen('close://' . $tmpFile, $mode);
	}

	public function unlink($path) {
		return !\in_array($path, $this->undeletable, true) && parent::unlink($path);
	}

	/**
	 * Wie bei SMB und SFTP: Eine vorhandene Datei wird vor dem Umbenennen gelöscht. Geht das nicht, etwa
	 * weil jemand sie geöffnet hat, bleibt alles, wie es ist.
	 */
	public function rename($path1, $path2) {
		if (\in_array($path2, $this->unwritable, true) || ($this->file_exists($path2) && !$this->remove($path2))) {
			return false;
		}
		return parent::rename($path1, $path2);
	}

	/**
	 * Wie bei SMB: Datei für Datei. Lässt sich eine nicht löschen, sind andere schon weg.
	 */
	public function rmdir($path) {
		if ($this->undeletable === []) {
			return parent::rmdir($path);
		}
		$result = true;
		$dir = parent::opendir($path);
		while (($name = \readdir($dir)) !== false) {
			if ($name !== '.' && $name !== '..') {
				$entry = \ltrim($path . '/' . $name, '/');
				$result = ($this->is_dir($entry) ? $this->rmdir($entry) : $this->unlink($entry)) && $result;
			}
		}
		\closedir($dir);
		return $result && parent::rmdir($path);
	}

	/**
	 * @param resource $source
	 * @return resource nur die ersten Bytes davon
	 */
	private function tear($source, int $length) {
		$stream = \fopen('php://temp', 'r+');
		\stream_copy_to_stream($source, $stream, $length);
		\fclose($source);
		\rewind($stream);
		return $stream;
	}
}
