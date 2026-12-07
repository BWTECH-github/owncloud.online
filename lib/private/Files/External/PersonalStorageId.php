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
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License, version 3,
 * along with this program.  If not, see <http://www.gnu.org/licenses/>
 *
 */

namespace OC\Files\External;

use OC\Files\Storage\Common;
use OCP\Files\External\IStorageConfig;

/**
 * Eigene Speicher-ID für die eigene Einhängung eines Benutzers.
 *
 * Dateicache, Datei-IDs und Erreichbarkeit hängen an der Speicher-ID, und der
 * Kern liefert Namen, Größen und Zeiten aus dem Dateicache, ohne den fremden
 * Dienst zu fragen („nie auf Änderungen prüfen“, Suche). Die Speicherklassen
 * bilden ihre ID aus dem Konto am fremden Dienst (smb::konto@host//freigabe/).
 * In einer eigenen Einhängung wählt der Benutzer dieses Konto frei: Mit einem
 * fremden Kontonamen und falschem Kennwort bekam er die ID - und damit den
 * Dateicache - einer Einhängung der Verwaltung oder eines anderen Benutzers.
 * Löschte er seine Einhängung, löschte der Kern den Dateicache der anderen mit.
 *
 * Deshalb gehört bei eigenen Einhängungen die Kennung des Besitzers zur ID.
 * Unverändert bleiben:
 *  - Einhängungen der Verwaltung: Die Anmeldedaten hinterlegt die Verwaltung,
 *    alle Benutzer teilen sich den Dateicache.
 *  - Anmeldedaten aus der Anmeldung: Das Konto ist der Anmeldename, niemand
 *    kann ein fremdes eintragen.
 *  - Speicherklassen, die personalStorageId() nicht verwenden (Apps wie wnd
 *    oder files_external_s3 regeln ihre ID selbst).
 *
 * Wer einen Speicher zu einer Einhängung baut, ruft apply() gleich nach dem
 * Konstruktor auf, bevor irgendetwas die ID liest.
 */
class PersonalStorageId {
	/** Anmeldeart, bei der das Konto aus der Anmeldung des Benutzers folgt */
	private const LOGON_AUTH = 'password::sessioncredentials';

	/**
	 * Speicher-ID der eigenen Einhängung von $owner zur ID $sharedId der
	 * Speicherklasse. Die Kennung ist maskiert: Zusammen mit einem frei
	 * wählbaren Kontonamen kann sie nie wie die eines anderen aussehen.
	 */
	public static function idFor(string $owner, string $sharedId): string {
		return 'personal::' . \rawurlencode($owner) . '::' . $sharedId;
	}

	/**
	 * $owner, wenn seine eigene Einhängung $config eine eigene Speicher-ID
	 * bekommt; leer, wenn sie die gemeinsame behält.
	 */
	public static function ownerFor(IStorageConfig $config, string $owner): string {
		$auth = $config->getAuthMechanism();

		return $auth !== null && $auth->getIdentifier() === self::LOGON_AUTH ? '' : $owner;
	}

	/**
	 * Besitzer einer gespeicherten eigenen Einhängung, deren Speicher eine
	 * eigene ID bekommt; leer bei Einhängungen der Verwaltung. Für Stellen
	 * ohne Benutzer (Löschen, occ): Eine eigene Einhängung gilt für genau
	 * einen Benutzer.
	 */
	public static function ownerOf(IStorageConfig $config): string {
		if ((int)$config->getType() !== IStorageConfig::MOUNT_TYPE_PERSONAl) {
			return '';
		}
		$owners = \array_values((array)$config->getApplicableUsers());

		return \count($owners) === 1 ? self::ownerFor($config, (string)$owners[0]) : '';
	}

	/**
	 * Nennt dem frisch gebauten Speicher den Besitzer der eigenen Einhängung.
	 *
	 * @param mixed $storage
	 */
	public static function apply($storage, string $owner): void {
		if ($owner !== '' && $storage instanceof Common) {
			$storage->setPersonalOwner($owner);
		}
	}
}
