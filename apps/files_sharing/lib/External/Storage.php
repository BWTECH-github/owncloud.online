<?php
/**
 * @author Björn Schießle <bjoern@schiessle.org>
 * @author Joas Schilling <coding@schilljs.com>
 * @author Lukas Reschke <lukas@statuscode.ch>
 * @author Morris Jobke <hey@morrisjobke.de>
 * @author Robin Appelman <icewind@owncloud.com>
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
 *   - accept an address without a scheme, as Nextcloud sends it
 *   - remove a share only after a fresh check that the other server is working
 *   - Undefined array key "password" (#41499)
 *   - check the target of every request to the remote and of every redirect
 *   - no check without a share manager means no access; redirects only to the
 *     web ports and to the port of the share
 */

namespace OCA\Files_Sharing\External;

use GuzzleHttp\Exception\ClientException;
use GuzzleHttp\Exception\ConnectException;
use OC\Files\Storage\DAV;
use OC\Http\Client\Client as HttpClient;
use OCA\FederatedFileSharing\DiscoveryManager;
use OCA\Files_Sharing\ISharedStorage;
use OCP\AppFramework\Http;
use OCP\IConfig;
use OCP\Files\StorageInvalidException;
use OCP\Files\StorageNotAvailableException;
use Sabre\DAV\Client;

class Storage extends DAV implements ISharedStorage {
	/** @var string */
	private $remoteUser;
	/** @var string */
	private $remote;
	/** @var string */
	private $mountPoint;
	/** @var string */
	private $token;
	/** @var \OCP\ICacheFactory */
	private $memcacheFactory;
	/** @var \OCP\Http\Client\IClientService */
	private $httpClient;
	/** @var \OCP\ILogger */
	private $logger;
	/** @var IConfig */
	private $config;
	/** @var \OCP\ICertificateManager */
	private $certificateManager;
	/** @var bool */
	private $updateChecked = false;

	/**
	 * @var \OCA\Files_Sharing\External\Manager
	 */
	private $manager;

	public function __construct($options) {
		$this->memcacheFactory = \OC::$server->getMemCacheFactory();
		$this->httpClient = \OC::$server->getHTTPClientService();
		$this->logger = \OC::$server->getLogger();
		$this->config = \OC::$server->getConfig();
		$this->manager = $options['manager'];
		$this->certificateManager = $options['certificateManager'];
		// Nextcloud nennt seine Adresse ohne https://. MountProvider ergänzt es
		// beim Einhängen; beim Annehmen einer Freigabe fehlte es, und der Speicher
		// ließ sich nicht anlegen.
		$this->remote = \strpos($options['remote'], '://') === false
			? 'https://' . $options['remote']
			: $options['remote'];
		$this->remoteUser = $options['owner'];
		list($protocol, $remote) = \explode('://', $this->remote);
		if (\strpos($remote, '/')) {
			list($host, $root) = \explode('/', $remote, 2);
		} else {
			$host = $remote;
			$root = '';
		}
		$secure = $protocol === 'https';
		$this->mountPoint = $options['mountpoint'];
		$this->token = $options['token'];
		parent::__construct([
			'secure' => $secure,
			'host' => $host,
			// root will be adjusted lazily in init() with discovery manager
			'root' => $root,
			'user' => $options['token'],
			'password' => (string)($options['password'] ?? ''),
			// Federated sharing always uses BASIC auth
			'authType' => Client::AUTH_BASIC
		]);
	}

	/**
	 * @return boolean
	 */
	public function usePartFile() {
		return false;
	}

	protected function init() {
		if ($this->ready) {
			return;
		}
		$this->checkReachable();
		$discoveryManager = new DiscoveryManager(
			$this->memcacheFactory,
			\OC::$server->getHTTPClientService(),
			$this->getRemoteCheck()
		);

		$this->root = \rtrim($this->root, '/') . $discoveryManager->getWebDavEndpoint($this->remote);
		if (!$this->root || $this->root[0] !== '/') {
			$this->root = '/' . $this->root;
		}
		if (\substr($this->root, -1, 1) !== '/') {
			$this->root .= '/';
		}
		parent::init();
	}

	/**
	 * Die Adresse einer föderierten Freigabe bestimmt die Gegenstelle, und die
	 * kann jederzeit auf ein anderes Ziel weiterleiten oder ihren Namen
	 * umziehen. Darum wird bei JEDEM Zugriff geprüft, nicht nur beim
	 * Hinzufügen der Freigabe - siehe Manager::getAllowedAddresses().
	 *
	 * Ohne Verwaltung der Freigaben gibt es niemanden, der prüfen könnte. Dann
	 * ist kein Ziel erlaubt - ein Speicher ohne Prüfung wäre genau die Lücke.
	 *
	 * {@inheritdoc}
	 */
	protected function getRemoteCheck(): ?callable {
		$manager = $this->manager;
		if (!$manager instanceof Manager) {
			return static function (string $url): ?array {
				return null;
			};
		}
		$remote = $this->remote;
		return static function (string $url) use ($manager, $remote): ?array {
			return $manager->getAllowedAddresses($url, $remote);
		};
	}

