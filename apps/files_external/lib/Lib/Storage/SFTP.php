<?php
/**
 * @author Andreas Fischer <bantu@owncloud.com>
 * @author Bart Visscher <bartv@thisnet.nl>
 * @author hkjolhede <hkjolhede@gmail.com>
 * @author Jörn Friedrich Dreyer <jfd@butonic.de>
 * @author Lennart Rosam <lennart.rosam@medien-systempartner.de>
 * @author Lukas Reschke <lukas@statuscode.ch>
 * @author Morris Jobke <hey@morrisjobke.de>
 * @author Robin Appelman <icewind@owncloud.com>
 * @author Robin McCorkell <robin@mccorkell.me.uk>
 * @author Ross Nicoll <jrn@jrn.me.uk>
 * @author SA <stephen@mthosting.net>
 * @author Senorsen <senorsen.zhang@gmail.com>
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
 * Modified by BW-Tech GmbH on 2026-12-26.
 * Changes:
 *   - report an unreachable server as unavailable instead of as deleted files
 *   - check the SSH host key of the server before signing in
 */
namespace OCA\Files_External\Lib\Storage;
use Icewind\Streams\IteratorDirectory;
use Icewind\Streams\RetryWrapper;
use OCA\Files_External\Lib\RSAStore;
use OCA\Files_External\Lib\SftpHostKeyChangedException;
use OCA\Files_External\Lib\SftpHostKeys;
use OCP\Files\StorageNotAvailableException;
use phpseclib3\Common\Functions\Strings;
use phpseclib3\Exception\NoSupportedAlgorithmsException;
use phpseclib3\Exception\UnableToConnectException;
use phpseclib3\Net\SFTP\Stream;
use phpseclib3\Net\SSH2;

/**
* Uses phpseclib's Net\SFTP class and the Net\SFTP\Stream stream wrapper to
* provide access to SFTP servers.
*/
class SFTP extends \OCP\Files\Storage\StorageAdapter {
	/**
	 * Ein ausgelasteter SSH-Server schließt neue Verbindungen gleich wieder,
	 * bevor er sich meldet (MaxStartups bei OpenSSH). So oft und so viele
	 * Sekunden lang wird es versucht, ehe der Speicher als ausgefallen gilt.
	 */
	private const CONNECT_ATTEMPTS = 12;
	private const CONNECT_PATIENCE = 5;

	private $host;
	private $user;
	private $root;
	private $port = 22;

	private $auth;

	/** @var string wessen bekannte Schlüssel gelten, siehe SftpHostKeys */
	private $hostKeyOwner = '';

	/**
	* @var \phpseclib3\Net\SFTP|null
	*/
	protected $client;

	/**
	 * @param string $host protocol://server:port
	 * @return array [$server, $port]
	 */
	public static function splitHost($host) {
		$input = $host;
		if (\strpos($host, '://') === false) {
			// add a protocol to fix parse_url behavior with ipv6
			$host = 'http://' . $host;
		}

		$parsed = \parse_url($host);
		if (\is_array($parsed) && isset($parsed['port'])) {
			return [$parsed['host'], $parsed['port']];
		} elseif (\is_array($parsed)) {
			return [$parsed['host'], 22];
		} else {
			return [$input, 22];
		}
	}

	/**
	 * {@inheritdoc}
	 */
	public function __construct($params) {
		// Register sftp://
		Stream::register();

		$parsedHost = self::splitHost($params['host']);

		$this->host = $parsedHost[0];
		$this->port = $parsedHost[1];

		if (!isset($params['user'])) {
			throw new \UnexpectedValueException('no authentication parameters specified');
		}
		$this->user = $params['user'];

		if (isset($params['private_key'])) {
			// The $params['private_key'] contains the token to get the private key, not the key.
			// The actual private key is fetched from the RSAStore using that token.
			$rsaStore = RSAStore::getGlobalInstance();
			$this->auth = $rsaStore->retrieveData($params['private_key']);
		} elseif (isset($params['password'])) {
			$this->auth = $params['password'];
		} else {
			throw new \UnexpectedValueException('no authentication parameters specified');
		}

		$this->root
			= isset($params['root']) ? $this->cleanPath($params['root']) : '/';

		if ($this->root[0] != '/') {
			$this->root = '/' . $this->root;
		}

		if (\substr($this->root, -1, 1) != '/') {
			$this->root .= '/';
		}
	}

