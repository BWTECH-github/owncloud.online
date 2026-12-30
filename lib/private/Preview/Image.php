<?php
/**
 * @author Georg Ehrke <georg@owncloud.com>
 * @author Joas Schilling <coding@schilljs.com>
 * @author josh4trunks <joshruehlig@gmail.com>
 * @author Olivier Paroz <github@oparoz.com>
 * @author Robin Appelman <icewind@owncloud.com>
 * @author Thomas Müller <thomas.mueller@tmit.eu>
 * @author Thomas Tanghus <thomas@tanghus.net>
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
 * Modified by BW-Tech GmbH on 2026-07-24.
 * Changes:
 *   - CI-verified reproducible bundle + version sync
 *   - keep pixel-flood protection in the imagick fallback
 *   - stop double-decoding oversized images
 *   - use Imagick::autoOrientate for EXIF orientation
 *   - keep large JPEG photos as JPEG in the imagick fallback (faster, smaller previews)
 *   - pin the ImageMagick coder in the imagick fallback to the detected raster type
 *   - shrink large PNG, GIF, BMP and WEBP images without enlarging them first
 */
namespace OC\Preview;

use OC\Image\ImagickFactory;
use OC\Preview;
use OCP\Files\File;
use OCP\Files\FileInfo;
use OCP\Preview\IProvider2;

abstract class Image implements IProvider2 {
	/**
	 * Bildtypen, die der imagick-Weg lesen darf: IMAGETYPE_* => [Decoder, MIME-Typ].
	 * Bewusst nur Rasterformate mit eindeutiger Kennung am Dateianfang. XBM fehlt
	 * mit Absicht: getimagesizefromstring() hält jede Textdatei mit zwei
	 * #define-Zeilen für ein XBM-Bild beliebiger Größe.
	 */
	private const IMAGICK_FORMATS = [
		\IMAGETYPE_JPEG => ['JPEG', 'image/jpeg'],
		\IMAGETYPE_PNG => ['PNG', 'image/png'],
		\IMAGETYPE_GIF => ['GIF', 'image/gif'],
		\IMAGETYPE_BMP => ['BMP', 'image/bmp'],
		\IMAGETYPE_WEBP => ['WEBP', 'image/webp'],
	];

	/**
	 * {@inheritDoc}
	 */
	public function getThumbnail(File $file, $maxX, $maxY, $scalingUp) {
		if (Preview::isImageFileSizeTooBig($file)) {
			return false;
		}
		// Datei genau einmal lesen; frueher las der Imagick-Fallback sie ein
		// zweites Mal komplett ein.
		$handle = $file->fopen('r');
		if (!\is_resource($handle)) {
			return false;
		}
		try {
			$content = \stream_get_contents($handle);
		} finally {
			\fclose($handle);
		}
		if ($content === false || $content === '') {
			return false;
		}

		// Dimensionen vorab per Header-Parse pruefen: ein Bild ueber dem
		// GD-Dimensionslimit (grosses Kamera-/Handyfoto, z. B. 48 MP) geht direkt
		// in den speicherschonenden imagick-Pfad (jpeg:size-Hint laesst libjpeg
		// beim Dekodieren herunterskalieren), ohne dass GD es erst vollstaendig
		// dekodiert und das Ergebnis wieder verwirft.
		// Kein Bild (z. B. eine Textdatei mit Endung .jpg): getimagesizefromstring
		// meldet das als PHP-Warnung, die als Fehler (Stufe 3) im Protokoll landete -
		// bei jedem Anzeigen der Datei erneut. Ohne lesbaren Kopf kann auch GD bzw.
		// imagick keine Vorschau bauen (alle Unterklassen - BMP, GIF, JPEG, PNG,
		// WEBP, XBitmap - sind Formate, die getimagesize kennt): still ablehnen,
		// die Oberfläche zeigt dann das Dateityp-Symbol.
		$rawSize = @\getimagesizefromstring($content);
		if ($rawSize === false) {
			return false;
		}
		if (\is_array($rawSize) && !$this->validateRawDimensions((int)$rawSize[0], (int)$rawSize[1])) {
			// Pixel-Flood-Schutz (Dekompressionsbombe): der imagick-Fallback ist
			// fuer echte Kamerafotos gedacht. Alles jenseits der 4-fachen
			// konfigurierten Flaeche (~145 MP bei Default 6016x6016; Smartphone-
			// Fotos liegen bei 48-108 MP, Bomben im Gigapixel-Bereich; wer
			// groessere Mittelformat-Dateien braucht, hebt preview_max_dimensions
			// an) wird ohne Decoder-Versuch abgelehnt — dasselbe Ergebnis, das
			// frueher der fehlschlagende GD-Voll-Decode lieferte.
			if (!$this->withinImagickBounds((int)$rawSize[0], (int)$rawSize[1])) {
				return false;
			}
			if (\extension_loaded('imagick')) {
				return $this->getThumbnailViaImagick($content, (int)$rawSize[2], (int)$maxX, (int)$maxY);
			}
			return false;
		}

		$image = new \OC_Image();
		// php://temp statt Datei-Handle: identischer Lade- und EXIF-Pfad wie
		// zuvor (loadFromFileHandle), nur ohne erneutes Einlesen der Datei.
		$tmp = \fopen('php://temp', 'r+b');
		if (!\is_resource($tmp)) {
			return false;
		}
		try {
			\fwrite($tmp, $content);
			\rewind($tmp);
			$image->load($tmp);
		} finally {
			\fclose($tmp);
		}
		$image->fixOrientation();
		if (!$this->validateImageDimensions($image)) {
			// Header-Parse konnte die Groesse nicht bestimmen, GD hat das Bild
			// trotzdem dekodiert und es liegt ueber dem Limit -> wie bisher als
			// letzte Chance imagick versuchen.
			if (\extension_loaded('imagick')) {
				return $this->getThumbnailViaImagick($content, (int)$rawSize[2], (int)$maxX, (int)$maxY);
			}
			return false;
		}

		if ($image->valid()) {
			$image->scaleDownToFit($maxX, $maxY);

			return $image;
		}
		return false;
	}

