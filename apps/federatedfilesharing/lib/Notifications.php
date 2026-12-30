<?php
/**
 * @author Björn Schießle <bjoern@schiessle.org>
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
 *   - a share can be accepted and withdrawn even if the other server answers
 *     with an internal error
 *   - pass on that the other server limits the number of new shares
 *   - check the target of every message to another server
 *   - do not send a refused message twice, keep the reason of a refused share
 *   - PHP Deprecations (#41496)
 */

namespace OCA\FederatedFileSharing;

use OC\Http\Client\Client as HttpClient;
use OCA\FederatedFileSharing\AppInfo\Application;
use OCA\FederatedFileSharing\Ocm\NotificationManager;
use OCP\AppFramework\Http;
use OCP\BackgroundJob\IJobList;
use OCP\Http\Client\IClientService;
use OCP\IConfig;
use GuzzleHttp\Exception\ClientException;

class Notifications {
	public const RESPONSE_FORMAT = 'json'; // default response format for ocs calls

	/** @var AddressHandler */
	private $addressHandler;

	/** @var IClientService */
	private $httpClientService;

	/** @var DiscoveryManager */
	private $discoveryManager;

	/** @var NotificationManager */
	private $notificationManager;

	/** @var IJobList  */
	private $jobList;

	/** @var IConfig */
	private $config;

	/** @var callable */
	private $remoteCheck;

	/**
	 * @param AddressHandler $addressHandler
	 * @param IClientService $httpClientService
	 * @param DiscoveryManager $discoveryManager
	 * @param IJobList $jobList
	 * @param IConfig $config
	 * @param callable|null $remoteCheck Prüfung für das Ziel jeder Nachricht an
	 *   einen anderen Server: callable(string $url, ?string $remote): ?array,
	 *   siehe \OCA\Files_Sharing\External\Manager::getAllowedAddresses(). Ohne
	 *   Angabe gilt die Prüfung der App, siehe Application::getRemoteCheck()
	 */
	public function __construct(
		AddressHandler $addressHandler,
		IClientService $httpClientService,
		DiscoveryManager $discoveryManager,
		NotificationManager $notificationManager,
		IJobList $jobList,
		IConfig $config,
		?callable $remoteCheck = null
	) {
		$this->addressHandler = $addressHandler;
		$this->httpClientService = $httpClientService;
		$this->discoveryManager = $discoveryManager;
		$this->notificationManager = $notificationManager;
		$this->jobList = $jobList;
		$this->config = $config;
		// Nie ungeprüft: Der Kern setzt diese Klasse auch selbst zusammen, und
		// dort kommt keine Angabe an.
		$this->remoteCheck = $remoteCheck ?? Application::getRemoteCheck();
	}

	/**
	 * send server-to-server share to remote server
	 *
	 * @param Address $shareWithAddress
	 * @param Address $ownerAddress
	 * @param Address $sharedByAddress
	 * @param string $token
	 * @param string $name
	 * @param string $remote_id
	 *
	 * @return bool|array true if successful or status information
	 *
	 * @throws \OC\HintException
	 * @throws \OC\ServerNotAvailableException
	 * @throws \Exception
	 */
	public function sendRemoteShare(
		Address $shareWithAddress,
		Address $ownerAddress,
		Address $sharedByAddress,
		$token,
		$name,
		$remote_id
	) {
		$remoteShareSuccess = false;
		if ($shareWithAddress->getUserId() && $shareWithAddress->getCloudId()) {
			$ocmAnswer = $this->sendOcmRemoteShare(
				$shareWithAddress,
				$ownerAddress,
				$sharedByAddress,
				$token,
				$name,
				$remote_id
			);
			if ($ocmAnswer === true) {
				$remoteShareSuccess = true;
			} else {
				$remoteShareSuccess = $this->sendPreOcmRemoteShare(
					$shareWithAddress,
					$ownerAddress,
					$sharedByAddress,
					$token,
					$name,
					$remote_id
				);
				// Die Absage auf die erste Anfrage hat die Gegenstelle gezählt und
				// die zweite womöglich deshalb gebremst. Dem Absender hilft der
				// Grund aus der ersten Antwort, nicht "zu viele Anfragen".
				$status = \is_array($remoteShareSuccess) ? ($remoteShareSuccess['ocs']['meta']['statuscode'] ?? null) : null;
				if ($status === Http::STATUS_TOO_MANY_REQUESTS && $ocmAnswer !== '') {
					$remoteShareSuccess['ocs']['meta']['message'] = $ocmAnswer;
				}
			}
		}
		if ($remoteShareSuccess === true) {
			\OC_Hook::emit(
				'OCP\Share',
				'federated_share_added',
				['server' => $shareWithAddress->getHostName()]
			);
		}
		return $remoteShareSuccess;
	}

