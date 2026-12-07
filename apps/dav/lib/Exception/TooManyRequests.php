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

namespace OCA\DAV\Exception;

use Sabre\DAV\Server;

/**
 * 429 fuer den WebDAV-Weg.
 *
 * Sabre bringt keine eigene Klasse fuer diesen Status mit. Ohne sie bliebe der
 * Bremse auf dem Protokollpfad nur "falsches Kennwort" (401) - und ein
 * WebDAV-Client, der 401 sieht, haelt seine Zugangsdaten fuer falsch und fragt
 * den Menschen. Mit 429 und Retry-After weiss er, dass er es spaeter noch
 * einmal versuchen soll.
 */
class TooManyRequests extends \Sabre\DAV\Exception {
	/** @var int Sekunden bis zum naechsten erlaubten Versuch */
	private $retryAfter;

	/**
	 * @param int $retryAfter
	 */
	public function __construct($retryAfter) {
		$this->retryAfter = \max(1, (int)$retryAfter);
		parent::__construct(
			'Too many failed attempts. Please try again in ' . $this->retryAfter . ' seconds.'
		);
	}

	/**
	 * @return int
	 */
	public function getHTTPCode() {
		return 429;
	}

	/**
	 * @param Server $server
	 * @return array
	 */
	public function getHTTPHeaders(Server $server) {
		return ['Retry-After' => (string)$this->retryAfter];
	}
}
