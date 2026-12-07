<?php
/**
 * @author Lukas Reschke <lukas@owncloud.com>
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
 *   - php8.3 (#41449)
 */

namespace Tests\Core\Controller;

use OC\Core\Controller\LostController;
use OC\User\Session;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\IConfig;
use OCP\IL10N;
use OCP\ILogger;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\IUser;
use OCP\IUserManager;
use OCP\Mail\IMailer;
use OCP\Security\ISecureRandom;
use PHPUnit\Framework\TestCase;

/**
 * Class LostControllerTest
 *
 * @package OC\Core\Controller
 */
class LostControllerTest extends TestCase {
	/** @var LostController */
	private $lostController;
	/** @var IUser */
	private $existingUser;
	/** @var IURLGenerator | \PHPUnit\Framework\MockObject\MockObject */
	private $urlGenerator;
	/** @var IL10N */
	private $l10n;
	/** @var IUserManager | \PHPUnit\Framework\MockObject\MockObject */
	private $userManager;
	/** @var \OC_Defaults */
	private $defaults;
	/** @var IConfig | \PHPUnit\Framework\MockObject\MockObject */
	private $config;
	/** @var IMailer | \PHPUnit\Framework\MockObject\MockObject */
	private $mailer;
	/** @var ISecureRandom | \PHPUnit\Framework\MockObject\MockObject */
	private $secureRandom;
	/** @var ITimeFactory | \PHPUnit\Framework\MockObject\MockObject */
	private $timeFactory;
	/** @var IRequest | \PHPUnit\Framework\MockObject\MockObject */
	private $request;
	/** @var ILogger | \PHPUnit\Framework\MockObject\MockObject*/
	private $logger;
	/** @var Session */
	private $userSession;

	protected function setUp(): void {
		$this->existingUser = $this->getMockBuilder('OCP\IUser')
				->disableOriginalConstructor()->getMock();

		$this->existingUser
			->expects($this->any())
			->method('getEMailAddress')
			->willReturn('test@example.com');

		$this->existingUser
			->expects($this->any())
			->method('getDisplayName')
			->willReturn('Existing User Name');

		$this->existingUser
			->expects($this->any())
			->method('getUID')
			->willReturn('ExistingUser');

		$this->config = $this->getMockBuilder('\OCP\IConfig')
			->disableOriginalConstructor()->getMock();
		$this->l10n = $this->getMockBuilder('\OCP\IL10N')
			->disableOriginalConstructor()->getMock();
		$this->l10n
			->expects($this->any())
			->method('t')
			->will($this->returnCallback(function ($text, $parameters = []) {
				return \vsprintf($text, $parameters);
			}));
		$this->defaults = $this->getMockBuilder('\OC_Defaults')
			->disableOriginalConstructor()->getMock();
		$this->userManager = $this->getMockBuilder('\OCP\IUserManager')
			->disableOriginalConstructor()->getMock();
		$this->urlGenerator = $this->getMockBuilder('\OCP\IURLGenerator')
			->disableOriginalConstructor()->getMock();
		$this->mailer = $this->getMockBuilder('\OCP\Mail\IMailer')
			->disableOriginalConstructor()->getMock();
		$this->secureRandom = $this->getMockBuilder('\OCP\Security\ISecureRandom')
			->disableOriginalConstructor()->getMock();
		$this->timeFactory = $this->getMockBuilder('\OCP\AppFramework\Utility\ITimeFactory')
			->disableOriginalConstructor()->getMock();
		$this->request = $this->getMockBuilder('OCP\IRequest')
			->disableOriginalConstructor()->getMock();
		$this->logger = $this->getMockBuilder('OCP\ILogger')
			->disableOriginalConstructor()->getMock();
		$this->userSession = $this->getMockBuilder('OC\User\Session')
			->disableOriginalConstructor()->getMock();
		$this->lostController = new LostController(
			'Core',
			$this->request,
			$this->urlGenerator,
			$this->userManager,
			$this->defaults,
			$this->l10n,
			$this->config,
			$this->secureRandom,
			'lostpassword-noreply@localhost',
			true,
			$this->mailer,
			$this->timeFactory,
			$this->logger,
			$this->userSession
		);
	}

