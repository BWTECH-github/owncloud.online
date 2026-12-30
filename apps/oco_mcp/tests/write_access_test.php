<?php
/**
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Prueft, wem die App Schreibrechte gibt.
 *
 * Frueher hiess eine leere write_groups-Liste "instanzweit erlaubt": jedes
 * App- oder Geraetetoken durfte schreiben, jedes Admin-Token die Benutzer-
 * und Gruppenverwaltung bedienen. Dieser Test haelt die neue Regel fest -
 * ohne benannte Gruppe darf niemand schreiben.
 */

declare(strict_types=1);

/*
 * Der Controller erbt von OCP\AppFramework\Controller und tippt seine Felder
 * auf OCP-Schnittstellen. Fuer diesen Test genuegen Attrappen: geprueft wird
 * die Rechtelogik, nicht der Rahmen. Sie stehen in eigenen Namensraum-Bloecken,
 * damit sie vor dem Laden der Controller-Datei existieren.
 */
namespace OCP\AppFramework {
	class Controller {
		public function __construct($appName = '', $request = null) {
		}
	}
	// Container-Attrappe: merkt sich die registrierten Dienste und baut sie auf Abruf.
	class App {
		private object $container;

		public function __construct($appName = '', array $urlParams = []) {
			$this->container = new class implements \OCP\IContainer {
				/** @var array<string,callable> */
				public array $dienste = [];
				public object $server;

				public function getServer(): object {
					return $this->server ??= new \TestServer();
				}

				public function registerService(string $name, callable $fabrik): void {
					$this->dienste[$name] = $fabrik;
				}

				public function query(string $name): mixed {
					return match ($name) {
						'AppName' => 'oco_mcp',
						'Request' => new class implements \OCP\IRequest {
						},
						default => ($this->dienste[$name])($this),
					};
				}
			};
		}

		public function getContainer(): object {
			return $this->container;
		}
	}
}

namespace OCP {
	interface ICacheFactory {
	}
	interface IConfig {
	}
	interface IContainer {
	}
	interface IGroupManager {
	}
	interface ILogger {
	}
	interface IMemcache {
	}
	interface IRequest {
	}
	interface IURLGenerator {
	}
	interface IUser {
	}
	interface IUserManager {
	}
	interface IUserSession {
	}
	// Konstanten des Kerns, die beim Bauen des Servers wirklich ausgewertet
	// werden: SharesTool::TYPES ist eine Klassenkonstante, und die Reflexion des
	// SDK liest die Standardwerte von createLink()/createUser().
	class Constants {
		public const PERMISSION_CREATE = 4;
		public const PERMISSION_READ = 1;
		public const PERMISSION_UPDATE = 2;
		public const PERMISSION_DELETE = 8;
		public const PERMISSION_SHARE = 16;
		public const PERMISSION_ALL = 31;
	}
	class Share {
		public const SHARE_TYPE_USER = 0;
		public const SHARE_TYPE_GROUP = 1;
		public const SHARE_TYPE_LINK = 3;
		public const STATE_ACCEPTED = 0;
		public const STATE_PENDING = 1;
	}
}

namespace OCP\App {
	interface IAppManager {
	}
}

namespace OCP\Comments {
	interface ICommentsManager {
	}
}

namespace OCP\Files {
	interface Node {
	}
	interface Folder extends Node {
	}
	interface IRootFolder {
	}
	class StorageInvalidException extends \Exception {
	}
	class StorageNotAvailableException extends \Exception {
	}
}

namespace OCP\Share {
	interface IManager {
	}
	interface IShare {
	}
}

namespace OCP\SystemTag {
	interface ISystemTagManager {
	}
	interface ISystemTagObjectMapper {
	}
}

/*
 * Das mitgelieferte MCP-SDK bringt psr/log und psr/container nicht mit
 * (composer "replace" — im Betrieb stellt der Kern sie). Für den eigenständigen
 * Testlauf genügen diese Attrappen.
 */
namespace Psr\Log {
	interface LoggerInterface {
	}
	class NullLogger implements LoggerInterface {
		public function __call(string $name, array $args): void {
		}
	}
}

namespace Psr\Container {
	interface ContainerExceptionInterface extends \Throwable {
	}
	interface NotFoundExceptionInterface extends ContainerExceptionInterface {
	}
	interface ContainerInterface {
	}
}

