<?php
/**
 * MCP Connector for owncloud.online
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0-only
 */
namespace OCA\OcoMcp\Mcp;

use Mcp\Server\Session\SessionStoreInterface;
use Symfony\Component\Uid\Uuid;

/**
 * Die MCP-Sitzungen eines Kontos: eine Datei je Sitzung in einem Ordner, der
 * nach dem SHA-256-Wert der Kontokennung heißt.
 *
 * Der FileSessionStore des SDK kennt kein Konto. Mit ihm konnte jedes
 * angemeldete Konto eine Sitzung fortführen oder beenden, deren Kennung es
 * kannte, und niemand begrenzte Zahl und Größe der Dateien im Datenverzeichnis.
 * Hier ist eine fremde Kennung unbekannt: Das SDK antwortet mit 404, und der
 * Client meldet sich neu an.
 *
 * Das SDK legt außerdem jede Antwort zuerst in der Sitzung ab und holt sie in
 * derselben Anfrage wieder heraus. Diese Antworten bleiben hier im Speicher der
 * Anfrage. In der Datei bekam sonst die falsche von zwei gleichzeitigen Anfragen
 * die Antwort, und Dateiinhalte lagen kurz im Datenverzeichnis. Eine Meldung an
 * eine andere Sitzung (notifications/resources/updated) käme so nicht an; der
 * Connector verschickt keine.
 *
 * Mehrere Webknoten teilen sich die Ablage. Was zwischen zwei Schritten
 * verschwindet, hat ein anderer Prozess weggeräumt und ist kein Fehler.
 */
final class UserSessionStore implements SessionStoreInterface {
	/** So viele Sitzungen hat ein Konto höchstens; danach weicht die am längsten unbenutzte */
	private const MAX_SESSIONS = 50;
	/** Größter Zustand einer Sitzung in Byte; üblich sind einige Hundert */
	private const MAX_BYTES = 1048576;
	/**
	 * So viele Sekunden ohne Anfrage gilt eine Sitzung: 30 Tage. mcp-remote, die
	 * Brücke von Claude Desktop, meldet sich nach einem 404 nicht neu an, sondern
	 * lässt jede weitere Anfrage ohne Antwort. Mit einer Stunde reichte dafür
	 * eine Mittagspause. Die Kennung ersetzt keine Anmeldung: Jede Anfrage
	 * braucht das App-Passwort.
	 */
	private const TTL = 2592000;
	/**
	 * Reste verschwinden früher: Zwischendateien, leere Ordner und die Sitzungen
	 * der früheren gemeinsamen Ablage, die nur eine Stunde galten
	 */
	private const LEFTOVER_TTL = 3600;
	/** So oft wird eine fehlende oder unbrauchbare Datei noch einmal gelesen, siehe load() */
	private const READ_RETRIES = 20;
	/** Pause davor in Mikrosekunden */
	private const READ_PAUSE = 5000;

	private const ACCOUNT_DIR = '/^[0-9a-f]{64}$/D';
	/** Die Kennung, beim Schreiben mit Zusatz; ohne Zufallsteil schrieb der FileSessionStore */
	private const SESSION_FILE = '/^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})((?:\.[0-9a-f]{8})?\.tmp)?$/D';

	private readonly string $dir;
	/** @var array<string, string> Zustand samt Antworten, die diese Anfrage noch abholt */
	private array $unsent = [];

	/** @param (\Closure(int): void)|null $pause wartet so viele Mikrosekunden; nur Tests geben etwas an */
	public function __construct(
		private readonly string $base,
		string $uid,
		private readonly ?\Closure $pause = null
	) {
		if ($uid === '') {
			throw new \InvalidArgumentException('MCP sessions need an account.');
		}
		$this->dir = $base . '/' . \hash('sha256', $uid);
		if (!\is_dir($this->dir)) {
			@\mkdir($this->dir, 0770, true);
		}
		if (!\is_dir($this->dir) || !\is_writable($this->dir)) {
			throw new \RuntimeException('MCP session folder "' . $this->dir . '" is not writable.');
		}
	}

	public function exists(Uuid $id): bool {
		return $this->load($id) !== false;
	}

	public function read(Uuid $id): string|false {
		return $this->unsent[$id->toRfc4122()] ?? $this->load($id);
	}

	public function write(Uuid $id, string $data): bool {
		unset($this->unsent[$id->toRfc4122()]);
		$state = \json_decode($data, true);
		if (!empty($state['_mcp']['outgoing_queue'])) {
			$this->unsent[$id->toRfc4122()] = $data;
			$state['_mcp']['outgoing_queue'] = [];
			$data = (string)\json_encode($state);
		}
		// Der Client bestimmt die Größe mit: Das SDK hebt jede Antwort auf, die er
		// unverlangt schickt. Der vorige Zustand bleibt dann stehen.
		if (\strlen($data) > self::MAX_BYTES) {
			return false;
		}

		$file = $this->file($id);
		\clearstatcache(true, $file);
		$known = \is_file($file);
		if (!self::replace($file, $data)) {
			// Das Aufräumen kann den leeren Ordner eben entfernt haben.
			@\mkdir($this->dir, 0770, true);
			if (!self::replace($file, $data)) {
				return false;
			}
		}
		if (!$known) {
			$this->makeRoomFor($id->toRfc4122());
		}
		return true;
	}

