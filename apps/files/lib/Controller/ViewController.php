<?php
/**
 * @author Christoph Wurst <christoph@owncloud.com>
 * @author Joas Schilling <coding@schilljs.com>
 * @author Jörn Friedrich Dreyer <jfd@butonic.de>
 * @author Lukas Reschke <lukas@statuscode.ch>
 * @author Thomas Müller <thomas.mueller@tmit.eu>
 * @author Vincent Petry <pvince81@owncloud.com>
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
 * Modified by BW-Tech GmbH on 2026-06-11.
 * Changes:
 *   - Ship minified vendor JavaScript
 */

namespace OCA\Files\Controller;

use OC\AppFramework\Http\Request;
use OCP\App\IAppManager;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\ContentSecurityPolicy;
use OCP\AppFramework\Http\JSONResponse;
use OCP\AppFramework\Http\RedirectResponse;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\Files\Folder;
use OCP\Files\NotFoundException;
use OCP\IConfig;
use OCP\IL10N;
use OCP\INavigationManager;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\IUserSession;
use Symfony\Component\EventDispatcher\EventDispatcherInterface;
use OCP\AppFramework\Http;
use Symfony\Component\EventDispatcher\GenericEvent;
use Symfony\Contracts\EventDispatcher\Event;

/**
 * Class ViewController
 *
 * @package OCA\Files\Controller
 */
class ViewController extends Controller {
	/** @var string */
	protected $appName;
	/** @var IRequest */
	protected $request;
	/** @var IURLGenerator */
	protected $urlGenerator;
	/** @var INavigationManager */
	protected $navigationManager;
	/** @var IL10N */
	protected $l10n;
	/** @var IConfig */
	protected $config;
	/** @var EventDispatcherInterface */
	protected $eventDispatcher;
	/** @var IUserSession */
	protected $userSession;
	/** @var IAppManager */
	protected $appManager;
	/** @var \OCP\Files\Folder */
	protected $rootFolder;

	/**
	 * @param string $appName
	 * @param IRequest $request
	 * @param IURLGenerator $urlGenerator
	 * @param IL10N $l10n
	 * @param IConfig $config
	 * @param EventDispatcherInterface $eventDispatcherInterface
	 * @param IUserSession $userSession
	 * @param IAppManager $appManager
	 * @param Folder $rootFolder
	 */
	public function __construct(
		$appName,
		IRequest $request,
		IURLGenerator $urlGenerator,
		IL10N $l10n,
		IConfig $config,
		EventDispatcherInterface $eventDispatcherInterface,
		IUserSession $userSession,
		IAppManager $appManager,
		Folder $rootFolder
	) {
		parent::__construct($appName, $request);
		$this->appName = $appName;
		$this->request = $request;
		$this->urlGenerator = $urlGenerator;
		$this->l10n = $l10n;
		$this->config = $config;
		$this->eventDispatcher = $eventDispatcherInterface;
		$this->userSession = $userSession;
		$this->appManager = $appManager;
		$this->rootFolder = $rootFolder;
	}

	/**
	 * @param string $appName
	 * @param string $scriptName
	 * @return string
	 */
	protected function renderScript($appName, $scriptName) {
		$content = '';
		$appPath = \OC_App::getAppPath($appName);
		$scriptPath = $appPath . '/' . $scriptName;
		if ($appPath !== false && \file_exists($scriptPath)) {
			// TODO: sanitize path / script name ?
			\ob_start();
			include $scriptPath;
			$content = \ob_get_contents();
			@\ob_end_clean();
		}
		return $content;
	}