namespace OCA\OcoMcp\Security {
	class BasicAuthCredentials {
	}
}

namespace {
	require_once __DIR__ . '/../vendor/autoload.php';
	require_once __DIR__ . '/../lib/Controller/McpController.php';
	require_once __DIR__ . '/../lib/Mcp/ServerFactory.php';
	require_once __DIR__ . '/../lib/Mcp/LogAdapter.php';
	require_once __DIR__ . '/../lib/AppInfo/Application.php';

	$failures = [];

	function check(string $label, bool $ok): void {
		global $failures;
		if (!$ok) {
			$failures[] = $label;
		}
	}

	/** Config-Ersatz: liefert genau die Werte, die der Test vorgibt. */
	final class TestConfig implements \OCP\IConfig {
		/** @var array<string,string> */
		private array $werte;
		/** @var array<string,mixed> */
		private array $systemwerte;
		/** @var array<string,string> */
		public array $geschrieben = [];

		public function __construct(array $werte, array $systemwerte = []) {
			$this->werte = $werte;
			$this->systemwerte = $systemwerte;
		}

		// ServerFactory liest hier das Datenverzeichnis für den Sitzungsordner.
		public function getSystemValue($key, $default = '') {
			return $this->systemwerte[$key] ?? $default;
		}

		public function getAppValue(string $app, string $key, string $default = ''): string {
			return $this->werte[$key] ?? $default;
		}

		public function getUserValue($uid, $app, $key, $default = null) {
			return $default;
		}

		public function setAppValue(string $app, string $key, string $value): void {
			// Wie die echte Konfiguration: Geschriebenes ist danach lesbar.
			// Ohne das laeuft die Drosselung der Warnung ins Leere und der
			// Test misst etwas, das es in der Anwendung nicht gibt.
			$this->geschrieben[$key] = $value;
			$this->werte[$key] = $value;
		}
	}

	/** Gruppenverwaltung-Ersatz mit fester Zuordnung. */
	final class TestGroupManager implements \OCP\IGroupManager {
		/** @var array<string,string[]> */
		private array $mitgliedschaften;

		public function __construct(array $mitgliedschaften) {
			$this->mitgliedschaften = $mitgliedschaften;
		}

		public function isInGroup(string $uid, string $gid): bool {
			return \in_array($gid, $this->mitgliedschaften[$uid] ?? [], true);
		}
	}

	/** Protokoll-Ersatz, merkt sich die Meldungen. */
	final class TestLogger implements \OCP\ILogger {
		/** @var string[] */
		public array $warnungen = [];

		public function warning(string $text, array $kontext = []): void {
			$this->warnungen[] = $text;
		}
	}

	/**
	 * Baut den Controller ohne Konstruktor und setzt nur die Felder, die
	 * userHasWriteAccess braucht.
	 */
	function baueController(TestConfig $config, TestGroupManager $gruppen, TestLogger $logger): object {
		$klasse = new \ReflectionClass(\OCA\OcoMcp\Controller\McpController::class);
		$controller = $klasse->newInstanceWithoutConstructor();
		foreach (['config' => $config, 'groupManager' => $gruppen, 'logger' => $logger] as $name => $wert) {
			$feld = $klasse->getProperty($name);
			$feld->setAccessible(true);
			$feld->setValue($controller, $wert);
		}
		return $controller;
	}

	function darfSchreiben(object $controller, string $uid): bool {
		$methode = new \ReflectionMethod($controller, 'userHasWriteAccess');
		$methode->setAccessible(true);
		return (bool)$methode->invoke($controller, $uid);
	}

	/** Server-Attrappe für Application: nur Typen, dazu ein verfügbarer Memcache. */
	final class TestServer {
		public function getMemCacheFactory(): \OCP\ICacheFactory {
			return new class implements \OCP\ICacheFactory {
				public function isAvailable(): bool {
					return true;
				}

				public function create(string $prefix = ''): \OCP\IMemcache {
					return new class implements \OCP\IMemcache {
					};
				}
			};
		}

