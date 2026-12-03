<?php
/**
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

namespace OC\Core\Controller;

use OC\Session\CryptoWrapper;
use OC\Session\Memory;
use OC\User\Session;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\JSONResponse;
use OCP\BackgroundJob\IJobList;
use OCP\IConfig;
use OCP\IRequest;
use OCP\ILogger;

class CronController extends Controller {
	/** @var IConfig */
	private $config;
	/** @var ILogger */
	private $logger;
	/** @var IJobList */
	private $jobList;
	/** @var Session */
	private $userSession;
	/** @var CryptoWrapper */
	private $cryptoWrapper;

	/**
	 * CronController constructor.
	 *
	 * @param string $appName
	 * @param IRequest $request
	 * @param IConfig $config
	 * @param ILogger $logger
	 * @param IJobList $jobList
	 * @param Session $userSession
	 * @param CryptoWrapper $cryptoWrapper
	 */
	public function __construct(
		$appName,
		IRequest $request,
		IConfig $config,
		ILogger $logger,
		IJobList $jobList,
		Session $userSession,
		CryptoWrapper $cryptoWrapper
	) {
		parent::__construct($appName, $request);
		$this->config = $config;
		$this->logger = $logger;
		$this->jobList = $jobList;
		$this->userSession = $userSession;
		$this->cryptoWrapper = $cryptoWrapper;
	}

	/**
	 * @PublicPage
	 * @NoCSRFRequired
	 *
	 * @return JSONResponse
	 * @throws \Exception
	 */
	public function run(): JSONResponse {
		// Exit if background jobs are disabled!
		$appMode = $this->config->getAppValue('core', 'backgroundjobs_mode', 'ajax');
		if ($appMode === 'none') {
			return new JSONResponse(['data' => ['message' => 'Background jobs disabled!']]);
		}

		// We call cron.php from some website
		if ($appMode === 'cron') {
			return new JSONResponse(['data' => ['message' => 'Background jobs are using system cron!']]);
		}

		// Work and success :-)
		$this->detachFromRequest();
		$job = $this->jobList->getNext();
		if ($job !== null) {
			$job->execute($this->jobList, $this->logger);
			$this->jobList->setLastJob($job);
		}

		// Log the successful cron execution
		if ($this->config->getSystemValue('cron_log', true)) {
			$this->config->setAppValue('core', 'lastcron', \time());
		}

		return new JSONResponse();
	}

	/**
	 * Trennt die Aufgabe von der Anfrage, die sie angestoßen hat.
	 *
	 * Im Web-Cron läuft die Aufgabe in der Anfrage eines Browsers, meist der
	 * eines angemeldeten Kontos. Aufgaben wechseln für ihre Arbeit das Konto
	 * (IUserSession::setUser(), etwa die Hintergrundprüfung des Virenscanners
	 * und die Aufbewahrung) oder melden ab. Davon darf nichts die Sitzung des
	 * Browsers erreichen, und die Aufgabe soll auch nicht mit dessen Konto und
	 * Dateisystem beginnen: Sie bekommt wie früher in cron.php eine eigene,
	 * leere Sitzung im Speicher und läuft ohne Konto - so wie unter
	 * „occ system:cron“.
	 */
	private function detachFromRequest(): void {
		// setSession() schließt dabei die Sitzung des Browsers.
		$this->userSession->setSession($this->cryptoWrapper->wrapSession(new Memory()));
		\OC_Util::tearDownFS();
	}
}
