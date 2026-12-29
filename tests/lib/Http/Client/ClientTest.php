<?php
/**
 * Copyright (c) 2015 Lukas Reschke <lukas@owncloud.com>
 * This file is licensed under the Affero General Public License version 3 or
 * later.
 * See the COPYING-README file.
 */

namespace Test\Http\Client;

use GuzzleHttp\Exception\TooManyRedirectsException;
use GuzzleHttp\Psr7\Response;
use OC\Http\Client\Client;
use OC\Http\Client\RemoteNotAllowedException;
use OCP\IConfig;
use GuzzleHttp\Client as GuzzleClient;

/**
 * Class ClientTest
 */
/**
 * Die Tests zur Option Client::REMOTE_CHECK stehen bei testCheckedRequest*.
 */
class ClientTest extends \Test\TestCase {
	/** @var GuzzleClient */
	private $guzzleClient;
	/** @var Client */
	private $client;
	/** @var IConfig */
	private $config;

	public function setUp(): void {
		parent::setUp();
		$this->config = $this->createMock('\OCP\IConfig');
		$this->guzzleClient = $this->createMock(GuzzleClient::class);
		$certificateManager = $this->createMock('\OCP\ICertificateManager');
		$this->client = new Client(
			$this->config,
			$certificateManager,
			$this->guzzleClient
		);
	}

	public function testGetProxyUri() {
		$this->config
			->expects($this->exactly(2))
			->method('getSystemValue')
			->withConsecutive(
				['proxy', null],
				['proxyuserpwd', null],
			)
			->willReturnOnConsecutiveCalls(
				null,
				null,
			);
		$this->assertSame('', self::invokePrivate($this->client, 'getProxyUri'));
	}

	public function testGetProxyUriProxyHostEmptyPassword() {
		$this->config
			->expects($this->exactly(2))
			->method('getSystemValue')
			->withConsecutive(
				['proxy', null],
				['proxyuserpwd', null],
			)
			->willReturnOnConsecutiveCalls(
				'foo',
				null,
			);
		$this->assertSame('foo', self::invokePrivate($this->client, 'getProxyUri'));
	}

	public function testGetProxyUriProxyHostWithPassword() {
		$this->config
			->method('getSystemValue')
			->willReturnMap(
				[
					['proxy', null, 'foo'],
					['proxyuserpwd', null, 'username:password']
				]
			);
		$this->assertSame('username:password@foo', self::invokePrivate($this->client, 'getProxyUri'));
	}

	public function testGet() {
		$this->guzzleClient->method('get')
			->willReturn(new Response(200));
		$this->assertEquals(200, $this->client->get('http://localhost/', [])->getStatusCode());
	}

	public function testGetStream() {
		$this->config
			->method('getSystemValue')
			->willReturnMap(
				[
					['proxy', null, 'foo'],
					['proxyuserpwd', null, 'username:password']
				]
			);
		$this->guzzleClient->method('get')
			->willReturn(new Response(200));
		$this->assertEquals(200, $this->client->get(
			'http://localhost/',
			[
				'stream' => true,
				'config' => [
					'stream_context' => [
						'http' => [
							'request_fulluri' => true
						]
					],
				],
			]
		)->getStatusCode());
	}

	/**
	 * Zeichnet die Aufrufe an Guzzle auf und beantwortet sie der Reihe nach.
	 *
	 * @param Response[] $responses
	 * @return \ArrayObject die aufgezeichneten Aufrufe: [Methode, Adresse, Optionen]
	 */
	private function recordGuzzleRequests(array $responses): \ArrayObject {
		$calls = new \ArrayObject();
		$this->guzzleClient->method('request')
			->willReturnCallback(function ($method, $uri, $options) use ($calls, &$responses) {
				$calls[] = [$method, (string)$uri, $options];
				return \array_shift($responses);
			});
		return $calls;
	}