	/**
	 * Alle Navigationseintraege der Dateien-App, nach ihrer Ordnung sortiert.
	 *
	 * Die Favoriten stehen hier und nicht in appinfo/app.php, weil sie eine
	 * Uebersetzung brauchen; der Eintrag gehoert aber genauso in die Liste wie
	 * die uebrigen. Beide Einstiegspunkte - die Seite selbst und das
	 * Nachladen einer einzelnen Ansicht - brauchen dieselbe Liste, deshalb
	 * steht sie an EINER Stelle.
	 *
	 * @return array
	 */
	protected function getNavigationItems() {
		\OCA\Files\App::getNavigationManager()->add(
			[
				'id' => 'favorites',
				'appname' => 'files',
				'script' => 'simplelist.php',
				'order' => 5,
				'name' => $this->l10n->t('Favorites')
			]
		);

		$navigationManager = \OCA\Files\App::getNavigationManager();
		'@phan-var \OC\NavigationManager $navigationManager';
		$navItems = $navigationManager->getAll();
		\usort($navItems, function ($item1, $item2) {
			return $item1['order'] - $item2['order'];
		});

		/*
		 * Jeder Eintrag bekommt ein echtes Ziel.
		 *
		 * Kein Eintrag brachte bisher ein 'href' mit, und die Vorlage fiel
		 * deshalb fuer alle auf href="#" zurueck - ein Anker, der nirgends
		 * hinfuehrt und keine Rolle traegt (Hausregel "Anker als Knopf",
		 * WCAG 4.1.2). Gemessen wurden so sieben solche Anker je Dateiseite.
		 *
		 * Die Adresse gibt es laengst: index() nimmt ?view=<kennung> entgegen
		 * und baut genau diese Ansicht serverseitig auf. Damit ist der
		 * Eintrag ein Verweis, wie er aussieht - er laesst sich in einem
		 * neuen Reiter oeffnen, kopieren und funktioniert ohne JavaScript.
		 * Am Verhalten im Browser aendert das nichts: js/navigation.js faengt
		 * den Klick weiter ab und wechselt die Ansicht ohne Neuladen.
		 */
		foreach ($navItems as &$eintrag) {
			if (!empty($eintrag['href'])) {
				continue;
			}
			$eintrag['href'] = $this->urlGenerator->linkToRoute('files.view.index')
				. ($eintrag['id'] === 'files' ? '' : '?view=' . \rawurlencode($eintrag['id']));
		}
		unset($eintrag);

		return $navItems;
	}

	/**
	 * Meldet die Skripte und Stile aller Ansichten an.
	 *
	 * Ein Navigationseintrag darf 'scripts' und 'styles' fuehren - Namen
	 * relativ zu seiner eigenen App. Frueher standen diese Aufrufe in den
	 * list.php-Einstiegen; die liefen beim Seitenaufbau fuer JEDE Ansicht mit.
	 * Das tun sie nicht mehr, also muessen die Abhaengigkeiten dort stehen, wo
	 * die Ansicht sich selbst beschreibt: am Eintrag.
	 *
	 * @param array $navItems
	 * @return void
	 */
	protected function loadViewResources(array $navItems) {
		foreach ($navItems as $item) {
			if (!isset($item['appname'])) {
				continue;
			}
			foreach ($item['styles'] ?? [] as $style) {
				\OCP\Util::addStyle($item['appname'], $style);
			}
			foreach ($item['scripts'] ?? [] as $script) {
				\OCP\Util::addScript($item['appname'], $script);
			}
		}
	}

	/**
	 * Die Kennung der Ansicht, die der Server ausliefert.
	 *
	 * Unbekanntes faellt auf "Alle Dateien" zurueck - der Wert kommt aus der
	 * Adresszeile und ist damit frei waehlbar.
	 *
	 * @param string $view
	 * @param array $navItems
	 * @return string
	 */
	protected function resolveViewId($view, array $navItems) {
		foreach ($navItems as $item) {
			if ($item['id'] === $view) {
				return $view;
			}
		}
		return 'files';
	}

	/**
	 * Das Markup EINER Ansicht.
	 *
	 * @param string $viewId
	 * @param array $navItems
	 * @return string leer, wenn es die Ansicht nicht gibt
	 */
	protected function renderView($viewId, array $navItems) {
		foreach ($navItems as $item) {
			if ($item['id'] !== $viewId || !isset($item['script'])) {
				continue;
			}
			return $this->renderScript($item['appname'], $item['script']);
		}
		return '';
	}

	/**
	 * FIXME: Replace with non static code
	 *
	 * @return array
	 * @throws \OCP\Files\NotFoundException
	 */
	protected function getStorageInfo() {
		$dirInfo = \OC\Files\Filesystem::getFileInfo('/', false);
		return \OC_Helper::getStorageInfo('/', $dirInfo);
	}

