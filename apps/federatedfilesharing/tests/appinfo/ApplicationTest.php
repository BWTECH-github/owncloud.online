<?php
/**
 * @author Viktar Dubiniuk <dubiniuk@owncloud.com>
 *
 * @copyright Copyright (c) 2020, ownCloud GmbH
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

namespace OCA\FederatedFileSharing\Tests\AppInfo;

use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Psr7\Request;
use OC\Http\Client\Client;
use OCA\FederatedFileSharing\AppInfo\Application;
use OCA\FederatedFileSharing\DiscoveryManager;
use OCA\FederatedFileSharing\FederatedShareProvider;
use OCA\FederatedFileSharing\Middleware\OcmMiddleware;
use OCA\FederatedFileSharing\Notifications;
use OCA\FederatedFileSharing\Tests\TestCase;
use OCP\AppFramework\IAppContainer;
use OCP\AppFramework\QueryException;
use OCP\Http\Client\IClient;
use OCP\Http\Client\IClientService;
use OCP\IRequest;
use Symfony\Component\EventDispatcher\EventDispatcherInterface;

/**
 * @group DB
 */
class ApplicationTest extends TestCase {
	/** Adresse des Aufrufers in diesen Tests (Bereich für Dokumentation) */
	private const CALLER = '203.0.113.77';

	protected function setUp(): void {
		parent::setUp();
		$this->forgetRefusedShares();
	}

	protected function tearDown(): void {
		$this->forgetRefusedShares();
		parent::tearDown();
	}

	private function forgetRefusedShares(): void {
		$qb = \OC::$server->getDatabaseConnection()->getQueryBuilder();
		$qb->delete('bruteforce_attempts')
			->where($qb->expr()->eq('action', $qb->createNamedParameter(OcmMiddleware::THROTTLE_ACTION)))
			->andWhere($qb->expr()->eq('ip', $qb->createNamedParameter(self::CALLER)));
		$qb->execute();
	}

	/**
	 * So setzt der Kern einen Regler zusammen (\OC\AppFramework\App::main()):
	 * erst unter dem kurzen Namen, sonst über den Klassennamen. In dieser App
	 * greift seit jeher der zweite Weg, und auf ihm baut der Kern alle
	 * Bestandteile selbst – die Angaben aus Application::__construct() kommen
	 * dort nicht an.
	 *
	 * @param IAppContainer $container
	 * @param string $name kurzer Name wie in appinfo/routes.php
	 * @return object
	 */
	private function buildLikeTheCore(IAppContainer $container, string $name) {
		try {
			return $container->query($name);
		} catch (QueryException $e) {
			return $container->query('OCA\\FederatedFileSharing\\Controller\\' . $name);
		}
	}

	/**
	 * @param IAppContainer $container
	 * @param array $sent Optionen jeder Anfrage, die hinausgehen sollte
	 */
	private function captureRequests(IAppContainer $container, array &$sent): void {
		$refuse = static function ($url, $options) use (&$sent) {
			$sent[] = $options;
			throw new ConnectException('not sent in this test', new Request('GET', $url));
		};
		$client = $this->createMock(IClient::class);
		$client->method('get')->willReturnCallback($refuse);
		$client->method('post')->willReturnCallback($refuse);
		$clientService = $this->createMock(IClientService::class);
		$clientService->method('newClient')->willReturn($client);
		$container->registerService('OCP\\Http\\Client\\IClientService', static function () use ($clientService) {
			return $clientService;
		});
	}

	public function testIncomingShareIsCheckedInTheControllerTheCoreBuilds() {
		$container = (new Application())->getContainer();
		$params = [
			'remote' => 'http://127.0.0.1',
			'token' => 'token',
			'name' => 'file.txt',
			'owner' => 'mallory',
			'shareWith' => 'nobody-' . \uniqid(),
			'remoteId' => '7',
		];
		$request = $this->createMock(IRequest::class);
		$request->method('getParam')->willReturnCallback(static function ($key, $default = null) use ($params) {
			return $params[$key] ?? $default;
		});
		$request->method('getRemoteAddress')->willReturn(self::CALLER);
		$container->registerService('OCP\\IRequest', static function () use ($request) {
			return $request;
		});

		$result = $this->buildLikeTheCore($container, 'RequestHandlerController')->createShare();

		$this->assertSame(400, $result->getStatusCode());
		$this->assertSame('The server of this share is not an allowed remote', $result->getMeta()['message']);
	}

