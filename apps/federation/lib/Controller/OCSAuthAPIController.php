<?php
/**
 * @author Björn Schießle <bjoern@schiessle.org>
 * @author Lukas Reschke <lukas@statuscode.ch>
 * @author Robin Appelman <icewind@owncloud.com>
 * @author Roeland Jago Douma <rullzer@owncloud.com>
 * @author Roeland Jago Douma <rullzer@users.noreply.github.com>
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
 * Modified by BW-Tech GmbH on 2026-12-26.
 * Changes:
 *   - requestSharedSecret: keep the own exchange, ignore an empty own token, slow down callers
 *   - close the open items from the v11.0.0 security delta
 */

namespace OCA\Federation\Controller;

use Exception;
use OCA\Federation\DbHandler;
use OCA\Federation\TrustedServers;
use OCO\Security\Bruteforce\Throttler;
use OCP\AppFramework\Http;
use OCP\AppFramework\OCSController;
use OCP\BackgroundJob\IJobList;
use OCP\ILogger;
use OCP\IRequest;
use OCP\Security\ISecureRandom;

/**
 * Class OCSAuthAPIController
 *
 * OCS API end-points to exchange shared secret between two connected ownClouds
 *
 * @package OCA\Federation\Controller
 */
class OCSAuthAPIController extends OCSController {
	/** Aktion, unter der die Bremse die Aufrufe von requestSharedSecret() zählt */
	private const THROTTLE_ACTION = 'trusted_server_request';

	/** @var ISecureRandom  */
	private $secureRandom;

	/** @var IJobList */
	private $jobList;

	/** @var TrustedServers */
	private $trustedServers;

	/** @var DbHandler */
	private $dbHandler;

	/** @var ILogger */
	private $logger;

	/** @var Throttler */
	private $throttler;

	/**
	 * OCSAuthAPI constructor.
	 *
	 * @param string $appName
	 * @param IRequest $request
	 * @param ISecureRandom $secureRandom
	 * @param IJobList $jobList
	 * @param TrustedServers $trustedServers
	 * @param DbHandler $dbHandler
	 * @param ILogger $logger
	 * @param Throttler $throttler
	 */
	public function __construct(
		$appName,
		IRequest $request,
		ISecureRandom $secureRandom,
		IJobList $jobList,
		TrustedServers $trustedServers,
		DbHandler $dbHandler,
		ILogger $logger,
		Throttler $throttler
	) {
		parent::__construct($appName, $request);

		$this->secureRandom = $secureRandom;
		$this->jobList = $jobList;
		$this->trustedServers = $trustedServers;
		$this->dbHandler = $dbHandler;
		$this->logger = $logger;
		$this->throttler = $throttler;
	}

