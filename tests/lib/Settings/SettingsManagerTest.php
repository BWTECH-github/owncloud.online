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
 */

namespace Test\Settings;

use OC\Settings\SettingsManager;
use OCP\License\ILicenseManager;
use OCP\Settings\ISettings;
use OCP\Template;
use Test\TestCase;

class SettingsManagerTest extends TestCase {
	/** @var \OC\Settings\SettingsManager */
	protected $settingsManager;
	protected $l;
	protected $appManager;
	protected $userSession;
	protected $logger;
	protected $groupManager;
	protected $config;
	protected $defaults;
	protected $urlGenerator;
	protected $helper;
	protected $lockingProvider;
	protected $dbconnection;
	protected $certificateManager;
	protected $factory;
	protected $licenseManager;

	protected function setUp(): void {
		parent::setUp();

		$this->l = $this->getMockBuilder('\OCP\IL10N')->getMock();
		$this->appManager = $this->getMockBuilder('\OCP\App\IAppManager')->getMock();
		$this->userSession = $this->getMockBuilder('\OCP\IUserSession')->getMock();
		$this->logger = $this->getMockBuilder('\OCP\ILogger')->getMock();
		$this->groupManager = $this->getMockBuilder('\OCP\IGroupManager')->getMock();
		$this->config = $this->getMockBuilder('\OCP\IConfig')->getMock();
		$this->defaults = $this->getMockBuilder('\OCP\Defaults')->getMock();
		$this->urlGenerator = $this->getMockBuilder('\OCP\IUrlGenerator')->getMock();
		$this->helper = $this->getMockBuilder('\OC\Settings\Panels\Helper')->getMock();
		$this->lockingProvider = $this->getMockBuilder('\OCP\Lock\ILockingProvider')->getMock();
		$this->dbconnection = $this->getMockBuilder('\OCP\IDBConnection')->getMock();
		$this->certificateManager = $this->getMockBuilder('\OC\Security\CertificateManager')
			->disableOriginalConstructor()->getMock();
		$this->factory = $this->getMockBuilder('\OCP\L10N\IFactory')->getMock();
		$this->licenseManager = $this->createMock(ILicenseManager::class);

		$this->settingsManager = new SettingsManager(
			$this->l,
			$this->appManager,
			$this->userSession,
			$this->logger,
			$this->groupManager,
			$this->config,
			$this->defaults,
			$this->urlGenerator,
			$this->helper,
			$this->lockingProvider,
			$this->dbconnection,
			$this->licenseManager,
			$this->certificateManager,
			$this->factory
		);
	}

	public function testGetBuiltInSections() {
		$sections = self::invokePrivate($this->settingsManager, 'getBuiltInSections', ['admin']);
		$this->assertNotEmpty($sections);
	}

	public function testGetBuiltInPanel() {
		$panel = $this->settingsManager->getBuiltInPanel('OC\Settings\Panels\Personal\Profile');
		$this->assertNotFalse($panel);
		$this->assertEquals('OC\Settings\Panels\Personal\Profile', \get_class($panel));
	}

	public function testGetPanelsList() {
		$user = $this->getMockBuilder('\OCP\IUser')->getMock();
		$this->userSession->expects($this->once())->method('getUser')->willReturn($user);
		$this->appManager->expects($this->once())->method('getEnabledAppsForUser')->with($user)->willReturn([]);
		$list = $this->settingsManager->getPanelsList('personal');
		$this->assertContains('OC\Settings\Panels\Personal\Profile', $list);
	}

	public function testFindRegisteredPanelsAdmin() {
		// Return a mock user
		$user = $this->getMockBuilder('\OCP\IUser')->getMock();
		$this->userSession->expects($this->any())->method('getUser')->willReturn($user);
		// Return encryption as example app with
		$this->appManager->expects($this->exactly(1))->method('getEnabledAppsForUser')->with($user)->willReturn(['encryption']);
		$settingsInfo = [
			'settings' =>
				['admin' => 'OCA\Encryption\TestPanel']
		];
		$this->appManager->expects($this->exactly(2))->method('getAppInfo')->with('encryption')->willReturn($settingsInfo);
		$panels = self::invokePrivate($this->settingsManager, 'findRegisteredPanels', ['admin']);
		$this->assertCount(1, $panels);
	}

