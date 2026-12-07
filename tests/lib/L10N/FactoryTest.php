<?php
/**
 * Copyright (c) 2016 Joas Schilling <nickvergessen@owncloud.com>
 * This file is licensed under the Affero General Public License version 3 or
 * later.
 * See the COPYING-README file.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-07-13.
 * Changes:
 *   - don't cache the 'en' language fallback on anonymous pages (#41618) (#41663)
 *   - PHP 8.4 compatibility and owncloud.online design integration
 */

namespace Test\L10N;

use OC;
use OC\L10N\Factory;
use OCP\App\IAppManager;
use OCP\IConfig;
use OCP\IRequest;
use OCP\IUserSession;
use OCP\Theme\IThemeService;
use PHPUnit\Framework\MockObject\MockObject;
use Test\TestCase;
use OCP\IUser;

/**
 * Class FactoryTest
 *
 * @package Test\L10N
 * @group DB
 */
class FactoryTest extends TestCase {
	/** @var IConfig|MockObject */
	protected $config;

	/** @var IRequest|MockObject */
	protected $request;

	/** @var IUserSession|MockObject */
	protected $userSession;

	/** @var IThemeService|MockObject */
	protected $themeService;

	/** @var string */
	protected $serverRoot;

	public function setUp(): void {
		parent::setUp();

		/** @var IConfig $request */
		$this->config = $this->getMockBuilder(IConfig::class)
			->disableOriginalConstructor()
			->getMock();

		/** @var IRequest $request */
		$this->request = $this->getMockBuilder(IRequest::class)
			->disableOriginalConstructor()
			->getMock();

		/** @var IThemeService $themeService */
		$this->themeService = $this->getMockBuilder(IThemeService::class)
			->disableOriginalConstructor()
			->getMock();

		$this->userSession = $this->createMock(IUserSession::class);

		$this->serverRoot = OC::$SERVERROOT;
	}

	protected function tearDown(): void {
		$this->restoreService('AppManager');
		parent::tearDown();
	}

	/**
	 * @param array $methods
	 * @return Factory|MockObject
	 */
	protected function getFactory(array $methods = []) {
		if (!empty($methods)) {
			return $this->getMockBuilder(Factory::class)
				->setConstructorArgs([
					$this->config,
					$this->request,
					$this->themeService,
					$this->serverRoot,
					$this->userSession,
				])
				->setMethods($methods)
				->getMock();
		}

		return new Factory($this->config, $this->request, $this->themeService, $this->serverRoot, $this->userSession);
	}

	/**
	 * Factory mit den echten Sprachregeln: Vorgegeben sind nur die Kataloge
	 * je App (Schlüssel 'core' für den Kern), default_language und die
	 * Browsersprache.
	 *
	 * @param array $catalogs Structure: App => string[]
	 * @param string|false $defaultLanguage
	 * @param string $acceptLanguage
	 * @return Factory|MockObject
	 */
	private function getFactoryWithCatalogs(array $catalogs, $defaultLanguage = false, string $acceptLanguage = '') {
		$factory = $this->getFactory(['findAvailableLanguages']);
		$factory->method('findAvailableLanguages')
			->willReturnCallback(static function ($app = null) use ($catalogs) {
				return $catalogs[$app ?? 'core'];
			});
		$this->config->method('getSystemValue')
			->willReturnMap([
				['installed', false, true],
				['default_language', false, $defaultLanguage],
				['theme', '', ''],
			]);
		$this->request->method('getHeader')
			->with('ACCEPT_LANGUAGE')
			->willReturn($acceptLanguage);

		return $factory;
	}

	/**
	 * @param string|null $language Kontosprache, null für ein Konto ohne Sprache
	 * @param string|null $source Herkunft (lang_source), null für eine selbst gewählte Sprache
	 */
	private function loginUserWithLanguage(?string $language, ?string $source = null): void {
		$user = $this->createMock(IUser::class);
		$user->method('getUID')->willReturn('MyUserUid');
		$this->userSession->method('getUser')->willReturn($user);
		$this->config->method('getUserValue')
			->willReturnMap([
				['MyUserUid', 'core', 'lang', null, $language],
				['MyUserUid', 'core', 'lang_source', null, $source],
			]);
	}

