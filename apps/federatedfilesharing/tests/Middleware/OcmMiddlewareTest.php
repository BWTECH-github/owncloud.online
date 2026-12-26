<?php
/**
 * @author Viktar Dubiniuk <dubiniuk@owncloud.com>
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

namespace OCA\FederatedFileSharing\Tests\Middleware;

use OCA\FederatedFileSharing\AddressHandler;
use OCA\FederatedFileSharing\FederatedShareProvider;
use OCA\FederatedFileSharing\Middleware\OcmMiddleware;
use OCA\FederatedFileSharing\Ocm\Exception\BadRequestException;
use OCA\FederatedFileSharing\Ocm\Exception\ForbiddenException;
use OCA\FederatedFileSharing\Ocm\Exception\NotImplementedException;
use OCA\FederatedFileSharing\Tests\TestCase;
use OCP\App\IAppManager;
use OCP\ILogger;
use OCP\IUserManager;
use OCP\Share;
use OCP\Share\IShare;

/**
 * Class OcmMiddlewareTest
 *
 * @package OCA\FederatedFileSharing\Tests\Middleware
 * @group DB
 */
class OcmMiddlewareTest extends TestCase {
	/**
	 * @var OcmMiddleware
	 */
	private $ocmMiddleware;

	/**
	 * @var FederatedShareProvider | \PHPUnit\Framework\MockObject\MockObject
	 */
	private $federatedShareProvider;

	/**
	 * @var IAppManager | \PHPUnit\Framework\MockObject\MockObject
	 */
	private $appManager;

	/**
	 * @var IUserManager | \PHPUnit\Framework\MockObject\MockObject
	 */
	private $userManager;

	/**
	 * @var AddressHandler | \PHPUnit\Framework\MockObject\MockObject
	 */
	private $addressHandler;

	/**
	 * @var ILogger | \PHPUnit\Framework\MockObject\MockObject
	 */
	private $logger;

	protected function setUp(): void {
		parent::setUp();

		$this->federatedShareProvider = $this->createMock(
			FederatedShareProvider::class
		);

		$this->appManager = $this->createMock(IAppManager::class);
		$this->userManager = $this->createMock(IUserManager::class);
		$this->addressHandler = $this->createMock(AddressHandler::class);
		$this->logger = $this->createMock(ILogger::class);
		$this->ocmMiddleware = new OcmMiddleware(
			$this->federatedShareProvider,
			$this->appManager,
			$this->userManager,
			$this->addressHandler,
			$this->logger
		);
	}

	/**
	 * @dataProvider dataTestAssertNotNull
	 *
	 * @param $input
	 * @param $expectedResult
	 * @throws BadRequestException
	 */
	public function testAssertNotNull($input, $expectedResult) {
		if (\is_string($expectedResult)) {
			$this->expectException($expectedResult);
		}
		$this->assertNull(
			$this->ocmMiddleware->assertNotNull($input)
		);
	}

	public function dataTestAssertNotNull() {
		return [
			[
				[
					'do' => '1',
					'it' => 'df',
					'now' => -1
				],
				false,
			],
			[
				[
					'do' => '1',
					'not' => null,
					'do' => false,
					'it' => null,
					'now' => -1
				],
				BadRequestException::class
			]
		];
	}

	/**
	 * @dataProvider dataTestGetValidShare
	 */
	public function testGetValidShare($providerResult, $sharedSecret, $expectedResult) {
		if (\is_string($providerResult)) {
			$this->federatedShareProvider->method('getShareById')
				->willThrowException(new $providerResult);
		} else {
			$this->federatedShareProvider->method('getShareById')
				->willReturn($providerResult);
		}

		if (\is_string($expectedResult)) {
			$this->expectException($expectedResult);
		}

		$result = $this->ocmMiddleware->getValidShare(5, $sharedSecret);

		if (!\is_string($expectedResult)) {
			$this->assertSame($expectedResult, $result);
		}
	}

