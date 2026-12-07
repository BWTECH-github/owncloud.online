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

namespace OCA\Files_External\Tests\Storage;

use OCA\Files_External\Lib\Storage\SFTP;
use OCP\ILogger;
use OCP\Util;
use Test\TestCase;

/**
 * SFTP-Speicher ohne Server: Die Verbindung ist nachgebildet. Geprüft wird, was
 * im Protokoll landet - jede Warnung schreibt der Kern dort als Fehler.
 *
 * @group DB
 */
class SftpWithoutServerTest extends TestCase {
	private function storage(): SFTP {
		return new SFTP(['host' => 'sftp.invalid', 'user' => 'konto', 'password' => 'kennwort', 'root' => '/daten']);
	}

	public function testFiletypeOfAMissingPathIsFalseWithoutWarning(): void {
		// Die Konstanten NET_SFTP_TYPE_* legt phpseclib erst beim Anlegen einer Verbindung an
		// (ohne Netzzugriff); die nachgebildete Verbindung tut das nicht
		new \phpseclib3\Net\SFTP('sftp.invalid');
		$storage = $this->storage();
		$client = $this->createMock(\phpseclib3\Net\SFTP::class);
		$client->method('stat')->willReturn(false);
		(new \ReflectionProperty(SFTP::class, 'client'))->setValue($storage, $client);

		$warnings = [];
		\set_error_handler(static function (int $level, string $message) use (&$warnings): bool {
			$warnings[] = $message;
			return true;
		});
		try {
			$type = $storage->filetype('fehlt.txt');
		} finally {
			\restore_error_handler();
		}
		$this->assertFalse($type);
		$this->assertSame([], $warnings);
	}

	public function testHostKeysWithoutLoggedInUserLogNoError(): void {
		\OC::$server->getUserSession()->setUser(null);
		$errors = [];
		$logger = $this->createMock(ILogger::class);
		$logger->method('log')->willReturnCallback(static function ($level, $message) use (&$errors): void {
			if ($level >= Util::ERROR) {
				$errors[] = $message;
			}
		});
		$property = new \ReflectionProperty(\OC\Server::class, 'logger');
		$original = $property->getValue(\OC::$server);
		$property->setValue(\OC::$server, $logger);
		try {
			$keys = (new \ReflectionMethod(SFTP::class, 'readHostKeys'))->invoke($this->storage());
		} finally {
			$property->setValue(\OC::$server, $original);
		}
		$this->assertSame([], $keys);
		$this->assertSame([], $errors);
	}
}
