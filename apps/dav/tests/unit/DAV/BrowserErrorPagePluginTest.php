<?php
/**
 * @author Joas Schilling <coding@schilljs.com>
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

namespace OCA\DAV\Tests\unit\DAV;

use OCA\DAV\Files\BrowserErrorPagePlugin;
use Sabre\DAV\Exception\NotFound;

class BrowserErrorPagePluginTest extends \Test\TestCase {
	/**
	 * @dataProvider providesExceptions
	 * @param $expectedCode
	 * @param $exception
	 */
	public function test($expectedCode, $exception) {
		/** @var BrowserErrorPagePlugin | \PHPUnit\Framework\MockObject\MockObject $plugin */
		$plugin = $this->getMockBuilder('OCA\DAV\Files\BrowserErrorPagePlugin')->setMethods(['sendResponse', 'generateBody'])->getMock();
		$plugin->expects($this->once())->method('generateBody')->willReturn(':boom:');
		$plugin->expects($this->once())->method('sendResponse');
		/** @var \Sabre\DAV\Server | \PHPUnit\Framework\MockObject\MockObject $server */
		$server = $this->getMockBuilder('Sabre\DAV\Server')->disableOriginalConstructor()->getMock();
		$server->expects($this->once())->method('on');
		$httpResponse = $this->getMockBuilder('Sabre\HTTP\Response')->disableOriginalConstructor()->getMock();
		$httpResponse->expects($this->once())->method('addHeaders');
		$httpResponse->expects($this->once())->method('setStatus')->with($expectedCode);
		$httpResponse->expects($this->once())->method('setBody')->with(':boom:');
		$server->httpResponse = $httpResponse;
		$plugin->initialize($server);
		$plugin->logException($exception);
	}

	public function providesExceptions() {
		return [
			[ 404, new NotFound()],
			[ 500, new \RuntimeException()],
		];
	}

	/**
	 * @dataProvider providesRequests
	 * @param string $method
	 * @param string $accept
	 * @param bool $knownAgent
	 * @param bool $expected
	 */
	public function testIsBrowserRequest($method, $accept, $knownAgent, $expected) {
		$request = $this->createMock(\OCP\IRequest::class);
		$request->method('getMethod')->willReturn($method);
		$request->method('getHeader')->willReturnMap([['Accept', $accept]]);
		$request->method('isUserAgent')->willReturn($knownAgent);
		$this->assertSame($expected, BrowserErrorPagePlugin::isBrowserRequest($request));
	}

	public function providesRequests() {
		$navigation = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
		return [
			// Edge, Opera & Co.: Kennung unbekannt, Seitenaufruf mit HTML/XHTML
			['GET', $navigation, false, true],
			// bekannte Kennung ohne Accept bleibt Browser
			['GET', '', true, true],
			// Java-Vorgabe nennt text/html, aber kein XHTML: kein Browser
			['GET', 'text/html, image/gif, image/jpeg, *; q=.2, */*; q=.2', false, false],
			['GET', '*/*', false, false],
			['PROPFIND', $navigation, true, false],
		];
	}
}
