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
 */

/*
 * Die Zeitzone des Kontos (Screen 8c).
 *
 * Bis hierher wurde sie nur bei der Anmeldung aus dem Browser uebernommen
 * (core/Controller/LoginController.php) - wer sie ansehen oder von Hand
 * setzen wollte, hatte keine Stelle dafuer. Der Wert ist derselbe:
 * 'core' => 'timezone', gelesen von OC\DateTimeZone.
 */
$l = \OC::$server->getL10N('settings');

OC_JSON::checkLoggedIn();
OCP\JSON::callCheck();

$zone = isset($_POST['timezone']) ? (string)$_POST['timezone'] : '';

// Gegen die Liste der Zonen von PHP pruefen, nicht gegen den String: ein
// beliebiger Wert landete sonst im Benutzerprofil und liesse jede Datums-
// ausgabe auf die Ausweichzone zurueckfallen.
if ($zone !== '' && \in_array($zone, \DateTimeZone::listIdentifiers(), true)) {
	\OC::$server->getConfig()->setUserValue(
		OC_User::getUser(),
		'core',
		'timezone',
		$zone
	);
	// Selbst gewählt: Die Anmeldung übernimmt ab jetzt nicht mehr die Zone
	// des Browsers (core/Controller/LoginController.php).
	\OC::$server->getConfig()->setUserValue(
		OC_User::getUser(),
		'core',
		\OC\DateTimeZone::TIMEZONE_SOURCE_KEY,
		\OC\DateTimeZone::TIMEZONE_SOURCE_MANUAL
	);
	OC_JSON::success(['data' => ['message' => $l->t('Time zone changed')]]);
} else {
	OC_JSON::error(['data' => ['message' => $l->t('Invalid request')]]);
}
