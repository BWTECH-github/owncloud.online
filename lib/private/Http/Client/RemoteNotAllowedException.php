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

namespace OC\Http\Client;

use GuzzleHttp\Exception\ConnectException;

/**
 * Das Ziel eines Aufrufs oder einer Weiterleitung hat die Prüfung aus
 * Client::REMOTE_CHECK nicht bestanden; es wurde keine Verbindung aufgebaut.
 *
 * Bewusst eine ConnectException: Für den Aufrufer ist ein gesperrtes Ziel
 * dasselbe wie ein nicht erreichbares, und genau diesen Fall behandeln die
 * Aufrufer schon.
 */
class RemoteNotAllowedException extends ConnectException {
}
