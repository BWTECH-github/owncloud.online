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

namespace OCA\DAV\Tests\unit\Connector\Sabre;

use OC\Log;
use OCA\DAV\Connector\Sabre\Exception\InvalidPath;
use OCA\DAV\Connector\Sabre\ExceptionLoggerPlugin as PluginToTest;
use OCA\DAV\Connector\Sabre\StorageUnavailable;
use OCP\Files\ExcludeForbiddenException;
use OCP\Files\FileContentNotAllowedException;
use OCP\Files\StorageInvalidException;
use OCP\Files\StorageNotAvailableException;
use Sabre\DAV\Exception\BadRequest;
use Sabre\DAV\Exception\Conflict;
use Sabre\DAV\Exception\InsufficientStorage;
use Sabre\DAV\Exception\LengthRequired;
use Sabre\DAV\Exception\LockTokenMatchesRequestUri;
use Sabre\DAV\Exception\MethodNotAllowed;
use Sabre\DAV\Exception\NotFound;
use Sabre\DAV\Exception\NotImplemented;
use Sabre\DAV\Exception\ReportNotSupported;
use Sabre\DAV\Exception\RequestedRangeNotSatisfiable;
use Sabre\DAV\Exception\ServiceUnavailable;
use Sabre\DAV\Exception\UnsupportedMediaType;
use Sabre\DAV\Server;
use Test\TestCase;

class TestLogger extends Log {
	public $message;
	public $level;

	public function __construct($logger = null) {
		//disable original constructor
	}

	public function log($level, $message, array $context = []): void {
		// die Ursache folgt als eigener Eintrag
		$this->level = $this->level ?? $level;
		$this->message = $this->message ?? $message;
	}
}

class ExceptionLoggerPluginTest extends TestCase {
	/** @var Server */
	private $server;

	/** @var PluginToTest */
	private $plugin;

	/** @var TestLogger | \PHPUnit\Framework\MockObject\MockObject */
	private $logger;

	private function init() {
		$this->server = new Server();
		$this->logger = new TestLogger();
		$this->plugin = new PluginToTest('unit-test', $this->logger);
		$this->plugin->initialize($this->server);
	}

	/**
	 * @dataProvider providesExceptions
	 */
	public function testLogging($expectedLogLevel, $expectedMessage, $exception) {
		$this->init();
		$result = $this->plugin->logException($exception);

		if ($exception instanceof FileContentNotAllowedException) {
			$this->assertNull($result);
		} else {
			$this->assertEquals($expectedLogLevel, $this->logger->level);
			$this->assertStringStartsWith('Exception: ' . $expectedMessage, $this->logger->message);
		}
	}

	public function providesExceptions() {
		return [
			[0, 'HTTP/1.1 404 Not Found', new NotFound()],
			[4, 'HTTP/1.1 400 This path leads to nowhere', new InvalidPath('This path leads to nowhere')],
			[0, '', new FileContentNotAllowedException("Testing", 0, new FileContentNotAllowedException("pervious exception", 0))],
			[0, "HTTP/1.1 507 Testing", new InsufficientStorage("Testing", 0, null)],
			// Erwartbare Client-Fehler: DEBUG statt FATAL
			[0, 'HTTP/1.1 405 The resource you tried to create already exists', new MethodNotAllowed('The resource you tried to create already exists')],
			[0, 'HTTP/1.1 409 Files cannot be created in non-existent collections', new Conflict('Files cannot be created in non-existent collections')],
			[0, 'HTTP/1.1 409 The locktoken supplied does not match any locks on this entity', new LockTokenMatchesRequestUri()],
			[0, 'HTTP/1.1 501 Invalid chunk name', new NotImplemented('Invalid chunk name')],
			[0, 'HTTP/1.1 415 Unsupported Media Type', new ReportNotSupported()],
			[0, 'HTTP/1.1 416 Requested Range Not Satisfiable', new RequestedRangeNotSatisfiable()],
			[0, 'HTTP/1.1 411 Length Required', new LengthRequired()],
			// Bleiben FATAL: Sie können auf Fehler des Servers deuten.
			[4, 'HTTP/1.1 400 Expected filesize of 10 bytes but read 5', new BadRequest('Expected filesize of 10 bytes but read 5')],
			[4, 'HTTP/1.1 415 Content not allowed', new UnsupportedMediaType('Content not allowed')],
			[4, 'HTTP/1.1 503 Service Unavailable', new ServiceUnavailable()],
			// Ein Speicher antwortet nicht: einmal mit Grund, danach ist er gesperrt und die Ausnahme ohne Text
			[2, 'HTTP/1.1 503 Storage is temporarily not available', StorageUnavailable::convert(new StorageNotAvailableException('10.0.0.1: connection refused'))],
			[0, 'HTTP/1.1 503 Storage is temporarily not available', StorageUnavailable::convert(new StorageNotAvailableException())],
			// Ein Speicher weist die hinterlegte Anmeldung ab
			[2, 'HTTP/1.1 503 Storage is temporarily not available', StorageUnavailable::convert(new StorageInvalidException('Unauthorized'))],
		];
	}
}