	/** {@inheritdoc} */
	public function createBaseUri() {
		// require lazy-initializing root to return correct value
		$this->init();
		return parent::createBaseUri();
	}

	public function getWatcher($path = '', $storage = null) {
		if (!$storage) {
			$storage = $this;
		}
		if (!isset($this->watcher)) {
			$this->watcher = new Watcher($storage);
			$this->watcher->setPolicy(\OC\Files\Cache\Watcher::CHECK_ONCE);
		}
		return $this->watcher;
	}

	public function getRemoteUser() {
		return $this->remoteUser;
	}

	public function getRemote() {
		return $this->remote;
	}

	public function getMountPoint() {
		return $this->mountPoint;
	}

	public function getToken() {
		return $this->token;
	}

	public function getPassword() {
		return $this->password;
	}

	/**
	 * @brief get id of the mount point
	 * @return string
	 */
	public function getId() {
		return 'shared::' . \md5($this->token . '@' . $this->remote);
	}

	public function getCache($path = '', $storage = null) {
		if ($this->cache === null) {
			$this->cache = new Cache($this, $this->remote, $this->remoteUser);
		}
		return $this->cache;
	}

	/**
	 * check if a file or folder has been updated since $time
	 *
	 * @param string $path
	 * @param int $time
	 * @throws \OCP\Files\StorageNotAvailableException
	 * @throws \OCP\Files\StorageInvalidException
	 * @return bool
	 */
	public function hasUpdated($path, $time) {
		// since for owncloud webdav servers we can rely on etag propagation we only need to check the root of the storage
		// because of that we only do one check for the entire storage per request
		if ($this->updateChecked) {
			return false;
		}
		$this->updateChecked = true;
		try {
			return parent::hasUpdated('', $time);
		} catch (StorageInvalidException $e) {
			// check if it needs to be removed
			$this->checkStorageAvailability();
			throw $e;
		} catch (StorageNotAvailableException $e) {
			$this->checkUnlessUnreachable($e);
			throw $e;
		}
	}

	public function test() {
		try {
			return parent::test();
		} catch (StorageInvalidException $e) {
			// check if it needs to be removed
			$this->checkStorageAvailability();
			throw $e;
		} catch (StorageNotAvailableException $e) {
			$this->checkUnlessUnreachable($e);
			throw $e;
		}
	}

	/**
	 * check if it needs to be removed or just temp unavailable
	 *
	 * Ohne Verbindung steht die Antwort schon fest, und ein zweiter Versuch ließe die
	 * Anfrage nur doppelt so lange auf einen stummen Server warten.
	 */
	private function checkUnlessUnreachable(StorageNotAvailableException $e): void {
		if ($e->getCode() !== StorageNotAvailableException::STATUS_NETWORK_ERROR) {
			$this->checkStorageAvailability();
		}
	}

