/**
 * Copyright (c) 2014, Vincent Petry <pvince81@owncloud.com>
 * This file is licensed under the Affero General Public License version 3 or later.
 * See the COPYING-README file.
 */
OC.Settings = OC.Settings || {};
OC.Settings = _.extend(OC.Settings, {

	_cachedGroups: null,

	/**
	 * Liest die Meldung aus einer Serverantwort - egal in welcher Form.
	 *
	 * Der Kern kennt zwei Formen: die Huelle
	 * {"status":"error","data":{"message":"..."}} und, bei HTTP 422 aus der
	 * Eingabepruefung, den flachen Koerper {"message":"..."}. OC.msg
	 * (core/js/js.js) liest ausschliesslich response.data.message - fehlt das
	 * data-Feld oder die Antwort ganz (Zeitablauf, 500 mit HTML-Koerper), wirft
	 * der Zugriff einen TypeError und reisst den ganzen Zweig mit. Sichtbar
	 * blieb dann fuer immer "Speichern..." und nie ein Grund.
	 *
	 * @param {Object} antwort Antwortobjekt oder jqXHR
	 * @param {string} ersatz  Text, wenn die Antwort keinen mitbringt
	 * @returns {string}
	 */
	fehlerText: function (antwort, ersatz) {
		var koerper = (antwort && antwort.responseJSON) ? antwort.responseJSON : antwort;
		if (koerper && koerper.data && koerper.data.message) {
			return koerper.data.message;
		}
		if (koerper && koerper.message) {
			return koerper.message;
		}
		return ersatz || t('settings', 'An error occurred. Please try again later.');
	},

	/**
	 * Schreibt Erfolg oder Fehler in die Live-Region eines Formulars.
	 *
	 * Ersetzt OC.msg.finishedSaving/finishedAction ueberall dort, wo die
	 * Antwort nicht garantiert die erwartete Form hat - also praktisch
	 * ueberall.
	 *
	 * @param {string} ziel    Waehler der Meldungszeile
	 * @param {Object} antwort Antwortobjekt oder jqXHR
	 * @param {string} ersatz  Text, wenn die Antwort keinen mitbringt
	 */
	meldeErgebnis: function (ziel, antwort, ersatz) {
		var koerper = (antwort && antwort.responseJSON) ? antwort.responseJSON : antwort;
		var text = OC.Settings.fehlerText(antwort, ersatz);
		if (koerper && koerper.status === 'success') {
			OC.msg.finishedSuccess(ziel, text);
		} else {
			OC.msg.finishedError(ziel, text);
		}
	},

	/**
	 * Speichert den Wert eines Feldes über OC.AppConfig und sagt dem Aufrufer,
	 * was der Server daraus gemacht hat.
	 *
	 * Wer nur OC.AppConfig.setValue() aufruft und danach „Gespeichert“ anzeigt
	 * oder den Haken stehen lässt, zeigt den Wunsch statt des Standes: Lehnt
	 * der Server ab (Sitzung abgelaufen, Recht entzogen), stimmt die Seite bis
	 * zum Neuladen nicht mehr. Die Meldung selbst kommt weiter vom Kern
	 * (OC.AppConfig); hier geht es darum, was das Feld danach zeigt.
	 *
	 * Eingaben zum selben Feld gehen nacheinander hinaus, damit der Server sie
	 * in der Reihenfolge der Eingaben verarbeitet. Wartet eine Eingabe noch und
	 * kommt schon die nächste, wird nur die jüngste gesendet. Zurückgesetzt
	 * wird ebenfalls nur für die jüngste Eingabe: Scheitert eine ältere,
	 * während schon eine neuere unterwegs ist, bleibt deren Wert im Feld.
	 *
	 * @param {jQuery} $field Feld, zu dem die Eingabe gehört
	 * @param {string} app    App des Schlüssels
	 * @param {string} key    Schlüssel
	 * @param {string} value  Wert, wie er gespeichert wird
	 * @param {Object} [callbacks]
	 * @param {Function} [callbacks.saved] der Server hat den Wert gespeichert;
	 *        bekommt true, wenn es die jüngste Eingabe des Feldes war
	 * @param {Function} [callbacks.failed] die jüngste Eingabe ist gescheitert,
	 *        das Feld gehört zurück auf den gespeicherten Stand
	 */
	saveField: function ($field, app, key, value, callbacks) {
		callbacks = callbacks || {};
		var number = ($field.data('saveFieldNumber') || 0) + 1;
		$field.data('saveFieldNumber', number);
		var send = function () {
			if ($field.data('saveFieldNumber') !== number) {
				// überholt, bevor sie an der Reihe war: die jüngere Eingabe folgt
				return $.Deferred().resolve();
			}
			return OC.AppConfig.setValue(app, key, value).done(function () {
				if (callbacks.saved) {
					callbacks.saved($field.data('saveFieldNumber') === number);
				}
			}).fail(function () {
				if (callbacks.failed && $field.data('saveFieldNumber') === number) {
					callbacks.failed();
				}
			});
		};
		var queue = $field.data('saveFieldQueue') || $.Deferred().resolve();
		$field.data('saveFieldQueue', queue.then(send, send));
	},

	/**
	 * Setup selection box for group selection.
	 *
	 * Values need to be separated by a pipe "|" character.
	 * (mostly because a comma is more likely to be used
	 * for groups)
	 *
	 * @param $elements jQuery element (hidden input) to setup select2 on
	 * @param {Array} [extraOptions] extra options hash to pass to select2
	 * @param {Array} [options] extra options
	 * @param {Array} [options.excludeAdmins=false] flag whether to exclude admin groups
	 */
	setupGroupsSelect: function($elements, extraOptions, options) {
		var self = this;
		options = options || {};
		if ($elements.length > 0) {
			// note: settings are saved through a "change" event registered
			// on all input fields
			$elements.select2(_.extend({
				placeholder: t('settings', 'Groups'),
				allowClear: true,
				multiple: true,
				separator: '|',
				// _.throttle statt _.debounce(…, 100, true): Das führte nur den
				// ersten Aufruf einer Folge aus. Wer schneller als alle 100 ms
				// tippte, fragte nur nach dem ersten Buchstaben; select2 verwarf
				// diese überholte Antwort, und die Liste blieb bei „Suche läuft …“
				// stehen. throttle fragt sofort und danach noch einmal mit der
				// letzten Eingabe.
				query: _.throttle(function(query) {
					var queryData = {};
					if (self._cachedGroups && query.term === '') {
						query.callback({results: self._cachedGroups});
						return;
					}
					if (query.term !== '') {
						queryData = {
							pattern: query.term,
							filterGroups: 1
						};
					}
					$.ajax({
						url: OC.generateUrl('/settings/users/groups'),
						data: queryData,
						dataType: 'json',
						success: function(data) {
							var results = [];

							// add groups
							if (!options.excludeAdmins) {
								$.each(data.data.adminGroups, function(i, group) {
									results.push({id:group.id, displayname:group.name});
								});
							}
							$.each(data.data.groups, function(i, group) {
								results.push({id:group.id, displayname:group.name});
							});

							if (query.term === '') {
								// cache full list
								self._cachedGroups = results;
							}
							query.callback({results: results});
						}
					});
				}, 100),
				id: function(element) {
					return element.id;
				},
				initSelection: function(element, callback) {
					var selection =
						_.map(($(element).val() || []).split('|').sort(),
							function(groupName) {
						return {
							id: groupName,
							displayname: groupName
						};
					});
					callback(selection);
				},
				// Beide Formatierer geben den Gruppennamen als reinen Text
				// zurück. Das escapeHTML() stand hier, weil escapeMarkup
				// darunter abgeschaltet war; der Wächter
				// (core/js/select2-guard.js) entschärft jede unmarkierte
				// Zeichenkette selbst, ein zweites Mal entschärfen ergäbe
				// "&amp;lt;" in der Liste.
				formatResult: function (element) {
					return element.displayname;
				},
				formatSelection: function (element) {
					return element.displayname;
				}
				// escapeMarkup stand hier als "prevent double markup escape".
				// Wirkungslos für die eigenen Formatierer, unsicher für die
				// Pfade, die select2 selbst formatiert - der Wächter setzt den
				// strengen Standard ohnehin wieder her.
			}, extraOptions || {}));
		}
	}
});
