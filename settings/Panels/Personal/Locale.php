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

namespace OC\Settings\Panels\Personal;

use OCP\IConfig;
use OCP\IL10N;
use OCP\IUserSession;
use OCP\L10N\IFactory;
use OCP\Settings\ISettings;
use OCP\Template;

/**
 * Sprache und Region.
 *
 * Der Entwurf fuehrt das als eigenen Punkt der Unternavigation. Bisher stand
 * die Sprachauswahl mitten im Profilformular, zwischen Passwort und
 * Benachrichtigungen - sichtbar nur, wer bis dorthin scrollte.
 *
 * Der Abschnitt traegt eine eigene Kennung ('locale'). Eine vorhandene
 * umzuwidmen waere der falsche Weg: an den Kennungen der Bordabschnitte
 * haengen die Panels fremder Apps.
 */
class Locale implements ISettings {
	private IConfig $config;
	private IUserSession $userSession;
	private IFactory $languageFactory;
	private IL10N $l;

	public function __construct(
		IConfig $config,
		IUserSession $userSession,
		IFactory $languageFactory,
		IL10N $l
	) {
		$this->config = $config;
		$this->userSession = $userSession;
		$this->languageFactory = $languageFactory;
		$this->l = $l;
	}

	public function getPriority() {
		return 100;
	}

	public function getSectionID() {
		return 'locale';
	}

	public function getPanel() {
		// Ohne dieses Skript stuende hier eine Auswahl, die nichts tut: der
		// Handler des Profilformulars haengt an dessen Seite.
		\OCP\Util::addScript('settings', 'panels/locale');

		$benutzer = $this->userSession->getUser();
		if ($benutzer === null) {
			return new Template('settings', 'panels/personal/locale');
		}

		$aktiv = $this->config->getUserValue(
			$benutzer->getUID(),
			'core',
			'lang',
			$this->languageFactory->findLanguage()
		);

		$alle = $this->languageFactory->findAvailableLanguages();
		$sprachen = [];
		foreach ($alle as $code) {
			$sprachen[] = [
				'code' => $code,
				'name' => $this->sprachName($code),
			];
		}
		\usort($sprachen, static function (array $a, array $b) {
			return \strnatcasecmp($a['name'], $b['name']);
		});

		$tmpl = new Template('settings', 'panels/personal/locale');
		$tmpl->assign('languages', $sprachen);
		$tmpl->assign('activeLanguage', $aktiv);

		// Die Zeitzone. Sie wird bisher nur bei der Anmeldung aus dem Browser
		// uebernommen; hier laesst sie sich ansehen und aendern. Gelesen wird
		// derselbe Wert wie in OC\DateTimeZone.
		$zone = $this->config->getUserValue($benutzer->getUID(), 'core', 'timezone', '');
		if ($zone === '' || !\in_array($zone, \DateTimeZone::listIdentifiers(), true)) {
			$zone = \date_default_timezone_get();
		}
		$tmpl->assign('timezone', $zone);
		$tmpl->assign('timezones', $this->zonenNachGebiet());

		// Die Formatvorschau. Sie rechnet nicht selbst, sondern fragt
		// dieselbe Uebersetzungsschicht, die die Oberflaeche verwendet - was
		// hier steht, steht auch in der Dateiliste.
		$tmpl->assign('preview', $this->formatVorschau($zone));
		return $tmpl;
	}

	/**
	 * Die Zeitzonen, nach Gebiet gruppiert.
	 *
	 * Die Liste hat ueber 400 Eintraege; ohne Gruppen waere sie nicht zu
	 * ueberblicken. Der Versatz zu UTC steht dabei, weil die Zonennamen
	 * allein oft nicht verraten, welche Uhrzeit gemeint ist.
	 *
	 * @return array<string, array<int, array{id: string, name: string}>>
	 */
	private function zonenNachGebiet(): array {
		$jetzt = new \DateTime('now', new \DateTimeZone('UTC'));
		$gruppen = [];
		foreach (\DateTimeZone::listIdentifiers() as $id) {
			$teile = \explode('/', $id, 2);
			$gebiet = $teile[0];
			$rest = $teile[1] ?? $teile[0];

			$versatz = (new \DateTimeZone($id))->getOffset($jetzt);
			$vorzeichen = $versatz < 0 ? '-' : '+';
			$versatz = \abs($versatz);
			$stunden = \intdiv($versatz, 3600);
			$minuten = \intdiv($versatz % 3600, 60);
			$label = \str_replace('_', ' ', $rest)
				. \sprintf(' (UTC%s%d:%02d)', $vorzeichen, $stunden, $minuten);

			$gruppen[$gebiet][] = ['id' => $id, 'name' => $label];
		}
		\ksort($gruppen);
		return $gruppen;
	}

