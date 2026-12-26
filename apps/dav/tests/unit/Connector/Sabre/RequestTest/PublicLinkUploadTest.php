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

namespace OCA\DAV\Tests\unit\Connector\Sabre\RequestTest;

use OC\Files\Storage\Wrapper\PublicLinkPermissionsMask;
use OC\Files\Storage\Wrapper\Quota;
use OC\Files\View;
use OCP\AppFramework\Http;
use OCP\Constants;

/**
 * Hochladen über einen öffentlichen Link, eingerichtet wie in
 * apps/dav/appinfo/v1/publicwebdav.php: Der Server gilt als öffentlicher
 * Zugang, und über dem Speicher des Besitzers liegen sein Kontingent und die
 * Rechte des Links.
 *
 * @group DB
 */
class PublicLinkUploadTest extends RequestTest {
	/** @var string */
	private $user;

	/** @var View */
	private $view;

	/**
	 * @param int $permissions Rechte des Links
	 * @param int|null $quota Kontingent des Besitzers in Bytes, null = keines
	 */
	private function setupLink($permissions, $quota = null) {
		$this->user = self::getUniqueID();
		$user = $this->user;
		if ($quota !== null) {
			$this->registerStorageWrapper('oc_quota', function ($mountPoint, $storage) use ($quota) {
				return new Quota(['storage' => $storage, 'quota' => $quota, 'root' => 'files', 'mountPoint' => $mountPoint]);
			});
		}
		$this->registerStorageWrapper('sharePermissions', function ($mountPoint, $storage) use ($permissions, $user) {
			return new PublicLinkPermissionsMask([
				'storage' => $storage,
				'mask' => $permissions | Constants::PERMISSION_SHARE,
				'mountPoint' => $mountPoint,
				'cacheDir' => '/' . $user . '/cache/',
			]);
		});
		$this->view = $this->setupUser($this->user, 'pass');
	}

	protected function getSabreServer(View $view, $user, $password, ExceptionPlugin $exceptionPlugin) {
		$server = $this->serverFactory->createServer('/', 'dummy', new Auth($user, $password), function () use ($view) {
			return $view;
		}, true);
		$server->addPlugin($exceptionPlugin);

		return $server;
	}

	/**
	 * @return int Status der Antwort, bei einem Fehler der der Sabre-Ausnahme
	 */
	private function put($path, $body, array $headers = []) {
		// request() stellt $_SERVER nicht wieder her, wenn der Server einen Fehler meldet
		$server = $_SERVER;
		try {
			return $this->request($this->view, $this->user, 'pass', 'PUT', $path, $body, $headers)->getStatus();
		} catch (\Sabre\DAV\Exception $e) {
			return $e->getHTTPCode();
		} finally {
			$_SERVER = $server;
		}
	}

	private function putChunk($path, $body, array $headers = []) {
		return $this->put($path, $body, $headers + ['OC-Chunked' => '1', 'Content-Length' => (string)\strlen($body)]);
	}

	/**
	 * @return string[] was im Zwischenspeicher des Besitzers liegt
	 */
	private function getCachedFiles() {
		$cache = new View('/' . $this->user . '/cache');
		$files = [];
		if ($cache->is_dir('')) {
			$dh = $cache->opendir('');
			while (($file = \readdir($dh)) !== false) {
				if ($file !== '.' && $file !== '..') {
					$files[] = $file;
				}
			}
			\closedir($dh);
		}
		\sort($files);
		return $files;
	}

	public function linkPermissionsProvider() {
		return [
			'upload only' => [Constants::PERMISSION_CREATE],
			'view and upload' => [Constants::PERMISSION_READ | Constants::PERMISSION_CREATE],
			'edit' => [Constants::PERMISSION_ALL - Constants::PERMISSION_SHARE],
		];
	}

	/**
	 * Fehlt dem Link das Löschrecht, blieben nach dem Zusammensetzen alle
	 * Chunks liegen: jeder Upload doppelt, bis der Besitzer sich anmeldete.
	 *
	 * @dataProvider linkPermissionsProvider
	 */
	public function testChunkedUploadLeavesNoChunksBehind($permissions) {
		$this->setupLink($permissions);

		$this->assertEquals(Http::STATUS_CREATED, $this->putChunk('/foo.txt-chunking-123-2-0', 'asd'));
		$this->assertFalse($this->view->file_exists('foo.txt'));
		$this->assertEquals(['foo.txt-chunking-123-0'], $this->getCachedFiles());

		$this->assertEquals(Http::STATUS_CREATED, $this->putChunk('/foo.txt-chunking-123-2-1', 'bar'));
		$this->assertEquals('asdbar', $this->view->file_get_contents('foo.txt'));
		$this->assertEquals(6, $this->view->getFileInfo('foo.txt')->getSize());
		$this->assertEquals([], $this->getCachedFiles());
	}

