<?php
/**
 * @author Jesús Macias <jmacias@solidgear.es>
 * @author Juan Pablo Villafáñez <jvillafanez@solidgear.es>
 * @author Robin Appelman <icewind@owncloud.com>
 * @author Robin McCorkell <robin@mccorkell.me.uk>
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
 * Modified by BW-Tech GmbH on 2026-08-06.
 * Changes:
 *   - satisfy the code style check on the two touched files
 *   - close the open items from the v11.0.0 security delta
 *   - check for the identifier alias for the storage backend (#41538)
 *   - refuse hosts in the own network with 'files_external_allow_local_hosts' => false
 *   - confirm a changed SSH host key by entering the host again
 */

namespace OCA\Files_External\Controller;

use OC\Files\Storage\DAV;
use OC\Http\Client\PublicAddressCheck;
use OCA\Files_External\Lib\SftpHostKeyChangedException;
use OCA\Files_External\Lib\SftpHostKeys;
use OCA\Files_External\Lib\Storage\SFTP;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\DataResponse;
use OCP\Files\External\Auth\AuthMechanism;
use OCP\Files\External\Backend\Backend;
use OCP\Files\External\InsufficientDataForMeaningfulAnswerException;
use OCP\Files\External\IStorageConfig;
use OCP\Files\External\NotFoundException;
use OCP\Files\External\Service\IStoragesService;
use OCP\Files\StorageNotAvailableException;
use OCP\IL10N;
use OCP\ILogger;
use OCP\IRequest;

/**
 * Base class for storages controllers
 */
abstract class StoragesController extends Controller {
	/**
	 * L10N service
	 *
	 * @var IL10N
	 */
	protected $l10n;

	/**
	 * Storages service
	 *
	 * @var IStoragesService
	 */
	protected $service;

	/**
	 * @var ILogger
	 */
	protected $logger;

	/**
	 * Creates a new storages controller.
	 *
	 * @param string $AppName application name
	 * @param IRequest $request request object
	 * @param IL10N $l10n l10n service
	 * @param IStoragesService $storagesService storage service
	 * @param ILogger $logger
	 */
	public function __construct(
		$AppName,
		IRequest $request,
		IL10N $l10n,
		IStoragesService $storagesService,
		ILogger $logger
	) {
		parent::__construct($AppName, $request);
		$this->l10n = $l10n;
		$this->service = $storagesService;
		$this->logger = $logger;
	}

	/**
	 * Create a storage from its parameters
	 *
	 * @param string $mountPoint storage mount point
	 * @param string $backend backend identifier
	 * @param string $authMechanism authentication mechanism identifier
	 * @param array $backendOptions backend-specific options
	 * @param array|null $mountOptions mount-specific options
	 * @param array|null $applicableUsers users for which to mount the storage
	 * @param array|null $applicableGroups groups for which to mount the storage
	 * @param int|null $priority priority
	 *
	 * @return IStorageConfig|DataResponse
	 */
	protected function createStorage(
		$mountPoint,
		$backend,
		$authMechanism,
		$backendOptions,
		$mountOptions = null,
		$applicableUsers = null,
		$applicableGroups = null,
		$priority = null
	) {
		try {
			return $this->service->createStorage(
				$mountPoint,
				$backend,
				$authMechanism,
				$backendOptions,
				$mountOptions,
				$applicableUsers,
				$applicableGroups,
				$priority
			);
		} catch (\InvalidArgumentException $e) {
			$this->logger->logException($e);
			return new DataResponse(
				[
					'message' => (string)$this->l10n->t('Invalid backend or authentication mechanism class')
				],
				Http::STATUS_UNPROCESSABLE_ENTITY
			);
		}
	}