	/**
	 * @NoCSRFRequired
	 * @PublicPage
	 *
	 * request received to ask remote server for a shared secret
	 *
	 * @param string $url
	 * @param string $token
	 * @return array()
	 */
	public function requestSharedSecret($url, $token) {
		// Der Endpunkt verlangt keine Anmeldung, und jeder Aufruf mit einem neuen
		// Token legt einen Hintergrundjob an. Gezählt wird deshalb jeder Aufruf.
		// Ein gebremster Server versucht es mit dem nächsten Lauf seines
		// Hintergrundjobs wieder.
		$ip = $this->request->getRemoteAddress();
		if ($this->throttler->getRetryAfter(self::THROTTLE_ACTION, $ip, $url) > 0) {
			return ['statuscode' => Http::STATUS_TOO_MANY_REQUESTS];
		}
		$this->throttler->registerAttempt(self::THROTTLE_ACTION, $ip, $url);

		if ($this->trustedServers->isTrustedServer($url) === false) {
			$this->logger->error('remote server not trusted (' . $url . ') while requesting shared secret', ['app' => 'federation']);
			return ['statuscode' => Http::STATUS_FORBIDDEN];
		}

		// Ohne Token kann der Austausch nie gelingen, siehe isValidToken().
		if ($token === null || $token === '') {
			return ['statuscode' => Http::STATUS_FORBIDDEN];
		}

		// if both server initiated the exchange of the shared secret the greater
		// token wins
		//
		// SEC-22: Verglichen werden die SHA-256-Hashes, nicht die Tokens selbst.
		// Ein Vergleich der Klartexte macht die Antwort zu einem Orakel ueber die
		// lexikographische Ordnung: ein unauthentifizierter Aufrufer kann den
		// gespeicherten Token damit per Binaersuche in wenigen Dutzend Requests
		// rekonstruieren. Ueber die Hashes bleibt das Tiebreaking deterministisch,
		// verraet aber nichts mehr ueber den Klartext.
		//
		// Ein leeres eigenes Token heißt: Hier ist kein Austausch offen. Es darf
		// nicht mitverglichen werden, denn der Hash der leeren Zeichenkette ist
		// größer als die meisten anderen. Trugen die Verwalter ihre Server
		// nacheinander ein, wies der erste den zweiten deshalb fast immer ab.
		$localToken = $this->dbHandler->getToken($url);
		if ($localToken !== '' && \strcmp(\hash('sha256', $localToken), \hash('sha256', $token)) > 0) {
			$this->logger->info(
				'remote server (' . $url . ') presented lower token. We will initiate the exchange of the shared secret.',
				['app' => 'federation']
			);
			return ['statuscode' => Http::STATUS_FORBIDDEN];
		}

		// Der eigene Austausch bleibt offen, bis das Geheimnis da ist
		// (GetSharedSecret): Ob der Aufruf wirklich vom genannten Server kommt,
		// zeigt sich erst, wenn dieser das Token annimmt. Früher brach ein fremder
		// Aufruf den Austausch hier ab.
		$this->jobList->add(
			'OCA\Federation\BackgroundJob\GetSharedSecret',
			[
				'url' => $url,
				'token' => $token,
			]
		);

		return ['statuscode' => Http::STATUS_OK];
	}

	/**
	 * @NoCSRFRequired
	 * @PublicPage
	 *
	 * create shared secret and return it
	 *
	 * @param string $url
	 * @param string $token
	 * @return array
	 */
	public function getSharedSecret($url, $token) {
		if ($this->trustedServers->isTrustedServer($url) === false) {
			$this->logger->error('remote server not trusted (' . $url . ') while getting shared secret', ['app' => 'federation']);
			return ['statuscode' => Http::STATUS_FORBIDDEN];
		}

		if ($this->isValidToken($url, $token) === false) {
			// SEC-23: Weder der uebermittelte noch der erwartete Token gehoeren
			// ins Log. Der Endpunkt ist oeffentlich, ein Angreifer kann diesen
			// Eintrag also beliebig oft erzeugen - und wer das Log liest
			// (Admins, Log-Aggregation, Support-Dumps) haette danach den
			// gueltigen Federation-Token im Klartext.
			$this->logger->error(
				'remote server (' . $url . ') didn\'t send a valid token while getting shared secret',
				['app' => 'federation']
			);
			return ['statuscode' => Http::STATUS_FORBIDDEN];
		}

		$sharedSecret = $this->secureRandom->generate(32);

		$this->trustedServers->addSharedSecret($url, $sharedSecret);
		// reset token after the exchange of the shared secret was successful
		$this->dbHandler->addToken($url, '');

		return ['statuscode' => Http::STATUS_OK,
			'data' => ['sharedSecret' => $sharedSecret]];
	}

	/**
	 * @note method is public for testing purposes
	 * @param string|null $url
	 * @param string|null $token
	 * @return bool
	 * @throws Exception
	 */
	public function isValidToken(?string $url, ?string $token): bool {
		if ($token === '' || $token === null) {
			return false;
		}
		$storedToken = $this->dbHandler->getToken($url);
		if ($storedToken === '' || $storedToken === null) {
			return false;
		}
		return \hash_equals($storedToken, $token);
	}
}
