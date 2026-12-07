<?php
/**
 * @copyright Copyright (c) 2026, BW-Tech GmbH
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
 */

namespace OC\Settings;

use OCP\IGroupManager;
use OCP\IURLGenerator;
use OCP\IUserSession;
use OCP\L10N\IFactory;
use OCP\Settings\ISection;
use OCP\Settings\ISettingsManager;

/**
 * Baut die Eintraege der Einstellungs-Navigation.
 *
 * Es gibt genau eine Stelle, an der diese Liste entsteht - hier. Die
 * Auszeichnung dazu steht ebenfalls genau einmal, naemlich in
 * settings/templates/settingsNavigation.php. Beides zusammen erlaubt es,
 * dieselbe Spalte auf der Einstellungsseite UND auf einer fremden App-Seite
 * (dem Markt) zu zeigen, ohne irgendetwas zu verdoppeln.
 *
 * Frueher stand die Aufbereitung im SettingsPageController; sie war damit an
 * die Einstellungsseite gebunden und fuer den Markt unerreichbar.
 */
class NavigationBuilder {
	/** @var ISettingsManager */
	private $settingsManager;
	/** @var IURLGenerator */
	private $urlGenerator;
	/** @var IGroupManager */
	private $groupManager;
	/** @var IUserSession */
	private $userSession;
	/** @var IFactory */
	private $l10nFactory;

	public function __construct(
		ISettingsManager $settingsManager,
		IURLGenerator $urlGenerator,
		IGroupManager $groupManager,
		IUserSession $userSession,
		IFactory $l10nFactory
	) {
		$this->settingsManager = $settingsManager;
		$this->urlGenerator = $urlGenerator;
		$this->groupManager = $groupManager;
		$this->userSession = $userSession;
		$this->l10nFactory = $l10nFactory;
	}

	/**
	 * Bequemer Zugriff aus einer Vorlage heraus.
	 *
	 * Vorlagen haben keine Abhaengigkeitsspritze; sie greifen im Kern seit
	 * jeher ueber \OC::$server zu (so holt sich settingsPage.php heute schon
	 * den URLGenerator). Genau das kapselt diese Fabrik.
	 */
	public static function ausServer(): self {
		$server = \OC::$server;
		return new self(
			$server->getSettingsManager(),
			$server->getURLGenerator(),
			$server->getGroupManager(),
			$server->getUserSession(),
			$server->getL10NFactory()
		);
	}

	/**
	 * Liefert ['personalNav' => [...], 'adminNav' => [...]].
	 *
	 * Jeder Eintrag traegt id, link, name, active und icon.
	 *
	 * @param string $typ 'personal', 'admin' oder '' (fremde App-Seite)
	 * @param string $abschnitt Kennung der laufenden Sektion, nur bei $typ != ''
	 * @param string $app Kennung der laufenden App, nur bei $typ === ''
	 * @return array
	 */
	public function baue(string $typ = '', string $abschnitt = '', string $app = ''): array {
		$istAdmin = $this->istAdmin();

		$persoenlich = $this->ausSektionen(
			$this->settingsManager->getPersonalSections(),
			'personal',
			$typ === 'personal' ? $abschnitt : ''
		);

		$verwaltung = [];
		if ($istAdmin) {
			$verwaltung = $this->ausSektionen(
				$this->settingsManager->getAdminSections(),
				'admin',
				$typ === 'admin' ? $abschnitt : ''
			);
			// Reihenfolge: Benutzer, Apps, Markt, dann die uebrigen Bereiche.
			// Der Markt gehoert zu den Apps: ueber ihn kommen weitere
			// Anwendungen ins System.
			$markt = $this->marktEintrag($app);
			if ($markt !== null) {
				$stelle = 0;
				foreach ($verwaltung as $i => $eintrag) {
					if ($eintrag['id'] === 'apps') {
						$stelle = $i + 1;
						break;
					}
				}
				\array_splice($verwaltung, $stelle, 0, [$markt]);
			}
		}
		// Die Benutzerverwaltung stand nur im Kontomenü. Sie gehört an die
		// Spitze der Administration - für Gruppenadministratoren ist sie dort
		// der einzige Eintrag (bisher sahen sie in den Einstellungen nur
		// „Persönlich“). Name und Ziel wie im Kontomenü.
		$benutzer = $this->benutzerEintrag($istAdmin);
		if ($benutzer !== null) {
			\array_unshift($verwaltung, $benutzer);
		}

		return ['personalNav' => $persoenlich, 'adminNav' => $verwaltung];
	}

