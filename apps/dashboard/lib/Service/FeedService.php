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
 */

namespace OCA\Dashboard\Service;

use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\Node;
use OCP\IDBConnection;
use OCP\ITagManager;
use OCP\IUserManager;
use OCP\Share;
use OCP\Share\IManager as IShareManager;
use OCP\Share\IShare;

/**
 * Liefert die Daten der Start-Ansicht.
 *
 * Alle Angaben stammen aus vorhandenen Quellen des Servers - es wird nichts
 * zusaetzlich gespeichert:
 *
 *   Zuletzt verwendet   Dateicache, nach Aenderungszeit
 *   Angeheftet          die bestehende Favoritenfunktion (ITagManager)
 *   Neu mit dir geteilt die eingehenden Freigaben (IShareManager)
 *   Alle Dateien        das Benutzerverzeichnis
 *   Aktivitaet          die Activity-App, sonst Ersatz aus Dateien und Freigaben
 */
class FeedService {
	/** Ordner tragen diesen MIME-Typ; sie gehoeren nicht zu "zuletzt verwendet". */
	private const MIME_DIR = 'httpd/unix-directory';

	public function __construct(
		private readonly IRootFolder $rootFolder,
		private readonly IDBConnection $db,
		private readonly ITagManager $tagManager,
		private readonly IShareManager $shareManager,
		private readonly UsageService $usage,
		private readonly IUserManager $userManager,
	) {
	}

	/** Ob im eigenen Stammordner angelegt werden darf (Gäste: nein). */
	public function canCreateInRoot(string $userId): bool {
		if ($userId === '') {
			return false;
		}
		try {
			return $this->rootFolder->getUserFolder($userId)->isCreatable();
		} catch (\Throwable) {
			return false;
		}
	}

	/**
	 * Die jüngsten eingehenden Freigaben (IA 1.5).
	 *
	 * Dieselbe Auswahl wie die Ansicht „Mit dir geteilt“
	 * (Share20OcsController::getSharedWithMe): Personen- und Gruppenfreigaben,
	 * ohne eigene Dateien, die über eine Gruppe zurückkommen. Abgelehnte
	 * entfallen. Ausstehende stehen vorn, weil sie eine Handlung brauchen,
	 * danach die neuesten. Liegt dieselbe Datei über Person und Gruppe vor,
	 * zählt sie einmal.
	 *
	 * HINWEIS: getSharedWith kennt keine Sortierung nach Zeit, deshalb werden
	 * alle eingehenden Freigaben gelesen (eine Abfrage je Art, ohne Knoten)
	 * und erst hier begrenzt. Aufgelöst werden nur die angezeigten.
	 *
	 * @return array<int, array<string, mixed>>
	 */
	public function getSharedWithMe(string $userId, int $limit = 4): array {
		if ($userId === '' || !$this->shareManager->shareApiEnabled()) {
			return [];
		}
		try {
			$freigaben = \array_merge(
				$this->shareManager->getSharedWith($userId, Share::SHARE_TYPE_USER, null, -1, 0),
				$this->shareManager->getSharedWith($userId, Share::SHARE_TYPE_GROUP, null, -1, 0)
			);
		} catch (\Throwable) {
			return [];
		}
		$freigaben = \array_filter($freigaben, static function (IShare $f) use ($userId): bool {
			return $f->getShareOwner() !== $userId && $f->getState() !== Share::STATE_REJECTED;
		});
		\usort($freigaben, static function (IShare $a, IShare $b): int {
			$offenA = $a->getState() === Share::STATE_PENDING ? 0 : 1;
			$offenB = $b->getState() === Share::STATE_PENDING ? 0 : 1;
			return [$offenA, $b->getShareTime()] <=> [$offenB, $a->getShareTime()];
		});

		$ergebnis = [];
		$gesehen = [];
		foreach ($freigaben as $freigabe) {
			if (\count($ergebnis) >= $limit) {
				break;
			}
			$knotenId = (int)$freigabe->getNodeId();
			if (isset($gesehen[$knotenId])) {
				continue;
			}
			$gesehen[$knotenId] = true;
			try {
				$knoten = $freigabe->getNode();
			} catch (\Throwable) {
				// Quelle weg oder nicht erreichbar - die Ansicht lässt sie ebenso aus.
				continue;
			}
			$ordner = $knoten->getType() === \OCP\Files\FileInfo::TYPE_FOLDER;
			$ziel = '/' . \ltrim((string)$freigabe->getTarget(), '/');
			$von = $this->userManager->get($freigabe->getSharedBy());
			$ergebnis[] = [
				'id'      => (string)$freigabe->getId(),
				'name'    => \basename($ziel),
				'dir'     => \dirname($ziel),
				'folder'  => $ordner,
				'mime'    => $ordner ? self::MIME_DIR : $knoten->getMimetype(),
				'pending' => $freigabe->getState() === Share::STATE_PENDING,
				'from'    => $von !== null ? $von->getDisplayName() : $freigabe->getSharedBy(),
				'stime'   => $freigabe->getShareTime()->getTimestamp(),
			];
		}
		return $ergebnis;
	}

