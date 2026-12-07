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

namespace OCA\Dashboard;

use OCP\App\IAppManager;
use OCP\IUser;
use OCP\L10N\IFactory;

/**
 * Die Einträge der Apps im Menü „Neu“ - für Start.
 *
 * In den Dateien tragen die Apps ihre Einträge selbst ein (JavaScript,
 * OC.Plugins 'OCA.Files.NewFileMenu'). Diese Skripte setzen die Dateien-App
 * voraus und laufen auf Start nicht. Damit „Neu“ auf Start dieselben Einträge
 * zeigt - gleiche Reihenfolge, gleiche Texte -, stehen sie hier noch einmal:
 * Kennung, Text und Vorlagenname wie im Skript der App, übersetzt mit dem
 * Katalog der App. Gewählt wird auf Start, angelegt in „Alle Dateien“ von
 * der App selbst (apps/files/js/neu.js).
 *
 * Bedingungen wie beim Laden der Skripte in die Dateien:
 *  - files_texteditor: eingeschaltet (editor.js, NewFileMenuPlugin).
 *  - onlyoffice: eingeschaltet und eingerichtet - Dokumentenserver
 *    eingetragen, Einstellungen erfolgreich, Nutzer zugelassen
 *    (appinfo/application.php, Zuhörer 'OCA\Files::loadAdditionalScripts';
 *    Einträge aus js/main.js, OCA.Onlyoffice.NewFileMenu).
 * Ändert eine App ihre Einträge, muss diese Liste mit - der Vergleich steht
 * in tests/visual/pruefe-neu-gleich.js.
 */
class NeuEintraege {
	public function __construct(
		private readonly IAppManager $appManager,
		private readonly IFactory $l10nFactory,
	) {
	}

	/**
	 * @return list<array{id: string, displayName: string, templateName: string, iconClass: string, fileType: string}>
	 */
	public function fuer(?IUser $benutzer): array {
		if ($benutzer === null) {
			return [];
		}
		$liste = [];
		if ($this->appManager->isEnabledForUser('files_texteditor', $benutzer)) {
			$l = $this->l10nFactory->get('files_texteditor');
			$liste[] = [
				'id' => 'file',
				'displayName' => $l->t('Text file'),
				'templateName' => $l->t('New text file.txt'),
				'iconClass' => 'icon-filetype-text',
				'fileType' => 'file',
			];
		}
		if ($this->appManager->isEnabledForUser('onlyoffice', $benutzer) && $this->onlyofficeEingerichtet()) {
			$l = $this->l10nFactory->get('onlyoffice');
			$eintraege = [
				['onlyofficeDocx', 'Document', 'icon-onlyoffice-new-docx', 'docx'],
				['onlyofficeXlsx', 'Spreadsheet', 'icon-onlyoffice-new-xlsx', 'xlsx'],
				['onlyofficePpts', 'Presentation', 'icon-onlyoffice-new-pptx', 'pptx'],
				['onlyofficePdf', 'PDF form', 'icon-onlyoffice-new-pdf', 'pdf'],
				['onlyofficePdfExist', 'PDF form from existing text file', 'icon-onlyoffice-new-pdf', 'pdf'],
			];
			foreach ($eintraege as [$id, $text, $symbol, $typ]) {
				$liste[] = [
					'id' => $id,
					'displayName' => $l->t($text),
					'templateName' => $l->t($text),
					'iconClass' => $symbol,
					'fileType' => $typ,
				];
			}
		}
		return $liste;
	}

	/**
	 * Lädt ONLYOFFICE seine Skripte in die Dateien? Dieselbe Prüfung wie dort,
	 * über die Einstellungsklasse der App; fehlt sie oder scheitert sie, gibt
	 * es die Einträge nicht - wie in den Dateien.
	 */
	public function onlyofficeEingerichtet(): bool {
		$klasse = '\OCA\Onlyoffice\AppConfig';
		if (!\class_exists($klasse)) {
			return false;
		}
		try {
			// Die Klasse gehört der App ONLYOFFICE, nicht dem Kern; ob es sie
			// gibt, prüft class_exists darüber.
			/** @phan-suppress-next-line PhanUndeclaredClass */
			$konfig = new $klasse('onlyoffice');
			return !empty($konfig->getDocumentServerUrl())
				&& $konfig->settingsAreSuccessful()
				&& $konfig->isUserAllowedToUse();
		} catch (\Throwable) {
			return false;
		}
	}
}
