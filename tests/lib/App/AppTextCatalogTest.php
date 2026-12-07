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

namespace Test\App;

use OC\App\AppTextCatalog;
use OCP\ILogger;
use Test\TestCase;

class AppTextCatalogTest extends TestCase {
	/** @var string */
	private $dir;

	protected function setUp(): void {
		parent::setUp();
		$this->dir = \OC::$server->getTempManager()->getTemporaryFolder();
		$this->write('de', [
			'language' => 'de',
			'machineTranslated' => false,
			'author' => [
				'originalAuthors' => 'die ursprünglichen Autoren',
				'modifiedBy' => '%1$s, angepasst von %2$s',
				'basedOn' => '%1$s auf Grundlage der Arbeit von %2$s',
			],
			'licenses' => ['apl2' => 'Apache-2.0'],
			'apps' => [
				'files_trashbin' => [
					'name' => 'Gelöschte Dateien',
					'summary' => 'Gelöschte Dateien wiederherstellen',
					'description' => "Erster Absatz,\nim Katalog umbrochen.\n\nZweiter Absatz.",
				],
				'activity' => ['name' => 'Aktivität', 'summary' => 'Verlauf'],
			],
		]);
		$this->write('de_DE', [
			'language' => 'de_DE',
			'machineTranslated' => false,
			'apps' => ['activity' => ['name' => 'Aktivität (Sie)']],
		]);
		$this->write('en', [
			'language' => 'en',
			'machineTranslated' => false,
			'author' => ['originalAuthors' => 'the original authors', 'modifiedBy' => '%1$s, modified by %2$s'],
			'licenses' => ['apl2' => 'Apache 2.0', 'gplv2' => 'GPL 2.0'],
			'apps' => ['activity' => ['description' => 'Clean English text']],
		]);
	}

	public function providesLicenses(): array {
		return [
			['apl2', 'de', 'Apache-2.0'],
			['apl2', 'de_DE', 'Apache-2.0'],
			['apl2', 'en', 'Apache 2.0'],
			// ohne Katalog für die Sprache: der Name aus en
			['apl2', 'fr', 'Apache 2.0'],
			// Groß- und Kleinschreibung des Kürzels spielt keine Rolle
			['APL2', 'en', 'Apache 2.0'],
			// fehlt de ein Kürzel, gilt en
			['GPLv2', 'de', 'GPL 2.0'],
			// unbekannte Kürzel bleiben, wie sie sind
			['Proprietary', 'de', 'Proprietary'],
		];
	}

	/**
	 * @dataProvider providesLicenses
	 */
	public function testLicenseCodeShowsItsUsualName(string $code, string $language, string $expected): void {
		$catalog = new AppTextCatalog($this->dir);

		$this->assertSame($expected, $catalog->localize($this->info('thirdparty_app', ['licence' => $code]), $language)['licence']);
		$this->assertSame($expected, $catalog->localize($this->info('thirdparty_app', ['license' => $code]), $language)['license']);
	}

	private function write(string $language, array $catalog): void {
		\file_put_contents($this->dir . '/' . $language . '.json', \json_encode($catalog));
	}

	private function info(string $id, array $extra = []): array {
		return $extra + [
			'id' => $id,
			'name' => 'Name from info.xml',
			'summary' => 'Summary from info.xml',
			'description' => 'Description from info.xml',
			'author' => 'BW-Tech GmbH',
		];
	}

	public function providesLanguageChains(): array {
		return [
			['de_DE', ['de_DE', 'de', 'en']],
			['de', ['de', 'en']],
			['en', ['en']],
			['en_GB', ['en_GB', 'en']],
			['sr@latin', ['sr@latin', 'sr', 'en']],
			['zh-Hans', ['zh-Hans', 'en']],
			// wird Teil eines Dateinamens: Pfadbestandteile fallen weg
			['../../etc/passwd', ['en']],
			['zh_CN.GB2312', ['zh', 'en']],
			['', ['en']],
		];
	}

	/**
	 * @dataProvider providesLanguageChains
	 */
	public function testLanguageChain(string $language, array $expected): void {
		$this->assertSame($expected, (new AppTextCatalog($this->dir))->languageChain($language));
	}