	/**
	 * Rückwege der Fehlerseite eines ungültigen Links: neuen Link anfordern
	 * oder zur Anmeldung.
	 *
	 * @return array
	 */
	private function expectWegeZurAnmeldung(): array {
		$this->urlGenerator->method('linkToRoute')
			->with('core.login.showLoginForm')
			->willReturn('/index.php/login');
		return [
			['/index.php/login#request-reset', 'Request new link'],
			['/index.php/login', 'Go to login'],
		];
	}

	public function testResetFormInvalidToken() {
		$userId = 'admin';
		$token = 'MySecretToken';
		$wege = $this->expectWegeZurAnmeldung();
		$response = $this->lostController->resetform($token, $userId);
		$expectedResponse = new TemplateResponse(
			'core',
			'error',
			[
				'errors' => [
					['error' => 'Could not reset password because the token is invalid'],
				],
				'wege' => $wege,
			],
			'guest'
		);
		$this->assertEquals($expectedResponse, $response);
	}

	public function testResetFormInvalidTokenMatch() {
		$this->config
			->expects($this->once())
			->method('getUserValue')
			->with('ValidTokenUser', 'owncloud', 'lostpassword', null)
			->will($this->returnValue('12345:TheOnlyAndOnlyOneTokenToResetThePassword'));
		$user = $this->getMockBuilder('\OCP\IUser')
			->disableOriginalConstructor()->getMock();
		$user
			->expects($this->once())
			->method('getLastLogin')
			->will($this->returnValue(12344));
		$this->userManager
			->expects($this->once())
			->method('get')
			->with('ValidTokenUser')
			->will($this->returnValue($user));
		$userId = 'ValidTokenUser';
		$token = '12345:MySecretToken';
		$wege = $this->expectWegeZurAnmeldung();
		$response = $this->lostController->resetform($token, $userId);
		$expectedResponse = new TemplateResponse(
			'core',
			'error',
			[
				'errors' => [
					['error' => 'Could not reset password because the token does not match'],
				],
				'wege' => $wege,
			],
			'guest'
		);
		$this->assertEquals($expectedResponse, $response);
	}

	public function testResetFormExpiredToken() {
		$user = $this->getMockBuilder('\OCP\IUser')
			->disableOriginalConstructor()->getMock();
		$this->userManager
			->expects($this->once())
			->method('get')
			->with('ValidTokenUser')
			->will($this->returnValue($user));
		$this->timeFactory
			->expects($this->once())
			->method('getTime')
			->will($this->returnValue(12345*60*60*12));
		$userId = 'ValidTokenUser';
		$token = 'TheOnlyAndOnlyOneTokenToResetThePassword';
		$this->config
			->expects($this->once())
			->method('getUserValue')
			->with('ValidTokenUser', 'owncloud', 'lostpassword', null)
			->will($this->returnValue('12345:TheOnlyAndOnlyOneTokenToResetThePassword'));
		$wege = $this->expectWegeZurAnmeldung();
		$response = $this->lostController->resetform($token, $userId);
		$expectedResponse = new TemplateResponse(
			'core',
			'error',
			[
				'errors' => [
					['error' => 'Could not reset password because the token expired'],
				],
				'wege' => $wege,
			],
			'guest'
		);
		$this->assertEquals($expectedResponse, $response);
	}

	public function testResetFormValidToken() {
		$user = $this->getMockBuilder('\OCP\IUser')
			->disableOriginalConstructor()->getMock();
		$user
			->expects($this->once())
			->method('getLastLogin')
			->will($this->returnValue(12344));
		$this->userManager
			->expects($this->once())
			->method('get')
			->with('ValidTokenUser')
			->will($this->returnValue($user));
		$this->timeFactory
			->expects($this->once())
			->method('getTime')
			->will($this->returnValue(12348));
		$userId = 'ValidTokenUser';
		$token = 'TheOnlyAndOnlyOneTokenToResetThePassword';
		$this->config
			->expects($this->once())
			->method('getUserValue')
			->with('ValidTokenUser', 'owncloud', 'lostpassword', null)
			->will($this->returnValue('12345:TheOnlyAndOnlyOneTokenToResetThePassword'));
		$this->urlGenerator
			->expects($this->once())
			->method('linkToRouteAbsolute')
			->with('core.lost.setPassword', ['userId' => 'ValidTokenUser', 'token' => 'TheOnlyAndOnlyOneTokenToResetThePassword'])
			->will($this->returnValue('https://ownCloud.com/index.php/lostpassword/'));

		$response = $this->lostController->resetform($token, $userId);
		$expectedResponse = new TemplateResponse(
			'core',
			'lostpassword/resetpassword',
			[
				'link' => 'https://ownCloud.com/index.php/lostpassword/',
			],
			'guest'
		);
		$this->assertEquals($expectedResponse, $response);
	}

