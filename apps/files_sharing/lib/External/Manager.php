<?php
/**
 * @author Björn Schießle <bjoern@schiessle.org>
 * @author Joas Schilling <coding@schilljs.com>
 * @author Jörn Friedrich Dreyer <jfd@butonic.de>
 * @author Lukas Reschke <lukas@statuscode.ch>
 * @author Morris Jobke <hey@morrisjobke.de>
 * @author Robin Appelman <icewind@owncloud.com>
 * @author Roeland Jago Douma <rullzer@owncloud.com>
 * @author Stefan Weil <sw@weilnetz.de>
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
 *   - support federation between systems in subdirectories (#41599)
 *   - doctrine/dbal:3 (#41450)
 *   - getAllowedAddresses(): the address check for every later access to a share
 *   - address check: only the web ports and, over https, the port of the share
 *     itself on its own host, more special IPv6 ranges, brackets only around
 *     IPv6 addresses; the probe of a new remote is bound to the checked address
 *   - address check: this machine only as a federation partner, the own
 *     instance also behind an internal address; refused targets are logged
 */

namespace OCA\Files_Sharing\External;

use Doctrine\DBAL\Exception\UniqueConstraintViolationException;
use GuzzleHttp\Exception\ConnectException;
use OC\Files\Filesystem;
use OC\Http\Client\Client as HttpClient;
use OC\User\NoUserException;
use OCA\Files_Sharing\Helper;
use OCP\Files;
use OCP\Http\Client\IClientService;
use OCP\Notification\IManager;
use OCP\Share\Events\AcceptShare;
use OCP\Share\Events\DeclineShare;
use Symfony\Component\EventDispatcher\EventDispatcherInterface;
use Symfony\Component\EventDispatcher\GenericEvent;

class Manager {
	public const STORAGE = '\OCA\Files_Sharing\External\Storage';
	/** Zeitbudget in Sekunden für alle Proben eines testRemoteUrl()-Aufrufs zusammen */
	private const TEST_REMOTE_BUDGET_SECONDS = 8.0;

	/**
	 * @var string
	 */
	private $uid;

	/**
	 * @var \OCP\IDBConnection
	 */
	private $connection;

	/**
	 * @var \OC\Files\Mount\Manager
	 */
	private $mountManager;

	/**
	 * @var \OCP\Files\Storage\IStorageFactory
	 */
	private $storageLoader;

	/**
	 * @var IManager
	 */
	private $notificationManager;

	/**
	 * @var EventDispatcherInterface
	 */
	private $eventDispatcher;

	/**
	 * Aufgeloeste Namen dieser Anfrage, Name => Adressliste. Verhindert, dass
	 * derselbe Name innerhalb eines Aufrufs mehrfach den Aufloeser beschaeftigt.
	 *
	 * @var array<string, string[]>
	 */
	private $resolvedHosts = [];

	/**
	 * Adressen der Netzwerkschnittstellen dieses Rechners, 4 oder 16 Byte lang.
	 *
	 * @var string[]|null null: noch nicht ermittelt
	 */
	private $ownAddresses;

	/**
	 * Abgewiesene Ziele, die schon im Protokoll stehen.
	 *
	 * @var array<string, bool>
	 */
	private $loggedTargets = [];

	/**
	 * Netze, die kein Foederationsziel sein koennen - sie fuehren zurueck in
	 * den Rechner selbst oder in das Netz dahinter. Ausgeschrieben statt ueber
	 * FILTER_FLAG_NO_PRIV_RANGE, weil dessen Liste Luecken hat; siehe
	 * isPublicAddress().
	 */
	private const BLOCKED_NETWORKS = [
		// IPv4
		'0.0.0.0/8',          // "dieses Netz", RFC 1122
		'10.0.0.0/8',         // privat, RFC 1918
		'100.64.0.0/10',      // Anbieter-NAT, RFC 6598 - gemessene Luecke
		'127.0.0.0/8',        // Rueckschleife
		'169.254.0.0/16',     // Link-Local, dort steht der Metadatendienst
		'172.16.0.0/12',      // privat, RFC 1918
		'192.0.0.0/24',       // IETF-Protokollzuweisungen, RFC 6890
		'192.0.2.0/24',       // Beispielnetz TEST-NET-1
		'192.168.0.0/16',     // privat, RFC 1918
		'198.18.0.0/15',      // Vergleichsmessungen, RFC 2544
		'198.51.100.0/24',    // Beispielnetz TEST-NET-2
		'203.0.113.0/24',     // Beispielnetz TEST-NET-3
		'224.0.0.0/4',        // Mehrfachsendung
		'240.0.0.0/4',        // reserviert, einschliesslich 255.255.255.255
		// IPv6 - eingebettete IPv4-Adressen sind schon zurückgeführt. Die
		// Liste folgt dem IANA-Register der Sonderadressen.
		'::ffff:0:0:0/96',    // übersetzte IPv4-Adressen, RFC 2765
		'64:ff9b:1::/48',     // NAT64 für den lokalen Gebrauch, RFC 8215
		'100::/64',           // Verwurf, RFC 6666
		'100:0:0:1::/64',     // Platzhalterpräfix, RFC 9780
		'2001::/23',          // IETF-Protokollzuweisungen, darunter Teredo; vergebene Netze beginnen bei 2001:200::
		'2001:db8::/32',      // Beispielnetz
		'3fff::/20',          // Beispielnetz, RFC 9637
		'5f00::/16',          // Segment Routing, RFC 9602
		'fc00::/7',           // eindeutig lokal
		'fe80::/10',          // Link-Local
		'fec0::/10',          // früher standortlokal, RFC 3879
		'ff00::/8',           // Mehrfachsendung
	];

	/**
	 * @param \OCP\IDBConnection $connection
	 * @param \OC\Files\Mount\Manager $mountManager
	 * @param \OCP\Files\Storage\IStorageFactory $storageLoader
	 * @param IManager $notificationManager
	 * @param EventDispatcherInterface $eventDispatcher
	 * @param string $uid
	 */
	public function __construct(
		\OCP\IDBConnection                 $connection,
		\OC\Files\Mount\Manager            $mountManager,
		\OCP\Files\Storage\IStorageFactory $storageLoader,
		IManager                           $notificationManager,
		EventDispatcherInterface           $eventDispatcher,
		$uid
	) {
		$this->connection = $connection;
		$this->mountManager = $mountManager;
		$this->storageLoader = $storageLoader;
		$this->uid = $uid;
		$this->notificationManager = $notificationManager;
		$this->eventDispatcher = $eventDispatcher;
	}