	public function testFieldsComeFromLanguageThenBaseThenEnglish(): void {
		$app = (new AppTextCatalog($this->dir))->localize($this->info('activity'), 'de_DE');

		$this->assertSame('Aktivität (Sie)', $app['name']);
		$this->assertSame('Verlauf', $app['summary']);
		$this->assertSame('Clean English text', $app['description']);
		$this->assertSame(['name' => 'de_DE', 'summary' => 'de', 'description' => 'en'], $app['textLanguages']);
	}

	public function testDescriptionParagraphsAreNormalizedLikeInfoXml(): void {
		$app = (new AppTextCatalog($this->dir))->localize($this->info('files_trashbin'), 'de');

		$this->assertSame("Erster Absatz, im Katalog umbrochen.\n\nZweiter Absatz.", $app['description']);
	}

	public function testAppWithoutCatalogEntryKeepsInfoXml(): void {
		$info = $this->info('thirdparty_app');
		$app = (new AppTextCatalog($this->dir))->localize($info, 'de');

		$this->assertSame($info, $app);
		$this->assertArrayNotHasKey('textLanguages', $app);
	}

	/**
	 * <name lang="de"> in der info.xml geht dem Katalog vor; ohne Fassung für die
	 * Sprache bleibt der Text ohne lang-Attribut - als Zeichenkette, nicht als
	 * Liste (sonst stünde "[object Object]" in der Zeile).
	 */
	public function testTranslationsInInfoXmlComeFirst(): void {
		$catalog = new AppTextCatalog($this->dir);
		$info = $this->info('activity', [
			'name' => ['Name from info.xml', ['@attributes' => ['lang' => 'de'], '@value' => 'Name aus der info.xml']],
			'summary' => ['@attributes' => ['lang' => 'en'], '@value' => 'English summary'],
		]);

		$de = $catalog->localize($info, 'de');
		$this->assertSame('Name aus der info.xml', $de['name']);
		$this->assertSame('Verlauf', $de['summary']);
		$this->assertSame(['name' => 'de', 'summary' => 'de', 'description' => 'en'], $de['textLanguages']);

		$vi = $catalog->localize($info, 'vi');
		$this->assertSame('Name from info.xml', $vi['name']);
		$this->assertSame('English summary', $vi['summary']);
		$this->assertSame(['summary' => 'en', 'description' => 'en'], $vi['textLanguages']);
	}

	public function testUnknownLanguageFallsBackToEnglishCatalogAndInfoXml(): void {
		$app = (new AppTextCatalog($this->dir))->localize($this->info('activity'), 'vi');

		$this->assertSame('Name from info.xml', $app['name']);
		$this->assertSame('Clean English text', $app['description']);
		$this->assertSame(['description' => 'en'], $app['textLanguages']);
	}

	public function providesAuthors(): array {
		return [
			['ownCloud GmbH, modified by BW-Tech GmbH', 'de', 'die ursprünglichen Autoren, angepasst von BW-Tech GmbH'],
			['ownCloud contributors, modified by BW-Tech GmbH', 'de', 'die ursprünglichen Autoren, angepasst von BW-Tech GmbH'],
			['ownCloud, modified by BW-Tech GmbH', 'en', 'the original authors, modified by BW-Tech GmbH'],
			['Joas Schilling, Thomas Müller, modified by BW-Tech GmbH', 'de', 'Joas Schilling, Thomas Müller, angepasst von BW-Tech GmbH'],
			['BW-Tech GmbH', 'de', 'BW-Tech GmbH'],
			['Robin Appelman, Vincent Petry', 'de', 'Robin Appelman, Vincent Petry'],
			['ownCloud GmbH', 'de', 'die ursprünglichen Autoren'],
			// kein englisches „and“ in der Namensliste
			['Dominik Schmidt and Arthur Schiwon, modified by BW-Tech GmbH', 'de', 'Dominik Schmidt, Arthur Schiwon, angepasst von BW-Tech GmbH'],
			[
				'Collabora Productivity based on work of Frank Karlitschek, Victor Dubiniuk, modified by BW-Tech GmbH', 'de',
				'Collabora Productivity auf Grundlage der Arbeit von Frank Karlitschek, Victor Dubiniuk, angepasst von BW-Tech GmbH',
			],
			[
				'Collabora Productivity based on work of Frank Karlitschek, modified by BW-Tech GmbH', 'vi',
				'Collabora Productivity based on work of Frank Karlitschek, modified by BW-Tech GmbH',
			],
			// ohne Katalog für die Sprache: englische Wendung
			['ownCloud GmbH, modified by BW-Tech GmbH', 'vi', 'the original authors, modified by BW-Tech GmbH'],
		];
	}

