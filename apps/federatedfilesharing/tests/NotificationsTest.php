<?php
/**
 * @author Björn Schießle <bjoern@schiessle.org>
 * @author Thomas Müller <thomas.mueller@tmit.eu>
 * @author Piotr Mrowczynski <piotr@owncloud.com>
 *
 * @copyright Copyright (c) 2020, ownCloud GmbH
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
use GuzzleHttp\Psr7\Stream;
use Psr\Http\Message\ResponseInterface;
use OC\AppFramework\Http;
use OCA\FederatedFileSharing\Address;
use OCA\FederatedFileSharing\AddressHandler;
use OCA\FederatedFileSharing\DiscoveryManager;
use OCA\FederatedFileSharing\Notifications;
use OCA\FederatedFileSharing\Ocm\NotificationManager;
use OCP\BackgroundJob\IJobList;
use OCP\Http\Client\IClient;
use OCP\Http\Client\IClientService;
use OCP\Http\Client\IResponse;
use OCP\IConfig;
use OCA\FederatedFileSharing\BackgroundJob\RetryJob;
use OCP\Share\Events\DeclineShare;

class NotificationsTest extends \Test\TestCase {
	/** @var  AddressHandler | \PHPUnit\Framework\MockObject\MockObject */
	private $addressHandler;

	/** @var  IClientService | \PHPUnit\Framework\MockObject\MockObject*/
	private $httpClientService;

	/** @var  DiscoveryManager | \PHPUnit\Framework\MockObject\MockObject */
	private $discoveryManager;

	/** @var NotificationManager | \PHPUnit\Framework\MockObject\MockObject */
	private $notificationManager;

	/** @var  IJobList | \PHPUnit\Framework\MockObject\MockObject */
	private $jobList;

	/** @var  IConfig | \PHPUnit\Framework\MockObject\MockObject */
	private $config;

	public function setUp(): void {
		parent::setUp();

		$this->jobList = $this->createMock(IJobList::class);
		$this->config = $this->createMock(IConfig::class);
		$this->discoveryManager = $this->getMockBuilder(DiscoveryManager::class)
			->disableOriginalConstructor()->getMock();
		$this->notificationManager = new NotificationManager();
		$this->httpClientService = $this->createMock(IClientService::class);
		$this->addressHandler = $this->getMockBuilder(AddressHandler::class)
			->disableOriginalConstructor()->getMock();
	}

	/**
	 * get instance of Notifications class
	 *
	 * @param array $mockedMethods methods which should be mocked
	 * @return Notifications | \PHPUnit\Framework\MockObject\MockObject
	 */
	private function getInstance(array $mockedMethods = []) {
		if (empty($mockedMethods)) {
			$instance = new Notifications(
				$this->addressHandler,
				$this->httpClientService,
				$this->discoveryManager,
				$this->notificationManager,
				$this->jobList,
				$this->config
			);
		} else {
			$instance = $this->getMockBuilder(Notifications::class)
				->setConstructorArgs(
					[
						$this->addressHandler,
						$this->httpClientService,
						$this->discoveryManager,
						$this->notificationManager,
						$this->jobList,
						$this->config
					]
				)->setMethods($mockedMethods)->getMock();
		}
		
		return $instance;
	}

	/**
	 * @dataProvider dataTestSendUpdateToRemote
	 *
	 * @param int $try
	 * @param array $ocmHttpRequestResult
	 * @param array $httpRequestResult
	 * @param bool $expected
	 */
	public function testSendUpdateToRemote($try, $ocmHttpRequestResult, $httpRequestResult, $expected) {
		$remote = 'remote';
		$id = 42;
		$timestamp = 63576;
		$token = 'token';
		$instance = $this->getInstance(['tryHttpPostToShareEndpoint', 'getTimestamp']);

		$instance->expects($this->any())->method('getTimestamp')->willReturn($timestamp);

		$instance
			->expects($this->exactly(2))
			->method('tryHttpPostToShareEndpoint')
			->withConsecutive(
				[$remote, '/notifications', $this->anything(), true],
				[$remote, '/'.$id.'/unshare', ['token' => $token, 'data1Key' => 'data1Value']],
			)
			->willReturnOnConsecutiveCalls(
				$ocmHttpRequestResult,
				$httpRequestResult,
			);

		$this->addressHandler->method('removeProtocolFromUrl')
			->with($remote)->willReturn($remote);

		// only add background job on first try
		if ($try === 0 && $expected === false) {
			$this->jobList->expects($this->once())->method('add')
				->with(
					RetryJob::class,
					[
						'remote' => $remote,
						'remoteId' => $id,
						'action' => 'unshare',
						'data' => \json_encode(['data1Key' => 'data1Value']),
						'token' => $token,
						'try' => $try,
						'lastRun' => $timestamp
					]
				);
		} else {
			$this->jobList->expects($this->never())->method('add');
		}

		$this->assertSame(
			$expected,
			$instance->sendUpdateToRemote($remote, $id, $token, 'unshare', ['data1Key' => 'data1Value'], $try)
		);
	}

	/**
	 * Antwortet der andere Server mit einem internen Fehler, ist die Nachricht
	 * nicht angekommen und wird später noch einmal geschickt. Der Vorgang hier
	 * geht weiter - sonst ließe sich eine Freigabe nicht zurückziehen, solange der
	 * Server des Empfängers so antwortet.
	 *
	 * @dataProvider providesUpdates
	 */
	public function testInternalErrorOfTheOtherServerIsAnUndeliveredMessage(string $method, array $arguments) {
		$instance = $this->getInstance(['tryHttpPostToShareEndpoint', 'getTimestamp']);
		$instance->method('getTimestamp')->willReturn(63576);
		$instance->expects($this->exactly(2))
			->method('tryHttpPostToShareEndpoint')
			->willThrowException(new \Exception('Internal Server Error', 500));
		$this->addressHandler->method('removeProtocolFromUrl')->willReturnArgument(0);
		$this->jobList->expects($this->once())->method('add')->with(RetryJob::class);

		$this->assertNotTrue($instance->$method('remote', 42, 'token', ...$arguments));
	}

	public function providesUpdates(): array {
		return [
			['sendAcceptShare', []],
			['sendDeclineShare', []],
			['sendRemoteUnShare', []],
			['sendRevokeShare', []],
			['sendPermissionChange', [1]],
		];
	}

	/**
	 * Beim Anlegen ist es eine Absage ohne Grund: Der Text der Ausnahme nennt die
	 * ganze Anfrage und gehört nicht vor den Benutzer.
	 */
	public function testInternalErrorOfTheOtherServerRefusesTheShare() {
		$instance = $this->getInstance(['tryHttpPostToShareEndpoint']);
		$instance->expects($this->exactly(2))
			->method('tryHttpPostToShareEndpoint')
			->willThrowException(new \Exception('Internal Server Error', 500));

		$this->assertNotTrue($instance->sendRemoteShare(
			new Address('alice@remote.example'),
			new Address('bob@here.example'),
			new Address('bob@here.example'),
			'token',
			'file.txt',
			'7'
		));
	}

	/**
	 * Nur wer den Eigentümer bittet, eine Freigabe weiterzugeben, muss den
	 * internen Fehler sehen: Dann gibt er sie selbst weiter.
	 */
	public function testReShareRequestPassesTheInternalErrorOn() {
		$instance = $this->getInstance(['tryHttpPostToShareEndpoint']);
		$instance->method('tryHttpPostToShareEndpoint')
			->willThrowException(new \Exception('Internal Server Error', 500));
		$this->addressHandler->method('removeProtocolFromUrl')->willReturnArgument(0);

		$this->expectExceptionCode(500);
		$instance->requestReShare('token', 1, 2, 'remote', 'alice@remote.example', 1);
	}

	public function dataTestSendUpdateToRemote() {
		return [
			// test if background job is added correctly
			[0, ['statusCode' => Http::STATUS_NOT_IMPLEMENTED], ['success' => true, 'result' => \json_encode(['ocs' => ['meta' => ['statuscode' => 200]]])], true],
			[1, ['statusCode' => Http::STATUS_NOT_IMPLEMENTED], ['success' => true, 'result' => \json_encode(['ocs' => ['meta' => ['statuscode' => 200]]])], true],
			[0, ['statusCode' => Http::STATUS_NOT_IMPLEMENTED], ['success' => false, 'result' => \json_encode(['ocs' => ['meta' => ['statuscode' => 200]]])], false],
			[1, ['statusCode' => Http::STATUS_NOT_IMPLEMENTED], ['success' => false, 'result' => \json_encode(['ocs' => ['meta' => ['statuscode' => 200]]])], false],
			// test all combinations of 'statuscode' and 'success'
			[0, ['statusCode' => Http::STATUS_NOT_IMPLEMENTED], ['success' => true, 'result' => \json_encode(['ocs' => ['meta' => ['statuscode' => 200]]])], true],
			[0, ['statusCode' => Http::STATUS_NOT_IMPLEMENTED], ['success' => true, 'result' => \json_encode(['ocs' => ['meta' => ['statuscode' => 100]]])], true],
			[0, ['statusCode' => Http::STATUS_NOT_IMPLEMENTED], ['success' => true, 'result' => \json_encode(['ocs' => ['meta' => ['statuscode' => 400]]])], false],
			[0, ['statusCode' => Http::STATUS_NOT_IMPLEMENTED], ['success' => false, 'result' => \json_encode(['ocs' => ['meta' => ['statuscode' => 200]]])], false],
			[0, ['statusCode' => Http::STATUS_NOT_IMPLEMENTED], ['success' => false, 'result' => \json_encode(['ocs' => ['meta' => ['statuscode' => 100]]])], false],
			[0, ['statusCode' => Http::STATUS_NOT_IMPLEMENTED], ['success' => false, 'result' => \json_encode(['ocs' => ['meta' => ['statuscode' => 400]]])], false],
		];
	}

	public function testOcmRequestsAreJson() {
		$notifications = $this->getInstance();
		$responseMock = $this->createMock(IResponse::class);
		$clientMock = $this->createMock(IClient::class);
		$clientMock->expects($this->once())
			->method('post')
			->with(
				$this->anything(),
				$this->callback(
					function ($options) {
						return isset($options['json'])
						  && !isset($options['body']);
					}
				)
			)
			->willReturn($responseMock);
		$this->httpClientService->method('newClient')->willReturn($clientMock);
		self::invokePrivate(
			$notifications,
			'tryHttpPostToShareEndpoint',
			[
				'domain',
				'/notifications',
				['key' => 'value'],
				true
			]
		);
	}

	/**
	 * Wohin eine Nachricht geht, bestimmt die Gegenstelle. Mit einer Prüfung
	 * geht sie an jeden Aufruf mit und bekommt den Port der Gegenstelle.
	 */
	public function testEveryMessageToAnotherServerIsChecked() {
		$asked = [];
		$notifications = new Notifications(
			$this->addressHandler,
			$this->httpClientService,
			$this->discoveryManager,
			$this->notificationManager,
			$this->jobList,
			$this->config,
			static function (string $url, ?string $remote = null) use (&$asked): ?array {
				$asked[] = [$url, $remote];
				return ['8.8.8.8'];
			}
		);
		$this->discoveryManager->method('getShareEndpoint')->willReturn('/ocs/v2.php/cloud/shares');
		$sent = null;
		$clientMock = $this->createMock(IClient::class);
		$clientMock->method('post')->willReturnCallback(function ($url, $options) use (&$sent) {
			$sent = [$url, $options];
			return $this->createMock(IResponse::class);
		});
		$this->httpClientService->method('newClient')->willReturn($clientMock);

		self::invokePrivate($notifications, 'tryHttpPostToShareEndpoint', ['remote.example:8443/cloud', '/7/accept', ['token' => 't']]);

		$this->assertSame('https://remote.example:8443/cloud/ocs/v2.php/cloud/shares/7/accept?format=json', $sent[0]);
		$check = $sent[1][\OC\Http\Client\Client::REMOTE_CHECK] ?? null;
		$this->assertIsCallable($check, 'the message goes out unchecked');
		$this->assertSame(['8.8.8.8'], $check('https://elsewhere.example/x'));
		$this->assertSame([['https://elsewhere.example/x', 'https://remote.example:8443/cloud']], $asked);
	}

	/**
	 * Ein abgewiesenes Ziel ist ein Fehlschlag wie ein nicht erreichbarer Rechner.
	 */
	public function testMessageToRefusedTargetFails() {
		$notifications = new Notifications(
			$this->addressHandler,
			$this->httpClientService,
			$this->discoveryManager,
			$this->notificationManager,
			$this->jobList,
			$this->config,
			static function (): ?array {
				return null;
			}
		);
		$clientMock = $this->createMock(IClient::class);
		$clientMock->method('post')->willThrowException(new \OC\Http\Client\RemoteNotAllowedException(
			'Target of the request is not an allowed remote: https://10.0.0.5',
			new \GuzzleHttp\Psr7\Request('POST', 'https://10.0.0.5/')
		));
		$this->httpClientService->method('newClient')->willReturn($clientMock);

		$result = self::invokePrivate($notifications, 'tryHttpPostToShareEndpoint', ['10.0.0.5', '/7/decline', ['token' => 't']]);
		$this->assertFalse($result['success']);
	}

	public function answersToAShare(): array {
		$ocm = static function ($message): array {
			return ['success' => false, 'result' => \json_encode(['message' => $message])];
		};
		$ocs = static function (int $status, string $message): array {
			$meta = ['status' => 'failure', 'statuscode' => $status, 'message' => $message];
			return ['success' => false, 'result' => \json_encode(['ocs' => ['meta' => $meta, 'data' => []]])];
		};
		$notFound = ['success' => false, 'result' => '<html>404</html>'];
		$tooMany = 'Too many requests, try again in 5 seconds';
		return [
			// Die Gegenstelle zählt die erste Absage und bremst die zweite Anfrage.
			'zweite Anfrage gebremst' => [$ocm('User does not exist'), $ocs(429, $tooMany), 'User does not exist'],
			'beide gebremst' => [$ocm($tooMany), $ocs(429, $tooMany), $tooMany],
			'ohne OCM, gebremst' => [$notFound, $ocs(429, $tooMany), $tooMany],
			'Grund ist kein Text' => [$ocm(['x']), $ocs(429, $tooMany), $tooMany],
			// Sonst zählt die letzte Antwort: Manche Server verstehen die erste
			// Anfrage nicht und lehnen sie deshalb ab.
			'beide abgewiesen' => [$ocm('Missing arguments'), $ocs(400, 'User does not exist'), 'User does not exist'],
		];
	}

	/**
	 * @dataProvider answersToAShare
	 */
	public function testTheReasonOfARefusedShareIsKept(array $ocmAnswer, array $ocsAnswer, string $expectedReason): void {
		$notifications = $this->getInstance(['tryHttpPostToShareEndpoint']);
		$notifications->expects($this->exactly(2))
			->method('tryHttpPostToShareEndpoint')
			->willReturnOnConsecutiveCalls($ocmAnswer, $ocsAnswer);

		$result = $notifications->sendRemoteShare(
			new Address('bob@remote.example'),
			new Address('alice@this.example'),
			new Address('alice@this.example'),
			'token',
			'file.txt',
			'7'
		);
		$this->assertSame($expectedReason, $result['ocs']['meta']['message']);
		$this->assertSame('failure', $result['ocs']['meta']['status']);
	}

	public function throttledAnswers(): array {
		$empty = ['success' => false, 'result' => '', 'statusCode' => 429];
		return [
			// So antwortet Nextcloud, wenn schon genug neue Freigaben kamen.
			'beide ohne Inhalt' => [$empty, $empty, null],
			'Seite statt OCS' => [$empty, ['success' => false, 'result' => '<html>429</html>', 'statusCode' => 429], null],
			// Der Grund der ersten Absage hilft mehr als die Bremse danach.
			'erste Absage mit Grund' => [
				['success' => false, 'result' => '{"message":"User does not exist"}', 'statusCode' => 400], $empty, 'User does not exist'
			],
		];
	}

	/**
	 * @dataProvider throttledAnswers
	 */
	public function testAThrottledShareIsReportedAsThrottled(array $ocmAnswer, array $ocsAnswer, ?string $expectedReason): void {
		$notifications = $this->getInstance(['tryHttpPostToShareEndpoint']);
		$notifications->method('tryHttpPostToShareEndpoint')->willReturnOnConsecutiveCalls($ocmAnswer, $ocsAnswer);

		$result = $notifications->sendRemoteShare(
			new Address('bob@remote.example'),
			new Address('alice@this.example'),
			new Address('alice@this.example'),
			'token',
			'file.txt',
			'7'
		);
		$this->assertSame('failure', $result['ocs']['meta']['status']);
		$this->assertSame(429, $result['ocs']['meta']['statuscode']);
		$this->assertSame($expectedReason, $result['ocs']['meta']['message'] ?? null);
	}

	public function acceptedShares(): array {
		$accepted = ['success' => true, 'statusCode' => 200, 'result' => '{"ocs":{"meta":{"status":"ok","statuscode":200}}}'];
		return [
			'über OCM' => [[['success' => true, 'statusCode' => 201, 'result' => '']]],
			'über OCS' => [[['success' => false, 'result' => ''], $accepted]],
		];
	}

	/**
	 * Ein Erfolg ist immer true, nie die Antwort der Gegenstelle.
	 *
	 * @dataProvider acceptedShares
	 */
	public function testAnAcceptedShareIsReportedAsTrue(array $answers): void {
		$notifications = $this->getInstance(['tryHttpPostToShareEndpoint']);
		$notifications->expects($this->exactly(\count($answers)))
			->method('tryHttpPostToShareEndpoint')
			->willReturnOnConsecutiveCalls(...$answers);

		$this->assertTrue($notifications->sendRemoteShare(
			new Address('bob@remote.example'),
			new Address('alice@this.example'),
			new Address('alice@this.example'),
			'token',
			'file.txt',
			'7'
		));
	}

	/**
	 * @dataProvider dataTryHttpPostToShareEndpointInException
	 *
	 * @param $exception
	 * @param $isDiscoveryException
	 * @param $allowHttpFallback
	 * @param $expectedTries
	 * @param array $expected
	 */
	public function testTryHttpPostToShareEndpointInException($exception, $isDiscoveryException, $allowHttpFallback, $expectedTries, $expected) {
		$notifications = $this->getInstance();

		if ($isDiscoveryException) {
			$this->discoveryManager->expects($this->exactly($expectedTries))->method('getShareEndpoint')
				->willThrowException($exception);
			$this->createMock(IClient::class)
				->expects($this->exactly(0))->method('post');
		} else {
			$this->discoveryManager->expects($this->exactly($expectedTries))->method('getShareEndpoint');
			$clientMock = $this->createMock(IClient::class);
			$clientMock->expects($this->exactly($expectedTries))->method('post')
				->willThrowException($exception);
			$this->httpClientService->method('newClient')->willReturn($clientMock);
		}

		$this->config->expects($this->any())
			->method('getSystemValue')
			->with('sharing.federation.allowHttpFallback', false)
			->willReturn($allowHttpFallback);

		try {
			$result = self::invokePrivate(
				$notifications,
				'tryHttpPostToShareEndpoint',
				[
					'domain',
					'/notifications',
					[]
				]
			);

			$this->assertEquals($expected, $result);
		} catch (\Exception $e) {
			$this->assertNull($expected);
		}
	}

	public function dataTryHttpPostToShareEndpointInException() {
		$responseMock = $this->createMock(ResponseInterface::class);
		$responseMock->method('getBody')
			->willReturn(new Stream(fopen('data://text/plain,' . 'User does not exist', 'r')));
		$responseMock->method('getStatusCode')->willReturn(400);

		$discExceptionMock = $this->createMock(ClientException::class);
		$discExceptionMock->method('getResponse')->willReturn($responseMock);

		$postExceptionMock = $this->createMock(ClientException::class);
		$postExceptionMock->method('getResponse')->willReturn($responseMock);

		$exceptionMock = new \Exception('Internal Server Error', 500);

		$httpExceptionMock = new \Exception('Invalid SSL Certificate', 526);

		return [
			// a refused message is not sent again
			[
				$postExceptionMock,
				false,
				false,
				1,
				[
					'success' => false,
					'result' => 'User does not exist',
					'statusCode' => 400,
				]
			],
			// the same goes for a refusal during the discovery
			[
				$discExceptionMock,
				true,
				false,
				1,
				[
					'success' => false,
					'result' => 'User does not exist',
					'statusCode' => 400,
				]
			],
			// expect http exception in post with 1 try as http fallback not allowed
			[
				$httpExceptionMock,
				false,
				false,
				1,
				[
					'success' => false,
					'result' => '',
				]
			],
			// expect http exception in discovery with 1 try as http fallback not allowed
			[
				$httpExceptionMock,
				true,
				false,
				1,
				[
					'success' => false,
					'result' => '',
				]
			],
			// expect http exception in discovery with 2 tries as http fallback allowed
			[
				$httpExceptionMock,
				true,
				true,
				2,
				[
					'success' => false,
					'result' => '',
				]
			],
			// expect internal server error with error thrown in test
			[
				$exceptionMock,
				false,
				false,
				1,
				null
			],
		];
	}

	public function testDeclineEvent() {
		$dispatcher = \OC::$server->getEventDispatcher();
		$event = $dispatcher->dispatch(
			new DeclineShare(
				[
					'remote_id' => '4354353',
					'remote' => 'http://localhost',
					'share_token' => 'ohno'
				]
			),
			DeclineShare::class
		);
		$this->assertInstanceOf(DeclineShare::class, $event);
	}
}
