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

namespace Test;

use OC\Helper\LocaleHelper;
use OC\Settings\Controller\SettingsPageController;
use OC\Settings\Panels\Personal\Profile;
use OCP\IConfig;
use OCP\IGroupManager;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\IUser;
use OCP\IUserSession;
use OCP\L10N\IFactory;
use OCP\Settings\ISettingsManager;

/**
 * Der Controller liefert nur noch Panels und den Bereich.
 *
 * Die Navigationsdaten baut seit dem Markt-Umbau OC\Settings\NavigationBuilder:
 * sie muessen auch auf der Marktseite erreichbar sein, und die haengt nicht an
 * diesem Controller. Was hier darueber geprueft wurde, steht jetzt in
 * tests/Settings/NavigationBuilderTest.php.
 */
class SettingsPageControllerTest extends TestCase {
	protected $settingsManager;
	protected $userSession;
	protected $groupManager;
	protected $urlGenerator;
	protected $request;
	protected $pageController;
	protected $config;
	protected $user;
	/** @var IFactory */
	protected $lfactory;

	protected function setUp(): void {
		parent::setUp();

		$this->request = $this->getMockBuilder(IRequest::class)->getMock();
		$this->settingsManager = $this->getMockBuilder(ISettingsManager::class)->getMock();
		$this->urlGenerator = $this->getMockBuilder(IURLGenerator::class)->getMock();
		$this->groupManager = $this->getMockBuilder(IGroupManager::class)->getMock();
		$this->userSession = $this->getMockBuilder(IUserSession::class)->getMock();
		$this->config = $this->getMockBuilder(IConfig::class)->getMock();
		$this->user = $this->getMockBuilder(IUser::class)->getMock();
		$this->lfactory = $this->createMock(IFactory::class);

		$this->pageController = new SettingsPageController(
			'settings',
			$this->request,
			$this->settingsManager,
			$this->urlGenerator
		);
	}

	public function testGetPersonal() {
		$this->settingsManager
			->expects($this->once())
			->method('getPersonalPanels')
			->with('general')
			->willReturn(
				new Profile(
					$this->config,
					$this->groupManager,
					$this->userSession,
					$this->lfactory,
					new LocaleHelper()
				)
			);
		$response = $this->pageController->getPersonal('general');
		$params = $response->getParams();
		$this->assertArrayHasKey('panels', $params);
		// 'type' und 'sectionid' bleiben: das Blatt braucht den Bereich fuer
		// die Spaltigkeit der Karten, und die Teilvorlage
		// settings/templates/settingsNavigation.php erkennt daran, welcher
		// Eintrag hervorzuheben ist.
		$this->assertSame('personal', $params['type']);
		$this->assertSame('general', $params['sectionid']);
		$this->assertArrayNotHasKey('personalNav', $params);
		$this->assertArrayNotHasKey('adminNav', $params);
	}

	public function testGetAdmin() {
		$this->settingsManager
			->expects($this->once())
			->method('getAdminPanels')
			->with('sharing')
			->willReturn([]);
		$response = $this->pageController->getAdmin('sharing');
		$params = $response->getParams();
		$this->assertSame('admin', $params['type']);
		$this->assertSame('sharing', $params['sectionid']);
		$this->assertSame([], $params['panels']);
		$this->assertArrayNotHasKey('personalNav', $params);
		$this->assertArrayNotHasKey('adminNav', $params);
	}
}
