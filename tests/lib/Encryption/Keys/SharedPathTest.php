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

namespace Test\Encryption\Keys;

use OC\Encryption\Keys\Storage;
use OC\Encryption\Util;
use OC\Files\Filesystem;
use OC\Files\Storage\Temporary;
use OC\Files\View;
use OCP\IUserSession;
use Test\TestCase;

/**
 * Mehrere Dateien, deren Schlüssel unter demselben Pfad liegen: „Heim“ ist bei jedem Benutzer ein anderes Laufwerk,
 * „Daten“ bei allen dasselbe. In „Projekte“ hat user1 selbst einen Speicher eingehängt.
 *
 * @group DB
 *
 * @package Test\Encryption\Keys
 */
class SharedPathTest extends TestCase {
	private const MODULE = 'OC_DEFAULT_MODULE';

	/** @var Temporary */
	private $keys;

	/** @var Storage */
	private $storage;

	/** @var array Benutzer, in deren Bereich noch Schlüssel liegen können, nach Pfad */
	private $formerKeyOwners = [];

	protected function setUp(): void {
		parent::setUp();
		$this->keys = new Temporary([]);
		Filesystem::mount($this->keys, [], '/schluessel/');
		Filesystem::mount(new Temporary([]), [], '/user1/');
		Filesystem::mount(new Temporary([]), [], '/user2/');

		$util = $this->createMock(Util::class);
		$util->method('getKeyStorageRoot')->willReturn('/schluessel');
		$util->method('getUidAndFilename')->willReturnCallback(static function ($path) {
			$parts = \explode('/', $path);
			return [$parts[1], '/' . \implode('/', \array_slice($parts, 2))];
		});
		$util->method('isSystemWideMountPoint')->willReturnCallback(static function ($path) {
			return \preg_match('#^/files/(Heim|Daten)(/|$)#', $path) === 1;
		});
		$util->method('isPathAmbiguous')->willReturnCallback(static function ($path) {
			return \preg_match('#^/files/Heim(/|$)#', $path) === 1;
		});
		$util->method('containsPersonalMount')->willReturnCallback(static function ($path) {
			return $path === '/user1/files/Projekte';
		});
		$util->method('getFormerKeyOwners')->willReturnCallback(function ($path) {
			yield from $this->formerKeyOwners[$path] ?? [];
		});
		$this->storage = new Storage(new View(), $util, $this->createMock(IUserSession::class));
	}

	protected function tearDown(): void {
		Filesystem::tearDown();
		parent::tearDown();
	}

	private function addFile(string $path, ?string $key = null): void {
		$view = new View();
		$folder = '';
		foreach (\array_slice(\explode('/', \dirname($path)), 1) as $name) {
			$folder .= '/' . $name;
			$view->is_dir($folder) || $view->mkdir($folder);
		}
		$view->touch($path);
		if ($key !== null) {
			$this->setKeys($path, $key);
		}
	}

	private function setKeys(string $path, string $key): void {
		$this->storage->setFileKey($path, 'fileKey', $key, self::MODULE);
		$this->storage->setFileKey($path, 'master.shareKey', "$key share", self::MODULE);
	}

	private function getUsualKey(string $path): string {
		return $this->storage->getFileKey($path, 'fileKey', self::MODULE);
	}

	/**
	 * Lesen wie die Verschlüsselungs-App: erst mit den üblichen Schlüsseln, dann mit den weiteren
	 */
	private function read(string $path, string $key): string {
		$attempt = function () use ($path, $key) {
			$keys = [
				$this->storage->getFileKey($path, 'fileKey', self::MODULE),
				$this->storage->getFileKey($path, 'master.shareKey', self::MODULE),
			];
			if ($keys !== [$key, "$key share"]) {
				throw new \Exception('Bad Signature');
			}
			return "content for $key";
		};
		try {
			return $attempt();
		} catch (\Exception $e) {
			return $this->storage->tryOtherFileKeys($attempt, $e);
		}
	}

	private function countKeySets(string $folder): int {
		return \count(\scandir($this->keys->getSourcePath($folder))) - 2;
	}

