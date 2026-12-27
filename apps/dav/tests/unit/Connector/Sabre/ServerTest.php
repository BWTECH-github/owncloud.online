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

namespace OCA\DAV\Tests\unit\Connector\Sabre;

use OCA\DAV\Connector\Sabre\Server;
use Sabre\DAV\IFile;
use Sabre\HTTP\Request;
use Sabre\HTTP\ResponseInterface;
use Sabre\HTTP\Sapi;
use Test\TestCase;

/**
 * @package OCA\DAV\Tests\unit\Connector\Sabre
 */
class ServerTest extends TestCase {
	/** @var array verschickte Antworten: Status, angekündigte Länge, Inhalt */
	public static $answers = [];

	/**
	 * Eine Datei herunterladen, die sich nicht bis zum Ende lesen lässt.
	 */
	private function download(bool $isAnswerStarted): void {
		$file = $this->createMock(IFile::class);
		$file->method('getName')->willReturn('plan.txt');
		$file->method('getSize')->willReturn(810527);
		$file->method('get')->willReturn('content');
		$server = new class([$file]) extends Server {
			/** @var bool */
			public $isStarted;
			protected function isAnswerStarted() {
				return $this->isStarted;
			}
		};
		$server->isStarted = $isAnswerStarted;
		$server->sapi = new class() extends Sapi {
			public static function sendResponse(ResponseInterface $response) {
				ServerTest::$answers[] = [$response->getStatus(), $response->getHeader('Content-Length'), $response->getBodyAsString()];
				if (\count(ServerTest::$answers) === 1) {
					throw new \RuntimeException('Bad Signature');
				}
			}
		};
		$server->httpRequest = new Request('GET', '/plan.txt');
		self::$answers = [];
		$server->start();
		$this->assertSame([200, '810527', 'content'], self::$answers[0]);
	}

	public function testErrorIsNotAnnouncedWithTheLengthOfTheFile() {
		$this->download(false);

		$this->assertCount(2, self::$answers);
		[$status, $length, $content] = self::$answers[1];
		$this->assertSame(500, $status);
		$this->assertNull($length);
		$this->assertStringContainsString('<s:message>Bad Signature</s:message>', $content);
	}

	public function testErrorDoesNotEndUpInTheFile() {
		$this->download(true);

		$this->assertCount(1, self::$answers);
	}
}