	/**
	 * Validate storage config
	 *
	 * @param IStorageConfig $storage storage config
	 *1
	 * @return DataResponse|null returns response in case of validation error
	 */
	protected function validate(IStorageConfig $storage) {
		$mountPoint = $storage->getMountPoint();
		if ($mountPoint === '' || $mountPoint === '/') {
			return new DataResponse(
				[
					'message' => (string)$this->l10n->t('Invalid mount point')
				],
				Http::STATUS_UNPROCESSABLE_ENTITY
			);
		}

		if ($storage->getBackendOption('objectstore')) {
			// objectstore must not be sent from client side
			return new DataResponse(
				[
					'message' => (string)$this->l10n->t('Objectstore forbidden')
				],
				Http::STATUS_UNPROCESSABLE_ENTITY
			);
		}

		/** @var Backend */
		$backend = $storage->getBackend();
		/** @var AuthMechanism */
		$authMechanism = $storage->getAuthMechanism();
		if ($backend->checkDependencies()) {
			// invalid backend
			return new DataResponse(
				[
					'message' => (string)$this->l10n->t('Invalid storage backend "%s"', [
						$backend->getIdentifier()
					])
				],
				Http::STATUS_UNPROCESSABLE_ENTITY
			);
		}

		if (!$backend->isVisibleFor($this->service->getVisibilityType())) {
			// not permitted to use backend
			return new DataResponse(
				[
					'message' => (string)$this->l10n->t('Not permitted to use backend "%s"', [
						$backend->getIdentifier()
					])
				],
				Http::STATUS_FORBIDDEN
			);
		}
		if (!$authMechanism->isVisibleFor($this->service->getVisibilityType())) {
			// not permitted to use auth mechanism
			return new DataResponse(
				[
					'message' => (string)$this->l10n->t('Not permitted to use authentication mechanism "%s"', [
						$authMechanism->getIdentifier()
					])
				],
				Http::STATUS_FORBIDDEN
			);
		}

		if (!$backend->validateStorage($storage)) {
			// unsatisfied parameters
			return new DataResponse(
				[
					'message' => (string)$this->l10n->t('Unsatisfied backend parameters')
				],
				Http::STATUS_UNPROCESSABLE_ENTITY
			);
		}
		if (!$authMechanism->validateStorage($storage)) {
			// unsatisfied parameters
			return new DataResponse(
				[
					'message' => (string)$this->l10n->t('Unsatisfied authentication mechanism parameters')
				],
				Http::STATUS_UNPROCESSABLE_ENTITY
			);
		}

		if (!$this->isHostAllowed($storage)) {
			return new DataResponse(
				[
					'message' => (string)$this->l10n->t('This host is not allowed: it is this server itself, belongs to an internal network or its name cannot be resolved.')
				],
				Http::STATUS_UNPROCESSABLE_ENTITY
			);
		}

		return null;
	}

	/**
	 * Darf der Speicher auf den angegebenen Rechner zeigen? Ab Werk auf jeden,
	 * mit 'files_external_allow_local_hosts' => false nur auf öffentliche.
	 *
	 * WebDAV prüft danach noch jede Verbindung und jede Weiterleitung, siehe
	 * \OC\Files\Storage\DAV::getRemoteCheck(). SFTP, SMB und die Speicher
	 * anderer Apps werden nur hier geprüft, also beim Speichern.
	 */
	private function isHostAllowed(IStorageConfig $storage): bool {
		$check = PublicAddressCheck::forExternalStorages(\OC::$server->getConfig());
		if ($check === null) {
			return true;
		}
		$class = $storage->getBackend()->getStorageClass();
		$mayHaveScheme = \is_a($class, DAV::class, true) || \is_a($class, SFTP::class, true);
		// "hostname" heißt das Feld bei files_external_s3
		foreach (['host', 'hostname'] as $option) {
			$host = $storage->getBackendOption($option);
			if ($host !== null && $host !== '' && !(\is_string($host) && $check->isOutside($host, $mayHaveScheme))) {
				return false;
			}
		}
		return true;
	}

	protected function manipulateStorageConfig(IStorageConfig $storage) {
		/** @var AuthMechanism */
		$authMechanism = $storage->getAuthMechanism();
		$authMechanism->manipulateStorageConfig($storage);
		/** @var Backend */
		$backend = $storage->getBackend();
		$backend->manipulateStorageConfig($storage);
	}

	/**
	 * Besitzer, wenn die Einhängung die eigene eines Benutzers ist und ihr
	 * Speicher damit eine eigene Speicher-ID bekommt; sonst leer.
	 *
	 * @param IStorageConfig $storage
	 * @return string
	 */
	protected function personalOwner(IStorageConfig $storage) {
		return \OC\Files\External\PersonalStorageId::ownerOf($storage);
	}

