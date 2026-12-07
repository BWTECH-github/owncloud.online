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

namespace OCA\Dashboard\Hooks;

use OCA\Dashboard\Service\UsageService;
use OCP\Files\NotFoundException;

/**
 * Haelt fest, welche Datei ein Benutzer gerade gelesen hat.
 *
 * Angeschlossen in appinfo/app.php an das Lesesignal des Dateisystems. Der
 * Haken muss billig und still sein: er laeuft bei jedem Lesezugriff, und ein
 * Fehler hier darf einen Download niemals verhindern.
 */
class UsageHook {
	/**
	 * Schon ein Zugriff in dieser Anfrage gemerkt?
	 *
	 * Ein Sammel-Download packt Hunderte Dateien in einen einzigen Aufruf und
	 * loest fuer jede das Lesesignal aus. Ohne diese Sperre schrieb eine
	 * einzige ZIP-Anfrage Hunderte Male dieselbe Zeile in oc_preferences und
	 * verdraengte dabei genau die Dateien, mit denen der Benutzer wirklich
	 * gearbeitet hat. Ein Zugriff je Anfrage genuegt fuer "Zuletzt verwendet".
	 */
	private static bool $schonGemerkt = false;

	/**
	 * @param array{path?: string} $parameter Signalparameter des Dateisystems
	 */
	public static function gelesen(array $parameter): void {
		if (self::$schonGemerkt) {
			return;
		}
		$pfad = (string)($parameter['path'] ?? '');
		if ($pfad === '' || $pfad === '/') {
			return;
		}

		try {
			$server = \OC::$server;
			$benutzer = $server->getUserSession()->getUser();
			if ($benutzer === null) {
				return;
			}
			$anfrage = $server->getRequest();
			if (!self::istAusdruecklich($anfrage)) {
				return;
			}

			// Der Signalpfad ist relativ zur Wurzel des Dateisystems, und die
			// muss nicht die des angemeldeten Benutzers sein: beim Abruf ueber
			// einen oeffentlichen Link setzt ShareController sie auf den
			// Freigabe-Eigentuemer, waehrend die Sitzung weiterhin dem Besucher
			// gehoert. Denselben Pfad im eigenen Ordner nachzuschlagen wuerde
			// dann eine fremde, nie angefasste Datei merken - oder still ins
			// Leere laufen. Nur die eigene Wurzel zaehlt.
			if (\OC\Files\Filesystem::getRoot() !== '/' . $benutzer->getUID() . '/files') {
				return;
			}

			$ordner = $server->getRootFolder()->getUserFolder($benutzer->getUID());
			$knoten = $ordner->get($pfad);
			if ($knoten->getType() !== \OCP\Files\FileInfo::TYPE_FILE) {
				return;
			}

			/** @var UsageService $dienst */
			$dienst = $server->query(UsageService::class);
			self::$schonGemerkt = true;
			$dienst->merken($benutzer->getUID(), $knoten->getId());
		} catch (NotFoundException) {
			// Die Datei ist zwischen Lesen und Nachschlagen verschwunden -
			// dann gibt es auch nichts zu merken.
			return;
		} catch (\Throwable $e) {
			// Ein Eintrag in dieser Liste ist Beiwerk. Er darf den Lesezugriff,
			// an dem er haengt, unter keinen Umstaenden scheitern lassen.
			\OC::$server->getLogger()->logException($e, [
				'app' => 'dashboard',
				'level' => \OCP\Util::DEBUG,
				'message' => 'Zugriff konnte nicht gemerkt werden',
			]);
		}
	}

	/**
	 * Wege, auf denen eine Person eine einzelne Datei ausdrücklich öffnet
	 * oder herunterlädt (IA 1.14): WebDAV (Herunterladen, Medien- und
	 * PDF-Betrachter), der Texteditor und der Download der Galerie.
	 */
	private const AUSDRUECKLICH = [
		'/remote.php/webdav/',
		'/remote.php/dav/files/',
		'/apps/files_texteditor/ajax/loadfile',
		'/apps/gallery/files/download/',
		'/apps/gallery/api/files/download/',
	];

	/**
	 * Nur ausdrückliches Öffnen und Herunterladen zählt.
	 *
	 * Vorher zählte jeder Lesezugriff außer Vorschau und ZIP. Die
	 * Galerie-Übersicht liest für ein GIF die ganze Datei als Miniatur
	 * (/apps/gallery/thumbnails) und schob es damit nach vorn (K1-38);
	 * ebenso lesen Sammel-Downloads, Virenprüfung und Versionen ohne
	 * Absicht. Deshalb jetzt eine Liste der gewollten Wege statt einer
	 * Liste der Ausnahmen. Bearbeiten und Hochladen bringen die Datei über
	 * ihre Änderungszeit in die Liste (FeedService::getRecent).
	 */
	private static function istAusdruecklich(\OCP\IRequest $anfrage): bool {
		if ($anfrage->getMethod() !== 'GET' || (string)$anfrage->getParam('preview', '') !== '') {
			return false;
		}
		// getRequestUri statt getPathInfo: für remote.php steht der
		// Skriptname nur in der Adresse.
		$adresse = (string)\strtok((string)$anfrage->getRequestUri(), '?');
		foreach (self::AUSDRUECKLICH as $weg) {
			if (\str_contains($adresse, $weg)) {
				return true;
			}
		}
		return false;
	}
}
