<?php
/**
 * @author Morris Jobke <hey@morrisjobke.de>
 * @author scolebrook <scolebrook@mac.com>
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
 * Modified by BW-Tech GmbH on 2026-12-30.
 * Changes:
 *   - answer 503 instead of 500 if a storage does not respond, on every address
 *   - answer with a complete error message if a file cannot be read to its end
 */

namespace OCA\DAV\Connector\Sabre;

use OCA\DAV\DAV\CopyPlugin;
use OCP\Files\StorageInvalidException;
use OCP\Files\StorageNotAvailableException;
use Sabre\HTTP\RequestInterface;
use Sabre\HTTP\ResponseInterface;
use Sabre\HTTP\Sapi;

/**
 * Class \OCA\DAV\Connector\Sabre\Server
 *
 * This class overrides some methods from @see \Sabre\DAV\Server.
 *
 * @see \Sabre\DAV\Server
 */
class Server extends \Sabre\DAV\Server {
	/**
	 * @see \Sabre\DAV\Server
	 * @param null $treeOrNode
	 * @throws \Sabre\DAV\Exception
	 */
	public function __construct($treeOrNode = null) {
		parent::__construct($treeOrNode);
		self::$exposeVersion = false;
		$this->enablePropfindDepthInfinity = true;
		$this->addPlugin(new CopyPlugin());
		$this->on('exception', [$this, 'discardStartedAnswer']);
	}

	/**
	 * Ordner und Dateien melden selbst, wenn ihr Speicher nicht antwortet. Kommentare, Schlagworte, Versionen und
	 * Links suchen die Datei erst, und dort endete der Ausfall als Fehler 500 - ebenso überall, wenn der Speicher die
	 * hinterlegte Anmeldung nicht mehr annimmt.
	 *
	 * @param RequestInterface $request
	 * @param ResponseInterface $response
	 * @param bool $sendResponse
	 * @return void
	 */
	public function invokeMethod(RequestInterface $request, ResponseInterface $response, $sendResponse = true) {
		try {
			parent::invokeMethod($request, $response, $sendResponse);
		} catch (StorageNotAvailableException | StorageInvalidException $e) {
			throw StorageUnavailable::convert($e);
		}
	}

	/**
	 * Eine Datei kann sich noch als unlesbar erweisen, während sie schon verschickt wird. Die Fehlermeldung darf dann
	 * nicht mit der Länge der Datei hinausgehen: Der Client wartete auf den Rest, oder er bekäme nur den Anfang der
	 * Meldung.
	 *
	 * @return void
	 */
	public function discardStartedAnswer() {
		$this->httpResponse->removeHeader('Content-Length');
		if (!$this->isAnswerStarted()) {
			\header_remove('Content-Length');
		} elseif ($this->httpResponse->getBody() !== null) {
			// Der Client hat schon einen Teil der Datei, die Meldung stünde mittendrin
			$this->sapi = new class() extends Sapi {
				public static function sendResponse(ResponseInterface $response) {
				}
			};
		}
	}

	/**
	 * @return bool
	 */
	protected function isAnswerStarted() {
		return \headers_sent();
	}
}
