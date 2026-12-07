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
 *
 */

namespace OCA\DAV\CalDAV\Publishing;

use OCP\Share\IManager;

/**
 * Richtlinie für öffentliche Kalenderlinks, dieselbe wie in der App
 * calendar (lib/Service/PublicLinkPolicy.php). Sie gilt hier in DAV selbst:
 * Wer direkt über CalDAV veröffentlicht oder den öffentlichen Link aufruft,
 * kommt sonst an „Öffentliche Links aus“, der Kennwortpflicht für Links und
 * dem Ausschluss vom Teilen vorbei.
 */
class PublicLinkPolicy {
	/** @var IManager */
	private $shareManager;

	public function __construct(IManager $shareManager) {
		$this->shareManager = $shareManager;
	}

	/**
	 * Dürfen Kalender dieses Nutzers öffentlich erreichbar sein?
	 */
	public function linksAllowedFor(string $userId): bool {
		if (!$this->shareManager->shareApiEnabled() || !$this->shareManager->shareApiAllowLinks()) {
			return false;
		}
		try {
			return !$this->shareManager->sharingDisabledForUser($userId);
		} catch (\Throwable $e) {
			// z. B. Konto inzwischen gelöscht: lieber nichts öffentlich zeigen
			return false;
		}
	}

	/**
	 * Darf der Nutzer einen Kalender veröffentlichen? Ein Kalenderlink ist
	 * nur lesend und hat kein Kennwort: Mit Kennwortpflicht für Nur-Lesen-Links
	 * geht es nicht.
	 */
	public function mayPublish(string $userId): bool {
		return $this->linksAllowedFor($userId)
			&& !$this->shareManager->shareApiLinkEnforcePasswordReadOnly();
	}
}
