/**
 * Sprache und Region.
 *
 * Der Abschnitt hat einen eigenen Wähler; der Handler des Profilformulars
 * (settings/js/panels/profile.js) hängt an dessen Seite und wird hier nicht
 * geladen. Ohne diese Datei stünde im Abschnitt eine Auswahl, die nichts tut -
 * genau das war der Zustand, den ein Review gefunden hat.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
$(document).ready(function () {
	'use strict';

	var feld = document.getElementById('oco-language');
	var zone = document.getElementById('oco-timezone');
	if (!feld && !zone) {
		return;
	}
	var meldung = document.querySelector('.oco-locale-status');

	// Die Zeitzone. Sie aendert nur, wie Zeitstempel dargestellt werden -
	// neu laden muss die Seite dafuer trotzdem, denn die bereits gerenderten
	// Stempel stehen als fertiger Text im Markup.
	if (zone) {
		$(zone).on('change', function () {
			var gewaehlt = zone.value;
			if (!gewaehlt) {
				return;
			}
			if (meldung) {
				meldung.textContent = t('settings', 'Saving...');
			}
			$.post(
				OC.filePath('settings', 'ajax', 'settimezone.php'),
				{ timezone: gewaehlt },
				function (antwort) {
					if (antwort && antwort.status === 'success') {
						location.reload();
						return;
					}
					if (meldung) {
						meldung.textContent = (antwort && antwort.data && antwort.data.message)
							? antwort.data.message
							: t('settings', 'Unable to change your time zone');
					}
				}
			).fail(function () {
				if (meldung) {
					meldung.textContent = t('settings', 'Unable to change your time zone');
				}
			});
		});
	}

	if (!feld) {
		return;
	}

	$(feld).on('change', function () {
		var gewaehlt = feld.value;
		if (!gewaehlt) {
			return;
		}
		if (meldung) {
			meldung.textContent = t('settings', 'Saving...');
		}

		// Derselbe Weg wie im Profilformular: OC.filePath, damit die Anfrage
		// ueber index.php laeuft. Eine relative Adresse landet auf Seiten mit
		// sauberen Adressen direkt bei Apache - ohne Bootstrap, mit 500.
		$.post(
			OC.filePath('settings', 'ajax', 'setlanguage.php'),
			{ lang: gewaehlt },
			function (antwort) {
				if (antwort && antwort.status === 'success') {
					// Die Oberflaeche ist in der alten Sprache gerendert; erst
					// ein Neuladen zeigt die neue.
					location.reload();
					return;
				}
				if (meldung) {
					meldung.textContent = (antwort && antwort.data && antwort.data.message)
						? antwort.data.message
						: t('settings', 'Unable to change your language');
				}
			}
		).fail(function () {
			if (meldung) {
				meldung.textContent = t('settings', 'Unable to change your language');
			}
		});
	});
});