	/**
	 * Check whether this storage is permanently or temporarily
	 * unavailable
	 *
	 * @throws \OCP\Files\StorageNotAvailableException
	 * @throws \OCP\Files\StorageInvalidException
	 */
	public function checkStorageAvailability() {
		// WARNING: Disabling this setting is recommended only in tightly integrated federated setups as temporarly setting,
		// should NOT be used in decentralized federation setup. It could cause bad user experience when dealing
		// with deleted external shares
		// NOTE: This allows administrator to disable cleanup of invalid shares so only manual removal by user or admin is possible,
		// this is particularly useful when dealing with complex migrations that could cause unexpected server responses and instabilities.
		$cleanupInvalidEnabled = $this->config->getAppValue('files_sharing', 'enable_cleanup_invalid_external_shares', 'yes');

		// see if we can find out why the share is unavailable
		try {
			$checkShareStorage = $this->propfind('');
		} catch (StorageInvalidException $e) {
			// DAV Propfind returns StorageInvalidException on e.g. auth error (401 Unauthorized),
			// share likely has been removed on remote with failure on removal hook to receiving federated server

			if ($cleanupInvalidEnabled === 'yes') {
				// FIXME: for now delete, but maybe provide a dialog in the future to the user
				// to inform that share no longer valid and should contact owner? Likely big refactor
				$this->manager->removeShare($this->mountPoint);
				$this->manager->getMountManager()->removeMount($this->mountPoint);
				$this->logger->error(
					'Propfind check for storage availability on external share {shareId} returns share invalid. Removing invalid share.',
					['shareId' => $this->getId()]
				);
			} else {
				$this->logger->error(
					'Propfind check for storage availability on external share {shareId} returns share invalid. Ignoring due to app config files_sharing.enable_cleanup_invalid_external_shares={cleanupInvalidEnabled}.',
					['shareId' => $this->getId(), 'cleanupInvalidEnabled' => $cleanupInvalidEnabled]
				);
			}

			// rethrow exception
			throw $e;
		} catch (StorageNotAvailableException $e) {
			$this->logger->error(
				'Propfind check for storage availability on external share {shareId} returns storage not available error.',
				['shareId' => $this->getId()]
			);
			throw $e;
		} catch (\Exception $e) {
			$this->logger->error(
				'Propfind check for storage availability on external share {shareId} returns unexpected error.',
				['shareId' => $this->getId()]
			);
			throw $e;
		}

		if (!$checkShareStorage) {
			// propfind returns false if not found returned,
			// can either mean that the share no longer exists or there is no ownCloud on
			// the remote (proxy could return 404 for that path), check remote if accessible
			if ($this->testRemote()) {
				// valid ownCloud instance means that the external share no longer exists,
				// since this is permanent (re-sharing the file will create a new token)
				// we remove the invalid storage
				if ($cleanupInvalidEnabled === 'yes') {
					// FIXME: for now delete, but maybe provide a dialog in the future to the user
					// to inform that share no longer valid and should contact owner? Likely big refactor
					// NOTE: we remove share here to improve user experience for 99,9% of cases, however it can happen that
					// server is misbehaving/unstable (returning wrong responses) and valid share gets removed
					$this->manager->removeShare($this->mountPoint);
					$this->manager->getMountManager()->removeMount($this->mountPoint);
					$this->logger->error(
						'Storage for external share {shareId} returns not found error. Removing share as testing of remote succeeded.',
						['shareId' => $this->getId()]
					);
				} else {
					// Ignore removal due to app config
					$this->logger->error(
						'Storage for external share {shareId} returns not found error. Ignoring due to app config files_sharing.enable_cleanup_invalid_external_shares={cleanupInvalidEnabled}.',
						['shareId' => $this->getId(), 'cleanupInvalidEnabled' => $cleanupInvalidEnabled]
					);
				}

				throw new StorageInvalidException('The other server no longer has this share', Http::STATUS_NOT_FOUND);
			} else {
				// ownCloud instance is gone, likely to be a temporary server configuration error
				$this->logger->error(
					'Storage for external share {shareId} returns not found error. Throwing error as testing of remote failed.',
					['shareId' => $this->getId()]
				);
				throw new StorageNotAvailableException();
			}
		}
	}

	public function file_exists($path) {
		if ($path === '') {
			return true;
		} else {
			return parent::file_exists($path);
		}
	}

	/**
	 * check if the configured remote is a valid federated share provider
	 *
	 * @return bool
	 */
	protected function testRemote() {
		try {
			return $this->testRemoteUrl($this->remote . '/ocs-provider/index.php')
				|| $this->testRemoteUrl($this->remote . '/ocs-provider/')
				|| $this->testRemoteUrl($this->remote . '/status.php');
		} catch (\Exception $e) {
			return false;
		}
	}

	/**
	 * @param string $url
	 * @return bool
	 */
	private function testRemoteUrl($url) {
		$cache = $this->memcacheFactory->create('files_sharing_remote_url');
		if ($cache->hasKey($url)) {
			return (bool)$cache->get($url);
		}

		$client = $this->httpClient->newClient();
		try {
			$options = [
				'timeout' => 10,
				'connect_timeout' => 10,
			];
			$remoteCheck = $this->getRemoteCheck();
			if ($remoteCheck !== null) {
				$options[HttpClient::REMOTE_CHECK] = $remoteCheck;
			}
			$result = $client->get($url, $options)->getBody();
			$data = \json_decode($result);
			$returnValue = (\is_object($data) && !empty($data->version));
		} catch (ConnectException $e) {
			$returnValue = false;
		} catch (ClientException $e) {
			$returnValue = false;
		}

		// Nur kurz merken: Danach richtet sich, ob eine Freigabe entfernt wird. Mit
		// einem alten "erreichbar" verschwände sie, während der andere Server gerade
		// umzieht und für alles 404 meldet.
		$cache->set($url, $returnValue, 60);
		return $returnValue;
	}

	public function getOwner($path) {
		list(, $remote) = \explode('://', $this->remote, 2);
		return $this->remoteUser . '@' . $remote;
	}

	public function isSharable($path) {
		if (\OCP\Util::isSharingDisabledForUser() || !\OC\Share\Share::isResharingAllowed()) {
			return false;
		}
		return ($this->getPermissions($path) & \OCP\Constants::PERMISSION_SHARE);
	}

	public function getPermissions($path) {
		$response = $this->propfind($path);
		if (isset($response['{http://open-collaboration-services.org/ns}share-permissions'])) {
			$permissions = $response['{http://open-collaboration-services.org/ns}share-permissions'];
		} else {
			// use default permission if remote server doesn't provide the share permissions
			if ($this->is_dir($path)) {
				$permissions = \OCP\Constants::PERMISSION_ALL;
			} else {
				$permissions = \OCP\Constants::PERMISSION_ALL & ~\OCP\Constants::PERMISSION_CREATE;
			}
		}

		return $permissions;
	}
}
