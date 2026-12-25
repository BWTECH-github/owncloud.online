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
 *
 */

namespace OCA\DAV\Files\PublicFiles;

use OC\Files\View;
use OCA\DAV\Connector\Sabre\Exception\InvalidPath;
use OCP\Files\Folder;
use OCP\Files\InvalidPathException;

/**
 * Namensprüfung für alles, was über einen öffentlichen Link neu entsteht.
 *
 * Folder::newFile() und Folder::newFolder() prüfen den Namen nicht. Der
 * WebDAV-Zugang angemeldeter Nutzer tut es vorher selbst (Sabre\Directory),
 * dieser hier tat es nicht. Damit ließ sich über einen Link mit Upload-Recht
 * eine Datei namens "x.part" ablegen: Für solche Namen führt der Datei-Cache
 * keinen Eintrag (Scanner::isPartialFile()), die Datei erschien in keiner Liste
 * und zählte nicht zum Kontingent des Besitzers.
 */
trait NameCheckTrait {
	/**
	 * @param Folder $parent Ordner, in dem etwas entstehen soll
	 * @param string $name Name der neuen Datei oder des neuen Ordners
	 * @throws InvalidPath wenn der Name leer, reserviert oder für den Speicher ungültig ist
	 */
	private function verifyNewName(Folder $parent, $name): void {
		try {
			(new View())->verifyPath($parent->getPath(), (string)$name);
		} catch (InvalidPathException $ex) {
			throw new InvalidPath($ex->getMessage());
		}
	}
}
