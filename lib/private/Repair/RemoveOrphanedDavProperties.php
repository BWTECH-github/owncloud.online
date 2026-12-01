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

namespace OC\Repair;

use Doctrine\DBAL\Connection;
use Doctrine\DBAL\ParameterType;
use OCP\IConfig;
use OCP\IDBConnection;
use OCP\ILogger;
use OCP\Migration\IOutput;
use OCP\Migration\IRepairStep;

/**
 * Entfernt Zeilen aus oc_dav_properties, deren Kalender, Adressbuch, Termin oder
 * Kontakt es nicht mehr gibt.
 *
 * Bis 11.0.29 hat MiscCustomPropertiesBackend diese Zeilen beim Löschen und
 * Verschieben nie angefasst: Sabre ruft es erst auf, wenn der Knoten schon weg
 * ist. Auch das Löschen eines Kontos lässt sie liegen.
 *
 * Gelöscht wird nur, was nachweislich ins Leere zeigt. Die Pfade werden so
 * aufgelöst wie in Sabre (RootCollection, CalendarHome, UserAddressBooks):
 *
 *   calendars/<Konto>[/<Kalender>[/<Termin>]]
 *   addressbooks/users/<Konto>[/<Adressbuch>[/<Kontakt>]]
 *
 * Geteilte Kalender und Adressbücher beim Empfänger (<uri>_shared_by_<Besitzer>)
 * bleiben, solange es das Konto des Besitzers gibt; ob die Freigabe selbst noch
 * besteht, ist wegen Gruppenfreigaben nicht sicher zu klären. Immer stehen bleiben
 * Abonnements, inbox, outbox und notifications, das System-Adressbuch, Principals,
 * alle anderen Bäume und jeder Pfad, der sich nicht so zerlegen lässt. Konten,
 * Sammlungen, Termine und Kontakte werden ohne Rücksicht auf Groß-/Kleinschreibung
 * gesucht; im Zweifel bleibt die Zeile.
 */
class RemoveOrphanedDavProperties implements IRepairStep {
	/**
	 * appconfig der App dav, gesetzt nach dem ersten vollständigen Lauf. Neuer Name,
	 * seit Freigaben gelöschter Besitzer mitgehen: Wo die erste Fassung schon lief,
	 * soll diese noch einmal laufen.
	 */
	public const DONE_KEY = 'orphaned_properties_removed_v2';

	/** Vermerk der ersten Fassung, wird beim Lauf entfernt */
	private const OLD_DONE_KEY = 'orphaned_properties_removed';

	/** Zeilen aus oc_dav_properties je Durchgang */
	public const BATCH_SIZE = 1000;

	/** Werte je IN-Liste: Oracle erlaubt 1000, ältere SQLite 999 Parameter je Anweisung */
	private const CHUNK_SIZE = 400;

	private const CALENDAR = 'calendar';
	private const ADDRESS_BOOK = 'addressbook';

	/** Kinder eines Kalender-Zuhauses, die keine Kalender sind (CalendarHome::getChild) */
	private const CALENDAR_HOME_NODES = ['inbox', 'outbox', 'notifications'];

	/** Namensteil geteilter Sammlungen beim Empfänger (CalDavBackend, CardDavBackend) */
	private const SHARED_MARKER = '_shared_by_';

	/** @var IDBConnection */
	private $connection;

	/** @var IConfig */
	private $config;

	/** @var ILogger */
	private $logger;

	/**
	 * @param IDBConnection $connection
	 * @param IConfig $config
	 * @param ILogger $logger
	 */
	public function __construct(IDBConnection $connection, IConfig $config, ILogger $logger) {
		$this->connection = $connection;
		$this->config = $config;
		$this->logger = $logger;
	}

	/**
	 * @return string
	 */
	public function getName() {
		return 'Remove properties of deleted calendars, address books, events and contacts';
	}