		public function __call(string $name, array $args): object {
			return match ($name) {
				'getRootFolder' => new class implements \OCP\Files\IRootFolder {
				},
				'getShareManager' => new class implements \OCP\Share\IManager {
				},
				'getUserManager' => new class implements \OCP\IUserManager {
				},
				'getUserSession' => new class implements \OCP\IUserSession {
				},
				'getGroupManager' => new TestGroupManager([]),
				'getSystemTagManager' => new class implements \OCP\SystemTag\ISystemTagManager {
				},
				'getSystemTagObjectMapper' => new class implements \OCP\SystemTag\ISystemTagObjectMapper {
				},
				'getCommentsManager' => new class implements \OCP\Comments\ICommentsManager {
				},
				'getConfig' => new TestConfig([]),
				'getURLGenerator' => new class implements \OCP\IURLGenerator {
				},
				'getAppManager' => new class implements \OCP\App\IAppManager {
				},
				'getLogger' => new TestLogger(),
			};
		}
	}

	/* ---------- Verkabelung: die Aufrufgrenzen bekommen ihren Memcache ---------- */
	// Der CallLimiter allein war immer getestet und grün, der Controller bekam
	// den Memcache aber nie. Deshalb hier über die echte Registrierung der App.
	$gebaut = (new \OCA\OcoMcp\AppInfo\Application())->getContainer()->query(\OCA\OcoMcp\Controller\McpController::class);
	$rateCache = new \ReflectionMethod($gebaut, 'rateCache');
	check('Aufrufgrenzen: der Controller der App hat einen Memcache', $rateCache->invoke($gebaut) instanceof \OCP\IMemcache);

	/* ---------- Ohne write_groups darf niemand ---------- */
	$logger = new TestLogger();
	$controller = baueController(
		new TestConfig([]),
		new TestGroupManager(['alice' => ['admin'], 'bob' => []]),
		$logger
	);
	check('leere Liste: Administrator darf nicht schreiben', darfSchreiben($controller, 'alice') === false);
	check('leere Liste: gewoehnliches Konto darf nicht schreiben', darfSchreiben($controller, 'bob') === false);
	check('leere Liste: Hinweis wird protokolliert', \count($logger->warnungen) === 1);
	check(
		'Hinweis nennt den Weg zur Behebung',
		\count($logger->warnungen) > 0 && \strpos($logger->warnungen[0], 'write_groups') !== false
	);

	/* ---------- Nur benannte Gruppen duerfen ---------- */
	$controller = baueController(
		new TestConfig(['write_groups' => 'mcp-writers, redakteure']),
		new TestGroupManager([
			'alice' => ['admin'],
			'bob'   => ['mcp-writers'],
			'carla' => ['redakteure'],
			'dora'  => ['gaeste'],
		]),
		new TestLogger()
	);
	check('benannte Gruppe: Mitglied darf schreiben', darfSchreiben($controller, 'bob') === true);
	check('benannte Gruppe: zweites Mitglied darf schreiben', darfSchreiben($controller, 'carla') === true);
	check('benannte Gruppe: Administrator ohne Mitgliedschaft darf nicht', darfSchreiben($controller, 'alice') === false);
	check('benannte Gruppe: Fremder darf nicht', darfSchreiben($controller, 'dora') === false);

	/* ---------- Randfaelle der Liste ---------- */
	$controller = baueController(
		new TestConfig(['write_groups' => '  ,  ,  ']),
		new TestGroupManager(['bob' => ['']]),
		new TestLogger()
	);
	check('Liste aus Trennzeichen erlaubt niemandem etwas', darfSchreiben($controller, 'bob') === false);

	$logger = new TestLogger();
	$controller = baueController(
		new TestConfig(['write_groups' => '   ']),
		new TestGroupManager(['bob' => ['admin']]),
		$logger
	);
	check('Liste aus Leerzeichen zaehlt als leer', darfSchreiben($controller, 'bob') === false);
	check('Liste aus Leerzeichen protokolliert den Hinweis', \count($logger->warnungen) === 1);

	/* ---------- Der Hinweis wiederholt sich nicht ununterbrochen ---------- */
	$logger = new TestLogger();
	$config = new TestConfig(['write_warning_logged_at' => (string)\time()]);
	$controller = baueController($config, new TestGroupManager([]), $logger);
	darfSchreiben($controller, 'bob');
	check('frischer Zeitstempel unterdrueckt die Wiederholung', \count($logger->warnungen) === 0);