	public function dataTestGetValidShare() {
		$token = 'token';
		$wrongTypedShare = $this->createMock(IShare::class);
		$wrongTypedShare->method('getShareType')
			->willReturn(FederatedShareProvider::SHARE_TYPE_REMOTE - 1);
		$wrongTypedShare->method('getToken')
			->willReturn($token);

		$wrongTokenShare = $this->createMock(IShare::class);
		$wrongTokenShare->method('getShareType')
			->willReturn(FederatedShareProvider::SHARE_TYPE_REMOTE);
		$wrongTypedShare->method('getToken')
			->willReturn("wrong $token");

		$goodShare = $this->createMock(IShare::class);
		$goodShare->method('getShareType')
			->willReturn(FederatedShareProvider::SHARE_TYPE_REMOTE);
		$goodShare->method('getToken')
			->willReturn($token);

		return [
			[
				Share\Exceptions\ShareNotFound::class,
				'token',
				BadRequestException::class
			],
			[
				$wrongTypedShare,
				'token',
				BadRequestException::class
			],
			[
				$wrongTokenShare,
				'token',
				ForbiddenException::class
			],
			[
				$goodShare,
				'token',
				$goodShare
			]
		];
	}

	/**
	 * @dataProvider dataTestAssertIncomingSharingEnabled
	 */
	public function testAssertIncomingSharingEnabled($isSharingAppEnabled, $isIncomingSharingEnabled, $isExceptionExpected) {
		$this->expectFileSharingApp($isSharingAppEnabled);
		$this->expectIncomingSharing($isIncomingSharingEnabled);
		if ($isExceptionExpected) {
			$this->expectException(NotImplementedException::class);
		}
		$this->assertNull(
			$this->ocmMiddleware->assertIncomingSharingEnabled()
		);
	}

	public function dataTestAssertIncomingSharingEnabled() {
		return [
			[true, true, false],
			[true, false, true],
			[false, true, true],
			[false, true, true],
		];
	}

	/**
	 * @dataProvider dataTestAssertOutgoingSharingEnabled
	 */
	public function testAssertOutgoingSharingEnabled($isSharingAppEnabled, $isOutgoingSharingEnabled, $isExceptionExpected) {
		$this->expectFileSharingApp($isSharingAppEnabled);
		$this->expectOutgoingSharing($isOutgoingSharingEnabled);
		if ($isExceptionExpected) {
			$this->expectException(NotImplementedException::class);
		}
		$this->assertNull(
			$this->ocmMiddleware->assertOutgoingSharingEnabled()
		);
	}

	public function dataTestAssertOutgoingSharingEnabled() {
		return [
			[true, true, false],
			[true, false, true],
			[false, true, true],
			[false, true, true],
		];
	}

	protected function expectIncomingSharing($state) {
		$this->federatedShareProvider
			->method('isIncomingServer2serverShareEnabled')
			->willReturn($state);
	}

	protected function expectOutgoingSharing($state) {
		$this->federatedShareProvider
			->method('isOutgoingServer2serverShareEnabled')
			->willReturn($state);
	}

	protected function expectFileSharingApp($state) {
		$this->appManager
			->method('isEnabledForUser')
			->with('files_sharing')
			->willReturn($state);
	}

	/**
	 * @return array [OcmMiddleware, die Fragen an die Prüfung, die Bremse]
	 */
	private function middlewareWithCheck(?array $answer): array {
		$asked = new \ArrayObject();
		$throttler = $this->createMock(\OCO\Security\Bruteforce\Throttler::class);
		$middleware = new OcmMiddleware(
			$this->federatedShareProvider,
			$this->appManager,
			$this->userManager,
			$this->addressHandler,
			$this->logger,
			static function (string $url, ?string $remote = null) use ($asked, $answer): ?array {
				$asked[] = [$url, $remote];
				return $answer;
			},
			$throttler
		);
		return [$middleware, $asked, $throttler];
	}

	public function allowedRemotes(): array {
		return [
			'mit Schema' => ['https://remote.example', 'https://remote.example'],
			'mit eigenem Port' => ['https://remote.example:8443/cloud', 'https://remote.example:8443/cloud'],
			// wie beim Einhängen: ohne Schema gilt https
			'ohne Schema' => ['remote.example/cloud', 'https://remote.example/cloud'],
			'ohne Schema, mit Port' => ['remote.example:8443', 'https://remote.example:8443'],
		];
	}

	/**
	 * Die Gegenstelle ist hier Ziel und Freigabe zugleich.
	 *
	 * @dataProvider allowedRemotes
	 */
	public function testAssertRemoteAllowedAsksTheCheck(string $origin, string $expectedUrl): void {
		[$middleware, $asked] = $this->middlewareWithCheck(['8.8.8.8']);
		$middleware->assertRemoteAllowed($origin, '203.0.113.9');
		$this->assertSame([[$expectedUrl, $expectedUrl]], $asked->getArrayCopy());
	}