	/**
	 * Begonnene und nie beendete Übertragungen zählten nicht: Jede sah nur
	 * ihre eigenen Chunks, und der Ordner cache/ liegt außerhalb des
	 * Kontingents.
	 */
	public function testStartedTransfersShareTheFreeSpaceOfTheOwner() {
		$this->setupLink(Constants::PERMISSION_CREATE, 100);
		$chunk = \str_repeat('x', 30);

		$this->assertEquals(Http::STATUS_CREATED, $this->putChunk('/a.bin-chunking-1-2-0', $chunk));
		$this->assertEquals(Http::STATUS_CREATED, $this->putChunk('/b.bin-chunking-2-2-0', $chunk));
		$this->assertEquals(Http::STATUS_CREATED, $this->putChunk('/c.bin-chunking-3-2-0', $chunk));
		$this->assertEquals(Http::STATUS_INSUFFICIENT_STORAGE, $this->putChunk('/d.bin-chunking-4-2-0', $chunk));
		$this->assertEquals(
			['a.bin-chunking-1-0', 'b.bin-chunking-2-0', 'c.bin-chunking-3-0'],
			$this->getCachedFiles()
		);

		// eine Übertragung, die noch hineinpasst, wird fertig und zählt dann zum Kontingent
		$this->assertEquals(Http::STATUS_CREATED, $this->putChunk('/a.bin-chunking-1-2-1', 'yyyyy'));
		$this->assertEquals($chunk . 'yyyyy', $this->view->file_get_contents('a.bin'));
		$this->assertEquals(['b.bin-chunking-2-0', 'c.bin-chunking-3-0'], $this->getCachedFiles());

		// 65 frei, 60 warten: 5 gehen noch, 6 nicht mehr
		$this->assertEquals(Http::STATUS_INSUFFICIENT_STORAGE, $this->putChunk('/e.bin-chunking-5-2-0', 'zzzzzz'));
		$this->assertEquals(Http::STATUS_CREATED, $this->putChunk('/e.bin-chunking-5-2-0', 'zzzzz'));
	}

	public function announcedSizeProvider() {
		return [
			[['OC-Total-Length' => '1']],
			[['X-Expected-Entity-Length' => '1']],
			[['OC-Total-Length' => '1', 'X-Expected-Entity-Length' => '1']],
		];
	}

	/**
	 * @dataProvider announcedSizeProvider
	 */
	public function testAnnouncedSizesDoNotCount(array $headers) {
		$this->setupLink(Constants::PERMISSION_CREATE, 100);
		$chunk = \str_repeat('x', 60);

		$this->assertEquals(Http::STATUS_CREATED, $this->putChunk('/a.bin-chunking-1-3-0', $chunk, $headers));
		$this->assertEquals(Http::STATUS_INSUFFICIENT_STORAGE, $this->putChunk('/a.bin-chunking-1-3-1', $chunk, $headers));
		// die abgewiesene Übertragung wird verworfen
		$this->assertEquals([], $this->getCachedFiles());
	}

	public function testChunkWithoutContentLengthIsRefused() {
		$this->setupLink(Constants::PERMISSION_CREATE, 100);

		$this->assertEquals(Http::STATUS_LENGTH_REQUIRED, $this->put('/a.bin-chunking-1-2-0', 'asd', ['OC-Chunked' => '1']));
		$this->assertEquals(
			Http::STATUS_LENGTH_REQUIRED,
			$this->put('/a.bin-chunking-1-2-0', 'asd', ['OC-Chunked' => '1', 'X-Expected-Entity-Length' => '3'])
		);
		$this->assertEquals([], $this->getCachedFiles());
	}

