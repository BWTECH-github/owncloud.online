<?php
/**
 * @author Adam Williamson <awilliam@redhat.com>
 * @author Bart Visscher <bartv@thisnet.nl>
 * @author Christopher Schäpers <kondou@ts.unde.re>
 * @author Clark Tomlinson <fallen013@gmail.com>
 * @author Hendrik Leppelsack <hendrik@leppelsack.de>
 * @author Joas Schilling <coding@schilljs.com>
 * @author Jörn Friedrich Dreyer <jfd@butonic.de>
 * @author Lukas Reschke <lukas@statuscode.ch>
 * @author Michael Gapczynski <GapczynskiM@gmail.com>
 * @author Morris Jobke <hey@morrisjobke.de>
 * @author Philipp Schaffrath <github@philippschaffrath.de>
 * @author Remco Brenninkmeijer <requist1@starmail.nl>
 * @author Robin Appelman <icewind@owncloud.com>
 * @author Robin McCorkell <robin@mccorkell.me.uk>
 * @author Roeland Jago Douma <rullzer@owncloud.com>
 * @author Thomas Müller <thomas.mueller@tmit.eu>
 * @author Victor Dubiniuk <dubiniuk@owncloud.com>
 * @author Peter Prochaska <info@peter-prochaska.de>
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
 * Modified by BW-Tech GmbH on 2026-10-07.
 * Changes:
 *   - minify bundled app JS/CSS (apps/files & co)
 *   - serve minified core/settings JS+CSS when a .min sibling exists
 *   - expose the catalog language as data-locale, translate the menu entries
 */
namespace OC;

use OCP\License\ILicenseManager;

class TemplateLayout extends \OC_Template {
	private static $versionHash = '';

	/**
	 * @var \OCP\IConfig
	 */
	private $config;

	/**
	 * Adressen, die bereits in einem Bestand stehen - je Bestand ein Satz.
	 *
	 * Fuellt appendAsset(); siehe die Begruendung dort.
	 *
	 * @var array<string, array<string, true>>
	 */
	private $gesehen = [];