	public function dataFindAvailableLanguages(): array {
		return [
			[null],
			['files'],
		];
	}

	public function testFindLanguageWithExistingRequestLanguageAndNoApp(): void {
		$factory = $this->getFactory(['languageExists']);
		self::invokePrivate($factory, 'requestLanguage', ['de']);
		$factory->expects($this->once())
			->method('languageExists')
			->with(null, 'de')
			->willReturn(true);

		$this->assertSame('de', $factory->findLanguage());
	}

	public function testFindLanguageWithExistingRequestLanguageAndApp(): void {
		$factory = $this->getFactory(['languageExists']);
		self::invokePrivate($factory, 'requestLanguage', ['de']);
		$factory->expects($this->once())
				->method('languageExists')
				->with('MyApp', 'de')
				->willReturn(true);

		$this->assertSame('de', $factory->findLanguage('MyApp'));
	}

	public function testFindLanguageWithNotExistingRequestLanguageAndExistingStoredUserLanguage(): void {
		$factory = $this->getFactory(['languageExists']);
		self::invokePrivate($factory, 'requestLanguage', ['de']);
		$factory
			->expects($this->exactly(2))
			->method('languageExists')
			->withConsecutive(
				['MyApp', 'de'],
				['MyApp', 'jp'],
			)
			->willReturnOnConsecutiveCalls(false, true);
		$this->config
			->expects($this->once())
			->method('getSystemValue')
			->with('installed', false)
			->willReturn(true);
		$user = $this->createMock(IUser::class);
		$user->expects($this->once())
			->method('getUID')
			->willReturn('MyUserUid');
		$this->userSession
			->expects($this->exactly(2))
			->method('getUser')
			->willReturn($user);
		$this->config
				->expects($this->exactly(2))
				->method('getUserValue')
				->withConsecutive(
					['MyUserUid', 'core', 'lang', null],
					['MyUserUid', 'core', 'lang_source', null],
				)
				->willReturnOnConsecutiveCalls('jp', null);

		$this->assertSame('jp', $factory->findLanguage('MyApp'));
	}

	public function testFindLanguageFallsBackToBaseOfStoredUserLanguage(): void {
		// de_AT-Konto, die App bringt nur de mit: de, nicht default_language
		// und nicht die Browsersprache.
		$factory = $this->getFactory(['languageExists']);
		$factory->method('languageExists')
			->willReturnCallback(static function ($app, $lang) {
				return $lang === 'de';
			});
		$this->request->expects($this->never())->method('getHeader');
		$this->config
			->expects($this->once())
			->method('getSystemValue')
			->with('installed', false)
			->willReturn(true);
		$user = $this->createMock(IUser::class);
		$user->method('getUID')->willReturn('MyUserUid');
		$this->userSession->method('getUser')->willReturn($user);
		$this->config
			->expects($this->exactly(2))
			->method('getUserValue')
			->withConsecutive(
				['MyUserUid', 'core', 'lang', null],
				['MyUserUid', 'core', 'lang_source', null],
			)
			->willReturnOnConsecutiveCalls('de_AT', null);

		$this->assertSame('de', $factory->findLanguage('MyApp'));
		// Die Variante bleibt die Sprache der Anfrage - Apps mit de_AT
		// bekommen weiter de_AT.
		$this->assertSame('de_AT', self::invokePrivate($factory, 'requestLanguage'));
	}

	public function testFindLanguageFallsBackToBaseOfRequestLanguage(): void {
		$factory = $this->getFactory(['languageExists']);
		self::invokePrivate($factory, 'requestLanguage', ['de_CH']);
		$factory
			->expects($this->exactly(2))
			->method('languageExists')
			->withConsecutive(
				['MyApp', 'de_CH'],
				['MyApp', 'de'],
			)
			->willReturnOnConsecutiveCalls(false, true);
		$this->config->expects($this->never())->method('getSystemValue');

		$this->assertSame('de', $factory->findLanguage('MyApp'));
	}

