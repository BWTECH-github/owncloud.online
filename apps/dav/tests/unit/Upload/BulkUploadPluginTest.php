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

use OC\Files\View;
use OCA\DAV\Upload\BulkUploadPlugin;
use Sabre\HTTP\Request;
use Sabre\HTTP\Response;
use Test\TestCase;
use Test\Traits\UserTrait;

/**
 * @group DB
 */
class BulkUploadPluginTest extends TestCase {
	use UserTrait;

	private const USER = 'bulk-upload-user';

	/** @var View */
	private $view;

	protected function setUp(): void {
		parent::setUp();
		$this->createUser(self::USER, self::USER);
		$this->loginAsUser(self::USER);
		\OC::$server->getUserFolder(self::USER);
		$this->view = new View('/' . self::USER . '/files');
	}

	protected function tearDown(): void {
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

	public function reservedFolders(): array {
		return [
			'top level' => ['x.part/blob.bin', 'x.part'],
			'below a new folder' => ['new/x.part/blob.bin', 'new'],
			'above a new folder' => ['x.part/new/blob.bin', 'x.part'],
			'leading slash' => ['/x.part/blob.bin', 'x.part'],
			'dot segments' => ['./x.part/./blob.bin', 'x.part'],
			'backslash' => ['x.part\\new/blob.bin', 'x.part'],
			'filepart' => ['x.filepart/blob.bin', 'x.filepart'],
		];
	}

	/**
	 * Files below such a folder get no file cache entry and would not count
	 * towards the quota.
	 *
	 * @dataProvider reservedFolders
	 */
	public function testReservedFolderNamesAreRefused(string $path, string $folder): void {
		$result = $this->upload([$path => 'content', 'allowed.txt' => 'content']);

		$this->assertTrue($result[$path]['error']);
		$this->assertFalse($this->view->file_exists($folder), 'no folder may be left behind');
		$this->assertFalse($result['allowed.txt']['error'], 'the other files of the batch are stored');
	}

	public function testExistingReservedFolderIsRefused(): void {
		// left behind by an upload before the check
		$this->view->mkdir('old.part');

		$result = $this->upload(['old.part/blob.bin' => 'content']);

		$this->assertTrue($result['old.part/blob.bin']['error']);
		$this->assertFalse($this->view->file_exists('old.part/blob.bin'));
	}

	public function testNewFoldersAreCreatedAndCounted(): void {
		$before = $this->view->getFileInfo('')->getSize();

		$result = $this->upload(['/a.partial/b part/c.txt' => 'content', 'a.partial/d.txt' => 'content']);

		$this->assertFalse($result['/a.partial/b part/c.txt']['error']);
		$this->assertFalse($result['a.partial/d.txt']['error']);
		$this->assertSame('content', $this->view->file_get_contents('a.partial/b part/c.txt'));
		$this->assertEquals($before + 14, $this->view->getFileInfo('')->getSize());
	}

	public function testEmptyFileReplacesContent(): void {
		$this->upload(['a.txt' => 'content']);
		$etag = $this->view->getFileInfo('a.txt')->getEtag();

		$result = $this->upload(['a.txt' => '', 'new.txt' => '']);

		$this->assertFalse($result['a.txt']['error']);
		$this->assertFalse($result['new.txt']['error']);
		$this->assertEquals(0, $this->view->getFileInfo('a.txt')->getSize());
		$this->assertNotSame($etag, $this->view->getFileInfo('a.txt')->getEtag());
		$this->assertEquals(0, $this->view->getFileInfo('new.txt')->getSize());
	}

	public function testRemainingQuotaCanBeUsedUp(): void {
		$this->upload(['a.txt' => 'content']);
		$used = $this->view->getFileInfo('')->getSize();
		self::logout();
		\OC::$server->getUserManager()->get(self::USER)->setQuota(($used + 3) . ' B');
		$this->loginAsUser(self::USER);

		$result = $this->upload(['a.txt' => 'replace', 'b.txt' => '1234', 'c.txt' => '123', 'd.txt' => '1']);

		$this->assertFalse($result['a.txt']['error'], 'the file it replaces makes room');
		$this->assertTrue($result['b.txt']['error']);
		$this->assertFalse($result['c.txt']['error'], 'fits exactly');
		$this->assertTrue($result['d.txt']['error']);
		$this->assertSame('replace', $this->view->file_get_contents('a.txt'));
		$this->assertEquals($used + 3, $this->view->getFileInfo('')->getSize());
	}
}
