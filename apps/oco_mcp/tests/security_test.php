<?php
/**
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-12-30.
 * Changes:
 *   - stubs for the name checks in FilesTool
 *   - shares_create_user stores the user id of the account
 *   - route every MCP path through one strict gate and stop leaking backend errors
 *   - 1.0.1 — read-only tool gating + request/path hardening
 */

declare(strict_types=1);

/**
 * MCP Connector path validation regression test.
 */

/*
 * Minimal-Attrappen der Kern-Schnittstellen, auf die die Werkzeuge ihre Felder
 * typisieren. Der Test läuft eigenständig (php apps/oco_mcp/tests/security_test.php)
 * ohne geladenen Server; ohne diese Attrappen ließe sich kein Ordner in ein
 * typisiertes Feld schreiben. Bewusst leer: geprueft wird der Pfad-Gate, nicht
 * der Kern.
 */
namespace OCP {
	interface IUser {
	}
	interface IUserManager {
	}
	// SharesTool::TYPES ist eine Klassenkonstante aus OCP\Share; sie wird schon
	// beim Erzeugen der Klasse ausgewertet, deshalb muss die Attrappe die Werte
	// des Kerns tragen.
	class Share {
		public const SHARE_TYPE_USER = 0;
		public const SHARE_TYPE_GROUP = 1;
		public const SHARE_TYPE_LINK = 3;
		public const STATE_ACCEPTED = 0;
		public const STATE_PENDING = 1;
	}
	interface IConfig {
	}
	interface IGroupManager {
	}
	class Constants {
		public const PERMISSION_CREATE = 4;
		public const PERMISSION_READ = 1;
		public const PERMISSION_UPDATE = 2;
		public const PERMISSION_DELETE = 8;
		public const PERMISSION_SHARE = 16;
		public const PERMISSION_ALL = 31;
	}
}

namespace OCP\Share {
	interface IShare {
	}
	interface IManager {
	}
}

namespace OCA\Files_Sharing {
	/**
	 * Attrappe der Gruppenliste für öffentliche Links mit derselben Schnittstelle
	 * und Konfiguration wie apps/files_sharing/lib/SharingAllowlist.php.
	 */
	class SharingAllowlist {
		public function __construct(private $config, private $groupManager) {
		}

		public function isPublicShareSharersGroupsAllowlistEnabled() {
			return $this->config->getAppValue('files_sharing', 'public_share_sharers_groups_allowlist_enabled', 'no') === 'yes';
		}

		public function isUserInPublicShareSharersGroupsAllowlist($user) {
			$allowed = \json_decode($this->config->getAppValue('files_sharing', 'public_share_sharers_groups_allowlist', '[]'), true);
			if (empty($allowed)) {
				return true;
			}
			return \array_intersect($allowed, $this->groupManager->getUserGroupIds($user)) !== [];
		}
	}
}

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
	class NotPermittedException extends \Exception {
	}
	class InvalidPathException extends \Exception {
	}
	interface FileInfo {
		public const BLACKLIST_FILES_REGEX = '\.(part|filepart)$';
	}
}

namespace OC\Files {
	// Hier ist jeder Name erlaubt; die Namensregeln prüft safety_test.php.
	class View {
		public function verifyPath($path, $fileName) {
		}
	}
	class Filesystem {
		public static function isForbiddenFileOrDir($path) {
			return false;
		}
	}
}

namespace {
	require_once __DIR__ . '/../vendor/autoload.php';
	require_once __DIR__ . '/../lib/Tools/PathHelper.php';
	require_once __DIR__ . '/../lib/Tools/WriteGuard.php';
	require_once __DIR__ . '/../lib/Tools/DownloadGuard.php';
	require_once __DIR__ . '/../lib/Tools/FilesTool.php';
	require_once __DIR__ . '/../lib/Tools/SharesTool.php';
	require_once __DIR__ . '/../lib/Tools/TagsTool.php';
	require_once __DIR__ . '/../lib/Tools/CommentsTool.php';
	require_once __DIR__ . '/../lib/Tools/AiDocumentsTool.php';
	require_once __DIR__ . '/../lib/Mcp/FileResourceProvider.php';

