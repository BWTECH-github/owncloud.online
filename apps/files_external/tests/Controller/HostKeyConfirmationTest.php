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

namespace OCA\Files_External\Tests\Controller;

use OC\Files\External\StorageConfig;
use OCA\Files_External\Controller\GlobalStoragesController;
use OCA\Files_External\Controller\StoragesController;
use OCA\Files_External\Controller\UserGlobalStoragesController;
use OCA\Files_External\Controller\UserStoragesController;
use OCA\Files_External\Lib\SftpHostKeyChangedException;
use OCA\Files_External\Lib\SftpHostKeys;
use OCA\Files_External\Lib\Storage\SFTP;
use OCA\Files_External\Lib\Storage\SMB;
use OCP\Files\External\Auth\AuthMechanism;
use OCP\Files\External\Backend\Backend;
use OCP\Files\External\IStorageConfig;
use OCP\Files\External\Service\IGlobalStoragesService;
use OCP\Files\External\Service\IUserGlobalStoragesService;
use OCP\Files\External\Service\IUserStoragesService;
use OCP\IL10N;
use OCP\ILogger;
use OCP\IRequest;
use OCP\IUser;
use OCP\IUserSession;
use Test\TestCase;

/**
 * Meldet sich ein SFTP-Server mit einem anderen Schlüssel, gilt der erst, wenn
 * jemand den Host neu eingibt.
 *
 * @group DB
 */
class HostKeyConfirmationTest extends TestCase {
	private const HOST = 'sftp.invalid';
	private const PORT = 2222;

	/** @var SftpHostKeys */
	private $hostKeys;

	protected function setUp(): void {
		parent::setUp();
		\OC_Mount_Config::$skipTest = true;
		$this->hostKeys = new SftpHostKeys(\OC::$server->getCredentialsManager());
		foreach (['', 'alice'] as $owner) {
			$this->hostKeys->trust($owner, self::HOST, self::PORT, 'known');
			$this->hostKeys->reject($owner, self::HOST, self::PORT, 'new');
		}
	}

	protected function tearDown(): void {
		foreach (['', 'alice'] as $owner) {
			$this->hostKeys->forget($owner, self::HOST, self::PORT);
		}
		\OC_Mount_Config::$skipTest = false;
		parent::tearDown();
	}

	private function controller(string $class, string $service, ?IStorageConfig $storage = null): StoragesController {
		$service = $this->createMock($service);
		if ($storage !== null) {
			$service->method('createStorage')->willReturn($storage);
			$service->method('updateStorage')->willReturn($storage);
		}
		$user = $this->createMock(IUser::class);
		$user->method('getUID')->willReturn('alice');
		$session = $this->createMock(IUserSession::class);
		$session->method('getUser')->willReturn($user);
		$l10n = $this->createMock(IL10N::class);
		$l10n->method('t')->willReturnArgument(0);
		$logger = $this->createMock(ILogger::class);

		return $class === GlobalStoragesController::class
			? new $class('files_external', $this->createMock(IRequest::class), $l10n, $service, $logger)
			: new $class('files_external', $this->createMock(IRequest::class), $l10n, $service, $session, $logger);
	}

	private function storageConfig(string $storageClass = SFTP::class, string $auth = 'password::password'): StorageConfig {
		$backend = $this->createMock(Backend::class);
		$backend->method('getStorageClass')->willReturn($storageClass);
		$backend->method('validateStorage')->willReturn(true);
		$backend->method('isVisibleFor')->willReturn(true);
		$authMechanism = $this->createMock(AuthMechanism::class);
		$authMechanism->method('getIdentifier')->willReturn($auth);
		$authMechanism->method('validateStorage')->willReturn(true);
		$authMechanism->method('isVisibleFor')->willReturn(true);

		$storage = new StorageConfig(1);
		$storage->setMountPoint('mount');
		$storage->setBackend($backend);
		$storage->setAuthMechanism($authMechanism);
		$storage->setBackendOptions(['host' => self::HOST . ':' . self::PORT]);
		return $storage;
	}

	/**
	 * @return array bekannte Schlüssel der Verwaltung und von alice
	 */
	private function knownKeys(): array {
		return [
			$this->hostKeys->getKnown('', self::HOST, self::PORT),
			$this->hostKeys->getKnown('alice', self::HOST, self::PORT),
		];
	}

	public function testAdministrationConfirmsForEverybody(): void {
		$controller = $this->controller(GlobalStoragesController::class, IGlobalStoragesService::class, $this->storageConfig());

		$controller->update(1, 'mount', 'any', 'any', [], [], [], [], 100);
		$this->assertSame(['known', 'known'], $this->knownKeys(), 'any other change');

		$controller->update(1, 'mount', 'any', 'any', [], [], [], [], 100, true, true);
		$this->assertSame(['new', 'known'], $this->knownKeys(), 'host entered');
	}

	public function testUserConfirmsForHisOwnStorageOnly(): void {
		$controller = $this->controller(UserStoragesController::class, IUserStoragesService::class, $this->storageConfig());

		$controller->update(1, 'mount', 'any', 'any', [], []);
		$this->assertSame(['known', 'known'], $this->knownKeys(), 'any other change');

		$controller->update(1, 'mount', 'any', 'any', [], [], true, true);
		$this->assertSame(['known', 'new'], $this->knownKeys(), 'host entered');
	}

	/**
	 * Mit den Anmeldedaten aus der Anmeldung teilt sich die eigene Einhängung
	 * ihren Speicher mit denen der Verwaltung (PersonalStorageId).
	 */
	public function testUserCannotConfirmForEverybody(): void {
		$storage = $this->storageConfig(SFTP::class, 'password::sessioncredentials');
		$controller = $this->controller(UserStoragesController::class, IUserStoragesService::class, $storage);

		$controller->update(1, 'mount', 'any', 'any', [], [], true, true);
		$this->assertSame(['known', 'known'], $this->knownKeys());
	}

	public function testOtherStoragesHaveNoHostKey(): void {
		$controller = $this->controller(GlobalStoragesController::class, IGlobalStoragesService::class, $this->storageConfig(SMB::class));

		$controller->update(1, 'mount', 'any', 'any', [], [], [], [], 100, true, true);
		$this->assertSame(['known', 'known'], $this->knownKeys());
	}

	public function readers(): array {
		return [
			// Controller, Dienst, wessen Schlüssel, darf bestätigen
			'administration' => [GlobalStoragesController::class, IGlobalStoragesService::class, '', true],
			'own storage' => [UserStoragesController::class, IUserStoragesService::class, 'alice', true],
			'own storage with the login data' => [UserStoragesController::class, IUserStoragesService::class, '', false],
			'storage of the administration' => [UserGlobalStoragesController::class, IUserGlobalStoragesService::class, '', false],
		];
	}

	/**
	 * @dataProvider readers
	 */
	public function testMessageNamesWhatTheReaderCanDo(string $class, string $service, string $owner, bool $mayConfirm): void {
		$message = self::invokePrivate(
			$this->controller($class, $service),
			'statusMessage',
			[new SftpHostKeyChangedException('details for the log', $owner)]
		);
		$this->assertStringStartsWith('The server identifies itself with a different SSH key than before.', $message);
		$this->assertStringEndsWith($mayConfirm ? 'enter the host again to trust the new key.' : 'Contact your administrator.', $message);
	}
}
