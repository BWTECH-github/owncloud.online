<?php
/**
 * @author BW-Tech GmbH
 *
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
 *
 */
namespace OCA\Files_External\Panels;

use OCP\Files\External\DefinitionParameter;
use OCP\Files\External\IStorageConfig;
use OCP\IL10N;

/**
 * Platzhalterzeilen für die Tabelle der externen Speicher.
 *
 * Die Speicher kommen per AJAX (js/settings.js, loadStorages). Bis dahin
 * stand nur die Zeile zum Hinzufügen da, und alles darunter - etwa die Karte
 * der Netzlaufwerke - sprang beim Eintreffen der Zeilen nach unten
 * (Layout-Verschiebung 0,10 bis 0,12). Die Vorlage legt deshalb für jeden
 * Speicher eine Zeile mit denselben Zellen und Feldern an, wie sie
 * settings.js später baut: Raster und Beschriftungen aus css/settings.css
 * geben ihr in jeder Breite dieselbe Höhe. settings.js tauscht sie im selben
 * Schritt gegen die echten Zeilen.
 *
 * Abweichen kann die Höhe nur, wo eine Speicherart zur Laufzeit eigene
 * Knöpfe einhängt (Google Drive, OAuth, Schlüsselpaar) oder „Verfügbar für“
 * so viele Einträge trägt, dass das Feld umbricht.
 */
class StoragePlaceholders {
	/** Quelle der Zeilen; settings.js entfernt sie je Anfrage. */
	public const SOURCE_CHANGEABLE = 'changeable';
	public const SOURCE_USERGLOBAL = 'userglobal';

	/**
	 * Ab dieser Länge nimmt ein Feldpaar die ganze Zeile (wie
	 * writeParameterInput in js/settings.js).
	 */
	private const WIDE_LABEL_LENGTH = 36;

	/**
	 * @param IStorageConfig[] $storages
	 * @param string $source self::SOURCE_*
	 * @param bool $isPersonal persönliche Seite (Felder des Benutzers sichtbar)
	 * @param IL10N $coreL10n für „(optional)“ wie in settings.js
	 * @return array[] je Zeile source, backend, authText, fields
	 */
	public static function rows(array $storages, $source, $isPersonal, IL10N $coreL10n) {
		$userGlobal = ($source === self::SOURCE_USERGLOBAL);
		$rows = [];
		foreach ($storages as $storage) {
			$backend = $storage->getBackend();
			$authMechanism = $storage->getAuthMechanism();
			$fields = [];
			foreach ([$backend, $authMechanism] as $definition) {
				if ($definition === null) {
					continue;
				}
				foreach ($definition->getParameters() as $parameter) {
					$field = self::field($parameter, $isPersonal, $userGlobal, $coreL10n);
					if ($field !== null) {
						$fields[] = $field;
					}
				}
			}
			$rows[] = [
				'source' => $source,
				'backend' => $backend !== null ? (string)$backend->getText() : '',
				// Vom Admin vorgegebene Speicher zeigen die Anmeldeart als Text,
				// sonst steht dort eine Auswahl.
				'authText' => ($userGlobal && $authMechanism !== null) ? (string)$authMechanism->getText() : null,
				'fields' => $fields,
			];
		}
		return $rows;
	}

	/**
	 * Ein Feld so, wie es writeParameterInput in js/settings.js anlegt.
	 *
	 * @return array|null type (text, checkbox), label, wide; null: kein Feld
	 */
	private static function field(DefinitionParameter $parameter, $isPersonal, $userGlobal, IL10N $coreL10n) {
		$userProvided = $parameter->isFlagSet(DefinitionParameter::FLAG_USER_PROVIDED);
		// Felder des Benutzers gibt es nur auf der persönlichen Seite; bei vom
		// Admin vorgegebenen Speichern bleiben dort nur sie stehen.
		if (($userProvided && !$isPersonal) || ($userGlobal && !$userProvided)) {
			return null;
		}
		$label = (string)$parameter->getText();
		switch ($parameter->getType()) {
			case DefinitionParameter::VALUE_HIDDEN:
				return null;
			case DefinitionParameter::VALUE_BOOLEAN:
				return ['type' => 'checkbox', 'label' => $label, 'wide' => false];
			default:
				if ($parameter->isFlagSet(DefinitionParameter::FLAG_OPTIONAL)) {
					$label .= ' ' . $coreL10n->t('(optional)');
				}
				return [
					'type' => 'text',
					'label' => $label,
					'wide' => \mb_strlen($label) > self::WIDE_LABEL_LENGTH,
				];
		}
	}
}
