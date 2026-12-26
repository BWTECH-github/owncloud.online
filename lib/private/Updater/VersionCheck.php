<?php
/**
 * @author Lukas Reschke <lukas@statuscode.ch>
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
 *   - no default update server; updatechecker applies to every caller
 *   - PHP 8.4 compatibility and owncloud.online design integration
 *   - php8.3 (#41449)
 */

namespace OC\Updater;

use OCP\Http\Client\IClientService;
use OCP\IConfig;
use OCP\Util;

class VersionCheck {
	/** @var IClientService */
	private $clientService;
	
	/** @var IConfig */
	private $config;

	/**
	 * @param IClientService $clientService
	 * @param IConfig $config
	 */
	public function __construct(
		IClientService $clientService,
		IConfig $config
	) {
		$this->clientService = $clientService;
		$this->config = $config;
	}

	/**
	 * Prüft diese Instanz auf neue Versionen?
	 *
	 * Nur wenn der Betreiber einen Server eingetragen und die Prüfung nicht
	 * abgeschaltet hat. Einen voreingestellten Server gibt es nicht: Der frühere
	 * (updates.owncloud.com) kennt diese Versionen nicht, bekam aber Version,
	 * Kanal und Installationszeitpunkt jeder Instanz.
	 *
	 * Die Frage steht hier und nicht bei den Aufrufern: Der tägliche Auftrag und
	 * die Verwaltung fragten sonst trotz "updatechecker" => false weiter.
	 *
	 * @return bool
	 */
	public function isEnabled() {
		return $this->config->getSystemValue('updatechecker', true) === true && $this->getServerUrl() !== '';
	}

	/**
	 * @return string leer, wenn kein Server eingetragen ist
	 */
	private function getServerUrl() {
		$url = $this->config->getSystemValue('updater.server.url', '');
		return \is_string($url) ? \trim($url) : '';
	}

	/**
	 * Check if a new version is available
	 *
	 * @return array|bool
	 */
	public function check() {
		if (!$this->isEnabled()) {
			return [];
		}

		// Look up the cache - it is invalidated all 30 minutes
		if (((int)$this->config->getAppValue('core', 'lastupdatedat') + 1800) > \time()) {
			return \json_decode($this->config->getAppValue('core', 'lastupdateResult'), true);
		}

		$updaterUrl = $this->getServerUrl();

		$this->config->setAppValue('core', 'lastupdatedat', \time());

		if ($this->config->getAppValue('core', 'installedat', '') === '') {
			$this->config->setAppValue('core', 'installedat', \microtime(true));
		}

		$version = Util::getVersion();
		$version['installed'] = $this->config->getAppValue('core', 'installedat');
		$version['updated'] = $this->config->getAppValue('core', 'lastupdatedat');
		$version['updatechannel'] = \OC_Util::getChannel();
		$version['edition'] = \OC_Util::getEditionString();
		$version['build'] = \OC_Util::getBuild();
		$versionString = \implode('x', $version);

		//fetch xml data from updater
		$url = $updaterUrl . '?version=' . $versionString;

		$tmp = [];
		$xml = $this->getUrlContent($url);
		if ($xml) {
			$data = @\simplexml_load_string($xml);
			if ($data !== false) {
				$tmp['version'] = (string)$data->version;
				$tmp['versionstring'] = (string)$data->versionstring;
				$tmp['url'] = (string)$data->url;
				$tmp['web'] = (string)$data->web;
			} else {
				\libxml_clear_errors();
			}
		} else {
			$data = [];
		}

		// Cache the result
		$this->config->setAppValue('core', 'lastupdateResult', \json_encode($data));
		return $tmp;
	}

	/**
	 * @codeCoverageIgnore
	 * @param string $url
	 * @return bool|resource|string
	 */
	protected function getUrlContent($url) {
		try {
			$client = $this->clientService->newClient();
			$response = $client->get($url);
			return $response->getBody();
		} catch (\Exception $e) {
			return false;
		}
	}
}
