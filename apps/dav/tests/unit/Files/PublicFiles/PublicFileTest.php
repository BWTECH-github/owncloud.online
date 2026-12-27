<?php
/**
 * @author Thomas Müller <thomas.mueller@tmit.eu>
 *
 * @copyright Copyright (c) 2019, ownCloud GmbH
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

namespace OCA\DAV\Tests\Unit\Files\PublicFiles;

use OCA\DAV\Files\PublicFiles\SharedFile;
use OCP\Files\File;
use OCP\Share\IShare;
use Sabre\DAV\Exception\BadRequest;
use Test\TestCase;

class PublicFileTest extends TestCase {
	/** @var array */
	private $server;

	protected function setUp(): void {
		parent::setUp();
		$this->server = $_SERVER;
	}

	protected function tearDown(): void {
		$_SERVER = $this->server;
		parent::tearDown();
	}

	/**
	 * @return resource der Inhalt einer Anfrage, wie Sabre ihn übergibt
	 */
	private function requestBody(string $content) {
		$stream = \fopen('php://memory', 'w+');
		\fwrite($stream, $content);
		\rewind($stream);
		return $stream;
	}

	public function requestsWithoutTheCompleteFile(): array {
		return [
			'Verbindung abgerissen' => [['CONTENT_LENGTH' => '400']],
			'Prüfsumme passt nicht' => [['CONTENT_LENGTH' => '4', 'HTTP_OC_CHECKSUM' => 'SHA1:' . \sha1('ganzer Inhalt')]],
		];
	}

	/**
	 * @dataProvider requestsWithoutTheCompleteFile
	 */
	public function testIncompleteUploadLeavesTheFileAlone(array $server): void {
		$_SERVER = $server + ['REQUEST_METHOD' => 'PUT'] + $_SERVER;
		$file = $this->createMock(File::class);
		$file->expects($this->never())->method('putContent');

		$this->expectException(BadRequest::class);
		(new SharedFile($file, $this->createMock(IShare::class)))->put($this->requestBody('halb'));
	}

	public function completeRequests(): array {
		return [
			'Länge passt' => [['CONTENT_LENGTH' => '13']],
			'Länge und Prüfsumme passen' => [['CONTENT_LENGTH' => '13', 'HTTP_OC_CHECKSUM' => 'sha1:' . \strtoupper(\sha1('ganzer Inhalt'))]],
			'Prüfsumme in unbekanntem Format' => [['CONTENT_LENGTH' => '13', 'HTTP_OC_CHECKSUM' => 'SHA3-256:abc']],
			'ohne Längenangabe' => [['CONTENT_LENGTH' => null]],
			'Kopie statt Upload, die Länge gehört zur Anfrage' => [['CONTENT_LENGTH' => '0', 'REQUEST_METHOD' => 'COPY']],
		];
	}

	/**
	 * @dataProvider completeRequests
	 */
	public function testCompleteUploadIsStored(array $server): void {
		$_SERVER = $server + ['REQUEST_METHOD' => 'PUT'] + $_SERVER;
		$stored = null;
		$file = $this->createMock(File::class);
		$file->expects($this->once())->method('putContent')->willReturnCallback(function ($data) use (&$stored) {
			$stored = \stream_get_contents($data);
		});

		(new SharedFile($file, $this->createMock(IShare::class)))->put($this->requestBody('ganzer Inhalt'));
		$this->assertSame('ganzer Inhalt', $stored);
	}

	public function testETag() {
		$file = $this->createMock(File::class);
		$file->method('getETag')->willReturn('123456');
		$share = $this->createMock(IShare::class);
		$metaFile = new SharedFile($file, $share);
		$this->assertEquals('"123456"', $metaFile->getETag());
	}

	public function testSize() {
		$file = $this->createMock(File::class);
		$file->method('getSize')->willReturn(42);
		$share = $this->createMock(IShare::class);
		$metaFile = new SharedFile($file, $share);
		$this->assertEquals(42, $metaFile->getSize());
	}
}
