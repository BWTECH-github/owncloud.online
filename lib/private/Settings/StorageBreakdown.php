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

namespace OC\Settings;

use OCP\IDBConnection;
use OCP\IUser;

/**
 * Woraus der belegte Speicher besteht (Screen 8d).
 *
 * Der Entwurf zeigt einen Balken mit vier Kategorien und darunter die fünf
 * größten Ordner. Beides kommt aus dem Dateicache, nicht aus dem Dateisystem:
 * die Größen stehen dort bereits summiert, ein Durchlauf über die Dateien
 * wäre bei großen Beständen unbezahlbar.
 *
 * Bewusst so gebaut: Die Kategorien entstehen aus dem Mimetyp-Präfix, nicht
 * aus einer Liste von Endungen. Der Dateicache führt die Mimetypen als Zahlen
 * mit einer eigenen Zuordnungstabelle; die Abfrage verbindet beide, statt
 * Namen zu raten.
 *
 * Eine Obergrenze gibt es NICHT - und zwar absichtlich: Bei einer
 * GROUP-BY-Aggregation begrenzt ein LIMIT die Ergebnisgruppen, nie die
 * gelesenen Zeilen; eine „Kappung" wäre also Etikett ohne Wirkung. Die
 * frühere Konstante MAX_DATEIEN tat genau das und meldete ab 500 000 Dateien
 * fälschlich „nur ein Teil ausgewertet", obwohl stets alles gezählt wurde.
 */
class StorageBreakdown {
	private IDBConnection $db;

	public function __construct(IDBConnection $db) {
		$this->db = $db;
	}

	/**
	 * Die Aufteilung nach Kategorien.
	 *
	 * @return array{kategorien: array<int, array{schluessel: string, bytes: int}>, gesamt: int, dateien: int}
	 */
	public function nachKategorie(IUser $benutzer): array {
		$leer = ['kategorien' => [], 'gesamt' => 0, 'dateien' => 0];

		$speicher = $this->speicherKennung($benutzer);
		if ($speicher === null) {
			return $leer;
		}

		$q = $this->db->getQueryBuilder();
		$q->select($q->createFunction('MAX(' . $q->getColumnName('m.mimetype') . ') AS typ'))
			->addSelect($q->createFunction('SUM(' . $q->getColumnName('f.size') . ') AS summe'))
			->addSelect($q->createFunction('COUNT(*) AS anzahl'))
			->from('filecache', 'f')
			->innerJoin('f', 'mimetypes', 'm', $q->expr()->eq('f.mimetype', 'm.id'))
			->where($q->expr()->eq('f.storage', $q->createNamedParameter($speicher)))
			// Ordner tragen die Summe ihres Inhalts; sie mitzuzählen hieße,
			// jede Datei mehrfach zu zählen.
			->andWhere($q->expr()->neq('m.mimetype', $q->createNamedParameter('httpd/unix-directory')))
			->andWhere($q->expr()->like('f.path', $q->createNamedParameter('files/%')))
			->andWhere($q->expr()->gt('f.size', $q->createNamedParameter(0)))
			->groupBy('f.mimetype');

		$ergebnis = $q->execute();
		$roh = $ergebnis->fetchAllAssociative();

		$topf = ['document' => 0, 'image' => 0, 'video' => 0, 'other' => 0];
		$gesamt = 0;
		$dateien = 0;
		foreach ($roh as $zeile) {
			$bytes = (int)$zeile['summe'];
			$gesamt += $bytes;
			$dateien += (int)$zeile['anzahl'];
			$topf[self::kategorie((string)$zeile['typ'])] += $bytes;
		}

		$kategorien = [];
		foreach ($topf as $schluessel => $bytes) {
			if ($bytes > 0) {
				$kategorien[] = ['schluessel' => $schluessel, 'bytes' => $bytes];
			}
		}

		return [
			'kategorien' => $kategorien,
			'gesamt' => $gesamt,
			'dateien' => $dateien,
		];
	}

