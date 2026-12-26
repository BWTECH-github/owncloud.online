<?php
/**
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Audit 05.12.2026: Verschieben/Kopieren überschreibt kein vorhandenes Ziel,
 * Verschieben braucht das Löschrecht und holt nichts aus Freigaben ohne
 * Download heraus, kein Admin sperrt sich selbst aus, Aufrufgrenzen je Konto,
 * keine Geheimnisse im Protokoll.
 *
 * OP-366 (24.12.2026): files_write und files_mkdir legen nur dort etwas an, wo
 * der Zielordner das Erstellen-Recht hat.
 *
 * OP-383 (26.12.2026): Was per WebDAV gesperrt ist (LOCK), ändert kein
 * Schreibwerkzeug - die Datei selbst, alles unter einem mit Tiefe infinity
 * gesperrten Ordner und, beim Verschieben und Löschen, ein Ordner mit
 * gesperrtem Inhalt.
 *
 * 26.12.2026: Info-Meldungen des SDK, die die ganze Anfrage als Text tragen,
 * kommen nicht ins Protokoll; Fehler weiterhin, mit geschwärzten Argumenten.
 *
 * Aufruf: php apps/oco_mcp/tests/safety_test.php
 */

declare(strict_types=1);

namespace OCP\Files {
	interface Node {
	}
	interface Folder extends Node {
	}
	interface File extends Node {
	}
	interface IRootFolder {
	}
	class NotFoundException extends \Exception {
	}
	class FileInfo {
		public const TYPE_FOLDER = 'dir';
		public const TYPE_FILE = 'file';
	}
}

namespace OCP {
	interface IUser {
	}
	interface IUserManager {
	}
	interface IGroup {
	}
	interface IGroupManager {
	}
	interface ILogger {
	}
	interface IMemcache {
	}
}

namespace Psr\Log {
	interface LoggerInterface {
	}
}

namespace {
	require_once __DIR__ . '/../vendor/autoload.php';
	require_once __DIR__ . '/../lib/Tools/PathHelper.php';
	require_once __DIR__ . '/../lib/Tools/WriteGuard.php';
	require_once __DIR__ . '/../lib/Tools/DownloadGuard.php';
	require_once __DIR__ . '/../lib/Tools/LockGuard.php';
	require_once __DIR__ . '/../lib/Tools/FilesTool.php';
	require_once __DIR__ . '/../lib/Tools/UsersTool.php';
	require_once __DIR__ . '/../lib/Tools/GroupsTool.php';
	require_once __DIR__ . '/../lib/Security/CallLimiter.php';
	require_once __DIR__ . '/../lib/Mcp/LogAdapter.php';

	use OCA\OcoMcp\Mcp\LogAdapter;
	use OCA\OcoMcp\Security\CallLimiter;
	use OCA\OcoMcp\Tools\DownloadGuard;
	use OCA\OcoMcp\Tools\FilesTool;
	use OCA\OcoMcp\Tools\GroupsTool;
	use OCA\OcoMcp\Tools\UsersTool;

	$failures = [];

	function check(string $label, bool $ok): void {
		global $failures;
		if (!$ok) {
			$failures[] = $label;
		}
	}

	function refuses(callable $fn): bool {
		try {
			$fn();
		} catch (\Mcp\Exception\ToolCallException $e) {
			return true;
		} catch (\Throwable $e) {
			return false;
		}
		return false;
	}

	final class Speicher {
		/** @var array<string, int> WebDAV-Sperren: interner Pfad → Tiefe (0 oder -1 für infinity) */
		public array $sperren = [];

		public function __construct(public ?object $share = null) {
		}

		public function instanceOfStorage($class) {
			if ($class === 'OCP\Files\Storage\IPersistentLockingStorage') {
				return true;
			}
			return $this->share !== null && $class === 'OCA\Files_Sharing\SharedStorage';
		}

		public function getShare() {
			return $this->share;
		}

		/**
		 * Wie der Kern (LockMapper::getLocksByPath): die Sperre am Pfad selbst,
		 * Sperren an Ordnern darüber nur mit Tiefe infinity, Sperren darunter
		 * nur auf Wunsch.
		 */
		public function getLocks($internalPath, $returnChildLocks = false) {
			$internalPath = \rtrim($internalPath, '/');
			$treffer = [];
			foreach ($this->sperren as $pfad => $tiefe) {
				if ($pfad === $internalPath
					|| ($tiefe !== 0 && \str_starts_with($internalPath, $pfad . '/'))
					|| ($returnChildLocks && \str_starts_with($pfad, $internalPath . '/'))
				) {
					$treffer[] = $pfad;
				}
			}
			return $treffer;
		}
	}

