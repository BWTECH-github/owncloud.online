<?php
/**
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Audit 05.12.2026: Verschieben/Kopieren überschreibt kein vorhandenes Ziel,
 * Verschieben braucht das Löschrecht und holt nichts aus Freigaben ohne
 * Download heraus, kein Admin sperrt sich selbst aus, Aufrufgrenzen je Konto,
 * keine Geheimnisse im Protokoll.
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
	require_once __DIR__ . '/../lib/Tools/FilesTool.php';
	require_once __DIR__ . '/../lib/Tools/UsersTool.php';
	require_once __DIR__ . '/../lib/Tools/GroupsTool.php';
	require_once __DIR__ . '/../lib/Security/CallLimiter.php';
	require_once __DIR__ . '/../lib/Mcp/LogAdapter.php';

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
		public function __construct(public ?object $share = null) {
		}

		public function instanceOfStorage($class) {
			return $this->share !== null && $class === 'OCA\Files_Sharing\SharedStorage';
		}

		public function getShare() {
			return $this->share;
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
	}

	final class Datei extends Knoten implements \OCP\Files\File {
		public function getType() {
			return \OCP\Files\FileInfo::TYPE_FILE;
		}

		public function getMimetype() {
			return 'text/plain';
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
	check('Kein Aufruf bei initialize', CallLimiter::toolCalls('{"jsonrpc":"2.0","method":"initialize","id":1}') === []);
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
	$sauber = \OCA\OcoMcp\Mcp\LogAdapter::redact($roh);
	check('Kennwort im Protokoll ersetzt', $sauber['arguments']['password'] === '***' && $sauber['arguments']['content'] === '***' && $sauber['arguments']['nested']['client_secret'] === '***');
	check('übrige Werte bleiben lesbar', $sauber['arguments']['user_id'] === 'neu' && $sauber['tool'] === 'users_create');

	if ($failures !== []) {
		echo "FAIL:\n - " . \implode("\n - ", $failures) . "\n";
		exit(1);
	}
	echo "PASS: MCP Schutz vor Überschreiben, Selbstaussperrung und Aufrufflut\n";
}
