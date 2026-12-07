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

namespace OC\Search;

use OCP\ICacheFactory;
use OCP\IUserManager;
use OCP\Share;
use OCP\Share\IManager as IShareManager;

/**
 * Die Filterchips der Suche (Screen 4).
 *
 * Warum serverseitig? Die Suche liefert die Treffer geschnitten aus - bisher
 * dreissig je Seite. Wer erst danach filtert, filtert auf einem Ausschnitt:
 * "Bilder" faende dann nur die Bilder unter den ersten dreissig Treffern und
 * meldete null, obwohl weiter hinten welche liegen. Deshalb wird hier vor dem
 * Schneiden gefiltert.
 *
 * Der Preis dafuer ist bekannt und begrenzt: die Suche selbst hat schon immer
 * alle Treffer geholt (OC\Search\Provider\File laesst Filesystem::search ohne
 * Grenze laufen und schneidet erst hinterher), es kommt also keine Abfrage
 * hinzu. Neu ist nur die Filterarbeit im Speicher: eine Schleife ueber
 * Ergebnisobjekte, die ohnehin schon gebaut sind. Eine Obergrenze gibt es
 * bewusst nicht - sie wuerde vor dem Filtern schneiden und damit genau den
 * Fehler machen, gegen den dieser Weg gebaut ist.
 */
class ResultFilter {
	/**
	 * Wie lange die Liste der eigenen Freigaben zwischengehalten wird.
	 *
	 * Beim Blaettern durch die Trefferliste stellt der Browser je Seite eine
	 * eigene Anfrage; ohne diesen Puffer wuerde die Freigabeliste dabei jedes
	 * Mal neu geladen. Dreissig Sekunden sind kurz genug, dass eine gerade
	 * angelegte Freigabe im naechsten Suchlauf auftaucht, und lang genug fuer
	 * das Blaettern.
	 */
	private const FREIGABEN_PUFFER = 30;

	private IUserManager $userManager;
	private IShareManager $shareManager;
	private ?ICacheFactory $cacheFactory;

	public function __construct(
		IUserManager $userManager,
		IShareManager $shareManager,
		?ICacheFactory $cacheFactory = null
	) {
		$this->userManager = $userManager;
		$this->shareManager = $shareManager;
		$this->cacheFactory = $cacheFactory;
	}

	/**
	 * Wendet die Kriterien an.
	 *
	 * @param array $results Ergebnisobjekte der Suchanbieter
	 * @param array $criteria kind, days, person, sharedOnly
	 * @param string $uid Kennung des suchenden Benutzers
	 * @return array gefilterte Ergebnisse
	 */
	public function apply(array $results, array $criteria, string $uid): array {
		$kind = (string)($criteria['kind'] ?? '');
		$days = (int)($criteria['days'] ?? 0);
		$person = (string)($criteria['person'] ?? '');
		$sharedOnly = !empty($criteria['sharedOnly']);

		if ($kind === '' && $days === 0 && $person === '' && !$sharedOnly) {
			return $results;
		}

		// Die Grenze der Zeitspanne wird einmal berechnet, nicht je Treffer.
		$grenze = $days > 0 ? (\time() - ($days * 86400)) : 0;

		// Die eigenen Freigaben nur dann holen, wenn der Chip sie braucht.
		$eigeneFreigaben = $sharedOnly
			? $this->ownShareIds($uid)
			: ['ids' => [], 'folders' => []];

		$raus = [];
		foreach ($results as $ergebnis) {
			if (!$this->matches($ergebnis, $kind, $grenze, $person, $sharedOnly, $eigeneFreigaben)) {
				continue;
			}
			$raus[] = $ergebnis;
		}
		return $raus;
	}