	/**
	 * @NoCSRFRequired
	 * @NoAdminRequired
	 *
	 * @param string $dir
	 * @param string $view
	 * @param string $fileid
	 * @param string $details
	 * @param string $openfile Dateiname, dessen Standardaktion nach dem Sprung laufen soll
	 * @return TemplateResponse
	 */
	public function index($dir = '', $view = '', $fileid = null, $details = null, $openfile = null, $back = null) {
		$fileNotFound = false;
		if ($fileid !== null) {
			try {
				return $this->showFile($fileid, $details, $openfile, $back);
			} catch (NotFoundException $e) {
				$fileNotFound = true;
			}
		}

		$nav = new \OCP\Template('files', 'appnavigation', '');

		// Load the files we need
		\OCP\Util::addStyle('files', 'files');
		\OCP\Util::addStyle('files', 'upload');
		\OCP\Util::addStyle('files', 'mobile');
		\OCP\Util::addScript('files', 'app');
		\OCP\Util::addScript('files', 'file-upload');
		\OCP\Util::addScript('files', 'newfilemenu');
		// „Neu“ in der Seitenleiste (core/templates/layout.user.php)
		\OCP\Util::addScript('files', 'neu');
		\OCP\Util::addScript('files', 'jquery.fileupload');
		\OCP\Util::addScript('files', 'jquery-visibility');
		\OCP\Util::addScript('files', 'fileinfomodel');
		\OCP\Util::addScript('files', 'filesummary');
		\OCP\Util::addScript('files', 'breadcrumb');
		\OCP\Util::addScript('files', 'filelist');
		\OCP\Util::addScript('files', 'search');

		\OCP\Util::addScript('files', 'favoritesfilelist');
		\OCP\Util::addScript('files', 'tagsplugin');
		\OCP\Util::addScript('files', 'favoritesplugin');
		\OCP\Util::addScript('files', 'filelockplugin');

		\OCP\Util::addScript('files', 'detailfileinfoview');
		\OCP\Util::addScript('files', 'detailtabview');
		\OCP\Util::addScript('files', 'mainfileinfodetailview');
		\OCP\Util::addScript('files', 'detailsview');
		\OCP\Util::addStyle('files', 'detailsView');
		\OCP\Util::addScript('files', 'locktabview');

		\OC_Util::addVendorScript('core', 'handlebars/handlebars.min');

		\OCP\Util::addScript('files', 'fileactions');
		\OCP\Util::addScript('files', 'fileactionsmenu');
		\OCP\Util::addScript('files', 'fileactionsapplicationselectmenu');
		\OCP\Util::addScript('files', 'files');
		\OCP\Util::addScript('files', 'keyboardshortcuts');
		\OCP\Util::addScript('files', 'navigation');

		// if IE8 and "?dir=path&view=someview" was specified, reformat the URL to use a hash like "#?dir=path&view=someview"
		$isIE8 = $this->request->isUserAgent([Request::USER_AGENT_IE_8]);
		if ($isIE8 && ($dir !== '' || $view !== '')) {
			$dir = !empty($dir) ? $dir : '/';
			$view = !empty($view) ? $view : 'files';
			$hash = '#?dir=' . \OCP\Util::encodePath($dir);
			if ($view !== 'files') {
				$hash .= '&view=' . \urlencode($view);
			}
			return new RedirectResponse($this->urlGenerator->linkToRoute('files.view.index') . $hash);
		}

		// mostly for the home storage's free space
		// FIXME: Make non static
		$storageInfo = $this->getStorageInfo();

		$user = $this->userSession->getUser()->getUID();

		$navItems = $this->getNavigationItems();
		$nav->assign('navigationItems', $navItems);
		$nav->assign('webdavUrl', $this->urlGenerator->getAbsoluteUrl($this->urlGenerator->linkTo('', 'remote.php') . '/dav/files/' . \rawurlencode($user) . '/'));

		// Skripte und Stile ALLER Ansichten. Sie hingen frueher in den
		// list.php-Einstiegen, und die liefen beim Seitenaufbau fuer jeden der
		// acht Behaelter mit. Es gibt nur noch einen Behaelter, der Einstieg
		// laeuft nur noch fuer die gezeigte Ansicht - die uebrigen holt der
		// Browser beim Wechsel nach. Ihre Skripte muessen aber von Anfang an
		// dastehen, deshalb haengen sie am Navigationseintrag.
		$this->loadViewResources($navItems);

		// Genau EINE Ansicht wird serverseitig gebaut: die, die der Nutzer
		// aufgerufen hat. Kein Behaelter mehr, den niemand sieht.
		$activeView = $this->resolveViewId($view, $navItems);
		$activeContent = $this->renderView($activeView, $navItems);

		$this->eventDispatcher->dispatch(new Event(), 'OCA\Files::loadAdditionalScripts');

		$params = [];
		$params['usedSpacePercent'] = (int)$storageInfo['relative'];
		$params['owner'] = $storageInfo['owner'];
		$params['ownerDisplayName'] = $storageInfo['ownerDisplayName'];
		$params['isPublic'] = false;
		$params['mailNotificationEnabled'] = $this->config->getAppValue('core', 'shareapi_allow_mail_notification', 'no');
		// Erlaubt UND Mailserver eingerichtet - sonst kein Mailfeld im Linkdialog.
		$params['mailPublicNotificationEnabled'] = \OC\Share\MailNotifications::isPublicLinkMailAvailable($this->config) ? 'yes' : 'no';
		$params['socialShareEnabled'] = $this->config->getAppValue('core', 'shareapi_allow_social_share', 'yes');
		$params['allowShareWithLink'] = $this->config->getAppValue('core', 'shareapi_allow_links', 'yes');
		$params['publicUploadEnabled'] = $this->config->getAppValue('core', 'shareapi_allow_public_upload', 'yes');
		$params['defaultFileSorting'] = $this->config->getUserValue($user, 'files', 'file_sorting', 'name');
		$params['defaultFileSortingDirection'] = $this->config->getUserValue($user, 'files', 'file_sorting_direction', 'asc');
		$showHidden = (bool) $this->config->getUserValue($this->userSession->getUser()->getUID(), 'files', 'show_hidden', false);
		$params['showHiddenFiles'] = $showHidden ? 1 : 0;
		// Detailleiste angeheftet (ApiController::pinDetails)
		$params['detailsPinned'] = (bool) $this->config->getUserValue($this->userSession->getUser()->getUID(), 'files', 'details_pinned', false) ? 1 : 0;
		$params['fileNotFound'] = $fileNotFound ? 1 : 0;
		$params['appNavigation'] = $nav;
		$params['activeView'] = $activeView;
		$params['activeContent'] = $activeContent;

		$response = new TemplateResponse(
			$this->appName,
			'index',
			$params
		);
		$policy = new ContentSecurityPolicy();
		$policy->addAllowedFrameDomain('\'self\'');
		$response->setContentSecurityPolicy($policy);

		return $response;
	}