	/**
	 * add new server-to-server share
	 *
	 * @param string $remote
	 * @param string $token
	 * @param string $password
	 * @param string $name
	 * @param string $owner
	 * @param boolean $accepted
	 * @param string $user
	 * @param string $remoteId
	 * @return Mount|null
	 */
	public function addShare($remote, $token, $password, $name, $owner, $accepted = false, $user = null, $remoteId = -1) {
		$user = $user ? $user : $this->uid;
		$accepted = $accepted ? 1 : 0;
		$name = Filesystem::normalizePath('/' . $name);

		if (!$accepted) {
			// To avoid conflicts with the mount point generation later,
			// we only use a temporary mount point name here. The real
			// mount point name will be generated when accepting the share,
			// using the original share item name.
			$tmpMountPointName = '{{TemporaryMountPointName#' . $name . '}}';
			$mountPoint = $tmpMountPointName;
			$hash = \md5($tmpMountPointName);
			$data = [
				'remote' => $remote,
				'share_token' => $token,
				'password' => $password,
				'name' => $name,
				'owner' => $owner,
				'user' => $user,
				'mountpoint' => $mountPoint,
				'mountpoint_hash' => $hash,
				'accepted' => $accepted,
				'remote_id' => $remoteId,
			];

			$i = 1;
			while (!$this->connection->insertIfNotExist('*PREFIX*share_external', $data, ['user', 'mountpoint_hash'])) {
				// The external share already exists for the user
				$data['mountpoint'] = $tmpMountPointName . '-' . $i;
				$data['mountpoint_hash'] = \md5($data['mountpoint']);
				$i++;
			}
			return null;
		}

		$shareFolder = Helper::getShareFolder();
		$mountPoint = Files::buildNotExistingFileName($shareFolder, $name);
		$mountPoint = Filesystem::normalizePath($mountPoint);
		$hash = \md5($mountPoint);

		$query = $this->connection->prepare('
				INSERT INTO `*PREFIX*share_external`
					(`remote`, `share_token`, `password`, `name`, `owner`, `user`, `mountpoint`, `mountpoint_hash`, `accepted`, `remote_id`)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			');
		$query->executeStatement([$remote, $token, $password, $name, $owner, $user, $mountPoint, $hash, $accepted, $remoteId]);

		$options = [
			'remote' => $remote,
			'token' => $token,
			'password' => $password,
			'mountpoint' => $mountPoint,
			'owner' => $owner
		];
		return $this->mountShare($options);
	}

	/**
	 * get share
	 *
	 * @param int $id share id
	 * @return mixed share of false
	 */
	public function getShare($id) {
		$getShare = $this->connection->prepare('
			SELECT `id`, `remote`, `remote_id`, `share_token`, `name`, `owner`, `user`, `mountpoint`, `accepted`
			FROM  `*PREFIX*share_external`
			WHERE `id` = ? AND `user` = ?');
		$result = $getShare->executeQuery([$id, $this->uid]);
		$row = $result->fetchAssociative();
		$result->free();

		return $row;
	}

	/**
	 * Get the file id for an accepted share. Returns null when
	 * the file id cannot be determined.
	 *
	 * @param mixed $share
	 * @param string $mountPoint
	 * @return string|null
	 */
	public function getShareFileId($share, $mountPoint) {
		$options = [
			'remote' => $share['remote'],
			'token' => $share['share_token'],
			'mountpoint' => $mountPoint,
			'owner' => $share['owner']
		];

		// We need to scan the new file/folder here to get its fileId
		// which will be passed to the event for further processing.
		$mount = $this->getMount($options);
		$storage = $mount->getStorage();

		if ($storage) {
			$scanner = $storage->getScanner('');

			// No need to scan all the folder contents as we only care about the root share
			$file = $scanner->scanFile('');

			if (isset($file['fileid'])) {
				return $file['fileid'];
			}
		}

		return null;
	}

	/**
	 * Get the mount point of a newly received share.
	 *
	 * @param mixed $share
	 * @return string
	 */
	public function getShareRecipientMountPoint($share) {
		\OC_Util::setupFS($share['user']);
		$shareFolder = Helper::getShareFolder();
		$mountPoint = Files::buildNotExistingFileName($shareFolder, $share['name']);
		return Filesystem::normalizePath($mountPoint);
	}

	/**
	 * accept server-to-server share
	 *
	 * @param int $id
	 * @return bool True if the share could be accepted, false otherwise
	 */
	public function acceptShare($id) {
		$share = $this->getShare($id);

		if ($share) {
			$mountPoint = $this->getShareRecipientMountPoint($share);
			$hash = \md5($mountPoint);

			$acceptShare = $this->connection->prepare('
				UPDATE `*PREFIX*share_external`
				SET `accepted` = ?,
					`mountpoint` = ?,
					`mountpoint_hash` = ?
				WHERE `id` = ? AND `user` = ?');
			$acceptShare->executeStatement([1, $mountPoint, $hash, $id, $this->uid]);

			$fileId = $this->getShareFileId($share, $mountPoint);

			$this->eventDispatcher->dispatch(
				new AcceptShare($share),
				AcceptShare::class
			);

			$event = new GenericEvent(
				null,
				[
					'sharedItem' => $share['name'],
					'shareAcceptedFrom' => $share['owner'],
					'remoteUrl' => $share['remote'],
					'fileId' => $fileId, // can be null in case the file was not scanned properly
					'shareId' => $id,
					'shareRecipient' => $this->uid,
				]
			);
			$this->eventDispatcher->dispatch($event, 'remoteshare.accepted');
			\OC_Hook::emit('OCP\Share', 'federated_share_added', ['server' => $share['remote']]);

			$this->processNotification($id);
			return true;
		}

		return false;
	}

	/**
	 * decline server-to-server share
	 *
	 * @param int $id
	 * @return bool True if the share could be declined, false otherwise
	 */
	public function declineShare($id) {
		$share = $this->getShare($id);

		if ($share) {
			$removeShare = $this->connection->prepare('
				DELETE FROM `*PREFIX*share_external` WHERE `id` = ? AND `user` = ?');
			$removeShare->executeStatement([$id, $this->uid]);

			$this->eventDispatcher->dispatch(
				new DeclineShare($share),
				DeclineShare::class
			);

			$event = new GenericEvent(null, ['sharedItem' => $share['name'], 'shareAcceptedFrom' => $share['owner'],
				'remoteUrl' => $share['remote']]);
			$this->eventDispatcher->dispatch($event, 'remoteshare.declined');

			$this->processNotification($id);
			return true;
		}

		return false;
	}

	/**
	 * @param int $remoteShare
	 */
	public function processNotification($remoteShare) {
		$filter = $this->notificationManager->createNotification();
		$filter->setApp('files_sharing')
			->setUser($this->uid)
			->setObject('remote_share', (int)$remoteShare);
		$this->notificationManager->markProcessed($filter);
	}

	/**
	 * remove '/user/files' from the path and trailing slashes
	 *
	 * @param string $path
	 * @return string
	 */
	protected function stripPath($path) {
		$prefix = "/{$this->uid}/files";
		return \rtrim(\substr($path, \strlen($prefix)), '/');
	}

	public function getMount($data) {
		$data['manager'] = $this;
		$mountPoint = '/' . $this->uid . '/files' . $data['mountpoint'];
		$data['mountpoint'] = $mountPoint;
		$data['certificateManager'] = \OC::$server->getCertificateManager($this->uid);
		return new Mount(self::STORAGE, $mountPoint, $data, $this, $this->storageLoader);
	}

	/**
	 * @param array $data
	 * @return Mount
	 */
	protected function mountShare($data) {
		$mount = $this->getMount($data);
		$this->mountManager->addMount($mount);
		return $mount;
	}

	/**
	 * @return \OC\Files\Mount\Manager
	 */
	public function getMountManager() {
		return $this->mountManager;
	}

	/**
	 * @param string $source
	 * @param string $target
	 * @return bool
	 */
	public function setMountPoint($source, $target) {
		$source = $this->stripPath($source);
		$target = $this->stripPath($target);
		$sourceHash = \md5($source);
		$targetHash = \md5($target);

		$query = $this->connection->prepare('
			UPDATE `*PREFIX*share_external`
			SET `mountpoint` = ?, `mountpoint_hash` = ?
			WHERE `mountpoint_hash` = ?
			AND `user` = ?
		');
		try {
			$result = (bool)$query->executeStatement([$target, $targetHash, $sourceHash, $this->uid]);
		} catch (UniqueConstraintViolationException $e) {
			$result = false;
		}

		return $result;
	}

	/**
	 * Explicitly set uid when the shares are managed in CLI
	 *
	 * @param string|null $uid
	 */
	public function setUid($uid) {
		// FIXME: External manager should not depend on uid
		$this->uid = $uid;
	}

	/**
	 * @param $mountPoint
	 * @return bool
	 *
	 * @throws NoUserException
	 */
	public function removeShare($mountPoint) {
		if ($this->uid === null) {
			throw new NoUserException();
		}

		$mountPointObj = $this->mountManager->find($mountPoint);
		$id = $mountPointObj->getStorage()->getCache()->getId('');

		$mountPoint = $this->stripPath($mountPoint);
		$hash = \md5($mountPoint);

		$getShare = $this->connection->prepare('
			SELECT `remote`, `share_token`, `remote_id`
			FROM  `*PREFIX*share_external`
			WHERE `mountpoint_hash` = ? AND `user` = ?');
		$result = $getShare->executeQuery([$hash, $this->uid]);

		$share = $result->fetchAssociative();
		$result->free();
		if ($share !== false) {
			$this->eventDispatcher->dispatch(
				new DeclineShare($share),
				DeclineShare::class
			);
		}

		$query = $this->connection->prepare('
			DELETE FROM `*PREFIX*share_external`
			WHERE `mountpoint_hash` = ?
			AND `user` = ?
		');
		$result = (bool)$query->executeStatement([$hash, $this->uid]);

		if ($result) {
			$this->removeReShares($id);
			$event = new GenericEvent(null, ['user' => $this->uid, 'targetmount' => $mountPoint]);
			$this->eventDispatcher->dispatch($event, '\OCA\Files_Sharing::unshareEvent');
		}

		return $result;
	}

	/**
	 * remove re-shares from share table and mapping in the federated_reshares table
	 *
	 * @param $mountPointId
	 */
	protected function removeReShares($mountPointId) {
		$selectQuery = $this->connection->getQueryBuilder();
		$query = $this->connection->getQueryBuilder();
		$selectQuery->select('id')->from('share')
			->where($selectQuery->expr()->eq('file_source', $query->createNamedParameter($mountPointId)));
		$select = $selectQuery->getSQL();

		$query->delete('federated_reshares')
			->where($query->expr()->in('share_id', $query->createFunction('(' . $select . ')')));
		$query->execute();

		$deleteReShares = $this->connection->getQueryBuilder();
		$deleteReShares->delete('share')
			->where($deleteReShares->expr()->eq('file_source', $deleteReShares->createNamedParameter($mountPointId)));
		$deleteReShares->execute();
	}

	/**
	 * remove all shares for user $uid if the user was deleted
	 *
	 * @param string $uid
	 * @return bool
	 */
	public function removeUserShares($uid) {
		$getShare = $this->connection->prepare('
			SELECT `remote`, `share_token`, `remote_id`
			FROM  `*PREFIX*share_external`
			WHERE `user` = ?');
		$result = $getShare->executeQuery([$uid]);

		$shares = $result->fetchAllAssociative();
		foreach ($shares as $share) {
			$this->eventDispatcher->dispatch(
				new DeclineShare($share),
				DeclineShare::class
			);
		}
		$result->free();

		$query = $this->connection->prepare('
			DELETE FROM `*PREFIX*share_external`
			WHERE `user` = ?
		');
		return (bool)$query->executeStatement([$uid]);
	}

	/**
	 * return a list of shares which are not yet accepted by the user
	 *
	 * @return array list of open server-to-server shares
	 */
	public function getOpenShares() {
		return $this->getShares(false);
	}

	/**
	 * return a list of shares which are accepted by the user
	 *
	 * @return array list of accepted server-to-server shares
	 */
	public function getAcceptedShares() {
		return $this->getShares(true);
	}

	/**
	 * return a list of shares for the user
	 *
	 * @param bool|null $accepted True for accepted only,
	 *                            false for not accepted,
	 *                            null for all shares of the user
	 * @return array list of open server-to-server shares
	 */
	private function getShares($accepted) {
		$query = 'SELECT `id`, `remote`, `remote_id`, `share_token`, `name`, `owner`, `user`, `mountpoint`, `accepted`
		          FROM `*PREFIX*share_external` 
				  WHERE `user` = ?';
		$parameters = [$this->uid];
		if ($accepted !== null) {
			$query .= ' AND `accepted` = ?';
			$parameters[] = (int)$accepted;
		}
		$query .= ' ORDER BY `id` ASC';

		$shares = $this->connection->prepare($query);
		$result = $shares->executeQuery($parameters);
		$row = $result->fetchAllAssociative();
		$result->free();

		return $row ?: [];
	}

	/**
	 * Test whether the specified remote is accessible
	 */
	protected function testUrl(IClientService $clientService, string $remote, bool $checkVersion = false, bool $throwConnectException = false): bool {
		try {
			$client = $clientService->newClient();
			$response = \json_decode($client->get(
				$remote,
				[
					'timeout' => 3,
					'connect_timeout' => 3,
					// keine Weiterleitungen: der Aufruf ist ohne Anmeldung erreichbar, jede
					// Weiterleitung verlängerte ihn um ein weiteres Zeitlimit und führte den
					// Server an beliebige, auch interne Adressen
					'allow_redirects' => false,
					// Die Verbindung geht an die Adresse, die isRemoteAllowed() geprüft hat:
					// Sonst löste die HTTP-Bibliothek den Namen ein zweites Mal auf.
					HttpClient::REMOTE_CHECK => function (string $url): ?array {
						return $this->getAllowedAddresses($url, $url);
					},
				]
			)->getBody());

			if ($checkVersion) {
				return !empty($response->version) && \version_compare($response->version, '7.0.0', '>=');
			}

			return \is_object($response);
		} catch (ConnectException $e) {
			if ($throwConnectException) {
				throw $e;
			}
		} catch (\Exception $e) {
		}
		return false;
	}

	public function testRemoteUrl(IClientService $clientService, string $remote) {
		$parsed_host = parse_url($remote, PHP_URL_HOST);
		$parsed_port = parse_url($remote, PHP_URL_PORT);
		$parsed_path = parse_url($remote, PHP_URL_PATH);
		if (\is_string($parsed_host)) {
			$remote = $parsed_host;
			if ($parsed_port !== null) {
				$remote .= ':' . $parsed_port;
			}
			if ($parsed_path !== null) {
				$remote .= \rtrim($parsed_path, '/');
			}
		} else {
			$string_to_parse = 'http://' . $remote;
			$parsed_host = parse_url($string_to_parse, PHP_URL_HOST);
			$parsed_port = parse_url($string_to_parse, PHP_URL_PORT);
			$parsed_path = parse_url($string_to_parse, PHP_URL_PATH);
			if (\is_string($parsed_host)) {
				$remote = $parsed_host;
				if ($parsed_port !== null) {
					$remote .= ':' . $parsed_port;
				}
				if ($parsed_path !== null) {
					$remote .= \rtrim($parsed_path, '/');
				}
			}
		}
		// Bevor irgendeine Verbindung aufgebaut wird: Ziel pruefen. Siehe
		// isRemoteAllowed() - der Aufruf steht hier und nicht im Controller,
		// damit er fuer jeden Aufrufer gilt, auch fuer
		// apps/files_sharing/ajax/external.php.
		if (!$this->isRemoteAllowed($remote)) {
			\OC::$server->getLogger()->debug(
				"Refused to probe remote $remote: not an allowed federation target",
				['app' => 'files_sharing']
			);
			return false;
		}

		// Zeitbudget für alle Proben zusammen: Der Aufruf braucht keine Anmeldung und hielt mit
		// langsam antwortenden Gegenstellen sonst bis zu acht Zeitlimits lang einen Webserver-Prozess fest.
		$deadline = \microtime(true) + self::TEST_REMOTE_BUDGET_SECONDS;
		$test = function (string $url, bool $checkVersion = false) use ($clientService, $deadline): bool {
			return \microtime(true) < $deadline && $this->testUrl($clientService, $url, $checkVersion);
		};
		try {
			// one initial connectivity check on https and http
			if (!$this->checkConnectivity($clientService, $remote, $deadline)) {
				return false;
			}
			if ($test('https://' . $remote . '/ocs-provider/') ||
				$test('https://' . $remote . '/ocs-provider/index.php') ||
				$test('https://' . $remote . '/status.php', true)
			) {
				return 'https';
			}

			if (
				$test('http://' . $remote . '/ocs-provider/') ||
				$test('http://' . $remote . '/ocs-provider/index.php') ||
				$test('http://' . $remote . '/status.php', true)
			) {
				return 'http';
			}
		} catch (ConnectException $e) {
			// Nur die Meldung, nicht die ganze Ausnahme: logException schreibt
			// den vollstaendigen Guzzle-Stapel (rund 10 KB je Aufruf) - siehe
			// checkConnectivity().
			\OC::$server->getLogger()->debug(
				"Remote $remote not reachable: " . $e->getMessage(),
				['app' => 'files_sharing']
			);
		}

		return false;
	}

	/**
	 * Darf ueberhaupt eine Verbindung zu diesem Ziel aufgebaut werden?
	 *
	 * DER ANGRIFF: /apps/files_sharing/testremote ist eine oeffentliche Route -
	 * sie muss es sein, weil die Seite eines oeffentlichen Links davon Gebrauch
	 * macht ("in der eigenen Cloud oeffnen"). Ohne Pruefung des Ziels baut der
	 * Server damit fuer jeden Unangemeldeten eine HTTP-Verbindung zu einem frei
	 * waehlbaren host:port auf und verraet ueber Antwort (http/https/false) und
	 * Laufzeit, ob dort etwas horcht. Am laufenden System belegt:
	 * remote=127.0.0.1:18130 -> "http" nach 0,33 s, remote=127.0.0.1:9 ->
	 * "false" nach 0,01 s. Damit wird der Server zum Portscanner in seinem
	 * eigenen Netz - genau das, was von aussen nicht erreichbar sein soll.
	 *
	 * DER FIX: Ziele im eigenen Rechner und im privaten Netz sind keine
	 * Foederationspartner, und Foederation laeuft ueber 80/443. Beides wird hier
	 * abgelehnt, bevor eine Verbindung entsteht - das Orakel hat dann nichts
	 * mehr zu erzaehlen. Wer wirklich innerhalb eines abgeschlossenen Netzes
	 * foederieren will, setzt 'sharing.federation.allowLocalRemotes' und weiss,
	 * was er tut.
	 *
	 * Die Pruefung laeuft in dieser Reihenfolge, und die Reihenfolge ist der
	 * eigentliche Kunstgriff: Erst der Port, dann - bei einer Adresse - die
	 * Netzliste, dann die FORM des Namens, und erst ganz zuletzt der
	 * Aufloeser. So kostet jede Eingabe, die ohnehin abgelehnt wird, keine
	 * Wartezeit; gemessen sind 127.0.0.1:18130, 127.1, 2130706433,
	 * 0177.0.0.1, 2852039166, localhost, 100.64.0.1, [::ffff:127.0.0.1] und
	 * [2002:7f00:1::] allesamt in 0,000 s abgelehnt. Warum das wichtig ist,
	 * steht bei isPossibleHostName().
	 *
	 * GRENZE, bewusst: Fuer einen Namen, der die Formpruefung besteht, bleibt
	 * EIN getaddrinfo() uebrig. Dessen Dauer haengt am Aufloeser des Systems -
	 * auf der Messinstanz 0,03-0,15 s. Kuerzer geht es in PHP nicht: es gibt
	 * keine Zeitschranke fuer die Namensaufloesung. Deshalb sitzt vor dieser
	 * Route zusaetzlich die Mengenbegrenzung in
	 * ExternalSharesController::testRemote().
	 *
	 * @param string $remote host[:port][/pfad], bereits normalisiert
	 * @return bool
	 */
	private function isRemoteAllowed(string $remote): bool {
		if ($this->allowsLocalRemotes()) {
			return true;
		}

		$parts = \parse_url('http://' . $remote);
		if (!\is_array($parts) || !isset($parts['host']) || $parts['host'] === '') {
			return false;
		}

		// Foederation spricht http/https. Jeder andere Port waere allein zum
		// Abklopfen da.
		$port = $parts['port'] ?? null;
		if ($port !== null && $port !== 80 && $port !== 443) {
			return false;
		}

		return $this->resolvePublicAddresses($parts['host']) !== null;
	}

	/**
	 * Hat der Betreiber Ziele im eigenen Netz ausdruecklich freigegeben?
	 *
	 * @return bool
	 */
	private function allowsLocalRemotes(): bool {
		try {
			return \OC::$server->getConfig()->getSystemValue('sharing.federation.allowLocalRemotes', false) === true;
		} catch (\Throwable $e) {
			return false;
		}
	}

	/**
	 * Darf auf diese Adresse zugegriffen werden, und an welche Adressen darf die
	 * Verbindung gebunden werden?
	 *
	 * Das ist die Pruefung fuer JEDEN spaeteren Zugriff auf eine foederierte
	 * Freigabe - Verzeichnis lesen, Datei laden, Datei schreiben - und fuer jedes
	 * Ziel einer Weiterleitung auf diesem Weg. isRemoteAllowed() prueft nur
	 * einmal, beim Hinzufuegen. Danach konnte die Gegenstelle auf eine interne
	 * Adresse weiterleiten oder ihren Namen umziehen (DNS-Rebinding), und der
	 * Server lieferte die interne Antwort als Dateiinhalt aus.
	 *
	 * Aufgerufen wird sie vom HTTP-Client selbst, siehe
	 * \OC\Http\Client\Client::REMOTE_CHECK und GuardedDavClient.
	 *
	 * DER PORT: Erlaubt sind die beiden Web-Ports. Dazu kommt der Port, unter dem
	 * die Freigabe selbst eingetragen ist - eine bestehende Freigabe auf Port
	 * 8443 bleibt erreichbar -, aber nur auf ihrem eigenen Rechner und nur über
	 * https. Dort muss die Gegenstelle ein Zertifikat für ihren Namen vorzeigen,
	 * und das kann ein fremder Dienst auf demselben Port nicht, auch wenn sie auf
	 * ihn weiterleitet oder ihren Namen auf ihn umzieht. Ohne diese Bedingung
	 * wählte sie den Port selbst: Sie bietet die Freigabe einfach unter ihm an.
	 *
	 * Jeder andere Port wäre allein das Ziel einer Weiterleitung, und dort liegt
	 * die Lücke: Die öffentliche Adresse dieses Rechners ist "öffentlich", der
	 * Verkehr dorthin läuft aber über die Rückschleife an der Firewall vorbei.
	 * Eine Gegenstelle konnte so auf Dienste dieses Rechners weiterleiten, die
	 * auf allen Schnittstellen lauschen und nur nach außen gesperrt sind, und
	 * deren Antwort kam als Dateiinhalt zurück.
	 *
	 * DIESER RECHNER auf einem Web-Port: siehe isThisMachineAllowed().
	 *
	 * DIE EIGENE INSTANZ: Unter ihrem eigenen Namen und über https ist sie auch
	 * dann erlaubt, wenn der Name auf eine interne Adresse zeigt. Hinter einem
	 * Router ist das üblich (eigener Nameserver, /etc/hosts), und wer eine Datei
	 * föderiert an ein Konto desselben Servers freigibt, landet hier.
	 *
	 * @param string $url vollstaendige Adresse mit Schema
	 * @param string|null $remote Adresse der Freigabe, zu der der Zugriff
	 *   gehört, mit Schema. Ohne sie gelten die Ausnahmen für ihren Rechner nicht
	 * @return string[]|null null: Ziel nicht erlaubt. Sonst die geprueften
	 *   Adressen, an die der Aufrufer die Verbindung bindet; leer, wenn nicht
	 *   gebunden wird (Proxy loest auf, oder lokale Ziele sind freigegeben).
	 */
	public function getAllowedAddresses(string $url, ?string $remote = null): ?array {
		$target = $this->splitAddress($url);
		if ($target === null) {
			return null;
		}
		if ($this->allowsLocalRemotes()) {
			return [];
		}
		[$scheme, $host, $port] = $target;
		$share = $remote === null ? null : $this->splitAddress($remote);
		$isHostOfShare = $share !== null && $this->isSameHost($share[1], $host);

		if ($port !== 80 && $port !== 443
			&& !($scheme === 'https' && $isHostOfShare && $port === $share[2])
		) {
			$this->logRefusedTarget($target, 'only the ports 80 and 443 are allowed, and the port of the share itself over https');
			return null;
		}

		$isOwnInstance = $isHostOfShare && $scheme === 'https' && $this->isOwnName($host, $port);
		$addresses = $this->resolvePublicAddresses($host, $isOwnInstance);
		if ($addresses === null) {
			$this->logRefusedTarget($target, 'the name cannot be resolved, or it leads to an address inside the own network (see sharing.federation.allowLocalRemotes)');
			return null;
		}
		if (!$isOwnInstance && $this->isOnThisMachine($addresses) && !$this->isThisMachineAllowed($target, $share)) {
			$this->logRefusedTarget($target, 'it leads to this machine itself');
			return null;
		}
		return $addresses;
	}

	/**
	 * Schema, Rechner und Port einer Adresse.
	 *
	 * @param string $url
	 * @return array{0: string, 1: string, 2: int}|null null: keine http- oder
	 *   https-Adresse, oder der Rechner kann keiner sein
	 */
	private function splitAddress(string $url): ?array {
		$parts = \parse_url($url);
		$scheme = \is_array($parts) ? \strtolower($parts['scheme'] ?? '') : '';
		if (($scheme !== 'http' && $scheme !== 'https') || !isset($parts['host'])) {
			return null;
		}
		$host = HttpClient::asciiHost($parts['host']);
		return $host === null ? null : [$scheme, $host, $parts['port'] ?? ($scheme === 'https' ? 443 : 80)];
	}

	/**
	 * Derselbe Rechner? Der Punkt am Ende steht für die Wurzel des DNS und
	 * macht keinen anderen Namen daraus.
	 *
	 * @param string $a
	 * @param string $b beide aus splitAddress()
	 * @return bool
	 */
	private function isSameHost(string $a, string $b): bool {
		return \rtrim($a, '.') === \rtrim($b, '.');
	}

	/**
	 * Steht dieser Name in den eigenen trusted_domains? Adressen und
	 * Einwortnamen wie localhost zählen nicht dazu, auch wenn sie dort stehen.
	 *
	 * @param string $host
	 * @param int $port
	 * @return bool
	 */
	private function isOwnName(string $host, int $port): bool {
		$host = \rtrim($host, '.');
		return $this->isPossibleHostName($host)
			&& \OC::$server->getTrustedDomainHelper()->isTrustedDomain($host . ':' . $port);
	}

	/**
	 * Darf eine Anfrage an einen Web-Port dieses Rechners gehen?
	 *
	 * Für die Dienste hier kommt sie von innen. Apache zum Beispiel zählt eine
	 * Anfrage, bei der beide Seiten dieselbe Adresse haben, zu "Require local",
	 * und so ist /server-status von Haus aus geschützt. Eine Gegenstelle konnte
	 * dorthin weiterleiten oder ihren Namen auf diesen Rechner umziehen und
	 * bekam die Liste der laufenden Anfragen als Dateiinhalt, samt den Token
	 * öffentlicher Links.
	 *
	 * Es bleibt, was zwei Instanzen auf einem Rechner brauchen: der Rechner der
	 * Freigabe selbst, über https. Auf dem Weg weist sein Zertifikat nach, dass
	 * er hier zu Hause ist; ein hierher umgezogener fremder Name hat keines.
	 * Unverschlüsselt geht es nur unter dem Namen dieser Instanz.
	 *
	 * @param array $target Ziel aus splitAddress()
	 * @param array|null $share Adresse der Freigabe aus splitAddress()
	 * @return bool
	 */
	private function isThisMachineAllowed(array $target, ?array $share): bool {
		[$scheme, $host, $port] = $target;
		if ($share === null || ($scheme !== 'https' && !$this->isOwnName($host, $port))) {
			return false;
		}
		if ($this->isSameHost($share[1], $host)) {
			return true;
		}
		// Eine Weiterleitung zwischen zwei Namen dieses Rechners, etwa nach einer
		// Umbenennung. Von außen führt keine hierher.
		$addresses = $this->resolvePublicAddresses($share[1]);
		return $addresses !== null && $addresses !== [] && $this->isOnThisMachine($addresses, true);
	}

	/**
	 * Gehört eine dieser Adressen zu einer Netzwerkschnittstelle hier?
	 *
	 * @param string[] $addresses
	 * @param bool $all true: Gehören alle hierher?
	 * @return bool
	 */
	private function isOnThisMachine(array $addresses, bool $all = false): bool {
		if ($this->ownAddresses === null) {
			$this->ownAddresses = [];
			$interfaces = \function_exists('net_get_interfaces') ? @\net_get_interfaces() : false;
			foreach (\is_array($interfaces) ? $interfaces : [] as $interface) {
				foreach ($interface['unicast'] ?? [] as $entry) {
					$binary = @\inet_pton($entry['address'] ?? '');
					if ($binary !== false) {
						$this->ownAddresses[] = $binary;
					}
				}
			}
		}
		$found = 0;
		foreach ($addresses as $address) {
			$found += (int)\in_array(@\inet_pton($address), $this->ownAddresses, true);
		}
		return $all ? $found === \count($addresses) : $found > 0;
	}

	/**
	 * Ein abgewiesenes Ziel sieht für den Nutzer aus wie ein ausgefallener
	 * Server. Den Grund erfährt der Betreiber aus dem Protokoll, je Ziel und
	 * Anfrage einmal.
	 *
	 * @param array $target Ziel aus splitAddress()
	 * @param string $reason
	 */
	private function logRefusedTarget(array $target, string $reason): void {
		[$scheme, $host, $port] = $target;
		$address = \substr($scheme . '://' . $host, 0, 270) . ':' . $port;
		if (isset($this->loggedTargets[$address])) {
			return;
		}
		$this->loggedTargets[$address] = true;
		\OC::$server->getLogger()->warning(
			"Federated sharing: access to $address was refused: $reason",
			['app' => 'files_sharing']
		);
	}

	/**
	 * Die oeffentlichen Adressen eines Rechners - oder null, wenn er kein
	 * erlaubtes Ziel ist.
	 *
	 * @param string $host Name oder Adresse, IPv6 auch in eckigen Klammern
	 * @param bool $acceptInternal auch Adressen im eigenen Netz annehmen; nur
	 *   für die eigene Instanz, siehe getAllowedAddresses()
	 * @return string[]|null null: nicht erlaubt; leer: erlaubt, aber hier nicht
	 *   aufloesbar, weil ein Proxy aufloest
	 */
	private function resolvePublicAddresses(string $host, bool $acceptInternal = false): ?array {
		// Dieselbe Schreibweise, in der der HTTP-Client den Namen anfragt.
		$host = HttpClient::asciiHost($host);
		if ($host === null) {
			return null;
		}
		if ($host[0] === '[') {
			// Eckige Klammern stehen nur um eine IPv6-Adresse. Früher fielen sie
			// von jedem Namen ab: "[ab.be]" wurde als "ab.be" geprüft, während
			// die HTTP-Bibliothek die Adresse in ihrer Schreibweise bekam.
			$host = \substr($host, 1, -1);
			if (\filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6) === false) {
				return null;
			}
		}

		if (\filter_var($host, FILTER_VALIDATE_IP) !== false) {
			return $this->isPublicAddress($host) ? [$host] : null;
		}

		// Ein Name kommt nur dann zur Aufloesung, wenn er ueberhaupt ein Name
		// sein kann. Das ist keine Kosmetik, sondern die Bremse gegen den
		// zweiten Weg desselben Angriffs - siehe isPossibleHostName().
		if (!$this->isPossibleHostName($host)) {
			return null;
		}

		// Namen aufloesen und JEDE Adresse pruefen: ein Name, der auch nur auf
		// eine private Adresse zeigt, ist kein Ziel fuer diesen Weg. Das faengt
		// den naheliegenden Umweg ab, dem Angreifer statt "127.0.0.1" einen
		// eigenen Namen mit A-Eintrag auf 127.0.0.1 zu geben.
		//
		// Je Anfrage wird derselbe Name hoechstens einmal aufgeloest.
		if (!isset($this->resolvedHosts[$host])) {
			$this->resolvedHosts[$host] = $this->resolveHostAddresses($host);
		}
		$addresses = $this->resolvedHosts[$host];

		if ($addresses === []) {
			// GESCHLOSSEN, nicht offen. Frueher stand hier "return true" mit
			// der Begruendung, ein nicht aufloesbarer Name sei ohnehin nicht
			// erreichbar. Das ist falsch, und es wurde gemessen:
			// metadata.google.internal kam so durch, weil PHPs Aufloeser
			// nichts lieferte - curl haette es danach mit seinem eigenen Weg
			// versucht. Wer hier nichts findet, hat auch nichts zu
			// foederieren.
			//
			// EINE Ausnahme, und sie ist keine Luecke: Steht ein Proxy in der
			// Konfiguration, loest nicht dieser Rechner auf, sondern der
			// Proxy - dann sagt das Schweigen des hiesigen Aufloesers nichts
			// ueber die Erreichbarkeit, und geschlossen zu bleiben wuerde
			// Foederation hinter einem Proxy stillschweigend abschalten. Die
			// Sperre fuer Adressen und fremde Ports gilt weiter, und sie ist
			// die, die den Portscanner verhindert.
			return $this->hasHttpProxy() ? [] : null;
		}
		foreach ($addresses as $address) {
			if (!$acceptInternal && !$this->isPublicAddress($address)) {
				return null;
			}
		}
		// Hinter einem Proxy baut nicht dieser Rechner die Verbindung auf: Die
		// hier gefundenen Adressen sind geprueft, aber nichts, woran sich die
		// Verbindung binden liesse.
		return $this->hasHttpProxy() ? [] : $addresses;
	}

	/**
	 * Laeuft der ausgehende Verkehr ueber einen Proxy?
	 *
	 * @return bool
	 */
	private function hasHttpProxy(): bool {
		try {
			$proxy = \OC::$server->getConfig()->getSystemValue('proxy', null);
		} catch (\Throwable $e) {
			return false;
		}
		return \is_string($proxy) && $proxy !== '';
	}

	/**
	 * Kann diese Zeichenkette ueberhaupt ein Rechnername im Netz sein?
	 *
	 * DER ZWEITE ANGRIFF, gemessen: Die Namensaufloesung selbst ist der teure
	 * Teil. Fuer Eingaben, die der Aufloeser nicht beantwortet, kostete jeder
	 * Aufruf 10,0-10,2 s (zwei Versuche zu je 5 s), und die Route ist
	 * unangemeldet erreichbar - damit war die Haertung selbst zum
	 * Erschoepfungsweg geworden, und das Zeitorakel von 0,33 s auf 10 s
	 * gewachsen statt zu verschwinden. Belegt an 127.1 (10,039 s),
	 * 2130706433 (10,024 s), 0177.0.0.1 (10,100 s), 2852039166 (10,171 s).
	 *
	 * Genau diese vier Eingaben sind Kurzschreibweisen einer IPv4-Adresse,
	 * keine Namen. Wer sie abweist, bevor der Aufloeser gefragt wird, nimmt
	 * dem Angriff die Kosten. Die Regeln stammen aus RFC 1123 Abschnitt 2.1
	 * und RFC 3696 Abschnitt 2:
	 *
	 *   - hoechstens 253 Zeichen, Punkte trennen Marken zu je 1-63 Zeichen aus
	 *     Buchstaben, Ziffern und Bindestrich, nicht am Rand. Dazu der
	 *     Unterstrich: Die Norm kennt ihn in Rechnernamen nicht, das DNS schon,
	 *     und es gibt Server mit solchen Namen;
	 *   - mindestens zwei Marken - ein Foederationspartner steht unter einem
	 *     vollstaendigen Namen. Das schliesst zugleich "localhost" und andere
	 *     Einwortnamen des eigenen Netzes aus, ohne zu fragen;
	 *   - die letzte Marke ist eine oberste Domaene: mindestens zwei Zeichen,
	 *     beginnt mit einem Buchstaben, besteht also nicht nur aus Ziffern.
	 *     Daran scheitern 127.1 und 0177.0.0.1.
	 *
	 * @param string $host bereits kleingeschrieben
	 * @return bool
	 */
	private function isPossibleHostName(string $host): bool {
		// Der abschliessende Punkt der Wurzel ist erlaubt und traegt nichts bei.
		$host = \rtrim($host, '.');
		if ($host === '' || \strlen($host) > 253) {
			return false;
		}
		$labels = \explode('.', $host);
		if (\count($labels) < 2) {
			return false;
		}
		foreach ($labels as $label) {
			if (\preg_match('/^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?$/', $label) !== 1) {
				return false;
			}
		}
		$tld = \end($labels);
		return \strlen($tld) >= 2 && \preg_match('/^[a-z][a-z0-9-]*$/', $tld) === 1;
	}

	/**
	 * Alle Adressen eines Namens, IPv4 und IPv6.
	 *
	 * Bevorzugt wird socket_addrinfo_lookup(): das ist EIN getaddrinfo() ueber
	 * beide Familien - derselbe Weg, den auch curl spaeter nimmt, also
	 * dieselbe Sicht auf /etc/hosts und die Aufloeser-Kette, und nur eine
	 * Wartezeit statt zweier. Der frueher genutzte Doppelgriff
	 * gethostbynamel() + dns_get_record(DNS_AAAA) verdoppelte im Fehlerfall
	 * genau die Wartezeit, um die es geht.
	 *
	 * @param string $host
	 * @return string[] leer, wenn nichts ermittelbar war
	 */
	private function resolveHostAddresses(string $host): array {
		$addresses = [];

		if (\function_exists('socket_addrinfo_lookup')) {
			$infos = @\socket_addrinfo_lookup($host, null, ['ai_socktype' => SOCK_STREAM]);
			if (!\is_array($infos) || $infos === []) {
				// Der Aufloeser hat geantwortet, und die Antwort ist leer.
				return [];
			}
			foreach ($infos as $info) {
				$explained = @\socket_addrinfo_explain($info);
				if (!\is_array($explained) || !isset($explained['ai_addr'])) {
					continue;
				}
				// sin_addr bei IPv4, sin6_addr bei IPv6.
				foreach (['sin_addr', 'sin6_addr'] as $key) {
					if (isset($explained['ai_addr'][$key])) {
						$addresses[] = $explained['ai_addr'][$key];
						break;
					}
				}
			}
			if ($addresses !== []) {
				return \array_values(\array_unique($addresses));
			}
			// Eintraege da, aber keine lesbare Adresse darin: nicht
			// stillschweigend sperren, sondern den alten Weg gehen.
		}

		// Rueckfallweg fuer Instanzen ohne ext-sockets.
		if (\function_exists('gethostbynamel')) {
			$v4 = \gethostbynamel($host);
			if (\is_array($v4)) {
				$addresses = $v4;
			}
		}
		// AAAA nur, wenn der Aufloeser eben geantwortet hat. Schweigt er,
		// liefe die zweite Frage in dieselbe Wartezeit - und das Ergebnis
		// waere so oder so "nichts gefunden", also abgelehnt.
		if ($addresses !== [] && \function_exists('dns_get_record')) {
			foreach (@\dns_get_record($host, DNS_AAAA) ?: [] as $record) {
				if (isset($record['ipv6'])) {
					$addresses[] = $record['ipv6'];
				}
			}
		}
		return \array_values(\array_unique($addresses));
	}

	/**
	 * Oeffentlich routbare Adresse?
	 *
	 * Frueher stand hier allein FILTER_FLAG_NO_PRIV_RANGE |
	 * FILTER_FLAG_NO_RES_RANGE. Das laesst Luecken, von denen eine gemessen
	 * wurde: 100.64.0.1 (RFC 6598, der Bereich der Anbieter-NAT, 100.64/10)
	 * kam durch. Genauso fehlen der Bereich fuer Vergleichsmessungen
	 * (198.18/15), die Beispielnetze und die Mehrfachsendungen ab 224.0.0.0.
	 * Darum steht die Liste hier ausgeschrieben statt in zwei Schaltern.
	 *
	 * IPv6 mit eingebetteter IPv4-Adresse - ::ffff:127.0.0.1, 2002:7f00:1::,
	 * 64:ff9b::7f00:1 - wird auf die IPv4-Adresse zurueckgefuehrt und dann
	 * gegen dieselbe Liste geprueft; sonst waere jede Sperre mit einer
	 * anderen Schreibweise zu umgehen.
	 *
	 * @param string $address
	 * @return bool
	 */
	private function isPublicAddress(string $address): bool {
		if (\filter_var($address, FILTER_VALIDATE_IP) === false) {
			return false;
		}
		$binary = @\inet_pton($address);
		if ($binary === false) {
			return false;
		}
		if (\strlen($binary) === 16) {
			$embedded = $this->extractEmbeddedIpv4($binary);
			if ($embedded !== null) {
				$binary = $embedded;
			}
		}
		foreach (self::BLOCKED_NETWORKS as $cidr) {
			if ($this->isInNetwork($binary, $cidr)) {
				return false;
			}
		}
		return true;
	}

	/**
	 * Die IPv4-Adresse aus einer IPv6-Schreibweise, die eine traegt.
	 *
	 * @param string $binary 16 Byte
	 * @return string|null 4 Byte, oder null wenn keine eingebettet ist
	 */
	private function extractEmbeddedIpv4(string $binary): ?string {
		// ::a.b.c.d - schliesst :: und ::1 ein.
		if (\strncmp($binary, \str_repeat("\x00", 12), 12) === 0) {
			return \substr($binary, 12, 4);
		}
		// ::ffff:a.b.c.d
		if (\strncmp($binary, \str_repeat("\x00", 10) . "\xff\xff", 12) === 0) {
			return \substr($binary, 12, 4);
		}
		// 64:ff9b::a.b.c.d (NAT64, RFC 6052)
		if (\strncmp($binary, "\x00\x64\xff\x9b" . \str_repeat("\x00", 8), 12) === 0) {
			return \substr($binary, 12, 4);
		}
		// 2002:aabb:ccdd:: (6to4, RFC 3056)
		if (\strncmp($binary, "\x20\x02", 2) === 0) {
			return \substr($binary, 2, 4);
		}
		return null;
	}

	/**
	 * Liegt die Adresse im angegebenen Netz?
	 *
	 * @param string $binary 4 oder 16 Byte aus inet_pton()
	 * @param string $cidr Netz/Praefixlaenge
	 * @return bool
	 */
	private function isInNetwork(string $binary, string $cidr): bool {
		$slash = \strrpos($cidr, '/');
		$network = @\inet_pton(\substr($cidr, 0, $slash));
		if ($network === false || \strlen($network) !== \strlen($binary)) {
			return false;
		}
		$bits = (int)\substr($cidr, $slash + 1);
		$fullBytes = \intdiv($bits, 8);
		if ($fullBytes > 0 && \strncmp($binary, $network, $fullBytes) !== 0) {
			return false;
		}
		$restBits = $bits % 8;
		if ($restBits === 0) {
			return true;
		}
		$mask = \chr(0xff << (8 - $restBits) & 0xff);
		return ($binary[$fullBytes] & $mask) === ($network[$fullBytes] & $mask);
	}

	private function checkConnectivity(IClientService $clientService, string $remote, float $deadline): bool {
		// Alles hier auf debug: Diese Methode laeuft an einer oeffentlichen
		// Route. Vorher schrieb sie je Aufruf eine ERROR-Zeile fuer den Erfolg
		// UND zwei vollstaendige Guzzle-Stapel fuer die Fehlschlaege - gemessen
		// rund 21 KB pro Anfrage, unabhaengig vom eingestellten Protokollpegel,
		// weil ERROR immer geschrieben wird. Wenige Anfragen fuellen so die
		// Platte (Protokoll-DoS). Der Betriebsfall - ein Administrator sucht,
		// warum eine Foederation nicht zustande kommt - ist mit debug bedient.
		foreach (['http://', 'https://'] as $schema) {
			if (\microtime(true) >= $deadline) {
				break;
			}
			try {
				if ($this->testUrl($clientService, $schema . $remote . '/status.php', false, true)) {
					\OC::$server->getLogger()->debug(
						"Remote $schema$remote/status.php reachable",
						['app' => 'files_sharing']
					);
					return true;
				}
			} catch (\Exception $ex) {
				\OC::$server->getLogger()->debug(
					"Remote $schema$remote/status.php not reachable: " . $ex->getMessage(),
					['app' => 'files_sharing']
				);
			}
		}

		\OC::$server->getLogger()->debug(
			"Remote $remote not reachable via http and https",
			['app' => 'files_sharing']
		);
		return false;
	}
}