	/**
	 * @param IOutput $output
	 */
	public function run(IOutput $output) {
		if ($this->config->getAppValue('dav', self::DONE_KEY, 'no') === 'yes') {
			$output->info('Nothing to do, done before.');
			return;
		}

		try {
			$removed = $this->removeOrphans(false);
		} catch (\Throwable $e) {
			// Nur Aufräumen: Ein Fehler darf kein Update abbrechen. Ohne Vermerk läuft der Schritt beim nächsten Mal erneut.
			$this->logger->logException($e, ['app' => 'core']);
			$output->warning('Could not remove orphaned properties: ' . $e->getMessage());
			return;
		}

		$this->config->setAppValue('dav', self::DONE_KEY, 'yes');
		$this->config->deleteAppValue('dav', self::OLD_DONE_KEY);
		$output->info("Removed $removed properties of deleted calendars, address books, events and contacts.");
	}

	/**
	 * Sucht verwaiste Zeilen unter calendars/ und addressbooks/users/ und entfernt sie.
	 *
	 * @param bool $dryRun nur zählen
	 * @param int $batchSize Zeilen je Durchgang
	 * @return int Zahl der entfernten, bei $dryRun der gefundenen Zeilen
	 */
	public function removeOrphans($dryRun, $batchSize = self::BATCH_SIZE) {
		$select = $this->connection->prepare(
			'SELECT `id`, `propertypath` FROM `*PREFIX*dav_properties`'
			. ' WHERE `id` > ? AND (`propertypath` LIKE ? OR `propertypath` LIKE ?) ORDER BY `id` ASC',
			$batchSize
		);
		$calendarPaths = $this->connection->escapeLikeParameter('calendars/') . '%';
		$addressBookPaths = $this->connection->escapeLikeParameter('addressbooks/users/') . '%';

		$count = 0;
		$lastId = 0;
		do {
			$result = $select->executeQuery([$lastId, $calendarPaths, $addressBookPaths]);
			$rows = $result->fetchAllAssociative();
			$result->free();
			if ($rows === []) {
				break;
			}
			$lastId = (int)$rows[\count($rows) - 1]['id'];

			$orphans = $this->findOrphans($rows);
			$count += $dryRun ? \count($orphans) : $this->deleteRows($orphans);
		} while (\count($rows) === $batchSize);

		return $count;
	}

	/**
	 * @param array[] $rows Zeilen mit id und propertypath
	 * @return string[] verwaiste Zeilen, id => propertypath
	 */
	private function findOrphans(array $rows) {
		$entries = [];
		foreach ($rows as $row) {
			$entry = $this->parsePath((string)$row['propertypath']);
			if ($entry !== null) {
				$entry['id'] = (int)$row['id'];
				$entry['path'] = (string)$row['propertypath'];
				$entries[] = $entry;
			}
		}
		if ($entries === []) {
			return [];
		}

		// Konten der Pfade und Besitzer geteilter Sammlungen in einem Zug auflösen
		$users = [];
		foreach ($entries as $entry) {
			$users[] = $entry['user'];
			if ($entry['collection'] !== null) {
				foreach ($this->sharedOwners($entry['collection']) as $owner) {
					if ($owner !== '') {
						$users[] = $owner;
					}
				}
			}
		}
		[$principals, $hasAccount] = $this->resolveUsers($users);
		$allPrincipals = \array_merge(...\array_values($principals));
		$calendars = $this->collectionsByPrincipal('calendars', $allPrincipals);
		$subscriptions = $this->collectionsByPrincipal('calendarsubscriptions', $allPrincipals);
		$addressBooks = $this->collectionsByPrincipal('addressbooks', $allPrincipals);

		$orphans = [];
		$pendingChildren = [];
		$childNames = [self::CALENDAR => [], self::ADDRESS_BOOK => []];
		$allCollections = [$calendars, $subscriptions, $addressBooks];
		foreach ($entries as $index => $entry) {
			$userPrincipals = $principals[$entry['user']];
			if ($entry['collection'] === null) {
				// Zuhause: verwaist nur ohne Konto und ohne jede Sammlung unter dem Pfad
				if ($this->isGone($entry['user'], $principals, $hasAccount, $allCollections)) {
					$orphans[$entry['id']] = $entry['path'];
				}
				continue;
			}
			if ($this->isSchedulingNode($entry['type'], $entry['collection'])) {
				continue;
			}
			if ($entry['type'] === self::CALENDAR
				&& $this->findCollections($subscriptions, $userPrincipals, $entry['collection']) !== []) {
				continue;
			}
			$collections = $entry['type'] === self::CALENDAR ? $calendars : $addressBooks;
			$ids = $this->findCollections($collections, $userPrincipals, $entry['collection']);
			if ($ids === []) {
				// Geteilt: verwaist nur, wenn es den Besitzer nicht mehr gibt (jede Lesart des Namens)
				foreach ($this->sharedOwners($entry['collection']) as $owner) {
					if ($owner === '' || !$this->isGone($owner, $principals, $hasAccount, $allCollections)) {
						continue 2;
					}
				}
				$orphans[$entry['id']] = $entry['path'];
				continue;
			}
			if ($entry['child'] !== null) {
				foreach ($ids as $id) {
					$childNames[$entry['type']][$id][$entry['child']] = true;
				}
				$pendingChildren[$index] = $ids;
			}
		}

		$existingChildren = $this->findExistingChildren($childNames);
		foreach ($pendingChildren as $index => $ids) {
			$entry = $entries[$index];
			if (!$this->childExists($existingChildren[$entry['type']], $ids, $entry['child'])) {
				$orphans[$entry['id']] = $entry['path'];
			}
		}

		return $orphans;
	}

