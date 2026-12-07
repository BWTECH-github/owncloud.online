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

use OCA\Dashboard\Service\FeedService;
use OCA\Dashboard\Service\UsageService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\JSONResponse;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\IConfig;
use OCP\IL10N;
use OCP\IRequest;
use OCP\IUserSession;

class ApiController extends Controller {
	public function __construct(
		string $appName,
		IRequest $request,
		private readonly IUserSession $userSession,
		private readonly FeedService $feed,
		private readonly IL10N $l10n,
		private readonly UsageService $usage,
		private readonly IRootFolder $rootFolder,
		private readonly IConfig $config,
	) {
		parent::__construct($appName, $request);
	}

	/**
	 * Ersatz-Aktivitaetsstrom.
	 *
	 * Wird nur gefragt, wenn die Activity-App fehlt. Der Text wird hier
	 * zusammengesetzt, damit er durch die Uebersetzungsschicht laeuft.
	 *
	 * @NoAdminRequired
	 */
	public function activity(): JSONResponse {
		$kennung = $this->userSession->getUser()?->getUID() ?? '';
		$strom = [];

		foreach ($this->feed->getSubstituteActivity($kennung, 8) as $eintrag) {
			// Wortlaut wie in den Katalogen von files und files_sharing -- so
			// steht derselbe Satz in jeder Sprache schon uebersetzt bereit und
			// heisst im ganzen Produkt gleich.
			$text = match ($eintrag['kind']) {
				'shared' => ($eintrag['with'] ?? '') !== ''
					? $this->l10n->t('You shared %1$s with %2$s', [$eintrag['name'], $eintrag['with']])
					: $this->l10n->t('You shared %1$s via link', [$eintrag['name']]),
				default  => $this->l10n->t('You changed %1$s', [$eintrag['name']]),
			};
			$strom[] = [
				'text'  => $text,
				'who'   => $eintrag['who'],
				'stamp' => $eintrag['stamp'],
				'id'    => $eintrag['id'],
				'dir'   => $eintrag['dir'],
			];
		}

		return new JSONResponse(['entries' => $strom]);
	}
	/**
	 * Die Dateiansicht meldet, dass eine Datei geöffnet wurde.
	 *
	 * Der Lese-Haken (UsageHook) zählt Downloads und Editoren, aber keine
	 * Vorschauen - sonst wäre jede Miniatur der Startseite eine Benutzung.
	 * Betrachter für Bilder laden ihr Bild aber gerade über die Vorschau:
	 * Wer ein PNG geöffnet hatte, fand es danach nicht unter „Zuletzt
	 * verwendet“ (Nutzerbefund 02.12.2026). Deshalb meldet die Dateiansicht
	 * das Öffnen selbst. Gezählt wird nur, was der Benutzerordner kennt - das
	 * ist zugleich die Rechteprüfung; Ordner zählen nicht.
	 *
	 * @NoAdminRequired
	 */
	public function used(int $fileId): JSONResponse {
		$kennung = $this->userSession->getUser()?->getUID() ?? '';
		if ($kennung === '' || $fileId <= 0) {
			return new JSONResponse([], Http::STATUS_BAD_REQUEST);
		}
		try {
			$treffer = $this->rootFolder->getUserFolder($kennung)->getById($fileId, true);
		} catch (\Throwable) {
			$treffer = [];
		}
		if ($treffer === [] || $treffer[0] instanceof Folder) {
			return new JSONResponse([], Http::STATUS_NOT_FOUND);
		}
		$this->usage->merken($kennung, $fileId, null, true);
		return new JSONResponse(['ok' => true]);
	}

	/**
	 * Merkt die Auswahl über den Kacheln: zuletzt verwendet oder zuletzt
	 * geändert. Je Konto, damit sie auf jedem Gerät gilt.
	 *
	 * @NoAdminRequired
	 */
	public function recentMode(string $mode): JSONResponse {
		$kennung = $this->userSession->getUser()?->getUID() ?? '';
		if ($kennung === '' || !\in_array($mode, ['used', 'changed'], true)) {
			return new JSONResponse([], Http::STATUS_BAD_REQUEST);
		}
		$this->config->setUserValue($kennung, 'dashboard', 'recent-mode', $mode);
		return new JSONResponse(['mode' => $mode]);
	}
}