	/**
	 * @param string $renderAs
	 * @param string $appId application id
	 */
	public function __construct($renderAs, $appId = '') {
		// yes - should be injected ....
		$this->config = \OC::$server->getConfig();

		// Traegt diese Anfrage das nackte Grundlayout (core/templates/
		// layout.base.php)? Gesetzt wird die Antwort weiter unten, in dem
		// Zweig, der sie faellt - siehe dort.
		$grundlayout = false;

		// Decide which page we show
		if ($renderAs == 'user') {
			parent::__construct('core', 'layout.user');
			if (\in_array(\OC_App::getCurrentApp(), ['settings','admin', 'help']) !== false) {
				$this->assign('bodyid', 'body-settings');
			} else {
				$this->assign('bodyid', 'body-user');
			}

			// Die Unternavigation der Einstellungen auf einer fremden
			// App-Seite - heute genau eine: dem Markt.
			//
			// Warum ueberhaupt: der Markt steht NUR in den Einstellungen, aus
			// der Seitenleiste ist er entfernt (siehe groupNavigation()). Wer
			// ihn oeffnet, verlor damit bisher die ganze
			// Einstellungs-Navigation und kam nur ueber das Zahnrad zurueck.
			//
			// Warum hier und nicht in der Vorlage der Markt-App: die
			// Vue-Anwendung des Marktes montiert auf '.app-market', und
			// dieser Waehler trifft #content SELBST - layout.user.php gibt
			// ihm die Klasse app-<appid>. Beim Montieren wird das Element
			// ersetzt; alles, was darin steht, ist danach weg. Die Spalte
			// muss also ein Geschwister von #content sein, und das kann nur
			// das Layout bauen. Die Markt-App bleibt dadurch unberuehrt.
			//
			// Gebaut wird die Liste NICHT hier, sondern in derselben
			// Teilvorlage, die auch die Einstellungsseite einbindet
			// (settings/templates/settingsNavigation.php). Es gibt sie also
			// genau einmal - und weil die Einstellungsseite sie selbst
			// einbindet, steht sie dort auch kein zweites Mal.
			// Die laufende App kommt aus dem Parameter, NICHT aus
			// \OC_App::getCurrentApp(): das liefert bei den Adressen der
			// Form /index.php/apps/<app>/ eine leere Zeichenkette (es
			// zerlegt den Skriptnamen "index.php" und findet darin keinen
			// Ordner "apps"). Fuer /index.php/settings/... geht es gut - der
			// Fehler faellt deshalb nur bei App-Seiten auf.
			$this->assign('subnav', '');
			if ($appId === 'market') {
				$unterNavigation = new \OC_Template('settings', 'settingsNavigation', '', false);
				// Woran der Bauer erkennt, welcher Eintrag hervorzuheben
				// ist. Auf der Einstellungsseite sagen ihm das 'type' und
				// 'sectionid', hier die laufende App.
				$unterNavigation->assign('laufendeApp', $appId);
				$this->assign('subnav', $unterNavigation->fetchPage());
			}

			// Code integrity notification
			$integrityChecker = \OC::$server->getIntegrityCodeChecker();
			if (\OC_User::isAdminUser(\OC_User::getUser()) && $integrityChecker->isCodeCheckEnforced() && !$integrityChecker->hasPassedCheck()) {
				\OCP\Util::addScript('core', 'integritycheck-failed-notification');
			}

			// grace period notification
			$shouldShowGracePopup = $this->config->getSystemValue('grace_period.demo_key.show_popup', true);
			$licenseManager = \OC::$server->getLicenseManager();
			$gracePeriod = $licenseManager->getGracePeriod();
			$isGracePeriodActive = $gracePeriod && \time() < $gracePeriod['end'];
			if ($shouldShowGracePopup && \OC_User::isAdminUser(\OC_User::getUser()) && $isGracePeriodActive) {
				\OCP\Util::addScript('core', 'license-trial-notification');
			}

			// license state notification (only if the license isn't valid and isn't missing)
			$licenseState = $licenseManager->getLicenseStateFor('core');
			$shouldShowLicenseState = $licenseState !== ILicenseManager::LICENSE_STATE_VALID &&
				$licenseState !== ILicenseManager::LICENSE_STATE_MISSING;
			if (\OC_User::isAdminUser(\OC_User::getUser()) && $shouldShowLicenseState) {
				\OCP\Util::addScript('core', 'license-state-notification');
			}

			// Add navigation entry
			$this->assign('application', '');
			$this->assign('appid', $appId);
			// „Neu“ oben in der Seitenleiste, auf Start und in den Dateien
			// (core/templates/layout.user.php, apps/files/js/neu.js).
			$this->assign('ocoNeu', self::neuZustand($appId));
			$navigation = \OC_App::getNavigation();
			$this->assign('navigation', $navigation);
			$settingsNavigation = \OC_App::getSettingsNavigation();
			$this->assign('settingsnavigation', $settingsNavigation);
			foreach ($navigation as $entry) {
				if ($entry['active']) {
					$this->assign('application', $entry['name']);
					break;
				}
			}

			foreach ($settingsNavigation as $entry) {
				if ($entry['active']) {
					$this->assign('application', $entry['name']);
					break;
				}
			}
			// Einstellungen: Kopfleiste und Fenstertitel nennen den Bereich
			// („Sicherheit"), nicht nur „Einstellungen" - sonst hießen alle
			// Bereiche im Verlauf und auf dem Telefon gleich. Der Titel trägt
			// dazu die Gruppe, weil Persönlich und Administration gleichnamige
			// Bereiche haben (Speicher, Sicherheit, Teilen, Zusätzlich).
			$this->assign('ocoTitelGruppe', '');
			if ($appId === 'settings') {
				$bereich = $this->einstellungsBereich();
				if ($bereich !== null) {
					$this->assign('ocoTitelGruppe', $bereich[1] ?? '');
					$this->assign('application', $bereich[0]);
				}
			}
			// Die Seitenleiste des Entwurfs ist eine Konstante: sie zeigt die
			// Ansichten der Dateien-App (Alle Dateien, Favoriten, Geteilt,
			// Links, Papierkorb) auf jeder Seite, nicht nur innerhalb der
			// App. Ausserhalb liefert die App ihre Navigation nicht mit -
			// deshalb wird sie hier aus derselben Quelle aufgebaut, aus der
			// die App sie baut. Laeuft die Dateien-App gerade selbst, bleibt
			// die Liste leer und ihre eigene Navigation uebernimmt.
			$this->assign('fileviews', $this->getFileViews($appId));

			// Die Seitenleiste gliedert sich in drei Bloecke: oben der
			// Einstieg, in der Mitte die Ansichten der Dateien, unten die
			// uebrigen Apps. Ohne diese Gliederung wachsen die Apps
			// zwischen Start und Dateien hinein, sobald welche dazukommen.
			$this->assign('navgroups', $this->groupNavigation($navigation));

			// Auf schmalen Fenstern taugt die Seitenleiste nicht als
			// Hauptnavigation. Der Entwurf setzt dort eine Leiste unten
			// mit den wichtigsten Zielen (Entwurf 10).
			$this->assign('tabbar', $this->buildTabBar($appId));

			$userDisplayName = \OC_User::getDisplayName();
			$this->assign('user_displayname', $userDisplayName);
			$this->assign('user_uid', \OC_User::getUser());
			$avatarsEnabled = $this->config->getSystemValue('enable_avatars', true) === true;
			$this->assign('enableAvatars', $avatarsEnabled);

			if (!$avatarsEnabled || \OC_User::getUser() === false) {
				$this->assign('userAvatarSet', false);
			} else {
				$this->assign('userAvatarSet', \OC::$server->getAvatarManager()->getAvatar(\OC_User::getUser())->exists());
			}
		} elseif ($renderAs == 'error') {
			parent::__construct('core', 'layout.guest', '', false);
			$this->assign('bodyid', 'body-login');
		} elseif ($renderAs == 'guest') {
			parent::__construct('core', 'layout.guest');
			$this->assign('bodyid', 'body-login');
		} else {
			parent::__construct('core', 'layout.base');
			// Nur dieser Zweig liefert das nackte Grundlayout aus - heute ist
			// das allein die oeffentliche Linkseite (files_sharing). Die
			// Wahrheit darueber steht NUR hier: eine zweite Namensliste in
			// einer Hilfsfunktion liefe beim naechsten neuen renderAs still
			// auseinander. Deshalb wird das Ergebnis durchgereicht, statt es
			// unten noch einmal zu erraten.
			$grundlayout = true;
		}
		// Send the language to our layouts
		$lang = \OC::$server->getL10NFactory()->findLanguage();
		// Der Katalogname bleibt für JavaScript lesbar (data-locale):
		// OC.getLocale() las bisher lang="de-DE" und baute daraus de-DE.json -
		// OC.L10N.load und der Markt (vue-gettext, Schlüssel de_DE) fielen für
		// de_DE/de_AT/de_CH auf Englisch zurück (gemessen 07.10.2026).
		$this->assign('locale', $lang);
		if ($lang === 'sr@latin') {
			$lang = 'sr';
		}
		// Der Wert landet unveraendert im lang-Attribut von <html> - und dort
		// gilt BCP 47, nicht die Schreibweise der Uebersetzungskataloge.
		//
		// Die Kataloge heissen 'de_DE', 'pt_BR', 'zh_CN'; der Unterstrich ist
		// in einem Sprachkennzeichen nicht zulaessig. Abgemeldet stand deshalb
		// <html lang="de_DE"> auf der Anmeldeseite: Browser und
		// Vorleseprogramme konnten das Kennzeichen nicht zuordnen und lasen
		// die Seite in der Standardstimme. Angemeldet fiel es nicht auf, weil
		// dort meist das kurze 'de' gewaehlt ist. Uebersetzt wird weiter mit
		// dem urspruenglichen Wert - umgeschrieben wird nur, was in die
		// Vorlage geht.
		$this->assign('language', \str_replace(['_', '@'], '-', $lang));

		if (\OC::$server->getSystemConfig()->getValue('installed', false)) {
			if (empty(self::$versionHash)) {
				$v = \OC_App::getAppVersions();
				$v['core'] = \implode('.', \OCP\Util::getVersion());
				// Build-Stempel der Minifikate und Sprachdateien (Formel in
				// build/asset-stempel.js). Ohne ihn bliebe ?v= bei CSS/JS- und
				// Übersetzungsänderungen gleich, und Browser hielten wegen
				// "max-age=15778463, immutable" an der alten Fassung fest -
				// gesehen am 08.09.2026 (Zeilenmarkierung kam nie an) und am
				// 15.09.2026 (kaputte core/l10n/de.js blieb im Browser).
				$stempel = @\file_get_contents(\OC::$SERVERROOT . '/core/asset-stamp');
				if ($stempel !== false) {
					$v['assets'] = \trim($stempel);
				}
				self::$versionHash = \md5(\implode(',', $v));
			}
		} else {
			self::$versionHash = \md5('not installed');
		}

		// Die Schrift-Blaetter stehen fest in layout.user.php, weil sie vor
		// allem anderen geladen werden sollen. Damit umgehen sie den Weg, auf
		// dem jedes andere Asset seinen Versionsstempel bekommt - und die
		// .htaccess laesst Blaetter ein halbes Jahr als 'immutable' liegen.
		// Ohne Stempel erreicht eine geaenderte Schrift also niemanden, der
		// die Seite schon einmal besucht hat.
		$this->assign('versionHash', self::$versionHash);

		// Add the js files
		$jsFiles = self::findJavascriptFiles(\OC_Util::$scripts);
		$jsFiles = self::dropShellScripts($jsFiles, $renderAs);
		$this->assign('jsfiles', []);
		if ($this->config->getSystemValue('installed', false) && $renderAs != 'error') {
			$this->appendAsset('jsfiles', \OC::$server->getURLGenerator()->linkToRoute('js_config', ['v' => self::$versionHash]));
		}
		foreach ($jsFiles as $info) {
			$web = $info[1];
			$file = self::preferMinified($info);
			$this->appendAsset('jsfiles', $web.'/'.$file . '?v=' . self::$versionHash);
		}

		// Add the css files
		$cssFiles = self::findStylesheetFiles(\OC_Util::$styles);
		$cssFiles = self::dropLegacyDesignLayer($cssFiles, $renderAs, $grundlayout);
		$cssFiles = self::designLayerLast($cssFiles);
		$this->assign('cssfiles', []);
		$this->assign('printcssfiles', []);
		foreach ($cssFiles as $info) {
			$web = $info[1];
			// Detect the print variant on the ORIGINAL name — a foo.print.css that
			// gets swapped to foo.print.min.css must still land in the print bucket.
			$isPrint = \substr($info[2], -\strlen('print.css')) === 'print.css';
			$file = self::preferMinified($info);

			if ($isPrint) {
				$this->appendAsset('printcssfiles', $web.'/'.$file . '?v=' . self::$versionHash);
			} else {
				$this->appendAsset('cssfiles', $web.'/'.$file . '?v=' . self::$versionHash);
			}
		}
	}