	final class Freigabe {
		public function __construct(private int $id, private ?bool $download) {
		}

		public function getId() {
			return $this->id;
		}

		public function getAttributes() {
			$d = $this->download;
			return new class($d) {
				public function __construct(private ?bool $d) {
				}

				public function getAttribute($scope, $key) {
					return ($scope === 'permissions' && $key === 'download') ? $this->d : null;
				}
			};
		}
	}

	/** Gemeinsamer Baum: Pfad (relativ, mit /) → Knoten */
	final class Baum {
		/** @var array<string, Knoten> */
		public static array $knoten = [];
		/** @var list<string> */
		public static array $protokoll = [];
	}

	abstract class Knoten {
		public function __construct(
			public string $pfad,
			public Speicher $speicher,
			public string $intern = 'x',
			public bool $loeschbar = true,
			public bool $aenderbar = true,
			public bool $erstellbar = true,
		) {
			Baum::$knoten[$pfad] = $this;
		}

		public function getPath() {
			return '/alice/files' . ($this->pfad === '/' ? '' : $this->pfad);
		}

		public function getInternalPath() {
			return $this->intern;
		}

		public function getStorage() {
			return $this->speicher;
		}

		public function getName() {
			return \basename($this->pfad);
		}

		public function getId() {
			return \crc32($this->pfad);
		}

		public function getSize() {
			return 1;
		}

		public function getMTime() {
			return 0;
		}

		public function getPermissions() {
			return 31;
		}

		public function isDeletable() {
			return $this->loeschbar;
		}

		public function isUpdateable() {
			return $this->aenderbar;
		}

		public function getParent() {
			$d = \dirname($this->pfad);
			return Baum::$knoten[$d === '\\' || $d === '.' ? '/' : $d];
		}

		public function move($ziel) {
			$rel = \substr($ziel, \strlen('/alice/files'));
			Baum::$protokoll[] = 'move ' . $this->pfad . ' -> ' . $rel;
			unset(Baum::$knoten[$this->pfad]);
			$this->pfad = $rel;
			Baum::$knoten[$rel] = $this;
		}

		public function copy($ziel) {
			$rel = \substr($ziel, \strlen('/alice/files'));
			Baum::$protokoll[] = 'copy ' . $this->pfad . ' -> ' . $rel;
			$neu = clone $this;
			$neu->pfad = $rel;
			Baum::$knoten[$rel] = $neu;
		}

		public function delete() {
			Baum::$protokoll[] = 'delete ' . $this->pfad;
			unset(Baum::$knoten[$this->pfad]);
		}
	}

	final class Datei extends Knoten implements \OCP\Files\File {
		public function getType() {
			return \OCP\Files\FileInfo::TYPE_FILE;
		}

		public function getMimetype() {
			return 'text/plain';
		}

		/** Wie der Kern: putContent() verlangt das Änderungsrecht an der Datei. */
		public function putContent($data) {
			if (!$this->aenderbar) {
				throw new \RuntimeException('No update permission');
			}
			Baum::$protokoll[] = 'put ' . $this->pfad . ' = ' . $data;
		}
	}

	final class Ordner extends Knoten implements \OCP\Files\Folder {
		public function getType() {
			return \OCP\Files\FileInfo::TYPE_FOLDER;
		}

		public function getMimetype() {
			return 'httpd/unix-directory';
		}

		public function getFullPath($path) {
			return '/alice/files' . $path;
		}

		public function get($path) {
			if (isset(Baum::$knoten[$path])) {
				return Baum::$knoten[$path];
			}
			throw new \OCP\Files\NotFoundException('kein Knoten');
		}

		public function nodeExists($path) {
			return isset(Baum::$knoten[$path]);
		}

		public function search($q) {
			return [];
		}

		public function isCreatable() {
			return $this->erstellbar;
		}

