$(document).ready(function() {

	// Zählt die Meldungen der Karte. Ein „Gespeichert“ erscheint nur, wenn seit
	// dem Absenden nichts Neueres in der Zeile steht - sonst überschriebe die
	// Antwort auf eine ältere Eingabe die Begründung für eine abgelehnte oder
	// den Fehler eines anderen Feldes.
	var messageCount = 0;

	var lockBreakersGroupsList = $('#lock_breakers_groups_list');
	OC.Settings.setupGroupsSelect(lockBreakersGroupsList);
	// Gruppen, die der Server zuletzt bestätigt hat: dorthin fällt die Liste
	// zurück, wenn das Speichern scheitert.
	var savedLockBreakers = lockBreakersGroupsList.val() ? lockBreakersGroupsList.val().split('|') : [];
	lockBreakersGroupsList.change(function(ev) {
		var groups = ev.val || [];
		save(lockBreakersGroupsList, 'core', 'lock-breaker-groups', JSON.stringify(groups), function () {
			savedLockBreakers = groups;
		}, function () {
			// Eine leere Liste nimmt select2 nur als '' an.
			lockBreakersGroupsList.select2('val', savedLockBreakers.length ? savedLockBreakers : '');
		});
	});

	// Nur die eigenen Felder: '#persistentlocking input' erfasste auch das
	// Suchfeld der Gruppenliste (select2 legt es in die Karte). Wer dort tippte
	// und einen Treffer anklickte, bekam „Bitte geben Sie eine ganze Zahl ab 0
	// ein.“ zu lesen, obwohl die Gruppe gespeichert wurde.
	$('#lockTimeoutDefault, #lockTimeoutMax, #manualFileLockOnClientsEnabled').change(function () {
		var currentInput = $(this);
		var name = currentInput.attr('name');
		var isValid = true;
		var app = '';
		var value = '';

		if (name === 'enable_lock_file_action') {
			app = 'files';
			if (this.checked) {
				value = 'yes';
			} else {
				value = 'no';
			}
		} else {
			app = 'core';
			value = currentInput.val();

			// Frueher wurde hier nur gegen die Attribute min/max des Feldes
			// geprueft und ein ungueltiger Wert kommentarlos verworfen: eine
			// negative Zahl loeste gar keinen Aufruf aus und blieb trotzdem im
			// Feld stehen, und der Standardwert durfte beliebig ueber dem
			// Maximum liegen, weil die beiden Felder nichts voneinander
			// wussten. Beim Sperren gewinnt aber das Maximum (siehe
			// LockManager::lock), der gespeicherte Standard war also wirkungslos
			// und die Anzeige log. Jetzt wird jede Eingabe geprueft, ein
			// abgelehnter Wert bekommt eine sichtbare Begruendung und das Feld
			// faellt auf den zuletzt gueltigen Stand zurueck.
			var zahl = parseInt(value, 10);
			if (isNaN(zahl) || String(zahl) !== String(value).trim() || zahl < 0) {
				melde(t('settings', 'Please enter a whole number of 0 or greater.'), true);
				zurueck(currentInput);
				return;
			}
			var standard = parseInt($('#lockTimeoutDefault').val(), 10);
			var maximum = parseInt($('#lockTimeoutMax').val(), 10);
			if (!isNaN(standard) && !isNaN(maximum) && standard > maximum) {
				if (name === 'lock_timeout_default') {
					melde(t('settings', 'The default timeout must not be greater than the maximum of {max} seconds.', {max: maximum}), true);
				} else {
					melde(t('settings', 'The maximum must not be lower than the default timeout of {default} seconds.', {'default': standard}), true);
				}
				zurueck(currentInput);
				return;
			}
			value = String(zahl);
			currentInput.val(value);
		}

		if (isValid) {
			currentInput.data('letzterWert', value);
			save(currentInput, app, name, value, function () {
				currentInput.data('savedValue', value);
			}, function () {
				var saved = currentInput.data('savedValue');
				if (currentInput.is(':checkbox')) {
					currentInput.prop('checked', saved === 'yes');
				} else {
					currentInput.val(saved);
				}
				currentInput.data('letzterWert', saved);
			});
		}
	});

	/**
	 * Schickt den Wert los und schreibt erst nach der Antwort des Servers in die
	 * Karte.
	 *
	 * Vorher stand dort „Gespeichert“, sobald die Anfrage abgeschickt war. Lehnte
	 * der Server ab (Sitzung abgelaufen, Recht entzogen), widersprach die Karte
	 * der Fehlermeldung des Kerns, und Feld, Haken oder Gruppenliste behielten
	 * den nicht gespeicherten Stand, bis jemand die Seite neu lud.
	 *
	 * @param {jQuery} $field
	 * @param {string} app
	 * @param {string} name
	 * @param {string} value
	 * @param {Function} confirmed der Server hat diesen Wert gespeichert
	 * @param {Function} refused   das Feld gehört zurück auf den gespeicherten Stand
	 */
	function save($field, app, name, value, confirmed, refused) {
		var messagesBefore = messageCount;
		OC.Settings.saveField($field, app, name, value, {
			saved: function (latest) {
				confirmed();
				if (latest && messagesBefore === messageCount) {
					melde(t('settings', 'Saved'), false);
				}
			},
			failed: function () {
				refused();
				melde(t('core', 'An error occurred. Please try again'), true);
			}
		});
	}

	/** Schreibt in die Live-Region der Karte; ohne sie bliebe die Ablehnung stumm. */
	function melde(text, fehler) {
		messageCount++;
		var $ziel = $('#persistentlocking_msg');
		$ziel.removeClass('success error').addClass(fehler ? 'error' : 'success').text(text);
	}

	/** Setzt ein abgelehntes Feld auf den zuletzt gespeicherten Wert zurueck. */
	function zurueck($feld) {
		var letzter = $feld.data('letzterWert');
		if (letzter !== undefined) {
			$feld.val(letzter);
		}
	}

	// Ausgangsstand merken: „letzterWert“ ist die letzte gültige Eingabe (dorthin
	// fällt ein abgelehnter Wert zurück), „savedValue“ der Stand, den der Server
	// zuletzt bestätigt hat (dorthin fällt das Feld, wenn das Speichern scheitert).
	$('#persistentlocking input[type="number"]').each(function () {
		$(this).data('letzterWert', $(this).val()).data('savedValue', $(this).val());
	});
	$('#manualFileLockOnClientsEnabled').each(function () {
		$(this).data('savedValue', this.checked ? 'yes' : 'no');
	});

});
