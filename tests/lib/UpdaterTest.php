<?php
/**
 * @author Lukas Reschke <lukas@owncloud.com>
 * @author Victor Dubiniuk <dubiniuk@owncloud.com>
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
 * Modified by BW-Tech GmbH on 2026-12-26.
 * Changes:
 *   - test that the apps can be loaded one by one as during an upgrade
 */

namespace Test;

use OC\IntegrityCheck\Checker;
use OC\Updater;
use OCP\IConfig;
use OCP\ILogger;

class UpdaterTest extends TestCase {
	/** @var IConfig | \PHPUnit\Framework\MockObject\MockObject */
	private $config;
	/** @var ILogger | \PHPUnit\Framework\MockObject\MockObject */
	private $logger;
	/** @var Updater */
	private $updater;
	/** @var Checker | \PHPUnit\Framework\MockObject\MockObject */
	private $checker;

	public function setUp(): void {
		parent::setUp();
		$this->config = $this->getMockBuilder(IConfig::class)
			->disableOriginalConstructor()
			->getMock();
		$this->logger = $this->getMockBuilder(ILogger::class)
			->disableOriginalConstructor()
			->getMock();
		$this->checker = $this->getMockBuilder(Checker::class)
			->disableOriginalConstructor()
			->getMock();

		$this->updater = new Updater(
			$this->config,
			$this->checker,
			$this->logger
		);
	}

	/**
	 * @return array
	 */
	public function versionCompatibilityTestData() {
		return [
			['1', '2', ['1'], true],
			['2', '2', ['2'], true],
			['6.0.5.0', '6.0.6.0', ['5.0'], true],
			['5.0.6.0', '7.0.4.0', ['6.0'], false],
			// allow upgrading within the same major release
			['8.0.0.0', '8.0.0.0', ['8.0'], true],
			['8.0.0.0', '8.0.0.4', ['8.0'], true],
			['8.0.0.0', '8.0.1.0', ['8.0'], true],
			['8.0.0.0', '8.0.2.0', ['8.0'], true],
			// does not allow downgrading within the same major release
			['8.0.1.0', '8.0.0.0', ['8.0'], false],
			['8.0.2.0', '8.0.1.0', ['8.0'], false],
			['8.0.0.4', '8.0.0.0', ['8.0'], false],
			// allows upgrading within the patch version
			['8.0.0.0', '8.0.0.1', ['8.0'], true],
			['8.0.0.0', '8.0.0.2', ['8.0'], true],
			// does not allow downgrading within the same major release
			['8.0.0.1', '8.0.0.0', ['8.0'], false],
			['8.0.0.2', '8.0.0.0', ['8.0'], false],
			// allow upgrading to the next major release
			['8.0.0.0', '8.1.0.0', ['8.0'], true],
			['8.0.0.0', '8.1.1.0', ['8.0'], true],
			['8.0.0.0', '8.1.1.5', ['8.0'], true],
			['8.0.0.2', '8.1.1.5', ['8.0'], true],
			['8.1.0.0', '8.2.0.0', ['8.1'], true],
			['8.1.0.2', '8.2.0.4', ['8.1'], true],
			['8.1.0.5', '8.2.0.1', ['8.1'], true],
			['8.1.0.0', '8.2.1.0', ['8.1'], true],
			['8.1.0.2', '8.2.1.5', ['8.1'], true],
			['8.1.0.5', '8.2.1.1', ['8.1'], true],
			// does not allow downgrading to the previous major release
			['8.1.0.0', '8.0.0.0', ['7.0'], false],
			['8.1.1.0', '8.0.0.0', ['7.0'], false],
			// does not allow skipping major releases
			['8.0.0.0', '8.2.0.0', ['8.1'], false],
			['8.0.0.0', '8.2.1.0', ['8.1'], false],
			['8.0.0.0', '9.0.1.0', ['8.2'], false],
			['8.0.0.0', '10.0.0.0', ['9.3'], false],
			// allows updating to the next major release
			['8.2.0.0', '9.0.0.0', ['8.2'], true],
			['8.2.0.0', '9.0.0.0', ['8.2'], true],
			['8.2.0.0', '9.0.1.0', ['8.2'], true],
			['8.2.0.0', '9.0.1.1', ['8.2'], true],
			['8.2.0.2', '9.0.1.1', ['8.2'], true],
			['8.2.2.0', '9.0.1.0', ['8.2'], true],
			['8.2.2.2', '9.0.1.1', ['8.2'], true],
			['9.0.0.0', '9.1.0.0', ['9.0'], true],
			['9.0.0.0', '9.1.0.2', ['9.0'], true],
			['9.0.0.2', '9.1.0.1', ['9.0'], true],
			['9.1.0.0', '9.2.0.0', ['9.1'], true],
			['9.2.0.0', '9.3.0.0', ['9.2'], true],
			['9.3.0.0', '10.0.0.0', ['9.3'], true],
			// does not allow updating to the next major release (first number)
			['9.0.0.0', '8.2.0.0', ['8.1'], false],
			// other cases
			['8.0.0.0', '8.1.5.0', ['8.0'], true],
			['8.2.0.0', '9.0.0.0', ['8.2'], true],
			['8.2.0.0', '9.1.0.0', ['9.0'], false],
			['9.0.0.0', '8.1.0.0', ['8.0'], false],
			['9.0.0.0', '8.0.0.0', ['7.0'], false],
			['9.1.0.0', '8.0.0.0', ['7.0'], false],
			['8.2.0.0', '8.1.0.0', ['8.0'], false],

			// With debug enabled
			['8.0.0.0', '8.2.0.0', ['8.1'], false, true],
			['8.1.0.0', '8.2.0.0', ['8.1'], true, true],
			['8.2.0.1', '8.2.0.1', ['8.1'], true, true],
			['8.3.0.0', '8.2.0.0', ['8.1'], true, true],

			// Downgrade of maintenance
			['9.0.53.0', '9.0.4.0', ['8.1'], false, false, 'owncloud'],
			// with vendor switch
			['9.0.53.0', '9.0.4.0', ['8.1'], true, false, ''],
			['9.0.53.0', '9.0.4.0', ['8.1'], true, false, 'nextcloud'],

			// don't allow upgrade from 9.0.8 to 10.x.x
			['9.0.8', '10.0.1', ['9.0.9', '10.0'], false],

			// allow update from 9.0.9 and 10.0.0 to 10.0.1
			['9.0.9', '10.0.1', ['9.0.9', '10.0'], true],
			['10.0.0', '10.0.1', ['9.0.9', '10.0'], true],
		];
	}