		/**
		 * Wie der Kern (Node\Folder): Geprüft wird nur das Recht dieses Ordners,
		 * angelegt wird am übergebenen Pfad darunter - auch über mehrere Ebenen.
		 * Der neue Knoten erbt die Rechte des Ordners, in dem er entsteht.
		 */
		private function anlegen(string $path, string $klasse): Knoten {
			if (!$this->erstellbar) {
				throw new \RuntimeException('No create permission');
			}
			$rel = \rtrim($this->pfad, '/') . '/' . \ltrim($path, '/');
			$d = \dirname($rel);
			$eltern = Baum::$knoten[$d === '\\' || $d === '.' ? '/' : $d] ?? $this;
			Baum::$protokoll[] = ($klasse === Datei::class ? 'newFile ' : 'newFolder ') . $rel;
			return new $klasse($rel, $eltern->speicher, 'x', $eltern->loeschbar, $eltern->aenderbar, $eltern->erstellbar);
		}

		public function newFile($path) {
			return $this->anlegen($path, Datei::class);
		}

		public function newFolder($path) {
			return $this->anlegen($path, Ordner::class);
		}
	}

	$eigen = new Speicher();
	$nurAnsehen = new Speicher(new Freigabe(7, false));
	$root = new Ordner('/', $eigen, '');
	new Ordner('/Projekte', $eigen);
	new Datei('/Notiz.txt', $eigen);
	new Datei('/Projekte/Plan.txt', $eigen);
	new Datei('/Gesperrt.txt', $eigen, 'x', false, true);
	new Ordner('/Ansehen', $nurAnsehen, '');
	new Datei('/Ansehen/Plan.docx', $nurAnsehen, 'Plan.docx');
	new Ordner('/Ansehen/Unter', $nurAnsehen, 'Unter');
	DownloadGuard::$mountStorages = static fn (string $p): array => [];

	$rootFolder = new class($root) implements \OCP\Files\IRootFolder {
		public function __construct(private Ordner $root) {
		}

		public function getUserFolder($uid) {
			return $this->root;
		}
	};
	$files = new FilesTool($rootFolder, 'alice', true);

	// 1. Vorhandenes Ziel bleibt unangetastet
	check('move auf vorhandenen Ordner wird abgewiesen', refuses(static fn () => $files->move('/Notiz.txt', '/Projekte')) && Baum::$protokoll === []);
	check('copy auf vorhandene Datei wird abgewiesen', refuses(static fn () => $files->copy('/Notiz.txt', '/Projekte/Plan.txt')) && Baum::$protokoll === []);
	$files->move('/Notiz.txt', '/Projekte/Notiz.txt');
	check('move in freien Zielnamen geht', \end(Baum::$protokoll) === 'move /Notiz.txt -> /Projekte/Notiz.txt');
	$files->copy('/Projekte/Plan.txt', '/Plan-Kopie.txt');
	check('copy in freien Zielnamen geht', \end(Baum::$protokoll) === 'copy /Projekte/Plan.txt -> /Plan-Kopie.txt');

	// 2. Verschieben braucht das Löschrecht (anderer Ordner) bzw. Änderungsrecht (Umbenennen)
	check('move ohne Löschrecht in anderen Ordner wird abgewiesen', refuses(static fn () => $files->move('/Gesperrt.txt', '/Projekte/Gesperrt.txt')));
	$files->move('/Gesperrt.txt', '/Umbenannt.txt');
	check('Umbenennen im selben Ordner geht mit Änderungsrecht', \end(Baum::$protokoll) === 'move /Gesperrt.txt -> /Umbenannt.txt');
	check('Zielordner muss existieren', refuses(static fn () => $files->move('/Umbenannt.txt', '/Fehlt/Datei.txt')));

	// 3. Freigabe ohne Download: nicht hinaus, innerhalb ja, Einhängepunkt ja
	check('move aus Freigabe ohne Download hinaus wird abgewiesen', refuses(static fn () => $files->move('/Ansehen/Plan.docx', '/Plan.docx')));
	$files->move('/Ansehen/Plan.docx', '/Ansehen/Unter/Plan.docx');
	check('move innerhalb derselben Freigabe geht', \end(Baum::$protokoll) === 'move /Ansehen/Plan.docx -> /Ansehen/Unter/Plan.docx');
	$files->move('/Ansehen', '/Projekte/Ansehen');
	check('Einhängepunkt der Freigabe darf wandern', \end(Baum::$protokoll) === 'move /Ansehen -> /Projekte/Ansehen');

	// 4. Suche mit einem Zeichen
	check('Suche mit einem Zeichen wird abgewiesen', refuses(static fn () => $files->search('e')));
	check('Suche mit zwei Zeichen geht', !refuses(static fn () => $files->search('ab')));

	// 5. Keine Selbstaussperrung
	final class Konto implements \OCP\IUser {
		public bool $aktiv = true;

		public function __construct(private string $uid) {
		}