	$failures = [];

	function check(string $label, bool $ok): void {
		global $failures;
		if (!$ok) {
			$failures[] = $label;
		}
	}

	/**
	 * Run a callable and report whether it rejected the input with a ToolCallException.
	 */
	function rejects(callable $fn): bool {
		try {
			$fn();
		} catch (\Mcp\Exception\ToolCallException $e) {
			return true;
		}
		return false;
	}

	// --- 1. The shared gate itself -------------------------------------------

	check(
		'PathHelper normalises a plain relative path',
		\OCA\OcoMcp\Tools\PathHelper::clean('Documents/report.txt') === '/Documents/report.txt'
	);
	check(
		'PathHelper strips a trailing slash',
		\OCA\OcoMcp\Tools\PathHelper::clean('/Documents/') === '/Documents'
	);
	check(
		'PathHelper maps the empty path to the user root',
		\OCA\OcoMcp\Tools\PathHelper::clean('') === '/'
	);

	$unsafe = [
		'../config/config.php',
		'Documents/./report.txt',
		'Documents\\..\\config.php',
		'..',
		'/a/../../b',
		'  ../secret  ',
	];
	foreach ($unsafe as $path) {
		check(
			"PathHelper rejects unsafe path: {$path}",
			rejects(static fn () => \OCA\OcoMcp\Tools\PathHelper::clean($path))
		);
	}

	// --- 2. FilesTool still routes through the gate ---------------------------

	$filesTool = (new ReflectionClass(\OCA\OcoMcp\Tools\FilesTool::class))->newInstanceWithoutConstructor();
	$clean = new ReflectionMethod($filesTool, 'clean');
	$clean->setAccessible(true);

	check(
		'FilesTool::clean normalises like PathHelper',
		$clean->invoke($filesTool, 'Documents/report.txt') === '/Documents/report.txt'
	);
	foreach ($unsafe as $path) {
		check(
			"FilesTool::clean rejects unsafe path: {$path}",
			rejects(static fn () => $clean->invoke($filesTool, $path))
		);
	}

	// --- 3. No tool may resolve a client path on its own -----------------------
	//
	// SEC-14: SharesTool/TagsTool/CommentsTool/AiDocumentsTool used to call
	// getUserFolder($uid)->get('/' . ltrim($path, '/')) directly, bypassing the
	// strict gate. Core's Root::get() does reject '..', but that made the
	// connector's safety a property of core internals. This static check keeps the
	// raw pattern from coming back.

	$pathConsumers = [
		'lib/Tools/FilesTool.php',
		'lib/Tools/SharesTool.php',
		'lib/Tools/TagsTool.php',
		'lib/Tools/CommentsTool.php',
		'lib/Tools/AiDocumentsTool.php',
		'lib/Mcp/FileResourceProvider.php',
	];
	foreach ($pathConsumers as $rel) {
		$source = (string)\file_get_contents(__DIR__ . '/../' . $rel);
		check(
			"{$rel} does not resolve paths without PathHelper",
			!\preg_match('/->get\(\s*[\'"]\/[\'"]\s*\.\s*\\\\?ltrim\(/', $source)
		);
		check(
			"{$rel} references PathHelper",
			\str_contains($source, 'PathHelper')
		);
	}

	// --- 3b. Verhaltenstest: kein Client-Pfad erreicht den Kern ungeprüft -----
	//
	// Die Mustersuche oben erkennt nur genau das alte Bypass-Muster. Dieser Teil
	// misst stattdessen das Verhalten: jede pfadannehmende Methode wird mit
	// unsicheren Eingaben aufgerufen, während eine Ordner-Attrappe mitschreibt,
	// was den Gate passiert hat. Ein künftiges Werkzeug, das den Pfad auf einem
	// anderen Weg selbst auflöst, fällt hier auf - unabhängig vom Muster.

	/** Ordner-Attrappe: schreibt jeden Pfad mit, der den Gate passiert hat. */
	final class SpyFolder implements \OCP\Files\Folder {
		/** @var string[] */
		public array $seen = [];

