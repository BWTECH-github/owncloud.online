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

class ClosureJob extends QueuedJob {
	protected function run($serializedCallable) {
		// Nur die drei Klassen, aus denen AsyncBus::serializeCommand eine
		// serialisierte Closure tatsaechlich zusammensetzt - nachgemessen an
		// einer echten Nutzlast: SerializableClosure als Huelle, darin je nach
		// Schluesselgebrauch Signed oder Native. Alles andere wird gar nicht
		// erst zu einem Objekt, damit aus einem manipulierten Eintrag der
		// Auftragsliste keine Gadget-Kette entstehen kann.
		$serializedClosure = \unserialize($serializedCallable, [
			'allowed_classes' => [
				\Laravel\SerializableClosure\SerializableClosure::class,
				\Laravel\SerializableClosure\Serializers\Signed::class,
				\Laravel\SerializableClosure\Serializers\Native::class,
			],
		]);
		// Zuerst auf alles pruefen, was kein wiederhergestelltes Objekt ist:
		// method_exists() wirft einen TypeError, wenn ihm ein Array vorgelegt
		// wird, und einen \Error bei einem __PHP_Incomplete_Class. Aus einer
		// sauberen Ablehnung wuerde sonst ein unbehandelter Fehler im
		// Hintergrundauftrag - nachgemessen mit der Nutzlast
		// serialize([new ArrayObject(['x']), 'count']).
		if (!\is_object($serializedClosure) || $serializedClosure instanceof \__PHP_Incomplete_Class) {
			throw new \InvalidArgumentException(
				'Invalid serialized callable: not a serialized closure'
			);
		}

		if (\method_exists($serializedClosure, 'getClosure')) {
			$callable = $serializedClosure->getClosure();
			// Braucht die Closure ein Objekt - als $this oder über use (...) -,
			// steht dort wegen allowed_classes ein __PHP_Incomplete_Class.
			// Lief sie trotzdem, warf erst der Zugriff darauf einen \Error, und
			// den fängt Job::execute() nicht. Deshalb vorher ablehnen, genauso
			// sichtbar wie CallableJob einen Aufruf mit Objekt ablehnt.
			if ($callable instanceof \Closure) {
				$spiegel = new \ReflectionFunction($callable);
				$mitgebracht = [$spiegel->getClosureThis(), $spiegel->getClosureUsedVariables()];
				if (CallableJob::containsIncompleteClass($mitgebracht)) {
					throw new \InvalidArgumentException(
						'Invalid serialized callable: refusing to restore objects from the job list'
					);
				}
			}
			if (\is_callable($callable)) {
				$callable();
				return;
			}
		}
		throw new \InvalidArgumentException('Invalid serialized callable');
	}
}
