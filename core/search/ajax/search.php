<?php
/**
 * @author Bart Visscher <bartv@thisnet.nl>
 * @author Jörn Friedrich Dreyer <jfd@butonic.de>
 * @author Lukas Reschke <lukas@statuscode.ch>
 * @author Morris Jobke <hey@morrisjobke.de>
 * @author Robin Appelman <icewind@owncloud.com>
 * @author Thomas Müller <thomas.mueller@tmit.eu>
 *
 * @copyright Copyright (c) 2018, ownCloud GmbH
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
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH for owncloud.online.
 * Changes:
 *   - Filterchips und Trefferzahl der Suche (Screen 4)
 */

// Check if we are a user
\OCP\JSON::checkLoggedIn();
\OCP\JSON::callCheck();
\OC::$server->getSession()->close();

if (isset($_GET['query'])) {
	$query = $_GET['query'];
} else {
	$query = '';
}
if (isset($_GET['inApps'])) {
	$inApps = $_GET['inApps'];
	if (\is_string($inApps)) {
		$inApps = [$inApps];
	}
} else {
	$inApps = [];
}
if (isset($_GET['page'])) {
	// Seitenzahlen beginnen bei 1 (so ist searchPaged dokumentiert). Ohne diese
	// Klemme ergibt '?page=0' oder eine negative Zahl den Offset ($page-1)*$size
	// und damit ein array_slice mit NEGATIVEM Offset - die Antwort brachte dann
	// Treffer vom Listenende statt der ersten bzw. einer leeren Seite. Das gilt
	// im meta-Zweig hier unten genauso wie in OC\Search\Search::searchPaged.
	$page = \max(1, (int)$_GET['page']);
} else {
	$page = 1;
}
if (isset($_GET['size'])) {
	$size = (int)$_GET['size'];
} else {
	$size = 30;
}

// Die erweiterte Antwortform wird nur auf Anforderung geliefert. Ohne 'meta'
// bleibt es beim flachen Feld von Ergebnissen - jede App, die diesen Endpunkt
// heute liest, sieht keine Aenderung.
$mitMeta = !empty($_GET['meta']);

if (!$query) {
	echo 'false';
	return;
}

if (!$mitMeta) {
	$result = \OC::$server->getSearch()->searchPaged($query, $inApps, $page, $size);
	OC_JSON::encodedPrint($result);
	return;
}

$kriterien = [
	'kind' => isset($_GET['kind']) ? (string)$_GET['kind'] : '',
	'days' => isset($_GET['days']) ? (int)$_GET['days'] : 0,
	'person' => isset($_GET['person']) ? (string)$_GET['person'] : '',
	'sharedOnly' => !empty($_GET['sharedOnly']),
];

$benutzer = \OC::$server->getUserSession()->getUser();
$uid = $benutzer === null ? '' : $benutzer->getUID();

$start = \microtime(true);

// Groesse 0 heisst "alles": gefiltert wird vor dem Schneiden, sonst durchsuchte
// der Filter nur die erste Seite. Zusaetzliche Abfragen entstehen dadurch
// nicht - die Anbieter holen ohnehin alle Treffer und schneiden erst danach.
$roh = \OC::$server->getSearch()->searchPaged($query, $inApps, 1, 0);

$filter = new \OC\Search\ResultFilter(
	\OC::$server->getUserManager(),
	\OC::$server->getShareManager(),
	// Der Puffer haelt die Freigabeliste ueber das Blaettern hinweg. Ohne
	// eingerichteten Zwischenspeicher faellt er weg, ohne dass sich am
	// Ergebnis etwas aendert.
	\OC::$server->getMemCacheFactory()
);

// Gefiltert wird ueber alle Rohtreffer, nicht ueber einen Ausschnitt davon.
//
// Eine erste Fassung kappte hier auf tausend Treffer, bevor der Filter lief -
// und beging damit genau den Fehler, gegen den dieser Weg gebaut ist: welche
// tausend uebrig bleiben, entscheidet die Reihenfolge des Dateicaches, nicht
// die Anfrage. "Bilder" haette in einem grossen Konto null gemeldet, obwohl
// Bilder da sind. Der Deckel sparte auch wenig: die Ergebnisobjekte sind zu
// diesem Zeitpunkt schon alle gebaut, das Filtern ist eine Schleife darueber.
//
// Zwei Stufen: erst alles ausser der Person, damit die Personenchips ihre
// Auswahl behalten. Wuerde man sie auf der schon nach Person gefilterten Menge
// zaehlen, bliebe nach dem ersten Klick nur noch eine Person stehen.
$ohnePerson = $filter->apply(
	$roh,
	[
		'kind' => $kriterien['kind'],
		'days' => $kriterien['days'],
		'sharedOnly' => $kriterien['sharedOnly'],
	],
	$uid
);
// Die Chipleiste traegt nicht beliebig viele Personen. Gekappt wird nach
// Haeufigkeit, und die Gesamtzahl geht mit - der Rest verschwindet also nicht
// still, die Oberflaeche sagt, wie viele es waren.
//
// Dieselbe Grenze geht an people(): dort spart sie die Benutzer-Lookups fuer
// die Namen, die hier gleich wieder weggeschnitten werden. Beide Stellen
// muessen denselben Wert benutzen, sonst stuende in einem Chip die Kennung
// statt des Anzeigenamens.
$chipGrenze = 12;
$personen = $filter->people($ohnePerson, $uid, $chipGrenze);
$personenGesamt = \count($personen);
$personen = \array_slice($personen, 0, $chipGrenze);

if ($kriterien['person'] !== '') {
	$gefiltert = $filter->apply($ohnePerson, ['person' => $kriterien['person']], $uid);
} else {
	$gefiltert = $ohnePerson;
}

// Die Seitengroesse wird hier begrenzt, und zwar nur in diesem Zweig.
//
// 'size' kommt ungeprueft aus der Anfrage; im alten Zweig heisst 0 seit jeher
// "alle Treffer", und Apps verlassen sich darauf. Diese Antwortform ist aber
// neu, und mit ihr waere '?meta=1&size=0' eine Aufforderung, die komplette
// gefilterte Menge in einer einzigen Antwort zu verschicken - gemessen 13 MiB
// bei vierzigtausend Treffern. Der Deckel des ersten Entwurfs hat das
// zufaellig verhindert; er ist zu Recht weggefallen, weil er das ERGEBNIS
// beschnitt. Diese Grenze beschneidet nur die SEITE: 'total' bleibt die
// vollstaendige Zahl, und wer mehr sehen will, blaettert.
$seitenGroesse = ($size > 0 && $size <= 200) ? $size : 30;

$gesamt = \count($gefiltert);
$seite = \array_slice($gefiltert, ($page - 1) * $seitenGroesse, $seitenGroesse);

OC_JSON::encodedPrint([
	'results' => $seite,
	'total' => $gesamt,
	'duration' => \round((\microtime(true) - $start) * 1000),
	'people' => $personen,
	'peopleTotal' => $personenGesamt,
	'scanned' => \count($roh),
]);