	public function testCheckedRequestRefusesTargetBeforeConnecting(): void {
		$this->guzzleClient->expects($this->never())->method('request');
		$this->guzzleClient->expects($this->never())->method('get');

		try {
			$this->client->get('http://user:secret@internal.example/x', [
				Client::REMOTE_CHECK => function (string $url) {
					$this->assertSame('http://internal.example/x', $url);
					return null;
				},
			]);
			$this->fail('forbidden target was requested');
		} catch (RemoteNotAllowedException $e) {
			// Die Meldung landet im Protokoll und in der Antwort an den Client.
			$this->assertStringNotContainsString('secret', $e->getMessage());
			$this->assertStringContainsString('http://internal.example', $e->getMessage());
		}
	}

	public function testCheckedRequestRefusesRedirectToForbiddenTarget(): void {
		$calls = $this->recordGuzzleRequests([
			new Response(302, ['Location' => 'http://169.254.169.254/latest/meta-data/']),
			new Response(200, [], 'must not be reached'),
		]);
		$checked = [];

		try {
			$this->client->get('https://remote.example/file', [
				'stream' => true,
				Client::REMOTE_CHECK => function (string $url) use (&$checked) {
					$checked[] = $url;
					return \strpos($url, 'https://remote.example/') === 0 ? ['93.184.216.34'] : null;
				},
			]);
			$this->fail('redirect to a forbidden target was followed');
		} catch (RemoteNotAllowedException $e) {
			$this->assertStringContainsString('169.254.169.254', $e->getMessage());
		}

		$this->assertSame(['https://remote.example/file', 'http://169.254.169.254/latest/meta-data/'], $checked);
		$this->assertCount(1, $calls, 'only the first hop may connect');
		$this->assertFalse($calls[0][2]['allow_redirects'], 'Guzzle must not follow redirects on its own');
	}

	public function testCheckedRequestFollowsCheckedRedirectsAndBindsCurl(): void {
		$calls = $this->recordGuzzleRequests([
			new Response(301, ['Location' => '/moved?x=1']),
			new Response(307, ['Location' => 'https://other.example:8443/y']),
			new Response(200, [], 'content'),
		]);

		$response = $this->client->get('https://remote.example/file', [
			'auth' => ['token', 'password'],
			'headers' => ['Authorization' => 'Bearer x', 'X-Keep' => '1'],
			Client::REMOTE_CHECK => function (string $url) {
				return \strpos($url, 'other.example') !== false ? ['2001:4860:4860::8888', '8.8.4.4'] : ['8.8.8.8'];
			},
		]);

		$this->assertSame(200, $response->getStatusCode());
		$this->assertCount(3, $calls);
		$this->assertSame('https://remote.example/file', $calls[0][1]);
		$this->assertSame(['remote.example:443:8.8.8.8'], $calls[0][2]['curl'][CURLOPT_RESOLVE]);
		// gleicher Rechner: Zugangsdaten bleiben
		$this->assertSame('https://remote.example/moved?x=1', $calls[1][1]);
		$this->assertSame(['token', 'password'], $calls[1][2]['auth']);
		// anderer Rechner: Zugangsdaten gehen nicht mit, gebunden wird an dessen Adressen
		$this->assertSame('https://other.example:8443/y', $calls[2][1]);
		$this->assertArrayNotHasKey('auth', $calls[2][2]);
		$this->assertSame(['X-Keep' => '1'], $calls[2][2]['headers']);
		$this->assertSame(['other.example:8443:[2001:4860:4860::8888],8.8.4.4'], $calls[2][2]['curl'][CURLOPT_RESOLVE]);
		foreach ($calls as $call) {
			$this->assertArrayNotHasKey(Client::REMOTE_CHECK, $call[2], 'the option must not reach Guzzle');
		}
	}

	/**
	 * Prüfung, Bindung und Aufruf bekommen denselben Namen. Früher prüfte die
	 * eine Seite "fass.example", während curl "xn--fa-hia.example" anfragte.
	 */
	public function testCheckedRequestCallsTheNameThatWasChecked(): void {
		$calls = $this->recordGuzzleRequests([
			new Response(302, ['Location' => 'https://münchen.example/y']),
			new Response(200),
		]);
		$checked = [];

		$this->client->get('https://faß.example/x', [
			Client::REMOTE_CHECK => function (string $url) use (&$checked) {
				$checked[] = $url;
				return ['8.8.8.8'];
			},
		]);

		$this->assertSame(['https://xn--fa-hia.example/x', 'https://xn--mnchen-3ya.example/y'], $checked);
		$this->assertSame($checked, [$calls[0][1], $calls[1][1]]);
		$this->assertSame(['xn--fa-hia.example:443:8.8.8.8'], $calls[0][2]['curl'][CURLOPT_RESOLVE]);
		$this->assertSame(['xn--mnchen-3ya.example:443:8.8.8.8'], $calls[1][2]['curl'][CURLOPT_RESOLVE]);
	}