	/**
	 * Die zuletzt geaenderten Dateien des Benutzers.
	 *
	 * Der Weg ueber den Dateicache ist der einzige, der ohne rekursives
	 * Durchlaufen des Verzeichnisbaums auskommt. Die Abfrage ist auf den
	 * Speicher des Benutzers eingegrenzt und auf $limit begrenzt.
	 *
	 * HINWEIS: Ohne Index auf mtime liest die Datenbank dafür alle Zeilen des
	 * Speichers - rund eine Millisekunde je tausend Dateien (Messung und
	 * Abwägung in getRecentLists). Auf sehr großen Konten hilft nur ein
	 * eigener Index auf (storage, mtime), falls das je auffällt.
	 *
	 * @return array<int, array<string, mixed>>
	 */
	public function getRecent(string $userId, int $limit = 4): array {
		return $this->getRecentLists($userId, $limit)['used'];
	}

	/**
	 * Beide Listen der Kacheln aus einer Abfrage: 'used' (Öffnen und Ändern,
	 * Zeit = das Spätere von beidem) und 'changed' (nur Änderungszeit).
	 *
	 * @return array{used: array<int, array<string, mixed>>, changed: array<int, array<string, mixed>>}
	 */
	public function getRecentLists(string $userId, int $limit = 4): array {
		try {
			$userFolder = $this->rootFolder->getUserFolder($userId);
		} catch (\Throwable) {
			return ['used' => [], 'changed' => []];
		}

		$storageId = $userFolder->getStorage()->getCache()->getNumericStorageId();
		if ($storageId === null) {
			return ['used' => [], 'changed' => []];
		}

		// Eine Abfrage, kein Index.
		//
		// Für "ORDER BY mtime DESC" gibt es keinen passenden Index, und einen
		// anzulegen lehnt docs/administration/performance.md ausdrücklich ab:
		// Er kostet bei jedem Schreibvorgang und beschleunigt keinen der dort
		// gemessenen Pfade. Die Datenbank liest deshalb alle Zeilen des
		// Speichers und behält die jüngsten - rund eine Millisekunde je
		// tausend Dateien, gleich ob vier oder zwölf Zeilen verlangt sind
		// (gemessen 03.12.2026, MariaDB 11.8, 150 000 Dateien: 160 ms). Fällt
		// das je auf, ist der Index (storage, mtime) der Ausweg - mit den
		// Schreibkosten, die docs/administration/performance.md dagegen
		// abwägt.
		//
		// Hier standen zwei Anläufe: erst nur die letzten dreißig Tage, damit
		// weniger zu sortieren bleibt, danach alles. Die Messung zeigt: Das
		// Sortieren kostet nichts, die Datenbank hält ohnehin nur die obersten
		// Zeilen vor; teuer ist das Lesen, und das war im ersten Anlauf
		// dasselbe (157 gegen 160 ms). Wer in dreißig Tagen weniger geändert
		// hatte, als Kacheln verlangt sind, zahlte beide Anläufe (317 ms).
		//
		// Die Kennung als zweites Merkmal hält die Reihenfolge fest, wenn
		// mehrere Dateien in derselben Sekunde geändert wurden - sonst könnten
		// ihre Kacheln beim leisen Nachladen der Startseite die Plätze
		// tauschen.
		$query = $this->db->getQueryBuilder();
		$query->select(['fileid', 'path', 'name', 'mimetype', 'size', 'mtime'])
			->from('filecache')
			->where($query->expr()->eq('storage', $query->createNamedParameter($storageId)))
			->andWhere($query->expr()->like('path', $query->createNamedParameter('files/%')))
			->andWhere($query->expr()->neq(
				'mimetype',
				$query->createNamedParameter(\OC::$server->getMimeTypeLoader()->getId(self::MIME_DIR))
			))
			->orderBy('mtime', 'DESC')
			->addOrderBy('fileid', 'DESC')
			->setMaxResults($limit);
		$ergebnis = $query->execute();
		$zeilen = $ergebnis->fetchAll();
		// Doctrine\DBAL\Result (DBAL 3) gibt mit free() frei, wie überall im
		// Kern; ein closeCursor() gibt es dort nicht mehr - die frühere
		// Abfrage darauf lief deshalb nie.
		$ergebnis->free();

		$eintraege = $this->zuEintraegen($zeilen);
		$geaendert = \array_map(static fn (array $e): array => $e + ['used' => $e['mtime']], $eintraege);

		// Benutzt heisst nicht nur geaendert.
		//
		// Wer eine Datei herunterlaedt oder oeffnet, aendert ihre mtime nicht -
		// sie stand danach nicht in dieser Liste, obwohl man gerade mit ihr
		// gearbeitet hatte. UsageService merkt sich solche Zugriffe (Haken am
		// Lesesignal, siehe appinfo/app.php); hier werden sie eingemischt.
		//
		// Angezeigt bleibt weiterhin die Aenderungszeit: sie ist die Wahrheit
		// ueber die Datei. Nur die Reihenfolge folgt dem spaeteren der beiden
		// Zeitpunkte.
		$benutzt = $this->usage->zeiten($userId);
		if ($benutzt === []) {
			return ['used' => $geaendert, 'changed' => $geaendert];
		}

		$bekannt = \array_column($eintraege, 'id');
		$fehlend = \array_values(\array_diff(\array_keys($benutzt), $bekannt));

		$candidates = [];
		foreach ($eintraege as $eintrag) {
			$candidates[] = $eintrag + ['used' => \max($eintrag['mtime'], $benutzt[$eintrag['id']] ?? 0)];
		}
		$candidates = \array_merge($candidates, $this->accessCandidates($fehlend, $benutzt, $storageId));
		// usort ist stabil: bei gleichem Zeitpunkt bleibt die Reihenfolge wie bisher.
		\usort($candidates, static fn (array $a, array $b): int => $b['used'] <=> $a['used']);

		return ['used' => $this->takeUsed($userFolder, $candidates, $benutzt, $limit), 'changed' => $geaendert];
	}