		public function get($path) {
			$this->seen[] = (string)$path;
			throw new \OCP\Files\NotFoundException('Attrappe: kein Knoten');
		}

		public function newFile($path) {
			$this->seen[] = (string)$path;
			throw new \OCP\Files\NotPermittedException('Attrappe: kein Schreibzugriff');
		}

		public function newFolder($path) {
			$this->seen[] = (string)$path;
			throw new \OCP\Files\NotPermittedException('Attrappe: kein Schreibzugriff');
		}

		public function getFullPath($path) {
			$this->seen[] = (string)$path;
			return '/alice/files' . $path;
		}

		public function search($query) {
			return [];
		}

		public function getPath() {
			return '/alice/files';
		}
	}

	final class SpyRootFolder implements \OCP\Files\IRootFolder {
		private SpyFolder $folder;

		public function __construct(SpyFolder $folder) {
			$this->folder = $folder;
		}

		public function getUserFolder($userId) {
			return $this->folder;
		}
	}

	final class SpyUser implements \OCP\IUser {
		public function getUID() {
			return 'alice';
		}
	}

	/** Baut ein Werkzeug ohne Konstruktor und setzt nur die nötigen Felder. */
	function buildTool(string $class, array $fields): object {
		$reflection = new ReflectionClass($class);
		$tool = $reflection->newInstanceWithoutConstructor();
		foreach ($fields as $name => $value) {
			// Ein Feld, das es (in einem älteren Stand) nicht gibt, bleibt weg:
			// Dann scheitert der Test an der Prüfung, nicht am Aufbau.
			if (!$reflection->hasProperty($name)) {
				continue;
			}
			$property = $reflection->getProperty($name);
			$property->setAccessible(true);
			$property->setValue($tool, $value);
		}
		return $tool;
	}

	/**
	 * Führt einen Aufruf aus und liefert zurück, was dabei passiert ist.
	 *
	 * @return array{0: ?\Throwable, 1: string[]} Fehler und die Pfade, die den Gate passiert haben
	 */
	function observe(SpyFolder $folder, callable $call): array {
		$folder->seen = [];
		$error = null;
		try {
			$call();
		} catch (\Throwable $e) {
			$error = $e;
		}
		return [$error, $folder->seen];
	}

	/**
	 * Was den Gate passiert, muss kanonisch und im Nutzerstamm eingedämmt sein:
	 * absolut beginnend, ohne Backslash, ohne "."- oder ".."-Segment.
	 */
	function isContained(string $path): bool {
		if ($path === '' || $path[0] !== '/' || \str_contains($path, '\\')) {
			return false;
		}
		foreach (\explode('/', $path) as $segment) {
			if ($segment === '.' || $segment === '..') {
				return false;
			}
		}
		return true;
	}

	$spyFolder = new SpyFolder();
	$spyRoot = new SpyRootFolder($spyFolder);

	// writeEnabled = true, damit auch die Schreibwerkzeuge wirklich bis zum Gate
	// laufen und nicht schon an assertWrite() hängen bleiben.
	$files = buildTool(\OCA\OcoMcp\Tools\FilesTool::class, ['rootFolder' => $spyRoot, 'userId' => 'alice', 'writeEnabled' => true]);
	$shares = buildTool(\OCA\OcoMcp\Tools\SharesTool::class, ['rootFolder' => $spyRoot, 'userId' => 'alice', 'writeEnabled' => true]);
	$tags = buildTool(\OCA\OcoMcp\Tools\TagsTool::class, ['rootFolder' => $spyRoot, 'user' => new SpyUser(), 'isAdmin' => false, 'writeEnabled' => true]);
	$comments = buildTool(\OCA\OcoMcp\Tools\CommentsTool::class, ['rootFolder' => $spyRoot, 'userId' => 'alice', 'writeEnabled' => true]);
	$aiDocs = buildTool(\OCA\OcoMcp\Tools\AiDocumentsTool::class, []);
	$resources = buildTool(\OCA\OcoMcp\Mcp\FileResourceProvider::class, ['rootFolder' => $spyRoot, 'userId' => 'alice']);

