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
 *
 */

namespace OCA\DAV\Files\PublicFiles;

use Sabre\DAV\Exception;
use Sabre\DAV\Exception\BadRequest;

/**
 * Nimmt Uploads über remote.php/dav/public-files erst vollständig entgegen.
 *
 * File::putContent() leert die vorhandene Datei und schreibt hinein, was ankommt.
 * Riss die Verbindung ab, stand danach der halbe Inhalt in der Datei. Der alte war
 * verloren, denn eine frühere Fassung entsteht auf diesem Weg nicht.
 */
trait CompleteUploadTrait {
	/**
	 * @param resource|string|null $data
	 * @return resource|string|null derselbe Inhalt, aber sicher vollständig
	 * @throws BadRequest wenn weniger ankam als angekündigt oder die Prüfsumme nicht passt
	 */
	private function receiveCompletely($data) {
		if (!\is_resource($data)) {
			return $data;
		}

		$file = \OC::$server->getTempManager()->getTemporaryFile();
		$received = \fopen($file, 'w+b');
		$size = \stream_copy_to_stream($data, $received);
		if ($size === false) {
			throw new Exception('Could not write file contents');
		}

		$expected = $_SERVER['CONTENT_LENGTH'] ?? null;
		if (($_SERVER['REQUEST_METHOD'] ?? '') === 'PUT' && \is_numeric($expected) && (int)$expected !== $size) {
			throw new BadRequest("expected filesize $expected got $size");
		}

		list($algorithm, $checksum) = \explode(':', \trim($_SERVER['HTTP_OC_CHECKSUM'] ?? '') . ':');
		if (\in_array(\strtolower($algorithm), ['sha1', 'md5', 'adler32'], true)
			&& \strcasecmp(\hash_file(\strtolower($algorithm), $file), $checksum) !== 0) {
			throw new BadRequest('The computed checksum does not match the one received from the client.');
		}

		\rewind($received);
		return $received;
	}
}