	/**
	 * Zerlegt einen Pfad aus dem CalDAV- oder CardDAV-Baum der Konten.
	 *
	 * @param string $path
	 * @return array|null type, user, collection, child; null für alles andere
	 */
	private function parsePath($path) {
		$parts = \explode('/', $path);
		if ($parts[0] === 'calendars') {
			$type = self::CALENDAR;
			$segments = \array_slice($parts, 1);
		} elseif ($parts[0] === 'addressbooks' && ($parts[1] ?? null) === 'users') {
			$type = self::ADDRESS_BOOK;
			$segments = \array_slice($parts, 2);
		} else {
			return null;
		}

		// Zuhause, Sammlung oder Eintrag; tiefer reichen CalDAV und CardDAV nicht
		if ($segments === [] || \count($segments) > 3 || \in_array('', $segments, true)) {
			return null;
		}

		return [
			'type' => $type,
			'user' => $segments[0],
			'collection' => $segments[1] ?? null,
			'child' => $segments[2] ?? null,
		];
	}

	/**
	 * Principals, unter denen Sabre den Kontoteil eines Pfads auflöst: das Konto aus
	 * oc_accounts wie AccountMapper::getByUid() (lower_user_id) und, für Reste ohne
	 * Konto, der Pfad selbst.
	 *
	 * @param string[] $users
	 * @return array [string[][] Principals je Kontoteil, bool[] Kontoteile mit Konto]
	 */
	private function resolveUsers(array $users) {
		$principals = [];
		$usersByLowerId = [];
		foreach (\array_unique($users) as $user) {
			$principals[$user] = ['principals/users/' . $user];
			foreach (\array_unique([\strtolower($user), \mb_strtolower($user)]) as $lowerId) {
				$usersByLowerId[$lowerId][] = $user;
			}
		}

		$hasAccount = [];
		$accounts = $this->selectIn(
			'SELECT `user_id`, `lower_user_id` FROM `*PREFIX*accounts` WHERE `lower_user_id` IN (?)',
			\array_keys($usersByLowerId)
		);
		foreach ($accounts as $account) {
			foreach ($usersByLowerId[(string)$account['lower_user_id']] ?? [] as $user) {
				$principals[$user][] = 'principals/users/' . $account['user_id'];
				$hasAccount[$user] = true;
			}
		}

		return [$principals, $hasAccount];
	}

