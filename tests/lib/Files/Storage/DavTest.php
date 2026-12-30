<?php
/**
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

namespace Test\Files\Storage;

use GuzzleHttp\Exception\ClientException;
use GuzzleHttp\Exception\ServerException;
use GuzzleHttp\Psr7\Stream;
use OC\Files\Cache\Cache;
use OC\Files\Storage\DAV;
use OCP\AppFramework\Http;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\Files\FileInfo;
use OCP\Files\StorageInvalidException;
use OCP\Files\StorageNotAvailableException;
use OCP\Http\Client\IClient;
use OCP\Http\Client\IClientService;
use OCP\Http\Client\IWebDavClientService;
use OCP\Lock\LockedException;
use Sabre\DAV\Client;
use Sabre\DAV\Exception\Forbidden;
use Sabre\DAV\Exception\InsufficientStorage;
use Sabre\HTTP\ClientException as DavClientException;
use Sabre\HTTP\ClientHttpException;
use Test\TestCase;

/**
 * Class DavTest
 *
 * @group DB
 *
 * @package Test\Files\Storage
 */
class DavTest extends TestCase {
	/**
	 * @var DAV | \PHPUnit\Framework\MockObject\MockObject
	 */
	private $instance;

	/**
	 * @var IClientService | \PHPUnit\Framework\MockObject\MockObject
	 */
	private $httpClientService;

	/**
	 * @var IWebDavClientService | \PHPUnit\Framework\MockObject\MockObject
	 */
	private $webDavClientService;

	/**
	 * @var Client | \PHPUnit\Framework\MockObject\MockObject
	 */
	private $davClient;

	/**
	 * @var IClient | \PHPUnit\Framework\MockObject\MockObject
	 **/
	private $httpClient;

	/**
	 * @var ITimeFactory | \PHPUnit\Framework\MockObject\MockObject
	 */
	private $timeFactory;

	/**
	 * @var Cache | \PHPUnit\Framework\MockObject\MockObject
	 */
	private $cache;

	protected function setUp(): void {
		parent::setUp();

		$this->httpClientService = $this->createMock(IClientService::class);
		$this->overwriteService('HttpClientService', $this->httpClientService);

		$this->webDavClientService = $this->createMock(IWebDavClientService::class);
		$this->overwriteService('WebDavClientService', $this->webDavClientService);

		$this->timeFactory = $this->createMock(ITimeFactory::class);
		$this->overwriteService('TimeFactory', $this->timeFactory);

		$this->httpClient = $this->createMock(IClient::class);
		$this->httpClientService->method('newClient')->willReturn($this->httpClient);

		$this->davClient = $this->createMock(Client::class);
		$this->webDavClientService->method('newClient')->willReturn($this->davClient);

		$this->instance = $this->getMockBuilder(\OC\Files\Storage\DAV::class)
			->setConstructorArgs([[
				'user' => 'davuser',
				'password' => 'davpassword',
				'host' => 'davhost',
				'root' => 'davroot',
				'secure' => true
			]])
			->setMethods(['getCache'])
			->getMock();

		$this->cache = $this->createMock(Cache::class);
		$this->instance->method('getCache')->willReturn($this->cache);
	}

	protected function tearDown(): void {
		$this->restoreService('HttpClientService');
		$this->restoreService('WebDavClientService');
		$this->restoreService('TimeFactory');
		// gilt sonst für alle folgenden Tests mit demselben Rechnernamen
		(new \ReflectionProperty(DAV::class, 'unreachable'))->setValue(null, []);
		parent::tearDown();
	}

	public function testId() {
		$this->assertEquals('webdav::davuser@davhost//davroot/', $this->instance->getId());
	}

	public function instantiateWebDavClientDataProvider() {
		return [
			[false, 'http'],
			[true, 'https'],
		];
	}

	/**
	 * @dataProvider instantiateWebDavClientDataProvider
	 */
	public function testInstantiateWebDavClient($secure, $protocol) {
		$this->restoreService('WebDavClientService');
		$this->webDavClientService = $this->createMock(IWebDavClientService::class);
		$this->overwriteService('WebDavClientService', $this->webDavClientService);
		$this->webDavClientService->expects($this->once())
			->method('newClient')
			->with([
				'baseUri' => $protocol . '://davhost/davroot/',
				'userName' => 'davuser',
				'password' => 'davpassword',
				'authType' => 'basic',
			])
			->willReturn($this->davClient);

		$this->instance = new \OC\Files\Storage\DAV([
			'user' => 'davuser',
			'password' => 'davpassword',
			'host' => 'davhost',
			'root' => 'davroot',
			'authType' => 'basic',
			'secure' => $secure
		]);

		// trigger lazy init
		$this->instance->mkdir('/test');
	}

	/**
	 * Mit 'files_external_allow_local_hosts' => false prüft der Speicher jedes
	 * Ziel: das der Aufrufe über Sabre und das der Aufrufe über den HTTP-Client,
	 * die beide auch Weiterleitungen damit prüfen.
	 */
	public function testNoTargetsInTheOwnNetwork(): void {
		$config = \OC::$server->getConfig();
		$config->setSystemValue('files_external_allow_local_hosts', false);
		try {
			$checks = [];
			$this->restoreService('WebDavClientService');
			$this->webDavClientService = $this->createMock(IWebDavClientService::class);
			$this->overwriteService('WebDavClientService', $this->webDavClientService);
			$this->webDavClientService->expects($this->once())
				->method('newClient')
				->willReturnCallback(function (array $settings) use (&$checks) {
					$checks[] = $settings['remoteCheck'] ?? null;
					return $this->davClient;
				});
			$response = $this->createMock(\Psr\Http\Message\ResponseInterface::class);
			$response->method('getStatusCode')->willReturn(Http::STATUS_OK);
			$response->method('getBody')->willReturn(new Stream(\fopen('data://text/plain,x', 'r')));
			$this->httpClient->expects($this->once())
				->method('get')
				->willReturnCallback(static function ($url, array $options) use (&$checks, $response) {
					$checks[] = $options[\OC\Http\Client\Client::REMOTE_CHECK] ?? null;
					return $response;
				});

			$storage = new DAV(['user' => 'davuser', 'password' => 'davpassword', 'host' => '8.8.8.8', 'root' => 'davroot']);
			$storage->mkdir('/test');
			$storage->fopen('/file.txt', 'r');
		} finally {
			$config->deleteSystemValue('files_external_allow_local_hosts');
		}

		$this->assertCount(2, $checks);
		foreach ($checks as $check) {
			$this->assertIsCallable($check);
			$this->assertSame(['8.8.8.8'], $check('https://8.8.8.8:8443/davroot/'));
			$this->assertNull($check('http://127.0.0.1/server-status'));
			$this->assertNull($check('http://10.0.0.5/'));
		}
	}

	public function invalidConfigDataProvider() {
		return [
			[[
				'user' => 'davuser',
				'password' => 'davpassword',
				'root' => 'davroot',
			], [
				'user' => 'davuser',
				'host' => 'davhost',
				'root' => 'davroot',
			], [
				'password' => 'davpassword',
				'host' => 'davhost',
				'root' => 'davroot',
			]],
		];
	}

	/**
	 * @dataProvider invalidConfigDataProvider
	 */
	public function testInstantiateWebDavClientInvalidConfig($params) {
		$this->expectException(\InvalidArgumentException::class);

		new \OC\Files\Storage\DAV($params);
	}

