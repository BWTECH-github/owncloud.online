/**
 * Copyright (c) 2011, Robin Appelman <icewind1991@gmail.com>
 *               2013, Morris Jobke <morris.jobke@gmail.com>
 * This file is licensed under the Affero General Public License version 3 or later.
 * See the COPYING-README file.
 */

/**
 * The callback will be fired as soon as enter is pressed by the
 * user or 1 second after the last data entry
 *
 * @param callback
 * @param allowEmptyValue if this is set to true the callback is also called when the value is empty
 */
jQuery.fn.keyUpDelayedOrEnter = function (callback, allowEmptyValue) {
	var cb = callback;
	var that = this;
	// Der offene Zeitgeber des letzten Tastendrucks. Er muss ausserhalb beider
	// Handler liegen, damit Enter ihn abraeumen kann.
	var wartet = null;

	function abraeumen() {
		if (wartet !== null) {
			window.clearTimeout(wartet);
			wartet = null;
		}
	}

	// Der Waechter im input-Handler hiess frueher `if (event.keyCode === 13)
	// return;` - "Enter wird schon von keypress erledigt". Er lief ins Leere:
	// input-Ereignisse tragen ueberhaupt kein keyCode (undefined === 13 ist
	// nie wahr). Wer tippte und dann Enter drueckte, loeste deshalb ZWEI
	// Aufrufe aus: sofort den aus keypress und eine Sekunde spaeter den noch
	// offenen aus dem Zeitgeber. Beim vollstaendigen Namen ging der zweite mit
	// dem bereits gespeicherten Wert hinaus, der Server meldete "unveraendert"
	// als Fehler - und stehen blieb die rote Meldung fuer einen Namen, der
	// gespeichert war.
	//
	// Statt eines nicht abbrechbaren _.debounce steht hier ein eigener
	// Zeitgeber: nur so laesst sich der offene Aufruf beim Absenden per Enter
	// wirklich zuruecknehmen.
	this.on('input', function () {
		abraeumen();
		wartet = window.setTimeout(function () {
			wartet = null;
			if (allowEmptyValue || that.val() !== '') {
				cb();
			}
		}, 1000);
	});

	this.keypress(function (event) {
		if (event.keyCode === 13 && (allowEmptyValue || that.val() !== '')) {
			event.preventDefault();
			abraeumen();
			cb();
		}
	});
};

/**
 * The callback will be fired as soon as enter is pressed by the user
 *
 * @param callback
 * @param allowEmptyValue if this is set to true the callback is also called when the value is empty
 */

jQuery.fn.enter = function (callback, allowEmptyValue) {
	var cb = callback;
	var that = this;

	this.keypress(function (event) {
		if (event.keyCode === 13 && (allowEmptyValue || that.val !== '')) {
			event.preventDefault();
			cb();
		}
	});

	this.bind('paste', null, function (e) {
		if(!e.keyCode){
			if (allowEmptyValue || that.val() !== '') {
				cb();
			}
		}
	});
};

$(document).ready(function () {
	// 'redirect' to anchor sections
	// anchors are lost on redirects (e.g. while solving the 2fa challenge) otherwise
	// example: /settings/personal?section=devices will result in /settings/personal?#devices
	if (!window.location.hash) {
		var query = OC.parseQueryString(location.search);
		if (query && query.section) {
			OC.Util.History.replaceState({});
			window.location.hash = query.section;
		}
	} else {
		if(window.location.hash === '#apppasswords' && window.location.pathname === '/settings/personal') {
			// Handle old apppasswords links from desktop apps
			OC.redirect(OC.generateUrl('/settings/personal?sectionid=security#apppasswords'));
		}
	}

});