	/* ---------- Verkabelung: der gebaute Server meldet keine Schreibwerkzeuge an ---------- */
	//
	// userHasWriteAccess() allein zu prüfen genügt nicht: sicherheitskritisch ist
	// die UND-Verknüpfung im Request-Pfad und die Frage, ob der daraus gebaute
	// MCP-Server die Schreibwerkzeuge wirklich weglässt. Beides wird hier
	// zusammen gemessen — über genau die Methode, die auch handle() aufruft.

	/** Werkzeuge, die nur bei Schreibrechten angemeldet werden dürfen. */
	const SCHREIBWERKZEUGE = [
		'files_write',
		'files_mkdir',
		'files_move',
		'files_copy',
		'files_delete',
		'shares_create_link',
		'shares_create_user',
		'shares_delete',
		'tags_assign',
		'tags_remove',
		'comments_add',
		'users_create',
		'users_disable',
		'users_enable',
		'users_set_quota',
		'groups_add_member',
		'groups_remove_member',
	];

	/** Werkzeuge, die es auch ohne Schreibrechte geben muss. */
	const LESEWERKZEUGE = [
		'files_list',
		'files_read',
		'files_search',
		'shares_list',
		'tags_list',
		'comments_list',
		'users_list',
		'groups_list',
		'whoami',
		'quota',
	];

	/** Nutzer-Attrappe für ServerFactory::build(). */
	final class TestUser implements \OCP\IUser {
		public function __construct(private string $uid = 'alice', private string $name = '') {
		}

		public function getUID(): string {
			return $this->uid;
		}

		public function __call(string $name, array $args): mixed {
			return $name === 'getDisplayName' ? $this->name : null;
		}
	}

	/**
	 * Eine Anfrage wie über HTTP: eine Nachricht, die Sitzungskennung aus dem
	 * Kopf, danach Status und Antwort. Ohne Nachricht beendet sie die Sitzung.
	 */
	final class TestAnfrage extends \Mcp\Server\Transport\BaseTransport {
		public int $status = 200;
		public string $antwort = '';

		public function __construct(private ?array $nachricht, public ?\Symfony\Component\Uid\Uuid $sitzung = null) {
			parent::__construct();
			$this->sessionId = $sitzung;
		}

		public function send(string $data, array $context): void {
			$this->status = $context['status_code'] ?? 200;
			$this->antwort = $data;
		}

		public function listen(): mixed {
			if ($this->nachricht === null) {
				$this->handleSessionEnd($this->sessionId);
				return null;
			}
			$this->handleMessage((string)\json_encode(['jsonrpc' => '2.0', 'id' => 1] + $this->nachricht), $this->sessionId);
			$this->sitzung = $this->sessionId;
			if ($this->antwort === '') {
				$this->antwort = \implode('', \array_column($this->getOutgoingMessages($this->sessionId), 'message'));
			}
			return null;
		}
	}

	/** Genau die Entscheidung, die der Request-Pfad trifft — keine Kopie davon. */
	function darfSchreibenLautRequest(object $controller, string $uid): bool {
		$methode = new \ReflectionMethod($controller, 'writeAccessForRequest');
		$methode->setAccessible(true);
		return (bool)$methode->invoke($controller, $uid);
	}

	/**
	 * Liest das Werkzeugregister aus einem gebauten Server.
	 *
	 * Das SDK bietet dafür keinen öffentlichen Weg, deshalb über Reflexion:
	 * Server → Protocol → Request-Handler → RegistryInterface. Findet sich
	 * nichts, liefert die Funktion null; der Test schlägt dann bewusst fehl,
	 * statt still grün zu bleiben.
	 */
	function werkzeugregister(\Mcp\Server $server): ?\Mcp\Capability\RegistryInterface {
		$feld = (new \ReflectionObject($server))->getProperty('protocol');
		$feld->setAccessible(true);
		$protocol = $feld->getValue($server);
		$handlerFeld = (new \ReflectionObject($protocol))->getProperty('requestHandlers');
		$handlerFeld->setAccessible(true);
		foreach ((array)$handlerFeld->getValue($protocol) as $handler) {
			foreach ((new \ReflectionObject($handler))->getProperties() as $eigenschaft) {
				$eigenschaft->setAccessible(true);
				$wert = $eigenschaft->isInitialized($handler) ? $eigenschaft->getValue($handler) : null;
				if ($wert instanceof \Mcp\Capability\RegistryInterface) {
					return $wert;
				}
			}
		}
		return null;
	}