		public function getUID() {
			return $this->uid;
		}

		public function setEnabled($e) {
			$this->aktiv = (bool)$e;
		}

		public function isEnabled() {
			return $this->aktiv;
		}

		public function getDisplayName() {
			return $this->uid;
		}

		public function getEMailAddress() {
			return null;
		}

		public function getLastLogin() {
			return 0;
		}

		public function getQuota() {
			return 'none';
		}
	}
	$konten = ['alice' => new Konto('alice'), 'bob' => new Konto('bob'), 'carl' => new Konto('carl')];
	$userManager = new class($konten) implements \OCP\IUserManager {
		public function __construct(private array $k) {
		}

		public function get($uid) {
			return $this->k[$uid] ?? null;
		}
	};
	$adminGruppe = new class(['alice', 'bob']) implements \OCP\IGroup {
		public array $entfernt = [];

		public function __construct(public array $mitglieder) {
		}

		public function inGroup($u) {
			return \in_array($u->getUID(), $this->mitglieder, true);
		}

		public function count($s = '') {
			return \count($this->mitglieder);
		}

		public function removeUser($u) {
			$this->entfernt[] = $u->getUID();
			$this->mitglieder = \array_values(\array_diff($this->mitglieder, [$u->getUID()]));
		}
	};
	$groupManager = new class($adminGruppe) implements \OCP\IGroupManager {
		public function __construct(private object $admin) {
		}

		public function get($gid) {
			return $gid === 'admin' ? $this->admin : null;
		}
	};
	$users = new UsersTool($userManager, true, true, 'alice');
	$groups = new GroupsTool($groupManager, $userManager, true, true, 'alice');
	check('eigenes Konto sperren wird abgewiesen', refuses(static fn () => $users->disable('alice')) && $konten['alice']->aktiv);
	check('anderes Konto sperren geht', !refuses(static fn () => $users->disable('bob')) && !$konten['bob']->aktiv);
	check('sich selbst aus admin nehmen wird abgewiesen', refuses(static fn () => $groups->removeMember('admin', 'alice')));
	check('anderen Admin entfernen geht', !refuses(static fn () => $groups->removeMember('admin', 'bob')) && $adminGruppe->entfernt === ['bob']);
	$letzte = new GroupsTool($groupManager, $userManager, true, true, 'carl');
	check('letzten Admin entfernen wird abgewiesen', refuses(static fn () => $letzte->removeMember('admin', 'alice')) && $adminGruppe->mitglieder === ['alice']);

	// 6. Aufrufgrenzen
	$batch = \json_encode(\array_fill(0, 11, ['jsonrpc' => '2.0', 'method' => 'tools/call', 'params' => ['name' => 'files_list'], 'id' => 1]));
	check('Batch mit 11 Nachrichten wird abgewiesen', CallLimiter::toolCalls((string)$batch) === null);
	$einzel = (string)\json_encode(['jsonrpc' => '2.0', 'method' => 'tools/call', 'params' => ['name' => 'files_delete', 'arguments' => ['path' => '/x']], 'id' => 1]);
	check('Einzelaufruf wird erkannt', CallLimiter::toolCalls($einzel) === [['name' => 'files_delete', 'arguments' => ['path' => '/x']]]);
	check('initialize zählt als Aufruf', CallLimiter::toolCalls('{"jsonrpc":"2.0","method":"initialize","id":1}') === [['name' => 'initialize', 'arguments' => []]]);
	check('resources/read zählt als Aufruf', CallLimiter::toolCalls('{"jsonrpc":"2.0","method":"resources/read","params":{"uri":"owncloud:///x"},"id":1}') === [['name' => 'resources/read', 'arguments' => []]]);
	check('tools/list zählt nicht', CallLimiter::toolCalls('{"jsonrpc":"2.0","method":"tools/list","id":1}') === []);
	$cache = new class implements \OCP\IMemcache {
		public array $w = [];

		public function add($k, $v, $ttl = 0) {
			if (!isset($this->w[$k])) {
				$this->w[$k] = $v;
			}
			return true;
		}

		public function inc($k, $s = 1) {
			$this->w[$k] = ($this->w[$k] ?? 0) + $s;
			return $this->w[$k];
		}
	};
	$lesen = [['name' => 'files_list', 'arguments' => []]];
	$schreiben = [['name' => 'files_delete', 'arguments' => []]];
	$jetzt = 1_000_040;
	$frei = true;
	for ($i = 0; $i < 30; $i++) {
		$frei = $frei && CallLimiter::consume($cache, 'alice', $schreiben, $jetzt) === 0;
	}
	check('30 Schreibaufrufe je Minute gehen', $frei);
	check('31. Schreibaufruf wird gedrosselt (Rest der Minute)', CallLimiter::consume($cache, 'alice', $schreiben, $jetzt) === 40);
	check('Lesen geht nach Schreibgrenze weiter', CallLimiter::consume($cache, 'alice', $lesen, $jetzt) === 0);
	for ($i = 0; $i < 88; $i++) {
		CallLimiter::consume($cache, 'alice', $lesen, $jetzt);
	}
	check('121. Aufruf je Minute wird gedrosselt', CallLimiter::consume($cache, 'alice', $lesen, $jetzt) > 0);
	check('anderes Konto bleibt frei', CallLimiter::consume($cache, 'bob', $lesen, $jetzt) === 0);
	check('nächste Minute ist wieder frei', CallLimiter::consume($cache, 'alice', $lesen, $jetzt + 60) === 0);
	check('ohne Memcache keine Grenze', CallLimiter::consume(null, 'alice', $lesen, $jetzt) === 0);

