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

namespace OC\Files\Storage;

use Icewind\Streams\CallbackWrapper;
use OC\Files\Storage\Wrapper\Wrapper;
use OC\Files\Stream\Close;
use OCP\Files\Storage as IStorage;
use OCP\Files\StorageNotAvailableException;

/**
 * Kopiert den Inhalt einer Datei in einen anderen Speicher – ganz oder gar nicht.
 *
 * Beim Verschieben wird das Original gelöscht, sobald die Kopie als gelungen gilt. Eine abgerissene
 * Verbindung sieht beim Lesen aber genauso aus wie das Ende der Datei, deshalb zählt hier nicht nur
 * das Ergebnis des Kopierens, sondern auch, ob die Datei vollständig angekommen ist.
 */
class FileTransfer {
	/**
	 * @param IStorage $sourceStorage
	 * @param string $sourcePath
	 * @param IStorage $targetStorage
	 * @param string $targetPath
	 * @return bool false, wenn der Inhalt nicht vollständig übertragen werden konnte; am Ziel bleibt
	 *         dann nichts Halbes liegen
	 * @throws \Exception wenn einer der Speicher den Fehler selbst meldet
	 */
	public static function copy(IStorage $sourceStorage, $sourcePath, IStorage $targetStorage, $targetPath): bool {
		$source = $sourceStorage->fopen($sourcePath, 'r');
		if (!\is_resource($source)) {
			self::logUnreadable($sourcePath);
			return false;
		}
		$target = null;
		try {
			$target = $targetStorage->fopen($targetPath, 'w');
			if (!\is_resource($target)) {
				return false;
			}
			list($count, $result) = \OC_Helper::streamCopy($source, $target);
			if ($result && self::isComplete($sourceStorage, $sourcePath, $count)) {
				// Speicher ohne Zwischendatei (S3, Google Drive, andere Server) laden erst hier hoch
				\fclose($target);
				return true;
			}
			return false;
		} finally {
			\fclose($source);
			if (\is_resource($target)) {
				Close::discard($target);
				if ($targetStorage->usePartFile()) {
					// direkt in die Datei geschrieben: den halben Inhalt wieder entfernen
					$targetStorage->unlink($targetPath);
					// delete cache entry that was created by fopen
					$targetStorage->getCache()->remove($targetPath);
				}
			}
		}
	}

	/**
	 * Wer einen Ordner verschiebt oder löscht, erfährt nur, dass es nicht ging. Welche Datei darin der
	 * Grund ist, muss sich nachlesen lassen.
	 *
	 * @param string $path
	 */
	public static function logUnreadable($path) {
		\OC::$server->getLogger()->error("\"$path\" could not be opened for reading, so it was not copied", ['app' => 'core']);
	}

	/**
	 * Für Kopien, bei denen jemand anders den Inhalt weiterreicht (WebDAV COPY): Reißt die Quelle
	 * mittendrin ab, scheitert das Lesen mit einer Ausnahme, statt wie am Dateiende nur aufzuhören.
	 *
	 * @param resource $stream mit fopen() geöffneter Inhalt der Datei
	 * @param IStorage $sourceStorage
	 * @param string $sourcePath
	 * @return resource
	 */
	public static function failOnEarlyEnd($stream, IStorage $sourceStorage, $sourcePath) {
		$count = 0;
		return CallbackWrapper::wrap($stream, static function ($bytes) use ($stream, $sourceStorage, $sourcePath, &$count) {
			$count += $bytes;
			if (\feof($stream) && !self::isComplete($sourceStorage, $sourcePath, $count)) {
				throw new StorageNotAvailableException('Reading the source file ended early');
			}
		});
	}

	/**
	 * Weniger als die angegebene Größe heißt abgerissen. Mehr kommt vor, etwa wenn eine Datei so
	 * kopiert wird, wie sie verschlüsselt auf der Platte liegt.
	 */
	private static function isComplete(IStorage $sourceStorage, $sourcePath, int $count): bool {
		$innerStorage = $sourceStorage;
		while ($innerStorage instanceof Wrapper) {
			$innerStorage = $innerStorage->getWrapperStorage();
		}
		if ($innerStorage->isLocal()) {
			// von der eigenen Platte reißt nichts ab
			return true;
		}
		$size = $sourceStorage->filesize($sourcePath);
		if (!\is_numeric($size) || $count >= $size) {
			return true;
		}
		if (!empty($sourceStorage->stat($sourcePath)['exported'])) {
			// der Inhalt entsteht erst beim Abruf, wie lang er wird, steht vorher nirgends
			return true;
		}
		\OC::$server->getLogger()->error(
			"Reading \"$sourcePath\" ended after $count of $size bytes, the incomplete copy is discarded",
			['app' => 'core']
		);
		return false;
	}
}
