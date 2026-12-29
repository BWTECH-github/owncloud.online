<?php
/**
 * @author Georg Ehrke <georg@owncloud.com>
 * @author Olivier Paroz <owncloud@interfasys.ch>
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
 */

namespace Test;

use OC\Files\Filesystem;
use OC\Files\Storage\Temporary;
use OC\Files\View;
use OC\Preview;
use OC\PreviewManager;
use OC\Server;
use OCA\Files_Sharing\SharedMount;
use OCP\Files\File;
use OCP\Files\NotFoundException;
use OCP\IUser;
use Test\Traits\MountProviderTrait;
use Test\Traits\UserTrait;

/**
 * Class PreviewTest
 *
 * @group DB
 *
 * @package Test
 * @requires extension imagick
 */
class PreviewTest extends TestCase {
	use UserTrait;
	use MountProviderTrait;

	public const TEST_PREVIEW_USER1 = "test-preview-user1";

	/** @var View */
	private $rootView;
	/**
	 * Note that using 756 with an image with a ratio of 1.6 brings interesting rounding issues
	 *
	 * @var int maximum width allowed for a preview
	 * */
	private $configMaxWidth = 756;
	/** @var int maximum height allowed for a preview */
	private $configMaxHeight = 756;
	private $keepAspect;
	private $scalingUp;

	private $samples = [];
	private $sampleFileId;
	private $sampleFilename;
	private $sampleWidth;
	private $sampleHeight;
	private $maxScaleFactor;
	/** @var int width of the max preview */
	private $maxPreviewWidth;
	/** @var int height of the max preview */
	private $maxPreviewHeight;
	/** @var int height of the max preview, which is the same as the one of the original image */
	private $maxPreviewRatio;
	private $cachedBigger = [];

	/**
	 * Make sure your configuration file doesn't contain any additional providers
	 */
	protected function setUp(): void {
		parent::setUp();

		$this->createUser(self::TEST_PREVIEW_USER1, self::TEST_PREVIEW_USER1);
		self::loginAsUser(self::TEST_PREVIEW_USER1);

		$storage = new Temporary([]);
		Filesystem::mount($storage, [], '/' . self::TEST_PREVIEW_USER1 . '/');

		$this->rootView = new View('');
		$this->rootView->mkdir('/' . self::TEST_PREVIEW_USER1);
		$this->rootView->mkdir('/' . self::TEST_PREVIEW_USER1 . '/files');

		// We simulate the max dimension set in the config
		\OC::$server->getConfig()
			->setSystemValue('preview_max_x', $this->configMaxWidth);
		\OC::$server->getConfig()
			->setSystemValue('preview_max_y', $this->configMaxHeight);
		// Used to test upscaling
		$this->maxScaleFactor = 2;
		\OC::$server->getConfig()
			->setSystemValue('preview_max_scale_factor', $this->maxScaleFactor);

		// We need to enable the providers we're going to use in the tests
		$providers = [
			'OC\\Preview\\JPEG',
			'OC\\Preview\\PNG',
			'OC\\Preview\\GIF',
			'OC\\Preview\\TXT',
			'OC\\Preview\\Postscript'
		];
		\OC::$server->getConfig()
			->setSystemValue('enabledPreviewProviders', $providers);

		//re-initialize the preview manager due to config change above
		unset(\OC::$server['PreviewManager']);
		\OC::$server->registerService('PreviewManager', function ($c) {
			/** @var Server $c */
			return new PreviewManager($c->getConfig(), $c->getLazyRootFolder(), $c->getUserSession());
		});
		// Sample is 1680x1050 JPEG
		$this->prepareSample('testimage.jpg', 1680, 1050);
		// Sample is 2400x1707 EPS
		$this->prepareSample('testimage.eps', 2400, 1707);
		// Sample is 1200x450 PNG
		$this->prepareSample('testimage-wide.png', 1200, 450);
		// Sample is 64x64 GIF
		$this->prepareSample('testimage.gif', 64, 64);
	}

	protected function tearDown(): void {
		self::logout();

		parent::tearDown();
	}

	/**
	 * Tests if a preview can be deleted
	 */
	public function testIsPreviewDeleted() {
		$sampleFile = '/' . self::TEST_PREVIEW_USER1 . '/files/test.txt';

		$this->rootView->file_put_contents($sampleFile, 'dummy file data');

		$x = 50;
		$y = 50;

		$file = \OC::$server->getUserFolder(self::TEST_PREVIEW_USER1)->get('test.txt');
		$preview = new Preview(self::TEST_PREVIEW_USER1, '', $file, $x, $y);
		$preview->getPreview();

		$fileInfo = $this->rootView->getFileInfo($sampleFile);
		/** @var int $fileId */
		$fileId = $fileInfo['fileid'];
		$thumbCacheFile = $this->buildCachePath($fileId, $x, $y, true);

		$this->assertTrue($this->rootView->file_exists($thumbCacheFile), "$thumbCacheFile \n");

		$preview->deletePreview();

		$this->assertFalse($this->rootView->file_exists($thumbCacheFile));
	}

	/**
	 * Schreibt eine App im Namen eines anderen Kontos (ONLYOFFICE-Rückruf:
	 * angemeldet ist die Empfängerin, eingerichtet das Dateisystem der
	 * Eigentümerin), gehört der Hook-Pfad zum Dateisystem der Eigentümerin.
	 * post_write suchte ihn bisher im Home der Empfängerin (NotFoundException),
	 * die Vorschau der Eigentümerin blieb stehen.
	 */
	public function testPostWriteFindsTheFileOfTheMountedFilesystem() {
		$sampleFile = '/' . self::TEST_PREVIEW_USER1 . '/files/test.txt';
		$this->rootView->file_put_contents($sampleFile, 'dummy file data');
		$file = \OC::$server->getUserFolder(self::TEST_PREVIEW_USER1)->get('test.txt');
		$preview = new Preview(self::TEST_PREVIEW_USER1, '', $file, 50, 50);
		$preview->getPreview();
		$thumbCacheFile = $this->buildCachePath($file->getId(), 50, 50, true);
		$this->assertTrue($this->rootView->file_exists($thumbCacheFile));

		$empfaengerin = self::getUniqueID();
		$this->createUser($empfaengerin, 'pass');
		\OC_User::setUserId($empfaengerin);
		try {
			Preview::post_write(['path' => '/test.txt']);
		} finally {
			\OC_User::setUserId(self::TEST_PREVIEW_USER1);
		}

		$this->assertFalse($this->rootView->file_exists($thumbCacheFile));
	}

