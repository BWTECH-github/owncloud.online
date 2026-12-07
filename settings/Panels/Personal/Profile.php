<?php
/**
 * @author Tom Needham <tom@owncloud.com>
 * @author Morris Jobke <hey@morrisjobke.de>
 * @author Robin Appelman <icewind@owncloud.com>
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
 * Modified by BW-Tech GmbH on 2026-11-10.
 * Changes:
 *   - only show http/https imprint and privacy URLs
 */

namespace OC\Settings\Panels\Personal;

use OC\Helper\LocaleHelper;
use OCP\Settings\ISettings;
use OCP\Template;
use OCP\IGroupManager;
use OCP\IUserSession;
use OCP\IConfig;
use OCP\L10N\IFactory;

class Profile implements ISettings {
	/* @var IConfig */
	protected $config;
	/* @var IGroupManager */
	protected $groupManager;
	/* @var IUserSession */
	protected $userSession;
	/**
	 * Sprachfabrik und Sprachhelfer werden von diesem Panel nicht mehr
	 * gebraucht, seit der Sprachwaehler in Panels/Personal/Locale.php
	 * gewandert ist. Die Konstruktorsignatur bleibt trotzdem unveraendert:
	 * SettingsManager und die vorhandenen Tests reichen beide Dienste weiter.
	 *
	 * @var IFactory
	 */
	protected $lfactory;

	/**
	 * @var LocaleHelper
	 */
	private $localeHelper;

	/**
	 * Profile constructor.
	 *
	 * @param IConfig $config
	 * @param IGroupManager $groupManager
	 * @param IUserSession $userSession
	 * @param IFactory $lfactory
	 * @param LocaleHelper $localeHelper
	 */
	public function __construct(
		IConfig $config,
		IGroupManager $groupManager,
		IUserSession $userSession,
		IFactory $lfactory,
		LocaleHelper $localeHelper
	) {
		$this->config = $config;
		$this->groupManager = $groupManager;
		$this->userSession = $userSession;
		$this->lfactory = $lfactory;
		$this->localeHelper = $localeHelper;
	}

	public function getPriority() {
		return 100;
	}

	public function getPanel() {
		// Hier wurde frueher der komplette Sprachwaehler aufgebaut und als
		// 'languageSelector' zugewiesen. Seit die Sprachauswahl im eigenen
		// Abschnitt "Sprache und Region" steht (Panels/Personal/Locale.php),
		// gibt panels/personal/profile.php diesen Wert nicht mehr aus - das
		// Ermitteln aller verfuegbaren Sprachen und das Rendern des zweiten
		// Templates liefen also bei jedem Aufruf der persoenlichen
		// Einstellungen ins Leere und sind deshalb entfallen.
		$tmpl = new Template('settings', 'panels/personal/profile');
		$tmpl->assign('email', $this->userSession->getUser()->getEMailAddress());
		$tmpl->assign('displayName', $this->userSession->getUser()->getDisplayName());
		$tmpl->assign('enableAvatars', $this->config->getSystemValue('enable_avatars', true) === true);
		$tmpl->assign('avatarChangeSupported', $this->userSession->getUser()->canChangeAvatar());
		$tmpl->assign('displayNameChangeSupported', $this->userSession->getUser()->canChangeDisplayName());
		$tmpl->assign('mailAddressChangeSupported', $this->userSession->getUser()->canChangeMailAddress());
		$tmpl->assign('passwordChangeSupported', $this->userSession->getUser()->canChangePassword());
		$groups = $this->groupManager->getUserGroups($this->userSession->getUser());
		$tmpl->assign('groups', $groups);
		$tmpl->assign('username', $this->userSession->getUser()->getUID());
		// Nur http/https: p() im Template escapt, verhindert aber kein
		// „javascript:“ im href eines vor der Prüfung gespeicherten Werts.
		$tmpl->assign('legal_privacy_policy', \OC_Defaults::sanitizeLegalUrl($this->config->getAppValue('core', 'legal.privacy_policy_url')));
		$tmpl->assign('legal_imprint', \OC_Defaults::sanitizeLegalUrl($this->config->getAppValue('core', 'legal.imprint_url')));
		return $tmpl;
	}

	public function getSectionID() {
		return 'general';
	}
}
