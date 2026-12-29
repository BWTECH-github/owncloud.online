<?php
/**
 * @author Lukas Reschke <lukas@statuscode.ch>
 * @author Robin Appelman <icewind@owncloud.com>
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
 * Modified by BW-Tech GmbH on 2026-12-29.
 * Changes:
 *   - request option 'remote_check': check the target of a request and of every
 *     redirect, and bind the connection to the checked addresses
 *   - 'remote_check': follow 307 and 308 for every method, sending the body again
 *   - 'remote_check': convert international host names once, so that the checked
 *     name is the one that is called
 */

namespace OC\Http\Client;

use GuzzleHttp\Client as GuzzleClient;
use GuzzleHttp\Exception\TooManyRedirectsException;
use GuzzleHttp\Psr7\Request as Psr7Request;
use GuzzleHttp\Psr7\Uri;
use GuzzleHttp\Psr7\UriResolver;
use GuzzleHttp\Psr7\Utils as Psr7Utils;
use GuzzleHttp\RequestOptions;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\StreamInterface;
use Psr\Http\Message\UriInterface;
use OCP\Http\Client\IClient;
use OCP\ICertificateManager;
use OCP\IConfig;

/**
 * Class Client
 *
 * @package OC\Http
 */
class Client implements IClient {
	/**
	 * Name einer zusätzlichen Option für alle Aufrufe dieses Clients: eine
	 * Prüfung, die jedes Ziel bestehen muss, bevor eine Verbindung entsteht.
	 *
	 *   callable(string $url): ?array
	 *
	 * Rückgabe null: Ziel nicht erlaubt, der Aufruf endet mit einer
	 * RemoteNotAllowedException. Sonst die Liste der geprüften Adressen des
	 * Rechners; die Verbindung wird an sie gebunden. Eine leere Liste heißt
	 * "erlaubt, nicht binden" (etwa weil ein Proxy den Namen auflöst).
	 *
	 * Mit dieser Option
	 *  - läuft die Prüfung für die Adresse des Aufrufs und für das Ziel jeder
	 *    Weiterleitung, jeweils unmittelbar vor der Verbindung;
	 *  - folgt der Client Weiterleitungen selbst, höchstens
	 *    MAX_CHECKED_REDIRECTS. GET und HEAD folgen jeder Weiterleitung. Andere
	 *    Methoden folgen nur 307 und 308, die Methode und Daten erhalten, und nur
	 *    wenn sich die Daten noch einmal senden lassen. Sonst bekommen sie die
	 *    3xx-Antwort zurück - der Aufrufer muss sie als "nicht ausgeführt" lesen;
	 *  - gehen Zugangsdaten nicht an einen anderen Rechner mit.
	 *
	 * Die Option ist bewusst keine Voreinstellung: Dieser Client spricht auch
	 * mit Diensten im eigenen Netz (Office, Benachrichtigungen, Proxys). Wer
	 * eine Adresse aufruft, die von außen bestimmt wird, setzt sie.
	 */
	public const REMOTE_CHECK = 'remote_check';

	private const MAX_CHECKED_REDIRECTS = 5;

	private const USER_AGENT = 'owncloud.online Server Crawler';

	/** Ein Name hat im DNS höchstens 253 Zeichen, jedes in UTF-8 bis zu vier Bytes. */
	private const MAX_HOST_BYTES = 4 * 253;

	/** @var GuzzleClient */
	private $client;
	/** @var IConfig */
	private $config;
	/** @var ICertificateManager */
	private $certificateManager;
	/** @var array */
	private $defaultOptions;

	/**
	 * @param IConfig $config
	 * @param ICertificateManager $certificateManager
	 * @param GuzzleClient $client
	 */
	public function __construct(
		IConfig $config,
		ICertificateManager $certificateManager,
		GuzzleClient $client
	) {
		$this->config = $config;
		$this->client = $client;
		$this->certificateManager = $certificateManager;
	}