	/**
	 * Erzeugt die Vorschau eines grossen Bildes speicherschonend via imagick.
	 * Fuer JPEG skaliert libjpeg dank jpeg:size bereits beim Dekodieren herunter,
	 * sodass auch 48-MP-Fotos eine Vorschau bekommen. Hier laeuft nur der Fall
	 * "Bild ueber dem GD-Dimensionslimit" durch; scheitert imagick, gibt es wie
	 * bisher keine Vorschau (false).
	 *
	 * @param int $imageType IMAGETYPE_*-Wert aus getimagesizefromstring()
	 * @return \OC_Image|false
	 */
	private function getThumbnailViaImagick(string $content, int $imageType, int $maxX, int $maxY) {
		if ($maxX < 1 || $maxY < 1) {
			return false;
		}
		// Einziger Zugang zu ImageMagick in dieser Klasse: ohne erlaubten Decoder
		// wird die Erweiterung gar nicht erst angefasst.
		$format = $this->getImagickFormat($imageType);
		if ($format === null) {
			return false;
		}

		$imagick = null;
		try {
			$imagick = ImagickFactory::create();
			// Decoder festlegen, wie in Bitmap::getResizedPreview(): ohne setFormat()
			// wählt ImageMagick ihn selbst aus dem Dateiinhalt, also auch SVG, MVG,
			// PostScript oder PDF - gesteuert von dem, der die Datei hochgeladen hat.
			$imagick->setFormat($format);
			// DCT-Downscale-Hint: libjpeg dekodiert JPEGs direkt in reduzierter
			// Groesse (1/2, 1/4, 1/8). Andere Formate ignorieren die Option.
			$imagick->setOption('jpeg:size', $maxX . 'x' . $maxY);
			$imagick->readImageBlob($content);
			$imagick->setIteratorIndex(0);
			// EXIF-Orientierung anwenden (autoOrientate liest das Orientation-Tag
			// und dreht/spiegelt entsprechend). method_exists deckt aeltere imagick
			// ohne diese Methode ab.
			if (\method_exists($imagick, 'autoOrientate')) {
				$imagick->autoOrientate();
			}
			// JPEG-Fotos bleiben JPEG, wie im GD-Weg fuer kleinere Fotos. Als PNG kostete
			// die grosse Vorschau je Foto ueber eine Sekunde in imagick und noch einmal
			// in GD beim Speichern, und die Vorschaudatei wurde etwa siebenmal groesser.
			// Andere Formate (z. B. PNG mit Transparenz) bleiben PNG.
			// setFormat() oben legt auch das Ausgabeformat fest, darum hier beides
			// setzen (siehe Bitmap::getResizedPreview()).
			if ($format === 'JPEG') {
				$imagick->setImageFormat('jpeg');
				$imagick->setFormat('jpeg');
				$imagick->setImageCompressionQuality(95);
				$imagick->thumbnailImage($maxX, $maxY, true);
			} else {
				$imagick->setImageFormat('png');
				$imagick->setFormat('png');
				// Kein thumbnailImage(): Ab etwa dem Dreifachen der Zielgröße rechnet
				// ImageMagick das Bild dort erst auf das FÜNFFACHE der Zielgröße um, bei
				// 2048 also auf bis zu 10240 x 10240 Punkte. Das sprengte oft die üblichen
				// Speichergrenzen („cache resources exhausted“): Ein A4-Scan mit 600 dpi
				// bekam keine Vorschau oder erst nach rund 20 Sekunden, ein PNG mit
				// 7000 x 7000 Punkten nie eine. JPEG betrifft das nicht, es kommt schon
				// verkleinert an.
				// scaleImage() mittelt Zeile für Zeile und bleibt schnell, wenn
				// ImageMagick auf die Festplatte ausweicht.
				$imagick->scaleImage($maxX, $maxY, true);
				$imagick->setImageDepth(8);
				$imagick->stripImage();
			}
			$blob = $imagick->getImageBlob();
		} catch (\Throwable $e) {
			// Bilder über den Grenzen der ImageMagick-Policy sind erwartbar: keine Fehlerzeile je Bild
			$expected = $e instanceof \ImagickException && \preg_match('/exceeds limit|resources exhausted/', $e->getMessage()) === 1;
			\OC::$server->getLogger()->logException(
				$e,
				['app' => 'core', 'message' => 'imagick large-image preview failed', 'level' => $expected ? \OCP\Util::INFO : \OCP\Util::ERROR]
			);
			return false;
		} finally {
			if ($imagick instanceof \Imagick) {
				$imagick->clear();
				$imagick->destroy();
			}
		}

		$image = new \OC_Image();
		$image->loadFromData($blob);
		return $image->valid() ? $image : false;
	}