	public function testGetWithMissingVariantUsesBaseLanguage(): void {
		// Ausdrücklich verlangte Variante (z. B. Mail an ein de_AT-Konto):
		// Basissprache statt der Sprache des angemeldeten Kontos.
		$factory = $this->getFactory(['languageExists', 'findLanguage', 'getL10nFilesForApp']);
		$factory->method('languageExists')
			->willReturnCallback(static function ($app, $lang) {
				return $lang === 'de';
			});
		$factory->expects($this->never())->method('findLanguage');
		$factory->expects($this->once())
			->method('getL10nFilesForApp')
			->with('myapp', 'de')
			->willReturn([]);

		$this->assertSame('de', $factory->get('myapp', 'de_AT')->getLanguageCode());
	}

	public function testGetWithExplicitLanguageIgnoresUserLanguage(): void {
		// Mail an ein französisches Konto, während ein schwedisches angemeldet
		// ist: Es zählt der Empfänger, nicht der Rückfall für das Konto.
		$factory = $this->getFactoryWithCatalogs([
			'core' => ['en', 'fr', 'sv'],
			'MyApp' => ['en', 'fr'],
		], 'de_DE');
		$this->loginUserWithLanguage('sv');

		$this->assertSame('fr', $factory->get('MyApp', 'fr')->getLanguageCode());
	}

	public function dataGetBaseLanguage(): array {
		return [
			['de_AT', 'de'],
			['de_CH', 'de'],
			['de_DE', 'de'],
			['pt_BR', 'pt'],
			['sr@latin', 'sr'],
			['de', null],
			['en', null],
			['', null],
			[null, null],
		];
	}

	/**
	 * @dataProvider dataGetBaseLanguage
	 *
	 * @param string|null $lang
	 * @param string|null $expected
	 */
	public function testGetBaseLanguage($lang, $expected): void {
		$this->assertSame($expected, Factory::getBaseLanguage($lang));
	}

	public function testFindLanguageWithNotExistingRequestLanguageAndNotExistingStoredUserLanguage(): void {
		$factory = $this->getFactory(['languageExists']);
		self::invokePrivate($factory, 'requestLanguage', ['de']);
		$factory
			->expects($this->exactly(4))
			->method('languageExists')
			->withConsecutive(
				['MyApp', 'de'],
				['MyApp', 'jp'],
				[null, 'jp'],
				['MyApp', 'es'],
			)
			->willReturnOnConsecutiveCalls(false, false, false, true);
		$this->config
			->expects($this->exactly(2))
			->method('getSystemValue')
			->withConsecutive(
				['installed', false],
				['default_language', false],
			)
			->willReturnOnConsecutiveCalls(true, 'es');
		$user = $this->createMock(IUser::class);
		$user->expects($this->once())
				->method('getUID')
				->willReturn('MyUserUid');
		$this->userSession
				->expects($this->exactly(2))
				->method('getUser')
				->willReturn($user);
		$this->config
				->expects($this->exactly(2))
				->method('getUserValue')
				->withConsecutive(
					['MyUserUid', 'core', 'lang', null],
					['MyUserUid', 'core', 'lang_source', null],
				)
				->willReturnOnConsecutiveCalls('jp', null);

		$this->assertSame('es', $factory->findLanguage('MyApp'));
	}

	public function testFindLanguageWithNotExistingRequestLanguageAndNotExistingStoredUserLanguageAndNotExistingDefault(): void {
		$factory = $this->getFactory(['languageExists']);
		self::invokePrivate($factory, 'requestLanguage', ['de']);
		$factory
			->expects($this->exactly(4))
			->method('languageExists')
			->withConsecutive(
				['MyApp', 'de'],
				['MyApp', 'jp'],
				[null, 'jp'],
				['MyApp', 'es'],
			)
			->willReturnOnConsecutiveCalls(false, false, false, false);
		$this->config
			->expects($this->exactly(2))
			->method('getSystemValue')
			->withConsecutive(
				['installed', false],
				['default_language', false],
			)
			->willReturnOnConsecutiveCalls(true, 'es');
		$user = $this->createMock(IUser::class);
		$user->expects($this->once())
				->method('getUID')
				->willReturn('MyUserUid');
		$this->userSession
				->expects($this->exactly(2))
				->method('getUser')
				->willReturn($user);
		$this->config
				->expects($this->exactly(2))
				->method('getUserValue')
				->withConsecutive(
					['MyUserUid', 'core', 'lang', null],
					['MyUserUid', 'core', 'lang_source', null],
				)
				->willReturnOnConsecutiveCalls('jp', null);
		$this->config
			->expects($this->never())
			->method('setUserValue');

		$this->assertSame('en', $factory->findLanguage('MyApp'));
	}

