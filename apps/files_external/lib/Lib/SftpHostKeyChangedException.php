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

use OCP\Files\StorageNotAvailableException;

/**
 * Der SFTP-Server meldet sich mit einem anderen SSH-Schlüssel als bisher.
 */
class SftpHostKeyChangedException extends StorageNotAvailableException {
	/** @var string */
	private $owner;

	/**
	 * @param string $owner wessen bekannter Schlüssel nicht passt, siehe SftpHostKeys
	 */
	public function __construct(string $message, string $owner) {
		parent::__construct($message, self::STATUS_ERROR);
		$this->owner = $owner;
	}

	public function getOwner(): string {
		return $this->owner;
	}
}