	/**
	 * ask owner to re-share the file with the given user
	 *
	 * @param string $token
	 * @param int $id remote Id
	 * @param int $shareId internal share Id
	 * @param string $remote remote address of the owner
	 * @param string $shareWith
	 * @param int $permission
	 * @return bool|array
	 * @throws \Exception
	 */
	public function requestReShare($token, $id, $shareId, $remote, $shareWith, $permission) {
		$data = [
			'shareWith' => $shareWith,
			'senderId' => $shareId
		];
		$ocmNotification = $this->notificationManager->convertToOcmFileNotification($id, $token, 'reshare', $data);
		$ocmFields = $ocmNotification->toArray();

		$url = \rtrim(
			$this->addressHandler->removeProtocolFromUrl($remote),
			'/'
		);
		$result = $this->tryHttpPostToShareEndpoint($url, '/notifications', $ocmFields, true);
		if (isset($result['statusCode']) && $result['statusCode'] === Http::STATUS_CREATED) {
			$response = \json_decode($result['result'], true);
			if (\is_array($response) && isset($response['sharedSecret'], $response['providerId'])) {
				return [
					$response['sharedSecret'],
					$response['providerId']
				];
			}
			return true;
		}

		$fields = [
			'shareWith' => $shareWith,
			'token' => $token,
			'permission' => $permission,
			'remoteId' => $shareId
		];

		$url = $this->addressHandler->removeProtocolFromUrl($remote);
		$result = $this->tryHttpPostToShareEndpoint(\rtrim($url, '/'), '/' . $id . '/reshare', $fields);
		$status = \json_decode($result['result'], true);

		$httpRequestSuccessful = $result['success'];
		$validToken = isset($status['ocs']['data']['token']) && \is_string($status['ocs']['data']['token']);
		$validRemoteId = isset($status['ocs']['data']['remoteId']);

		if ($httpRequestSuccessful && $this->isOcsStatusOk($status) && $validToken && $validRemoteId) {
			return [
				$status['ocs']['data']['token'],
				$status['ocs']['data']['remoteId']
			];
		}

		return false;
	}

	/**
	 * send server-to-server unshare to remote server
	 *
	 * @param string $remote url
	 * @param int $id share id
	 * @param string $token
	 * @return bool
	 */
	public function sendRemoteUnShare($remote, $id, $token) {
		return $this->sendUpdateToRemote($remote, $id, $token, 'unshare');
	}

	/**
	 * send server-to-server unshare to remote server
	 *
	 * @param string $remote url
	 * @param int $id share id
	 * @param string $token
	 * @return bool
	 */
	public function sendRevokeShare($remote, $id, $token) {
		return $this->sendUpdateToRemote($remote, $id, $token, 'revoke');
	}

	/**
	 * send notification to remote server if the permissions was changed
	 *
	 * @param string $remote
	 * @param string $remoteId
	 * @param string $token
	 * @param int $permissions
	 * @return bool
	 */
	public function sendPermissionChange($remote, $remoteId, $token, $permissions) {
		return $this->sendUpdateToRemote($remote, $remoteId, $token, 'permissions', ['permissions' => $permissions]);
	}

	/**
	 * forward accept reShare to remote server
	 *
	 * @param string $remote
	 * @param string $remoteId
	 * @param string $token
	 */
	public function sendAcceptShare($remote, $remoteId, $token) {
		$this->sendUpdateToRemote($remote, $remoteId, $token, 'accept');
	}

	/**
	 * forward decline reShare to remote server
	 *
	 * @param string $remote
	 * @param string $remoteId
	 * @param string $token
	 */
	public function sendDeclineShare($remote, $remoteId, $token) {
		$this->sendUpdateToRemote($remote, $remoteId, $token, 'decline');
	}

