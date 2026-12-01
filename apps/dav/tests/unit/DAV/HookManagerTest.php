<?php
/**
 * @author Joas Schilling <coding@schilljs.com>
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
 */

namespace OCA\DAV\Tests\unit\DAV;

use OC\L10N\L10N;
use OCA\DAV\CalDAV\BirthdayService;
use OCA\DAV\CalDAV\CalDavBackend;
use OCA\DAV\CardDAV\CardDavBackend;
use OCA\DAV\CardDAV\SyncService;
use OCA\DAV\DAV\AccountPropertiesCleaner;
use OCA\DAV\HookManager;
use OCA\DAV\JobStatus\Entity\JobStatusMapper;
use OCP\IUser;
use OCP\IUserManager;
use Test\TestCase;

class HookManagerTest extends TestCase {
	/** @var L10N */
	private $l10n;
	/** @var JobStatusMapper | \PHPUnit\Framework\MockObject\MockObject */
	private $jobStatusMapper;
	/** @var AccountPropertiesCleaner | \PHPUnit\Framework\MockObject\MockObject */
	private $propertiesCleaner;

	public function setUp(): void {
		parent::setUp();

		$this->jobStatusMapper = $this->createMock(JobStatusMapper::class);
		$this->propertiesCleaner = $this->createMock(AccountPropertiesCleaner::class);
		$this->l10n = $this->getMockBuilder('OC\L10N\L10N')
			->disableOriginalConstructor()->getMock();
		$this->l10n
			->expects($this->any())
			->method('t')
			->will($this->returnCallback(function ($text, $parameters = []) {
				return \vsprintf($text, $parameters);
			}));
	}

	public function test() {
		$user = $this->getMockBuilder(IUser::class)
			->disableOriginalConstructor()
			->getMock();
		$user->expects($this->once())->method('getUID')->willReturn('newUser');

		/** @var IUserManager | \PHPUnit\Framework\MockObject\MockObject $userManager */
		$userManager = $this->getMockBuilder(IUserManager::class)
			->disableOriginalConstructor()
			->getMock();

		/** @var SyncService | \PHPUnit\Framework\MockObject\MockObject $syncService */
		$syncService = $this->getMockBuilder(SyncService::class)
			->disableOriginalConstructor()
			->getMock();

		/** @var CalDavBackend | \PHPUnit\Framework\MockObject\MockObject $cal */
		$cal = $this->getMockBuilder(CalDavBackend::class)
			->disableOriginalConstructor()
			->getMock();
		$cal->expects($this->once())->method('getCalendarsForUser')->willReturn([]);
		$cal->expects($this->once())->method('createCalendar')->with(
			'principals/users/newUser',
			'personal',
			[
				'{DAV:}displayname' => $this->l10n->t('Personal'),
				'{http://apple.com/ns/ical/}calendar-color' => '#041e42'
			]
		);

		/** @var CardDavBackend | \PHPUnit\Framework\MockObject\MockObject $card */
		$card = $this->getMockBuilder(CardDavBackend::class)
			->disableOriginalConstructor()
			->getMock();
		$card->expects($this->once())->method('getAddressBooksForUser')->willReturn([]);
		$card->expects($this->once())->method('createAddressBook')->with(
			'principals/users/newUser',
			'contacts',
			['{DAV:}displayname' => $this->l10n->t('Contacts')]
		);

		$hm = new HookManager($userManager, $syncService, $cal, $card, $this->l10n, $this->jobStatusMapper, $this->propertiesCleaner);
		$hm->firstLogin($user);
	}