	/**
	 * ServerFactory mit leeren Attrappen. Was ein Test braucht, ersetzt er.
	 *
	 * @param array<class-string, object> $ersatz Schnittstelle → Objekt
	 */
	function baueFabrik(string $datenverzeichnis, array $ersatz = []): \OCA\OcoMcp\Mcp\ServerFactory {
		return new \OCA\OcoMcp\Mcp\ServerFactory(
			$ersatz[\OCP\Files\IRootFolder::class] ?? new class implements \OCP\Files\IRootFolder {
			},
			$ersatz[\OCP\Share\IManager::class] ?? new class implements \OCP\Share\IManager {
			},
			$ersatz[\OCP\IUserManager::class] ?? new class implements \OCP\IUserManager {
			},
			new class implements \OCP\IGroupManager {
			},
			new class implements \OCP\SystemTag\ISystemTagManager {
			},
			new class implements \OCP\SystemTag\ISystemTagObjectMapper {
			},
			new class implements \OCP\Comments\ICommentsManager {
			},
			new TestConfig([], ['datadirectory' => $datenverzeichnis]),
			new class implements \OCP\IURLGenerator {
			},
			new class implements \OCP\App\IAppManager {
				public function isEnabledForUser($appId, $user = null): bool {
					// ai_documents ist optional und für diesen Test bewusst aus.
					return false;
				}
			},
			$ersatz[\OCP\ILogger::class] ?? new class implements \OCP\ILogger {
				public function __call($stufe, $args) {
				}
			}
		);
	}

	/**
	 * Schickt Werkzeugaufrufe in einer eigenen Sitzung durch einen gebauten
	 * Server: dieselbe Kette aus Protokoll, Werkzeug und Sitzungsspeicher wie bei
	 * einer Anfrage, nur ohne HTTP.
	 *
	 * @param list<array{0: string, 1: array<string, mixed>}> $aufrufe Name und Argumente
	 */
	function rufeWerkzeuge(\Mcp\Server $server, array $aufrufe): void {
		$nachrichten = [['jsonrpc' => '2.0', 'id' => 0, 'method' => 'initialize', 'params' => [
			'protocolVersion' => '2025-03-26', 'capabilities' => new \stdClass(), 'clientInfo' => ['name' => 'test', 'version' => '1'],
		]]];
		foreach ($aufrufe as $nr => [$name, $argumente]) {
			$nachrichten[] = ['jsonrpc' => '2.0', 'id' => $nr + 1, 'method' => 'tools/call', 'params' => ['name' => $name, 'arguments' => $argumente]];
		}
		$server->run(new \Mcp\Server\Transport\InMemoryTransport(\array_map('json_encode', $nachrichten)));
	}

	/**
	 * Baut einen echten MCP-Server über ServerFactory und meldet je Werkzeug,
	 * ob es angemeldet wurde.
	 *
	 * @return array<string,bool>|null null, wenn sich das Register nicht lesen lässt
	 */
	function werkzeuge(bool $writeEnabled, string $datenverzeichnis): ?array {
		// isAdmin = true, damit die Benutzer- und Gruppenwerkzeuge überhaupt in
		// Frage kämen — sonst wäre ihr Fehlen kein Beweis.
		$register = werkzeugregister(baueFabrik($datenverzeichnis)->build(new TestUser(), true, $writeEnabled));
		if ($register === null) {
			return null;
		}
		$gefunden = [];
		foreach ([...SCHREIBWERKZEUGE, ...LESEWERKZEUGE] as $name) {
			$gefunden[$name] = $register->hasTool($name);
		}
		return $gefunden;
	}

	/** Räumt den Sitzungsordner wieder weg, den das SDK beim Bauen anlegt. */
	function entferneVerzeichnis(string $pfad): void {
		if (!\is_dir($pfad)) {
			return;
		}
		foreach (\scandir($pfad) ?: [] as $eintrag) {
			if ($eintrag === '.' || $eintrag === '..') {
				continue;
			}
			$voll = $pfad . '/' . $eintrag;
			if (\is_dir($voll)) {
				entferneVerzeichnis($voll);
			} else {
				@\unlink($voll);
			}
		}
		@\rmdir($pfad);
	}