	/**
	 * Die gemerkten Zugriffe, die nicht schon in der Liste nach Änderungszeit
	 * stehen - aus einer Abfrage statt aus einem getById je Kennung.
	 *
	 * Hier stand ein getById je gemerkter Datei - bis zu hundert bei jedem
	 * Aufbau der Startseite. getById geht nacheinander jeden Mount des
	 * Benutzers durch (Heimspeicher, jede eingehende Freigabe, externe
	 * Speicher) und baut den Knoten mit weiteren Abfragen auf; endgültig
	 * gelöschte Dateien kosteten eine Abfrage je Mount, ohne je gefunden zu
	 * werden (Audit 05.12.2026). Gemessen am 08.12.2026 (sqlite, nur
	 * Heimspeicher, 100 gemerkte Zugriffe, zehn davon im Papierkorb): 167
	 * Abfragen beim ersten und 89 bei jedem weiteren Aufbau, jetzt 2 - bei
	 * gleicher Liste.
	 *
	 * Die Dateikennung ist im ganzen Dateicache eindeutig. Die Zeile sagt
	 * deshalb, wo eine Datei liegt:
	 *   keine Zeile               endgültig gelöscht - kein Mount findet sie
	 *   Heimspeicher, files/...   die Zeile genügt, wie bei der Liste nach
	 *                             Änderungszeit
	 *   Heimspeicher, sonst       Papierkorb oder Versionen - der
	 *                             Benutzerordner fand sie nie
	 *   anderer Speicher          Freigabe oder externer Speicher: bleibt
	 *                             offen ('resolve') und wird erst in
	 *                             takeUsed() über den Benutzerordner geholt
	 * Ordner gehören wie bisher nicht dazu.
	 *
	 * @param int[] $ids
	 * @param array<int, int> $accessTimes Kennung => Zeitpunkt des Zugriffs
	 * @return array<int, array<string, mixed>> Einträge mit 'used'
	 */
	private function accessCandidates(array $ids, array $accessTimes, int $storageId): array {
		$rows = $this->rowsById($ids);
		$loader = \OC::$server->getMimeTypeLoader();
		$candidates = [];
		foreach ($ids as $id) {
			$row = $rows[$id] ?? null;
			if ($row === null
				|| (string)$loader->getMimetypeById((int)$row['mimetype']) === self::MIME_DIR
			) {
				continue;
			}
			$used = \max((int)$row['mtime'], $accessTimes[$id] ?? 0);
			if ((int)$row['storage'] !== $storageId) {
				$candidates[] = ['id' => (int)$id, 'used' => $used, 'resolve' => true];
			} elseif (\str_starts_with((string)$row['path'], 'files/')) {
				$candidates[] = $this->zuEintraegen([$row])[0] + ['used' => $used];
			}
		}
		return $candidates;
	}

