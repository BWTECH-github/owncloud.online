<?php
/**
 * @author Viktar Dubiniuk <dubiniuk@owncloud.com>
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
 *   - incoming shares: check the remote, slow down refused requests
 *   - incoming shares: limit parallel checks, refuse lists instead of values
 */

namespace OCA\FederatedFileSharing\Middleware;

use OCA\FederatedFileSharing\Address;
use OCA\FederatedFileSharing\AddressHandler;
use OCA\FederatedFileSharing\AppInfo\Application;
use OCA\FederatedFileSharing\FederatedShareProvider;
use OCA\FederatedFileSharing\Ocm\Exception\BadRequestException;
use OCA\FederatedFileSharing\Ocm\Exception\ForbiddenException;
use OCA\FederatedFileSharing\Ocm\Exception\NotImplementedException;
use OCA\FederatedFileSharing\Ocm\Exception\TooManyRequestsException;
use OCO\Security\Bruteforce\Throttler;
use OCP\Constants;
use OCP\App\IAppManager;
use OCP\ILogger;
use OCP\IUserManager;
use OCP\Share;
use OCP\Share\IShare;

/**
 * Class OcmMiddleware
 *
 * @package OCA\FederatedFileSharing\Controller\Middleware
 */
class OcmMiddleware {
	/**
	 * @var FederatedShareProvider
	 */
	protected $federatedShareProvider;

	/**
	 * @var IAppManager
	 */
	protected $appManager;

	/**
	 * @var IUserManager
	 */
	protected $userManager;

	/**
	 * @var AddressHandler
	 */
	protected $addressHandler;

	/**
	 * @var ILogger
	 */
	protected $logger;

	/**
	 * Aktion, unter der abgewiesene eingehende Freigaben gezählt werden.
	 */
	public const THROTTLE_ACTION = 'federated_share_refused';

	/**
	 * @var callable callable(string $url, ?string $remote): ?array, siehe
	 *   \OCA\Files_Sharing\External\Manager::getAllowedAddresses()
	 */
	protected $remoteCheck;

	/**
	 * @var Throttler|null
	 */
	protected $throttler;

	/**
	 * constructor.
	 *
	 * @param FederatedShareProvider $federatedShareProvider
	 * @param IAppManager $appManager
	 * @param IUserManager $userManager
	 * @param AddressHandler $addressHandler
	 * @param ILogger $logger
	 * @param callable|null $remoteCheck Prüfung der Gegenstelle einer eingehenden
	 *   Freigabe; ohne Angabe gilt die Prüfung der App, siehe
	 *   Application::getRemoteCheck()
	 * @param Throttler|null $throttler Bremse für abgewiesene Anfragen
	 */
	public function __construct(
		FederatedShareProvider $federatedShareProvider,
		IAppManager $appManager,
		IUserManager $userManager,
		AddressHandler $addressHandler,
		ILogger $logger,
		?callable $remoteCheck = null,
		?Throttler $throttler = null
	) {
		$this->federatedShareProvider = $federatedShareProvider;
		$this->appManager = $appManager;
		$this->userManager = $userManager;
		$this->addressHandler = $addressHandler;
		$this->logger = $logger;
		// Nie ungeprüft: Die Regler dieser App setzt der Kern selbst zusammen
		// (\OC\AppFramework\App::main() über den Klassennamen), und dort kommt
		// keine Angabe an.
		$this->remoteCheck = $remoteCheck ?? Application::getRemoteCheck();
		$this->throttler = $throttler;
	}

	/**
	 * Eine eingehende Freigabe taugt nur, wenn dieser Server auf ihre
	 * Gegenstelle zugreifen darf. Die Endpunkte brauchen keine Anmeldung:
	 * Ohne diese Prüfung ließ sich eine Freigabe mit einer internen Adresse
	 * anlegen, und schon das Annehmen oder Ablehnen schickte Anfragen dorthin.
	 *
	 * Geprüft wird die Adresse, die gespeichert würde - sie kann aus der
	 * Kennung des Besitzers stammen statt aus dem Parameter "remote". Ohne
	 * Schema gilt https, so wie beim Einhängen (External\MountProvider).
	 *
	 * @param string $origin Address::getOrigin() des Besitzers
	 * @param string $ip Adresse des Aufrufers
	 * @throws BadRequestException
	 */
	public function assertRemoteAllowed($origin, $ip) {
		$url = \strpos((string)$origin, '://') === false ? 'https://' . $origin : (string)$origin;
		if ($this->checkRemote($url, (string)$ip) === null) {
			throw new BadRequestException('The server of this share is not an allowed remote');
		}
	}

	/**
	 * Die Prüfung löst den Namen der Gegenstelle auf. Antwortet dessen
	 * Nameserver nicht, dauert das rund zehn Sekunden, und so lange belegt der
	 * Aufruf einen Prozess des Webservers. Deshalb zählt jede Prüfung schon,
	 * während sie läuft: Mehr als zwanzig zugleich bekommt eine Adresse nicht.
	 *
	 * Jede zählt unter einer eigenen Kennung. Unter einer gemeinsamen nähmen
	 * sich gleichzeitige Freigaben eines Servers die drei Freiversuche weg, die
	 * es je Kennung gibt.
	 *
	 * @param string $url
	 * @param string $ip
	 * @return string[]|null siehe $remoteCheck
	 */
	private function checkRemote(string $url, string $ip): ?array {
		if ($this->throttler === null) {
			return ($this->remoteCheck)($url, $url);
		}
		$running = 'running check ' . \bin2hex(\random_bytes(8));
		$this->throttler->registerAttempt(self::THROTTLE_ACTION, $ip, $running);
		try {
			return ($this->remoteCheck)($url, $url);
		} finally {
			$this->throttler->resetDelay(self::THROTTLE_ACTION, $ip, $running);
		}
	}