	private function createClientHttpException($statusCode) {
		$response = $this->createMock(\Sabre\HTTP\ResponseInterface::class);
		$response->method('getStatusText')->willReturn('');
		$response->method('getStatus')->willReturn($statusCode);
		return new ClientHttpException($response);
	}

	private function createGuzzleClientException($statusCode) {
		$request = $this->createMock(\Psr\Http\Message\RequestInterface::class);
		$response = $this->createMock(\Psr\Http\Message\ResponseInterface::class);
		$response->method('getStatusCode')->willReturn($statusCode);
		return new ClientException('ClientException', $request, $response);
	}

	private function createGuzzleServerException($statusCode) {
		$request = $this->createMock(\Psr\Http\Message\RequestInterface::class);
		$response = $this->createMock(\Psr\Http\Message\ResponseInterface::class);
		$response->method('getStatusCode')->willReturn($statusCode);
		return new ServerException('ServerException', $request, $response);
	}

	public function convertExceptionDataProvider() {
		$statusCases = [
			[Http::STATUS_UNAUTHORIZED, StorageInvalidException::class],
			[Http::STATUS_LOCKED, LockedException::class],
			[Http::STATUS_INSUFFICIENT_STORAGE, InsufficientStorage::class],
			[Http::STATUS_FORBIDDEN, Forbidden::class],
			[Http::STATUS_INTERNAL_SERVER_ERROR, StorageNotAvailableException::class],
		];

		$testCases = [
			[new \Sabre\DAV\Exception\Forbidden('Forbidden'), \Sabre\DAV\Exception\Forbidden::class],
			[new \InvalidArgumentException(), StorageNotAvailableException::class],
			[new StorageNotAvailableException(), StorageNotAvailableException::class],
			[new StorageInvalidException(), StorageInvalidException::class],
			// Guzzle 7: keine Verbindung ist keine RequestException mehr
			[
				new \GuzzleHttp\Exception\ConnectException('cURL error 7: Failed to connect', new \GuzzleHttp\Psr7\Request('PUT', 'https://davhost/')),
				StorageNotAvailableException::class
			],
			[
				new \OC\Http\Client\RemoteNotAllowedException('not allowed', new \GuzzleHttp\Psr7\Request('GET', 'https://davhost/')),
				StorageNotAvailableException::class
			],
		];

		// map to ClientHttpException
		foreach ($statusCases as $statusCase) {
			$testCases[] = [$this->createClientHttpException($statusCase[0]), $statusCase[1]];
			$testCases[] = [$this->createGuzzleClientException($statusCase[0]), $statusCase[1]];
			$testCases[] = [$this->createGuzzleServerException($statusCase[0]), $statusCase[1]];
		}

		// one case where Guzzle response is null, for whatever reason
		$testCases[] = [
			new ServerException(
				'ServerException with no response',
				$this->createMock(\Psr\Http\Message\RequestInterface::class),
				$this->createMock(\Psr\Http\Message\ResponseInterface::class),
			),
			StorageNotAvailableException::class
		];

		return $testCases;
	}

	/**
	 * @dataProvider convertExceptionDataProvider
	 */
	public function testConvertException($inputException, $expectedExceptionClass) {
		$this->davClient->method('propfind')->will($this->throwException($inputException));

		$thrownException = null;
		try {
			$this->instance->opendir('/test');
		} catch (\Exception $e) {
			$thrownException = $e;
		}

		$this->assertNotNull($thrownException);
		$this->assertInstanceOf($expectedExceptionClass, $thrownException);
	}

	public function testMkdir() {
		$this->davClient->expects($this->once())
			->method('request')
			->with('MKCOL', 'new%25dir', null)
			->willReturn(['statusCode' => Http::STATUS_CREATED]);

		$this->assertTrue($this->instance->mkdir('/new%dir'));
	}

	public function testMkdirAlreadyExists() {
		$this->davClient->expects($this->once())
			->method('request')
			->with('MKCOL', 'new%25dir', null)
			->willThrowException($this->createClientHttpException(Http::STATUS_METHOD_NOT_ALLOWED));

		$this->assertFalse($this->instance->mkdir('/new%dir'));
	}

	/**
	 */
	public function testMkdirException() {
		$this->expectException(\OCA\DAV\Connector\Sabre\Exception\Forbidden::class);

		$this->davClient->expects($this->once())
			->method('request')
			->with('MKCOL', 'new%25dir', null)
			->willThrowException($this->createClientHttpException(Http::STATUS_FORBIDDEN));

		$this->instance->mkdir('/new%dir');
	}

	public function testRmdir() {
		$this->davClient->expects($this->once())
			->method('request')
			->with('DELETE', 'old%25dir', null)
			->willReturn(['statusCode' => Http::STATUS_NO_CONTENT]);

		$this->assertTrue($this->instance->rmdir('/old%dir'));
	}

	public function testRmdirUnexist() {
		$this->davClient->expects($this->once())
			->method('request')
			->with('DELETE', 'old%25dir', null)
			->willReturn(['statusCode' => Http::STATUS_NOT_FOUND]);

		$this->assertFalse($this->instance->rmdir('/old%dir'));
	}

	/**
	 */
	public function testRmdirException() {
		$this->expectException(\OCA\DAV\Connector\Sabre\Exception\Forbidden::class);

		$this->davClient->expects($this->once())
			->method('request')
			->with('DELETE', 'old%25dir', null)
			->willThrowException($this->createClientHttpException(Http::STATUS_FORBIDDEN));

		$this->instance->rmdir('/old%dir');
	}

	public function testOpenDir() {
		$responseBody = [
			// root entry
			'some%25dir' => [],
			'some%25dir/first%25folder' => [],
			'some%25dir/second' => [],
		];

		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir', [], 1)
			->willReturn($responseBody);

		// do operation twice, second time will not trigger propfind
		// due to stat cache
		$i = 0;
		while ($i < 1) {
			$i++;

			$dir = $this->instance->opendir('/some%dir');
			$entries = [];
			while ($entry = \readdir($dir)) {
				$entries[] = $entry;
			}

			$this->assertCount(2, $entries);
			$this->assertEquals('first%folder', $entries[0]);
			$this->assertEquals('second', $entries[1]);
		}
	}

	public function testOpenDirNotFound() {
		$this->davClient->expects($this->once())
			->method('propFind')
			->with('some%25dir', [], 1)
			->willThrowException($this->createClientHttpException(Http::STATUS_NOT_FOUND));

		$this->assertFalse($this->instance->opendir('/some%dir'));
	}

	/**
	 */
	public function testOpenDirException() {
		$this->expectException(\OCA\DAV\Connector\Sabre\Exception\Forbidden::class);

		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir', [], 1)
			->willThrowException($this->createClientHttpException(Http::STATUS_FORBIDDEN));

		$this->instance->opendir('/some%dir');
	}

	private function getResourceTypeResponse($isDir) {
		$resourceTypeObj = $this->getMockBuilder('\stdclass')
			->setMethods(['getValue'])
			->getMock();
		if ($isDir) {
			$resourceTypeObj->method('getValue')
				->willReturn(['{DAV:}collection']);
		} else {
			$resourceTypeObj->method('getValue')
				->willReturn([]);
		}
		return $resourceTypeObj;
	}