	/**
	 * Die ersten $limit der sortierten Kandidaten. Offene Einträge anderer
	 * Speicher werden erst hier aufgelöst, und nur so viele, bis die Liste voll
	 * ist. Das Ergebnis ist dasselbe wie vorher, als alle aufgelöst und danach
	 * sortiert wurden: Die Reihenfolge stand schon aus Zeile und Zugriff fest,
	 * und was nicht (mehr) sichtbar ist, fällt hier wie dort heraus.
	 *
	 * @param array<int, array<string, mixed>> $candidates nach 'used' sortiert
	 * @param array<int, int> $accessTimes
	 * @return array<int, array<string, mixed>>
	 */
	private function takeUsed(Folder $userFolder, array $candidates, array $accessTimes, int $limit): array {
		$list = [];
		foreach ($candidates as $candidate) {
			if (\count($list) >= $limit) {
				break;
			}
			if (isset($candidate['resolve'])) {
				$entry = $this->eintragNachId($userFolder, $candidate['id']);
				if ($entry === null) {
					// Nicht (mehr) sichtbar, etwa eine entzogene Freigabe.
					continue;
				}
				$candidate = $entry + ['used' => \max($entry['mtime'], $accessTimes[$candidate['id']] ?? 0)];
			}
			$list[] = $candidate;
		}
		// Ein externer Speicher kann beim Auflösen eine neuere Änderungszeit
		// melden als die gelesene Zeile; die Reihenfolge folgt dann ihr.
		\usort($list, static fn (array $a, array $b): int => $b['used'] <=> $a['used']);
		return $list;
	}

	/**
	 * Die filecache-Zeilen mehrerer Kennungen, gleich auf welchem Speicher -
	 * eine Abfrage je hundert Kennungen.
	 *
	 * @param array<int, mixed> $ids
	 * @return array<int, array<string, mixed>> Kennung => Zeile
	 */
	private function rowsById(array $ids): array {
		$byId = [];
		// In Blöcken, damit die IN-Liste nicht über die Grenzen der Datenbank
		// hinauswächst.
		foreach (\array_chunk(\array_map('intval', $ids), 100) as $block) {
			$query = $this->db->getQueryBuilder();
			$query->select(['fileid', 'storage', 'path', 'name', 'mimetype', 'size', 'mtime'])
				->from('filecache')
				->where($query->expr()->in(
					'fileid',
					$query->createNamedParameter($block, \OCP\DB\QueryBuilder\IQueryBuilder::PARAM_INT_ARRAY)
				));
			$result = $query->execute();
			foreach ($result->fetchAll() as $row) {
				$byId[(int)$row['fileid']] = $row;
			}
			$result->free();
		}
		return $byId;
	}