	public function testWithExisting() {
		$user = $this->getMockBuilder(IUser::class)
			->disableOriginalConstructor()
			->getMock();
		$user->expects($this->once())->method('getUID')->willReturn('newUser');

		/** @var IUserManager | \PHPUnit\Framework\MockObject\MockObject $userManager */
		$userManager = $this->getMockBuilder(IUserManager::class)
			->disableOriginalConstructor()
			->getMock();

		/** @var SyncService | \PHPUnit\Framework\MockObject\MockObject $syncService */
		$syncService = $this->getMockBuilder(SyncService::class)
			->disableOriginalConstructor()
			->getMock();

		/** @var CalDavBackend | \PHPUnit\Framework\MockObject\MockObject $cal */
		$cal = $this->getMockBuilder(CalDavBackend::class)
			->disableOriginalConstructor()
			->getMock();
		$cal->expects($this->once())->method('getCalendarsForUser')->willReturn([
			['uri' => 'my-events']
		]);
		$cal->expects($this->never())->method('createCalendar');

		/** @var CardDavBackend | \PHPUnit\Framework\MockObject\MockObject $card */
		$card = $this->getMockBuilder(CardDavBackend::class)
			->disableOriginalConstructor()
			->getMock();
		$card->expects($this->once())->method('getAddressBooksForUser')->willReturn([
			['uri' => 'my-contacts']
		]);
		$card->expects($this->never())->method('createAddressBook');

		$hm = new HookManager($userManager, $syncService, $cal, $card, $this->l10n, $this->jobStatusMapper, $this->propertiesCleaner);
		$hm->firstLogin($user);
	}

	public function testWithBirthdayCalendar() {
		$user = $this->getMockBuilder(IUser::class)
			->disableOriginalConstructor()
			->getMock();
		$user->expects($this->once())->method('getUID')->willReturn('newUser');

		/** @var IUserManager | \PHPUnit\Framework\MockObject\MockObject $userManager */
		$userManager = $this->getMockBuilder(IUserManager::class)
			->disableOriginalConstructor()
			->getMock();

		/** @var SyncService | \PHPUnit\Framework\MockObject\MockObject $syncService */
		$syncService = $this->getMockBuilder(SyncService::class)
			->disableOriginalConstructor()
			->getMock();

		/** @var CalDavBackend | \PHPUnit\Framework\MockObject\MockObject $cal */
		$cal = $this->getMockBuilder(CalDavBackend::class)
			->disableOriginalConstructor()
			->getMock();
		$cal->expects($this->once())->method('getCalendarsForUser')->willReturn([
			['uri' => BirthdayService::BIRTHDAY_CALENDAR_URI]
		]);
		$cal->expects($this->once())->method('createCalendar')->with(
			'principals/users/newUser',
			'personal',
			[
				'{DAV:}displayname' => $this->l10n->t('Personal'),
				'{http://apple.com/ns/ical/}calendar-color' => '#041e42',
			]
		);

		/** @var CardDavBackend | \PHPUnit\Framework\MockObject\MockObject $card */
		$card = $this->getMockBuilder(CardDavBackend::class)
			->disableOriginalConstructor()
			->getMock();
		$card->expects($this->once())->method('getAddressBooksForUser')->willReturn([]);
		$card->expects($this->once())->method('createAddressBook')->with(
			'principals/users/newUser',
			'contacts',
			['{DAV:}displayname' => $this->l10n->t('Contacts')]
		);

		$hm = new HookManager($userManager, $syncService, $cal, $card, $this->l10n, $this->jobStatusMapper, $this->propertiesCleaner);
		$hm->firstLogin($user);
	}

	public function testDeleteCalendar() {
		$user = $this->getMockBuilder(IUser::class)
			->disableOriginalConstructor()
			->getMock();

		/** @var IUserManager | \PHPUnit\Framework\MockObject\MockObject $userManager */
		$userManager = $this->getMockBuilder(IUserManager::class)
			->disableOriginalConstructor()
			->getMock();
		$userManager->expects($this->once())->method('get')->willReturn($user);

		/** @var SyncService | \PHPUnit\Framework\MockObject\MockObject $syncService */
		$syncService = $this->getMockBuilder(SyncService::class)
			->disableOriginalConstructor()
			->getMock();
		$syncService->expects($this->once())
			->method('deleteUser');

		/** @var CalDavBackend | \PHPUnit\Framework\MockObject\MockObject $cal */
		$cal = $this->getMockBuilder(CalDavBackend::class)
			->disableOriginalConstructor()
			->getMock();
		$cal->expects($this->once())->method('getUsersOwnCalendars')->willReturn([
			['id' => 'personal']
		]);
		$cal->expects($this->once())->method('deleteCalendar');
		$cal->expects($this->once())->method('deleteAllSharesForUser');
		$cal->method('getSubscriptionsForUser')->willReturn([]);

		/** @var CardDavBackend | \PHPUnit\Framework\MockObject\MockObject $card */
		$card = $this->getMockBuilder(CardDavBackend::class)
			->disableOriginalConstructor()
			->getMock();
		$card->expects($this->once())->method('getUsersOwnAddressBooks')->willReturn([
			['id' => 'personal']
		]);
		$card->expects($this->once())->method('deleteAddressBook')->with('personal');
		// Der Auftragsstatus asynchroner MOVE-Anfragen geht mit dem Konto.
		$this->jobStatusMapper->expects($this->once())->method('deleteByUserId')->with('newUser');

		$hm = new HookManager($userManager, $syncService, $cal, $card, $this->l10n, $this->jobStatusMapper, $this->propertiesCleaner);
		$hm->preDeleteUser(['uid' => 'newUser']);
		$hm->postDeleteUser(['uid' => 'newUser']);
	}