	/**
	 * {@inheritdoc}
	 */
	public function setPersonalOwner($owner) {
		parent::setPersonalOwner($owner);
		$this->hostKeyOwner = (string)$owner;
	}

	/**
	 * Returns the connection.
	 *
	 * @return \phpseclib3\Net\SFTP connected client instance
	 * @throws StorageNotAvailableException when the connection failed
	 */
	public function getConnection() {
		// Im Leerlauf kann der Server die Verbindung geschlossen haben
		if ($this->client === null || !$this->client->isConnected()) {
			$this->client = null;
			$this->client = $this->connect();
		}
		return $this->client;
	}

	/**
	 * @throws StorageNotAvailableException
	 */
	private function connect(): \phpseclib3\Net\SFTP {
		try {
			$client = $this->openSession();
			// Erst jetzt ist sicher, mit wem gesprochen wird
			$loggedIn = $client->login($this->user, $this->auth);
		} catch (StorageNotAvailableException $e) {
			throw $e;
		} catch (\Exception $e) {
			throw $this->unavailable('cannot be reached', $e);
		}
		if ($loggedIn) {
			return $client;
		}
		if ($client->isAuthenticated()) {
			throw new StorageNotAvailableException("{$this->serverName()} does not offer SFTP");
		}
		throw new StorageNotAvailableException(
			"{$this->serverName()} rejected the sign-in",
			StorageNotAvailableException::STATUS_UNAUTHORIZED
		);
	}

	/**
	 * Verbindet und prüft den Schlüssel des Servers, ohne sich anzumelden.
	 */
	private function openSession(): \phpseclib3\Net\SFTP {
		$hostKeys = null;
		$knownKey = null;
		if (\OC::$server->getConfig()->getSystemValue('files_external_sftp_check_host_key', true)) {
			$hostKeys = new SftpHostKeys(\OC::$server->getCredentialsManager());
			$knownKey = $hostKeys->getKnown($this->hostKeyOwner, $this->host, $this->port);
		}

		$started = \microtime(true);
		for ($attempt = 1; ; $attempt++) {
			$client = $this->createClient();
			if ($knownKey !== null) {
				$client->setPreferredAlgorithms(['hostkey' => $this->hostKeyAlgorithms($knownKey)]);
			}
			try {
				$hostKey = $this->readHostKey($client);
				break;
			} catch (UnableToConnectException | NoSupportedAlgorithmsException $e) {
				throw $e;
			} catch (\RuntimeException $e) {
				if ($attempt === self::CONNECT_ATTEMPTS || \microtime(true) - $started > self::CONNECT_PATIENCE) {
					throw $e;
				}
				$this->pause(\random_int(200, 600));
			}
		}

		if ($hostKeys === null || $hostKey === $knownKey) {
			return $client;
		}
		if ($knownKey === null) {
			$hostKeys->trust($this->hostKeyOwner, $this->host, $this->port, $hostKey);
			return $client;
		}

		$hostKeys->reject($this->hostKeyOwner, $this->host, $this->port, $hostKey);
		$message = "{$this->serverName()} identifies itself with another SSH host key than before. "
			. "Known key: {$this->describeHostKey($knownKey)}, key now: {$this->describeHostKey($hostKey)}. "
			. 'No sign-in was attempted.';
		if ($this->hostKeyOwner === '') {
			$message .= ' If this is expected, trust the new key: occ files_external:verify --trust-host-key <mount id>';
		}
		\OC::$server->getLogger()->error($message, ['app' => 'files_external']);
		throw new SftpHostKeyChangedException($message, $this->hostKeyOwner);
	}

	/**
	 * Fragt zuerst nach der Art des bekannten Schlüssels, wie ssh auch: Bekommt
	 * der Server einen weiterer Art dazu, zeigt er trotzdem den bekannten. Die
	 * übrigen Verfahren müssen in der Liste bleiben, phpseclib nimmt daraus
	 * auch das für die eigene Anmeldung mit einem RSA-Schlüssel.
	 *
	 * @return string[]
	 */
	private function hostKeyAlgorithms(string $knownKey): array {
		$type = $this->hostKeyType($knownKey);
		$known = $type === 'ssh-rsa' ? ['rsa-sha2-512', 'rsa-sha2-256', 'ssh-rsa'] : [$type];
		return \array_values(\array_unique(\array_merge($known, SSH2::getSupportedHostKeyAlgorithms())));
	}