	public function testEmailUnsuccessful() {
		$existingUser = 'ExistingUser1';
		$nonExistingUser = 'NonExistingUser';
		$this->userManager
			->expects($this->any())
			->method('userExists')
			->will($this->returnValueMap([
				[true, $existingUser],
				[false, $nonExistingUser]
			]));
		$this->userManager->expects($this->any())
			->method('getByEmail')
			->willReturn([]);

		// With a non existing user
		$response = $this->lostController->email($nonExistingUser);
		$expectedResponse = [
			'status' => 'success'
		];
		$this->logger->expects($this->any())
			->method('error')
			->with('Could not send reset email because User does not exist. User: {user}');
		$this->assertSame($expectedResponse, $response);

		// With no mail address
		$this->config
			->expects($this->any())
			->method('getUserValue')
			->with($existingUser, 'settings', 'email')
			->will($this->returnValue(''));
		$response = $this->lostController->email($existingUser);
		$this->logger->expects($this->any())
			->method('error')
			->with('Could not send reset email because there is no email address for this username. User: {user}');
		$expectedResponse = [
			'status' => 'success'
		];
		$this->assertSame($expectedResponse, $response);
	}

	public function testSpamEmail() {
		$user = 'ExistingUser';
		$this->userManager
			->expects($this->once())
			->method('userExists')
			->with($user)
			->will($this->returnValue(true));
		$this->userManager
			->expects($this->exactly(2))
			->method('get')
			->with($user)
			->will($this->returnValue($this->existingUser));
		$this->config
			->expects($this->once())
			->method('getUserValue')
			->with('ExistingUser', 'owncloud', 'lostpassword')
			->will($this->returnValue('12000:AVerySecretToken'));
		$this->timeFactory
			->expects($this->any())
			->method('getTime')
			->willReturnOnConsecutiveCalls(12001, 12348);

		$this->logger
			->expects($this->any())
			->method('alert')
			->with('The email is not sent because a password reset email was sent recently.');
		$expectedResponse = [
			'status' => 'success'
		];
		$response = $this->lostController->email($user);
		$this->assertSame($expectedResponse, $response);
	}

	public function testExceptionDuringUserLookup() {
		$user = 'ExistingUser';
		$this->userManager
			->expects($this->once())
			->method('get')
			->with($user)
			->willThrowException(new \Exception("User not found"));
		$expectedResponse = [
			'status' => 'success'
		];
		$response = $this->lostController->email($user);
		$this->assertSame($expectedResponse, $response);
	}

	/**
	 * user[]=x kommt als Array an. IUserManager::getByEmail() scheitert daran
	 * mit einem TypeError, den der catch für Exceptions nicht fängt (HTTP 500).
	 * Die Antwort ist dieselbe wie für einen unbekannten Benutzer.
	 */
	public function testEmailWithUserArrayAnswersLikeForAnUnknownUser() {
		$this->userManager->method('getByEmail')
			->willThrowException(new \TypeError('trim(): Argument #1 ($string) must be of type string, array given'));
		$this->mailer->expects($this->never())->method('send');

		$response = $this->lostController->email(['ExistingUser']);

		$this->assertSame(['status' => 'success'], $response);
	}

