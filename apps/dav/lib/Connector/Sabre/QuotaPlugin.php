<?php
/**
 * @author Felix Moeller <mail@felixmoeller.de>
 * @author Robin Appelman <icewind@owncloud.com>
 * @author scambra <sergio@entrecables.com>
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
 *   - no server error when the target is not a folder of the own files
 *   - a storage that does not answer must not stop the whole sync of the clients
 *   - chunks sent through a public link: all pending chunks have to fit into
 *     the free space, the real Content-Length counts, second check after the
 *     chunk is stored
 *   - translate QuotaPlugin comments to English
 *   - Quota checks can be bypassed for chunked uploads via public links.
 *   - resolve CI failures from upload hardening
 *   - perf+fix(upload/ui): stabilise uploads, harden chunk assembly, UI + brand...
 */
namespace OCA\DAV\Connector\Sabre;
use OCA\DAV\Connector\Sabre\Exception\InvalidChunkName;
use OCA\DAV\Upload\FutureFile;
use OCP\Files\FileInfo;
use OCP\Files\StorageNotAvailableException;
use Sabre\DAV\Exception\InsufficientStorage;
use Sabre\DAV\Exception\LengthRequired;
use Sabre\DAV\Exception\ServiceUnavailable;
use Sabre\DAV\INode;

/**
 * This plugin check user quota and deny creating files when they exceeds the quota.
 *
 * @author Sergio Cambra
 * @copyright Copyright (C) 2012 entreCables S.L. All rights reserved.
 * @license http://code.google.com/p/sabredav/wiki/License Modified BSD License
 */
class QuotaPlugin extends \Sabre\DAV\ServerPlugin {
	/**
	 * @var \OC\Files\View
	 */
	private $view;

	/**
	 * Reference to main server object
	 *
	 * @var \Sabre\DAV\Server
	 */
	private $server;

	/**
	 * @var bool
	 */
	private $isPublicAccess;

	/**
	 * Chunk eines öffentlichen Links, den diese Anfrage gerade ablegt, mit dem
	 * Platz, der vor dem Schreiben frei war: [\OC_FileChunking, Index, Bytes]
	 *
	 * @var array|null
	 */
	private $publicChunk;

	/**
	 * @param \OC\Files\View $view
	 * @param bool $isPublicAccess whether DAV is accessed through a public link
	 */
	public function __construct($view, $isPublicAccess = false) {
		$this->view = $view;
		$this->isPublicAccess = $isPublicAccess;
	}

	/**
	 * This initializes the plugin.
	 *
	 * This function is called by \Sabre\DAV\Server, after
	 * addPlugin is called.
	 *
	 * This method should set up the requires event subscriptions.
	 *
	 * @param \Sabre\DAV\Server $server
	 * @return void
	 */
	public function initialize(\Sabre\DAV\Server $server) {
		$this->server = $server;

		$server->on('beforeWriteContent', [$this, 'handleBeforeWriteContent'], 10);
		$server->on('beforeCreateFile', [$this, 'handleBeforeCreateFile'], 10);
		$server->on('afterCreateFile', [$this, 'handleAfterCreateFile'], 10);
		$server->on('beforeMove', [$this, 'handleBeforeMove'], 10);
		$server->on('beforeCopy', [$this, 'handleBeforeCopy'], 10);
	}

