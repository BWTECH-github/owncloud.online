/**
 * Liest die Fehlermeldung aus einer abgelehnten Antwort.
 *
 * Die Pruefung von E-Mail-Adresse und Namen antwortet mit HTTP 422 und einem
 * FLACHEN Koerper {"message": "..."}; die uebrigen Fehlerwege liefern die
 * gewohnte Huelle {"status":"error","data":{"message":"..."}}. OC.msg
 * (core/js/js.js) liest ausschliesslich response.data.message - bei 422 warf
 * das einen TypeError, der den ganzen Fehlerzweig mitriss: neben dem Knopf
 * stand unbegrenzt "Speichern...", eine Begruendung erschien nie.
 *
 * Die Auswertung selbst steht in settings/js/settings.js, damit sie nur an
 * EINER Stelle gepflegt wird; hier bleibt der kurze Name fuer die Aufrufe.
 *
 * @param {Object} antwort jqXHR bzw. Ergebnisobjekt eines Fehlschlags
 * @param {string} ersatz  Text, wenn die Antwort keinen mitbringt
 * @returns {string}
 */
function fehlerText (antwort, ersatz) {
	return OC.Settings.fehlerText(antwort, ersatz);
}

/**
 * Grobpruefung einer E-Mail-Adresse im Browser.
 *
 * Sie ersetzt die Pruefung des Servers nicht - sie sorgt nur dafuer, dass ein
 * offensichtlicher Vertipper sofort auffaellt, statt erst nach einem
 * Rundlauf oder (beim blossen Verlassen des Feldes) ueberhaupt nicht.
 *
 * @param {string} wert
 * @returns {boolean}
 */
function istPlausibleAdresse (wert) {
	return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test($.trim(wert));
}

/**
 * Post the email address change to the server.
 */
function changeEmailAddress () {
	var emailInfo = $('#email');
	if (emailInfo.val() === emailInfo.defaultValue) {
		return;
	}
	// Eine offensichtlich kaputte Adresse geht gar nicht erst hinaus: der
	// Server lehnt sie mit 422 ab, und der Nutzer wartete bis dahin auf eine
	// Rueckmeldung, die frueher nie kam.
	// Die Meldung haengt am Feld, das Feld gilt bis zur naechsten Pruefung als
	// ungueltig (WCAG 3.3.1); vorher stand sie ohne Bezug daneben.
	if ($.trim(emailInfo.val()) !== '' && !istPlausibleAdresse(emailInfo.val())) {
		var meldung = $('#emailform .msg');
		if (!meldung.attr('id')) {
			meldung.attr('id', 'email-msg');
		}
		OC.msg.finishedError('#emailform .msg', t('settings', 'Invalid mail address'));
		emailInfo.attr({'aria-invalid': 'true', 'aria-describedby': meldung.attr('id')}).focus();
		return;
	}
	emailInfo.removeAttr('aria-invalid aria-describedby');
	emailInfo.defaultValue = emailInfo.val();
	OC.msg.startSaving('#emailform .msg');
	var post = $("#emailform").serializeArray();
	$.ajax({
		type: 'PUT',
		url: OC.generateUrl('/settings/users/{id}/mailAddress', {id: OC.currentUser}),
		data: {
			mailAddress: post[0].value
		}
	}).done(function(result){
		// Wartet die Adresse auf den Link in der Bestätigungsmail (Konten ohne
		// Verwaltungsrecht), bleibt der Hinweis stehen. Als Erfolg verschwand er
		// nach drei Sekunden, das Feld zeigte weiter die neue, noch nicht
		// gültige Adresse – nach dem Neuladen stand wieder die alte da.
		if (result && result.status === 'success' && result.data && result.data.mailAddress) {
			$('#emailform .msg').text(result.data.message)
				.addClass('success').removeClass('error')
				.stop(true, true).show();
			return;
		}
		// I know the following 4 lines look weird, but that is how it works
		// in jQuery -  for success the first parameter is the result
		//              for failure the first parameter is the result object
		OC.msg.finishedSaving('#emailform .msg', result);
	}).fail(function(result){
		// finishedSaving() liest fest .data.message und stuerzte bei 422 ab -
		// deshalb hier der Weg ueber fehlerText und finishedError, das den
		// fertigen Text nimmt. Zusaetzlich faellt defaultValue zurueck, sonst
		// gaebe der naechste Versuch mit demselben Wert gar keinen Aufruf mehr
		// aus (die Waechter-Zeile oben) und die Oberflaeche bliebe stumm.
		emailInfo.defaultValue = undefined;
		OC.msg.finishedError('#emailform .msg', fehlerText(
			result,
			t('settings', 'Unable to change mail address')
		));
	});
}