	/**
	 * Der Kopf OC-Chunked macht die Anfrage zum Chunk, gleich mit welchem Wert.
	 */
	public function testChunkHeaderWithoutTruthyValue() {
		$this->setupLink(Constants::PERMISSION_CREATE, 100);
		$chunk = \str_repeat('x', 60);

		$this->assertEquals(Http::STATUS_CREATED, $this->putChunk('/a.bin-chunking-1-3-0', $chunk, ['OC-Chunked' => '0']));
		$this->assertEquals(Http::STATUS_INSUFFICIENT_STORAGE, $this->putChunk('/a.bin-chunking-1-3-1', $chunk, ['OC-Chunked' => '0']));
		$this->assertEquals([], $this->getCachedFiles());
	}

	public function testLeadingZerosInTheChunkIndexAreTheSameChunk() {
		$this->setupLink(Constants::PERMISSION_CREATE, 100);
		$chunk = \str_repeat('x', 30);

		foreach (['1', '01', '001', '0001'] as $index) {
			$this->assertEquals(Http::STATUS_CREATED, $this->putChunk('/a.bin-chunking-1-3-' . $index, $chunk));
		}
		$this->assertEquals(['a.bin-chunking-1-1'], $this->getCachedFiles());
	}

	/**
	 * Reste, deren Zeit abgelaufen ist, dürfen keinen neuen Upload blockieren.
	 * Die Zeit wird gesetzt statt abgewartet.
	 */
	public function testExpiredChunksDoNotBlockNewUploads() {
		$this->setupLink(Constants::PERMISSION_CREATE, 100);
		$chunk = \str_repeat('x', 30);
		foreach (['a.bin-chunking-1-2-0', 'b.bin-chunking-2-2-0', 'c.bin-chunking-3-2-0'] as $name) {
			$this->assertEquals(Http::STATUS_CREATED, $this->putChunk('/' . $name, $chunk));
		}
		$this->assertEquals(Http::STATUS_INSUFFICIENT_STORAGE, $this->putChunk('/d.bin-chunking-4-2-0', $chunk));

		$cache = new View('/' . $this->user . '/cache');
		foreach ($this->getCachedFiles() as $file) {
			\touch($cache->getLocalFile('/' . $file), 1000000000);
		}

		$this->assertEquals(Http::STATUS_CREATED, $this->putChunk('/d.bin-chunking-4-2-0', $chunk));
		$this->assertEquals(['d.bin-chunking-4-0'], $this->getCachedFiles());
	}

	/**
	 * Ohne Kontingent und ohne Angabe zum freien Platz gibt es keine Grenze
	 * und keinen neuen Fehler.
	 */
	public function testChunkedUploadWithoutQuota() {
		$this->setupLink(Constants::PERMISSION_CREATE);
		$chunk = \str_repeat('x', 100000);

		$this->assertEquals(Http::STATUS_CREATED, $this->putChunk('/a.bin-chunking-1-3-0', $chunk));
		$this->assertEquals(Http::STATUS_CREATED, $this->putChunk('/b.bin-chunking-2-2-0', $chunk));
		$this->assertEquals(Http::STATUS_CREATED, $this->putChunk('/a.bin-chunking-1-3-1', $chunk));
		$this->assertEquals(Http::STATUS_CREATED, $this->putChunk('/a.bin-chunking-1-3-2', 'end'));
		$this->assertEquals(200003, $this->view->getFileInfo('a.bin')->getSize());
		$this->assertEquals(['b.bin-chunking-2-0'], $this->getCachedFiles());
	}

	/**
	 * Gewöhnliche Uploads landen im Kontingent und brauchen weder die neue
	 * Zählung noch eine Content-Length.
	 */
	public function testPlainUploadKeepsWorking() {
		$this->setupLink(Constants::PERMISSION_CREATE, 100);
		// wartende Chunks belegen den freien Platz für weitere Chunks, nicht für gewöhnliche Uploads
		$this->assertEquals(Http::STATUS_CREATED, $this->putChunk('/a.bin-chunking-1-2-0', \str_repeat('x', 90)));

		$this->assertEquals(Http::STATUS_CREATED, $this->put('/foo.txt', 'asd'));
		$this->assertEquals(Http::STATUS_CREATED, $this->put('/bar.txt', 'asdasd', ['Content-Length' => '6']));
		$this->assertEquals('asd', $this->view->file_get_contents('foo.txt'));
		$this->assertEquals('asdasd', $this->view->file_get_contents('bar.txt'));

		$this->assertEquals(
			Http::STATUS_INSUFFICIENT_STORAGE,
			$this->put('/big.bin', \str_repeat('x', 200), ['Content-Length' => '200'])
		);
		$this->assertFalse($this->view->file_exists('big.bin'));
	}
}