	/**
	 * Die Personen, die in den Treffern vorkommen - mit Anzahl.
	 *
	 * Grundlage der Personenchips. Gezaehlt wird auf der Menge *vor* dem
	 * Personenfilter, sonst bliebe nach dem ersten Klick nur noch eine Person
	 * uebrig und die Auswahl waere eine Sackgasse.
	 *
	 * $namensgrenze deckelt NICHT die Liste, sondern nur das Aufloesen der
	 * Anzeigenamen: jeder Name kostet einen Benutzer-Lookup (Datenbank, bei
	 * user_ldap ein Verzeichnisaufruf). Die Chipleiste zeigt hoechstens ein
	 * Dutzend Personen; in einem Konto mit vielen Freigebern wurden bisher
	 * trotzdem alle Namen geholt - Arbeit fuer Chips, die niemand sieht. Die
	 * vollstaendige Liste bleibt erhalten, damit der Aufrufer die Gesamtzahl
	 * weiterhin zaehlen kann; jenseits der Grenze steht die Kennung als Name,
	 * dieselbe Ruecklage wie bei einem geloeschten Benutzer. 0 = keine Grenze.
	 *
	 * @return array<int, array{uid: string, name: string, count: int, self: bool}>
	 */
	public function people(array $results, string $uid, int $namensgrenze = 0): array {
		$zaehler = [];
		foreach ($results as $ergebnis) {
			if (!isset($ergebnis->owner) || $ergebnis->owner === '') {
				continue;
			}
			$besitzer = (string)$ergebnis->owner;
			$zaehler[$besitzer] = ($zaehler[$besitzer] ?? 0) + 1;
		}
		if (\count($zaehler) < 2) {
			// Eine einzige Person ist keine Auswahl. Dann traegt die Leiste
			// keine Personenchips - ein Filter, der nichts einschraenken kann,
			// ist nur Beiwerk.
			return [];
		}
		\arsort($zaehler);

		$personen = [];
		$rang = 0;
		foreach ($zaehler as $besitzer => $anzahl) {
			$rang++;
			// Sortiert ist nach Haeufigkeit; die Grenze trifft also genau die
			// Personen, die der Aufrufer ohnehin wegschneidet.
			$benutzer = ($namensgrenze <= 0 || $rang <= $namensgrenze)
				? $this->userManager->get($besitzer)
				: null;
			$personen[] = [
				'uid' => $besitzer,
				'name' => $benutzer === null ? $besitzer : $benutzer->getDisplayName(),
				'count' => $anzahl,
				'self' => $besitzer === $uid,
			];
		}
		return $personen;
	}

	/**
	 * Prueft einen einzelnen Treffer gegen alle gesetzten Kriterien.
	 */
	private function matches($ergebnis, string $kind, int $grenze, string $person, bool $sharedOnly, array $eigeneFreigaben): bool {
		// Ergebnisse fremder Anbieter (Kontakte, Kalender, ...) tragen weder
		// Mimetyp noch Eigentuemer. Sobald ein dateibezogener Filter gesetzt
		// ist, gehoeren sie nicht mehr in die Liste.
		$istDatei = isset($ergebnis->mime_type) || isset($ergebnis->path);
		if (!$istDatei) {
			return false;
		}

		if ($kind !== '' && !$this->matchesKind($ergebnis, $kind)) {
			return false;
		}
		if ($grenze > 0 && (int)($ergebnis->modified ?? 0) < $grenze) {
			return false;
		}
		if ($person !== '' && (string)($ergebnis->owner ?? '') !== $person) {
			return false;
		}
		if ($sharedOnly) {
			$empfangen = !empty($ergebnis->shared);
			$selbstGeteilt = $this->isOwnShare($ergebnis, $eigeneFreigaben);
			if (!$empfangen && !$selbstGeteilt) {
				return false;
			}
		}
		return true;
	}

