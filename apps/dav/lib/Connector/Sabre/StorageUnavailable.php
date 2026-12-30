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

namespace OCA\DAV\Connector\Sabre;

use OCP\AppFramework\Http;
use OCP\Files\StorageInvalidException;
use OCP\Files\StorageNotAvailableException;
use Sabre\DAV\Exception;
use Sabre\DAV\Exception\NotFound;
use Sabre\DAV\Exception\ServiceUnavailable;

/**
 * Ein einzelner Speicher antwortet gerade nicht oder weist die hinterlegte Anmeldung ab: 503 für diese Datei, nicht für
 * den ganzen Server.
 *
 * Die Sync-Clients halten jede ServiceUnavailable von Sabre für den Wartungsmodus und brechen den
 * ganzen Abgleich ab, auch für alle Dateien, die mit dem Speicher nichts zu tun haben, und das bei
 * jedem Lauf von Neuem. Nur wenn dieser Wortlaut in der Antwort steht, lassen sie die eine Datei aus
 * und machen weiter. Die Weboberfläche übersetzt ihn. Die Ursache kann Namen und Adressen im eigenen
 * Netz nennen und gehört deshalb ins Protokoll, siehe ExceptionLoggerPlugin.
 */
class StorageUnavailable {
	public const MESSAGE = 'Storage is temporarily not available';

	/**
	 * Gibt es die Quelle einer Freigabe nicht mehr, kommt sie auch nicht wieder: Nur das ist ein
	 * "nicht gefunden". Wer es bei einer abgewiesenen Anmeldung bekäme, hielte alles auf diesem
	 * Speicher für gelöscht, und eine andere Cloud verlöre Favoriten und Links darauf.
	 *
	 * @param StorageNotAvailableException|StorageInvalidException $e
	 */
	public static function convert(\Exception $e): Exception {
		if ($e instanceof StorageInvalidException && $e->getCode() === Http::STATUS_NOT_FOUND) {
			return new NotFound($e->getMessage());
		}
		return new ServiceUnavailable(self::MESSAGE, 0, $e);
	}
}