	/**
	 * Darf, wer hier speichert, einen geänderten SSH-Schlüssel bestätigen? Für
	 * eigene Einhängungen ihr Besitzer. Die Schlüssel, die für alle gelten,
	 * bestätigt nur die Verwaltung.
	 *
	 * @param string $owner siehe SftpHostKeys
	 */
	protected function mayConfirmHostKey(string $owner): bool {
		return $owner !== '';
	}

	/**
	 * Meldet sich ein SFTP-Server mit einem anderen Schlüssel als bisher,
	 * bleibt der Speicher zu, bis jemand den Host neu eingibt. Dann gilt der
	 * Schlüssel, der zuletzt abgewiesen wurde.
	 */
	protected function confirmHostKey(IStorageConfig $storage): void {
		$owner = $this->personalOwner($storage);
		$host = $storage->getBackendOption('host');
		if (\is_string($host)
			&& $this->mayConfirmHostKey($owner)
			&& \is_a($storage->getBackend()->getStorageClass(), SFTP::class, true)
		) {
			(new SftpHostKeys(\OC::$server->getCredentialsManager()))->trustRejected($owner, ...SFTP::splitHost($host));
		}
	}

	/**
	 * Check whether the given storage is available / valid.
	 *
	 * Note that this operation can be time consuming depending
	 * on whether the remote storage is available or not.
	 *
	 * @param IStorageConfig $storage storage configuration
	 * @param bool $testOnly whether to storage should only test the connection or do more things
	 */
	protected function updateStorageStatus(IStorageConfig &$storage, $testOnly = true) {
		try {
			$this->manipulateStorageConfig($storage);

			/** @var Backend */
			$backend = $storage->getBackend();
			// update status (can be time-consuming)
			$storage->setStatus(
				\OC_Mount_Config::getBackendStatus(
					$backend->getStorageClass(),
					$storage->getBackendOptions(),
					false,
					$testOnly,
					$this->personalOwner($storage)
				)
			);
			// SEC-26: Die rohe Exception-Meldung darf nicht an den Client zurueck.
			// Bei Guzzle-/cURL-Fehlern steht darin die aufgeloeste interne IP, der
			// Port und der Unterschied zwischen "Host existiert nicht" und
			// "Verbindung abgelehnt". Ein Nutzer, der externe Speicher anlegen darf,
			// koennte damit durch gezielt gesetzte Ziel-Hosts die interne
			// Netz-Topologie kartieren - die Aufklaerungsphase fuer SSRF.
			// Vollstaendig ins Log, generisch an den Client.
		} catch (InsufficientDataForMeaningfulAnswerException $e) {
			$status = $e->getCode() ? $e->getCode() : StorageNotAvailableException::STATUS_INDETERMINATE;
			$this->logger->logException($e, ['app' => 'files_external']);
			$storage->setStatus(
				$status,
				$this->l10n->t('Insufficient data')
			);
		} catch (StorageNotAvailableException $e) {
			$this->logger->logException($e, ['app' => 'files_external']);
			$storage->setStatus(
				$e->getCode(),
				$this->statusMessage($e)
			);
		} catch (\Exception $e) {
			// FIXME: convert storage exceptions to StorageNotAvailableException
			$this->logger->logException($e, ['app' => 'files_external']);
			$storage->setStatus(
				StorageNotAvailableException::STATUS_ERROR,
				$this->l10n->t('Storage connection error. See server log for details.')
			);
		}
	}