	/**
	 * Liefert den ImageMagick-Decoder für den von PHP erkannten Bildtyp oder null,
	 * wenn imagick den Inhalt nicht lesen darf.
	 *
	 * Zwei Bedingungen: Der Typ steht in IMAGICK_FORMATS, und er ist der Typ, für
	 * den dieser Anbieter da ist. Verglichen wird mit dem Muster des Anbieters und
	 * nicht mit dem MIME-Typ der Datei: Im Papierkorb meldet eine Datei
	 * application/octet-stream, der Anbieter ist dort trotzdem der richtige.
	 * Kleinere Bilder mit falscher Endung (PNG namens bild.jpg) betrifft das nicht,
	 * sie laufen weiter über GD.
	 */
	private function getImagickFormat(int $imageType): ?string {
		if (!isset(self::IMAGICK_FORMATS[$imageType])) {
			return null;
		}
		[$format, $mimeType] = self::IMAGICK_FORMATS[$imageType];
		return \preg_match($this->getMimeType(), $mimeType) === 1 ? $format : null;
	}

	/**
	 * @inheritdoc
	 */
	public function isAvailable(FileInfo $file) {
		return true;
	}

	private function validateImageDimensions(\OC_Image $image): bool {
		return $this->validateRawDimensions($image->width(), $image->height());
	}

	private function validateRawDimensions(int $imageWidth, int $imageHeight): bool {
		[$width, $height] = $this->getMaxDimensions();
		return !($imageWidth > $width || $imageHeight > $height);
	}

	private function withinImagickBounds(int $imageWidth, int $imageHeight): bool {
		[$width, $height] = $this->getMaxDimensions();
		return ($imageWidth * $imageHeight) <= (4 * $width * $height);
	}

	private function getMaxDimensions(): array {
		// 24 MP - 6016 x 6016
		$maxDimension = \OC::$server->getConfig()->getSystemValue('preview_max_dimensions', '6016x6016');
		$exploded = explode('x', strtolower($maxDimension));
		if ($exploded === false || \count($exploded) !== 2) {
			return [6016, 6016];
		}
		[$w, $h] = $exploded;
		if (is_numeric($w) && is_numeric($h)) {
			return [(int)$w, (int)$h];
		}

		return [6016, 6016];
	}
}