	private function pictureOf(int $red, int $green, int $blue): string {
		$picture = \imagecreatetruecolor(100, 100);
		\imagefill($picture, 0, 0, \imagecolorallocate($picture, $red, $green, $blue));
		\ob_start();
		\imagepng($picture);
		return \ob_get_clean();
	}

	/** @return int[] */
	private function colourOf(\OCP\IImage $image): array {
		$colour = \imagecolorsforindex($image->resource(), \imagecolorat($image->resource(), 10, 10));
		return [$colour['red'], $colour['green'], $colour['blue']];
	}

	/**
	 * Über einen öffentlichen Link (dav/public-files) ist niemand oder ein
	 * fremdes Konto angemeldet. Die Vorschau gehört trotzdem zum Besitzer: Nur
	 * dort räumt post_write() auf. Sie lag bisher im Datenordner selbst bzw.
	 * beim fremden Konto, und der Link zeigte weiter das alte Bild.
	 *
	 * @dataProvider visitorProvider
	 */
	public function testThumbnailOfAPublicLinkBelongsToTheOwner(bool $loggedIn) {
		$path = '/' . self::TEST_PREVIEW_USER1 . '/files/link.png';
		$this->rootView->file_put_contents($path, $this->pictureOf(200, 0, 0));
		$file = \OC::$server->getUserFolder(self::TEST_PREVIEW_USER1)->get('link.png');
		$visitor = self::getUniqueID();
		$this->createUser($visitor, 'pass');

		\OC_User::setUserId($loggedIn ? $visitor : null);
		try {
			$this->assertSame([200, 0, 0], $this->colourOf($file->getThumbnail(['x' => 64, 'y' => 64])));
			$this->rootView->file_put_contents($path, $this->pictureOf(0, 0, 200));
			Preview::post_write(['path' => '/link.png', 'user' => self::TEST_PREVIEW_USER1]);
			$this->assertSame([0, 0, 200], $this->colourOf($file->getThumbnail(['x' => 64, 'y' => 64])));
		} finally {
			\OC_User::setUserId(self::TEST_PREVIEW_USER1);
		}

		$folder = '/' . Preview::THUMBNAILS_FOLDER . '/' . $file->getId();
		$this->assertTrue($this->rootView->file_exists('/' . self::TEST_PREVIEW_USER1 . $folder));
		$this->assertFalse($this->rootView->file_exists($folder), 'im Datenordner selbst');
		$this->assertFalse($this->rootView->file_exists("/$visitor$folder"), 'beim Besucher');
	}

	public static function visitorProvider(): array {
		return ['niemand angemeldet' => [false], 'anderes Konto angemeldet' => [true]];
	}

	/**
	 * Eine Datei auf einem externen Speicher ändert auch ein anderes Konto, ein
	 * anderer Server oder ein Programm daneben. post_write() räumt dann die
	 * Vorschau dieses Kontos nicht auf; sie blieb für immer die alte. Es zählt
	 * jede andere Änderungszeit, auch eine ältere (Clients schicken sie mit).
	 *
	 * @dataProvider mtimeProvider
	 */
	public function testPreviewOfAFileChangedByOthers(int $offset) {
		// Temporary ist wie ein externer Speicher kein eigener Bereich
		$path = '/' . self::TEST_PREVIEW_USER1 . '/files/extern.png';
		$this->rootView->file_put_contents($path, $this->pictureOf(200, 0, 0));
		$folder = \OC::$server->getUserFolder(self::TEST_PREVIEW_USER1);
		$this->assertSame([200, 0, 0], $this->colourOf((new Preview(self::TEST_PREVIEW_USER1, '', $folder->get('extern.png'), 32, 32))->getPreview()));
		$this->assertSame([200, 0, 0], $this->colourOf((new Preview(self::TEST_PREVIEW_USER1, '', $folder->get('extern.png'), 64, 64))->getPreview()));

		// am Kern vorbei, danach findet ein Scan den neuen Stand
		$mtime = $folder->get('extern.png')->getMTime() + $offset;
		[$storage, $internalPath] = $this->rootView->resolvePath($path);
		$storage->file_put_contents($internalPath, $this->pictureOf(0, 0, 200));
		$storage->touch($internalPath, $mtime);
		$storage->getScanner()->scan($internalPath);
		$this->assertSame($mtime, $folder->get('extern.png')->getMTime());

		foreach ([32, 64, 48] as $size) {
			$this->assertSame([0, 0, 200], $this->colourOf((new Preview(self::TEST_PREVIEW_USER1, '', $folder->get('extern.png'), $size, $size))->getPreview()), "$size Pixel");
		}

		// und danach wieder aus dem Zwischenspeicher
		$this->rootView->file_put_contents('/' . self::TEST_PREVIEW_USER1 . '/thumbnails/' . $folder->get('extern.png')->getId() . '/32-32.png', $this->pictureOf(0, 200, 0));
		$this->assertSame([0, 200, 0], $this->colourOf((new Preview(self::TEST_PREVIEW_USER1, '', $folder->get('extern.png'), 32, 32))->getPreview()));
	}

	public static function mtimeProvider(): array {
		return ['neuer' => [60], 'älter' => [-3600]];
	}

