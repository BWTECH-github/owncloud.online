<?php
/**
 * @author Joas Schilling <coding@schilljs.com>
 * @author Morris Jobke <hey@morrisjobke.de>
 * @author Robin Appelman <icewind@owncloud.com>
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

namespace OCA\Files_Sharing\Tests;

/**
 * Tests for the external Storage class for remote shares.
 *
 * @group DB
 */
class ExternalStorageTest extends \Test\TestCase {
	public function optionsProvider() {
		return [
			[
				'http://remoteserver:8080/owncloud',
				'http://remoteserver:8080/owncloud/public.php/webdav/',
			],
			// extra slash
			[
				'http://remoteserver:8080/owncloud/',
				'http://remoteserver:8080/owncloud/public.php/webdav/',
			],
			// extra path
			[
				'http://remoteserver:8080/myservices/owncloud/',
				'http://remoteserver:8080/myservices/owncloud/public.php/webdav/',
			],
			// root path
			[
				'http://remoteserver:8080/',
				'http://remoteserver:8080/public.php/webdav/',
			],
			// without port
			[
				'http://remoteserver/oc.test',
				'http://remoteserver/oc.test/public.php/webdav/',
			],
			// https
			[
				'https://remoteserver/',
				'https://remoteserver/public.php/webdav/',
			],
			// so nennt Nextcloud seine Adresse
			'without a scheme' => [
				'remoteserver/nextcloud',
				'https://remoteserver/nextcloud/public.php/webdav/',
			],
		];
	}

	private function getTestStorage($uri) {
		$certificateManager = \OC::$server->getCertificateManager();
		return new TestSharingExternalStorage(
			[
				'remote' => $uri,
				'owner' => 'testOwner',
				'mountpoint' => 'remoteshare',
				'token' => 'abcdef',
				'password' => '',
				'manager' => null,
				'certificateManager' => $certificateManager
			]
		);
	}

	/**
	 * @dataProvider optionsProvider
	 */
	public function testStorageMountOptions($inputUri, $baseUri) {
		$storage = $this->getTestStorage($inputUri);
		$this->assertEquals($baseUri, $storage->getBaseUri());
	}

	public function testIfTestReturnsTheValue() {
		$result = $this->getTestStorage('https://remoteserver')->test();
		$this->assertTrue($result);
	}

	public function testUsePartFile() {
		$this->assertFalse($this->getTestStorage('https://remoteserver/')->usePartFile());
	}

	public function unreachableProvider(): array {
		return [
			'abgebrochene Verbindung' => [new \Sabre\HTTP\ClientException('Recv failure', \CURLE_RECV_ERROR), 1],
			'Zertifikat abgelaufen' => [new \Sabre\HTTP\ClientException('certificate has expired', \CURLE_SSL_CACERT), 1],
			// zweite Abfrage: Der Server hat geantwortet, nur nicht lesbar
			'Anmeldeseite statt Antwort' => [new \Sabre\Xml\LibXMLException([]), 2],
		];
	}

	/**
	 * Ein Ausfall des anderen Servers entfernt die Freigabe nicht, auch wenn er auf
	 * andere Fragen gerade antwortet. Ohne Verbindung wird nur einmal gefragt.
	 *
	 * @dataProvider unreachableProvider
	 */
	public function testAShareSurvivesAnOutage(\Exception $outage, int $queries): void {
		$manager = $this->createMock(\OCA\Files_Sharing\External\Manager::class);
		$manager->expects($this->never())->method('removeShare');
		$response = $this->createMock(\OCP\Http\Client\IResponse::class);
		$response->method('getBody')->willReturn('{"version":"11.1.5"}');
		$httpClient = $this->createMock(\OCP\Http\Client\IClient::class);
		$httpClient->method('get')->willReturn($response);
		$httpClientService = $this->createMock(\OCP\Http\Client\IClientService::class);
		$httpClientService->method('newClient')->willReturn($httpClient);
		$davClient = $this->createMock(\Sabre\DAV\Client::class);
		$davClient->expects($this->exactly($queries))->method('propFind')->willThrowException($outage);
		$webDavClientService = $this->createMock(\OCP\Http\Client\IWebDavClientService::class);
		$webDavClientService->method('newClient')->willReturn($davClient);

		$this->overwriteService('HttpClientService', $httpClientService);
		$this->overwriteService('WebDavClientService', $webDavClientService);
		$this->expectException(\OCP\Files\StorageNotAvailableException::class);
		try {
			$storage = new TestSharingExternalStorage([
				'remote' => 'https://remote.example', 'owner' => 'testOwner', 'mountpoint' => 'remoteshare', 'token' => 'abcdef',
				'password' => '', 'manager' => $manager, 'certificateManager' => \OC::$server->getCertificateManager(),
			]);
			$storage->hasUpdated('', 0);
		} finally {
			$this->restoreService('HttpClientService');
			$this->restoreService('WebDavClientService');
		}
	}

