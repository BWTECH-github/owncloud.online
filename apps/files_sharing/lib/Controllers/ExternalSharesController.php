<?php
/**
 * @author Björn Schießle <bjoern@schiessle.org>
 * @author Lukas Reschke <lukas@statuscode.ch>
 * @author Morris Jobke <hey@morrisjobke.de>
 * @author Robin Appelman <icewind@owncloud.com>
 * @author Roeland Jago Douma <rullzer@owncloud.com>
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

namespace OCA\Files_Sharing\Controllers;

use GuzzleHttp\Exception\ConnectException;
use OCO\Security\Bruteforce\Throttler;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\DataResponse;
use OCP\AppFramework\Http\JSONResponse;
use OCP\Http\Client\IClientService;
use OCP\IConfig;
use OCP\IRequest;
use Symfony\Component\EventDispatcher\EventDispatcherInterface;
use Symfony\Component\EventDispatcher\GenericEvent;

/**
 * Class ExternalSharesController
 *
 * @package OCA\Files_Sharing\Controllers
 */
class ExternalSharesController extends Controller {
	/** @var \OCA\Files_Sharing\External\Manager */
	private $externalManager;
	/** @var IClientService */
	private $clientService;
	/**
	 * @var \Symfony\Component\EventDispatcher\EventDispatcherInterface
	 */
	private $dispatcher;

	/** @var IConfig $config */
	private $config;

	/** @var Throttler|null spaet aufgeloest, siehe getThrottler() */
	private $throttler = null;

	/** Eigene Aktion der Bremse; darf sich mit keiner anderen vermischen. */
	private const THROTTLE_ACTION = 'federation_probe';

	/**
	 * Feste Kennung: Gezaehlt wird der Aufrufer, nicht das Ziel - sonst haette
	 * jeder abgeklopfte Port seinen eigenen Zaehler.
	 */
	private const THROTTLE_IDENTIFIER = 'testremote';

	public const group_share_type = "group";
	/**
	 * ExternalSharesController constructor.
	 *
	 * @param string $appName
	 * @param IRequest $request
	 * @param \OCA\Files_Sharing\External\Manager $externalManager
	 * @param IClientService $clientService
	 * @param EventDispatcherInterface $eventDispatcher
	 * @param IConfig $config
	 */
	public function __construct(
		$appName,
		IRequest $request,
		\OCA\Files_Sharing\External\Manager $externalManager,
		IClientService $clientService,
		EventDispatcherInterface $eventDispatcher,
		IConfig $config
	) {
		parent::__construct($appName, $request);
		$this->externalManager = $externalManager;
		$this->clientService = $clientService;
		$this->dispatcher = $eventDispatcher;
		$this->config = $config;
	}

	/**
	 * @NoAdminRequired
	 * @NoOutgoingFederatedSharingRequired
	 *
	 * @return JSONResponse
	 */
	public function index() {
		$federatedGroupResult = [];
		$groupExternalManager = $this->initGroupExternalManager();
		if ($groupExternalManager !== null) {
			$federatedGroupResult = $groupExternalManager->getOpenShares();
		}
		$result = array_merge($federatedGroupResult, $this->externalManager->getOpenShares());
		return new JSONResponse($result);
	}

	/**
	 * @NoAdminRequired
	 * @NoOutgoingFederatedSharingRequired
	 *
	 * @param int $id
	 * @param string $share_type
	 * @return JSONResponse
	 */
	public function create($id, $share_type) {
		$manager = $this->getManagerForShareType($share_type);
		$shareInfo = $manager->getShare($id);
		
		if ($shareInfo !== false) {
			$mountPoint = $manager->getShareRecipientMountPoint($shareInfo);
			$fileId = $manager->getShareFileId($shareInfo, $mountPoint);

			$event = new GenericEvent(
				null,
				[
					'shareAcceptedFrom' => $shareInfo['owner'],
					'sharedAcceptedBy' => $shareInfo['user'],
					'sharedItem' => $shareInfo['name'],
					'remoteUrl' => $shareInfo['remote'],
					'shareId' => $id,
					'fileId' => $fileId,
					'shareRecipient' => $shareInfo['user'],
				]
			);
			$this->dispatcher->dispatch($event, 'remoteshare.accepted');
			$manager->acceptShare($id);
		}
		return new JSONResponse();
	}