	public function testRenamedFileDoesNotReplaceTheKeysOfASameNamedOne() {
		$this->addFile('/user1/files/Heim/alt.txt', 'one');
		$this->addFile('/user2/files/Heim/plan.txt', 'two');

		$this->assertTrue($this->storage->copyKeys('/user1/files/Heim/alt.txt', '/user1/files/Heim/plan.txt'));
		$this->assertTrue($this->storage->removeKeys('/user1/files/Heim/alt.txt'));

		$this->assertSame('content for one', $this->read('/user1/files/Heim/plan.txt', 'one'));
		$this->assertSame('content for two', $this->read('/user2/files/Heim/plan.txt', 'two'));
		$this->assertSame('two', $this->getUsualKey('/user2/files/Heim/plan.txt'));
		$this->assertSame('one', $this->getUsualKey('/user2/files/Heim/alt.txt'));
	}

	public function testRenamingBackAndForthDoesNotPileUpKeys() {
		$this->addFile('/user1/files/Heim/alt.txt', 'one');
		$this->addFile('/user2/files/Heim/plan.txt', 'two');

		foreach ([1, 2, 3] as $ignored) {
			$this->assertTrue($this->storage->copyKeys('/user1/files/Heim/alt.txt', '/user1/files/Heim/plan.txt'));
			$this->assertTrue($this->storage->copyKeys('/user1/files/Heim/plan.txt', '/user1/files/Heim/alt.txt'));
		}

		$this->assertSame(2, $this->countKeySets('files_encryption/keys/files/Heim/plan.txt'));
		$this->assertSame(2, $this->countKeySets('files_encryption/keys/files/Heim/alt.txt'));
	}

	public function testRenamedFolderOnlyTakesTheKeysOfItsOwnFiles() {
		$this->addFile('/user1/files/Heim/Neuer Ordner/a.txt', 'one');
		$this->addFile('/user1/files/Heim/Neuer Ordner/Bilder/ü.jpg', 'picture');
		$this->addFile('/user2/files/Heim/Neuer Ordner/b.txt', 'two');

		$this->assertTrue($this->storage->copyKeys('/user1/files/Heim/Neuer Ordner', '/user1/files/Heim/Akten'));
		$this->assertTrue($this->storage->removeKeys('/user1/files/Heim/Neuer Ordner'));

		$this->assertSame('one', $this->getUsualKey('/user1/files/Heim/Akten/a.txt'));
		$this->assertSame('picture', $this->getUsualKey('/user1/files/Heim/Akten/Bilder/ü.jpg'));
		$this->assertSame('', $this->getUsualKey('/user1/files/Heim/Akten/b.txt'));
		$this->assertSame('two', $this->getUsualKey('/user2/files/Heim/Neuer Ordner/b.txt'));
	}

	public function testDeletedFileLeavesTheKeysForTheSameNamedOne() {
		$this->addFile('/user1/files/Heim/plan.txt', 'both');
		$this->addFile('/user2/files/Heim/plan.txt');

		$this->assertTrue($this->storage->removeKeys('/user1/files/Heim/plan.txt'));
		$this->assertTrue($this->storage->removeKeys('/user1/files/Heim'));

		$this->assertSame('both', $this->getUsualKey('/user2/files/Heim/plan.txt'));
	}

	/**
	 * Die Verschlüsselungs-App verpackt den Schlüssel bis 3.0.4 bei jedem Speichern neu.
	 */
	public function testRepeatedUploadsKeepOneMoreSetPerUser() {
		$this->addFile('/user1/files/Heim/plan.txt', 'two');

		foreach ([1, 2, 3] as $i) {
			foreach (['user1', 'user2'] as $user) {
				$part = "/$user/files/Heim/plan.txt.ocTransferId$i.part";
				$this->setKeys($part, "two, wrapped by $user again: $i");
				$this->assertTrue($this->storage->copyKeys($part, "/$user/files/Heim/plan.txt"));
				$this->assertTrue($this->storage->removeKeys($part));
			}
		}

		$this->assertSame('two', $this->getUsualKey('/user1/files/Heim/plan.txt'));
		$this->assertSame(3, $this->countKeySets('files_encryption/keys/files/Heim/plan.txt'));
		$this->assertSame(1, $this->countKeySets('files_encryption/keys/files/Heim'));
	}

