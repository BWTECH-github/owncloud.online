<?php
/**
 * @author Bart Visscher <bartv@thisnet.nl>
 * @author Felix Moeller <mail@felixmoeller.de>
 * @author Jörn Friedrich Dreyer <jfd@butonic.de>
 * @author Morris Jobke <hey@morrisjobke.de>
 * @author Robin Appelman <icewind@owncloud.com>
 * @author Roeland Jago Douma <rullzer@owncloud.com>
 * @author Thomas Müller <thomas.mueller@tmit.eu>
 * @author Thomas Tanghus <thomas@tanghus.net>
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
 *   - storages without part files: only hand over completely assembled files
 *   - chunk index and chunk count as integers, size of all pending chunks
 *   - make the chunked-upload transfer lock actually engage
 *   - enforce write hooks and serialise chunk accounting on chunked uploads
 *   - perf+fix(upload/ui): stabilise uploads, harden chunk assembly, UI + brand...
 *   - PHP 8.4 compatibility and owncloud.online design integration
 */

class OC_FileChunking {
	/**
	 * Wie oft versucht wird, den Übertragungs-Lock für die Größen-Buchhaltung zu
	 * bekommen, und wie lange dazwischen gewartet wird. Bewusst knapp gehalten:
	 * der geschützte Abschnitt ist reine Buchhaltung von Mikrosekunden-Dauer, und
	 * wer den Lock nicht bekommt, verwirft nur die Zwischensumme statt zu warten.
	 */
	private const LOCK_ATTEMPTS = 5;
	private const LOCK_RETRY_USEC = 20000; // 20 ms

	/**
	 * Höchstzahl der Chunks einer Übertragung. chunkcount steht im Dateinamen der
	 * URL und ist damit Eingabe des Aufrufers, über öffentliche Ordnerlinks auch
	 * ohne Anmeldung. 100.000 Chunks reichen bei den 10 MiB der Weboberfläche für
	 * rund 1 TB.
	 */
	public const MAX_CHUNK_COUNT = 100000;

	protected $info;
	protected $cache;

	/**
	 * TTL of chunks
	 *
	 * @var int
	 */
	protected $ttl;

	public static function isWebdavChunk() {
		if (isset($_SERVER['HTTP_OC_CHUNKED'])) {
			return true;
		}
		return false;
	}

	/**
	 * Zerlegt einen Chunk-Namen <name>-chunking-<transferid>-<chunkcount>-<index>.
	 *
	 * Liefert ein leeres Array, wenn der Name kein gültiger Chunk-Name ist: ohne
	 * Chunk-Muster, chunkcount 0 oder über MAX_CHUNK_COUNT, index nicht kleiner als
	 * chunkcount. Die Längenprüfung vor dem Umwandeln verhindert, dass riesige
	 * Ziffernfolgen als float durchrutschen.
	 *
	 * chunkcount und index kommen als Ganzzahl zurück. Der Index wird Teil des
	 * Dateinamens im Zwischenspeicher: Mit führenden Nullen ("01", "001") entstand
	 * aus demselben Chunk jedes Mal eine weitere Datei, die beim Zählen der
	 * Übertragung fehlte und nie zusammengesetzt wurde.
	 *
	 * @param string $name
	 * @return array
	 */
	public static function decodeName($name) {
		\preg_match('/(?P<name>.*)-chunking-(?P<transferid>\d+)-(?P<chunkcount>\d+)-(?P<index>\d+)/', $name, $matches);
		if (!isset($matches['chunkcount'], $matches['index'])) {
			return [];
		}
		$count = \ltrim($matches['chunkcount'], '0');
		$index = \ltrim($matches['index'], '0');
		if ($count === '' || \strlen($count) > 6 || (int)$count > self::MAX_CHUNK_COUNT
			|| \strlen($index) > 6 || (int)$index >= (int)$count
		) {
			return [];
		}
		$matches['chunkcount'] = (int)$count;
		$matches['index'] = (int)$index;
		return $matches;
	}

	/**
	 * @param string[] $info
	 */
	public function __construct($info) {
		$this->info = $info;
		$this->ttl = \OC::$server->getConfig()->getSystemValue('cache_chunk_gc_ttl', 86400);
	}

	public function getPrefix() {
		$name = $this->info['name'];
		$transferid = $this->info['transferid'];

		return $name.'-chunking-'.$transferid.'-';
	}