/**
 * Post the display name change to the server.
 */
function changeDisplayName () {
	// Zwei Loecher an derselben Stelle: ein leeres Feld lief in den
	// stillen Zweig - kein POST, keine Meldung, das leere Feld blieb
	// stehen und sah aus wie gespeichert. Und ein Feld aus lauter
	// Leerzeichen war fuer diesen Vergleich "nicht leer", wurde gesendet,
	// der Server trimmte es zu "" - Erfolgsmeldung fuer einen Wert, der
	// nie ankam. Beide Faelle sind jetzt derselbe: Meldung und das Feld
	// zurueck auf den zuletzt gespeicherten Namen.
	if ($.trim($('#displayName').val()) === '') {
		$('#displayName').val($('#oldDisplayName').val());
		OC.msg.finishedError('#displaynameform .msg', t('settings', 'The full name must not be empty.'));
		return;
	}
	// Unveraenderter Name = nichts zu tun.
	//
	// Ohne diesen Vergleich ging derselbe Wert erneut zum Server, und
	// OC\User\User::setDisplayName meldet einen unveraenderten Namen mit
	// false zurueck - daraus wurde die rote Meldung 'Der vollstaendige Name
	// konnte nicht geaendert werden' fuer einen Namen, der laengst gespeichert
	// war. changeEmailAddress fuehrt diesen Vergleich seit jeher; hier fehlte
	// er.
	if ($.trim($('#displayName').val()) === $.trim($('#oldDisplayName').val())) {
		return;
	}
	if ($('#displayName').val() !== '') {
		OC.msg.startSaving('#displaynameform .msg');
		// Serialize the data
		var post = $("#displaynameform").serialize();
		// Ajax foo
		$.post(OC.generateUrl('/settings/users/{id}/displayName', {id: OC.currentUser}), post)
			.done(function (data) {
				if (data && data.status === "success") {
					$('#oldDisplayName').val($('#displayName').val());
					// update displayName on the top right expand button
					$('#expandDisplayName').text($('#displayName').val());
					// update avatar if avatar is available
					if(!$('#removeavatar').hasClass('hidden')) {
						updateAvatar();
					}
					OC.msg.finishedSuccess('#displaynameform .msg',
						fehlerText(data, t('settings', 'Your full name has been changed.')));
					return;
				}
				// Der abgelehnte Wert gehoert nicht ins Feld: hier stand
				// $('#newdisplayname') - eine Kennung, die es auf dieser Seite
				// gar nicht gibt -, das Feld behielt also den abgelehnten
				// Namen, und data.data war bei einer flachen Antwort gar nicht
				// vorhanden (TypeError). Zurueck auf den gespeicherten Stand.
				$('#displayName').val($('#oldDisplayName').val());
				OC.msg.finishedError('#displaynameform .msg',
					fehlerText(data, t('settings', 'Unable to change full name')));
			})
			.fail(function (jqXHR) {
				// Ohne diesen Zweig blieb ein 422 (zu langer Name) voellig
				// ohne Wirkung: "Speichern..." stand unbegrenzt neben dem Feld,
				// der abgelehnte Name blieb darin stehen.
				$('#displayName').val($('#oldDisplayName').val());
				OC.msg.finishedError('#displaynameform .msg',
					fehlerText(jqXHR, t('settings', 'Unable to change full name')));
			});
	}
}

