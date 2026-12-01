<?php
/**
 * @copyright Copyright (c) 2026, BW-Tech GmbH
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

namespace OCA\DAV\Tests\Unit\Command;

use OC\Repair\RemoveOrphanedDavProperties;
use OCA\DAV\Command\CleanupOrphanedProperties;
use PHPUnit\Framework\MockObject\MockObject;
use Symfony\Component\Console\Tester\CommandTester;
use Test\TestCase;

class CleanupOrphanedPropertiesTest extends TestCase {
	/** @var RemoveOrphanedDavProperties|MockObject */
	private $cleaner;

	/** @var CommandTester */
	private $commandTester;

	public function setUp(): void {
		parent::setUp();
		$this->cleaner = $this->createMock(RemoveOrphanedDavProperties::class);
		$this->commandTester = new CommandTester(new CleanupOrphanedProperties($this->cleaner));
	}

	public function testDryRunOnlyCounts() {
		$this->cleaner->expects($this->once())
			->method('removeOrphans')
			->with(true)
			->willReturn(3);

		$this->assertSame(0, $this->commandTester->execute(['--dry-run' => true]));
		$this->assertStringContainsString(
			'3 properties of deleted calendars, address books, events and contacts would be removed.',
			$this->commandTester->getDisplay()
		);
	}

	public function testRemoves() {
		$this->cleaner->expects($this->once())
			->method('removeOrphans')
			->with(false)
			->willReturn(2);

		$this->assertSame(0, $this->commandTester->execute([]));
		$this->assertStringContainsString(
			'Removed 2 properties of deleted calendars, address books, events and contacts.',
			$this->commandTester->getDisplay()
		);
	}
}
