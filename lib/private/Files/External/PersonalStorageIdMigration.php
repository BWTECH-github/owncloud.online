<?php
/**
 * @author BW-Tech GmbH
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 *
 * This code is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License, version 3,
 * as published by the Free Software Foundation.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License, version 3,
 * along with this program.  If not, see <http://www.gnu.org/licenses/>
 *
 */

namespace OC\Files\External;

use OC\Files\External\Service\DBConfigService;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\Files\External\IStoragesBackendService;
use OCP\IDBConnection;
use OCP\ILogger;
use OCP\IUser;
use OCP\IUserManager;
use OCP\Migration\IOutput;

/**
 * Übernimmt den Dateicache bestehender eigener Einhängungen unter ihre neue
 * Speicher-ID mit der Kennung des Besitzers (PersonalStorageId): oc_storages.id
 * wird umbenannt, numeric_id bleibt - und mit ihr Dateicache, Datei-IDs,
 * Freigaben und Tags.
 *
 * Die bisherige ID teilte sich die eigene Einhängung mit jeder Einhängung
 * desselben Kontos am fremden Dienst. Den Dateicache behält
 *  - die Einhängung der Verwaltung, wenn eine dieselbe ID verwendet oder der
 *    Speicher laut oc_mounts noch anderswo eingehängt ist (dann bleibt die
 *    Zeile, wie sie ist),
 *  - sonst die älteste eigene Einhängung (kleinste mount_id).
 * Wer leer ausgeht, liest neu ein: Wem welcher Inhalt im gemeinsamen Dateicache
 * gehörte, lässt sich nicht mehr trennen. Das steht als Warnung im Protokoll.
 *
 * Die alte und die neue ID nennt der Speicher selbst. Speicherklassen, deren ID
 * sich mit dem Besitzer nicht ändert (Apps mit eigener Regelung), und
 * Anmeldedaten aus der Anmeldung bleiben unberührt. Ein zweiter Lauf ändert
 * nichts: Danach gibt es die alte ID nicht mehr, und eine vorhandene neue ID
 * wird nie überschrieben.
 */
class PersonalStorageIdMigration {
	public function __construct(
		private IDBConnection $db,
		private DBConfigService $mounts,
		private IStoragesBackendService $backends,
		private IUserManager $users,
		private ILogger $logger
	) {
	}

	public function run(IOutput $output): void {
		$rows = $this->mounts->getAllMounts();
		\usort($rows, static fn (array $a, array $b): int => (int)$a['mount_id'] <=> (int)$b['mount_id']);

		// gemeinsame ID => eigene Einhängungen, die sie bisher verwendet haben, älteste zuerst
		$ownMounts = [];
		foreach ($rows as $row) {
			if ((int)$row['type'] === DBConfigService::MOUNT_TYPE_PERSONAl) {
				$own = $this->ownMount($row);
				if ($own !== null) {
					$ownMounts[self::adjust($own['sharedId'])][] = $own;
				}
			}
		}
		if ($ownMounts === []) {
			$output->info('files_external: no own mounts to rename');
			return;
		}

		// gemeinsame ID => Einhängung der Verwaltung, die sie weiter verwendet
		$adminMounts = [];
		foreach ($rows as $row) {
			if ((int)$row['type'] !== DBConfigService::MOUNT_TYPE_PERSONAl) {
				$storage = $this->storage($row, null);
				if ($storage !== null) {
					$adminMounts[self::adjust($storage->getId())] = (int)$row['mount_id'];
				}
			}
		}

		$renamed = 0;
		foreach ($ownMounts as $sharedId => $mounts) {
			$sharedId = (string)$sharedId;
			$numericId = $this->numericId($sharedId);
			if ($numericId === null) {
				// nie eingehängt oder schon übernommen
				continue;
			}
			$who = \implode(', ', \array_map(static fn (array $m): string => "{$m['mountId']} ({$m['owner']})", $mounts));

			$keptBy = isset($adminMounts[$sharedId])
				? "admin mount {$adminMounts[$sharedId]}"
				: $this->otherUse($numericId, $mounts);
			if ($keptBy !== null) {
				$this->warn(
					$output,
					"External storage: the file cache of storage id '{$sharedId}' stays with {$keptBy}. "
					. "Own mounts starting with an empty one: {$who} - shares and tags set there have to be set again."
				);
				continue;
			}

			$keeper = $mounts[0];
			$newId = self::adjust($keeper['newId']);
			if ($this->numericId($newId) !== null) {
				$this->warn(
					$output,
					"External storage: storage id '{$sharedId}' of own mount {$keeper['mountId']} ({$keeper['owner']}) "
					. "was not renamed: the new id '{$newId}' already exists."
				);
				continue;
			}

			$this->rename($sharedId, $newId);
			$renamed++;

			if (\count(\array_unique(\array_column($mounts, 'newId'))) > 1) {
				$this->warn(
					$output,
					"External storage: several own mounts shared the file cache of storage id '{$sharedId}': {$who}. "
					. "Mount {$keeper['mountId']} ({$keeper['owner']}) keeps it, the others start with an empty one - "
					. 'shares and tags set there have to be set again.'
				);
			}
		}

		$output->info("files_external: {$renamed} storage ids of own mounts renamed to their owner");
	}

