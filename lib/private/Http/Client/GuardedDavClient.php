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
use Sabre\HTTP\ClientException;
use Sabre\HTTP\ClientHttpException;
use Sabre\HTTP\RequestInterface;
use Sabre\HTTP\Response;

/**
 * WebDAV-Client, der vor jeder einzelnen Verbindung das Ziel prüfen lässt.
 *
 * Der Sabre-Client folgt bis zu fünf Weiterleitungen und baut für jede einen
 * neuen Aufruf. Alle laufen durch createCurlSettingsArray(), auch die
 * asynchronen; darum sitzt die Prüfung dort und gilt für den ersten Aufruf wie
 * für jeden Sprung. Die geprüften Adressen werden an curl übergeben
 * (CURLOPT_RESOLVE), damit die Verbindung genau dorthin geht und der Name
 * zwischen Prüfung und Verbindungsaufbau nicht umziehen kann.
 *
 * Die Prüfung selbst kommt vom Aufrufer, siehe Client::REMOTE_CHECK für die
 * Signatur.
 */
class GuardedDavClient extends \Sabre\DAV\Client {
	/** @var callable(string): (string[]|null) */
	private $remoteCheck;

	/**
	 * @param array $settings Einstellungen des Sabre-Clients
	 * @param callable $remoteCheck siehe Client::REMOTE_CHECK
	 */
	public function __construct(array $settings, callable $remoteCheck) {
		// Sabre ersetzt Umlaute im Rechnernamen durch Prozentzeichen, und so
		// ließe sich der Name weder prüfen noch auflösen.
		$settings['baseUri'] = Client::withAsciiHost($settings['baseUri']) ?? $settings['baseUri'];
		parent::__construct($settings);
		$this->remoteCheck = $remoteCheck;
	}

	/**
	 * @throws ClientException wenn das Ziel nicht erlaubt ist
	 */
	protected function createCurlSettingsArray(RequestInterface $request): array {
		$settings = parent::createCurlSettingsArray($request);

		$url = Client::withAsciiHost($request->getUrl());
		$addresses = $url === null ? null : ($this->remoteCheck)($url);
		if ($addresses === null) {
			// Derselbe Fehlercode wie bei einem nicht erreichbaren Rechner: Die
			// Aufrufer behandeln ein gesperrtes Ziel damit wie ein ausgefallenes.
			throw new ClientException('Target of the request is not an allowed remote', \CURLE_COULDNT_CONNECT);
		}

		$settings[\CURLOPT_URL] = $url;
		$entry = Client::curlResolveEntry($url, $addresses);
		if ($entry !== null) {
			$settings[\CURLOPT_RESOLVE] = [$entry];
		}
		return $settings;
	}

	/**
	 * Nextcloud beantwortet die Frage nach einer fehlenden Datei in einer Freigabe
	 * mit 207 statt 404 und hängt die Fehlermeldung an den begonnenen Multistatus
	 * (gemessen mit 33.0.12). Lesbar ist das nicht, gemeint ist "nicht gefunden".
	 * Ohne diese Übersetzung fragt der Speicher für jede neue Datei über zehnmal
	 * nach und schreibt jedes Mal zwei Fehler ins Protokoll.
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