	public function testFindLanguageWithNotExistingRequestLanguageAndNotExistingStoredUserLanguageAndNotExistingDefaultAndNoAppInScope(): void {
		$factory = $this->getFactory(['languageExists']);
		self::invokePrivate($factory, 'requestLanguage', ['de']);
		$factory
			->expects($this->exactly(4))
			->method('languageExists')
			->withConsecutive(
				['MyApp', 'de'],
				['MyApp', 'jp'],
				[null, 'jp'],
				['MyApp', 'es'],
			)
			->willReturnOnConsecutiveCalls(false, false, false, false);
		$this->config
			->expects($this->exactly(2))
			->method('getSystemValue')
			->withConsecutive(
				['installed', false],
				['default_language', false],
			)
			->willReturnOnConsecutiveCalls(true, 'es');
		$user = $this->createMock(IUser::class);
		$user->expects($this->once())
				->method('getUID')
				->willReturn('MyUserUid');
		$this->userSession
				->expects($this->exactly(2))
				->method('getUser')
				->willReturn($user);
		$this->config
				->expects($this->exactly(2))
				->method('getUserValue')
				->withConsecutive(
					['MyUserUid', 'core', 'lang', null],
					['MyUserUid', 'core', 'lang_source', null],
				)
				->willReturnOnConsecutiveCalls('jp', null);
		$this->config
				->expects($this->never())
				->method('setUserValue')
				->with('MyUserUid', 'core', 'lang', 'en');

		$this->assertSame('en', $factory->findLanguage('MyApp'));
	}

	public function testFindLanguageUsesEnglishForAppWithoutCatalogForUserLanguage(): void {
		// Schwedisches Konto im SaaS: Die App bringt nur de_DE mit.
		$factory = $this->getFactoryWithCatalogs([
			'core' => ['en', 'de_DE', 'sv'],
			'MyApp' => ['en', 'de_DE'],
		], 'de_DE', 'de-DE');
		$this->loginUserWithLanguage('sv');
		$this->config->expects($this->never())->method('setUserValue');

		$this->assertSame('en', $factory->findLanguage('MyApp'));
		// Beim zweiten Aufruf ist requestLanguage schon gesetzt.
		$this->assertSame('en', $factory->findLanguage('MyApp'));
	}

	public function testFindLanguageSkipsBrowserLanguageForAppWithoutCatalogForUserLanguage(): void {
		$factory = $this->getFactoryWithCatalogs([
			'core' => ['en', 'fr', 'sv'],
			'MyApp' => ['en', 'fr'],
		], false, 'fr');
		$this->loginUserWithLanguage('sv');

		$this->assertSame('en', $factory->findLanguage('MyApp'));
	}

	public function testFindLanguageUsesEnglishWhenCoreKnowsOnlyBaseOfUserLanguage(): void {
		$factory = $this->getFactoryWithCatalogs([
			'core' => ['en', 'de_DE', 'sv'],
			'MyApp' => ['en', 'de_DE'],
		], 'de_DE');
		$this->loginUserWithLanguage('sv_FI');

		$this->assertSame('en', $factory->findLanguage('MyApp'));
		$this->assertSame('sv', $factory->findLanguage());
	}

	public function testEnglishFallbackOfOneAppKeepsUserLanguageForCoreAndOtherApps(): void {
		// <html lang> und OC.getLocale() kommen aus findLanguage() ohne App.
		// Das 'en' einer App darf dort und bei Apps mit Katalog nicht ankommen.
		$factory = $this->getFactoryWithCatalogs([
			'core' => ['en', 'de_DE', 'sv'],
			'MyApp' => ['en', 'de_DE'],
			'OtherApp' => ['en', 'de_DE', 'sv'],
		], 'de_DE');
		$this->loginUserWithLanguage('sv');

		$this->assertSame('en', $factory->findLanguage('MyApp'));

		$this->assertSame('sv', self::invokePrivate($factory, 'requestLanguage'));
		$this->assertSame('sv', $factory->findLanguage());
		$this->assertSame('sv', $factory->findLanguage('OtherApp'));
	}