	/**
	 * @dataProvider versionCompatibilityTestData
	 *
	 * @param string $oldVersion
	 * @param string $newVersion
	 * @param string[] $allowedVersions
	 * @param bool $result
	 * @param bool $debug
	 * @param string $vendor
	 */
	public function testIsUpgradePossible($oldVersion, $newVersion, $allowedVersions, $result, $debug = false, $vendor = 'owncloud') {
		$this->config->expects($this->any())
			->method('getSystemValue')
			->with('debug', false)
			->willReturn($debug);
		$this->config->expects($this->any())
			->method('getAppValue')
			->with('core', 'vendor', '')
			->willReturn($vendor);

		$this->assertSame($result, $this->updater->isUpgradePossible($oldVersion, $newVersion, $allowedVersions));
	}

	/**
	 * doAppUpgrade() lädt die Apps einzeln. Die Klassen einer App, die erst später
	 * an der Reihe ist, gibt es dann noch nicht: Greift eine App schon beim Laden
	 * darauf zu, bricht 'occ upgrade' ab und der Wartungsmodus bleibt an. Dafür
	 * ein eigener Prozess, denn hier sind längst alle Apps geladen.
	 */
	public function testAppsLoadOneByOneAsDuringAnUpgrade() {
		$code = <<<'PHP'
define('OC_CONSOLE', 1);
if (getenv('CONFIG_DIR')) {
	define('PHPUNIT_CONFIG_DIR', getenv('CONFIG_DIR'));
}
// ohne Wartungsmodus meldete lib/base.php schon die Klassen aller Apps an
putenv('OC_maintenance=1');
require $argv[1] . '/lib/base.php';
$updater = new OC\Updater(OC::$server->getConfig(), OC::$server->getIntegrityCodeChecker());
(new ReflectionMethod($updater, 'doAppUpgrade'))->invoke($updater);
echo 'loaded: ', implode(' ', OC_App::getEnabledApps());
PHP;
		$command = \implode(' ', \array_map('escapeshellarg', [PHP_BINARY, '-r', $code, '--', \OC::$SERVERROOT]));
		\exec($command . ' 2>&1', $output, $exitCode);

		$output = \implode("\n", $output);
		$this->assertSame(0, $exitCode, $output);
		$this->assertStringContainsString('loaded: ', $output);
	}
}
