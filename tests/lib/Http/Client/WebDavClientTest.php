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

namespace Test\Http\Client;

use OC\Http\Client\GuardedDavClient;
use OC\Http\Client\WebDavClient;
use Sabre\HTTP\ClientHttpException;
use Sabre\Xml\ParseException;

/**
 * Antworten von Nextcloud, gemessen mit 33.0.12.
 */
class WebDavClientTest extends \Test\TestCase {
	private const BROKEN_START = "<?xml version=\"1.0\"?>\n<d:multistatus xmlns:d=\"DAV:\" xmlns:s=\"http://sabredav.org/ns\"";
	private const NOT_FOUND = "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<d:error xmlns:d=\"DAV:\" xmlns:s=\"http://sabredav.org/ns\">\n"
		. "  <s:exception>Sabre\\DAV\\Exception\\NotFound</s:exception>\n  <s:message>File with name x could not be located</s:message>\n</d:error>\n";

	public function clientProvider(): array {
		$settings = ['baseUri' => 'https://remote.example/remote.php/webdav/'];
		return [
			'external storage' => [new WebDavClient($settings)],
			'federated share' => [new GuardedDavClient($settings, static function () {
				return [];
			})],
		];
	}

	/**
	 * @dataProvider clientProvider
	 */
	public function testMissingFileOfNextcloudIsNotFound(WebDavClient $client): void {
		try {
			$client->parseMultiStatus(self::BROKEN_START . self::NOT_FOUND);
			$this->fail('no exception for a missing file');
		} catch (ClientHttpException $e) {
			$this->assertSame(404, $e->getHttpStatus());
		}
	}

	/**
	 * Eine Liste, die mittendrin abbricht, darf nicht als "nicht gefunden" gelten:
	 * Sonst verschwände der Ordner beim Empfänger.
	 *
	 * @dataProvider clientProvider
	 */
	public function testListingThatBreaksOffIsNotMistakenForAMissingFile(WebDavClient $client): void {
		$this->expectException(ParseException::class);
		$client->parseMultiStatus(self::BROKEN_START . '><d:response><d:href>/remote.php/webdav/x/</d:href></d:response>' . self::NOT_FOUND);
	}

	/**
	 * @dataProvider clientProvider
	 */
	public function testCompleteAnswerIsStillRead(WebDavClient $client): void {
		$result = $client->parseMultiStatus(self::BROKEN_START . '><d:response><d:href>/remote.php/webdav/x</d:href><d:propstat><d:prop><d:getetag>"abc"</d:getetag></d:prop>'
			. '<d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>');
		$this->assertSame(['/remote.php/webdav/x' => [200 => ['{DAV:}getetag' => '"abc"']]], $result);
	}
}
