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

namespace Test\Files\Storage\Wrapper;

use OC\Encryption\File;
use OC\Encryption\Keys\Storage as KeyStorage;
use OC\Encryption\Manager as EncryptionManager;
use OC\Encryption\Update;
use OC\Encryption\Util;
use OC\Files\Filesystem;
use OC\Files\Mount\MountPoint;
use OC\Files\Storage\Temporary;
use OC\Files\Storage\Wrapper\Encryption;
use OC\Files\View;
use OC\Group\Manager as GroupManager;
use OC\Memcache\ArrayCache;
use OC\User\Manager as UserManager;
use OCP\Encryption\IEncryptionModule;
use OCP\IConfig;
use OCP\ILogger;
use OCP\IUserSession;
use Test\TestCase;

/**
 * Hülle, Strom und Schlüsselablage zusammen: Bleibt jede Datei lesbar, auch wenn zwei Benutzer ein Laufwerk „Heim“
 * haben und alle Schlüssel darauf an derselben Stelle liegen?
 *
 * @group DB
 *
 * @package Test\Files\Storage\Wrapper
 */
class EncryptionKeysTest extends TestCase {
	/** Schlüssel einer Datei, aus dem Pfad gebildet, unter dem sie entstanden ist */
	private const KEY = 'key of %s at %s';

	/** @var KeyStorage */
	private $keyStorage;

	/** @var Util */
	private $util;

	/** @var Temporary[] Laufwerke der Benutzer */
	private $drives;

	/** @var Encryption[] dieselben mit Verschlüsselung */
	private $storages;

	/** @var bool Steht derselbe Pfad bei jedem Benutzer für eine andere Datei? */
	private $isAmbiguous = true;

	/** @var array Benutzer, in deren Bereich noch Schlüssel liegen können */
	private $formerKeyOwners = [];

	/** @var bool */
	private $isSigned = true;

	/** @var bool lehnt das Modul eine Datei ohne Schlüssel schon beim Öffnen ab? */
	private $isStrict = false;

	protected function setUp(): void {
		parent::setUp();
		$config = $this->createMock(IConfig::class);
		$config->method('getAppValue')->willReturnCallback(static function ($app, $key, $default) {
			return $key === 'encryption_key_storage_root' ? '/schluessel' : $default;
		});
		$this->util = $this->getMockBuilder(Util::class)
			->setMethods(['getUidAndFilename', 'isSystemWideMountPoint', 'isPathAmbiguous', 'containsPersonalMount', 'getFormerKeyOwners'])
			->setConstructorArgs([new View(), $this->createMock(UserManager::class), $this->createMock(GroupManager::class), $config])
			->getMock();
		$this->util->method('getUidAndFilename')->willReturnCallback(static function ($path) {
			$parts = \explode('/', $path);
			return [$parts[1], '/' . \implode('/', \array_slice($parts, 2))];
		});
		$this->util->method('isSystemWideMountPoint')->willReturn(true);
		$this->util->method('isPathAmbiguous')->willReturnCallback(function () {
			return $this->isAmbiguous;
		});
		$this->util->method('containsPersonalMount')->willReturn(false);
		$this->util->method('getFormerKeyOwners')->willReturnCallback(function () {
			yield from $this->formerKeyOwners;
		});

		Filesystem::mount(new Temporary([]), [], '/schluessel/');
		$this->keyStorage = new KeyStorage(new View(), $this->util, $this->createMock(IUserSession::class));
		foreach (['anna', 'bernd'] as $user) {
			$this->drives[$user] = new class([]) extends Temporary {
				public $refusedOperation = '';
				public $remainingFiles = PHP_INT_MAX;
				public function fopen($path, $mode) {
					return $mode[0] === 'w' && $this->remainingFiles-- <= 0 ? false : parent::fopen($path, $mode);
				}
				public function rename($path1, $path2) {
					return $this->refusedOperation !== 'rename' && parent::rename($path1, $path2);
				}
				public function unlink($path) {
					return $this->refusedOperation !== 'unlink' && parent::unlink($path);
				}
				public function rmdir($path) {
					return $this->refusedOperation !== 'rmdir' && parent::rmdir($path);
				}
			};
			$this->storages[$user] = $this->encrypt($user, $this->drives[$user]);
			Filesystem::mount($this->storages[$user], [], "/$user/files/Heim/");
		}
	}