	public function testFindRegisteredPanelsPersonal() {
		// Return a mock user
		$user = $this->getMockBuilder('\OCP\IUser')->getMock();
		$this->userSession->expects($this->any())->method('getUser')->willReturn($user);
		// Return encryption as example app with
		$this->appManager->expects($this->exactly(1))->method('getEnabledAppsForUser')->with($user)->willReturn(['encryption']);
		$settingsInfo = [
			'settings' =>
				['personal' => 'OCA\Encryption\TestPanel']
		];
		$this->appManager->expects($this->exactly(2))->method('getAppInfo')->with('encryption')->willReturn($settingsInfo);
		$panels = self::invokePrivate($this->settingsManager, 'findRegisteredPanels', ['personal']);
		$this->assertCount(1, $panels);
		$this->assertEquals('OCA\Encryption\TestPanel', \array_shift($panels));
	}

	public function testFindRegisteredPanelsPersonalMultiple() {
		// Return a mock user
		$user = $this->getMockBuilder('\OCP\IUser')->getMock();
		$this->userSession->expects($this->any())->method('getUser')->willReturn($user);
		// Return encryption as example app with
		$this->appManager->expects($this->exactly(1))->method('getEnabledAppsForUser')->with($user)->willReturn(['encryption']);
		$settingsInfo = [
			'settings' =>
				['personal' => ['OCA\Encryption\TestPanel', 'OCA\Encryption\TestPanel2']]
		];
		$this->appManager->expects($this->exactly(2))->method('getAppInfo')->with('encryption')->willReturn($settingsInfo);
		$panels = self::invokePrivate($this->settingsManager, 'findRegisteredPanels', ['personal']);
		$this->assertCount(2, $panels);
	}

	public function testLoadPersonalPanels() {
		$user = $this->getMockBuilder('\OCP\IUser')->getMock();
		$this->userSession->expects($this->any())->method('getUser')->willReturn($user);
		$this->appManager->expects($this->exactly(1))->method('getEnabledAppsForUser')->with($user)->willReturn(['encryption']);
		$this->appManager->expects($this->exactly(1))->method('getAppInfo')->with('encryption')->willReturn([]);
		$panels = $this->settingsManager->loadPanels('personal');
		$this->assertNotEmpty($panels);
		foreach ($panels as $section => $panels) {
			foreach ($panels as $panel) {
				$panelClasses[$section][] = \get_class($panel);
			}
		}
		$this->assertArrayHasKey('additional', $panelClasses);
		$this->assertContains('OC\Settings\Panels\Personal\Legacy', $panelClasses['additional']);
		$this->assertArrayHasKey('general', $panelClasses);
		$this->assertContains('OC\Settings\Panels\Personal\Profile', $panelClasses['general']);
	}

	public function testLoadAdminPanels() {
		$user = $this->getMockBuilder('\OCP\IUser')->getMock();
		$this->userSession->expects($this->any())->method('getUser')->willReturn($user);
		$this->appManager->expects($this->exactly(1))->method('getEnabledAppsForUser')->with($user)->willReturn(['encryption']);
		$this->appManager->expects($this->exactly(1))->method('getAppInfo')->with('encryption')->willReturn([]);
		$panels = $this->settingsManager->loadPanels('admin');
		$this->assertNotEmpty($panels);
		foreach ($panels as $section => $panels) {
			foreach ($panels as $panel) {
				$panelClasses[$section][] = \get_class($panel);
			}
		}
		$this->assertArrayHasKey('additional', $panelClasses);
		$this->assertArrayHasKey('general', $panelClasses);
		$this->assertContains('OC\Settings\Panels\Admin\Legacy', $panelClasses['additional']);
		$this->assertContains('OC\Settings\Panels\Admin\SecurityWarning', $panelClasses['general']);
	}

	/**
	 * Verwalter, dessen Verwaltungsbereich 'encryption' genau diese Panels
	 * enthält. Alle anderen Bereiche sind leer.
	 *
	 * @param ISettings[] $panels
	 * @return SettingsManager
	 */
	private function managerWithEncryptionPanels(array $panels) {
		$manager = $this->getMockBuilder(SettingsManager::class)
			->setConstructorArgs([
				$this->l,
				$this->appManager,
				$this->userSession,
				$this->logger,
				$this->groupManager,
				$this->config,
				$this->defaults,
				$this->urlGenerator,
				$this->helper,
				$this->lockingProvider,
				$this->dbconnection,
				$this->licenseManager,
				$this->certificateManager,
				$this->factory
			])
			->onlyMethods(['getAdminPanels', 'getPersonalPanels'])
			->getMock();
		$manager->method('getAdminPanels')->willReturnCallback(function ($sectionID) use ($panels) {
			return $sectionID === 'encryption' ? $panels : [];
		});
		$manager->method('getPersonalPanels')->willReturn([]);
		return $manager;
	}

