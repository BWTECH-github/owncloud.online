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
use Sabre\HTTP\ClientException;
use Sabre\HTTP\Response;

/**
 * Client, der statt curl vorbereitete Antworten liefert und festhält, mit
 * welchen curl-Einstellungen jede Verbindung aufgebaut worden wäre.
 */
class RecordingGuardedDavClient extends GuardedDavClient {
	/** @var array[] */
	public $connections = [];
	/** @var string[] rohe HTTP-Antworten, der Reihe nach */
	public $rawResponses = [];

	protected function curlExec($curlHandle): string {
		// curl_setopt_array() lief bereits: Die Einstellungen dieser Verbindung
		// stehen in der zuletzt erzeugten Liste.
		return \array_shift($this->rawResponses);
	}

	protected function createCurlSettingsArray(\Sabre\HTTP\RequestInterface $request): array {
		$settings = parent::createCurlSettingsArray($request);
		$this->connections[] = $settings;
		return $settings;
	}

	protected function parseCurlResponse(array $headerLines, string $body, $curlHandle): array {
		return $this->parseRaw($body);
	}

	protected function parseCurlResult(string $response, $curlHandle): array {
		return $this->parseRaw($response);
	}

	private function parseRaw(string $raw): array {
		[$head, $body] = \explode("\r\n\r\n", $raw, 2);
		$lines = \explode("\r\n", $head);
		$status = (int)\explode(' ', \array_shift($lines))[1];
		$response = new Response($status);
		foreach ($lines as $line) {
			[$name, $value] = \explode(': ', $line, 2);
			$response->setHeader($name, $value);
		}
		$response->setBody($body);
		return ['status' => self::STATUS_SUCCESS, 'response' => $response, 'http_code' => $status];
	}
}

class GuardedDavClientTest extends \Test\TestCase {
	private function newClient(callable $check, string $baseUri = 'https://remote.example/public.php/webdav/'): RecordingGuardedDavClient {
		$client = new RecordingGuardedDavClient(['baseUri' => $baseUri], $check);
		$client->setThrowExceptions(true);
		return $client;
	}

	public function testForbiddenTargetNeverConnects(): void {
		$client = $this->newClient(function (string $url) {
			$this->assertSame('https://remote.example/public.php/webdav/file.txt', $url);
			return null;
		});

		try {
			$client->request('GET', 'file.txt');
			$this->fail('forbidden target was requested');
		} catch (ClientException $e) {
			$this->assertSame(\CURLE_COULDNT_CONNECT, $e->getCode());
		}
		$this->assertSame([], $client->connections);
	}

	public function testConnectionIsBoundToTheCheckedAddresses(): void {
		$client = $this->newClient(function () {
			return ['8.8.8.8', '2001:4860:4860::8888'];
		});
		$client->rawResponses = ["HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok"];

		$response = $client->request('GET', 'file.txt');

		$this->assertSame(200, $response['statusCode']);
		$this->assertCount(1, $client->connections);
		$this->assertSame(
			['remote.example:443:8.8.8.8,[2001:4860:4860::8888]'],
			$client->connections[0][\CURLOPT_RESOLVE]
		);
	}

	public function testRedirectToForbiddenTargetIsNotFollowed(): void {
		$checked = [];
		$client = $this->newClient(function (string $url) use (&$checked) {
			$checked[] = $url;
			return \strpos($url, 'https://remote.example/') === 0 ? ['8.8.8.8'] : null;
		});
		$client->rawResponses = [
			"HTTP/1.1 302 Found\r\nLocation: http://169.254.169.254/latest/meta-data/\r\n\r\n",
			"HTTP/1.1 200 OK\r\n\r\nmust not be reached",
		];

		try {
			$client->request('GET', 'file.txt');
			$this->fail('redirect to a forbidden target was followed');
		} catch (ClientException $e) {
			$this->assertSame(\CURLE_COULDNT_CONNECT, $e->getCode());
		}

		$this->assertSame(
			['https://remote.example/public.php/webdav/file.txt', 'http://169.254.169.254/latest/meta-data/'],
			$checked
		);
		$this->assertCount(1, $client->connections, 'only the first hop may connect');
		$this->assertCount(1, $client->rawResponses, 'the second answer must stay unread');
	}

