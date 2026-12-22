/**
 * Copyright (c) 2011, Robin Appelman <icewind1991@gmail.com>
 * This file is licensed under the Affero General Public License version 3 or later.
 * See the COPYING-README file.
 */

/**
 * @namespace
 */
OC.AppConfig={
	url:OC.generateUrl('/settings/appconfig'),
	getValue:function(app,key,defaultValue,callback){
		if (defaultValue === undefined || defaultValue === null) {
			$.ajax({
				url: `${OC.AppConfig.url}/${app}/${key}`,
				success: callback
			});
		} else {
			$.ajax({
				url: `${OC.AppConfig.url}/${app}/${key}?default=${defaultValue}`,
				success: callback
			});
		}
	},
	/**
	 * Sammelt die Rueckmeldungen mehrerer Speichervorgaenge zu EINER Meldung.
	 *
	 * Manche Panels schreiben beim Speichern gleich mehrere Schluessel
	 * hintereinander (der externe Speicher zum Beispiel). Ohne dieses
	 * Zusammenfassen stapelten sich dort ebenso viele Meldungen.
	 */
	_saveNotice: null,
	_saveNoticeFehler: false,
	_notifySaved:function(fehler){
		if (typeof OC === 'undefined' || !OC.Notification
			|| typeof OC.Notification.showTemporary !== 'function') {
			return;
		}
		if (OC.AppConfig._saveNotice !== null) {
			window.clearTimeout(OC.AppConfig._saveNotice);
		}
		OC.AppConfig._saveNoticeFehler = OC.AppConfig._saveNoticeFehler || fehler;
		OC.AppConfig._saveNotice = window.setTimeout(function () {
			var warFehler = OC.AppConfig._saveNoticeFehler;
			OC.AppConfig._saveNotice = null;
			OC.AppConfig._saveNoticeFehler = false;
			if (warFehler) {
				OC.Notification.showTemporary(
					t('core', 'An error occurred. Please try again'), { type: 'error' });
			} else {
				OC.Notification.showTemporary(t('settings', 'Saved'), { type: 'success' });
			}
		}, 400);
	},
	setValue:function(app,key,value){
		// Der Aufruf sagt jetzt selbst, ob er durchkam.
		//
		// Bisher schickte setValue den Wert los und schwieg: kein done, kein
		// fail. Jede Einstellung, die ueber diesen Weg gespeichert wird -
		// Benachrichtigungen, Cron-Modus, Sperr-Zeitgrenzen, "2FA erzwingen",
		// externer Speicher - wurde damit ohne jede Bestaetigung gespeichert.
		// Wer den Schalter umlegte, konnte nur neu laden, um zu sehen, ob es
		// gewirkt hat; ein gescheitertes Speichern (Sitzung abgelaufen, Recht
		// entzogen) sah genauso aus wie ein erfolgreiches.
		//
		// Die Meldung sitzt hier und nicht an den ueber ein Dutzend
		// Aufrufstellen: dort haette sie ein Dutzend Mal einzeln nachgeruestet
		// und beim naechsten Panel wieder vergessen werden koennen.
		//
		// dataType 'json': Ohne ihn schickt jQuery „Accept: */*“, und darauf
		// antwortet der Kern einem nicht mehr angemeldeten Aufrufer mit der
		// Weiterleitung zur Anmeldeseite statt mit 401. Der Browser folgt, die
		// Anfrage endet mit 200 und der Anmeldeseite als Inhalt: Eine
		// abgelaufene Sitzung galt als „Gespeichert“, gespeichert war nichts.
		// Mit JSON als erwarteter Antwort kommt 401 zurück, fail() greift, und
		// OC._processAjaxError führt zur Anmeldung.
		return $.ajax({
			url: OC.AppConfig.url,
			type: 'PUT',
			dataType: 'json',
			data: {
				app: app,
				key: key,
				value: value
			}
		}).done(function () {
			OC.AppConfig._notifySaved(false);
		}).fail(function () {
			OC.AppConfig._notifySaved(true);
		});
	},
	getApps:function(callback){
		$.ajax({
			url: OC.AppConfig.url,
			success: callback
		});
	},
	getKeys:function(app,callback){
		$.ajax({
			url: `${OC.AppConfig.url}/${app}`,
			success: callback
		});
	},
	hasKey:function(app,key,callback){
		$.ajax({
			url: `${OC.AppConfig.url}/${app}/${key}`,
			success: function(data) {
				callback(data !== null);
			}
		});
	},
	deleteKey:function(app,key){
		$.ajax({
			url: `${OC.AppConfig.url}/${app}/${key}`,
			type: 'DELETE'
		});
	},
	deleteApp:function(app){
		$.ajax({
			url: `${OC.AppConfig.url}/${app}`,
			type: 'DELETE'
		});
	}
};
//TODO OC.Preferences