	public function testEmailUsedForLoginSuccessful() {
		$this->config
			->expects($this->once())
			->method('getUserValue')
			->with('ExistingUser', 'owncloud', 'lostpassword')
			->will($this->returnValue('12000:AVerySecretToken'));
		$this->timeFactory
			->expects($this->any())
			->method('getTime')
			->willReturnOnConsecutiveCalls(12301, 12348);
		$this->secureRandom
			->expects($this->once())
			->method('generate')
			->with('21')
			->will($this->returnValue('ThisIsMaybeANotSoSecretToken!'));
		$this->userManager
			->expects($this->once())
			->method('userExists')
			->with('ExistingUser')
			->will($this->returnValue(true));
		$this->userManager
			->expects($this->any())
			->method('get')
			->willReturnMap(
				[
					['test@example.com', false, null],
					['ExistingUser', false, $this->existingUser]
				]
			);
		$this->userManager
			->expects($this->once())
			->method('getByEmail')
			->with('test@example.com')
			->willReturn([$this->existingUser]);

		$this->config
			->expects($this->once())
			->method('setUserValue')
			->with('ExistingUser', 'owncloud', 'lostpassword', '12348:ThisIsMaybeANotSoSecretToken!');
		$this->urlGenerator
			->expects($this->once())
			->method('linkToRouteAbsolute')
			->with('core.lost.resetform', ['userId' => 'ExistingUser', 'token' => 'ThisIsMaybeANotSoSecretToken!'])
			->will($this->returnValue('https://ownCloud.com/index.php/lostpassword/'));
		$message = $this->getMockBuilder('\OC\Mail\Message')
			->disableOriginalConstructor()->getMock();
		$message
			->expects($this->once())
			->method('setTo')
			->with(['test@example.com' => 'Existing User Name']);
		$message
			->expects($this->once())
			->method('setSubject')
			->with(' password reset');
		$message
			->expects($this->once())
			->method('setPlainBody')
			->with($this->stringContains("Reset password:\nhttps://ownCloud.com/index.php/lostpassword/"));
		$message
			->expects($this->once())
			->method('setHtmlBody')
			->with($this->stringContains('<a href="https://ownCloud.com/index.php/lostpassword/"'));
		$message
			->expects($this->once())
			->method('setFrom')
			->with(['lostpassword-noreply@localhost' => null]);
		$this->mailer
			->expects($this->once())
			->method('createMessage')
			->will($this->returnValue($message));
		$this->mailer
			->expects($this->once())
			->method('send')
			->with($message);

		$response = $this->lostController->email('test@example.com');
		$expectedResponse = ['status' => 'success'];
		$this->assertSame($expectedResponse, $response);
	}

	public function testEmailUsedForLoginUnsuccessful() {
		$nonExistingUser = 'test2@example,com';
		$this->userManager
			->expects($this->once())
			->method('get')
			->with('test2@example,com')
			->willReturn(null);
		$this->userManager
			->expects($this->any())
			->method('getByEmail')
			->with($nonExistingUser)
			->willReturn([]);
		$this->userManager
			->expects($this->once())
			->method('userExists')
			->with($nonExistingUser)
			->willReturn(false);
		$this->logger->expects($this->any())
			->method('error')
			->with('Could not send reset email because User does not exist. User: {user}');

		// With a non existing user
		$response = $this->lostController->email($nonExistingUser);
		$expectedResponse = [
			'status' => 'success'
		];

		$this->assertSame($expectedResponse, $response);
	}

	public function testEmailSuccessful() {
		$this->config
			->expects($this->once())
			->method('getUserValue')
			->with('ExistingUser', 'owncloud', 'lostpassword')
			->will($this->returnValue('12000:AVerySecretToken'));
		$this->timeFactory
			->expects($this->any())
			->method('getTime')
			->willReturnOnConsecutiveCalls(12301, 12348);
		$this->secureRandom
			->expects($this->once())
			->method('generate')
			->with('21')
			->will($this->returnValue('ThisIsMaybeANotSoSecretToken!'));
		$this->userManager
				->expects($this->once())
				->method('userExists')
				->with('ExistingUser')
				->will($this->returnValue(true));
		$this->userManager
				->expects($this->any())
				->method('get')
				->with('ExistingUser')
				->willReturn($this->existingUser);

		$this->config
			->expects($this->once())
			->method('setUserValue')
			->with('ExistingUser', 'owncloud', 'lostpassword', '12348:ThisIsMaybeANotSoSecretToken!');
		$this->urlGenerator
			->expects($this->once())
			->method('linkToRouteAbsolute')
			->with('core.lost.resetform', ['userId' => 'ExistingUser', 'token' => 'ThisIsMaybeANotSoSecretToken!'])
			->will($this->returnValue('https://ownCloud.com/index.php/lostpassword/'));
		$message = $this->getMockBuilder('\OC\Mail\Message')
			->disableOriginalConstructor()->getMock();
		$message
			->expects($this->once())
			->method('setTo')
			->with(['test@example.com' => 'Existing User Name']);
		$message
			->expects($this->once())
			->method('setSubject')
			->with(' password reset');
		$message
			->expects($this->once())
			->method('setPlainBody')
			->with($this->stringContains("Reset password:\nhttps://ownCloud.com/index.php/lostpassword/"));
		$message
			->expects($this->once())
			->method('setHtmlBody')
			->with($this->stringContains('<a href="https://ownCloud.com/index.php/lostpassword/"'));
		$message
			->expects($this->once())
			->method('setFrom')
			->with(['lostpassword-noreply@localhost' => null]);
		$this->mailer
			->expects($this->once())
			->method('createMessage')
			->will($this->returnValue($message));
		$this->mailer
			->expects($this->once())
			->method('send')
			->with($message);

		$response = $this->lostController->email('ExistingUser');
		$expectedResponse = ['status' => 'success'];
		$this->assertSame($expectedResponse, $response);
	}