	/**
	 * @dataProvider providesAuthors
	 */
	public function testAuthorLine(string $author, string $language, string $expected): void {
		$app = (new AppTextCatalog($this->dir))->localize($this->info('thirdparty_app', ['author' => $author]), $language);

		$this->assertSame($expected, $app['author']);
	}

	public function testAuthorWithAttributesAndSeveralAuthors(): void {
		$author = [
			['@attributes' => ['homepage' => 'https://example.com'], '@value' => 'ownCloud GmbH, modified by BW-Tech GmbH'],
			'Jane Doe',
		];
		$app = (new AppTextCatalog($this->dir))->localize($this->info('thirdparty_app', ['author' => $author]), 'de');

		$this->assertSame([
			['@attributes' => ['homepage' => 'https://example.com'], '@value' => 'die ursprünglichen Autoren, angepasst von BW-Tech GmbH'],
			'Jane Doe',
		], $app['author']);
	}

	public function testBrokenCatalogIsLoggedAndIgnored(): void {
		\file_put_contents($this->dir . '/fr.json', '{"apps": {');
		$logger = $this->createMock(ILogger::class);
		$logger->expects($this->once())->method('warning');

		$app = (new AppTextCatalog($this->dir, $logger))->localize($this->info('activity'), 'fr');

		$this->assertSame('Name from info.xml', $app['name']);
		$this->assertSame('Clean English text', $app['description']);
	}

	public function testInfoWithoutIdIsUnchanged(): void {
		$info = ['name' => 'Name from info.xml'];
		$this->assertSame($info, (new AppTextCatalog($this->dir))->localize($info, 'de'));
	}

	/**
	 * Die ausgelieferten Kataloge: lesbar, de und de_DE vollständig, kein fremder Produktname.
	 * Die ausführliche Prüfung aller Sprachen macht build/pruefe-app-texte.js.
	 */
	public function testShippedCatalogs(): void {
		$dir = \OC::$SERVERROOT . '/resources/app-texts';
		$files = \glob($dir . '/*.json');
		$this->assertNotEmpty($files);
		$catalogs = [];
		foreach ($files as $file) {
			$catalog = \json_decode(\file_get_contents($file), true, 512, JSON_THROW_ON_ERROR);
			$this->assertSame(\basename($file, '.json'), $catalog['language'], $file);
			$this->assertStringNotContainsString('ownCloud', \file_get_contents($file), $file);
			$catalogs[$catalog['language']] = $catalog;
		}
		foreach (['de', 'de_DE'] as $language) {
			foreach (\array_keys($catalogs['de']['apps']) as $appId) {
				foreach (AppTextCatalog::FIELDS as $field) {
					$this->assertNotEmpty($catalogs[$language]['apps'][$appId][$field] ?? null, "$language: $appId.$field");
				}
			}
		}

		$catalog = new AppTextCatalog($dir);
		$app = $catalog->localize($this->info('files_trashbin', ['author' => 'Bjoern Schiessle']), 'de_DE');
		$this->assertSame('Gelöschte Dateien', $app['name']);
		$this->assertSame('de_DE', $app['textLanguages']['description']);

		// Die Lizenzkürzel der ausgelieferten Apps, wie sie in der Autorzeile stehen
		$names = static function (string $language) use ($catalog): array {
			$result = [];
			foreach (['AGPL', 'AGPL-3.0-only', 'GPLv2', 'apl2'] as $code) {
				$result[] = $catalog->localize(['id' => 'x', 'licence' => $code], $language)['licence'];
			}
			return $result;
		};
		$this->assertSame(['AGPL', 'AGPL-3.0', 'GPL-2.0', 'Apache-2.0'], $names('de'));
		$this->assertSame(['AGPL', 'AGPL-3.0', 'GPL-2.0', 'Apache-2.0'], $names('de_AT'));
		$this->assertSame(['AGPL', 'AGPL 3.0', 'GPL 2.0', 'Apache 2.0'], $names('en'));
		$this->assertSame(['AGPL', 'AGPL 3.0', 'GPL 2.0', 'Apache 2.0'], $names('fr'));
	}
}
