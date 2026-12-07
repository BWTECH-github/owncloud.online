<?php
/**
 * @author Tom Needham <tom@owncloud.com>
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
 * Modified by BW-Tech GmbH on 2026-06-23.
 * Changes:
 *   - move CORS domain whitelist to admin security
 */

namespace OC\Settings;

use OC\Security\CertificateManager;
use OC\Settings\Panels\Admin\Apps;
use OC\Settings\Panels\Helper;
use OCP\App\IAppManager;
use OCP\IDBConnection;
use OCP\L10N\IFactory;
use OCP\Lock\ILockingProvider;
use OCP\Settings\ISettingsManager;
use OCP\Settings\ISection;
use OCP\Settings\ISettings;
use OCP\ILogger;
use OCP\IL10N;
use OCP\IUserSession;
use OCP\AppFramework\QueryException;
use OCP\License\ILicenseManager;
use OCP\IConfig;
use OCP\IGroupManager;
use OCP\Defaults;
use OCP\IURLGenerator;

use OC\Settings\Panels\Personal\Locale;
use OC\Settings\Panels\Personal\Password;
use OC\Settings\Panels\Personal\Profile;
use OC\Settings\Panels\Personal\Legacy as LegacyPersonal;
use OC\Settings\Panels\Admin\Legacy as LegacyAdmin;
use OC\Settings\Panels\Personal\Clients;
use OC\Settings\Panels\Personal\Files;
use OC\Settings\Panels\Personal\Version;
use OC\Settings\Panels\Personal\Tokens;
use OC\Settings\Panels\Personal\Cors;
use OC\Settings\Panels\Personal\Quota;
use OC\Settings\Panels\Admin\Enforce2fa;
use OC\Settings\Panels\Admin\BackgroundJobs;
use OC\Settings\Panels\Admin\Certificates;
use OC\Settings\Panels\Admin\Clients as AdminClients;
use OC\Settings\Panels\Admin\Encryption;
use OC\Settings\Panels\Admin\FileSharing;
use OC\Settings\Panels\Admin\Legal;
use OC\Settings\Panels\Admin\License;
use OC\Settings\Panels\Admin\Mail;
use OC\Settings\Panels\Admin\Logging;
use OC\Settings\Panels\Admin\PersistentLocking;
use OC\Settings\Panels\Admin\SecurityWarning;
use OC\Settings\Panels\Admin\Tips;
use OC\Settings\Panels\Admin\Status;
use OC\Settings\Panels\Admin\Version as AdminVersion;

/*
 * @since 10.0
 */
class SettingsManager implements ISettingsManager {
	/** @var IL10N */
	protected $l;
	/** @var IAppManager */
	protected $appManager;
	/** @var ILogger */
	protected $logger;
	/** @var IURLGenerator */
	protected $urlGenerator;
	/** @var Defaults  */
	protected $defaults;
	/** @var IUserSession  */
	protected $userSession;
	/** @var ILogger  */
	protected $log;
	/** @var IConfig  */
	protected $config;
	/** @var IGroupManager  */
	protected $groupManager;
	/** @var Helper */
	protected $helper;
	/** @var IFactory  */
	protected $lfactory;
	/** @var IDBConnection  */
	protected $dbconnection;
	/** @var ILockingProvider  */
	protected $lockingProvider;
	/** @var CertificateManager  */
	protected $certificateManager;
	/** @var ILicenseManager */
	protected $licenseManager;

	/**
	 * Holds a cache of ISettings with keys for type
	 */
	protected $panels = [];

	/**
	 * Holds an array of sections
	 */
	protected $sections = [];

	/**
	 * @param IL10N $l
	 * @param IAppManager $appManager
	 * @param IUserSession $userSession
	 * @param ILogger $logger
	 * @param IGroupManager $groupManager
	 * @param IConfig $config
	 * @param Defaults $defaults
	 * @param IURLGenerator $urlGenerator
	 * @param Helper $helper
	 * @param ILockingProvider $lockingProvider
	 * @param IDBConnection $dbconnection
	 * @param CertificateManager $certificateManager
	 * @param IFactory $lfactory
	 */
	public function __construct(
		IL10N $l,
		IAppManager $appManager,
		IUserSession $userSession,
		ILogger $logger,
		IGroupManager $groupManager,
		IConfig $config,
		Defaults $defaults,
		IURLGenerator $urlGenerator,
		Helper $helper,
		ILockingProvider $lockingProvider,
		IDBConnection $dbconnection,
		ILicenseManager $licenseManager,
		$certificateManager,
		IFactory $lfactory
	) {
		$this->l = $l;
		$this->appManager = $appManager;
		$this->userSession = $userSession;
		$this->config = $config;
		$this->groupManager = $groupManager;
		$this->log = $logger;
		$this->defaults = $defaults;
		$this->urlGenerator = $urlGenerator;
		$this->helper = $helper;
		$this->lockingProvider = $lockingProvider;
		$this->dbconnection = $dbconnection;
		$this->licenseManager = $licenseManager;
		$this->certificateManager = $certificateManager;
		$this->lfactory = $lfactory;
	}

