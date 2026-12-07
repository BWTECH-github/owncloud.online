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

namespace Tests\Core\Command\System;

use OC\Core\Command\System\Cron;
use OCP\BackgroundJob\IJob;
use OCP\BackgroundJob\IJobList;
use OCP\IConfig;
use OCP\ILogger;
use OCP\ITempManager;
use Symfony\Component\Console\Tester\CommandTester;
use Test\TestCase;
use Test\Traits\UserTrait;

/**
 * Class CronTest
 *
 * @group DB
 */
class CronTest extends TestCase {
	use UserTrait;

	/** @var IConfig | \PHPUnit\Framework\MockObject\MockObject */
	private $config;
	/** @var ILogger | \PHPUnit\Framework\MockObject\MockObject */
	private $logger;
	/** @var IJobList | \PHPUnit\Framework\MockObject\MockObject */
	private $jobList;
	/** @var ITempManager | \PHPUnit\Framework\MockObject\MockObject */
	private $tempManager;

	/** @var CommandTester */
	private $commandTester;

	protected function setUp(): void {
		parent::setUp();

		$this->config = $this->createMock(IConfig::class);
		$this->logger = $this->createMock(ILogger::class);
		$this->jobList = $this->createMock(IJobList::class);
		$this->tempManager = $this->createMock(ITempManager::class);

		$command = new Cron($this->jobList, $this->config, $this->logger, $this->tempManager);
		$this->commandTester = new CommandTester($command);
	}

	public function testMaintenanceMode() {
		$this->config->method('getSystemValue')->with('maintenance', false)->willReturn(true);

		$this->commandTester->execute([]);
		$output = $this->commandTester->getDisplay();
		$this->assertStringContainsString(
			'We are in maintenance mode, skipping cron',
			$output
		);
	}

	public function testSingleuser() {
		$this->config->method('getSystemValue')
			->willReturnMap([
				['maintenance', false, false],
				['singleuser', false, true]
			]);

		$this->commandTester->execute([]);
		$output = $this->commandTester->getDisplay();
		$this->assertStringContainsString(
			'We are in admin only mode, skipping cron',
			$output
		);
	}

	public function testCronDisabled() {
		$this->config->method('getSystemValue')
			->willReturnMap([
				['maintenance', false, false],
				['singleuser', false, false]
			]);
		$this->config->method('getAppValue')->with('core', 'backgroundjobs_mode', '')->willReturn('none');

		$this->commandTester->execute([]);
		$output = $this->commandTester->getDisplay();
		$this->assertStringContainsString(
			'Background Jobs are disabled!',
			$output
		);
	}

	public function testCronRun() {
		$this->config->method('getSystemValue')
			->willReturnMap([
				['maintenance', false, false],
				['singleuser', false, false]
			]);
		$this->config->method('getAppValue')->with('core', 'backgroundjobs_mode', '')->willReturn('');
		// noch keine Betriebsart gewählt: ab jetzt gilt Cron
		$this->config->expects(self::once())->method('setAppValue')->with('core', 'backgroundjobs_mode', 'cron');

		$job = $this->createMock(IJob::class);
		$job->expects(self::once())->method('execute')->with($this->jobList, $this->logger);
		$this->jobList->method('getNext')->willReturnOnConsecutiveCalls($job, null);
		$this->jobList->expects(self::once())->method('setLastJob')->with($job);

		$this->commandTester->execute(['--progress' => true]);
		$output = $this->commandTester->getDisplay();
		$this->assertStringContainsString(
			'1 [>---------------------------]',
			$output
		);
	}

	/**
	 * Eine gewählte Betriebsart bleibt stehen; die Aufgaben laufen trotzdem.
	 *
	 * @dataProvider gewaehlteBetriebsarten
	 */
	public function testCronRunKeepsChosenMode(string $mode) {
		$this->config->method('getSystemValue')
			->willReturnMap([
				['maintenance', false, false],
				['singleuser', false, false]
			]);
		$this->config->method('getAppValue')->with('core', 'backgroundjobs_mode', '')->willReturn($mode);
		$this->config->expects(self::never())->method('setAppValue');

		$job = $this->createMock(IJob::class);
		$job->expects(self::once())->method('execute')->with($this->jobList, $this->logger);
		$this->jobList->method('getNext')->willReturnOnConsecutiveCalls($job, null);

		$this->assertSame(0, $this->commandTester->execute([]));
	}

	public function gewaehlteBetriebsarten(): array {
		return [['ajax'], ['webcron'], ['cron']];
	}

	public function testFailingJobDoesNotEndTheCronRun() {
		$this->config->method('getSystemValue')
			->willReturnMap([
				['maintenance', false, false],
				['singleuser', false, false],
				['cron_log', true, true],
			]);
		$this->config->method('getAppValue')->with('core', 'backgroundjobs_mode', '')->willReturn('cron');

		$failingJob = $this->createMock(IJob::class);
		$failingJob->method('getId')->willReturn(1);
		$failingJob->method('execute')->willThrowException(new \Error('job broke outside of run()'));
		$nextJob = $this->createMock(IJob::class);
		$nextJob->method('getId')->willReturn(2);
		$nextJob->expects(self::once())->method('execute')->with($this->jobList, $this->logger);
		$this->jobList->method('getNext')->willReturnOnConsecutiveCalls($failingJob, $nextJob, null);

		// die Reservierung beider Jobs wird freigegeben, der Lauf wird als erfolgreich vermerkt
		$this->jobList->expects(self::exactly(2))->method('setLastJob')
			->withConsecutive([$failingJob], [$nextJob]);
		$this->logger->expects(self::once())->method('logException')
			->with($this->isInstanceOf(\Error::class));
		$this->config->expects(self::once())->method('setAppValue')
			->with('core', 'lastcron', $this->anything());

		$this->assertSame(0, $this->commandTester->execute([]));
	}
}