	/**
	 * Build options for a request
	 *
	 * @param array $options
	 * @return array
	 */
	private function buildRequestOptions(array $options): array {
		if (!$this->defaultOptions) {
			$this->setDefaultOptions();
		}

		$isStream = isset($options['stream']) && $options['stream'];
		if ($isStream) {
			$proxyHost = $this->config->getSystemValue('proxy', null);

			if ($proxyHost !== null && !isset($options[RequestOptions::PROXY])) {
				$options[RequestOptions::PROXY] = [
					'http' => 'tcp://' . $proxyHost,
					'https' => 'tcp://' . $proxyHost,
				];
			}

			if ($proxyHost !== null && !isset($options['config']['stream_context']['http']['request_fulluri'])) {
				$options['config']['stream_context']['http']['request_fulluri'] = true;
			}

			$proxyUserPwd = $this->config->getSystemValue('proxyuserpwd', null);
			if ($proxyUserPwd !== null && !isset($options[RequestOptions::HEADERS]['Proxy-Authorization'])) {
				$auth = \base64_encode(\urldecode($proxyUserPwd));
				$options[RequestOptions::HEADERS]['Proxy-Authorization'] = "Basic $auth";
			}
		}

		return \array_merge($this->defaultOptions, $options);
	}

	/**
	 * Get the default config for requests.
	 */
	private function setDefaultOptions() {
		$options = [];
		// Either use user bundle or the system bundle if nothing is specified
		if ($this->certificateManager->listCertificates() !== []) {
			$options[RequestOptions::VERIFY] = $this->certificateManager->getAbsoluteBundlePath();
		} else {
			// If the instance is not yet setup we need to use the static path as
			// $this->certificateManager->getAbsoluteBundlePath() tries to instantiate
			// a view
			if ($this->config->getSystemValue('installed', false) && !\OCP\Util::needUpgrade()) {
				$options[RequestOptions::VERIFY] = $this->certificateManager->getAbsoluteBundlePath(null);
			} else {
				$options[RequestOptions::VERIFY] = \OC::$SERVERROOT . '/resources/config/ca-bundle.crt';
			}
		}

		$options[RequestOptions::HEADERS]['User-Agent'] = self::USER_AGENT;
		$proxyUri = $this->getProxyUri();
		if ($proxyUri !== '') {
			$noProxyList = $this->config->getSystemValue('proxy_ignore', []);
			if (!\is_array($noProxyList)) {
				$noProxyList = [];
			}
			$options[RequestOptions::PROXY] = [
				'http' => $proxyUri,
				'https' => $proxyUri,
				'no' => $noProxyList,
			];
		}

		$this->defaultOptions = $options;
	}

	/**
	 * Get the proxy URI
	 *
	 * @return string
	 */
	private function getProxyUri() {
		$proxyHost = $this->config->getSystemValue('proxy', null);
		$proxyUserPwd = $this->config->getSystemValue('proxyuserpwd', null);
		$proxyUri = '';

		if ($proxyUserPwd !== null) {
			$proxyUri .= $proxyUserPwd . '@';
		}
		if ($proxyHost !== null) {
			$proxyUri .= $proxyHost;
		}

		return $proxyUri;
	}

	/**
	 * Sends a GET request
	 *
	 * @param string $uri
	 * @param array $options Array such as
	 *              'query' => [
	 *                  'field' => 'abc',
	 *                  'other_field' => '123',
	 *                  'file_name' => fopen('/path/to/file', 'r'),
	 *              ],
	 *              'headers' => [
	 *                  'foo' => 'bar',
	 *              ],
	 *              'cookies' => ['
	 *                  'foo' => 'bar',
	 *              ],
	 *              'allow_redirects' => [
	 *                   'max'       => 10,  // allow at most 10 redirects.
	 *                   'strict'    => true,     // use "strict" RFC compliant redirects.
	 *                   'referer'   => true,     // add a Referer header
	 *                   'protocols' => ['https'] // only allow https URLs
	 *              ],
	 *              'sink' => '/path/to/file', // save to a file or a stream
	 *              'verify' => true, // bool or string to CA file
	 *              'debug' => true,
	 *              'timeout' => 5,
	 * @return Response
	 * @throws \Exception If the request could not get completed
	 */
	public function get($uri, array $options = []) {
		$isStream = isset($options['stream']) && $options['stream'];
		if (isset($options[self::REMOTE_CHECK])) {
			return new Response($this->checkedRequest('GET', $uri, $options), $isStream);
		}
		$response = $this->client->get($uri, $this->buildRequestOptions($options));
		return new Response($response, $isStream);
	}