	protected function getCache() {
		if (!isset($this->cache)) {
			$this->cache = new \OC\Cache\File();
		}
		return $this->cache;
	}

	/**
	 * Stores the given $data under the given $key - the number of stored bytes is returned
	 *
	 * @param string $index
	 * @param resource $data
	 * @return int
	 */
	public function store($index, $data) {
		$cache = $this->getCache();
		$name = $this->getPrefix().$index;

		// Der Abschnitt "alte Größe lesen → Chunk schreiben → Zwischensumme
		// fortschreiben" wird pro Übertragung serialisiert. Ohne das lesen zwei
		// gleichzeitig eintreffende Chunks DERSELBEN Übertragung denselben
		// Ausgangswert und eines der beiden Updates geht verloren — OC\Cache\File
		// ist dateisystembasiert und kann nicht atomar inkrementieren. Die
		// Zwischensumme wäre dann zu klein und mit ihr der Quota-Check im
		// QuotaPlugin, das getCurrentSize() vor jedem Chunk-PUT auswertet.
		//
		// Der Lock ist auf name+transferid gekeyt: nur Chunks derselben
		// Übertragung warten aufeinander, parallele Uploads verschiedener
		// Dateien oder Nutzer bleiben unbeeinflusst.
		$locked = $this->acquireTransferLock();
		try {
			// bei Retries desselben Chunks die alte Größe aus der Zwischensumme herausrechnen
			$oldSize = $cache->size($name);
			$cache->set($name, $data, $this->ttl);
			$size = $cache->size($name);

			if ($locked) {
				$this->updateCachedTotalSize($size - $oldSize);
			} else {
				// Ohne Serialisierung darf die Zwischensumme nicht inkrementell
				// fortgeschrieben werden — sie wird verworfen und beim nächsten
				// getCurrentSize() exakt neu gezählt. Lieber einmal langsamer als
				// dauerhaft zu niedrig (und damit die Quota unterlaufen).
				$this->invalidateCachedTotalSize();
			}
		} finally {
			if ($locked) {
				$this->releaseTransferLock();
			}
		}

		return $size;
	}

	/**
	 * Lock-Key dieser Übertragung (name + transferid), bewusst nicht global.
	 *
	 * Der variable Anteil wird gehasht, damit der Schlüssel eine feste Länge hat:
	 * DBLockingProvider und MemcacheLockingProvider lehnen Schlüssel über 64
	 * Zeichen ab. Aus dem rohen Präfix ('<name>-chunking-<transferid>-') würde ein
	 * längerer Dateiname den Schlüssel über diese Grenze treiben, das Sperren
	 * schlüge dann für genau die großen Uploads fehl, die es schützen soll.
	 *
	 * @return string
	 */
	private function getTransferLockKey() {
		return 'chunked-upload::' . \md5($this->getPrefix());
	}

	/**
	 * Kurzer exklusiver Lock um die Größen-Buchhaltung. Schlägt das Sperren fehl
	 * (anderer Chunk hält gerade, oder kein Locking-Provider verfügbar), läuft der
	 * Upload weiter — der Aufrufer verwirft dann die Zwischensumme, statt sie
	 * unsynchronisiert fortzuschreiben.
	 *
	 * @return bool ob der Lock gehalten wird
	 */
	private function acquireTransferLock() {
		$provider = \OC::$server->getLockingProvider();

		// NoopLockingProvider (filelocking.enabled => false) nimmt jeden Lock
		// widerspruchslos an, ohne etwas zu sperren. Würde das als Erfolg gelten,
		// schriebe store() die Zwischensumme inkrementell fort und verliesse sich
		// auf eine Serialisierung, die es nicht gibt. Stattdessen wie "kein Lock"
		// behandeln: der Aufrufer verwirft die Zwischensumme und zählt neu.
		if ($provider instanceof \OC\Lock\NoopLockingProvider) {
			return false;
		}

		for ($attempt = 0; $attempt < self::LOCK_ATTEMPTS; $attempt++) {
			try {
				$provider->acquireLock(
					$this->getTransferLockKey(),
					\OCP\Lock\ILockingProvider::LOCK_EXCLUSIVE
				);
				return true;
			} catch (\OCP\Lock\LockedException $e) {
				// anderer Chunk derselben Übertragung ist gerade dran — kurz warten
				\usleep(self::LOCK_RETRY_USEC);
			} catch (\Exception $e) {
				// kein nutzbarer Locking-Provider — ohne Lock weitermachen
				return false;
			}
		}
		return false;
	}

