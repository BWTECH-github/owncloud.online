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

namespace OCA\FederatedFileSharing\Ocm\Exception;

use OCP\AppFramework\Http;

/**
 * Zu viele abgewiesene Anfragen von einer Adresse oder für einen Namen.
 */
class TooManyRequestsException extends OcmException {
	/** @var int */
	private $retryAfter;

	/**
	 * @param int $retryAfter Sekunden bis zum nächsten Versuch
	 */
	public function __construct(int $retryAfter) {
		parent::__construct('Too many requests, try again in ' . $retryAfter . ' seconds');
		$this->retryAfter = $retryAfter;
	}

	/**
	 * @return int
	 */
	public function getHttpStatusCode() {
		return Http::STATUS_TOO_MANY_REQUESTS;
	}

	public function getRetryAfter(): int {
		return $this->retryAfter;
	}
}
