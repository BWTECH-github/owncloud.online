<?php
/**
 * MCP Connector for owncloud.online
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0-only
 */
namespace OCA\OcoMcp\Security;

use OCP\IMemcache;

/**
 * Grenzen für Werkzeugaufrufe je Konto.
 *
 * Gedrosselt wurden nur fehlgeschlagene Anmeldungen. Ein gültiges App-Token
 * konnte je HTTP-Anfrage einen JSON-RPC-Batch mit bis zu 100 tools/call
 * schicken (Standard des SDK), und das beliebig oft - auf geteilten
 * Webknoten auch zulasten anderer Instanzen; mit Schreibrecht etwa 100
 * Löschungen oder öffentliche Links je Anfrage.
 */
final class CallLimiter {
	/** Nachrichten je Batch */
	public const MAX_BATCH = 10;
	/** Werkzeugaufrufe je Konto und Minute */
	public const CALLS_PER_MINUTE = 120;
	/** davon schreibende */
	public const WRITES_PER_MINUTE = 30;

	public const WRITE_TOOLS = [
		'files_write', 'files_mkdir', 'files_move', 'files_copy', 'files_delete',
		'shares_create_link', 'shares_create_user', 'shares_delete',
		'tags_assign', 'tags_remove', 'comments_add',
		'users_create', 'users_disable', 'users_enable', 'users_set_quota',
		'groups_add_member', 'groups_remove_member',
	];

	/** Weitere Methoden, die wie ein lesender Werkzeugaufruf zählen: Dateiinhalt lesen, Sitzung anlegen */
	private const COUNTED_METHODS = ['resources/read', 'initialize'];

	/**
	 * Gezählte Aufrufe einer Anfrage: Werkzeugaufrufe mit Name und Argumenten,
	 * COUNTED_METHODS mit dem Namen der Methode und ohne Argumente.
	 *
	 * @return list<array{name: string, arguments: array<mixed>}>|null null, wenn der Batch zu groß ist
	 */
	public static function toolCalls(string $rawBody): ?array {
		$daten = \json_decode($rawBody, true);
		if (!\is_array($daten)) {
			return [];
		}
		$nachrichten = \array_is_list($daten) ? $daten : [$daten];
		if (\count($nachrichten) > self::MAX_BATCH) {
			return null;
		}
		$aufrufe = [];
		foreach ($nachrichten as $n) {
			if (!\is_array($n)) {
				continue;
			}
			$methode = $n['method'] ?? null;
			if (\in_array($methode, self::COUNTED_METHODS, true)) {
				$aufrufe[] = ['name' => $methode, 'arguments' => []];
			} elseif ($methode === 'tools/call') {
				$aufrufe[] = [
					'name' => (string)($n['params']['name'] ?? ''),
					'arguments' => \is_array($n['params']['arguments'] ?? null) ? $n['params']['arguments'] : [],
				];
			}
		}
		return $aufrufe;
	}

	public static function isWrite(string $tool): bool {
		return \in_array($tool, self::WRITE_TOOLS, true);
	}

	/**
	 * Zählt die Aufrufe in der laufenden Minute.
	 *
	 * @param list<array{name: string, arguments: array<mixed>}> $aufrufe
	 * @return int Sekunden bis zum nächsten Versuch, 0 = erlaubt
	 */
	public static function consume(?IMemcache $cache, string $uid, array $aufrufe, int $now): int {
		if ($cache === null || $aufrufe === []) {
			return 0;
		}
		$minute = \intdiv($now, 60);
		$warten = 60 - ($now % 60);
		$schreibend = \count(\array_filter($aufrufe, static fn (array $a): bool => self::isWrite($a['name'])));
		$alle = self::zaehlen($cache, 'c:' . $uid . ':' . $minute, \count($aufrufe));
		if ($alle > self::CALLS_PER_MINUTE) {
			return $warten;
		}
		if ($schreibend > 0 && self::zaehlen($cache, 'w:' . $uid . ':' . $minute, $schreibend) > self::WRITES_PER_MINUTE) {
			return $warten;
		}
		return 0;
	}

	private static function zaehlen(IMemcache $cache, string $key, int $step): int {
		$cache->add($key, 0, 120);
		$wert = $cache->inc($key, $step);
		return \is_int($wert) ? $wert : 0;
	}
}