	public function testFileTypeDir() {
		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir/file%25type', $this->containsIdentical('{DAV:}resourcetype'))
			->willReturn([
				'{DAV:}resourcetype' => $this->getResourceTypeResponse(true)
			]);

		$this->assertEquals('dir', $this->instance->filetype('/some%dir/file%type'));
	}

	public function testFileTypeFile() {
		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir/file%25type', $this->containsIdentical('{DAV:}resourcetype'))
			->willReturn([]);

		$this->assertEquals('file', $this->instance->filetype('/some%dir/file%type'));
	}

	public function testFileTypeNotFound() {
		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir/file%25type', $this->containsIdentical('{DAV:}resourcetype'))
			->willThrowException($this->createClientHttpException(Http::STATUS_NOT_FOUND));

		$this->assertFalse($this->instance->filetype('/some%dir/file%type'));
	}

	/**
	 */
	public function testFileTypeException() {
		$this->expectException(\OCA\DAV\Connector\Sabre\Exception\Forbidden::class);

		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir/file%25type', $this->containsIdentical('{DAV:}resourcetype'))
			->willThrowException($this->createClientHttpException(Http::STATUS_FORBIDDEN));

		$this->instance->filetype('/some%dir/file%type');
	}

	public function testFileExists() {
		$this->davClient->expects($this->once())
			->method('propFind')
			->with('some%25dir/file%25.txt')
			->willReturn([]);

		$this->assertTrue($this->instance->file_exists('/some%dir/file%.txt'));

		// stat cache: calling again does not redo a propfind
		$this->assertTrue($this->instance->file_exists('/some%dir/file%.txt'));
	}

	public function testFileExistsDoesNot() {
		$this->davClient->expects($this->once())
			->method('propFind')
			->with('some%25dir/file%25.txt')
			->willThrowException($this->createClientHttpException(Http::STATUS_NOT_FOUND));

		$this->assertFalse($this->instance->file_exists('/some%dir/file%.txt'));

		// stat cache: calling again does not redo a propfind
		$this->assertFalse($this->instance->file_exists('/some%dir/file%.txt'));
	}

	/**
	 */
	public function testFileExistsException() {
		$this->expectException(\OCA\DAV\Connector\Sabre\Exception\Forbidden::class);

		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir/file%25.txt')
			->willThrowException($this->createClientHttpException(Http::STATUS_FORBIDDEN));

		$this->instance->file_exists('/some%dir/file%.txt');
	}

	public function testUnlink() {
		$this->davClient->expects($this->once())
			->method('request')
			->with('DELETE', 'old%25file.txt', null)
			->willReturn(['statusCode' => Http::STATUS_NO_CONTENT]);

		$this->assertTrue($this->instance->unlink('/old%file.txt'));
	}

	public function testUnlinkUnexist() {
		$this->davClient->expects($this->once())
			->method('request')
			->with('DELETE', 'old%25file.txt', null)
			->willReturn(['statusCode' => Http::STATUS_NOT_FOUND]);

		$this->assertFalse($this->instance->unlink('/old%file.txt'));
	}

	public function testUnlinkUnexist2() {
		$this->davClient->expects($this->once())
			->method('request')
			->with('DELETE', 'old%25file.txt', null)
			->willThrowException($this->createClientHttpException(Http::STATUS_NOT_FOUND));

		$this->assertFalse($this->instance->unlink('/old%file.txt'));
	}

	/**
	 */
	public function testUnlinkException() {
		$this->expectException(\OCA\DAV\Connector\Sabre\Exception\Forbidden::class);

		$this->davClient->expects($this->once())
			->method('request')
			->with('DELETE', 'old%25file.txt', null)
			->willThrowException($this->createClientHttpException(Http::STATUS_FORBIDDEN));

		$this->instance->unlink('/old%file.txt');
	}

	public function testFopenRead() {
		$response = $this->createMock(\Psr\Http\Message\ResponseInterface::class);
		$response->method('getStatusCode')->willReturn(Http::STATUS_OK);
		$response->method('getBody')->willReturn(new Stream(\fopen('data://text/plain,response body', 'r')));

		$this->httpClient->expects($this->once())
			->method('get')
			->with(
				'https://davhost/davroot/some%25dir/file%25.txt',
				[
					'auth' => ['davuser', 'davpassword'],
					'stream' => true
				]
			)
			->willReturn($response);

		$fh = $this->instance->fopen('/some%dir/file%.txt', 'r');
		$contents = $fh->getContents();
		$fh->close();

		$this->assertEquals('response body', $contents);
	}

	public function testFopenReadNotFound() {
		$this->httpClient->expects($this->once())
			->method('get')
			->with(
				'https://davhost/davroot/some%25dir/file%25.txt',
				[
					'auth' => ['davuser', 'davpassword'],
					'stream' => true
				]
			)
			->willThrowException($this->createGuzzleClientException(Http::STATUS_NOT_FOUND));

		$this->assertFalse($this->instance->fopen('/some%dir/file%.txt', 'r'));
	}

	/**
	 */
	public function testFopenReadException() {
		$this->expectException(\OCA\DAV\Connector\Sabre\Exception\Forbidden::class);

		$this->httpClient->expects($this->once())
			->method('get')
			->with(
				'https://davhost/davroot/some%25dir/file%25.txt',
				[
					'auth' => ['davuser', 'davpassword'],
					'stream' => true
				]
			)
			->willThrowException($this->createGuzzleClientException(Http::STATUS_FORBIDDEN));

		$this->instance->fopen('/some%dir/file%.txt', 'r');
	}

	/**
	 */
	public function testFopenReadLockedException() {
		$this->expectException(LockedException::class);

		$response = $this->createMock(\Psr\Http\Message\ResponseInterface::class);
		$response->method('getStatusCode')->willReturn(Http::STATUS_LOCKED);
		$response->method('getBody')->willReturn(new Stream(\fopen('data://text/plain,response body', 'r')));

		$this->httpClient->expects($this->once())
			->method('get')
			->with(
				'https://davhost/davroot/some%25dir/file%25.txt',
				[
					'auth' => ['davuser', 'davpassword'],
					'stream' => true
				]
			)
			->willReturn($response);

		$this->instance->fopen('/some%dir/file%.txt', 'r');
	}

	public function testFopenWriteNewFile() {
		$this->davClient
			->expects($this->exactly(1))
			->method('propFind')
			->withConsecutive(
				['some%25dir/file%25.txt'],
			)
			->willReturnOnConsecutiveCalls(
				['{http://owncloud.org/ns}permissions' => 'RDWCK'],
			);

		$uploadUrl = null;
		$uploadOptions = null;
		$this->httpClient->expects($this->once())
			->method('put')
			->will($this->returnCallback(function ($url, $options) use (&$uploadUrl, &$uploadOptions) {
				$uploadUrl = $url;
				$uploadOptions = $options;
			}));

		$fh = $this->instance->fopen('/some%dir/file%.txt', 'w');
		\fwrite($fh, 'whatever');
		\fclose($fh);

		$this->assertEquals('https://davhost/davroot/some%25dir/file%25.txt', $uploadUrl);
		$this->assertEquals(['davuser', 'davpassword'], $uploadOptions['auth']);
		$this->assertEquals('whatever', \stream_get_contents($uploadOptions['body']));
	}

