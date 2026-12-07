<?php
/**
 * @author Robin Appelman <icewind@owncloud.com>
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
 */

namespace OC\Command;

use OC\BackgroundJob\QueuedJob;

class CallableJob extends QueuedJob {
	protected function run($serializedCallable) {
		// allowed_classes => false, wie in CommandJob: aus unvertrauten Daten
		// entsteht damit kein Objekt, also laeuft weder __wakeup() noch
		// __destruct() einer beliebigen geladenen Klasse (Gadget-Kette). Der
		// Wert kommt zwar aus der Auftragsliste, die der Server selbst
		// beschreibt - aber die Haerte soll ueberall dieselbe sein, nicht nur
		// an der einen Stelle, die schon geprueft wurde.
		//
		// Fuer die Aufrufe, die dieser Auftrag tatsaechlich transportiert
		// (AsyncBus::push mit einer Zeichenkette oder einem Array aus
		// Zeichenketten), aendert das nichts. Ein Aufruf, der ein Objekt
		// mitbringt, wird jetzt zu __PHP_Incomplete_Class, ist damit nicht
		// mehr aufrufbar und faellt unten in die InvalidArgumentException -
		// sichtbar statt still.
		$callable = \unserialize($serializedCallable, ['allowed_classes' => false]);

		// Vor is_callable() pruefen, nicht danach: is_callable() WIRFT einen
		// \Error, wenn ihm ein Array aus unvollstaendigem Objekt und
		// Methodenname vorgelegt wird ("tried to call a method on an
		// incomplete object"). Aus einer sauberen Ablehnung wuerde sonst ein
		// unbehandelter Fehler im Hintergrundauftrag.
		if (self::containsIncompleteClass($callable)) {
			throw new \InvalidArgumentException(
				'Invalid serialized callable: refusing to restore objects from the job list'
			);
		}

		if (\is_callable($callable)) {
			$callable();
		} else {
			throw new \InvalidArgumentException('Invalid serialized callable');
		}
	}

	/**
	 * Steckt in dem mit allowed_classes => false gelesenen Wert irgendwo ein
	 * Objekt, das nicht wiederhergestellt wurde?
	 *
	 * ClosureJob prüft damit $this und die use-Variablen einer
	 * wiederhergestellten Closure.
	 *
	 * @param mixed $wert
	 * @param int $tiefe Rekursionsbremse
	 * @return bool
	 */
	public static function containsIncompleteClass($wert, $tiefe = 0) {
		if ($tiefe > 32) {
			return true;
		}
		if ($wert instanceof \__PHP_Incomplete_Class) {
			return true;
		}
		if (\is_array($wert)) {
			foreach ($wert as $feld) {
				if (self::containsIncompleteClass($feld, $tiefe + 1)) {
					return true;
				}
			}
		}
		return false;
	}
}