	public function getPersonalSections() {
		// Trigger a load of all personal panels to discover sections
		$this->loadPanels('personal');
		return $this->sections['personal'];
	}

	public function getAdminSections() {
		// Trigger a load of all admin panels to discover sections
		$this->loadPanels('admin');
		return $this->sections['admin'];
	}

	/**
	 * Returns ISettings for the personal settings in the given section
	 * @param string $sectionID
	 * @return array of ISection
	 */
	public function getPersonalPanels($sectionID) {
		// Trigger a load of all personal panels to discover sections
		$this->loadPanels('personal');
		if (isset($this->panels['personal'][$sectionID])) {
			return $this->panels['personal'][$sectionID];
		} else {
			return [];
		}
	}

	/**
	 * Returns ISettings for the admin settings in the given section
	 * @param string $sectionID
	 * @return array of ISection
	 */
	public function getAdminPanels($sectionID) {
		// Trigger a load of all admin panels to discover sections
		$this->loadPanels('admin');
		if (isset($this->panels['admin'][$sectionID])) {
			return $this->panels['admin'][$sectionID];
		} else {
			return [];
		}
	}

	/**
	 * Wohin ein zusammengelegter Bereich zeigt, oder null.
	 *
	 * Apps verweisen in ihrer Navigation auf ihre EIGENE Sektionskennung -
	 * die App customgroups etwa auf `?sectionid=customgroups`. Wird diese
	 * Sektion hier mit einer anderen zusammengelegt, fuehrt der Verweis auf
	 * eine Seite, die es nicht mehr gibt: der Aufruf landet auf einer leeren
	 * Kategorie mit Platzhaltertext. Der Controller fragt deshalb vor dem
	 * Rendern hier nach und leitet weiter.
	 *
	 * @param string $type 'personal' oder 'admin'
	 * @param string $sectionID
	 * @return string|null Zielsektion oder null, wenn nichts umgelenkt wird
	 */
	public function getMergedSection($type, $sectionID) {
		$umlenkung = self::BEREICH_ZUSAMMENGELEGT[$type] ?? [];
		return $umlenkung[$sectionID] ?? null;
	}

	/**
	 * Ergebnis von sectionShowsContent() je Anfrage: [$type][$sectionID] => bool
	 *
	 * @var array
	 */
	private $sectionShowsContent = [];

	/**
	 * Zeigt mindestens ein Panel des Bereichs diesem Nutzer etwas an?
	 *
	 * Die Einstellungsnavigation fragt hier, bevor sie einen Bereich aufführt.
	 * Ein Bereich, in dem jedes Panel null oder nur Leerraum liefert, stünde
	 * sonst mit dem Hinweis „keine Einstellungen verfügbar“ im Menü - so
	 * „Verschlüsselung“ beim Kunden-Admin im SaaS: Das Kern-Panel sperrt der
	 * Betrieb, und das Panel von files_primary_s3 liefert ohne Objektspeicher
	 * null.
	 *
	 * Geprüft werden dieselben Panels wie auf der Seite (get*Panels(), also nur
	 * die, die loadPanels() für diesen Nutzer geladen hat; im SaaS fehlen dort
	 * die gesperrten) nach derselben Regel (renderPanel()). Die Probe endet
	 * beim ersten Panel mit Inhalt; das Ergebnis gilt für die ganze Anfrage,
	 * in der die Navigation zweimal entsteht (Spalte und Fenstertitel).
	 *
	 * @param string $type 'personal' oder 'admin'
	 * @param string $sectionID
	 * @return bool
	 */
	public function sectionShowsContent($type, $sectionID) {
		if (!isset($this->sectionShowsContent[$type][$sectionID])) {
			// Vorläufig sichtbar: Rendert ein Panel eine ganze Seite samt
			// Navigation, fragt diese während der Probe erneut hier an - ohne
			// Vormerkung endlos.
			$this->sectionShowsContent[$type][$sectionID] = true;
			$panels = $type === 'admin'
				? $this->getAdminPanels($sectionID)
				: $this->getPersonalPanels($sectionID);
			$shows = false;
			foreach ($panels as $panel) {
				if ($this->panelShowsContent($panel)) {
					$shows = true;
					break;
				}
			}
			$this->sectionShowsContent[$type][$sectionID] = $shows;
		}
		return $this->sectionShowsContent[$type][$sectionID];
	}