	// 7. Keine Geheimnisse im Protokoll
	$roh = ['tool' => 'users_create', 'arguments' => ['user_id' => 'neu', 'password' => 'Geheim1!', 'content' => 'Inhalt', 'nested' => ['client_secret' => 'x']]];
	$sauber = LogAdapter::redact($roh);
	check('Kennwort im Protokoll ersetzt', $sauber['arguments']['password'] === '***' && $sauber['arguments']['content'] === '***' && $sauber['arguments']['nested']['client_secret'] === '***');
	check('übrige Werte bleiben lesbar', $sauber['arguments']['user_id'] === 'neu' && $sauber['tool'] === 'users_create');

	// So meldet das SDK jede eingehende Anfrage (Protocol::processInput): ganzer
	// Text unter "message", darin sieht die Schwärzung nach Schlüsselnamen nichts.
	$protokoll = new class implements \OCP\ILogger {
		/** @var list<string> Stufe und Text jeder geschriebenen Zeile */
		public array $zeilen = [];

		public function __call($stufe, $args) {
			$this->zeilen[] = $stufe . ': ' . $args[0];
		}
	};
	$adapter = new LogAdapter($protokoll);
	$anfrage = '{"jsonrpc":"2.0","method":"tools/call","params":{"name":"users_create","arguments":{"user_id":"neu","password":"Geheim1!"}},"id":1}';
	$adapter->info('Received message to process.', ['message' => $anfrage]);
	$adapter->log('info', 'Received message to process.', ['message' => $anfrage]);
	$adapter->log('INFO', 'Received message to process.', ['message' => $anfrage]);
	$adapter->debug('Executing tool', $roh);
	$adapter->log('debug', 'Executing tool', $roh);
	check('Info- und Debug-Meldungen des SDK erzeugen keine Zeile', $protokoll->zeilen === []);
	foreach (['notice', 'warning', 'error', 'critical', 'alert', 'emergency'] as $stufe) {
		$protokoll->zeilen = [];
		$adapter->{$stufe}('Error while executing tool', $roh);
		$adapter->log($stufe, 'Error while executing tool', $roh);
		check(
			"Meldungen der Stufe {$stufe} kommen ins Protokoll, mit geschwärzten Argumenten",
			\count($protokoll->zeilen) === 2
			&& $protokoll->zeilen[0] === $protokoll->zeilen[1]
			&& \str_starts_with($protokoll->zeilen[0], $stufe . ': MCP: Error while executing tool ')
			&& \str_contains($protokoll->zeilen[0], '"user_id":"neu","password":"***"')
			&& !\str_contains($protokoll->zeilen[0], 'Geheim1!')
		);
	}

	// 8. OP-366: Anlegen nur mit Erstellen-Recht am Zielordner
	$geteilt = new Speicher(new Freigabe(8, true));
	new Ordner('/Lesen', $geteilt, '', true, false, false);
	new Ordner('/Lesen/Unter', $geteilt, 'Unter', false, false, false);
	new Ordner('/OhneErstellen', $geteilt, '', true, true, false);
	new Datei('/OhneErstellen/Alt.txt', $geteilt, 'Alt.txt', false, true, false);
	new Ordner('/NurErstellen', $geteilt, '', true, false, true);
	new Ordner('/Voll', $geteilt, '');
	new Ordner('/Eigen', $eigen);
	$stand = static fn (): array => [\array_keys(Baum::$knoten), Baum::$protokoll];

