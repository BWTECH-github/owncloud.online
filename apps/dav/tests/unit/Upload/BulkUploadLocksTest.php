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

use OC\Files\Storage\Local;
use OC\Files\View;
use OCA\DAV\Tests\unit\Connector\Sabre\RequestTest\RequestTest;
use OCA\DAV\Upload\BulkUploadPlugin;
use Sabre\DAV\Exception\Locked;
use Sabre\HTTP\Request;
use Sabre\HTTP\Response;

/**
 * Was ein LOCK über WebDAV vor PUT und MKCOL schützt, ändert auch der
 * Sammel-Upload nicht. Die Sperren entstehen hier durch echte LOCK-Anfragen
 * an den WebDAV-Server; jede Lage wird mit dessen Antwort auf PUT oder MKCOL
 * verglichen.
 *
 * @group DB
 */
class BulkUploadLocksTest extends RequestTest {
	private const PASSWORD = 'bulk-lock-password';
	private const LOCKED = ['error' => true, 'message' => 'File is locked'];

	/** @var string */
	private $user;
	/** @var View */
	private $view;
	/** @var string[] */
	private $lockTokens = [];
	/** @var \OCP\Files\Config\IMountProvider[] */
	private $mountProviders;

	/**
	 * Echte Konten statt der Testkonten im Speicher: Eine Sperre verweist in der
	 * Datenbank auf ihr Konto, ohne das MariaDB und PostgreSQL sie ablehnen.
	 */
	protected function setUpUserTrait() {
	}

	protected function setUp(): void {
		parent::setUp();
		// Im Gesamtlauf fehlt der Einhänger der Freigaben: ViewTest meldet alle ab
		$mountProviderCollection = \OC::$server->getMountProviderCollection();
		$this->mountProviders = self::invokePrivate($mountProviderCollection, 'providers');
		$shareMounts = \array_filter($this->mountProviders, static function ($provider) {
			return $provider instanceof \OCA\Files_Sharing\MountProvider;
		});
		if ($shareMounts === []) {
			(new \OCA\Files_Sharing\AppInfo\Application())->registerMountProviders();
		}
		$this->user = self::getUniqueID();
		$this->view = $this->setupUser($this->user, self::PASSWORD);
	}

	protected function tearDown(): void {
		// Sperren hängen an der Datei-ID und überleben sonst den Test
		$connection = \OC::$server->getDatabaseConnection();
		foreach ($this->lockTokens as $token) {
			$query = $connection->getQueryBuilder();
			$query->delete('persistent_locks')
				->where($query->expr()->eq('token_hash', $query->createNamedParameter(\md5($token))))
				->execute();
		}
		self::logout();
		self::invokePrivate(\OC::$server->getMountProviderCollection(), 'providers', [$this->mountProviders]);
		parent::tearDown();
	}

	/**
	 * Anfrage an den WebDAV-Server. Danach ist das Konto angemeldet, das sie gestellt hat.
	 *
	 * @return \Sabre\HTTP\Response
	 */
	private function dav(string $user, string $method, string $path, ?string $body = null, array $headers = []) {
		return $this->request(new View('/' . $user . '/files'), $user, self::PASSWORD, $method, '/' . $path, $body, $headers);
	}

	/**
	 * Sperrt als das Konto des Tests, wie es ein Office-Programm über WebDAV tut.
	 *
	 * @return string Wert des Kopfes Lock-Token für UNLOCK
	 */
	private function lock(string $path, string $depth = 'infinity'): string {
		$body = '<?xml version="1.0" encoding="utf-8"?>'
			. '<d:lockinfo xmlns:d="DAV:"><d:lockscope><d:exclusive/></d:lockscope>'
			. '<d:locktype><d:write/></d:locktype><d:owner>office</d:owner></d:lockinfo>';
		$response = $this->dav($this->user, 'LOCK', $path, $body, ['Depth' => $depth]);
		$this->assertSame(200, $response->getStatus());
		$header = $response->getHeader('Lock-Token');
		$this->assertMatchesRegularExpression('/^<opaquelocktoken:[0-9a-f-]+>$/', $header);
		$this->lockTokens[] = \substr($header, \strlen('<opaquelocktoken:'), -1);
		return $header;
	}

	private function unlock(string $path, string $lockToken): void {
		$response = $this->dav($this->user, 'UNLOCK', $path, null, ['Lock-Token' => $lockToken]);
		$this->assertSame(204, $response->getStatus());
	}