	/**
	 * Eigene Einhängung, deren Speicher-ID jetzt ihren Besitzer nennt.
	 *
	 * @return array{mountId: int, owner: string, mountPoint: string, sharedId: string, newId: string}|null
	 */
	private function ownMount(array $row): ?array {
		$owners = [];
		foreach ($row['applicable'] as $applicable) {
			if ((int)$applicable['type'] === DBConfigService::APPLICABLE_TYPE_USER) {
				$owners[] = (string)$applicable['value'];
			}
		}
		// Eine eigene Einhängung gilt für genau einen Benutzer; ohne ihn hängt sie niemand mehr ein
		$user = \count($owners) === 1 ? $this->users->get($owners[0]) : null;
		if ($user === null) {
			return null;
		}

		$storage = $this->storage($row, $user);
		if ($storage === null) {
			return null;
		}
		$sharedId = $storage->getId();
		PersonalStorageId::apply($storage, $user->getUID());
		$newId = $storage->getId();
		if ($newId === $sharedId) {
			// Die Speicherklasse regelt ihre ID selbst
			return null;
		}

		return [
			'mountId' => (int)$row['mount_id'],
			'owner' => $user->getUID(),
			'mountPoint' => '/' . $user->getUID() . '/files/' . \trim((string)$row['mount_point'], '/') . '/',
			'sharedId' => $sharedId,
			'newId' => $newId,
		];
	}

	/**
	 * Speicher einer Einhängung mit ihrer bisherigen ID, gebaut wie beim
	 * Einhängen (ConfigAdapter); null, wenn die ID nicht feststeht: Platzhalter
	 * „$user“ ohne Benutzer, Anmeldedaten aus der Anmeldung, unbekannte
	 * Speicherart, unvollständige Angaben.
	 *
	 * @return \OCP\Files\Storage|null
	 */
	private function storage(array $row, ?IUser $owner) {
		try {
			$backend = $this->backends->getBackend($row['storage_backend']);
			$auth = $this->backends->getAuthMechanism($row['auth_backend']);
			if ($backend === null || $auth === null) {
				return null;
			}
			$config = new StorageConfig((int)$row['mount_id']);
			$config->setBackend($backend);
			$config->setAuthMechanism($auth);
			$config->setBackendOptions($row['config']);
			$config->setType((int)$row['type']);
			if ($owner !== null && PersonalStorageId::ownerFor($config, $owner->getUID()) === '') {
				// Anmeldedaten aus der Anmeldung: Die Einhängung behält ihre ID
				return null;
			}

			foreach ($config->getBackendOptions() as $option => $value) {
				if (\is_string($value) && \strpos($value, '$user') !== false) {
					if ($owner === null) {
						return null;
					}
					$config->setBackendOption($option, \str_replace('$user', $owner->getUserName(), $value));
				}
			}
			$auth->manipulateStorageConfig($config, $owner);
			$backend->manipulateStorageConfig($config, $owner);

			$class = $backend->getStorageClass();
			return new $class($config->getBackendOptions());
		} catch (\Throwable $e) {
			return null;
		}
	}

	/**
	 * Wer den Speicher laut oc_mounts außer diesen eigenen Einhängungen noch
	 * eingehängt hat - etwa über eine Einhängung der Verwaltung, deren ID sich
	 * hier nicht berechnen lässt („$user“, Anmeldedaten aus der Anmeldung).
	 *
	 * @param array<int, array{owner: string, mountPoint: string}> $ownMounts
	 */
	private function otherUse(int $numericId, array $ownMounts): ?string {
		$own = [];
		foreach ($ownMounts as $mount) {
			$own[$mount['owner'] . "\0" . $mount['mountPoint']] = true;
		}

		$query = $this->db->getQueryBuilder();
		$query->select('user_id', 'mount_point')
			->from('mounts')
			->where($query->expr()->eq('storage_id', $query->createNamedParameter($numericId, IQueryBuilder::PARAM_INT)));
		$result = $query->execute();
		$rows = $result->fetchAllAssociative();
		$result->free();
		foreach ($rows as $row) {
			if (!isset($own[$row['user_id'] . "\0" . $row['mount_point']])) {
				return "the mount at '{$row['mount_point']}', which uses it as well";
			}
		}

		return null;
	}

	private function numericId(string $storageId): ?int {
		$query = $this->db->getQueryBuilder();
		$query->select('numeric_id')
			->from('storages')
			->where($query->expr()->eq('id', $query->createNamedParameter($storageId)));
		$result = $query->execute();
		$numericId = $result->fetchOne();
		$result->free();

		return $numericId === false ? null : (int)$numericId;
	}

	private function rename(string $oldId, string $newId): void {
		$query = $this->db->getQueryBuilder();
		$query->update('storages')
			->set('id', $query->createNamedParameter($newId))
			->where($query->expr()->eq('id', $query->createNamedParameter($oldId)));
		$query->execute();
	}

	/** Wie \OC\Files\Cache\Storage: IDs über 64 Zeichen stehen als md5 in oc_storages */
	private static function adjust(string $storageId): string {
		return \strlen($storageId) > 64 ? \md5($storageId) : $storageId;
	}

	private function warn(IOutput $output, string $message): void {
		$this->logger->warning($message, ['app' => 'files_external']);
		$output->warning($message);
	}
}
