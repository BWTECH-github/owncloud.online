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

namespace OC\Files\Storage\Wrapper;

use OCP\Constants;

/**
 * Rechte eines öffentlichen Links über den Speichern des Besitzers.
 *
 * Die Maske liegt über jedem Speicher, also auch über den Ordnern neben files/,
 * die der Server selbst verwaltet. Über den Link sind sie nicht erreichbar, der
 * bleibt auf den geteilten Ordner unter files/ beschränkt. Was der Server dort
 * erledigen muss, damit der Schreibzugriff des Links gelingt, darf nicht an den
 * Rechten des Links scheitern:
 *
 * - cache/: Die Chunks des alten Chunk-Verfahrens entfernen. Ohne Löschrecht
 *   (Datei-Ablage, "Hochladen und Ansehen") blieb sonst nach dem Zusammensetzen
 *   jeder Upload ein zweites Mal liegen, bis der Besitzer sich anmeldete.
 * - files_versions/: Den Ordner für die frühere Fassung anlegen. Ein Link auf
 *   eine einzelne Datei darf sie ändern, aber nichts anlegen. Gab es den Ordner
 *   noch nicht, war der bisherige Inhalt nach dem Überschreiben verloren.
 * - files_encryption/: Schlüssel ablegen und entfernen. Bekam eine bisher
 *   unverschlüsselte Datei über einen solchen Link neuen Inhalt, ging ihr
 *   Schlüssel verloren, und niemand konnte sie je wieder öffnen.
 *
 * Für alles unter files/ gilt die Maske unverändert.
 */
class PublicLinkPermissionsMask extends PermissionsMask {
	/** @var string|null wo der Speicher eingehängt ist, mit "/" am Ende, z. B. "/alice/" */
	private $mountPoint;

	/** @var string|null Zwischenspeicher des Besitzers mit "/" am Ende, z. B. "/alice/cache/" */
	private $cacheDir;

	/**
	 * @param array $arguments ['storage' => $storage, 'mask' => $mask, 'mountPoint' => $mountPoint, 'cacheDir' => $cacheDir]
	 *
	 * $mountPoint: wo der Speicher eingehängt ist, z. B. "/alice/"
	 * $cacheDir: Zwischenspeicher des Besitzers, z. B. "/alice/cache/". Er liegt
	 * im Home des Besitzers oder, mit cache_path, auf einem eigenen Speicher.
	 */
	public function __construct($arguments) {
		parent::__construct($arguments);
		if (\is_string($arguments['mountPoint'] ?? null)) {
			$this->mountPoint = \rtrim($arguments['mountPoint'], '/') . '/';
		}
		if (\is_string($arguments['cacheDir'] ?? null)) {
			$this->cacheDir = \rtrim($arguments['cacheDir'], '/') . '/';
		}
	}

	protected function maskAllows($path, $permissions) {
		return parent::maskAllows($path, $permissions)
			|| ($permissions & ~$this->getServerPermissions($path)) === 0;
	}

	/**
	 * @param string $path
	 * @return int was der Server an dieser Stelle auch ohne die Rechte des Links darf
	 */
	private function getServerPermissions($path): int {
		if ($this->mountPoint === null || \strpos('/' . $path . '/', '/../') !== false) {
			return 0;
		}
		$fullPath = $this->mountPoint . \ltrim((string)$path, '/');
		$parts = \explode('/', \trim($fullPath, '/'));
		$folder = $parts[1] ?? '';
		if ($folder === 'files') {
			// die Dateien eines Kontos, auch wenn ein Ordner darin zufällig so heißt wie einer der unteren
			return 0;
		}
		// auch "/files_encryption/" für systemweite Speicher und ein eigener Ort für die Schlüssel davor
		if (\in_array('files_encryption', $parts, true)) {
			return Constants::PERMISSION_ALL;
		}
		if ($folder === 'files_versions') {
			return Constants::PERMISSION_CREATE;
		}
		if ($this->cacheDir !== null
			&& \strlen($fullPath) > \strlen($this->cacheDir)
			&& \strncmp($fullPath, $this->cacheDir, \strlen($this->cacheDir)) === 0
		) {
			// nur was darin liegt, nicht der Ordner selbst
			return Constants::PERMISSION_DELETE;
		}
		return 0;
	}
}
