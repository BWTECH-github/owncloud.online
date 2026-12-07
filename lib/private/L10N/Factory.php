<?php
/**
 * @author Bart Visscher <bartv@thisnet.nl>
 * @author Joas Schilling <coding@schilljs.com>
 * @author Lukas Reschke <lukas@statuscode.ch>
 * @author Morris Jobke <hey@morrisjobke.de>
 * @author Robin Appelman <icewind@owncloud.com>
 * @author Robin McCorkell <robin@mccorkell.me.uk>
 * @author Thomas Müller <thomas.mueller@tmit.eu>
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
 * Modified by BW-Tech GmbH on 2026-11-06.
 * Changes:
 *   - don't cache the 'en' language fallback on anonymous pages (#41618) (#41663)
 *   - PHP 8.4 compatibility and owncloud.online design integration
 *   - regional variants (de_AT, de_CH, de_DE) fall back to their base language
 *   - apps without a catalog for the account language fall back to English
 */

namespace OC\L10N;

use OCP\IConfig;
use OCP\IRequest;
use OCP\IUserSession;
use OCP\L10N\IFactory;
use OCP\Theme\ITheme;
use OCP\Theme\IThemeService;

/**
 * A factory that generates language instances
 */
class Factory implements IFactory {
	/**
	 * Herkunft der gespeicherten Kontosprache (core/lang). Fehlt der Wert, gilt die Sprache als
	 * selbst gewählt (persönliche Einstellungen, Admin); 'browser' heißt: automatisch aus dem
	 * Accept-Language-Header übernommen und beim nächsten Besuch mit anderem Browser neu gesetzt.
	 */
	public const LANG_SOURCE_KEY = 'lang_source';
	public const LANG_SOURCE_BROWSER = 'browser';

	/** @var string */
	protected $requestLanguage = '';

	/**
	 * cached instances
	 * @var array Structure: Lang => App => \OCP\IL10N
	 */
	protected $instances = [];

	/**
	 * @var array Structure: App => string[]
	 */
	protected $availableLanguages = [];

	/** @var IConfig */
	protected $config;

	/** @var IRequest */
	protected $request;

	/** @var IUserSession */
	protected $userSession;

	/** @var IThemeService */
	protected $themeService;

	/** @var string */
	protected $serverRoot;

	/**
	 * @param IConfig $config
	 * @param IRequest $request
	 * @param IThemeService $themeService
	 * @param string $serverRoot
	 * @param IUserSession|null $userSession
	 */
	public function __construct(
		IConfig $config,
		IRequest $request,
		IThemeService $themeService,
		$serverRoot,
		?IUserSession $userSession = null
	) {
		$this->config = $config;
		$this->request = $request;
		$this->userSession = $userSession;
		$this->themeService = $themeService;
		$this->serverRoot = $serverRoot;
	}

	/**
	 * Get a language instance
	 *
	 * @param string $app
	 * @param string|null $lang
	 * @return \OCP\IL10N
	 */
	public function get($app, $lang = null) {
		$app = \OC_App::cleanAppId($app);
		if ($lang !== null) {
			$lang = \str_replace(['\0', '/', '\\', '..'], '', (string) $lang);
			// Ausdrücklich verlangte Variante, die diese App nicht mitbringt
			// (Mail an ein de_AT-Konto aus einer App ohne de_AT): erst die
			// Basissprache - findLanguage() nähme sonst die Sprache des
			// gerade angemeldeten Kontos, nicht die des Empfängers.
			$lang = $this->existingLanguageOrBase($app, $lang);
		}
		if ($lang === null) {
			$lang = $this->findLanguage($app);
		}

		if (!isset($this->instances[$lang][$app])) {
			$this->instances[$lang][$app] = new L10N(
				$this,
				$app,
				$lang,
				$this->getL10nFilesForApp($app, $lang)
			);
		}

		return $this->instances[$lang][$app];
	}