	public function destroy(Uuid $id): bool {
		unset($this->unsent[$id->toRfc4122()]);
		@\unlink($this->file($id));
		return true;
	}

	/**
	 * Entfernt abgelaufene Sitzungen aller Konten, auch derer, die nicht
	 * wiederkommen, und die der früheren gemeinsamen Ablage: Dort lagen die
	 * Dateien direkt im Basisordner.
	 *
	 * @return list<Uuid>
	 */
	public function gc(): array {
		$deleted = self::removeExpired($this->base, self::LEFTOVER_TTL);
		foreach (self::names($this->base) as $name) {
			$dir = $this->base . '/' . $name;
			if (\preg_match(self::ACCOUNT_DIR, $name) !== 1 || \is_link($dir) || !\is_dir($dir)) {
				continue;
			}
			\array_push($deleted, ...self::removeExpired($dir, self::TTL));
			// Nur ein leerer Ordner lässt sich so entfernen.
			if ((self::age($dir) ?? 0) > self::LEFTOVER_TTL) {
				@\rmdir($dir);
			}
		}
		return $deleted;
	}

	/**
	 * Der gespeicherte Zustand, false für eine unbekannte oder abgelaufene Sitzung.
	 *
	 * Netzlaufwerke und eingehängte Windows-Laufwerke ersetzen eine Datei nicht in
	 * einem Schritt, siehe replace(): Kurz fehlt sie, ist leer oder lässt sich
	 * nicht öffnen. Eine parallele Anfrage bekam dann 404 oder scheiterte am
	 * leeren Inhalt. Bleibt er unbrauchbar, ist die Sitzung unbekannt, und der
	 * Client meldet sich neu an.
	 */
	private function load(Uuid $id): string|false {
		$file = $this->file($id);
		for ($retries = self::READ_RETRIES; ; $retries--) {
			$age = self::age($file);
			if ($age !== null && $age > self::TTL) {
				return false;
			}
			$data = $age === null ? false : @\file_get_contents($file);
			if ($data !== false && \is_array(\json_decode($data, true))) {
				return $data;
			}
			if ($retries === 0) {
				return false;
			}
			($this->pause ?? \usleep(...))(self::READ_PAUSE);
		}
	}

	/** Verdrängt die am längsten unbenutzten Sitzungen des Kontos, nie die eben angelegte. */
	private function makeRoomFor(string $current): void {
		$others = [];
		foreach (self::names($this->dir) as $name) {
			if ($name !== $current && \preg_match(self::SESSION_FILE, $name, $parts) === 1 && !isset($parts[2])) {
				$others[$name] = 0;
			}
		}
		if (\count($others) < self::MAX_SESSIONS) {
			return;
		}
		foreach (\array_keys($others) as $name) {
			$others[$name] = self::age($this->dir . '/' . $name) ?? \PHP_INT_MAX;
		}
		\asort($others);
		foreach (\array_slice(\array_keys($others), self::MAX_SESSIONS - 1) as $name) {
			@\unlink($this->dir . '/' . $name);
		}
	}

	/** @return list<Uuid> */
	private static function removeExpired(string $dir, int $ttl): array {
		$deleted = [];
		foreach (self::names($dir) as $name) {
			$path = $dir . '/' . $name;
			if (\preg_match(self::SESSION_FILE, $name, $parts) === 1
				&& !\is_link($path) && \is_file($path)
				&& (self::age($path) ?? 0) > (isset($parts[2]) ? self::LEFTOVER_TTL : $ttl)
				&& @\unlink($path)) {
				$deleted[] = Uuid::fromString($parts[1]);
			}
		}
		return $deleted;
	}

	/**
	 * Schreibt über eine Zwischendatei, die nur diese Anfrage kennt. Der
	 * FileSessionStore nahm je Sitzung immer dieselbe: Gleichzeitige Anfragen
	 * konnten die Sitzung damit leeren, und jede weitere scheiterte.
	 */
	private static function replace(string $file, string $data): bool {
		$tmp = $file . '.' . \bin2hex(\random_bytes(4)) . '.tmp';
		if (@\file_put_contents($tmp, $data) === \strlen($data)) {
			// Auf einem Netzlaufwerk setzt sonst dessen Uhr die Zeit.
			@\touch($tmp, \time());
			if (@\rename($tmp, $file)) {
				return true;
			}
		}
		@\unlink($tmp);
		return false;
	}

	private function file(Uuid $id): string {
		return $this->dir . '/' . $id->toRfc4122();
	}

	/** Sekunden seit der letzten Änderung, null für einen verschwundenen Eintrag */
	private static function age(string $path): ?int {
		$time = @\filemtime($path);
		return $time === false ? null : \time() - $time;
	}

	/** @return list<string> */
	private static function names(string $dir): array {
		return @\scandir($dir) ?: [];
	}
}