	protected function tearDown(): void {
		Filesystem::tearDown();
		parent::tearDown();
	}

	private function encrypt(string $user, Temporary $drive): Encryption {
		$manager = $this->createMock(EncryptionManager::class);
		$manager->method('isEnabled')->willReturn(true);
		// jeder Strom bekommt sein eigenes Modul, beim Kopieren sind zwei zugleich offen
		$manager->method('getEncryptionModule')->willReturnCallback(function () use ($user) {
			return $this->createModule($user);
		});
		$file = $this->createMock(File::class);
		$file->method('getAccessList')->willReturn([]);
		$mount = $this->createMock(MountPoint::class);
		$mount->method('getOption')->willReturn(true);
		return new Encryption(
			['storage' => $drive, 'mountPoint' => "/$user/files/Heim/", 'mount' => $mount],
			$manager,
			$this->util,
			$this->createMock(ILogger::class),
			$file,
			$user,
			$this->keyStorage,
			$this->createMock(Update::class),
			Filesystem::getMountManager(),
			new ArrayCache()
		);
	}

	/**
	 * „Verschlüsselt“ wird, indem Fassungsnummer und Schlüssel vor jedem Block stehen.
	 */
	private function createModule(string $user): IEncryptionModule {
		$module = $this->createMock(IEncryptionModule::class);
		$module->method('getId')->willReturn(Util::ID);
		$module->method('shouldEncrypt')->willReturn(true);
		$module->method('getUnencryptedBlockSize')->willReturn(8000);
		$key = $path = '';
		$version = 0;
		$isWriting = false;
		$module->method('begin')->willReturnCallback(function ($file, $uid, $mode, $header, $accessList, $source) use (&$key, &$path, &$version, &$isWriting, $user) {
			// Fassungen haben den Schlüssel ihrer Datei
			$path = \preg_replace('#/files_versions/(.+)\.v\d+$#', '/$1', $file);
			$key = $this->keyStorage->getFileKey($path, 'fileKey', Util::ID);
			$isWriting = $mode[0] === 'w';
			$info = (new View())->getFileInfo($source ?? \OC_Util::stripPartialFileExtension($file));
			$version = ($info === false ? 0 : $info->getEncryptedVersion()) + (int)$isWriting;
			if ($key === '' && $isWriting) {
				$key = \sprintf(self::KEY, $user, $path);
			} elseif ($key === '' && $this->isStrict) {
				throw new \Exception('Cannot decrypt an empty key');
			}
			return $this->isSigned ? ['signed' => 'true'] : [];
		});
		$module->method('encrypt')->willReturnCallback(static function ($data) use (&$key, &$version) {
			return \str_pad("$version $key", 192) . $data;
		});
		$module->method('decrypt')->willReturnCallback(static function ($data) use (&$key, &$version) {
			if ($key === '' || \rtrim(\substr($data, 0, 192)) !== "$version $key") {
				throw new \Exception('Bad Signature');
			}
			return \substr($data, 192);
		});
		$module->method('end')->willReturnCallback(function () use (&$key, &$path, &$version, &$isWriting) {
			if ($isWriting && $this->keyStorage->getFileKey($path, 'fileKey', Util::ID) !== $key) {
				$this->keyStorage->setFileKey($path, 'fileKey', $key, Util::ID);
			}
			$info = $isWriting ? (new View())->getFileInfo($path) : false;
			if ($info !== false) {
				$info->getStorage()->getCache()->update($info->getId(), ['encrypted' => $version, 'encryptedVersion' => $version]);
			}
			return '';
		});
		$module->method('isReadable')->willReturnCallback(function ($path) {
			return $this->keyStorage->getFileKey($path, 'fileKey', Util::ID) !== '';
		});
		return $module;
	}

	private function assertReadable(string $expected, string $user, string $path): void {
		// Wie eine spätere Anfrage: Die unverschlüsselte Größe steht im Dateicache
		$this->storages[$user]->getScanner()->scan('');
		$storage = $this->encrypt($user, $this->drives[$user]);
		$this->assertTrue($storage->isReadable($path));
		$this->assertSame($expected, $storage->file_get_contents($path));
	}