	/**
	 * @param string $table calendars, calendarsubscriptions oder addressbooks
	 * @param string[] $principals
	 * @return array[] Principal => Liste aus id und uri
	 */
	private function collectionsByPrincipal($table, array $principals) {
		$collections = [];
		$rows = $this->selectIn(
			"SELECT `id`, `principaluri`, `uri` FROM `*PREFIX*$table` WHERE `principaluri` IN (?)",
			$principals
		);
		foreach ($rows as $row) {
			$collections[(string)$row['principaluri']][] = ['id' => (int)$row['id'], 'uri' => (string)$row['uri']];
		}
		return $collections;
	}

	/**
	 * Ein Konto gilt als gelöscht, wenn es kein Konto und keine Sammlung mehr hat.
	 *
	 * @param string $user
	 * @param string[][] $principals Ergebnis von resolveUsers()
	 * @param bool[] $hasAccount Ergebnis von resolveUsers()
	 * @param array[] $collectionMaps Ergebnisse von collectionsByPrincipal()
	 * @return bool
	 */
	private function isGone($user, array $principals, array $hasAccount, array $collectionMaps) {
		return !isset($hasAccount[$user]) && !$this->hasCollection($collectionMaps, $principals[$user]);
	}

	/**
	 * Besitzer, die der Name einer geteilten Sammlung (<uri>_shared_by_<Besitzer>)
	 * meinen kann, auch URL-dekodiert und bei mehrfacher Marke; leer, wenn er keine
	 * Freigabe bezeichnet.
	 *
	 * @param string $collection
	 * @return string[]
	 */
	private function sharedOwners($collection) {
		$owners = [];
		foreach (\array_unique([$collection, \urldecode($collection)]) as $name) {
			$offset = 0;
			while (($position = \stripos($name, self::SHARED_MARKER, $offset)) !== false) {
				$owners[] = (string)\substr($name, $position + \strlen(self::SHARED_MARKER));
				$offset = $position + 1;
			}
		}
		return \array_values(\array_unique($owners));
	}

	/**
	 * @param array[] $collectionMaps Ergebnisse von collectionsByPrincipal()
	 * @param string[] $principals
	 * @return bool
	 */
	private function hasCollection(array $collectionMaps, array $principals) {
		foreach ($collectionMaps as $collections) {
			foreach ($principals as $principal) {
				if (!empty($collections[$principal])) {
					return true;
				}
			}
		}
		return false;
	}

	/**
	 * @param string $type
	 * @param string $collection Name der Sammlung im Pfad
	 * @return bool
	 */
	private function isSchedulingNode($type, $collection) {
		if ($type !== self::CALENDAR) {
			return false;
		}
		foreach ($this->nameVariants($collection) as $name) {
			if (\in_array($name, self::CALENDAR_HOME_NODES, true)) {
				return true;
			}
		}
		return false;
	}

	/**
	 * IDs der Sammlungen der Principals, deren uri zum Namen im Pfad passt.
	 *
	 * @param array[] $collections Ergebnis von collectionsByPrincipal()
	 * @param string[] $principals
	 * @param string $name
	 * @return int[]
	 */
	private function findCollections(array $collections, array $principals, $name) {
		$variants = $this->nameVariants($name);
		$ids = [];
		foreach ($principals as $principal) {
			foreach ($collections[$principal] ?? [] as $collection) {
				if (\in_array(\mb_strtolower($collection['uri']), $variants, true)) {
					$ids[] = $collection['id'];
				}
			}
		}
		return $ids;
	}