	/**
	 * Wer zu oft abgewiesen wurde, wartet. Gezählt wird je Aufrufer und Name
	 * (drei frei) und je Aufrufer (zwanzig frei), siehe Throttler.
	 *
	 * @param string $ip Adresse des Aufrufers
	 * @param string $shareWith Name, an den die Freigabe gehen soll, ohne den
	 *   Server: Was dahinter steht, wählt der Aufrufer, und es ändert nichts
	 *   daran, wen er meint
	 * @throws TooManyRequestsException
	 */
	public function assertNotThrottled($ip, $shareWith) {
		if ($this->throttler === null) {
			return;
		}
		$retryAfter = $this->throttler->getRetryAfter(self::THROTTLE_ACTION, (string)$ip, (string)$shareWith);
		if ($retryAfter > 0) {
			throw new TooManyRequestsException($retryAfter);
		}
	}

	/**
	 * Zählt eine abgewiesene eingehende Freigabe: unbekannter Name oder nicht
	 * erlaubte Gegenstelle. Ohne Zähler ließen sich Benutzernamen in beliebiger
	 * Zahl durchprobieren - die Antwort verrät, ob es einen Namen gibt.
	 *
	 * @param string $ip Adresse des Aufrufers
	 * @param string $shareWith wie bei assertNotThrottled()
	 */
	public function countRefusedShare($ip, $shareWith) {
		if ($this->throttler !== null) {
			$this->throttler->registerAttempt(self::THROTTLE_ACTION, (string)$ip, (string)$shareWith);
		}
	}

	/**
	 * Eine Liste, wo ein Wert erwartet wird (owner[]=x), endete in einem
	 * TypeError: Die Anfrage zählte nicht, und jede schrieb einen Fehler mit
	 * Stapelabzug ins Protokoll.
	 *
	 * @param array $params null ist erlaubt, siehe assertNotNull()
	 * @throws BadRequestException
	 */
	public function assertPlainValues(array $params) {
		foreach ($params as $name => $value) {
			if ($value !== null && !\is_scalar($value)) {
				throw new BadRequestException("Parameter must be a single value: $name");
			}
		}
	}

	/**
	 * Check if value an array has any null item
	 *
	 * @param string[] $params
	 *
	 * @return void
	 *
	 * @throws BadRequestException
	 */
	public function assertNotNull($params) {
		if (\is_array($params)) {
			$nullKeys = \array_keys(
				\array_filter(
					$params,
					function ($b) {
						return $b === null;
					}
				)
			);
			if (\count($nullKeys) > 0) {
				$nullKeysAsString = \implode(',', $nullKeys);
				throw new BadRequestException(
					"Required parameters are missing: $nullKeysAsString"
				);
			}
		}
	}

	/**
	 * Get share by id, validate its type and token
	 *
	 * @param int $id
	 * @param string $sharedSecret
	 *
	 * @return IShare
	 *
	 * @throws BadRequestException
	 * @throws ForbiddenException
	 */
	public function getValidShare($id, $sharedSecret) {
		try {
			$share = $this->federatedShareProvider->getShareById($id);
		} catch (Share\Exceptions\ShareNotFound $e) {
			throw new BadRequestException("Share with id {$id} does not exist");
		}
		if ($share->getShareType() !== FederatedShareProvider::SHARE_TYPE_REMOTE) {
			throw new BadRequestException("Share with id {$id} does not exist");
		}

		if ($share->getToken() !== $sharedSecret) {
			throw new ForbiddenException("The secret does not match");
		}
		return $share;
	}

	/**
	 * @param IShare $share
	 *
	 * @return void
	 *
	 * @throws BadRequestException
	 */
	public function assertSharingPermissionSet(IShare $share) {
		$reSharingAllowed = $share->getPermissions() & Constants::PERMISSION_SHARE;
		if (!$reSharingAllowed) {
			throw new BadRequestException("Owner restricted sharing for this resource");
		}
	}

	/**
	 * @param Address $user1
	 * @param Address $user2
	 *
	 * @return void
	 *
	 * @throws ForbiddenException
	 */
	public function assertNotSameUser(Address $user1, Address $user2) {
		if ($user1->equalTo($user2)) {
			throw new ForbiddenException('Sharing back to the owner is not allowed');
		}
	}

	/**
	 * Make sure that incoming shares are enabled
	 *
	 * @return void
	 *
	 * @throws NotImplementedException
	 */
	public function assertIncomingSharingEnabled() {
		if (!$this->appManager->isEnabledForUser('files_sharing')
			|| !$this->federatedShareProvider->isIncomingServer2serverShareEnabled()
		) {
			throw new NotImplementedException();
		}
	}

	/**
	 * Make sure that outgoing shares are enabled
	 *
	 * @return void
	 *
	 * @throws NotImplementedException
	 */
	public function assertOutgoingSharingEnabled() {
		if (!$this->appManager->isEnabledForUser('files_sharing')
			|| !$this->federatedShareProvider->isOutgoingServer2serverShareEnabled()
		) {
			throw new NotImplementedException();
		}
	}

	/**
	 * Drop unused bits for permissions
	 *
	 * @param int $permissions
	 *
	 * @return int
	 */
	public function normalizePermissions($permissions) {
		$mask = Constants::PERMISSION_READ
			| Constants::PERMISSION_CREATE
			| Constants::PERMISSION_UPDATE
			| Constants::PERMISSION_SHARE;
		return $mask & $permissions;
	}
}