	/** Unverändert kommt die Vorschau aus dem Zwischenspeicher, auf jedem Speicher */
	public function testPreviewOfAnUnchangedFileIsNotCreatedAgain() {
		$path = '/' . self::TEST_PREVIEW_USER1 . '/files/extern.png';
		$this->rootView->file_put_contents($path, $this->pictureOf(200, 0, 0));
		$this->rootView->touch($path, 1500000000);
		$file = \OC::$server->getUserFolder(self::TEST_PREVIEW_USER1)->get('extern.png');
		(new Preview(self::TEST_PREVIEW_USER1, '', $file, 32, 32))->getPreview();

		// an der gespeicherten Vorschau zu erkennen: ein anderes Bild
		$this->rootView->file_put_contents('/' . self::TEST_PREVIEW_USER1 . '/thumbnails/' . $file->getId() . '/32-32.png', $this->pictureOf(0, 200, 0));
		$this->assertSame([0, 200, 0], $this->colourOf((new Preview(self::TEST_PREVIEW_USER1, '', $file, 32, 32))->getPreview()));
	}

	/**
	 * Ohne den Stand der Datei entstünde die große Vorschau bei jedem Abruf neu.
	 *
	 * @dataProvider sizeProvider
	 */
	public function testLargestPreviewNamesTheStateOfTheFile(int $size, string $mode) {
		$path = '/' . self::TEST_PREVIEW_USER1 . '/files/extern.png';
		$this->rootView->file_put_contents($path, $this->pictureOf(200, 0, 0));
		$this->rootView->touch($path, 1500000000);
		$file = \OC::$server->getUserFolder(self::TEST_PREVIEW_USER1)->get('extern.png');
		$previewOf = static function () use ($file, $size, $mode): Preview {
			$preview = new Preview(self::TEST_PREVIEW_USER1, '', $file, $size, $size);
			$preview->setMode($mode);
			return $preview;
		};
		$previewOf()->getPreview();

		$times = [];
		foreach ($this->rootView->getDirectoryContent('/' . self::TEST_PREVIEW_USER1 . '/thumbnails/' . $file->getId()) as $thumbnail) {
			if (\strpos($thumbnail->getName(), 'max')) {
				$times[$thumbnail->getName()] = $thumbnail->getMTime();
			}
		}
		$this->assertSame([1500000000], \array_values(\array_unique($times)), \json_encode($times));
		$this->assertIsString($previewOf()->isCached());
	}

	/**
	 * Ist das Bild so groß wie die verlangte Vorschau, wird die große ein
	 * zweites Mal geschrieben. Fällt das in die nächste Sekunde, nimmt der
	 * Scanner die neue Zeit vom Speicher.
	 */
	public function testLargestPreviewWrittenAgainASecondLater() {
		$path = '/' . self::TEST_PREVIEW_USER1 . '/files/extern.png';
		$this->rootView->file_put_contents($path, $this->pictureOf(200, 0, 0));
		$this->rootView->touch($path, 1500000000);
		$file = \OC::$server->getUserFolder(self::TEST_PREVIEW_USER1)->get('extern.png');
		$preview = new Preview(self::TEST_PREVIEW_USER1, '', $file, 100, 100);
		$preview->getPreview();
		$max = '/' . self::TEST_PREVIEW_USER1 . '/thumbnails/' . $file->getId() . '/100-100-max.png';
		$this->assertSame(1500000000, $this->rootView->getFileInfo($max)->getMTime());

		$this->rootView->putFileInfo($max, ['mtime' => 1500000000, 'storage_mtime' => 1600000000]);
		self::invokePrivate($preview, 'storePreview', [100, 100]);

		$this->assertGreaterThan(1600000000, $this->rootView->getFileInfo($max)['storage_mtime'], 'neu geschrieben');
		$this->assertSame(1500000000, $this->rootView->getFileInfo($max)->getMTime());
	}

	public static function sizeProvider(): array {
		return [
			'kleiner als das Bild' => [32, Preview::MODE_FILL],
			'so groß wie das Bild' => [100, Preview::MODE_FILL],
			'so groß wie das Bild, abdeckend' => [100, Preview::MODE_COVER],
			'größer als das Bild' => [300, Preview::MODE_FILL],
		];
	}

	/** Eine Version ändert sich nie, auch wenn sich ihre Datei ändert */
	public function testPreviewOfAVersionIsNotCreatedAgain() {
		$path = '/' . self::TEST_PREVIEW_USER1 . '/files/extern.png';
		$this->rootView->file_put_contents($path, $this->pictureOf(200, 0, 0));
		$folder = \OC::$server->getUserFolder(self::TEST_PREVIEW_USER1);
		$id = $folder->get('extern.png')->getId();
		(new Preview(self::TEST_PREVIEW_USER1, '', $folder->get('extern.png'), 32, 32, true, '1700000000'))->getPreview();

		$this->rootView->file_put_contents('/' . self::TEST_PREVIEW_USER1 . "/thumbnails/$id/1700000000/32-32.png", $this->pictureOf(0, 200, 0));
		$this->rootView->touch($path, 1600000000);
		$this->assertSame([0, 200, 0], $this->colourOf((new Preview(self::TEST_PREVIEW_USER1, '', $folder->get('extern.png'), 32, 32, true, '1700000000'))->getPreview()));
	}

	/**
	 * Im eigenen Bereich räumt post_write() auf. Vorschauen dort behalten ihre
	 * eigene Zeit und gelten weiter, sonst würden mit dem Update alle neu erzeugt.
	 */
	public function testPreviewInTheOwnAreaKeepsItsTime() {
		$user = self::getUniqueID('preview');
		$this->createUser($user, 'pass');
		self::loginAsUser($user);
		$folder = \OC::$server->getUserFolder($user);
		$file = $folder->newFile('eigen.png');
		$file->putContent($this->pictureOf(200, 0, 0));
		$file->touch(1500000000);
		$file = $folder->get('eigen.png');
		(new Preview($user, '', $file, 32, 32))->getPreview();

		$thumbnails = "/$user/thumbnails/" . $file->getId() . '/';
		$max = $this->rootView->getFileInfo($thumbnails . '100-100-max.png');
		$this->assertGreaterThan(1500000000, $max->getMTime());
		$this->rootView->file_put_contents($thumbnails . '32-32.png', $this->pictureOf(0, 200, 0));
		$this->assertSame([0, 200, 0], $this->colourOf((new Preview($user, '', $file, 32, 32))->getPreview()));
	}

	public function txtBlacklist() {
		$txt = 'random text file';

		return [
			['txt', $txt, false],
		];
	}