	/**
	 * HTML eines Panels oder null, wenn es nichts anzeigt.
	 *
	 * Eine Regel für die Einstellungsseite (SettingsPageController) und die
	 * Navigation: Zählt nur, was als Template oder TemplateResponse kommt und
	 * mehr als Leerraum enthält.
	 *
	 * @param ISettings $panel
	 * @return string|null
	 */
	public static function renderPanel(ISettings $panel) {
		$template = $panel->getPanel();
		if ($template instanceof \OCP\Template) {
			$content = $template->fetchPage();
		} elseif ($template instanceof \OCP\AppFramework\Http\TemplateResponse) {
			$content = $template->render();
		} else {
			return null;
		}
		return \trim($content) === '' ? null : $content;
	}

	/**
	 * Probelauf eines Panels für die Navigation.
	 *
	 * Vorlagen melden beim Rendern Skripte, Stile und Kopfzeilen für die
	 * laufende Seite an. Die Listen stehen danach wieder wie vorher - sonst
	 * lüde jede Einstellungsseite das JavaScript aller Bereiche.
	 *
	 * Ohne Text, aber mit angemeldetem Skript zählt ein Panel als sichtbar:
	 * Sein Inhalt kann per JavaScript kommen. Scheitert der Probelauf, zählt es
	 * ebenfalls - der Bereich bleibt erreichbar, und der Fehler zeigt sich auf
	 * seiner eigenen Seite statt auf jeder.
	 *
	 * @param ISettings $panel
	 * @return bool
	 */
	private function panelShowsContent(ISettings $panel) {
		$scripts = \OC_Util::$scripts;
		$styles = \OC_Util::$styles;
		$headers = \OC_Util::$headers;
		// Wirft eine Vorlage mitten im Rendern einen \Error, schließt Base::load()
		// seinen Ausgabepuffer nicht (es fängt nur \Exception). Ohne Aufräumen
		// stünde halbes Panel-HTML auf jeder Einstellungsseite.
		$bufferLevel = \ob_get_level();
		\OC_Util::$scripts = [];
		try {
			return self::renderPanel($panel) !== null || \OC_Util::$scripts !== [];
		} catch (\Throwable $e) {
			$this->log->logException($e, ['app' => 'settings', 'level' => \OCP\Util::DEBUG]);
			return true;
		} finally {
			while (\ob_get_level() > $bufferLevel) {
				\ob_end_clean();
			}
			\OC_Util::$scripts = $scripts;
			\OC_Util::$styles = $styles;
			\OC_Util::$headers = $headers;
		}
	}

