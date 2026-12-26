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
 * 26.12.2026: Eine MCP-Sitzung gehört einem Konto. Je Konto gibt es höchstens
 * 50 Sitzungen, keine Sitzungsdatei wird größer als 1 MiB, und das Aufräumen
 * fasst nur Sitzungsdateien an.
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
	require_once __DIR__ . '/../lib/Mcp/UserSessionStore.php';

	use OCA\OcoMcp\Mcp\LogAdapter;
	use OCA\OcoMcp\Mcp\UserSessionStore;
	use OCA\OcoMcp\Security\CallLimiter;
	use OCA\OcoMcp\Tools\DownloadGuard;
	use OCA\OcoMcp\Tools\FilesTool;
	use OCA\OcoMcp\Tools\GroupsTool;
	use OCA\OcoMcp\Tools\UsersTool;
	use Symfony\Component\Uid\Uuid;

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

	// 10. Sitzungen: jede gehört einem Konto, Zahl und Größe sind begrenzt
	$ablage = \sys_get_temp_dir() . '/oco_mcp-sitzungen-' . \getmypid();
	\mkdir($ablage, 0770);
	$ordner = static fn (string $konto): string => $ablage . '/' . \hash('sha256', $konto);
	$datei = static fn (string $konto, Uuid $id): string => $ordner($konto) . '/' . $id->toRfc4122();
	/** Jede Anfrage baut sich ihren Speicher neu, deshalb hier immer ein neues Objekt. */
	$anfrage = static fn (string $konto): UserSessionStore => new UserSessionStore($ablage, $konto);
	/** Legt eine Datei an, deren letzte Änderung so viele Sekunden her ist. */
	$lege = static function (string $pfad, int $her): string {
		\file_put_contents($pfad, '{}');
		\touch($pfad, \time() - $her);
		return $pfad;
	};
	/** Eröffnet eine Sitzung, deren letzte Anfrage so viele Sekunden her ist. */
	$sitzung = static function (string $konto, int $her, string $zustand = '{"client_info":"x"}') use ($anfrage, $datei): Uuid {
		$id = Uuid::v4();
		$anfrage($konto)->write($id, $zustand);
		\touch($datei($konto, $id), \time() - $her);
		return $id;
	};
	$zahl = static fn (string $konto): int => \count(\glob($ordner($konto) . '/*') ?: []);
	// Verschwundene Dateien sind hier Alltag und dürfen keine Warnung auslösen.
	$warnungen = [];
	\set_error_handler(static function (int $nr, string $text) use (&$warnungen): bool {
		if ((\error_reporting() & $nr) !== 0) {
			$warnungen[] = $text;
		}
		return true;
	});

	// a) Eine fremde Kennung ist unbekannt
	$id = $sitzung('alice', 0, '{"client_info":"alice"}');
	check('Sitzung: das eigene Konto arbeitet mit ihr weiter', $anfrage('alice')->exists($id) && $anfrage('alice')->read($id) === '{"client_info":"alice"}');
	check('Sitzung: ein anderes Konto kennt sie nicht', !$anfrage('bob')->exists($id) && $anfrage('bob')->read($id) === false);
	$anfrage('bob')->destroy($id);
	$anfrage('bob')->write($id, '{"client_info":"bob"}');
	check('Sitzung: ein anderes Konto kann sie weder beenden noch überschreiben', $anfrage('alice')->read($id) === '{"client_info":"alice"}');
	$anfrage('alice')->destroy($id);
	check('Sitzung: beendet ist beendet', !$anfrage('alice')->exists($id) && $anfrage('alice')->read($id) === false);
	check('Sitzung: Beenden einer verschwundenen Sitzung ist kein Fehler', $anfrage('alice')->destroy($id));

	// b) Auch Kennungen mit Schrägstrich, Umlaut oder Großbuchstaben bleiben getrennt und in der Ablage
	$konten = ['Jörg/Süd Büro', '../alice', '..', 'Alice', 'max.muster@firma', 'Max.Muster@Firma'];
	$ids = [];
	foreach ($konten as $konto) {
		$ids[$konto] = $sitzung($konto, 0);
	}
	foreach ($konten as $konto) {
		$kennen = \array_filter(['alice', ...$konten], static fn (string $wer): bool => $anfrage($wer)->exists($ids[$konto]));
		check("Sitzung von \"{$konto}\" kennt nur dieses Konto", \array_values($kennen) === [$konto]);
	}
	$fremdes = \array_filter(\scandir($ablage), static fn (string $name): bool => \preg_match('/^(\.{1,2}|[0-9a-f]{64})$/D', $name) !== 1);
	check('Sitzungen: in der Ablage liegen nur Ordner, die nach dem SHA-256-Wert der Kennung heißen', $fremdes === []);
	try {
		$anfrage('');
		check('Sitzungen: ohne Kontokennung gibt es keinen Speicher', false);
	} catch (\InvalidArgumentException $e) {
		check('Sitzungen: ohne Kontokennung gibt es keinen Speicher', true);
	}

	// c) Höchstens 50 Sitzungen je Konto, die am längsten unbenutzte weicht
	$carols = $sitzung('carol', 3500);
	$alte = [];
	for ($i = 0; $i < 50; $i++) {
		$alte[] = $sitzung('dora', 3000 - $i * 10);
	}
	$anfrage('dora')->write($alte[0], '{"client_info":"x"}');
	check('Obergrenze: Speichern einer vorhandenen Sitzung verdrängt keine', $zahl('dora') === 50);
	$neue = $sitzung('dora', 5);
	check('Obergrenze: nach der 51. Sitzung sind es 50, und die neue gilt', $zahl('dora') === 50 && $anfrage('dora')->exists($neue));
	check(
		'Obergrenze: gewichen ist die am längsten unbenutzte, nicht die zuerst angelegte',
		!$anfrage('dora')->exists($alte[1]) && $anfrage('dora')->exists($alte[0]) && $anfrage('dora')->exists($alte[2])
	);
	$halbe = $lege($ordner('dora') . '/' . Uuid::v4()->toRfc4122() . '.0a1b2c3d.tmp', 3400);
	$sitzung('dora', 4);
	check('Obergrenze: eine unfertige Zwischendatei zählt nicht mit und bleibt', \file_exists($halbe) && $zahl('dora') === 51);
	\unlink($halbe);
	// Mehr als 50 bleiben kurz liegen, wenn sich viele Clients gleichzeitig anmelden.
	// Zeiten in der Zukunft gibt es, wenn die Uhr zurückspringt.
	for ($i = 0; $i < 30; $i++) {
		$lege($ordner('dora') . '/' . Uuid::v4()->toRfc4122(), -600);
	}
	$anfrage('dora')->write($neue = Uuid::v4(), '{"client_info":"neu"}');
	check('Obergrenze: ein Überhang verschwindet mit der nächsten neuen Sitzung', $zahl('dora') === 50);
	check('Obergrenze: die neue Sitzung weicht auch dann nicht, wenn alle anderen jünger aussehen', $anfrage('dora')->read($neue) === '{"client_info":"neu"}');
	check('Obergrenze: andere Konten verlieren dadurch nichts', $anfrage('carol')->exists($carols));

	// d) Antworten bleiben in der Anfrage, zu der sie gehören
	$zustand = static fn (array $antworten): string => (string)\json_encode(['client_info' => 'x', '_mcp' => ['outgoing_queue' => $antworten]]);
	$id = Uuid::v4();
	$erste = $anfrage('emil');
	$zweite = $anfrage('emil');
	$grosse = $zustand([['message' => \str_repeat('Inhalt einer Datei ', 100000), 'context' => []]]);
	$andere = $zustand([['message' => 'zweite Antwort', 'context' => []]]);
	$erste->write($id, $grosse);
	$zweite->write($id, $andere);
	check('Antworten: gleichzeitige Anfragen einer Sitzung holen jede die eigene ab', $erste->read($id) === $grosse && $zweite->read($id) === $andere);
	check('Antworten: sie stehen nicht in der Sitzungsdatei', \file_get_contents($datei('emil', $id)) === $zustand([]));
	$erste->write($id, $zustand([]));
	check('Antworten: abgeholt ist abgeholt', $erste->read($id) === $zustand([]));

	// e) Der bleibende Zustand hat eine Obergrenze; ein Client bestimmt seine Größe mit
	$zuGross = (string)\json_encode(['client_info' => 'x', '_mcp' => ['responses' => [\str_repeat('y', 1048576)]]]);
	check('Größe: mehr als 1 MiB wird nicht gespeichert', $anfrage('emil')->write($id, $zuGross) === false);
	check('Größe: die Sitzung geht mit dem vorigen Zustand weiter', $anfrage('emil')->read($id) === $zustand([]));

	// f) Eine Stunde ohne Anfrage beendet eine Sitzung
	$verfallen = $sitzung('emil', 3700);
	check('Verfall: nach mehr als einer Stunde ist die Sitzung unbekannt', !$anfrage('emil')->exists($verfallen) && $anfrage('emil')->read($verfallen) === false);
	$id = $sitzung('emil', 3500);
	check('Verfall: vorher gilt sie', $anfrage('emil')->exists($id) && $anfrage('emil')->read($id) === '{"client_info":"x"}');

	// g) Aufräumen: alle Konten und die frühere gemeinsame Ablage, aber nur Sitzungsdateien
	$kennung = static fn (): string => Uuid::v4()->toRfc4122();
	$fort = $ordner('kommt nicht wieder');
	$leer = $ordner('lange leer');
	$frisch = $ordner('eben erst angelegt');
	$belegt = $ordner('fremde Datei darin');
	$ausserhalb = $ablage . '-ausserhalb';
	foreach ([$fort, $leer, $frisch, $belegt, $ausserhalb, $ablage . '/files'] as $pfad) {
		\mkdir($pfad, 0770);
	}
	$abgelaufen = [$kennung(), $kennung(), $kennung(), $kennung(), $verfallen->toRfc4122()];
	$weg = [
		'frühere Ablage, abgelaufen' => $lege($ablage . '/' . $abgelaufen[0], 3700),
		'frühere Ablage, abgebrochenes Schreiben' => $lege($ablage . '/' . $abgelaufen[1] . '.tmp', 3700),
		'Konto, das nicht wiederkommt' => $lege($fort . '/' . $abgelaufen[2], 3700),
		'Konto, abgebrochenes Schreiben' => $lege($fort . '/' . $abgelaufen[3] . '.0a1b2c3d.tmp', 3700),
	];
	$bleibt = [
		'frühere Ablage, noch gültig' => $lege($ablage . '/' . $kennung(), 3500),
		'Konto, noch gültig' => $lege($fort . '/' . $kennung(), 3500),
		'Schreiben im Gang' => $lege($fort . '/' . $kennung() . '.0a1b2c3d.tmp', 0),
		'fremde Datei in der Ablage' => $lege($ablage . '/notizen.txt', 7200),
		'fremde Datei im Kontoordner' => $lege($belegt . '/notizen.txt', 7200),
		'Datei, deren Name nur so ähnlich aussieht' => $lege($fort . '/' . $kennung() . '.bak', 7200),
		'Kennung in einem fremden Ordner' => $lege($ablage . '/files/' . $kennung(), 7200),
		'Datei außerhalb der Ablage' => $lege($ausserhalb . '/' . $kennung(), 7200),
		'eben angelegter leerer Kontoordner' => $frisch,
	];
	if (\PHP_OS_FAMILY !== 'Windows') {
		\symlink($ausserhalb, $ablage . '/' . \hash('sha256', 'Verweis auf einen Ordner'));
		$verweis = $ablage . '/' . $kennung();
		\symlink($bleibt['Datei außerhalb der Ablage'], $verweis);
		$bleibt['Verweis auf eine Datei außerhalb'] = $verweis;
	}
	\touch($leer, \time() - 3700);
	\touch($belegt, \time() - 3700);
	$geloescht = \array_map(static fn (Uuid $id): string => $id->toRfc4122(), $anfrage('alice')->gc());
	foreach ($weg as $was => $pfad) {
		check("Aufräumen: {$was} verschwindet", !\file_exists($pfad));
	}
	foreach ($bleibt as $was => $pfad) {
		check("Aufräumen: {$was} bleibt", \file_exists($pfad));
	}
	check('Aufräumen: ein lange leerer Kontoordner verschwindet', !\is_dir($leer));
	\sort($abgelaufen);
	\sort($geloescht);
	check('Aufräumen: gemeldet werden genau die entfernten Sitzungen', $geloescht === $abgelaufen);
	check('Aufräumen: Sitzungen anderer Konten gehen weiter', $anfrage('dora')->exists($neue) && $anfrage('carol')->exists($carols));

	// h) Ein anderer Prozess räumt den leeren Kontoordner weg, während diese Anfrage läuft
	$laufend = $anfrage('frida');
	\exec('rmdir ' . \escapeshellarg($ordner('frida')));
	check('Aufräumen: eine laufende Anfrage legt ihren Ordner wieder an', $laufend->write($id = Uuid::v4(), '{}') && $anfrage('frida')->exists($id));

	// i) Zwei Anfragen einer Sitzung speichern gleichzeitig. Im FileSessionStore
	// teilten sie sich eine Zwischendatei, und die spätere konnte die eben
	// gespeicherte Sitzung leeren. Blieb sie leer, scheiterte jede weitere Anfrage.
	$id = $sitzung('gustav', 0, '{"client_info":"vorher"}');
	$leser = \fopen($datei('gustav', $id), 'r');
	$schreiber = \fopen($datei('gustav', $id) . '.tmp', 'c');
	$anfrage('gustav')->write($id, '{"client_info":"nachher"}');
	check('Gleichzeitig: wer die Sitzung eben liest, bekommt den ganzen vorigen Zustand', \stream_get_contents($leser) === '{"client_info":"vorher"}');
	\ftruncate($schreiber, 0);
	check('Gleichzeitig: eine zweite Anfrage, die noch schreibt, leert die Sitzung nicht', $anfrage('gustav')->read($id) === '{"client_info":"nachher"}');
	\fclose($leser);
	\fclose($schreiber);
	\restore_error_handler();
	check('Sitzungen: kein Schritt löst eine PHP-Warnung aus: ' . \implode(' | ', $warnungen), $warnungen === []);

	$entferne = static function (string $pfad) use (&$entferne): void {
		foreach (\array_diff(\scandir($pfad), ['.', '..']) as $name) {
			$unter = $pfad . '/' . $name;
			\is_dir($unter) && !\is_link($unter) ? $entferne($unter) : \unlink($unter);
		}
		\rmdir($pfad);
	};
	$entferne($ablage);
	$entferne($ausserhalb);

	if ($failures !== []) {
		echo "FAIL:\n - " . \implode("\n - ", $failures) . "\n";
		exit(1);
	}
	echo "PASS: MCP Schutz vor Überschreiben, Selbstaussperrung, Aufrufflut, Anlegen ohne Recht, Ändern gesperrter Dateien und fremden Sitzungen\n";
}