	/**
	 * Aufruf mit der Option REMOTE_CHECK: Ziel prüfen, Verbindung binden,
	 * Weiterleitungen selbst und Sprung für Sprung geprüft verfolgen.
	 *
	 * Guzzles eigene Weiterleitung ist dafür abgeschaltet. Sie könnte ein Ziel
	 * zwar prüfen lassen (on_redirect), aber die Verbindung des nächsten Sprungs
	 * nicht an die geprüfte Adresse binden.
	 *
	 * @param string $method
	 * @param string|UriInterface $uri
	 * @param array $options
	 * @return ResponseInterface
	 * @throws RemoteNotAllowedException wenn ein Ziel die Prüfung nicht besteht
	 * @throws TooManyRedirectsException
	 */
	private function checkedRequest(string $method, $uri, array $options): ResponseInterface {
		$check = $options[self::REMOTE_CHECK];
		unset($options[self::REMOTE_CHECK]);
		if (!\is_callable($check)) {
			throw new \InvalidArgumentException('The option "' . self::REMOTE_CHECK . '" must be callable');
		}

		$follow = ($options[RequestOptions::ALLOW_REDIRECTS] ?? true) !== false;
		$options[RequestOptions::ALLOW_REDIRECTS] = false;
		$hasNoBody = \in_array($method, ['GET', 'HEAD'], true);
		if (\is_resource($options[RequestOptions::BODY] ?? null)) {
			// Guzzle verpackt eine Datei für jeden Aufruf in einen eigenen Strom und
			// schließt sie mit ihm. Für einen zweiten Sprung muss sie offen bleiben,
			// darum hält dieser Aufruf den Strom selbst.
			$options[RequestOptions::BODY] = Psr7Utils::streamFor($options[RequestOptions::BODY]);
		}
		$bodyStart = self::bodyPosition($options);

		$uri = Psr7Utils::uriFor($uri);
		for ($redirects = 0; ; $redirects++) {
			$host = self::asciiHost($uri->getHost());
			if ($host !== null) {
				$uri = $uri->withHost($host);
			}
			$addresses = $host === null ? null : $check((string)$uri->withUserInfo(''));
			if ($addresses === null) {
				throw new RemoteNotAllowedException(
					'Target of the request is not an allowed remote: ' . $uri->getScheme() . '://' . $uri->withUserInfo('')->getAuthority(),
					new Psr7Request($method, $uri->withUserInfo(''))
				);
			}

			[$hopUri, $hopOptions] = $this->bindToAddresses($uri, $options, $addresses);
			$response = $this->client->request($method, $hopUri, $this->buildRequestOptions($hopOptions));

			if (!$follow
				|| !\in_array($response->getStatusCode(), [301, 302, 303, 307, 308], true)
				|| !$response->hasHeader('Location')
			) {
				return $response;
			}
			// 301 bis 303 machen aus jedem Aufruf ein GET ohne Daten: Ein Upload käme
			// dort nie an. 307 und 308 verlangen dieselbe Methode mit denselben Daten,
			// und so folgte ihnen auch Guzzle, bevor die Prüfung dazukam.
			if (!$hasNoBody
				&& (!\in_array($response->getStatusCode(), [307, 308], true) || !self::rewindBody($options, $bodyStart))
			) {
				return $response;
			}
			if ($redirects >= self::MAX_CHECKED_REDIRECTS) {
				throw new TooManyRedirectsException(
					'Will not follow more than ' . self::MAX_CHECKED_REDIRECTS . ' redirects',
					new Psr7Request($method, $uri->withUserInfo('')),
					$response
				);
			}

			$next = UriResolver::resolve($uri, new Uri($response->getHeaderLine('Location')));
			$response->getBody()->close();
			if ($next->getScheme() !== $uri->getScheme()
				|| self::asciiHost($next->getHost()) !== $uri->getHost()
				|| $next->getPort() !== $uri->getPort()
			) {
				// Zugangsdaten gelten für den Rechner, für den sie gedacht waren.
				unset($options[RequestOptions::AUTH]);
				foreach (\array_keys($options[RequestOptions::HEADERS] ?? []) as $name) {
					if (\in_array(\strtolower((string)$name), ['authorization', 'cookie'], true)) {
						unset($options[RequestOptions::HEADERS][$name]);
					}
				}
			}
			$uri = $next;
		}
	}