	/**
	 * Check if we're moving a Futurefile in which case we need to check
	 * the quota on the target destination.
	 * If target and source storages are different, quota plugin should check
	 * free space in target storage.
	 *
	 * @param string $source source path
	 * @param string $destination destination path
	 */
	public function handleBeforeMove($source, $destination) {
		$sourceNode = $this->server->tree->getNodeForPath($source);

		// get target node for proper path conversion
		$destinationSize = 0;
		if ($this->server->tree->nodeExists($destination)) {
			$targetNode = $this->server->tree->getNodeForPath($destination);
			if ($targetNode instanceof Node) {
				$destinationSize = $targetNode->getSize() ?? 0;
			}
		} else {
			$dirname = \dirname($destination);
			$dirname = $dirname === '.' ? '/' : $dirname;
			$targetNode = $this->server->tree->getNodeForPath($dirname);
		}

		// Check quota for only FutureFile or
		// target storage different than source storage
		if (!$sourceNode instanceof FutureFile) {
			if (!$sourceNode instanceof Node || !$targetNode instanceof Node) {
				return;
			}

			$sourceStorage = $sourceNode->getFileInfo()->getStorage()->getId();
			$targetStorage = $targetNode->getFileInfo()->getStorage()->getId();
			if ($sourceStorage === $targetStorage) {
				return;
			}
		}
		if (!$targetNode instanceof Node) {
			// Ordner eines anderen Kontos, Kalender …: Dort lehnt das Ziel selbst ab
			return;
		}
		$path = $targetNode->getPath();
		return $this->checkQuota($path, $sourceNode->getSize(), $destinationSize);
	}

	public function handleBeforeCopy($source, $destination) {
		$sourceNode = $this->server->tree->getNodeForPath($source); // might throw a NotFound exception

		$sourceSize = null;
		if ($sourceNode instanceof Node) {
			$sourceSize = $sourceNode->getSize();
		}

		$destinationSize = 0;
		if ($this->server->tree->nodeExists($destination)) {
			$targetNode = $this->server->tree->getNodeForPath($destination);
			if ($targetNode instanceof Node) {
				$destinationSize = $targetNode->getSize() ?? 0;
			}
		} else {
			$dirname = \dirname($destination);
			$dirname = $dirname === '.' ? '/' : $dirname;
			$targetNode = $this->server->tree->getNodeForPath($dirname);
		}

		if (!$targetNode instanceof Node) {
			// wie in handleBeforeMove()
			return;
		}
		$path = $targetNode->getPath();
		return $this->checkQuota($path, $sourceSize, $destinationSize);
	}

	/**
	 * Check quota before writing content
	 *
	 * @param string $uri target file URI
	 * @param INode $node Sabre Node
	 * @param resource $data data
	 * @param bool $modified modified
	 */
	public function handleBeforeWriteContent($uri, $node, $data, $modified) {
		if (!$node instanceof Node) {
			return;
		}

		$nodeSize = $node->getSize() ?? 0;  // it might return null, so assume 0 in that case.
		return $this->checkQuota($node->getPath(), null, $nodeSize);
	}

	/**
	 * Check quota before creating file
	 *
	 * @param string $uri target file URI
	 * @param resource $data data
	 * @param INode $parent Sabre Node
	 * @param bool $modified modified
	 */
	public function handleBeforeCreateFile($uri, $data, $parent, $modified) {
		if (!$parent instanceof Node) {
			return;
		}
		return $this->checkQuota($parent->getPath() . '/' . \basename($uri));
	}

