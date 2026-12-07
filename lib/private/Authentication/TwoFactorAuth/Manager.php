<?php
/**
 * @author Christoph Wurst <christoph@owncloud.com>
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

namespace OC\Authentication\TwoFactorAuth;

use Exception;
use OC;
use OC\App\AppManager;
use OC\Authentication\Exceptions\InvalidTokenException;
use OC\Authentication\Token\IProvider as TokenProvider;
use OC\Authentication\Token\IToken;
use OC_App;
use OCO\Security\Bruteforce\Throttler;
use OCO\Security\Bruteforce\TooManyAttemptsException;
use OCP\AppFramework\QueryException;
use OCP\Authentication\TwoFactorAuth\IProvider;
use OCP\IConfig;
use OCP\IRequest;
use OCP\ILogger;
use OCP\ISession;
use OCP\IUser;
use OCP\IGroupManager;
use OCP\Session\Exceptions\SessionNotAvailableException;

class Manager {
	public const SESSION_UID_KEY = 'two_factor_auth_uid';

	/**
	 * Vermerk je Konto (oc_preferences, Schlüssel = ID des Sitzungstokens):
	 * Dieses Token gehört zu einer Anmeldung, deren zweiter Faktor noch fehlt.
	 *
	 * Das Sitzungstoken entsteht schon mit dem Kennwort, sein Wert ist die
	 * Sitzungs-ID aus dem Cookie. Ohne Vermerk ließe es sich als Kennwort für
	 * WebDAV/Basic oder als „Authorization: token“ verwenden und gäbe vollen
	 * Zugriff, ohne dass der zweite Faktor je geprüft wurde.
	 */
	public const PENDING_TOKEN_APP = 'login_token_2fa';

	/** Aktion der Bremse für falsche Codes */
	public const THROTTLE_ACTION = '2fa';

	/** @var AppManager */
	private $appManager;

	/** @var ISession */
	private $session;

	/** @var IGroupManager */
	private $groupManager;

	/** @var IConfig */
	private $config;

	/** @var IRequest */
	private $request;

	/** @var ILogger */
	private $logger;

	/** @var TokenProvider|null */
	private $tokenProvider;

	/** @var Throttler|null */
	private $throttler;

	/**
	 * @param AppManager $appManager
	 * @param ISession $session
	 * @param IGroupManager $groupManager
	 * @param IConfig $config
	 * @param IRequest $request
	 * @param ILogger $logger
	 * @param TokenProvider|null $tokenProvider
	 * @param Throttler|null $throttler ohne Angabe beim ersten Gebrauch aus dem Container
	 */
	public function __construct(
		AppManager $appManager,
		ISession $session,
		IGroupManager $groupManager,
		IConfig $config,
		IRequest $request,
		ILogger $logger,
		?TokenProvider $tokenProvider = null,
		?Throttler $throttler = null
	) {
		$this->appManager = $appManager;
		$this->session = $session;
		$this->groupManager = $groupManager;
		$this->config = $config;
		$this->request = $request;
		$this->logger = $logger;
		$this->tokenProvider = $tokenProvider;
		$this->throttler = $throttler;
	}

	/**
	 * Determine whether the user must provide a second factor challenge
	 *
	 * @param IUser $user
	 * @return boolean
	 */
	public function isTwoFactorAuthenticated(IUser $user) {
		if ($this->isTwoFactorEnforcedForUser($user)) {
			return \count($this->getProviders($user)) > 0;
		}
		$twoFactorEnabled = ((int) $this->config->getUserValue($user->getUID(), 'core', 'two_factor_auth_disabled', 0)) === 0;
		return $twoFactorEnabled && \count($this->getProviders($user)) > 0;
	}

	public function isTwoFactorEnforcedForUser(IUser $user) {
		if ($this->config->getAppValue('core', 'enforce_2fa', 'no') !== 'yes') {
			return false;
		}

		$enforce2faExcludedGroups = \json_decode($this->config->getAppValue('core', 'enforce_2fa_excluded_groups', '[]'), true);
		if (!empty($enforce2faExcludedGroups)) {
			foreach ($enforce2faExcludedGroups as $group) {
				if ($this->groupManager->isInGroup($user->getUID(), $group)) {
					return false;
				}
			}
		}
		return true;
	}

	/**
	 * Disable 2FA checks for the given user
	 *
	 * @param IUser $user
	 */
	public function disableTwoFactorAuthentication(IUser $user) {
		$this->config->setUserValue($user->getUID(), 'core', 'two_factor_auth_disabled', 1);
	}

	/**
	 * Enable all 2FA checks for the given user
	 *
	 * @param IUser $user
	 */
	public function enableTwoFactorAuthentication(IUser $user) {
		$this->config->deleteUserValue($user->getUID(), 'core', 'two_factor_auth_disabled');
	}

	/**
	 * Get a 2FA provider by its ID
	 *
	 * @param IUser $user
	 * @param string $challengeProviderId
	 * @return IProvider|null
	 */
	public function getProvider(IUser $user, $challengeProviderId) {
		$providers = $this->getProviders($user);
		return isset($providers[$challengeProviderId]) ? $providers[$challengeProviderId] : null;
	}

	/**
	 * Get the list of 2FA providers for the given user
	 *
	 * @param IUser $user
	 * @return IProvider[]
	 */
	public function getProviders(IUser $user) {
		$allApps = $this->appManager->getEnabledAppsForUser($user);
		$providers = [];

		foreach ($allApps as $appId) {
			$info = $this->appManager->getAppInfo($appId);
			if (isset($info['two-factor-providers'])) {
				$providerClasses = $info['two-factor-providers'];
				foreach ($providerClasses as $class) {
					try {
						$this->loadTwoFactorApp($appId);
						$provider = OC::$server->query($class);
						$providers[$provider->getId()] = $provider;
					} catch (QueryException $exc) {
						// Provider class can not be resolved
						throw new Exception("Could not load two-factor auth provider $class");
					}
				}
			}
		}

		// if 2-factor is enforced, we must not filter out providers that
		// might not be enabled or configured. The providers are expected
		// to handle this problem on their own, usually by allowing
		// configuration (at least partially) in the challenge page.
		if ($this->isTwoFactorEnforcedForUser($user)) {
			return $providers;
		}

		return \array_filter($providers, function ($provider) use ($user) {
			/* @var $provider IProvider */
			return $provider->isTwoFactorAuthEnabledForUser($user);
		});
	}

	/**
	 * Load an app by ID if it has not been loaded yet
	 *
	 * @param string $appId
	 */
	protected function loadTwoFactorApp($appId) {
		if (!OC_App::isAppLoaded($appId)) {
			OC_App::loadApp($appId);
		}
	}

	/**
	 * Verify the given challenge
	 *
	 * Falsche Codes zählt die Bremse je Konto und Adresse und zusätzlich je
	 * Konto über alle Adressen. Sonst ließe sich ein sechsstelliger Code mit
	 * bekanntem Kennwort in beliebig vielen Sitzungen durchprobieren.
	 *
	 * @param string $providerId
	 * @param IUser $user
	 * @param string $challenge
	 * @return boolean
	 * @throws TooManyAttemptsException solange die Bremse für das Konto läuft
	 */
	public function verifyChallenge($providerId, IUser $user, $challenge) {
		$provider = $this->getProvider($user, $providerId);
		if ($provider === null) {
			return false;
		}

		$uid = $user->getUID();
		$ip = $this->request->getRemoteAddress();
		$throttler = $this->getThrottler();
		if ($throttler !== null) {
			$retryAfter = \max(
				$throttler->getRetryAfter(self::THROTTLE_ACTION, $ip, $uid),
				$throttler->getRetryAfterForIdentifier(self::THROTTLE_ACTION, $uid)
			);
			if ($retryAfter > 0) {
				throw new TooManyAttemptsException(self::THROTTLE_ACTION, $retryAfter);
			}
		}

		$result = $provider->verifyChallenge($user, $challenge);
		if ($result) {
			$this->session->remove(self::SESSION_UID_KEY);
			$tokenId = $this->getSessionTokenId();
			if ($tokenId !== null) {
				$this->config->deleteUserValue($uid, self::PENDING_TOKEN_APP, $tokenId);
			}
			if ($throttler !== null) {
				$throttler->resetDelay(self::THROTTLE_ACTION, $ip, $uid);
			}
		} else {
			if ($throttler !== null) {
				$throttler->registerAttempt(self::THROTTLE_ACTION, $ip, $uid);
			}
			$this->logger->warning(
				"Two factor verify failed: '{$user->getUserName()}' (Remote IP: '{$ip}')",
				['app' => 'core']
			);
		}
		return $result;
	}

	/**
	 * Check if the currently logged in user needs to pass 2FA
	 *
	 * @return boolean
	 */
	public function needsSecondFactor() {
		return $this->session->exists(self::SESSION_UID_KEY);
	}

	/**
	 * Prepare the 2FA login (set session value)
	 *
	 * Vermerkt zusätzlich das Sitzungstoken dieser Anmeldung als „zweiter
	 * Faktor offen“ (siehe PENDING_TOKEN_APP) und räumt Vermerke zu Token weg,
	 * die es nicht mehr gibt.
	 *
	 * @param IUser $user
	 */
	public function prepareTwoFactorLogin(IUser $user) {
		$uid = $user->getUID();
		$this->session->set(self::SESSION_UID_KEY, $uid);

		$tokenId = $this->getSessionTokenId();
		if ($tokenId === null) {
			return;
		}
		$this->config->setUserValue($uid, self::PENDING_TOKEN_APP, $tokenId, (string)\time());

		$existing = [];
		foreach ($this->tokenProvider->getTokenByUser($user) as $token) {
			$existing[(string)$token->getId()] = true;
		}
		foreach ($this->config->getUserKeys($uid, self::PENDING_TOKEN_APP) as $key) {
			if ((string)$key !== $tokenId && !isset($existing[(string)$key])) {
				$this->config->deleteUserValue($uid, self::PENDING_TOKEN_APP, $key);
			}
		}
	}

	/**
	 * Gehört das Token zu einer Anmeldung, deren zweiter Faktor noch fehlt?
	 *
	 * @param IToken $token
	 * @return bool
	 */
	public function isTokenPendingSecondFactor(IToken $token) {
		return self::isPendingInConfig($this->config, $token->getUID(), $token->getId());
	}

	/**
	 * Dieselbe Prüfung nur über die Konfiguration, für OC\User\Session (der
	 * Manager lässt sich dort wegen einer zyklischen Abhängigkeit nicht
	 * einsetzen).
	 *
	 * @param IConfig $config
	 * @param string|null $uid
	 * @param int|string|null $tokenId
	 * @return bool
	 */
	public static function isPendingInConfig(IConfig $config, $uid, $tokenId) {
		if ($tokenId === null || (string)$tokenId === '' || !\is_string($uid) || $uid === '') {
			return false;
		}
		return $config->getUserValue($uid, self::PENDING_TOKEN_APP, (string)$tokenId, null) !== null;
	}

	/**
	 * ID des Tokens der laufenden Sitzung, null ohne Sitzung oder Token
	 *
	 * @return string|null
	 */
	private function getSessionTokenId() {
		if ($this->tokenProvider === null) {
			return null;
		}
		try {
			$token = $this->tokenProvider->getToken($this->session->getId());
		} catch (SessionNotAvailableException $e) {
			return null;
		} catch (InvalidTokenException $e) {
			return null;
		}
		if (!$token instanceof IToken) {
			return null;
		}
		$id = $token->getId();
		return ($id === null || (string)$id === '') ? null : (string)$id;
	}

	/**
	 * @return Throttler|null
	 */
	private function getThrottler() {
		if ($this->throttler === null) {
			try {
				$this->throttler = OC::$server->query(Throttler::class);
			} catch (\Throwable $e) {
				return null;
			}
		}
		return $this->throttler;
	}
}