	/**
	 * Dateicache-Zeilen in die Form der Start-Ansicht bringen.
	 *
	 * @param array<int, array<string, mixed>> $zeilen
	 * @return array<int, array<string, mixed>>
	 */
	private function zuEintraegen(array $zeilen): array {
		$loader = \OC::$server->getMimeTypeLoader();
		$eintraege = [];
		foreach ($zeilen as $zeile) {
			// 'files/Projekte/Angebot.pdf' -> 'Projekte/Angebot.pdf'
			$pfad = \substr((string)$zeile['path'], \strlen('files/'));
			$eintraege[] = [
				'id'    => (int)$zeile['fileid'],
				'name'  => (string)$zeile['name'],
				'path'  => $pfad,
				'dir'   => '/' . \ltrim(\dirname($pfad) === '.' ? '' : \dirname($pfad), '/'),
				'mime'  => (string)$loader->getMimetypeById((int)$zeile['mimetype']),
				'size'  => (int)$zeile['size'],
				'mtime' => (int)$zeile['mtime'],
			];
		}
		return $eintraege;
	}

	/**
	 * Holt eine benutzte Datei eines anderen Speichers nach Kennung.
	 *
	 * Nicht ueber den Dateicache: eine mit dem Benutzer geteilte Datei traegt
	 * dort die Speicherkennung des Eigentuemers, und ihr Pfad ist dessen Pfad.
	 * Eine Einschraenkung auf den Heimspeicher hat solche Dateien deshalb
	 * ausnahmslos wieder verworfen - genau die heruntergeladene Freigabe, die
	 * in "Zuletzt verwendet" fehlte. Der Benutzerordner loest die Kennung
	 * dagegen ueber alle eingehaengten Speicher auf und liefert den Pfad, den
	 * der Betrachter selbst sieht.
	 *
	 * Der Benutzerordner ist zugleich die Rechtepruefung: was er nicht findet,
	 * gehoert dem Betrachter nicht. Ordner bleiben aussen vor.
	 *
	 * @return array<string, mixed>|null null, wenn der Betrachter sie nicht (mehr) sieht
	 */
	private function eintragNachId(Folder $userFolder, int $id): ?array {
		try {
			// getById liefert immer eine Liste, auch mit $first = true -
			// der Schalter bricht nur die Suche nach dem ersten Treffer ab.
			$treffer = $userFolder->getById($id, true);
		} catch (\Throwable) {
			return null;
		}
		$knoten = $treffer[0] ?? null;
		if (!$knoten instanceof File) {
			return null;
		}
		$pfad = \ltrim((string)$userFolder->getRelativePath($knoten->getPath()), '/');
		if ($pfad === '') {
			return null;
		}
		return [
			'id'    => (int)$knoten->getId(),
			'name'  => (string)$knoten->getName(),
			'path'  => $pfad,
			'dir'   => '/' . \ltrim(\dirname($pfad) === '.' ? '' : \dirname($pfad), '/'),
			'mime'  => (string)$knoten->getMimetype(),
			'size'  => (int)$knoten->getSize(),
			'mtime' => (int)$knoten->getMTime(),
		];
	}