	/** Jede öffentliche Methode, die einen Client-Pfad annimmt. */
	$consumers = [
		'FilesTool::list' => static fn (string $p) => $files->list($p),
		'FilesTool::info' => static fn (string $p) => $files->info($p),
		'FilesTool::read' => static fn (string $p) => $files->read($p),
		'FilesTool::viewImage' => static fn (string $p) => $files->viewImage($p),
		'FilesTool::write' => static fn (string $p) => $files->write($p, 'x'),
		'FilesTool::mkdir' => static fn (string $p) => $files->mkdir($p),
		'FilesTool::move (Quelle)' => static fn (string $p) => $files->move($p, 'ziel.txt'),
		'FilesTool::move (Ziel)' => static fn (string $p) => $files->move('quelle.txt', $p),
		'FilesTool::copy (Quelle)' => static fn (string $p) => $files->copy($p, 'ziel.txt'),
		'FilesTool::copy (Ziel)' => static fn (string $p) => $files->copy('quelle.txt', $p),
		'FilesTool::delete' => static fn (string $p) => $files->delete($p),
		'SharesTool::list' => static fn (string $p) => $shares->list($p),
		'SharesTool::createLink' => static fn (string $p) => $shares->createLink($p, '', 1),
		'SharesTool::createUser' => static fn (string $p) => $shares->createUser($p, 'bob', 1),
		'TagsTool::list' => static fn (string $p) => $tags->list($p),
		'TagsTool::assign' => static fn (string $p) => $tags->assign($p, 'Wichtig'),
		'TagsTool::remove' => static fn (string $p) => $tags->remove($p, 'Wichtig'),
		'CommentsTool::list' => static fn (string $p) => $comments->list($p),
		'CommentsTool::add' => static fn (string $p) => $comments->add($p, 'Hallo'),
		'AiDocumentsTool::ask' => static fn (string $p) => $aiDocs->ask('Frage?', 'folder', $p),
		'FileResourceProvider::read' => static fn (string $p) => $resources->read($p),
		// Der Resource-Weg dekodiert erst prozentweise und darf sich davon nicht
		// um den Gate herumführen lassen.
		'FileResourceProvider::read (prozentkodiert)' => static fn (string $p) => $resources->read(\rawurlencode($p)),
	];

	// Die unsicheren Pfade aus Abschnitt 1 müssen an JEDEM Eingang scheitern -
	// und zwar am Gate selbst (Meldung aus PathHelper), nicht erst im Kern.
	foreach ($consumers as $consumer => $call) {
		foreach ($unsafe as $path) {
			[$error, $seen] = observe($spyFolder, static fn () => $call($path));
			check(
				"{$consumer} weist \"" . \addcslashes($path, "\0..\37") . "\" am Gate ab",
				$error !== null
					&& \str_contains($error->getMessage(), 'Relative path segments')
					&& $seen === []
			);
		}
	}

	// Eingaben, die der Gate bewusst NICHT ablehnt, müssen im Nutzerstamm
	// landen: ein führender "/" ist relativ zum Nutzerstamm zu lesen und
	// Backslashes werden vereinheitlicht. Ein eingebettetes Null-Byte weist der
	// Gate derzeit nicht ab (trim() räumt es nur an den Rändern weg); dann muss
	// wenigstens gelten, dass daraus kein Ausbruch entsteht.
	$contained = [
		'/etc/passwd',
		'//etc//passwd',
		'C:\Windows\win.ini',
		"Doku/bericht.txt\0.png",
	];
	foreach ($consumers as $consumer => $call) {
		foreach ($contained as $path) {
			[, $seen] = observe($spyFolder, static fn () => $call($path));
			$ok = true;
			foreach ($seen as $handedOn) {
				$ok = $ok && isContained($handedOn);
			}
			check(
				"{$consumer} reicht \"" . \addcslashes($path, "\0..\37") . "\" nur eingedämmt weiter",
				$ok
			);
		}
	}