	public function testRenamedFileAndTheOneOfAnotherUserStayReadable() {
		$ofAnna = \str_repeat("Annas Inhalt\n", 2000);
		$this->storages['anna']->file_put_contents('alt.txt', $ofAnna);
		$this->storages['bernd']->file_put_contents('plan.txt', 'Bernds Inhalt');
		$this->storages['bernd']->file_put_contents('alt.txt', 'Bernds alter Inhalt');

		$this->assertTrue($this->storages['anna']->rename('alt.txt', 'plan.txt'));

		$this->assertReadable($ofAnna, 'anna', 'plan.txt');
		$this->assertReadable('Bernds Inhalt', 'bernd', 'plan.txt');
		$this->assertReadable('Bernds alter Inhalt', 'bernd', 'alt.txt');

		$this->assertTrue($this->storages['anna']->unlink('plan.txt'));
		$this->assertReadable('Bernds Inhalt', 'bernd', 'plan.txt');
	}

	private function save(string $path, int $times): void {
		for ($i = 1; $i <= $times; $i++) {
			(new View())->file_put_contents($path, "$path, Stand $i");
		}
	}

	/**
	 * Jede Datei hat ihre eigene Fassungsnummer, die Kopie übernimmt nicht die der Quelle.
	 */
	public function testCopiesOfAFileSavedSeveralTimesAreReadable() {
		$this->isAmbiguous = false;
		$this->save('/anna/files/Heim/plan.txt', 3);
		$this->save('/anna/files/Heim/alt.txt', 2);

		foreach (['/anna/files/Heim/neu.txt', '/anna/files/Heim/alt.txt', '/bernd/files/Heim/neu.txt'] as $target) {
			$this->assertTrue((new View())->copy('/anna/files/Heim/plan.txt', $target));
		}

		$this->assertReadable('/anna/files/Heim/plan.txt, Stand 3', 'anna', 'neu.txt');
		$this->assertReadable('/anna/files/Heim/plan.txt, Stand 3', 'anna', 'alt.txt');
		$this->assertReadable('/anna/files/Heim/plan.txt, Stand 3', 'bernd', 'neu.txt');
	}

	public function dataFolderOperations() {
		return [
			'copied' => ['copy', 'anna'],
			'copied to another storage' => ['copy', 'bernd'],
			'moved' => ['rename', 'anna'],
			'moved to another storage' => ['rename', 'bernd'],
		];
	}

	/**
	 * Unterordner einer Kopie nahm erst eine spätere Anfrage in das Dateiverzeichnis auf, und die weiß nicht
	 * mehr, wie die Dateien darin verschlüsselt sind. Bei den Fassungen galt das schon für die oberste Ebene.
	 *
	 * @dataProvider dataFolderOperations
	 */
	public function testFolderIsReadableIncludingSubfoldersAndVersions(string $operation, string $user) {
		$this->isAmbiguous = false;
		$view = new View();
		$home = '/anna/files/Heim';
		foreach (['Projekt', 'Projekt/Unter', 'files_versions', 'files_versions/Projekt', 'files_versions/Projekt/Unter'] as $folder) {
			$view->mkdir("$home/$folder");
		}
		foreach (['Projekt/a.txt', 'Projekt/Unter/b.txt'] as $file) {
			$this->save("$home/$file", 3);
			$this->assertTrue($view->copy("$home/$file", "$home/files_versions/$file.v1"));
			$this->save("$home/$file", 2);
		}
		$this->storages['bernd']->mkdir('files_versions');
		$this->storages['bernd']->getScanner()->scan('');

		$target = "/$user/files/Heim";
		$this->withEncryptionModule(function () use ($view, $operation, $home, $target) {
			$this->assertTrue((bool)$view->$operation("$home/Projekt", "$target/Ziel"));
			$this->assertTrue((bool)$view->$operation("$home/files_versions/Projekt", "$target/files_versions/Ziel"));
		});

		// eine spätere Anfrage
		$this->storages[$user] = $this->encrypt($user, $this->drives[$user]);
		foreach (['a.txt', 'Unter/b.txt'] as $file) {
			$this->assertReadable("$home/Projekt/$file, Stand 2", $user, "Ziel/$file");
			$this->assertReadable("$home/Projekt/$file, Stand 3", $user, "files_versions/Ziel/$file.v1");
		}
	}