	/**
	 * @dataProvider txtBlacklist
	 *
	 * @param $extension
	 * @param $data
	 * @param $expectedResult
	 */
	public function testIsTransparent($extension, $data, $expectedResult) {
		$x = 32;
		$y = 32;

		$sample = '/' . self::TEST_PREVIEW_USER1 . '/files/test.' . $extension;
		$this->rootView->file_put_contents($sample, $data);
		$file = \OC::$server->getUserFolder(self::TEST_PREVIEW_USER1)->get("test.$extension");
		$preview = new Preview(
			self::TEST_PREVIEW_USER1,
			'',
			$file,
			$x,
			$y
		);
		$image = $preview->getPreview();
		$resource = $image->resource();

		//http://stackoverflow.com/questions/5702953/imagecolorat-and-transparency
		$colorIndex = \imagecolorat($resource, 1, 1);
		$colorInfo = \imagecolorsforindex($resource, $colorIndex);
		$this->assertSame(
			$expectedResult,
			$colorInfo['alpha'] === 127,
			'Failed asserting that only previews for text files are transparent.'
		);
	}

	/**
	 * Tests if unsupported previews return an empty object
	 */
	public function testUnsupportedPreviewsReturnEmptyObject() {
		$width = 400;
		$height = 200;

		// Previews for odt files are not enabled
		$imgData = \file_get_contents(\OC::$SERVERROOT . '/tests/data/testimage.odt');
		$imgPath = '/' . self::TEST_PREVIEW_USER1 . '/files/testimage.odt';
		$this->rootView->file_put_contents($imgPath, $imgData);

		$file = \OC::$server->getUserFolder(self::TEST_PREVIEW_USER1)->get('testimage.odt');
		$preview = new Preview(self::TEST_PREVIEW_USER1, '', $file, $width, $height);
		$preview->getPreview();
		$image = $preview->getPreview();

		$this->assertFalse($image->valid());
	}

	/**
	 * A file without a preview is a normal case. It is reported with an
	 * exception and must not leave an error in the log: showPreview() tried to
	 * load the icon of the media type, which is an SVG file GD cannot read.
	 */
	public function testShowPreviewOfUnsupportedFileCausesNoError() {
		$imgData = \file_get_contents(\OC::$SERVERROOT . '/tests/data/testimage.odt');
		$this->rootView->file_put_contents('/' . self::TEST_PREVIEW_USER1 . '/files/testimage.odt', $imgData);
		$file = \OC::$server->getUserFolder(self::TEST_PREVIEW_USER1)->get('testimage.odt');
		$preview = new Preview(self::TEST_PREVIEW_USER1, '', $file, 400, 200);

		$errors = [];
		\set_error_handler(static function ($number, $message) use (&$errors) {
			$errors[] = $message;
			return true;
		});
		$exception = null;
		try {
			$preview->showPreview();
		} catch (NotFoundException $e) {
			$exception = $e;
		} finally {
			\restore_error_handler();
		}

		$this->assertInstanceOf(NotFoundException::class, $exception);
		$this->assertSame([], $errors);
	}

	/**
	 * We generate the data to use as it makes it easier to adjust in case we need to test
	 * something different
	 *
	 * @return array
	 */
	public static function dimensionsDataProvider() {
		$data = [];
		$samples = [
			[200, 800],
			[200, 800],
			[50, 400],
			[4, 60],
		];
		$keepAspect = false;
		$scalingUp = false;

		for ($a = 0; $a < \sizeof($samples); $a++) {
			for ($b = 0; $b < 2; $b++) {
				for ($c = 0; $c < 2; $c++) {
					for ($d = 0; $d < 4; $d++) {
						$coordinates = [
							[
								-\rand($samples[$a][0], $samples[$a][1]),
								-\rand($samples[$a][0], $samples[$a][1])
							],
							[
								\rand($samples[$a][0], $samples[$a][1]),
								\rand($samples[$a][0], $samples[$a][1])
							],
							[
								-\rand($samples[$a][0], $samples[$a][1]),
								\rand($samples[$a][0], $samples[$a][1])
							],
							[
								\rand($samples[$a][0], $samples[$a][1]),
								-\rand($samples[$a][0], $samples[$a][1])
							]
						];
						$row = [$a];
						$row[] = $coordinates[$d][0];
						$row[] = $coordinates[$d][1];
						$row[] = $keepAspect;
						$row[] = $scalingUp;
						$data[] = $row;
					}
					$scalingUp = !$scalingUp;
				}
				$keepAspect = !$keepAspect;
			}
		}

		return $data;
	}

	/**
	 * Tests if a preview of max dimensions gets created
	 *
	 * @requires extension imagick
	 * @dataProvider dimensionsDataProvider
	 *
	 * @param int $sampleId
	 * @param int $widthAdjustment
	 * @param int $heightAdjustment
	 * @param bool $keepAspect
	 * @param bool $scalingUp
	 */
	public function testCreateMaxAndNormalPreviewsAtFirstRequest(
		$sampleId,
		$widthAdjustment,
		$heightAdjustment,
		$keepAspect = false,
		$scalingUp = false
	): void {
		// Get the right sample for the experiment
		$this->getSample($sampleId);
		$sampleWidth = $this->sampleWidth;
		$sampleHeight = $this->sampleHeight;
		$sampleFileId = $this->sampleFileId;

		// Adjust the requested size so that we trigger various test cases
		$previewWidth = $sampleWidth + $widthAdjustment;
		$previewHeight = $sampleHeight + $heightAdjustment;
		$this->keepAspect = $keepAspect;
		$this->scalingUp = $scalingUp;

		// Generates the max preview
		$preview = $this->createPreview($previewWidth, $previewHeight);

		// There should be no cached thumbnails
		$thumbnailFolder = '/' . self::TEST_PREVIEW_USER1 . '/' . Preview::THUMBNAILS_FOLDER .
			'/' . $sampleFileId;
		$this->assertFalse($this->rootView->is_dir($thumbnailFolder));

		$image = $preview->getPreview();
		$this->assertNotFalse($image);

		$maxThumbCacheFile = $this->buildCachePath(
			$sampleFileId,
			$this->maxPreviewWidth,
			$this->maxPreviewHeight,
			true,
			'-max'
		);

		$this->assertTrue($this->rootView->file_exists($maxThumbCacheFile), "$maxThumbCacheFile \n");

		// We check the dimensions of the file we've just stored
		$maxPreview = \imagecreatefromstring($this->rootView->file_get_contents($maxThumbCacheFile));

		$this->assertEquals($this->maxPreviewWidth, \imagesx($maxPreview));
		$this->assertEquals($this->maxPreviewHeight, \imagesy($maxPreview));

		// A thumbnail of the asked dimensions should also have been created (within the constraints of the max preview)
		list($limitedPreviewWidth, $limitedPreviewHeight) =
			$this->simulatePreviewDimensions($previewWidth, $previewHeight);

		$actualWidth = $image->width();
		$actualHeight = $image->height();

		$this->assertEquals(
			(int)$limitedPreviewWidth,
			$image->width(),
			"$actualWidth x $actualHeight \n"
		);
		$this->assertEquals((int)$limitedPreviewHeight, $image->height());

		// And it should be cached
		$this->checkCache($sampleFileId, $limitedPreviewWidth, $limitedPreviewHeight);
	}

