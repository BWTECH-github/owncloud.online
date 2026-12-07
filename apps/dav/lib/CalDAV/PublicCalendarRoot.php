<?php
/**
 * @author Thomas Citharel <tcit@tcit.fr>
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
namespace OCA\DAV\CalDAV;

use Sabre\DAV\Collection;
use Sabre\DAV\Exception\MethodNotAllowed;

class PublicCalendarRoot extends Collection {
	/** @var CalDavBackend */
	protected $caldavBackend;

	/** @var \OCP\IL10N */
	protected $l10n;

	/**
	 * If this value is set to true, it effectively disables listing of users
	 * it still allows user to find other users if they have an exact url.
	 *
	 * @var bool
	 */
	public $disableListing = false;

	/** @var Publishing\PublicLinkPolicy|null */
	private $policy;

	public function __construct(CalDavBackend $caldavBackend, ?Publishing\PublicLinkPolicy $policy = null) {
		$this->caldavBackend = $caldavBackend;
		$this->l10n = \OC::$server->getL10N('dav');
		$this->policy = $policy;
	}

	/**
	 * Gilt die Richtlinie für öffentliche Links für den Besitzer noch? Hat
	 * der Admin Links abgeschaltet oder den Besitzer vom Teilen
	 * ausgeschlossen, ist der Kalender nicht mehr öffentlich.
	 *
	 * @param array $calendar
	 * @return bool
	 */
	private function isStillPublic(array $calendar) {
		if ($this->policy === null) {
			return true;
		}
		list(, $ownerUid) = \Sabre\Uri\split((string)($calendar['principaluri'] ?? ''));
		return $ownerUid !== '' && $this->policy->linksAllowedFor($ownerUid);
	}

	/**
	 * @inheritdoc
	 */
	public function getName() {
		return 'public-calendars';
	}

	/**
	 * @inheritdoc
	 */
	public function getChild($name) {
		$calendar = $this->caldavBackend->getPublicCalendar($name);
		if (!$this->isStillPublic($calendar)) {
			throw new \Sabre\DAV\Exception\NotFound('Node with name \'' . $name . '\' could not be found');
		}
		return new Calendar($this->caldavBackend, $calendar, $this->l10n);
	}

	/**
	 * @inheritdoc
	 */
	public function getChildren() {
		if ($this->disableListing) {
			throw new MethodNotAllowed('Listing members of this collection is disabled');
		}

		$calendars = $this->caldavBackend->getPublicCalendars();
		$children = [];
		foreach ($calendars as $calendar) {
			if (!$this->isStillPublic($calendar)) {
				continue;
			}
			// TODO: maybe implement a new class PublicCalendar ???
			$children[] = new Calendar($this->caldavBackend, $calendar, $this->l10n);
		}

		return $children;
	}
}
