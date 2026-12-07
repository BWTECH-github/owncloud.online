<?php
/**
 * @author Semih Serhat Karakaya <karakayasemi@itu.edu.tr>
 *
 * @copyright Copyright (c) 2019, ownCloud GmbH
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

namespace OCA\Files_Sharings\Tests\Controller;

use OC\Security\TrustedDomainHelper;
use OC\Share\MailNotifications;
use OCA\Files_Sharing\Controller\NotificationController;
use OCP\Files\IRootFolder;
use OCP\IGroupManager;
use OCP\IL10N;
use OCP\IRequest;
use OCP\IUser;
use OCP\IUserManager;
use OCP\IUserSession;
use PHPUnit\Framework\MockObject\MockObject;
use Test\TestCase;

class NotificationControllerTest extends TestCase {
	/** @var IRequest | MockObject */
	private $request;
	/** @var MailNotifications | MockObject */
	private $mailNotifications;
	/** @var IUserSession | MockObject */
	private $userSession;
	/** @var IUserManager | MockObject */
	private $userManager;
	/** @var IGroupManager | MockObject */
	private $groupManager;
	/** @var IRootFolder | MockObject */
	private $rootFolder;
	/** @var IL10N | MockObject */
	private $l;
	/** @var NotificationController $notificationController */
	private $notificationController;
	/** @var TrustedDomainHelper| MockObject */
	private $trustedDomainHelper;

	protected function setUp(): void {
		parent::setUp();
		$this->request = $this->createMock(IRequest::class);
		$this->mailNotifications = $this->createMock(MailNotifications::class);
		$this->userSession = $this->createMock(IUserSession::class);
		$this->userManager = $this->createMock(IUserManager::class);
		$this->groupManager = $this->createMock(IGroupManager::class);
		$this->rootFolder = $this->createMock(IRootFolder::class);
		$this->l = $this->createMock(IL10N::class);
		$this->trustedDomainHelper = $this->createMock(TrustedDomainHelper::class);

		$this->notificationController = new NotificationController(
			'files_sharing',
			$this->request,
			$this->mailNotifications,
			$this->userSession,
			$this->userManager,
			$this->groupManager,
			$this->rootFolder,
			$this->l,
			$this->trustedDomainHelper,
		);
	}

	public function dataNotifyPublicLinkByEmail(): array {
		$mockUser = $this->createMock(IUser::class);
		return [
			[100, $mockUser, [], true],
			[400, $mockUser, [], false],
			[400, null, [], true],
			[400, $mockUser, ['failed@user'], true]
		];
	}

	/**
	 * @dataProvider dataNotifyPublicLinkByEmail
	 */
	public function testNotifyPublicLinkRecipientsByEmail(int $expectedStatusCode, ?IUser $sender, array $failedRecipients, bool $isUrlTrusted): void {
		$this->trustedDomainHelper->method('isUrlTrusted')->willReturn($isUrlTrusted);
		$this->mailNotifications->method('sendLinkShareMail')->willReturn($failedRecipients);
		$this->userSession->method('getUser')->willReturn($sender);
		$this->assertEquals(
			$expectedStatusCode,
			$this->notificationController->notifyPublicLinkRecipientsByEmail(
				'localhost/token',
				['failed@user.example'],
				''
			)->getStatusCode()
		);
	}

	/**
	 * Mengengrenze je Konto und Stunde: Darüber geht keine Mail mehr raus.
	 */
	public function testLinkMailIsRefusedOverTheHourlyQuota(): void {
		$throttler = $this->createMock(\OCO\Security\Bruteforce\Throttler::class);
		$controller = $this->controllerWith($throttler);
		$sender = $this->createMock(IUser::class);
		$sender->method('getUID')->willReturn('anna');
		$this->userSession->method('getUser')->willReturn($sender);
		$this->trustedDomainHelper->method('isUrlTrusted')->willReturn(true);
		$throttler->method('countRecentForIdentifier')
			->with(NotificationController::THROTTLE_ACTION, 'anna', 3600)
			->willReturn(NotificationController::MAX_RECIPIENTS_PER_HOUR - 1);
		$throttler->expects($this->never())->method('registerAttempt');
		$this->mailNotifications->expects($this->never())->method('sendLinkShareMail');

		$result = $controller->notifyPublicLinkRecipientsByEmail('localhost/token', ['a@example.com', 'b@example.com'], '');
		$this->assertSame(429, $result->getStatusCode());
	}

	public function testLinkMailCountsEveryRecipient(): void {
		$throttler = $this->createMock(\OCO\Security\Bruteforce\Throttler::class);
		$controller = $this->controllerWith($throttler);
		$sender = $this->createMock(IUser::class);
		$sender->method('getUID')->willReturn('anna');
		$this->userSession->method('getUser')->willReturn($sender);
		$this->trustedDomainHelper->method('isUrlTrusted')->willReturn(true);
		$this->request->method('getRemoteAddress')->willReturn('192.0.2.5');
		$throttler->method('countRecentForIdentifier')->willReturn(0);
		$throttler->expects($this->exactly(2))->method('registerAttempt')
			->with(NotificationController::THROTTLE_ACTION, '192.0.2.5', 'anna');
		$this->mailNotifications->expects($this->once())->method('sendLinkShareMail')->willReturn([]);

		$result = $controller->notifyPublicLinkRecipientsByEmail('localhost/token', ['a@example.com', 'b@example.com'], '');
		$this->assertSame(100, $result->getStatusCode());
	}

	private function controllerWith($throttler): NotificationController {
		return new NotificationController(
			'files_sharing',
			$this->request,
			$this->mailNotifications,
			$this->userSession,
			$this->userManager,
			$this->groupManager,
			$this->rootFolder,
			$this->l,
			$this->trustedDomainHelper,
			$throttler
		);
	}
}
