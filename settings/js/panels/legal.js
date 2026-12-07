$(document).ready(function() {
	/**
	 * Meldet das Ergebnis an der Live-Region des Feldes.
	 *
	 * Der Weg laeuft ueber OC.Settings.meldeErgebnis (settings/js/settings.js):
	 * OC.msg.finishedSaving liest fest response.data.message, und eine Antwort
	 * ohne data-Feld riss den Zweig mit einem TypeError ab - sichtbar blieb
	 * dann fuer immer "Speichern...".
	 *
	 * Das Ziel ist die Meldungszeile, NICHT das Eingabefeld. Hier stand
	 * frueher '#legal_imprint': OC.msg schreibt seinen Text mit .text() hinein,
	 * an einem <input> ist das wirkungslos - beim Speichern sah der
	 * Administrator ueberhaupt nichts.
	 */
	function speichern(feld, pfad, nutzlast) {
		var ziel = feld + '_msg';
		OC.msg.startSaving(ziel);
		$.post(OC.generateUrl(pfad), nutzlast)
			.done(function (data) {
				OC.Settings.meldeErgebnis(ziel, data, t('settings', 'Saved'));
			})
			.fail(function (jqXHR) {
				OC.Settings.meldeErgebnis(ziel, jqXHR,
					t('settings', 'An error occurred. Please try again later.'));
			});
	}

	$('#legal_imprint').change(function () {
		speichern('#legal_imprint', '/settings/admin/legal/imprint',
			{ imprintUrl: $('#legal_imprint').val() });
	});
	$('#legal_privacy_policy').change(function () {
		speichern('#legal_privacy_policy', '/settings/admin/legal/privacypolicy',
			{ privacyPolicy: $('#legal_privacy_policy').val() });
	});
});