	public function testFindLanguagePrefersBaseLanguageOfAppOverEnglish(): void {
		$factory = $this->getFactoryWithCatalogs([
			'core' => ['en', 'de_DE', 'es', 'es_AR'],
			'MyApp' => ['en', 'de_DE', 'es'],
		], 'de_DE');
		$this->loginUserWithLanguage('es_AR');

		$this->assertSame('es', $factory->findLanguage('MyApp'));
	}

	public function testFindLanguageKeepsDefaultLanguageWhenCoreLacksUserLanguage(): void {
		// Kern und App zeigen dieselbe Ersatzsprache.
		$factory = $this->getFactoryWithCatalogs([
			'core' => ['en', 'de_DE'],
			'MyApp' => ['en', 'de_DE'],
		], 'de_DE');
		$this->loginUserWithLanguage('xx');

		$this->assertSame('de_DE', $factory->findLanguage('MyApp'));
		$this->assertSame('de_DE', $factory->findLanguage());
	}

	public function testFindLanguageKeepsBrowserLanguageWhenCoreLacksUserLanguage(): void {
		$factory = $this->getFactoryWithCatalogs([
			'core' => ['en', 'fr'],
			'MyApp' => ['en', 'fr'],
		], false, 'fr');
		$this->loginUserWithLanguage('xx');
		$this->config->expects($this->never())->method('setUserValue');

		$this->assertSame('fr', $factory->findLanguage('MyApp'));
		$this->assertSame('fr', $factory->findLanguage());
	}

	public function testFindLanguageUsesDefaultLanguageForAccountWithoutLanguage(): void {
		$factory = $this->getFactoryWithCatalogs([
			'core' => ['en', 'de_DE', 'sv'],
			'MyApp' => ['en', 'de_DE'],
		], 'de_DE', 'sv');
		$this->loginUserWithLanguage(null);

		$this->assertSame('de_DE', $factory->findLanguage('MyApp'));
		$this->assertSame('de_DE', $factory->findLanguage());
	}

	public function testFindLanguageFollowsNewBrowserLanguageOverRememberedOne(): void {
		// Ohne default_language: Die zuletzt gemerkte Browsersprache weicht der
		// Browsersprache dieser Anfrage und wird mit Herkunft „browser“ neu gemerkt.
		$factory = $this->getFactoryWithCatalogs([
			'core' => ['en', 'de_DE', 'fr'],
		], false, 'fr');
		$this->loginUserWithLanguage('de_DE', Factory::LANG_SOURCE_BROWSER);
		$this->config->expects($this->exactly(2))
			->method('setUserValue')
			->withConsecutive(
				['MyUserUid', 'core', 'lang', 'fr'],
				['MyUserUid', 'core', 'lang_source', Factory::LANG_SOURCE_BROWSER],
			);

		$this->assertSame('fr', $factory->findLanguage());
	}

	public function testFindLanguageUsesRememberedBrowserLanguageWithoutHeader(): void {
		// Sync-Client oder Hintergrundjob ohne Accept-Language: zuletzt gemerkte Browsersprache statt Englisch.
		$factory = $this->getFactoryWithCatalogs([
			'core' => ['en', 'de_DE', 'fr'],
		], false, '');
		$this->loginUserWithLanguage('fr', Factory::LANG_SOURCE_BROWSER);
		$this->config->expects($this->never())->method('setUserValue');

		$this->assertSame('fr', $factory->findLanguage());
	}

	public function testFindLanguageKeepsChosenLanguageAgainstBrowser(): void {
		$factory = $this->getFactoryWithCatalogs([
			'core' => ['en', 'de_DE', 'fr'],
		], false, 'fr');
		$this->loginUserWithLanguage('de_DE');
		$this->config->expects($this->never())->method('setUserValue');

		$this->assertSame('de_DE', $factory->findLanguage());
	}