	/**
	 * Tests if the second preview will be based off the cached max preview
	 *
	 * @requires extension imagick
	 * @dataProvider dimensionsDataProvider
	 *
	 * @param int $sampleId
	 * @param int $widthAdjustment
	 * @param int $heightAdjustment
	 * @param bool $keepAspect
	 * @param bool $scalingUp
	 */
	public function testSecondPreviewsGetCachedMax(
		$sampleId,
		$widthAdjustment,
		$heightAdjustment,
		$keepAspect = false,
		$scalingUp = false
	) {
		//$this->markTestSkipped('Not testing this at this time');

		$this->getSample($sampleId);
		$sampleWidth = $this->sampleWidth;
		$sampleHeight = $this->sampleHeight;
		$sampleFileId = $this->sampleFileId;

		//Creates the Max preview which will be used in the rest of the test
		$this->createMaxPreview();

		// Adjust the requested size so that we trigger various test cases
		$previewWidth = $sampleWidth + $widthAdjustment;
		$previewHeight = $sampleHeight + $heightAdjustment;
		$this->keepAspect = $keepAspect;
		$this->scalingUp = $scalingUp;

		$preview = $this->createPreview($previewWidth, $previewHeight);

		// A cache query should return the thumbnail of max dimension
		$isCached = $preview->isCached();
		$cachedMaxPreview = $this->buildCachePath(
			$sampleFileId,
			$this->maxPreviewWidth,
			$this->maxPreviewHeight,
			false,
			'-max'
		);
		$this->assertSame($cachedMaxPreview, $isCached);
	}

	public static function aspectDataProvider() {
		$data = [];
		$samples = 4;
		$keepAspect = false;
		$scalingUp = false;
		for ($a = 0; $a < $samples; $a++) {
			for ($b = 0; $b < 2; $b++) {
				for ($c = 0; $c < 2; $c++) {
					$row = [$a];
					$row[] = $keepAspect;
					$row[] = $scalingUp;
					$data[] = $row;
					$scalingUp = !$scalingUp;
				}
				$keepAspect = !$keepAspect;
			}
		}

		return $data;
	}

	/**
	 * We ask for a preview larger than what is set in the configuration,
	 * so we should be getting either the max preview or a preview the size
	 * of the dimensions set in the config
	 *
	 * @requires extension imagick
	 * @dataProvider aspectDataProvider
	 *
	 * @param int $sampleId
	 * @param bool $keepAspect
	 * @param bool $scalingUp
	 */
	public function testDoNotCreatePreviewsLargerThanConfigMax(
		$sampleId,
		$keepAspect = false,
		$scalingUp = false
	) {
		//$this->markTestSkipped('Not testing this at this time');

		$this->getSample($sampleId);

		//Creates the Max preview which will be used in the rest of the test
		$this->createMaxPreview();

		// Now we will create the real preview
		$previewWidth = 4000;
		$previewHeight = 4000;
		$this->keepAspect = $keepAspect;
		$this->scalingUp = $scalingUp;

		// Tries to create the very large preview
		$preview = $this->createPreview($previewWidth, $previewHeight);

		$image = $preview->getPreview();
		$this->assertNotFalse($image);

		list($expectedWidth, $expectedHeight) =
			$this->simulatePreviewDimensions($previewWidth, $previewHeight);
		$this->assertEquals($expectedWidth, $image->width());
		$this->assertEquals($expectedHeight, $image->height());

		// A preview of the asked size should not have been created since it's larger that our max dimensions
		$postfix = $this->getThumbnailPostfix($previewWidth, $previewHeight);
		$thumbCacheFile = $this->buildCachePath(
			$this->sampleFileId,
			$previewWidth,
			$previewHeight,
			false,
			$postfix
		);
		$this->assertFalse($this->rootView->file_exists($thumbCacheFile), "$thumbCacheFile \n");
	}

	/**
	 * Makes sure we're getting the proper cached thumbnail
	 *
	 * When we start by generating a preview which keeps the aspect ratio
	 * 200-125-with-aspect
	 * 300-300    ✓
	 *
	 * When we start by generating a preview of exact dimensions
	 * 200-200    ✓
	 * 300-188-with-aspect
	 *
	 * @requires extension imagick
	 * @dataProvider aspectDataProvider
	 *
	 * @param int $sampleId
	 * @param bool $keepAspect
	 * @param bool $scalingUp
	 */
	public function testIsBiggerWithAspectRatioCached(
		$sampleId,
		$keepAspect = false,
		$scalingUp = false
	) {
		//$this->markTestSkipped('Not testing this at this time');

		$previewWidth = 400;
		$previewHeight = 400;
		$this->getSample($sampleId);
		$fileId = $this->sampleFileId;
		$this->keepAspect = $keepAspect;
		$this->scalingUp = $scalingUp;

		// Caching the max preview in our preview array for the test
		$this->cachedBigger[] = $this->buildCachePath(
			$fileId,
			$this->maxPreviewWidth,
			$this->maxPreviewHeight,
			false,
			'-max'
		);

		$this->getSmallerThanMaxPreview($fileId, $previewWidth, $previewHeight);
		// We switch the aspect ratio, to generate a thumbnail we should not be picked up
		$this->keepAspect = !$keepAspect;
		$this->getSmallerThanMaxPreview($fileId, $previewWidth + 100, $previewHeight + 100);

		// Small thumbnails are always cropped
		$this->keepAspect = false;
		// Smaller previews should be based on the previous, larger preview, with the correct aspect ratio
		$this->createThumbnailFromBiggerCachedPreview(32, 32);

		// 2nd cache query should indicate that we have a cached copy of the exact dimension
		$this->getCachedSmallThumbnail($fileId, 32, 32);

		// We create a preview in order to be able to delete the cache
		$preview = $this->createPreview(\rand(), \rand());
		$this->cachedBigger = [];
	}