	protected function createClient(): \phpseclib3\Net\SFTP {
		return new \phpseclib3\Net\SFTP($this->host, $this->port);
	}

	protected function pause(int $milliseconds): void {
		\usleep($milliseconds * 1000);
	}

	/**
	 * phpseclib prüft dabei, ob der Server den Schlüssel wirklich besitzt.
	 *
	 * @return string Schlüssel in Base64, ohne das Signaturverfahren davor
	 */
	private function readHostKey(\phpseclib3\Net\SFTP $client): string {
		$hostKey = $client->getServerPublicHostKey();
		if (!\is_string($hostKey)) {
			throw new StorageNotAvailableException("{$this->serverName()} failed to prove its SSH host key");
		}
		return \substr($hostKey, \strpos($hostKey, ' ') + 1);
	}

	private function hostKeyType(string $hostKey): string {
		$blob = (string)\base64_decode($hostKey);
		return Strings::unpackSSH2('s', $blob)[0];
	}

	/**
	 * Art und Fingerabdruck, wie ssh-keygen -l sie ausgibt.
	 */
	private function describeHostKey(string $hostKey): string {
		$hash = \hash('sha256', (string)\base64_decode($hostKey), true);
		return $this->hostKeyType($hostKey) . ' SHA256:' . \rtrim(\base64_encode($hash), '=');
	}

	private function serverName(): string {
		return "SFTP server {$this->host}:{$this->port}";
	}

	private function unavailable(string $problem, ?\Exception $cause = null): StorageNotAvailableException {
		return new StorageNotAvailableException(
			"{$this->serverName()} $problem" . ($cause === null ? '' : ': ' . $cause->getMessage()),
			StorageNotAvailableException::STATUS_NETWORK_ERROR,
			$cause
		);
	}

	/**
	 * Stellt dem Server eine Anfrage.
	 *
	 * phpseclib antwortet mit false, wenn es etwas nicht gibt oder es nicht
	 * erlaubt ist. Bricht die Verbindung ab, wirft es eine Ausnahme und
	 * beantwortet danach alles mit false. Beides darf nie als „gibt es nicht“
	 * weitergehen: Der Kern hielte die Dateien für gelöscht und räumte ihre
	 * Einträge samt Freigaben, Links und Favoriten ab.
	 *
	 * @param callable $request bekommt die Verbindung
	 * @return mixed
	 * @throws StorageNotAvailableException
	 */
	private function request(callable $request) {
		$client = $this->getConnection();
		try {
			$result = $request($client);
		} catch (\Exception $e) {
			$this->client = null;
			throw $this->unavailable('stopped responding', $e);
		}
		if ($result === false && !$client->isConnected()) {
			$this->client = null;
			throw $this->unavailable('closed the connection');
		}
		return $result;
	}

	/**
	 * {@inheritdoc}
	 */
	public function test() {
		if (
			!isset($this->host)
			|| !isset($this->user)
		) {
			return false;
		}
		return $this->request(static fn ($client) => $client->nlist()) !== false;
	}

	/**
	 * {@inheritdoc}
	 */
	public function getId() {
		$id = 'sftp::' . $this->user . '@' . $this->host;
		if ($this->port !== 22) {
			$id .= ':' . $this->port;
		}
		// note: this will double the root slash,
		// we should not change it to keep compatible with
		// old storage ids
		$id .= '/' . $this->root;
		return $this->personalStorageId($id);
	}

	/**
	 * @return string
	 */
	public function getHost() {
		return $this->host;
	}

	/**
	 * @return string
	 */
	public function getRoot() {
		return $this->root;
	}

	/**
	 * @return mixed
	 */
	public function getUser() {
		return $this->user;
	}

	/**
	 * @param string $path
	 * @return string
	 */
	private function absPath($path) {
		return $this->root . $this->cleanPath($path);
	}

	/**
	 * {@inheritdoc}
	 */
	public function mkdir($path) {
		return $this->request(fn ($client) => $client->mkdir($this->absPath($path)));
	}

	/**
	 * {@inheritdoc}
	 */
	public function rmdir($path) {
		return $this->request(function ($client) use ($path) {
			$result = $client->delete($this->absPath($path), true);
			// workaround: stray stat cache entry when deleting empty folders
			// see https://github.com/phpseclib/phpseclib/issues/706
			$client->clearStatCache();
			return $result;
		});
	}

