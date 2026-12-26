<?php
/**
 * @copyright Copyright (c) 2013 Thomas Tanghus (thomas@tanghus.net)
 * @copyright Copyright (c) 2015 Lukas Reschke lukas@owncloud.com
 *
 * This file is licensed under the Affero General Public License version 3 or
 * later.
 * See the COPYING-README file.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-12-26.
 * Changes:
 *   - getRemoteAddress(): cases for one and several proxies, forged, IPv6 and invalid entries
 *   - PHP 8.4 compatibility and owncloud.online design integration
 *   - php8.3 (#41449)
 */

namespace Test\AppFramework\Http;

use OC\AppFramework\Http\Request;
use OC\Security\CSRF\CsrfToken;
use OC\Security\CSRF\CsrfTokenGenerator;
use OC\Security\CSRF\CsrfTokenManager;
use OC\Security\CSRF\TokenStorage\SessionStorage;
use OCP\IConfig;
use OCP\IRequest;
use OCP\Security\ISecureRandom;
use Test\TestCase;

/**
 * Class RequestTest
 *
 * @package OC\AppFramework\Http
 */
class RequestTest extends TestCase {
	/** @var string */
	protected $stream = 'fakeinput://data';
	/** @var ISecureRandom | \PHPUnit\Framework\MockObject\MockObject */
	protected $secureRandom;
	/** @var IConfig | \PHPUnit\Framework\MockObject\MockObject */
	protected $config;
	/** @var CsrfTokenManager | \PHPUnit\Framework\MockObject\MockObject */
	protected $csrfTokenManager;

	protected function setUp(): void {
		parent::setUp();

		if (\in_array('fakeinput', \stream_get_wrappers())) {
			\stream_wrapper_unregister('fakeinput');
		}
		\stream_wrapper_register('fakeinput', 'Test\AppFramework\Http\RequestStream');

		$this->secureRandom = $this->getMockBuilder('\OCP\Security\ISecureRandom')->getMock();
		$this->config = $this->getMockBuilder('\OCP\IConfig')->getMock();
		$this->csrfTokenManager = $this->getMockBuilder('\OC\Security\CSRF\CsrfTokenManager')
			->disableOriginalConstructor()->getMock();
	}

	protected function tearDown(): void {
		\stream_wrapper_unregister('fakeinput');
		parent::tearDown();
	}