	/**
	 * Initialises the preview
	 *
	 * @param int $width
	 * @param int $height
	 *
	 * @return Preview
	 */
	private function createPreview($width, $height) {
		$file = \OC::$server->getUserFolder(self::TEST_PREVIEW_USER1)->get($this->sampleFilename);
		$preview = new Preview(
			self::TEST_PREVIEW_USER1,
			'',
			$file,
			$width,
			$height
		);

		$this->assertTrue($preview->isFileValid());

		$preview->setKeepAspect($this->keepAspect);
		$preview->setScalingup($this->scalingUp);

		return $preview;
	}

	/**
	 * Creates the Max preview which will be used in the rest of the test
	 *
	 * @return Preview
	 */
	private function createMaxPreview() {
		$this->keepAspect = true;
		$preview = $this->createPreview($this->maxPreviewWidth, $this->maxPreviewHeight);
		$preview->getPreview();

		return $preview;
	}

	/**
	 * Makes sure the preview which was just created has been saved to disk
	 *
	 * @param int $fileId
	 * @param int $previewWidth
	 * @param int $previewHeight
	 */
	private function checkCache($fileId, $previewWidth, $previewHeight) {
		$postfix = $this->getThumbnailPostfix($previewWidth, $previewHeight);

		$thumbCacheFile = $this->buildCachePath(
			$fileId,
			$previewWidth,
			$previewHeight,
			true,
			$postfix
		);

		$this->assertTrue($this->rootView->file_exists($thumbCacheFile), "$thumbCacheFile \n");
	}

	/**
	 * Computes special filename postfixes
	 *
	 * @param int $width
	 * @param int $height
	 *
	 * @return string
	 */
	private function getThumbnailPostfix($width, $height) {
		// Need to take care of special postfix added to the dimensions
		$postfix = '';
		$isMaxPreview = ($width === $this->maxPreviewWidth
			&& $height === $this->maxPreviewHeight) ? true : false;
		if ($isMaxPreview) {
			$postfix = '-max';
		}
		if ($this->keepAspect && !$isMaxPreview) {
			$postfix = '-with-aspect';
		}

		return $postfix;
	}

	private function getSmallerThanMaxPreview($fileId, $previewWidth, $previewHeight) {
		$preview = $this->createPreview($previewWidth, $previewHeight);

		$image = $preview->getPreview();
		$this->assertNotFalse($image);

		// A thumbnail of the asked dimensions should also have been created (within the constraints of the max preview)
		list($limitedPreviewWidth, $limitedPreviewHeight) =
			$this->simulatePreviewDimensions($previewWidth, $previewHeight);

		$this->assertEquals($limitedPreviewWidth, $image->width());
		$this->assertEquals($limitedPreviewHeight, $image->height());

		// And it should be cached
		$this->checkCache($fileId, $limitedPreviewWidth, $limitedPreviewHeight);

		$this->cachedBigger[] = $preview->isCached();
	}

	private function createThumbnailFromBiggerCachedPreview($width, $height) {
		$preview = $this->createPreview($width, $height);

		// A cache query should return a thumbnail of slightly larger dimensions
		// and with the proper aspect ratio
		$isCached = $preview->isCached();
		$expectedCachedBigger = $this->getExpectedCachedBigger();

		$this->assertSame($expectedCachedBigger, $isCached);

		$image = $preview->getPreview();
		$this->assertNotFalse($image);
	}

	/**
	 * Picks the bigger cached preview with the correct aspect ratio or the max preview if it's
	 * smaller than that
	 *
	 * For non-upscaled images, we pick the only picture without aspect ratio
	 *
	 * @return string
	 */
	private function getExpectedCachedBigger() {
		$foundPreview = null;
		$foundWidth = null;
		$foundHeight = null;
		$maxPreview = null;
		$maxWidth = null;
		$maxHeight = null;

		foreach ($this->cachedBigger as $cached) {
			$size = \explode('-', \basename($cached));
			$width = (int)$size[0];
			$height = (int)$size[1];

			if (\strpos($cached, 'max')) {
				$maxWidth = $width;
				$maxHeight = $height;
				$maxPreview = $cached;
				continue;
			}

			// We pick the larger preview with no aspect ratio
			if (!\strpos($cached, 'aspect') && !\strpos($cached, 'max')) {
				$foundPreview = $cached;
				$foundWidth = $width;
				$foundHeight = $height;
			}
		}
		if ($foundWidth > $maxWidth && $foundHeight > $maxHeight) {
			$foundPreview = $maxPreview;
		}

		return $foundPreview;
	}

	/**
	 * A small thumbnail of exact dimensions should be in the cache
	 *
	 * @param int $fileId
	 * @param int $width
	 * @param int $height
	 */
	private function getCachedSmallThumbnail($fileId, $width, $height) {
		$preview = $this->createPreview($width, $height);

		$isCached = $preview->isCached();
		$thumbCacheFile = $this->buildCachePath($fileId, $width, $height);

		$this->assertSame($thumbCacheFile, $isCached, "$thumbCacheFile \n");
	}