	// --- 4. No backend exception text may reach the MCP client -----------------
	//
	// SEC-15: the SDK hands a ToolCallException's message straight to the client
	// (CallToolHandler), so raw Throwable messages from ai_documents would expose
	// the gateway host, DB errors or internal paths.

	$aiSource = (string)\file_get_contents(__DIR__ . '/../lib/Tools/AiDocumentsTool.php');
	check(
		'AiDocumentsTool does not forward raw exception messages',
		!\str_contains($aiSource, '$e->getMessage()')
	);
	check(
		'AiDocumentsTool logs the exception server-side instead',
		\str_contains($aiSource, 'logException(')
	);

	// --- 5. Downloadverbot empfangener Freigaben („nur ansehen“) ---------------
	//
	// WebDAV und ZIP verweigern den Inhalt einer Freigabe mit
	// permissions/download = false. MCP öffnete denselben Knoten direkt und gab
	// den Inhalt trotzdem aus (Lesen, Bild, Ressource, Kopie).

	final class FakeAttributes {
		public function __construct(private ?bool $download) {
		}

		public function getAttribute($scope, $key) {
			return ($scope === 'permissions' && $key === 'download') ? $this->download : null;
		}
	}

	final class FakeShare {
		public function __construct(private FakeAttributes $attributes) {
		}

		public function getAttributes() {
			return $this->attributes;
		}
	}

	final class FakeStorage {
		public function __construct(private ?FakeShare $share) {
		}

		public function instanceOfStorage($class) {
			return $this->share !== null && $class === 'OCA\Files_Sharing\SharedStorage';
		}

		public function getShare() {
			return $this->share;
		}
	}

	final class FakeFile implements \OCP\Files\File {
		public bool $opened = false;

		public function __construct(private string $path, private FakeStorage $storage, private string $mime = 'text/plain') {
		}

		public function getStorage() {
			return $this->storage;
		}

		public function getPath() {
			return '/alice/files' . $this->path;
		}

		public function getName() {
			return \basename($this->path);
		}

		public function getSize() {
			return 4;
		}

		public function getMimetype() {
			return $this->mime;
		}

		public function fopen($mode) {
			$this->opened = true;
			$h = \fopen('php://memory', 'w+');
			\fwrite($h, 'data');
			\rewind($h);
			return $h;
		}

		public function getContent() {
			$this->opened = true;
			return 'data';
		}

		public function copy($target) {
			$this->opened = true;
		}
	}

	final class FakeDir implements \OCP\Files\Folder {
		/** @param array<string, \OCP\Files\Node> $children */
		public function __construct(private string $path, private FakeStorage $storage, public array $children = []) {
		}

		public function getStorage() {
			return $this->storage;
		}

		public function getDirectoryListing() {
			return \array_values($this->children);
		}

		public function getPath() {
			return '/alice/files' . $this->path;
		}

		public function getFullPath($path) {
			return '/alice/files' . $path;
		}

		public function get($path) {
			if (isset($this->children[$path])) {
				return $this->children[$path];
			}
			throw new \OCP\Files\NotFoundException('Attrappe: kein Knoten');
		}

		public function nodeExists($path) {
			return isset($this->children[$path]);
		}

		public function isCreatable() {
			return true;
		}

		public function copy($target) {
		}
	}

	/**
	 * Speicher aller Knoten unter einem Pfad - die Attrappe der Einhängepunkte,
	 * die DownloadGuard sonst beim MountManager erfragt.
	 *
	 * @return list<object>
	 */
	function storagesUnder(\OCP\Files\Node $node, string $path, bool $inside = false): array {
		$out = [];
		$hier = $inside || $node->getPath() === $path;
		if ($node instanceof FakeDir) {
			foreach ($node->children as $kind) {
				if ($hier) {
					$out[] = $kind->getStorage();
				}
				$out = \array_merge($out, storagesUnder($kind, $path, $hier));
			}
		}
		return $out;
	}

	/** Wie rejects(), aber jede andere Ausnahme zählt als „nicht abgewiesen“. */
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

