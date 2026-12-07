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

namespace OCA\Dashboard\Controller;

use OCA\Dashboard\NeuEintraege;
use OCA\Dashboard\Service\FeedService;
use OCP\App\IAppManager;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\IConfig;
use OCP\IRequest;
use OCP\IUserSession;

class PageController extends Controller {
	public function __construct(
		string $appName,
		IRequest $request,
		private readonly IUserSession $userSession,
		private readonly FeedService $feed,
		private readonly IAppManager $appManager,
		private readonly IConfig $config,
		private readonly NeuEintraege $neuEintraege,
	) {
		parent::__construct($appName, $request);
	}

	/**
	 * Die Start-Ansicht.
	 *
	 * @NoAdminRequired
	 * @NoCSRFRequired
	 */
	public function index(): TemplateResponse {
		// Andere Apps duerfen einen Block beisteuern. Das Ereignis laeuft nur
		// beim Bauen dieser Seite - die Skripte landen also nirgends sonst.
		// Muster wie 'OCA\Files::loadAdditionalScripts' im Dateibereich.
		\OC::$server->getEventDispatcher()->dispatch(
			new \Symfony\Component\EventDispatcher\GenericEvent(null),
			'OCA\Dashboard::loadAdditionalScripts'
		);
		$benutzer = $this->userSession->getUser();
		$kennung = $benutzer?->getUID() ?? '';
		$anzeigename = $benutzer?->getDisplayName() ?: $kennung;

		// Nach dem Anlegen eines Ordners lädt Start seine Karte nach und nennt
		// ihn (?neu=Name, apps/dashboard/js/dashboard.js): er steht dann vorn
		// und hervorgehoben, auch wenn ihn die acht Zeilen der Karte sonst
		// nicht erreichten.
		$neu = $this->request->getParam('neu');
		$liste = $this->feed->getRootListing($kennung, 8, \is_string($neu) && $neu !== '' ? $neu : null);

		// Die Einträge der Apps im Menü „Neu“ (apps/files/js/neu.js). Die
		// Symbole von ONLYOFFICE stehen in seinem eigenen Blatt.
		$neuEintraege = $this->neuEintraege->fuer($benutzer);
		foreach ($neuEintraege as $eintrag) {
			if (\str_starts_with($eintrag['iconClass'], 'icon-onlyoffice-')) {
				\OCP\Util::addStyle('onlyoffice', 'main');
				break;
			}
		}

		// Zwölf je Liste: Wie viele davon in der Reihe stehen, entscheidet die
		// Breite des Abschnitts (dashboard.css, „Kacheln nach Platz“).
		$zuletzt = $this->feed->getRecentLists($kennung, 12);

		return new TemplateResponse('dashboard', 'index', [
			// Fuer die Begruessung reicht der erste Namensteil.
			'firstName'   => \strtok(\trim($anzeigename), ' ') ?: $anzeigename,
			'recent'      => $zuletzt['used'],
			'recentChanged' => $zuletzt['changed'],
			// Auswahl über den Kacheln, je Konto gemerkt (ApiController::recentMode).
			'recentMode'  => $this->config->getUserValue($kennung, 'dashboard', 'recent-mode', 'used') === 'changed' ? 'changed' : 'used',
			'pinned'      => $this->feed->getPinned($kennung, 8),
			'sharedWithMe' => $this->feed->getSharedWithMe($kennung, 4),
			'entries'     => $liste['entries'],
			'entryCount'  => $liste['total'],
			// Anlegen und Hochladen nur, wo der eigene Ordner es zulässt -
			// Gäste haben einen schreibgeschützten Stammordner.
			'canCreate'   => $this->feed->canCreateInRoot($kennung),
			// Gäste arbeiten fast nur in Geteiltem: der Block steht bei ihnen oben.
			'isGuest'     => $this->config->getUserValue($kennung, 'owncloud', 'isGuest', '0') === '1',
			'storage'     => $this->speicherHinweis(),
			'hasTrash'    => $this->appManager->isEnabledForUser('files_trashbin'),
			// Die Aktivitaetsspalte laedt nach. Ob es die App gibt, entscheidet,
			// welche Quelle sie fragt.
			'hasActivity' => $this->appManager->isEnabledForUser('activity'),
			'announcement' => $this->neuesteAnkuendigung(),
			'neuEintraege' => $neuEintraege,
		]);
	}

	/**
	 * Die neueste Ankündigung für die Tipp-Karte (IA 1.7): höchstens eine,
	 * nicht älter als 14 Tage. Gelesen wird hier, nicht per Abruf nach dem
	 * Laden: die nachträglich eingeblendete Karte schob die ganze Ansicht nach
	 * unten (Layout-Verschiebung 0,12 bei 390 px). Betreff und Text kommen
	 * roh und werden in der Vorlage maskiert; Zeilenumbrüche werden Leerzeichen.
	 *
	 * @return array{subject: string, message: string, meta: string}|null
	 */
	private function neuesteAnkuendigung(): ?array {
		// Als Zeichenkette: die App ist ein Plugin und muss nicht da sein.
		$verwalter = 'OCA\AnnouncementCenter\Manager';
		if (!$this->appManager->isEnabledForUser('announcementcenter') || !\class_exists($verwalter)) {
			return null;
		}
		try {
			$liste = \OC::$server->query($verwalter)->getAnnouncements(1, 0, false);
		} catch (\Throwable) {
			return null;
		}
		$neueste = $liste[0] ?? null;
		if ($neueste === null || \time() - (int)$neueste['time'] > 14 * 86400) {
			return null;
		}
		$alsText = static fn ($text): string => \trim((string)\preg_replace('/\s+/u', ' ', (string)$text));
		$autor = \OC::$server->getUserManager()->get((string)$neueste['author']);
		return [
			'subject' => $alsText($neueste['subject']),
			'message' => $alsText($neueste['message']),
			'meta' => ($autor !== null ? $autor->getDisplayName() : (string)$neueste['author'])
				. ' · ' . \OC::$server->getDateTimeFormatter()->formatTimeSpan((int)$neueste['time']),
		];
	}

	/**
	 * Belegung des Kontingents, nur wenn es knapp wird (ab 90 %).
	 *
	 * Ohne festes Kontingent misst getStorageInfo gegen den freien Platz der
	 * Platte - das ist keine Grenze des Kontos und bleibt hier aus.
	 *
	 * @return array{used: string, total: string}|null
	 */
	private function speicherHinweis(): ?array {
		try {
			$info = \OC_Helper::getStorageInfo('/');
		} catch (\Throwable) {
			return null;
		}
		if (($info['quota'] ?? -1) <= 0 || ($info['relative'] ?? 0) < 90) {
			return null;
		}
		return [
			'used'  => \OC_Helper::humanFileSizeForDisplay($info['used']),
			'total' => \OC_Helper::humanFileSizeForDisplay($info['total']),
		];
	}
}
