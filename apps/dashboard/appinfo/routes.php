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

return [
	'routes' => [
		// Die Seite selbst.
		['name' => 'page#index', 'url' => '/', 'verb' => 'GET'],
		// Der Aktivitaetsstrom wird nachgeladen, damit die Seite nicht auf ihn
		// wartet. Er ist der einzige Teil, dessen Quelle fehlen darf.
		['name' => 'api#activity', 'url' => '/api/activity', 'verb' => 'GET'],
		// Die Dateiansicht meldet, dass eine Datei geöffnet wurde: Betrachter laden
		// Bilder über die Vorschau, die der Lese-Haken bewusst nicht zählt.
		['name' => 'api#used', 'url' => '/api/used', 'verb' => 'POST'],
		// Auswahl „Zuletzt verwendet“ / „Zuletzt geändert“, je Konto gemerkt.
		['name' => 'api#recentMode', 'url' => '/api/recent-mode', 'verb' => 'POST'],
	],
];
