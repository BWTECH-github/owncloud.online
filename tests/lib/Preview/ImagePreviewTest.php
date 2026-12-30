<?php
/**
 * @author Thomas Müller <thomas.mueller@tmit.eu>
 *
 * @copyright Copyright (c) 2024, ownCloud GmbH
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

namespace Test\Preview;

use OC\Preview\BMP;
use OC\Preview\GIF;
use OC\Preview\JPEG;
use OC\Preview\PNG;
use OC\Preview\WEBP;
use OC\Preview\XBitmap;
use OCP\Files\File;
use Test\TestCase;

class ImagePreviewTest extends TestCase {
	public function testImageTooBigToPreview(): void {
		$file = $this->createMock(File::class);
		$file->method('getSize')->willReturn(100*1024*1024);
		$file->method('fopen')->willThrowException(new \RuntimeException('How did you get here?'));
		$p = new JPEG();
		$result = $p->getThumbnail($file, 64, 64, true);
		self::assertFalse($result);
	}
	/**
	 * Kaputte Bilddaten (hier Text in einer .png-Datei) sind kein Fehler des
	 * Servers: der Anbieter lehnt sie ab, ohne dass getimagesizefromstring()
	 * eine PHP-Meldung ins Protokoll schreibt („Error reading from …“).
	 */
	public function testBrokenImageDataIsRejectedWithoutPhpNotice(): void {
		$stream = \fopen('php://memory', 'r+b');
		\fwrite($stream, 'Test!');
		\rewind($stream);
		$file = $this->createMock(File::class);
		$file->method('getSize')->willReturn(5);
		$file->method('fopen')->willReturn($stream);
		$p = new PNG();

		$result = $p->getThumbnail($file, 32, 32, false);

		self::assertFalse($result);
	}

	/**
	 * Erzeugt ein Bild, das breiter als das GD-Limit (6016 px) ist, damit der
	 * imagick-Weg greift, und liefert es als Datei-Attrappe.
	 */
	private function wideImage(string $type): File {
		$gd = \imagecreatetruecolor(6100, 40);
		\ob_start();
		if ($type === 'jpeg') {
			\imagefill($gd, 0, 0, \imagecolorallocate($gd, 30, 120, 200));
			\imagejpeg($gd, null, 80);
		} else {
			// PNG mit echter Transparenz
			\imagealphablending($gd, false);
			\imagesavealpha($gd, true);
			\imagefill($gd, 0, 0, \imagecolorallocatealpha($gd, 30, 120, 200, 100));
			\imagepng($gd);
		}
		$data = \ob_get_clean();
		$stream = \fopen('php://memory', 'r+b');
		\fwrite($stream, $data);
		\rewind($stream);
		$file = $this->createMock(File::class);
		$file->method('getSize')->willReturn(\strlen($data));
		$file->method('fopen')->willReturn($stream);
		return $file;
	}

	/**
	 * Große Fotos laufen über imagick. Ihre Vorschau bleibt JPEG, wie die kleinerer
	 * Fotos über GD: PNG kostete je Foto mehrere Sekunden und viel Platz.
	 */
	public function testLargeJpegPreviewStaysJpeg(): void {
		if (!\extension_loaded('imagick')) {
			$this->markTestSkipped('imagick fehlt');
		}
		$result = (new JPEG())->getThumbnail($this->wideImage('jpeg'), 64, 64, true);

		self::assertInstanceOf(\OC_Image::class, $result);
		self::assertTrue($result->valid());
		self::assertSame('image/jpeg', $result->mimeType());
	}

	public function testLargeTransparentPngPreviewStaysPng(): void {
		if (!\extension_loaded('imagick')) {
			$this->markTestSkipped('imagick fehlt');
		}
		$result = (new PNG())->getThumbnail($this->wideImage('png'), 64, 64, true);

		self::assertInstanceOf(\OC_Image::class, $result);
		self::assertTrue($result->valid());
		self::assertSame('image/png', $result->mimeType());
	}

	/**
	 * Ein großes PNG wird direkt verkleinert. Mit thumbnailImage() rechnete
	 * ImageMagick es zuerst auf das Fünffache der Zielgröße hoch und brauchte dafür
	 * mehr Speicher als für das Bild selbst: keine Vorschau, sondern „cache
	 * resources exhausted“. Die Grenzen hier fassen das Bild (rund 104 MB), nicht
	 * aber die Zwischengröße (rund 258 MB).
	 */
	public function testLargePngIsNotEnlargedBeforeShrinking(): void {
		if (!\extension_loaded('imagick')) {
			$this->markTestSkipped('imagick fehlt');
		}
		$gd = \imagecreatetruecolor(6500, 2000);
		\imagefill($gd, 0, 0, \imagecolorallocate($gd, 30, 120, 200));
		\ob_start();
		\imagepng($gd, null, 1);
		$file = $this->fileWithContent(\ob_get_clean());
		unset($gd);
		$limits = [\Imagick::RESOURCETYPE_MEMORY => 160 * 1024 * 1024, \Imagick::RESOURCETYPE_MAP => 0, \Imagick::RESOURCETYPE_DISK => 0];
		$before = [];
		foreach ($limits as $type => $limit) {
			$before[$type] = \Imagick::getResourceLimit($type);
			\Imagick::setResourceLimit($type, $limit);
		}

		try {
			$result = (new PNG())->getThumbnail($file, 2048, 2048, false);
		} finally {
			foreach ($before as $type => $limit) {
				\Imagick::setResourceLimit($type, $limit);
			}
		}

		self::assertInstanceOf(\OC_Image::class, $result);
		self::assertSame([2048, 630], [$result->width(), $result->height()]);
		$pixel = \imagecolorsforindex($result->resource(), \imagecolorat($result->resource(), 1000, 300));
		self::assertSame([30, 120, 200], [$pixel['red'], $pixel['green'], $pixel['blue']]);
	}

	private function fileWithContent(string $data): File {
		$stream = \fopen('php://memory', 'r+b');
		\fwrite($stream, $data);
		\rewind($stream);
		$file = $this->createMock(File::class);
		$file->method('getSize')->willReturn(\strlen($data));
		$file->method('fopen')->willReturn($stream);
		return $file;
	}

	/**
	 * Eine Textdatei mit zwei #define-Zeilen gilt für PHP als XBM-Bild beliebiger
	 * Größe. Als bild.png hochgeladen, erreichte sie früher ImageMagick ohne
	 * festgelegten Decoder; der wählte ihn dann aus dem übrigen Inhalt (MVG, SVG,
	 * PostScript …). Sie bekommt keine Vorschau.
	 */
	public function testTextDisguisedAsHugeXbmNeverReachesImagick(): void {
		// Die #define-Zeilen stehen in einem XML-Kommentar: PHP liest daraus die
		// Bildgröße, ImageMagick erkennt die Datei am Anfang als SVG.
		$payload = '<?xml version="1.0"?><!-- ' . "\n#define a_width 7000\n#define a_height 7000\n-->"
			. '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="red"/></svg>';
		$size = @\getimagesizefromstring($payload);
		self::assertIsArray($size, 'Vorbedingung: PHP hält die Textdatei für ein Bild');
		self::assertSame(\IMAGETYPE_XBM, $size[2]);
		self::assertSame(7000, $size[0]);

		self::assertFalse((new PNG())->getThumbnail($this->fileWithContent($payload), 64, 64, true));
		self::assertFalse((new XBitmap())->getThumbnail($this->fileWithContent($payload), 64, 64, true));
	}

	/**
	 * Der imagick-Weg liest nur den Bildtyp, für den der Anbieter da ist: ein
	 * übergroßes JPEG hinter der Endung .png wird abgelehnt.
	 */
	public function testLargeImageOfForeignTypeIsRejected(): void {
		self::assertFalse((new PNG())->getThumbnail($this->wideImage('jpeg'), 64, 64, true));
	}

	/**
	 * @dataProvider imagickFormats
	 */
	public function testImagickFormatIsPinnedToTheProvidersOwnType(string $provider, int $imageType, ?string $expected): void {
		self::assertSame($expected, self::invokePrivate(new $provider(), 'getImagickFormat', [$imageType]));
	}

	public function imagickFormats(): array {
		return [
			'JPEG' => [JPEG::class, \IMAGETYPE_JPEG, 'JPEG'],
			'PNG' => [PNG::class, \IMAGETYPE_PNG, 'PNG'],
			'GIF' => [GIF::class, \IMAGETYPE_GIF, 'GIF'],
			'BMP' => [BMP::class, \IMAGETYPE_BMP, 'BMP'],
			'WEBP' => [WEBP::class, \IMAGETYPE_WEBP, 'WEBP'],
			'XBM bei XBitmap' => [XBitmap::class, \IMAGETYPE_XBM, null],
			'XBM bei PNG' => [PNG::class, \IMAGETYPE_XBM, null],
			'JPEG bei PNG' => [PNG::class, \IMAGETYPE_JPEG, null],
			'PNG bei JPEG' => [JPEG::class, \IMAGETYPE_PNG, null],
			'WBMP' => [BMP::class, \IMAGETYPE_WBMP, null],
			'SWF' => [PNG::class, \IMAGETYPE_SWF, null],
			'unbekannt' => [PNG::class, 0, null],
		];
	}

	public function testPixelFlood(): void {
		$filename = __DIR__ . '/../../data/pixel.jpg';
		$stream = fopen($filename, 'rb');
		$file = $this->createMock(File::class);
		$file->method('getSize')->willReturn(filesize($filename));
		$file->method('fopen')->willReturn($stream);
		$p = new JPEG();
		$result = $p->getThumbnail($file, 64, 64, true);
		self::assertFalse($result);
	}
}
