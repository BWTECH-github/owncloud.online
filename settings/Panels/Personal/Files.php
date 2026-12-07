<?php
/**
 * Karte "Dateien" in den persönlichen Einstellungen: WebDAV-Adresse und die
 * Anzeige versteckter Dateien. Beides stand zuvor in einem eigenen Einstellungs-
 * block der Seitenleiste der Dateien-App.
 */

namespace OC\Settings\Panels\Personal;

use OCP\IConfig;
use OCP\IURLGenerator;
use OCP\IUserSession;
use OCP\Settings\ISettings;
use OCP\Template;

class Files implements ISettings {
	/** @var IConfig */
	private $config;
	/** @var IURLGenerator */
	private $urlGenerator;
	/** @var IUserSession */
	private $userSession;

	public function __construct(IConfig $config, IURLGenerator $urlGenerator, IUserSession $userSession) {
		$this->config = $config;
		$this->urlGenerator = $urlGenerator;
		$this->userSession = $userSession;
	}

	public function getPriority() {
		return 10;
	}

	public function getPanel() {
		$uid = $this->userSession->getUser()->getUID();
		$tmpl = new Template('settings', 'panels/personal/files');
		$tmpl->assign('webdavUrl', $this->urlGenerator->getAbsoluteURL(
			$this->urlGenerator->linkTo('', 'remote.php') . '/dav/files/' . \rawurlencode($uid) . '/'
		));
		$tmpl->assign('showHidden', (bool)$this->config->getUserValue($uid, 'files', 'show_hidden', false));
		return $tmpl;
	}

	public function getSectionID() {
		return 'additional';
	}
}
