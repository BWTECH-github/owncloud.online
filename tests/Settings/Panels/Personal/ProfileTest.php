<?php
/**
* @author Tom Needham
* @copyright Copyright (c) 2016 Tom Needham tom@owncloud.com
*
* This file is licensed under the Affero General Public License version 3 or
* later.
* See the COPYING-README file.
*/

namespace Tests\Settings\Panels\Personal;

use OC\Helper\LocaleHelper;
use OC\Settings\Panels\Personal\Profile;
use OCP\IConfig;
use OCP\IGroupManager;
use OCP\IGroup;
use OCP\IUser;
use OCP\IUserSession;
use OCP\L10N\IFactory;

/**
* @package Tests\Settings\Panels\Personal
*/
class ProfileTest extends \Test\TestCase {
	/** @var Profile */
	private $panel;
	/** @var IConfig */
	private $config;
	/** @var IGroupManager */
	private $groupManager;
	/** @var IFactory */
	private $lfactory;
	/** @var IUserSession */
	private $userSession;

	public function setUp(): void {
		parent::setUp();
		$this->config = $this->getMockBuilder(IConfig::class)->getMock();
		$this->groupManager = $this->getMockBuilder(IGroupManager::class)->getMock();
		$this->lfactory = $this->createMock(IFactory::class);
		$this->userSession = $this->getMockBuilder(IUserSession::class)->getMock();
		$this->panel = new Profile(
			$this->config,
			$this->groupManager,
			$this->userSession,
			$this->lfactory,
			new LocaleHelper()
		);
	}

	public function testGetSection() {
		$this->assertEquals('general', $this->panel->getSectionID());
	}

	public function testGetPriority() {
		$this->assertIsInt($this->panel->getPriority());
		$this->assertGreaterThan(90, $this->panel->getPriority());
	}

	public function testGetPanel() {
		$group1 = $this->createMock(IGroup::class);
		$group1->method('getGID')->willReturn('abc-def-000-111');
		$group1->method('getDisplayName')->willReturn('group1');
		$group2 = $this->createMock(IGroup::class);
		$group2->method('getGID')->willReturn('bcd-efa-111-222');
		$group2->method('getDisplayName')->willReturn('group2');
		$user = $this->createMock(IUser::class);
		$user->expects($this->once())->method('getEMailAddress')->will($this->returnValue('test@example.com'));
		// Profile::getPanel() fragt die Sitzung exakt achtmal nach dem
		// Benutzer (E-Mail, Anzeigename, vier Faehigkeiten, Gruppen, UID).
		$this->userSession->expects($this->exactly(8))->method('getUser')->will($this->returnValue($user));
		$this->groupManager->expects($this->once())->method('getUserGroups')->willReturn([$group1, $group2]);
		// Redesign: der Sprachwaehler wohnt im Locale-Panel ("Sprache und
		// Region"). Das Profil fasst weder die Sprachfabrik noch die
		// Nutzer-Konfiguration mehr an - und genau das sichert der Test ab.
		$this->lfactory->expects($this->never())->method('findLanguage');
		$this->lfactory->expects($this->never())->method('findAvailableLanguages');
		$this->config->expects($this->never())->method('getUserValue');
		$templateHtml = $this->panel->getPanel()->fetchPage();
		$this->assertStringContainsString('test@example.com', $templateHtml);
		// Seit 09157380ff ist die Gruppenliste ein Teil der Kontokarte
		// (oco-account-part) statt einer eigenen Karte; jede Gruppe ist ein Chip.
		$this->assertStringContainsString('<div id="groups" class="oco-account-part oco-gruppen">', $templateHtml);
		$this->assertStringContainsString('<span class="oco-chip oco-chip--neutral">group1</span>', $templateHtml);
		$this->assertStringContainsString('<span class="oco-chip oco-chip--neutral">group2</span>', $templateHtml);
		$this->assertStringNotContainsString('languageinput', $templateHtml);
	}

	/**
	 * Ein vor der Prüfung gespeicherter „javascript:“-Wert darf im Profil
	 * nicht als Link erscheinen; eine http/https-Adresse schon.
	 */
	public function testGetPanelShowsOnlyHttpLegalLinks() {
		$user = $this->createMock(IUser::class);
		$user->method('getEMailAddress')->willReturn('test@example.com');
		$this->userSession->method('getUser')->willReturn($user);
		$this->groupManager->method('getUserGroups')->willReturn([]);
		$this->lfactory->method('findLanguage')->willReturn('en');
		$this->lfactory->method('findAvailableLanguages')->willReturn([]);
		$this->config->method('getUserValue')->willReturn('');
		$this->config->method('getAppValue')->willReturnCallback(function ($app, $key, $default = '') {
			if ($key === 'legal.imprint_url') {
				return 'javascript:alert(1)';
			}
			if ($key === 'legal.privacy_policy_url') {
				return 'https://example.org/datenschutz';
			}
			return $default;
		});

		$templateHtml = $this->panel->getPanel()->fetchPage();
		$this->assertStringNotContainsString('javascript:', $templateHtml);
		$this->assertStringNotContainsString('id="legal_imprint"', $templateHtml);
		$this->assertStringContainsString('href="https://example.org/datenschutz"', $templateHtml);
	}
}