	/**
	 * inform remote server whether server-to-server share was accepted/declined
	 *
	 * @param string $remote
	 * @param string $remoteId Share id on the remote host
	 * @param string $token
	 * @param string $action possible actions:
	 * 	                     accept, decline, unshare, revoke, permissions
	 * @param array $data
	 * @param int $try
	 *
	 * @return boolean
	 *
	 * @throws \Exception
	 */
	public function sendUpdateToRemote($remote, $remoteId, $token, $action, $data = [], $try = 0) {
		$ocmNotification = $this->notificationManager->convertToOcmFileNotification($remoteId, $token, $action, $data);
		$ocmFields = $ocmNotification->toArray();
		$url = \rtrim(
			$this->addressHandler->removeProtocolFromUrl($remote),
			'/'
		);
		$result = $this->tryToDeliver($url, '/notifications', $ocmFields, true);
		if (isset($result['statusCode']) && $result['statusCode'] === Http::STATUS_CREATED) {
			return true;
		}

		$fields = ['token' => $token];
		foreach ($data as $key => $value) {
			$fields[$key] = $value;
		}

		$url = \rtrim(
			$this->addressHandler->removeProtocolFromUrl($remote),
			'/'
		);
		$result = $this->tryToDeliver($url, '/' . $remoteId . '/' . $action, $fields);
		$status = \json_decode($result['result'], true);

		if ($result['success'] && $this->isOcsStatusOk($status)) {
			return true;
		} elseif ($try === 0) {
			// only add new job on first try
			$this->jobList->add(
				'OCA\FederatedFileSharing\BackgroundJob\RetryJob',
				[
					'remote' => $remote,
					'remoteId' => $remoteId,
					'token' => $token,
					'action' => $action,
					'data' => \json_encode($data),
					'try' => $try,
					'lastRun' => $this->getTimestamp()
				]
			);
		}

		return false;
	}

	/**
	 * return current timestamp
	 *
	 * @return int
	 */
	protected function getTimestamp() {
		return \time();
	}

	/**
	 * Wie tryHttpPostToShareEndpoint(), nur dass ein interner Fehler des anderen Servers nichts weiter heißt, als
	 * dass die Nachricht nicht angekommen ist. Als Ausnahme brach er den Vorgang hier ab: Der Eigentümer konnte eine
	 * Freigabe nicht zurückziehen, solange der Server des Empfängers mit 500 antwortete.
	 *
	 * @param string $remoteDomain
	 * @param string $urlSuffix
	 * @param array $fields
	 * @param bool $useOcm
	 * @return array
	 */
	private function tryToDeliver($remoteDomain, $urlSuffix, array $fields, $useOcm = false) {
		try {
			return $this->tryHttpPostToShareEndpoint($remoteDomain, $urlSuffix, $fields, $useOcm);
		} catch (\Exception $e) {
			return ['success' => false, 'result' => ''];
		}
	}

	/**
	 * try http post first with https and then with http as a fallback
	 *
	 * @param string $remoteDomain
	 * @param string $urlSuffix
	 * @param array $fields post parameters
	 * @param bool $useOcm send request to OCM endpoint instead of OCS
	 *
	 * @return array
	 *
	 * @throws \Exception
	 */
	protected function tryHttpPostToShareEndpoint($remoteDomain, $urlSuffix, array $fields, $useOcm = false) {
		$client = $this->httpClientService->newClient();
		$protocol = 'https://';
		$result = [
			'success' => false,
			'result' => '',
		];
		$try = 0;

		while ($result['success'] === false && $try < 2) {
			try {
				if ($useOcm) {
					$endpoint = $this->discoveryManager->getOcmShareEndpoint($protocol . $remoteDomain);
					$endpoint .= $urlSuffix;
				} else {
					$relativePath = $this->discoveryManager->getShareEndpoint($protocol . $remoteDomain);
					$endpoint = $protocol . $remoteDomain . $relativePath . $urlSuffix . '?format=' . self::RESPONSE_FORMAT;
				}

				$options = [
					'timeout' => 10,
					'connect_timeout' => 10,
				];
				// Wohin die Nachricht geht, bestimmt die Gegenstelle: beim
				// Annehmen oder Ablehnen einer Freigabe ihre gespeicherte
				// Adresse, bei OCM zusätzlich der Endpunkt, den sie nennt.
				// Ohne Prüfung gingen solche Anfragen auch an interne Adressen.
				$check = $this->remoteCheck;
				$remote = $protocol . $remoteDomain;
				$options[HttpClient::REMOTE_CHECK] = static function (string $url) use ($check, $remote): ?array {
					return $check($url, $remote);
				};
				$sendAs = $useOcm === true ? 'json' : 'form_params';
				$options[$sendAs] = $fields;
				$response = $client->post($endpoint, $options);
				$result['result'] = $response->getBody();
				$result['statusCode'] = $response->getStatusCode();
				$result['success'] = true;
				break;
			} catch (ClientException $e) {
				// this exceptions happens for http error code 40x which the server sends
				// if any data of the request is bad, ie. the username does not exist.
				// In that case we want to retrieve an error message.
				$response = $e->getResponse();
				$result['result'] = $response->getBody();
				$result['statusCode'] = $response->getStatusCode();
				// Dieselbe Anfrage noch einmal bekäme dieselbe Antwort und zählte
				// bei der Gegenstelle ein zweites Mal als abgewiesen.
				break;
			} catch (\Exception $e) {
				// if flat re-sharing is not supported by the remote server
				// we re-throw the exception and fall back to the old behaviour.
				// (flat re-shares has been introduced in ownCloud 9.1)
				if ($e->getCode() === Http::STATUS_INTERNAL_SERVER_ERROR) {
					throw $e;
				}

				$allowHttpFallback = $this->config->getSystemValue('sharing.federation.allowHttpFallback', false) === true;
				if (!$allowHttpFallback) {
					break;
				}
				$try++;
				$protocol = 'http://';
			}
		}

		return $result;
	}