	/**
	 * Die angehefteten Ordner und Dateien - die bestehenden Favoriten.
	 *
	 * @return array<int, array<string, mixed>>
	 */
	public function getPinned(string $userId, int $limit = 8): array {
		$tags = $this->tagManager->load('files', [], false, $userId);
		$ids = $tags->getFavorites();
		if (!$ids) {
			return [];
		}

		try {
			$userFolder = $this->rootFolder->getUserFolder($userId);
		} catch (\Throwable) {
			return [];
		}

		// Der Heimspeicher in einer Abfrage statt in fuenf je Favorit.
		//
		// getById fragt fuer jede Kennung nacheinander jeden Mount des
		// Benutzers - Heimspeicher, jede eingehende Freigabe, jeden externen
		// Speicher - und dazu den Dateicache. Gemessen waren das rund fuenf
		// Abfragen je Favorit und damit zwei Drittel aller Abfragen der
		// Start-Ansicht.
		//
		// Bewusst nur der Heimspeicher: dessen Cache-Pfade stehen unveraendert
		// als 'files/...' im filecache, genau wie getRecent() sie oben liest.
		// Freigabe-Mounts tragen dagegen einen uebersetzenden Cache
		// (Shared\Cache) - aus deren rohen filecache-Zeilen liesse sich der
		// Pfad im Benutzerverzeichnis nicht verlaesslich ableiten. Fuer sie
		// bleibt es beim bisherigen Weg.
		//
		// Die Abfrage liest die Zeilen auf jedem Speicher (rowsById), damit
		// auch die Favoriten ohne getById auskommen, die der Benutzerordner
		// ohnehin nie findet: endgültig gelöschte (keine Zeile mehr) und solche
		// im Papierkorb oder bei den Versionen (Heimspeicher, aber nicht unter
		// files/). Für sie lief getById bei jedem Aufbau vergeblich durch alle
		// Mounts, bei endgültig gelöschten mit einer Abfrage je Mount (Audit
		// 05.12.2026).

		// Der Speicherzugriff steht in einem eigenen try: getStorage() kann
		// selbst scheitern (nicht erreichbarer Heimspeicher). Vorher konnte
		// getPinned() daran nicht scheitern, und das soll so bleiben - ohne
		// Kennung bleibt es fuer jeden Favoriten beim bisherigen Weg ueber
		// getById.
		try {
			$storageId = $userFolder->getStorage()->getCache()->getNumericStorageId();
		} catch (\Throwable) {
			$storageId = null;
		}
		$loader = \OC::$server->getMimeTypeLoader();

		$eintraege = [];
		// In Bloecken, damit die IN-Liste bei Konten mit sehr vielen
		// Favoriten nicht ueber die Grenzen der Datenbank hinauswaechst.
		foreach (\array_chunk($ids, 100) as $block) {
			$zeilen = $storageId === null ? null : $this->rowsById($block);
			foreach ($block as $id) {
				if (\count($eintraege) >= $limit) {
					break 2;
				}
				$id = (int)$id;
				$row = $zeilen[$id] ?? null;
				if ($zeilen !== null && !self::needsLookup($row, $storageId)) {
					if ($row !== null && \str_starts_with((string)$row['path'], 'files/')) {
						$eintraege[] = $this->describeRow($row, $loader);
					}
					// Sonst endgültig gelöscht, im Papierkorb oder bei den Versionen.
					continue;
				}
				// Nicht im Heimspeicher: Freigabe oder externer Speicher.
				// $first=true: ohne den Parameter durchlaeuft getById
				// saemtliche Mounts des Benutzers und bricht beim Treffer
				// nicht ab.
				try {
					$knoten = $userFolder->getById($id, true);
				} catch (\Throwable) {
					// Der Speicher antwortet gerade nicht. Der Favorit fehlt so
					// lange - ohne ihn gäbe es gar keine Startseite.
					continue;
				}
				if (!$knoten) {
					continue;
				}
				$eintraege[] = $this->describe($userFolder, $knoten[0]);
			}
		}
		return $eintraege;
	}

	/**
	 * Ob ein Favorit über den Benutzerordner gesucht werden muss: Er liegt auf
	 * einem anderen Speicher (Freigabe, externer Speicher), oder er ist der
	 * Benutzerordner selbst. Alles andere sagt die Zeile des Heimspeichers -
	 * oder ihr Fehlen.
	 *
	 * @param array<string, mixed>|null $row
	 */
	private static function needsLookup(?array $row, ?int $storageId): bool {
		return $row !== null
			&& ((int)$row['storage'] !== $storageId || (string)$row['path'] === 'files');
	}

	/**
	 * Derselbe Eintrag wie describe(), aber aus einer filecache-Zeile des
	 * Heimspeichers - ohne dafuer einen Knoten aufzubauen.
	 *
	 * @param array<string, mixed> $zeile
	 * @return array<string, mixed>
	 */
	private function describeRow(array $zeile, \OCP\Files\IMimeTypeLoader $loader): array {
		// 'files/Projekte/Angebot.pdf' -> 'Projekte/Angebot.pdf'
		$pfad = \substr((string)$zeile['path'], \strlen('files/'));
		$mime = (string)$loader->getMimetypeById((int)$zeile['mimetype']);
		return [
			'id'     => (int)$zeile['fileid'],
			'name'   => (string)$zeile['name'],
			'path'   => $pfad,
			'dir'    => '/' . \ltrim(\dirname($pfad) === '.' ? '' : \dirname($pfad), '/'),
			'mime'   => $mime,
			'size'   => (int)$zeile['size'],
			'mtime'  => (int)$zeile['mtime'],
			'folder' => $mime === self::MIME_DIR,
		];
	}