	/**
	 * Wo beginnen die Daten eines Aufrufs? Dorthin spult rewindBody() zurück,
	 * bevor sie nach einer Weiterleitung noch einmal gesendet werden.
	 *
	 * @param array $options Dateien sind schon in einen Strom verpackt, siehe checkedRequest()
	 * @return int|null null: keine Daten als Strom, oder nicht zurückspulbar
	 */
	private static function bodyPosition(array $options): ?int {
		$body = $options[RequestOptions::BODY] ?? null;
		if ($body instanceof StreamInterface && $body->isSeekable()) {
			try {
				return $body->tell();
			} catch (\RuntimeException $e) {
				return null;
			}
		}
		return null;
	}

	/**
	 * Stellt die Daten eines Aufrufs an ihren Anfang zurück.
	 *
	 * @param array $options
	 * @param int|null $start Ergebnis von bodyPosition() vor dem ersten Senden
	 * @return bool false: Die Daten lassen sich nicht noch einmal senden
	 */
	private static function rewindBody(array $options, ?int $start): bool {
		if (isset($options[RequestOptions::MULTIPART])) {
			// kann Ströme enthalten, die schon gelesen sind
			return false;
		}
		$body = $options[RequestOptions::BODY] ?? null;
		if ($body === null || \is_scalar($body)) {
			return true;
		}
		if ($start !== null && $body instanceof StreamInterface) {
			try {
				$body->seek($start);
				return true;
			} catch (\RuntimeException $e) {
				return false;
			}
		}
		return false;
	}

	/**
	 * Bindet die Verbindung eines Aufrufs an die geprüften Adressen.
	 *
	 * Ohne Bindung löste die HTTP-Bibliothek den Namen ein zweites Mal auf. Wer
	 * den Namen verwaltet, kann der Prüfung eine öffentliche und der Verbindung
	 * eine interne Adresse liefern (DNS-Rebinding).
	 *
	 * - curl (alle Aufrufe ohne 'stream'): CURLOPT_RESOLVE. Name, TLS-Prüfung
	 *   und Host-Kopfzeile bleiben, wie sie sind.
	 * - PHP-Stream ('stream' => true) über http: Der Rechnername in der Adresse
	 *   wird durch die geprüfte Adresse ersetzt, der Name wandert in die
	 *   Host-Kopfzeile.
	 * - PHP-Stream über https: keine Bindung. Das Zertifikat muss zum Namen
	 *   passen; ein interner Dienst, auf den der Name umgezogen wird, hat
	 *   keines dafür, die Verbindung scheitert an der TLS-Prüfung.
	 *
	 * @param UriInterface $uri
	 * @param array $options
	 * @param string[] $addresses leer: nicht binden
	 * @return array [UriInterface, array]
	 */
	private function bindToAddresses(UriInterface $uri, array $options, array $addresses): array {
		$entry = self::curlResolveEntry((string)$uri, $addresses);
		if ($entry === null) {
			return [$uri, $options];
		}

		if (empty($options['stream'])) {
			$options['curl'][\CURLOPT_RESOLVE] = [$entry];
			return [$uri, $options];
		}

		if ($uri->getScheme() === 'http') {
			// IPv4 bevorzugt: Anders als curl versucht der PHP-Stream bei einer
			// festen Adresse keine zweite.
			$address = $addresses[0];
			foreach ($addresses as $candidate) {
				if (\strpos($candidate, ':') === false) {
					$address = $candidate;
					break;
				}
			}
			// Eigene Kopfzeilen ersetzen die Voreinstellungen des Clients als Ganzes
			// (buildRequestOptions), darum die Kennung hier mitnehmen.
			$hasUserAgent = false;
			foreach (\array_keys($options[RequestOptions::HEADERS] ?? []) as $name) {
				if (\strtolower((string)$name) === 'host') {
					unset($options[RequestOptions::HEADERS][$name]);
				} elseif (\strtolower((string)$name) === 'user-agent') {
					$hasUserAgent = true;
				}
			}
			if (!$hasUserAgent) {
				$options[RequestOptions::HEADERS]['User-Agent'] = self::USER_AGENT;
			}
			$options[RequestOptions::HEADERS]['Host'] = $uri->getHost() . ($uri->getPort() !== null ? ':' . $uri->getPort() : '');
			$uri = $uri->withHost(\strpos($address, ':') !== false ? '[' . $address . ']' : $address);
		}
		return [$uri, $options];
	}

