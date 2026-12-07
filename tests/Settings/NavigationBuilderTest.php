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

namespace Test\Settings;

use OC\Settings\NavigationBuilder;
use OC\Settings\Section;
use OC\Settings\SettingsManager;
use OCP\IGroupManager;
use OCP\IL10N;
use OCP\IURLGenerator;
use OCP\IUser;
use OCP\IUserSession;
use OCP\L10N\IFactory;
use OCP\Settings\ISettingsManager;
use Test\TestCase;

/**
 * Die eine Stelle, an der die Einstellungs-Navigation entsteht.
 *
 * Sie wird von zwei Seiten gelesen: der Einstellungsseite (die Sektion und
 * Typ mitgibt) und der Marktseite (die stattdessen die laufende App mitgibt).
 * Beides ist hier geprueft.
 */
class NavigationBuilderTest extends TestCase {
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

	protected function setUp(): void {
		parent::setUp();
		$this->settingsManager = $this->createMock(ISettingsManager::class);
		$this->urlGenerator = $this->createMock(IURLGenerator::class);
		$this->groupManager = $this->createMock(IGroupManager::class);
		$this->userSession = $this->createMock(IUserSession::class);
		$this->l10nFactory = $this->createMock(IFactory::class);
		// Ist der Markt eingeschaltet (bei einer Neuinstallation der Fall),
		// holt der Bauer den Namen seines Eintrags aus dem Katalog.
		$l10n = $this->createMock(IL10N::class);
		$l10n->method('t')->willReturnArgument(0);
		$this->l10nFactory->method('get')->willReturn($l10n);

		$this->urlGenerator->method('linkToRoute')
			->willReturnCallback(function ($route, $parameter = []) {
				return '/' . $route . (isset($parameter['sectionid']) ? '/' . $parameter['sectionid'] : '');
			});
	}

	private function bauer(): NavigationBuilder {
		return new NavigationBuilder(
			$this->settingsManager,
			$this->urlGenerator,
			$this->groupManager,
			$this->userSession,
			$this->l10nFactory
		);
	}

	private function angemeldetAls(bool $istAdmin): void {
		$benutzer = $this->createMock(IUser::class);
		$benutzer->method('getUID')->willReturn('testUser');
		$this->userSession->method('getUser')->willReturn($benutzer);
		$this->groupManager->method('isAdmin')->with('testUser')->willReturn($istAdmin);
	}

	public function testGewoehnlicherBenutzerBekommtKeineAdministration(): void {
		$this->angemeldetAls(false);
		$this->settingsManager->method('getPersonalSections')
			->willReturn([new Section('testSectionID', 'testSectionID', 1, 'list')]);
		// Ein Nicht-Administrator darf die Adminsektionen gar nicht erst
		// erfragen - sonst stuende die Liste in der Antwort und muesste erst
		// im Blatt versteckt werden.
		$this->settingsManager->expects($this->never())->method('getAdminSections');

		$nav = $this->bauer()->baue('personal', 'testSectionID');

		$this->assertCount(1, $nav['personalNav']);
		$this->assertSame([], $nav['adminNav']);
		$this->assertSame('testSectionID', $nav['personalNav'][0]['id']);
		$this->assertSame('/settings.SettingsPage.getPersonal/testSectionID', $nav['personalNav'][0]['link']);
		$this->assertTrue($nav['personalNav'][0]['active']);
		// Ohne eigene SVG-Datei bleibt der blosse Symbolname stehen - daraus
		// wird im Blatt die Klasse icon-list.
		$this->assertSame('list', $nav['personalNav'][0]['icon']);
	}

	public function testAdminBekommtBeideListen(): void {
		$this->angemeldetAls(true);
		$this->settingsManager->method('getPersonalSections')
			->willReturn([new Section('persoenlich', 'persoenlich', 1, 'list')]);
		$this->settingsManager->method('getAdminSections')
			->willReturn([new Section('verwaltung', 'verwaltung', 1, 'list')]);

		$nav = $this->bauer()->baue('admin', 'verwaltung');

		$this->assertSame('verwaltung', $nav['adminNav'][\count($nav['adminNav']) - 1]['id']);
		$this->assertTrue($nav['adminNav'][\count($nav['adminNav']) - 1]['active']);
		// Auf einer Adminseite ist KEIN persoenlicher Eintrag aktiv, sonst
		// leuchteten zwei Eintraege gleichzeitig.
		$this->assertFalse($nav['personalNav'][0]['active']);
	}

	public function testAufEinerFremdenAppSeiteIstKeineSektionAktiv(): void {
		$this->angemeldetAls(true);
		$this->settingsManager->method('getPersonalSections')
			->willReturn([new Section('persoenlich', 'persoenlich', 1, 'list')]);
		$this->settingsManager->method('getAdminSections')
			->willReturn([new Section('verwaltung', 'verwaltung', 1, 'list')]);

		// So ruft die Marktseite: kein Typ, keine Sektion, dafuer die App.
		$nav = $this->bauer()->baue('', '', 'market');

		$this->assertFalse($nav['personalNav'][0]['active']);
		foreach ($nav['adminNav'] as $eintrag) {
			if ($eintrag['id'] !== 'market') {
				$this->assertFalse($eintrag['active'], $eintrag['id'] . ' duerfte nicht aktiv sein');
			}
		}
	}

	public function testOhneAngemeldetenBenutzerNurDerPersoenlicheTeil(): void {
		$this->userSession->method('getUser')->willReturn(null);
		$this->settingsManager->method('getPersonalSections')->willReturn([]);
		$this->settingsManager->expects($this->never())->method('getAdminSections');

		$nav = $this->bauer()->baue();

		$this->assertSame([], $nav['personalNav']);
		$this->assertSame([], $nav['adminNav']);
	}

	public function testSectionWithoutVisiblePanelIsLeftOut(): void {
		$this->angemeldetAls(true);
		$manager = $this->createMock(SettingsManager::class);
		// Kennungen, die keine App sind: symbol() sucht sonst deren Bild.
		$manager->method('getPersonalSections')->willReturn([
			new Section('general', 'general', 100, 'user'),
			new Section('nothingtoshow', 'nothingtoshow', 20, 'password'),
		]);
		$manager->method('getAdminSections')->willReturn([
			new Section('general', 'general', 100, 'settings'),
			new Section('nothingtoshow', 'nothingtoshow', 85, 'password'),
		]);
		// Nur der Verwaltungsbereich zeigt nichts an - wie „Verschlüsselung“
		// beim Kunden-Admin im SaaS.
		$manager->method('sectionShowsContent')->willReturnCallback(function ($type, $sectionID) {
			return !($type === 'admin' && $sectionID === 'nothingtoshow');
		});
		$this->settingsManager = $manager;

		$nav = $this->bauer()->baue('admin', 'general');

		$this->assertSame(['general', 'nothingtoshow'], \array_column($nav['personalNav'], 'id'));
		$adminIds = \array_column($nav['adminNav'], 'id');
		$this->assertContains('general', $adminIds);
		$this->assertNotContains('nothingtoshow', $adminIds);
	}
}