	/**
	 * Eine Weiterleitung auf denselben Rechner in anderer Schreibweise ist
	 * keine auf einen anderen.
	 */
	public function testCheckedRequestKeepsCredentialsForAnotherSpellingOfTheSameHost(): void {
		$calls = $this->recordGuzzleRequests([
			new Response(302, ['Location' => 'https://MÜNCHEN.example/y']),
			new Response(200),
		]);
		$this->client->get('https://xn--mnchen-3ya.example/x', [
			'auth' => ['token', 'password'],
			Client::REMOTE_CHECK => static function () {
				return ['8.8.8.8'];
			},
		]);
		$this->assertSame(['token', 'password'], $calls[1][2]['auth'] ?? null);
	}

	public function testCheckedRequestRefusesWhatCannotBeAHost(): void {
		$this->guzzleClient->expects($this->never())->method('request');
		$this->expectException(RemoteNotAllowedException::class);
		$this->client->get("https://bad\u{202E}name.example/x", [
			Client::REMOTE_CHECK => function () {
				$this->fail('there is nothing to check');
			},
		]);
	}

	public function hostNames(): array {
		return [
			'Name' => ['cloud.example', 'cloud.example'],
			'Großbuchstaben' => ['Cloud.Example', 'cloud.example'],
			'Punkt am Ende' => ['cloud.example.', 'cloud.example.'],
			'Unterstrich' => ['my_cloud.example', 'my_cloud.example'],
			'Umlaut' => ['münchen.example', 'xn--mnchen-3ya.example'],
			'Umlaut, groß' => ['MÜNCHEN.example', 'xn--mnchen-3ya.example'],
			'Umlaut in Prozentzeichen' => ['m%C3%BCnchen.example', 'xn--mnchen-3ya.example'],
			'scharfes s bleibt ein eigener Buchstabe' => ['faß.example', 'xn--fa-hia.example'],
			'Sigma am Wortende' => ['βόλος.example', 'xn--nxasmm1c.example'],
			'schon umgeschrieben' => ['xn--fa-hia.example', 'xn--fa-hia.example'],
			'ostasiatischer Punkt' => ["cloud\u{3002}example", 'cloud.example'],
			'vollbreite Ziffern' => ["\u{FF11}\u{FF12}\u{FF17}.0.0.1", '127.0.0.1'],
			'IPv4-Adresse' => ['8.8.8.8', '8.8.8.8'],
			'IPv6-Adresse' => ['[2001:DB8::1]', '[2001:db8::1]'],
			'leer' => ['', null],
			'IPv6-Adresse mit Zone' => ['[fe80::1%25eth0]', null],
			'Schrägstrich in Prozentzeichen' => ['cloud.example%2Fx', null],
			'Klammeraffe in Prozentzeichen' => ['a%40cloud.example', null],
			'Zeilenumbruch' => ["cloud.example\n", null],
			'Leerzeichen' => ['my cloud.example', null],
			'kein UTF-8' => ["m\xFCnchen.example", null],
			// Das weiche Trennzeichen fällt beim Umwandeln weg, übrig bliebe ein
			// kurzer Name: null zeigt, dass vorher Schluss ist.
			'länger als jeder Name' => ['cl' . \str_repeat("\u{00AD}", 600) . 'oud.example', null],
			'länger als jeder Name, in Prozentzeichen' => ['cl' . \str_repeat('%C2%AD', 600) . 'oud.example', null],
		];
	}

	/**
	 * @dataProvider hostNames
	 */
	public function testAsciiHost(string $host, ?string $expected): void {
		$this->assertSame($expected, Client::asciiHost($host));
	}

