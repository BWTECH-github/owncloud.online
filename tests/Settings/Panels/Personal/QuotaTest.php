<?php
/**
 * @author Tom Needham
 * @copyright Copyright (c) 2016 Tom Needham tom@owncloud.com
 *
 * This file is licensed under the Affero General Public License version 3 or
 * later.
 * See the COPYING-README file.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH for owncloud.online.
 * Changes:
 *   - eigener Abschnitt "Speicher", Papierkorbanteil, "Speicher erweitern"
 */

namespace Tests\Settings\Panels\Personal;

use OC\Settings\Panels\Helper;
use OC\Settings\Panels\Personal\Quota;
use OCP\App\IAppManager;
use OCP\IConfig;
use OCP\IUser;
use OCP\IUserSession;

/**
 * @package Tests\Settings\Panels
 */
class QuotaTest extends \Test\TestCase {
	/** @var Quota */
	private $panel;
	/** @var Helper */
	private $helper;
	/** @var IUserSession */
	private $userSession;
	/** @var IAppManager */
	private $appManager;
	/** @var IConfig */
	private $config;

	public function setUp(): void {
		parent::setUp();
		$this->helper = $this->getMockBuilder(Helper::class)->getMock();
		$this->userSession = $this->createMock(IUserSession::class);
		$this->appManager = $this->createMock(IAppManager::class);
		$this->config = $this->createMock(IConfig::class);
		$this->panel = new Quota(
			$this->helper,
			$this->userSession,
			$this->appManager,
			$this->config
		);
	}

	/**
	 * Der Entwurf fuehrt die Speicheranzeige als eigenen Abschnitt der
	 * Unternavigation; bis dahin stand sie am Kopf des Profils.
	 */
	public function testGetSection() {
		$this->assertEquals('storage', $this->panel->getSectionID());
	}

	public function testGetPriority() {
		$this->assertIsInt($this->panel->getPriority());
		$this->assertGreaterThan(0, $this->panel->getPriority());
	}

	public function testGetPanel() {
		$this->helper->expects($this->once())->method('getStorageInfo')->will($this->returnValue([
			'used' => 100,
			'total' => 2000,
			'relative' => 0.12,
			'quota' => 1000
		]));
		$templateHtml = $this->panel->getPanel()->fetchPage();
		$this->assertStringContainsString('<div id="quota"', $templateHtml);
		$this->assertStringContainsString('You are using', $templateHtml);
	}

	/**
	 * Ohne angemeldeten Benutzer gibt es keinen Papierkorb - und keinen
	 * Absturz: die Anzeige laesst den zweiten Balkenabschnitt weg.
	 */
	public function testOhneBenutzerKeinPapierkorb() {
		$this->userSession->method('getUser')->willReturn(null);
		$this->helper->method('getStorageInfo')->willReturn([
			'used' => 100,
			'total' => 2000,
			'relative' => 5,
			'quota' => 1000
		]);
		$templateHtml = $this->panel->getPanel()->fetchPage();
		$this->assertStringNotContainsString('oco-quota-trash', $templateHtml);
	}

	/**
	 * Ist files_trashbin abgeschaltet, wird der Papierkorb nicht einmal
	 * gemessen.
	 */
	public function testOhneTrashbinAppKeinPapierkorb() {
		$benutzer = $this->createMock(IUser::class);
		$benutzer->method('getUID')->willReturn('alice');
		$this->userSession->method('getUser')->willReturn($benutzer);
		$this->appManager->expects($this->once())
			->method('isEnabledForUser')
			->with('files_trashbin')
			->willReturn(false);
		$this->helper->method('getStorageInfo')->willReturn([
			'used' => 100,
			'total' => 2000,
			'relative' => 5,
			'quota' => 1000
		]);
		$templateHtml = $this->panel->getPanel()->fetchPage();
		$this->assertStringNotContainsString('oco-quota-trash', $templateHtml);
	}

	/**
	 * "Speicher erweitern" erscheint nur mit hinterlegter Adresse - ein Knopf
	 * ins Leere waere schlechter als keiner.
	 */
	public function testKnopfNurMitAdresse() {
		$this->userSession->method('getUser')->willReturn(null);
		$this->helper->method('getStorageInfo')->willReturn([
			'used' => 100,
			'total' => 2000,
			'relative' => 5,
			'quota' => 1000
		]);
		$this->config->method('getSystemValue')
			->with('storage_upgrade_url', '')
			->willReturn('');
		$this->assertStringNotContainsString(
			'oco-quota-upgrade',
			$this->panel->getPanel()->fetchPage()
		);
	}

	public function testKnopfMitAdresse() {
		$this->userSession->method('getUser')->willReturn(null);
		$this->helper->method('getStorageInfo')->willReturn([
			'used' => 100,
			'total' => 2000,
			'relative' => 5,
			'quota' => 1000
		]);
		$this->config->method('getSystemValue')
			->with('storage_upgrade_url', '')
			->willReturn('https://example.org/tarife');
		$html = $this->panel->getPanel()->fetchPage();
		$this->assertStringContainsString('oco-quota-upgrade', $html);
		$this->assertStringContainsString('https://example.org/tarife', $html);
	}
}