	/**
	 * Liefert das Markup einer einzelnen Ansicht nach.
	 *
	 * Der Gegenpart zu index(): dort baut der Server die aufgerufene Ansicht,
	 * hier jede weitere, die der Nutzer waehrend der Sitzung anklickt. Beide
	 * Wege gehen durch dieselbe renderView(), es gibt also nur EINE Quelle
	 * fuer das Markup einer Ansicht.
	 *
	 * Die Antwort ist JSON und kein HTML-Dokument: dieser Weg liefert einen
	 * Bauteil, keine Seite. So kann der Browser das Ergebnis auch nicht als
	 * eigene Seite darstellen.
	 *
	 * @NoAdminRequired
	 *
	 * @param string $view Kennung des Navigationseintrags
	 * @return JSONResponse
	 */
	public function viewContent($view) {
		$navItems = $this->getNavigationItems();
		foreach ($navItems as $item) {
			if ($item['id'] !== $view) {
				continue;
			}
			return new JSONResponse([
				'view' => $view,
				'markup' => $this->renderView($view, $navItems),
			]);
		}
		return new JSONResponse(
			['message' => 'Unknown view'],
			Http::STATUS_NOT_FOUND
		);
	}

	/**
	 * Redirects to the file list and highlight the given file id
	 *
	 * @param string $fileId file id to show
	 * @return RedirectResponse redirect response or not found response
	 * @throws \OCP\Files\NotFoundException
	 *
	 * @NoCSRFRequired
	 * @NoAdminRequired
	 */
	public function showFile($fileId, $details = null, $openfile = null, $back = null) {
		// Eine Kennung, die gar keine ist ("abc", "0", "-1"), lief bis hierher
		// unbesehen durch und endete in derselben Meldung wie eine fehlende
		// Berechtigung. Das ist eine ungueltige Eingabe und wird als solche
		// beantwortet.
		if (!\is_numeric($fileId) || (int)$fileId <= 0) {
			return $this->fehlerseite(
				$this->l10n->t('This link is not valid.'),
				$this->l10n->t('The file reference in the address is malformed.'),
				Http::STATUS_BAD_REQUEST
			);
		}

		$uid = $this->userSession->getUser()->getUID();
		$baseFolder = $this->rootFolder->get($uid . '/files/');
		'@phan-var \OCP\Files\Folder $baseFolder';
		$files = $baseFolder->getById($fileId);
		$params = [];

		if (empty($files)) {
			// probe apps to see if the file is in a different state and can be accessed
			// through another URL
			$event = new GenericEvent(null, [
				'fileid' => $fileId,
				'uid' => $uid,
				'resolvedWebLink' => null,
				'resolvedDavLink' => null,
			]);
			$this->eventDispatcher->dispatch($event, 'files.resolvePrivateLink');

			$webUrl = $event->getArgument('resolvedWebLink');
			$webdavUrl = $event->getArgument('resolvedDavLink');
		} else {
			$file = \current($files);
			if ($file instanceof Folder) {
				// set the full path to enter the folder
				$params['dir'] = $baseFolder->getRelativePath($file->getPath());
			} else {
				// set parent path as dir
				$params['dir'] = $baseFolder->getRelativePath($file->getParent()->getPath());
				// and scroll to the entry
				$params['scrollto'] = $file->getName();
			}
			if ($details !== null) {
				$params['details'] = $details;
			}
			// openfile ueberlebt die Weiterleitung nur, wenn es hier wieder
			// angehaengt wird: die Adresse wird komplett neu gebaut, alles
			// Nichtgenannte faellt weg. Ohne diese Zeile kam der Wunsch
			// "Datei oeffnen" von der Startseite nie in der Dateiliste an.
			if ($openfile !== null && $openfile !== '') {
				$params['openfile'] = $openfile;
			}
			// Rueckweg: nur bekannte Namen, kein freier Verweis - sonst waere
			// das eine offene Weiterleitung.
			if (\in_array($back, ['dashboard'], true)) {
				$params['back'] = $back;
			}
			$webUrl = $this->urlGenerator->linkToRoute('files.view.index', $params);

			$webdavUrl = $this->urlGenerator->linkTo('', 'remote.php') . '/dav/files/' . \rawurlencode($uid) . '/';
			$webdavUrl .= \OCP\Util::encodePath(\ltrim($baseFolder->getRelativePath($file->getPath()), '/'));
		}

		if ($webUrl) {
			$response = new RedirectResponse($webUrl);
			if ($webdavUrl !== null) {
				$response->addHeader('Webdav-Location', $webdavUrl);
			}
			return $response;
		}

		if ($this->userSession->isLoggedIn() and empty($files)) {
			// Die alte Meldung behauptete eine fehlende Berechtigung. Das war
			// im haeufigsten Fall schlicht falsch: getById() liefert auch dann
			// nichts, wenn es die Datei ueberhaupt nicht (mehr) gibt - ein
			// Administrator, der alles sieht, bekam trotzdem zu lesen, er solle
			// den Eigentuemer um eine Freigabe bitten. Der neue Text deckt
			// beide moeglichen Gruende ab, ohne einen davon zu behaupten. Und
			// die Seite ist keine Sackgasse mehr: die Vorlage 'error' fuehrt
			// nirgendwohin zurueck, '404' nimmt fertigen Inhalt entgegen und
			// traegt damit den Ruecklink, den die Seite fuer einen unbekannten
			// Freigabetoken schon immer hatte.
			return $this->fehlerseite(
				$this->l10n->t('This file is not available (any more).'),
				$this->l10n->t('It may have been deleted or renamed, or it is not shared with you.'),
				Http::STATUS_NOT_FOUND
			);
		}

		// FIXME: potentially dead code as the user is normally always logged in non-public routes
		throw new \OCP\Files\NotFoundException();
	}

	/**
	 * Fehlerseite in der Schale mit Weg zu Start (core/templates/error.part.php).
	 */
	private function fehlerseite(string $titel, string $hinweis, int $status): TemplateResponse {
		$response = new TemplateResponse('core', '404', ['fehler' => [[$titel, $hinweis]], 'schale' => true], 'user');
		$response->setStatus($status);
		return $response;
	}
}