	/**
	 * Die größten Ordner der obersten Ebene.
	 *
	 * @return array<int, array{name: string, bytes: int}>
	 */
	public function groessteOrdner(IUser $benutzer, int $anzahl = 5): array {
		$speicher = $this->speicherKennung($benutzer);
		if ($speicher === null) {
			return [];
		}

		$q = $this->db->getQueryBuilder();
		$q->select('name', 'size', 'path')
			->from('filecache')
			->where($q->expr()->eq('storage', $q->createNamedParameter($speicher)))
			->andWhere($q->expr()->eq('mimetype', $q->createFunction(
				'(SELECT id FROM `*PREFIX*mimetypes` WHERE `mimetype` = ' . $q->createNamedParameter('httpd/unix-directory') . ')'
			)))
			// Nur die oberste Ebene: 'files/Name' hat genau einen Schrägstrich.
			->andWhere($q->expr()->like('path', $q->createNamedParameter('files/%')))
			->andWhere($q->expr()->notLike('path', $q->createNamedParameter('files/%/%')))
			->andWhere($q->expr()->gt('size', $q->createNamedParameter(0)))
			->orderBy('size', 'DESC')
			->setMaxResults($anzahl);

		$ergebnis = $q->execute();
		$zeilen = $ergebnis->fetchAllAssociative();

		$raus = [];
		foreach ($zeilen as $zeile) {
			$raus[] = ['name' => (string)$zeile['name'], 'bytes' => (int)$zeile['size']];
		}
		return $raus;
	}

	/**
	 * Die Größe eines Sonderordners im Heimatspeicher, oder 0.
	 *
	 * Gemeint sind Ordner neben 'files' - etwa 'files_versions'. Sie zählen
	 * nicht auf das Kontingent, belegen aber Platz; der Entwurf führt sie
	 * deshalb getrennt auf.
	 */
	public function ordnerGroesse(IUser $benutzer, string $pfad): int {
		$speicher = $this->speicherKennung($benutzer);
		if ($speicher === null) {
			return 0;
		}
		$q = $this->db->getQueryBuilder();
		$q->select('size')
			->from('filecache')
			->where($q->expr()->eq('storage', $q->createNamedParameter($speicher)))
			->andWhere($q->expr()->eq('path', $q->createNamedParameter($pfad)))
			->setMaxResults(1);
		$ergebnis = $q->execute();
		$zeile = $ergebnis->fetchAssociative();
		// Ein unbekannter Ordner liefert false, ein nicht durchgerechneter -1.
		$bytes = $zeile === false ? 0 : (int)$zeile['size'];
		return \max(0, $bytes);
	}

	/**
	 * Mimetyp zu Kategorie.
	 *
	 * Dieselbe Einteilung wie die Filterchips der Suche - wer dort nach
	 * „Dokumente" filtert, soll hier dieselbe Menge wiederfinden. Öffentlich
	 * und statisch, weil die Startseite (OCA\Dashboard\IconMap) ihre Kacheln
	 * nach derselben Einteilung färbt.
	 */
	public static function kategorie(string $mime): string {
		if (\strpos($mime, 'image/') === 0) {
			return 'image';
		}
		if (\strpos($mime, 'video/') === 0) {
			return 'video';
		}
		if (\strpos($mime, 'text/') === 0
			|| \strpos($mime, 'application/vnd.openxmlformats-officedocument.') === 0
			|| \strpos($mime, 'application/vnd.oasis.opendocument.') === 0
			|| \strpos($mime, 'application/vnd.ms-') === 0
			|| \in_array($mime, ['application/pdf', 'application/rtf', 'application/msword', 'application/epub+zip'], true)) {
			return 'document';
		}
		return 'other';
	}

	/**
	 * Die numerische Kennung des Heimspeichers.
	 *
	 * Ohne sie zählte die Abfrage auch eingebundene Freigaben mit - der Balken
	 * zeigte dann fremden Speicher als eigenen.
	 */
	private function speicherKennung(IUser $benutzer): ?int {
		$q = $this->db->getQueryBuilder();
		$q->select('numeric_id')
			->from('storages')
			->where($q->expr()->eq('id', $q->createNamedParameter('home::' . $benutzer->getUID())))
			->setMaxResults(1);
		$ergebnis = $q->execute();
		$zeile = $ergebnis->fetchAssociative();

		if ($zeile === false) {
			// Objektspeicher führen den Heimspeicher unter anderer Kennung.
			$q = $this->db->getQueryBuilder();
			$q->select('numeric_id')
				->from('storages')
				->where($q->expr()->eq('id', $q->createNamedParameter('object::user:' . $benutzer->getUID())))
				->setMaxResults(1);
			$ergebnis = $q->execute();
			$zeile = $ergebnis->fetchAssociative();
		}

		return $zeile === false ? null : (int)$zeile['numeric_id'];
	}
}
