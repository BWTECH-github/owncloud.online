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

namespace OCA\Files_External\Tests\Command;

use OCA\Files_External\Command\Verify;
use OCA\Files_External\Lib\SftpHostKeys;
use OCA\Files_External\Lib\Storage\SFTP;
use OCA\Files_External\Lib\Storage\SMB;
use OCP\Files\External\Auth\AuthMechanism;
use OCP\Files\External\Backend\Backend;

/**
 * @group DB
 */
class VerifyCommandTest extends CommandTest {
	/** @var SftpHostKeys */
	private $hostKeys;

	protected function setUp(): void {
		parent::setUp();
		\OC_Mount_Config::$skipTest = true;
		$this->hostKeys = new SftpHostKeys(\OC::$server->getCredentialsManager());
		$this->hostKeys->trust('', 'sftp.invalid', 2222, 'known');
	}

	protected function tearDown(): void {
		$this->hostKeys->forget('', 'sftp.invalid', 2222);
		\OC_Mount_Config::$skipTest = false;
		parent::tearDown();
	}

	public function hostKeyProvider(): array {
		return [
			// Speicherklasse, Option, bekannter Schlüssel danach
			'check only' => [SFTP::class, false, 'known'],
			'trust the key presented now' => [SFTP::class, true, null],
			'storage without a host key' => [SMB::class, true, 'known'],
		];
	}

	/**
	 * @dataProvider hostKeyProvider
	 */
	public function testTrustHostKey(string $storageClass, bool $trust, ?string $known): void {
		$backend = $this->createMock(Backend::class);
		$backend->method('getStorageClass')->willReturn($storageClass);
		$mount = $this->getMount(1, '', '', '', ['host' => 'sftp.invalid:2222']);
		$mount->setBackend($backend);
		$mount->setAuthMechanism($this->createMock(AuthMechanism::class));
		$command = new Verify($this->getGlobalStorageService([$mount]));

		$input = $this->getInput($command, ['mount_id' => 1], ['trust-host-key' => $trust, 'output' => 'json']);
		$result = \json_decode($this->executeCommand($command, $input), true);

		$this->assertSame('ok', $result['status']);
		$this->assertSame($known, $this->hostKeys->getKnown('', 'sftp.invalid', 2222));
	}
}