	/**
	 * Ob der Treffer unter einer eigenen Freigabe liegt.
	 *
	 * Zwei Faelle, und der zweite ist der haeufigere: die Datei ist selbst
	 * freigegeben (dann steht ihre Kennung in der Liste), oder sie liegt in
	 * einem freigegebenen Ordner. Der zweite Fall war in der ersten Fassung
	 * nicht abgedeckt - fuer den Eigentuemer liegt der Inhalt eines
	 * freigegebenen Ordners auf seinem eigenen Speicher, `shared` ist dort
	 * also false, und die Kennung der Datei steht in keiner Freigabe. Wer
	 * einen Ordner geteilt hatte, sah unter "nur Freigaben" nur den Ordner
	 * selbst und keine einzige Datei darin.
	 *
	 * @param array{ids: array<string, true>, folders: array<string, true>} $eigeneFreigaben
	 */
	private function isOwnShare($ergebnis, array $eigeneFreigaben): bool {
		if (isset($ergebnis->id, $eigeneFreigaben['ids'][(string)$ergebnis->id])) {
			return true;
		}
		$pfad = (string)($ergebnis->path ?? '');
		if ($pfad === '' || empty($eigeneFreigaben['folders'])) {
			return false;
		}

		// Nicht ueber die Freigaben schleifen, sondern ueber die Vorfahren des
		// Treffers: '/a/b/c.txt' fragt nach '/a/b' und '/a'.
		//
		// Der Unterschied ist keine Kosmetik. Die erste Fassung verglich jeden
		// Treffer mit jeder Ordnerfreigabe - bei vierzigtausend Treffern und
		// fuenfhundert freigegebenen Ordnern sind das zwanzig Millionen
		// Zeichenkettenvergleiche, gemessen 384 ms nur dafuer. Die Zahl der
		// Vorfahren haengt dagegen an der Ordnertiefe und liegt im Alltag bei
		// drei bis fuenf.
		$teile = \explode('/', \trim($pfad, '/'));
		// Der letzte Teil ist der Treffer selbst; gesucht sind seine Ordner.
		\array_pop($teile);
		$aktuell = '';
		foreach ($teile as $teil) {
			$aktuell .= '/' . $teil;
			if (isset($eigeneFreigaben['folders'][$aktuell])) {
				return true;
			}
		}
		return false;
	}

	/**
	 * Die Zuordnung Mimetyp zu Chip.
	 */
	private function matchesKind($ergebnis, string $kind): bool {
		$typ = (string)($ergebnis->type ?? '');
		$mime = (string)($ergebnis->mime_type ?? '');

		if ($kind === 'folder') {
			return $typ === 'folder' || $mime === 'httpd/unix-directory';
		}
		if ($typ === 'folder' || $mime === 'httpd/unix-directory') {
			// Ein Ordner ist weder Bild noch Dokument; ohne diese Zeile fiele
			// er unter "Sonstige".
			return false;
		}

		switch ($kind) {
			case 'image':
				return \strpos($mime, 'image/') === 0;
			case 'media':
				return \strpos($mime, 'audio/') === 0 || \strpos($mime, 'video/') === 0;
			case 'document':
				return $this->isDocument($mime);
			case 'other':
				return \strpos($mime, 'image/') !== 0
					&& \strpos($mime, 'audio/') !== 0
					&& \strpos($mime, 'video/') !== 0
					&& !$this->isDocument($mime);
		}
		return true;
	}

	/**
	 * Was als Dokument gilt.
	 *
	 * Die Liste deckt die Formate ab, die der Kern selbst kennt (siehe
	 * resources/config/mimetypemapping.json): Text, PDF, die beiden
	 * Office-Familien und E-Books.
	 */
	private function isDocument(string $mime): bool {
		if (\strpos($mime, 'text/') === 0) {
			return true;
		}
		$genau = [
			'application/pdf',
			'application/rtf',
			'application/msword',
			'application/epub+zip',
		];
		if (\in_array($mime, $genau, true)) {
			return true;
		}
		$anfaenge = [
			'application/vnd.openxmlformats-officedocument.',
			'application/vnd.oasis.opendocument.',
			'application/vnd.ms-',
		];
		foreach ($anfaenge as $anfang) {
			if (\strpos($mime, $anfang) === 0) {
				return true;
			}
		}
		return false;
	}