	/**
	 * This method is called before any HTTP method and validates there is enough free space to store the file
	 *
	 * @param string $path path of the user's home
	 * @param int|float $length size to check whether it fits
	 * @param int|float $extraSpace additional space granted, usually used when overwriting files
	 * @throws InsufficientStorage
	 * @throws InvalidChunkName
	 * @return bool
	 */
	public function checkQuota($path, $length = null, $extraSpace = 0) {
		$req = $this->server->httpRequest;
		// Wie File::put(): Der Kopf macht die Anfrage zum Chunk, gleich mit welchem
		// Wert. Mit "OC-Chunked: 0" galt sie hier als gewöhnlicher Upload, wurde aber
		// als Chunk abgelegt - jeder für sich gegen den freien Platz geprüft.
		$isChunk = $req->hasHeader('OC-Chunked');
		if ($length === null) {
			if ($isChunk && $this->isPublicAccess) {
				return $this->checkPublicChunk($path);
			}
			$length = $this->getLength();
		}
		if ($length !== null) {
			list($parentPath, $newName) = \Sabre\Uri\split($path);
			if ($parentPath === null) {
				$parentPath = '';
			}
			if ($isChunk) {
				$info = \OC_FileChunking::decodeName($newName);
				if (empty($info)) {
					// kein gültiger Chunk-Name (z. B. chunkcount über der Obergrenze)
					throw new InvalidChunkName();
				}
				$chunkHandler = $this->getFileChunking($info);
				if (\is_numeric($req->getHeader('OC-Total-Length'))) {
					// The client reports the total upload size in advance (desktop client,
					// API chunking): $length already contains this total value (see
					// getLength()) — calculate the remaining amount required for the
					// remaining chunks.
					$length -= $chunkHandler->getCurrentSize();
				} else {
					// No total size header (e.g. public link web upload): $length is
					// only the size of this single chunk. Check the cumulative size of all already
					// stored chunks, otherwise the chunks - which are located under
					// cache/ where neither quota stream wrapper nor quota accounting
					// apply - could fill the share owner's disk beyond their
					// quota. In case of chunk retries, the old size of the same index
					// must be subtracted to avoid double counting.
					$length += $chunkHandler->getCurrentSize() - $chunkHandler->getChunkSize($info['index']);
				}
				// use target file name for free space check in case of shared files
				$path = \rtrim($parentPath, '/') . '/' . $info['name'];
			}
			$freeSpace = $this->getFreeSpace($path);
			if ($freeSpace === false) {
				$freeSpace = 0;
			}
			// There could be cases where both $freeSpace and $extraSpace are floats:
			// * $freeSpace could come from local storage, which calls disk_free_space, which returns float
			// * $extraSpace could come from the DB. "size" column is bigint, which is returned as string. The storage
			// cache uses `0 + $data['size']` where the $data['size'] should be a string, which should return an int if
			// the result fits inside, but it could also be a float if it doesn't (more likely in 32 bits)
			$availableSpace = $freeSpace + $extraSpace;
			if ($freeSpace !== FileInfo::SPACE_UNKNOWN && $freeSpace !== FileInfo::SPACE_UNLIMITED && (($length > $availableSpace) || ($availableSpace <= 0.0))) {
				if (isset($chunkHandler)) {
					$chunkHandler->cleanup();
				}
				throw new InsufficientStorage();
			}
		}
		return true;
	}

	/**
	 * Chunk des alten Chunk-Verfahrens über einen öffentlichen Link.
	 *
	 * Die Chunks warten im Ordner cache/ des Besitzers, der nicht zum Kontingent
	 * zählt. Wer einen Link mit Upload-Recht hat, konnte deshalb Übertragungen
	 * beginnen, ohne sie zu beenden, und so die Platte füllen: Geprüft wurde nur
	 * die Summe der eigenen Übertragung. Hier muss alles, was dort wartet,
	 * zusammen mit diesem Chunk in den freien Platz passen.
	 *
	 * Gemessen wird mit der Content-Length der Anfrage. OC-Total-Length und
	 * X-Expected-Entity-Length sind Angaben des Aufrufers, mit denen sich die
	 * Prüfung kleinrechnen ließ.
	 *
	 * @param string $path Pfad des Chunks
	 * @throws InsufficientStorage
	 * @throws InvalidChunkName
	 * @throws LengthRequired
	 * @return bool
	 */
	private function checkPublicChunk($path) {
		list($parentPath, $newName) = \Sabre\Uri\split($path);
		$info = \OC_FileChunking::decodeName((string)$newName);
		if (empty($info)) {
			throw new InvalidChunkName();
		}
		$length = $this->server->httpRequest->getHeader('Content-Length');
		if ($length === null || !\ctype_digit($length)) {
			// Transfer-Encoding: chunked - wie groß der Chunk wird, weiß vor dem Schreiben niemand
			throw new LengthRequired('Chunks sent through a public link need a Content-Length');
		}
		$length = 0 + $length;

		// Platz am Ziel der fertigen Datei, bei geteilten Ordnern der ihres Eigentümers
		$target = \rtrim((string)$parentPath, '/') . '/' . $info['name'];
		$freeSpace = $this->getKnownFreeSpace($target);
		if ($freeSpace === null) {
			// kein Maß, etwa ein externer Speicher ohne Angabe: wie bisher keine Grenze
			return true;
		}

		$chunkHandler = $this->getFileChunking($info);
		// ein wiederholter Chunk ersetzt den liegenden mit demselben Index
		$needed = $length + $chunkHandler->getPendingSize() - $chunkHandler->getChunkSize($info['index']);
		if ($needed > $freeSpace || $freeSpace <= 0) {
			// Abgelaufene Reste dürfen keinen neuen Upload blockieren: erst sie entfernen,
			// dann die Dateien im Ordner zählen. Ohne Kontingent ist der freie Platz der
			// der Platte und wächst dabei, also wird auch er neu gelesen.
			$chunkHandler->removeExpired();
			$freeSpace = $this->getKnownFreeSpace($target);
			if ($freeSpace === null) {
				return true;
			}
			$needed = $length + $chunkHandler->getPendingSize(true) - $chunkHandler->getChunkSize($info['index']);
			if ($needed > $freeSpace || $freeSpace <= 0) {
				$chunkHandler->cleanup();
				throw new InsufficientStorage();
			}
		}
		$this->publicChunk = [$chunkHandler, $info['index'], $freeSpace];
		return true;
	}