	/**
	 * Find the best language
	 *
	 * @param string|null $app App id or null for core
	 * @return string language If nothing works it returns 'en'
	 */
	public function findLanguage($app = null) {
		if ($this->requestLanguage !== '') {
			$lang = $this->existingLanguageOrBase($app, $this->requestLanguage);
			if ($lang !== null) {
				return $lang;
			}
		}

		/**
		 * At this point ownCloud might not yet be installed and thus the lookup
		 * in the preferences table might fail. For this reason we need to check
		 * whether the instance has already been installed
		 *
		 * @link https://github.com/owncloud/core/issues/21955
		 */
		$userId = null;
		$userLang = null;
		$userLangFromBrowser = false;
		if ($this->userSession !== null && $this->config->getSystemValue('installed', false)) {
			$userId = $this->userSession->getUser() !== null ? $this->userSession->getUser()->getUID() :  null;
			if ($userId !== null) {
				$userLang = $this->config->getUserValue($userId, 'core', 'lang', null);
				$userLangFromBrowser = $this->config->getUserValue($userId, 'core', self::LANG_SOURCE_KEY, null) === self::LANG_SOURCE_BROWSER;
			}
		}

		// Selbst gewählte Kontosprache gilt immer
		if ($userLang && !$userLangFromBrowser) {
			$this->requestLanguage = $userLang;
			// Eine Variante, die diese App nicht mitbringt (de_AT bei gallery,
			// files_pdfviewer, firstrunwizard …), fällt auf ihre Basissprache
			// zurück, bevor default_language oder die Browsersprache greifen.
			// Ohne diesen Schritt bekam ein de_AT-Konto ohne default_language
			// diese Apps englisch (gemessen 07.10.2026 auf 18130).
			$lang = $this->existingLanguageOrBase($app, $userLang);
			if ($lang !== null) {
				return $lang;
			}
			// Die App hat für die Kontosprache weder Katalog noch Basissprache,
			// der Kern kennt sie aber: Die App zeigt ihren englischen Quelltext.
			// Sonst sah ein schwedisches Konto im SaaS (default_language de_DE)
			// solche Apps deutsch, mitten in einer schwedischen Oberfläche.
			// Das 'en' gilt nur für diese App und bleibt aus requestLanguage
			// heraus: Dort steht weiter die Kontosprache, die <html lang>,
			// OC.getLocale() und alle Apps mit Katalog bekommen. Kennt auch der
			// Kern die Sprache nicht, geht es unten weiter, damit Kern und App
			// dieselbe Ersatzsprache zeigen.
			if ($app !== null && $this->existingLanguageOrBase(null, $userLang) !== null) {
				return 'en';
			}
		}

		$defaultLanguage = $this->config->getSystemValue('default_language', false);

		if ($defaultLanguage !== false && $this->languageExists($app, $defaultLanguage)) {
			return $defaultLanguage;
		}

		// Browsersprache dieser Anfrage. Sie wird für Mails und Hintergrundjobs gemerkt, aber als
		// 'browser' markiert: Ein anderer Browser beim nächsten Besuch setzt sie neu, nichts wird festgeschrieben.
		$lang = $this->matchRequestLanguage($app);
		if ($lang !== null) {
			if ($userId !== null && $app === null && (!$userLang || $userLangFromBrowser) && $userLang !== $lang) {
				$this->config->setUserValue($userId, 'core', 'lang', $lang);
				$this->config->setUserValue($userId, 'core', self::LANG_SOURCE_KEY, self::LANG_SOURCE_BROWSER);
			}
			return $lang;
		}

		// Kein passender Header (Sync-Client, Cron): zuletzt gesehene Browsersprache, sonst Englisch
		if ($userLang && $userLangFromBrowser && $this->languageExists($app, $userLang)) {
			if ($app === null) {
				$this->requestLanguage = $userLang;
			}
			return $userLang;
		}

		return 'en';
	}

	/**
	 * Find all available languages for an app
	 *
	 * @param string|null $app App id or null for core
	 * @return array an array of available languages
	 */
	public function findAvailableLanguages($app = null) {
		$key = $app;
		if ($key === null) {
			$key = 'null';
		}

		// also works with null as key
		if (!empty($this->availableLanguages[$key])) {
			return $this->availableLanguages[$key];
		}

		$available = ['en']; //english is always available
		$dir = $this->findL10nDir($app);
		$available = \array_merge($available, $this->findAvailableLanguageFiles($dir));

		// merge with translations from themes
		$themeDir = $this->getActiveThemeDirectory();
		if ($themeDir !== '') {
			$themeDir = $this->findL10nDirInTheme($themeDir, $app);
			$available = \array_merge($available, $this->findAvailableLanguageFiles($themeDir));
		}

		$this->availableLanguages[$key] = $available;
		return $available;
	}

	/**
	 * @param string|null $app App id or null for core
	 * @param string $lang
	 * @return bool
	 */
	public function languageExists($app, $lang) {
		if ($lang === 'en') {//english is always available
			return true;
		}

		$languages = $this->findAvailableLanguages($app);
		return \array_search($lang, $languages) !== false;
	}