	/**
	 * @param Address $shareWithAddress
	 * @param Address $ownerAddress
	 * @param Address $sharedByAddress
	 * @param $token
	 * @param $name
	 * @param $remote_id
	 * @return true|string true, wenn die Gegenstelle die Freigabe angenommen hat,
	 *   sonst der Grund, den sie nennt, oder eine leere Zeichenkette
	 * @throws \Exception
	 */
	protected function sendOcmRemoteShare(Address $shareWithAddress, Address $ownerAddress, Address $sharedByAddress, $token, $name, $remote_id) {
		$fields = [
			'shareWith' => $shareWithAddress->getCloudId(),
			'name' => $name,
			'providerId' => (string) $remote_id,
			'owner' => $ownerAddress->getCloudId(),
			'ownerDisplayName' => $ownerAddress->getDisplayName(),
			'sender' => $sharedByAddress->getCloudId(),
			'senderDisplayName' => $sharedByAddress->getDisplayName(),
			'shareType' => 'user',
			'resourceType' => 'file',
			'protocol' => [
				'name' => 'webdav',
				'options' => [
					'sharedSecret' => $token
				]
			]
		];

		$url = $shareWithAddress->getHostName();
		$result = $this->tryToDeliver($url, '/shares', $fields, true);

		if (isset($result['statusCode']) && $result['statusCode'] === Http::STATUS_CREATED) {
			return true;
		}
		$answer = \json_decode((string)$result['result'], true);
		$message = \is_array($answer) ? ($answer['message'] ?? '') : '';
		return \is_string($message) ? $message : '';
	}

	/**
	 * @param Address $shareWithAddress
	 * @param Address $ownerAddress
	 * @param Address $sharedByAddress
	 * @param $token
	 * @param $name
	 * @param $remote_id
	 * @return array|bool
	 * @throws \Exception
	 */
	protected function sendPreOcmRemoteShare(Address $shareWithAddress, Address $ownerAddress, Address $sharedByAddress, $token, $name, $remote_id) {
		$fields = [
			'shareWith' => $shareWithAddress->getUserId(),
			'token' => $token,
			'name' => $name,
			'remoteId' => $remote_id,
			'owner' => $ownerAddress->getUserId(),
			'ownerFederatedId' => $ownerAddress->getCloudId(),
			'sharedBy' => $sharedByAddress->getUserId(),
			'sharedByFederatedId' => $sharedByAddress->getUserId(),
			'remote' => $this->addressHandler->generateRemoteURL(),
		];
		$url = $shareWithAddress->getHostName();
		$result = $this->tryToDeliver($url, '', $fields);
		$status = \json_decode($result['result'], true);
		if ($result['success'] && $this->isOcsStatusOk($status)) {
			return true;
		}
		// Nextcloud nimmt von einem anderen Server nur wenige neue Freigaben je
		// Zeitraum an und antwortet danach mit 429 ohne Inhalt. Ohne diesen
		// Vermerk hieße es beim Absender, der Empfänger sei nicht zu finden.
		if (($result['statusCode'] ?? null) === Http::STATUS_TOO_MANY_REQUESTS && !isset($status['ocs']['meta'])) {
			return ['ocs' => ['meta' => ['status' => 'failure', 'statuscode' => Http::STATUS_TOO_MANY_REQUESTS]]];
		}
		return $status;
	}

	/**
	 * Validate ocs response - 100 or 200 means success
	 *
	 * @param array $status
	 *
	 * @return bool
	 */
	private function isOcsStatusOk($status): bool {
		$statusCode = $status['ocs']['meta']['statuscode'] ?? 500;
		return \in_array($statusCode, [100, 200], true);
	}
}