	/**
	 * Kam zu dem Rechner gerade keine Verbindung zustande, wird er in derselben
	 * Anfrage nicht für die nächste Freigabe noch einmal gefragt - auch nicht nach
	 * seinen Adressen.
	 */
	public function testAnUnreachableServerIsNotAskedAgain(): void {
		$unreachable = new \ReflectionProperty(\OC\Files\Storage\DAV::class, 'unreachable');
		$unreachable->setValue(null, ['remote.example' => \time()]);
		$httpClientService = $this->createMock(\OCP\Http\Client\IClientService::class);
		$httpClientService->expects($this->never())->method('newClient');

		$this->overwriteService('HttpClientService', $httpClientService);
		$this->expectException(\OCP\Files\StorageNotAvailableException::class);
		try {
			$storage = new TestSharingExternalStorage([
				'remote' => 'https://remote.example', 'owner' => 'testOwner', 'mountpoint' => 'remoteshare', 'token' => 'abcdef',
				'password' => '', 'manager' => null, 'certificateManager' => \OC::$server->getCertificateManager(),
			]);
			$storage->createBaseUri();
		} finally {
			$this->restoreService('HttpClientService');
			$unreachable->setValue(null, []);
		}
	}

	/**
	 * Danach richtet sich, ob eine Freigabe entfernt wird: Die Antwort "erreichbar"
	 * darf nicht von gestern sein.
	 */
	public function testReachableIsOnlyRememberedForAMoment(): void {
		$response = $this->createMock(\OCP\Http\Client\IResponse::class);
		$response->method('getBody')->willReturn('{"version":"11.1.5"}');
		$httpClient = $this->createMock(\OCP\Http\Client\IClient::class);
		$httpClient->method('get')->willReturn($response);
		$httpClientService = $this->createMock(\OCP\Http\Client\IClientService::class);
		$httpClientService->method('newClient')->willReturn($httpClient);
		$cache = $this->createMock(\OCP\ICache::class);
		$cache->expects($this->once())
			->method('set')
			->with($this->stringStartsWith('https://remote.example/'), true, $this->logicalAnd($this->greaterThan(0), $this->lessThanOrEqual(60)));
		$cacheFactory = $this->createMock(\OCP\ICacheFactory::class);
		$cacheFactory->method('create')->willReturn($cache);

		$this->overwriteService('HttpClientService', $httpClientService);
		$this->overwriteService('MemCacheFactory', $cacheFactory);
		try {
			$storage = new TestSharingExternalStorage([
				'remote' => 'https://remote.example', 'owner' => 'testOwner', 'mountpoint' => 'remoteshare', 'token' => 'abcdef',
				'password' => '', 'manager' => null, 'certificateManager' => \OC::$server->getCertificateManager(),
			]);
			$this->assertTrue(self::invokePrivate($storage, 'testRemote'));
		} finally {
			$this->restoreService('HttpClientService');
			$this->restoreService('MemCacheFactory');
		}
	}

	/**
	 * Ohne Verwaltung der Freigaben kann niemand ein Ziel prüfen - dann ist
	 * keines erlaubt. Vorher lief der Speicher in diesem Fall ungeprüft.
	 */
	public function testNoTargetIsAllowedWithoutShareManager() {
		$check = $this->getTestStorage('https://remoteserver/')->remoteCheck();
		$this->assertIsCallable($check);
		$this->assertNull($check('https://8.8.8.8/public.php/webdav/x'));
	}