	/**
	 * Der Name eines Rechners in der Schreibweise, unter der das DNS ihn führt.
	 *
	 * Namen mit Umlauten schreibt jede Bibliothek selbst um, und nicht jede
	 * gleich: Aus "faß.example" machte die Prüfung "fass.example", curl fragte
	 * nach "xn--fa-hia.example". Geprüft war damit ein anderer Rechner als der,
	 * zu dem die Verbindung ging, und an die geprüfte Adresse gebunden war bei
	 * Umlauten keine. Darum wird der Name hier einmal umgeschrieben; Prüfung,
	 * Bindung und Aufruf bekommen dieselbe Schreibweise.
	 *
	 * @param string $host Name oder Adresse, IPv6 in eckigen Klammern
	 * @return string|null null: Das kann kein Rechner sein
	 */
	public static function asciiHost(string $host): ?string {
		// Der WebDAV-Client ersetzt Umlaute durch Prozentzeichen.
		$host = \rawurldecode($host);
		// Die Rechenzeit der Umwandlung wächst mit dem Quadrat der Länge, und
		// die Adresse kann ein fremder Server ohne Anmeldung nennen.
		if (\strlen($host) > self::MAX_HOST_BYTES) {
			return null;
		}
		if (\preg_match('/[\x80-\xFF]/', $host) === 1) {
			$host = \function_exists('idn_to_ascii')
				? (string)@\idn_to_ascii($host, \IDNA_NONTRANSITIONAL_TO_ASCII, \INTL_IDNA_VARIANT_UTS46)
				: '';
		}
		$host = \strtolower($host);
		return \preg_match('/^(?:[a-z0-9._-]+|\[[0-9a-f:.]+\])\z/', $host) === 1 ? $host : null;
	}

	/**
	 * Dieselbe Adresse, der Rechner in der Schreibweise von asciiHost().
	 *
	 * @param string $url
	 * @return string|null null: Der Rechner in $url kann keiner sein
	 */
	public static function withAsciiHost(string $url): ?string {
		try {
			$uri = new Uri($url);
		} catch (\InvalidArgumentException $e) {
			return null;
		}
		$host = self::asciiHost($uri->getHost());
		if ($host === null) {
			return null;
		}
		return $host === \parse_url($url, PHP_URL_HOST) ? $url : (string)$uri->withHost($host);
	}

