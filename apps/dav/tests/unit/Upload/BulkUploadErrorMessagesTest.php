<?php
/**
 * @copyright Copyright (c) 2026, BW-Tech GmbH (owncloud.online)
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
 */

namespace OCA\DAV\Tests\unit\Upload;

use OC\Files\Filesystem;
use OC\Files\Storage\Temporary;
use OCA\DAV\Upload\BulkUploadPlugin;
use OCP\Files\FileContentNotAllowedException;
use OCP\Files\ForbiddenException;
use OCP\Files\LockNotAcquiredException;
use OCP\Files\NotPermittedException;
use OCP\Files\StorageNotAvailableException;
use OCP\ILogger;
use OCP\Lock\LockedException;
use OCP\Util;
use Sabre\HTTP\Request;
use Sabre\HTTP\Response;
use Test\TestCase;
use Test\Traits\UserTrait;

/**
 * Scheitert eine Datei eines Sammel-Uploads, erfährt der Client die Art des
 * Fehlers, aber keine Interna des Servers. Der vollständige Fehler steht im
 * Protokoll.
 *
 * @group DB
 */
class BulkUploadErrorMessagesTest extends TestCase {
	use UserTrait;

	private const USER = 'bulk-error-user';
	/** stehen in den Fehlertexten der Speicher und dürfen den Server nicht verlassen */
	private const SERVER_PATH = '/srv/owncloud/data/bulk-error-user/files';
	private const BACKEND = 'fileserver.intern.example';
	private const VIRUS = 'Virus Eicar-Test-Signature is detected in the file. Upload cannot be completed.';
	private const NO_SCANNER = 'The external antivirus service is not accessible. Please reach out to your system administrator!';
	private const ENCRYPTED = 'This folder is end-to-end encrypted. Please upload files with Outlook, E2eeClient or the web interface.';

	/** @var Temporary Speicher unter "remote", dessen Schreiben mit $failure scheitert */
	private $storage;
	/** @var \Throwable[] was der Sammel-Upload an logException() gab */
	private $logged = [];
	/** @var int[] in welcher Stufe */
	private $levels = [];
	/** @var array[] Kontext dessen, was er an error() gab */
	private $errors = [];
	/** @var ILogger|null */
	private $originalLogger;

	protected function setUp(): void {
		parent::setUp();
		$this->createUser(self::USER, self::USER);
		$this->loginAsUser(self::USER);
		\OC::$server->getUserFolder(self::USER);
		$this->storage = new class([]) extends Temporary {
			/** @var \Throwable|null */
			public $failure;

			public function file_put_contents($path, $data) {
				if ($this->failure !== null) {
					throw $this->failure;
				}
				return parent::file_put_contents($path, $data);
			}

			/** Mit der Verschlüsselungs-Hülle des Kerns wird aus dem Schreiben ein fopen(). */
			public function fopen($path, $mode) {
				if ($this->failure !== null && $mode !== 'r' && $mode !== 'rb') {
					throw $this->failure;
				}
				return parent::fopen($path, $mode);
			}
		};
		Filesystem::mount($this->storage, [], '/' . self::USER . '/files/remote');

		// Der Server merkt sich sein Protokoll; overwriteService() käme zu spät.
		// Festgehalten wird nur, was der Sammel-Upload unter seinem Namen schreibt.
		$logger = $this->createMock(ILogger::class);
		$logger->method('logException')->willReturnCallback(function ($exception, array $context = []) {
			if (($context['app'] ?? null) === 'dav_bulkupload') {
				$this->logged[] = $exception;
				$this->levels[] = $context['level'];
			}
		});
		$logger->method('error')->willReturnCallback(function ($message, array $context = []) {
			if (($context['app'] ?? null) === 'dav_bulkupload') {
				$this->errors[] = $context;
			}
		});
		$this->originalLogger = self::invokePrivate(\OC::$server, 'logger');
		self::invokePrivate(\OC::$server, 'logger', [$logger]);
		$this->assertSame($logger, \OC::$server->getLogger());
	}

	protected function tearDown(): void {
		self::invokePrivate(\OC::$server, 'logger', [$this->originalLogger]);
		self::logout();
		parent::tearDown();
	}

	/**
	 * @param array<string, string> $files path => content
	 * @return array<string, array> per-file result
	 */
	private function upload(array $files): array {
		$body = '';
		foreach ($files as $path => $content) {
			$body .= "--bnd\r\nX-File-Path: $path\r\nContent-Length: " . \strlen($content) . "\r\n\r\n$content\r\n";
		}
		$request = new Request('POST', '/bulk', ['Content-Type' => 'multipart/related; boundary=bnd'], "$body--bnd--\r\n");
		$response = new Response();
		$plugin = new BulkUploadPlugin(\OC::$server->getUserSession());
		$this->assertFalse($plugin->httpPost($request, $response));
		return \json_decode($response->getBodyAsString(), true);
	}