	/**
	 * Returns the default set of ISections used in core
	 * @param string $type the type of sections to return
	 * @return array of ISection
	 */
	private function getBuiltInSections($type) {
		// Die Bereiche und ihre Reihenfolge stehen wie im Kern.
		//
		// Hier war die Liste auf sechs Punkte je Seite gekuerzt: Speicher,
		// Anmeldeverfahren, Verschluesselung, Ablaeufe und Suche fehlten in
		// der Verwaltung. Ihre Panels blieben im System, waren aber nur noch
		// ueber Umwege erreichbar - und wer eine Einstellung dort suchte, wo
		// sie immer stand, fand sie nicht mehr.
		//
		// Zwei Bereiche gehen ueber den Kern hinaus: Benachrichtigungen und
		// Sprache und Region. An ihnen haengen Panels dieser Oberflaeche; sie
		// bleiben deshalb stehen und reihen sich in die Prioritaeten des
		// Kerns ein.
		if ($type === 'admin') {
			return [
				new Section('apps', $this->l->t('Apps'), 105, 'list'),
				new Section('general', $this->l->t('General'), 100),
				new Section('security', $this->l->t('Security'), 90, 'shield'),
				new Section('authentication', $this->l->t('User Authentication'), 87, 'user'),
				new Section('encryption', $this->l->t('Encryption'), 85, 'password'),
				new Section('sharing', $this->l->t('Sharing'), 80, 'shared'),
				new Section('storage', $this->l->t('Storage'), 75, 'folder'),
				new Section('workflow', $this->l->t('Workflows & Tags'), 70, 'workflows'),
				new Section('search', $this->l->t('Search'), 65, 'search'),
				new Section('help', $this->l->t('Help & Tips'), -5, 'info'),
				new Section('additional', $this->l->t('Additional'), -10, 'more'),
			];
		} elseif ($type === 'personal') {
			return [
				new Section('general', $this->l->t('Profile'), 100, 'user'),
				new Section('security', $this->l->t('Security'), 90, 'shield'),
				new Section('notifications', $this->l->t('Notifications'), 80, 'notifications'),
				new Section('sharing', $this->l->t('Sharing'), 70, 'shared'),
				new Section('storage', $this->l->t('Storage'), 60, 'folder'),
				new Section('locale', $this->l->t('Language and region'), 50, 'settings'),
				new Section('encryption', $this->l->t('Encryption'), 20),
				new Section('additional', $this->l->t('Additional'), -10, 'more'),
			];
		}
		return [];
	}

	/**
	 * Returns an array of classnames for built in settings panels
	 * @param string $type the type of panels to load
	 * @return array of strings
	 */
	private function getBuiltInPanels($type) {
		if ($type === 'admin') {
			return [
				Enforce2fa::class,
				LegacyAdmin::class,
				BackgroundJobs::class,
				Logging::class,
				Tips::class,
				SecurityWarning::class,
				Mail::class,
				AdminVersion::class,
				AdminClients::class,
				FileSharing::class,
				Encryption::class,
				Certificates::class,
				PersistentLocking::class,
				Apps::class,
				Legal::class,
				License::class,
				Status::class
			];
		} elseif ($type === 'personal') {
			return [
				Profile::class,
				Password::class,
				// Die CORS-Domainliste ist benutzereigen: der Controller liest
				// und schreibt getUserValue('core','domains') und traegt an
				// allen Methoden @NoAdminRequired. Unter Administration stand
				// sie zwar, pflegte dort aber die Domains des angemeldeten
				// Kontos - eine Kontrolle ueber die Instanz war das nicht.
				// Wer instanzweit freigeben will, setzt 'cors.allowed-domains'
				// in der config.php; response.php prueft diesen Wert vor den
				// benutzereigenen (Audit G1).
				Cors::class,
				Locale::class,
				Clients::class,
				Files::class,
				LegacyPersonal::class,
				Version::class,
				Tokens::class,
				Quota::class
			];
		}
		return [];
	}

	/**
	 * Gets panel objects with dependencies instantiated from the container
	 * @param string $className
	 * @return array|false
	 */
	public function getBuiltInPanel($className) {
		$panels = [
			// Personal
			Profile::class => new Profile(
				$this->config,
				$this->groupManager,
				$this->userSession,
				$this->lfactory,
				new \OC\Helper\LocaleHelper()
			),
			Password::class => new Password($this->userSession),
			Locale::class => new Locale(
				$this->config,
				$this->userSession,
				$this->lfactory,
				$this->l
			),
			LegacyPersonal::class => new LegacyPersonal($this->helper),
			Clients::class => new Clients($this->config, $this->defaults),
			Version::class => new Version(),
			Files::class => new Files($this->config, $this->urlGenerator, $this->userSession),
			Tokens::class => new Tokens(),
			Cors::class => new Cors(
				$this->userSession,
				$this->urlGenerator,
				$this->config
			),
			// Die Speicheranzeige braucht mehr als den Helfer: den Benutzer
			// (fuer die Groesse des Papierkorbs), den App-Verwalter (ist
			// files_trashbin ueberhaupt an?) und die Konfiguration (die
			// Adresse hinter "Speicher erweitern").
			Quota::class => new Quota(
				$this->helper,
				$this->userSession,
				$this->appManager,
				$this->config,
				$this->dbconnection
			),
			// Admin
			BackgroundJobs::class => new BackgroundJobs($this->config),
			Certificates::class => new Certificates(
				$this->config,
				$this->urlGenerator,
				$this->certificateManager
			),
			Encryption::class => new Encryption(),
			FileSharing::class => new FileSharing($this->config, $this->helper, $this->lfactory),
			Logging::class => new Logging($this->config, $this->urlGenerator, $this->helper),
			Mail::class => new Mail($this->config, $this->helper, $this->userSession),
			AdminVersion::class => new AdminVersion($this->config, $this->defaults),
			AdminClients::class => new AdminClients($this->config, $this->defaults),
			PersistentLocking::class => new PersistentLocking($this->config),
			SecurityWarning::class => new SecurityWarning(
				$this->l,
				$this->config,
				$this->dbconnection,
				$this->helper,
				$this->lockingProvider
			),
			Tips::class => new Tips(),
			LegacyAdmin::class => new LegacyAdmin($this->helper),
			Apps::class => new Apps($this->config),
			License::class => new License($this->licenseManager),
			Legal::class => new Legal($this->config)
		];
		if (isset($panels[$className])) {
			return $panels[$className];
		} else {
			return false;
		}
	}