	/**
	 * Eintrag für CURLOPT_RESOLVE ("name:port:adresse[,adresse]"), der den
	 * Rechner einer Adresse an geprüfte Adressen bindet.
	 *
	 * @param string $url
	 * @param string[] $addresses
	 * @return string|null null, wenn nichts zu binden ist: keine Adressen, oder
	 *   der Rechner steht schon als Adresse in $url
	 */
	public static function curlResolveEntry(string $url, array $addresses): ?string {
		$parts = \parse_url($url);
		if ($addresses === [] || !\is_array($parts) || !isset($parts['host'])) {
			return null;
		}
		$host = $parts['host'];
		if (\filter_var(\trim($host, '[]'), FILTER_VALIDATE_IP) !== false) {
			return null;
		}
		$port = $parts['port'] ?? (\strtolower($parts['scheme'] ?? '') === 'https' ? 443 : 80);
		$list = \array_map(static function (string $address): string {
			return \strpos($address, ':') !== false ? '[' . $address . ']' : $address;
		}, \array_values($addresses));
		return $host . ':' . $port . ':' . \implode(',', $list);
	}

	/**
	 * Sends a HEAD request
	 *
	 * @param string $uri
	 * @param array $options Array such as
	 *              'headers' => [
	 *                  'foo' => 'bar',
	 *              ],
	 *              'cookies' => ['
	 *                  'foo' => 'bar',
	 *              ],
	 *              'allow_redirects' => [
	 *                   'max'       => 10,  // allow at most 10 redirects.
	 *                   'strict'    => true,     // use "strict" RFC compliant redirects.
	 *                   'referer'   => true,     // add a Referer header
	 *                   'protocols' => ['https'] // only allow https URLs
	 *              ],
	 *              'sink' => '/path/to/file', // save to a file or a stream
	 *              'verify' => true, // bool or string to CA file
	 *              'debug' => true,
	 *              'timeout' => 5,
	 * @return Response
	 * @throws \Exception If the request could not get completed
	 */
	public function head($uri, $options = []) {
		if (isset($options[self::REMOTE_CHECK])) {
			return new Response($this->checkedRequest('HEAD', $uri, $options));
		}
		$response = $this->client->head($uri, $this->buildRequestOptions($options));
		return new Response($response);
	}

	/**
	 * Sends a POST request
	 *
	 * @param string $uri
	 * @param array $options Array such as
	 *              'multipart' => [
	 *                  ['name' => 'field', 'contents' => 'abc'],
	 *                  ['name' => 'other_field', 'contents' => '123'],
	 *                  ['name' => 'file_name', 'contents' => fopen('/path/to/file', 'r'), 'filename' => 'custom_name.txt'],
	 *              ],
	 *              'headers' => [
	 *                  'foo' => 'bar',
	 *              ],
	 *              'cookies' => ['
	 *                  'foo' => 'bar',
	 *              ],
	 *              'allow_redirects' => [
	 *                   'max'       => 10,  // allow at most 10 redirects.
	 *                   'strict'    => true,     // use "strict" RFC compliant redirects.
	 *                   'referer'   => true,     // add a Referer header
	 *                   'protocols' => ['https'] // only allow https URLs
	 *              ],
	 *              'sink' => '/path/to/file', // save to a file or a stream
	 *              'verify' => true, // bool or string to CA file
	 *              'debug' => true,
	 *              'timeout' => 5,
	 * @return Response
	 * @throws \Exception If the request could not get completed
	 */
	public function post($uri, array $options = []) {
		if (isset($options[self::REMOTE_CHECK])) {
			return new Response($this->checkedRequest('POST', $uri, $options));
		}
		$response = $this->client->post($uri, $this->buildRequestOptions($options));
		return new Response($response);
	}

