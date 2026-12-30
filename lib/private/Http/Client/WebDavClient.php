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

use OCP\AppFramework\Http;
use Sabre\HTTP\ClientHttpException;
use Sabre\HTTP\Response;

/**
 * WebDAV-Client für andere Server: externe Speicher und föderierte Freigaben.
 */
class WebDavClient extends \Sabre\DAV\Client {
	/**
	 * Nextcloud beantwortet die Frage nach einer fehlenden Datei unter
	 * remote.php/webdav und public.php/webdav mit 207 statt 404 und hängt die
	 * Fehlermeldung an den begonnenen Multistatus (gemessen mit 33.0.12); frühere
	 * Fassungen von owncloud.online 11.0 taten dasselbe. Lesbar ist das nicht,
	 * gemeint ist "nicht gefunden". Ohne diese Übersetzung sähe jede neue Datei aus
	 * wie ein Ausfall des anderen Servers.
	 *
	 * Bricht die Antwort erst nach dem ersten Eintrag ab, fehlt nicht das
	 * Gefragte: Das bleibt ein Lesefehler.
	 *
	 * @param string $body
	 * @return array
	 * @throws ClientHttpException wenn es das Gefragte nicht gibt
	 */
	public function parseMultiStatus($body) {
		if (\strpos($body, '<s:exception>Sabre\DAV\Exception\NotFound</s:exception>') !== false
			&& \strpos($body, '<d:response') === false) {
			throw new ClientHttpException(new Response(Http::STATUS_NOT_FOUND));
		}
		return parent::parseMultiStatus($body);
	}
}