	/**
	 * Dieselbe Änderung über WebDAV, ohne Sperr-Token wie der Sammel-Upload.
	 */
	private function refusedByWebDav(string $user, string $method, string $path, ?string $body = null): bool {
		try {
			$this->dav($user, $method, $path, $body);
		} catch (Locked $e) {
			return true;
		}
		return false;
	}

	/**
	 * Sammel-Upload des angemeldeten Kontos.
	 *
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

	public function testLockedFileIsReportedAndKeepsItsContent(): void {
		$this->view->file_put_contents('letter.txt', 'old');
		$this->lock('letter.txt');

		$result = $this->upload(['letter.txt' => 'new', '/letter.txt' => 'new', 'other.txt' => 'content']);

		$this->assertSame(self::LOCKED, $result['letter.txt']);
		$this->assertSame(self::LOCKED, $result['/letter.txt']);
		$this->assertSame('old', $this->view->file_get_contents('letter.txt'));
		$this->assertFalse($result['other.txt']['error'], 'the other files of the request are stored');
		$this->assertSame('content', $this->view->file_get_contents('other.txt'));
		$this->assertTrue($this->refusedByWebDav($this->user, 'PUT', 'letter.txt', 'new'), 'PUT without the token is refused as well');
	}

	public function testNothingChangesBelowAFolderLockedWithDepthInfinity(): void {
		$this->view->mkdir('project');
		$this->view->mkdir('project/files');
		$this->view->file_put_contents('project/plan.txt', 'old');
		$this->view->file_put_contents('project/files/list.txt', 'old');
		$this->lock('project', 'infinity');

		$locked = [
			'project/plan.txt' => 'new',
			'project/files/list.txt' => 'new',
			'project/new.txt' => 'content',
			'/project/./dot.txt' => 'content',
			'project/files/new.txt' => 'content',
			'project/sub/deep/new.txt' => 'content',
		];
		$result = $this->upload($locked + ['free/new.txt' => 'content', 'project.txt' => 'content']);

		foreach (\array_keys($locked) as $path) {
			$this->assertSame(self::LOCKED, $result[$path], $path);
		}
		$this->assertSame('old', $this->view->file_get_contents('project/plan.txt'));
		$this->assertSame('old', $this->view->file_get_contents('project/files/list.txt'));
		foreach (['project/new.txt', 'project/dot.txt', 'project/files/new.txt', 'project/sub'] as $path) {
			$this->assertFalse($this->view->file_exists($path), "$path must not be created");
		}
		$this->assertFalse($result['free/new.txt']['error'], 'other folders stay writable');
		$this->assertFalse($result['project.txt']['error'], 'a name that only starts like the folder is not locked');
		$this->assertTrue($this->refusedByWebDav($this->user, 'PUT', 'project/files/new.txt', 'content'), 'PUT is refused as well');
		$this->assertTrue($this->refusedByWebDav($this->user, 'MKCOL', 'project/sub'), 'MKCOL is refused as well');
	}

	/**
	 * Tiefe 0 schützt den Ordner selbst. Was darin liegt, nimmt auch WebDAV an.
	 */
	public function testFolderLockWithDepthZeroLeavesTheContentWritable(): void {
		$this->view->mkdir('project');
		$this->view->file_put_contents('project/plan.txt', 'old');
		$this->lock('project', '0');

		$result = $this->upload(['project/plan.txt' => 'new', 'project/sub/new.txt' => 'content']);

		$this->assertFalse($result['project/plan.txt']['error']);
		$this->assertFalse($result['project/sub/new.txt']['error']);
		$this->assertSame('new', $this->view->file_get_contents('project/plan.txt'));
		$this->assertFalse($this->refusedByWebDav($this->user, 'PUT', 'project/put.txt', 'content'), 'PUT is accepted as well');
	}

	public function testUploadWorksAgainAfterUnlock(): void {
		$this->view->mkdir('project');
		$this->view->file_put_contents('project/plan.txt', 'old');
		$lockToken = $this->lock('project', 'infinity');
		$files = ['project/plan.txt' => 'new', 'project/sub/new.txt' => 'content'];
		$this->assertSame(
			['project/plan.txt' => self::LOCKED, 'project/sub/new.txt' => self::LOCKED],
			$this->upload($files)
		);

		$this->unlock('project', $lockToken);
		$result = $this->upload($files);

		$this->assertFalse($result['project/plan.txt']['error']);
		$this->assertFalse($result['project/sub/new.txt']['error']);
		$this->assertSame('new', $this->view->file_get_contents('project/plan.txt'));
		$this->assertSame('content', $this->view->file_get_contents('project/sub/new.txt'));
	}