	/**
	 * Calendar subscriptions have to go with the account. They used to stay
	 * behind in oc_calendarsubscriptions, and an account created later with
	 * the same user id inherited them - source URL (often with a private feed
	 * token) included.
	 */
	public function testDeleteUserRemovesSubscriptions() {
		$user = $this->createMock(IUser::class);

		/** @var IUserManager | \PHPUnit\Framework\MockObject\MockObject $userManager */
		$userManager = $this->createMock(IUserManager::class);
		$userManager->method('get')->willReturn($user);

		/** @var SyncService | \PHPUnit\Framework\MockObject\MockObject $syncService */
		$syncService = $this->createMock(SyncService::class);

		/** @var CalDavBackend | \PHPUnit\Framework\MockObject\MockObject $cal */
		$cal = $this->createMock(CalDavBackend::class);
		$cal->method('getUsersOwnCalendars')->willReturn([]);
		$cal->expects($this->once())->method('getSubscriptionsForUser')
			->with('principals/users/newUser')
			->willReturn([['id' => 7], ['id' => 9]]);
		$cal->expects($this->exactly(2))->method('deleteSubscription')
			->withConsecutive([7], [9]);

		/** @var CardDavBackend | \PHPUnit\Framework\MockObject\MockObject $card */
		$card = $this->createMock(CardDavBackend::class);
		$card->method('getUsersOwnAddressBooks')->willReturn([]);

		$hm = new HookManager($userManager, $syncService, $cal, $card, $this->l10n, $this->jobStatusMapper, $this->propertiesCleaner);
		$hm->preDeleteUser(['uid' => 'newUser']);
		$hm->postDeleteUser(['uid' => 'newUser']);
	}

	/**
	 * Die Eigenschaften des Kontos gehen mit, dazu die Pfade seiner geteilten
	 * Sammlungen beim Empfänger - nur die, die wirklich geteilt waren.
	 */
	public function testDeleteUserRemovesItsProperties() {
		$userManager = $this->createMock(IUserManager::class);
		$userManager->method('get')->willReturn($this->createMock(IUser::class));

		$cal = $this->createMock(CalDavBackend::class);
		$cal->method('getUsersOwnCalendars')->willReturn([
			['id' => 1, 'uri' => 'personal'],
			['id' => 2, 'uri' => 'private'],
		]);
		$cal->method('getSubscriptionsForUser')->willReturn([]);
		$cal->method('getShares')->willReturnMap([
			[1, [['href' => 'principal:principals/users/bob', 'readOnly' => false]]],
			[2, []],
		]);

		$card = $this->createMock(CardDavBackend::class);
		$card->method('getUsersOwnAddressBooks')->willReturn([['id' => 3, 'uri' => 'contacts']]);
		$card->method('getShares')->willReturnMap([
			[3, [['href' => 'principal:principals/groups/team', 'readOnly' => true]]],
		]);

		$this->propertiesCleaner->expects($this->once())
			->method('deleteForAccount')
			->with('alice', ['personal_shared_by_alice', 'contacts_shared_by_alice']);

		$hm = new HookManager($userManager, $this->createMock(SyncService::class), $cal, $card, $this->l10n, $this->jobStatusMapper, $this->propertiesCleaner);
		$hm->preDeleteUser(['uid' => 'alice']);
		$hm->postDeleteUser(['uid' => 'alice']);
	}
}
