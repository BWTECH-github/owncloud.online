<?php
/**
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-08-06.
 * Changes:
 *   - enforce write hooks and serialise chunk accounting on chunked uploads
 *   - map the remaining doc keys, drop the hardcoded upstream manual link
 *   - point in-product help links at docs.owncloud.online, document the log
 *   - owncloud.online links + valid Android app id
 *
 * Modified by BW-Tech GmbH on 2026-11-09.
 * Changes:
 *   - only http/https imprint and privacy URLs, escaped in the footer
 */

use OCP\IConfig;

/**
 * @author Björn Schießle <bjoern@schiessle.org>
 * @author Jan-Christoph Borchardt <hey@jancborchardt.net>
 * @author Joas Schilling <coding@schilljs.com>
 * @author Jörn Friedrich Dreyer <jfd@butonic.de>
 * @author Lukas Reschke <lukas@statuscode.ch>
 * @author Morris Jobke <hey@morrisjobke.de>
 * @author Pascal de Bruijn <pmjdebruijn@pcode.nl>
 * @author Philipp Schaffrath <github@philippschaffrath.de>
 * @author Robin Appelman <icewind@owncloud.com>
 * @author Robin McCorkell <robin@mccorkell.me.uk>
 * @author scolebrook <scolebrook@mac.com>
 * @author Thomas Müller <thomas.mueller@tmit.eu>
 * @author Volkan Gezer <volkangezer@gmail.com>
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
class OC_Defaults {
	private $theme;
	private $l;

	private $defaultEntity;
	private $defaultName;
	private $defaultTitle;
	private $defaultBaseUrl;
	private $defaultSyncClientUrl;
	private $defaultiOSClientUrl;
	private $defaultiTunesAppId;
	private $defaultAndroidClientUrl;
	private $defaultDocBaseUrl;
	private $defaultDocVersion;
	private $defaultSlogan;
	private $defaultLogoClaim;
	private $defaultMailHeaderColor;
	/**
	 * @var IConfig
	 */
	private $config;

	public function __construct() {
		$this->l = \OC::$server->getL10N('lib');
		$this->config = \OC::$server->getConfig();
		$version = \OCP\Util::getVersion();

		$this->defaultEntity = 'BW-Tech GmbH'; /* e.g. company name, used for footers and copyright notices */
		$this->defaultName = 'owncloud.online'; /* short name, used when referring to the software */
		$this->defaultTitle = 'owncloud.online'; /* can be a longer name, for titles */
		$this->defaultBaseUrl = 'https://owncloud.online';
		$this->defaultSyncClientUrl = 'https://marketplace.owncloud.online/downloads/desktop';
		// iOS-App „owncloud.online“ von BW-TECH im App Store
		$this->defaultiOSClientUrl = 'https://apps.apple.com/app/owncloud-online/id6830208084';
		$this->defaultiTunesAppId = '6830208084';
		// Eigene Android-App folgt; bis dahin die Download-Seite der Mobil-Apps
		$this->defaultAndroidClientUrl = 'https://marketplace.owncloud.online/downloads/mobile';
		$this->defaultDocBaseUrl = 'https://docs.owncloud.online';
		$this->defaultDocVersion = $version[0] . '.' . $version[1]; // used to generate doc links
		$this->defaultSlogan = $this->l->t('Cloud storage made to trust.');
		$this->defaultLogoClaim = '';
		$this->defaultMailHeaderColor = '#041e42'; /* header color of mail notifications */

		$themePath = OC_Util::getTheme()->getDirectory();

		$defaultsPath = OC::$SERVERROOT . '/' . $themePath . '/defaults.php';
		if (\file_exists($defaultsPath)) {
			// prevent defaults.php from printing output
			\ob_start();
			require_once $defaultsPath;
			\ob_end_clean();
			if (\class_exists('OC_Theme')) {
				$this->theme = new OC_Theme();
			}
		}
	}

	/**
	 * @param string $method
	 * @return bool
	 */
	private function themeExist($method) {
		if (isset($this->theme) && \method_exists($this->theme, $method)) {
			return true;
		}
		return false;
	}

	/**
	 * Returns the base URL
	 * @return string URL
	 */
	public function getBaseUrl() {
		if ($this->themeExist('getBaseUrl')) {
			return $this->theme->getBaseUrl();
		} else {
			return $this->defaultBaseUrl;
		}
	}

	/**
	 * Returns the URL where the sync clients are listed
	 * @return string URL
	 */
	public function getSyncClientUrl() {
		if ($this->themeExist('getSyncClientUrl')) {
			return $this->theme->getSyncClientUrl();
		} else {
			return $this->defaultSyncClientUrl;
		}
	}

	/**
	 * Returns the URL to the App Store for the iOS Client
	 * @return string URL
	 */
	public function getiOSClientUrl() {
		if ($this->themeExist('getiOSClientUrl')) {
			/* @phan-suppress-next-line PhanUndeclaredMethod */
			return $this->theme->getiOSClientUrl();
		} else {
			return $this->defaultiOSClientUrl;
		}
	}

	/**
	 * Returns the AppId for the App Store for the iOS Client
	 * @return string AppId
	 */
	public function getiTunesAppId() {
		if ($this->themeExist('getiTunesAppId')) {
			/* @phan-suppress-next-line PhanUndeclaredMethod */
			return $this->theme->getiTunesAppId();
		} else {
			return $this->defaultiTunesAppId;
		}
	}

	/**
	 * Returns the URL to Google Play for the Android Client
	 * @return string URL
	 */
	public function getAndroidClientUrl() {
		if ($this->themeExist('getAndroidClientUrl')) {
			/* @phan-suppress-next-line PhanUndeclaredMethod */
			return $this->theme->getAndroidClientUrl();
		} else {
			return $this->defaultAndroidClientUrl;
		}
	}

	/**
	 * Returns the documentation URL
	 * @return string URL
	 */
	public function getDocBaseUrl() {
		if ($this->themeExist('getDocBaseUrl')) {
			return $this->theme->getDocBaseUrl();
		} else {
			return $this->defaultDocBaseUrl;
		}
	}

	/**
	 * Returns the title
	 * @return string title
	 */
	public function getTitle() {
		if ($this->themeExist('getTitle')) {
			return $this->theme->getTitle();
		} else {
			return $this->defaultTitle;
		}
	}

	/**
	 * Returns the short name of the software
	 * @return string title
	 */
	public function getName() {
		if ($this->themeExist('getName')) {
			return $this->theme->getName();
		} else {
			return $this->defaultName;
		}
	}

	/**
	 * Returns the short name of the software containing HTML strings
	 * @return string title
	 */
	public function getHTMLName() {
		if ($this->themeExist('getHTMLName')) {
			return $this->theme->getHTMLName();
		} else {
			return $this->defaultName;
		}
	}

	/**
	 * Returns entity (e.g. company name) - used for footer, copyright
	 * @return string entity name
	 */
	public function getEntity() {
		if ($this->themeExist('getEntity')) {
			return $this->theme->getEntity();
		} else {
			return $this->defaultEntity;
		}
	}

	/**
	 * Returns slogan
	 * @return string slogan
	 */
	public function getSlogan() {
		if ($this->themeExist('getSlogan')) {
			return $this->theme->getSlogan();
		} else {
			return $this->defaultSlogan;
		}
	}

	/**
	 * Returns logo claim
	 * @return string logo claim
	 */
	public function getLogoClaim() {
		if ($this->themeExist('getLogoClaim')) {
			return $this->theme->getLogoClaim();
		} else {
			return $this->defaultLogoClaim;
		}
	}

	/**
	 * Returns short version of the footer
	 * @return string short footer
	 */
	public function getShortFooter() {
		if ($this->themeExist('getShortFooter')) {
			$footer = $this->theme->getShortFooter();
		} else {
			$footer  = '<a href="' . $this->getBaseUrl() . '" target="_blank" rel="noreferrer">' . $this->getEntity() . '</a>';
			$footer .= ' &ndash; ' . $this->getSlogan();

			// Rechtslinks prüfen und escapen: die Fußzeile steht ungefiltert auf
			// der Anmeldeseite und auf öffentlichen Freigaben.
			$imprintUrl = self::sanitizeLegalUrl($this->getImprintUrl());
			if ($imprintUrl !== '') {
				$footer .= '<span class="nowrap"> | <a href="' . \htmlspecialchars($imprintUrl, ENT_QUOTES, 'UTF-8') . '" target="_blank" rel="noopener noreferrer">' . $this->l->t('Imprint') . '</a></span>';
			}

			$privacyPolicyUrl = self::sanitizeLegalUrl($this->getPrivacyPolicyUrl());
			if ($privacyPolicyUrl !== '') {
				$footer .= '<span class="nowrap"> | <a href="' . \htmlspecialchars($privacyPolicyUrl, ENT_QUOTES, 'UTF-8') . '" target="_blank" rel="noopener noreferrer">' . $this->l->t('Privacy Policy') . '</a></span>';
			}
		}

		return $footer;
	}

	/**
	 * Returns long version of the footer
	 * @return string long footer
	 */
	public function getLongFooter() {
		if ($this->themeExist('getLongFooter')) {
			$footer = $this->theme->getLongFooter();
		} else {
			$footer = $this->getShortFooter();
		}

		return $footer;
	}

	/**
	 * @param string $key
	 * @param string|null $ocVersion ownCloud version to look for in the docs. Defaults to the version of this onwCloud instance
	 */
	public function buildDocLinkToKey($key, $ocVersion = null) {
		if ($this->themeExist('buildDocLinkToKey')) {
			return $this->theme->buildDocLinkToKey($key);
		}

		// The owncloud.online documentation is a plain mkdocs site and has no
		// upstream-style /server/<version>/go.php?to=<key> redirector, so the doc
		// keys are mapped onto its own pages here. Anything without a dedicated
		// page falls back to the documentation start page - a link that lands
		// somewhere useful is always better than one that 404s.
		$map = [
			\OCP\Constants::DOCS_ADMIN_LOG_FILES => '/administration/logging/',
			\OCP\Constants::DOCS_ADMIN_SECURITY => '/administration/security-hardening/',
			\OCP\Constants::DOCS_ADMIN_PERFORMANCE => '/administration/performance/',
			\OCP\Constants::DOCS_ADMIN_PHP_FPM => '/administration/performance/',
			\OCP\Constants::DOCS_ADMIN_TRANSACTIONAL_LOCKING => '/administration/performance/',
			\OCP\Constants::DOCS_ADMIN_BACKUP => '/administration/backups-updates/',
			\OCP\Constants::DOCS_ADMIN_CLI_UPGRADE => '/administration/backups-updates/',
			\OCP\Constants::DOCS_ADMIN_UNTRUSTED_DOMAIN => '/administration/troubleshooting/',
			\OCP\Constants::DOCS_ADMIN_INSTALL => '/installation/',
			\OCP\Constants::DOCS_ADMIN_SOURCE_INSTALL => '/installation/linux-server/',
			\OCP\Constants::DOCS_ADMIN_EMAIL => '/installation/linux-server/',
			\OCP\Constants::DOCS_ADMIN_SHARING => '/user/files-sharing/',
			\OCP\Constants::DOCS_ADMIN_SHARING_FEDERATED => '/user/files-sharing/',
			\OCP\Constants::DOCS_USER_WEB_DAV => '/user/files-sharing/',
			\OCP\Constants::DOCS_DEVELOPER_THEMING => '/developer/',
			\OCP\Constants::DOCS_ADMIN_CONFIG => '/administration/config-reference/',
			\OCP\Constants::DOCS_ADMIN_ENCRYPTION => '/administration/encryption/',
			\OCP\Constants::DOCS_ADMIN_BACKGROUND_JOBS => '/administration/background-jobs/',
			\OCP\Constants::DOCS_ADMIN_DB_CONVERSION => '/administration/database/',
			// keys used outside the Constants class
			'admin-marketplace-apps' => '/administration/apps-market/',
			// user_ldap: „Hilfe“ in der LDAP-Karte
			'admin-ldap' => '/administration/ldap/',
			// Erstanmeldungs-Assistent (firstrunwizard): Knopf „Dokumentation“
			'user-manual' => '/user/',
			'user_manual' => '/user/',
			'developer-manual' => '/developer/',
			'use-https' => '/administration/security-hardening/',
			'enable-http-strict-transport-security' => '/administration/security-hardening/',
			'admin-setup-well-known-URL' => '/installation/linux-server/',
			// core/js/config.php publishes buildDocLinkToKey('PLACEHOLDER') as
			// oc_defaults.docPlaceholderUrl, and setupchecks.js swaps PLACEHOLDER for a
			// key at runtime. Without an upstream-style go.php the substitution cannot
			// work, so this resolves to the page those runtime keys are about
			// (https/HSTS warnings) instead of dropping them on the start page.
			'PLACEHOLDER' => '/administration/security-hardening/',
		];

		return $this->getDocBaseUrl() . ($map[$key] ?? '/');
	}

	/**
	 * Returns mail header color
	 * @return string
	 */
	public function getMailHeaderColor() {
		if ($this->themeExist('getMailHeaderColor')) {
			return $this->theme->getMailHeaderColor();
		} else {
			return $this->defaultMailHeaderColor;
		}
	}

	/**
	 * Returns URL to imprint
	 * @return string
	 */
	public function getImprintUrl() {
		try {
			return self::sanitizeLegalUrl($this->config->getAppValue('core', 'legal.imprint_url', ''));
		} catch (\Exception $e) {
			return '';
		}
	}

	/**
	 * Returns URL to Privacy Policy
	 * @return string
	 */
	public function getPrivacyPolicyUrl() {
		try {
			return self::sanitizeLegalUrl($this->config->getAppValue('core', 'legal.privacy_policy_url', ''));
		} catch (\Exception $e) {
			return '';
		}
	}

	/**
	 * Impressums- oder Datenschutzadresse nur durchlassen, wenn sie eine
	 * vollständige http- oder https-Adresse mit Host ist; sonst ''.
	 *
	 * Gilt beim Speichern und bei der Ausgabe: Werte, die vor dieser Prüfung
	 * gespeichert wurden (etwa „javascript:…“), dürfen auch nachträglich nicht
	 * als Link erscheinen.
	 *
	 * @param mixed $url
	 * @return string die getrimmte Adresse oder ''
	 */
	public static function sanitizeLegalUrl($url) {
		if (!\is_string($url)) {
			return '';
		}
		$url = \trim($url);
		// Steuerzeichen und Leerzeichen haben in einer Adresse nichts zu suchen;
		// Browser überspringen manche davon und lesen dann ein anderes Schema.
		if ($url === '' || \preg_match('/[\x00-\x20\x7f]/', $url)) {
			return '';
		}
		$parts = \parse_url($url);
		if ($parts === false || empty($parts['host'])
			|| !\in_array(\strtolower($parts['scheme'] ?? ''), ['http', 'https'], true)) {
			return '';
		}
		return $url;
	}

	/**
	 * @internal Used for unit tests
	 *
	 * @param IConfig $config
	 */
	public function setConfig(IConfig $config) {
		$this->config = $config;
	}
}