	$own = new FakeStorage(null);
	$viewOnly = new FakeStorage(new FakeShare(new FakeAttributes(false)));
	$mayDownload = new FakeStorage(new FakeShare(new FakeAttributes(true)));

	$secret = new FakeFile('/Geteilt/geheim.txt', $viewOnly);
	$secretImage = new FakeFile('/Geteilt/bild.png', $viewOnly, 'image/png');
	$allowed = new FakeFile('/Erlaubt/offen.txt', $mayDownload);
	$ownFile = new FakeFile('/eigen.txt', $own);
	// Ordner mit geschützter Datei erst im zweiten Unterordner
	$mixed = new FakeDir('/Gemischt', $own, [
		'a' => new FakeDir('/Gemischt/a', $own, ['x' => new FakeFile('/Gemischt/a/x.txt', $own)]),
		'b' => new FakeDir('/Gemischt/b', $viewOnly, ['y' => new FakeFile('/Gemischt/b/y.txt', $viewOnly)]),
	]);
	$root = new FakeDir('', $own, [
		'/Geteilt/geheim.txt' => $secret,
		'/Geteilt/bild.png' => $secretImage,
		'/Erlaubt/offen.txt' => $allowed,
		'/eigen.txt' => $ownFile,
		'/Gemischt' => $mixed,
	]);
	$fakeRoot = new class($root) implements \OCP\Files\IRootFolder {
		public function __construct(private FakeDir $root) {
		}

		public function getUserFolder($userId) {
			return $this->root;
		}
	};

	\OCA\OcoMcp\Tools\DownloadGuard::$mountStorages = static fn (string $p): array => storagesUnder($root, $p);
	check('DownloadGuard: eigene Datei darf heraus', \OCA\OcoMcp\Tools\DownloadGuard::isDownloadable($ownFile));
	check('DownloadGuard: Freigabe mit Download darf heraus', \OCA\OcoMcp\Tools\DownloadGuard::isDownloadable($allowed));
	check('DownloadGuard: Freigabe „nur ansehen“ nicht', !\OCA\OcoMcp\Tools\DownloadGuard::isDownloadable($secret));
	check('DownloadGuard: Ordner mit geschütztem Inhalt im zweiten Unterordner nicht', !\OCA\OcoMcp\Tools\DownloadGuard::isDownloadable($mixed));

	$vfiles = buildTool(\OCA\OcoMcp\Tools\FilesTool::class, ['rootFolder' => $fakeRoot, 'userId' => 'alice', 'writeEnabled' => true]);
	$vres = buildTool(\OCA\OcoMcp\Mcp\FileResourceProvider::class, ['rootFolder' => $fakeRoot, 'userId' => 'alice']);

	check('FilesTool::read weist „nur ansehen“ ab', refuses(static fn () => $vfiles->read('/Geteilt/geheim.txt')) && !$secret->opened);
	check('FilesTool::viewImage weist „nur ansehen“ ab', refuses(static fn () => $vfiles->viewImage('/Geteilt/bild.png')) && !$secretImage->opened);
	check('FilesTool::copy weist „nur ansehen“ ab', refuses(static fn () => $vfiles->copy('/Geteilt/geheim.txt', '/kopie.txt')) && !$secret->opened);
	check('FilesTool::copy weist Ordner mit geschütztem Inhalt ab', refuses(static fn () => $vfiles->copy('/Gemischt', '/kopie')));
	$resError = null;
	try {
		$vres->read(\rawurlencode('Geteilt/geheim.txt'));
	} catch (\Throwable $e) {
		$resError = $e;
	}
	check('FileResourceProvider::read weist „nur ansehen“ ab', $resError instanceof \Mcp\Exception\ResourceReadException && !$secret->opened);
	$readOk = $vfiles->read('/Erlaubt/offen.txt');
	check('FilesTool::read liefert erlaubte Freigabe', ($readOk['content'] ?? null) === 'data');
	$readOwn = $vfiles->read('/eigen.txt');
	check('FilesTool::read liefert eigene Datei', ($readOwn['content'] ?? null) === 'data');

