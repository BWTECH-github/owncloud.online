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

namespace OCA\DAV\DAV;

use Doctrine\DBAL\Connection;
use OCP\IDBConnection;
use OCP\ILogger;

/**
 * Entfernt beim Löschen eines Kontos dessen Zeilen in oc_dav_properties.
 *
 * Der HookManager löscht Kalender, Abonnements, Adressbücher und Freigaben des
 * Kontos direkt im Backend, nicht über DAV; MiscCustomPropertiesBackend bekommt
 * davon nichts mit. Ohne diese Klasse blieben die Eigenschaften als Waisen zurück.
 */
class AccountPropertiesCleaner {
	/** Zeilen aus oc_dav_properties je Durchgang */
	private const BATCH_SIZE = 1000;

	/** Werte je IN-Liste: Oracle erlaubt 1000, ältere SQLite 999 Parameter je Anweisung */
	private const CHUNK_SIZE = 400;

	/** @var IDBConnection */
	private $connection;

	/** @var ILogger */
	private $logger;

	/**
	 * @param IDBConnection $connection
	 * @param ILogger $logger
	 */
	public function __construct(IDBConnection $connection, ILogger $logger) {
		$this->connection = $connection;
		$this->logger = $logger;
	}

	/**
	 * Löscht alles unter calendars/<Konto> und addressbooks/users/<Konto> in jeder
	 * Schreibweise, die Sabre diesem Konto zuordnet (strtolower wie AccountMapper),
	 * und die Pfade der Freigaben des Kontos bei den Empfängern.
	 *
	 * @param string $uid
	 * @param string[] $sharedNames Namen geteilter Sammlungen beim Empfänger, <uri>_shared_by_<Konto>
	 * @return int Zahl der gelöschten Zeilen
	 */
	public function deleteForAccount($uid, array $sharedNames) {
		try {
			$lowerUid = \strtolower($uid);
			$deleted = $this->deleteMatching(
				$this->homePatterns($uid),
				static function (array $parts) use ($lowerUid) {
					return \strtolower($parts['user']) === $lowerUid;
				}
			);

			$sharedNames = $this->withoutOwnCollections($sharedNames);
			if ($sharedNames !== []) {
				$shared = \array_flip($sharedNames);
				$deleted += $this->deleteMatching(
					[
						$this->connection->escapeLikeParameter('calendars/') . '%',
						$this->connection->escapeLikeParameter('addressbooks/users/') . '%',
					],
					static function (array $parts) use ($shared) {
						return $parts['collection'] !== null && isset($shared[$parts['collection']]);
					}
				);
			}
			return $deleted;
		} catch (\Throwable $e) {
			// Nur Aufräumen: Das Löschen des Kontos soll daran nicht scheitern.
			$this->logger->logException($e, ['app' => 'dav']);
			return 0;
		}
	}

	/**
	 * LIKE-Muster für die Zuhause des Kontos. Nur das erste Zeichen wird in beiden
	 * Schreibweisen gesucht, das genaue Konto prüft deleteForAccount() je Zeile.
	 *
	 * @param string $uid
	 * @return string[]
	 */
	private function homePatterns($uid) {
		$first = \mb_substr($uid, 0, 1);
		$patterns = [];
		foreach (['calendars/', 'addressbooks/users/'] as $root) {
			foreach (\array_unique([\strtolower($first), \strtoupper($first)]) as $variant) {
				$patterns[] = $this->connection->escapeLikeParameter($root . $variant) . '%';
			}
		}
		return $patterns;
	}

	/**
	 * Hat jemand eine eigene Sammlung, die genau so heißt wie eine Freigabe des Kontos,
	 * bleiben die Zeilen unter diesem Namen stehen.
	 *
	 * @param string[] $sharedNames
	 * @return string[]
	 */
	private function withoutOwnCollections(array $sharedNames) {
		$sharedNames = \array_values(\array_unique($sharedNames));
		foreach (['calendars', 'addressbooks'] as $table) {
			foreach (\array_chunk($sharedNames, self::CHUNK_SIZE) as $chunk) {
				$result = $this->connection->executeQuery(
					"SELECT `uri` FROM `*PREFIX*$table` WHERE `uri` IN (?)",
					[$chunk],
					[Connection::PARAM_STR_ARRAY]
				);
				$taken = \array_column($result->fetchAllAssociative(), 'uri');
				$result->free();
				$sharedNames = \array_values(\array_diff($sharedNames, $taken));
			}
		}
		return $sharedNames;
	}

	/**
	 * @param string[] $patterns LIKE-Muster für propertypath
	 * @param callable $matches bekommt die Teile eines Pfads, true heißt löschen
	 * @return int Zahl der gelöschten Zeilen
	 */
	private function deleteMatching(array $patterns, callable $matches) {
		$conditions = \implode(' OR ', \array_fill(0, \count($patterns), '`propertypath` LIKE ?'));
		$select = $this->connection->prepare(
			'SELECT `id`, `propertypath` FROM `*PREFIX*dav_properties`'
			. " WHERE `id` > ? AND ($conditions) ORDER BY `id` ASC",
			self::BATCH_SIZE
		);

		$deleted = 0;
		$lastId = 0;
		do {
			$result = $select->executeQuery(\array_merge([$lastId], $patterns));
			$rows = $result->fetchAllAssociative();
			$result->free();
			if ($rows === []) {
				break;
			}
			$lastId = (int)$rows[\count($rows) - 1]['id'];

			$doomed = [];
			foreach ($rows as $row) {
				$parts = $this->parsePath((string)$row['propertypath']);
				if ($parts !== null && $matches($parts)) {
					$doomed[(int)$row['id']] = (string)$row['propertypath'];
				}
			}
			$deleted += $this->deleteRows($doomed);
		} while (\count($rows) === self::BATCH_SIZE);

		return $deleted;
	}

	/**
	 * @param string $path
	 * @return array|null user und collection (null beim Zuhause selbst)
	 */
	private function parsePath($path) {
		$parts = \explode('/', $path);
		if ($parts[0] === 'calendars' && isset($parts[1])) {
			$segments = \array_slice($parts, 1);
		} elseif ($parts[0] === 'addressbooks' && ($parts[1] ?? null) === 'users' && isset($parts[2])) {
			$segments = \array_slice($parts, 2);
		} else {
			return null;
		}
		return ['user' => $segments[0], 'collection' => $segments[1] ?? null];
	}

	/**
	 * @param string[] $rows id => propertypath
	 * @return int
	 */
	private function deleteRows(array $rows) {
		$deleted = 0;
		// Mit dem Pfad: Hat ein gleichzeitiges MOVE die Zeile umgehängt, bleibt sie stehen.
		foreach (\array_chunk($rows, (int)(self::CHUNK_SIZE / 2), true) as $chunk) {
			$deleted += $this->connection->executeStatement(
				'DELETE FROM `*PREFIX*dav_properties` WHERE `id` IN (?) AND `propertypath` IN (?)',
				[\array_keys($chunk), \array_values($chunk)],
				[Connection::PARAM_INT_ARRAY, Connection::PARAM_STR_ARRAY]
			);
		}
		return $deleted;
	}
}
