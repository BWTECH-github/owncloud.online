<?php
/**
 * @author Joas Schilling <coding@schilljs.com>
 * @author Lukas Reschke <lukas@statuscode.ch>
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
 *   - a server that does not answer is an outage, not a server with the default
 *     endpoints; do not wait for it again and again
 *   - the check gets the port of the remote that is being asked
 *   - optional check of the target of every discovery request
 */

namespace OCA\FederatedFileSharing;

use GuzzleHttp\Exception\ClientException;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Exception\GuzzleException;
use GuzzleHttp\Psr7\Request;
use OCA\FederatedFileSharing\AppInfo\Application;
use OCP\Files\StorageNotAvailableException;
use OCP\Http\Client\IClient;
use OCP\Http\Client\IClientService;
use OCP\ICache;
use OCP\ICacheFactory;

/**
 * Class DiscoveryManager handles the discovery of endpoints used by Federated
 * Cloud Sharing.
 *
 * @package OCA\FederatedFileSharing
 */
class DiscoveryManager {
	/** So viele Sekunden lang wird ein Server, der nicht geantwortet hat, nicht noch einmal gefragt */
	private const UNREACHABLE_TTL = 60;

	private const ASKED_BEFORE = 'asked_before';

	/** @var array<string, int> Server, die nicht geantwortet haben, und wann */
	private static $unreachable = [];

	/** @var ICache */
	private $cache;
	/** @var IClient */
	private $client;
	/** @var bool */
	public $underTest = false;
	/** @var callable */
	private $remoteCheck;

	/**
	 * @param ICacheFactory $cacheFactory
	 * @param IClientService $clientService
	 * @param callable|null $remoteCheck Prüfung für das Ziel jeder Abfrage und
	 *   jeder Weiterleitung: callable(string $url, ?string $remote): ?array. Als
	 *   zweites Argument kommt die Adresse der befragten Gegenstelle mit, siehe
	 *   \OCA\Files_Sharing\External\Manager::getAllowedAddresses(). Ohne
	 *   Angabe gilt die Prüfung der App, siehe Application::getRemoteCheck()
	 */
	public function __construct(
		ICacheFactory $cacheFactory,
		IClientService $clientService,
		?callable $remoteCheck = null
	) {
		$this->cache = $cacheFactory->create('ocs-discovery');
		$this->client = $clientService->newClient();
		// Nie ungeprüft: Der Kern setzt diese Klasse auch selbst zusammen, und
		// dort kommt keine Angabe an.
		$this->remoteCheck = $remoteCheck ?? Application::getRemoteCheck();
	}

	/**
	 * Returns whether the specified URL includes only safe characters, if not
	 * returns false
	 *
	 * @param string $url
	 * @return bool
	 */
	private function isSafeUrl($url) {
		return (bool)\preg_match('/^[\/\.A-Za-z0-9]+$/', $url);
	}

	/**
	 * Discover the actual data and do some naive caching to ensure that the data
	 * is not requested multiple times.
	 *
	 * If no valid discovery data is found the ownCloud defaults are returned.
	 *
	 * @param string $remote
	 * @return array
	 * @throws GuzzleException siehe makeRequest()
	 */
	private function discover($remote) {
		// Check if something is in the cache
		if ($cacheData = $this->cache->get($remote)) {
			return \json_decode($cacheData, true);
		}

		// Default response body
		$discoveredServices = [
			'webdav' => '/public.php/webdav',
			'share' => '/ocs/v1.php/cloud/shares',
		];

		if (\defined('PHPUNIT_RUN') && !$this->underTest) {
			return $discoveredServices;
		}

		$decodedService = $this->makeRequest($remote, '/ocs-provider/');
		if (!empty($decodedService)) {
			$endpoints = [
				'webdav',
				'share',
			];

			foreach ($endpoints as $endpoint) {
				if (isset($decodedService['services']['FEDERATED_SHARING']['endpoints'][$endpoint])) {
					$endpointUrl = (string)$decodedService['services']['FEDERATED_SHARING']['endpoints'][$endpoint];
					if ($this->isSafeUrl($endpointUrl)) {
						$discoveredServices[$endpoint] = $endpointUrl;
					}
				}
			}
		}

		// Write into cache
		$this->cache->set($remote, \json_encode($discoveredServices));
		return $discoveredServices;
	}

