<?php
/**
 * MCP Connector for owncloud.online
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0-only
 *
 * Modified by BW-Tech GmbH on 2026-12-26.
 * Changes:
 *   - texts of comments and AI questions are replaced as well
 *   - info messages of the SDK are dropped, they contain the whole request
 */
namespace OCA\OcoMcp\Mcp;

use OCP\ILogger;
use Psr\Log\LoggerInterface;

/**
 * PSR-3-Brücke vom MCP-SDK ins Protokoll von owncloud.online (App oco_mcp).
 *
 * Ohne sie schrieb das SDK in einen NullLogger: Fehler der Werkzeuge
 * (Speicherausfall, fehlende Rechte, Ausnahmen aus Kern-Managern) sah der
 * Betrieb nie. Das SDK legt bei Fehlern die vollständigen Argumente eines
 * Aufrufs in den Kontext (CallToolHandler) - Kennwörter (users_create),
 * Dateiinhalte (files_write), Kommentare und Fragen an die KI werden hier
 * vorher ersetzt.
 *
 * Info- und Debug-Meldungen des SDK gehen nicht weiter. Auf Info-Stufe meldet
 * es jede eingehende Anfrage als einen Text (Protocol::processInput()), und
 * darin findet die Schwärzung nach Schlüsselnamen nichts: Mit loglevel 1
 * standen Kennwörter und Dateiinhalte im Protokoll. Schreibende Aufrufe hält
 * McpController::logWriteCalls() mit Konto und Ziel fest, ohne Inhalte.
 *
 * Bewusst ohne AbstractLogger/LogLevel: psr/log stellt der Kern (Version 3),
 * das mitgelieferte SDK bringt es nicht mit.
 */
final class LogAdapter implements LoggerInterface {
	/** Schlüssel, deren Werte nie ins Protokoll gehören (Teilwort, ohne Groß-/Kleinschreibung) */
	private const GEHEIM = ['password', 'secret', 'token', 'content', 'base64', 'data', 'authorization'];
	/** Ebenso der Text eines Kommentars (comments_add) und die Frage an die KI (ai_ask); hier zählt der ganze Schlüssel */
	private const TEXTE = ['message', 'question'];
	/** Stufen, die weitergehen; info und debug fehlen mit Absicht (siehe oben) */
	private const STUFEN = ['emergency', 'alert', 'critical', 'error', 'warning', 'notice'];

	public function __construct(private readonly ILogger $logger) {
	}

	public function emergency(string|\Stringable $message, array $context = []): void {
		$this->log('emergency', $message, $context);
	}

	public function alert(string|\Stringable $message, array $context = []): void {
		$this->log('alert', $message, $context);
	}

	public function critical(string|\Stringable $message, array $context = []): void {
		$this->log('critical', $message, $context);
	}

	public function error(string|\Stringable $message, array $context = []): void {
		$this->log('error', $message, $context);
	}

	public function warning(string|\Stringable $message, array $context = []): void {
		$this->log('warning', $message, $context);
	}

	public function notice(string|\Stringable $message, array $context = []): void {
		$this->log('notice', $message, $context);
	}

	public function info(string|\Stringable $message, array $context = []): void {
	}

	public function debug(string|\Stringable $message, array $context = []): void {
	}

	public function log($level, string|\Stringable $message, array $context = []): void {
		$stufe = \strtolower((string)$level);
		if (!\in_array($stufe, self::STUFEN, true)) {
			return;
		}
		$ausnahme = $context['exception'] ?? null;
		unset($context['exception']);
		$text = 'MCP: ' . (string)$message;
		$rest = self::redact($context);
		if ($rest !== []) {
			$text .= ' ' . \mb_substr((string)\json_encode($rest, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PARTIAL_OUTPUT_ON_ERROR), 0, 2000);
		}
		if ($ausnahme instanceof \Throwable) {
			$text .= ' (' . \get_class($ausnahme) . ': ' . \mb_substr($ausnahme->getMessage(), 0, 300) . ')';
		}
		$this->logger->{$stufe}($text, ['app' => 'oco_mcp']);
	}

	/**
	 * @param array<mixed> $context
	 * @return array<mixed>
	 */
	public static function redact(array $context): array {
		$aus = [];
		foreach ($context as $schluessel => $wert) {
			$name = \strtolower((string)$schluessel);
			$geheim = \in_array($name, self::TEXTE, true);
			foreach (self::GEHEIM as $teil) {
				if (\str_contains($name, $teil)) {
					$geheim = true;
					break;
				}
			}
			if ($geheim) {
				$aus[$schluessel] = '***';
			} elseif (\is_array($wert)) {
				$aus[$schluessel] = self::redact($wert);
			} elseif (\is_object($wert)) {
				$aus[$schluessel] = '[' . \get_class($wert) . ']';
			} else {
				$aus[$schluessel] = $wert;
			}
		}
		return $aus;
	}
}
