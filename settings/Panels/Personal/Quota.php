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
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH for owncloud.online.
 * Changes:
 *   - eigener Abschnitt "Speicher", Papierkorbanteil, "Speicher erweitern"
 */

namespace OC\Settings\Panels\Personal;

use OC\Settings\Panels\Helper;
use OC\Settings\StorageBreakdown;
use OCP\App\IAppManager;
use OCP\IConfig;
use OCP\IDBConnection;
use OCP\IUserSession;
use OCP\Settings\ISettings;
use OCP\Template;

class Quota implements ISettings {
	/** @var Helper  */
	protected $helper;
	private IUserSession $userSession;
	private IAppManager $appManager;
	private IConfig $config;
	private ?IDBConnection $db;

	public function __construct(
		Helper $helper,
		IUserSession $userSession,
		IAppManager $appManager,
		IConfig $config,
		?IDBConnection $db = null
	) {
		$this->helper = $helper;
		$this->userSession = $userSession;
		$this->appManager = $appManager;
		$this->config = $config;
		$this->db = $db;
	}

	public function getPriority() {
		return 105;
	}

	public function getPanel() {
		$tmpl = new Template('settings', 'panels/personal/quota');
		$storageInfo = $this->helper->getStorageInfo('/');

		$tmpl->assign('usage', \OC_Helper::humanFileSizeForDisplay($storageInfo['used']));
		$tmpl->assign('usage_relative', $storageInfo['relative']);
		$tmpl->assign('quota', $storageInfo['quota']);
		$tmpl->assign('total_human', \OC_Helper::humanFileSizeForDisplay($storageInfo['total']));
		// Der Segmentbalken darunter braucht denselben Bezugswert wie der
		// Kontingentbalken. Ohne ihn konnte die Vorlage nur auf die Summe der
		// Kategorien normieren - und dann war der Balken auch bei 0,002 %
		// Belegung randvoll.
		$tmpl->assign('total_bytes', (int)$storageInfo['total']);

		// Der Papierkorb. Er zaehlt nicht auf das Kontingent - der
		// Kontingentaufsatz rechnet nur 'files' (siehe OC_Util::setupFS,
		// 'root' => 'files'). Der Entwurf zeigt ihn trotzdem im Balken; damit
		// das keine falsche Aussage wird, steht er hinter dem belegten Teil
		// und die Legende darunter sagt ausdruecklich, dass er nicht zaehlt.
		$benutzer = $this->userSession->getUser();
		$papierkorb = $this->trashSize();
		$anteil = 0;
		if ($papierkorb > 0 && $storageInfo['total'] > 0) {
			$anteil = \round(($papierkorb / $storageInfo['total']) * 100, 1);
			// Was ueber den Balken hinausragt, wird nicht gezeichnet - eine
			// Flaeche jenseits der hundert Prozent waere keine Anzeige mehr.
			$rest = \max(0, 100 - (float)$storageInfo['relative']);
			$anteil = \min($anteil, $rest);
		}
		$tmpl->assign('trash_bytes', $papierkorb);
		$tmpl->assign('trash_human', \OC_Helper::humanFileSizeForDisplay($papierkorb));
		$tmpl->assign('trash_relative', $anteil);

		// "Speicher erweitern" fuehrt dorthin, wo die Instanz ihre Tarife
		// fuehrt. Ohne hinterlegte Adresse erscheint der Knopf nicht, statt
		// ins Leere zu fuehren.
		$tmpl->assign('upgrade_url', (string)$this->config->getSystemValue('storage_upgrade_url', ''));

		// Woraus der belegte Platz besteht (Screen 8d). Ohne Datenbankzugriff
		// bleibt die Aufteilung leer - die Karte zeigt dann nur den
		// Gesamtbalken, statt eine erfundene Verteilung.
		$kategorien = [];
		$ordner = [];
		$versionen = 0;
		if ($this->db !== null && $benutzer !== null) {
			try {
				$aufteilung = new StorageBreakdown($this->db);
				$daten = $aufteilung->nachKategorie($benutzer);
				$kategorien = $daten['kategorien'];
				$ordner = $aufteilung->groessteOrdner($benutzer);
				if ($this->appManager->isEnabledForUser('files_versions')) {
					$versionen = $aufteilung->ordnerGroesse($benutzer, 'files_versions');
				}
			} catch (\Throwable $e) {
				// Eine Aufteilung, die sich nicht ermitteln laesst, darf die
				// Speicherseite nicht mitreissen: der Balken steht auch ohne.
				$kategorien = [];
				$ordner = [];
			}
		}
		$tmpl->assign('kategorien', $kategorien);
		$tmpl->assign('groessteOrdner', $ordner);
		$tmpl->assign('versions_bytes', $versionen);
		$tmpl->assign('versions_human', $versionen > 0 ? \OC_Helper::humanFileSizeForDisplay($versionen) : '');
		$tmpl->assign('used_bytes', (int)$storageInfo['used']);
		return $tmpl;
	}

	/**
	 * Die Groesse des Papierkorbs, oder 0.
	 *
	 * Der Aufruf kostet keine eigene Abfrage ueber die Dateien: er liest den
	 * Ordnereintrag aus dem Dateicache.
	 */
	private function trashSize(): int {
		$benutzer = $this->userSession->getUser();
		if ($benutzer === null || !$this->appManager->isEnabledForUser('files_trashbin')) {
			return 0;
		}
		if (!\class_exists('\OCA\Files_Trashbin\Trashbin')) {
			return 0;
		}
		try {
			return (int)\OCA\Files_Trashbin\Trashbin::getTrashbinSize($benutzer->getUID());
		} catch (\Exception $e) {
			// Ein Papierkorb, der sich nicht messen laesst, darf die
			// Speicheranzeige nicht mitreissen.
			return 0;
		}
	}

	public function getSectionID() {
		// Eigener Abschnitt nach dem Entwurf: "Profil · Sicherheit ·
		// Benachrichtigungen · Sprache und Region · Speicher". Bis hierher
		// stand die Speicheranzeige am Kopf des Profils.
		return 'storage';
	}
}
