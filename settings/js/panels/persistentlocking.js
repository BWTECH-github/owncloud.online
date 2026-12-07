$(document).ready(function() {

	var lockBreakersGroupsList = $('#lock_breakers_groups_list');
	OC.Settings.setupGroupsSelect(lockBreakersGroupsList);
	lockBreakersGroupsList.change(function(ev) {
		OC.AppConfig.setValue('core', 'lock-breaker-groups', JSON.stringify(ev.val || []));
	});

	$('#persistentlocking input').change(function () {
		var currentInput = $(this);
		var name = currentInput.attr('name');
		var isValid = true;
		var app = '';
		var value = '';

		// handled above
		if (name === 'lock_breakers_groups_list') {
			return;
		}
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
			OC.AppConfig.setValue(app, name, value);
			currentInput.data('letzterWert', value);
			melde(t('settings', 'Saved'), false);
		}
	});

	/** Schreibt in die Live-Region der Karte; ohne sie bliebe die Ablehnung stumm. */
	function melde(text, fehler) {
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

	// Ausgangsstand merken, damit "zurueck" auch beim ersten Fehlversuch etwas
	// hat, worauf es zuruecksetzen kann.
	$('#persistentlocking input[type="number"]').each(function () {
		$(this).data('letzterWert', $(this).val());
	});

});
