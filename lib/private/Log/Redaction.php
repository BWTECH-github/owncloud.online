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

namespace OC\Log;

/**
 * Maskiert Geheimnisse, bevor eine Adresse in ein Protokoll geschrieben wird.
 *
 * Warum es das gibt: Owncloud.php und Syslog.php haben die Anfrageadresse
 * bisher ungefiltert uebernommen - samt Abfragezeichenkette. Die OCS-Schnitt-
 * stelle nimmt Kennwoerter aber als Abfrageparameter entgegen (zum Beispiel
 * /ocs/v2.php/cloud/users?userid=...&password=...), also landete das Kennwort
 * im Klartext im Protokoll. Protokolle werden gesichert, weitergereicht und
 * von Betrieb gelesen: das ist ein Kennwortleck ganz ohne Angreifer.
 *
 * Der Kommentar in Owncloud.php ("remove username/passwords from URLs before
 * writing the to the log file") hat diese Filterung seit jeher behauptet - hier
 * steht sie nun wirklich.
 */
class Redaction {
	/**
	 * Ersatz fuer jeden maskierten Wert. Absichtlich derselbe Text wie in
	 * ErrorHandler::removePassword, damit man Maskiertes im Protokoll an einem
	 * einzigen Muster erkennt.
	 */
	public const PLACEHOLDER = 'xxx';

	/**
	 * Eindeutige Namensteile: taucht einer davon irgendwo im Namen auf, wird
	 * maskiert. So greifen auch "app_password", "users[0][password]",
	 * "oldpassword" oder "access_token".
	 */
	private const SECRET_CONTAINS = [
		'password', 'passwd', 'passphrase', 'secret', 'token',
		'credential', 'signature', 'apikey',
	];

	/**
	 * Kurze, mehrdeutige Namensteile. Sie greifen nur als GANZES Wort, also
	 * wenn der Name genau so heisst oder eines seiner Woerter so heisst
	 * ("api_key", "apiKey", "api-key"). Mit einem blossen Endungsvergleich
	 * wuerde "monkey" wegen "key" und "bypass" wegen "pass" maskiert - das
	 * Protokoll verloere ohne Not an Aussagekraft.
	 */
	private const SECRET_WORDS = [
		'pass', 'pwd', 'key', 'auth',
	];

	/**
	 * Maskiert Geheimnisse in einer Anfrageadresse.
	 *
	 * Der Pfad bleibt unveraendert - er wird fuer die Fehlersuche gebraucht.
	 * Einzige Ausnahme ist das Rücksetz-Token im Pfad (siehe unten).
	 * Von der Abfragezeichenkette bleiben die Parameternamen stehen (auch sie
	 * sind fuer die Fehlersuche wertvoll), ersetzt wird nur der Wert.
	 *
	 * @param string $uri Anfrageadresse, mit oder ohne Abfragezeichenkette
	 * @return string
	 */
	public static function redactUri($uri) {
		if (!\is_string($uri) || $uri === '') {
			return '--';
		}

		// Anmeldedaten in der Autoritaet (//benutzer:kennwort@host) - dieselbe
		// Maskierung wie in ErrorHandler, damit beide Wege gleich filtern.
		$uri = self::redactMessage($uri);

		// Das Rücksetz-Token steht im Pfad von /lostpassword/reset/form/{token}/{userId}
		// und /lostpassword/set/{token}/{userId}. Wer das Protokoll liest, könnte
		// damit sonst das Passwort des Kontos neu setzen, solange das Token gilt.
		$uri = (string)\preg_replace('#(/lostpassword/(?:reset/form|set)/)[^/?&\#]+#i', '$1' . self::PLACEHOLDER, $uri);

		$cut = \strpos($uri, '?');
		if ($cut === false) {
			return $uri;
		}

		$path = \substr($uri, 0, $cut);
		$query = \substr($uri, $cut + 1);

		// Ein Fragment gehoert nicht zur Abfrage und wird unveraendert angehaengt.
		$fragment = '';
		$hash = \strpos($query, '#');
		if ($hash !== false) {
			$fragment = \substr($query, $hash);
			$query = \substr($query, 0, $hash);
		}

		return $path . '?' . self::redactQueryString($query) . $fragment;
	}

	/**
	 * Maskiert Geheimnisse in einer alleinstehenden Abfragezeichenkette.
	 *
	 * @param string $query
	 * @return string
	 */
	public static function redactQueryString($query) {
		if (!\is_string($query) || $query === '') {
			return '';
		}

		// Beide ueblichen Trenner beruecksichtigen. Selbst zerlegen statt
		// parse_str zu benutzen: parse_str verliert Reihenfolge, Doppelnamen
		// und die urspruengliche Schreibweise - und genau die will man im
		// Protokoll wiedersehen.
		$parts = \preg_split('/([&;])/', $query, -1, PREG_SPLIT_DELIM_CAPTURE);
		$out = '';
		foreach ($parts as $part) {
			if ($part === '&' || $part === ';') {
				$out .= $part;
				continue;
			}
			$eq = \strpos($part, '=');
			if ($eq === false) {
				// Namenloser Wert - ohne Namen laesst sich nicht entscheiden,
				// ob er geheim ist, also bleibt er stehen.
				$out .= $part;
				continue;
			}
			$name = \substr($part, 0, $eq);
			if (self::isSecretName($name)) {
				$out .= $name . '=' . self::PLACEHOLDER;
			} else {
				$out .= $part;
			}
		}
		return $out;
	}

	/**
	 * Entfernt Anmeldedaten aus Adressen innerhalb einer freien Meldung.
	 *
	 * @param string $message
	 * @return string
	 */
	public static function redactMessage($message) {
		if (!\is_string($message) || $message === '') {
			return $message;
		}
		return \preg_replace(
			'#//([^/\s:@]*):([^/\s@]*)@#',
			'//' . self::PLACEHOLDER . ':' . self::PLACEHOLDER . '@',
			$message
		);
	}

	/**
	 * @param string $name Parametername, gegebenenfalls prozentkodiert
	 * @return bool
	 */
	private static function isSecretName($name) {
		$decoded = \rawurldecode(\str_replace('+', ' ', $name));

		// Auf Buchstaben und Ziffern eindampfen: damit fallen Schreibweisen wie
		// "api_key", "api-key", "apiKey" und "users[0][password]" auf dieselbe
		// Form zusammen und werden mit einem Vergleich erschlagen.
		$needle = \strtolower(\preg_replace('/[^A-Za-z0-9]+/', '', $decoded));
		if ($needle === '') {
			return false;
		}
		foreach (self::SECRET_CONTAINS as $hint) {
			if (\strpos($needle, $hint) !== false) {
				return true;
			}
		}

		// Fuer die kurzen Namensteile in Woerter zerlegen: an jedem Zeichen,
		// das kein Buchstabe und keine Ziffer ist, UND an jedem Wechsel von
		// klein nach gross (apiKey). Nur ein ganzes Wort zaehlt - sonst faenge
		// "key" auch "monkey" und "pass" auch "bypass".
		$woerter = \preg_split(
			'/[^A-Za-z0-9]+|(?<=[a-z0-9])(?=[A-Z])/',
			$decoded,
			-1,
			PREG_SPLIT_NO_EMPTY
		);
		foreach ($woerter as $wort) {
			if (\in_array(\strtolower($wort), self::SECRET_WORDS, true)) {
				return true;
			}
		}
		return false;
	}
}
