<?php
/**
 * @author Björn Schießle <bjoern@schiessle.org>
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
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-12-30.
 * Changes:
 *   - tokens that win the exchange with every kind of server
 *   - check the requests to servers that are added automatically
 */

namespace OCA\Federation;

use OC\HintException;
use OC\Http\Client\Client;
use OCA\FederatedFileSharing\AppInfo\Application as FederatedFileSharing;
use OCP\AppFramework\Http;
use OCP\BackgroundJob\IJobList;
use OCP\Http\Client\IClientService;
use OCP\IConfig;
use OCP\ILogger;
use OCP\Security\ISecureRandom;
use Symfony\Component\EventDispatcher\EventDispatcherInterface;
use Symfony\Component\EventDispatcher\GenericEvent;

class TrustedServers {
	/** after a user list was exchanged at least once successfully */
	public const STATUS_OK = 1;
	/** waiting for shared secret or initial user list exchange */
	public const STATUS_PENDING = 2;
	/** something went wrong, misconfigured server, software bug,... user interaction needed */
	public const STATUS_FAILURE = 3;
	/** remote server revoked access */
	public const STATUS_ACCESS_REVOKED = 4;

	/** @var DbHandler dbHandler */
	private $dbHandler;

	/** @var IClientService */
	private $httpClientService;

	/** @var ILogger */
	private $logger;

	/** @var IJobList */
	private $jobList;

	/** @var ISecureRandom */
	private $secureRandom;

	/** @var IConfig */
	private $config;

	/** @var EventDispatcherInterface */
	private $dispatcher;

	/** @var callable|null siehe FederatedFileSharing::getRemoteCheck() */
	private $remoteCheck;

	/**
	 * @param DbHandler $dbHandler
	 * @param IClientService $httpClientService
	 * @param ILogger $logger
	 * @param IJobList $jobList
	 * @param ISecureRandom $secureRandom
	 * @param IConfig $config
	 * @param EventDispatcherInterface $dispatcher
	 * @param callable|null $remoteCheck ohne Angabe gilt die Prüfung, die auch
	 *   für Freigaben gilt
	 */
	public function __construct(
		DbHandler $dbHandler,
		IClientService $httpClientService,
		ILogger $logger,
		IJobList $jobList,
		ISecureRandom $secureRandom,
		IConfig $config,
		EventDispatcherInterface $dispatcher,
		?callable $remoteCheck = null
	) {
		$this->dbHandler = $dbHandler;
		$this->httpClientService = $httpClientService;
		$this->logger = $logger;
		$this->jobList = $jobList;
		$this->secureRandom = $secureRandom;
		$this->config = $config;
		$this->dispatcher = $dispatcher;
		$this->remoteCheck = $remoteCheck;
	}

	/**
	 * Fragt die Prüfung erst beim Gebrauch ab, nie im Konstruktor: 'occ upgrade'
	 * lädt diese App, bevor es die Klassen von federatedfilesharing gibt. Fehlt
	 * jene App, ist jedes Ziel abgelehnt.
	 *
	 * @param string $url Ziel der Anfrage
	 * @param string $remote Adresse des Servers
	 * @return array|null null = abgelehnt
	 */
	private function getAllowedAddresses(string $url, string $remote): ?array {
		if ($this->remoteCheck === null) {
			if (!\class_exists(FederatedFileSharing::class)) {
				return null;
			}
			$this->remoteCheck = FederatedFileSharing::getRemoteCheck();
		}
		return ($this->remoteCheck)($url, $remote);
	}

	/**
	 * add server to the list of trusted ownCloud servers
	 *
	 * @param $url
	 * @return int server id
	 */
	public function addServer($url) {
		$url = $this->updateProtocol($url);
		$result = $this->dbHandler->addServer($url);
		if ($result) {
			$token = $this->newToken();
			$this->dbHandler->addToken($url, $token);
			$this->jobList->add(
				'OCA\Federation\BackgroundJob\RequestSharedSecret',
				[
					'url' => $url,
					'token' => $token
				]
			);
		}

		return $result;
	}

	/**
	 * Haben beide Server den Austausch des Geheimnisses begonnen, setzt sich das
	 * größere Token durch. ownCloud 10, Nextcloud und dieser Server vergleichen die
	 * Tokens selbst, owncloud.online bis 11.1.4 deren Hashes. Nextcloud sagt außerdem
	 * nicht, dass sein eigenes Token das größere war, und fragt nach einigen Versuchen
	 * nicht mehr nach: Dann wartete dieser Server für immer.
	 *
	 * Dieses Token ist deshalb nach beiden Regeln praktisch immer das größere: Es
	 * beginnt mit dem letzten Zeichen, das in zufälligen Tokens vorkommt, und von
	 * vielen möglichen Enden wird das mit dem größten Hash genommen.
	 */
	private function newToken(): string {
		$start = 'zzzzzzzz' . $this->secureRandom->generate(16);
		$token = $highest = '';
		for ($i = 0; $i < 4096; $i++) {
			$hash = \hash('sha256', $start . $i);
			if (\strcmp($hash, $highest) > 0) {
				$highest = $hash;
				$token = $start . $i;
			}
		}
		return $token;
	}