	foreach (['/Lesen' => 'nur lesbare Freigabe', '/OhneErstellen' => 'Bearbeiten ohne Erstellen'] as $ordner => $name) {
		$vorher = $stand();
		check($name . ': files_write für neue Datei wird abgewiesen, es entsteht nichts',
			refuses(static fn () => $files->write($ordner . '/neu.txt', 'Inhalt')) && $stand() === $vorher);
		check($name . ': files_mkdir wird abgewiesen, es entsteht nichts',
			refuses(static fn () => $files->mkdir($ordner . '/Neu')) && $stand() === $vorher);
		check($name . ': files_mkdir mit fehlenden Elternordnern wird abgewiesen, es entsteht nichts',
			refuses(static fn () => $files->mkdir($ordner . '/a/b')) && $stand() === $vorher);
	}
	$vorher = $stand();
	check('nur lesbare Freigabe: files_mkdir im Unterordner wird abgewiesen',
		refuses(static fn () => $files->mkdir('/Lesen/Unter/Neu')) && $stand() === $vorher);
	check('nur lesbare Freigabe: files_write im Unterordner wird abgewiesen',
		refuses(static fn () => $files->write('/Lesen/Unter/neu.txt', 'Inhalt')) && $stand() === $vorher);

	$files->write('/OhneErstellen/Alt.txt', 'geändert');
	check('Bearbeiten ohne Erstellen: vorhandene Datei wird überschrieben', \end(Baum::$protokoll) === 'put /OhneErstellen/Alt.txt = geändert');

	$vorher = $stand();
	check('Erstellen ohne Bearbeiten: files_write wird abgewiesen und hinterlässt keine leere Datei',
		refuses(static fn () => $files->write('/NurErstellen/neu.txt', 'Inhalt')) && $stand() === $vorher);
	$files->mkdir('/NurErstellen/Neu');
	check('Erstellen ohne Bearbeiten: files_mkdir geht', \end(Baum::$protokoll) === 'newFolder /NurErstellen/Neu');

	foreach (['/Voll' => 'Freigabe mit Vollzugriff', '/Eigen' => 'eigener Speicher'] as $ordner => $name) {
		$ab = \count(Baum::$protokoll);
		$antwort = $files->write($ordner . '/neu.txt', 'Inhalt');
		check($name . ': files_write legt die Datei im Zielordner an und schreibt den Inhalt',
			\array_slice(Baum::$protokoll, $ab) === ['newFile ' . $ordner . '/neu.txt', 'put ' . $ordner . '/neu.txt = Inhalt']
			&& $antwort['path'] === $ordner . '/neu.txt');
		$ab = \count(Baum::$protokoll);
		$antwort = $files->mkdir($ordner . '/a/b/c');
		check($name . ': files_mkdir legt fehlende Elternordner einzeln an',
			\array_slice(Baum::$protokoll, $ab) === ['newFolder ' . $ordner . '/a', 'newFolder ' . $ordner . '/a/b', 'newFolder ' . $ordner . '/a/b/c']
			&& $antwort['path'] === $ordner . '/a/b/c' && $antwort['type'] === 'folder');
		$vorher = $stand();
		$antwort = $files->mkdir($ordner . '/a/b');
		check($name . ': files_mkdir gibt einen vorhandenen Ordner zurück', $stand() === $vorher && $antwort['path'] === $ordner . '/a/b');
	}
	$ab = \count(Baum::$protokoll);
	$files->mkdir('/Oben');
	$files->write('/oben.txt', 'x');
	check('Anlegen direkt im Wurzelordner geht', \array_slice(Baum::$protokoll, $ab) === ['newFolder /Oben', 'newFile /oben.txt', 'put /oben.txt = x']);
	$vorher = $stand();
	check('files_mkdir über einer Datei wird abgewiesen', refuses(static fn () => $files->mkdir('/Eigen/neu.txt/Unter')) && $stand() === $vorher);
	check('files_write ohne vorhandenen Zielordner wird abgewiesen', refuses(static fn () => $files->write('/Fehlt/neu.txt', 'x')) && $stand() === $vorher);
	check('files_write auf einen Ordner wird abgewiesen', refuses(static fn () => $files->write('/Eigen/a', 'x')) && $stand() === $vorher);