	/**
	 * Gets all the panels for ownCloud
	 * @param string $type the type of panels to return
	 * @return array of strings
	 */
	public function getPanelsList($type) {
		return \array_merge($this->findRegisteredPanels($type), $this->getBuiltInPanels($type));
	}

	/**
	 * Searches through the currently enabled apps and returns the panels registered
	 * @param string $type the type of panels to return
	 * @return array of strings with panel class names
	 */
	protected function findRegisteredPanels($type) {
		$panels = [];
		foreach ($this->appManager->getEnabledAppsForUser($this->userSession->getUser()) as $app) {
			if (isset($this->appManager->getAppInfo($app)['settings'])) {
				foreach ($this->appManager->getAppInfo($app)['settings'] as $t => $detected) {
					if ($t === $type) {
						// Allow app to register multiple panels of the same type
						$detected = \is_array($detected) ? $detected : [$detected];
						$panels = \array_merge($panels, $detected);
					}
				}
			}
		}
		return $panels;
	}

	/**
	 * Searches through the currently enabled apps and returns the sections registered
	 * @param string $type the type of sections to return
	 * @return ISection[]
	 */
	protected function findRegisteredSections($type) {
		$sections = [];
		foreach ($this->appManager->getEnabledAppsForUser($this->userSession->getUser()) as $app) {
			if (isset($this->appManager->getAppInfo($app)['settings-sections'])) {
				foreach ($this->appManager->getAppInfo($app)['settings-sections'] as $t => $section) {
					if ($t === $type) {
						try {
							$sections[] = \OC::$server->query($section);
						} catch (QueryException $e) {
							$this->logger->error('Settings section not found: '.$section);
						}
					}
				}
			}
		}
		return $sections;
	}

	/**
	 * Attempts to load a ISettings using the class name
	 * @param string $className
	 * @throws QueryException
	 * @return ISettings|false
	 */
	protected function loadPanel($className) {
		try {
			if (!$panel = $this->getBuiltInPanel($className)) {
				$panel = \OC::$server->query($className);
			}
			if (!$panel instanceof ISettings) {
				$this->log->error(
					'Class: {class} not an instance of OCP\Settings\ISettings',
					['class' => $className]
				);
				return false;
			} else {
				return $panel;
			}
		} catch (QueryException $e) {
			$this->log->error(
				'Failed to load panel: {class} with error: {error}',
				[
					'class' => $className,
					'error' => $e->getMessage()
				]
			);
			throw $e;
		}
	}