	// --- 6. Freigaben über MCP nach denselben Regeln wie OCS --------------------
	//
	// S4: Gruppenliste für öffentliche Links. S5: nur die Link-Rollen der
	// Oberfläche, sonst greift die Kennwortpflicht nicht. S6: Ist die
	// automatische Annahme aus, bleibt eine Benutzerfreigabe ausstehend.
	// S7: Empfänger ist die Kennung des Kontos, nicht die Eingabe.

	final class FakeShareObj implements \OCP\Share\IShare {
		public ?int $permissions = null;
		public ?int $state = null;
		public ?string $password = null;
		public ?string $sharedWith = null;
		public $node = null;

		public function setNode($n) {
			$this->node = $n;
			return $this;
		}

		public function setShareType($t) {
			return $this;
		}

		public function setSharedBy($u) {
			return $this;
		}

		public function setSharedWith($u) {
			$this->sharedWith = $u;
			return $this;
		}

		public function setPermissions($p) {
			$this->permissions = $p;
			return $this;
		}

		public function setPassword($p) {
			$this->password = $p;
			return $this;
		}

		public function setState($s) {
			$this->state = $s;
			return $this;
		}

		public function getFullId() {
			return 'ocinternal:1';
		}

		public function getShareType() {
			return 3;
		}

		public function getTarget() {
			return '/x';
		}

		public function getPermissions() {
			return $this->permissions;
		}

		public function getSharedWith() {
			return $this->sharedWith;
		}

		public function getShareOwner() {
			return 'alice';
		}

		public function getToken() {
			return null;
		}
	}

	final class FakeShareManager implements \OCP\Share\IManager {
		/** @var FakeShareObj[] */
		public array $created = [];

		public function newShare() {
			return new FakeShareObj();
		}

		public function createShare($share) {
			$this->created[] = $share;
			return $share;
		}
	}

	final class FakeConfig implements \OCP\IConfig {
		public array $app = [];
		public array $user = [];

		public function getAppValue($app, $key, $default = '') {
			return $this->app["$app/$key"] ?? $default;
		}

		public function getUserValue($uid, $app, $key, $default = null) {
			return $this->user["$uid/$app/$key"] ?? $default;
		}
	}

	final class FakeGroupManager implements \OCP\IGroupManager {
		public function getUserGroupIds($user) {
			return ['Vertrieb'];
		}
	}

	/** Findet ein Konto wie User\Manager::get(): ohne Rücksicht auf Groß- und Kleinschreibung. */
	final class FakeUserManager implements \OCP\IUserManager {
		public function get($uid) {
			foreach (['bob', 'Max.Muster@Firma'] as $account) {
				if (\strtolower($uid) === \strtolower($account)) {
					return new class($account) implements \OCP\IUser {
						public function __construct(private string $uid) {
						}

						public function getUID() {
							return $this->uid;
						}
					};
				}
			}
			return null;
		}
	}

	$shareRoot = new FakeDir('', $own, [
		'/Ordner' => new FakeDir('/Ordner', $own),
		'/datei.txt' => new FakeFile('/datei.txt', $own),
	]);
	$shareRootFolder = new class($shareRoot) implements \OCP\Files\IRootFolder {
		public function __construct(private FakeDir $root) {
		}

		public function getUserFolder($userId) {
			return $this->root;
		}
	};
	$shareManager = new FakeShareManager();
	$shareConfig = new FakeConfig();
	$sharesTool = buildTool(\OCA\OcoMcp\Tools\SharesTool::class, [
		'shareManager' => $shareManager,
		'rootFolder' => $shareRootFolder,
		'userManager' => new FakeUserManager(),
		'userId' => 'alice',
		'writeEnabled' => true,
		'config' => $shareConfig,
		'groupManager' => new FakeGroupManager(),
		'user' => new SpyUser(),
	]);