	/**
	 * Split the main navigation into the blocks of the sidebar.
	 *
	 * Der Entwurf zeigt eine kurze, ruhige Liste. Jede zusaetzlich
	 * installierte App landete bisher mitten darin - zwischen "Start" und den
	 * Ansichten der Dateien. Deshalb:
	 *
	 *   primary  Start
	 *   apps     alles Uebrige, aufklappbar unter "Menue"
	 *
	 * @param array $navigation Ergebnis von OC_App::getNavigation()
	 * @return array{primary: array, apps: array}
	 */
	private function groupNavigation(array $navigation): array {
		$primaer = ['dashboard'];
		$gruppen = ['primary' => [], 'apps' => []];

		foreach ($navigation as $eintrag) {
			$id = (string)($eintrag['id'] ?? '');
			if ($id === 'files') {
				// "Dateien" ist als "Alle Dateien" Teil der Ansichten darunter.
				// Der Markt steht seit 02.12.2026 wieder im Menue wie im alten
				// Drei-Punkte-Menue (Nutzerwunsch) und zusaetzlich in der
				// Administration; sein Eintrag gilt nur fuer Admins (info.xml).
				continue;
			}
			if (\in_array($id, $primaer, true)) {
				$gruppen['primary'][] = $eintrag;
			} else {
				$gruppen['apps'][] = $eintrag;
			}
		}

		// Die Reihenfolge kommt aus dem Kern und bleibt es auch: OC_App::
		// getNavigation() sortiert nach der 'order' der info.xml, und genau
		// diese Folge zeigt die Oberflaeche von owncloud.online seit jeher -
		// Dateien, Aktivitaet, Galerie, Buero, Gruppen, Markt. Hier wurde
		// stattdessen alphabetisch sortiert; die Punkte standen danach in
		// einer anderen Folge als im Kern, ohne dass sich daran etwas
		// einstellen liess.

		return $gruppen;
	}

