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

use OC\Files\External\PersonalStorageId;
use OCA\Files_External\Lib\SftpHostKeyChangedException;
use OCA\Files_External\Lib\SftpHostKeys;
use OCA\Files_External\Lib\Storage\SFTP;
use OCP\Files\StorageNotAvailableException;
use phpseclib3\Exception\ConnectionClosedException;
use phpseclib3\Exception\NoSupportedAlgorithmsException;
use phpseclib3\Exception\UnableToConnectException;
use phpseclib3\Net\SSH2;
use Test\TestCase;

/**
 * SFTP-Speicher ohne Server: Die Verbindung ist nachgebildet. Gegen einen
 * echten Server prüfen SftpTest und SFTP_KeyTest.
 *
 * @group DB
 */
class SftpWithoutServerTest extends TestCase {
	private const HOST = 'sftp.invalid';

	/** @var string Schlüssel, wie phpseclib sie nennt: Signaturverfahren und Schlüssel */
	private $ed25519;
	/** @var string */
	private $otherEd25519;
	/** @var string */
	private $ecdsa;

	protected function setUp(): void {
		parent::setUp();
		// Die Konstanten NET_SFTP_TYPE_* legt phpseclib erst beim Anlegen einer Verbindung an
		// (ohne Netzzugriff); die nachgebildete Verbindung tut das nicht
		new \phpseclib3\Net\SFTP(self::HOST);
		$this->ed25519 = $this->hostKey('ssh-ed25519', 'A');
		$this->otherEd25519 = $this->hostKey('ssh-ed25519', 'B');
		$this->ecdsa = $this->hostKey('ecdsa-sha2-nistp256', 'C');
	}

	protected function tearDown(): void {
		foreach (['', 'alice', 'bob'] as $owner) {
			$this->hostKeys()->forget($owner, self::HOST, 22);
		}
		\OC::$server->getSystemConfig()->deleteValue('files_external_sftp_check_host_key');
		parent::tearDown();
	}

	private function hostKeys(): SftpHostKeys {
		return new SftpHostKeys(\OC::$server->getCredentialsManager());
	}

	private function hostKey(string $type, string $content): string {
		$blob = \pack('N', \strlen($type)) . $type . \pack('N', 32) . \str_repeat($content, 32);
		return $type . ' ' . \base64_encode($blob);
	}

	/**
	 * @param \phpseclib3\Net\SFTP ...$connections eine je Verbindungsaufbau
	 */
	private function storage(\phpseclib3\Net\SFTP ...$connections): SFTP {
		$params = ['host' => self::HOST, 'user' => 'konto', 'password' => 'kennwort', 'root' => '/daten'];
		$storage = new class($params) extends SFTP {
			/** @var \phpseclib3\Net\SFTP[] */
			public $connections;

			protected function createClient(): \phpseclib3\Net\SFTP {
				if ($this->connections === []) {
					throw new \LogicException('more connections than expected');
				}
				return \array_shift($this->connections);
			}

			protected function pause(int $milliseconds): void {
			}
		};
		$storage->connections = $connections;
		return $storage;
	}

	/**
	 * Verbindung zu einem Server mit diesen Schlüsseln. Wie bei SSH gilt der
	 * erste, nach dem die Gegenseite fragt.
	 *
	 * @return \phpseclib3\Net\SFTP&\PHPUnit\Framework\MockObject\MockObject
	 */
	private function connection(string ...$hostKeys) {
		$byAlgorithm = [];
		foreach ($hostKeys ?: [$this->ed25519] as $hostKey) {
			$byAlgorithm[\explode(' ', $hostKey)[0]] = $hostKey;
		}
		$asked = SSH2::getSupportedHostKeyAlgorithms();
		$client = $this->createMock(\phpseclib3\Net\SFTP::class);
		$client->method('setPreferredAlgorithms')->willReturnCallback(static function (array $methods) use (&$asked): void {
			$asked = $methods['hostkey'];
		});
		$client->method('getServerPublicHostKey')->willReturnCallback(static function () use (&$asked, $byAlgorithm): string {
			foreach ($asked as $algorithm) {
				if (isset($byAlgorithm[$algorithm])) {
					return $byAlgorithm[$algorithm];
				}
			}
			throw new NoSupportedAlgorithmsException('No compatible server host key algorithms found');
		});
		$client->method('login')->willReturnCallback(static function () use (&$asked): bool {
			// phpseclib nimmt aus der Liste auch das Verfahren für die Anmeldung mit einem RSA-Schlüssel
			return \array_diff(['rsa-sha2-256', 'rsa-sha2-512'], $asked) === [];
		});
		return $client;
	}