	public function testAsciiHostKeepsLongNames(): void {
		$host = \implode('.', \array_fill(0, 4, \str_repeat('ü', 50)));

		$ascii = (string)Client::asciiHost($host);

		$this->assertGreaterThan(200, \strlen($ascii));
		$this->assertSame($host, \idn_to_utf8($ascii, IDNA_NONTRANSITIONAL_TO_UNICODE, INTL_IDNA_VARIANT_UTS46));
	}

	public function testWithAsciiHostChangesOnlyTheHost(): void {
		$this->assertSame(
			'https://xn--mnchen-3ya.example:8443/dav/a%20b/?x=%C3%BC',
			Client::withAsciiHost('https://münchen.example:8443/dav/a%20b/?x=%C3%BC')
		);
		$unchanged = 'https://cloud.example/dav/ä ö/?x=1';
		$this->assertSame($unchanged, Client::withAsciiHost($unchanged));
		$this->assertNull(Client::withAsciiHost('https:///nohost'));
	}

	public function testCheckedStreamOverHttpConnectsToTheCheckedAddress(): void {
		$calls = $this->recordGuzzleRequests([new Response(200)]);

		$this->client->get('http://remote.example:8080/file', [
			'stream' => true,
			Client::REMOTE_CHECK => function () {
				return ['2001:4860:4860::8888', '8.8.8.8'];
			},
		]);

		$this->assertSame('http://8.8.8.8:8080/file', $calls[0][1]);
		$this->assertSame('remote.example:8080', $calls[0][2]['headers']['Host']);
		$this->assertArrayHasKey('User-Agent', $calls[0][2]['headers']);
		$this->assertArrayNotHasKey('curl', $calls[0][2]);
	}

	public function testCheckedStreamOverHttpsKeepsTheNameForTls(): void {
		$calls = $this->recordGuzzleRequests([new Response(200)]);

		$this->client->get('https://remote.example/file', [
			'stream' => true,
			Client::REMOTE_CHECK => function () {
				return ['8.8.8.8'];
			},
		]);

		$this->assertSame('https://remote.example/file', $calls[0][1]);
		$this->assertArrayNotHasKey('curl', $calls[0][2]);
	}

	public function testCheckedRequestDoesNotBindWithoutAddresses(): void {
		$calls = $this->recordGuzzleRequests([new Response(200), new Response(200)]);
		$allow = function () {
			return [];
		};

		$this->client->get('http://remote.example/file', ['stream' => true, Client::REMOTE_CHECK => $allow]);
		$this->client->get('http://remote.example/file', [Client::REMOTE_CHECK => $allow]);

		$this->assertSame('http://remote.example/file', $calls[0][1]);
		$this->assertArrayNotHasKey('curl', $calls[1][2]);
	}

	public function testCheckedRequestStopsAfterTooManyRedirects(): void {
		$responses = [];
		for ($i = 0; $i < 10; $i++) {
			$responses[] = new Response(302, ['Location' => 'https://remote.example/loop' . $i]);
		}
		$calls = $this->recordGuzzleRequests($responses);

		try {
			$this->client->get('https://remote.example/file', [
				Client::REMOTE_CHECK => function () {
					return ['8.8.8.8'];
				},
			]);
			$this->fail('redirect loop was not stopped');
		} catch (TooManyRedirectsException $e) {
			$this->assertCount(6, $calls, 'first request plus five redirects');
		}
	}

	/**
	 * Wie recordGuzzleRequests(), liest aber die Daten jedes Aufrufs bis zum Ende,
	 * so wie Guzzle es beim Senden tut. Eine Datei schließt Guzzle danach: Es
	 * verpackt sie in einen eigenen Strom, und der schließt sie, wenn er endet.
	 *
	 * @param Response[] $responses
	 * @return \ArrayObject die aufgezeichneten Aufrufe: [Methode, Adresse, Optionen, gelesene Daten]
	 */
	private function recordGuzzleUploads(array $responses): \ArrayObject {
		$calls = new \ArrayObject();
		$this->guzzleClient->method('request')
			->willReturnCallback(function ($method, $uri, $options) use ($calls, &$responses) {
				$body = $options['body'] ?? null;
				if (\is_resource($body)) {
					$sent = \stream_get_contents($body);
					\fclose($body);
				} elseif ($body instanceof \Psr\Http\Message\StreamInterface) {
					$sent = $body->getContents();
				} else {
					$sent = $body;
				}
				$calls[] = [$method, (string)$uri, $options, $sent];
				return \array_shift($responses);
			});
		return $calls;
	}