	public function internalErrors(): array {
		return [
			'not permitted by the storage' => [
				static fn () => new NotPermittedException('Could not create ' . self::SERVER_PATH . '/a.txt'),
				'Permission denied',
				Util::ERROR,
			],
			'refusal without a text' => [
				static fn () => new ForbiddenException('', false),
				'Permission denied',
				Util::ERROR,
			],
			'storage not available' => [
				static fn () => new StorageNotAvailableException('smb://' . self::BACKEND . '/share: connection refused'),
				'Storage is temporarily not available',
				Util::WARN,
			],
			'database error' => [
				static fn () => new \RuntimeException('SQLSTATE[HY000] [2002] Connection refused (' . self::BACKEND . ':3306), table oc_filecache'),
				'Could not write file',
				Util::ERROR,
			],
			'error in the storage code' => [
				static fn () => new \Error('Call to a member function write() on null in ' . self::SERVER_PATH . '/S3.php'),
				'Could not write file',
				Util::ERROR,
			],
		];
	}

	/**
	 * @dataProvider internalErrors
	 */
	public function testInternalErrorGetsAFixedTextAndIsLogged(callable $failure, string $message, int $level): void {
		$this->storage->failure = $failure();

		$result = $this->upload(['remote/a.txt' => 'content', 'b.txt' => 'content']);

		$this->assertSame(['error' => true, 'message' => $message], $result['remote/a.txt']);
		$this->assertFalse($result['b.txt']['error'], 'the other files of the request are stored');
		$this->assertSame([$this->storage->failure], $this->logged, 'the full error goes to the log');
		$this->assertSame([$level], $this->levels);
		$this->assertSame([], $this->errors);
	}

	/**
	 * Eine Anfrage kann tausende Dateien tragen, und an einem nicht erreichbaren
	 * Speicher scheitert jede. Nur die ersten Fehler stehen vollständig im
	 * Protokoll, die übrigen als Anzahl.
	 */
	public function testManyFailuresOfOneRequestAreLoggedOnlyInPart(): void {
		$this->storage->failure = new StorageNotAvailableException('smb://' . self::BACKEND . '/share: connection refused');
		$files = ['b.txt' => 'content'];
		for ($i = 1; $i <= 13; $i++) {
			$files["remote/$i.txt"] = 'content';
		}

		$result = $this->upload($files);

		$this->assertFalse($result['b.txt']['error']);
		unset($result['b.txt']);
		$this->assertCount(13, $result);
		foreach ($result as $path => $entry) {
			$this->assertSame(['error' => true, 'message' => 'Storage is temporarily not available'], $entry, $path);
		}
		$this->assertCount(10, $this->logged);
		$this->assertSame([['app' => 'dav_bulkupload', 'count' => 3]], $this->errors);
	}

	public function refusalsForTheUser(): array {
		return [
			'file in use' => [
				static fn () => new LockedException('files/a.txt'),
				'File is locked',
			],
			'lock not obtained' => [
				static fn () => new LockNotAcquiredException(self::SERVER_PATH . '/a.txt', 2),
				'File is locked',
			],
			'refused content' => [
				static fn () => new FileContentNotAllowedException(self::VIRUS, false),
				self::VIRUS,
			],
			// so reicht die Virenprüfung (files_antivirus) den Fund beim Schreiben weiter
			'refused content, wrapped by the virus scanner' => [
				static fn () => new ForbiddenException(self::VIRUS, false, new FileContentNotAllowedException(self::VIRUS, false)),
				self::VIRUS,
			],
			// ihr Dienst antwortet nicht; den Grund dahinter schreibt die App selbst ins Protokoll
			'refusal that asks to try again later' => [
				static fn () => new ForbiddenException(self::NO_SCANNER, true, new \RuntimeException('connect to ' . self::BACKEND . ':3310 failed')),
				self::NO_SCANNER,
			],
			'rule of an app' => [
				static fn () => new ForbiddenException(self::ENCRYPTED, false),
				self::ENCRYPTED,
			],
		];
	}

	/**
	 * Erwartbare Absagen sind kein Fehler des Servers: Sie stehen nicht im
	 * Protokoll, und Texte für Nutzer bleiben erhalten.
	 *
	 * @dataProvider refusalsForTheUser
	 */
	public function testExpectedRefusalIsNotLogged(callable $failure, string $message): void {
		$this->storage->failure = $failure();

		$result = $this->upload(['remote/a.txt' => 'content', 'b.txt' => 'content']);

		$this->assertSame(['error' => true, 'message' => $message], $result['remote/a.txt']);
		$this->assertFalse($result['b.txt']['error'], 'the other files of the request are stored');
		$this->assertSame([], $this->logged);
	}

	public function testRefusedNameKeepsItsMessage(): void {
		$result = $this->upload(['report.part' => 'content', 'b.txt' => 'content']);

		$this->assertTrue($result['report.part']['error']);
		$this->assertStringContainsString('.part', $result['report.part']['message']);
		$this->assertStringContainsString('reserved for internal use', $result['report.part']['message']);
		$this->assertFalse($result['b.txt']['error']);
		$this->assertSame([], $this->logged);
	}
}
