<?php
/**
 * @author Jörn Friedrich Dreyer <jfd@butonic.de>
 * @author Morris Jobke <hey@morrisjobke.de>
 * @author Robin Appelman <icewind@owncloud.com>
 * @author Thomas Müller <thomas.mueller@tmit.eu>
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
 *   - discard(): close a stream without handing its content over to the storage
 *   - PHP 8.4 compatibility and owncloud.online design integration
 *   - php8.3 (#41449)
 */

namespace OC\Files\Stream;

/**
 * stream wrapper that provides a callback on stream close
 */
class Close {
	/**
	 * Von PHP gesetzt, wenn der Wrapper geöffnet wird. Ohne Deklaration
	 * legt PHP die Eigenschaft dynamisch an (Deprecation seit PHP 8.2).
	 *
	 * @var resource|null
	 */
	public $context;

	private static $callBacks = [];
	private $path = '';
	private $source;
	private static $open = [];
	private $meta;

	/** @var int Tiefe der laufenden Aufrufe von discard() */
	private static $discarding = 0;

	public function stream_open($path, $mode, $options, &$opened_path) {
		$path = \substr($path, \strlen('close://'));
		$this->path = $path;
		$this->source = \fopen($path, $mode);
		if (\is_resource($this->source)) {
			$this->meta = \stream_get_meta_data($this->source);
		}
		self::$open[] = $path;
		return \is_resource($this->source);
	}

	public function stream_seek($offset, $whence = SEEK_SET) {
		return \fseek($this->source, $offset, $whence) === 0;
	}

	public function stream_tell() {
		return \ftell($this->source);
	}

	public function stream_read($count) {
		return \fread($this->source, $count);
	}

	public function stream_write($data) {
		return \fwrite($this->source, $data);
	}

	public function stream_set_option($option, $arg1, $arg2) {
		switch ($option) {
			case STREAM_OPTION_BLOCKING:
				\stream_set_blocking($this->source, $arg1);
				break;
			case STREAM_OPTION_READ_TIMEOUT:
				\stream_set_timeout($this->source, $arg1, $arg2);
				break;
			case STREAM_OPTION_WRITE_BUFFER:
				\stream_set_write_buffer($this->source, $arg1);
		}
	}

	public function stream_stat() {
		return \fstat($this->source);
	}

	public function stream_lock($mode) {
		\flock($this->source, $mode);
	}

	public function stream_flush() {
		return \fflush($this->source);
	}

	public function stream_eof() {
		return \feof($this->source);
	}

	public function url_stat($path) {
		$path = \substr($path, \strlen('close://'));
		if (\file_exists($path)) {
			return \stat($path);
		} else {
			return false;
		}
	}

	public function stream_close() {
		\fclose($this->source);
		if (self::$discarding === 0 && isset(self::$callBacks[$this->path])) {
			\call_user_func(self::$callBacks[$this->path], $this->path);
		}
	}

	public function unlink($path) {
		$path = \substr($path, \strlen('close://'));
		return \unlink($path);
	}

	/**
	 * @param string $path
	 */
	public static function registerCallback($path, $callback) {
		self::$callBacks[$path] = $callback;
	}

	/**
	 * Schließt einen Strom, ohne dass der Speicher den Inhalt übernimmt.
	 *
	 * Speicher ohne Zwischendatei (S3, Google Drive, Freigaben anderer Server) sammeln das
	 * Geschriebene in einer lokalen Datei und laden sie erst beim Schließen hoch. Nach einem
	 * Fehler würde ein einfaches fclose() die vorhandene Datei also durch einen halben Inhalt
	 * ersetzen – ebenso, wenn PHP einen noch offenen Strom am Ende der Funktion selbst schließt.
	 *
	 * Nur für solche Speicher und für Zwischendateien, die danach gelöscht werden: Ein Strom,
	 * der direkt in die Datei schreibt, hat sie zu diesem Zeitpunkt bereits verändert.
	 *
	 * @param resource $stream
	 */
	public static function discard($stream): void {
		self::$discarding++;
		try {
			\fclose($stream);
		} catch (\Throwable $e) {
			// Der Inhalt wird ohnehin verworfen. Der Fehler, der dazu geführt hat, ist der
			// wichtige und soll nicht durch einen Folgefehler beim Schließen verdeckt werden.
			\OC::$server->getLogger()->debug('Closing a discarded stream failed: ' . $e->getMessage(), ['app' => 'core']);
		} finally {
			self::$discarding--;
		}
	}

	/**
	 * Für Hüllen, die beim Schließen selbst noch etwas festhalten (Verschlüsselung, Virenprüfung)
	 *
	 * @return bool true, solange der gerade geschlossene Strom verworfen wird
	 */
	public static function isDiscarding(): bool {
		return self::$discarding > 0;
	}
}