	/**
	 * Was der Benutzer selbst geteilt hat: Kennungen und Ordnerpfade.
	 *
	 * "Nur Freigaben" meint beide Richtungen: was ich bekommen habe (das steht
	 * am Treffer selbst) und was ich weitergegeben habe (das steht nur hier).
	 * Ohne die zweite Haelfte waere der Chip fuer den Eigentuemer einer
	 * geteilten Datei leer - also gerade fuer den, der sie geteilt hat.
	 *
	 * Die Ordnerpfade kommen dazu, weil eine Ordnerfreigabe den ganzen Inhalt
	 * mitfreigibt, ohne dass eine einzige Datei darin eine eigene Freigabe
	 * bekaeme. Nur fuer Ordner wird der Knoten aufgeloest; bei Dateifreigaben
	 * genuegt die Kennung, und der Zugriff auf den Knoten waere je Freigabe
	 * eine weitere Abfrage.
	 *
	 * Der Aufruf laeuft einmal je Suchanfrage und nur, wenn der Chip gesetzt
	 * ist - nicht je Treffer.
	 *
	 * @return array{ids: array<string, true>, folders: array<string, true>}
	 */
	private function ownShareIds(string $uid): array {
		$puffer = null;
		if ($this->cacheFactory !== null && $this->cacheFactory->isAvailable()) {
			$puffer = $this->cacheFactory->create('oco-search-shares');
			$gemerkt = $puffer->get($uid);
			if (\is_array($gemerkt) && isset($gemerkt['ids'], $gemerkt['folders'])) {
				return $gemerkt;
			}
		}

		$ids = [];
		$ordner = [];
		// Die Typkonstanten stehen in OCP\Share, nicht in OCP\Share\IShare -
		// diese Reihe traegt sie dort nicht. Der Kern selbst nimmt denselben
		// Weg, siehe apps/files_sharing/lib/Updater.php.
		//
		// Gast- und Verbundfreigaben gehoeren dazu: auch sie sind Freigaben,
		// die dieser Benutzer weitergegeben hat. Fehlt der Typ hier, faellt
		// eine so geteilte Datei unter "nur Freigaben" heraus. Gibt es den
		// Anbieter nicht (Verbund abgeschaltet), faengt der Block darunter das
		// ab.
		$typen = [
			Share::SHARE_TYPE_USER,
			Share::SHARE_TYPE_GROUP,
			Share::SHARE_TYPE_LINK,
			Share::SHARE_TYPE_GUEST,
			Share::SHARE_TYPE_REMOTE,
			Share::SHARE_TYPE_REMOTE_GROUP,
		];
		foreach ($typen as $typ) {
			try {
				$freigaben = $this->shareManager->getSharesBy($uid, $typ, null, false, -1, 0);
			} catch (\Exception $e) {
				// Ein Anbieter, den es nicht gibt (Verbund abgeschaltet), darf
				// die Suche nicht mitreissen.
				continue;
			}
			foreach ($freigaben as $freigabe) {
				$ids[(string)$freigabe->getNodeId()] = true;
				try {
					if ($freigabe->getNodeType() !== 'folder') {
						continue;
					}
					$pfad = $this->relativePath($freigabe->getNode()->getPath(), $uid);
					if ($pfad !== null && $pfad !== '' && $pfad !== '/') {
						// Als Schluessel, nicht als Wert: der Filter schlaegt
						// die Vorfahren eines Treffers nach, statt ueber alle
						// Ordner zu schleifen.
						$ordner[\rtrim($pfad, '/')] = true;
					}
				} catch (\Exception $e) {
					// Eine Freigabe, deren Knoten nicht mehr existiert, ist kein
					// Grund, die Suche abzubrechen.
					continue;
				}
			}
		}
		$raus = ['ids' => $ids, 'folders' => $ordner];
		if ($puffer !== null) {
			$puffer->set($uid, $raus, self::FREIGABEN_PUFFER);
		}
		return $raus;
	}

	/**
	 * '/alice/files/Projekte' wird zu '/Projekte'.
	 *
	 * Die Treffer tragen den Pfad relativ zum Dateiordner des Benutzers
	 * (OC\Search\Result\File::getRelativePath); die Knoten der Freigaben
	 * tragen den vollen Pfad. Ohne diese Umrechnung verglichen wir zwei
	 * verschiedene Dinge.
	 */
	private function relativePath(string $pfad, string $uid): ?string {
		$praefix = '/' . $uid . '/files';
		if (\strpos($pfad, $praefix) !== 0) {
			return null;
		}
		$rest = \substr($pfad, \strlen($praefix));
		return $rest === '' ? '/' : $rest;
	}
}
