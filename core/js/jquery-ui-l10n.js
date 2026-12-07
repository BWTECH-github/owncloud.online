/*
 * Copyright (c) 2026 BW-Tech GmbH
 *
 * This file is licensed under the Affero General Public License version 3
 * or later.
 *
 * See the COPYING-README file.
 */

/**
 * Übersetzte und lesbare Ansagen der Autovervollständigung von jQuery UI 1.10.
 *
 * 1. Trefferzahl: jQuery UI sagt sie in einer Live-Region an („8 results are
 *    available, use up and down arrow keys to navigate.“, „No search
 *    results.“) – nur auf Englisch. Das Teilen-Feld (core/js/sharedialogview.js)
 *    setzte die Texte selbst, alle anderen Felder nicht: Mitglieder einer
 *    Gruppe, „Verfügbar für“ beim externen Speicher, Gruppenwahl in der
 *    Benutzerverwaltung (Gesamtprüfung 08.10.2026). Hier wird die Vorgabe für
 *    jede Autovervollständigung gesetzt; eigene messages einer Aufrufstelle
 *    gehen weiter vor. Die Texte stehen schon im Kernkatalog (Schlüssel aus
 *    sharedialogview.js). Übersetzt wird erst, wenn ein Feld entsteht bzw.
 *    Treffer ansagt: jQuery UI kopiert die Vorgaben beim Anlegen eines Feldes
 *    ($.widget.extend), dabei liest es noResults über den Getter.
 *
 * 2. Angesteuerter Vorschlag: Bricht eine Aufrufstelle das focus-Ereignis ab
 *    (das Teilen-Feld tut es, damit das Feld nicht den Wert des Vorschlags
 *    bekommt), schreibt jQuery UI item.value in die Live-Region. Beim Teilen
 *    ist das ein Objekt ({shareType, shareWith}) – angesagt wurde
 *    „[object Object]“. Ein Objekt wird hier durch die Beschriftung des
 *    angesteuerten Vorschlags ersetzt.
 */
(function ($) {
	'use strict';

	if (!$ || !$.widget || !$.ui || !$.ui.autocomplete || !$.ui.autocomplete.prototype.options) {
		return;
	}

	$.widget('ui.autocomplete', $.ui.autocomplete, {
		_create: function () {
			this._super();
			var widget = this;
			var region = this.liveRegion;
			if (!region || typeof region.text !== 'function') {
				return;
			}
			var text = region.text;
			region.text = function (wert) {
				if (wert !== null && typeof wert === 'object' && !wert.jquery) {
					var aktiv = widget.menu && widget.menu.active;
					var eintrag = aktiv && aktiv.data('ui-autocomplete-item');
					wert = eintrag && eintrag.label ? String(eintrag.label) : '';
				}
				return arguments.length ? text.call(this, wert) : text.call(this);
			};
		}
	});

	var meldungen = {
		results: function (anzahl) {
			return n('core',
				'%n result is available, use up and down arrow keys to navigate.',
				'%n results are available, use up and down arrow keys to navigate.',
				anzahl);
		}
	};
	Object.defineProperty(meldungen, 'noResults', {
		enumerable: true,
		get: function () {
			return t('core', 'No search results.');
		}
	});
	$.ui.autocomplete.prototype.options.messages = meldungen;
})(window.jQuery);
