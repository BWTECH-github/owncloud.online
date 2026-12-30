<?php
/**
 * @author Christoph Wurst <christoph@owncloud.com>
 * @author Joas Schilling <coding@schilljs.com>
 * @author Lukas Reschke <lukas@statuscode.ch>
 * @author Semih Serhat Karakaya <karakayasemi@itu.edu.tr>
 * @author Thomas Müller <thomas.mueller@tmit.eu>
 *
 * @copyright Copyright (c) 2018, ownCloud GmbH
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-12-30.
 * Changes:
 *   - fix(security): show the password reset link uniformly on the login form
 *   - do not count a login with the mail address as a failed attempt
 *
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

namespace OC\Core\Controller;

use OC\Authentication\TwoFactorAuth\Manager;
use OC\User\LoginException;
use OC\User\Session;
use OCO\Security\Bruteforce\Throttler;
use OC_App;
use OC_Util;
use OC_User;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\RedirectResponse;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\License\ILicenseManager;
use OCP\IConfig;
use OCP\IRequest;
use OCP\ISession;
use OCP\IURLGenerator;
use OCP\IUser;
use OCP\IUserManager;
use Symfony\Component\EventDispatcher\GenericEvent;

class LoginController extends Controller {
	/** @var IUserManager */
	private $userManager;

	/** @var IConfig */
	private $config;

	/** @var ISession */
	private $session;

	/** @var Session */
	private $userSession;

	/** @var IURLGenerator */
	private $urlGenerator;

	/** @var Manager */
	private $twoFactorManager;

	/** @var ILicenseManager */
	private $licenseManager;

	/** @var Throttler|null */
	private $throttler;

	/**
	 * @param string $appName
	 * @param IRequest $request
	 * @param IUserManager $userManager
	 * @param IConfig $config
	 * @param ISession $session
	 * @param Session $userSession
	 * @param IURLGenerator $urlGenerator
	 * @param Manager $twoFactorManager
	 * @param ILicenseManager $licenseManager
	 * @param Throttler|null $throttler optional so existing callers and tests
	 *                                  that construct with the previous nine
	 *                                  arguments keep working; resolved from
	 *                                  the server container when omitted
	 */
	public function __construct(
		$appName,
		IRequest $request,
		IUserManager $userManager,
		IConfig $config,
		ISession $session,
		Session $userSession,
		IURLGenerator $urlGenerator,
		Manager $twoFactorManager,
		ILicenseManager $licenseManager,
		?Throttler $throttler = null
	) {
		parent::__construct($appName, $request);
		$this->userManager = $userManager;
		$this->config = $config;
		$this->session = $session;
		$this->userSession = $userSession;
		$this->urlGenerator = $urlGenerator;
		$this->twoFactorManager = $twoFactorManager;
		$this->licenseManager = $licenseManager;
		$this->throttler = $throttler;
	}

	/**
	 * Seconds left of the brute-force cooldown for this caller, or 0 if they may
	 * try now.
	 *
	 * The throttle must never be able to take the login page down with it, so a
	 * container or storage failure here means "no cooldown known" rather than an
	 * error page - the same fail-open stance the Throttler itself takes.
	 *
	 * @param mixed $loginName the name as submitted, never resolved against the
	 *                         user backend: the cooldown is keyed on the remote
	 *                         address and the raw input, so it reveals nothing
	 *                         about whether an account exists. Not declared as
	 *                         string because tryLogin() is also reached with a
	 *                         user object; anything that is not a plain scalar
	 *                         falls back to the origin-wide dimensions rather
	 *                         than being cast (which would throw).
	 * @return int
	 */
	/**
	 * Prueft den in der Konfiguration hinterlegten Verweis "Passwort vergessen".
	 *
	 * Der Wert kommt aus 'lost_password_link' und landet im href dreier Verweise
	 * auf der Anmeldeseite. Die Ausgabe wird zwar maskiert, das schuetzt aber
	 * nur das Attribut, nicht das Schema: 'javascript:…' bliebe erhalten und
	 * liefe beim Klick - auf der einzigen Seite, die jeder ohne Anmeldung
	 * erreicht. Zugelassen sind darum nur http, https, mailto und Verweise
	 * innerhalb der Instanz. Alles andere gilt als nicht gesetzt.
	 *
	 * Nur Zeichenketten koennen ein Schema tragen; alles andere (etwa der
	 * Rueckfallwert false) geht unveraendert zurueck und wird bei der Ausgabe
	 * ohnehin zu nichts.
	 *
	 * @param mixed $link
	 * @return mixed
	 */
	private function sanitizeResetPasswordLink($link) {
		if (!\is_string($link)) {
			return $link;
		}
		if (\trim($link) === '') {
			return '';
		}
		$wert = \trim($link);

		// Eigener Pfad oder Anker - kein Schema, also nichts zu pruefen.
		if ($wert[0] === '/' || $wert[0] === '#') {
			return $wert;
		}

		$schema = \parse_url($wert, PHP_URL_SCHEME);
		if ($schema === null || $schema === false) {
			// Relativer Verweis ohne fuehrenden Schraegstrich.
			return $wert;
		}

		return \in_array(\strtolower($schema), ['http', 'https', 'mailto'], true) ? $wert : '';
	}

	/**
	 * Anfrageparameter, die als Zeichenkette gedacht sind, können als Array
	 * ankommen: ?redirect_url[]=x oder user[]=x im Formular. \urldecode(),
	 * \strpos() und \trim() brechen daran mit einem TypeError ab, die Seite
	 * endete mit HTTP 500. Ein Array gilt deshalb wie ein fehlender Parameter.
	 *
	 * @param mixed $value
	 * @return mixed null statt eines Arrays, sonst der Wert unverändert
	 */
	private static function arrayAsMissing($value) {
		return \is_array($value) ? null : $value;
	}

	private function getLoginRetryAfter($loginName) {
		$name = \is_scalar($loginName) ? (string)$loginName : '';

		/*
		 * Erst fragen, ob eine App die Richtlinie stellt. Die App
		 * 'brute_force_protection' bringt eine eigene, vom Administrator
		 * einstellbare Sperre mit; liefe die Bremse hier daneben weiter, gaeben
		 * beide dieselbe Anmeldung unterschiedlich lange frei und der Nutzer
		 * bekaeme zwei sich widersprechende Angaben. Antwortet ein Zuhoerer, gilt
		 * allein seine Zahl - unsere eigene Bremse bleibt dann aussen vor.
		 */
		try {
			$frage = new GenericEvent(null, [
				'login' => $name,
				'ip' => $this->request->getRemoteAddress(),
				'retryAfter' => 0,
				'handled' => false,
			]);
			\OC::$server->getEventDispatcher()->dispatch($frage, 'user.login.throttlequery');
			if ($frage->getArgument('handled') === true) {
				return \max(0, (int)$frage->getArgument('retryAfter'));
			}
		} catch (\Throwable $e) {
			// Ein Fehler im Zuhoerer darf die Anmeldung nicht verhindern; es
			// greift dann die eigene Bremse unten.
		}

		try {
			if ($this->throttler === null) {
				$this->throttler = \OC::$server->query(Throttler::class);
			}
			return $this->throttler->getRetryAfter(
				'login',
				$this->request->getRemoteAddress(),
				$name
			);
		} catch (\Throwable $e) {
			return 0;
		}
	}

	/**
	 * @NoAdminRequired
	 * @UseSession
	 *
	 * @return RedirectResponse
	 */
	public function logout() {
		$loginToken = $this->request->getCookie('oc_token');
		$this->userSession->clearRememberMeTokensForLoggedInUser($loginToken);
		$this->userSession->logout();

		return new RedirectResponse($this->urlGenerator->linkToRouteAbsolute('core.login.showLoginForm'));
	}

	/**
	 * @PublicPage
	 * @NoCSRFRequired
	 * @UseSession
	 *
	 * @param string $user
	 * @param string $redirect_url
	 * @param string $remember_login
	 *
	 * @return TemplateResponse|RedirectResponse
	 */
	public function showLoginForm($user, $redirect_url, $remember_login) {
		$user = self::arrayAsMissing($user);
		$redirect_url = self::arrayAsMissing($redirect_url);
		$remember_login = self::arrayAsMissing($remember_login);

		// check if there is apache auth backend available and try to obtain session,
		// if apache backend not registered or failed to login, proceed with show login form
		if ($this->handleApacheAuth()) {
			// apache auth was completed server-side and there is active session,
			// initiate login success redirect on client-side
			//
			// NOTE: as of https://github.com/owncloud/core/pull/31054 to allow alternative login methods
			// one needs to setup https://doc.owncloud.com/server/next/admin_manual/enterprise/user_management/user_auth_shibboleth.html#other-login-mechanisms
			// so that on first login there is no valid apache session, and on click to alternative login from config 'login.alternatives'
			// code reaches handleApacheAuth here after redirect from SSO/SAML provider
			// NOTE: this redirect page is required to correctly preserve session on client, doing redirect using RedirectResponse could cause
			// some apps not being able to load correctly (https://github.com/owncloud/enterprise/issues/5225).
			return new TemplateResponse(
				'core',
				'apacheauthredirect',
				[
					'redirect_url' => $this->getLoginTargetUrl($redirect_url)
				],
				'guest'
			);
		}

		// Der Nutzer ist bereits angemeldet, oder "angemeldet bleiben" meldet
		// ihn gerade wieder an. Er hat dieses Blatt vermutlich von Hand
		// aufgerufen: weiter zum Ziel der Anmeldung.
		if ($this->userSession->isLoggedIn() || $this->userSession->tryRememberMeLogin($this->request)) {
			return new RedirectResponse($this->getLoginTargetUrl($redirect_url));
		}
		
		$parameters = [];
		$loginMessages = $this->session->get('loginMessages');
		$errors = [];
		$messages = [];
		if (\is_array($loginMessages)) {
			list($errors, $messages) = $loginMessages;
		}
		$this->session->remove('loginMessages');
		foreach ($errors as $value) {
			$parameters[$value] = true;
		}

		$parameters['messages'] = $messages;
		if (!empty($redirect_url)) {
			$parameters['redirect_url'] = $redirect_url;
		}

		// The reset link is shown unconditionally. Deriving its visibility from
		// canChangePassword() would make the response for an existing account differ
		// from the response for a non-existing one and thus allow unauthenticated
		// account enumeration (upstream owncloud/core#41586).
		$parameters['canResetPassword'] = true;
		$parameters['resetPasswordLink'] = $this->config->getSystemValue('lost_password_link', '');
		if ($parameters['resetPasswordLink'] === 'disabled') {
			$parameters['canResetPassword'] = false;
		} else {
			$parameters['resetPasswordLink'] = $this->sanitizeResetPasswordLink(
				$parameters['resetPasswordLink']
			);
		}

		$altLogins = OC_App::getAlternativeLogIns();
		$altLogins2 = $this->config->getSystemValue('login.alternatives');
		if (\is_array($altLogins2) && !empty($altLogins2)) {
			$altLogins = \array_merge($altLogins, $altLogins2);
		}
		$parameters['alt_login'] = $altLogins;
		$parameters['rememberLoginAllowed'] = OC_Util::rememberLoginAllowed();
		$parameters['rememberLoginState'] = !empty($remember_login) ? $remember_login : 0;

		// Echo back the submitted login name verbatim and never resolve it against the
		// user backend: resolving it (e.g. uid -> username for LDAP accounts) would echo
		// the canonical spelling for existing accounts and the raw input for unknown
		// ones, which is an enumeration oracle on a plain GET request.
		if ($user !== null && $user !== '') {
			$parameters['loginName'] = $user;
			$parameters['user_autofocus'] = false;
		} else {
			$parameters['loginName'] = '';
			$parameters['user_autofocus'] = true;
		}

		// Tell the user about an active cooldown instead of letting them run into
		// a form that silently refuses them. Also evaluated without a login name:
		// the origin-wide dimensions can be in cooldown before anything is typed,
		// and someone sharing an address with a throttled neighbour deserves an
		// explanation just as much.
		$parameters['throttleRetryAfter'] = $this->getLoginRetryAfter($parameters['loginName']);

		/**
		 * If redirect_url is not empty and remember_login is null and
		 * user not logged in and check if the string
		 * webroot+"/index.php/f/" is in redirect_url then
		 * user is trying to access files for which he needs to login.
		 */

		if (!empty($redirect_url) && ($remember_login === null) &&
			($this->userSession->isLoggedIn() === false) &&
			(\strpos(
				$this->urlGenerator->getAbsoluteURL(\urldecode($redirect_url)),
				$this->urlGenerator->getAbsoluteURL('/index.php/f/')
			) !== false)) {
			$parameters['accessLink'] = true;
		}

		$licenseMessageInfo = $this->licenseManager->getLicenseMessageFor('core');
		// show license message only if there is a license
		$licenseState = $licenseMessageInfo['license_state'];
		if ($licenseState !== ILicenseManager::LICENSE_STATE_MISSING) {
			// license type === 1 implies it's a demo license
			if ($licenseMessageInfo['type'] === 1 ||
				($licenseState !== ILicenseManager::LICENSE_STATE_VALID &&
					$licenseState !== ILicenseManager::LICENSE_STATE_ABOUT_TO_EXPIRE)
			) {
				$parameters['licenseMessage'] = \implode('<br/>', $licenseMessageInfo['translated_message']);
			}
		}

		$parameters['strictLoginEnforced'] = $this->config->getSystemValue('strict_login_enforced', false);

		// start the login flow for auth backends (including alternative logins if registered)
		return new TemplateResponse(
			$this->appName,
			'login',
			$parameters,
			'guest'
		);
	}

	/**
	 * @PublicPage
	 * @UseSession
	 *
	 * @param string $user
	 * @param string $password
	 * @param string $redirect_url
	 * @param string $timezone
	 * @param string $remember_login "1" implies we should remember the login; not present (or null)
	 * implies we shouldn't need to do anything
	 * @return RedirectResponse
	 * @throws \OCP\PreConditionNotMetException
	 * @throws \OC\User\LoginException
	 */
	public function tryLogin($user, $password, $redirect_url, $timezone = null, $remember_login = null) {
		$user = self::arrayAsMissing($user);
		$password = self::arrayAsMissing($password);
		$redirect_url = self::arrayAsMissing($redirect_url);
		$timezone = self::arrayAsMissing($timezone);
		$remember_login = self::arrayAsMissing($remember_login);
		$originalUser = $user;

		// Refuse while the brute-force cooldown is still running, BEFORE spending
		// a credential check on it. The user gets the remaining time; previously
		// the request just slept inside checkPassword() and looked like a hung
		// page. The attempt is deliberately not recorded: charging for a request
		// that was never evaluated would let an attacker extend their own
		// cooldown indefinitely and, worse, let them keep a targeted account in
		// permanent cooldown.
		$retryAfter = $this->getLoginRetryAfter($user);
		if ($retryAfter > 0) {
			$this->session->set('loginMessages', [
				['throttled'], []
			]);
			$args = [];
			if ($user !== null) {
				$args['user'] = $originalUser;
			}
			if (!empty($redirect_url)) {
				$args['redirect_url'] = $redirect_url;
			}
			return new RedirectResponse($this->urlGenerator->linkToRoute('core.login.showLoginForm', $args));
		}

		// Ein deaktiviertes Konto (oder eine App, die die Anmeldung abbricht) wirft eine
		// LoginException. Sie endete als Fehlerseite ohne Formular und ohne Rückweg;
		// jetzt bleibt die Anmeldung stehen und nennt den Grund.
		$loginMessages = [['invalidpassword'], []];
		try {
			$loginResult = $this->userSession->login($user, $password, false);
			// Ohne Namen gibt es keine Adresse zum Nachschlagen - getByEmail() wirft
			// bei leerer Adresse eine InvalidArgumentException, das Absenden ohne
			// Benutzernamen endete mit HTTP 500 statt mit „Falsches Passwort“.
			if ($loginResult !== true && \is_string($user) && \trim($user) !== ''
				&& $this->config->getSystemValue('strict_login_enforced', false) !== true) {
				$users = $this->userManager->getByEmail($user);
				// we only allow login by email if unique
				if (\count($users) === 1) {
					$user = $users[0]->getUID();
					$loginResult = $this->userSession->login($user, $password);
				}
			}
			if ($loginResult !== true) {
				$this->userSession->countFailedLogin($originalUser);
			}
		} catch (LoginException $e) {
			$loginResult = false;
			$loginMessages = [[], [$e->getMessage()]];
		}
		if ($loginResult !== true) {
			$this->session->set('loginMessages', $loginMessages);
			$args = [];
			// Read current user and append if possible - we need to return the unmodified user otherwise we will leak the login name
			if ($user !== null) {
				$args['user'] = $originalUser;
			}
			// keep the redirect url
			if (!empty($redirect_url)) {
				$args['redirect_url'] = $redirect_url;
			}
			return new RedirectResponse($this->urlGenerator->linkToRoute('core.login.showLoginForm', $args));
		}
		/* @var $userObject IUser */
		$userObject = $this->userSession->getUser();
		// TODO: remove password checks from above and let the user session handle failures
		// requires https://github.com/owncloud/core/pull/24616
		$this->userSession->createSessionToken($this->request, $userObject->getUID(), $user, $password);
		// Mit zweitem Faktor entsteht das Dauercookie erst nach bestandener
		// Prüfung (TwoFactorChallengeController::solveChallenge). Vorher wäre es
		// ein Zugang allein mit dem Kennwort: Mit dem Cookie meldet eine neue
		// Sitzung das Konto ohne den zweiten Faktor an.
		$needsSecondFactor = $this->twoFactorManager->isTwoFactorAuthenticated($userObject);
		if ($remember_login) {
			if ($needsSecondFactor) {
				$this->session->set(TwoFactorChallengeController::REMEMBER_LOGIN_KEY, true);
			} else {
				$this->userSession->setNewRememberMeTokenForLoggedInUser();
			}
		}

		// User has successfully logged in, now remove the password reset link, when it is available
		$this->config->deleteUserValue($userObject->getUID(), 'owncloud', 'lostpassword');

		// Die Zone des Browsers, solange niemand unter „Sprache und Region“
		// selbst eine gewählt hat. Bisher überschrieb jede Anmeldung auch die
		// gewählte: Nach dem nächsten Anmelden stand wieder die des Browsers.
		if ($timezone !== null
			&& $this->config->getUserValue($userObject->getUID(), 'core', \OC\DateTimeZone::TIMEZONE_SOURCE_KEY, null) !== \OC\DateTimeZone::TIMEZONE_SOURCE_MANUAL
		) {
			$this->config->setUserValue($userObject->getUID(), 'core', 'timezone', $timezone);
		}

		if ($needsSecondFactor) {
			$this->twoFactorManager->prepareTwoFactorLogin($userObject);
			if ($redirect_url !== null) {
				return new RedirectResponse($this->urlGenerator->linkToRoute('core.TwoFactorChallenge.selectChallenge', [
					'redirect_url' => $redirect_url
				]));
			}
			return new RedirectResponse($this->urlGenerator->linkToRoute('core.TwoFactorChallenge.selectChallenge'));
		}

		// Nach erfolgreicher Anmeldung: zurück auf die Seite, die angefordert
		// wurde - und wenn keine angefordert wurde, auf die Startseite. Ein
		// angefordertes Ziel gilt nur für einen wirklich angemeldeten Nutzer.
		if ($this->userSession->isLoggedIn()) {
			return new RedirectResponse($this->getLoginTargetUrl($redirect_url));
		}

		return new RedirectResponse($this->getDefaultUrl());
	}

	/**
	 * @return boolean|null
	 */
	protected function handleApacheAuth() {
		return OC_User::handleApacheAuth();
	}

	/**
	 * @return string
	 */
	protected function getDefaultUrl() {
		return OC_Util::getDefaultPageUrl();
	}

	/**
	 * Wohin der Nutzer nach erfolgreicher Anmeldung geht: zurück auf die Seite,
	 * die er angefordert hat - und wenn es keine gibt, auf die Startseite.
	 *
	 * Dies ist der einzige Ort, der eine angeforderte Seite auswertet. Welche
	 * Seite die Startseite ist, entscheidet allein OC_Util::getDefaultPageUrl();
	 * hier wird sie nur erfragt.
	 *
	 * @param string|null $redirect_url
	 * @return string
	 */
	protected function getLoginTargetUrl($redirect_url) {
		if ($redirect_url !== null && $redirect_url !== '') {
			$location = $this->urlGenerator->getAbsoluteURL(\urldecode($redirect_url));
			// Ein '@' im Ziel heißt, dass es nicht mehr auf diesen Server zeigt
			// (etwa ?redirect_url=:user@fremde.example). Solche Ziele werden
			// verworfen, sonst wäre die Anmeldung eine Weiterleitung nach
			// draußen.
			if (\strpos($location, '@') === false) {
				return $location;
			}
		}
		return $this->getDefaultUrl();
	}

	/**
	 * @return ISession
	 */
	public function getSession() {
		return $this->session;
	}
}