	private function releaseTransferLock() {
		try {
			\OC::$server->getLockingProvider()->releaseLock(
				$this->getTransferLockKey(),
				\OCP\Lock\ILockingProvider::LOCK_EXCLUSIVE
			);
		} catch (\Exception $e) {
			// Locks laufen spätestens am Request-Ende aus
		}
	}

	/**
	 * Verwirft die gecachte Zwischensumme, sodass getCurrentSize() sie neu zählt.
	 */
	private function invalidateCachedTotalSize() {
		try {
			$this->getCache()->remove($this->getSizeKey());
		} catch (\Exception $e) {
			// ignorieren — ein stehengebliebener Wert wäre höchstens zu groß
		}
	}

	/**
	 * Cache-Key für die kumulierte Größe aller gespeicherten Chunks.
	 * 'size' ist nie numerisch und kollidiert daher nicht mit Chunk-Indizes.
	 *
	 * @return string
	 */
	protected function getSizeKey() {
		return $this->getPrefix().'size';
	}

	/**
	 * Passt die gecachte Größen-Zwischensumme an — nur wenn sie bereits
	 * existiert, sonst rechnet getCurrentSize() beim nächsten Aufruf neu.
	 * Fehler (z.B. Lock-Kollisionen paralleler Chunk-Uploads) invalidieren
	 * die Zwischensumme statt sie falsch werden zu lassen.
	 *
	 * @param int|float $delta
	 */
	protected function updateCachedTotalSize($delta) {
		$cache = $this->getCache();
		$sizeKey = $this->getSizeKey();
		try {
			$total = $cache->get($sizeKey);
			if (\is_numeric($total)) {
				if (!$cache->set($sizeKey, (string)\max(0, (0 + $total) + $delta), $this->ttl)) {
					$cache->remove($sizeKey);
				}
			}
		} catch (\Exception $e) {
			try {
				$cache->remove($sizeKey);
			} catch (\Exception $e2) {
				// ignorieren — Zwischensumme wird beim nächsten getCurrentSize neu aufgebaut
			}
		}
	}

	/**
	 * Größe eines einzelnen, bereits gespeicherten Chunks (0 wenn nicht vorhanden)
	 *
	 * @param string $index
	 * @return int
	 */
	public function getChunkSize($index) {
		return $this->getCache()->size($this->getPrefix().$index);
	}

	public function isComplete() {
		$prefix = $this->getPrefix();
		$cache = $this->getCache();
		$chunkcount = (int)$this->info['chunkcount'];

		for ($i=($chunkcount-1); $i >= 0; $i--) {
			if (!$cache->hasKey($prefix.$i)) {
				return false;
			}
		}

		return true;
	}

	/**
	 * Assembles the chunks into the file specified by the path.
	 * Chunks are deleted afterwards.
	 *
	 * @param resource $f target path
	 *
	 * @return integer assembled file size
	 *
	 * @throws \OC\ForbiddenException when a chunk is missing or could not be
	 * written completely (e.g. lack of free space or permissions)
	 */
	public function assemble($f) {
		$cache = $this->getCache();
		$prefix = $this->getPrefix();
		// Zwischensumme invalidieren — die Chunks werden hier konsumiert
		$cache->remove($this->getSizeKey());
		$count = 0;
		for ($i = 0; $i < $this->info['chunkcount']; $i++) {
			$chunk = $cache->get($prefix.$i);
			if ($chunk === null || $chunk === false) {
				// Chunk fehlt (GC/TTL) oder ist nicht lesbar — ein fwrite(null)
				// würde die Datei stillschweigend verkürzen
				throw new \OC\ForbiddenException(
					'Chunk ' . $i . ' of chunked upload "' . $this->info['name'] . '" is missing, cannot assemble'
				);
			}
			$written = \fwrite($f, $chunk);
			if ($written !== \strlen($chunk)) {
				// false oder Short-Write (Platte voll/Quota/IO-Fehler): abbrechen,
				// die verbliebenen Chunks bleiben für einen Retry im Cache
				throw new \OC\ForbiddenException(
					'Could not write chunk ' . $i . ' of chunked upload "' . $this->info['name']
					. '" (wrote ' . (int)$written . ' of ' . \strlen($chunk) . ' bytes)'
				);
			}
			// Chunk erst nach erfolgreichem Schreiben entfernen
			$cache->remove($prefix.$i);
			$count += $written;
			// let php release the memory to work around memory exhausted error with php 5.6
			$chunk = null;
		}

		return $count;
	}

