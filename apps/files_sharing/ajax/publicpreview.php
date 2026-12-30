<?php
/**
 * @author Björn Schießle <bjoern@schiessle.org>
 * @author Georg Ehrke <georg@owncloud.com>
 * @author Lukas Reschke <lukas@statuscode.ch>
 * @author Morris Jobke <hey@morrisjobke.de>
 * @author Roeland Jago Douma <rullzer@owncloud.com>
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
 *   - harden public preview permission check and backend user homes
 *   - 404 instead of a server error for a missing file
 */

// FIXME: rewrite this as a controller
use OCP\Share\Exceptions\ShareNotFound;

OCP\JSON::checkAppEnabled('files_sharing');

\OC_User::setIncognitoMode(true);

$file = $_GET['file'] ?? '';
$maxX = \array_key_exists('x', $_GET) ? (int) $_GET['x'] : '32';
$maxY = \array_key_exists('y', $_GET) ? (int) $_GET['y'] : '32';
$scalingUp = \array_key_exists('scalingup', $_GET) ? (bool) $_GET['scalingup'] : true;
$token = $_GET['t'] ?? '';
$keepAspect = \array_key_exists('a', $_GET) ? true : false;

if (!\is_string($file) || !\is_string($token)) {
	\OC_Response::setStatus(\OC_Response::STATUS_BAD_REQUEST);
	\OCP\Util::writeLog('core-preview', 'file and t must not be arrays', \OCP\Util::DEBUG);
	exit;
}

if ($token === '') {
	\OC_Response::setStatus(\OC_Response::STATUS_BAD_REQUEST);
	\OCP\Util::writeLog('core-preview', 'No token parameter was passed', \OCP\Util::DEBUG);
	exit;
}

$shareManager = \OC::$server->getShareManager();
try {
	$linkedItem = $shareManager->getShareByToken($token);
	if ($linkedItem->getPassword() !== null) {
		$session = \OC::$server->getSession();
		if (! $session->exists('public_link_authenticated')
			|| $session->get('public_link_authenticated') !== (string)$linkedItem->getId()) {
			// sending back 404 in case access is not allowed - not 401 because this way we would expose existence of a share
			throw new ShareNotFound();
		}
	}
} catch (ShareNotFound $e) {
	\OC_Response::setStatus(\OC_Response::STATUS_NOT_FOUND);
	\OCP\Util::writeLog('core-preview', 'Passed token parameter is not valid', \OCP\Util::DEBUG);
	exit;
}

// A share without the read permission - such as an upload-only ("file drop")
// link - must not expose any file content, nor whether a given file name
// exists. Reply with 404 the same way ShareController::downloadShare() does.
if (($linkedItem->getPermissions() & \OCP\Constants::PERMISSION_READ) === 0) {
	\OC_Response::setStatus(\OC_Response::STATUS_NOT_FOUND);
	\OCP\Util::writeLog('core-preview', 'Share does not grant read permission', \OCP\Util::DEBUG);
	exit;
}

$userId = $linkedItem->getShareOwner();
if ($userId === null) {
	\OC_Response::setStatus(\OC_Response::STATUS_INTERNAL_SERVER_ERROR);
	\OCP\Util::writeLog('core-preview', 'Passed token seems to be valid, but it does not contain all necessary information . ("' . $token . '")', \OCP\Util::WARN);
	exit;
}

OCP\JSON::checkUserExists($userId);

// FS setup and file existence check is already done in getNode()
try {
	$node = $linkedItem->getNode();
} catch (\OCP\Files\NotFoundException $e) {
	\OC_Response::setStatus(\OC_Response::STATUS_NOT_FOUND);
	\OCP\Util::writeLog('core-preview', 'Could not resolve file for shared item', \OCP\Util::WARN);
	exit;
}

$path = $node->getPath();

if ($linkedItem->getNodeType() === 'folder') {
	$isValid = \OC\Files\Filesystem::isValidPath($file);
	if (!$isValid) {
		\OC_Response::setStatus(\OC_Response::STATUS_BAD_REQUEST);
		\OCP\Util::writeLog('core-preview', 'Passed filename is not valid, might be malicious (file:"' . $file . '";ip:"' . \OC::$server->getRequest()->getRemoteAddress() . '")', \OCP\Util::WARN);
		exit;
	}
	try {
		$sharedFile = $node->get($file);
	} catch (\OCP\Files\NotFoundException | \OCP\Files\NotPermittedException $e) {
		\OC_Response::setStatus(\OC_Response::STATUS_NOT_FOUND);
		\OCP\Util::writeLog('core-preview', 'Requested file not found', \OCP\Util::DEBUG);
		exit;
	}
}

if ($linkedItem->getNodeType() === 'file') {
	$path = $node->getParent()->getPath();
	$sharedFile = $node;
}

$path = \ltrim(\OC\Files\Filesystem::normalizePath($path, false), '/');

if ($maxX === 0 || $maxY === 0) {
	\OC_Response::setStatus(\OC_Response::STATUS_BAD_REQUEST);
	\OCP\Util::writeLog('core-preview', 'x and/or y set to 0', \OCP\Util::DEBUG);
	exit;
}

try {
	$preview = new \OC\Preview($userId);
	$preview->setFile($sharedFile);
	$preview->setMaxX($maxX);
	$preview->setMaxY($maxY);
	$preview->setScalingUp($scalingUp);
	$preview->setKeepAspect($keepAspect);

	$preview->showPreview();
} catch (\OCP\Files\NotFoundException $e) {
	\OC_Response::setStatus(\OC_Response::STATUS_NOT_FOUND);
	\OCP\Util::writeLog('core-preview', 'Requested file not found', \OCP\Util::WARN);
} catch (\OCP\Files\ForbiddenException $e) {
	\OC_Response::setStatus(\OC_Response::STATUS_FORBIDDEN);
	\OCP\Util::writeLog('core', $e->getmessage(), \OCP\Util::DEBUG);
} catch (\Exception $e) {
	\OC_Response::setStatus(\OC_Response::STATUS_INTERNAL_SERVER_ERROR);
	\OCP\Util::writeLog('core', $e->getmessage(), \OCP\Util::DEBUG);
}
