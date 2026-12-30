<?php
/**
 * @author Björn Schießle <bjoern@schiessle.org>
 * @author Lukas Reschke <lukas@statuscode.ch>
 * @author Thomas Müller <thomas.mueller@tmit.eu>
 * @author Vincent Petry <pvince81@owncloud.com>
 *
 * @copyright Copyright (c) 2018, ownCloud GmbH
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

namespace OCA\FederatedFileSharing\Tests;

use GuzzleHttp\Exception\ClientException;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Exception\GuzzleException;
use GuzzleHttp\Exception\RequestException;
use GuzzleHttp\Exception\ServerException;
use GuzzleHttp\Psr7\Request;
use GuzzleHttp\Psr7\Response;
use OCA\FederatedFileSharing\DiscoveryManager;
use OCP\Files\StorageNotAvailableException;
use OCP\Http\Client\IClient;
use OCP\Http\Client\IClientService;
use OCP\ICache;
use OCP\ICacheFactory;
use OCP\ILogger;

class DiscoveryManagerTest extends \Test\TestCase {
	/** @var ICache */
	private $cache;
	/** @var IClient */
	private $client;
	/** @var DiscoveryManager */
	private $discoveryManager;

	public function setUp(): void {
		parent::setUp();
		$this->cache = $this->createMock('\OCP\ICache');
		/** @var ICacheFactory $cacheFactory */
		$cacheFactory = $this->getMockBuilder('\OCP\ICacheFactory')
			->disableOriginalConstructor()->getMock();
		$cacheFactory
			->expects($this->once())
			->method('create')
			->with('ocs-discovery')
			->willReturn($this->cache);

		$this->client = $this->getMockBuilder('\OCP\Http\Client\IClient')
			->disableOriginalConstructor()->getMock();
		/** @var IClientService $clientService */
		$clientService = $this->getMockBuilder('\OCP\Http\Client\IClientService')
			->disableOriginalConstructor()->getMock();
		$clientService
			->expects($this->once())
			->method('newClient')
			->willReturn($this->client);

		$this->discoveryManager = new DiscoveryManager(
			$cacheFactory,
			$clientService
		);
		$this->discoveryManager->underTest = true;
	}

	/**
	 * Die Optionen jeder Abfrage: die beiden Zeitgrenzen und die Prüfung des
	 * Ziels. Die Prüfung fehlt nie - ohne Angabe gilt die der App.
	 *
	 * @return \PHPUnit\Framework\Constraint\Callback
	 */
	private function requestOptions() {
		return $this->callback(static function ($options) {
			$check = $options[\OC\Http\Client\Client::REMOTE_CHECK] ?? null;
			unset($options[\OC\Http\Client\Client::REMOTE_CHECK]);
			return \is_callable($check) && $options === ['timeout' => 10, 'connect_timeout' => 10];
		});
	}

	/**
	 * Mit einer Prüfung geht sie an jede Abfrage mit - die Adresse bestimmt die
	 * Gegenstelle, und die kann weiterleiten.
	 */
	public function testRemoteCheckGoesWithEveryRequest() {
		$asked = [];
		$check = static function (string $url, ?string $remote = null) use (&$asked): ?array {
			$asked[] = [$url, $remote];
			return ['8.8.8.8'];
		};
		$requests = [];
		$response = $this->createMock('\OCP\Http\Client\IResponse');
		$response->method('getStatusCode')->willReturn(404);
		$client = $this->createMock('\OCP\Http\Client\IClient');
		$client->method('get')->willReturnCallback(function ($url, $options) use (&$requests, $response) {
			$requests[$url] = $options;
			return $response;
		});
		$clientService = $this->createMock('\OCP\Http\Client\IClientService');
		$clientService->method('newClient')->willReturn($client);
		$cacheFactory = $this->createMock('\OCP\ICacheFactory');
		$cacheFactory->method('create')->willReturn($this->createMock('\OCP\ICache'));

		$discoveryManager = new DiscoveryManager($cacheFactory, $clientService, $check);
		$discoveryManager->underTest = true;
		$discoveryManager->getWebDavEndpoint('https://remote.example:8443');
		$discoveryManager->getOcmShareEndpoint('https://remote.example:8443');

		$this->assertNotEmpty($requests);
		foreach ($requests as $url => $options) {
			$passed = $options[\OC\Http\Client\Client::REMOTE_CHECK] ?? null;
			$this->assertIsCallable($passed, "$url goes out unchecked");
			$asked = [];
			$this->assertSame(['8.8.8.8'], $passed('https://elsewhere.example/x'));
			// die Prüfung erfährt, welche Gegenstelle befragt wurde
			$this->assertSame([['https://elsewhere.example/x', $url]], $asked);
			$this->assertStringStartsWith('https://remote.example:8443/', $url);
		}
	}

	public function testWithMalformedFormattedEndpointCached() {
		$response = $this->createMock('\OCP\Http\Client\IResponse');
		$response
			->expects($this->once())
			->method('getStatusCode')
			->willReturn(200);
		$response
			->expects($this->once())
			->method('getBody')
			->willReturn('CertainlyNotJson');
		$this->client
			->expects($this->exactly(2))
			->method('get')
			->withConsecutive(
				[
					'https://myhost.com/ocm-provider/',
					$this->requestOptions()
				],
				[
					'https://myhost.com/ocs-provider/',
					$this->requestOptions()
				],
			)
			->willReturnOnConsecutiveCalls(
				$this->createMock('\OCP\Http\Client\IResponse'),
				$response,
			);

		$this->cache
			->expects($this->exactly(3))
			->method('get')
			->withConsecutive(
				['OCMhttps://myhost.com'],
				['https://myhost.com'],
				['https://myhost.com'],
			)
			->willReturnOnConsecutiveCalls(
				null,
				null,
				'{"webdav":"\/public.php\/webdav","share":"\/ocs\/v1.php\/cloud\/shares"}',
			);

		$this->cache
			->expects($this->once())
			->method('set')
			->with('https://myhost.com', '{"webdav":"\/public.php\/webdav","share":"\/ocs\/v1.php\/cloud\/shares"}');

		$this->assertSame('/public.php/webdav', $this->discoveryManager->getWebDavEndpoint('https://myhost.com'));
		$this->assertSame('/ocs/v1.php/cloud/shares', $this->discoveryManager->getShareEndpoint('https://myhost.com'));
	}

	public function testGetWebDavEndpointWithValidFormattedEndpointAndNotCached() {
		$response = $this->createMock('\OCP\Http\Client\IResponse');
		$response
			->expects($this->once())
			->method('getStatusCode')
			->willReturn(200);
		$response
			->expects($this->once())
			->method('getBody')
			->willReturn('{"version":2,"services":{"PRIVATE_DATA":{"version":1,"endpoints":{"store":"\/ocs\/v2.php\/privatedata\/setattribute","read":"\/ocs\/v2.php\/privatedata\/getattribute","delete":"\/ocs\/v2.php\/privatedata\/deleteattribute"}},"SHARING":{"version":1,"endpoints":{"share":"\/ocs\/v2.php\/apps\/files_sharing\/api\/v1\/shares"}},"FEDERATED_SHARING":{"version":1,"endpoints":{"share":"\/ocs\/v2.php\/cloud\/shares","webdav":"\/public.php\/MyCustomEndpoint\/"}},"ACTIVITY":{"version":1,"endpoints":{"list":"\/ocs\/v2.php\/cloud\/activity"}},"PROVISIONING":{"version":1,"endpoints":{"user":"\/ocs\/v2.php\/cloud\/users","groups":"\/ocs\/v2.php\/cloud\/groups","apps":"\/ocs\/v2.php\/cloud\/apps"}}}}');

		$this->client
			->expects($this->exactly(2))
			->method('get')
			->withConsecutive(
				[
					'https://myhost.com/ocm-provider/',
					$this->requestOptions()
				],
				[
					'https://myhost.com/ocs-provider/',
					$this->requestOptions()
				],
			)
			->willReturnOnConsecutiveCalls(
				$this->createMock('\OCP\Http\Client\IResponse'),
				$response,
			);

		$expectedResult = '/public.php/MyCustomEndpoint/';
		$this->assertSame($expectedResult, $this->discoveryManager->getWebDavEndpoint('https://myhost.com'));
	}

	public function testGetWebDavEndpointWithValidFormattedEndpointWithoutDataAndNotCached() {
		$response = $this->createMock('\OCP\Http\Client\IResponse');
		$response
			->expects($this->once())
			->method('getStatusCode')
			->willReturn(200);
		$response
			->expects($this->once())
			->method('getBody')
			->willReturn('{"version":2,"PRIVATE_DATA":{"version":1,"endpoints":{"store":"\/ocs\/v2.php\/privatedata\/setattribute","read":"\/ocs\/v2.php\/privatedata\/getattribute","delete":"\/ocs\/v2.php\/privatedata\/deleteattribute"}},"SHARING":{"version":1,"endpoints":{"share":"\/ocs\/v2.php\/apps\/files_sharing\/api\/v1\/shares"}},"FEDERATED_SHARING":{"version":1,"endpoints":{"share":"\/ocs\/v2.php\/cloud\/shares","webdav":"\/public.php\/MyCustomEndpoint\/"}},"ACTIVITY":{"version":1,"endpoints":{"list":"\/ocs\/v2.php\/cloud\/activity"}},"PROVISIONING":{"version":1,"endpoints":{"user":"\/ocs\/v2.php\/cloud\/users","groups":"\/ocs\/v2.php\/cloud\/groups","apps":"\/ocs\/v2.php\/cloud\/apps"}}}');

		$this->client
			->expects($this->exactly(2))
			->method('get')
			->withConsecutive(
				[
					'https://myhost.com/ocm-provider/',
					$this->requestOptions()
				],
				[
					'https://myhost.com/ocs-provider/',
					$this->requestOptions()
				],
			)
			->willReturnOnConsecutiveCalls(
				$this->createMock('\OCP\Http\Client\IResponse'),
				$response,
			);

		$expectedResult = '/public.php/webdav';
		$this->assertSame($expectedResult, $this->discoveryManager->getWebDavEndpoint('https://myhost.com'));
	}

	public function testGetShareEndpointWithValidFormattedEndpointAndNotCached() {
		$response = $this->createMock('\OCP\Http\Client\IResponse');
		$response
			->expects($this->once())
			->method('getStatusCode')
			->willReturn(200);
		$response
			->expects($this->once())
			->method('getBody')
			->willReturn('{"version":2,"services":{"PRIVATE_DATA":{"version":1,"endpoints":{"store":"\/ocs\/v2.php\/privatedata\/setattribute","read":"\/ocs\/v2.php\/privatedata\/getattribute","delete":"\/ocs\/v2.php\/privatedata\/deleteattribute"}},"SHARING":{"version":1,"endpoints":{"share":"\/ocs\/v2.php\/apps\/files_sharing\/api\/v1\/shares"}},"FEDERATED_SHARING":{"version":1,"endpoints":{"share":"\/ocs\/v2.php\/cloud\/MyCustomShareEndpoint","webdav":"\/public.php\/MyCustomEndpoint\/"}},"ACTIVITY":{"version":1,"endpoints":{"list":"\/ocs\/v2.php\/cloud\/activity"}},"PROVISIONING":{"version":1,"endpoints":{"user":"\/ocs\/v2.php\/cloud\/users","groups":"\/ocs\/v2.php\/cloud\/groups","apps":"\/ocs\/v2.php\/cloud\/apps"}}}}');
		$this->client
			->expects($this->once())
			->method('get')
			->with('https://myhost.com/ocs-provider/', $this->requestOptions())
			->willReturn($response);

		$expectedResult = '/ocs/v2.php/cloud/MyCustomShareEndpoint';
		$this->assertSame($expectedResult, $this->discoveryManager->getShareEndpoint('https://myhost.com'));
	}

	public function testWithMaliciousEndpointCached() {
		$response = $this->createMock('\OCP\Http\Client\IResponse');
		$response
			->expects($this->once())
			->method('getStatusCode')
			->willReturn(200);
		$response
			->expects($this->once())
			->method('getBody')
			->willReturn('{"version":2,"services":{"PRIVATE_DATA":{"version":1,"endpoints":{"store":"\/ocs\/v2.php\/privatedata\/setattribute","read":"\/ocs\/v2.php\/privatedata\/getattribute","delete":"\/ocs\/v2.php\/privatedata\/deleteattribute"}},"SHARING":{"version":1,"endpoints":{"share":"\/ocs\/v2.php\/apps\/files_sharing\/api\/v1\/shares"}},"FEDERATED_SHARING":{"version":1,"endpoints":{"share":"\/ocs\/v2.php\/cl@oud\/MyCustomShareEndpoint","webdav":"\/public.php\/MyC:ustomEndpoint\/"}},"ACTIVITY":{"version":1,"endpoints":{"list":"\/ocs\/v2.php\/cloud\/activity"}},"PROVISIONING":{"version":1,"endpoints":{"user":"\/ocs\/v2.php\/cloud\/users","groups":"\/ocs\/v2.php\/cloud\/groups","apps":"\/ocs\/v2.php\/cloud\/apps"}}}}');

		$this->client
			->expects($this->exactly(2))
			->method('get')
			->withConsecutive(
				[
					'https://myhost.com/ocm-provider/',
					$this->requestOptions()
				],
				[
					'https://myhost.com/ocs-provider/',
					$this->requestOptions()
				],
			)
			->willReturnOnConsecutiveCalls(
				$this->createMock('\OCP\Http\Client\IResponse'),
				$response,
			);

		$this->cache
			->expects($this->once())
			->method('set')
			->with('https://myhost.com', '{"webdav":"\/public.php\/webdav","share":"\/ocs\/v1.php\/cloud\/shares"}');

		$this->cache
			->expects($this->exactly(3))
			->method('get')
			->withConsecutive(
				['OCMhttps://myhost.com'],
				['https://myhost.com'],
				['https://myhost.com'],
			)
			->willReturnOnConsecutiveCalls(
				null,
				null,
				'{"webdav":"\/public.php\/webdav","share":"\/ocs\/v1.php\/cloud\/shares"}',
			);

		$this->assertSame('/public.php/webdav', $this->discoveryManager->getWebDavEndpoint('https://myhost.com'));
		$this->assertSame('/ocs/v1.php/cloud/shares', $this->discoveryManager->getShareEndpoint('https://myhost.com'));
	}

	/**
	 * Die Anfrage nach den Adressen scheitert, ohne dass der Server etwas über
	 * sich sagt.
	 */
	public function providesOutages(): array {
		$request = new Request('GET', 'https://remote.example/ocm-provider/');
		return [
			'refused' => [new ConnectException('cURL error 7', $request, null, ['errno' => \CURLE_COULDNT_CONNECT])],
			'silent' => [new ConnectException('cURL error 28', $request, null, ['errno' => \CURLE_OPERATION_TIMEDOUT])],
			'reset' => [new RequestException('cURL error 56', $request, null, null, ['errno' => \CURLE_RECV_ERROR])],
			'server error' => [new ServerException('Service unavailable', $request, new Response(503))],
		];
	}

	/**
	 * Wer nicht antwortet, hat nicht die üblichen Adressen: Sie wären für immer
	 * gemerkt worden, und unter einer falschen Adresse gibt es die Freigabe nicht
	 * mehr.
	 *
	 * @dataProvider providesOutages
	 */
	public function testOutageIsNotTakenForTheDefaultEndpoints(GuzzleException $exception) {
		$host = 'https://' . \uniqid('outage') . '.example';
		$this->client->expects($this->atLeastOnce())->method('get')->willThrowException($exception);
		$this->cache->expects($this->never())->method('set');

		foreach (['getShareEndpoint', 'getOcmShareEndPoint'] as $method) {
			try {
				$this->discoveryManager->$method($host);
				$this->fail("$method hides the outage");
			} catch (GuzzleException $e) {
				$this->assertInstanceOf(\get_class($exception), $e);
			}
		}
		$this->expectException(StorageNotAvailableException::class);
		$this->expectExceptionCode(StorageNotAvailableException::STATUS_NETWORK_ERROR);
		$this->discoveryManager->getWebDavEndpoint($host);
	}

	public function testRefusedRequestMeansTheDefaultEndpoints() {
		$host = 'https://' . \uniqid('refused') . '.example';
		$this->client->method('get')->willThrowException(
			new ClientException('Not found', new Request('GET', $host), new Response(404))
		);
		$this->cache->expects($this->exactly(2))->method('set')->with($host);

		$this->assertSame('/public.php/webdav', $this->discoveryManager->getWebDavEndpoint($host));
		$this->assertSame('/ocs/v1.php/cloud/shares', $this->discoveryManager->getShareEndpoint($host));
		$this->assertFalse($this->discoveryManager->getOcmShareEndPoint($host));
	}

	/**
	 * Eine einzige Annahme fragt mehrmals nach den Adressen. Ein stummer Server
	 * darf sie nur einmal warten lassen - andere Server bleiben davon unberührt,
	 * und nach einer Weile wird er wieder gefragt.
	 */
	/**
	 * In der Dateiliste fehlt die Freigabe dann nur. Der Grund steht einmal im Protokoll, nicht bei jeder
	 * Nachfrage innerhalb der nächsten Minute.
	 */
	public function testOutageIsLoggedOnce() {
		$host = 'https://' . \uniqid('silent') . '.example';
		$this->client->expects($this->once())->method('get')
			->willThrowException(new ConnectException('Operation timed out', new Request('GET', $host), null, ['errno' => \CURLE_OPERATION_TIMEDOUT]));
		$logger = $this->createMock(ILogger::class);
		$logger->expects($this->once())->method('warning')
			->with($this->anything(), ['app' => 'federatedfilesharing', 'server' => $host, 'reason' => 'Operation timed out']);
		// Der Server hält den Dienst fest, ihn neu zu registrieren hilft nicht
		$original = \OC::$server->getLogger();
		self::invokePrivate(\OC::$server, 'logger', [$logger]);
		$outages = 0;
		try {
			for ($i = 0; $i < 3; $i++) {
				try {
					$this->discoveryManager->getWebDavEndpoint($host);
				} catch (StorageNotAvailableException $e) {
					$outages++;
				}
			}
		} finally {
			self::invokePrivate(\OC::$server, 'logger', [$original]);
		}
		$this->assertSame(3, $outages);
	}

	public function testSilentServerIsAskedOnce() {
		$silent = 'https://' . \uniqid('silent') . '.example';
		$refusing = 'https://' . \uniqid('refusing') . '.example';
		$asked = [];
		$this->client->method('get')->willReturnCallback(static function ($url) use (&$asked, $silent) {
			$asked[] = $url;
			$errno = \strpos($url, $silent) === 0 ? \CURLE_OPERATION_TIMEDOUT : \CURLE_COULDNT_CONNECT;
			throw new ConnectException("cURL error $errno", new Request('GET', $url), null, ['errno' => $errno]);
		});
		$discover = function (string $host): void {
			try {
				$this->discoveryManager->getShareEndpoint($host);
				$this->fail('The outage is hidden');
			} catch (ConnectException $e) {
				$this->addToAssertionCount(1);
			}
		};

		$discover($silent);
		$discover("$silent/");
		$discover($refusing);
		$discover($refusing);
		$this->assertSame(["$silent/ocs-provider/", "$refusing/ocs-provider/", "$refusing/ocs-provider/"], $asked);

		$unreachable = new \ReflectionProperty(DiscoveryManager::class, 'unreachable');
		$unreachable->setAccessible(true);
		$unreachable->setValue(null, [$silent => \time() - 61]);
		$asked = [];
		$discover($silent);
		$this->assertSame(["$silent/ocs-provider/"], $asked);
	}
}
