<?php
/**
 * @author Thomas Citharel <tcit@tcit.fr>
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
 * Modified by BW-Tech GmbH on 2026-03-16.
 * Changes:
 *   - PHP 8.4 compatibility and owncloud.online design integration
 */
namespace OCA\DAV;

use OCA\DAV\CalDAV\BirthdayService;
use OCA\DAV\CalDAV\CalDavBackend;
use OCA\DAV\CardDAV\CardDavBackend;
use OCA\DAV\CardDAV\SyncService;
use OCA\DAV\DAV\AccountPropertiesCleaner;
use OCA\DAV\JobStatus\Entity\JobStatusMapper;
use OCP\IL10N;
use OCP\IUser;
use OCP\IUserManager;
use OCP\Util;

class HookManager {
	/** @var IUserManager */
	private $userManager;

	/** @var SyncService */
	private $syncService;

	/** @var IUser[] */
	private $usersToDelete;

	/** @var CalDavBackend */
	private $calDav;

	/** @var CardDavBackend */
	private $cardDav;

	/** @var IL10N */
	private $l10n;

	/** @var array */
	private $calendarsToDelete;

	/** @var array */
	private $addressBooksToDelete;

	/** @var array */
	private $subscriptionsToDelete = [];

	/** @var JobStatusMapper */
	private $jobStatusMapper;

	/** @var AccountPropertiesCleaner */
	private $propertiesCleaner;

	/** @var string[] Namen der Freigaben des Kontos beim Empfänger, <uri>_shared_by_<Konto> */
	private $sharedCollectionNames = [];

	public function __construct(
		IUserManager $userManager,
		SyncService $syncService,
		CalDavBackend $calDav,
		CardDavBackend $cardDav,
		IL10N $l10n,
		JobStatusMapper $jobStatusMapper,
		AccountPropertiesCleaner $propertiesCleaner
	) {
		$this->userManager = $userManager;
		$this->syncService = $syncService;
		$this->calDav = $calDav;
		$this->cardDav = $cardDav;
		$this->l10n = $l10n;
		$this->jobStatusMapper = $jobStatusMapper;
		$this->propertiesCleaner = $propertiesCleaner;
	}

	public function setup() {
		Util::connectHook(
			'OC_User',
			'post_createUser',
			$this,
			'postCreateUser'
		);
		Util::connectHook(
			'OC_User',
			'pre_deleteUser',
			$this,
			'preDeleteUser'
		);
		Util::connectHook(
			'OC_User',
			'post_deleteUser',
			$this,
			'postDeleteUser'
		);
		Util::connectHook(
			'OC_User',
			'changeUser',
			$this,
			'changeUser'
		);
	}

	public function postCreateUser($params) {
		$user = $this->userManager->get($params['uid']);
		$this->syncService->updateUser($user);
	}

	public function preDeleteUser($params) {
		$uid = $params['uid'];
		$this->usersToDelete[$uid] = $this->userManager->get($uid);
		$this->calendarsToDelete = $this->calDav->getUsersOwnCalendars('principals/users/' . $uid);
		$this->addressBooksToDelete = $this->cardDav->getUsersOwnAddressBooks('principals/users/' . $uid);
		// Abonnements gehören wie die eigenen Kalender zum Konto. Blieben sie
		// stehen, erbte ein später angelegtes Konto gleicher Kennung sie samt
		// Quelladresse, die oft ein privates Feed-Token enthält.
		$this->subscriptionsToDelete = $this->calDav->getSubscriptionsForUser('principals/users/' . $uid);

		// Nur geteilte Sammlungen haben beim Empfänger einen Pfad <uri>_shared_by_<Konto>.
		// Die Freigaben verschwinden mit den Sammlungen, also gleich hier merken.
		$this->sharedCollectionNames = [];
		foreach ($this->calendarsToDelete as $calendar) {
			if (!empty($this->calDav->getShares($calendar['id']))) {
				$this->sharedCollectionNames[] = $calendar['uri'] . '_shared_by_' . $uid;
			}
		}
		foreach ($this->addressBooksToDelete as $addressBook) {
			if (!empty($this->cardDav->getShares($addressBook['id']))) {
				$this->sharedCollectionNames[] = $addressBook['uri'] . '_shared_by_' . $uid;
			}
		}
	}

	public function postDeleteUser($params) {
		$uid = $params['uid'];
		if (isset($this->usersToDelete[$uid])) {
			$this->syncService->deleteUser($this->usersToDelete[$uid]);
		} else {
			// the user wasn't found in the userManager. Assume it was deleted before
			// and try to delete from the syncService if it's the only one.
			$this->syncService->deleteUserByUidIfUnique($uid);  // not interested in the result
		}

		foreach ($this->calendarsToDelete as $calendar) {
			$this->calDav->deleteCalendar($calendar['id']);
		}
		$this->calDav->deleteAllSharesForUser('principals/users/' . $uid);

		foreach ($this->subscriptionsToDelete as $subscription) {
			$this->calDav->deleteSubscription($subscription['id']);
		}

		foreach ($this->addressBooksToDelete as $addressBook) {
			$this->cardDav->deleteAddressBook($addressBook['id']);
		}

		$this->jobStatusMapper->deleteByUserId($uid);

		// Die Sammlungen sind direkt im Backend gelöscht, ihre Eigenschaften gehen hier mit.
		$this->propertiesCleaner->deleteForAccount($uid, $this->sharedCollectionNames);
		$this->sharedCollectionNames = [];
	}

	public function changeUser($params) {
		$user = $params['user'];
		$this->syncService->updateUser($user);
	}

	public function firstLogin(?IUser $user = null) {
		if ($user !== null) {
			$principal = 'principals/users/' . $user->getUID();
			$calendars = $this->calDav->getCalendarsForUser($principal);
			if (empty($calendars) || (\count($calendars) === 1 && $calendars[0]['uri'] === BirthdayService::BIRTHDAY_CALENDAR_URI)) {
				try {
					$this->calDav->createCalendar($principal, 'personal', [
						'{DAV:}displayname' => $this->l10n->t('Personal'),
						'{http://apple.com/ns/ical/}calendar-color' => '#041e42']);
				} catch (\Exception $ex) {
					\OC::$server->getLogger()->logException($ex);
				}
			}
			$books = $this->cardDav->getAddressBooksForUser($principal);
			if (empty($books)) {
				try {
					$this->cardDav->createAddressBook($principal, 'contacts', [
						'{DAV:}displayname' => $this->l10n->t('Contacts')]);
				} catch (\Exception $ex) {
					\OC::$server->getLogger()->logException($ex);
				}
			}
		}
	}
}
