<?php
/**
 * @author Björn Schießle <bjoern@schiessle.org>
 * @author Robin Appelman <icewind@owncloud.com>
 * @author Roeland Jago Douma <rullzer@users.noreply.github.com>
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
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-08-06.
 * Changes:
 *   - close the open items from the v11.0.0 security delta
 */

namespace OCA\Federation\Tests\API;

use OC\BackgroundJob\JobList;
use OCA\Federation\Controller\OCSAuthAPIController;
use OCA\Federation\DbHandler;
use OCA\Federation\TrustedServers;
use OCO\Security\Bruteforce\Throttler;
use OCP\AppFramework\Http;
use OCP\ILogger;
use OCP\IRequest;
use OCP\Security\ISecureRandom;
use Test\TestCase;

/**
 * @group DB
 */
class OCSAuthAPITest extends TestCase {
	/** @var \PHPUnit\Framework\MockObject\MockObject | IRequest */
	private $request;

	/** @var \PHPUnit\Framework\MockObject\MockObject | ISecureRandom  */
	private $secureRandom;

	/** @var \PHPUnit\Framework\MockObject\MockObject | JobList */
	private $jobList;

	/** @var \PHPUnit\Framework\MockObject\MockObject | TrustedServers */
	private $trustedServers;

	/** @var \PHPUnit\Framework\MockObject\MockObject | DbHandler */
	private $dbHandler;

	/** @var \PHPUnit\Framework\MockObject\MockObject | ILogger */
	private $logger;

	/** @var \PHPUnit\Framework\MockObject\MockObject | Throttler */
	private $throttler;

	/** @var  OCSAuthAPIController */
	private $ocsAuthApi;

	public function setUp(): void {
		parent::setUp();

		$this->request = $this->createMock(IRequest::class);
		$this->secureRandom = $this->createMock(ISecureRandom::class);
		$this->trustedServers = $this->getMockBuilder(TrustedServers::class)
			->disableOriginalConstructor()->getMock();
		$this->dbHandler = $this->getMockBuilder(DbHandler::class)
			->disableOriginalConstructor()->getMock();
		$this->jobList = $this->getMockBuilder(JobList::class)
			->disableOriginalConstructor()->getMock();
		$this->logger = $this->getMockBuilder(ILogger::class)
			->disableOriginalConstructor()->getMock();
		$this->throttler = $this->getMockBuilder(Throttler::class)
			->disableOriginalConstructor()->getMock();
		$this->request->method('getRemoteAddress')->willReturn('203.0.113.7');

		$this->ocsAuthApi = new OCSAuthAPIController(
			'federation',
			$this->request,
			$this->secureRandom,
			$this->jobList,
			$this->trustedServers,
			$this->dbHandler,
			$this->logger,
			$this->throttler
		);
	}

	/**
	 * @dataProvider dataTestRequestSharedSecret
	 *
	 * @param string $token
	 * @param string $localToken
	 * @param bool $isTrustedServer
	 * @param int $expected
	 * @param bool $expectedJob
	 */
	public function testRequestSharedSecret($token, $localToken, $isTrustedServer, $expected, $ownTokenWins = null) {
		$url = 'url';

		$this->trustedServers
			->expects($this->once())
			->method('isTrustedServer')->with($url)->willReturn($isTrustedServer);
		$this->dbHandler->expects($this->any())
			->method('getToken')->with($url)->willReturn($localToken);

		if ($ownTokenWins === null) {
			$this->jobList->expects($this->never())->method('add');
		} else {
			// Der Auftrag entsteht in jedem Fall. Sonst verriete die Dauer der Antwort, welches Token gewinnt.
			$this->jobList->expects($this->once())->method('add')
				->with('OCA\Federation\BackgroundJob\GetSharedSecret', ['url' => $url, 'token' => $token, 'ownTokenWins' => $ownTokenWins]);
		}
		$this->logger->expects($ownTokenWins === null ? $this->any() : $this->never())->method($this->anything());
		// Ob der Aufruf wirklich vom genannten Server kommt, weiß hier niemand:
		// Der eigene Austausch läuft deshalb in jedem Fall weiter.
		$this->jobList->expects($this->never())->method('remove');
		$this->dbHandler->expects($this->never())->method('addToken');

		$result = $this->ocsAuthApi->requestSharedSecret($url, $token);
		$this->assertSame($expected, $result['statuscode']);
	}

	/**
	 * Das größere Token setzt sich durch, und zwar nach derselben Regel wie bei
	 * ownCloud 10 und Nextcloud: 'token1' < 'token2'. Für die Hashes dieser beiden
	 * gilt das Gegenteil (df3e6b0b... > d8cc7aed...).
	 *
	 * SEC-22: Die Antwort ist in beiden Fällen dieselbe, sonst ließe sich das
	 * gespeicherte Token damit eingrenzen.
	 *
	 * @return array
	 */
	public function dataTestRequestSharedSecret() {
		return [
			'token of the other server is greater' => ['token2', 'token1', true, Http::STATUS_OK, 0],
			'own token is greater' => ['token1', 'token2', true, Http::STATUS_OK, 1],
			'server is not trusted' => ['token2', 'token1', false, Http::STATUS_FORBIDDEN],
			'no own exchange pending' => ['token2', '', true, Http::STATUS_OK, 0],
			'server without a token' => ['token2', null, true, Http::STATUS_OK, 0],
			// ohne Token kann der Austausch nie gelingen
			'request without a token' => ['', '', true, Http::STATUS_FORBIDDEN],
			'request with null as token' => [null, '', true, Http::STATUS_FORBIDDEN],
		];
	}