	$datenverzeichnis = \sys_get_temp_dir() . '/oco_mcp-test-' . \getmypid();

	$controller = baueController(
		new TestConfig(['enable_write' => 'yes'], ['datadirectory' => $datenverzeichnis]),
		new TestGroupManager(['alice' => ['admin']]),
		new TestLogger()
	);
	$writeEnabled = darfSchreibenLautRequest($controller, 'alice');
	check('Verkabelung: enable_write ohne write_groups ergibt keine Schreibrechte', $writeEnabled === false);

	$ohneSchreibrechte = werkzeuge($writeEnabled, $datenverzeichnis);
	check('Verkabelung: Werkzeugregister des SDK ist auslesbar', $ohneSchreibrechte !== null);
	foreach (SCHREIBWERKZEUGE as $name) {
		check("ohne Schreibrechte: {$name} ist nicht angemeldet", ($ohneSchreibrechte[$name] ?? true) === false);
	}
	foreach (LESEWERKZEUGE as $name) {
		check("ohne Schreibrechte: {$name} bleibt verfügbar", ($ohneSchreibrechte[$name] ?? false) === true);
	}

	/* ---------- Gegenprobe, damit die Prüfung oben nicht leer grün ist ---------- */
	$controller = baueController(
		new TestConfig(
			['enable_write' => 'yes', 'write_groups' => 'mcp-writers'],
			['datadirectory' => $datenverzeichnis]
		),
		new TestGroupManager(['alice' => ['mcp-writers']]),
		new TestLogger()
	);
	$writeEnabled = darfSchreibenLautRequest($controller, 'alice');
	check('Gegenprobe: Mitglied einer write_group bekommt Schreibrechte', $writeEnabled === true);

	$mitSchreibrechten = werkzeuge($writeEnabled, $datenverzeichnis);
	foreach (SCHREIBWERKZEUGE as $name) {
		check("mit Schreibrechten: {$name} ist angemeldet", ($mitSchreibrechten[$name] ?? false) === true);
	}

	/* ---------- Verkabelung: was ein Aufruf durch das SDK ins Protokoll bringt ---------- */
	// Die Schwärzung allein war getestet und grün, das Kennwort stand trotzdem im
	// Protokoll: als Teil der ganzen Anfrage, die das SDK auf Info-Stufe meldet.
	// Deshalb hier über den gebauten Server, mit der Stufe des SDK selbst.
	$protokoll = new class implements \OCP\ILogger {
		/** @var list<string> */
		public array $zeilen = [];

		public function __call($stufe, $args) {
			$this->zeilen[] = $stufe . ': ' . $args[0];
		}
	};
	$konten = new class implements \OCP\IUserManager {
		/** @var array<string, string> angelegte Konten mit Kennwort */
		public array $angelegt = [];

		public function userExists($uid) {
			return isset($this->angelegt[$uid]);
		}

		public function createUser($uid, $password) {
			$this->angelegt[$uid] = $password;
			return false;
		}
	};
	$server = baueFabrik($datenverzeichnis, [\OCP\ILogger::class => $protokoll, \OCP\IUserManager::class => $konten])
		->build(new TestUser(), true, true);
	rufeWerkzeuge($server, [
		['users_create', ['user_id' => 'neu', 'password' => 'Geheim1!']],
		['users_create', ['user_id' => 'neu', 'password' => 'Geheim2!']],
	]);
	$geschrieben = \implode("\n", $protokoll->zeilen);
	check('Protokoll: die Aufrufe sind beim Werkzeug angekommen', $konten->angelegt === ['neu' => 'Geheim1!']);
	check('Protokoll: kein Kennwort aus einem Aufruf durch das SDK', !\str_contains($geschrieben, 'Geheim'));
	check(
		'Protokoll: beide fehlgeschlagenen Aufrufe stehen darin, mit geschwärztem Kennwort',
		\count($protokoll->zeilen) === 2
		&& \str_starts_with($protokoll->zeilen[1], 'error: MCP: Error while executing tool "users_create": "User already exists: neu".')
		&& \substr_count($geschrieben, '"password":"***"') === 2
	);