	/**
	 * Views of the files app, for the permanent sidebar.
	 *
	 * Die Dateien-App meldet ihre Ansichten in einem eigenen
	 * Navigationsmanager an - dieselbe Quelle, aus der sie ihre
	 * #app-navigation baut. Von dort gelesen bleibt die Liste richtig, auch
	 * wenn Apps Ansichten hinzufuegen (Tags, Papierkorb, externe Speicher)
	 * oder wegfallen.
	 *
	 * @param string $appId laufende App
	 * @return array<int, array{id:string,name:string,href:string}>
	 */
	/**
	 * Name des laufenden Einstellungsbereichs und seine Gruppe für den
	 * Fenstertitel, oder null außerhalb von /settings/personal und /admin.
	 *
	 * @return string[]|null [Bereich, Gruppe]
	 */
	private function einstellungsBereich() {
		$anfrage = \OC::$server->getRequest();
		try {
			$pfad = (string)$anfrage->getPathInfo();
		} catch (\Exception $e) {
			return null;
		}
		if (!\preg_match('#^/settings/(personal|admin)\b#', $pfad, $treffer)) {
			return null;
		}
		$typ = $treffer[1];
		$nav = \OC\Settings\NavigationBuilder::ausServer()->baue(
			$typ,
			(string)$anfrage->getParam('sectionid', 'general')
		);
		foreach ($nav[$typ === 'admin' ? 'adminNav' : 'personalNav'] as $eintrag) {
			if (!empty($eintrag['active'])) {
				$gruppe = $typ === 'admin'
					? \OC::$server->getL10N('settings')->t('Admin')
					: \OC::$server->getL10N('lib')->t('Settings');
				return [(string)$eintrag['name'], (string)$gruppe];
			}
		}
		return null;
	}