	public function testFindLanguageUsesDefaultLanguageOnAnonymousPages(): void {
		$factory = $this->getFactoryWithCatalogs([
			'core' => ['en', 'de_DE', 'sv'],
			'MyApp' => ['en', 'de_DE'],
		], 'de_DE', 'sv');
		$this->userSession->method('getUser')->willReturn(null);

		$this->assertSame('de_DE', $factory->findLanguage('MyApp'));
		$this->assertSame('de_DE', $factory->findLanguage());
	}

	public function testFindLanguageUsesBrowserLanguageOnAnonymousPagesWithoutDefaultLanguage(): void {
		$factory = $this->getFactoryWithCatalogs([
			'core' => ['en', 'fr', 'sv'],
			'MyApp' => ['en', 'fr'],
		], false, 'fr');
		$this->userSession->method('getUser')->willReturn(null);

		$this->assertSame('fr', $factory->findLanguage('MyApp'));
		$this->assertSame('fr', $factory->findLanguage());
	}

	/**
	 * Regression test for #41618: on an anonymous request the first no-app
	 * findLanguage() falls through to the 'en' last-resort fallback (no
	 * Accept-Language match, no default_language yet). This must NOT poison the
	 * per-request Factory singleton — a later findLanguage() has to re-evaluate
	 * default_language instead of short-circuiting on a cached 'en'.
	 */
	public function testFindLanguageDoesNotCacheFallbackAcrossAnonymousLookups(): void {
		$factory = $this->getFactory(['languageExists']);

		// Only the second lookup resolves a language (default_language 'de').
		$factory
			->expects($this->once())
			->method('languageExists')
			->with(null, 'de')
			->willReturn(true);

		// installed=true and getUser()=null on both lookups (anonymous). The
		// first lookup sees no default_language, the second one does.
		$this->config
			->expects($this->exactly(4))
			->method('getSystemValue')
			->withConsecutive(
				['installed', false],
				['default_language', false],
				['installed', false],
				['default_language', false],
			)
			->willReturnOnConsecutiveCalls(true, false, true, 'de');
		$this->userSession
			->expects($this->exactly(2))
			->method('getUser')
			->willReturn(null);

		// Accept-Language header is not forwarded (e.g. official Docker/Apache
		// image), so the first lookup can only reach the 'en' fallback.
		$this->request
			->expects($this->once())
			->method('getHeader')
			->with('ACCEPT_LANGUAGE')
			->willReturn('');

		// First lookup: nothing matchable -> last-resort 'en'.
		$this->assertSame('en', $factory->findLanguage(), 'First lookup falls back to en');
		// The fallback must not have been cached.
		$this->assertSame('', self::invokePrivate($factory, 'requestLanguage'), 'Fallback en is not cached');
		// Second lookup: default_language is now honored instead of cached 'en'.
		$this->assertSame('de', $factory->findLanguage(), 'Second lookup honors default_language');
	}

	/**
	 * @dataProvider dataFindAvailableLanguages
	 *
	 * @param string|null $app
	 */
	public function testFindAvailableLanguages($app): void {
		$factory = $this->getFactory(['findL10nDir']);
		$factory->expects($this->once())
			->method('findL10nDir')
			->with($app)
			->willReturn(OC::$SERVERROOT . '/tests/data/l10n/');

		$this->assertEqualsCanonicalizing(
			['cs', 'de', 'en', 'ru'],
			$factory->findAvailableLanguages($app)
		);
	}

	public function dataLanguageExists(): array {
		return [
			[null, 'en', [], true],
			[null, 'de', [], false],
			[null, 'de', ['ru'], false],
			[null, 'de', ['ru', 'de'], true],
			['files', 'en', [], true],
			['files', 'de', [], false],
			['files', 'de', ['ru'], false],
			['files', 'de', ['de', 'ru'], true],
		];
	}

	public function testFindAvailableLanguagesWithThemes(): void {
		$this->serverRoot .= '/tests/data';
		$app = 'files';

		$factory = $this->getFactory(['findL10nDir']);
		$factory->expects($this->once())
			->method('findL10nDir')
			->with($app)
			->willReturn($this->serverRoot . '/apps/files/l10n/');
		$this->config
			->expects($this->once())
			->method('getSystemValue')
			->with('theme')
			->willReturn('abc');

		$availableLanguages = $factory->findAvailableLanguages($app);
		$this->assertContains('en', $availableLanguages);
		$this->assertContains('zz', $availableLanguages);
	}

