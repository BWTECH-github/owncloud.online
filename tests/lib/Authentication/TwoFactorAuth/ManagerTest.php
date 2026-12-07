<?php

/**
 * @author Christoph Wurst <christoph@owncloud.com>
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

namespace Test\Authentication\TwoFactorAuth;

use OC\Authentication\Exceptions\InvalidTokenException;
use OC\Authentication\Token\IProvider as TokenProvider;
use OC\Authentication\Token\IToken;
use OC\Authentication\TwoFactorAuth\Manager;
use OCO\Security\Bruteforce\Throttler;
use OCO\Security\Bruteforce\TooManyAttemptsException;
use OCP\IGroupManager;
use Test\TestCase;

class ManagerTest extends TestCase {
	/** @var \OCP\IUser|\PHPUnit\Framework\MockObject\MockObject */
	private $user;

	/** @var \OC\App\AppManager|\PHPUnit\Framework\MockObject\MockObject */
	private $appManager;

	/** @var \OCP\ISession|\PHPUnit\Framework\MockObject\MockObject */
	private $session;

	/** @var IGroupManager */
	private $groupManager;

	/** @var Manager */
	private $manager;

	/** @var \OCP\IConfig|\PHPUnit\Framework\MockObject\MockObject */
	private $config;

	/** @var \OCP\IRequest | \PHPUnit\Framework\MockObject\MockObject */
	private $request;

	/** @var \OCP\ILogger | \PHPUnit\Framework\MockObject\MockObject */
	private $logger;

	/** @var \OCP\Authentication\TwoFactorAuth\IProvider|\PHPUnit\Framework\MockObject\MockObject */
	private $fakeProvider;

	/** @var TokenProvider|\PHPUnit\Framework\MockObject\MockObject */
	private $tokenProvider;

	/** @var Throttler|\PHPUnit\Framework\MockObject\MockObject */
	private $throttler;

	protected function setUp(): void {
		parent::setUp();

		$this->user = $this->createMock('\OCP\IUser');
		$this->appManager = $this->getMockBuilder('\OC\App\AppManager')
			->disableOriginalConstructor()
			->getMock();
		$this->session = $this->createMock('\OCP\ISession');
		$this->groupManager = $this->createMock(IGroupManager::class);
		$this->config = $this->createMock('\OCP\IConfig');
		$this->request = $this->createMock('\OCP\IRequest');
		$this->logger = $this->createMock('\OCP\ILogger');
		$this->tokenProvider = $this->createMock(TokenProvider::class);
		$this->tokenProvider->method('getToken')->willThrowException(new InvalidTokenException());
		$this->tokenProvider->method('getTokenByUser')->willReturn([]);
		$this->throttler = $this->createMock(Throttler::class);

		$this->manager = $this->getMockBuilder('\OC\Authentication\TwoFactorAuth\Manager')
			->setConstructorArgs([$this->appManager, $this->session, $this->groupManager, $this->config, $this->request, $this->logger, $this->tokenProvider, $this->throttler])
			->setMethods(['loadTwoFactorApp']) // Do not actually load the apps
			->getMock();

		$this->fakeProvider = $this->createMock('\OCP\Authentication\TwoFactorAuth\IProvider');
		$this->fakeProvider->expects($this->any())
			->method('getId')
			->will($this->returnValue('email'));
		$this->fakeProvider->expects($this->any())
			->method('isTwoFactorAuthEnabledForUser')
			->will($this->returnValue(true));
		\OC::$server->registerService('\OCA\MyCustom2faApp\FakeProvider', function () {
			return $this->fakeProvider;
		});
	}

	private function prepareProviders() {
		$this->appManager->expects($this->any())
			->method('getEnabledAppsForUser')
			->with($this->user)
			->will($this->returnValue(['mycustom2faapp']));

		$this->appManager->expects($this->once())
			->method('getAppInfo')
			->with('mycustom2faapp')
			->will($this->returnValue([
					'two-factor-providers' => [
						'\OCA\MyCustom2faApp\FakeProvider',
					],
		]));

		$this->manager->expects($this->once())
			->method('loadTwoFactorApp')
			->with('mycustom2faapp');
	}

	/**
	 */
	public function testFailHardIfProviderCanNotBeLoaded() {
		$this->expectException(\Exception::class);
		$this->expectExceptionMessage('Could not load two-factor auth provider \\OCA\\MyFaulty2faApp\\DoesNotExist');

		$this->appManager->expects($this->once())
			->method('getEnabledAppsForUser')
			->with($this->user)
			->will($this->returnValue(['faulty2faapp']));
		$this->manager->expects($this->once())
			->method('loadTwoFactorApp')
			->with('faulty2faapp');

		$this->appManager->expects($this->once())
			->method('getAppInfo')
			->with('faulty2faapp')
			->will($this->returnValue([
					'two-factor-providers' => [
						'\OCA\MyFaulty2faApp\DoesNotExist',
					],
		]));

		$this->manager->getProviders($this->user);
	}

	public function testIsTwoFactorAuthenticated() {
		$this->prepareProviders();

		$this->user->expects($this->once())
			->method('getUID')
			->will($this->returnValue('user123'));
		$this->config->expects($this->once())
			->method('getUserValue')
			->with('user123', 'core', 'two_factor_auth_disabled', 0)
			->will($this->returnValue(0));

		$this->assertTrue($this->manager->isTwoFactorAuthenticated($this->user));
	}

	public function testIsTwoFactorAuthenticatedEnforcedNotExcluded() {
		$this->prepareProviders();

		$this->user->expects($this->never())
			->method('getUID')
			->will($this->returnValue('user123'));
		$this->config->method('getAppValue')
			->will($this->returnValueMap([
				['core', 'enforce_2fa', 'no', 'yes'],
				['core', 'enforce_2fa_excluded_groups', '[]', '[]'],
			]));
		$this->config->expects($this->never())
			->method('getUserValue');

		$this->assertTrue($this->manager->isTwoFactorAuthenticated($this->user));
	}

	public function testIsTwoFactorAuthenticatedEnforcedButExcludedAndDisabled() {
		$this->user->method('getUID')
			->will($this->returnValue('user123'));
		$this->config->method('getAppValue')
			->will($this->returnValueMap([
				['core', 'enforce_2fa', 'no', 'yes'],
				['core', 'enforce_2fa_excluded_groups', '[]', '["not2faGroup"]'],
			]));
		$this->config->expects($this->once())
			->method('getUserValue')
			->with('user123', 'core', 'two_factor_auth_disabled', 0)
			->will($this->returnValue(1));
		$this->groupManager->method('isInGroup')
			->with('user123', 'not2faGroup')
			->willReturn(true);

		$this->assertFalse($this->manager->isTwoFactorAuthenticated($this->user));
	}

	public function testIsTwoFactorAuthenticatedEnforcedButExcludedAndNotDisabled() {
		$this->prepareProviders();

		$this->user->method('getUID')
			->will($this->returnValue('user123'));
		$this->config->method('getAppValue')
			->will($this->returnValueMap([
				['core', 'enforce_2fa', 'no', 'yes'],
				['core', 'enforce_2fa_excluded_groups', '[]', '["not2faGroup"]'],
			]));
		$this->config->expects($this->once())
			->method('getUserValue')
			->with('user123', 'core', 'two_factor_auth_disabled', 0)
			->will($this->returnValue(0));
		$this->groupManager->method('isInGroup')
			->with('user123', 'not2faGroup')
			->willReturn(true);

		$this->assertTrue($this->manager->isTwoFactorAuthenticated($this->user));
	}

	public function testIsTwoFactorEnforcedForUser() {
		$this->user->method('getUID')
			->will($this->returnValue('user123'));
		$this->config->method('getAppValue')
			->will($this->returnValueMap([
				['core', 'enforce_2fa', 'no', 'yes'],
				['core', 'enforce_2fa_excluded_groups', '[]', '[]'],
			]));

		$this->assertTrue($this->manager->isTwoFactorEnforcedForUser($this->user));
	}

	public function testIsTwoFactorEnforcedForUserInExcludedGroup() {
		$this->config->method('getAppValue')
			->will($this->returnValueMap([
				['core', 'enforce_2fa', 'no', 'no'],
				['core', 'enforce_2fa_excluded_groups', '[]', '["not2faGroup"]'],
			]));

		$this->assertFalse($this->manager->isTwoFactorEnforcedForUser($this->user));
	}

	public function testIsTwoFactorEnforcedForUserNotEnforced() {
		$this->user->method('getUID')
			->will($this->returnValue('user123'));
		$this->config->method('getAppValue')
			->will($this->returnValueMap([
				['core', 'enforce_2fa', 'no', 'yes'],
				['core', 'enforce_2fa_excluded_groups', '[]', '["not2faGroup"]'],
			]));
		$this->groupManager->method('isInGroup')
			->with('user123', 'not2faGroup')
			->willReturn(true);

		$this->assertFalse($this->manager->isTwoFactorEnforcedForUser($this->user));
	}

	public function testGetProvider() {
		$this->prepareProviders();

		$this->assertSame($this->fakeProvider, $this->manager->getProvider($this->user, 'email'));
	}

	public function testGetInvalidProvider() {
		$this->prepareProviders();

		$this->assertNull($this->manager->getProvider($this->user, 'nonexistent'));
	}

	public function testGetProviders() {
		$this->prepareProviders();
		$expectedProviders = [
			'email' => $this->fakeProvider,
		];

		$this->assertEquals($expectedProviders, $this->manager->getProviders($this->user));
	}

	public function testVerifyChallenge() {
		$this->prepareProviders();

		$challenge = 'passme';
		$this->fakeProvider->expects($this->once())
			->method('verifyChallenge')
			->with($this->user, $challenge)
			->will($this->returnValue(true));
		$this->session->expects($this->once())
			->method('remove')
			->with('two_factor_auth_uid');

		$this->assertTrue($this->manager->verifyChallenge('email', $this->user, $challenge));
	}

	public function testVerifyChallengeInvalidProviderId() {
		$this->prepareProviders();

		$challenge = 'passme';
		$this->fakeProvider->expects($this->never())
			->method('verifyChallenge')
			->with($this->user, $challenge);
		$this->session->expects($this->never())
			->method('remove');

		$this->assertFalse($this->manager->verifyChallenge('dontexist', $this->user, $challenge));
	}

	public function testVerifyInvalidChallenge() {
		$this->prepareProviders();

		$challenge = 'dontpassme';
		$this->fakeProvider->expects($this->once())
			->method('verifyChallenge')
			->with($this->user, $challenge)
			->will($this->returnValue(false));
		$this->session->expects($this->never())
			->method('remove');

		$this->assertFalse($this->manager->verifyChallenge('email', $this->user, $challenge));
	}

	public function testNeedsSecondFactor() {
		$this->session->expects($this->once())
			->method('exists')
			->with('two_factor_auth_uid')
			->will($this->returnValue(false));

		$this->assertFalse($this->manager->needsSecondFactor());
	}

	public function testPrepareTwoFactorLogin() {
		$this->user->expects($this->once())
			->method('getUID')
			->will($this->returnValue('ferdinand'));

		$this->session->expects($this->once())
			->method('set')
			->with('two_factor_auth_uid', 'ferdinand');

		$this->manager->prepareTwoFactorLogin($this->user);
	}

	/**
	 * Mit Sitzungstoken: Das Token wird als „zweiter Faktor offen“ vermerkt,
	 * der Vermerk eines Tokens, das es nicht mehr gibt, verschwindet.
	 */
	public function testPrepareTwoFactorLoginMarksSessionToken() {
		$this->user->method('getUID')->willReturn('ferdinand');
		$this->session->method('getId')->willReturn('sitzung');
		$sessionToken = $this->createMock(IToken::class);
		$sessionToken->method('getId')->willReturn(42);
		$otherToken = $this->createMock(IToken::class);
		$otherToken->method('getId')->willReturn(7);
		$tokenProvider = $this->createMock(TokenProvider::class);
		$tokenProvider->method('getToken')->with('sitzung')->willReturn($sessionToken);
		$tokenProvider->method('getTokenByUser')->willReturn([$sessionToken, $otherToken]);
		$manager = new Manager($this->appManager, $this->session, $this->groupManager, $this->config, $this->request, $this->logger, $tokenProvider, $this->throttler);

		$this->session->expects($this->once())->method('set')->with('two_factor_auth_uid', 'ferdinand');
		$this->config->expects($this->once())->method('setUserValue')
			->with('ferdinand', Manager::PENDING_TOKEN_APP, '42', $this->isType('string'));
		$this->config->method('getUserKeys')->with('ferdinand', Manager::PENDING_TOKEN_APP)->willReturn(['42', '7', '99']);
		$this->config->expects($this->once())->method('deleteUserValue')
			->with('ferdinand', Manager::PENDING_TOKEN_APP, '99');

		$manager->prepareTwoFactorLogin($this->user);
	}

	public function testVerifyChallengeClearsPendingSessionToken() {
		$this->user->method('getUID')->willReturn('ferdinand');
		$this->session->method('getId')->willReturn('sitzung');
		$sessionToken = $this->createMock(IToken::class);
		$sessionToken->method('getId')->willReturn(42);
		$tokenProvider = $this->createMock(TokenProvider::class);
		$tokenProvider->method('getToken')->with('sitzung')->willReturn($sessionToken);
		$manager = $this->getMockBuilder(Manager::class)
			->setConstructorArgs([$this->appManager, $this->session, $this->groupManager, $this->config, $this->request, $this->logger, $tokenProvider, $this->throttler])
			->setMethods(['loadTwoFactorApp'])
			->getMock();
		$this->manager = $manager;
		$this->prepareProviders();
		$this->fakeProvider->method('verifyChallenge')->willReturn(true);

		$this->config->expects($this->once())->method('deleteUserValue')
			->with('ferdinand', Manager::PENDING_TOKEN_APP, '42');

		$this->assertTrue($manager->verifyChallenge('email', $this->user, 'passme'));
	}

	public function testIsTokenPendingSecondFactor() {
		$token = $this->createMock(IToken::class);
		$token->method('getUID')->willReturn('ferdinand');
		$token->method('getId')->willReturn(42);
		$this->config->method('getUserValue')
			->willReturnMap([
				['ferdinand', Manager::PENDING_TOKEN_APP, '42', null, '1700000000'],
			]);

		$this->assertTrue($this->manager->isTokenPendingSecondFactor($token));
		$this->assertFalse(Manager::isPendingInConfig($this->config, 'ferdinand', 43));
		$this->assertFalse(Manager::isPendingInConfig($this->config, 'ferdinand', null));
	}

	public function testVerifyChallengeCountsWrongCode() {
		$this->prepareProviders();
		$this->user->method('getUID')->willReturn('ferdinand');
		$this->request->method('getRemoteAddress')->willReturn('192.0.2.7');
		$this->fakeProvider->method('verifyChallenge')->willReturn(false);

		$this->throttler->expects($this->once())->method('registerAttempt')
			->with('2fa', '192.0.2.7', 'ferdinand');

		$this->assertFalse($this->manager->verifyChallenge('email', $this->user, '000000'));
	}

	/**
	 * Läuft die Bremse (hier die über alle Adressen), wird der Code gar nicht
	 * erst geprüft.
	 */
	public function testVerifyChallengeRefusedWhileThrottled() {
		$this->prepareProviders();
		$this->user->method('getUID')->willReturn('ferdinand');
		$this->request->method('getRemoteAddress')->willReturn('192.0.2.7');
		$this->throttler->method('getRetryAfter')->willReturn(0);
		$this->throttler->method('getRetryAfterForIdentifier')->with('2fa', 'ferdinand')->willReturn(40);
		$this->fakeProvider->expects($this->never())->method('verifyChallenge');

		$this->expectException(TooManyAttemptsException::class);
		$this->manager->verifyChallenge('email', $this->user, '123456');
	}
}
