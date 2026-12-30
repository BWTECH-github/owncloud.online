<?php
/**
 * @author Björn Schießle <bjoern@schiessle.org>
 * @author Joas Schilling <coding@schilljs.com>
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
 *   - do nothing if the own token wins
 *   - check the target if trusted servers are added automatically
 *   - a refused token no longer ends the own exchange
 *   - harden the edges of the v11.0.0 security batch
 *   - close the open items from the v11.0.0 security delta
 *   - PHP 8.4 compatibility and owncloud.online design integration
 */

namespace OCA\Federation\BackgroundJob;

use GuzzleHttp\Exception\ClientException;
use OC\BackgroundJob\Job;
use OC\BackgroundJob\JobList;
use OCA\Federation\DbHandler;
use OCA\Federation\TrustedServers;
use OCP\AppFramework\Http;
use OCP\BackgroundJob\IJobList;
use OCP\Http\Client\IClient;
use OCP\Http\Client\IResponse;
use OCP\ILogger;
use OCP\IURLGenerator;

/**
 * Class GetSharedSecret
 *
 * request shared secret from remote ownCloud
 *
 * @package OCA\Federation\Backgroundjob
 */
class GetSharedSecret extends Job {
	/** @var IClient */
	private $httpClient;

	/** @var IJobList */
	private $jobList;

	/** @var IURLGenerator */
	private $urlGenerator;

	/** @var TrustedServers  */
	private $trustedServers;

	/** @var DbHandler */
	private $dbHandler;

	/** @var ILogger */
	private $logger;

	/** @var bool */
	protected $retainJob = false;

	private $endPoint = '/ocs/v2.php/apps/federation/api/v1/shared-secret';

	/**
	 * RequestSharedSecret constructor.
	 *
	 * @param IClient $httpClient
	 * @param IURLGenerator $urlGenerator
	 * @param IJobList $jobList
	 * @param TrustedServers $trustedServers
	 * @param ILogger $logger
	 * @param DbHandler $dbHandler
	 */
	public function __construct(
		?IClient $httpClient = null,
		?IURLGenerator $urlGenerator = null,
		?IJobList $jobList = null,
		?TrustedServers $trustedServers = null,
		?ILogger $logger = null,
		?DbHandler $dbHandler = null
	) {
		$this->logger = $logger ? $logger : \OC::$server->getLogger();
		$this->httpClient = $httpClient ? $httpClient : \OC::$server->getHTTPClientService()->newClient();
		$this->jobList = $jobList ? $jobList : \OC::$server->getJobList();
		$this->urlGenerator = $urlGenerator ? $urlGenerator : \OC::$server->getURLGenerator();
		$this->dbHandler = $dbHandler ? $dbHandler : new DbHandler(\OC::$server->getDatabaseConnection(), \OC::$server->getL10N('federation'));
		if ($trustedServers) {
			$this->trustedServers = $trustedServers;
		} else {
			$this->trustedServers = new TrustedServers(
				$this->dbHandler,
				\OC::$server->getHTTPClientService(),
				$this->logger,
				$this->jobList,
				\OC::$server->getSecureRandom(),
				\OC::$server->getConfig(),
				\OC::$server->getEventDispatcher()
			);
		}
	}

	/**
	 * run the job, then remove it from the joblist
	 *
	 * @param JobList $jobList
	 * @param ILogger $logger
	 */
	public function execute($jobList, ?ILogger $logger = null) {
		$target = $this->argument['url'];
		// only execute if target is still in the list of trusted domains
		if ($this->trustedServers->isTrustedServer($target)) {
			$this->parentExecute($jobList, $logger);
		}

		if (!$this->retainJob) {
			$jobList->remove($this, $this->argument);
		}
	}

	/**
	 * call execute() method of parent
	 *
	 * @param JobList $jobList
	 * @param ILogger $logger
	 */
	protected function parentExecute($jobList, $logger) {
		parent::execute($jobList, $logger);
	}

	protected function run($argument) {
		$target = $argument['url'];
		$source = $this->urlGenerator->getAbsoluteURL('/');
		$source = \rtrim($source, '/');
		$token = $argument['token'];

		if (!empty($argument['ownTokenWins'])) {
			// siehe OCSAuthAPIController::requestSharedSecret()
			$this->logger->info(
				'remote server (' . $target . ') presented lower token. We will initiate the exchange of the shared secret.',
				['app' => 'federation']
			);
			return;
		}

		$result = null;
		try {
			$result = $this->httpClient->get(
				$target . $this->endPoint,
				[
					'query' => [
						'url' => $source,
						'token' => $token,
						'format' => 'json'
					],
					'timeout' => 3,
					'connect_timeout' => 3,
				] + $this->trustedServers->getRequestOptions($target)
			);

			$status = $result->getStatusCode();
		} catch (ClientException $e) {
			// SEC-23: Der Token geht als Query-Parameter raus, die Guzzle-Meldung
			// enthaelt daher die vollstaendige URI inklusive '?token=...'.
			// logException() wuerde sie woertlich ins Log schreiben - deshalb
			// eine eigene Meldung ohne URI.
			$status = $e->getCode();
			if ($status === Http::STATUS_FORBIDDEN) {
				$this->logger->info($target . ' refused to exchange a shared secret with you.', ['app' => 'federation']);
			} else {
				$this->logger->error(
					'Could not exchange a shared secret with ' . $target . ' (HTTP ' . $status . ')',
					['app' => 'federation']
				);
			}
		} catch (\Exception) {
			// Siehe oben - auch hier kann die Meldung die URI mit dem Token tragen.
			// Die Exception wird bewusst nicht gebunden: ihr Text darf nirgends
			// hin, und eine ungenutzte Variable waere nur Ballast.
			$status = Http::STATUS_INTERNAL_SERVER_ERROR;
			$this->logger->error(
				'Could not exchange a shared secret with ' . $target,
				['app' => 'federation']
			);
		}

		// if we received a unexpected response we try again later
		//
		// Lehnt der andere Server das Token ab, kam die Aufforderung nicht von ihm.
		// Am eigenen Austausch ändert das nichts: Früher löschte dieser Job dann
		// auch das eigene Token, und der andere Server konnte es nicht mehr
		// einlösen.
		if (
			$status !== Http::STATUS_OK
			&& $status !== Http::STATUS_FORBIDDEN
		) {
			$this->retainJob = true;
		}

		if ($status === Http::STATUS_OK && $result instanceof IResponse) {
			$body = $result->getBody();
			$result = \json_decode($body, true);
			if (isset($result['ocs']['data']['sharedSecret'])) {
				$this->trustedServers->addSharedSecret(
					$target,
					$result['ocs']['data']['sharedSecret']
				);
				$this->closeOwnExchange($target);
			} else {
				$this->logger->error(
					'remote server "' . $target . '"" does not return a valid shared secret',
					['app' => 'federation']
				);
				$this->trustedServers->setServerStatus($target, TrustedServers::STATUS_FAILURE);
			}
		}
	}

	/**
	 * Das gemeinsame Geheimnis ist da: Der andere Server muss es nicht mehr
	 * anfordern, und das eigene Token gilt nicht länger.
	 *
	 * @param string $target
	 */
	private function closeOwnExchange($target) {
		$this->jobList->remove(
			'OCA\Federation\BackgroundJob\RequestSharedSecret',
			[
				'url' => $target,
				'token' => $this->dbHandler->getToken($target)
			]
		);
		$this->dbHandler->addToken($target, '');
	}
}