	/**
	 * Fester, übersetzter Text je Status für die Oberfläche (Statuspunkt der
	 * Einstellungen, Fehlerdialog und Kennwortabfrage der Dateien).
	 *
	 * Nie die Meldung der Ausnahme (SEC-26, siehe oben). Vorher stand für
	 * jeden Status derselbe Satz da: abgelehnte Anmeldung, Zeitüberschreitung
	 * und nicht erreichbarer Server sahen gleich aus.
	 *
	 * Die Anmeldesperre der Netzlaufwerke (wnd, PasswordLockoutException)
	 * trägt denselben Status wie ein falsches Passwort. Ihr eigener Text nennt
	 * Benutzer, Server und Freigabe und geht nur ins Protokoll; hier steht ein
	 * fester Satz, damit niemand weiter Passwörter probiert, die gar nicht
	 * mehr geprüft werden. Die Klasse steht als Zeichenkette da: der Kern
	 * kennt die App nicht, is_a() lädt nichts nach.
	 *
	 * @param StorageNotAvailableException $e
	 * @return string
	 */
	protected function statusMessage(StorageNotAvailableException $e) {
		for ($ursache = $e; $ursache !== null; $ursache = $ursache->getPrevious()) {
			if (\is_a($ursache, 'OCA\WND_Custom\Exception\PasswordLockoutException')) {
				return (string)$this->l10n->t('This account is locked after too many failed sign-ins. Try again later or contact your administrator.');
			}
		}
		if ($e instanceof SftpHostKeyChangedException) {
			return $this->mayConfirmHostKey($e->getOwner())
				? (string)$this->l10n->t('The server identifies itself with a different SSH key than before. If this is expected, enter the host again to trust the new key.')
				: (string)$this->l10n->t('The server identifies itself with a different SSH key than before. Contact your administrator.');
		}
		switch ($e->getCode()) {
			case StorageNotAvailableException::STATUS_INCOMPLETE_CONF:
				return (string)$this->l10n->t('The configuration is incomplete.');
			case StorageNotAvailableException::STATUS_UNAUTHORIZED:
				return (string)$this->l10n->t('Sign-in rejected. Check user name and password.');
			case StorageNotAvailableException::STATUS_TIMEOUT:
				return (string)$this->l10n->t('The server does not respond.');
			case StorageNotAvailableException::STATUS_NETWORK_ERROR:
				return (string)$this->l10n->t('The server cannot be reached.');
			default:
				return (string)$this->l10n->t('Storage connection error. See server log for details.');
		}
	}

	/**
	 * Get all storage entries
	 *
	 * @return DataResponse
	 */
	public function index() {
		$storages = $this->service->getStorages();

		\array_map(function ($storage) {
			$this->replacePasswords($storage);
			return $storage;
		}, $storages);

		return new DataResponse(
			$storages,
			Http::STATUS_OK
		);
	}

	/**
	 * Get an external storage entry.
	 *
	 * @param int $id storage id
	 * @param bool $testOnly whether to storage should only test the connection or do more things
	 *
	 * @return DataResponse
	 */
	public function show($id, $testOnly = true) {
		try {
			$storage = $this->service->getStorage($id);

			$this->updateStorageStatus($storage, $testOnly);
		} catch (NotFoundException $e) {
			return new DataResponse(
				[
					'message' => (string)$this->l10n->t('Storage with id "%d" not found', [$id])
				],
				Http::STATUS_NOT_FOUND
			);
		}

		$this->replacePasswords($storage);

		return new DataResponse(
			$storage,
			Http::STATUS_OK
		);
	}

	/**
	 * Deletes the storage with the given id.
	 *
	 * @param int $id storage id
	 *
	 * @return DataResponse
	 */
	public function destroy($id) {
		try {
			$this->service->removeStorage($id);
		} catch (NotFoundException $e) {
			return new DataResponse(
				[
					'message' => (string)$this->l10n->t('Storage with id "%d" not found', [$id])
				],
				Http::STATUS_NOT_FOUND
			);
		}

		return new DataResponse([], Http::STATUS_NO_CONTENT);
	}

	/**
	 * Replace the passwords found with a custom string in order to avoid leaking
	 * the password
	 */
	protected function replacePasswords(IStorageConfig $storage) {
		$opts = $storage->getBackendOptions();
		foreach ($opts as $key => $value) {
			if (
				(\strpos($key, 'password') !== false && \is_string($value) && $value !== '') ||  // key contains "password"
				($key === 'secret')  // key is "secret"
			) {
				$opts[$key] = IStoragesService::REDACTED_PASSWORD;
			}
		}
		$storage->setBackendOptions($opts);
	}
}
