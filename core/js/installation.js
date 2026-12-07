$(document).ready(function () {
	// Auge: schaltet den Feldtyp um - kein Klon, kein Kaestchen mehr.
	// jquery-showpassword baute frueher ein zweites Klartextfeld und ein
	// Kaestchen zum Umschalten; die Vorlage bringt jetzt einen benannten
	// Umschalter mit (.password-toggle).
	$('.password-toggle').on('click', function () {
		var knopf = this;
		var feld = document.getElementById(knopf.getAttribute('aria-controls'));
		if (!feld) {
			return;
		}
		var zeigen = feld.type === 'password';
		// DOM-Eigenschaft, nicht .attr: jQuery 2.1.4 laesst den Typwechsel
		// ueber attr nicht zu.
		feld.type = zeigen ? 'text' : 'password';
		knopf.setAttribute('aria-pressed', zeigen ? 'true' : 'false');
		knopf.setAttribute('aria-label', zeigen
			? knopf.getAttribute('data-label-hide')
			: knopf.getAttribute('data-label-show'));
	});

	// Beim Absenden wieder verbergen, damit kein Klartextfeld im Verlauf des
	// Browsers landet. setup.js liest die Werte ueber serializeArray - der
	// Feldtyp spielt dafuer keine Rolle.
	$('form').on('submit', function () {
		$('.password-toggle[aria-pressed="true"]').each(function () {
			var feld = document.getElementById(this.getAttribute('aria-controls'));
			if (feld) {
				feld.type = 'password';
			}
		});
	});
});