	public function testEmailCantSendException() {
		$this->secureRandom
			->expects($this->once())
			->method('generate')
			->with('21')
			->will($this->returnValue('ThisIsMaybeANotSoSecretToken!'));
		$this->userManager
			->expects($this->once())
			->method('userExists')
			->with('ExistingUser')
			->will($this->returnValue(true));
		$this->userManager
				->expects($this->any())
				->method('get')
				->with('ExistingUser')
				->willReturn($this->existingUser);
		$this->config
			->expects($this->once())
			->method('setUserValue')
			->with('ExistingUser', 'owncloud', 'lostpassword', '12348:ThisIsMaybeANotSoSecretToken!');
		$this->timeFactory
			->expects($this->once())
			->method('getTime')
			->will($this->returnValue(12348));
		$this->urlGenerator
			->expects($this->once())
			->method('linkToRouteAbsolute')
			->with('core.lost.resetform', ['userId' => 'ExistingUser', 'token' => 'ThisIsMaybeANotSoSecretToken!'])
			->will($this->returnValue('https://ownCloud.com/index.php/lostpassword/'));
		$message = $this->getMockBuilder('\OC\Mail\Message')
			->disableOriginalConstructor()->getMock();
		$message
			->expects($this->once())
			->method('setTo')
			->with(['test@example.com' => 'Existing User Name']);
		$message
			->expects($this->once())
			->method('setSubject')
			->with(' password reset');
		$message
			->expects($this->once())
			->method('setPlainBody')
			->with($this->stringContains("Reset password:\nhttps://ownCloud.com/index.php/lostpassword/"));
		$message
			->expects($this->once())
			->method('setHtmlBody')
			->with($this->stringContains('<a href="https://ownCloud.com/index.php/lostpassword/"'));
		$message
			->expects($this->once())
			->method('setFrom')
			->with(['lostpassword-noreply@localhost' => null]);
		$this->mailer
			->expects($this->once())
			->method('createMessage')
			->will($this->returnValue($message));
		$this->mailer
			->expects($this->once())
			->method('send')
			->with($message)
			->will($this->throwException(new \Exception()));

		$response = $this->lostController->email('ExistingUser');
		$expectedResponse = ['status' => 'error', 'msg' => 'Couldn&#039;t send reset email. Please contact your administrator.'];
		$this->assertSame($expectedResponse, $response);
	}