	public function testFopenWriteNewFileNoPermission() {
		$this->davClient
			->expects($this->exactly(1))
			->method('propFind')
			->withConsecutive(
				['some%25dir/file%25.txt'],
			)
			->willReturnOnConsecutiveCalls(
				['{http://owncloud.org/ns}permissions' => 'R'],
			);

		$this->httpClient->expects($this->never())
			->method('put');

		$this->assertFalse($this->instance->fopen('/some%dir/file%.txt', 'w'));
	}

	public function dataModesThatReplaceTheFile() {
		return [['w'], ['wb'], ['w+'], ['wb+']];
	}

	/**
	 * @dataProvider dataModesThatReplaceTheFile
	 */
	public function testFopenWriteExistingFile($mode) {
		// Der alte Inhalt wird nicht gebraucht, bei großen Dateien ginge sonst alles doppelt über die Leitung
		$this->httpClient->expects($this->never())
			->method('get');

		// file_exists, and cached response for isUpdatable / getPermissions
		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir/file%25.txt')
			->willReturn([
				'{http://owncloud.org/ns}permissions' => 'RDWCK'
			]);

		$uploadUrl = null;
		$uploadOptions = null;
		$this->httpClient->expects($this->once())
			->method('put')
			->will($this->returnCallback(function ($url, $options) use (&$uploadUrl, &$uploadOptions) {
				$uploadUrl = $url;
				$uploadOptions = $options;
			}));

		$fh = $this->instance->fopen('/some%dir/file%.txt', $mode);
		\fwrite($fh, 'whatever');
		\fclose($fh);

		$this->assertEquals('https://davhost/davroot/some%25dir/file%25.txt', $uploadUrl);
		$this->assertEquals(['davuser', 'davpassword'], $uploadOptions['auth']);
		$this->assertEquals('whatever', \stream_get_contents($uploadOptions['body']));
	}

	public function testFopenWriteExistingFileNoPermission() {
		// file_exists, and cached response for isUpdatable / getPermissions
		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir/file%25.txt')
			->willReturn([
				'{http://owncloud.org/ns}permissions' => 'R'
			]);

		$this->httpClient->expects($this->never())
			->method('put');

		$this->assertFalse($this->instance->fopen('/some%dir/file%.txt', 'w'));
	}

	/**
	 */
	public function testFopenWriteExceptionEarly() {
		$this->expectException(\OCA\DAV\Connector\Sabre\Exception\Forbidden::class);

		// file_exists, and cached response for isUpdatable / getPermissions
		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir/file%25.txt')
			->willThrowException($this->createClientHttpException(Http::STATUS_FORBIDDEN));

		$this->httpClient->expects($this->never())
			->method('put');

		$this->instance->fopen('/some%dir/file%.txt', 'w');
	}

	/**
	 */
	public function testFopenWriteExceptionLate() {
		$this->expectException(\OCA\DAV\Connector\Sabre\Exception\Forbidden::class);

		// file_exists, and cached response for isUpdatable / getPermissions
		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir/file%25.txt')
			->willReturn([
				'{http://owncloud.org/ns}permissions' => 'RDWCK'
			]);

		$uploadUrl = null;
		$uploadOptions = null;
		$this->httpClient->expects($this->once())
			->method('put')
			->willThrowException($this->createGuzzleClientException(Http::STATUS_FORBIDDEN));

		$fh = $this->instance->fopen('/some%dir/file%.txt', 'w');
		\fwrite($fh, 'whatever');
		\fclose($fh);
	}

	/**
	 * Scheitert der Upload an der Verbindung, ist die Datei nicht angekommen.
	 * Vorher blieb es bei einer Protokollzeile, und der Upload galt als gelungen.
	 */
	public function testFopenWriteWithoutConnection() {
		$this->expectException(StorageNotAvailableException::class);

		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir/file%25.txt')
			->willReturn([
				'{http://owncloud.org/ns}permissions' => 'RDWCK'
			]);

		$this->httpClient->expects($this->once())
			->method('put')
			->willThrowException(new \GuzzleHttp\Exception\ConnectException(
				'cURL error 52: Empty reply from server',
				new \GuzzleHttp\Psr7\Request('PUT', 'https://davhost/davroot/some%25dir/file%25.txt')
			));

		$fh = $this->instance->fopen('/some%dir/file%.txt', 'w');
		\fwrite($fh, 'whatever');
		\fclose($fh);
	}

	public function testFopenReadWithoutConnection() {
		$this->expectException(StorageNotAvailableException::class);

		$this->httpClient->expects($this->once())
			->method('get')
			->willThrowException(new \GuzzleHttp\Exception\ConnectException(
				'cURL error 28: Operation timed out',
				new \GuzzleHttp\Psr7\Request('GET', 'https://davhost/davroot/some%25dir/file%25.txt')
			));

		$this->instance->fopen('/some%dir/file%.txt', 'r');
	}

	/**
	 * Eine Weiterleitung, der der Client nicht gefolgt ist, heißt: Die Datei ist
	 * nicht angekommen. Das darf nicht wie ein gelungener Upload aussehen.
	 *
	 * @dataProvider uploadRedirects
	 */
	public function testFopenWriteAnsweredWithRedirect(int $status) {
		$this->expectException(StorageNotAvailableException::class);

		// file_exists, and cached response for isUpdatable / getPermissions
		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir/file%25.txt')
			->willReturn([
				'{http://owncloud.org/ns}permissions' => 'RDWCK'
			]);

		$response = $this->createMock(\OCP\Http\Client\IResponse::class);
		$response->method('getStatusCode')->willReturn($status);
		$this->httpClient->expects($this->once())
			->method('put')
			->willReturn($response);

		$fh = $this->instance->fopen('/some%dir/file%.txt', 'w');
		\fwrite($fh, 'whatever');
		\fclose($fh);
	}

	public function uploadRedirects() {
		return [[301], [302], [303], [307], [308]];
	}

	public function testFopenWriteAnsweredWithSuccess() {
		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir/file%25.txt')
			->willReturn([
				'{http://owncloud.org/ns}permissions' => 'RDWCK'
			]);

		$response = $this->createMock(\OCP\Http\Client\IResponse::class);
		$response->method('getStatusCode')->willReturn(201);
		$this->httpClient->expects($this->once())
			->method('put')
			->willReturn($response);

		$fh = $this->instance->fopen('/some%dir/file%.txt', 'w');
		\fwrite($fh, 'whatever');
		$this->assertTrue(\fclose($fh));
	}

	public function freespaceProvider() {
		return [
			[['{DAV:}quota-available-bytes' => 123], 123],
			[['{DAV:}quota-available-bytes' => FileInfo::SPACE_UNKNOWN], FileInfo::SPACE_UNKNOWN],
			[[], FileInfo::SPACE_UNKNOWN],
		];
	}

	/**
	 * @dataProvider freespaceProvider
	 */
	public function testFreeSpace($propFindResponse, $apiResponse) {
		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir', $this->containsIdentical('{DAV:}quota-available-bytes'), 0)
			->willReturn($propFindResponse);

		$this->assertEquals($apiResponse, $this->instance->free_space('/some%dir'));
	}

	public function testFreeSpaceException() {
		$this->davClient->expects($this->once())
			->method('propfind')
			->willThrowException($this->createClientHttpException(Http::STATUS_FORBIDDEN));

		$this->assertEquals(FileInfo::SPACE_UNKNOWN, $this->instance->free_space('/some%dir'));
	}

