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
use OC\Share20\DefaultShareProvider;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\Files\External\InsufficientDataForMeaningfulAnswerException;
use OCP\Files\External\IStoragesBackendService;
use OCP\IDBConnection;
use OCP\ILogger;
use OCP\IUser;
use OCP\IUserManager;
use OCP\Migration\IOutput;
use OCP\Share;

/**
 * Übernimmt den Dateicache bestehender eigener Einhängungen unter ihre neue
 * Speicher-ID mit der Kennung des Besitzers (PersonalStorageId): oc_storages.id
 * wird umbenannt, numeric_id bleibt - und mit ihr Dateicache, Datei-IDs,
 * Freigaben und Tags.
 *
 * Die bisherige ID teilte sich die eigene Einhängung mit jeder Einhängung
 * desselben Kontos am fremden Dienst. Den Dateicache behält
 *  - die Einhängung der Verwaltung, wenn eine dieselbe ID verwendet oder der
 *    Speicher noch anderswo benutzt wird (dann bleibt die Zeile, wie sie ist,
 *    siehe otherUse()),
 *  - sonst die älteste eigene Einhängung (kleinste mount_id).
 * Wer leer ausgeht, liest neu ein: Wem welcher Inhalt im gemeinsamen Dateicache
 * gehörte, lässt sich nicht mehr trennen. Das steht als Warnung im Protokoll.
 *
 * Die alte und die neue ID nennt der Speicher selbst. Speicherklassen, deren ID
 * sich mit dem Besitzer nicht ändert (Apps mit eigener Regelung), und
 * Anmeldedaten aus der Anmeldung bleiben unberührt. Lässt sich ein Speicher hier
 * nicht bauen, etwa weil auf der Kommandozeile eine PHP-Erweiterung fehlt, steht
 * auch das als Warnung im Protokoll. Ein zweiter Lauf ändert nichts: Danach gibt
 * es die alte ID nicht mehr, und eine vorhandene neue ID wird nie überschrieben.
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
		// Einhängungen, deren Speicher-ID sich hier nicht berechnen lässt
		$unknown = [];
		$failed = [];
		foreach ($rows as $row) {
			$owner = (int)$row['type'] === DBConfigService::MOUNT_TYPE_PERSONAl ? $this->owner($row) : null;
			if ($owner === null) {
				continue;
			}
			try {
				$own = $this->ownMount($row, $owner);
				if ($own !== null) {
					$ownMounts[self::adjust($own['sharedId'])][] = $own;
				}
			} catch (InsufficientDataForMeaningfulAnswerException $e) {
				$unknown[] = $row;
			} catch (\Throwable $e) {
				$unknown[] = $row;
				$failed[] = "{$row['mount_id']} ({$owner->getUID()}): {$e->getMessage()}";
			}
		}
		if ($failed !== []) {
			$this->warn(
				$output,
				'External storage: these own mounts could not be set up during the update, their file cache was not taken along: '
				. \implode('; ', $failed)
			);
		}
		if ($ownMounts === []) {
			$output->info('files_external: no own mounts to rename');
			return;
		}

		// gemeinsame ID => Einhängung der Verwaltung, die sie weiter verwendet
		$adminMounts = [];
		foreach ($rows as $row) {
			if ((int)$row['type'] !== DBConfigService::MOUNT_TYPE_PERSONAl) {
				try {
					$adminMounts[self::adjust($this->storage($row, null)->getId())] = (int)$row['mount_id'];
				} catch (\Throwable $e) {
					$unknown[] = $row;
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
				: $this->otherUse($numericId, $mounts, $unknown);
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

	/** Eine eigene Einhängung gilt für genau einen Benutzer; ohne ihn hängt sie niemand mehr ein */
	private function owner(array $row): ?IUser {
		$owners = [];
		foreach ($row['applicable'] as $applicable) {
			if ((int)$applicable['type'] === DBConfigService::APPLICABLE_TYPE_USER) {
				$owners[] = (string)$applicable['value'];
			}
		}

		return \count($owners) === 1 ? $this->users->get($owners[0]) : null;
	}

	/**
	 * Eigene Einhängung, deren Speicher-ID jetzt ihren Besitzer nennt; null,
	 * wenn die Speicherklasse ihre ID selbst regelt.
	 *
	 * @return array{mountId: int, owner: string, mountPoint: string, sharedId: string, newId: string}|null
	 * @throws \Throwable siehe storage()
	 */
	private function ownMount(array $row, IUser $owner): ?array {
		$storage = $this->storage($row, $owner);
		$sharedId = $storage->getId();
		PersonalStorageId::apply($storage, $owner->getUID());
		$newId = $storage->getId();
		if ($newId === $sharedId) {
			return null;
		}

		return [
			'mountId' => (int)$row['mount_id'],
			'owner' => $owner->getUID(),
			'mountPoint' => self::mountPoint($row, $owner->getUID()),
			'sharedId' => $sharedId,
			'newId' => $newId,
		];
	}

	/**
	 * Speicher einer Einhängung mit ihrer bisherigen ID, gebaut wie beim
	 * Einhängen (ConfigAdapter).
	 *
	 * @return \OCP\Files\Storage
	 * @throws InsufficientDataForMeaningfulAnswerException wenn die ID hier nicht
	 *   feststehen kann: Platzhalter „$user“ ohne Benutzer, Anmeldedaten der
	 *   Benutzer, Speicherart einer App, die nicht geladen ist
	 * @throws \Throwable wenn sich der Speicher nicht bauen lässt
	 */
	private function storage(array $row, ?IUser $owner) {
		$backend = $this->backends->getBackend($row['storage_backend']);
		$auth = $this->backends->getAuthMechanism($row['auth_backend']);
		if ($backend === null || $auth === null) {
			throw new InsufficientDataForMeaningfulAnswerException('unknown storage type');
		}
		$config = new StorageConfig((int)$row['mount_id']);
		$config->setBackend($backend);
		$config->setAuthMechanism($auth);
		$config->setBackendOptions($row['config']);
		$config->setType((int)$row['type']);
		if ($owner !== null && PersonalStorageId::ownerFor($config, $owner->getUID()) === '') {
			throw new InsufficientDataForMeaningfulAnswerException('credentials of the logon, the mount keeps its id');
		}

		foreach ($config->getBackendOptions() as $option => $value) {
			if (\is_string($value) && \strpos($value, '$user') !== false) {
				if ($owner === null) {
					throw new InsufficientDataForMeaningfulAnswerException('one id for every user');
				}
				$config->setBackendOption($option, \str_replace('$user', $owner->getUserName(), $value));
			}
		}
		$auth->manipulateStorageConfig($config, $owner);
		$backend->manipulateStorageConfig($config, $owner);

		$class = $backend->getStorageClass();
		return new $class($config->getBackendOptions());
	}

	/**
	 * Wer den Speicher außer diesen eigenen Einhängungen noch benutzt:
	 *  - eine Einhängung aus $unknown, deren ID sich nicht berechnen lässt. Ihre
	 *    Benutzer stehen in oc_mounts mit ihrem Einhängepunkt und der Wurzel des
	 *    Speichers,
	 *  - wer daraus geteilt hat, ohne eine dieser eigenen Einhängungen zu haben:
	 *    Er nutzt den Speicher über eine andere.
	 *
	 * Alle anderen Zeilen in oc_mounts zählen nicht. Die Empfänger einer Freigabe
	 * stehen dort mit dem Speicher der geteilten Datei, haben ihn aber nicht
	 * selbst eingehängt. Und wer sich länger nicht angemeldet hat, steht dort
	 * noch mit abgelaufenen Freigaben und gelöschten Einhängungen. Zählten sie,
	 * verlöre der Besitzer Dateicache, Freigaben und Tags.
	 *
	 * Eine Freigabe sagt nie etwas gegen eine Einhängung aus $unknown: Wer die
	 * Wurzel seines Speichers teilt, wählt den Namen selbst, auch den eines
	 * Laufwerks, das andere von der Verwaltung haben.
	 *
	 * @param array<int, array{owner: string, mountPoint: string}> $ownMounts
	 */
	private function otherUse(int $numericId, array $ownMounts, array $unknown): ?string {
		$own = [];
		$owners = [];
		foreach ($ownMounts as $mount) {
			$own[$mount['owner'] . "\0" . $mount['mountPoint']] = true;
			$owners[$mount['owner']] = true;
		}

		$query = $this->db->getQueryBuilder();
		$query->select('user_id', 'mount_point', 'root_id')
			->from('mounts')
			->where($query->expr()->eq('storage_id', $query->createNamedParameter($numericId, IQueryBuilder::PARAM_INT)));
		$result = $query->execute();
		$rows = $result->fetchAllAssociative();
		$result->free();

		$rootId = $this->rootId($numericId);
		$fileIds = [];
		foreach ($rows as $row) {
			if (isset($own[$row['user_id'] . "\0" . $row['mount_point']])) {
				continue;
			}
			$fileIds[(int)$row['root_id']] = true;
			if ($rootId !== null && (int)$row['root_id'] !== $rootId) {
				// nur ein Teil des Speichers: eine Freigabe
				continue;
			}
			foreach ($unknown as $mount) {
				if (self::canBeMountedAt($mount, (string)$row['user_id'], (string)$row['mount_point'])) {
					return "the mount at '{$row['mount_point']}', which uses it as well";
				}
			}
		}

		$sharer = $this->sharerOutside($owners, \array_keys($fileIds));
		return $sharer === null ? null : "a mount of '{$sharer}', who shares files from it";
	}

	/** Datei-ID der Wurzel des Speichers; null, wenn der Dateicache sie nicht kennt */
	private function rootId(int $numericId): ?int {
		$query = $this->db->getQueryBuilder();
		$query->select('fileid')
			->from('filecache')
			->where($query->expr()->eq('storage', $query->createNamedParameter($numericId, IQueryBuilder::PARAM_INT)))
			->andWhere($query->expr()->eq('path_hash', $query->createNamedParameter(\md5(''))));
		$result = $query->execute();
		$rootId = $result->fetchOne();
		$result->free();

		return $rootId === false ? null : (int)$rootId;
	}

	/** Einhängepunkt bei $userId, wie er in oc_mounts steht */
	private static function mountPoint(array $row, string $userId): string {
		return \rtrim('/' . $userId . '/files/' . \trim((string)$row['mount_point'], '/'), '/') . '/';
	}

	/**
	 * Ob $userId die Einhängung unter $mountPoint haben kann. Wer zu einer
	 * Gruppe gehört, steht nicht in diesen Tabellen, sondern bei der
	 * Gruppenverwaltung (LDAP, Apps) - von ihr soll das Update nicht abhängen,
	 * im Zweifel gilt die Einhängung als benutzt.
	 */
	private static function canBeMountedAt(array $mount, string $userId, string $mountPoint): bool {
		if (self::mountPoint($mount, $userId) !== $mountPoint) {
			return false;
		}
		foreach ($mount['applicable'] as $applicable) {
			if ((int)$applicable['type'] !== DBConfigService::APPLICABLE_TYPE_USER || (string)$applicable['value'] === $userId) {
				return true;
			}
		}

		return false;
	}

	/**
	 * Wer eine der Dateien $fileIds mit Benutzern oder Gruppen geteilt hat und
	 * nicht zu $owners gehört. Links und Freigaben für andere Server hängt hier
	 * niemand ein.
	 *
	 * @param array<string, true> $owners
	 * @param int[] $fileIds
	 */
	private function sharerOutside(array $owners, array $fileIds): ?string {
		foreach (\array_chunk($fileIds, 500) as $chunk) {
			$query = $this->db->getQueryBuilder();
			$query->select('uid_owner')
				->from('share')
				->where($query->expr()->in('file_source', $query->createNamedParameter($chunk, IQueryBuilder::PARAM_INT_ARRAY)))
				->andWhere($query->expr()->in('share_type', $query->createNamedParameter(
					[Share::SHARE_TYPE_USER, Share::SHARE_TYPE_GROUP, DefaultShareProvider::SHARE_TYPE_USERGROUP],
					IQueryBuilder::PARAM_INT_ARRAY
				)));
			$result = $query->execute();
			$sharers = $result->fetchAllAssociative();
			$result->free();
			foreach ($sharers as $share) {
				if (!isset($owners[(string)$share['uid_owner']])) {
					return (string)$share['uid_owner'];
				}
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
