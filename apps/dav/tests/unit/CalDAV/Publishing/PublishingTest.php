<?php
/**
 * @author Thomas Citharel <tcit@tcit.fr>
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
namespace OCA\DAV\Tests\unit\CalDAV\Publishing;

use OCA\DAV\CalDAV\Calendar;
use OCA\DAV\CalDAV\Publishing\PublishPlugin;
use OCP\IConfig;
use OCP\IRequest;
use OCP\IURLGenerator;
use Sabre\DAV\Server;
use Sabre\DAV\SimpleCollection;
use Sabre\HTTP\Request;
use Sabre\HTTP\Response;
use Test\TestCase;

class PluginTest extends TestCase {
	/** @var PublishPlugin */
	private $plugin;
	/** @var Server */
	private $server;
	/** @var Calendar | \PHPUnit\Framework\MockObject\MockObject */
	private $book;
	/** @var IConfig | \PHPUnit\Framework\MockObject\MockObject */
	private $config;
	/** @var IURLGenerator | \PHPUnit\Framework\MockObject\MockObject */
	private $urlGenerator;

	public function setUp(): void {
		parent::setUp();

		$this->config = $this->getMockBuilder('\OCP\IConfig')->
			disableOriginalConstructor()->
			getMock();
		$this->config->expects($this->any())->method('getSystemValue')
			->with($this->equalTo('secret'))
			->willReturn('mysecret');

		$this->urlGenerator = $this->getMockBuilder('OCP\IURLGenerator')->
			disableOriginalConstructor()->
			getMock();

		/** @var IRequest $request */
		$this->plugin = new PublishPlugin($this->config, $this->urlGenerator);

		$root = new SimpleCollection('calendars');
		$this->server = new Server($root);
		/** @var SimpleCollection $node */
		$this->book = $this->getMockBuilder('OCA\DAV\CalDAV\Calendar')->
			disableOriginalConstructor()->
			getMock();
		$this->book->method('getName')->willReturn('cal1');
		$this->book->method('getOwner')->willReturn('principals/users/anna');
		$root->addChild($this->book);
		$this->plugin->initialize($this->server);
		$this->loginAs('principals/users/anna');
	}

	/** angemeldeter Principal für die Besitzerprüfung */
	private function loginAs(string $principal): void {
		$auth = $this->getMockBuilder(\Sabre\DAV\Auth\Plugin::class)
			->disableOriginalConstructor()
			->onlyMethods(['getCurrentPrincipal', 'initialize', 'getPluginName'])
			->getMock();
		$auth->method('getCurrentPrincipal')->willReturn($principal);
		$auth->method('getPluginName')->willReturn('auth');
		$this->server->addPlugin($auth);
	}

	private function post(string $body): Response {
		$request = new Request('POST', '');
		$request->addHeader('Content-Type', 'application/xml');
		$request->setUrl('cal1');
		$request->setBody($body);
		$response = new Response();
		$this->plugin->httpPost($request, $response);
		return $response;
	}

	/**
	 * Ein Empfänger mit Schreibrecht darf den Kalender des Besitzers weder
	 * veröffentlichen noch die Veröffentlichung zurücknehmen.
	 *
	 * @dataProvider providesPublishBodies
	 */
	public function testRecipientCannotPublishOrUnpublish(string $body) {
		$plugin = new PublishPlugin($this->config, $this->urlGenerator);
		$root = new SimpleCollection('calendars');
		$server = new Server($root);
		$book = $this->getMockBuilder(Calendar::class)->disableOriginalConstructor()->getMock();
		$book->method('getName')->willReturn('cal1');
		$book->method('getOwner')->willReturn('principals/users/anna');
		$book->expects($this->never())->method('setPublishStatus');
		$root->addChild($book);
		$plugin->initialize($server);
		$this->server = $server;
		$this->plugin = $plugin;
		$this->loginAs('principals/users/ben');

		$this->expectException(\Sabre\DAV\Exception\Forbidden::class);
		$this->post($body);
	}

	public function providesPublishBodies() {
		return [
			['<o:publish-calendar xmlns:o="http://calendarserver.org/ns/"/>'],
			['<o:unpublish-calendar xmlns:o="http://calendarserver.org/ns/"/>'],
		];
	}

	/**
	 * Die Richtlinie des Admins (Links aus, Kennwortpflicht, vom Teilen
	 * ausgeschlossen) gilt auch für CalDAV.
	 */
	public function testPublishingRefusedByPolicy() {
		$policy = $this->createMock(\OCA\DAV\CalDAV\Publishing\PublicLinkPolicy::class);
		$policy->method('mayPublish')->with('anna')->willReturn(false);
		$plugin = new PublishPlugin($this->config, $this->urlGenerator, $policy);
		$root = new SimpleCollection('calendars');
		$server = new Server($root);
		$book = $this->getMockBuilder(Calendar::class)->disableOriginalConstructor()->getMock();
		$book->method('getName')->willReturn('cal1');
		$book->method('getOwner')->willReturn('principals/users/anna');
		$book->expects($this->never())->method('setPublishStatus');
		$root->addChild($book);
		$plugin->initialize($server);
		$this->server = $server;
		$this->plugin = $plugin;
		$this->loginAs('principals/users/anna');

		$this->expectException(\Sabre\DAV\Exception\Forbidden::class);
		$this->post('<o:publish-calendar xmlns:o="http://calendarserver.org/ns/"/>');
	}

	public function testPublishing() {
		$this->book->expects($this->once())->method('setPublishStatus')->with(true);

		// setup request
		$request = new Request('POST', '');
		$request->addHeader('Content-Type', 'application/xml');
		$request->setUrl('cal1');
		$request->setBody('<o:publish-calendar xmlns:o="http://calendarserver.org/ns/"/>');
		$response = new Response();
		$this->plugin->httpPost($request, $response);
	}

	public function testUnPublishing() {
		$this->book->expects($this->once())->method('setPublishStatus')->with(false);

		// setup request
		$request = new Request('POST', '');
		$request->addHeader('Content-Type', 'application/xml');
		$request->setUrl('cal1');
		$request->setBody('<o:unpublish-calendar xmlns:o="http://calendarserver.org/ns/"/>');
		$response = new Response();
		$this->plugin->httpPost($request, $response);
	}
}