	private function getFileViews(string $appId): array {
		// Innerhalb der Dateien-App liefert die App ihre Navigation selbst.
		if ($appId === 'files' || !\class_exists('OCA\Files\App')) {
			return [];
		}
		try {
			// Die Dateien-App legt ihren Manager als \OC\NavigationManager an;
			// getAll() steht nur dort, nicht in INavigationManager. Gleiche
			// Angabe wie in OCA\Files\Controller\ViewController.
			$navigation = \OCA\Files\App::getNavigationManager();
			'@phan-var \OC\NavigationManager $navigation';
			$eintraege = $navigation->getAll();
		} catch (\Throwable) {
			return [];
		}

		// "Favoriten" meldet die Dateien-App erst beim Aufbau ihrer eigenen
		// Seite an (ViewController::index). Ausserhalb fehlt der Eintrag
		// deshalb - er wird hier ergaenzt, an seinem Platz in der Reihenfolge.
		$hatFavoriten = false;
		foreach ($eintraege as $eintrag) {
			if (($eintrag['id'] ?? '') === 'favorites') {
				$hatFavoriten = true;
				break;
			}
		}
		if (!$hatFavoriten) {
			$eintraege[] = [
				'id'    => 'favorites',
				'order' => 5,
				'name'  => \OC::$server->getL10N('files')->t('Favorites'),
			];
		}

		\usort($eintraege, static function ($a, $b) {
			return ((int)($a['order'] ?? 100)) <=> ((int)($b['order'] ?? 100));
		});

		$basis = \OC::$server->getURLGenerator()->linkToRoute('files.view.index');
		$ansichten = [];
		foreach ($eintraege as $eintrag) {
			if (empty($eintrag['id'])) {
				continue;
			}
			$id = (string)$eintrag['id'];
			$ansichten[] = [
				'id'   => $id,
				'name' => (string)($eintrag['name'] ?? $id),
				'href' => $id === 'files' ? $basis . '?dir=/' : $basis . '?view=' .
\rawurlencode($id),
			];
		}
		return $ansichten;
	}

	/**
	 * Die untere Reiterleiste fuer schmale Fenster (Entwurf 10).
	 *
	 * Vier Ziele, die auf jedem Geraet gleich bleiben: Start, Dateien, Geteilt,
	 * Papierkorb. Die Namen kommen aus denselben Quellen wie die Seitenleiste,
	 * damit sie uebersetzt sind und nicht auseinanderlaufen. Fehlt eine App,
	 * faellt ihr Eintrag weg statt ins Leere zu zeigen.
	 *
	 * @return array<int,array{id:string,name:string,href:string,icon:string,active:bool}>
	 */
	private function buildTabBar(string $appId): array {
		$urls = \OC::$server->getURLGenerator();
		$appManager = \OC::$server->getAppManager();
		$benutzer = \OC::$server->getUserSession()->getUser();

		$reiter = [];

		if ($benutzer !== null && $appManager->isEnabledForUser('dashboard', $benutzer)) {
			$reiter[] = [
				'id'   => 'dashboard',
				'name' => \OC::$server->getL10N('dashboard')->t('Start'),
				'href' => $urls->linkToRoute('dashboard.page.index'),
				'icon' => $urls->imagePath('core', 'places/home.svg'),
			];
		}

		if ($benutzer !== null && $appManager->isEnabledForUser('files', $benutzer)) {
			// Die Namen kommen aus der Navigation der Dateien-App. Sie dort
			// abzuschreiben waere ein zweiter Wortlaut, der in den Katalogen
			// fehlt und darum ueberall englisch bliebe.
			$symbole = [
				'files'     => 'filetypes/folder.svg',
				'sharingin' => 'actions/share.svg',
				'trashbin'  => 'actions/delete.svg',
			];
			$basis = $urls->linkToRoute('files.view.index');
			$bekannt = [];
			foreach ($this->getFileViews('') as $ansicht) {
				$bekannt[$ansicht['id']] = $ansicht;
			}
			foreach ($symbole as $id => $symbol) {
				if (!isset($bekannt[$id])) {
					continue;
				}
				$reiter[] = [
					'id'   => $id,
					'name' => $bekannt[$id]['name'],
					'href' => $id === 'files' ? $basis . '?dir=/' : $basis . '?view=' . \rawurlencode($id),
					'icon' => $urls->imagePath('core', $symbol),
				];
			}
		}

		// Die laufende App markieren. Innerhalb der Dateien-App entscheidet
		// die Ansicht, welcher der drei Eintraege gilt.
		// ?view[]=x kommt als Feld an. Der Wert wird nur verglichen, nie
		// ausgegeben - eine Umwandlung waere trotzdem eine Warnung im Log.
		$ansicht = isset($_GET['view']) && \is_string($_GET['view']) ? $_GET['view'] : '';
		foreach ($reiter as &$eintrag) {
			if ($appId === 'files') {
				$eintrag['active'] = $ansicht === ''
					? $eintrag['id'] === 'files'
					: $eintrag['id'] === $ansicht;
			} else {
				$eintrag['active'] = $eintrag['id'] === $appId;
			}
		}
		unset($eintrag);

		return $reiter;
	}

