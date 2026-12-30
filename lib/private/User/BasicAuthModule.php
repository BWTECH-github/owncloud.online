<?php
/**
 * @author Jörn Friedrich Dreyer <jfd@butonic.de>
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
 * Modified by BW-Tech GmbH on 2026-12-30.
 * Changes:
 *   - do not count a login with the mail address as a failed attempt
 */

namespace OC\User;

use OCP\AppFramework\Utility\ITimeFactory;
use OCP\Authentication\IAuthModule;
use OCP\IConfig;
use OCP\ILogger;
use OCP\IRequest;
use OCP\ISession;
use OCP\IUser;
use OCO\Security\Bruteforce\TooManyAttemptsException;

class BasicAuthModule implements IAuthModule {
	/**
	 * Routen, an denen HTTP-Basic keinen Benutzer, sondern einen OAuth2-Client
	 * ausweist (Kennung und Geheimnis des Clients, RFC 6749, Abschnitt 2.3.1).
	 * Verglichen wird mit getRawPathInfo() – demselben Pfad, nach dem der Router
	 * die Anfrage zuteilt – und nur für POST, die einzige Methode der Route.
	 */
	private const CLIENT_AUTHENTICATION_ROUTES = [
		'/apps/oauth2/api/v1/token',
	];

	/** @var IConfig */
	private $config;
	/** @var ILogger */
	private $logger;
	/** @var Manager */
	private $manager;
	/** @var ISession */
	private $session;
	/** @var ITimeFactory */
	private $timeFactory;

	public function __construct(IConfig $config, ILogger $logger, Manager $manager, ISession $session, ITimeFactory $timeFactory) {
		$this->config = $config;
		$this->logger = $logger;
		$this->manager = $manager;
		$this->session = $session;
		$this->timeFactory = $timeFactory;
	}

	/**
	 * @inheritdoc
	 */
	public function auth(IRequest $request) {
		try {
			return $this->authenticate($request);
		} catch (TooManyAttemptsException $e) {
			// Die Bremse weist ab, statt einen Arbeitsprozess schlafen zu legen
			// (siehe OCO\Security\Bruteforce\Throttler::rejectIfThrottled).
			// Basic-Auth ist ein Protokollpfad ohne Seite, auf der eine
			// Wartezeit stehen koennte - hier wird deshalb wie bei einem
			// falschen Kennwort abgewiesen. Entscheidend ist, dass die Antwort
			// SOFORT kommt und kein FPM-Arbeiter belegt bleibt.
			$this->logger->debug(
				'Basic auth rejected, brute force cooldown is running: ' . $e->getMessage(),
				['app' => __METHOD__]
			);
			throw new \Exception('Invalid credentials');
		}
	}

	/**
	 * Der eigentliche Rumpf von auth(); ausgelagert, damit die Ausnahme der
	 * Bremse an genau einer Stelle behandelt wird.
	 *
	 * @param IRequest $request
	 * @return IUser|null
	 * @throws TooManyAttemptsException
	 */
	private function authenticate(IRequest $request) {
		if (!isset($request->server['PHP_AUTH_USER'], $request->server['PHP_AUTH_PW'])) {
			return null;
		}
		if ($this->isClientAuthentication($request)) {
			// Keine Benutzeranmeldung: der Token-Endpunkt prüft die Client-Daten
			// selbst. Als Anmeldung gewertet, stand bei jeder Token-Erneuerung
			// „Login failed“ im Protokoll, die Bremse gegen Passwort-Raten zählte
			// den Client mit (und verzögerte danach auch echte Anmeldungen von
			// derselben Adresse), und eine mitgeschickte Sitzung wurde beendet.
			return null;
		}
		if ($this->session->exists('app_password')) {
			return null;
		}
		$authUser = $request->server['PHP_AUTH_USER'];
		$authPass = $request->server['PHP_AUTH_PW'];
		if ($authUser === '' || $authPass === '') {
			return null;
		}

		// only check password periodically, otherwise we will be hammering
		// external systems like ldap.
		// FIXME ignore session for dav endpoint / only create session on web login
		$now = $this->timeFactory->getTime();

		if (!self::isPasswordCheckDue($this->session, $this->config, $now)) {
			// Checked performed recently, nothing to do now
			$userId = $this->session->get('user_id');
			if ($userId === null || $userId === '') {
				throw new \UnexpectedValueException('Empty user_id in session!');
			}
			$user = $this->manager->get($userId);
		} else {
			// check uid and password
			$user = $this->manager->checkPassword($authUser, $authPass, false);
			if ($user instanceof IUser) {
				// only update timeout on success
				$this->session->set('last_check_timeout', $now);
				return $user;
			}
			$this->logger->debug("Invalid password for username $authUser, trying as email.", ['app' => __METHOD__]);
			// check email and password
			$users = $this->manager->getByEmail($authUser);
			$count = \count($users);
			if ($count === 1) {
				$user = $this->manager->checkPassword($users[0]->getUID(), $authPass);
				if ($user instanceof IUser) {
					// only update timeout on success
					$this->session->set('last_check_timeout', $now);
				}
			} elseif ($count > 1) {
				$this->logger->debug(
					'Multiple users {users} for email {authUser}, not logging in',
					[
						'app' => __METHOD__,
						'authUser' => $authUser,
						'users' => \array_map(
							function (IUser $user) {
								return $user->getUID();
							},
							$users
						)
					]
				);
			}
			if (!$user instanceof IUser) {
				$this->manager->countFailedLogin($authUser);
			}
		}

		if ($user instanceof IUser) {
			return $user;
		}
		throw new \Exception('Invalid credentials');
	}

	/**
	 * Ist für diese Sitzung die nächste Kennwortprüfung fällig? Bis dahin liest
	 * auth() nur die Sitzung, damit externe Systeme wie LDAP nicht bei jeder
	 * Anfrage gefragt werden (Abstand: App-Wert core/last_check_timeout, Minuten).
	 *
	 * @param ISession $session
	 * @param IConfig $config
	 * @param int $now
	 * @return bool
	 */
	public static function isPasswordCheckDue(ISession $session, IConfig $config, $now) {
		$lastCheck = $session->exists('last_check_timeout') ? $session->get('last_check_timeout') : 0;
		$lastCheckTimeout = (int)$config->getAppValue('core', 'last_check_timeout', 5);
		return $lastCheck <= $now - 60 * $lastCheckTimeout;
	}

	/**
	 * Weist HTTP-Basic in dieser Anfrage einen OAuth2-Client statt eines Benutzers aus?
	 *
	 * @param IRequest $request
	 * @return bool
	 */
	private function isClientAuthentication(IRequest $request) {
		if ($request->getMethod() !== 'POST') {
			return false;
		}
		try {
			$path = $request->getRawPathInfo();
		} catch (\Exception $e) {
			// Pfad nicht bestimmbar: dann teilt auch der Router die Anfrage nicht
			// dem Token-Endpunkt zu, HTTP-Basic bleibt eine Benutzeranmeldung.
			return false;
		}
		return \in_array($path, self::CLIENT_AUTHENTICATION_ROUTES, true);
	}

	/**
	 * @inheritdoc
	 */
	public function getUserPassword(IRequest $request) {
		if (empty($request->server['PHP_AUTH_USER']) || empty($request->server['PHP_AUTH_PW'])) {
			return '';
		}

		return $request->server['PHP_AUTH_PW'];
	}
}
