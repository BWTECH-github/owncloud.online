<?php
/**
 * @author Lukas Reschke <lukas@statuscode.ch>
 * @author Morris Jobke <hey@morrisjobke.de>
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
 *   - isUrlTrusted: refuse addresses that browsers read differently
 */

namespace OC\Security;
use OC\AppFramework\Http\Request;
use OCP\IConfig;

/**
 * Class TrustedDomain
 *
 * @package OC\Security
 */
class TrustedDomainHelper {
	/** @var IConfig */
	private $config;

	/**
	 * @param IConfig $config
	 */
	public function __construct(IConfig $config) {
		$this->config = $config;
	}

	/**
	 * Strips a potential port from a domain (in format domain:port)
	 * @param string $host
	 * @return string $host without appended port
	 */
	private function getDomainWithoutPort($host) {
		$pos = \strrpos($host, ':');
		if ($pos !== false) {
			$port = \substr($host, $pos + 1);
			if (\is_numeric($port)) {
				$host = \substr($host, 0, $pos);
			}
		}
		return $host;
	}

	/**
	 * Zeigt eine vollständige Adresse auf diesen Server?
	 *
	 * Browser lesen Adressen nachsichtiger als parse_url(): Einen Backslash
	 * nehmen sie als Schrägstrich, Tabulatoren und Zeilenumbrüche lassen sie
	 * weg, und was vor dem @ steht, ist nur ein Benutzername. Eine Adresse mit
	 * solchen Teilen kann deshalb woanders enden, als parse_url() sagt. In den
	 * Adressen, die der Server selbst bildet, kommt nichts davon vor - sie gilt
	 * nicht als vertraut.
	 *
	 * @param string $url
	 * @return bool
	 */
	public function isUrlTrusted(string $url): bool {
		if (\preg_match('/[\x00-\x20\x7F\\\\]/', $url) === 1) {
			return false;
		}
		$parts = \parse_url($url);
		if (!\is_array($parts) || !isset($parts['scheme'], $parts['host']) || $parts['host'] === '') {
			return false;
		}
		if (!\in_array(\strtolower($parts['scheme']), ['http', 'https'], true)) {
			return false;
		}
		if (isset($parts['user']) || isset($parts['pass'])) {
			return false;
		}
		$host = $parts['host'];
		return $this->isTrustedDomain(isset($parts['port']) ? "$host:{$parts['port']}" : $host);
	}

	/**
	 * Checks whether a domain is considered as trusted from the list
	 * of trusted domains. If no trusted domains have been configured, returns
	 * true.
	 * This is used to prevent Host Header Poisoning.
	 *
	 * @param string $domainWithPort
	 * @return bool true if the given domain is trusted or if no trusted domains
	 * have been configured
	 */
	public function isTrustedDomain(string $domainWithPort): bool {
		$domain = $this->getDomainWithoutPort($domainWithPort);

		// Read trusted domains from config
		$trustedList = $this->config->getSystemValue('trusted_domains', []);
		if (!\is_array($trustedList)) {
			return false;
		}

		// Always allow access from localhost
		if (\preg_match(Request::REGEX_LOCALHOST, $domain) === 1) {
			return true;
		}

		// Compare with port appended
		if (\in_array($domainWithPort, $trustedList, true)) {
			return true;
		}

		return \in_array($domain, $trustedList, true);
	}
}