	/**
	 * {@inheritdoc}
	 */
	public function opendir($path) {
		$list = $this->request(fn ($client) => $client->nlist($this->absPath($path)));
		if ($list === false) {
			return false;
		}

		$dirStream = [];
		foreach ($list as $file) {
			if ($file != '.' && $file != '..') {
				$dirStream[] = $file;
			}
		}
		return IteratorDirectory::wrap($dirStream);
	}

	/**
	 * {@inheritdoc}
	 */
	public function filetype($path) {
		$stat = $this->requestStat($path);
		// Fehlender Pfad: stat() liefert false
		if (!\is_array($stat)) {
			return false;
		}
		/* ToDo: Investigate if NET_SFTP_TYPE_REGULAR is an available constant */
		/* @phan-suppress-next-line PhanUndeclaredConstant */
		if ($stat['type'] == NET_SFTP_TYPE_REGULAR) {
			return 'file';
		}

		/* ToDo: Investigate if NET_SFTP_TYPE_DIRECTORY is an available constant */
		/* @phan-suppress-next-line PhanUndeclaredConstant */
		if ($stat['type'] == NET_SFTP_TYPE_DIRECTORY) {
			return 'dir';
		}
		return false;
	}

	/**
	 * {@inheritdoc}
	 */
	public function file_exists($path) {
		return $this->requestStat($path) !== false;
	}

	/**
	 * {@inheritdoc}
	 */
	public function unlink($path) {
		return $this->request(fn ($client) => $client->delete($this->absPath($path), true));
	}

	/**
	 * {@inheritdoc}
	 */
	public function fopen($path, $mode) {
		switch ($mode) {
			case 'r':
			case 'rb':
				if (!$this->file_exists($path)) {
					return false;
				}
				// no break
			case 'w':
			case 'wb':
			case 'a':
			case 'ab':
			case 'r+':
			case 'w+':
			case 'wb+':
			case 'a+':
			case 'x':
			case 'x+':
			case 'c':
			case 'c+':
				$handle = $this->request(function ($client) use ($path, $mode) {
					$context = \stream_context_create(['sftp' => ['session' => $client]]);
					return \fopen($this->constructUrl($path), $mode, false, $context);
				});
				return $handle === false ? false : RetryWrapper::wrap($handle);
		}
		return false;
	}

	/**
	 * {@inheritdoc}
	 */
	public function touch($path, $mtime=null) {
		if ($mtime !== null || $this->file_exists($path)) {
			return false;
		}
		return $this->request(fn ($client) => $client->put($this->absPath($path), ''));
	}

	/**
	 * @param string $path
	 * @param string $target
	 * @throws \Exception
	 */
	public function getFile($path, $target) {
		$this->getConnection()->get($path, $target);
	}

	/**
	 * @param string $path
	 * @param string $target
	 * @throws \Exception
	 */
	public function uploadFile($path, $target) {
		/* ToDo: Investigate if NET_SFTP_LOCAL_FILE is an available constant */
		/* @phan-suppress-next-line PhanUndeclaredConstant */
		$this->getConnection()->put($target, $path, NET_SFTP_LOCAL_FILE);
	}

	/**
	 * {@inheritdoc}
	 */
	public function rename($source, $target) {
		if ($this->file_exists($target)) {
			$this->unlink($target);
		}
		return $this->request(fn ($client) => $client->rename(
			$this->absPath($source),
			$this->absPath($target)
		));
	}

	/**
	 * {@inheritdoc}
	 */
	public function stat($path) {
		$stat = $this->requestStat($path);

		$mtime = $stat ? $stat['mtime'] : -1;
		$size = $stat ? $stat['size'] : 0;

		return ['mtime' => $mtime, 'size' => $size, 'ctime' => -1];
	}

	/**
	 * @return array|false false, wenn es den Pfad nicht gibt
	 */
	private function requestStat($path) {
		return $this->request(fn ($client) => $client->stat($this->absPath($path)));
	}

	/**
	 * @param string $path
	 * @return string
	 */
	public function constructUrl($path) {
		// Do not pass the password here. We want to use the Net_SFTP object
		// supplied via stream context or fail. We only supply username and
		// hostname because this might show up in logs (they are not used).
		$url = 'sftp://' . \urlencode($this->user) . '@' . $this->host . ':' . $this->port . $this->root . $path;
		return $url;
	}
}