	/**
	 * Basissprache einer Regionalvariante: de_AT -> de, pt_BR -> pt,
	 * sr@latin -> sr. Null, wenn $lang keine Variante ist.
	 *
	 * @param string|null $lang
	 * @return string|null
	 */
	public static function getBaseLanguage($lang): ?string {
		if (!\is_string($lang) || $lang === '') {
			return null;
		}
		$base = (string)\preg_replace('/[_@].*$/', '', $lang);
		return ($base !== '' && $base !== $lang) ? $base : null;
	}

	/**
	 * $lang, wenn die App ihn mitbringt, sonst seine Basissprache, sonst null.
	 *
	 * @param string|null $app
	 * @param string $lang
	 * @return string|null
	 */
	private function existingLanguageOrBase($app, string $lang): ?string {
		if ($this->languageExists($app, $lang)) {
			return $lang;
		}
		$base = self::getBaseLanguage($lang);
		if ($base !== null && $this->languageExists($app, $base)) {
			return $base;
		}
		return null;
	}

	/**
	 * @param string|null $app App id or null for core
	 * @return string
	 */
	public function setLanguageFromRequest($app = null) {
		// Do NOT cache the 'en' last-resort fallback in requestLanguage: doing so
		// poisons the per-request Factory singleton so that a later findLanguage()
		// returns 'en' before ever consulting default_language or Accept-Language.
		// This broke anonymous pages (login / public-share password page) whenever
		// the first no-app lookup ran without a visible Accept-Language header
		// (e.g. the header not forwarded by the web server) — see issue #41618.
		return $this->matchRequestLanguage($app) ?? 'en'; // Last try: English
	}

	/**
	 * Sprache aus dem Accept-Language-Header; null, wenn keine verfügbare Sprache passt.
	 *
	 * @param string|null $app App id or null for core
	 * @return string|null
	 */
	private function matchRequestLanguage($app) {
		$header = $this->request->getHeader('ACCEPT_LANGUAGE');
		if (!$header) {
			return null;
		}
		$available = $this->findAvailableLanguages($app);

		// E.g. make sure that 'de' is before 'de_DE'.
		\sort($available);

		$preferences = \preg_split('/,\s*/', \strtolower($header));
		foreach ($preferences as $preference) {
			list($preferred_language) = \explode(';', $preference);
			$preferred_language = \str_replace('-', '_', $preferred_language);

			$match = null;
			foreach ($available as $available_language) {
				if ($preferred_language === \strtolower($available_language)) {
					$match = $available_language;
					break;
				}
			}

			// Fallback from de_De to de
			if ($match === null) {
				foreach ($available as $available_language) {
					if (\substr($preferred_language, 0, 2) === $available_language) {
						$match = $available_language;
						break;
					}
				}
			}

			if ($match !== null) {
				$match = $this->unifyGerman($match, $available);
				if ($app === null && !$this->requestLanguage) {
					$this->requestLanguage = $match;
				}
				return $match;
			}
		}
		return null;
	}

	/**
	 * Deutsche Browser-Varianten (de, de-AT, de-CH …) einheitlich in der Sie-Form (de_DE),
	 * damit die Anrede nicht je Browser wechselt und lückenhafte Kataloge (de_AT) nicht halb englisch zeigen.
	 * Gilt nur für die Browsersprache, eine selbst gewählte Kontosprache bleibt unverändert.
	 *
	 * @param string $lang
	 * @param string[] $available verfügbare Sprachen der App
	 * @return string
	 */
	private function unifyGerman($lang, array $available) {
		if ($lang !== 'de_DE' && \strtolower(\substr($lang, 0, 2)) === 'de' && \in_array('de_DE', $available, true)) {
			return 'de_DE';
		}
		return $lang;
	}

	/**
	 * Get a list of language files that should be loaded
	 *
	 * @param string $app
	 * @param string $lang
	 * @return string[]
	 */
	// FIXME This method is only public, until \OCP\IL10N does not need it anymore,
	// FIXME This is also the reason, why it is not in the public interface
	public function getL10nFilesForApp($app, $lang) {
		// Regionalvariante: zuerst die Basissprache (de für de_AT/de_CH/de_DE),
		// dann die Variante darüber. L10N::load() führt per array_merge
		// zusammen, die spätere Datei gewinnt - Lücken der Variante zeigen so
		// Deutsch statt Englisch (de_AT fehlten am 07.10.2026 z. B. 12 von 21
		// Papierkorb-Texten, darunter „Delete permanently“).
		// de_DE (Sie) über de (Du) greift nur für Schlüssel, die de_DE fehlen;
		// build/pruefe-l10n.js verlangt deshalb, dass de_DE alle Schlüssel von
		// de trägt.
		$base = self::getBaseLanguage($lang);
		$languageFiles = $base !== null ? $this->findL10nFiles($app, $base) : [];
		return \array_merge($languageFiles, $this->findL10nFiles($app, $lang));
	}

