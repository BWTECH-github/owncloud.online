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
				query: _.debounce(function(query) {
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
				}, 100, true),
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