	public function touchProvider() {
		return [
			// server accepted mtime
			[1508496363, null, '2017-10-20T12:46:03+02:00', true],
			// server did not accept mtime
			[1508496363, null, '2017-10-20T12:40:00+02:00', false],
			// time factory generated mtime
			[null, 1508496363, '2017-10-20T12:46:03+02:00', true],
		];
	}

	/**
	 * @dataProvider touchProvider
	 */
	public function testTouchExisting($setMtime, $factoryTime, $readMtime, $expectedResult) {
		if ($factoryTime !== null) {
			$this->timeFactory->expects($this->once())
				->method('getTime')
				->willReturn($factoryTime);
		} else {
			$this->timeFactory->expects($this->never())
				->method('getTime');
		}

		$this->davClient
			->expects($this->exactly(2))
			->method('propfind')
			->withConsecutive(
				['some%25dir'],
				['some%25dir', $this->containsIdentical('{DAV:}getlastmodified'), 0],
			)
			->willReturnOnConsecutiveCalls(
				[],
				['{DAV:}getlastmodified' => $readMtime],
			);

		$this->davClient
			->expects($this->once())
			->method('proppatch')
			->with('some%25dir', ['{DAV:}lastmodified' => $setMtime || $factoryTime]);

		$this->assertEquals($expectedResult, $this->instance->touch('/some%dir', $setMtime));
	}

	public function testTouchNonExisting() {
		$this->davClient
			->expects($this->exactly(2))
			->method('propFind')
			->withConsecutive(
				['some%25dir/file%25.txt'],
				['some%25dir', $this->containsIdentical('{http://owncloud.org/ns}permissions')],
			)
			->willReturnOnConsecutiveCalls(
				$this->throwException($this->createClientHttpException(Http::STATUS_NOT_FOUND)),
				['{http://owncloud.org/ns}permissions' => 'RDWCK'],
			);

		$uploadUrl = null;
		$uploadOptions = null;
		$this->httpClient->expects($this->once())
			->method('put')
			->will($this->returnCallback(function ($url, $options) use (&$uploadUrl, &$uploadOptions) {
				$uploadUrl = $url;
				$uploadOptions = $options;
			}));

		$this->assertTrue($this->instance->touch('/some%dir/file%.txt'));

		$this->assertEquals('https://davhost/davroot/some%25dir/file%25.txt', $uploadUrl);
		$this->assertEquals(['davuser', 'davpassword'], $uploadOptions['auth']);
		$this->assertEquals('', \stream_get_contents($uploadOptions['body']));
	}

	/**
	 */
	public function testTouchException() {
		$this->expectException(\OCA\DAV\Connector\Sabre\Exception\Forbidden::class);

		// file_exists
		$this->davClient
			->method('propfind')
			->with('some%25dir')
			->willReturn([]);

		$this->davClient
			->expects($this->once())
			->method('proppatch')
			->willThrowException($this->createClientHttpException(Http::STATUS_FORBIDDEN));

		$this->instance->touch('/some%dir', 1508496363);
	}

	public function testTouchNotFound() {
		// The first davClient propFind that the code does returns an empty array
		// which means that the resource exists at that point.
		// But the second propFind returns "not found". That simulates the
		// scenario where the resource existed at first, then the code did a proppatch
		// to the resource, but then when it does a propFind again to check that
		// the mtime has really updated, it finds that the resource has gone.
		// That could happen in real-time if another client has deleted the resource
		// in the middle of the "touch" sequence of propPatch and propFind
		// that is done by the DAV.php touch method.
		$this->davClient
			->expects($this->exactly(2))
			->method('propFind')
			->withConsecutive(
				['some%25dir'],
				['some%25dir', $this->containsIdentical('{DAV:}getlastmodified'), 0],
			)
			->willReturnOnConsecutiveCalls(
				[],
				$this->throwException($this->createClientHttpException(Http::STATUS_NOT_FOUND)),
			);

		$this->davClient
			->expects($this->once())
			->method('proppatch');

		// The underlying code converts a ClientHttpException like STATUS_NOT_FOUND
		// to a StorageNotAvailableException. So we expect to get that exception.
		$this->expectException(\OCP\Files\StorageNotAvailableException::class);
		$this->instance->touch('/some%dir', 1508496363);
	}

	public function testTouchNoServerSupport() {
		// file_exists
		$this->davClient
			->expects($this->once())
			->method('propfind')
			->with('some%25dir')
			->willReturn([]);

		$this->davClient
			->expects($this->once())
			->method('proppatch')
			->willThrowException($this->createClientHttpException(Http::STATUS_NOT_IMPLEMENTED));

		$this->assertFalse($this->instance->touch('/some%dir', 1508496363));
	}

	public function renameDataProvider() {
		return [
			['MOVE', 'rename', false, ''],
			['MOVE', 'rename', true, '/'],
			['COPY', 'copy', false, ''],
			['COPY', 'copy', true, '/'],
		];
	}

	/**
	 * @dataProvider renameDataProvider
	 */
	public function testRename($httpMethod, $storageMethod, $isDir, $extra) {
		$mock = $this->davClient->expects($this->once())
			->method('propfind')
			->with('new%25path/new%25file.txt', $this->containsIdentical('{DAV:}resourcetype'));
		$mock->willReturn([
				'{DAV:}resourcetype' => $this->getResourceTypeResponse($isDir)
			]);

		$this->davClient->expects($this->once())
			->method('request')
			->with($httpMethod, 'old%25path/old%25file.txt', null, ['Destination' => 'https://davhost/davroot/new%25path/new%25file.txt' . $extra])
			->willReturn(['statusCode' => Http::STATUS_OK]);

		$this->assertTrue($this->instance->$storageMethod('/old%path/old%file.txt', '/new%path/new%file.txt'));
	}

	public function statDataProvider() {
		return [
			[[
				'{DAV:}getlastmodified' => '2017-10-20T12:46:03+02:00',
				'{DAV:}getcontentlength' => 1024,
			], [
				'mtime' => 1508496363,
				'size' => 1024
			]],
			[[
				'{DAV:}getlastmodified' => '2017-10-20T12:46:03+02:00',
			], [
				'mtime' => 1508496363,
				'size' => 0
			]],
		];
	}

	/**
	 * @dataProvider statDataProvider
	 */
	public function testStat($davResponse, $apiResponse) {
		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir/file%25type', $this->logicalAnd($this->containsIdentical('{DAV:}getlastmodified'), $this->containsIdentical('{DAV:}getcontentlength')))
			->willReturn($davResponse);

		$this->assertEquals($apiResponse, $this->instance->stat('/some%dir/file%type'));
	}

	public function testStatRoot() {
		$this->davClient->expects($this->once())
			->method('propfind')
			->with('', $this->logicalAnd($this->containsIdentical('{DAV:}getlastmodified'), $this->containsIdentical('{DAV:}getcontentlength')))
			->willReturn(['{DAV:}getlastmodified' => '2017-10-20T12:46:03+02:00']);

		$this->assertEquals(['mtime' => 1508496363, 'size' => 0], $this->instance->stat(''));
		$this->assertEquals(['mtime' => 1508496363, 'size' => 0], $this->instance->stat(''));
	}