	/**
	 * 301 bis 303 machen aus jedem Aufruf ein GET ohne Daten. Für einen Upload
	 * hieße Folgen, dass nichts ankommt - der Aufrufer bekommt die Antwort und
	 * entscheidet.
	 *
	 * @dataProvider redirectsThatDropTheBody
	 */
	public function testCheckedPutReturnsRedirectsThatWouldDropTheBody(int $status): void {
		$calls = $this->recordGuzzleUploads([
			new Response($status, ['Location' => 'https://remote.example/elsewhere']),
			new Response(200),
		]);

		$response = $this->client->put('https://remote.example/file', [
			'body' => 'data',
			Client::REMOTE_CHECK => function () {
				return ['8.8.8.8'];
			},
		]);

		$this->assertSame($status, $response->getStatusCode());
		$this->assertCount(1, $calls);
		$this->assertSame('PUT', $calls[0][0]);
	}

	public function redirectsThatDropTheBody(): array {
		return [[301], [302], [303]];
	}

	/**
	 * 307 und 308 verlangen dieselbe Methode mit denselben Daten. Guzzle folgt
	 * ihnen von sich aus; mit der Prüfung muss das genauso gehen, sonst gehen
	 * Uploads verloren, die bisher ankamen.
	 *
	 * @dataProvider redirectsThatKeepTheBody
	 */
	public function testCheckedPutFollowsRedirectsThatKeepMethodAndBody(int $status, $body): void {
		$calls = $this->recordGuzzleUploads([
			new Response($status, ['Location' => '/moved/file']),
			new Response(201),
		]);
		$checked = [];

		$response = $this->client->put('https://remote.example/file', [
			'body' => $body,
			'auth' => ['token', 'password'],
			Client::REMOTE_CHECK => function (string $url) use (&$checked) {
				$checked[] = $url;
				return ['8.8.8.8'];
			},
		]);

		$this->assertSame(201, $response->getStatusCode());
		$this->assertSame(['https://remote.example/file', 'https://remote.example/moved/file'], $checked, 'every hop is checked');
		$this->assertCount(2, $calls);
		$this->assertSame(['PUT', 'https://remote.example/moved/file'], [$calls[1][0], $calls[1][1]]);
		$this->assertSame('data', $calls[0][3]);
		$this->assertSame('data', $calls[1][3], 'the second hop gets the whole body again');
		$this->assertSame(['token', 'password'], $calls[1][2]['auth']);
		$this->assertSame(['remote.example:443:8.8.8.8'], $calls[1][2]['curl'][CURLOPT_RESOLVE]);
	}

	public function redirectsThatKeepTheBody(): array {
		$file = static function () {
			$handle = \fopen('php://temp', 'w+b');
			\fwrite($handle, 'data');
			\rewind($handle);
			return $handle;
		};
		return [
			'307, Text' => [307, 'data'],
			'308, Text' => [308, 'data'],
			'307, Datei' => [307, $file()],
			'308, Datei' => [308, $file()],
			'308, Strom' => [308, \GuzzleHttp\Psr7\Utils::streamFor('data')],
		];
	}

	/**
	 * Wer mitten in einer Datei beginnt, bekommt nach der Weiterleitung nicht
	 * plötzlich die ganze.
	 */
	public function testCheckedPutResendsFromWhereTheBodyStarted(): void {
		$calls = $this->recordGuzzleUploads([
			new Response(308, ['Location' => '/moved']),
			new Response(201),
		]);
		$handle = \fopen('php://temp', 'w+b');
		\fwrite($handle, 'skipped-data');
		\fseek($handle, 8);

		$this->client->put('https://remote.example/file', [
			'body' => $handle,
			Client::REMOTE_CHECK => function () {
				return ['8.8.8.8'];
			},
		]);

		$this->assertSame('data', $calls[0][3]);
		$this->assertSame('data', $calls[1][3]);
	}

