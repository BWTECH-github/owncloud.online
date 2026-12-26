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

/**
 * Rechte eines öffentlichen Links über den Speichern des Besitzers.
 *
 * Die Maske liegt über jedem Speicher, also auch über dem Ordner cache/ des
 * Besitzers, in dem der Server die Chunks des alten Chunk-Verfahrens
 * zwischenlagert. Fehlt dem Link das Löschrecht (Datei-Ablage, "Hochladen und
 * Ansehen"), konnte der Server sie dort nicht mehr entfernen: Nach dem
 * Zusammensetzen blieb jeder Upload ein zweites Mal liegen, bis der Besitzer
 * sich das nächste Mal anmeldete.
 *
 * Der Ordner ist über den Link nicht erreichbar, der bleibt auf den geteilten
 * Ordner unter files/ beschränkt. Ausgenommen ist deshalb nur das Entfernen, und
 * nur dort; für die Dateien des Besitzers gilt die Maske unverändert.
 */
class PublicLinkPermissionsMask extends PermissionsMask {
	/**
	 * @var string|null Pfad des Zwischenspeichers in diesem Speicher mit "/" am
	 * Ende, '' wenn der Speicher selbst der Zwischenspeicher ist, null wenn er
	 * woanders liegt
	 */
	private $cachePath;

	/**
	 * @param array $arguments ['storage' => $storage, 'mask' => $mask, 'mountPoint' => $mountPoint, 'cacheDir' => $cacheDir]
	 *
	 * $mountPoint: wo der Speicher eingehängt ist, z. B. "/alice/"
	 * $cacheDir: Zwischenspeicher des Besitzers, z. B. "/alice/cache/". Er liegt
	 * im Home des Besitzers oder, mit cache_path, auf einem eigenen Speicher.
	 */
	public function __construct($arguments) {
		parent::__construct($arguments);
		$mountPoint = $arguments['mountPoint'] ?? null;
		$cacheDir = $arguments['cacheDir'] ?? null;
		if (\is_string($mountPoint) && \is_string($cacheDir)) {
			// beide mit "/" am Ende, damit "/alice/cache/" nicht auch zu "/ali/" oder "cachefiles/" passt
			$mountPoint = \rtrim($mountPoint, '/') . '/';
			$cacheDir = \rtrim($cacheDir, '/') . '/';
			if (\strncmp($cacheDir, $mountPoint, \strlen($mountPoint)) === 0) {
				$this->cachePath = \substr($cacheDir, \strlen($mountPoint));
			}
		}
	}

	/**
	 * @param string $path
	 * @return bool ob $path eine Datei im Zwischenspeicher meint, nicht den Ordner selbst
	 */
	private function isInCache($path) {
		if ($this->cachePath === null) {
			return false;
		}
		$length = \strlen($this->cachePath);
		return \strlen($path) > $length
			&& \strncmp($path, $this->cachePath, $length) === 0
			&& \strpos('/' . $path . '/', '/../') === false;
	}

	public function isDeletable($path) {
		if ($this->isInCache($path)) {
			return $this->getWrapperStorage()->isDeletable($path);
		}
		return parent::isDeletable($path);
	}

	public function unlink($path) {
		if ($this->isInCache($path)) {
			return $this->getWrapperStorage()->unlink($path);
		}
		return parent::unlink($path);
	}
}