	/**
	 * „Erneut anfordern“ nach einem gescheiterten Versand: Der Token des ersten
	 * Versuchs blieb gespeichert, der zweite Versuch innerhalb von fünf Minuten
	 * galt als „recently sent“, verschickte nichts und meldete trotzdem Erfolg.
	 */
	public function testRetryWithinFiveMinutesAfterFailedSendSendsTheMail() {
		// Benutzerwerte im Speicher, damit beide Versuche denselben Stand sehen
		$userValues = [];
		$this->config->method('getUserValue')
			->willReturnCallback(function ($userId, $appName, $key, $default = '') use (&$userValues) {
				return $userValues["$userId/$appName/$key"] ?? $default;
			});
		$this->config->method('setUserValue')
			->willReturnCallback(function ($userId, $appName, $key, $value) use (&$userValues) {
				$userValues["$userId/$appName/$key"] = $value;
			});
		$this->config->method('deleteUserValue')
			->willReturnCallback(function ($userId, $appName, $key) use (&$userValues) {
				unset($userValues["$userId/$appName/$key"]);
			});
		$this->userManager->method('userExists')->with('ExistingUser')->willReturn(true);
		$this->userManager->method('get')->with('ExistingUser')->willReturn($this->existingUser);
		$this->secureRandom->method('generate')->willReturnOnConsecutiveCalls('FirstToken', 'SecondToken');
		$this->urlGenerator->method('linkToRouteAbsolute')->willReturn('https://example.com/index.php/lostpassword/');
		$now = 12000;
		$this->timeFactory->method('getTime')->willReturnCallback(function () use (&$now) {
			return $now;
		});
		$message = $this->getMockBuilder('\OC\Mail\Message')
			->disableOriginalConstructor()->getMock();
		$this->mailer->method('createMessage')->willReturn($message);
		// Der erste Versand scheitert, jeder weitere klappt
		$sendAttempts = 0;
		$this->mailer->method('send')->willReturnCallback(function () use (&$sendAttempts) {
			$sendAttempts++;
			if ($sendAttempts === 1) {
				throw new \Exception('SMTP-Server nicht erreichbar');
			}
			return [];
		});

		$firstResponse = $this->lostController->email('ExistingUser');
		// „Erneut anfordern“ eine Minute später
		$now = 12060;
		$retryResponse = $this->lostController->email('ExistingUser');

		$this->assertSame('error', $firstResponse['status']);
		$this->assertSame(2, $sendAttempts, 'Der zweite Versuch muss die Mail wirklich verschicken.');
		$this->assertSame(['status' => 'success'], $retryResponse);
		// Gültig ist der Token aus der zugestellten Mail
		$this->assertSame('12060:SecondToken', $userValues['ExistingUser/owncloud/lostpassword'] ?? null);
	}

	/**
	 * Scheitert das Zusammenstellen der Mail schon vor dem Versand (Vorlagen,
	 * Empfängername), darf kein Token gespeichert bleiben. Sonst galt der
	 * nächste Versuch fünf Minuten lang als „recently sent“: Er verschickte
	 * nichts und meldete trotzdem Erfolg.
	 */
	public function testFailureBeforeSendingLeavesNoRecentlySentToken() {
		$userValues = [];
		$this->config->method('getUserValue')
			->willReturnCallback(function ($userId, $appName, $key, $default = '') use (&$userValues) {
				return $userValues["$userId/$appName/$key"] ?? $default;
			});
		$this->config->method('setUserValue')
			->willReturnCallback(function ($userId, $appName, $key, $value) use (&$userValues) {
				$userValues["$userId/$appName/$key"] = $value;
			});
		$this->config->method('deleteUserValue')
			->willReturnCallback(function ($userId, $appName, $key) use (&$userValues) {
				unset($userValues["$userId/$appName/$key"]);
			});
		// Beim ersten Versuch scheitert das Zusammenstellen der Mail
		$user = $this->createMock(IUser::class);
		$user->method('getEMailAddress')->willReturn('test@example.com');
		$user->method('getUID')->willReturn('ExistingUser');
		$nameLookups = 0;
		$user->method('getDisplayName')->willReturnCallback(function () use (&$nameLookups) {
			$nameLookups++;
			if ($nameLookups === 1) {
				throw new \Exception('Anzeigename nicht lesbar');
			}
			return 'Existing User Name';
		});
		$this->userManager->method('userExists')->with('ExistingUser')->willReturn(true);
		$this->userManager->method('get')->with('ExistingUser')->willReturn($user);
		$this->secureRandom->method('generate')->willReturnOnConsecutiveCalls('FirstToken', 'SecondToken');
		$this->urlGenerator->method('linkToRouteAbsolute')->willReturn('https://example.com/index.php/lostpassword/');
		$now = 12000;
		$this->timeFactory->method('getTime')->willReturnCallback(function () use (&$now) {
			return $now;
		});
		$message = $this->getMockBuilder('\OC\Mail\Message')
			->disableOriginalConstructor()->getMock();
		$this->mailer->method('createMessage')->willReturn($message);
		$sendAttempts = 0;
		$this->mailer->method('send')->willReturnCallback(function () use (&$sendAttempts) {
			$sendAttempts++;
			return [];
		});

		$firstResponse = $this->lostController->email('ExistingUser');
		$tokenAfterFailure = $userValues['ExistingUser/owncloud/lostpassword'] ?? null;
		// „Erneut anfordern“ eine Minute später
		$now = 12060;
		$retryResponse = $this->lostController->email('ExistingUser');

		$this->assertSame('error', $firstResponse['status']);
		$this->assertNull($tokenAfterFailure, 'Ohne Versand darf kein Token gespeichert sein.');
		$this->assertSame(1, $sendAttempts, 'Der zweite Versuch muss die Mail wirklich verschicken.');
		$this->assertSame(['status' => 'success'], $retryResponse);
		$this->assertSame('12060:SecondToken', $userValues['ExistingUser/owncloud/lostpassword'] ?? null);
	}

