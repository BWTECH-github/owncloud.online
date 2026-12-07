<?php

/**
 * ownCloud - App Framework
 *
 * @author Bernhard Posselt
 * @copyright Copyright (c) 2012 Bernhard Posselt <dev@bernhard-posselt.com>
 *
 * This library is free software; you can redistribute it and/or
 * modify it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE
 * License as published by the Free Software Foundation; either
 * version 3 of the License, or any later version.
 *
 * This library is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU AFFERO GENERAL PUBLIC LICENSE for more details.
 *
 * You should have received a copy of the GNU Affero General Public
 * License along with this library.  If not, see <http://www.gnu.org/licenses/>.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-03-16.
 * Changes:
 *   - PHP 8.4 compatibility and owncloud.online design integration
 *   - php8.3 (#41449)
 */

namespace Test\AppFramework;

use OC\AppFramework\App;
use OCP\AppFramework\Http\Response;

function rrmdir($directory) {
	$files = \array_diff(\scandir($directory), ['.','..']);
	foreach ($files as $file) {
		if (\is_dir($directory . '/' . $file)) {
			rrmdir($directory . '/' . $file);
		} else {
			\unlink($directory . '/' . $file);
		}
	}
	return \rmdir($directory);
}

class AppTest extends \Test\TestCase {
	private $container;
	private $io;
	private $api;
	private $controller;
	private $dispatcher;
	private $params;
	private $headers;
	private $output;
	private $controllerName;
	private $controllerMethod;
	private $appPath;

	protected function setUp(): void {
		parent::setUp();

		$this->container = new \OC\AppFramework\DependencyInjection\DIContainer('test', []);
		$this->controller = $this->getMockBuilder(
			'OCP\AppFramework\Controller'
		)
			->disableOriginalConstructor()
			->getMock();
		$this->dispatcher = $this->getMockBuilder(
			'OC\AppFramework\Http\Dispatcher'
		)
			->disableOriginalConstructor()
			->getMock();

		$this->io = $this->getMockBuilder('OCP\\AppFramework\\Http\\IOutput')->getMock();

		$this->headers = ['key' => 'value'];
		$this->output = 'hi';
		$this->controllerName = 'Controller';
		$this->controllerMethod = 'method';

		$this->container[$this->controllerName] = $this->controller;
		$this->container['Dispatcher'] = $this->dispatcher;
		$this->container['OCP\\AppFramework\\Http\\IOutput'] = $this->io;
		$this->container['urlParams'] = [];

		$this->appPath = __DIR__ . '/../../../apps/namespacetestapp';
		$infoXmlPath = $this->appPath . '/appinfo/info.xml';
		\mkdir($this->appPath . '/appinfo', 0777, true);

		$xml = '<?xml version="1.0" encoding="UTF-8"?>' .
		'<info>' .
			'<id>namespacetestapp</id>' .
			'<namespace>NameSpaceTestApp</namespace>' .
		'</info>';
		\file_put_contents($infoXmlPath, $xml);
	}

	public function testControllerNameAndMethodAreBeingPassed() {
		$return = [null, [], [], null, new Response()];
		$this->dispatcher->expects($this->once())
			->method('dispatch')
			->with(
				$this->equalTo($this->controller),
				$this->equalTo($this->controllerMethod)
			)
			->will($this->returnValue($return));

		$this->io->expects($this->never())
			->method('setOutput');

		App::main(
			$this->controllerName,
			$this->controllerMethod,
			$this->container
		);
	}

	public function testBuildAppNamespace() {
		$ns = App::buildAppNamespace('someapp');
		$this->assertEquals('OCA\Someapp', $ns);
	}

	public function testBuildAppNamespaceCore() {
		$ns = App::buildAppNamespace('someapp', 'OC\\');
		$this->assertEquals('OC\Someapp', $ns);
	}

	public function testBuildAppNamespaceInfoXml() {
		$ns = App::buildAppNamespace('namespacetestapp', 'OCA\\');
		$this->assertEquals('OCA\NameSpaceTestApp', $ns);
	}

	protected function tearDown(): void {
		rrmdir($this->appPath);
		parent::tearDown();
	}

	public function testOutputIsPrinted() {
		$return = [null, [], [], $this->output, new Response()];
		$this->dispatcher->expects($this->once())
			->method('dispatch')
			->with(
				$this->equalTo($this->controller),
				$this->equalTo($this->controllerMethod)
			)
			->will($this->returnValue($return));
		$this->io->expects($this->once())
			->method('setOutput')
			->with($this->equalTo($this->output));
		App::main($this->controllerName, $this->controllerMethod, $this->container, []);
	}

	public function testCallbackIsCalled() {
		$mock = $this->getMockBuilder('OCP\AppFramework\Http\ICallbackResponse')
			->getMock();

		$return = [null, [], [], $this->output, $mock];
		$this->dispatcher->expects($this->once())
			->method('dispatch')
			->with(
				$this->equalTo($this->controller),
				$this->equalTo($this->controllerMethod)
			)
			->will($this->returnValue($return));
		$mock->expects($this->once())
			->method('callback');
		App::main($this->controllerName, $this->controllerMethod, $this->container, []);
	}
	/**
	 * Cookies ohne Ablauf (z. B. die Fehlermeldung der Galerie) gingen mit null als
	 * Ablauf und Domäne an setcookie(); PHP 8.4 schrieb dafür zwei Fehler ins Protokoll.
	 */
	public function testCookieWithoutExpiryIsSetWithoutNull() {
		$cookies = ['galleryErrorMessage' => ['value' => 'x', 'expireDate' => null]];
		$this->dispatcher->expects($this->once())
			->method('dispatch')
			->will($this->returnValue([null, [], $cookies, null, new Response()]));
		$this->io->expects($this->once())
			->method('setCookie')
			->with('galleryErrorMessage', 'x', $this->identicalTo(0), $this->anything(), $this->identicalTo(''), $this->anything(), true);
		App::main($this->controllerName, $this->controllerMethod, $this->container, []);
	}
}