	public function testRequestAccessors() {
		$vars = [
			'get' => ['name' => 'John Q. Public', 'nickname' => 'Joey'],
			'method' => 'GET',
		];

		$request = new Request(
			$vars,
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		// Countable
		$this->assertCount(2, $request);
		// Array access
		$this->assertSame('Joey', $request['nickname']);
		// "Magic" accessors
		$this->assertSame('Joey', $request->{'nickname'});
		$this->assertArrayHasKey('nickname', $request);
		$this->assertTrue(isset($request->{'nickname'}));
		$this->assertFalse(isset($request->{'flickname'}));
		// Only testing 'get', but same approach for post, files etc.
		$this->assertSame('Joey', $request->get['nickname']);
		// Always returns null if variable not set.
		$this->assertNull($request->{'flickname'});
	}

	// urlParams has precedence over POST which has precedence over GET
	public function testPrecedence() {
		$vars = [
			'get' => ['name' => 'John Q. Public', 'nickname' => 'Joey'],
			'post' => ['name' => 'Jane Doe', 'nickname' => 'Janey'],
			'urlParams' => ['user' => 'jw', 'name' => 'Johnny Weissmüller'],
			'method' => 'GET'
		];

		$request = new Request(
			$vars,
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertCount(3, $request);
		$this->assertSame('Janey', $request->{'nickname'});
		$this->assertSame('Johnny Weissmüller', $request->{'name'});
	}

	/**
	 */
	public function testImmutableArrayAccess() {
		$this->expectException(\RuntimeException::class);

		$vars = [
			'get' => ['name' => 'John Q. Public', 'nickname' => 'Joey'],
			'method' => 'GET'
		];

		$request = new Request(
			$vars,
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$request['nickname'] = 'Janey';
	}

	/**
	 */
	public function testImmutableMagicAccess() {
		$this->expectException(\RuntimeException::class);

		$vars = [
			'get' => ['name' => 'John Q. Public', 'nickname' => 'Joey'],
			'method' => 'GET'
		];

		$request = new Request(
			$vars,
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$request->{'nickname'} = 'Janey';
	}

	/**
	 */
	public function testGetTheMethodRight() {
		$this->expectException(\LogicException::class);

		$vars = [
			'get' => ['name' => 'John Q. Public', 'nickname' => 'Joey'],
			'method' => 'GET',
		];

		$request = new Request(
			$vars,
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$request->post;
	}

	public function testTheMethodIsRight() {
		$vars = [
			'get' => ['name' => 'John Q. Public', 'nickname' => 'Joey'],
			'method' => 'GET',
		];

		$request = new Request(
			$vars,
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('GET', $request->method);
		$result = $request->get;
		$this->assertSame('John Q. Public', $result['name']);
		$this->assertSame('Joey', $result['nickname']);
	}

	public function testJsonPost() {
		global $data;
		$data = '{"name": "John Q. Public", "nickname": "Joey"}';
		$vars = [
			'method' => 'POST',
			'server' => ['CONTENT_TYPE' => 'application/json; utf-8']
		];

		$request = new Request(
			$vars,
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('POST', $request->method);
		$result = $request->post;
		$this->assertSame('John Q. Public', $result['name']);
		$this->assertSame('Joey', $result['nickname']);
		$this->assertSame('Joey', $request->params['nickname']);
		$this->assertSame('Joey', $request['nickname']);
	}

	public function testNotJsonPost() {
		global $data;
		$data = 'this is not valid json';
		$vars = [
			'method' => 'POST',
			'server' => ['CONTENT_TYPE' => 'application/json; utf-8']
		];

		$request = new Request(
			$vars,
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertEquals('POST', $request->method);
		$result = $request->post;
		// ensure there's no error attempting to decode the content
	}

	public function testPatch() {
		global $data;
		$data = \http_build_query(['name' => 'John Q. Public', 'nickname' => 'Joey'], '', '&');

		$vars = [
			'method' => 'PATCH',
			'server' => ['CONTENT_TYPE' => 'application/x-www-form-urlencoded'],
		];

		$request = new Request(
			$vars,
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('PATCH', $request->method);
		$result = $request->patch;

		$this->assertSame('John Q. Public', $result['name']);
		$this->assertSame('Joey', $result['nickname']);
	}

	public function testJsonPatchAndPut() {
		global $data;

		// PUT content
		$data = '{"name": "John Q. Public", "nickname": "Joey"}';
		$vars = [
			'method' => 'PUT',
			'server' => ['CONTENT_TYPE' => 'application/json; utf-8'],
		];

		$request = new Request(
			$vars,
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('PUT', $request->method);
		$result = $request->put;

		$this->assertSame('John Q. Public', $result['name']);
		$this->assertSame('Joey', $result['nickname']);

		// PATCH content
		$data = '{"name": "John Q. Public", "nickname": null}';
		$vars = [
			'method' => 'PATCH',
			'server' => ['CONTENT_TYPE' => 'application/json; utf-8'],
		];

		$request = new Request(
			$vars,
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('PATCH', $request->method);
		$result = $request->patch;

		$this->assertSame('John Q. Public', $result['name']);
		$this->assertNull($result['nickname']);
	}

	public function testPutStream() {
		global $data;
		$data = \file_get_contents(__DIR__ . '/../../../data/testimage.png');

		$vars = [
			'put' => $data,
			'method' => 'PUT',
			'server' => [
				'CONTENT_TYPE' => 'image/png',
				'CONTENT_LENGTH' => \strlen($data),
			],
		];

		$request = new Request(
			$vars,
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('PUT', $request->method);
		$resource = $request->put;
		$contents = \stream_get_contents($resource);
		$this->assertSame($data, $contents);

		try {
			$resource = $request->put;
		} catch (\LogicException $e) {
			return;
		}
		$this->fail('Expected LogicException.');
	}

	public function testDoubleGetParamOnPut() {
		$vars = [
			'method' => 'PUT',
			'server' => [],
		];

		$request = new Request(
			$vars,
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		// trigger decoding of the request
		$request->getParam('foo');

		$request->setUrlParameters([
			'var1' => 'value1',
			'var2' => 'value2'
		]);

		// it should be possible to get unlimited number of URL parameters
		// without reading the request body
		$var1 = $request->getParam('var1');
		$var2 = $request->getParam('var2');

		$this->assertEquals('value1', $var1);
		$this->assertEquals('value2', $var2);
	}

	public function testSetUrlParameters() {
		$vars = [
			'post' => [],
			'method' => 'POST',
			'urlParams' => ['id' => '2'],
		];

		$request = new Request(
			$vars,
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$newParams = ['id' => '3', 'test' => 'test2'];
		$request->setUrlParameters($newParams);
		$this->assertSame('test2', $request->getParam('test'));
		$this->assertEquals('3', $request->getParam('id'));
		$this->assertEquals('3', $request->getParams()['id']);
	}

	public function testGetIdWithModUnique() {
		$vars = [
			'server' => [
				'UNIQUE_ID' => 'GeneratedUniqueIdByModUnique'
			],
		];

		$request = new Request(
			$vars,
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('GeneratedUniqueIdByModUnique', $request->getId());
	}

	public function providesGetIdWithValidXRequestID() {
		return [
			['6241e4ae-ca5d-49e6-948c-6c9e20624361'],
			['6241e4ae+ca5d+49e6+948c+6c9e20624361'],
			['6241e4ae/ca5d/49e6/948c/6c9e20624361'],
			['6241e4ae_ca5d_49e6_948c_6c9e20624361'],
			['6241e4ae=ca5d=49e6=948c=6c9e20624361'],
			['6241e4ae.ca5d.49e6.948c.6c9e20624361'],
			['6241e4ae:ca5d:49e6:948c:6c9e20624361'],
			['12-34-56-78-9A-BC_1985-04-12T23:20:50.52Z'],
		];
	}

	/**
	 * @dataProvider providesGetIdWithValidXRequestID
	 */
	public function testGetIdWithValidXRequestID($xRequestID) {
		$vars = [
			'server' => [
				'HTTP_X_REQUEST_ID' => $xRequestID
			],
		];

		$request = new Request(
			$vars,
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame($xRequestID, $request->getId());
	}
	public function providesGetIdWithInvalidXRequestID() {
		return [
			['too-short'],
			[
				'too-long--too-long--too-long--too-long--too-long--'.
				'too-long--too-long--too-long--too-long--too-long--'.
				'too-long--too-long--too-long--too-long--too-long--'.
				'too-long--too-long--too-long--too-long--too-long--x'
			],
			['6241e4ae ca5d 49e6 948c 6c9e20624361'],
			['6241e4ae#ca5d#49e6#948c#6c9e20624361'],
			['6241e4ae%ca5d%49e6%948c%6c9e20624361'],
			['6241e4ae"ca5d"49e6"948c"6c9e20624361'],
			['6241e4ae\'ca5d\'49e6\'948c\'6c9e20624361'],
		];
	}

	/**
	 * @dataProvider providesGetIdWithInvalidXRequestID
	 */
	public function testGetIdWithInvalidXRequestID($xRequestID) {
		$this->expectException(\InvalidArgumentException::class);

		$vars = [
			'server' => [
				'HTTP_X_REQUEST_ID' => $xRequestID
			],
		];

		$request = new Request(
			$vars,
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$request->getId();
	}

	public function testGetIdWithoutModUnique() {
		$this->secureRandom->expects($this->once())
			->method('generate')
			->with('20')
			->will($this->returnValue('GeneratedByOwnCloudItself'));

		$request = new Request(
			[],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('GeneratedByOwnCloudItself', $request->getId());
	}

	public function testGetIdWithoutModUniqueStable() {
		$request = new Request(
			[],
			\OC::$server->getSecureRandom(),
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);
		$firstId = $request->getId();
		$secondId = $request->getId();
		$this->assertSame($firstId, $secondId);
	}

	public function testGetRemoteAddressWithoutTrustedRemote() {
		$this->config
			->expects($this->once())
			->method('getSystemValue')
			->with('trusted_proxies')
			->will($this->returnValue([]));

		$request = new Request(
			[
				'server' => [
					'REMOTE_ADDR' => '10.0.0.2',
					'HTTP_X_FORWAR	DED' => '10.4.0.5, 10.4.0.4',
					'HTTP_X_FORWARDED_FOR' => '192.168.0.233'
				],
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('10.0.0.2', $request->getRemoteAddress());
	}

	public function testGetRemoteAddressWithNoTrustedHeader() {
		$this->config
			->expects($this->exactly(2))
			->method('getSystemValue')
			->withConsecutive(
				['trusted_proxies'],
				['forwarded_for_headers'],
			)
			->willReturnOnConsecutiveCalls(
				['10.0.0.2'],
				[],
			);

		$request = new Request(
			[
				'server' => [
					'REMOTE_ADDR' => '10.0.0.2',
					'HTTP_X_FORWARDED' => '10.4.0.5, 10.4.0.4',
					'HTTP_X_FORWARDED_FOR' => '192.168.0.233'
				],
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('10.0.0.2', $request->getRemoteAddress());
	}

	public function testGetRemoteAddressWithSingleTrustedRemote() {
		$this->config
			->expects($this->exactly(2))
			->method('getSystemValue')
			->withConsecutive(
				['trusted_proxies'],
				['forwarded_for_headers'],
			)
			->willReturnOnConsecutiveCalls(
				['10.0.0.2'],
				['HTTP_X_FORWARDED'],
			);

		$request = new Request(
			[
				'server' => [
					'REMOTE_ADDR' => '10.0.0.2',
					'HTTP_X_FORWARDED' => '10.4.0.5, 10.4.0.4',
					'HTTP_X_FORWARDED_FOR' => '192.168.0.233'
				],
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		// der rechte Eintrag: Ihn hat der Proxy angehängt, den linken kann der
		// Client mitgeschickt haben
		$this->assertSame('10.4.0.4', $request->getRemoteAddress());
	}

	public function testGetRemoteAddressVerifyPriorityHeader() {
		$this->config
			->expects($this->exactly(2))
			->method('getSystemValue')
			->withConsecutive(
				['trusted_proxies'],
				['forwarded_for_headers'],
			)
			->willReturnOnConsecutiveCalls(
				['10.0.0.2'],
				['HTTP_CLIENT_IP', 'HTTP_X_FORWARDED_FOR', 'HTTP_X_FORWARDED'],
			);

		$request = new Request(
			[
				'server' => [
					'REMOTE_ADDR' => '10.0.0.2',
					'HTTP_X_FORWARDED' => '10.4.0.5, 10.4.0.4',
					'HTTP_X_FORWARDED_FOR' => '192.168.0.233'
				],
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('192.168.0.233', $request->getRemoteAddress());
	}

	/**
	 * Legt `trusted_proxies` und `forwarded_for_headers` für einen Test fest.
	 * Alle anderen Schlüssel liefern ihren Vorgabewert. Nur einmal je Test
	 * aufrufen: Es gilt die zuerst hinterlegte Antwort.
	 *
	 * @param mixed $trustedProxies
	 * @param array|null $forwardedForHeaders null: nicht gesetzt, es gilt die Vorgabe
	 */
	private function mockProxyConfig($trustedProxies, ?array $forwardedForHeaders = null): void {
		$this->config
			->method('getSystemValue')
			->willReturnCallback(function ($key, $default = '') use ($trustedProxies, $forwardedForHeaders) {
				if ($key === 'trusted_proxies') {
					return $trustedProxies;
				}
				if ($key === 'forwarded_for_headers' && $forwardedForHeaders !== null) {
					return $forwardedForHeaders;
				}
				return $default;
			});
	}

	/**
	 * @param array $server
	 * @return Request
	 */
	private function requestWithServerVars(array $server): Request {
		return new Request(
			['server' => $server],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);
	}

	/**
	 * Adressen in den Fällen: 10.0.0.2 ist der Proxy, der den Server anspricht,
	 * 10.0.0.3 ein Proxy davor, 203.0.113.7 der Client und 198.51.100.66 eine
	 * Adresse, die der Client selbst in die Kopfzeile geschrieben hat.
	 *
	 * @return array
	 */
	public function remoteAddressBehindProxiesProvider(): array {
		return [
			// ein Proxy
			'one proxy that sets the header' => [
				['10.0.0.2'], null,
				['REMOTE_ADDR' => '10.0.0.2', 'HTTP_X_FORWARDED_FOR' => '203.0.113.7'],
				'203.0.113.7',
			],
			'one proxy that appends to a forged entry' => [
				['10.0.0.2'], null,
				['REMOTE_ADDR' => '10.0.0.2', 'HTTP_X_FORWARDED_FOR' => '198.51.100.66, 203.0.113.7'],
				'203.0.113.7',
			],
			// damit bestand eine Anfrage von außen die Prüfung auf localhost
			'forged localhost on the left' => [
				['10.0.0.2'], null,
				['REMOTE_ADDR' => '10.0.0.2', 'HTTP_X_FORWARDED_FOR' => '127.0.0.1, 203.0.113.7'],
				'203.0.113.7',
			],
			'forged entry that names the proxy' => [
				['10.0.0.2'], null,
				['REMOTE_ADDR' => '10.0.0.2', 'HTTP_X_FORWARDED_FOR' => '10.0.0.2, 203.0.113.7'],
				'203.0.113.7',
			],
			'several forged entries with uneven spacing' => [
				['10.0.0.2'], null,
				['REMOTE_ADDR' => '10.0.0.2', 'HTTP_X_FORWARDED_FOR' => "198.51.100.66,::1 ,\t10.0.0.2,  203.0.113.7 "],
				'203.0.113.7',
			],

			// zwei Proxys hintereinander
			'two listed proxies' => [
				['10.0.0.2', '10.0.0.3'], null,
				['REMOTE_ADDR' => '10.0.0.2', 'HTTP_X_FORWARDED_FOR' => '203.0.113.7, 10.0.0.3'],
				'203.0.113.7',
			],
			'two listed proxies and a forged entry' => [
				['10.0.0.2', '10.0.0.3'], null,
				['REMOTE_ADDR' => '10.0.0.2', 'HTTP_X_FORWARDED_FOR' => '198.51.100.66, 203.0.113.7, 10.0.0.3'],
				'203.0.113.7',
			],
			// Verhaltensänderung: Fehlt der vordere Proxy in der Liste, gilt er
			// als Client - was links von ihm steht, ist nicht belegt.
			'only the last of two proxies is listed' => [
				['10.0.0.2'], null,
				['REMOTE_ADDR' => '10.0.0.2', 'HTTP_X_FORWARDED_FOR' => '203.0.113.7, 10.0.0.3'],
				'10.0.0.3',
			],
			'only listed proxies in the header' => [
				['10.0.0.2', '10.0.0.3'], null,
				['REMOTE_ADDR' => '10.0.0.2', 'HTTP_X_FORWARDED_FOR' => '10.0.0.3'],
				'10.0.0.3',
			],
			// Der innerste Proxy läuft oft auf demselben Rechner. Eine Anfrage,
			// die nachweislich von weiter draußen kam, darf nie als eine von
			// localhost gelten.
			'proxy on this machine, client not readable' => [
				['127.0.0.1', '10.0.0.3'], null,
				['REMOTE_ADDR' => '127.0.0.1', 'HTTP_X_FORWARDED_FOR' => 'unknown, 10.0.0.3'],
				'10.0.0.3',
			],
			'proxy on this machine behind a socket' => [
				['unix:', '10.0.0.3'], null,
				['REMOTE_ADDR' => 'unix:', 'HTTP_X_FORWARDED_FOR' => '198.51.100.66, 203.0.113.7, 10.0.0.3, unix:'],
				'203.0.113.7',
			],
			'only a socket in the header' => [
				['127.0.0.1', 'unix:'], null,
				['REMOTE_ADDR' => '127.0.0.1', 'HTTP_X_FORWARDED_FOR' => 'unix:'],
				'127.0.0.1',
			],

			// IPv6: Es zählt die Adresse, nicht ihre Schreibweise
			'IPv6 proxy listed in another spelling' => [
				['2001:db8::2'], null,
				['REMOTE_ADDR' => '2001:0DB8:0000:0000:0000:0000:0000:0002', 'HTTP_X_FORWARDED_FOR' => '203.0.113.7'],
				'203.0.113.7',
			],
			'two IPv6 proxies in other spellings and a forged entry' => [
				['2001:db8::2', '2001:DB8:0:0:0:0:0:3'], null,
				['REMOTE_ADDR' => '2001:db8:0::2', 'HTTP_X_FORWARDED_FOR' => '2001:db8::66, 2001:db8::7, 2001:0db8::0003'],
				'2001:db8::7',
			],
			// ::ffff:10.0.0.2 ist eine andere Adresse als 10.0.0.2 und erhält
			// kein Vertrauen, nur weil die IPv4-Adresse eingetragen ist.
			'IPv4 address written as IPv6 is another address' => [
				['10.0.0.2'], null,
				['REMOTE_ADDR' => '::ffff:10.0.0.2', 'HTTP_X_FORWARDED_FOR' => '198.51.100.66'],
				'::ffff:10.0.0.2',
			],

			// Ein ungültiger Eintrag beendet die Suche: Alles links davon kann
			// vom Client stammen.
			'invalid entry on the right' => [
				['10.0.0.2'], null,
				['REMOTE_ADDR' => '10.0.0.2', 'HTTP_X_FORWARDED_FOR' => '198.51.100.66, unknown'],
				'10.0.0.2',
			],
			'invalid entry between a forged entry and a proxy' => [
				['10.0.0.2', '10.0.0.3'], null,
				['REMOTE_ADDR' => '10.0.0.2', 'HTTP_X_FORWARDED_FOR' => '198.51.100.66, unknown, 10.0.0.3'],
				'10.0.0.3',
			],

			// Manche Loadbalancer nennen den Port des Clients mit
			'address with a port on the right' => [
				['10.0.0.2'], null,
				['REMOTE_ADDR' => '10.0.0.2', 'HTTP_X_FORWARDED_FOR' => '198.51.100.66, 203.0.113.7:4711'],
				'203.0.113.7',
			],
			'client and listed proxy with a port' => [
				['127.0.0.1', '10.0.0.3'], null,
				['REMOTE_ADDR' => '127.0.0.1', 'HTTP_X_FORWARDED_FOR' => '203.0.113.7:4711, 10.0.0.3:443'],
				'203.0.113.7',
			],
			'IPv6 address with a port' => [
				['10.0.0.2'], null,
				['REMOTE_ADDR' => '10.0.0.2', 'HTTP_X_FORWARDED_FOR' => '[2001:db8::7]:4711'],
				'2001:db8::7',
			],
			'IPv6 address in brackets' => [
				['10.0.0.2'], null,
				['REMOTE_ADDR' => '10.0.0.2', 'HTTP_X_FORWARDED_FOR' => '[2001:db8::7]'],
				'2001:db8::7',
			],
			'something that only looks like an address with a port' => [
				['10.0.0.2'], null,
				['REMOTE_ADDR' => '10.0.0.2', 'HTTP_X_FORWARDED_FOR' => '198.51.100.66, 999.0.113.7:4711'],
				'10.0.0.2',
			],
			'empty entry on the right' => [
				['10.0.0.2'], null,
				['REMOTE_ADDR' => '10.0.0.2', 'HTTP_X_FORWARDED_FOR' => '198.51.100.66,'],
				'10.0.0.2',
			],
			'header without an address' => [
				['10.0.0.2'], null,
				['REMOTE_ADDR' => '10.0.0.2', 'HTTP_X_FORWARDED_FOR' => 'unknown'],
				'10.0.0.2',
			],

			// forwarded_for_headers: weiter in der eingetragenen Reihenfolge,
			// jede Liste für sich von rechts gelesen
			'next header when the first one has no usable address' => [
				['10.0.0.2'], ['HTTP_X_FORWARDED_FOR', 'HTTP_X_FORWARDED'],
				['REMOTE_ADDR' => '10.0.0.2', 'HTTP_X_FORWARDED_FOR' => 'unknown', 'HTTP_X_FORWARDED' => '198.51.100.66, 203.0.113.7'],
				'203.0.113.7',
			],

			'outermost proxy of the first header that names one' => [
				['127.0.0.1', '10.0.0.3', '10.0.0.4'], ['HTTP_X_FORWARDED_FOR', 'HTTP_X_FORWARDED'],
				['REMOTE_ADDR' => '127.0.0.1', 'HTTP_X_FORWARDED_FOR' => '10.0.0.3', 'HTTP_X_FORWARDED' => '10.0.0.4'],
				'10.0.0.3',
			],

			// Vergleich mit trusted_proxies
			'entries in the list with spaces' => [
				['10.0.0.2 ', ' 10.0.0.3'], null,
				['REMOTE_ADDR' => '10.0.0.2', 'HTTP_X_FORWARDED_FOR' => '203.0.113.7, 10.0.0.3'],
				'203.0.113.7',
			],
			'socket that is listed by its name' => [
				['unix:'], null,
				['REMOTE_ADDR' => 'unix:', 'HTTP_X_FORWARDED_FOR' => '198.51.100.66, 203.0.113.7'],
				'203.0.113.7',
			],
			// "true" galt im losen Vergleich als jede Adresse
			'boolean in the list trusts nobody' => [
				[true], null,
				['REMOTE_ADDR' => '203.0.113.7', 'HTTP_X_FORWARDED_FOR' => '198.51.100.66'],
				'203.0.113.7',
			],
			'range in CIDR notation is not resolved' => [
				['10.0.0.0/24'], null,
				['REMOTE_ADDR' => '10.0.0.2', 'HTTP_X_FORWARDED_FOR' => '198.51.100.66'],
				'10.0.0.2',
			],
			'request that does not come from a listed proxy' => [
				['10.0.0.2'], null,
				['REMOTE_ADDR' => '203.0.113.7', 'HTTP_X_FORWARDED_FOR' => '198.51.100.66'],
				'203.0.113.7',
			],
		];
	}

	/**
	 * Die Kopfzeile wird von rechts gelesen: Jeder Proxy hängt die Adresse
	 * seiner Gegenstelle hinten an, links steht, was der Client mitgeschickt hat.
	 *
	 * @dataProvider remoteAddressBehindProxiesProvider
	 *
	 * @param mixed $trustedProxies
	 * @param array|null $forwardedForHeaders
	 * @param array $server
	 * @param string $expected
	 */
	public function testGetRemoteAddressBehindProxies($trustedProxies, ?array $forwardedForHeaders, array $server, string $expected): void {
		$this->mockProxyConfig($trustedProxies, $forwardedForHeaders);

		$request = $this->requestWithServerVars($server);

		$this->assertSame($expected, $request->getRemoteAddress());
	}

	/**
	 * Die Anmeldebremse zählt je Adresse. Wer vor jede Anfrage einen anderen
	 * Eintrag setzt, darf damit keine neue Adresse und keinen neuen Zähler
	 * bekommen.
	 */
	public function testGetRemoteAddressStaysTheSameWhileForgedEntriesChange(): void {
		$this->mockProxyConfig(['10.0.0.2']);

		$addresses = [];
		for ($i = 1; $i <= 8; $i++) {
			$request = $this->requestWithServerVars([
				'REMOTE_ADDR' => '10.0.0.2',
				'HTTP_X_FORWARDED_FOR' => "198.51.100.$i, 203.0.113.7",
			]);
			$addresses[] = $request->getRemoteAddress();
		}

		$this->assertSame(['203.0.113.7'], \array_values(\array_unique($addresses)));
	}

	/**
	 * @return array
	 */
	public function httpProtocolProvider() {
		return [
			// Valid HTTP 1.0
			['HTTP/1.0', 'HTTP/1.0'],
			['http/1.0', 'HTTP/1.0'],
			['HTTp/1.0', 'HTTP/1.0'],

			// Valid HTTP 1.1
			['HTTP/1.1', 'HTTP/1.1'],
			['http/1.1', 'HTTP/1.1'],
			['HTTp/1.1', 'HTTP/1.1'],

			// Valid HTTP 2.0
			['HTTP/2', 'HTTP/2'],
			['http/2', 'HTTP/2'],
			['HTTp/2', 'HTTP/2'],

			// Invalid
			['HTTp/394', 'HTTP/1.1'],
			['InvalidProvider/1.1', 'HTTP/1.1'],
			[null, 'HTTP/1.1'],
			['', 'HTTP/1.1'],

		];
	}

	/**
	 * @dataProvider httpProtocolProvider
	 *
	 * @param mixed $input
	 * @param string $expected
	 */
	public function testGetHttpProtocol($input, $expected) {
		$request = new Request(
			[
				'server' => [
					'SERVER_PROTOCOL' => $input,
				],
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame($expected, $request->getHttpProtocol());
	}

	public function testGetServerProtocolWithOverride() {
		$this->config
			->expects($this->exactly(3))
			->method('getSystemValue')
			->withConsecutive(
				['overwriteprotocol'],
				['overwritecondaddr'],
				['overwriteprotocol'],
			)
			->willReturnOnConsecutiveCalls(
				'customProtocol',
				'',
				'customProtocol',
			);

		$request = new Request(
			[],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('customProtocol', $request->getServerProtocol());
	}

	public function testGetServerProtocolWithProtoValid() {
		$this->config
			->expects($this->exactly(2))
			->method('getSystemValue')
			->with('overwriteprotocol')
			->will($this->returnValue(''));

		$requestHttps = new Request(
			[
				'server' => [
					'HTTP_X_FORWARDED_PROTO' => 'HtTpS'
				],
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);
		$requestHttp = new Request(
			[
				'server' => [
					'HTTP_X_FORWARDED_PROTO' => 'HTTp'
				],
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('https', $requestHttps->getServerProtocol());
		$this->assertSame('http', $requestHttp->getServerProtocol());
	}

	public function testGetServerProtocolWithHttpsServerValueOn() {
		$this->config
			->expects($this->once())
			->method('getSystemValue')
			->with('overwriteprotocol')
			->will($this->returnValue(''));

		$request = new Request(
			[
				'server' => [
					'HTTPS' => 'on'
				],
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);
		$this->assertSame('https', $request->getServerProtocol());
	}

	public function testGetServerProtocolWithHttpsServerValueOff() {
		$this->config
			->expects($this->once())
			->method('getSystemValue')
			->with('overwriteprotocol')
			->will($this->returnValue(''));

		$request = new Request(
			[
				'server' => [
					'HTTPS' => 'off'
				],
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);
		$this->assertSame('http', $request->getServerProtocol());
	}

	public function testGetServerProtocolWithHttpsServerValueEmpty() {
		$this->config
			->expects($this->once())
			->method('getSystemValue')
			->with('overwriteprotocol')
			->will($this->returnValue(''));

		$request = new Request(
			[
				'server' => [
					'HTTPS' => ''
				],
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);
		$this->assertSame('http', $request->getServerProtocol());
	}

	public function testGetServerProtocolDefault() {
		$this->config
			->expects($this->once())
			->method('getSystemValue')
			->with('overwriteprotocol')
			->will($this->returnValue(''));

		$request = new Request(
			[],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);
		$this->assertSame('http', $request->getServerProtocol());
	}

	public function testGetServerProtocolBehindLoadBalancers() {
		$this->config
			->expects($this->once())
			->method('getSystemValue')
			->with('overwriteprotocol')
			->will($this->returnValue(''));

		$request = new Request(
			[
				'server' => [
					'HTTP_X_FORWARDED_PROTO' => 'https,http,http'
				],
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('https', $request->getServerProtocol());
	}

	/**
	 * @dataProvider userAgentProvider
	 * @param string $testAgent
	 * @param array $userAgent
	 * @param bool $matches
	 */
	public function testUserAgent($testAgent, $userAgent, $matches) {
		$request = new Request(
			[
						'server' => [
								'HTTP_USER_AGENT' => $testAgent,
						]
				],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame($matches, $request->isUserAgent($userAgent));
	}

	/**
	 * @dataProvider userAgentProvider
	 * @param string $testAgent
	 * @param array $userAgent
	 * @param bool $matches
	 */
	public function testUndefinedUserAgent($testAgent, $userAgent, $matches) {
		$request = new Request(
			[],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertFalse($request->isUserAgent($userAgent));
	}

	/**
	 * @return array
	 */
	public function userAgentProvider() {
		return [
			[
				'Mozilla/4.0 (compatible; MSIE 8.0; Windows NT 5.1; Trident/4.0)',
				[
					Request::USER_AGENT_IE
				],
				true,
			],
			[
				'Mozilla/5.0 (X11; Linux i686; rv:24.0) Gecko/20100101 Firefox/24.0',
				[
					Request::USER_AGENT_IE
				],
				false,
			],
			[
				'Mozilla/5.0 (Linux; Android 4.4; Nexus 4 Build/KRT16S) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/31.0.1650.59 Mobile Safari/537.36',
				[
					Request::USER_AGENT_ANDROID_MOBILE_CHROME
				],
				true,
			],
			[
				'Mozilla/4.0 (compatible; MSIE 8.0; Windows NT 5.1; Trident/4.0)',
				[
					Request::USER_AGENT_ANDROID_MOBILE_CHROME
				],
				false,
			],
			[
				'Mozilla/4.0 (compatible; MSIE 8.0; Windows NT 5.1; Trident/4.0)',
				[
					Request::USER_AGENT_IE,
					Request::USER_AGENT_ANDROID_MOBILE_CHROME,
				],
				true,
			],
			[
				'Mozilla/5.0 (Linux; Android 4.4; Nexus 4 Build/KRT16S) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/31.0.1650.59 Mobile Safari/537.36',
				[
					Request::USER_AGENT_IE,
					Request::USER_AGENT_ANDROID_MOBILE_CHROME,
				],
				true,
			],
			[
				'Mozilla/5.0 (X11; Linux i686; rv:24.0) Gecko/20100101 Firefox/24.0',
				[
					Request::USER_AGENT_FREEBOX
				],
				false,
			],
			[
				'Mozilla/5.0',
				[
					Request::USER_AGENT_FREEBOX
				],
				true,
			],
			[
				'Fake Mozilla/5.0',
				[
					Request::USER_AGENT_FREEBOX
				],
				false,
			],
		];
	}

	public function testInsecureServerHostServerNameHeader() {
		$request = new Request(
			[
				'server' => [
					'SERVER_NAME' => 'from.server.name:8080',
				]
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('from.server.name:8080', $request->getInsecureServerHost());
	}

	public function testInsecureServerHostHttpHostHeader() {
		$request = new Request(
			[
				'server' => [
					'SERVER_NAME' => 'from.server.name:8080',
					'HTTP_HOST' => 'from.host.header:8080',
				]
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('from.host.header:8080', $request->getInsecureServerHost());
	}

	public function testInsecureServerHostHttpFromForwardedHeaderSingle() {
		$request = new Request(
			[
				'server' => [
					'SERVER_NAME' => 'from.server.name:8080',
					'HTTP_HOST' => 'from.host.header:8080',
					'HTTP_X_FORWARDED_HOST' => 'from.forwarded.host:8080',
				]
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('from.forwarded.host:8080', $request->getInsecureServerHost());
	}

	public function testInsecureServerHostHttpFromForwardedHeaderStacked() {
		$request = new Request(
			[
				'server' => [
					'SERVER_NAME' => 'from.server.name:8080',
					'HTTP_HOST' => 'from.host.header:8080',
					'HTTP_X_FORWARDED_HOST' => 'from.forwarded.host2:8080,another.one:9000',
				]
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('from.forwarded.host2:8080', $request->getInsecureServerHost());
	}

	public function testGetServerHostWithOverwriteHost() {
		$this->config
			->expects($this->exactly(3))
			->method('getSystemValue')
			->withConsecutive(
				['overwritehost'],
				['overwritecondaddr'],
				['overwritehost'],
			)
			->willReturnOnConsecutiveCalls(
				'my.overwritten.host',
				'',
				'my.overwritten.host',
			);

		$request = new Request(
			[],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('my.overwritten.host', $request->getServerHost());
	}

	public function testGetServerHostWithTrustedDomain() {
		$this->config
			->expects($this->exactly(2))
			->method('getSystemValue')
			->withConsecutive(
				['overwritehost'],
				['trusted_domains'],
			)
			->willReturnOnConsecutiveCalls(
				'',
				['my.trusted.host'],
			);

		$request = new Request(
			[
				'server' => [
					'HTTP_X_FORWARDED_HOST' => 'my.trusted.host',
				],
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('my.trusted.host', $request->getServerHost());
	}

	public function testGetServerHostWithUntrustedDomain() {
		$this->config
			->expects($this->exactly(3))
			->method('getSystemValue')
			->withConsecutive(
				['overwritehost'],
				['trusted_domains'],
				['trusted_domains'],
			)
			->willReturnOnConsecutiveCalls(
				'',
				['my.trusted.host'],
				['my.trusted.host'],
			);

		$request = new Request(
			[
				'server' => [
					'HTTP_X_FORWARDED_HOST' => 'my.untrusted.host',
				],
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('my.trusted.host', $request->getServerHost());
	}

	/**
	 * Nach dem Entfernen von Einträgen (z. B. `occ config:system:delete
	 * trusted_domains 0`) beginnt die Liste nicht mehr bei Schlüssel 0.
	 */
	public function testGetServerHostWithUntrustedDomainAndNonSequentialKeys() {
		$this->config
			->expects($this->exactly(3))
			->method('getSystemValue')
			->withConsecutive(
				['overwritehost'],
				['trusted_domains'],
				['trusted_domains'],
			)
			->willReturnOnConsecutiveCalls(
				'',
				[2 => 'my.trusted.host', 5 => 'my.other.host'],
				[2 => 'my.trusted.host', 5 => 'my.other.host'],
			);

		$request = new Request(
			[
				'server' => [
					'HTTP_X_FORWARDED_HOST' => 'my.untrusted.host',
				],
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('my.trusted.host', $request->getServerHost());
	}

	/**
	 * Ein trusted_domains-Wert, der keine Liste ist, gilt wie bei der
	 * Domainprüfung als nicht gesetzt – statt des ersten Zeichens der
	 * Zeichenkette kommt ein leerer Host zurück.
	 */
	public function testGetServerHostWithUntrustedDomainAndTrustedDomainsNotAList() {
		$this->config
			->expects($this->exactly(3))
			->method('getSystemValue')
			->withConsecutive(
				['overwritehost'],
				['trusted_domains'],
				['trusted_domains'],
			)
			->willReturnOnConsecutiveCalls(
				'',
				'my.trusted.host',
				'my.trusted.host',
			);

		$request = new Request(
			[
				'server' => [
					'HTTP_X_FORWARDED_HOST' => 'my.untrusted.host',
				],
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('', $request->getServerHost());
	}

	public function testGetServerHostWithNoTrustedDomain() {
		$this->config
			->expects($this->exactly(3))
			->method('getSystemValue')
			->withConsecutive(
				['overwritehost'],
				['trusted_domains'],
				['trusted_domains'],
			)
			->willReturnOnConsecutiveCalls(
				'',
				[],
				[],
			);

		$request = new Request(
			[
				'server' => [
					'HTTP_X_FORWARDED_HOST' => 'my.untrusted.host',
				],
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('', $request->getServerHost());
	}

	public function testGetOverwriteHostDefaultNull() {
		$this->config
			->expects($this->once())
			->method('getSystemValue')
			->with('overwritehost')
			->will($this->returnValue(''));
		$request = new Request(
			[],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertNull(self::invokePrivate($request, 'getOverwriteHost'));
	}

	public function testGetOverwriteHostWithOverwrite() {
		$this->config
			->expects($this->exactly(3))
			->method('getSystemValue')
			->withConsecutive(
				['overwritehost'],
				['overwritecondaddr'],
				['overwritehost'],
			)
			->willReturnOnConsecutiveCalls(
				'www.owncloud.com',
				'',
				'www.owncloud.com',
			);

		$request = new Request(
			[],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('www.owncloud.com', self::invokePrivate($request, 'getOverwriteHost'));
	}

	public function testGetPathInfoWithSetEnv() {
		$request = new Request(
			[
				'server' => [
					'PATH_INFO' => 'apps/files/',
				]
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('apps/files/', $request->getPathInfo());
	}

	public function testGetPathInfoWithPathInfoBeingEmpty() {
		$request = new Request(
			[
				'server' => [
					'PATH_INFO' => '',
					'REQUEST_URI' => '/index.php/apps/files/?dir=/',
					'SCRIPT_NAME' => 'index.php'
				]
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame('/apps/files/', $request->getPathInfo());
	}

	/**
	 */
	public function testGetPathInfoNotProcessible() {
		$this->expectException(\Exception::class);
		$this->expectExceptionMessage('The requested uri(/foo.php) cannot be processed by the script \'/var/www/index.php\')');

		$request = new Request(
			[
				'server' => [
					'REQUEST_URI' => '/foo.php',
					'SCRIPT_NAME' => '/var/www/index.php',
				]
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$request->getPathInfo();
	}

	/**
	 */
	public function testGetRawPathInfoNotProcessible() {
		$this->expectException(\Exception::class);
		$this->expectExceptionMessage('The requested uri(/foo.php) cannot be processed by the script \'/var/www/index.php\')');

		$request = new Request(
			[
				'server' => [
					'REQUEST_URI' => '/foo.php',
					'SCRIPT_NAME' => '/var/www/index.php',
				]
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$request->getRawPathInfo();
	}

	/**
	 * @dataProvider genericPathInfoProvider
	 * @param string $requestUri
	 * @param string $scriptName
	 * @param string $expected
	 */
	public function testGetPathInfoWithoutSetEnvGeneric($requestUri, $scriptName, $expected) {
		$request = new Request(
			[
				'server' => [
					'REQUEST_URI' => $requestUri,
					'SCRIPT_NAME' => $scriptName,
				]
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame($expected, $request->getPathInfo());
	}

	/**
	 * @dataProvider genericPathInfoProvider
	 * @param string $requestUri
	 * @param string $scriptName
	 * @param string $expectedGetPathInfo
	 * @param string $expectedGetRawPathInfo
	 */
	public function testGetRawPathInfoWithoutSetEnvGeneric($requestUri, $scriptName, $expectedGetPathInfo, $expectedGetRawPathInfo) {
		if ($expectedGetRawPathInfo === '') {
			$expected = $expectedGetPathInfo;
		} else {
			$expected = $expectedGetRawPathInfo;
		}
		$request = new Request(
			[
				'server' => [
					'REQUEST_URI' => $requestUri,
					'SCRIPT_NAME' => $scriptName,
				]
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame($expected, $request->getRawPathInfo());
	}

	/**
	 * @dataProvider rawPathInfoProvider
	 * @param string $requestUri
	 * @param string $scriptName
	 * @param string $expected
	 */
	public function testGetRawPathInfoWithoutSetEnv($requestUri, $scriptName, $expected) {
		$request = new Request(
			[
				'server' => [
					'REQUEST_URI' => $requestUri,
					'SCRIPT_NAME' => $scriptName,
				]
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame($expected, $request->getRawPathInfo());
	}

	/**
	 * @dataProvider pathInfoProvider
	 * @param string $requestUri
	 * @param string $scriptName
	 * @param string $expected
	 */
	public function testGetPathInfoWithoutSetEnv($requestUri, $scriptName, $expected) {
		$request = new Request(
			[
				'server' => [
					'REQUEST_URI' => $requestUri,
					'SCRIPT_NAME' => $scriptName,
				]
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame($expected, $request->getPathInfo());
	}

	/**
	 * @return array
	 */
	public function genericPathInfoProvider() {
		return [
			['/core/index.php?XDEBUG_SESSION_START=14600', '/core/index.php', '', ''],
			['/index.php/apps/files/', 'index.php', '/apps/files/', ''],
			['/index.php/apps/files/../&amp;/&?someQueryParameter=QueryParam', 'index.php', '/apps/files/../&amp;/&', ''],
			['/remote.php/漢字編碼方法 / 汉字编码方法', 'remote.php', '/漢字編碼方法 / 汉字编码方法', ''],
			['/remote.php/pound-cent-AE-%A3%A2%C6-in-ISO-8859-1', 'remote.php', '/pound-cent-AE-£¢Æ-in-ISO-8859-1', '/pound-cent-AE-%A3%A2%C6-in-ISO-8859-1'],
			['///removeTrailin//gSlashes///', 'remote.php', '/removeTrailin/gSlashes/', ''],
			['/remove/multiple/Slashes/In/ScriptName/', '//remote.php', '/remove/multiple/Slashes/In/ScriptName/', ''],
			['/', '/', '', ''],
			['', '', '', ''],
		];
	}

	/**
	 * @return array
	 */
	public function rawPathInfoProvider() {
		return [
			['/foo%2Fbar/subfolder', '', 'foo%2Fbar/subfolder'],
			['/foo/bar', 'remote.php', '/foo/bar'],
			['/foo/bar', '//remote.php', '/foo/bar'],
		];
	}

	/**
	 * @return array
	 */
	public function pathInfoProvider() {
		return [
			['/foo%2Fbar/subfolder', '', 'foo/bar/subfolder'],
		];
	}

	public function providesUri() {
		return[
			['/test.php', '/test.php'],
			['/remote.php/dav/files/user0/test_folder:5', '/remote.php/dav/files/user0/test_folder:5'],
			['/remote.php/dav/files/admin/welcome.txt', 'http://localhost:8080/remote.php/dav/files/admin/welcome.txt'],
			['/path?arg=value#anchor', 'http://username:password@hostname:9090/path?arg=value#anchor'],
			['/path:5?arg=value#anchor', 'http://username:password@hostname:9090/path:5?arg=value#anchor'],
			['', ''],
			['/test.php', '/test.php'],
		];
	}

	/**
	 * @dataProvider providesUri
	 */
	public function testGetRequestUriWithoutOverwrite($expectedUri, $requestUri) {
		$this->config
			->expects($this->once())
			->method('getSystemValue')
			->with('overwritewebroot')
			->will($this->returnValue(''));

		$request = new Request(
			[
				'server' => [
					'REQUEST_URI' => $requestUri
				]
			],
			$this->secureRandom,
			$this->config,
			$this->csrfTokenManager,
			$this->stream
		);

		$this->assertSame($expectedUri, $request->getRequestUri());
	}

	public function providesGetRequestUriWithOverwriteData() {
		return [
			['/scriptname.php/some/PathInfo', '/owncloud/', ''],
			['/scriptname.php/some/PathInfo', '/owncloud/', '123'],
		];
	}

	/**
	 * @dataProvider providesGetRequestUriWithOverwriteData
	 */
	public function testGetRequestUriWithOverwrite($expectedUri, $overwriteWebRoot, $overwriteCondAddr) {
		$this->config
			->expects($this->exactly(2))
			->method('getSystemValue')
			->withConsecutive(
				['overwritewebroot'],
				['overwritecondaddr'],
			)
			->willReturnOnConsecutiveCalls(
				$overwriteWebRoot,
				$overwriteCondAddr,
			);

		/** @var IRequest | \PHPUnit\Framework\MockObject\MockObject $request */
		$request = $this->getMockBuilder('\OC\AppFramework\Http\Request')
			->setMethods(['getScriptName'])
			->setConstructorArgs([
				[
					'server' => [
						'REQUEST_URI' => '/test.php/some/PathInfo',
						'SCRIPT_NAME' => '/test.php',
					]
				],
				$this->secureRandom,
				$this->config,
				$this->csrfTokenManager,
				$this->stream
			])
			->getMock();
		$request
			->expects($this->once())
			->method('getScriptName')
			->will($this->returnValue('/scriptname.php'));

		$this->assertSame($expectedUri, $request->getRequestUri());
	}

	public function testPassesCSRFCheckWithGet() {
		/** @var Request $request */
		$request = $this->getMockBuilder('\OC\AppFramework\Http\Request')
			->setMethods(['getScriptName'])
			->setConstructorArgs([
				[
					'get' => [
						'requesttoken' => 'AAAHGxsTCTc3BgMQESAcNR0OAR0=:MyTotalSecretShareds',
					],
				],
				$this->secureRandom,
				$this->config,
				$this->csrfTokenManager,
				$this->stream
			])
			->getMock();
		$token = new CsrfToken('AAAHGxsTCTc3BgMQESAcNR0OAR0=:MyTotalSecretShareds');
		$this->csrfTokenManager
			->expects($this->once())
			->method('isTokenValid')
			->with($token)
			->willReturn(true);

		$this->assertTrue($request->passesCSRFCheck());
	}

	public function testPassesCSRFCheckWithPost() {
		/** @var Request $request */
		$request = $this->getMockBuilder('\OC\AppFramework\Http\Request')
			->setMethods(['getScriptName'])
			->setConstructorArgs([
				[
					'post' => [
						'requesttoken' => 'AAAHGxsTCTc3BgMQESAcNR0OAR0=:MyTotalSecretShareds',
					],
				],
				$this->secureRandom,
				$this->config,
				$this->csrfTokenManager,
				$this->stream
			])
			->getMock();
		$token = new CsrfToken('AAAHGxsTCTc3BgMQESAcNR0OAR0=:MyTotalSecretShareds');
		$this->csrfTokenManager
				->expects($this->once())
				->method('isTokenValid')
				->with($token)
				->willReturn(true);

		$this->assertTrue($request->passesCSRFCheck());
	}

	public function testPassesCSRFCheckWithHeader() {
		/** @var Request $request */
		$request = $this->getMockBuilder('\OC\AppFramework\Http\Request')
			->setMethods(['getScriptName'])
			->setConstructorArgs([
				[
					'server' => [
						'HTTP_REQUESTTOKEN' => 'AAAHGxsTCTc3BgMQESAcNR0OAR0=:MyTotalSecretShareds',
					],
				],
				$this->secureRandom,
				$this->config,
				$this->csrfTokenManager,
				$this->stream
			])
			->getMock();
		$token = new CsrfToken('AAAHGxsTCTc3BgMQESAcNR0OAR0=:MyTotalSecretShareds');
		$this->csrfTokenManager
				->expects($this->once())
				->method('isTokenValid')
				->with($token)
				->willReturn(true);

		$this->assertTrue($request->passesCSRFCheck());
	}

	/**
	 * @return array
	 */
	public function invalidTokenDataProvider() {
		return [
			['InvalidSentToken'],
			['InvalidSentToken:InvalidSecret'],
			[null],
			[''],
		];
	}

	/**
	 * @dataProvider invalidTokenDataProvider
	 * @param string $invalidToken
	 */
	public function testPassesCSRFCheckWithInvalidToken($invalidToken) {
		/** @var Request $request */
		$request = $this->getMockBuilder('\OC\AppFramework\Http\Request')
			->setMethods(['getScriptName'])
			->setConstructorArgs([
				[
					'server' => [
						'HTTP_REQUESTTOKEN' => $invalidToken,
					],
				],
				$this->secureRandom,
				$this->config,
				$this->csrfTokenManager,
				$this->stream
			])
			->getMock();

		$token = new CsrfToken($invalidToken);
		$this->csrfTokenManager
				->expects($this->any())
				->method('isTokenValid')
				->with($token)
				->willReturn(false);

		$this->assertFalse($request->passesCSRFCheck());
	}

	public function testPassesCSRFCheckWithoutTokenFail() {
		/** @var Request $request */
		$request = $this->getMockBuilder('\OC\AppFramework\Http\Request')
			->setMethods(['getScriptName'])
			->setConstructorArgs([
				[],
				$this->secureRandom,
				$this->config,
				$this->csrfTokenManager,
				$this->stream
			])
			->getMock();

		$this->assertFalse($request->passesCSRFCheck());
	}

	/**
	 * @return array
	 */
	public function nonStringTokenDataProvider() {
		return [
			'get array' => [['get' => ['requesttoken' => ['x']]]],
			'post array' => [['post' => ['requesttoken' => ['x']]]],
			'nested array' => [['get' => ['requesttoken' => ['a' => ['b' => 'c']]]]],
			// GET wird zuerst gelesen, ein gültiges POST-Token rettet das Array nicht
			'get array before valid post' => [[
				'get' => ['requesttoken' => ['x']],
				'post' => ['requesttoken' => 'AAAHGxsTCTc3BgMQESAcNR0OAR0=:MyTotalSecretShareds'],
			]],
		];
	}

	/**
	 * Ein requesttoken als Array (etwa POST /index.php/login?requesttoken[]=x)
	 * landete in CsrfToken::getDecryptedValue() und warf dort in explode()
	 * einen TypeError. Echter Token-Manager, damit dieser Weg abgedeckt ist.
	 *
	 * @dataProvider nonStringTokenDataProvider
	 * @param array $vars
	 */
	public function testPassesCSRFCheckWithNonStringToken(array $vars) {
		$tokenStorage = $this->createMock(SessionStorage::class);
		$tokenStorage->method('hasToken')->willReturn(true);
		$tokenStorage->method('getToken')->willReturn('MyStoredSecret');
		$csrfTokenManager = new CsrfTokenManager(
			$this->createMock(CsrfTokenGenerator::class),
			$tokenStorage
		);
		$request = new Request(
			$vars,
			$this->secureRandom,
			$this->config,
			$csrfTokenManager,
			$this->stream
		);

		$this->assertFalse($request->passesCSRFCheck());
	}
}
