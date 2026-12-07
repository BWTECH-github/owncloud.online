/*
 * Copyright (c) 2026 BW-Tech GmbH
 *
 * This file is licensed under the Affero General Public License version 3
 * or later.
 *
 * See the COPYING-README file.
 */

/**
 * Übersetzte Standardtexte für Select2 3.5.4.
 *
 * select2.js bringt nur die englischen Texte mit ($.fn.select2.locales.en,
 * select2.js:3690) - „No matches found“, „Searching…“, „Loading failed“
 * standen deshalb in jeder deutschen Auswahl: Schlagwort-Filter und
 * -Eingabe, Mailfeld im Linkdialog, „Verfügbar für“ beim externen Speicher
 * (Prüfung 07.10.2026).
 *
 * Die Formatierer übersetzen erst beim Aufruf: diese Datei läuft direkt
 * nach select2 (lib/private/legacy/template.php), die Kernkataloge können
 * zu dem Zeitpunkt noch fehlen. Eine Aufrufstelle, die eigene Formatierer
 * mitgibt, behält sie - $.fn.select2.defaults ist nur die Vorgabe. Die
 * Rückgabe ist Text; core/js/select2-guard.js maskiert sie ohnehin.
 */
(function ($) {
	'use strict';

	if (!$ || !$.fn || !$.fn.select2 || !$.fn.select2.defaults) {
		return;
	}

	$.extend($.fn.select2.defaults, {
		formatMatches: function (matches) {
			return n('core',
				'One result is available, press enter to select it.',
				'%n results are available, use up and down arrow keys to navigate.',
				matches);
		},
		formatNoMatches: function () {
			return t('core', 'No matches found');
		},
		formatAjaxError: function () {
			return t('core', 'Loading failed');
		},
		formatInputTooShort: function (input, min) {
			return n('core', 'Please enter %n or more character', 'Please enter %n or more characters',
				min - input.length);
		},
		formatInputTooLong: function (input, max) {
			return n('core', 'Please delete %n character', 'Please delete %n characters',
				input.length - max);
		},
		formatSelectionTooBig: function (limit) {
			return n('core', 'You can only select %n item', 'You can only select %n items', limit);
		},
		formatLoadMore: function () {
			return t('core', 'Loading more results…');
		},
		formatSearching: function () {
			return t('core', 'Searching…');
		}
	});
})(window.jQuery);
