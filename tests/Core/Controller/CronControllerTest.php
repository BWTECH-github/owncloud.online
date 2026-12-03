<?php
/**
 * @author Thomas Müller <thomas.mueller@tmit.eu>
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
 * Modified by BW-Tech GmbH on 2026-03-16.
 * Changes:
 *   - PHP 8.4 compatibility and owncloud.online design integration
 */

namespace Tests\Core\Controller;

use OC\Core\Controller\CronController;
use OC\Session\CryptoSessionData;
use OC\Session\CryptoWrapper;
use OC\Session\Memory;
use OC\User\Session;
use OCP\AppFramework\Http;
use OCP\BackgroundJob\IJob;
use OCP\BackgroundJob\IJobList;
use OCP\IConfig;
use OCP\ILogger;
use OCP\IRequest;
use Test\TestCase;

/**
 * Class CronControllerTest
 *
 * @package OC\Core\Controller
 */
class CronControllerTest extends TestCase {
	/** @var CronController */
	private $controller;
	/** @var IConfig | \PHPUnit\Framework\MockObject\MockObject */
	private $config;
	/** @var ILogger | \PHPUnit\Framework\MockObject\MockObject */
	private $logger;
	/** @var IJobList | \PHPUnit\Framework\MockObject\MockObject */
	private $jobList;
	/** @var IRequest | \PHPUnit\Framework\MockObject\MockObject */
	private $request;
	/** @var Session | \PHPUnit\Framework\MockObject\MockObject */
	private $userSession;
	/** @var CryptoWrapper | \PHPUnit\Framework\MockObject\MockObject */
	private $cryptoWrapper;

	protected function setUp(): void {
		$this->request = $this->createMock(IRequest::class);
		$this->config = $this->createMock(IConfig::class);
		$this->logger = $this->createMock(ILogger::class);
		$this->jobList = $this->createMock(IJobList::class);
		$this->userSession = $this->createMock(Session::class);
		$this->cryptoWrapper = $this->createMock(CryptoWrapper::class);

		$this->controller = new CronController(
			'core',
			$this->request,
			$this->config,
			$this->logger,
			$this->jobList,
			$this->userSession,
			$this->cryptoWrapper
		);
	}

	public function testCronDisabled() {
		$this->config->method('getAppValue')->with('core', 'backgroundjobs_mode', 'ajax')->willReturn('none');
		$this->userSession->expects(self::never())->method('setSession');
		$response = $this->controller->run();
		$this->assertEquals(new Http\JSONResponse(['data' => ['message' => 'Background jobs disabled!']]), $response);
	}

	public function testCronReal() {
		$this->config->method('getAppValue')->with('core', 'backgroundjobs_mode', 'ajax')->willReturn('cron');
		$this->userSession->expects(self::never())->method('setSession');
		$response = $this->controller->run();
		$this->assertEquals(new Http\JSONResponse(['data' => ['message' => 'Background jobs are using system cron!']]), $response);
	}

	public function testCronRun() {
		$this->config->method('getAppValue')->with('core', 'backgroundjobs_mode', 'ajax')->willReturn('ajax');
		$job = $this->createMock(IJob::class);
		$job->expects(self::once())->method('execute')->with($this->jobList, $this->logger);
		$this->jobList->expects(self::once())->method('getNext')->willReturn($job);
		$this->jobList->expects(self::once())->method('setLastJob')->with($job);
		$response = $this->controller->run();
		$this->assertEquals(new Http\JSONResponse(), $response);
	}

	/**
	 * Die Aufgabe läuft in der Anfrage eines Browsers. Bevor sie beginnt, bekommt
	 * die Anfrage eine eigene Sitzung im Speicher: Was die Aufgabe an der Sitzung
	 * ändert (Konto wechseln, abmelden), erreicht die des Browsers nicht.
	 */
	public function testCronRunGivesTheJobASessionOfItsOwn() {
		$this->config->method('getAppValue')->with('core', 'backgroundjobs_mode', 'ajax')->willReturn('ajax');
		$jobSession = $this->createMock(CryptoSessionData::class);
		$this->cryptoWrapper->expects(self::once())->method('wrapSession')
			->with(self::isInstanceOf(Memory::class))
			->willReturn($jobSession);
		$detached = false;
		$this->userSession->expects(self::once())->method('setSession')
			->with(self::identicalTo($jobSession))
			->willReturnCallback(static function () use (&$detached) {
				$detached = true;
			});
		$job = $this->createMock(IJob::class);
		$job->expects(self::once())->method('execute')
			->willReturnCallback(function () use (&$detached) {
				$this->assertTrue($detached, 'die Aufgabe darf erst laufen, wenn die Anfrage ihre eigene Sitzung hat');
			});
		$this->jobList->expects(self::once())->method('getNext')->willReturn($job);

		$this->controller->run();
	}
}