	/**
	 * Die Katalogdateien genau einer Sprache (App, dann Theme).
	 *
	 * @param string|null $app
	 * @param string $lang
	 * @return string[]
	 */
	private function findL10nFiles($app, $lang): array {
		$languageFiles = [];

		$i18nDir = $this->findL10nDir($app);
		$transFile = \strip_tags($i18nDir) . \strip_tags($lang) . '.json';

		if ((
			\OC_Helper::isSubDirectory($transFile, $this->serverRoot . '/core/l10n/')
				|| \OC_Helper::isSubDirectory($transFile, $this->serverRoot . '/lib/l10n/')
				|| \OC_Helper::isSubDirectory($transFile, $this->serverRoot . '/settings/l10n/')
				|| \OC_Helper::isSubDirectory($transFile, \OC_App::getAppPath($app) . '/l10n/')
		)
			&& \file_exists($transFile)) {
			// load the translations file
			$languageFiles[] = $transFile;
		}

		// merge with translations from themes
		$themeDir = $this->getActiveThemeDirectory();
		if ($themeDir !== '') {
			$themeTransFile = $this->findL10nDirInTheme($themeDir, $app) . "/$lang.json";
			if (\file_exists($themeTransFile)) {
				$languageFiles[] = $themeTransFile;
			}
		}

		return $languageFiles;
	}

	/**
	 * find the l10n directory
	 *
	 * @param string|null $app App id or empty string for core
	 * @return string directory
	 */
	protected function findL10nDir($app): string {
		if (\in_array($app, ['core', 'lib', 'settings'])) {
			if (\file_exists($this->serverRoot . '/' . $app . '/l10n/')) {
				return $this->serverRoot . '/' . $app . '/l10n/';
			}
		} elseif ($app && \OC_App::getAppPath($app) !== false) {
			// Check if the app is in the app folder
			return \OC_App::getAppPath($app) . '/l10n/';
		}
		return $this->serverRoot . '/core/l10n/';
	}

	protected function findL10nDirInTheme(string $themeDir, $app): string {
		if ($app) {
			if (\in_array($app, ['core', 'lib', 'settings'])) {
				$p = $themeDir . '/' . $app . '/l10n/';
			} else {
				$p = $themeDir . '/apps/' . $app . '/l10n/';
			}
			if (\file_exists($p)) {
				return $p;
			}
		}
		return $themeDir . '/core/l10n/';
	}

	/**
	 * @param string $dir
	 * @return array
	 */
	protected function findAvailableLanguageFiles($dir) {
		$availableLanguageFiles = [];
		if (\is_dir($dir)) {
			$files = \scandir($dir);
			if ($files !== false) {
				foreach ($files as $file) {
					if (\substr($file, -5) === '.json' && \substr($file, 0, 4) !== 'l10n') {
						$availableLanguageFiles[] = \substr($file, 0, -5);
					}
				}
			}
		}
		return $availableLanguageFiles;
	}

	/**
	 * Get the currently active theme
	 *
	 * @return string
	 */
	protected function getActiveThemeDirectory() {
		$themeDir = $this->getActiveAppThemeDirectory();
		if ($themeDir === '') {
			// fallback to legacy theme
			$themeDir = $this->getActiveLegacyThemeDirectory();
		}
		return $themeDir;
	}

	/**
	 * Get the currently active legacy theme
	 *
	 * @return string
	 */
	protected function getActiveLegacyThemeDirectory() {
		$themeDir = '';
		$activeLegacyTheme = $this->config->getSystemValue('theme', '');
		if ($activeLegacyTheme !== '') {
			$themeDir = $this->serverRoot . '/themes/' . $activeLegacyTheme;
		}
		return $themeDir;
	}

	/**
	 * Get the currently active app-theme
	 *
	 * @return string
	 */
	protected function getActiveAppThemeDirectory() {
		$theme = $this->themeService->getTheme();
		if ($theme instanceof ITheme && $theme->getDirectory() !== '') {
			return $theme->getBaseDirectory(). '/' . $theme->getDirectory();
		}
		return '';
	}

	/**
	 * Creates a function from the plural string
	 *
	 * @param string $string
	 * @return string Unique function name
	 * @since 9.0.0
	 */
	public function createPluralFunction($string) {
		return '';
	}
}