/**
 * Rückmeldung der Passwortkarte an ihrem festen Platz neben dem Knopf.
 *
 * Fehler gehen in #password-error (role=alert), Laden und Erfolg in
 * #password-changed (role=status). Beide Felder bleiben im Dokument; geleert
 * wird mit leerem Text, nicht durch Ausblenden – so bleibt die Karte in jedem
 * Zustand gleich gebaut, und die nächste Meldung wird wieder angesagt.
 *
 * @param {string} art 'laden', 'erfolg' oder 'fehler'
 * @param {string} text
 * @param {jQuery|null} [felder] bei Fehlern die beanstandeten Felder; ohne
 *        Angabe gilt die Meldung beiden Feldern, ohne eines als falsch zu markieren
 */
function passwortMeldung (art, text, felder) {
	var fehler = art === 'fehler';
	$('#password-error').text(fehler ? text : '');
	$('#password-changed').text(fehler ? '' : text).toggleClass('success', art === 'erfolg');

	var beide = $('#pass1, #pass2').removeAttr('aria-invalid aria-describedby');
	if (!fehler) {
		return;
	}
	if (felder && felder.length) {
		felder.attr({'aria-invalid': 'true', 'aria-describedby': 'password-error'});
	} else {
		beide.attr('aria-describedby', 'password-error');
	}
}

function updateAvatar (hidedefault) {
	/*
	 * Der kleine Avatar sass im Kern in #header. Im Entwurf ist er aus der
	 * Kopfleiste in die Seitenleiste gewandert: core/templates/layout.user.php
	 * zeichnet ihn in nav#oco-sidebar > div#settings. $('#header .avatardiv')
	 * traf damit NICHTS (gemessen: 0 Knoten) - nach dem Hochladen eines
	 * Bildes aenderte sich links unten nichts, bis die Seite neu geladen
	 * wurde. Beide Orte stehen jetzt im Waehler, damit der Kern-Aufbau ohne
	 * Schale weiter bedient wird.
	 */
	var $headerdiv = $('#oco-sidebar .avatardiv, #header .avatardiv');
	var $displaydiv = $('#displayavatar .avatardiv');

	if (hidedefault) {
		$headerdiv.hide();
		$headerdiv.removeClass('avatardiv-shown');
	} else {
		$headerdiv.css({'background-color': ''});
		/*
		 * Wer noch nie ein Bild hatte, hat im Markup gar kein <img>, sondern
		 * nur den Platzhalter (Klasse bwt-default-avatar). Ohne den
		 * Klassenwechsel bliebe der Platzhalter ueber dem frisch geladenen
		 * Bild stehen - der Erstupload waere weiter unsichtbar.
		 */
		$headerdiv.removeClass('bwt-default-avatar');
		$headerdiv.avatar(OC.currentUser, 32, true);
		$headerdiv.addClass('avatardiv-shown');
	}
	$displaydiv.css({'background-color': ''});
	// 145 angefordert, 64 dargestellt - das kostete jedes Mal ein Bild in
	// mehr als doppelter Kantenlaenge.
	$displaydiv.avatar(OC.currentUser, 64, true);
	$.get(OC.generateUrl(
		'/avatar/{user}/{size}',
		{user: OC.currentUser, size: 1}
	), function (result) {
		if (typeof(result) === 'string') {
			// Show the delete button when the avatar is custom
			$('#removeavatar').removeClass('hidden').addClass('inlineblock');
		}
	});
}

/*
 * Jcrop legt neben unserem Bild eine zweite, abgedunkelte Kopie an - als
 * frisches <img> ohne die Attribute des Originals (jquery.Jcrop.js:364).
 * Gemessen standen im .jcrop-holder zwei Bilder: eines mit alt="" (unseres)
 * und eines mit alt=null. Solange der Zuschneider offen steht, meldet eine
 * Sprachausgabe dafuer den Dateinamen (WCAG 1.1.1).
 *
 * Der Beobachter ist der einzige Weg, der nicht auf den Zeitpunkt raten muss:
 * Jcrop baut asynchron, ein Aufruf direkt nach .Jcrop() kommt zu frueh.
 * Angefasst wird nur ein Attribut - am Zuschneiden selbst aendert sich nichts.
 */
var jcropBildwaechter = null;