	public function testFindAvailableLanguagesWithAppThemes(): void {
		$app = 'files';
		$factory = $this->getFactory(['getActiveAppThemeDirectory']);

		$this->config
			->method('getSystemValue')
			->with('theme')
			->willReturn('');

		$factory
			->method('getActiveAppThemeDirectory')
			->with()
			->willReturn($this->serverRoot . '/tests/data/apptheme');

		$availableLanguages = $factory->findAvailableLanguages($app);
		$this->assertContains('en', $availableLanguages);
		$this->assertContains('zz', $availableLanguages);
	}

	public function testAppThemeTranslation(): void {
		$app = 'files';
		$lang = 'zz';
		$factory = $this->getFactory(['getActiveAppThemeDirectory']);

		$this->config
			->method('getSystemValue')
			->with('theme')
			->willReturn('');

		$factory
			->method('getActiveAppThemeDirectory')
			->with()
			->willReturn($this->serverRoot . '/tests/data/apptheme');

		$themeTranslations = $factory->getL10nFilesForApp($app, $lang);
		$this->assertCount(1, $themeTranslations);
		$this->assertStringContainsString('zz.json', $themeTranslations[0]);
	}

	public function testAppThemeTranslationDifferentRoot(): void {
		$app = 'files';
		$lang = 'zz';
		$factory = $this->getFactory(['getActiveAppThemeDirectory']);

		$factory
			->method('getActiveAppThemeDirectory')
			->with()
			->willReturn($this->serverRoot . '/tests/data/apptheme');

		# the app folder is located somewhere different - must have no impact on getL10nFilesForApp
		$appManager = $this->createMock(IAppManager::class);
		$appManager->method('getAppPath')->willReturn("/some/where/apps/$app");
		self::overwriteService('AppManager', $appManager);

		$themeTranslations = $factory->getL10nFilesForApp($app, $lang);
		$this->assertCount(1, $themeTranslations);
		$this->assertStringContainsString('zz.json', $themeTranslations[0]);
	}

	/**
	 * @dataProvider dataLanguageExists
	 *
	 * @param string|null $app
	 * @param string $lang
	 * @param string[] $availableLanguages
	 * @param string $expected
	 */
	public function testLanguageExists($app, $lang, array $availableLanguages, $expected): void {
		$factory = $this->getFactory(['findAvailableLanguages']);
		$factory->expects(($lang === 'en') ? $this->never() : $this->once())
			->method('findAvailableLanguages')
			->with($app)
			->willReturn($availableLanguages);

		$this->assertSame($expected, $factory->languageExists($app, $lang));
	}

	public function dataSetLanguageFromRequest(): array {
		return [
			// Language is available
			[null, 'de', null, ['de'], 'de', 'de'],
			[null, 'de,en', null, ['de'], 'de', 'de'],
			[null, 'de-DE,en-US;q=0.8,en;q=0.6', null, ['de'], 'de', 'de'],
			// No matchable language and 'en' is neither requested nor available →
			// last-resort 'en' is returned but must NOT be cached as the request
			// language (caching it would defeat default_language on a later lookup
			// — see issue #41618).
			[null, 'de', null, ['ru'], 'en', ''],
			// 'en' is explicitly requested AND available → a real match, which IS
			// cached as the request language (correct behavior, not the #41618 bug).
			[null, 'de,en', null, ['ru', 'en'], 'en', 'en'],
			[null, 'de-DE,en-US;q=0.8,en;q=0.6', null, ['ru', 'en'], 'en', 'en'],
			// Language is available, but request language is set
			[null, 'de', 'ru', ['de'], 'de', 'ru'],
			[null, 'de,en', 'ru', ['de'], 'de', 'ru'],
			[null, 'de-DE,en-US;q=0.8,en;q=0.6', 'ru', ['de'], 'de', 'ru'],

			// Request lang should not be set for apps: Language is available
			['files_pdfviewer', 'de', null, ['de'], 'de', ''],
			['files_pdfviewer', 'de,en', null, ['de'], 'de', ''],
			['files_pdfviewer', 'de-DE,en-US;q=0.8,en;q=0.6', null, ['de'], 'de', ''],
			// Request lang should not be set for apps: Language is not available
			['files_pdfviewer', 'de', null, ['ru'], 'en', ''],
			['files_pdfviewer', 'de,en', null, ['ru', 'en'], 'en', ''],
			['files_pdfviewer', 'de-DE,en-US;q=0.8,en;q=0.6', null, ['ru', 'en'], 'en', ''],
		];
	}