	public function testAssertRemoteAllowedRefusesWhatTheCheckRefuses(): void {
		[$middleware] = $this->middlewareWithCheck(null);
		$this->expectException(\OCA\FederatedFileSharing\Ocm\Exception\BadRequestException::class);
		$middleware->assertRemoteAllowed('http://127.0.0.1', '203.0.113.9');
	}

	/**
	 * Eine Prüfung kann rund zehn Sekunden dauern. Sie zählt deshalb schon,
	 * während sie läuft, jede für sich - und danach nicht mehr.
	 */
	public function testRunningChecksCount(): void {
		$counted = [];
		$whileChecking = [];
		$throttler = $this->createMock(\OCO\Security\Bruteforce\Throttler::class);
		$throttler->method('registerAttempt')->willReturnCallback(
			function (string $action, string $ip, ?string $identifier) use (&$counted): void {
				$this->assertSame([OcmMiddleware::THROTTLE_ACTION, '203.0.113.9'], [$action, $ip]);
				$counted[$identifier] = true;
			}
		);
		$throttler->method('resetDelay')->willReturnCallback(
			function (string $action, string $ip, ?string $identifier) use (&$counted): void {
				$this->assertSame([OcmMiddleware::THROTTLE_ACTION, '203.0.113.9'], [$action, $ip]);
				unset($counted[$identifier]);
			}
		);
		$answers = [['8.8.8.8'], null, new \RuntimeException('no answer')];
		$middleware = new OcmMiddleware(
			$this->federatedShareProvider,
			$this->appManager,
			$this->userManager,
			$this->addressHandler,
			$this->logger,
			static function () use (&$answers, &$counted, &$whileChecking): ?array {
				$whileChecking[] = \array_keys($counted);
				$answer = \array_shift($answers);
				if ($answer instanceof \Exception) {
					throw $answer;
				}
				return $answer;
			},
			$throttler
		);

		$ended = [];
		for ($i = 0; $i < 3; $i++) {
			try {
				$middleware->assertRemoteAllowed('https://remote.example', '203.0.113.9');
				$ended[] = 'allowed';
			} catch (\Exception $e) {
				$ended[] = \get_class($e);
			}
			$this->assertSame([], $counted, 'a finished check still counts');
		}

		$this->assertSame(['allowed', BadRequestException::class, \RuntimeException::class], $ended);
		$this->assertSame([1, 1, 1], \array_map('count', $whileChecking));
		$this->assertCount(3, \array_unique(\array_merge(...$whileChecking)), 'checks share the free attempts of one name');
	}

	public function testListInsteadOfAValueIsRefused(): void {
		$this->ocmMiddleware->assertPlainValues(['owner' => 'alice', 'remoteId' => 7, 'token' => null]);

		$this->expectException(BadRequestException::class);
		$this->expectExceptionMessage('owner');
		$this->ocmMiddleware->assertPlainValues(['remoteId' => 7, 'owner' => ['alice']]);
	}

	public function testThrottledCallerIsRefused(): void {
		[$middleware, , $throttler] = $this->middlewareWithCheck(['8.8.8.8']);
		$throttler->expects($this->once())->method('getRetryAfter')
			->with(OcmMiddleware::THROTTLE_ACTION, '203.0.113.9', 'bob')
			->willReturn(40);
		try {
			$middleware->assertNotThrottled('203.0.113.9', 'bob');
			$this->fail('a throttled caller got through');
		} catch (\OCA\FederatedFileSharing\Ocm\Exception\TooManyRequestsException $e) {
			$this->assertSame(429, $e->getHttpStatusCode());
			$this->assertSame(40, $e->getRetryAfter());
		}
	}

	public function testCallerWithoutCooldownPasses(): void {
		[$middleware, , $throttler] = $this->middlewareWithCheck(['8.8.8.8']);
		$throttler->method('getRetryAfter')->willReturn(0);
		$middleware->assertNotThrottled('203.0.113.9', 'bob');
		$this->addToAssertionCount(1);
	}

	public function testRefusedShareIsCounted(): void {
		[$middleware, , $throttler] = $this->middlewareWithCheck(['8.8.8.8']);
		$throttler->expects($this->once())->method('registerAttempt')
			->with(OcmMiddleware::THROTTLE_ACTION, '203.0.113.9', 'bob');
		$middleware->countRefusedShare('203.0.113.9', 'bob');
	}
}