	/**
	 * Die oberste Ebene des Benutzerverzeichnisses - Ordner zuerst.
	 *
	 * @param string|null $vorne Name eines Eintrags, der vorn stehen soll und
	 *        als 'neu' markiert wird - der eben auf Start angelegte Ordner. Die
	 *        Karte zeigt nur die ersten Einträge; ohne das stünde ein Ordner,
	 *        der alphabetisch weiter hinten liegt, gar nicht darin.
	 * @return array<int, array<string, mixed>>
	 */
	public function getRootListing(string $userId, int $limit = 8, ?string $vorne = null): array {
		try {
			$userFolder = $this->rootFolder->getUserFolder($userId);
		} catch (\Throwable) {
			return [];
		}

		$knoten = $userFolder->getDirectoryListing();
		\usort($knoten, static function (Node $a, Node $b) {
			$aOrdner = $a->getType() === \OCP\Files\FileInfo::TYPE_FOLDER;
			$bOrdner = $b->getType() === \OCP\Files\FileInfo::TYPE_FOLDER;
			if ($aOrdner !== $bOrdner) {
				return $aOrdner ? -1 : 1;
			}
			return \strnatcasecmp($a->getName(), $b->getName());
		});

		$neuId = null;
		if ($vorne !== null) {
			foreach ($knoten as $i => $n) {
				if ($n->getName() === $vorne) {
					$neuId = $n->getId();
					\array_splice($knoten, $i, 1);
					\array_unshift($knoten, $n);
					break;
				}
			}
		}

		$gesamt = \count($knoten);

		// Freigaben in einer Abfrage fuer alle angezeigten Zeilen - weder je
		// Zeile einzeln noch fuer den gesamten Bestand des Benutzers.
		$sichtbar = \array_slice($knoten, 0, $limit);
		$freigabenNachKnoten = $this->sharesByNode(
			$userId,
			\array_map(static fn (Node $n) => (int)$n->getId(), $sichtbar)
		);

		$eintraege = [];
		foreach ($sichtbar as $n) {
			$eintrag = $this->describe($userFolder, $n);
			$eintrag['sharedWith'] = $freigabenNachKnoten[$n->getId()] ?? [];
			$eintrag['neu'] = $neuId !== null && $n->getId() === $neuId;
			$eintraege[] = $eintrag;
		}
		return ['entries' => $eintraege, 'total' => $gesamt];
	}

	/**
	 * Ersatz fuer den Aktivitaetsstrom, wenn die Activity-App fehlt.
	 *
	 * Zwei Quellen, die immer da sind: die zuletzt geaenderten Dateien und die
	 * zuletzt angelegten Freigaben. Mehr verspricht die Spalte nicht.
	 *
	 * @return array<int, array<string, mixed>>
	 */
	public function getSubstituteActivity(string $userId, int $limit = 8): array {
		$strom = [];

		foreach ($this->getRecent($userId, $limit) as $datei) {
			$strom[] = [
				'kind'  => 'changed',
				'name'  => $datei['name'],
				'path'  => $datei['path'],
				'dir'   => $datei['dir'],
				'id'    => $datei['id'],
				'who'   => $userId,
				'stamp' => $datei['mtime'],
			];
		}

		foreach ([Share::SHARE_TYPE_USER, Share::SHARE_TYPE_GROUP, Share::SHARE_TYPE_LINK] as $art) {
			$freigaben = $this->shareManager->getSharesBy($userId, $art, null, false, $limit);
			foreach ($freigaben as $freigabe) {
				$strom[] = [
					'kind'  => 'shared',
					'name'  => \basename($freigabe->getTarget() ?: $freigabe->getNode()->getName()),
					'path'  => \ltrim($freigabe->getTarget() ?? '', '/'),
					'dir'   => '/',
					'id'    => $freigabe->getNodeId(),
					'who'   => $userId,
					'with'  => $freigabe->getSharedWith(),
					'type'  => $art,
					'stamp' => $freigabe->getShareTime()?->getTimestamp() ?? 0,
				];
			}
		}

		\usort($strom, static fn (array $a, array $b) => $b['stamp'] <=> $a['stamp']);
		return \array_slice($strom, 0, $limit);
	}