	/**
	 * Wie Datum, Uhrzeit und Zahlen in dieser Sprache und Zone aussehen.
	 *
	 * @return array<string, string>
	 */
	private function formatVorschau(string $zone): array {
		try {
			$zeitzone = new \DateTimeZone($zone);
		} catch (\Exception $e) {
			$zeitzone = new \DateTimeZone('UTC');
		}
		$jetzt = new \DateTime('now', $zeitzone);

		return [
			'date_long' => $this->l->l('date', $jetzt, ['width' => 'long']),
			'date_short' => $this->l->l('date', $jetzt, ['width' => 'short']),
			'time' => $this->l->l('time', $jetzt, ['width' => 'short']),
			'number' => $this->zahlvorschau(),
		];
	}

	/**
	 * "1.234,56" in der Schreibweise der aktiven Sprache.
	 *
	 * Der fruehere Weg stand hinter einer nie wahren Bedingung und lieferte
	 * mit festen deutschen Trennzeichen fuer jede Sprache dasselbe Bild -
	 * die Karte behauptet aber, so saehen Zahlen ueberall in der Oberflaeche
	 * aus. Ohne intl-Erweiterung faellt die Zeile weg, statt zu luegen
	 * (das Template laesst leere Werte aus).
	 */
	private function zahlvorschau(): string {
		if (!\class_exists(\NumberFormatter::class)) {
			return '';
		}
		$formatierer = new \NumberFormatter(
			$this->languageFactory->findLanguage(),
			\NumberFormatter::DECIMAL
		);
		$formatierer->setAttribute(\NumberFormatter::MIN_FRACTION_DIGITS, 2);
		$formatierer->setAttribute(\NumberFormatter::MAX_FRACTION_DIGITS, 2);
		$wert = $formatierer->format(1234.56);
		return $wert === false ? '' : $wert;
	}

	/**
	 * Der Name einer Sprache in dieser Sprache selbst.
	 *
	 * Wer die Oberflaeche auf Japanisch stellen will, sucht nach "日本語" und
	 * nicht nach "Japanisch" - erst recht, wenn er die aktuelle Sprache gerade
	 * nicht liest.
	 */
	private function sprachName(string $code): string {
		// Vorrang vor allem anderen: Kataloge, deren '__language_name__'
		// nachweislich falsch ist. lib/l10n/en_US.json fuehrt "English
		// (British English)" - denselben Namen wie en_GB; in der Liste standen
		// dadurch zwei verschiedene Sprachen unter identischer Beschriftung,
		// und die fuer en_US war zudem schlicht falsch. lib/l10n/sr@latin.json
		// fuehrt den kyrillischen Namen "Српски" fuer die lateinische
		// Schreibung. Die Kataloge liegen ausserhalb dieses Bereichs, deshalb
		// steht die Richtigstellung hier - sie greift auch dann, wenn ein
		// spaeterer Katalogabgleich die Werte erneut mitbringt.
		$richtig = [
			'en_US' => 'English (American English)',
			'sr@latin' => 'Srpski (latinica)',
		];
		if (isset($richtig[$code])) {
			return $richtig[$code];
		}

		// Erste Wahl: der Name, den die Sprache sich selbst gibt. Manche
		// Kataloge fuehren ihn als '__language_name__'.
		//
		// Der Vergleich der Sprachkennung ist dabei nicht ueberfluessig: gibt
		// es fuer den angefragten Code keinen Katalog, liefert die Fabrik den
		// naechstbesten - fuer 'es_419' etwa den spanischen. Ohne diese Pruefung
		// stuende dort dessen Name, also der einer anderen Sprache. Denselben
		// Schutz fuehrt LocaleHelper.
		$eigen = $this->languageFactory->get('lib', $code);
		$name = $eigen->t('__language_name__');
		if ($eigen->getLanguageCode() === $code
			&& $name !== '__language_name__' && $name !== ''
			&& substr($name, 0, 1) !== '_') {
			return $name;
		}

		// Zweite Wahl: die Endonyme aus intl. Ohne sie zeigte die Liste fuer
		// siebenundfuenfzig der einhundertsechzehn Sprachen nur den Code -
		// "ar" statt "العربية", "am_ET" statt "አማርኛ". Wer seine Sprache sucht,
		// erkennt einen Code nicht.
		// Der fuehrende Backslash ist hier keine Kosmetik: diese Klasse heisst
		// selbst Locale und liegt im Namensraum OC\Settings\Panels\Personal.
		// Ohne ihn traefe "Locale::" sie selbst statt der Klasse aus intl.
		if (\extension_loaded('intl') && \class_exists('\Locale')) {
			$ausIntl = \Locale::getDisplayLanguage($code, $code);
			if ($ausIntl !== '' && \strtolower($ausIntl) !== \strtolower($code)) {
				$region = \Locale::getDisplayRegion($code, $code);
				return $region !== '' ? $ausIntl . ' (' . $region . ')' : $ausIntl;
			}
		}

		// Dritte Wahl: der Code. Besser als eine leere Zeile, aber nur ein
		// Notnagel.
		return $code;
	}
}
