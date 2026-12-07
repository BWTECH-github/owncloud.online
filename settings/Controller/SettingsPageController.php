<?php
/**
 * @author Tom Needham <tom@owncloud.com>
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

namespace OC\Settings\Controller;

use OC\Settings\SettingsManager;
use OCP\Settings\ISettings;
use OCP\Settings\ISettingsManager;
use OCP\AppFramework\Controller;
use OCP\IURLGenerator;
use OCP\IRequest;
use OCP\AppFramework\Http\RedirectResponse;
use OCP\AppFramework\Http\TemplateResponse;

/**
 * @package OC\Settings\Controller
 */
class SettingsPageController extends Controller {
	/** @var ISettingsManager */
	protected $settingsManager;
	/** @var IURLGenerator */
	protected $urlGenerator;

	/**
	 * @param string $appName
	 * @param IRequest $request
	 * @param ISettingsManager $settingsManager
	 * @param IURLGenerator $urlGenerator
	 */
	public function __construct(
		$appName,
		IRequest $request,
		ISettingsManager $settingsManager,
		IURLGenerator $urlGenerator
	) {
		parent::__construct($appName, $request);
		$this->settingsManager = $settingsManager;
		$this->urlGenerator = $urlGenerator;
	}

	/**
	 * @NoAdminRequired
	 * @NoSubadminRequired
	 * @NoCSRFRequired
	 * @param string $sectionid
	 * @return \OCP\AppFramework\Http\TemplateResponse
	 */
	public function getPersonal($sectionid='general') {
		// Verweist eine App auf eine Sektion, die mit einer anderen
		// zusammengelegt wurde, landet der Aufruf sonst auf einer leeren
		// Kategorie samt Platzhaltertext - so geschehen beim Eintrag
		// „Gruppen" der App customgroups (?sectionid=customgroups).
		$ziel = $this->umgelenkt('personal', $sectionid);
		if ($ziel !== null) {
			return $ziel;
		}
		$panels = $this->settingsManager->getPersonalPanels($sectionid);
		$params = [];
		$params['type'] = 'personal';
		// Das Blatt braucht den Bereich, um die Karten je nach Seite ein- oder
		// zweispaltig zu setzen (Entwurf, Screens 8 bis 8g).
		// 'type' und 'sectionid' sagen der Teilvorlage settingsNavigation.php
		// ausserdem, welcher Eintrag hervorzuheben ist - die Navigationsdaten
		// selbst holt sie sich beim NavigationBuilder, damit die Marktseite
		// dieselbe Spalte zeigen kann.
		$params['sectionid'] = $sectionid;
		$params['panels'] = $this->getPanelsData($panels);
		$response = new TemplateResponse($this->appName, 'settingsPage', $params);
		return $response;
	}

	/**
	 * Creates the admin settings page
	 * @NoCSRFRequired
	 * @param string $sectionid
	 * @return \OCP\AppFramework\Http\TemplateResponse
	 */
	public function getAdmin($sectionid='general') {
		$ziel = $this->umgelenkt('admin', $sectionid);
		if ($ziel !== null) {
			return $ziel;
		}
		$panels = $this->settingsManager->getAdminPanels($sectionid);
		$params = [];
		$params['type'] = 'admin';
		$params['sectionid'] = $sectionid;
		$params['panels'] = $this->getPanelsData($panels);
		$response = new TemplateResponse($this->appName, 'settingsPage', $params);
		return $response;
	}

	/**
	 * Iterate through the panels and retrieve the html content
	 * @param ISettings[] $panels array of ISettings
	 * @return array containing panel html
	 */
	protected function getPanelsData($panels) {
		$data = [];
		foreach ($panels as $panel) {
			// Panels ohne Ausgabe (z. B. Passwort bei !canChangePassword)
			// gar nicht erst ausliefern: der Kartenraster-Wrapper im
			// Template enthaelt sonst eine leere Zelle, und die
			// :empty-Regel im CSS griff wegen der Whitespace-Textknoten
			// des Templates nie. Dieselbe Regel entscheidet, ob ein Bereich
			// im Menue steht (SettingsManager::sectionShowsContent()).
			$content = SettingsManager::renderPanel($panel);
			if ($content === null) {
				continue;
			}
			$data[] = [
				'id' => \get_class($panel),
				'content' => $content
			];
		}
		return $data;
	}

	/**
	 * Weiterleitung, falls die angefragte Sektion zusammengelegt wurde.
	 *
	 * Gibt eine RedirectResponse zurueck oder null, wenn nichts zu tun ist.
	 * Bewusst eine echte Weiterleitung und keine stille Ersetzung: so steht
	 * hinterher die Adresse in der Leiste, unter der die Seite wirklich zu
	 * finden ist, und ein Lesezeichen darauf bleibt gueltig.
	 *
	 * @param string $type 'personal' oder 'admin'
	 * @param string $sectionid
	 * @return RedirectResponse|null
	 */
	private function umgelenkt($type, $sectionid) {
		// getMergedSection() hat nur der Kern-Verwalter, nicht ISettingsManager.
		// instanceof statt method_exists(): gleiche Wirkung, aber die
		// Typprüfung (phan) sieht die Methode.
		if (!$this->settingsManager instanceof SettingsManager) {
			return null;
		}
		$ziel = $this->settingsManager->getMergedSection($type, $sectionid);
		if ($ziel === null || $ziel === $sectionid) {
			return null;
		}
		return new RedirectResponse($this->urlGenerator->linkToRoute(
			$type === 'admin' ? 'settings.SettingsPage.getAdmin' : 'settings.SettingsPage.getPersonal',
			['sectionid' => $ziel]
		));
	}
}
