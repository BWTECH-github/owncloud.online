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

namespace OC\Settings\Panels\Personal;

use OCP\IUserSession;
use OCP\Settings\ISettings;
use OCP\Template;

/**
 * Das Passwort (Screen 8, rechte Karte).
 *
 * Der Entwurf führt das Ändern des Passworts unter Sicherheit, nicht im
 * Profil. Bis hierher stand das Formular mitten im Profilformular, zwischen
 * E-Mail-Adresse und Gruppen — an einer Stelle, an der es niemand vermutet,
 * der sein Passwort wechseln will.
 *
 * Das Panel bringt nur die Karte mit; geändert wird über denselben Endpunkt
 * wie bisher (settings/ajax/changepersonalpassword.php), und das Skript dafür
 * lädt weiterhin die Profilseite. An der Anmeldung ändert sich nichts.
 */
class Password implements ISettings {
	private IUserSession $userSession;

	public function __construct(IUserSession $userSession) {
		$this->userSession = $userSession;
	}

	public function getPriority() {
		// Über den Sitzungen: erst das eigene Passwort, dann die Geräte.
		return 95;
	}

	public function getSectionID() {
		return 'security';
	}

	public function getPanel() {
		// Ohne dieses Skript hat das Formular keinen Absendeweg: der Handler
		// fuer #passwordform steckt in panels/profile und wurde bisher nur
		// vom Profil-Panel geladen. Die Folge war schlimmer als ein toter
		// Knopf - ein Formular ohne method sendet als GET, das Passwort haette
		// in der Adresszeile gestanden.
		\OCP\Util::addScript('settings', 'panels/profile');
		$tmpl = new Template('settings', 'panels/personal/password');
		$benutzer = $this->userSession->getUser();
		$tmpl->assign(
			'passwordChangeSupported',
			$benutzer !== null && $benutzer->canChangePassword()
		);
		return $tmpl;
	}
}