	private function benutzerEintrag(bool $istAdmin) {
		$konto = $this->userSession->getUser();
		if ($konto === null) {
			return null;
		}
		// getSubAdmin() steht nur an der Umsetzung, nicht an IGroupManager.
		$gruppenAdmin = \method_exists($this->groupManager, 'getSubAdmin')
			/* @phan-suppress-next-line PhanUndeclaredMethod */
			&& $this->groupManager->getSubAdmin()->isSubAdmin($konto);
		if (!$istAdmin && !$gruppenAdmin) {
			return null;
		}
		return [
			'id' => 'core_users',
			'link' => $this->urlGenerator->linkToRoute('settings_users'),
			'name' => $this->l10nFactory->get('lib')->t('Users'),
			'active' => false,
			'icon' => $this->urlGenerator->imagePath('settings', 'users.svg'),
		];
	}

	/**
	 * Der Markt ist keine Einstellungs-Sektion, sondern eine eigene App-Seite.
	 * Er bekommt trotzdem einen ganz normalen Eintrag - mit derselben
	 * Aktivmarkierung wie alle anderen.
	 *
	 * @param string $app Kennung der laufenden App
	 * @return array|null null, wenn die App fehlt oder abgeschaltet ist
	 */
	private function marktEintrag(string $app) {
		if (!\OC_App::isEnabled('market')) {
			return null;
		}
		$sprache = $this->l10nFactory->get('settings');
		return [
			'id' => 'market',
			'link' => $this->urlGenerator->linkToRoute('market.page.index'),
			'name' => $sprache->t('Market'),
			'active' => $app === 'market',
			'icon' => $this->urlGenerator->imagePath('market', 'market.svg'),
		];
	}

	/**
	 * @param ISection[] $sektionen
	 * @param string $typ 'personal' oder 'admin'
	 * @param string $aktiv Kennung der aktiven Sektion, '' wenn keine
	 * @return array
	 */
	private function ausSektionen($sektionen, string $typ, string $aktiv): array {
		$nav = [];
		foreach ($sektionen as $sektion) {
			if (!$this->showsContent($typ, $sektion)) {
				continue;
			}
			$nav[] = [
				'id' => $sektion->getID(),
				'link' => $this->urlGenerator->linkToRoute(
					'settings.SettingsPage.get' . \ucwords($typ),
					['sectionid' => $sektion->getID()]
				),
				'name' => \ucfirst($sektion->getName()),
				'active' => $sektion->getID() === $aktiv,
				'icon' => $this->symbol($sektion),
			];
		}
		return $nav;
	}

	/**
	 * Steht der Bereich im Menü? Nur, wenn mindestens ein Panel für diesen
	 * Nutzer etwas anzeigt. Der direkte Aufruf eines leeren Bereichs zeigt
	 * weiter den Leerhinweis der Einstellungsseite.
	 *
	 * @param string $typ 'personal' oder 'admin'
	 * @param ISection $sektion
	 * @return bool
	 */
	private function showsContent(string $typ, $sektion): bool {
		// Die Probe hat nur der Kern-Verwalter, nicht ISettingsManager.
		if (!$this->settingsManager instanceof SettingsManager) {
			return true;
		}
		return $this->settingsManager->sectionShowsContent($typ, $sektion->getID());
	}

	/**
	 * Entweder ein Pfad auf eine SVG-Datei der App oder - wenn die App keine
	 * mitbringt - der blosse Symbolname fuer die Klasse icon-*.
	 *
	 * @param ISection $sektion
	 * @return string
	 */
	private function symbol($sektion): string {
		$datei = $sektion->getIconName() . '.svg';
		$appPfad = \OC_App::getAppPath($sektion->getID());
		if ($appPfad !== false && \file_exists($appPfad . '/img/' . $datei)) {
			return $this->urlGenerator->imagePath($sektion->getID(), $datei);
		}
		return $sektion->getIconName();
	}

	private function istAdmin(): bool {
		$benutzer = $this->userSession->getUser();
		if ($benutzer === null) {
			return false;
		}
		return $this->groupManager->isAdmin($benutzer->getUID());
	}
}