	/**
	 * Returns the size of the chunks already present
	 * @return integer size in bytes
	 */
	public function getCurrentSize() {
		$cache = $this->getCache();
		// Zwischensumme bevorzugen: der Stat-Loop über alle Chunk-Indizes kostet
		// 2-3 Storage-Operationen pro Index und wird bei jedem Chunk-PUT vom
		// QuotaPlugin aufgerufen — ohne Cache also O(chunkcount²) pro Upload
		$cachedTotal = $cache->get($this->getSizeKey());
		if (\is_numeric($cachedTotal)) {
			return 0 + $cachedTotal;
		}
		// Nur die vorhandenen Chunks zählen (ein Verzeichnisdurchlauf) statt jeden
		// Index bis chunkcount einzeln abzufragen: chunkcount kommt aus der URL, die
		// Schleife darüber ließ sich ohne Anmeldung beliebig verlängern.
		$count = (int)$this->info['chunkcount'];
		$total = 0;
		foreach ($cache->getNumberedKeys($this->getPrefix()) as $index => $size) {
			if ($index < $count) {
				$total += $size;
			}
		}
		try {
			$cache->set($this->getSizeKey(), (string)$total, $this->ttl);
		} catch (\Exception $e) {
			// ignorieren — dann wird beim nächsten Aufruf erneut gezählt
		}
		return $total;
	}

	/**
	 * Größe von allem, was im Zwischenspeicher des Nutzers wartet - über alle
	 * Übertragungen, nicht nur diese.
	 *
	 * @param bool $exact die Dateien im Ordner zählen, statt die Summe aus dem Datei-Cache zu nehmen
	 * @return int|float Größe in Bytes
	 */
	public function getPendingSize($exact = false) {
		return $this->getCache()->getTotalSize($exact);
	}

	/**
	 * Entfernt, was im Zwischenspeicher des Nutzers abgelaufen ist - über alle
	 * Übertragungen.
	 */
	public function removeExpired() {
		$this->getCache()->gc();
	}

	/**
	 * Removes all chunks which belong to this transmission
	 */
	public function cleanup() {
		$cache = $this->getCache();
		$prefix = $this->getPrefix();
		$cache->remove($this->getSizeKey());
		// nur vorhandene Chunks entfernen (siehe getCurrentSize())
		foreach (\array_keys($cache->getNumberedKeys($prefix)) as $index) {
			$cache->remove($prefix . $index);
		}
	}

	/**
	 * Removes one specific chunk
	 * @param string $index
	 */
	public function remove($index) {
		$cache = $this->getCache();
		$prefix = $this->getPrefix();
		$this->updateCachedTotalSize(-$cache->size($prefix.$index));
		$cache->remove($prefix.$index);
	}

	/**
	 * Assembles the chunks into the file specified by the path.
	 * Also triggers the relevant hooks and proxies.
	 *
	 * @param \OC\Files\Storage\Storage $storage storage
	 * @param string $path target path relative to the storage
	 * @return bool true on success or false if file could not be created
	 *
	 * @throws \OC\ServerNotAvailableException
	 */
	public function file_assemble($storage, $path) {
		// use file_put_contents as method because that best matches what this function does
		if (\OC\Files\Filesystem::isValidPath($path)) {
			$target = $storage->fopen($path, 'w');
			if ($target) {
				try {
					$this->assemble($target);
				} catch (\Throwable $e) {
					// Speicher ohne Zwischendatei übernehmen den Inhalt beim Schließen, ein halber
					// ersetzte dort die vorhandene Datei
					\OC\Files\Stream\Close::discard($target);
					throw $e;
				}
				\fclose($target);
				// assemble() wirft bei jedem Fehler (fehlender Chunk, Short-Write) —
				// hier angekommen ist die Datei vollständig geschrieben
				return true;
			} else {
				return false;
			}
		}
		return false;
	}
}