	/**
	 * Daten, die sich nicht noch einmal lesen lassen: nicht folgen, sonst käme
	 * am Ziel eine leere Datei an.
	 */
	public function testCheckedPutDoesNotFollowWhenTheBodyCannotBeReadAgain(): void {
		$calls = $this->recordGuzzleUploads([
			new Response(307, ['Location' => '/moved']),
			new Response(201),
		]);
		$once = new \GuzzleHttp\Psr7\NoSeekStream(\GuzzleHttp\Psr7\Utils::streamFor('data'));

		$response = $this->client->put('https://remote.example/file', [
			'body' => $once,
			Client::REMOTE_CHECK => function () {
				return ['8.8.8.8'];
			},
		]);

		$this->assertSame(307, $response->getStatusCode());
		$this->assertCount(1, $calls);
	}

	public function testCheckedPutRefusesRedirectToForbiddenTarget(): void {
		$calls = $this->recordGuzzleUploads([
			new Response(307, ['Location' => 'http://127.0.0.1/']),
			new Response(201),
		]);

		try {
			$this->client->put('https://remote.example/file', [
				'body' => 'data',
				Client::REMOTE_CHECK => function (string $url) {
					return \strpos($url, 'https://remote.example/') === 0 ? ['8.8.8.8'] : null;
				},
			]);
			$this->fail('upload was redirected to a forbidden target');
		} catch (RemoteNotAllowedException $e) {
			$this->assertStringContainsString('127.0.0.1', $e->getMessage());
		}
		$this->assertCount(1, $calls, 'only the first hop may connect');
	}

	public function testCheckedPutDoesNotSendCredentialsToAnotherHost(): void {
		$calls = $this->recordGuzzleUploads([
			new Response(308, ['Location' => 'https://other.example/file']),
			new Response(201),
		]);

		$this->client->put('https://remote.example/file', [
			'body' => 'data',
			'auth' => ['token', 'password'],
			Client::REMOTE_CHECK => function () {
				return ['8.8.8.8'];
			},
		]);

		$this->assertCount(2, $calls);
		$this->assertArrayNotHasKey('auth', $calls[1][2]);
	}

	/**
	 * @dataProvider curlResolveEntries
	 */
	public function testCurlResolveEntry(string $url, array $addresses, ?string $expected): void {
		$this->assertSame($expected, Client::curlResolveEntry($url, $addresses));
	}

	public function curlResolveEntries(): array {
		return [
			'https, Standardport' => ['https://remote.example/x', ['8.8.8.8'], 'remote.example:443:8.8.8.8'],
			'http, Standardport' => ['http://remote.example/x', ['8.8.8.8'], 'remote.example:80:8.8.8.8'],
			'eigener Port, IPv6' => ['https://remote.example:8443/', ['2001:db8::1', '8.8.8.8'], 'remote.example:8443:[2001:db8::1],8.8.8.8'],
			'keine Adressen' => ['https://remote.example/', [], null],
			'Adresse statt Name' => ['https://8.8.8.8/', ['8.8.8.8'], null],
			'IPv6-Adresse statt Name' => ['https://[2001:4860:4860::8888]/', ['2001:4860:4860::8888'], null],
		];
	}

	public function testPost() {
		$this->guzzleClient->method('post')
			->willReturn(new Response(200));
		$this->assertEquals(200, $this->client->post('http://localhost/', [])->getStatusCode());
	}

	public function testPut() {
		$this->guzzleClient->method('put')
			->willReturn(new Response(200));
		$this->assertEquals(200, $this->client->put('http://localhost/', [])->getStatusCode());
	}

	public function testDelete() {
		$this->guzzleClient->method('delete')
			->willReturn(new Response(201));
		$this->assertEquals(201, $this->client->delete('http://localhost/', [])->getStatusCode());
	}

	public function testOptions() {
		$this->guzzleClient->method('request')
			->willReturn(new Response(200));
		$this->assertEquals(200, $this->client->options('http://localhost/', [])->getStatusCode());
	}
}