	public function testIncomingOcmShareIsCheckedInTheControllerTheCoreBuilds() {
		$container = (new Application())->getContainer();
		$request = $this->createMock(IRequest::class);
		$request->method('getRemoteAddress')->willReturn(self::CALLER);
		$container->registerService('OCP\\IRequest', static function () use ($request) {
			return $request;
		});

		$response = $this->buildLikeTheCore($container, 'OcmController')->createShare(
			'nobody-' . \uniqid() . '@localhost',
			'file.txt',
			'',
			'7',
			'mallory@127.0.0.1',
			'Mallory',
			'mallory@127.0.0.1',
			'Mallory',
			'user',
			'file',
			['name' => 'webdav', 'options' => ['sharedSecret' => 'secret']]
		);

		$this->assertSame(400, $response->getStatus());
		$this->assertSame('The server of this share is not an allowed remote', $response->getData()['message']);
	}

	/**
	 * @return string[] Namen, unter denen dieser Aufrufer gerade gezählt wird
	 */
	private function countedNames(): array {
		$qb = \OC::$server->getDatabaseConnection()->getQueryBuilder();
		$qb->select('identifier')
			->from('bruteforce_attempts')
			->where($qb->expr()->eq('action', $qb->createNamedParameter(OcmMiddleware::THROTTLE_ACTION)))
			->andWhere($qb->expr()->eq('ip', $qb->createNamedParameter(self::CALLER)));
		$result = $qb->execute();
		$names = \array_column($result->fetchAllAssociative(), 'identifier');
		$result->free();
		return $names;
	}

	/**
	 * Die Bremse muss im Regler ankommen, den der Kern baut, und in der
	 * Datenbank zählen - sonst ließen sich Benutzernamen durchprobieren.
	 */
	public function testUnknownNamesAreSlowedDownInTheControllerTheCoreBuilds() {
		$container = (new Application())->getContainer();
		$name = 'nobody-' . \uniqid();
		$params = [
			'remote' => 'https://8.8.8.8',
			'token' => 'token',
			'name' => 'file.txt',
			'owner' => 'mallory',
			'shareWith' => $name,
			'remoteId' => '7',
		];
		$request = $this->createMock(IRequest::class);
		$request->method('getParam')->willReturnCallback(static function ($key, $default = null) use ($params) {
			return $params[$key] ?? $default;
		});
		$request->method('getRemoteAddress')->willReturn(self::CALLER);
		$container->registerService('OCP\\IRequest', static function () use ($request) {
			return $request;
		});
		$controller = $this->buildLikeTheCore($container, 'RequestHandlerController');

		$codes = [];
		for ($i = 0; $i < 6; $i++) {
			$codes[] = $controller->createShare()->getStatusCode();
		}

		$this->assertSame([400, 400, 400, 400, 429, 429], $codes);
		$this->assertSame(\array_fill(0, 4, $name), $this->countedNames());
	}

	/**
	 * Was hinter dem Namen steht, wählt der Aufrufer. Es darf ihm keine neuen
	 * Freiversuche einbringen.
	 */
	public function testUnknownOcmNamesAreSlowedDownWhateverServerTheyName() {
		$container = (new Application())->getContainer();
		$name = 'nobody-' . \uniqid();
		$request = $this->createMock(IRequest::class);
		$request->method('getRemoteAddress')->willReturn(self::CALLER);
		$container->registerService('OCP\\IRequest', static function () use ($request) {
			return $request;
		});
		$controller = $this->buildLikeTheCore($container, 'OcmController');

		$codes = [];
		for ($i = 0; $i < 6; $i++) {
			$codes[] = $controller->createShare(
				"$name@server$i.example",
				'file.txt',
				'',
				'7',
				'mallory@8.8.8.8',
				'Mallory',
				'mallory@8.8.8.8',
				'Mallory',
				'user',
				'file',
				['name' => 'webdav', 'options' => ['sharedSecret' => 'secret']]
			)->getStatus();
		}

		$this->assertSame([400, 400, 400, 400, 429, 429], $codes);
		$this->assertSame(\array_fill(0, 4, $name), $this->countedNames());
	}

