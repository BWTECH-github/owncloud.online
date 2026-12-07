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

namespace OCA\Dashboard;

/**
 * MIME-Typ auf das Dateitypsymbol des Entwurfs abbilden.
 *
 * Der Entwurf verwendet die Symbole aus core/img/filetypes als Bilder mit
 * gedaempfter Deckkraft - nicht die schwarzen Hintergrundgrafiken der
 * Symbolklassen. Die Zuordnung steht deshalb an einer Stelle und wird in
 * js/dashboard.js gespiegelt.
 *
 * ABWEICHUNG vom Handoff: Dort heisst es, es gebe nur folder, text,
 * application-pdf und image, die uebrigen Typen seien nachzuzeichnen. Das gilt
 * fuer den Ordner designs/core/img des Handoffs - das Repository bringt den
 * vollstaendigen Satz bereits mit (x-office-*, package-x-generic, text-code,
 * video, audio). Nachgezeichnete Zweitfassungen waeren Dubletten in einem
 * zweiten Stil; deshalb wird der vorhandene Satz verwendet.
 */
final class IconMap {
	/** MIME-Typ genau -> Datei unter core/img/filetypes */
	private const GENAU = [
		'httpd/unix-directory'   => 'folder',
		'application/pdf'        => 'application-pdf',
		'application/zip'        => 'package-x-generic',
		'application/x-tar'      => 'package-x-generic',
		'application/gzip'       => 'package-x-generic',
		'application/x-7z-compressed' => 'package-x-generic',
		'application/x-rar-compressed' => 'package-x-generic',
		'application/json'       => 'text-code',
		'application/javascript' => 'text-code',
		'application/xml'        => 'text-code',
		'application/msword'     => 'x-office-document',
		'application/vnd.openxmlformats-officedocument.wordprocessingml.document' => 'x-office-document',
		'application/vnd.oasis.opendocument.text' => 'x-office-document',
		'application/vnd.ms-excel' => 'x-office-spreadsheet',
		'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' => 'x-office-spreadsheet',
		'application/vnd.oasis.opendocument.spreadsheet' => 'x-office-spreadsheet',
		'application/vnd.ms-powerpoint' => 'x-office-presentation',
		'application/vnd.openxmlformats-officedocument.presentationml.presentation' => 'x-office-presentation',
		'application/vnd.oasis.opendocument.presentation' => 'x-office-presentation',
	];

	/** Oberer Teil des MIME-Typs -> Datei */
	private const TEIL = [
		'image' => 'image',
		'video' => 'video',
		'audio' => 'audio',
		'text'  => 'text',
	];

	public static function forMime(string $mime): string {
		if (isset(self::GENAU[$mime])) {
			return self::GENAU[$mime];
		}
		$teil = \strtok($mime, '/');
		if ($teil !== false && isset(self::TEIL[$teil])) {
			return self::TEIL[$teil];
		}
		return 'text';
	}

	public static function pathForMime(string $mime): string {
		return 'filetypes/' . self::forMime($mime) . '.svg';
	}

	/**
	 * Die Farbfamilie der Kachel ohne Vorschau: document, image, video, other.
	 *
	 * Genau die Einteilung des Speicherbalkens (OC\Settings\StorageBreakdown),
	 * damit eine Datei auf der Startseite die Farbe trägt, unter der sie dort
	 * gezählt wird - Audio und unbekannte Typen sind dort "other".
	 */
	public static function categoryForMime(string $mime): string {
		return \OC\Settings\StorageBreakdown::kategorie($mime);
	}

	/**
	 * Office-Symbole sind mehrfarbig und mehrschichtig; als Alpha-Maske blieben
	 * von W, X und P drei gleiche Silhouetten. Sie bleiben ein <img>.
	 */
	public static function isOfficeGlyph(string $mime): bool {
		return \strpos(self::forMime($mime), 'x-office-') === 0;
	}
}
