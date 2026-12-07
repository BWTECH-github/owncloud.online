<?php
/**
 * @author Arthur Schiwon <blizzz@arthur-schiwon.de>
 * @author Bart Visscher <bartv@thisnet.nl>
 * @author Björn Schießle <bjoern@schiessle.org>
 * @author Christopher Schäpers <kondou@ts.unde.re>
 * @author Georg Ehrke <georg@owncloud.com>
 * @author Lukas Reschke <lukas@statuscode.ch>
 * @author Morris Jobke <hey@morrisjobke.de>
 * @author Robin Appelman <icewind@owncloud.com>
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
 */

OC_JSON::checkSubAdminUser();
OCP\JSON::callCheck();

$username = isset($_POST["username"]) ? (string)$_POST["username"] : '';

$isUserAccessible = false;
$currentUserObject = \OC::$server->getUserSession()->getUser();
$targetUserObject = \OC::$server->getUserManager()->get($username);
if ($targetUserObject !== null && $currentUserObject !== null) {
	$isUserAccessible = \OC::$server->getGroupManager()->getSubAdmin()->isUserAccessible($currentUserObject, $targetUserObject);
}

if (($username === '' && !OC_User::isAdminUser(OC_User::getUser()))
	|| (!OC_User::isAdminUser(OC_User::getUser())
		&& !$isUserAccessible)) {
	$l = \OC::$server->getL10N('settings');
	OC_JSON::error(['data' => ['message' => $l->t('Authentication error')]]);
	exit();
}

$l = \OC::$server->getL10N('settings');

/*
 * Der Wert kam bisher ungeprueft durch.
 *
 * OC_Helper::computerFileSize liefert bei Unsinn false, und
 * OC_Helper::humanFileSize(false) ergibt " B" - genau das wurde gespeichert.
 * Ein Konto mit " B" hat null Byte und kann nichts mehr hochladen, waehrend
 * die Oberflaeche Erfolg meldete. Am 01.09.2026 gemessen: "abc", "<b>x</b>"
 * und eine leere Eingabe ergaben " B", "-5" ergab "?" - jedes Mal mit status
 * "success". ("0" bleibt zulaessig: null Byte ist ein gewolltes Kontingent
 * und wird als "0 B" angezeigt.)
 *
 * Getrimmt wird ausdruecklich hier: computerFileSize trimmt NICHT. "1 GB "
 * mit einem Leerzeichen am Ende kam durch die Pruefung der Oberflaeche (die
 * trimmt) und wurde auf dem Server zu " B". Diese Luecke schliesst erst das
 * Trimmen an derselben Stelle, an der auch geprueft wird.
 */
$quota = (string)$_POST["quota"];
if ($quota !== 'none' and $quota !== 'default') {
	$bytes = OC_Helper::computerFileSize(\trim($quota));
	if ($bytes === false || $bytes < 0) {
		OC_JSON::error(['data' => ['message' => $l->t('Invalid quota value "%s"', [$quota])]]);
		exit();
	}
	$quota = OC_Helper::humanFileSize($bytes);
}

// Return Success story
if ($username) {
	// Ohne diese Pruefung erzeugte ein unbekannter Benutzername einen
	// Aufruf auf null - also HTTP 500 statt einer Meldung.
	if ($targetUserObject === null) {
		OC_JSON::error(['data' => ['message' => $l->t('User does not exist')]]);
		exit();
	}
	$targetUserObject->setQuota($quota);
} else {//set the default quota when no username is specified
	if ($quota === 'default') {//'default' as default quota makes no sense
		$quota='none';
	}
	\OC::$server->getAppConfig()->setValue('files', 'default_quota', $quota);
}
OC_JSON::success(["data" => ["username" => $username , 'quota' => $quota]]);