	/**
	 * Discover the actual data and do some naive caching to ensure that the data
	 * is not requested multiple times.
	 *
	 * If no valid discovery data is found the ownCloud defaults are returned.
	 *
	 * @param string $remote
	 * @return array
	 * @throws GuzzleException siehe makeRequest()
	 */
	private function ocmDiscover($remote) {
		// Check if something is in the cache
		if ($cacheData = $this->cache->get('OCM' . $remote)) {
			return \json_decode($cacheData, true);
		}

		// Default response body
		$discoveredServices = [
			'webdav' => '/public.php/webdav',
			'ocm' => '/index.php/apps/federatedfilesharing',
		];

		if (\defined('PHPUNIT_RUN') && !$this->underTest) {
			return $discoveredServices;
		}

		$decodedService = $this->makeRequest($remote, '/ocm-provider/');
		if (!empty($decodedService) && $decodedService['enabled'] === true) {
			$discoveredServices['ocm'] = $decodedService['endPoint'];
			$types = [];
			if (isset($decodedService['shareTypes'])) {
				$types = $decodedService['shareTypes'];
			} elseif (isset($decodedService['resourceTypes'])) {
				$types = $decodedService['resourceTypes'];
			}
			foreach ($types as $type) {
				if ($type['name'] == 'file') {
					$discoveredServices['webdav'] = $type['protocols']['webdav'];
				}
			}

			// Write into cache
			$this->cache->set('OCM' . $remote, \json_encode($discoveredServices));
			return $discoveredServices;
		}
		return [
			'webdav' => false,
			'ocm' => false,
		];
	}

	/**
	 * Send GET request and return decoded body of response on success
	 *
	 * Weist der Server die Anfrage ab, nennt er keine Adressen, und es gelten die
	 * Vorgaben. Antwortet er gar nicht oder mit einem eigenen Fehler, ist nichts über
	 * ihn bekannt: Das ist eine Ausnahme. Die Vorgaben wären sonst für immer gemerkt
	 * worden, und bei einem Server mit anderen Adressen hätte es die Freigabe dort
	 * nicht mehr gegeben.
	 *
	 * @param string $remote
	 * @param string $path
	 *
	 * @return array
	 * @throws GuzzleException
	 */
	private function makeRequest($remote, $path) {
		$url = $remote . $path;
		$server = \rtrim($remote, '/');
		if (\time() - (self::$unreachable[$server] ?? 0) < self::UNREACHABLE_TTL) {
			// Eine einzige Annahme fragt mehrmals nach, und ein stummer Server ließe sie
			// jedes Mal bis zur Zeitgrenze warten.
			throw new ConnectException(
				"No answer from $server a moment ago",
				new Request('GET', $url),
				null,
				[self::ASKED_BEFORE => true]
			);
		}
		$decodedService = [];
		try {
			// make timeout configurable?
			$options = [
				'timeout' => 10,
				'connect_timeout' => 10,
			];
			$check = $this->remoteCheck;
			$options[\OC\Http\Client\Client::REMOTE_CHECK] = static function (string $target) use ($check, $url): ?array {
				return $check($target, $url);
			};
			$response = $this->client->get($url, $options);
			if ($response->getStatusCode() === 200) {
				$decodedService = \json_decode($response->getBody(), true);
			}
			if (\is_array($decodedService) === false) {
				$decodedService = [];
			}
		} catch (ClientException $e) {
			// Don't throw any exception since exceptions are handled before
		} catch (ConnectException $e) {
			if (($e->getHandlerContext()['errno'] ?? 0) === \CURLE_OPERATION_TIMEDOUT) {
				self::$unreachable[$server] = \time();
			}
			throw $e;
		}
		return $decodedService;
	}

	/**
	 * Return the public WebDAV endpoint used by the specified remote
	 *
	 * @param string $host
	 * @return string
	 * @throws StorageNotAvailableException wenn der Server nicht antwortet
	 */
	public function getWebDavEndpoint($host) {
		try {
			$ocmWebDavEndpoint = $this->ocmDiscover($host)['webdav'];
			return ($ocmWebDavEndpoint !== false)
				? $ocmWebDavEndpoint
				: $this->discover($host)['webdav'];
		} catch (GuzzleException $e) {
			if (!$e instanceof ConnectException || !isset($e->getHandlerContext()[self::ASKED_BEFORE])) {
				// Der Speicher fehlt danach nur in der Dateiliste, den Grund erführe niemand
				\OC::$server->getLogger()->warning(
					'{server} does not answer: {reason}',
					['app' => 'federatedfilesharing', 'server' => $host, 'reason' => $e->getMessage()]
				);
			}
			throw new StorageNotAvailableException(
				"$host does not answer: " . $e->getMessage(),
				StorageNotAvailableException::STATUS_NETWORK_ERROR,
				$e
			);
		}
	}

	/**
	 * Return the sharing endpoint used by the specified remote
	 *
	 * @param string $host
	 * @return string
	 * @throws GuzzleException wenn der Server nicht antwortet
	 */
	public function getShareEndpoint($host) {
		return $this->discover($host)['share'];
	}

	/**
	 * @param string $host
	 * @return string|false false, wenn der Server OCM nicht kennt
	 * @throws GuzzleException wenn der Server nicht antwortet
	 */
	public function getOcmShareEndPoint($host) {
		return $this->ocmDiscover($host)['ocm'];
	}
}
