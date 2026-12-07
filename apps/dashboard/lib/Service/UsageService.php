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

use OCP\IConfig;
use OCP\PreConditionNotMetException;

/**
 * Merkt sich, welche Dateien ein Benutzer zuletzt wirklich benutzt hat.
 *
 * "Zuletzt verwendet" auf der Startseite las bis dahin nur die Aenderungszeit
 * aus dem Dateicache. Wer eine Datei herunterlaedt oder oeffnet, aendert sie
 * aber nicht - sie tauchte dort also nicht auf, obwohl man gerade mit ihr
 * gearbeitet hatte (gemeldet am 09.09.2026).
 *
 * Gespeichert wird in den Benutzereinstellungen (oc_preferences), nicht in
 * einer eigenen Tabelle: der Datenbestand ist winzig (die letzten
 * self::MERKEN Eintraege je Benutzer), er gehoert genau einem Benutzer, und
 * eine neue Tabelle brauchte eine Migration, die auf jeder bestehenden
 * Instanz nachgezogen werden muesste.
 */
class UsageService {
	/**
	 * So viele Zugriffe je Benutzer bleiben gemerkt.
	 *
	 * Deutlich mehr, als die Startseite zeigt (sie schneidet selbst auf ihre
	 * Zeilenzahl zu). Der Grund ist die Bremse unten: sie liest ihren Zustand
	 * aus genau dieser Liste. Stand hier 20, fiel der Zeitpunkt einer Datei
	 * schon nach 20 anderen Dateien wieder heraus - waehrend eines Abgleichs
	 * war die Bremse damit auch fuer Wiederholungen derselben Datei
	 * wirkungslos, und jede einzelne Bereichsanfrage eines Betrachters schrieb
	 * dieselbe Zeile in oc_preferences neu, samt zwei Ereigniszustellungen.
	 */
	private const MERKEN = 100;

	/**
	 * Kuerzester Abstand zwischen zwei Schreibvorgaengen fuer dieselbe Datei.
	 *
	 * Ein Betrachter liest dieselbe Datei mehrfach (Bereichsanfragen), ein
	 * Sync-Client laedt viele Dateien hintereinander. Ohne diese Bremse
	 * schriebe jeder einzelne Lesezugriff in oc_preferences. Fuer die
	 * Reihenfolge auf der Startseite macht eine Minute keinen Unterschied.
	 */
	private const ABSTAND = 60;

	/**
	 * So oft wird ein Schreibvorgang wiederholt, den ein anderer Vorgang
	 * ueberholt hat.
	 */
	private const VERSUCHE = 3;

	private const APP = 'dashboard';
	private const SCHLUESSEL = 'recent-access';

	public function __construct(
		private readonly IConfig $config,
	) {
	}

	/**
	 * Haelt einen Zugriff fest. Mehrfache Zugriffe auf dieselbe Datei
	 * ueberschreiben den Zeitpunkt, sie stapeln sich nicht.
	 *
	 * Lesen, Aendern, Schreiben in einem Rutsch - deshalb mit Vorbedingung:
	 * ein Sync-Client laedt mehrere Dateien gleichzeitig, und ohne die
	 * Bedingung ueberschrieb der langsamere Vorgang die Liste des schnelleren
	 * samt dessen Eintrag. Gemessen: von vier parallelen Downloads blieb ein
	 * einziger Eintrag uebrig. setUserValue wirft in dem Fall
	 * PreConditionNotMetException; dann wird neu gelesen und noch einmal
	 * versucht.
	 *
	 * @param bool $geoeffnet Die Person hat die Datei ausdrücklich geöffnet
	 *        (Meldung der Dateiansicht, ein Aufruf je Klick). Dann gilt die
	 *        Bremse nur, solange die Datei ohnehin vorn steht: Wer A, dann B
	 *        und binnen einer Minute wieder A öffnet, hat zuletzt A verwendet -
	 *        mit der Bremse blieb B vorn.
	 */
	public function merken(string $userId, int $fileId, ?int $zeitpunkt = null, bool $geoeffnet = false): void {
		if ($userId === '' || $fileId <= 0) {
			return;
		}
		$jetzt = $zeitpunkt ?? \time();

		for ($versuch = 0; $versuch < self::VERSUCHE; $versuch++) {
			$roh = $this->config->getUserValue($userId, self::APP, self::SCHLUESSEL, '');
			$zeiten = $this->auslesen($roh);
			if (isset($zeiten[$fileId]) && ($jetzt - $zeiten[$fileId]) < self::ABSTAND
				&& (!$geoeffnet || $zeiten[$fileId] >= \max($zeiten))
			) {
				// Erst vor Sekunden gemerkt - noch ein Schreibvorgang aendert
				// an der Reihenfolge nichts.
				return;
			}
			$zeiten[$fileId] = $jetzt;
			\arsort($zeiten);
			$zeiten = \array_slice($zeiten, 0, self::MERKEN, true);
			try {
				$this->config->setUserValue(
					$userId,
					self::APP,
					self::SCHLUESSEL,
					(string)\json_encode($zeiten, JSON_THROW_ON_ERROR),
					// Beim allerersten Mal gibt es keine Zeile und damit auch
					// keine Vorbedingung - dann legt setValues sie einfach an.
					$roh === '' ? null : $roh
				);
				return;
			} catch (PreConditionNotMetException) {
				// Ein anderer Vorgang war schneller. Sein Stand ist die neue
				// Grundlage, der eigene Eintrag kommt gleich noch dazu.
				continue;
			}
		}
	}

	/**
	 * Die gemerkten Zugriffe: Dateikennung => Zeitpunkt.
	 *
	 * @return array<int, int>
	 */
	public function zeiten(string $userId): array {
		return $this->auslesen(
			$this->config->getUserValue($userId, self::APP, self::SCHLUESSEL, '')
		);
	}

	/**
	 * Den gespeicherten Stand in Zahlen uebersetzen.
	 *
	 * @return array<int, int>
	 */
	private function auslesen(string $roh): array {
		if ($roh === '') {
			return [];
		}
		try {
			$daten = \json_decode($roh, true, 4, JSON_THROW_ON_ERROR);
		} catch (\JsonException) {
			// Unlesbarer Stand: lieber nichts als eine halbe Liste. Der
			// naechste Zugriff schreibt sie sauber neu.
			return [];
		}
		if (!\is_array($daten)) {
			return [];
		}
		$zeiten = [];
		foreach ($daten as $id => $zeit) {
			if (\is_numeric($id) && \is_numeric($zeit)) {
				$zeiten[(int)$id] = (int)$zeit;
			}
		}
		return $zeiten;
	}
}