	/**
	 * Zweite Prüfung, sobald der Chunk eines öffentlichen Links liegt.
	 *
	 * Die Prüfung vor dem Schreiben sieht nur, was schon fertig im Ordner liegt.
	 * Gleichzeitige Anfragen bestehen sie alle und legten zusammen ein Vielfaches
	 * des freien Platzes ab. Deshalb muss auch danach alles Wartende in den Platz
	 * passen, der vorher frei war; sonst wird die Übertragung verworfen.
	 *
	 * @param string $uri
	 * @param INode $parent
	 * @throws InsufficientStorage
	 */
	public function handleAfterCreateFile($uri, $parent) {
		if ($this->publicChunk === null) {
			return;
		}
		list($chunkHandler, $index, $freeSpace) = $this->publicChunk;
		$this->publicChunk = null;
		// Mit dem letzten Chunk ist die Datei zusammengesetzt und zählt zum Kontingent,
		// ihre Chunks sind weg. Die Anfrage darf dann nicht mehr scheitern.
		if ($chunkHandler->getChunkSize($index) > 0
			&& $chunkHandler->getPendingSize() > $freeSpace
			&& $chunkHandler->getPendingSize(true) > $freeSpace
		) {
			$chunkHandler->cleanup();
			throw new InsufficientStorage();
		}
	}

	public function getFileChunking($info) {
		// FIXME: need a factory for better mocking support
		return new \OC_FileChunking($info);
	}

	public function getLength() {
		$req = $this->server->httpRequest;
		$length = $req->getHeader('X-Expected-Entity-Length');
		if (!\is_numeric($length)) {
			$length = $req->getHeader('Content-Length');
			$length = \is_numeric($length) ? $length : null;
		}

		$ocLength = $req->getHeader('OC-Total-Length');
		if (\is_numeric($length) && \is_numeric($ocLength)) {
			return \max($length, $ocLength);
		}

		return $length;
	}

	/**
	 * @param string $uri
	 * @return mixed
	 * @throws ServiceUnavailable
	 */
	public function getFreeSpace($uri) {
		try {
			$freeSpace = $this->view->free_space(\ltrim($uri, '/'));
			return $freeSpace;
		} catch (StorageNotAvailableException $e) {
			throw StorageUnavailable::convert($e);
		}
	}

	/**
	 * @param string $uri
	 * @return int|float|null freier Platz in Bytes, null wenn der Speicher keinen nennt oder keine Grenze hat
	 * @throws ServiceUnavailable
	 */
	private function getKnownFreeSpace($uri) {
		$freeSpace = $this->getFreeSpace($uri);
		if ($freeSpace === FileInfo::SPACE_UNKNOWN || $freeSpace === FileInfo::SPACE_UNLIMITED) {
			return null;
		}
		if ($freeSpace === false || $freeSpace === null) {
			return 0;
		}
		return $freeSpace;
	}
}