	/**
	 * @return mixed
	 */
	private function withEncryptionModule(callable $callback) {
		$manager = $this->createMock(EncryptionManager::class);
		$manager->method('getEncryptionModules')->willReturn([Util::ID => []]);
		$this->overwriteService('EncryptionManager', $manager);
		try {
			return $callback();
		} finally {
			$this->restoreService('EncryptionManager');
		}
	}

	public function dataIncompleteMoves() {
		return [
			'the last file does not fit' => ['bernd', 'remainingFiles', 2, false],
			'the original cannot be deleted' => ['anna', 'refusedOperation', 'rmdir', true],
		];
	}

	/**
	 * Mit welcher Nummer eine Datei am Ziel unterschrieben ist, gilt für das Original nicht: Bricht das Verschieben
	 * ab, liegt es unverändert am alten Platz.
	 *
	 * @dataProvider dataIncompleteMoves
	 */
	public function testFilesStayReadableIfTheirFolderCannotBeMoved(string $user, string $property, $value, bool $isAtTarget) {
		$this->isAmbiguous = false;
		$view = new View();
		$view->mkdir('/anna/files/Heim/Projekt');
		$view->mkdir('/anna/files/Heim/Projekt/Unter');
		$files = ['a.txt', 'b.txt', 'Unter/c.txt'];
		foreach ($files as $file) {
			$this->save("/anna/files/Heim/Projekt/$file", 3);
		}
		$this->drives[$user]->$property = $value;

		$this->assertFalse($this->withEncryptionModule(static function () use ($view) {
			return $view->rename('/anna/files/Heim/Projekt', '/bernd/files/Heim/Ziel');
		}));

		$this->assertSame($isAtTarget, $this->storages['bernd']->file_exists('Ziel'));
		// eine spätere Anfrage
		$this->storages['bernd'] = $this->encrypt('bernd', $this->drives['bernd']);
		foreach ($files as $file) {
			$this->assertReadable("/anna/files/Heim/Projekt/$file, Stand 3", 'anna', "Projekt/$file");
			if ($isAtTarget) {
				$this->assertReadable("/anna/files/Heim/Projekt/$file, Stand 3", 'bernd', "Ziel/$file");
			}
		}
	}

	public function dataTrashAttempts() {
		return [
			'original is deleted at once' => [false],
			'original is deleted at the second attempt' => [true],
		];
	}

	/**
	 * Wie Trashbin::move2trash(), wenn ein Empfänger etwas auf dem externen Speicher eines anderen löscht.
	 *
	 * @dataProvider dataTrashAttempts
	 */
	public function testFileMovedToTheTrashOfAnotherUserIsReadable(bool $isSecondAttempt) {
		$this->isAmbiguous = false;
		$this->save('/anna/files/Heim/plan.txt', 3);
		$trash = $this->storages['bernd'];
		$trash->mkdir('files_trashbin');
		$trash->getScanner()->scan('');
		$this->drives['anna']->refusedOperation = $isSecondAttempt ? 'unlink' : '';

		$this->assertSame(!$isSecondAttempt, $trash->moveFromStorage($this->storages['anna'], 'plan.txt', 'files_trashbin/plan.txt.d1'));
		if ($isSecondAttempt) {
			$this->drives['anna']->refusedOperation = '';
			$this->assertTrue($this->storages['anna']->unlink('plan.txt'));
			$trash->updateMovedFiles($this->storages['anna']);
		}
		$trash->getUpdater()->renameFromStorage($this->storages['anna'], 'plan.txt', 'files_trashbin/plan.txt.d1');

		$this->assertReadable('/anna/files/Heim/plan.txt, Stand 3', 'bernd', 'files_trashbin/plan.txt.d1');
	}

	public function testRemovedFolderLeavesTheSameNamedOneReadable() {
		foreach ($this->storages as $user => $storage) {
			$storage->mkdir('Neuer Ordner');
			$storage->file_put_contents('Neuer Ordner/plan.txt', "Inhalt von $user");
		}

		$this->storages['anna']->unlink('Neuer Ordner/plan.txt');
		$this->assertTrue($this->storages['anna']->rmdir('Neuer Ordner'));

		$this->assertReadable('Inhalt von bernd', 'bernd', 'Neuer Ordner/plan.txt');
	}