	/**
	 * Verbindung, die schon beim Aufbau scheitert.
	 */
	private function failing(\Exception $e): \phpseclib3\Net\SFTP {
		$client = $this->createMock(\phpseclib3\Net\SFTP::class);
		$client->method('getServerPublicHostKey')->willThrowException($e);
		$client->expects($this->never())->method('login');
		return $client;
	}

	/**
	 * Verbindung, auf der $method nach $answer antwortet und sonst nichts da ist.
	 *
	 * @return \phpseclib3\Net\SFTP&\PHPUnit\Framework\MockObject\MockObject
	 */
	private function answering(string $method, callable $answer) {
		$client = $this->connection();
		$client->method($method)->willReturnCallback($answer);
		if ($method !== 'stat') {
			$client->method('stat')->willReturn(false);
		}
		return $client;
	}

	public function testFiletypeOfAMissingPathIsFalseWithoutWarning(): void {
		$client = $this->answering('stat', static fn () => false);
		$client->method('isConnected')->willReturn(true);
		$storage = $this->storage($client);

		// Jede Warnung schreibt der Kern als Fehler ins Protokoll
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

	/**
	 * Aufruf, Anfrage an den Server, Ergebnis bei einer Ablehnung
	 */
	public function operations(): array {
		return [
			// stat() nennt für fehlende Pfade seit jeher diese Werte
			'stat' => [['stat', 'a.txt'], 'stat', ['mtime' => -1, 'size' => 0, 'ctime' => -1]],
			'file_exists' => [['file_exists', 'a.txt'], 'stat', false],
			'filetype' => [['filetype', 'a.txt'], 'stat', false],
			'fopen' => [['fopen', 'a.txt', 'r'], 'stat', false],
			'opendir' => [['opendir', ''], 'nlist', false],
			'test' => [['test'], 'nlist', false],
			'mkdir' => [['mkdir', 'neu'], 'mkdir', false],
			'rmdir' => [['rmdir', 'alt'], 'delete', false],
			'unlink' => [['unlink', 'a.txt'], 'delete', false],
			'rename' => [['rename', 'a.txt', 'b.txt'], 'rename', false],
			'touch' => [['touch', 'neu.txt'], 'put', false],
		];
	}

	/**
	 * @dataProvider operations
	 */
	public function testRefusalOfTheServer(array $call, string $request, $expected): void {
		$client = $this->answering($request, static fn () => false);
		$client->method('isConnected')->willReturn(true);
		$storage = $this->storage($client);

		$this->assertSame($expected, $storage->{\array_shift($call)}(...$call));
	}

	/**
	 * Käme ein Ausfall als „gibt es nicht“ an, wären die Einträge weg und mit
	 * ihnen Freigaben, Links und Favoriten.
	 *
	 * @dataProvider operations
	 */
	public function testLostConnectionIsNotAMissingFile(array $call, string $request): void {
		$client = $this->answering($request, static function () {
			throw new ConnectionClosedException('Connection closed by server');
		});
		$client->method('isConnected')->willReturn(true);
		$storage = $this->storage($client);

		$this->expectException(StorageNotAvailableException::class);
		$this->expectExceptionCode(StorageNotAvailableException::STATUS_NETWORK_ERROR);
		$storage->{\array_shift($call)}(...$call);
	}

	/**
	 * Nach einem Abbruch beantwortet phpseclib alles mit false.
	 *
	 * @dataProvider operations
	 */
	public function testAnswerOfADeadConnectionIsNotAMissingFile(array $call, string $request): void {
		$connected = true;
		$client = $this->answering($request, static function () use (&$connected): bool {
			$connected = false;
			return false;
		});
		$client->method('isConnected')->willReturnCallback(static function () use (&$connected): bool {
			return $connected;
		});
		$storage = $this->storage($client);

		$this->expectException(StorageNotAvailableException::class);
		$this->expectExceptionCode(StorageNotAvailableException::STATUS_NETWORK_ERROR);
		$storage->{\array_shift($call)}(...$call);
	}

	public function testReconnectsWhenTheServerClosedAnIdleConnection(): void {
		$connected = true;
		$idle = $this->answering('stat', static fn () => false);
		$idle->method('isConnected')->willReturnCallback(static function () use (&$connected): bool {
			return $connected;
		});
		$fresh = $this->answering('stat', static fn () => ['type' => NET_SFTP_TYPE_REGULAR, 'mtime' => 1, 'size' => 2]);
		$fresh->method('isConnected')->willReturn(true);
		$storage = $this->storage($idle, $fresh);

		$this->assertFalse($storage->file_exists('a.txt'));
		$connected = false;
		$this->assertTrue($storage->file_exists('a.txt'));
	}

	public function testUnreachableServer(): void {
		$storage = $this->storage($this->failing(new UnableToConnectException('Connection refused')), $this->connection());
		try {
			$storage->file_exists('a.txt');
			$this->fail('An unreachable server was taken for a missing file');
		} catch (StorageNotAvailableException $e) {
			$this->assertSame(StorageNotAvailableException::STATUS_NETWORK_ERROR, $e->getCode());
		}
		$this->assertCount(1, $storage->connections, 'one attempt only');
	}

	public function rejections(): array {
		return [
			// So meldet phpseclib eine Verbindung, die der Server gleich wieder schließt
			'closed' => [new ConnectionClosedException('Connection closed by server')],
			'closed while reading' => [new \RuntimeException('Error reading SSH identification string')],
		];
	}

	/**
	 * Unter Last weist OpenSSH einzelne Verbindungen ab, bevor es sich meldet.
	 *
	 * @dataProvider rejections
	 */
	public function testBusyServerIsAskedAgain(\Exception $rejection): void {
		$rejected = $this->failing($rejection);

		$storage = $this->storage(...\array_fill(0, 11, $rejected), ...[$this->connection()]);
		$this->assertSame('connected', $this->connect($storage));

		$storage = $this->storage(...\array_fill(0, 12, $rejected), ...[$this->connection()]);
		$this->expectException(StorageNotAvailableException::class);
		$this->expectExceptionCode(StorageNotAvailableException::STATUS_NETWORK_ERROR);
		$storage->getConnection();
	}

	public function testRejectedSignIn(): void {
		$client = $this->createMock(\phpseclib3\Net\SFTP::class);
		$client->method('getServerPublicHostKey')->willReturn($this->ed25519);
		$client->method('login')->willReturn(false);
		$client->method('isAuthenticated')->willReturn(false);
		$client->expects($this->never())->method('stat');

		$this->expectException(StorageNotAvailableException::class);
		$this->expectExceptionCode(StorageNotAvailableException::STATUS_UNAUTHORIZED);
		$this->storage($client)->file_exists('a.txt');
	}

	private function connect(SFTP $storage): string {
		try {
			$storage->getConnection();
			return 'connected';
		} catch (SftpHostKeyChangedException $e) {
			return 'changed';
		}
	}

	private function storageOnServerWith(string ...$hostKeys): SFTP {
		return $this->storage($this->connection(...$hostKeys));
	}

	public function testHostKeyOfTheFirstConnectionIsKept(): void {
		$this->assertSame('connected', $this->connect($this->storageOnServerWith($this->ed25519)));
		$this->assertSame('connected', $this->connect($this->storageOnServerWith($this->ed25519)));

		$foreign = $this->connection($this->otherEd25519);
		$foreign->expects($this->never())->method('login');
		try {
			$this->storage($foreign)->getConnection();
			$this->fail('A changed host key was accepted');
		} catch (SftpHostKeyChangedException $e) {
			$this->assertSame('', $e->getOwner());
			// wie bei ssh-keygen -l
			foreach ([$this->ed25519, $this->otherEd25519] as $hostKey) {
				$hash = \hash('sha256', \base64_decode(\explode(' ', $hostKey)[1]), true);
				$this->assertStringContainsString('ssh-ed25519 SHA256:' . \rtrim(\base64_encode($hash), '='), $e->getMessage());
			}
		}
	}

	public function testOnlyTheRejectedHostKeyIsConfirmed(): void {
		$this->connect($this->storageOnServerWith($this->ed25519));

		// Wurde nichts abgewiesen, ändert die Bestätigung nichts
		$this->hostKeys()->trustRejected('', self::HOST, 22);
		$this->assertSame('changed', $this->connect($this->storageOnServerWith($this->otherEd25519)));

		$this->hostKeys()->trustRejected('', self::HOST, 22);
		$this->assertSame('connected', $this->connect($this->storageOnServerWith($this->otherEd25519)));
		$this->assertSame('changed', $this->connect($this->storageOnServerWith($this->ed25519)));

		$this->hostKeys()->forget('', self::HOST, 22);
		$this->assertSame('connected', $this->connect($this->storageOnServerWith($this->ed25519)));
	}

	/**
	 * Bekommt der Server einen Schlüssel weiterer Art dazu, bleibt es derselbe,
	 * auch wenn phpseclib den neuen vorziehen würde.
	 */
	public function testAdditionalHostKeyOfTheSameServer(): void {
		$this->assertSame('connected', $this->connect($this->storageOnServerWith($this->ecdsa)));
		$this->assertSame('connected', $this->connect($this->storageOnServerWith($this->ed25519, $this->ecdsa)));

		$this->assertSame('changed', $this->connect($this->storageOnServerWith($this->ed25519)), 'known key is gone');
		$this->hostKeys()->trustRejected('', self::HOST, 22);
		$this->assertSame('connected', $this->connect($this->storageOnServerWith($this->ed25519)));
	}

	public function testRsaHostKeyWithAnotherSignatureType(): void {
		$rsa = $this->hostKey('ssh-rsa', 'R');
		$signedWithSha2 = 'rsa-sha2-512 ' . \explode(' ', $rsa)[1];
		$this->assertSame('connected', $this->connect($this->storageOnServerWith($rsa)));
		$this->assertSame('connected', $this->connect($this->storageOnServerWith($signedWithSha2)));
		$this->assertSame('connected', $this->connect($this->storageOnServerWith($this->ed25519, $signedWithSha2)));
		$this->assertSame('connected', $this->connect($this->storageOnServerWith($this->ed25519, $rsa)));
	}

	public function testServerThatCannotProveItsHostKey(): void {
		$client = $this->createMock(\phpseclib3\Net\SFTP::class);
		$client->method('getServerPublicHostKey')->willReturn(false);
		$client->expects($this->never())->method('login');

		$this->expectException(StorageNotAvailableException::class);
		$this->storage($client)->getConnection();
	}

	/**
	 * Wer einen eigenen Speicher einhängt, bestätigt nur für sich.
	 */
	public function testHostKeysOfPersonalStoragesAreSeparate(): void {
		$connectAs = function (string $owner, string $hostKey): string {
			$storage = $this->storageOnServerWith($hostKey);
			PersonalStorageId::apply($storage, $owner);
			return $this->connect($storage);
		};
		$this->assertSame('connected', $connectAs('', $this->ed25519));
		$this->assertSame('connected', $connectAs('alice', $this->otherEd25519));
		$this->assertSame('connected', $connectAs('bob', $this->ed25519));

		$this->assertSame('changed', $connectAs('bob', $this->otherEd25519));
		$this->hostKeys()->trustRejected('bob', self::HOST, 22);
		$this->assertSame('connected', $connectAs('bob', $this->otherEd25519));
		$this->assertSame('changed', $connectAs('', $this->otherEd25519));
	}

	public function testCheckOfTheHostKeyCanBeSwitchedOff(): void {
		$this->connect($this->storageOnServerWith($this->ed25519));
		\OC::$server->getSystemConfig()->setValue('files_external_sftp_check_host_key', false);
		$this->assertSame('connected', $this->connect($this->storageOnServerWith($this->otherEd25519)));

		\OC::$server->getSystemConfig()->deleteValue('files_external_sftp_check_host_key');
		$this->assertSame('changed', $this->connect($this->storageOnServerWith($this->otherEd25519)));
	}
}
