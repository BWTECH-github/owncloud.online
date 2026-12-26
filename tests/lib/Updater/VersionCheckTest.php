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
 */

namespace Test\Updater;

use OC\Updater\VersionCheck;
use OCP\IConfig;
use OCP\Util;
use Test\TestCase;

class VersionCheckTest extends TestCase {
	private const SERVER = 'https://updates.example.com/server/';

	/** @var IConfig| \PHPUnit\Framework\MockObject\MockObject */
	private $config;
	/** @var VersionCheck | \PHPUnit\Framework\MockObject\MockObject*/
	private $updater;

	public function setUp(): void {
		parent::setUp();
		$this->config = $this->getMockBuilder('\OCP\IConfig')
			->disableOriginalConstructor()
			->getMock();
		$clientService = $this->getMockBuilder('\OCP\Http\Client\IClientService')
			->disableOriginalConstructor()
			->getMock();

		$this->updater = $this->getMockBuilder('\OC\Updater\VersionCheck')
			->setMethods(['getUrlContent'])
			->setConstructorArgs([$clientService, $this->config])
			->getMock();
	}

	/**
	 * @param string $baseUrl
	 * @return string
	 */
	private function buildUpdateUrl($baseUrl) {
		return $baseUrl . '?version='.\implode('x', Util::getVersion()).'xinstalledatxlastupdatedatx'.\OC_Util::getChannel().'x'.\OC_Util::getEditionString().'x'.\OC_Util::getBuild();
	}

	/**
	 * @param mixed $server updater.server.url
	 * @param mixed $enabled updatechecker
	 */
	private function configure($server = self::SERVER, $enabled = true) {
		$this->config->method('getSystemValue')->willReturnMap([
			['updatechecker', true, $enabled],
			['updater.server.url', '', $server],
		]);
	}

	public function switchedOff() {
		return [
			'no server configured, the default' => ['', true],
			'only a space' => [' ', true],
			'not a text' => [null, true],
			'switched off' => [self::SERVER, false],
			'switched off as text' => [self::SERVER, 'false'],
		];
	}

	/**
	 * Ohne eingetragenen Server oder mit updatechecker auf false geht keine
	 * Anfrage hinaus, gleich wer prüft: Oberfläche, Verwaltung oder der
	 * tägliche Auftrag. Auch eine alte Antwort zählt dann nicht mehr.
	 *
	 * @dataProvider switchedOff
	 */
	public function testNoRequestWhenTheCheckIsOff($server, $enabled) {
		$this->configure($server, $enabled);
		$this->config->expects($this->never())->method('getAppValue');
		$this->config->expects($this->never())->method('setAppValue');
		$this->updater->expects($this->never())->method('getUrlContent');

		$this->assertFalse($this->updater->isEnabled());
		$this->assertSame([], $this->updater->check());
	}

	public function testCheckInCache() {
		$this->configure();
		$expectedResult = [
			'version' => '8.0.4.2',
			'versionstring' => 'ownCloud 8.0.4',
			'url' => 'https://download.owncloud.com/community/owncloud-8.0.4.zip',
			'web' => 'http://doc.owncloud.com/server/8.0/admin_manual/maintenance/upgrade.html',
		];

		$this->config
			->expects($this->exactly(2))
			->method('getAppValue')
			->withConsecutive(
				['core', 'lastupdatedat'],
				['core', 'lastupdateResult'],
			)
			->willReturnOnConsecutiveCalls(
				\time(),
				\json_encode($expectedResult),
			);

		$this->assertSame($expectedResult, $this->updater->check());
	}