	public function testSetPasswordUnsuccessful() {
		$this->config
			->expects($this->once())
			->method('getUserValue')
			->with('InvalidTokenUser', 'owncloud', 'lostpassword', null)
			->will($this->returnValue('TheOnlyAndOnlyOneTokenToResetThePassword'));

		// With an invalid token
		$userName = 'InvalidTokenUser';
		$response = $this->lostController->setPassword('wrongToken', $userName, 'NewPassword', true);
		$expectedResponse = [
			'status' => 'error',
			'msg' => 'Could not reset password because the token is invalid'
		];
		$this->assertSame($expectedResponse, $response);

		// With a valid token and no proceed
		$response = $this->lostController->setPassword('TheOnlyAndOnlyOneTokenToResetThePassword!', $userName, 'NewPassword', false);
		$expectedResponse = ['status' => 'error', 'msg' => '', 'encryption' => true];
		$this->assertSame($expectedResponse, $response);
	}

	public function testSetPasswordSuccessful() {
		$this->config
			->expects($this->once())
			->method('getUserValue')
			->with('ValidTokenUser', 'owncloud', 'lostpassword', null)
			->will($this->returnValue('12345:TheOnlyAndOnlyOneTokenToResetThePassword'));
		$user = $this->getMockBuilder('\OCP\IUser')
			->disableOriginalConstructor()->getMock();
		$user
			->expects($this->once())
			->method('getLastLogin')
			->will($this->returnValue(12344));
		$user->expects($this->once())
			->method('setPassword')
			->with('NewPassword')
			->will($this->returnValue(true));
		$this->userManager
			->expects($this->exactly(3))
			->method('get')
			->with('ValidTokenUser')
			->will($this->returnValue($user));
		$this->timeFactory
			->expects($this->once())
			->method('getTime')
			->will($this->returnValue(12348));
		$user
			->expects($this->once())
			->method('getEMailAddress')
			->will($this->returnValue('test@example.com'));
		$user
			->method('getDisplayName')
			->will($this->returnValue('ValidTokenUser'));

		$message = $this->getMockBuilder('\OC\Mail\Message')
			->disableOriginalConstructor()->getMock();
		$message
			->expects($this->once())
			->method('setTo')
			->with(['test@example.com' => 'ValidTokenUser']);
		$message
			->expects($this->once())
			->method('setSubject')
			->with(' password changed successfully');
		$message
			->expects($this->once())
			->method('setPlainBody')
			->with($this->stringContains('has been changed'));
		$message
			->expects($this->once())
			->method('setHtmlBody')
			->with($this->stringContains('has been changed'));
		$message
			->expects($this->once())
			->method('setFrom')
			->with(['lostpassword-noreply@localhost' => null]);
		$this->mailer
			->expects($this->once())
			->method('createMessage')
			->will($this->returnValue($message));
		$this->mailer
			->expects($this->once())
			->method('send')
			->with($message);

		$response = $this->lostController->setPassword('TheOnlyAndOnlyOneTokenToResetThePassword', 'ValidTokenUser', 'NewPassword', true);
		$expectedResponse = ['status' => 'success'];
		$this->assertSame($expectedResponse, $response);
	}