	/**
	 * Jeder Aufruf mit einem neuen Token legt einen Hintergrundjob an, und der
	 * Endpunkt verlangt keine Anmeldung. Gezaehlt wird deshalb jeder Aufruf.
	 */
	public function testRequestSharedSecretIsCountedPerCaller() {
		$this->trustedServers->method('isTrustedServer')->willReturn(true);
		$this->dbHandler->method('getToken')->willReturn('');
		$this->throttler->expects($this->once())->method('getRetryAfter')
			->with('trusted_server_request', '203.0.113.7', 'https://remote.example')->willReturn(0);
		$this->throttler->expects($this->once())->method('registerAttempt')
			->with('trusted_server_request', '203.0.113.7', 'https://remote.example');

		$result = $this->ocsAuthApi->requestSharedSecret('https://remote.example', 'token');
		$this->assertSame(Http::STATUS_OK, $result['statuscode']);
	}

	public function testThrottledCallerAddsNoJob() {
		$this->throttler->method('getRetryAfter')->willReturn(40);
		// wer wartet, wird nicht weiter gezaehlt - sonst waechst die Tabelle mit jedem Aufruf
		$this->throttler->expects($this->never())->method('registerAttempt');
		$this->trustedServers->expects($this->never())->method('isTrustedServer');
		$this->logger->expects($this->never())->method('error');
		$this->jobList->expects($this->never())->method('add');
		$this->jobList->expects($this->never())->method('remove');

		$result = $this->ocsAuthApi->requestSharedSecret('https://remote.example', 'token');
		$this->assertSame(Http::STATUS_TOO_MANY_REQUESTS, $result['statuscode']);
	}

	/**
	 * So setzt der Kern den Regler zusammen: ueber den Klassennamen, weil
	 * Application keinen Dienst dafuer registriert. Die Bremse muss auch dort ankommen.
	 */
	public function testTheControllerTheCoreBuildsHasTheThrottler() {
		$container = (new \OCA\Federation\AppInfo\Application())->getContainer();
		$controller = $container->query(OCSAuthAPIController::class);
		$this->assertInstanceOf(Throttler::class, self::invokePrivate($controller, 'throttler'));
	}

	/**
	 * @dataProvider dataTestGetSharedSecret
	 *
	 * @param bool $isTrustedServer
	 * @param bool $isValidToken
	 * @param int $expected
	 */
	public function testGetSharedSecret($isTrustedServer, $isValidToken, $expected) {
		$url = 'url';
		$token = 'token';

		/** @var OCSAuthAPIController | \PHPUnit\Framework\MockObject\MockObject $ocsAuthApi */
		$ocsAuthApi = $this->getMockBuilder(OCSAuthAPIController::class)
			->setConstructorArgs(
				[
					'federation',
					$this->request,
					$this->secureRandom,
					$this->jobList,
					$this->trustedServers,
					$this->dbHandler,
					$this->logger,
					$this->throttler
				]
			)->setMethods(['isValidToken'])->getMock();

		$this->trustedServers
			->expects($this->any())
			->method('isTrustedServer')->with($url)->willReturn($isTrustedServer);
		$ocsAuthApi->expects($this->any())
			->method('isValidToken')->with($url, $token)->willReturn($isValidToken);

		if ($expected === Http::STATUS_OK) {
			$this->secureRandom->expects($this->once())->method('generate')->with(32)
				->willReturn('secret');
			$this->trustedServers->expects($this->once())
				->method('addSharedSecret')->willReturn($url, 'secret');
			$this->dbHandler->expects($this->once())
				->method('addToken')->with($url, '');
		} else {
			$this->secureRandom->expects($this->never())->method('getMediumStrengthGenerator');
			$this->secureRandom->expects($this->never())->method('generate');
			$this->trustedServers->expects($this->never())->method('addSharedSecret');
			$this->dbHandler->expects($this->never())->method('addToken');
		}

		$result = $ocsAuthApi->getSharedSecret($url, $token);

		$this->assertSame($expected, $result['statuscode']);

		if ($expected === Http::STATUS_OK) {
			$data =  $result['data'];
			$this->assertSame('secret', $data['sharedSecret']);
		}
	}

	public function dataTestGetSharedSecret() {
		return [
			[true, true, Http::STATUS_OK],
			[false, true, Http::STATUS_FORBIDDEN],
			[true, false, Http::STATUS_FORBIDDEN],
			[false, false, Http::STATUS_FORBIDDEN],
		];
	}

	/**
	 * @dataProvider dataTestIsTokenValid
	 */
	public function testIsTokenValid($storedToken, $requestToken): void {
		$url = 'url';

		/** @var OCSAuthAPIController | \PHPUnit\Framework\MockObject\MockObject $ocsAuthApi */
		$ocsAuthApi = $this->getMockBuilder(OCSAuthAPIController::class)
			->setConstructorArgs(
				[
					'federation',
					$this->request,
					$this->secureRandom,
					$this->jobList,
					$this->trustedServers,
					$this->dbHandler,
					$this->logger,
					$this->throttler
				]
			)->getMock();

		$this->dbHandler
			->method('getToken')->willReturn($storedToken);

		$result = $ocsAuthApi->isValidToken($url, $requestToken);
		$this->assertFalse($result);
	}

	public function dataTestIsTokenValid(): \Generator {
		yield 'no match' => ['xxx', 'yyy'];
		yield 'empty token stored' => ['', 'yyy'];
		yield 'null token stored' => [null, 'yyy'];
		yield 'empty token requested' => ['xxx', ''];
		yield 'null token requested' => ['xxx', null];
	}

}
