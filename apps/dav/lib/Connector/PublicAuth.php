<?php
/**
 * @author Björn Schießle <bjoern@schiessle.org>
 * @author Lukas Reschke <lukas@statuscode.ch>
 * @author Morris Jobke <hey@morrisjobke.de>
 * @author Robin Appelman <icewind@owncloud.com>
 * @author Roeland Jago Douma <rullzer@owncloud.com>
 * @author Thomas Müller <thomas.mueller@tmit.eu>
 * @author Vincent Petry <pvince81@owncloud.com>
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

namespace OCA\DAV\Connector;

use OCA\DAV\Exception\TooManyRequests;
use OCO\Security\Bruteforce\TooManyAttemptsException;
use OCP\IRequest;
use OCP\ISession;
use OCP\Share\Exceptions\ShareNotFound;
use OCP\Share\IManager;
use Sabre\DAV\Auth\Backend\AbstractBasic;

/**
 * Class PublicAuth
 *
 * @package OCA\DAV\Connector
 */
class PublicAuth extends AbstractBasic {
	/** @var \OCP\Share\IShare */
	private $share;

	/** @var IManager */
	private $shareManager;

	/** @var ISession */
	private $session;

	/** @var IRequest */
	private $request;

	/**
	 * @param IRequest $request
	 * @param IManager $shareManager
	 * @param ISession $session
	 */
	public function __construct(
		IRequest $request,
		IManager $shareManager,
		ISession $session
	) {
		$this->request = $request;
		$this->shareManager = $shareManager;
		$this->session = $session;

		// setup realm
		$defaults = new \OC_Defaults();
		$this->realm = $defaults->getName();
	}

	/**
	 * Prueft das Linkkennwort und uebersetzt die Abweisung der Bremse.
	 *
	 * Die Bremse wirft, statt einen Arbeitsprozess schlafen zu legen (siehe
	 * OCO\Security\Bruteforce\Throttler::rejectIfThrottled). Hier wird daraus
	 * ein 429 mit Retry-After: ein WebDAV-Client, der stattdessen 401 saehe,
	 * hielte seine Zugangsdaten fuer falsch und fragte den Menschen - obwohl
	 * er nur zu frueh dran ist.
	 *
	 * @param \OCP\Share\IShare $share
	 * @param string $password
	 * @return bool
	 * @throws TooManyRequests
	 */
	private function checkSharePassword($share, $password) {
		try {
			return $this->shareManager->checkPassword($share, $password);
		} catch (TooManyAttemptsException $e) {
			\OC::$server->getLogger()->debug(
				'PublicAuth: rejected, brute force cooldown is running',
				['app' => 'dav']
			);
			throw new TooManyRequests($e->getRetryAfter());
		}
	}

	/**
	 * Validates a username and password
	 *
	 * This method should return true or false depending on if login
	 * succeeded.
	 *
	 * @param string $username
	 * @param string $password
	 *
	 * @return bool
	 * @throws \Sabre\DAV\Exception\NotAuthenticated
	 */
	protected function validateUserPass($username, $password) {
		try {
			$share = $this->shareManager->getShareByToken($username);
		} catch (ShareNotFound $e) {
			\OC::$server->getLogger()->error("PublicAuth: share for found $username");
			return false;
		}

		$this->share = $share;

		\OC_User::setIncognitoMode(true);

		// check if the share is password protected
		if ($share->getPassword() !== null) {
			if ($share->getShareType() === \OCP\Share::SHARE_TYPE_LINK) {
				if ($this->session->exists('public_link_authenticated')
					&& $this->session->get('public_link_authenticated') === (string)$share->getId()) {
					return true;
				} elseif ($this->checkSharePassword($share, $password)) {
					return true;
				} else {
					if (\in_array('XMLHttpRequest', \explode(',', $this->request->getHeader('X-Requested-With') ?? ''), true)) {
						// do not re-authenticate over ajax, use dummy auth name to prevent browser popup
						\http_response_code(401);
						\header('WWW-Authenticate', 'DummyBasic realm="' . $this->realm . '"');
						throw new \Sabre\DAV\Exception\NotAuthenticated('Cannot authenticate over ajax calls');
					}
					return false;
				}
			} elseif ($share->getShareType() === \OCP\Share::SHARE_TYPE_REMOTE) {
				return true;
			} else {
				return false;
			}
		} else {
			return true;
		}
	}

	/**
	 * @return \OCP\Share\IShare
	 */
	public function getShare() {
		return $this->share;
	}
}
