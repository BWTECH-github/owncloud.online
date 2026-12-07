/**
 * Ein Auswahlfeld mit einem Zweig "Andere ...", hinter dem ein Freitextfeld
 * steckt.
 *
 * Umgebaut am 01.09.2026. Vorher hing das Freitextfeld mit
 * $('body').append(input) am ENDE des Dokuments und wurde mit
 * position:absolute auf select.offset() geschoben. Das hatte drei Folgen:
 *
 *   - Mit der Tastatur war es nicht erreichbar: in der Tabreihenfolge stand
 *     es am Seitenende, nicht an der Stelle des Auswahlfeldes. Wer nach
 *     "Andere ..." weitertabbte, landete in der naechsten Tabellenzeile.
 *   - Es hatte keine Beschriftung, nur ein title - und den nahm ihm die
 *     Bootstrap-Kurzinfo beim Aufbau weg (sie verschiebt title nach
 *     data-original-title). Damit blieb es ohne Vorlese-Namen
 *     (WCAG 3.3.2 / 4.1.2).
 *   - select.offset() sind Dokumentkoordinaten. In der Schale rollt aber der
 *     innere Behaelter (#app-content); nach dem Rollen sass das Feld nicht
 *     mehr ueber seinem Auswahlfeld.
 *
 * Jetzt steht das Feld dort, wo das Auswahlfeld steht: es nimmt dessen Platz
 * ein, solange getippt wird. Keine Koordinaten, keine Ueberlagerung, und die
 * Tabreihenfolge stimmt von selbst.
 *
 * Dazu kommt eine Pruefung. Sie ist optional und kommt vom Aufrufer:
 *
 *     $select.data('singleselect-validate', function (wert) {
 *         return wert-ist-gut ? null : 'Meldung';
 *     });
 *
 * Ohne diese Angabe verhaelt sich das Feld wie bisher und nimmt jeden Wert.
 * Mit ihr wird ein abgelehnter Wert NICHT uebernommen; die Meldung steht am
 * Feld (role="alert"), nicht als fluechtige Einblendung.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
(function ($) {
	var laufendeNummer = 0;

	$.fn.singleSelect = function () {
		return this.each(function (i, select) {
			select = $(select);

			// Was ein Klon mitbringt, kommt zuerst weg.
			//
			// Die Benutzerverwaltung baut jede Zeile aus einer versteckten
			// Vorlagenzeile (settings/js/users/users.js: tr:first-child
			// .clone()). Ist deren Auswahlfeld schon einmal durch diese
			// Funktion gelaufen, traegt der Klon das fertige Freitextfeld
			// samt Kennung MIT - und zwar in jeder Zeile dieselbe. Gemessen
			// auf /settings/users: viermal "oco-einzelwahl-1" und viermal
			// "oco-einzelwahl-1-fehler" (WCAG 4.1.1). Die laufende Nummer
			// allein hilft dagegen nicht: vergeben wird sie beim Aufbau, der
			// Klon entsteht danach.
			select.nextAll('input.oco-einzelwahl-feld').remove();
			select.nextAll('.oco-einzelwahl-fehler').remove();

			laufendeNummer++;
			var kennung = 'oco-einzelwahl-' + laufendeNummer;
			var hinweis = select.attr('data-inputtitle');
			var input = $('<input type="text" class="oco-einzelwahl-feld"/>');
			var meldung = $('<span class="oco-einzelwahl-fehler" role="alert"></span>');

			input.attr('id', kennung);
			if (hinweis) {
				// Beides: der Platzhalter zeigt das Muster, aria-label traegt
				// den Namen auch dann, wenn getippt wird und der Platzhalter
				// verschwindet.
				input.attr('placeholder', hinweis).attr('aria-label', hinweis);
			}
			input.attr('aria-describedby', kennung + '-fehler');
			meldung.attr('id', kennung + '-fehler');
			input.css({
				'box-sizing': 'border-box',
				'-moz-box-sizing': 'border-box',
				'margin': 0
			});
			input.hide();
			meldung.hide();
			// An seinen Platz, nicht ans Dokumentende.
			select.after(meldung);
			select.after(input);

			function fehlerZeigen(text) {
				if (text) {
					meldung.text(text).show();
					input.attr('aria-invalid', 'true');
				} else {
					meldung.text('').hide();
					input.removeAttr('aria-invalid');
				}
			}

			function bearbeitenBeenden() {
				input.val(null);
				input.hide();
				fehlerZeigen(null);
				select.show();
			}

			function zuruecksetzen() {
				var previous = select.data('previous');
				select.children().attr('selected', null);
				select.children().each(function (j, option) {
					if ($(option).val() == previous) {
						$(option).attr('selected', 'selected');
					}
				});
				select.val(previous);
				select.removeClass('active');
				bearbeitenBeenden();
			}

			function uebernehmen(wert) {
				select.children().attr('selected', null);
				var existingOption = select.children().filter(function (j, option) {
					return ($(option).val() == wert);
				});
				if (existingOption.length) {
					existingOption.attr('selected', 'selected');
				} else {
					var option = $('<option/>');
					option.attr('selected', 'selected').attr('value', wert).text(wert);
					select.children().last().before(option);
				}
				select.val(wert);
				select.css('background-color', null);
				bearbeitenBeenden();
				select.change();
			}

			select.on('change', function (event) {
				var value = $(this).val(),
					newAttr = $('option:selected', $(this)).attr('data-new');
				if (!(typeof newAttr !== 'undefined' && newAttr !== false)) {
					input.hide();
					meldung.hide();
					select.data('previous', value);
				} else {
					event.stopImmediatePropagation();
					// Das Feld nimmt den Platz des Auswahlfeldes ein, damit
					// die Zeile nicht springt.
					input.css({
						'width': select.outerWidth() + 'px',
						'height': select.outerHeight() + 'px'
					});
					select.hide();
					input.show();
					fehlerZeigen(null);
					input.focus();
				}
			});

			select.data('previous', select.val());

			/**
			 * @param {boolean} offenLassen bei abgelehntem Wert das Feld offen
			 *        halten (Eingabetaste) statt abzubrechen (Fokus ist weg)
			 */
			function abschliessen(offenLassen) {
				// Wiedereintritt abwehren: das Verlassen des Feldes loest
				// erst das native change aus und danach ueber den
				// blur-Zuhoerer ein zweites. Ohne diese Sperre wuerde der
				// zweite Durchgang den eben uebernommenen Wert als "leer"
				// lesen und zuruecksetzen.
				if (!input.is(':visible')) {
					return;
				}
				var roh = String(input.val() === null ? '' : input.val());
				// Getrimmt wird HIER, bevor der Wert ueberhaupt Option-Wert
				// wird: der Server trimmt nicht, "1 GB " mit Leerzeichen am
				// Ende ergab dort 0 Byte.
				var wert = $.trim(roh);
				if (wert === '') {
					zuruecksetzen();
					return;
				}
				var pruefer = select.data('singleselect-validate');
				if (typeof pruefer === 'function') {
					var fehler = pruefer(wert);
					if (fehler) {
						if (offenLassen) {
							fehlerZeigen(fehler);
							input.focus();
						} else {
							// Der Fokus ist schon weg - nichts wird
							// gespeichert, die Meldung bleibt aber stehen,
							// damit die Ablehnung sichtbar ist.
							zuruecksetzen();
							fehlerZeigen(fehler);
						}
						return;
					}
				}
				uebernehmen(wert);
			}

			input.on('keydown', function (ev) {
				if (ev.key === 'Enter') {
					ev.preventDefault();
					ev.stopPropagation();
					abschliessen(true);
					return;
				}
				if (ev.key === 'Escape') {
					ev.preventDefault();
					ev.stopPropagation();
					zuruecksetzen();
					select.focus();
				}
			});

			input.on('change', function () {
				// Bei der Eingabetaste hat das Feld noch den Fokus, beim
				// Verlassen nicht mehr - daran haengt, ob eine abgelehnte
				// Eingabe stehen bleibt oder abgebrochen wird.
				abschliessen(document.activeElement === input.get(0));
			});

			input.on('blur', function () {
				$(this).change();
			});

			input.click(function (ev) {
				// prevent clicks to close any container
				ev.stopPropagation();
			});
		});
	};
})(jQuery);