	/**
	 */
	public function testStatException() {
		$this->expectException(\OCA\DAV\Connector\Sabre\Exception\Forbidden::class);

		$this->davClient->expects($this->once())
			->method('propfind')
			->willThrowException($this->createClientHttpException(Http::STATUS_FORBIDDEN));

		$this->instance->stat('/some%dir/file%type');
	}

	/**
	 */
	public function testStatPropfindEmpty() {
		$this->davClient->expects($this->once())
			->method('propFind')
			->willReturn([]);

		$returnValue = $this->instance->stat('/some%dir/file%type');
		$this->assertFalse($returnValue);
	}

	public function mimeTypeDataProvider() {
		return [
			[
				[
					'{DAV:}resourcetype' => $this->getResourceTypeResponse(true),
				],
				'httpd/unix-directory'
			],
			[
				[
					'{DAV:}resourcetype' => $this->getResourceTypeResponse(false),
					'{DAV:}getcontenttype' => 'text/plain'
				],
				'text/plain'
			],
			[
				[
					'{DAV:}getcontenttype' => 'text/plain'
				],
				'text/plain'
			],
			[
				[
				],
				false
			],
		];
	}

	/**
	 * @dataProvider mimeTypeDataProvider
	 */
	public function testMimeType($davResponse, $apiResponse) {
		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir/file%25type', $this->logicalAnd($this->containsIdentical('{DAV:}resourcetype'), $this->containsIdentical('{DAV:}getcontenttype')))
			->willReturn($davResponse);

		$this->assertEquals($apiResponse, $this->instance->getMimeType('/some%dir/file%type'));
	}

	/**
	 */
	public function testMimeTypeException() {
		$this->expectException(\OCA\DAV\Connector\Sabre\Exception\Forbidden::class);

		$this->davClient->expects($this->once())
			->method('propfind')
			->willThrowException($this->createClientHttpException(Http::STATUS_FORBIDDEN));

		$this->instance->getMimeType('/some%dir/file%type');
	}

	public function permissionsDataProvider() {
		return [
			['CK', true, true, false, false],
			['W', false, true, false, false],
			['D', false, false, true, false],
			['R', false, false, false, true],
			['RDWCK', true, true, true, true],
		];
	}

