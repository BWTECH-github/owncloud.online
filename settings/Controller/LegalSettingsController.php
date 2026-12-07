<?php
/**
 * @author Viktar Dubiniuk <dubiniuk@owncloud.com>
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
 *   - check legal URLs with OC_Defaults::sanitizeLegalUrl (no control characters)
 */

namespace OC\Settings\Controller;

use \OCP\AppFramework\Controller;
use OCP\IRequest;
use OCP\IL10N;
use OCP\IConfig;

/**
 * @package OC\Settings\Controller
 */
class LegalSettingsController extends Controller {
	/**
	 * @var \OCP\IL10N
	 */
	private $l10n;

	/**
	 * @var \OCP\IConfig
	 */
	private $config;

	/**
	 * @param string $appName
	 * @param IRequest $request
	 * @param IL10N $l10n
	 * @param IConfig $config
	 */
	public function __construct(
		$appName,
		IRequest $request,
		IL10N $l10n,
		IConfig $config
	) {
		parent::__construct($appName, $request);
		$this->l10n = $l10n;
		$this->config = $config;
	}

	/**
	 * Store imprint URL
	 *
	 * @param string $imprintUrl
	 *
	 * @return array
	 */
	public function setImprintUrl($imprintUrl) {
		$fehler = $this->pruefeUrl($imprintUrl);
		if ($fehler !== null) {
			return $this->fehlerAntwort($fehler);
		}

		$this->config->setAppValue(
			'core',
			'legal.imprint_url',
			\trim($imprintUrl)
		);

		return [
			'data' =>
				[
					'message' => (string) $this->l10n->t('Saved')
				],
			'status' => 'success'
		];
	}

	/**
	 * Store privacy policy URL
	 *
	 * @param string $privacyPolicy
	 *
	 * @return array
	 */
	public function setPrivacyPolicyUrl($privacyPolicy) {
		$fehler = $this->pruefeUrl($privacyPolicy);
		if ($fehler !== null) {
			return $this->fehlerAntwort($fehler);
		}

		$this->config->setAppValue(
			'core',
			'legal.privacy_policy_url',
			\trim($privacyPolicy)
		);

		return [
			'data' =>
				[
					'message' => (string) $this->l10n->t('Saved')
				],
			'status' => 'success'
		];
	}

	/**
	 * Prueft eine hinterlegte Rechts-URL.
	 *
	 * Bisher wanderte jeder Text ungeprueft in die Einstellung und die
	 * Antwort meldete "Gespeichert". Der Wert wird auf der Anmeldeseite als
	 * Ziel eines Verweises ausgegeben - aus "kein-link" wurde dort ein Link
	 * ins Leere, und ein Wert wie "javascript:..." waere als Ziel sogar
	 * ausfuehrbar gewesen. Erlaubt ist deshalb nur eine vollstaendige
	 * http(s)-Adresse - oder der leere Wert, der den Verweis entfernt.
	 *
	 * @param string $url
	 * @return string|null Fehlermeldung, oder null wenn der Wert brauchbar ist
	 */
	private function pruefeUrl($url) {
		$url = \trim((string)$url);
		if ($url === '') {
			// Leeren heisst "kein Verweis" und ist ausdruecklich erlaubt.
			return null;
		}

		// Dieselbe Prüfung wie bei der Ausgabe in OC_Defaults: vollständige
		// http(s)-Adresse mit Host, ohne Steuer- oder Leerzeichen (Browser
		// überspringen manche davon und lesen dann ein anderes Schema).
		if (\OC_Defaults::sanitizeLegalUrl($url) === '') {
			return (string)$this->l10n->t(
				'Please enter a complete web address starting with http:// or https://'
			);
		}
		return null;
	}

	/**
	 * Baut die Fehlerantwort in der Form, die OC.msg erwartet.
	 *
	 * @param string $meldung
	 * @return array
	 */
	private function fehlerAntwort($meldung) {
		return [
			'data' => [
				'message' => $meldung
			],
			'status' => 'error'
		];
	}
}