	/**
	 * Sends a PUT request
	 *
	 * @param string $uri
	 * @param array $options Array such as
	 *              'multipart' => [
	 *                  ['name' => 'field', 'contents' => 'abc'],
	 *                  ['name' => 'other_field', 'contents' => '123'],
	 *                  ['name' => 'file_name', 'contents' => fopen('/path/to/file', 'r'), 'filename' => 'custom_name.txt'],
	 *              ],
	 *              'headers' => [
	 *                  'foo' => 'bar',
	 *              ],
	 *              'cookies' => ['
	 *                  'foo' => 'bar',
	 *              ],
	 *              'allow_redirects' => [
	 *                   'max'       => 10,  // allow at most 10 redirects.
	 *                   'strict'    => true,     // use "strict" RFC compliant redirects.
	 *                   'referer'   => true,     // add a Referer header
	 *                   'protocols' => ['https'] // only allow https URLs
	 *              ],
	 *              'sink' => '/path/to/file', // save to a file or a stream
	 *              'verify' => true, // bool or string to CA file
	 *              'debug' => true,
	 *              'timeout' => 5,
	 * @return Response
	 * @throws \Exception If the request could not get completed
	 */
	public function put($uri, array $options = []) {
		if (isset($options[self::REMOTE_CHECK])) {
			return new Response($this->checkedRequest('PUT', $uri, $options));
		}
		$response = $this->client->put($uri, $this->buildRequestOptions($options));
		return new Response($response);
	}

	/**
	 * Sends a DELETE request
	 *
	 * @param string $uri
	 * @param array $options Array such as
	 *              'multipart' => [
	 *                  ['name' => 'field', 'contents' => 'abc'],
	 *                  ['name' => 'other_field', 'contents' => '123'],
	 *                  ['name' => 'file_name', 'contents' => fopen('/path/to/file', 'r'), 'filename' => 'custom_name.txt'],
	 *              ],
	 *              'headers' => [
	 *                  'foo' => 'bar',
	 *              ],
	 *              'cookies' => ['
	 *                  'foo' => 'bar',
	 *              ],
	 *              'allow_redirects' => [
	 *                   'max'       => 10,  // allow at most 10 redirects.
	 *                   'strict'    => true,     // use "strict" RFC compliant redirects.
	 *                   'referer'   => true,     // add a Referer header
	 *                   'protocols' => ['https'] // only allow https URLs
	 *              ],
	 *              'sink' => '/path/to/file', // save to a file or a stream
	 *              'verify' => true, // bool or string to CA file
	 *              'debug' => true,
	 *              'timeout' => 5,
	 * @return Response
	 * @throws \Exception If the request could not get completed
	 */
	public function delete($uri, array $options = []) {
		if (isset($options[self::REMOTE_CHECK])) {
			return new Response($this->checkedRequest('DELETE', $uri, $options));
		}
		$response = $this->client->delete($uri, $this->buildRequestOptions($options));
		return new Response($response);
	}

	/**
	 * Sends a options request
	 *
	 * @param string $uri
	 * @param array $options Array such as
	 *              'multipart' => [
	 *                  ['name' => 'field', 'contents' => 'abc'],
	 *                  ['name' => 'other_field', 'contents' => '123'],
	 *                  ['name' => 'file_name', 'contents' => fopen('/path/to/file', 'r'), 'filename' => 'custom_name.txt'],
	 *              ],
	 *              'headers' => [
	 *                  'foo' => 'bar',
	 *              ],
	 *              'cookies' => ['
	 *                  'foo' => 'bar',
	 *              ],
	 *              'allow_redirects' => [
	 *                   'max'       => 10,  // allow at most 10 redirects.
	 *                   'strict'    => true,     // use "strict" RFC compliant redirects.
	 *                   'referer'   => true,     // add a Referer header
	 *                   'protocols' => ['https'] // only allow https URLs
	 *              ],
	 *              'sink' => '/path/to/file', // save to a file or a stream
	 *              'verify' => true, // bool or string to CA file
	 *              'debug' => true,
	 *              'timeout' => 5,
	 * @return Response
	 * @throws \Exception If the request could not get completed
	 */
	public function options($uri, array $options = []) {
		if (isset($options[self::REMOTE_CHECK])) {
			return new Response($this->checkedRequest('OPTIONS', $uri, $options));
		}
		$response = $this->client->request('options', $uri, $this->buildRequestOptions($options));
		return new Response($response);
	}
}