	/**
	 * Termine und Kontakte, die es in den Sammlungen gibt: erst genau, dann für die
	 * übrigen Namen ohne Rücksicht auf Groß-/Kleinschreibung.
	 *
	 * @param array $childNames Typ => Sammlungs-ID => [Name => true]
	 * @return array Typ => Sammlungs-ID => [kleingeschriebener Name => true]
	 */
	private function findExistingChildren(array $childNames) {
		$tables = [
			self::CALENDAR => ['calendarobjects', 'calendarid'],
			self::ADDRESS_BOOK => ['cards', 'addressbookid'],
		];
		$existing = [self::CALENDAR => [], self::ADDRESS_BOOK => []];
		foreach ($childNames as $type => $namesByCollection) {
			[$table, $column] = $tables[$type];
			foreach ($namesByCollection as $id => $names) {
				$names = \array_map('strval', \array_keys($names));
				$found = [];
				$rows = $this->selectIn(
					"SELECT `uri` FROM `*PREFIX*$table` WHERE `$column` = ? AND `uri` IN (?)",
					$names,
					[$id]
				);
				foreach ($rows as $row) {
					$found[\mb_strtolower((string)$row['uri'])] = true;
				}

				$missing = [];
				foreach ($names as $name) {
					if (!$this->isFound($found, $name)) {
						$missing = \array_merge($missing, $this->nameVariants($name));
					}
				}
				if ($missing !== []) {
					$rows = $this->selectIn(
						"SELECT `uri` FROM `*PREFIX*$table` WHERE `$column` = ? AND LOWER(`uri`) IN (?)",
						$missing,
						[$id]
					);
					foreach ($rows as $row) {
						$found[\mb_strtolower((string)$row['uri'])] = true;
					}
				}
				$existing[$type][$id] = $found;
			}
		}
		return $existing;
	}

	/**
	 * @param array $existing Sammlungs-ID => [kleingeschriebener Name => true]
	 * @param int[] $ids
	 * @param string $name
	 * @return bool
	 */
	private function childExists(array $existing, array $ids, $name) {
		foreach ($ids as $id) {
			if ($this->isFound($existing[$id] ?? [], $name)) {
				return true;
			}
		}
		return false;
	}

	/**
	 * @param bool[] $found kleingeschriebene Namen
	 * @param string $name
	 * @return bool
	 */
	private function isFound(array $found, $name) {
		foreach ($this->nameVariants($name) as $variant) {
			if (isset($found[$variant])) {
				return true;
			}
		}
		return false;
	}

	/**
	 * Kleingeschriebene Lesarten eines Namens aus dem Pfad. CalendarHome::getChild()
	 * dekodiert ihn mit urldecode() ein zweites Mal, deshalb zählt auch diese Form.
	 *
	 * @param string $name
	 * @return string[]
	 */
	private function nameVariants($name) {
		return \array_values(\array_unique([
			\mb_strtolower($name),
			\mb_strtolower(\urldecode($name)),
		]));
	}

	/**
	 * @param string $sql mit "IN (?)" als letztem Platzhalter
	 * @param array $values Werte für die IN-Liste, in Blöcken abgefragt
	 * @param int[] $leadingIds ganze Zahlen vor der IN-Liste
	 * @return array[]
	 */
	private function selectIn($sql, array $values, array $leadingIds = []) {
		$rows = [];
		$values = \array_values(\array_unique(\array_map('strval', $values)));
		foreach (\array_chunk($values, self::CHUNK_SIZE) as $chunk) {
			$params = $leadingIds;
			$types = \array_fill(0, \count($leadingIds), ParameterType::INTEGER);
			$params[] = $chunk;
			$types[] = Connection::PARAM_STR_ARRAY;
			$result = $this->connection->executeQuery($sql, $params, $types);
			foreach ($result->fetchAllAssociative() as $row) {
				$rows[] = $row;
			}
			$result->free();
		}
		return $rows;
	}

	/**
	 * @param string[] $orphans id => propertypath
	 * @return int Zahl der gelöschten Zeilen
	 */
	private function deleteRows(array $orphans) {
		$deleted = 0;
		// Mit dem Pfad: Hat ein gleichzeitiges MOVE die Zeile umgehängt, bleibt sie stehen.
		foreach (\array_chunk($orphans, (int)(self::CHUNK_SIZE / 2), true) as $chunk) {
			$deleted += $this->connection->executeStatement(
				'DELETE FROM `*PREFIX*dav_properties` WHERE `id` IN (?) AND `propertypath` IN (?)',
				[\array_keys($chunk), \array_values($chunk)],
				[Connection::PARAM_INT_ARRAY, Connection::PARAM_STR_ARRAY]
			);
		}
		return $deleted;
	}
}
