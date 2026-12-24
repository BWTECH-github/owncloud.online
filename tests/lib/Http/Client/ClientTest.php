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

		$this->expectException(RemoteNotAllowedException::class);
		$this->client->get('http://user:secret@internal.example/x', [
			Client::REMOTE_CHECK => function (string $url) {
				$this->assertSame('http://internal.example/x', $url);
				return null;
			},
		]);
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

	public function testCheckedPutDoesNotFollowRedirects(): void {
		$calls = $this->recordGuzzleRequests([
			new Response(302, ['Location' => 'http://127.0.0.1/']),
			new Response(200),
		]);

		$response = $this->client->put('https://remote.example/file', [
			'body' => 'data',
			Client::REMOTE_CHECK => function () {
				return ['8.8.8.8'];
			},
		]);

		$this->assertSame(302, $response->getStatusCode());
		$this->assertCount(1, $calls);
		$this->assertSame('PUT', $calls[0][0]);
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
