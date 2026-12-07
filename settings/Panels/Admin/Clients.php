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
use OCP\IConfig;
use OCP\Settings\ISettings;
use OCP\Template;

/**
 * Die Anwendungen für Rechner und Telefon (Screen 8f, „Apps für Ihr Team").
 *
 * Dieselben Adressen wie in den persönlichen Einstellungen, nur an der
 * Stelle, an der eine Administratorin sie an ihr Team weitergibt. Die
 * Adressen sind über die Konfiguration ersetzbar (customclient_*); ist eine
 * davon leer, erscheint der zugehörige Verweis nicht, statt ins Leere zu
 * führen.
 */
class Clients implements ISettings {
	private IConfig $config;
	private Defaults $defaults;

	public function __construct(IConfig $config, Defaults $defaults) {
		$this->config = $config;
		$this->defaults = $defaults;
	}

	public function getPriority() {
		// Ganz am Fuss des Bereichs: der Entwurf (08f) zeigt die Karte als
		// Vollbreiten-Streifen ganz unten. Mit 65 stand sie zwischen Fassung
		// und E-Mail-Server und riss dort den Spaltensatz auseinander; die
		// technischen Karten (Cron, Log, Sperren, Status) stehen alle auf 0,
		// deshalb negativ - usort sortiert absteigend und ist seit PHP 8
		// stabil.
		return -1;
	}

	public function getSectionID() {
		return 'general';
	}

	public function getPanel() {
		$tmpl = new Template('settings', 'panels/admin/clients');
		$tmpl->assign('clients', [
			'desktop' => (string)$this->config->getSystemValue('customclient_desktop', $this->defaults->getSyncClientUrl()),
			'android' => (string)$this->config->getSystemValue('customclient_android', $this->defaults->getAndroidClientUrl()),
			'ios' => (string)$this->config->getSystemValue('customclient_ios', $this->defaults->getiOSClientUrl()),
		]);
		return $tmpl;
	}
}