	/**
	 * @dataProvider permissionsDataProvider
	 */
	public function testPermissions($perms, $creatable, $updatable, $deletable, $sharable) {
		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir', $this->containsIdentical('{http://owncloud.org/ns}permissions'))
			->willReturn([
				'{http://owncloud.org/ns}permissions' => $perms
			]);

		$path = 'some%dir';
		$this->assertEquals($creatable, $this->instance->isCreatable($path));
		$this->assertEquals($updatable, $this->instance->isUpdatable($path));
		$this->assertEquals($deletable, $this->instance->isDeletable($path));
		$this->assertEquals($sharable, $this->instance->isSharable($path));
	}

	public function testNoPermissionsDir() {
		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir', $this->containsIdentical('{http://owncloud.org/ns}permissions'))
			->willReturn(['{DAV:}resourcetype' => $this->getResourceTypeResponse(true)]);

		// all perms given
		$path = 'some%dir';
		$this->assertTrue($this->instance->isCreatable($path));
		$this->assertTrue($this->instance->isUpdatable($path));
		$this->assertTrue($this->instance->isDeletable($path));
		$this->assertTrue($this->instance->isSharable($path));
	}

	public function testNoPermissionsFile() {
		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir', $this->containsIdentical('{http://owncloud.org/ns}permissions'))
			->willReturn(['{DAV:}resourcetype' => $this->getResourceTypeResponse(false)]);

		// all perms given except create
		$path = 'some%dir';
		$this->assertFalse($this->instance->isCreatable($path));
		$this->assertTrue($this->instance->isUpdatable($path));
		$this->assertTrue($this->instance->isDeletable($path));
		$this->assertTrue($this->instance->isSharable($path));
	}

	public function testGetPermissionsUnexist() {
		$this->davClient->expects($this->once())
			->method('propFind')
			->with('some%25dir', $this->containsIdentical('{http://owncloud.org/ns}permissions'))
			->willThrowException(
				$this->createClientHttpException(Http::STATUS_NOT_FOUND),
			);

		// all perms given
		$path = 'some%dir';
		$this->assertFalse($this->instance->isCreatable($path));
		$this->assertFalse($this->instance->isUpdatable($path));
		$this->assertFalse($this->instance->isDeletable($path));
		$this->assertFalse($this->instance->isSharable($path));
		$this->assertEquals(0, $this->instance->getPermissions($path));
	}

	/**
	 */
	public function testGetPermissionsException() {
		$this->expectException(\OCA\DAV\Connector\Sabre\Exception\Forbidden::class);

		$this->davClient->expects($this->once())
			->method('propfind')
			->willThrowException($this->createClientHttpException(Http::STATUS_FORBIDDEN));

		$path = 'some%dir';
		$this->instance->isSharable($path);
	}

	public function testGetEtag() {
		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir', $this->containsIdentical('{DAV:}getetag'))
			->willReturn([
				'{DAV:}getetag' => '"thisisanetagisntit"'
			]);

		$this->assertEquals('thisisanetagisntit', $this->instance->getETag('some%dir'));
	}

	public function testGetEtagFallback() {
		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir', $this->containsIdentical('{DAV:}getetag'))
			->willReturn([]);

		// unique id
		$this->assertIsString($this->instance->getETag('some%dir'));
	}

	public function testGetEtagUnexist() {
		$this->davClient->expects($this->once())
			->method('propFind')
			->with('some%25dir', $this->containsIdentical('{DAV:}getetag'))
			->willThrowException($this->createClientHttpException(Http::STATUS_NOT_FOUND));

		$this->assertNull($this->instance->getETag('some%dir'));
	}

	/**
	 */
	public function testGetEtagException() {
		$this->expectException(\OCA\DAV\Connector\Sabre\Exception\Forbidden::class);

		$this->davClient->expects($this->once())
			->method('propfind')
			->with('some%25dir', $this->containsIdentical('{DAV:}getetag'))
			->willThrowException($this->createClientHttpException(Http::STATUS_FORBIDDEN));

		$this->instance->getETag('some%dir');
	}

	public function hasUpdatedDataProvider() {
		return [
			// etag did not change
			[
				[
					'{DAV:}getetag' => '"oldetag"'
				],
				[
					'etag' => 'oldetag'
				],
				false
			],
			// etag changed
			[
				[
					'{DAV:}getetag' => '"newetag"'
				],
				[
					'etag' => 'oldetag'
				],
				true
			],
			// etag did not change, share permissions did
			[
				[
					'{DAV:}getetag' => '"oldetag"',
					'{http://open-collaboration-services.org/ns}share-permissions' => 1
				],
				[
					'etag' => 'oldetag',
					'permissions' => 31
				],
				true
			],
			// etag did not change, share permissions did not
			[
				[
					'{DAV:}getetag' => '"oldetag"',
					'{http://open-collaboration-services.org/ns}share-permissions' => 1
				],
				[
					'etag' => 'oldetag',
					'permissions' => 1
				],
				false
			],
			// etag did not change, regular permissions did
			[
				[
					'{DAV:}getetag' => '"oldetag"',
					'{http://owncloud.org/ns}permissions' => 1
				],
				[
					'etag' => 'oldetag',
					'permissions' => 31
				],
				true
			],
			// etag did not change, regular permissions did not
			[
				[
					'{DAV:}getetag' => '"oldetag"',
					'{http://owncloud.org/ns}permissions' => 1
				],
				[
					'etag' => 'oldetag',
					'permissions' => 1
				],
				false
			],
			// no etag, fallback to last modified, unchanged case
			[
				[
					'{DAV:}getlastmodified' => '2017-10-20T12:46:03+02:00'
				],
				null,
				false
			],
			// no etag, fallback to last modified, older case
			[
				[
					'{DAV:}getlastmodified' => '2017-10-20T12:40:03+02:00'
				],
				null,
				false
			],
			// no etag, fallback to last modified, remote mtime higher case
			[
				[
					'{DAV:}getlastmodified' => '2017-10-20T12:50:03+02:00'
				],
				null,
				true
			],
		];
	}

	/**
	 * @dataProvider hasUpdatedDataProvider
	 */
	public function testHasUpdated($davResponse, $cacheResponse, $expectedResult) {
		$this->davClient->expects($this->once())
			->method('propfind')
			->with(
				'some%25dir',
				$this->logicalAnd(
					$this->containsIdentical('{DAV:}getetag'),
					$this->containsIdentical('{DAV:}getlastmodified'),
					$this->containsIdentical('{http://owncloud.org/ns}permissions'),
					$this->containsIdentical('{http://open-collaboration-services.org/ns}share-permissions')
				)
			)
			->willReturn($davResponse);

		if ($cacheResponse !== null) {
			$this->cache->expects($this->once())
				->method('get')
				->with('some%dir')
				->willReturn($cacheResponse);
		} else {
			$this->cache->expects($this->never())
				->method('get');
		}

		$this->assertEquals($expectedResult, $this->instance->hasUpdated('some%dir', 1508496363));
	}

	public function testHasUpdatedPathNotfound() {
		$this->davClient->expects($this->once())
			->method('propFind')
			->willThrowException($this->createClientHttpException(Http::STATUS_NOT_FOUND));

		$this->assertFalse($this->instance->hasUpdated('some%dir', 1508496363));
	}

	/**
	 */
	public function testHasUpdatedRootPathNotfound() {
		$this->expectException(\OCP\Files\StorageNotAvailableException::class);

		$this->davClient->expects($this->once())
			->method('propFind')
			->willThrowException($this->createClientHttpException(Http::STATUS_NOT_FOUND));

		$this->instance->hasUpdated('', 1508496363);
	}

	/**
	 */
	public function testHasUpdatedRootPathMethodNotAllowed() {
		$this->expectException(\OCP\Files\StorageNotAvailableException::class);

		$this->davClient->expects($this->once())
			->method('propfind')
			->willThrowException($this->createClientHttpException(Http::STATUS_METHOD_NOT_ALLOWED));

		$this->instance->hasUpdated('', 1508496363);
	}

	/**
	 */
	public function testHasUpdatedMethodNotAllowed() {
		$this->expectException(\OCP\Files\StorageNotAvailableException::class);

		$this->davClient->expects($this->once())
			->method('propfind')
			->willThrowException($this->createClientHttpException(Http::STATUS_METHOD_NOT_ALLOWED));

		$this->assertFalse($this->instance->hasUpdated('some%dir', 1508496363));
	}

	/**
	 */
	public function testHasUpdatedException() {
		$this->expectException(\OCA\DAV\Connector\Sabre\Exception\Forbidden::class);

		$this->davClient->expects($this->once())
			->method('propfind')
			->willThrowException($this->createClientHttpException(Http::STATUS_FORBIDDEN));

		$this->instance->hasUpdated('some%dir', 1508496363);
	}

	/**
	 * Ausfälle, wie sie der WebDAV-Client meldet: Fehler von curl oder eine
	 * Antwort, die kein XML ist.
	 */
	public function outageProvider(): array {
		return [
			'Verbindung abgewiesen' => [new DavClientException('Connection refused', \CURLE_COULDNT_CONNECT)],
			'keine Antwort' => [new DavClientException('Operation too slow', \CURLE_OPERATION_TIMEDOUT)],
			'Name unbekannt' => [new DavClientException('Could not resolve host', \CURLE_COULDNT_RESOLVE_HOST)],
			'Verbindung abgebrochen' => [new DavClientException('Recv failure', \CURLE_RECV_ERROR)],
			'ohne Antwort getrennt' => [new DavClientException('Empty reply from server', \CURLE_GOT_NOTHING)],
			'Zertifikat abgelaufen' => [new DavClientException('certificate has expired', \CURLE_SSL_CACERT)],
			'HTML statt XML' => [new \Sabre\Xml\LibXMLException([])],
		];
	}

	/**
	 * Ein Ausfall ist kein "nicht vorhanden". Mit false nahm der Scanner die Datei
	 * samt Freigaben und Links heraus, und föderierte Freigaben wurden entfernt.
	 *
	 * @dataProvider outageProvider
	 */
	public function testAnOutageIsNeverReportedAsNotFound(\Exception $outage): void {
		$this->davClient->method('propfind')->willThrowException($outage);

		$calls = [
			'stat' => ['f.txt'], 'file_exists' => ['f.txt'], 'filetype' => ['f.txt'], 'getMimeType' => ['f.txt'], 'getPermissions' => ['f.txt'],
			'getETag' => ['f.txt'], 'hasUpdated' => ['f.txt', 0], 'getMetaData' => ['f.txt'], 'test' => [],
		];
		if ($outage instanceof DavClientException) {
			$calls['opendir'] = ['f'];
		}
		$answers = [];
		foreach ($calls as $method => $arguments) {
			try {
				$answers[$method] = $this->instance->$method(...$arguments);
			} catch (StorageNotAvailableException $e) {
				// so ist es richtig
			}
		}
		$this->assertSame([], $answers);
	}

	/**
	 * Ist nur die Liste eines Ordners unlesbar, ist nicht der ganze Speicher
	 * ausgefallen. Mit false lässt der Scanner den Ordner, wie er ist.
	 */
	public function testAnUnreadableListIsNoOutage(): void {
		$this->davClient->expects($this->once())
			->method('propfind')
			->willThrowException(new \Sabre\Xml\LibXMLException([]));

		$this->assertFalse($this->instance->opendir('f'));
	}

	public function partFileProvider(): array {
		return [
			'fremder Server' => ['dav.example.com', '/dav', true],
			'fremder Server mit ähnlichem Ordner' => ['dav.example.com', '/my-remote.php-files', true],
			'ownCloud und Nextcloud' => ['cloud.example.com', '/remote.php/webdav', false],
			'nur ein Unterordner' => ['cloud.example.com', '/remote.php/webdav/Projekte', false],
			'Installation im Unterordner' => ['example.com', '/cloud/remote.php/dav/files/nina', false],
			'öffentlicher Link' => ['cloud.example.com', '/public.php/webdav', false],
			'ganze Adresse im Feld für den Server' => ['cloud.example.com/remote.php/webdav', '', false],
		];
	}

	/**
	 * Nextcloud weist jeden Namen auf ".part" ab.
	 *
	 * @dataProvider partFileProvider
	 */
	public function testNoPartFilesOnOwnCloudAndNextcloud(string $host, string $root, bool $expected): void {
		$storage = new \OC\Files\Storage\DAV(['host' => $host, 'root' => $root, 'user' => 'u', 'password' => 'p', 'secure' => true]);
		$this->assertSame($expected, $storage->usePartFile());
	}

	/**
	 * Gesperrt heißt nicht verschwunden.
	 */
	public function testLockedIsNeverReportedAsNotFound(): void {
		$this->davClient->method('propfind')->willThrowException($this->createClientHttpException(Http::STATUS_LOCKED));

		$this->expectException(LockedException::class);
		$this->instance->stat('f.txt');
	}

	/**
	 * Zehn Freigaben desselben ausgeschalteten Servers kosten die Anfrage eine
	 * Wartezeit, nicht zehn. Antwortet der Server und lehnt nur ab, bleibt es beim
	 * Ausfall dieses einen Speichers.
	 *
	 * @dataProvider secondStorageProvider
	 */
	public function testSecondStorageOnTheSameHost(int $curlCode, string $host, int $queries): void {
		$this->davClient->expects($this->exactly($queries))
			->method('propfind')
			->willThrowException(new DavClientException('Ausfall', $curlCode));
		$second = new DAV(['user' => 'x', 'password' => 'y', 'host' => $host, 'root' => 'other', 'secure' => true]);

		$outages = 0;
		foreach ([$this->instance, $second] as $storage) {
			try {
				$storage->stat('f.txt');
			} catch (StorageNotAvailableException $e) {
				$outages++;
			}
		}
		$this->assertSame(2, $outages);
	}

	public function secondStorageProvider(): array {
		return [
			'keine Verbindung, derselbe Rechner' => [\CURLE_OPERATION_TIMEDOUT, 'davhost', 1],
			'keine Verbindung, anderer Rechner' => [\CURLE_OPERATION_TIMEDOUT, 'otherhost', 2],
			'Verbindung abgebrochen' => [\CURLE_RECV_ERROR, 'davhost', 2],
		];
	}

	/**
	 * Eine Ordnerliste fragt für jeden eingehängten Speicher auch nach dem freien
	 * Platz. Verschwiege der Speicher dabei den Ausfall, würde er nicht für eine
	 * Weile übersprungen, und jede Anfrage wartete wieder auf denselben Server.
	 */
	public function testFreeSpaceReportsAnOutage(): void {
		$this->davClient->method('propfind')->willThrowException(new DavClientException('Operation too slow', \CURLE_OPERATION_TIMEDOUT));

		$this->expectException(StorageNotAvailableException::class);
		$this->instance->free_space('d');
	}

	/**
	 * Auch beim Ändern bleibt der Ausfall ein Ausfall.
	 */
	public function testChangesWithoutConnection(): void {
		$this->davClient->method('propfind')->willReturn(['{DAV:}resourcetype' => $this->getResourceTypeResponse(false)]);
		$lost = new DavClientException('Recv failure', \CURLE_RECV_ERROR);
		$this->davClient->method('request')->willThrowException($lost);
		$this->davClient->method('proppatch')->willThrowException($lost);

		$calls = ['mkdir' => ['d'], 'rmdir' => ['d'], 'unlink' => ['f'], 'rename' => ['f', 'g'], 'copy' => ['f', 'g'], 'touch' => ['f', 1508496363]];
		$answers = [];
		foreach ($calls as $method => $arguments) {
			try {
				$answers[$method] = $this->instance->$method(...$arguments);
			} catch (StorageNotAvailableException $e) {
				// so ist es richtig
			}
		}
		$this->assertSame([], $answers);
	}

	/**
	 * Manche Server lehnen es ab, den Zeitstempel zu setzen. Der Client meldet das
	 * mit derselben Ausnahme wie einen Ausfall, nur ohne Fehlercode von curl. Der
	 * Speicher darf deshalb nicht als ausgefallen gelten.
	 */
	public function testTouchRefusedByTheServer(): void {
		$this->davClient->method('propfind')->willReturn(['{DAV:}resourcetype' => $this->getResourceTypeResponse(false)]);
		$this->davClient->expects($this->once())
			->method('proppatch')
			->willThrowException(new DavClientException('PROPPATCH failed. The following properties errored: {DAV:}lastmodified (403)'));

		$this->assertFalse($this->instance->touch('f.txt', 1508496363));
	}

	public function timeLimitProvider(): array {
		return [
			'im Browser und im Client' => [false, 15, 60],
			'Kommandozeile und Hintergrundjobs' => [true, 75, 300],
		];
	}

	/**
	 * Abfragen warten nur begrenzt auf ein erstes Lebenszeichen, und die Grenze gilt
	 * danach nicht weiter: Verschieben darf dauern.
	 *
	 * @dataProvider timeLimitProvider
	 */
	public function testQueriesDoNotWaitForever(bool $cli, int $entryLimit, int $listLimit): void {
		$limit = null;
		$seen = [];
		$this->davClient->method('addCurlSetting')->willReturnCallback(function ($name, $value) use (&$limit) {
			if ($name === \CURLOPT_LOW_SPEED_TIME) {
				$limit = $value;
			}
		});
		$this->davClient->method('propfind')->willReturnCallback(function ($url, $properties, $depth = 0) use (&$limit, &$seen) {
			$seen[] = [$depth === 0 ? 'Eintrag' : 'Liste', $limit];
			return $depth === 0 ? ['{DAV:}resourcetype' => $this->getResourceTypeResponse(false)] : [];
		});
		$this->davClient->method('request')->willReturnCallback(function ($method) use (&$limit, &$seen) {
			$seen[] = [$method, $limit];
			return ['statusCode' => 201];
		});

		$before = \OC::$CLI;
		\OC::$CLI = $cli;
		try {
			$this->instance->stat('f.txt');
			$this->instance->opendir('d');
			$this->instance->free_space('d');
			$this->instance->rename('a.txt', 'b.txt');
		} finally {
			\OC::$CLI = $before;
		}

		$entry = ['Eintrag', $entryLimit];
		$this->assertSame([$entry, ['Liste', $listLimit], $entry, $entry, ['MOVE', 0]], $seen);
	}

	/**
	 * Ein gesperrtes Ziel sieht für die Aufrufer aus wie ein ausgefallener
	 * Rechner. Im Protokoll muss der Unterschied stehen, und zwar in einer Zeile.
	 */
	public function testPropfindLogsWhyTheHostIsNotReachable(): void {
		$this->davClient->expects($this->once())
			->method('propfind')
			->willThrowException(new DavClientException('Target of the request is not an allowed remote', \CURLE_COULDNT_CONNECT));
		$logger = $this->createMock(\OCP\ILogger::class);
		$logger->expects($this->once())
			->method('warning')
			->with(
				$this->stringContains('{hostName} ({reason})'),
				['hostName' => 'davhost', 'reason' => 'Target of the request is not an allowed remote']
			);
		$logger->expects($this->never())->method('logException');
		// Der Server hält den Dienst fest, ihn neu zu registrieren hilft nicht.
		$original = \OC::$server->getLogger();
		self::invokePrivate(\OC::$server, 'logger', [$logger]);
		$code = null;
		try {
			$this->instance->hasUpdated('', 0);
		} catch (StorageNotAvailableException $e) {
			$code = $e->getCode();
		} finally {
			self::invokePrivate(\OC::$server, 'logger', [$original]);
		}
		$this->assertSame(StorageNotAvailableException::STATUS_NETWORK_ERROR, $code);
	}
}