	/**
	 * Die Freigaben der angezeigten Knoten, nach Knoten geordnet.
	 *
	 * Eine Abfrage fuer die ganze Liste. Frueher stand hier eine Fassung, die
	 * je Zeile einzeln fragte - bei acht Zeilen vierundzwanzig Abfragen an
	 * oc_share; danach eine, die stattdessen saemtliche Freigaben des
	 * Benutzers ohne Limit las und jede davon zu einem Share-Objekt aufbaute.
	 * Beides war unnoetig: getAllSharesBy nimmt die Knoten-Kennungen entgegen
	 * und fragt 'file_source IN (...)' fuer alle Freigabearten zugleich. Der
	 * Aufwand haengt damit an den acht angezeigten Zeilen statt an der
	 * Gesamtzahl der Freigaben des Kontos.
	 *
	 * @param array<int, int> $knotenIds Kennungen der angezeigten Knoten
	 * @return array<int, array<int, array<string, string>>> Knoten-Kennung => Namen
	 */
	private function sharesByNode(string $userId, array $knotenIds): array {
		// getAllSharesBy wirft bei leerer Liste - und ohne Zeilen gibt es
		// ohnehin nichts zuzuordnen.
		if (!$knotenIds) {
			return [];
		}

		$arten = [Share::SHARE_TYPE_USER, Share::SHARE_TYPE_GROUP, Share::SHARE_TYPE_LINK];
		try {
			$freigaben = $this->shareManager->getAllSharesBy($userId, $arten, $knotenIds, false);
		} catch (\Throwable) {
			return [];
		}

		// Erst nach Art einsortieren, dann in der Reihenfolge der Arten
		// abnehmen: die Antwort kommt nach Anlagezeit gemischt zurueck,
		// angezeigt werden aber weiterhin zuerst die Personen und erst danach
		// die Links.
		$nachArt = [];
		foreach ($freigaben as $freigabe) {
			$knotenId = (int)$freigabe->getNodeId();
			$art = (int)$freigabe->getShareType();
			$nachArt[$knotenId][$art][] = $art === Share::SHARE_TYPE_LINK
				? ['type' => 'link', 'label' => '']
				: ['type' => 'user', 'label' => $freigabe->getSharedWith()];
		}

		$nachKnoten = [];
		foreach ($nachArt as $knotenId => $jeArt) {
			$nachKnoten[$knotenId] = [];
			foreach ($arten as $art) {
				foreach ($jeArt[$art] ?? [] as $eintrag) {
					// Wie bisher hoechstens drei Namen je Zeile - mehr traegt
					// die Spalte nicht.
					if (\count($nachKnoten[$knotenId]) >= 3) {
						break 2;
					}
					$nachKnoten[$knotenId][] = $eintrag;
				}
			}
		}
		return $nachKnoten;
	}

	private function describe(Folder $userFolder, Node $knoten): array {
		$pfad = \ltrim($userFolder->getRelativePath($knoten->getPath()) ?? '', '/');
		return [
			'id'     => $knoten->getId(),
			'name'   => $knoten->getName(),
			'path'   => $pfad,
			'dir'    => '/' . \ltrim(\dirname($pfad) === '.' ? '' : \dirname($pfad), '/'),
			'mime'   => $knoten->getType() === \OCP\Files\FileInfo::TYPE_FOLDER ? self::MIME_DIR : $knoten->getMimetype(),
			'size'   => $knoten->getSize(),
			'mtime'  => $knoten->getMTime(),
			'folder' => $knoten->getType() === \OCP\Files\FileInfo::TYPE_FOLDER,
		];
	}
}