function jcropBilderBenennen (wurzel) {
	if (!wurzel) {
		return;
	}
	$(wurzel).find('img').each(function () {
		if (this.getAttribute('alt') === null) {
			this.setAttribute('alt', '');
		}
	});
}

function jcropWaechterStarten (wurzel) {
	jcropWaechterStoppen();
	if (!wurzel || typeof MutationObserver === 'undefined') {
		return;
	}
	jcropBildwaechter = new MutationObserver(function (listen) {
		listen.forEach(function (eintrag) {
			Array.prototype.forEach.call(eintrag.addedNodes, function (knoten) {
				if (knoten.nodeType !== 1) {
					return;
				}
				if (knoten.tagName === 'IMG' && knoten.getAttribute('alt') === null) {
					knoten.setAttribute('alt', '');
				}
				jcropBilderBenennen(knoten);
			});
		});
	});
	jcropBildwaechter.observe(wurzel, { childList: true, subtree: true });
}

function jcropWaechterStoppen () {
	if (jcropBildwaechter) {
		jcropBildwaechter.disconnect();
		jcropBildwaechter = null;
	}
}

function showAvatarCropper () {
	var $avatarForm = $('#avatar');
	var $cropper = $('#cropper');
	var cropperBoxWidth = Math.min(500, Math.floor($avatarForm.parent().width() || $(window).width()));

	$avatarForm.addClass('avatar-cropping');
	$avatarForm.css('width', cropperBoxWidth + 'px');
	// Das Bild im Zuschneider ist Werkzeug, kein Inhalt: der Ausschnitt wird
	// mit der Maus gesetzt, vorgelesen gibt es daran nichts. Ohne alt fehlte
	// das Attribut ganz (WCAG 1.1.1) - und Jcrop klont den Knoten zweimal,
	// aus einem Befund wurden also drei.
	$cropper.prepend('<img alt="">');
	var $cropperImage = $('#cropper img');

	$cropperImage.attr('src',
		OC.generateUrl('/avatar/tmp') + '?requesttoken=' + encodeURIComponent(oc_requesttoken) + '#' + Math.floor(Math.random() * 1000));

	// Looks weird, but on('load', ...) doesn't work in IE8
	$cropperImage.ready(function () {
		$('#displayavatar').hide();
		$cropper.show();

		// Vor dem Aufbau anwerfen - danach waere der Rahmen schon da.
		jcropWaechterStarten($cropper.get(0));

		$cropperImage.Jcrop({
			onChange: saveCoords,
			onSelect: saveCoords,
			aspectRatio: 1,
			boxHeight: 500,
			boxWidth: cropperBoxWidth,
			setSelect: [0, 0, 100000, 100000]  /* set to a very large value since
			this will automatically take the minimum with width and height of
			parent image and aspect ratio is already one, ensuring a square cropper */
		});

		/*
		 * Weiter unten steht der Beobachter, der die von Jcrop erzeugten
		 * Bilder mit alt="" versieht. Hier NICHT einfach
		 * $('.jcrop-holder img').attr('alt','') aufrufen: Jcrop kehrt sofort
		 * zurueck und baut seinen Rahmen erst, wenn das Bild geladen ist
		 * (es pollt dafuer alle 50 ms, jquery.Jcrop.js:1626). Gemessen kam
		 * der Rahmen 300 ms spaeter - ein Aufruf an dieser Stelle greift ins
		 * Leere und laesst das Bild ohne alt zurueck.
		 */
	});
}

function sendCropData () {
	cleanCropper();

	var cropperData = $('#cropper').data();
	var data = {
		x: cropperData.x,
		y: cropperData.y,
		w: cropperData.w,
		h: cropperData.h
	};
	$.post(OC.generateUrl('/avatar/cropped'), {crop: data}, avatarResponseHandler);
}

function saveCoords (c) {
	$('#cropper').data(c);
}

function cleanCropper () {
	jcropWaechterStoppen();
	var $avatarForm = $('#avatar');
	var $cropper = $('#cropper');
	$('#displayavatar').show();
	$avatarForm.removeClass('avatar-cropping');
	$avatarForm.css('width', '');
	$cropper.hide();
	$('.jcrop-holder').remove();
	$('#cropper img').removeData('Jcrop').removeAttr('style').removeAttr('src');
	$('#cropper img').remove();
}