	public function testAllowedRedirectIsCheckedAndBoundAgain(): void {
		$client = $this->newClient(function (string $url) {
			return \strpos($url, 'other.example') !== false ? ['8.8.4.4'] : ['8.8.8.8'];
		});
		$client->rawResponses = [
			"HTTP/1.1 307 Temporary Redirect\r\nLocation: https://other.example:8443/dav/file.txt\r\n\r\n",
			"HTTP/1.1 200 OK\r\n\r\nok",
		];

		$response = $client->request('GET', 'file.txt');

		$this->assertSame(200, $response['statusCode']);
		$this->assertSame(['remote.example:443:8.8.8.8'], $client->connections[0][\CURLOPT_RESOLVE]);
		$this->assertSame(['other.example:8443:8.8.4.4'], $client->connections[1][\CURLOPT_RESOLVE]);
	}

	/**
	 * Sabre ersetzt Umlaute im Rechnernamen durch Prozentzeichen. So ließ sich
	 * eine Freigabe unter einem solchen Namen weder prüfen noch erreichen.
	 */
	public function testInternationalHostNamesAreCheckedAndCalledAlike(): void {
		$checked = [];
		$client = $this->newClient(function (string $url) use (&$checked) {
			$checked[] = $url;
			return ['8.8.8.8'];
		}, 'https://faß.example/public.php/webdav/');
		$client->rawResponses = [
			"HTTP/1.1 307 Temporary Redirect\r\nLocation: https://münchen.example/dav/file.txt\r\n\r\n",
			"HTTP/1.1 200 OK\r\n\r\nok",
		];

		$response = $client->request('GET', 'file.txt');

		$this->assertSame(200, $response['statusCode']);
		$this->assertSame(['https://xn--fa-hia.example/public.php/webdav/file.txt', 'https://xn--mnchen-3ya.example/dav/file.txt'], $checked);
		foreach ($client->connections as $i => $connection) {
			$this->assertSame($checked[$i], $connection[\CURLOPT_URL]);
		}
		$this->assertSame(['xn--fa-hia.example:443:8.8.8.8'], $client->connections[0][\CURLOPT_RESOLVE]);
		$this->assertSame(['xn--mnchen-3ya.example:443:8.8.8.8'], $client->connections[1][\CURLOPT_RESOLVE]);
	}

	public function testNoBindingWithoutAddresses(): void {
		$client = $this->newClient(function () {
			return [];
		});
		$client->rawResponses = ["HTTP/1.1 200 OK\r\n\r\nok"];

		$client->request('GET', 'file.txt');

		$this->assertArrayNotHasKey(\CURLOPT_RESOLVE, $client->connections[0]);
	}

	private const BROKEN_START = "<?xml version=\"1.0\"?>\n<d:multistatus xmlns:d=\"DAV:\" xmlns:s=\"http://sabredav.org/ns\"";
	private const NOT_FOUND = "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<d:error xmlns:d=\"DAV:\" xmlns:s=\"http://sabredav.org/ns\">\n"
		. "  <s:exception>Sabre\\DAV\\Exception\\NotFound</s:exception>\n  <s:message>File with name x could not be located</s:message>\n</d:error>\n";

	private function askNextcloud(string $body): array {
		$client = $this->newClient(function () {
			return [];
		});
		$client->setThrowExceptions(true);
		$client->rawResponses = ["HTTP/1.1 207 Multi-Status\r\nContent-Type: application/xml\r\n\r\n" . $body];
		return $client->propFind('x', ['{DAV:}getetag']);
	}

	public function testMissingFileOfNextcloudIsNotFound(): void {
		try {
			$this->askNextcloud(self::BROKEN_START . self::NOT_FOUND);
			$this->fail('no exception for a missing file');
		} catch (\Sabre\HTTP\ClientHttpException $e) {
			$this->assertSame(404, $e->getHttpStatus());
		}
	}

	/**
	 * Eine Liste, die mittendrin abbricht, darf nicht als "nicht gefunden" gelten:
	 * Sonst verschwände der Ordner beim Empfänger.
	 */
	public function testListingThatBreaksOffIsNotMistakenForAMissingFile(): void {
		$this->expectException(\Sabre\Xml\ParseException::class);
		$this->askNextcloud(self::BROKEN_START . '><d:response><d:href>/public.php/webdav/x/</d:href></d:response>' . self::NOT_FOUND);
	}

	public function testCompleteAnswerIsStillRead(): void {
		$result = $this->askNextcloud(self::BROKEN_START . '><d:response><d:href>/public.php/webdav/x</d:href><d:propstat><d:prop><d:getetag>"abc"</d:getetag></d:prop>'
			. '<d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>');
		$this->assertSame('"abc"', $result['{DAV:}getetag']);
	}
}