	public function dataRefusedOperations() {
		return [
			'upload over an existing file' => ['rename', ['plan.txt.ocTransferId1.part', 'plan.txt']],
			'rename' => ['rename', ['plan.txt', 'neu.txt']],
			'delete' => ['unlink', ['plan.txt']],
		];
	}

	/**
	 * Auf Windows-Freigaben alltäglich: Die Datei ist gerade auf einem anderen Rechner geöffnet.
	 *
	 * @dataProvider dataRefusedOperations
	 */
	public function testFileKeepsItsKeysIfTheStorageRefuses(string $operation, array $arguments) {
		$this->isAmbiguous = false;
		$storage = $this->storages['anna'];
		$storage->file_put_contents('plan.txt', 'Inhalt');
		$storage->file_put_contents('plan.txt.ocTransferId1.part', 'neuer Inhalt');
		$this->drives['anna']->refusedOperation = $operation;

		$this->assertFalse($storage->$operation(...$arguments));

		$this->assertReadable('Inhalt', 'anna', 'plan.txt');
		$this->assertSame('', $this->keyStorage->getFileKey('/anna/files/Heim/neu.txt', 'fileKey', Util::ID));

		$this->drives['anna']->refusedOperation = '';
		$this->assertTrue($storage->unlink('plan.txt'));
		$this->assertSame('', $this->keyStorage->getFileKey('/anna/files/Heim/plan.txt', 'fileKey', Util::ID));
	}

	private function misplaceKeys(string $content): void {
		$this->storages['anna']->file_put_contents('plan.txt', $content);
		$this->storages['anna']->getScanner()->scan('');
		$this->assertTrue((new View())->rename('/schluessel/files_encryption', '/schluessel/bernd'));
		(new View('/schluessel'))->mkdir('files_encryption');
		(new View('/schluessel/bernd'))->mkdir('files_encryption');
		(new View('/schluessel/bernd'))->rename('keys', 'files_encryption/keys');
		$this->keyStorage = new KeyStorage(new View(), $this->util, $this->createMock(IUserSession::class));
	}

	public function dataModules() {
		return [
			'fails when reading' => [false],
			'fails when opening the file' => [true],
		];
	}

	/**
	 * @dataProvider dataModules
	 */
	public function testKeysInAnotherPlaceAreFound(bool $isStrict) {
		$content = \str_repeat("Annas Inhalt\n", 2000);
		$this->misplaceKeys($content);
		$this->isStrict = $isStrict;
		$this->formerKeyOwners = ['anna', 'bernd'];

		$this->assertReadable($content, 'anna', 'plan.txt');
		$this->formerKeyOwners = [];
		$this->assertReadable($content, 'anna', 'plan.txt');
	}

	/**
	 * Der Dateicache kennt bei einer neu gefundenen Datei nur die verschlüsselte Größe.
	 */
	public function testSizeIsCalculatedWithTheKeysInAnotherPlace() {
		$this->misplaceKeys(\str_repeat('x', 8010));
		$this->formerKeyOwners = ['bernd'];
		$storage = $this->encrypt('anna', $this->drives['anna']);
		$encryptedSize = $this->drives['anna']->filesize('plan.txt');
		$storage->getCache()->put('plan.txt', ['size' => $encryptedSize, 'encrypted' => 1, 'mtime' => 1, 'mimetype' => 'text/plain']);

		$this->assertEquals(8010, $storage->filesize('plan.txt'));
	}

	public function dataErrors() {
		return [
			'no key anywhere' => [true, []],
			// ohne Signatur gibt das Modul mit falschem Schlüssel Unsinn zurück, statt es zu merken
			'content without signature' => [false, ['bernd']],
		];
	}

	/**
	 * @dataProvider dataErrors
	 */
	public function testFileWithoutUsableKeysIsAnError(bool $isSigned, array $formerKeyOwners) {
		$this->isSigned = $isSigned;
		$this->misplaceKeys('Annas Inhalt');
		$this->formerKeyOwners = $formerKeyOwners;
		$storage = $this->encrypt('anna', $this->drives['anna']);

		$this->assertFalse($storage->isReadable('plan.txt'));
		$this->expectExceptionMessage('Bad Signature');
		$storage->file_get_contents('plan.txt');
	}
}