	/**
	 * Bei gemeinsamen Speichern gehört ein Pfad zu genau einer Datei, dort verschwinden alte Schlüssel wie bisher.
	 */
	public function testUnambiguousPath() {
		$this->addFile('/user1/files/Daten/neu.txt', 'new');
		$this->addFile('/user1/files/Daten/plan.txt', 'old');

		$this->assertTrue($this->storage->copyKeys('/user1/files/Daten/neu.txt', '/user1/files/Daten/plan.txt'));
		$this->assertTrue($this->storage->removeKeys('/user1/files/Daten/neu.txt'));

		$this->assertSame('new', $this->getUsualKey('/user2/files/Daten/plan.txt'));
		$this->assertSame(1, $this->countKeySets('files_encryption/keys/files/Daten/plan.txt'));
		$this->assertSame(1, $this->countKeySets('files_encryption/keys/files/Daten'));
	}

	/**
	 * Alle Schlüssel ziehen mit, wenn die Datei auf einen anderen Speicher kommt: Sie öffnen auch ihre Fassungen.
	 */
	public function testMovedFileTakesAllKeysAlong() {
		$this->addFile('/user1/files/Heim/alt.txt', 'one');
		$this->addFile('/user2/files/Heim/plan.txt', 'two');
		$this->storage->copyKeys('/user1/files/Heim/alt.txt', '/user1/files/Heim/plan.txt');

		$this->assertTrue($this->storage->copyKeys('/user1/files/Heim/plan.txt', '/user1/files/plan.txt'));
		$this->assertSame('content for one', $this->read('/user1/files/plan.txt', 'one'));
		$this->assertSame('content for two', $this->read('/user1/files/plan.txt', 'two'));

		$this->assertTrue($this->storage->copyKeys('/user1/files/plan.txt', '/user1/files/ende.txt'));
		$this->assertTrue($this->storage->removeKeys('/user1/files/plan.txt'));
		$this->assertSame('content for one', $this->read('/user1/files/ende.txt', 'one'));
		$this->assertSame(1, $this->countKeySets('user1/files_encryption/keys/files'));
	}

	public function testRenamedFolderLeavesTheKeysOfAStorageMountedInIt() {
		$this->addFile('/user1/files/Projekte/plan.txt', 'private');
		$this->setKeys('/user1/files/Projekte/Extern/plan.txt', 'external');

		$this->assertTrue($this->storage->copyKeys('/user1/files/Projekte', '/user1/files/Archiv'));
		$this->assertTrue($this->storage->removeKeys('/user1/files/Projekte'));

		$this->assertSame('private', $this->getUsualKey('/user1/files/Archiv/plan.txt'));
		$this->assertSame('', $this->getUsualKey('/user1/files/Archiv/Extern/plan.txt'));
		$this->assertSame('external', $this->getUsualKey('/user1/files/Projekte/Extern/plan.txt'));
	}

	public function dataPathsWithOtherKeys() {
		return [
			'different file of each user' => ['/user1/files/Heim/plan.txt', 'files_encryption/keys/files/Heim', 2],
			'own file' => ['/user1/files/plan.txt', 'user1/files_encryption/keys/files', 1],
		];
	}

	/**
	 * So tauscht die Verschlüsselungs-App ab 3.0.5 Schlüssel aus, etwa wenn jemand eine Datei teilt.
	 *
	 * @dataProvider dataPathsWithOtherKeys
	 */
	public function testModuleReplacesOnlyTheUsualKeys(string $path, string $keyFolder, int $files) {
		$this->addFile('/user1/files/Heim/alt.txt', 'one');
		$this->addFile('/user2/files/Heim/plan.txt', 'two');
		$this->storage->copyKeys('/user1/files/Heim/alt.txt', '/user1/files/Heim/plan.txt');
		$this->storage->copyKeys('/user1/files/Heim/plan.txt', $path);
		$previous = $path . '.keys123.old';

		$this->assertTrue($this->storage->renameKeys($path, $previous));
		$this->setKeys($path, 'three');
		$this->assertTrue($this->storage->deleteAllFileKeys($previous));

		$this->assertSame('three', $this->getUsualKey($path));
		$this->assertSame('content for one', $this->read($path, 'one'));
		$this->assertSame('', $this->getUsualKey($previous));

		$this->assertTrue($this->storage->renameKeys($path, $previous));
		$this->setKeys($path, 'incomplete');
		$this->assertTrue($this->storage->deleteAllFileKeys($path));
		$this->assertTrue($this->storage->renameKeys($previous, $path));

		$this->assertSame('three', $this->getUsualKey($path));
		$this->assertSame('content for one', $this->read($path, 'one'));
		$this->assertSame($files, $this->countKeySets($keyFolder), 'nothing is left of the previous keys');
	}