	/**
	 * password[]=x kommt als Array an und lief mit gültigem Token bis
	 * password_hash() durch - TypeError, HTTP 500. Ein Array ist kein Passwort:
	 * dieselbe Antwort wie bei jedem anderen abgelehnten Passwort, der Token
	 * bleibt für einen richtigen Versuch gültig.
	 */
	public function testSetPasswordWithPasswordArrayFails() {
		$this->config->method('getUserValue')
			->with('ValidTokenUser', 'owncloud', 'lostpassword', null)
			->willReturn('12345:TheOnlyAndOnlyOneTokenToResetThePassword');
		$user = $this->createMock(IUser::class);
		$user->method('getLastLogin')->willReturn(12344);
		$user->method('setPassword')
			->willThrowException(new \TypeError('password_hash(): Argument #1 ($password) must be of type string, array given'));
		$this->userManager->method('get')->with('ValidTokenUser')->willReturn($user);
		$this->timeFactory->method('getTime')->willReturn(12348);
		$this->config->expects($this->never())->method('deleteUserValue');
		$this->mailer->expects($this->never())->method('send');

		$response = $this->lostController->setPassword('TheOnlyAndOnlyOneTokenToResetThePassword', 'ValidTokenUser', ['NewPassword'], true);

		$this->assertSame(['status' => 'error', 'msg' => ''], $response);
	}

	public function testSetPasswordExpiredToken() {
		$this->config
			->expects($this->once())
			->method('getUserValue')
			->with('ValidTokenUser', 'owncloud', 'lostpassword', null)
			->will($this->returnValue('12345:TheOnlyAndOnlyOneTokenToResetThePassword'));
		$user = $this->getMockBuilder('\OCP\IUser')
			->disableOriginalConstructor()->getMock();
		$this->userManager
			->expects($this->once())
			->method('get')
			->with('ValidTokenUser')
			->will($this->returnValue($user));
		$this->timeFactory
			->expects($this->once())
			->method('getTime')
			->will($this->returnValue(55546));

		$response = $this->lostController->setPassword('TheOnlyAndOnlyOneTokenToResetThePassword', 'ValidTokenUser', 'NewPassword', true);
		$expectedResponse = [
			'status' => 'error',
			'msg' => 'Could not reset password because the token expired',
		];
		$this->assertSame($expectedResponse, $response);
	}

	public function testSetPasswordInvalidDataInDb() {
		$this->config
			->expects($this->once())
			->method('getUserValue')
			->with('ValidTokenUser', 'owncloud', 'lostpassword', null)
			->will($this->returnValue('TheOnlyAndOnlyOneTokenToResetThePassword'));
		$user = $this->getMockBuilder('\OCP\IUser')
			->disableOriginalConstructor()->getMock();
		$this->userManager
			->expects($this->once())
			->method('get')
			->with('ValidTokenUser')
			->will($this->returnValue($user));

		$response = $this->lostController->setPassword('TheOnlyAndOnlyOneTokenToResetThePassword', 'ValidTokenUser', 'NewPassword', true);
		$expectedResponse = [
			'status' => 'error',
			'msg' => 'Could not reset password because the token is invalid',
		];
		$this->assertSame($expectedResponse, $response);
	}

	public function testSetPasswordExpiredTokenDueToLogin() {
		$this->config
			->expects($this->once())
			->method('getUserValue')
			->with('ValidTokenUser', 'owncloud', 'lostpassword', null)
			->will($this->returnValue('12345:TheOnlyAndOnlyOneTokenToResetThePassword'));
		$user = $this->getMockBuilder('\OCP\IUser')
			->disableOriginalConstructor()->getMock();
		$user
			->expects($this->once())
			->method('getLastLogin')
			->will($this->returnValue(12346));
		$this->userManager
			->expects($this->once())
			->method('get')
			->with('ValidTokenUser')
			->will($this->returnValue($user));
		$this->timeFactory
			->expects($this->once())
			->method('getTime')
			->will($this->returnValue(12345));

		$response = $this->lostController->setPassword('TheOnlyAndOnlyOneTokenToResetThePassword', 'ValidTokenUser', 'NewPassword', true);
		$expectedResponse = [
			'status' => 'error',
			'msg' => 'Could not reset password because the token expired',
		];
		$this->assertSame($expectedResponse, $response);
	}

	public function testIsSetPasswordWithoutTokenFailing() {
		$this->config
			->expects($this->once())
			->method('getUserValue')
			->with('ValidTokenUser', 'owncloud', 'lostpassword', null)
			->will($this->returnValue(null));

		$response = $this->lostController->setPassword('', 'ValidTokenUser', 'NewPassword', true);
		$expectedResponse = [
			'status' => 'error',
			'msg' => 'Could not reset password because the token is invalid'
			];
		$this->assertSame($expectedResponse, $response);
	}
}