function avatarResponseHandler (data) {
	if (typeof data === 'string') {
		data = JSON.parse(data);
	}
	var $warning = $('#avatar .warning');
	$warning.hide();
	if (data.status === "success") {
		updateAvatar();
	} else if (data.data === "notsquare") {
		showAvatarCropper();
	} else {
		$warning.show();
		$warning.text(data.data.message);
	}
}




$(document).ready(function () {
	var query = OC.parseQueryString(location.search);
	if (query && query.changestatus) {
		if (query.changestatus === 'error') {
			OC.Notification.show(t('settings', 'Failed to change the email address.'), {type: 'error'});
		} else if (query.changestatus === 'success') {
			OC.Notification.showTemporary(t('settings', 'Email changed successfully for {user}.', {user: query.user}));
		}
		OC.Util.History.replaceState({});
	}

	if($('#pass2').length) {
		$('#pass2').keyup();
		// Kennwort anzeigen: ein Knopf mit aria-pressed schaltet den Feldtyp um
		// (wie im Linkdialog). Das Feld bleibt dasselbe - Beschriftung,
		// Eingabe und Fokus gehen nicht an einen Klon verloren.
		$('#pass2-zeigen').on('click', function () {
			var zeigen = $(this).attr('aria-pressed') !== 'true';
			$(this).attr('aria-pressed', zeigen ? 'true' : 'false');
			$('#pass2').attr('type', zeigen ? 'text' : 'password');
		});
	}
	var passwortLaeuft = false;
	$("#passwordbutton").click(function () {
		if (passwortLaeuft) {
			return false;
		}
		// Der Grund ist hier bekannt: eines der Felder ist leer. Die Meldung
		// hängt an genau diesen Feldern (WCAG 3.3.1).
		var leer = $('#pass1, #pass2').filter(function () {
			return $(this).val() === '';
		});
		if (leer.length) {
			passwortMeldung('fehler', t('settings', 'Please fill in both password fields.'), leer);
			leer.first().focus();
			return false;
		}

		passwortLaeuft = true;
		// Aus dem Kernkatalog wie bei OC.msg.startSaving: Der Katalog von
		// settings führt den Text nur auf Deutsch.
		passwortMeldung('laden', t('core', 'Saving...'));
		$.post(OC.generateUrl('/settings/personal/changepassword'), $("#passwordform").serialize())
			.done(function (data) {
				if (data && data.status === "success") {
					$('#pass1').val('');
					$('#pass2').val('').change();
					// Konnte die Benachrichtigungsmail nicht zugestellt werden,
					// bringt der Server einen eigenen Text, der den Erfolg nennt.
					passwortMeldung('erfolg', (data.data && data.data.message)
						|| t('settings', 'Password successfully changed'));
					return;
				}
				// Der Server nennt das Feld, wenn er es weiß (falsches aktuelles
				// Passwort, neues gleich altem); sonst gilt die Meldung beiden.
				var angaben = (data && data.data) || {};
				var feld = {oldpassword: '#pass1', 'personal-password': '#pass2'};
				passwortMeldung('fehler', angaben.message || t('settings', 'Unable to change password'),
					feld.hasOwnProperty(angaben.field) ? $(feld[angaben.field]) : null);
			})
			.fail(function (jqXHR) {
				// Bisher gab es keinen Fehlerzweig: Ein abgelehnter Aufruf ließ
				// die Karte stumm.
				passwortMeldung('fehler', fehlerText(jqXHR, t('settings', 'Unable to change password')));
			})
			.always(function () {
				passwortLaeuft = false;
			});
		return false;
	});

	// allowEmptyValue=true: ohne das Flag ruft keyUpDelayedOrEnter den
	// Rueckruf bei leerem Feld ueberhaupt nicht auf - genau deshalb blieb
	// das Leeren des Namensfeldes frueher folgenlos und stumm.
	$('#displayName').keyUpDelayedOrEnter(changeDisplayName, true);
	$('#email').enter(changeEmailAddress, true);
	$('#emailbutton').click(function () {
		changeEmailAddress();
	});

	// Der Sprachwechsel wohnt seit dem Redesign im Locale-Panel
	// (settings/js/panels/locale.js, Feld #oco-language). Der fruehere
	// #languageinput-Handler an dieser Stelle zielte auf eine Kennung, die
	// auf keiner Seite mehr existiert (R12).

	var uploadparms = {
		pasteZone: null,
		done: function (e, data) {
			var response = data;
			if (typeof data.result === 'string') {
				response = JSON.parse(data.result);
			} else if (data.result && data.result.length) {
				// fetch response from iframe
				response = JSON.parse(data.result[0].body.innerText);
			} else {
				response = data.result;
			}
			avatarResponseHandler(response);
		},
		submit: function(e, data) {
			data.formData = _.extend(data.formData || {}, {
				requesttoken: OC.requestToken
			});
		},
		fail: function (e, data){
			var msg = data.jqXHR.statusText + ' (' + data.jqXHR.status + ')';
			if (!_.isUndefined(data.jqXHR.responseJSON) &&
				!_.isUndefined(data.jqXHR.responseJSON.data) &&
				!_.isUndefined(data.jqXHR.responseJSON.data.message)
			) {
				msg = data.jqXHR.responseJSON.data.message;
			}
			avatarResponseHandler({
			data: {
					message: t('settings', 'An error occurred: {message}', { message: msg })
				}
			});
		}
	};

	$('#uploadavatar').fileupload(uploadparms);

	$('#selectavatar').click(function () {
		OC.dialogs.filepicker(
			t('settings', "Select a profile picture"),
			function (path) {
				$.ajax({
					type: "POST",
					url: OC.generateUrl('/avatar/'),
					data: { path: path }
				}).done(avatarResponseHandler)
					.fail(function(jqXHR, status){
						var msg = jqXHR.statusText + ' (' + jqXHR.status + ')';
						if (!_.isUndefined(jqXHR.responseJSON) &&
							!_.isUndefined(jqXHR.responseJSON.data) &&
							!_.isUndefined(jqXHR.responseJSON.data.message)
						) {
							msg = jqXHR.responseJSON.data.message;
						}
						avatarResponseHandler({
							data: {
								message: t('settings', 'An error occurred: {message}', { message: msg })
							}
						});
					});
			},
			false,
			["image/png", "image/jpeg"]
		);
	});

	$('#removeavatar').click(function () {
		$.ajax({
			type: 'DELETE',
			url: OC.generateUrl('/avatar/'),
			success: function () {
				updateAvatar(true);
				$('#removeavatar').addClass('hidden').removeClass('inlineblock');
			}
		});
	});

	$('#abortcropperbutton').click(function () {
		cleanCropper();
	});

	$('#sendcropperbutton').click(function () {
		sendCropData();
	});

	$('#pass2').strengthify({
		zxcvbn: OC.linkTo('core','vendor/zxcvbn/dist/zxcvbn.js'),
		titles: [
			t('settings', 'Very weak password'),
			t('settings', 'Weak password'),
			t('settings', 'So-so password'),
			t('settings', 'Good password'),
			t('settings', 'Strong password')
		],
		drawTitles: true,
		// Text unter dem Balken statt schwebender Blase (wie bei der
		// Installation): Die Blase lag über dem Knopf und der Fehlermeldung.
		tilesOptions: { tooltip: false, element: true },
		// Hinter Feld und Auge, nicht zwischen beide.
		$addAfter: $('#pass2').closest('.oco-feldreihe')
	});

	// does the user have a custom avatar? if he does show #removeavatar
	$.get(OC.generateUrl(
		'/avatar/{user}/{size}',
		{user: OC.currentUser, size: 1}
	), function (result) {
		if (typeof(result) === 'string') {
			// Show the delete button when the avatar is custom
			$('#removeavatar').removeClass('hidden').addClass('inlineblock');
		}
	});

	// Load the big avatar
	if (oc_config.enable_avatars) {
		$('#avatar .avatardiv').avatar(OC.currentUser, 145);
	}
});