	/**
	 * @param mixed $result was getPanel() liefert
	 * @return ISettings
	 */
	private function panelReturning($result) {
		$panel = $this->createMock(ISettings::class);
		$panel->method('getPanel')->willReturn($result);
		return $panel;
	}

	/**
	 * @param callable $render liefert das HTML von fetchPage()
	 * @return ISettings
	 */
	private function panelRendering(callable $render) {
		$template = $this->createMock(Template::class);
		$template->method('fetchPage')->willReturnCallback($render);
		return $this->panelReturning($template);
	}

	public function testSectionWithoutPanelOutputShowsNoContent() {
		// Wie „Verschlüsselung“ beim Kunden-Admin im SaaS: das Panel von
		// files_primary_s3 liefert ohne Objektspeicher null.
		$manager = $this->managerWithEncryptionPanels([
			$this->panelReturning(null),
			$this->panelRendering(function () {
				return " \n\t ";
			}),
		]);

		$this->assertFalse($manager->sectionShowsContent('admin', 'encryption'));
		$this->assertFalse($manager->sectionShowsContent('admin', 'unknown'));
		$this->assertFalse($manager->sectionShowsContent('personal', 'encryption'));
	}

	public function testFirstPanelWithOutputDecidesOncePerRequest() {
		$visible = $this->createMock(ISettings::class);
		$template = $this->createMock(Template::class);
		$template->method('fetchPage')->willReturn('<div class="section">Inhalt</div>');
		$visible->expects($this->once())->method('getPanel')->willReturn($template);
		$neverAsked = $this->createMock(ISettings::class);
		$neverAsked->expects($this->never())->method('getPanel');
		$manager = $this->managerWithEncryptionPanels([$this->panelReturning(null), $visible, $neverAsked]);

		$this->assertTrue($manager->sectionShowsContent('admin', 'encryption'));
		// Die Navigation wird je Seite zweimal gebaut (Spalte und Fenstertitel).
		$this->assertTrue($manager->sectionShowsContent('admin', 'encryption'));
	}

	public function testPanelThatOnlyLoadsScriptCountsAndLeavesNoAssets() {
		// Inhalt, der erst per JavaScript kommt, darf den Bereich nicht
		// verstecken - und der Probelauf darf das Skript nicht in die
		// laufende Seite tragen.
		$scripts = \OC_Util::$scripts;
		$styles = \OC_Util::$styles;
		$manager = $this->managerWithEncryptionPanels([
			$this->panelRendering(function () {
				\OC_Util::addScript('core', 'settings-probe-test');
				\OC_Util::addStyle('core', 'settings-probe-test');
				return '';
			}),
		]);

		$this->assertTrue($manager->sectionShowsContent('admin', 'encryption'));
		$this->assertSame($scripts, \OC_Util::$scripts);
		$this->assertSame($styles, \OC_Util::$styles);
	}

	public function testFailingPanelKeepsSectionReachable() {
		$panel = $this->createMock(ISettings::class);
		$panel->method('getPanel')->willThrowException(new \RuntimeException('Panel defekt'));
		$manager = $this->managerWithEncryptionPanels([$panel]);

		$this->assertTrue($manager->sectionShowsContent('admin', 'encryption'));
	}

	public function testPanelErrorWhileRenderingLeavesNoOpenOutputBuffer() {
		// Base::load() fängt nur \Exception: Wirft eine Vorlage einen \Error,
		// bleibt ihr Ausgabepuffer offen, und halbes Panel-HTML stünde sonst
		// auf jeder Einstellungsseite.
		$level = \ob_get_level();
		$manager = $this->managerWithEncryptionPanels([
			$this->panelRendering(function () {
				\ob_start();
				echo '<div class="section">halb';
				throw new \Error('Vorlage defekt');
			}),
		]);

		$this->assertTrue($manager->sectionShowsContent('admin', 'encryption'));
		$this->assertSame($level, \ob_get_level());
	}

	public function testRenderPanelSkipsEmptyOutput() {
		$this->assertNull(SettingsManager::renderPanel($this->panelReturning(null)));
		$this->assertNull(SettingsManager::renderPanel($this->panelRendering(function () {
			return "  \n";
		})));
		$this->assertSame('<p>x</p>', SettingsManager::renderPanel($this->panelRendering(function () {
			return '<p>x</p>';
		})));
	}
}
