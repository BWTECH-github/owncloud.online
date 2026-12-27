<?php
/**
 * @author Piotr Mrowczynski piotr@owncloud.com
 *
 * @copyright Copyright (c) 2019, ownCloud GmbH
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
 * Modified by BW-Tech GmbH on 2026-12-27.
 * Changes:
 *   - a storage that does not answer must not stop the whole sync of the clients
 */

namespace OCA\DAV\DAV;

use OCA\DAV\Connector\Sabre\Exception\Forbidden;
use OCA\DAV\Connector\Sabre\File as DavFile;
use OCA\DAV\Connector\Sabre\Node as DavNode;
use OCA\DAV\Connector\Sabre\StorageUnavailable;
use OCA\DAV\Meta\MetaFile;
use OCP\Files\FileInfo;
use OCP\Files\Mount\IMountManager;
use OCP\Files\NotFoundException;
use OCP\Files\StorageNotAvailableException;
use OCP\ILogger;
use Sabre\DAV\Server;
use Sabre\DAV\ServerPlugin;
use Sabre\HTTP\RequestInterface;
use Sabre\DAV\Exception\NotFound;
use Sabre\DAV\Exception\ServiceUnavailable;

/**
 * Sabre plugin for restricting file share receiver download:
 */
class ViewOnlyPlugin extends ServerPlugin {
	/** @var Server $server */
	private $server;

	/** @var ILogger $logger */
	private $logger;

	/** @var IMountManager|null */
	private $mountManager;

	/**
	 * @param ILogger $logger
	 * @param IMountManager|null $mountManager Einhängungen unter einem kopierten Ordner
	 */
	public function __construct(ILogger $logger, ?IMountManager $mountManager = null) {
		$this->logger = $logger;
		$this->mountManager = $mountManager;
	}

	/**
	 * This initializes the plugin.
	 *
	 * This function is called by Sabre\DAV\Server, after
	 * addPlugin is called.
	 *
	 * This method should set up the required event subscriptions.
	 *
	 * @param Server $server
	 * @return void
	 */
	public function initialize(Server $server) {
		$this->server = $server;
		//priority 90 to make sure the plugin is called before
		//Sabre\DAV\CorePlugin::httpGet
		$this->server->on('method:GET', [$this, 'checkViewOnly'], 90);
		// Kopieren legte den Inhalt ohne Downloadverbot im eigenen Speicher ab,
		// danach ließ er sich herunterladen; Verschieben aus der Freigabe ebenso.
		$this->server->on('method:COPY', [$this, 'checkViewOnlyCopy'], 90);
		$this->server->on('method:MOVE', [$this, 'checkViewOnlyMove'], 90);
	}

	/**
	 * Disallow download via DAV Api in case file being received share
	 * and having special permission
	 *
	 * @param RequestInterface $request request object
	 * @return boolean
	 * @throws Forbidden
	 * @throws NotFoundException
	 * @throws ServiceUnavailable
	 */
	public function checkViewOnly(
		RequestInterface $request
	) {
		$path = $request->getPath();

		try {
			$davNode = $this->server->tree->getNodeForPath($path);
			if (!($davNode instanceof DavFile || $davNode instanceof MetaFile)) {
				return true;
			}
			// Restrict view-only to nodes which are shared
			$node = $davNode->getNode();
			if (!$node instanceof FileInfo) {
				return true;
			}

			$storage = $node->getStorage();
			// using string as we have no guarantee that "files_sharing" app is loaded
			if (!$storage->instanceOfStorage('OCA\Files_Sharing\SharedStorage')) {
				return true;
			}
			// Extract extra permissions
			/** @var \OCA\Files_Sharing\SharedStorage $storage */
			'@phan-var \OCA\Files_Sharing\SharedStorage $storage';
			$share = $storage->getShare();

			// Check if read-only and on whether permission can download is both set and disabled.
			$canDownload = $share->getAttributes()->getAttribute('permissions', 'download');
			if ($canDownload !== null && !$canDownload) {
				throw new Forbidden('Access to this resource has been denied because it is in view-only mode.');
			}
		} catch (NotFound $e) {
			$this->logger->warning($e->getMessage());
		} catch (StorageNotAvailableException $e) {
			// Externer Speicher nicht erreichbar: 503 wie beim Abruf selbst, nicht 500
			throw StorageUnavailable::convert($e);
		}

		return true;
	}
	/**
	 * COPY: gesperrt, wenn die Quelle in einer Freigabe ohne Download liegt oder
	 * ein Ordner eine solche Freigabe enthält – außer die Kopie bleibt in derselben
	 * Freigabe (dieselbe Regel wie ZIP-Download und MCP-Kopie).
	 *
	 * @param RequestInterface $request
	 * @return bool
	 * @throws Forbidden
	 */
	public function checkViewOnlyCopy(RequestInterface $request) {
		$info = $this->sourceInfo($request);
		if ($info === null) {
			return true;
		}
		if ($info->getType() === FileInfo::TYPE_FOLDER) {
			foreach ($this->getMountManager()->findIn($info->getPath()) as $mount) {
				$storage = $mount->getStorage();
				if ($storage !== null && $this->viewOnlyShareId($storage) !== null) {
					// Eine darin eingehängte Freigabe würde mitkopiert
					throw new Forbidden('Copying this resource is not allowed because it contains items in view-only mode.');
				}
			}
		}
		$own = $this->viewOnlyShareId($info->getStorage());
		if ($own !== null && $this->destinationShareId($request) !== $own) {
			throw new Forbidden('Copying this resource is not allowed because it is in view-only mode.');
		}
		return true;
	}