	/**
	 * Ob der angemeldete Benutzer im eigenen Stammordner anlegen darf.
	 */
	/**
	 * Zustand des Knopfs „Neu“ in der Seitenleiste.
	 *
	 * Er steht nur auf Start und in der Dateien-App - nur dort gibt es den
	 * Uploader und das Neu-Menü der Dateien. Wo die laufende Ansicht nichts
	 * anlegt (Start, Favoriten, Geteilt, Papierkorb …), legt er im Stammordner
	 * an; deshalb hängt er am Anlegerecht dort.
	 *
	 * @return string 'an' (Stammordner beschreibbar), 'wartet' (Dateien-App
	 *                ohne Recht im Stammordner, etwa Gäste: der Knopf erscheint
	 *                erst in einem Ordner, der das Anlegen erlaubt) oder ''
	 */
	private static function neuZustand(string $appId): string {
		if ($appId !== 'dashboard' && $appId !== 'files') {
			return '';
		}
		if (self::startDarfAnlegen()) {
			return 'an';
		}
		return $appId === 'files' ? 'wartet' : '';
	}

	private static function startDarfAnlegen(): bool {
		try {
			$ordner = \OC::$server->getUserFolder();
			return $ordner !== null && $ordner->isCreatable();
		} catch (\Throwable $e) {
			return false;
		}
	}

	/**
	 * Nimmt die Skripte des Redesigns von den Gastseiten.
	 *
	 * Sie tun dort nichts: jede ihrer Funktionen steigt sofort wieder aus,
	 * weil body.oco-shell fehlt - die Klasse setzt allein layout.user.php.
	 * Registriert werden sie trotzdem, weil beim Aufbau der Vorlagen noch
	 * nicht feststeht, welche Seite am Ende ausgeliefert wird (siehe den
	 * Kommentar in lib/private/legacy/template.php). Entschieden wird es
	 * deshalb hier, wo renderAs bekannt ist.
	 */
	private static function dropShellScripts(array $jsFiles, string $renderAs): array {
		if ($renderAs === 'user') {
			return $jsFiles;
		}
		return \array_values(\array_filter($jsFiles, static function ($info) {
			$name = $info[2] ?? '';
			return \strpos($name, 'owncloud-online-shell') === false
				&& \strpos($name, 'owncloud-online-screens') === false
				&& \strpos($name, 'owncloud-online-counters') === false;
		}));
	}

	/**
	 * Remove the previous design layer from the product interface.
	 *
	 * owncloud-online-modern.css ist die Design-Ebene der vorherigen Runde:
	 * 107 KB, die praktisch jeden Selektor der Oberflaeche belegen. Fuer das
	 * neue Geruest ist sie die Hauptursache dafuer, dass der Entwurf nicht
	 * durchschlaegt - sie ueberschreibt es an fast jeder Stelle.
	 *
	 * In der Produktoberflaeche (renderAs 'user') wird sie deshalb gar nicht
	 * mehr ausgeliefert. Ueberall sonst bleibt sie: die Anmeldeseite, die
	 * Installation, die Aktualisierung und die oeffentlichen Freigabeseiten
	 * sehen unveraendert aus. Das Login ist die harte Bedingung des Entwurfs.
	 *
	 * @param array $cssFiles Liste aus findStylesheetFiles()
	 * @param string $renderAs Layout, das ausgeliefert wird
	 * @param bool $grundlayout traegt die Anfrage core/templates/layout.base.php?
	 *                          Nur dort greift owncloud-online-public.css; auf
	 *                          Anmeldung, Installation und Fehlerseite (alle
	 *                          body#body-login) trifft kein Selektor daraus,
	 *                          und jede kuenftige unspezifische Regel - etwa an
	 *                          .button oder .bubble - traefe sie mit.
	 * @return array dieselbe Liste, in der Produktoberflaeche ohne die alte Ebene
	 */
	private static function dropLegacyDesignLayer(array $cssFiles, string $renderAs, bool $grundlayout = false): array {
		if ($renderAs !== 'user') {
			// Umgekehrt gilt dasselbe: auf den Gastseiten - Anmeldung,
			// oeffentlicher Link, Fehlerseiten - greift kein einziger Selektor
			// der neuen Ebene. Sie haengt durchgehend an body.oco-shell, und
			// diese Klasse setzt allein layout.user.php. Gemessen wurden auf
			// der Anmeldeseite 102 KB, die nichts bewirken.
			//
			// Die alte Ebene (owncloud-online-modern) bleibt dort: sie macht
			// das Aussehen der Anmeldeseite, und das soll so bleiben.
			return \array_values(\array_filter($cssFiles, static function ($info) use ($grundlayout) {
				$name = $info[2] ?? '';
				if (\strpos($name, 'owncloud-online-public') !== false) {
					// Das Blatt der oeffentlichen Linkseite gehoert allein auf
					// das Grundlayout.
					return $grundlayout;
				}
				return \strpos($name, 'owncloud-online-shell') === false
					&& \strpos($name, 'owncloud-online-screens') === false;
			}));
		}
		return \array_values(\array_filter($cssFiles, static function ($info) {
			$name = $info[2] ?? '';
			return \strpos($name, 'owncloud-online-modern') === false
				&& \strpos($name, 'owncloud-online-public') === false;
		}));
	}

