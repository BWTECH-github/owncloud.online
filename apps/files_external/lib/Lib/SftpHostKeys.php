<?php
/**
 * @copyright Copyright (c) 2026, BW-Tech GmbH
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

namespace OCA\Files_External\Lib;

use OCP\Security\ICredentialsManager;

/**
 * Die bekannten SSH-Schlüssel der SFTP-Server.
 *
 * Einen SSH-Server erkennt man an seinem Schlüssel. Die erste Verbindung legt
 * ihn hier ab, jede weitere muss denselben vorfinden. Sonst bekäme Kennwort
 * und Dateien, wer sich im Netz für den Server ausgibt.
 *
 * $owner trennt, wer einen geänderten Schlüssel bestätigen darf: leer für die
 * Einhängungen der Verwaltung, sonst der Benutzer, dem die eigene Einhängung
 * gehört.
 */
class SftpHostKeys {
	/** @var ICredentialsManager */
	private $credentialsManager;

	public function __construct(ICredentialsManager $credentialsManager) {
		$this->credentialsManager = $credentialsManager;
	}

	/**
	 * @return string|null Schlüssel in Base64, null vor der ersten Verbindung
	 */
	public function getKnown(string $owner, string $host, int $port): ?string {
		return $this->read($owner, $host, $port)['key'] ?? null;
	}

	public function trust(string $owner, string $host, int $port, string $key): void {
		$this->credentialsManager->store($owner, $this->identifier($host, $port), ['key' => $key]);
	}

	/**
	 * Merkt sich den abgewiesenen Schlüssel. Bekannt bleibt der alte, bis
	 * jemand den neuen mit trustRejected() bestätigt.
	 */
	public function reject(string $owner, string $host, int $port, string $key): void {
		$entry = $this->read($owner, $host, $port);
		if (($entry['rejected'] ?? null) !== $key) {
			$entry['rejected'] = $key;
			$this->credentialsManager->store($owner, $this->identifier($host, $port), $entry);
		}
	}

	/**
	 * Ab jetzt gilt der Schlüssel, der zuletzt abgewiesen wurde - genau dieser,
	 * nicht irgendeiner, mit dem sich der Server beim nächsten Mal meldet.
	 */
	public function trustRejected(string $owner, string $host, int $port): void {
		$entry = $this->read($owner, $host, $port);
		if (isset($entry['rejected'])) {
			$this->trust($owner, $host, $port, $entry['rejected']);
		}
	}

	/**
	 * Die nächste Verbindung ist wieder die erste.
	 */
	public function forget(string $owner, string $host, int $port): void {
		$this->credentialsManager->delete($owner, $this->identifier($host, $port));
	}

	private function read(string $owner, string $host, int $port): array {
		return (array)$this->credentialsManager->retrieve($owner, $this->identifier($host, $port));
	}

	/**
	 * Die Spalte fasst 64 Zeichen, ein Rechnername bis zu 253.
	 */
	private function identifier(string $host, int $port): string {
		return 'sftp-hostkey:' . \sha1(\strtolower($host) . ':' . $port);
	}
}