	/**
	 * MOVE: gesperrt, wenn etwas aus dem Inneren einer Freigabe ohne Download
	 * hinaus verschoben wird. Die Freigabe selbst (ihr Wurzelordner bzw. die
	 * geteilte Datei) und Ordner mit solchen Freigaben verschiebt der Empfänger
	 * weiter wie bisher: Dabei wandert nur der Einhängepunkt.
	 *
	 * @param RequestInterface $request
	 * @return bool
	 * @throws Forbidden
	 */
	public function checkViewOnlyMove(RequestInterface $request) {
		$info = $this->sourceInfo($request);
		if ($info === null || $info->getInternalPath() === '') {
			return true;
		}
		$own = $this->viewOnlyShareId($info->getStorage());
		if ($own !== null && $this->destinationShareId($request) !== $own) {
			throw new Forbidden('Moving this resource out of the share is not allowed because it is in view-only mode.');
		}
		return true;
	}

	/**
	 * @param RequestInterface $request
	 * @return FileInfo|null
	 */
	private function sourceInfo(RequestInterface $request) {
		try {
			$davNode = $this->server->tree->getNodeForPath($request->getPath());
		} catch (NotFound $e) {
			return null;
		}
		if (!$davNode instanceof DavNode) {
			return null;
		}
		$info = $davNode->getFileInfo();
		return $info instanceof FileInfo ? $info : null;
	}

	/**
	 * Kennung der Freigabe ohne Download, in der das Ziel liegt (sonst null)
	 *
	 * @param RequestInterface $request
	 * @return string|null
	 */
	private function destinationShareId(RequestInterface $request) {
		try {
			$copyInfo = $this->server->getCopyAndMoveInfo($request);
			$parent = \dirname('/' . \ltrim($copyInfo['destination'], '/'));
			$davNode = $this->server->tree->getNodeForPath(\ltrim($parent, '/'));
		} catch (\Exception $e) {
			return null;
		}
		if (!$davNode instanceof DavNode || !$davNode->getFileInfo() instanceof FileInfo) {
			return null;
		}
		return $this->viewOnlyShareId($davNode->getFileInfo()->getStorage());
	}

	/**
	 * @param \OCP\Files\Storage\IStorage $storage
	 * @return string|null Kennung der Freigabe, wenn sie den Download verbietet
	 */
	private function viewOnlyShareId($storage) {
		// using string as we have no guarantee that "files_sharing" app is loaded
		if (!$storage->instanceOfStorage('OCA\Files_Sharing\SharedStorage')) {
			return null;
		}
		/** @var \OCA\Files_Sharing\SharedStorage $storage */
		'@phan-var \OCA\Files_Sharing\SharedStorage $storage';
		$share = $storage->getShare();
		$canDownload = $share->getAttributes()->getAttribute('permissions', 'download');
		return ($canDownload !== null && !$canDownload) ? (string)$share->getId() : null;
	}

	/**
	 * @return IMountManager
	 */
	private function getMountManager() {
		if ($this->mountManager === null) {
			$this->mountManager = \OC\Files\Filesystem::getMountManager();
		}
		return $this->mountManager;
	}
}
