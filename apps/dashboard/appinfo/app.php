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

// Der Navigationseintrag steht in appinfo/info.xml (<navigation>) - er wird
// daraus erzeugt und traegt die Reihenfolge -10, damit "Start" vor "Alle
// Dateien" steht.

/**
 * Lesezugriffe merken, damit "Zuletzt verwendet" den Namen verdient.
 *
 * Die Liste las bisher nur die Aenderungszeit aus dem Dateicache. Wer eine
 * Datei herunterlaedt oder oeffnet, aendert sie aber nicht - sie stand
 * anschliessend NICHT oben auf der Startseite, obwohl man gerade mit ihr
 * gearbeitet hatte.
 *
 * Der Haken haengt am Lesesignal des Dateisystems (View::fopen, readfile,
 * file_get_contents). Gezaehlt werden nur die Wege, auf denen eine Person
 * eine Datei ausdruecklich oeffnet oder herunterlaedt (UsageHook::
 * AUSDRUECKLICH): WebDAV, Texteditor, Download der Galerie. Vorschauen,
 * Galerie-Miniaturen und ZIP-Downloads zaehlen nicht.
 */
\OCP\Util::connectHook(
	'OC_Filesystem',
	'read',
	\OCA\Dashboard\Hooks\UsageHook::class,
	'gelesen'
);