	/**
	 * Move the owncloud.online design layer to the end of the stylesheet list.
	 *
	 * Die Design-Ebene wird in template.php beim Aufbau der Vorlagen angemeldet.
	 * Apps melden ihre Stylesheets aber SPAETER an - beim Aufruf ihrer Seite.
	 * Damit stand die Design-Ebene an Stelle 19 von 36, und 16 App-Stylesheets
	 * kamen danach. Bei gleicher Spezifitaet gewinnt das spaetere Blatt; genau
	 * deshalb steht die Design-Ebene voller `!important`, nur um gegen die
	 * App-Stylesheets anzukommen.
	 *
	 * Diese Umsortierung dreht die Reihenfolge einmal an der richtigen Stelle
	 * um. Sie aendert nichts am Inhalt der Blaetter - aber sie ist die
	 * Voraussetzung dafuer, die `!important` schrittweise loswerden zu koennen.
	 *
	 * @param array $cssFiles Liste aus findStylesheetFiles()
	 * @return array dieselbe Liste, Design-Ebene ans Ende sortiert
	 */
	private static function designLayerLast(array $cssFiles): array {
		$design = [];
		$rest = [];
		foreach ($cssFiles as $info) {
			// $info[2] ist der Dateiname, wie er angemeldet wurde. Das Geruest
			// liegt hinter der Design-Ebene, damit es deren Regeln ergaenzen
			// kann, ohne dafuer !important zu brauchen.
			$name = $info[2] ?? '';
			if (\strpos($name, 'owncloud-online-modern') !== false) {
				$design[0] = $info;
			} elseif (\strpos($name, 'owncloud-online-shell') !== false) {
				$design[1] = $info;
			} elseif (\strpos($name, 'owncloud-online-screens') !== false) {
				$design[2] = $info;
			} elseif (\strpos($name, 'owncloud-online-public') !== false) {
				$design[3] = $info;
			} else {
				$rest[] = $info;
			}
		}
		// Die Reihenfolge innerhalb der Design-Ebene ist fest: Design-Ebene,
		// Geruest, Screens, oeffentliche Linkseite. ksort() haelt sie
		// unabhaengig davon ein, in welcher Reihenfolge die Blaetter
		// angemeldet wurden. Geruest/Screens und die Linkseite schliessen
		// einander ohnehin aus - dropLegacyDesignLayer() laesst nie beide
		// zugleich durch.
		\ksort($design);
		return \array_merge($rest, $design);
	}

