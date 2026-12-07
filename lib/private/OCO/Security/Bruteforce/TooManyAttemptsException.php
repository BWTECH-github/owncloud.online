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

namespace OCO\Security\Bruteforce;

/**
 * Die Bremse weist ab, statt zu warten.
 *
 * Warum eine Ausnahme und kein Schlafen: sleepDelay() haelt fuer die Dauer der
 * Abkuehlung einen FPM-Arbeiter fest. Der Pool hat eine feste Zahl Arbeiter
 * (pm.max_children); ein Angreifer, der genug gedrosselte Anfragen gleichzeitig
 * stellt, legt damit die ganze Instanz lahm - die Schutzmassnahme waere selbst
 * der Angriff (Selbst-DoS). Wer abgewiesen wird, soll die Antwort sofort
 * bekommen: 429 mit Retry-After.
 *
 * Sie erbt von \Exception (nicht \Error), weil die Middleware des AppFramework
 * afterException(\Exception) erwartet.
 */
class TooManyAttemptsException extends \Exception {
	/** @var int Sekunden bis zum naechsten erlaubten Versuch */
	private $retryAfter;

	/** @var string Aktion, die gedrosselt hat (login, share_password, ...) */
	private $action;

	/**
	 * @param string $action
	 * @param int $retryAfter
	 */
	public function __construct($action, $retryAfter) {
		$this->action = (string)$action;
		// Mindestens eine Sekunde: Retry-After: 0 hiesse "sofort wieder", und
		// genau das stimmt hier nicht.
		$this->retryAfter = \max(1, (int)$retryAfter);
		parent::__construct(
			'Too many failed attempts. Please try again in ' . $this->retryAfter . ' seconds.',
			429
		);
	}

	/**
	 * @return int
	 */
	public function getRetryAfter() {
		return $this->retryAfter;
	}

	/**
	 * @return string
	 */
	public function getAction() {
		return $this->action;
	}
}