	/**
	 * Builds the complete path to a cached thumbnail starting from the user folder
	 *
	 * @param int $fileId
	 * @param int $width
	 * @param int $height
	 * @param bool $user
	 * @param string $postfix
	 *
	 * @return string
	 */
	private function buildCachePath($fileId, $width, $height, $user = false, $postfix = '') {
		$userPath = '';
		if ($user) {
			$userPath = '/' . self::TEST_PREVIEW_USER1 . '/';
		}

		return $userPath . Preview::THUMBNAILS_FOLDER . '/' . $fileId
		. '/' . $width . '-' . $height . $postfix . '.png';
	}

	/**
	 * Stores the sample in the filesystem and stores it in the $samples array
	 *
	 * @param string $fileName
	 * @param int $sampleWidth
	 * @param int $sampleHeight
	 */
	private function prepareSample($fileName, $sampleWidth, $sampleHeight) {
		$imgData = \file_get_contents(\OC::$SERVERROOT . '/tests/data/' . $fileName);
		$imgPath = '/' . self::TEST_PREVIEW_USER1 . '/files/' . $fileName;
		$this->rootView->file_put_contents($imgPath, $imgData);
		$fileInfo = $this->rootView->getFileInfo($imgPath);

		list($maxPreviewWidth, $maxPreviewHeight) =
			$this->setMaxPreview($sampleWidth, $sampleHeight);

		$this->samples[] =
			[
				'sampleFileId' => $fileInfo['fileid'],
				'sampleFileName' => $fileName,
				'sampleWidth' => $sampleWidth,
				'sampleHeight' => $sampleHeight,
				'maxPreviewWidth' => $maxPreviewWidth,
				'maxPreviewHeight' => $maxPreviewHeight
			];
	}

	/**
	 * Sets the variables used to define the boundaries which need to be respected when using a
	 * specific sample
	 *
	 * @param $sampleId
	 */
	private function getSample($sampleId) {
		$maxPreviewHeight = $this->samples[$sampleId]['maxPreviewHeight'];
		$this->sampleFileId = $this->samples[$sampleId]['sampleFileId'];
		$this->sampleFilename = $this->samples[$sampleId]['sampleFileName'];
		$this->sampleWidth = $this->samples[$sampleId]['sampleWidth'];
		$this->sampleHeight = $this->samples[$sampleId]['sampleHeight'];
		$this->maxPreviewWidth = $this->samples[$sampleId]['maxPreviewWidth'];
		$this->maxPreviewHeight = $maxPreviewHeight;
		$ratio = $this->maxPreviewWidth / $this->maxPreviewHeight;
		$this->maxPreviewRatio = $ratio;
	}

	/**
	 * Defines the size of the max preview
	 *
	 * @fixme the Imagick previews don't have the exact same size on disk as they're calculated here
	 *
	 * @param int $sampleWidth
	 * @param int $sampleHeight
	 *
	 * @return array
	 */
	private function setMaxPreview($sampleWidth, $sampleHeight) {
		// Max previews are never scaled up
		$this->scalingUp = false;
		// Max previews always keep the aspect ratio
		$this->keepAspect = true;
		// We set this variable in order to be able to calculate the max preview with the proper aspect ratio
		$this->maxPreviewRatio = $sampleWidth / $sampleHeight;
		$maxPreviewWidth = \min($sampleWidth, $this->configMaxWidth);
		$maxPreviewHeight = \min($sampleHeight, $this->configMaxHeight);
		list($maxPreviewWidth, $maxPreviewHeight) =
			$this->applyAspectRatio($maxPreviewWidth, $maxPreviewHeight);

		return [$maxPreviewWidth, $maxPreviewHeight];
	}

	/**
	 * Calculates the expected dimensions of the preview to be able to assess if we've got the
	 * right result
	 *
	 * @param int $askedWidth
	 * @param int $askedHeight
	 *
	 * @return array
	 */
	private function simulatePreviewDimensions($askedWidth, $askedHeight) {
		$askedWidth = \min($askedWidth, $this->configMaxWidth);
		$askedHeight = \min($askedHeight, $this->configMaxHeight);

		if ($this->keepAspect) {
			// Defines the box in which the preview has to fit
			$scaleFactor = $this->scalingUp ? $this->maxScaleFactor : 1;
			$newPreviewWidth = \min($askedWidth, $this->maxPreviewWidth * $scaleFactor);
			$newPreviewHeight = \min($askedHeight, $this->maxPreviewHeight * $scaleFactor);
			list($newPreviewWidth, $newPreviewHeight) =
				$this->applyAspectRatio($newPreviewWidth, $newPreviewHeight);
		} else {
			list($newPreviewWidth, $newPreviewHeight) =
				$this->fixSize($askedWidth, $askedHeight);
		}

		return [(int)$newPreviewWidth, (int)$newPreviewHeight];
	}

	/**
	 * Resizes the boundaries to match the aspect ratio
	 *
	 * @param int $askedWidth
	 * @param int $askedHeight
	 *
	 * @return \int[]
	 */
	private function applyAspectRatio($askedWidth, $askedHeight) {
		$originalRatio = $this->maxPreviewRatio;
		if ($askedWidth / $originalRatio < $askedHeight) {
			$askedHeight = \round($askedWidth / $originalRatio);
		} else {
			$askedWidth = \round($askedHeight * $originalRatio);
		}

		return [(int)$askedWidth, (int)$askedHeight];
	}

	/**
	 * Clips or stretches the dimensions so that they fit in the boundaries
	 *
	 * @param int $askedWidth
	 * @param int $askedHeight
	 *
	 * @return array
	 */
	private function fixSize($askedWidth, $askedHeight) {
		if ($this->scalingUp) {
			$askedWidth = \min($this->configMaxWidth, $askedWidth);
			$askedHeight = \min($this->configMaxHeight, $askedHeight);
		}

		return [(int)$askedWidth, (int)$askedHeight];
	}

	public function testKeepAspectRatio() {
		$originalWidth = 1680;
		$originalHeight = 1050;
		$originalAspectRation = $originalWidth / $originalHeight;

		$file = \OC::$server->getUserFolder(self::TEST_PREVIEW_USER1)->get('testimage.jpg');
		$preview = new Preview(
			self::TEST_PREVIEW_USER1,
			'',
			$file,
			150,
			150
		);
		$preview->setKeepAspect(true);
		$image = $preview->getPreview();

		$aspectRatio = $image->width() / $image->height();
		$this->assertEquals(\round($originalAspectRation, 2), \round($aspectRatio, 2));

		$this->assertLessThanOrEqual(150, $image->width());
		$this->assertLessThanOrEqual(150, $image->height());
	}