	/**
	 * Bis 11.1.4 landeten die Schlüssel im Bereich dessen, der über eine Freigabe geschrieben hat.
	 */
	public function testKeysInTheWrongPlaceAreFoundAndCopiedToTheRightOne() {
		$path = '/user1/files/Daten/plan.txt';
		$this->formerKeyOwners[$path] = ['nobody', 'user2'];
		$this->addFile($path);
		$this->setKeys('/user2/files/privat.txt', 'misplaced');
		$this->keys->mkdir('user2/files_encryption/keys/files/Daten');
		$this->keys->rename('user2/files_encryption/keys/files/privat.txt', 'user2/files_encryption/keys/files/Daten/plan.txt');

		$this->assertSame('', $this->getUsualKey($path));
		$this->assertSame('content for misplaced', $this->read($path, 'misplaced'));
		$this->assertSame('misplaced', $this->getUsualKey($path));
		$this->assertTrue($this->keys->is_dir('user2/files_encryption/keys/files/Daten/plan.txt/' . self::MODULE));
	}

	public function testRenamedFileTakesMisplacedKeysAlong() {
		$this->formerKeyOwners['/user1/files/Datenblatt'] = [null];
		$this->addFile('/user1/files/Datenblatt/plan.txt');
		$this->setKeys('/user1/files/Daten/plan.txt', 'misplaced');
		$this->keys->rename('files_encryption/keys/files/Daten', 'files_encryption/keys/files/Datenblatt');

		$this->assertTrue($this->storage->copyKeys('/user1/files/Datenblatt', '/user1/files/Blatt'));

		$this->assertSame('misplaced', $this->getUsualKey('/user1/files/Blatt/plan.txt'));
	}

	public function testWithoutAMatchingKeyTheErrorIsTheOriginalOne() {
		$this->addFile('/user1/files/Heim/alt.txt', 'one');
		$this->addFile('/user2/files/Heim/plan.txt', 'two');
		$this->storage->copyKeys('/user1/files/Heim/alt.txt', '/user1/files/Heim/plan.txt');

		$reason = new \Exception('Bad Signature');
		$attempts = 0;
		try {
			$this->storage->tryOtherFileKeys(function () use (&$attempts) {
				$attempts++;
				$this->getUsualKey('/user1/files/Heim/plan.txt');
				throw new \Exception('does not fit either');
			}, $reason);
			$this->fail('There is no matching key');
		} catch (\Exception $e) {
			$this->assertSame($reason, $e);
		}
		$this->assertSame(2, $attempts, 'one to find out the path, one for the only other set');
		$this->assertSame('two', $this->getUsualKey('/user1/files/Heim/plan.txt'));
	}

	public function testKeysFollowTheNewNameOfAStorage() {
		$this->addFile('/user1/files/Daten/plan.txt', 'one');
		$this->addFile('/user1/files/Daten/Akten/a.txt', 'two');
		$this->setKeys('/user1/files/Extern/plan.txt', 'three');

		$this->assertTrue($this->storage->copyMountPointKeys(null, '/Daten', '/Heim'));
		$this->assertTrue($this->storage->copyMountPointKeys(null, '/Daten', '/Daten/Akten'));
		$this->assertTrue($this->storage->copyMountPointKeys('user1', '/Extern', '/Projekte/Extern'));
		$this->assertTrue($this->storage->copyMountPointKeys('user1', '/missing', '/new'));

		$this->assertSame('one', $this->getUsualKey('/user1/files/Heim/plan.txt'));
		$this->assertSame('two', $this->getUsualKey('/user1/files/Heim/Akten/a.txt'));
		$this->assertSame('one', $this->getUsualKey('/user1/files/Daten/Akten/plan.txt'));
		$this->assertSame('three', $this->getUsualKey('/user1/files/Projekte/Extern/plan.txt'));
		$this->assertSame('one', $this->getUsualKey('/user1/files/Daten/plan.txt'));
	}
}