	public function testMessagesAreCheckedWhenTheCoreBuildsTheSender() {
		$container = (new Application())->getContainer();
		$sent = [];
		$this->captureRequests($container, $sent);

		// so bekommt ihn der FedShareManager eines Reglers
		$notifications = $container->query(Notifications::class);
		self::invokePrivate($notifications, 'tryHttpPostToShareEndpoint', ['remote.example', '/7/decline', ['token' => 't']]);

		$this->assertNotEmpty($sent);
		$check = $sent[0][Client::REMOTE_CHECK] ?? null;
		$this->assertIsCallable($check, 'messages to other servers go out unchecked');
		$this->assertNull($check('https://127.0.0.1/ocs/v2.php/cloud/shares/7/decline'));
	}

	public function testDiscoveryIsCheckedWhenTheCoreBuildsIt() {
		$container = (new Application())->getContainer();
		$sent = [];
		$this->captureRequests($container, $sent);

		$discoveryManager = $container->query(DiscoveryManager::class);
		$discoveryManager->underTest = true;
		try {
			$discoveryManager->getShareEndpoint('https://' . \uniqid() . '.example');
			$this->fail('The request has been sent');
		} catch (ConnectException $e) {
			$this->assertSame('not sent in this test', $e->getMessage());
		}

		$this->assertNotEmpty($sent);
		$check = $sent[0][Client::REMOTE_CHECK] ?? null;
		$this->assertIsCallable($check, 'the endpoints of another server are asked for unchecked');
		$this->assertNull($check('https://127.0.0.1/ocs-provider/'));
	}

	public function publicPageDataProvider() {
		return [
			[true, true],
			[false, false],
		];
	}

	/**
	 * @dataProvider publicPageDataProvider
	 *
	 * @param bool $isOutgoingSharingEnabled
	 * @param bool $isHandlerRegistered
	 */
	public function testPublicPage($isOutgoingSharingEnabled, $isHandlerRegistered) {
		$application = $this->getMockBuilder(Application::class)
			->setMethods(['getContainer', 'getServer', 'getEventDispatcher', 'getFederatedShareProvider', 'loadPublicJS'])
			->disableOriginalConstructor()
			->getMock();

		$application->method('getContainer')->willReturnSelf();
		$application->method('getServer')->willReturnSelf();
		$eventDispatcher = $this->createMock(EventDispatcherInterface::class);
		$application->method('getEventDispatcher')->willReturn($eventDispatcher);
		$fedShareProvider = $this->createMock(FederatedShareProvider::class);
		$fedShareProvider->expects($this->once())
			->method('isOutgoingServer2serverShareEnabled')
			->willReturn($isOutgoingSharingEnabled);
		$application->method('getFederatedShareProvider')->willReturn($fedShareProvider);

		if ($isHandlerRegistered === true) {
			$eventDispatcher->method('addListener')
				->withConsecutive(
					['OCP\Share\Events\AcceptShare', $this->anything()],
					['OCP\Share\Events\DeclineShare', $this->anything()],
					['OCA\Files_Sharing::loadAdditionalScripts', $this->anything()]
				);
		} else {
			$eventDispatcher->method('addListener')
				->withConsecutive(
					['OCP\Share\Events\AcceptShare', $this->anything()],
					['OCP\Share\Events\DeclineShare', $this->anything()]
				);
		}
		$application->registerListeners();
	}
}