	// 9. OP-383: WebDAV-Sperren (LOCK) gelten auch für die Schreibwerkzeuge
	$lager = new Speicher();
	/** Jede Prüfung beginnt mit demselben Baum, damit keine von der vorigen abhängt. */
	$aufbau = static function () use ($lager): void {
		foreach (\array_keys(Baum::$knoten) as $pfad) {
			if (\str_starts_with($pfad, '/Sperre') || \str_starts_with($pfad, '/Offen')) {
				unset(Baum::$knoten[$pfad]);
			}
		}
		new Ordner('/Sperre', $lager, 'files/Sperre');
		new Datei('/Sperre/Brief.txt', $lager, 'files/Sperre/Brief.txt');
		new Ordner('/Sperre/Akte', $lager, 'files/Sperre/Akte');
		new Datei('/Sperre/Akte/Blatt.txt', $lager, 'files/Sperre/Akte/Blatt.txt');
		new Ordner('/Offen', $lager, 'files/Offen');
		new Datei('/Offen/Notiz.txt', $lager, 'files/Offen/Notiz.txt');
	};
	$abgewiesen = static function (string $lage, array $aufrufe) use ($aufbau, $stand): void {
		foreach ($aufrufe as $name => $aufruf) {
			$aufbau();
			$vorher = $stand();
			check($lage . ': ' . $name . ' wird abgewiesen, nichts ändert sich', refuses($aufruf) && $stand() === $vorher);
		}
	};
	/** Der Aufruf läuft durch und hinterlässt genau die genannten Einträge im Protokoll. */
	$gelingt = static function (string $lage, array $aufrufe) use ($aufbau): void {
		foreach ($aufrufe as $name => [$aufruf, $eintraege]) {
			$aufbau();
			$ab = \count(Baum::$protokoll);
			try {
				$aufruf();
				$ok = \array_slice(Baum::$protokoll, $ab) === $eintraege;
			} catch (\Throwable $e) {
				$ok = false;
			}
			check($lage . ': ' . $name, $ok);
		}
	};

	// a) Eine Datei ist gesperrt
	$lager->sperren = ['files/Sperre/Brief.txt' => 0];
	$abgewiesen('gesperrte Datei', [
		'files_write' => static fn () => $files->write('/Sperre/Brief.txt', 'neu'),
		'files_move im selben Ordner' => static fn () => $files->move('/Sperre/Brief.txt', '/Sperre/Brief-2.txt'),
		'files_move in einen anderen Ordner' => static fn () => $files->move('/Sperre/Brief.txt', '/Offen/Brief.txt'),
		'files_delete' => static fn () => $files->delete('/Sperre/Brief.txt'),
		// die beiden folgenden scheitern schon daran, dass es das Ziel gibt
		'files_copy auf die Datei' => static fn () => $files->copy('/Offen/Notiz.txt', '/Sperre/Brief.txt'),
		'files_mkdir auf die Datei' => static fn () => $files->mkdir('/Sperre/Brief.txt'),
	]);
	$abgewiesen('Ordner mit gesperrter Datei', [
		'files_move' => static fn () => $files->move('/Sperre', '/Offen/Sperre'),
		'files_delete' => static fn () => $files->delete('/Sperre'),
	]);
	$gelingt('gesperrte Datei', [
		'Kopieren aus ihr heraus geht weiter' => [static fn () => $files->copy('/Sperre/Brief.txt', '/Offen/Brief-Kopie.txt'), ['copy /Sperre/Brief.txt -> /Offen/Brief-Kopie.txt']],
		'andere Dateien bleiben schreibbar' => [static fn () => $files->write('/Sperre/Akte/Blatt.txt', 'geändert'), ['put /Sperre/Akte/Blatt.txt = geändert']],
		'daneben entsteht Neues' => [static fn () => $files->write('/Sperre/neu.txt', 'x'), ['newFile /Sperre/neu.txt', 'put /Sperre/neu.txt = x']],
	]);