	/**
	 * Haengt eine Adresse an einen Bestand, aber jede nur einmal.
	 *
	 * Die beiden Doublettenpruefungen davor greifen zu frueh, um das zu
	 * leisten:
	 *
	 *   1. OC_Util::addExternalResource() vergleicht die ANGEMELDETEN Namen.
	 *      'core/vendor/select2/select2' und 'core/vendor/select2/select2.min'
	 *      sind zwei verschiedene Zeichenketten.
	 *   2. Der Ressourcen-Sucher vergleicht den aufgeloesten Dateipfad.
	 *      select2.js und select2.min.js sind zwei verschiedene Dateien.
	 *
	 * Gleich werden die beiden erst eine Zeile spaeter, in preferMinified():
	 * dort wird aus select2.js sein .min-Zwilling - und damit dieselbe Adresse,
	 * die schon im Bestand steht. Genau dort, nach der Umschreibung, gehoert
	 * die Pruefung also hin.
	 *
	 * Was das kostet, ist gemessen: /index.php/settings/personal lud
	 * core/vendor/select2/select2.min.js zweimal (70 KB), die Apps-Verwaltung
	 * core/vendor/handlebars/handlebars.min.js zweimal (89 KB) - jeweils samt
	 * eigener Anfrage.
	 *
	 * Der zweite Grund wiegt schwerer als die Bytes, auch wenn er hier nicht
	 * eingetreten ist: eine Bibliothek ein zweites Mal auszufuehren setzt ihre
	 * Schnittstellen neu und verwirft alles, was sich zwischen beiden Laeufen
	 * an sie gehaengt hat - Handlebars-Helfer, Laufzeitkorrekturen,
	 * Erweiterungen. Bei select2 3.5.4 passiert das nicht, die Bibliothek
	 * steigt bei `window.Select2 !== undefined` selbst wieder aus (select2.js:45,
	 * am laufenden Produkt nachgeprueft: der Waechter fuer CVE-2016-10744 blieb
	 * auch mit zwei Verweisen aktiv). Bei Handlebars entschied allein die
	 * Reihenfolge - settings/js/admin-apps.js meldet seine Helfer zufaellig
	 * hinter dem zweiten Verweis an. Auf so etwas soll sich nichts verlassen
	 * muessen.
	 *
	 * @param string $bestand 'jsfiles', 'cssfiles' oder 'printcssfiles'
	 * @param string $url     fertige Adresse samt Versionsstempel
	 */
	private function appendAsset(string $bestand, string $url): void {
		if (isset($this->gesehen[$bestand][$url])) {
			return;
		}
		$this->gesehen[$bestand][$url] = true;
		$this->append($bestand, $url);
	}

	/**
	 * Prefer a pre-generated `.min.js` / `.min.css` sibling when one exists on disk.
	 *
	 * Scoped to roots inside SERVERROOT: core, settings and the bundled apps
	 * (whose resource root is their app directory). Resources resolving against
	 * a root outside the server directory (custom apps_paths) are returned
	 * untouched. When no minified sibling exists (e.g. a development checkout
	 * that never ran `make minify-assets`, or an app installed at runtime)
	 * the original file is returned, so behaviour is identical to before. The
	 * global `?v=` cache-busting hash is applied by the caller to whatever is
	 * returned.
	 *
	 * @param array{0:string,1:string,2:string} $info [root, webRoot, relFile]
	 * @return string the relative file to emit (possibly the .min variant)
	 */
	private static function preferMinified(array $info): string {
		$root = $info[0];
		$file = $info[2];
		if ($root !== \OC::$SERVERROOT && \strpos($root, \OC::$SERVERROOT . '/') !== 0) {
			return $file;
		}
		if (\substr($file, -3) === '.js') {
			$ext = '.js';
		} elseif (\substr($file, -4) === '.css') {
			$ext = '.css';
		} else {
			return $file;
		}
		$minSuffix = '.min' . $ext;
		if (\substr($file, -\strlen($minSuffix)) === $minSuffix) {
			return $file;
		}
		$minFile = \substr($file, 0, -\strlen($ext)) . $minSuffix;
		if (\is_file($root . '/' . $minFile)) {
			return $minFile;
		}
		return $file;
	}

	/**
	 * @param array $styles
	 * @return array
	 */
	public static function findStylesheetFiles($styles) {
		$locator = new \OC\Template\CSSResourceLocator(
			\OC_Util::getTheme(),
			\OC::$server->getAppManager(),
			\OC::$server->getLogger(),
			[\OC::$SERVERROOT => \OC::$WEBROOT]
		);
		$locator->find($styles);
		return $locator->getResources();
	}

	/**
	 * @param array $scripts
	 * @return array
	 */
	public static function findJavascriptFiles($scripts) {
		$locator = new \OC\Template\JSResourceLocator(
			\OC_Util::getTheme(),
			\OC::$server->getAppManager(),
			\OC::$server->getLogger(),
			[\OC::$SERVERROOT => \OC::$WEBROOT]
		);
		$locator->find($scripts);
		return $locator->getResources();
	}

	/**
	 * Converts the absolute file path to a relative path from \OC::$SERVERROOT
	 * @param string $filePath Absolute path
	 * @return string Relative path
	 * @throws \Exception If $filePath is not under \OC::$SERVERROOT
	 */
	public static function convertToRelativePath($filePath) {
		$relativePath = \explode(\OC::$SERVERROOT, $filePath);
		if (\count($relativePath) !== 2) {
			throw new \Exception('$filePath is not under the \OC::$SERVERROOT');
		}

		return $relativePath[1];
	}
}