	/**
	 * Die Prüfung, die an den WebDAV-Client und an jeden Aufruf über den
	 * HTTP-Client geht, fragt die Verwaltung der Freigaben - mit der Adresse der
	 * Freigabe. Die Endpunktsuche bekommt dieselbe Prüfung; sie läuft im Test
	 * nicht, siehe DiscoveryManagerTest.
	 */
	public function testEveryRequestOfTheStorageIsChecked() {
		$remote = 'https://remote.example:8443/cloud';
		$asked = [];
		$manager = $this->createMock(\OCA\Files_Sharing\External\Manager::class);
		$manager->method('getAllowedAddresses')->willReturnCallback(function ($url, $share = null) use (&$asked) {
			$asked[] = [$url, $share];
			return ['8.8.8.8'];
		});

		$requests = [];
		$response = $this->createMock(\OCP\Http\Client\IResponse::class);
		$response->method('getStatusCode')->willReturn(200);
		$response->method('getBody')->willReturn('{}');
		$httpClient = $this->createMock(\OCP\Http\Client\IClient::class);
		foreach (['get', 'put'] as $method) {
			$httpClient->method($method)->willReturnCallback(function ($url, $options) use (&$requests, $response, $method) {
				$requests[] = [$method, $url, $options];
				return $response;
			});
		}
		$httpClientService = $this->createMock(\OCP\Http\Client\IClientService::class);
		$httpClientService->method('newClient')->willReturn($httpClient);
		$davSettings = null;
		$webDavClientService = $this->createMock(\OCP\Http\Client\IWebDavClientService::class);
		$webDavClientService->method('newClient')->willReturnCallback(function ($settings) use (&$davSettings) {
			$davSettings = $settings;
			return $this->createMock(\Sabre\DAV\Client::class);
		});
		$this->overwriteService('HttpClientService', $httpClientService);
		$this->overwriteService('WebDavClientService', $webDavClientService);
		try {
			$storage = new TestSharingExternalStorage([
				'remote' => $remote,
				'owner' => 'testOwner',
				'mountpoint' => 'remoteshare',
				'token' => 'abcdef',
				'password' => '',
				'manager' => $manager,
				'certificateManager' => \OC::$server->getCertificateManager(),
			]);
			// WebDAV-Client
			$storage->getBaseUri();
			$this->assertIsCallable($davSettings['remoteCheck'] ?? null, 'the WebDAV client gets the check');
			// Datei lesen und Datei schreiben
			$storage->fopen('file.txt', 'r');
			$source = \tempnam(\sys_get_temp_dir(), 'ext');
			$storage->upload($source, 'new.txt');
			\unlink($source);
		} finally {
			$this->restoreService('HttpClientService');
			$this->restoreService('WebDavClientService');
		}

		$this->assertSame(['get', 'put'], \array_column($requests, 0));
		$checks = [$davSettings['remoteCheck']];
		foreach ($requests as [$method, $url, $options]) {
			$this->assertIsCallable($options[\OC\Http\Client\Client::REMOTE_CHECK] ?? null, "$method $url goes out unchecked");
			$checks[] = $options[\OC\Http\Client\Client::REMOTE_CHECK];
		}
		foreach ($checks as $check) {
			$asked = [];
			$this->assertSame(['8.8.8.8'], $check('https://elsewhere.example:9000/x'));
			$this->assertSame([['https://elsewhere.example:9000/x', $remote]], $asked);
		}
	}
}

/**
 * Dummy subclass to make it possible to access private members
 */
class TestSharingExternalStorage extends \OCA\Files_Sharing\External\Storage {
	public function getBaseUri() {
		return $this->createBaseUri();
	}

	public function stat($path) {
		if ($path === '') {
			return true;
		}
		return parent::stat($path);
	}

	public function remoteCheck() {
		return $this->getRemoteCheck();
	}

	public function upload($path, $target) {
		$this->uploadFile($path, $target);
	}
}