	// b) Ein Ordner ist mit Tiefe infinity gesperrt: nichts darin ändert sich, nichts Neues entsteht
	$lager->sperren = ['files/Sperre' => -1];
	$abgewiesen('Ordner mit Tiefe infinity gesperrt', [
		'files_write für eine neue Datei' => static fn () => $files->write('/Sperre/neu.txt', 'x'),
		'files_write für eine vorhandene Datei' => static fn () => $files->write('/Sperre/Brief.txt', 'x'),
		'files_write im Unterordner' => static fn () => $files->write('/Sperre/Akte/neu.txt', 'x'),
		'files_mkdir' => static fn () => $files->mkdir('/Sperre/Neu'),
		'files_mkdir mit fehlenden Elternordnern' => static fn () => $files->mkdir('/Sperre/a/b'),
		'files_mkdir im Unterordner' => static fn () => $files->mkdir('/Sperre/Akte/Neu'),
		'files_move hinein' => static fn () => $files->move('/Offen/Notiz.txt', '/Sperre/Notiz.txt'),
		'files_move heraus' => static fn () => $files->move('/Sperre/Brief.txt', '/Offen/Brief.txt'),
		'files_move des Ordners' => static fn () => $files->move('/Sperre', '/Offen/Sperre'),
		'files_copy hinein' => static fn () => $files->copy('/Offen/Notiz.txt', '/Sperre/Notiz.txt'),
		'files_copy in den Unterordner' => static fn () => $files->copy('/Offen/Notiz.txt', '/Sperre/Akte/Notiz.txt'),
		'files_delete darin' => static fn () => $files->delete('/Sperre/Akte/Blatt.txt'),
		'files_delete des Ordners' => static fn () => $files->delete('/Sperre'),
	]);
	$gelingt('Ordner mit Tiefe infinity gesperrt', [
		'Kopieren heraus geht weiter' => [static fn () => $files->copy('/Sperre/Akte/Blatt.txt', '/Offen/Blatt-Kopie.txt'), ['copy /Sperre/Akte/Blatt.txt -> /Offen/Blatt-Kopie.txt']],
		'andere Ordner bleiben schreibbar' => [static fn () => $files->write('/Offen/Notiz.txt', 'geändert'), ['put /Offen/Notiz.txt = geändert']],
	]);

	// c) Tiefe 0 schützt wie bei WebDAV nur den Ordner selbst, nicht den Inhalt
	$lager->sperren = ['files/Sperre' => 0];
	$abgewiesen('Ordner mit Tiefe 0 gesperrt', [
		'files_move des Ordners' => static fn () => $files->move('/Sperre', '/Offen/Sperre'),
		'files_delete des Ordners' => static fn () => $files->delete('/Sperre'),
	]);
	$gelingt('Ordner mit Tiefe 0 gesperrt', [
		'der Inhalt bleibt schreibbar' => [static fn () => $files->write('/Sperre/Brief.txt', 'Tiefe 0'), ['put /Sperre/Brief.txt = Tiefe 0']],
		'darin entsteht Neues' => [static fn () => $files->mkdir('/Sperre/Neu'), ['newFolder /Sperre/Neu']],
	]);

	// d) Nach UNLOCK gehen alle Aufrufe wieder
	$lager->sperren = [];
	$gelingt('nach dem Entsperren', [
		'files_write für eine vorhandene Datei geht wieder' => [static fn () => $files->write('/Sperre/Brief.txt', 'frei'), ['put /Sperre/Brief.txt = frei']],
		'files_write für eine neue Datei geht wieder' => [static fn () => $files->write('/Sperre/neu.txt', 'frei'), ['newFile /Sperre/neu.txt', 'put /Sperre/neu.txt = frei']],
		'files_mkdir geht wieder' => [static fn () => $files->mkdir('/Sperre/Neu'), ['newFolder /Sperre/Neu']],
		'files_copy hinein geht wieder' => [static fn () => $files->copy('/Offen/Notiz.txt', '/Sperre/Notiz.txt'), ['copy /Offen/Notiz.txt -> /Sperre/Notiz.txt']],
		'files_move heraus geht wieder' => [static fn () => $files->move('/Sperre/Brief.txt', '/Offen/Brief.txt'), ['move /Sperre/Brief.txt -> /Offen/Brief.txt']],
		'files_move des Ordners geht wieder' => [static fn () => $files->move('/Sperre', '/Offen/Sperre'), ['move /Sperre -> /Offen/Sperre']],
		'files_delete darin geht wieder' => [static fn () => $files->delete('/Sperre/Akte/Blatt.txt'), ['delete /Sperre/Akte/Blatt.txt']],
		'files_delete des Ordners geht wieder' => [static fn () => $files->delete('/Sperre'), ['delete /Sperre']],
	]);

	if ($failures !== []) {
		echo "FAIL:\n - " . \implode("\n - ", $failures) . "\n";
		exit(1);
	}
	echo "PASS: MCP Schutz vor Überschreiben, Selbstaussperrung, Aufrufflut, Anlegen ohne Recht und Ändern gesperrter Dateien\n";
}
