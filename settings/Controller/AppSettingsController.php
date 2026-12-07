<?php
/**
 * @author Christoph Wurst <christoph@owncloud.com>
 * @author Joas Schilling <coding@schilljs.com>
 * @author Lukas Reschke <lukas@statuscode.ch>
 * @author Morris Jobke <hey@morrisjobke.de>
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
 * Modified by BW-Tech GmbH on 2026-11-26.
 * Changes:
 *   - app names, summaries, descriptions and author line in the account language
 */

namespace OC\Settings\Controller;

use OC\App\AppTextCatalog;
use OC\App\DependencyAnalyzer;
use OC\App\Platform;
use OCP\App\IAppManager;
use \OCP\AppFramework\Controller;
use OCP\IRequest;
use OCP\IL10N;
use OCP\IConfig;

/**
 * @package OC\Settings\Controller
 */
class AppSettingsController extends Controller {
	public const CAT_ENABLED = 0;
	public const CAT_DISABLED = 1;

	/** @var \OCP\IL10N */
	private $l10n;
	/** @var IConfig */
	private $config;
	/** @var IAppManager */
	private $appManager;
	/** @var AppTextCatalog */
	private $appTexts;

	/**
	 * @param string $appName
	 * @param IRequest $request
	 * @param IL10N $l10n
	 * @param IConfig $config
	 * @param IAppManager $appManager
	 * @param AppTextCatalog|null $appTexts
	 */
	public function __construct(
		$appName,
		IRequest $request,
		IL10N $l10n,
		IConfig $config,
		IAppManager $appManager,
		?AppTextCatalog $appTexts = null
	) {
		parent::__construct($appName, $request);
		$this->l10n = $l10n;
		$this->config = $config;
		$this->appManager = $appManager;
		$this->appTexts = $appTexts ?? new AppTextCatalog();
	}

	/**
	 * Get all available apps in a category
	 *
	 * @param string $category
	 * @return array
	 */
	public function listApps($category = '') {
		if ($category === '') {
			$category = 'enabled';
		}
		switch ($category) {
			// installed apps
			case 'enabled':
				$apps = $this->getInstalledApps();
				\usort($apps, function ($a, $b) {
					$a = (string)$a['name'];
					$b = (string)$b['name'];
					if ($a === $b) {
						return 0;
					}
					return ($a < $b) ? -1 : 1;
				});
				break;
				// not-installed apps
			case 'disabled':
				$apps = $this->listAllApps();
				$apps = \array_filter($apps, function ($app) {
					return !$app['active'];
				});
				\usort($apps, function ($a, $b) {
					$a = (string)$a['name'];
					$b = (string)$b['name'];
					if ($a === $b) {
						return 0;
					}
					return ($a < $b) ? -1 : 1;
				});
				break;
				// Alle Apps in einer Liste - aktivierte und nicht aktivierte.
				// Der Entwurf (Screen 8e) zeigt sie zusammen mit einem Schalter je
				// Zeile; ohne diese Kategorie muesste die Oberflaeche zwei
				// Anfragen stellen und die Ergebnisse selbst zusammenlegen.
			case 'all':
				$apps = $this->listAllApps();
				\usort($apps, function ($a, $b) {
					$a = (string)$a['name'];
					$b = (string)$b['name'];
					if ($a === $b) {
						return 0;
					}
					return ($a < $b) ? -1 : 1;
				});
				break;
			default:
				$apps = [];

				break;
		}

		// fix groups to be an array
		$dependencyAnalyzer = new DependencyAnalyzer(new Platform($this->config), $this->l10n);
		$apps = \array_map(function ($app) use ($dependencyAnalyzer) {
			// fix groups
			$groups = [];
			if (\is_string($app['groups'])) {
				$groups = \json_decode($app['groups']);
			} elseif (\is_array($app['groups'])) {
				$groups = $app['groups'];
			}
			$app['groups'] = $groups;
			$app['canUnInstall'] = !$app['active'] && $app['removable'];
			// Kern-Apps lassen sich nicht abschalten (Ausnahmen: OC_App::canDisable).
			$app['canDisable'] = \OC_App::canDisable($app['id']);

			// fix licence vs license
			if (isset($app['license']) && !isset($app['licence'])) {
				$app['licence'] = $app['license'];
			}

			// analyse dependencies
			$missing = $dependencyAnalyzer->analyze($app);
			$app['canInstall'] = empty($missing);
			$app['missingDependencies'] = $missing;

			$app['missingMinOwnCloudVersion'] = !isset($app['dependencies']['owncloud']['@attributes']['min-version']);
			$app['missingMaxOwnCloudVersion'] = !isset($app['dependencies']['owncloud']['@attributes']['max-version']);

			return $app;
		}, $apps);

		return ['apps' => $apps, 'status' => 'success'];
	}

	/**
	 * Alle Apps mit Name, Kurz- und Langbeschreibung in der Sprache der Seite.
	 * Vor dem Sortieren übersetzt, damit die Liste nach den angezeigten Namen geordnet ist.
	 *
	 * @return array
	 */
	private function listAllApps() {
		$language = (string)($this->l10n->getLanguageCode() ?? 'en');
		return \array_map(function (array $app) use ($language) {
			return $this->appTexts->localize($app, $language);
		}, \OC_App::listAllApps());
	}

	/**
	 * @return array
	 */
	private function getInstalledApps() {
		$apps = $this->listAllApps();
		$apps = \array_filter($apps, function ($app) {
			return $app['active'];
		});
		return $apps;
	}
}