	// S5: Rechte außerhalb der Rollen werden abgewiesen, nicht angelegt
	check('Link mit Rechten 7 (keine Rolle) wird abgewiesen', refuses(static fn () => $sharesTool->createLink('/Ordner', '', 7)) && $shareManager->created === []);
	check('Link mit Hochladen auf eine Datei wird abgewiesen', refuses(static fn () => $sharesTool->createLink('/datei.txt', '', 15)) && $shareManager->created === []);
	$sharesTool->createLink('/Ordner', '', 31);
	check('Link mit 31 auf Ordner wird zu 15 (ohne Weiterteilen)', ($shareManager->created[0]->permissions ?? null) === 15);
	$sharesTool->createLink('/datei.txt');
	check('Link ohne Angabe: nur ansehen', ($shareManager->created[1]->permissions ?? null) === 1);

	// S4: Gruppenliste für öffentliche Links
	$shareManager->created = [];
	$shareConfig->app['files_sharing/public_share_sharers_groups_allowlist_enabled'] = 'yes';
	$shareConfig->app['files_sharing/public_share_sharers_groups_allowlist'] = '["Technik"]';
	check('Link außerhalb der Link-Gruppen wird abgewiesen', refuses(static fn () => $sharesTool->createLink('/datei.txt')) && $shareManager->created === []);
	$shareConfig->app['files_sharing/public_share_sharers_groups_allowlist'] = '["Vertrieb"]';
	check('Link innerhalb der Link-Gruppen wird angelegt', !refuses(static fn () => $sharesTool->createLink('/datei.txt')) && \count($shareManager->created) === 1);

	// S6: Annahmezustand
	$shareManager->created = [];
	$sharesTool->createUser('/datei.txt', 'bob', 1);
	check('Benutzerfreigabe bei automatischer Annahme: angenommen', ($shareManager->created[0]->state ?? null) === 0);
	$shareConfig->user['bob/files_sharing/auto_accept_share'] = 'no';
	$sharesTool->createUser('/datei.txt', 'bob', 1);
	check('Benutzerfreigabe, Empfänger nimmt nicht automatisch an: ausstehend', ($shareManager->created[1]->state ?? null) === 1);
	unset($shareConfig->user['bob/files_sharing/auto_accept_share']);
	$shareConfig->app['core/shareapi_auto_accept_share'] = 'no';
	$sharesTool->createUser('/datei.txt', 'bob', 1);
	check('Benutzerfreigabe, global keine automatische Annahme: ausstehend', ($shareManager->created[2]->state ?? null) === 1);
	unset($shareConfig->app['core/shareapi_auto_accept_share']);

	// S7: Der Kern findet „BOB“, vergleicht Empfänger aber genau. Mit der Eingabe
	// gespeichert, kam die Freigabe bei „bob“ nie an und ließ sich wiederholen.
	$shareManager->created = [];
	foreach (['BOB' => 'bob', 'bob' => 'bob', 'max.muster@firma' => 'Max.Muster@Firma'] as $input => $account) {
		$answer = $sharesTool->createUser('/datei.txt', $input, 1);
		check(
			"Benutzerfreigabe an \"{$input}\": Empfänger ist \"{$account}\"",
			\end($shareManager->created)->sharedWith === $account && $answer['shared_with'] === $account
		);
	}
	$shareConfig->user['bob/files_sharing/auto_accept_share'] = 'no';
	$sharesTool->createUser('/datei.txt', 'Bob', 1);
	check('Benutzerfreigabe an "Bob": die Einstellung von "bob" zur Annahme gilt', \end($shareManager->created)->state === 1);
	unset($shareConfig->user['bob/files_sharing/auto_accept_share']);

	$shareManager->created = [];
	$message = '';
	try {
		$sharesTool->createUser('/datei.txt', 'niemand', 1);
	} catch (\Mcp\Exception\ToolCallException $e) {
		$message = $e->getMessage();
	}
	check('Benutzerfreigabe an ein unbekanntes Konto: klare Meldung, keine Freigabe', $message === 'User not found: niemand' && $shareManager->created === []);

	// --- Result ----------------------------------------------------------------

	if ($failures !== []) {
		foreach ($failures as $failure) {
			\fwrite(\STDERR, "FAIL: {$failure}\n");
		}
		exit(1);
	}

	\fwrite(\STDOUT, "PASS: MCP path validation and error redaction\n");
}