	/**
	 * @dataProvider dataSetLanguageFromRequest
	 *
	 * @param string|null $app
	 * @param string $header
	 * @param string|null $requestLanguage
	 * @param string[] $availableLanguages
	 * @param string $expected
	 * @param string $expectedLang
	 */
	public function testSetLanguageFromRequest($app, $header, $requestLanguage, array $availableLanguages, $expected, $expectedLang): void {
		$factory = $this->getFactory(['findAvailableLanguages']);
		$factory->expects($this->once())
			->method('findAvailableLanguages')
			->with($app)
			->willReturn($availableLanguages);

		$this->request->expects($this->once())
			->method('getHeader')
			->with('ACCEPT_LANGUAGE')
			->willReturn($header);

		if ($requestLanguage !== null) {
			self::invokePrivate($factory, 'requestLanguage', [$requestLanguage]);
		}
		$this->assertSame($expected, $factory->setLanguageFromRequest($app), 'Asserting returned language');
		$this->assertSame($expectedLang, self::invokePrivate($factory, 'requestLanguage'), 'Asserting stored language');
	}

	public function dataGetL10nFilesForApp(): array {
		return [
			[null, 'de', [OC::$SERVERROOT . '/core/l10n/de.json']],
			['core', 'ru', [OC::$SERVERROOT . '/core/l10n/ru.json']],
			['lib', 'ru', [OC::$SERVERROOT . '/lib/l10n/ru.json']],
			['settings', 'de', [OC::$SERVERROOT . '/settings/l10n/de.json']],
			['files', 'de', [OC::$SERVERROOT . '/apps/files/l10n/de.json']],
			['files', '_lang_never_exists_', []],
			['_app_never_exists_', 'de', [OC::$SERVERROOT . '/core/l10n/de.json']],
			// Regionalvariante: Basissprache zuerst, die Variante überschreibt
			['core', 'de_AT', [OC::$SERVERROOT . '/core/l10n/de.json', OC::$SERVERROOT . '/core/l10n/de_AT.json']],
			['files', 'de_DE', [OC::$SERVERROOT . '/apps/files/l10n/de.json', OC::$SERVERROOT . '/apps/files/l10n/de_DE.json']],
			// Variante ohne eigene Datei: nur die Basissprache
			['files', 'de_XX', [OC::$SERVERROOT . '/apps/files/l10n/de.json']],
		];
	}

	/**
	 * @dataProvider dataGetL10nFilesForApp
	 *
	 * @param string|null $app
	 * @param string $expected
	 */
	public function testGetL10nFilesForApp($app, $lang, $expected): void {
		$factory = $this->getFactory();
		$this->assertSame($expected, self::invokePrivate($factory, 'getL10nFilesForApp', [$app, $lang]));
	}

	public function dataFindL10NDir(): array {
		return [
			[null, OC::$SERVERROOT . '/core/l10n/'],
			['core', OC::$SERVERROOT . '/core/l10n/'],
			['lib', OC::$SERVERROOT . '/lib/l10n/'],
			['settings', OC::$SERVERROOT . '/settings/l10n/'],
			['files', OC::$SERVERROOT . '/apps/files/l10n/'],
			['_app_never_exists_', OC::$SERVERROOT . '/core/l10n/'],
		];
	}

	/**
	 * @dataProvider dataFindL10NDir
	 *
	 * @param string|null $app
	 * @param string $expected
	 */
	public function testFindL10NDir($app, $expected): void {
		$factory = $this->getFactory();
		$this->assertSame($expected, self::invokePrivate($factory, 'findL10nDir', [$app]));
	}
}