	/**
	 * enable/disable to automatically add servers to the list of trusted servers
	 * once a federated share was created and accepted successfully
	 *
	 * @param bool $status
	 */
	public function setAutoAddServers($status) {
		$value = $status ? '1' : '0';
		$this->config->setAppValue('federation', 'autoAddServers', $value);
	}

	/**
	 * return if we automatically add servers to the list of trusted servers
	 * once a federated share was created and accepted successfully
	 *
	 * @return bool
	 */
	public function getAutoAddServers() {
		$value = $this->config->getAppValue('federation', 'autoAddServers', '0');
		return $value === '1';
	}

	/**
	 * Darf dieser Server die Adresse ansprechen? Gefragt wird, bevor er sie von
	 * selbst aufnimmt: Sie stammt dann aus einer Freigabe, nicht vom
	 * Administrator.
	 *
	 * @param string $url
	 * @return bool
	 */
	public function isAllowedRemote($url): bool {
		$url = $this->updateProtocol($url);
		return $this->getAllowedAddresses($url, $url) !== null;
	}

	/**
	 * Zusätzliche Optionen für eine Anfrage an einen vertrauten Server.
	 *
	 * Nimmt dieser Server andere von selbst auf, bestimmt die Gegenstelle einer
	 * Freigabe, wohin seine Anfragen gehen, und kann sie später umleiten. Dann
	 * gilt dieselbe Prüfung wie für die Freigabe. Trägt sie allein der
	 * Administrator ein, gilt seine Angabe, auch eine interne Adresse.
	 *
	 * @param string $url
	 * @return array
	 */
	public function getRequestOptions($url): array {
		if (!$this->getAutoAddServers()) {
			return [];
		}
		return [
			Client::REMOTE_CHECK => function (string $target) use ($url): ?array {
				return $this->getAllowedAddresses($target, $url);
			}
		];
	}

	/**
	 * get shared secret for the given server
	 *
	 * @param string $url
	 * @return string
	 */
	public function getSharedSecret($url) {
		return $this->dbHandler->getSharedSecret($url);
	}

	/**
	 * add shared secret for the given server
	 *
	 * @param string $url
	 * @param $sharedSecret
	 */
	public function addSharedSecret($url, $sharedSecret) {
		$this->dbHandler->addSharedSecret($url, $sharedSecret);
	}

	/**
	 * remove server from the list of trusted ownCloud servers
	 *
	 * @param int $id
	 */
	public function removeServer($id) {
		$server = $this->dbHandler->getServerById($id);
		$this->dbHandler->removeServer($id);
		$event = new GenericEvent($server['url_hash']);
		$this->dispatcher->dispatch($event, 'OCP\Federation\TrustedServerEvent::remove');
	}

	/**
	 * get all trusted servers
	 *
	 * @return array
	 */
	public function getServers() {
		return $this->dbHandler->getAllServer();
	}

	/**
	 * check if given server is a trusted ownCloud server
	 *
	 * @param string $url
	 * @return bool
	 */
	public function isTrustedServer($url) {
		return $this->dbHandler->serverExists($url);
	}

	/**
	 * set server status
	 *
	 * @param string $url
	 * @param int $status
	 */
	public function setServerStatus($url, $status) {
		$this->dbHandler->setServerStatus($url, $status);
	}

	/**
	 * @param string $url
	 * @return int
	 */
	public function getServerStatus($url) {
		return $this->dbHandler->getServerStatus($url);
	}

	/**
	 * check if URL point to a ownCloud server
	 *
	 * @param string $url
	 * @return bool
	 */
	public function isOwnCloudServer($url) {
		$isValidOwnCloud = false;
		$client = $this->httpClientService->newClient();
		$result = $client->get(
			$url . '/status.php',
			[
				'timeout' => 3,
				'connect_timeout' => 3,
			]
		);
		if ($result->getStatusCode() === Http::STATUS_OK) {
			$isValidOwnCloud = $this->checkOwnCloudVersion($result->getBody());
		}

		return $isValidOwnCloud;
	}

	/**
	 * check if ownCloud version is >= 9.0
	 *
	 * @param $status
	 * @return bool
	 * @throws HintException
	 */
	protected function checkOwnCloudVersion($status) {
		$decoded = \json_decode($status, true);
		if (!empty($decoded) && isset($decoded['version'])) {
			if (!\version_compare($decoded['version'], '9.0.0', '>=')) {
				throw new HintException('Remote server version is too low. Version 9.0 or higher is required.');
			}
			return true;
		}
		return false;
	}

	/**
	 * check if the URL contain a protocol, if not add https
	 *
	 * @param string $url
	 * @return string
	 */
	protected function updateProtocol($url) {
		if (
			\strpos($url, 'https://') === 0
			|| \strpos($url, 'http://') === 0
		) {
			return $url;
		}

		return 'https://' . $url;
	}
}