	/* ---------- Verkabelung: der gebaute Server trennt die Sitzungen der Konten ---------- */
	/** Jede Anfrage baut den Server neu, wie McpController::handle(). */
	$anfrage = static function (string $konto, ?array $nachricht, ?\Symfony\Component\Uid\Uuid $sitzung = null, array $ersatz = [], bool $schreiben = false) use ($datenverzeichnis): TestAnfrage {
		$anfrage = new TestAnfrage($nachricht, $sitzung);
		baueFabrik($datenverzeichnis, $ersatz)->build(new TestUser($konto), true, $schreiben)->run($anfrage);
		return $anfrage;
	};
	$anmelden = ['method' => 'initialize', 'params' => [
		'protocolVersion' => '2025-03-26', 'capabilities' => new \stdClass(), 'clientInfo' => ['name' => 'test', 'version' => '1'],
	]];
	$ping = ['method' => 'ping'];
	$erste = $anfrage('alice', $anmelden);
	check('Sitzung: initialize liefert eine Kennung und eine Antwort', $erste->sitzung !== null && \str_contains($erste->antwort, '"serverInfo"'));
	check('Sitzung: das eigene Konto arbeitet damit weiter', $anfrage('alice', $ping, $erste->sitzung)->antwort === '{"jsonrpc":"2.0","id":1,"result":{}}');
	$fremd = $anfrage('bob', $ping, $erste->sitzung);
	check('Sitzung: ein anderes Konto bekommt mit derselben Kennung 404', $fremd->status === 404 && \str_contains($fremd->antwort, 'Session not found or has expired.'));
	$anfrage('bob', null, $erste->sitzung);
	check('Sitzung: ein anderes Konto kann sie nicht beenden', $anfrage('alice', $ping, $erste->sitzung)->status === 200);
	foreach (['leere' => '', 'halbe' => '{"client_in', 'verschwundene' => null] as $lage => $inhalt) {
		$defekt = $anfrage('carla', $anmelden)->sitzung;
		$pfad = $datenverzeichnis . '/oco_mcp-sessions/' . \hash('sha256', 'carla') . '/' . $defekt->toRfc4122();
		$inhalt === null ? \unlink($pfad) : \file_put_contents($pfad, $inhalt);
		$ohne = $anfrage('carla', $ping, $defekt);
		check("Sitzung: eine dauerhaft {$lage} Datei ergibt 404 und keinen Serverfehler", $ohne->status === 404 && \str_contains($ohne->antwort, 'Session not found or has expired.'));
	}

	$bobs = $anfrage('bob', $anmelden);
	for ($i = 0; $i < 55; $i++) {
		$letzte = $anfrage('alice', $anmelden);
	}
	$sitzungsdateien = static fn (): array => \glob($datenverzeichnis . '/oco_mcp-sessions/' . \hash('sha256', 'alice') . '/*') ?: [];
	check('Sitzung: nach 56 initialize hat das Konto 50 Sitzungen', \count($sitzungsdateien()) === 50);
	check('Sitzung: die neueste geht', $anfrage('alice', $ping, $letzte->sitzung)->status === 200);
	check('Sitzung: die eines anderen Kontos geht weiter', $anfrage('bob', $ping, $bobs->sitzung)->status === 200);

	// Eine Antwort darf größer sein als eine Sitzungsdatei: Sie steht nur in der
	// laufenden Anfrage. Schlägt das hier fehl, legt das SDK sie woanders ab.
	$viele = new class implements \OCP\IUserManager {
		public function search($muster, $limit = null, $offset = null) {
			return [new TestUser('gross', \str_repeat('n', 1500000))];
		}
	};
	$gross = $anfrage('alice', ['method' => 'tools/call', 'params' => ['name' => 'users_list', 'arguments' => new \stdClass()]], $letzte->sitzung, [\OCP\IUserManager::class => $viele]);
	check('Sitzung: eine Antwort über 1 MiB kommt vollständig an', $gross->status === 200 && \substr_count($gross->antwort, \str_repeat('n', 1500000)) >= 1);
	check('Sitzung: danach geht sie weiter', $anfrage('alice', $ping, $letzte->sitzung)->status === 200);
	$bytes = \array_map('filesize', $sitzungsdateien());
	check('Sitzung: die Antwort hat die Sitzungsdatei nicht vergrößert', $bytes !== [] && \max($bytes) < 1024);