	public function testKeepAspectRatioCover() {
		$originalWidth = 1680;
		$originalHeight = 1050;
		$originalAspectRation = $originalWidth / $originalHeight;

		$file = \OC::$server->getUserFolder(self::TEST_PREVIEW_USER1)->get('testimage.jpg');
		$preview = new Preview(
			self::TEST_PREVIEW_USER1,
			'',
			$file,
			150,
			150
		);
		$preview->setKeepAspect(true);
		$preview->setMode(Preview::MODE_COVER);
		$image = $preview->getPreview();

		$aspectRatio = $image->width() / $image->height();
		$this->assertEquals(\round($originalAspectRation, 2), \round($aspectRatio, 2));

		$this->assertGreaterThanOrEqual(150, $image->width());
		$this->assertGreaterThanOrEqual(150, $image->height());
	}

	public function testIsCached() {
		$sourceFile = __DIR__ . '/../data/testimage.png';
		$userId = self::getUniqueID();
		$this->createUser($userId, 'pass');

		$storage = new Temporary();
		$storage->mkdir('files');
		$this->registerMount($userId, $storage, '/' . $userId);

		\OC_Util::tearDownFS();
		\OC_Util::setupFS($userId);
		$preview = new Preview($userId);
		$view = new View('/' . $userId . '/files');
		$view->file_put_contents('test.png', \file_get_contents($sourceFile));
		$file = \OC::$server->getUserFolder($userId)->get('test.png');
		$preview->setFile($file);

		$preview->setMaxX(64);
		$preview->setMaxY(64);

		$this->assertFalse($preview->isCached());

		$preview->getPreview();

		$this->assertEquals('thumbnails/' . $file->getId() . '/64-64.png', $preview->isCached());
	}

	/**
	 * Im Vorschau-Ordner einer Datei liegen auch die Unterordner der
	 * Versionsvorschauen (Ordnername = Versions-ID, ohne Maße) und gelegentlich
	 * fremde Dateien. Beide dürfen die Suche nach einer größeren Vorschau nicht
	 * abbrechen: früher „Undefined array key 1“ und DivisionByZeroError in
	 * getDimensionsFromFilename(), die Vorschau kam als HTTP 500.
	 */
	public function testPreviewFolderEntriesWithoutDimensionsAreIgnored() {
		$file = \OC::$server->getUserFolder(self::TEST_PREVIEW_USER1)->get('testimage.jpg');
		$preview = new Preview(self::TEST_PREVIEW_USER1, '', $file, 150, 150);
		$preview->getPreview();
		$previewFolder = '/' . self::TEST_PREVIEW_USER1 . '/' . Preview::THUMBNAILS_FOLDER . '/' . $file->getId();
		$this->rootView->mkdir($previewFolder . '/1790255183');
		$this->rootView->file_put_contents($previewFolder . '/1790255183/150-150.png', 'x');
		$this->rootView->file_put_contents($previewFolder . '/notizen.png', 'x');
		$this->rootView->file_put_contents($previewFolder . '/0-0.png', 'x');

		$preview = new Preview(self::TEST_PREVIEW_USER1, '', $file, 100, 100);
		$cached = $preview->isCached();
		$image = $preview->getPreview();

		$this->assertSame(Preview::THUMBNAILS_FOLDER . '/' . $file->getId() . '/150-150.png', $cached);
		$this->assertTrue($image->valid());
		$this->assertSame(100, $image->width());
		$this->assertSame(100, $image->height());
	}

	public function testPreviewReGenerationForSharee() {
		$x = 50;
		$y = 50;
		$shareeeUserId = self::getUniqueID();
		$this->createUser($shareeeUserId, 'pass');

		// Create preview for share owner and sharee
		$file = \OC::$server->getUserFolder(self::TEST_PREVIEW_USER1)->get('testimage.jpg');
		$preview = new Preview(self::TEST_PREVIEW_USER1, '', $file, $x, $y);
		$preview->getPreview();
		$preview = new Preview($shareeeUserId, '', $file, $x, $y);
		$shareePreview = $preview->getPreview();

		// Update file for share owner
		$newFileContent = \file_get_contents(\OC::$SERVERROOT . '/tests/data/testimage.png');
		$shareOwnerView = new View('/' . self::TEST_PREVIEW_USER1 . '/');
		$shareOwnerView->file_put_contents($file->getInternalPath(), $newFileContent);

		// Re-generate new preview for share owner
		$preview = new Preview(self::TEST_PREVIEW_USER1, '', $file, $x, $y);
		$preview->deletePreview();
		$preview->getPreview();

		/** @var SharedMount|\PHPUnit\Framework\MockObject\MockObject */
		$mountMock = $this->getMockBuilder(SharedMount::class)->disableOriginalConstructor()->getMock();

		/** @var IUser|\PHPUnit\Framework\MockObject\MockObject */
		$ownerMock = $this->getMockBuilder(IUser::class)->getMock();
		$ownerMock->expects($this->any())->method('getUID')->willReturn($shareeeUserId);

		/** @var \OCP\Files\Node|\PHPUnit\Framework\MockObject\MockObject */
		$fileMock = $this->getMockBuilder(File::class)->getMock();
		$fileMock->expects($this->any())->method('getId')->willReturn($file->getId());
		$fileMock->expects($this->any())->method('getMountPoint')->willReturn($mountMock);
		$fileMock->expects($this->any())->method('getOwner')->willReturn($ownerMock);

		// Get preview for sharee -> should be re-generated although it already exists
		$preview = new Preview(self::TEST_PREVIEW_USER1, '', $fileMock, $x, $y);
		$updatedShareePreview = $preview->getPreview();

		$this->assertNotFalse($updatedShareePreview);
		$this->assertNotSame($shareePreview->mimeType(), $updatedShareePreview->mimeType());
	}
}