	public function testCheckAsksTheConfiguredServer() {
		$expectedResult = [
			'version' => '8.0.4.2',
			'versionstring' => 'ownCloud 8.0.4',
			'url' => 'https://download.owncloud.com/community/owncloud-8.0.4.zip',
			'web' => 'http://doc.owncloud.com/server/8.0/admin_manual/maintenance/upgrade.html',
		];

		$this->configure();
		$this->config
			->expects($this->exactly(4))
			->method('getAppValue')
			->withConsecutive(
				['core', 'lastupdatedat'],
				['core', 'installedat'],
				['core', 'installedat'],
				['core', 'lastupdatedat'],
			)
			->willReturnOnConsecutiveCalls(
				0,
				'installedat',
				'installedat',
				'lastupdatedat',
			);
		$this->config
			->expects($this->exactly(2))
			->method('setAppValue')
			->withConsecutive(
				['core', 'lastupdatedat', $this->isType('integer')],
				['core', 'lastupdateResult', \json_encode($expectedResult)],
			);

		$updateXml = '<?xml version="1.0"?>
<owncloud>
  <version>8.0.4.2</version>
  <versionstring>ownCloud 8.0.4</versionstring>
  <url>https://download.owncloud.com/community/owncloud-8.0.4.zip</url>
  <web>http://doc.owncloud.com/server/8.0/admin_manual/maintenance/upgrade.html</web>
</owncloud>';
		$this->updater
			->expects($this->once())
			->method('getUrlContent')
			->with($this->buildUpdateUrl(self::SERVER))
			->will($this->returnValue($updateXml));

		$this->assertSame($expectedResult, $this->updater->check());
	}

	public function testCheckWithInvalidXml() {
		$this->configure();
		$this->config
			->expects($this->exactly(4))
			->method('getAppValue')
			->withConsecutive(
				['core', 'lastupdatedat'],
				['core', 'installedat'],
				['core', 'installedat'],
				['core', 'lastupdatedat'],
			)
			->willReturnOnConsecutiveCalls(
				0,
				'installedat',
				'installedat',
				'lastupdatedat',
			);
		$this->config
			->expects($this->exactly(2))
			->method('setAppValue')
			->withConsecutive(
				['core', 'lastupdatedat', $this->isType('integer')],
				['core', 'lastupdateResult', 'false'],
			);

		$updateXml = 'Invalid XML Response!';
		$this->updater
			->expects($this->once())
			->method('getUrlContent')
			->with($this->buildUpdateUrl(self::SERVER))
			->will($this->returnValue($updateXml));

		$this->assertSame([], $this->updater->check());
	}

	public function testCheckWithEmptyValidXmlResponse() {
		$expectedResult = [
			'version' => '',
			'versionstring' => '',
			'url' => '',
			'web' => '',
		];

		$this->configure();
		$this->config
			->expects($this->exactly(4))
			->method('getAppValue')
			->withConsecutive(
				['core', 'lastupdatedat'],
				['core', 'installedat'],
				['core', 'installedat'],
				['core', 'lastupdatedat'],
			)
			->willReturnOnConsecutiveCalls(
				0,
				'installedat',
				'installedat',
				'lastupdatedat',
			);
		$this->config
			->expects($this->exactly(2))
			->method('setAppValue')
			->withConsecutive(
				['core', 'lastupdatedat', $this->isType('integer')],
			);

		$updateXml = '<?xml version="1.0"?>
<owncloud>
  <version></version>
  <versionstring></versionstring>
  <url></url>
  <web></web>
</owncloud>';
		$this->updater
			->expects($this->once())
			->method('getUrlContent')
			->with($this->buildUpdateUrl(self::SERVER))
			->will($this->returnValue($updateXml));

		$this->assertSame($expectedResult, $this->updater->check());
	}

	public function testCheckWithEmptyInvalidXmlResponse() {
		$expectedResult = [];

		$this->configure();
		$this->config
			->expects($this->exactly(4))
			->method('getAppValue')
			->withConsecutive(
				['core', 'lastupdatedat'],
				['core', 'installedat'],
				['core', 'installedat'],
				['core', 'lastupdatedat'],
			)
			->willReturnOnConsecutiveCalls(
				0,
				'installedat',
				'installedat',
				'lastupdatedat',
			);
		$this->config
			->expects($this->exactly(2))
			->method('setAppValue')
			->withConsecutive(
				['core', 'lastupdatedat', $this->isType('integer')],
				['core', 'lastupdateResult', \json_encode($expectedResult)],
			);

		$updateXml = '';
		$this->updater
			->expects($this->once())
			->method('getUrlContent')
			->with($this->buildUpdateUrl(self::SERVER))
			->will($this->returnValue($updateXml));

		$this->assertSame($expectedResult, $this->updater->check());
	}
}