	/* ---------- Verkabelung: shares_create_user schlägt den Empfänger nach ---------- */
	/** Freigabe-Attrappe: gibt zurück, was gesetzt wurde. */
	final class TestFreigabe implements \OCP\Share\IShare {
		private array $werte = [];

		public function __call(string $name, array $args): mixed {
			$feld = \substr($name, 3);
			if (\str_starts_with($name, 'set')) {
				$this->werte[$feld] = $args[0];
				return $this;
			}
			return $this->werte[$feld] ?? null;
		}
	}
	$freigaben = new class implements \OCP\Share\IManager {
		/** @var TestFreigabe[] */
		public array $angelegt = [];

		public function newShare() {
			return new TestFreigabe();
		}

		public function createShare($share) {
			return $this->angelegt[] = $share;
		}
	};
	$dateien = new class implements \OCP\Files\IRootFolder {
		public function getUserFolder($uid) {
			return new class implements \OCP\Files\Folder {
				public function get($pfad) {
					return new class implements \OCP\Files\Node {
					};
				}
			};
		}
	};
	$bob = new class implements \OCP\IUserManager {
		public function get($uid) {
			return \strtolower($uid) === 'bob' ? new TestUser('bob') : null;
		}
	};
	$geteilt = $anfrage('alice', ['method' => 'tools/call', 'params' => ['name' => 'shares_create_user', 'arguments' => ['path' => '/datei.txt', 'share_with' => 'BOB', 'permissions' => 1]]], $letzte->sitzung, [
		\OCP\IUserManager::class => $bob,
		\OCP\Share\IManager::class => $freigaben,
		\OCP\Files\IRootFolder::class => $dateien,
	], true);
	check(
		'Freigabe an "BOB": der gebaute Server speichert die Kennung "bob"',
		\count($freigaben->angelegt) === 1 && $freigaben->angelegt[0]->getSharedWith() === 'bob' && \str_contains($geteilt->antwort, '"isError":false')
	);

	/* ---------- Verkabelung: ein ausgefallener Speicher wird beim Namen genannt ---------- */
	foreach ([
		'antwortet nicht' => new \OCP\Files\StorageNotAvailableException('10.0.0.5: connection refused'),
		'weist die Anmeldung ab' => new \OCP\Files\StorageInvalidException('401 from 10.0.0.5'),
	] as $lage => $ausfall) {
		$gestoert = new class($ausfall) implements \OCP\Files\IRootFolder {
			public function __construct(private \Exception $ausfall) {
			}
			public function getUserFolder($uid) {
				return new class($this->ausfall) implements \OCP\Files\Folder {
					public function __construct(private \Exception $ausfall) {
					}
					public function get($pfad) {
						throw $this->ausfall;
					}
				};
			}
		};
		foreach ([
			'files_read' => ['method' => 'tools/call', 'params' => ['name' => 'files_read', 'arguments' => ['path' => '/extern/plan.txt']]],
			'files_delete' => ['method' => 'tools/call', 'params' => ['name' => 'files_delete', 'arguments' => ['path' => '/extern/plan.txt']]],
			'Ressource' => ['method' => 'resources/read', 'params' => ['uri' => 'owncloud:///extern%2Fplan.txt']],
		] as $weg => $nachricht) {
			$antwort = $anfrage('alice', $nachricht, $letzte->sitzung, [\OCP\Files\IRootFolder::class => $gestoert], true)->antwort;
			check(
				"Speicher {$lage}: {$weg} nennt den Grund, aber keine Adresse",
				\str_contains($antwort, 'The storage of this item is temporarily not available, try again later.') && !\str_contains($antwort, '10.0.0.5')
			);
		}
	}

	entferneVerzeichnis($datenverzeichnis);

	if ($failures) {
		echo "FAIL: MCP write access\n";
		foreach ($failures as $f) {
			echo "  - $f\n";
		}
		exit(1);
	}
	echo "PASS: MCP write access (leere write_groups erlauben niemandem etwas)\n";
}