	/**
	 * Der übliche Fall: Jemand anderes hat die Datei offen. Die Sperre liegt im
	 * Speicher der Eigentümerin, der Empfänger erreicht die Datei über seine Freigabe.
	 */
	public function testLockOfTheOwnerCountsForTheRecipientOfAShare(): void {
		$recipient = self::getUniqueID();
		$recipientView = $this->setupUser($recipient, self::PASSWORD);
		self::loginAsUser($this->user);
		$this->view->mkdir('team');
		$this->view->file_put_contents('team/plan.txt', 'old');
		$share = \OC::$server->getShareManager()->newShare();
		$share->setNode(\OC::$server->getUserFolder($this->user)->get('team'))
			->setShareType(\OCP\Share::SHARE_TYPE_USER)
			->setSharedBy($this->user)
			->setShareOwner($this->user)
			->setSharedWith($recipient)
			->setPermissions(\OCP\Constants::PERMISSION_ALL);
		\OC::$server->getShareManager()->createShare($share);

		// die Eigentümerin sperrt die Datei
		$lockToken = $this->lock('team/plan.txt');
		self::loginAsUser($recipient);
		$result = $this->upload(['team/plan.txt' => 'new', 'team/beside.txt' => 'content']);

		$this->assertSame(self::LOCKED, $result['team/plan.txt']);
		$this->assertSame('old', $recipientView->file_get_contents('team/plan.txt'));
		$this->assertFalse($result['team/beside.txt']['error'], 'only the file is locked');
		$this->assertTrue($this->refusedByWebDav($recipient, 'PUT', 'team/plan.txt', 'new'), 'PUT is refused as well');

		// die Eigentümerin sperrt den freigegebenen Ordner, beim Empfänger ein Einhängepunkt
		$this->unlock('team/plan.txt', $lockToken);
		$this->lock('team', 'infinity');
		self::loginAsUser($recipient);
		$result = $this->upload(['team/plan.txt' => 'new', 'team/new.txt' => 'content', 'team/sub/new.txt' => 'content']);

		$this->assertSame(
			['team/plan.txt' => self::LOCKED, 'team/new.txt' => self::LOCKED, 'team/sub/new.txt' => self::LOCKED],
			$result
		);
		$this->assertSame('old', $recipientView->file_get_contents('team/plan.txt'));
		$this->assertFalse($recipientView->file_exists('team/new.txt'));
		$this->assertFalse($recipientView->file_exists('team/sub'));
		$this->assertTrue($this->refusedByWebDav($recipient, 'PUT', 'team/new.txt', 'content'), 'PUT is refused as well');
	}

	/**
	 * Ist der Wurzelordner eines eingehängten Speichers gesperrt, findet WebDAV
	 * die Sperre für neue Einträge direkt darin über den Ordner, nicht über den
	 * Pfad des neuen Eintrags. Der Sammel-Upload muss in jeder Lage dasselbe
	 * antworten wie PUT und MKCOL.
	 */
	public function testLockOnTheRootOfAMountedStorageIsSeenAsWebDavSeesIt(): void {
		$folder = \OC::$server->getTempManager()->getTemporaryFolder();
		$this->registerMount($this->user, Local::class, '/' . $this->user . '/files/mount', ['datadir' => $folder]);
		self::loginAsUser($this->user);
		$this->view->mkdir('mount/sub');
		$this->view->file_put_contents('mount/old.txt', 'old');
		$this->lock('mount', 'infinity');

		$result = $this->upload([
			'mount/new.txt' => 'content',
			'mount/new/deep.txt' => 'content',
			'mount/old.txt' => 'new',
			'mount/sub/new.txt' => 'content',
		]);

		$this->assertSame(self::LOCKED, $result['mount/new.txt']);
		$this->assertSame(self::LOCKED, $result['mount/new/deep.txt']);
		$this->assertFalse($this->view->file_exists('mount/new.txt'));
		$this->assertFalse($this->view->file_exists('mount/new'));
		foreach ([
			'mount/new.txt' => ['PUT', 'mount/put.txt'],
			'mount/new/deep.txt' => ['MKCOL', 'mount/mkcol'],
			'mount/old.txt' => ['PUT', 'mount/old.txt'],
			'mount/sub/new.txt' => ['PUT', 'mount/sub/put.txt'],
		] as $path => [$method, $davPath]) {
			$this->assertSame(
				$this->refusedByWebDav($this->user, $method, $davPath, $method === 'PUT' ? 'content' : null),
				$result[$path] === self::LOCKED,
				"$path: same answer as $method $davPath"
			);
		}
	}
}