	/**
	 * Wohin die zusammengelegten Bereiche wandern.
	 *
	 * Der Entwurf führt zehn Bereiche: fünf persönliche und fünf für die
	 * Administration. Die Anwendung hat mehr — und an jedem hängen Panels,
	 * auch solche fremder Apps. Entfernt wird deshalb nichts: die Panels der
	 * entfallenden Bereiche werden auf ihren Zielbereich umgelenkt.
	 *
	 * Ohne diese Umlenkung wäre „Verschlüsselung" nicht verschwunden, sondern
	 * unerreichbar — der Bereich stünde nicht mehr in der Navigation, seine
	 * Panels aber weiter im System.
	 */
	private const BEREICH_ZUSAMMENGELEGT = [
		// Leer: die Bereiche stehen dort, wo die Anwendung sie anlegt.
		//
		// Hier wurden zehn Entwurfsbereiche erzwungen, indem die uebrigen
		// umgelenkt wurden - benutzerdefinierte Gruppen ins Profil, Ablaeufe,
		// Suche und der Markt zu den Apps, Speicher nach Allgemein,
		// Verschluesselung und Anmeldeverfahren zur Sicherheit. Wer eine
		// Einstellung an ihrem gewohnten Platz suchte, fand sie nicht mehr;
		// zugleich blieben in der Verwaltung Punkte stehen, hinter denen
		// nichts lag. Die Anordnung folgt jetzt wieder dem Kern.
		'personal' => [],
		'admin' => [],
	];
	/**
	 * Einzelne Panels, die woanders hingehören als ihr Bereich.
	 *
	 * Die Tabelle darüber verschiebt ganze Bereiche. Diese hier verschiebt
	 * einzelne Karten: der Entwurf ordnet sie anders zu, als die Anwendung sie
	 * angelegt hat. Der Hinweis auf die Client-Anwendungen und die
	 * Versionsangabe standen im persönlichen Profil, gehören aber in die
	 * Administration — sie betreffen die Installation, nicht das Konto.
	 *
	 * Schlüssel ist der Klassenname, Wert die Zielsektion.
	 */
	private const PANEL_ZUORDNUNG = [
		'OCA\Activity\PersonalPanel' => 'notifications',
		'OCA\Notifications\Panels\Personal\NotificationsPanel' => 'notifications',
		'OC\Settings\Panels\Personal\Clients' => 'additional',
		'OC\Settings\Panels\Personal\Version' => 'additional',
	];

	/**
	 * Find and return ISettings for the given type
	 * @param string $type of panels to load
	 * @return array of ISettings
	 */
	public function loadPanels($type) {
		// If already loaded just return
		if (!empty($this->panels[$type])) {
			return $this->panels[$type];
		}
		// Find the panels from info xml
		$panels = $this->getPanelsList($type);
		// Load the classes using the server container
		if (empty($panels)) {
			return [];
		}
		foreach ($panels as $panelClassName) {
			// Attempt to load the panel
			try {
				$panel = $this->loadPanel($panelClassName);
				if ($panel !== false) {
					$kennung = $panel->getSectionID();
					$umlenkung = self::BEREICH_ZUSAMMENGELEGT[$type] ?? [];
					if (isset($umlenkung[$kennung])) {
						$kennung = $umlenkung[$kennung];
					}
					// Einzelne Karten stehen woanders als ihr Bereich.
					$klasse = \get_class($panel);
					if (isset(self::PANEL_ZUORDNUNG[$klasse])) {
						$kennung = self::PANEL_ZUORDNUNG[$klasse];
					}
					$section = $this->loadSection($type, $kennung);
					$this->panels[$type][$section->getID()][] = $panel;
					$this->sections[$type][$section->getID()] = $section;
				}
			} catch (QueryException $e) {
				// Just skip this panel, either its section or panel could not be loaded
			}
		}
		// Return the panel array sorted
		foreach ($this->panels[$type] as $sectionID => $section) {
			$this->panels[$type][$sectionID] = $this->sortOrder($this->panels[$type][$sectionID]);
		}
		// sort section array
		$this->sections[$type] = $this->sortOrder($this->sections[$type]);
		return $this->panels[$type];
	}

	/**
	 * Return the section object for the corresponding type and sectionID
	 * @param string $type
	 * @param string $sectionID
	 * @throws QueryException
	 * @return ISection
	 */
	protected function loadSection($type, $sectionID) {
		// Load built in sections
		foreach ($this->getBuiltInSections($type) as $section) {
			if ($section->getID() === $sectionID) {
				return $section;
			}
		}

		// Load sections from registered list
		foreach ($this->findRegisteredSections($type) as $section) {
			if ($section->getID() === $sectionID) {
				return $section;
			}
		}

		$this->log->error('Section id not found: "'.$sectionID.'". Apps should register settings sections in info.xml');
		throw new QueryException();
	}

	/**
	 * Sort the array of ISettings or ISections by their priority attribute
	 * A lower priority number means that the item should appear first.
	 * @param array $objects (ISections or ISettings)
	 * @return array
	 */
	protected function sortOrder($objects) {
		\usort($objects, function ($a, $b) {
			/** @var ISection | ISettings $a */
			/** @var ISection | ISettings $b */
			return $b->getPriority() - $a->getPriority();
		});
		return $objects;
	}
}