	/**
	 * @NoAdminRequired
	 * @NoOutgoingFederatedSharingRequired
	 *
	 * @param integer $id
	 * @return JSONResponse
	 */
	public function destroy($id, $share_type) {
		$manager = $this->getManagerForShareType($share_type);
		$shareInfo = $manager->getShare($id);
		if ($shareInfo !== false) {
			$event = new GenericEvent(
				null,
				[
					'shareAcceptedFrom' => $shareInfo['owner'],
					'sharedAcceptedBy' => $shareInfo['user'],
					'sharedItem' => $shareInfo['name'],
					'remoteUrl' => $shareInfo['remote']
				]
			);
			$this->dispatcher->dispatch($event, 'remoteshare.declined');
			$manager->declineShare($id);
		}
		return new JSONResponse();
	}

	private function initGroupExternalManager() {
		// Allow other apps to add an external manager for user-to-group shares
		$managerClass = $this->config->getSystemValue('sharing.groupExternalManager');
		if ($managerClass !== '') {
			return \OC::$server->query($managerClass);
		}
		return null;
	}

	private function getManagerForShareType($share_type) {
		$groupExternalManager = $this->initGroupExternalManager();
		if ($share_type === self::group_share_type && $groupExternalManager !== null) {
			$manager = $groupExternalManager;
		} else {
			$manager = $this->externalManager;
		}
		return $manager;
	}

	/**
	 * Prueft, ob unter der angegebenen Adresse eine foederierbare Instanz steht.
	 *
	 * Der Weg bleibt oeffentlich: Die Seite eines oeffentlichen Links ruft ihn
	 * auf (apps/files_sharing/js/public.js), also gerade Besucher ohne Konto.
	 *
	 * DER ANGRIFF: Ohne Bremse laesst sich der Server damit beliebig oft
	 * anweisen, eine Verbindung nach aussen aufzubauen. Zwei Folgen, beide am
	 * laufenden System belegt: ein Erreichbarkeits-Orakel fuer fremde Adressen
	 * (Antwort http/https/false plus deutlicher Laufzeitunterschied) und eine
	 * Protokollflut - je Aufruf wurden rund 21 KB in owncloud.log geschrieben,
	 * wenige Anfragen fuellen so die Platte.
	 *
	 * DER FIX hat zwei Haelften: WELCHE Ziele ueberhaupt zulaessig sind, klaert
	 * Manager::isRemoteAllowed(); hier steht die Mengenbegrenzung. Der Zaehler
	 * laeuft bewusst auf einer festen Kennung statt auf der Zieladresse - sonst
	 * bekaeme ein Angreifer, der viele Adressen abklopft, fuer jede einen
	 * frischen Zaehler, und genau das Abklopfen soll die Bremse treffen.
	 *
	 * @PublicPage
	 * @NoOutgoingFederatedSharingRequired
	 * @NoIncomingFederatedSharingRequired
	 *
	 * @param string $remote
	 * @return DataResponse
	 */
	public function testRemote($remote) {
		$throttler = $this->getThrottler();
		if ($throttler !== null) {
			$ip = $this->request->getRemoteAddress();
			$retryAfter = $throttler->getRetryAfter(self::THROTTLE_ACTION, $ip, self::THROTTLE_IDENTIFIER);
			if ($retryAfter > 0) {
				$response = new DataResponse(false, Http::STATUS_TOO_MANY_REQUESTS);
				$response->addHeader('Retry-After', (string)$retryAfter);
				return $response;
			}
			$throttler->registerAttempt(self::THROTTLE_ACTION, $ip, self::THROTTLE_IDENTIFIER);
		}

		$response = $this->externalManager->testRemoteUrl($this->clientService, $remote);
		return new DataResponse($response);
	}

	/**
	 * Die Bremse, spaet aufgeloest - dasselbe Muster wie in
	 * core/Controller/LoginController.
	 *
	 * @return Throttler|null null, wenn sie sich nicht aufloesen laesst; die
	 *         Pruefung laeuft dann ungedrosselt weiter, statt mit einem Fehler
	 *         stehenzubleiben.
	 */
	private function getThrottler() {
		if ($this->throttler === null) {
			try {
				$this->throttler = \OC::$server->query(Throttler::class);
			} catch (\Throwable $e) {
				return null;
			}
		}
		return $this->throttler;
	}
}
