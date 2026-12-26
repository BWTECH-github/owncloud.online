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

namespace OC\Settings\Panels\Admin;

use OCP\Defaults;
use OC\Updater\VersionCheck;
use OCP\IConfig;
use OCP\Settings\ISettings;
use OCP\Template;

/**
 * Welche Fassung hier läuft (Screen 8f, rechte Spalte).
 *
 * Die Angabe stand bisher nur in den persönlichen Einstellungen unter
 * „Zusätzlich" — an einer Stelle, an der sie niemand sucht, der wissen will,
 * was auf dem Server läuft. Der Entwurf führt sie in der Administration.
 *
 * Die Karte prüft nicht selbst auf Aktualisierungen: das tut die Karte
 * „Updater" im selben Bereich, sofern die zugehörige App aktiv ist. Eine
 * zweite Prüfung daneben wäre doppelte Arbeit und könnte im Zweifel etwas
 * anderes sagen als die erste.
 */
class Version implements ISettings {
	private IConfig $config;
	private Defaults $defaults;

	public function __construct(IConfig $config, Defaults $defaults) {
		$this->config = $config;
		$this->defaults = $defaults;
	}

	public function getPriority() {
		// Unter dem E-Mail-Server, über den technischen Karten.
		return 70;
	}

	public function getSectionID() {
		return 'general';
	}

	public function getPanel() {
		$tmpl = new Template('settings', 'panels/admin/version');
		// Ohne Kanal: den zeigt die Marke neben dem Titel. getHumanVersion()
		// haengte ihn ein zweites Mal an („11.1.1 (bwtech) (Community)").
		// Die Baunummer der Tagesstaende bleibt, sie steht nirgends sonst.
		$version = \OC_Util::getVersionString();
		$build = \OC_Util::getBuild();
		if (!empty($build) && \OC_Util::getChannel() === 'daily') {
			$version .= ' Build:' . $build;
		}
		$tmpl->assign('version', $version);
		$tmpl->assign('edition', \OC_Util::getEditionString());
		$tmpl->assign('name', $this->defaults->getName());

		// Der Kanal sagt, woher Aktualisierungen kommen. Steht er auf 'git',
		// gibt es keine - das ist eine Arbeitskopie.
		$tmpl->assign('channel', \OC_Util::getChannel());
		$versionCheck = new VersionCheck(\OC::$server->getHTTPClientService(), $this->config);
		$tmpl->assign('updaterAktiv', $versionCheck->isEnabled());
		return $tmpl;
	}
}
