OC.Lostpassword = {
	sendErrorMsg : t('core', 'Couldn\'t send reset email. Please contact your administrator.'),

	sendSuccessMsg : t('core', 'The link to reset your password has been sent to your email. If you do not receive it within a reasonable amount of time, check your spam/junk folders.<br>If it is not there ask your local administrator.'),

	encryptedMsg : t('core', "Your files are encrypted. If you haven't enabled the recovery key, there will be no way to get your data back after your password is reset.<br />If you are not sure what to do, please contact your administrator before you continue. <br />Do you really want to continue?")
			+ ('<br /><input type="checkbox" id="encrypted-continue" value="Yes" />')
			+ '<label for="encrypted-continue">'
			+ t('core', 'I know what I\'m doing')
			+ '</label><br />',

	resetErrorMsg : t('core', 'Password can not be changed. Please contact your administrator.'),

	init : function() {
		// '#login-throttle-reset' ist der Zurücksetzen-Link im Sperrhinweis. Er
		// hängt am selben Handler, weil der beide Fälle schon abdeckt: ist
		// lost_password_link gesetzt, wird dorthin navigiert, sonst geht die
		// Anforderung per POST an /lostpassword/email.
		// init() darf mehrfach laufen: sendLinkError ruft es erneut auf. Ohne
		// das off() hinge danach jeder Handler doppelt, und ein Klick schickte
		// die Anforderung einmal öfter (aus Kern a2afedcf36).
		$('#lost-password, #login-throttle-reset')
			.off('click', OC.Lostpassword.resetLink)
			.on('click', OC.Lostpassword.resetLink);
		// Ist der Verweis ein Schalter (role="button", also keine eigene
		// Zuruecksetzen-Seite), muss auch die Leertaste ihn ausloesen. Die
		// Anmeldeseite laedt owncloud-online-shell.js nicht - der zentrale
		// Handler der Schale (OCO.wireButtonAnchors) greift hier also nicht.
		$('#lost-password[role="button"], #login-throttle-reset[role="button"]')
			.off('keydown.lostpassword')
			.on('keydown.lostpassword', function (event) {
				if (event.keyCode !== 32) {
					return;
				}
				// Sonst rollt die Leertaste die Seite.
				event.preventDefault();
				$(this).click();
			});
		$('#reset-password #submit')
			.off('click', OC.Lostpassword.resetPassword)
			.on('click', OC.Lostpassword.resetPassword);
		$('#password')
			.off('keypress', OC.Lostpassword.onPasswordKeypress)
			.on('keypress', OC.Lostpassword.onPasswordKeypress);
		$('#lost-password-submit')
			.off('click', OC.Lostpassword.sendFromForm)
			.on('click', OC.Lostpassword.sendFromForm);
		$('#lost-password-cancel')
			.off('click', OC.Lostpassword.closeForm)
			.on('click', OC.Lostpassword.closeForm);
		$('#lost-password-user').off('keydown.lostpassword').on('keydown.lostpassword', function(event){
			// Das Feld steht ausserhalb des Anmeldeformulars, die Eingabetaste
			// wuerde sonst gar nichts tun.
			if (event.keyCode === 13) {
				event.preventDefault();
				OC.Lostpassword.sendFromForm(event);
			}
		});
		// „Neuen Link anfordern“ der Fehlerseite (LostController::resetform) öffnet den Bereich gleich.
		// Das autofocus des (dann verborgenen) Anmeldefelds nähme den Fokus sonst wieder weg. Der
		// Anker heißt bewusst wie kein Element: ein Sprungziel setzte den Fokus zurück.
		if (window.location.hash === '#request-reset') {
			$('#user').removeAttr('autofocus');
			OC.Lostpassword.openForm();
		}
	},

	resetLink : function(event){
		event.preventDefault();
		// Fuehrt eine eigene Seite das Zuruecksetzen durch, gehoert der Nutzer dorthin.
		if (OC.config['lost_password_link']) {
			window.location = OC.config['lost_password_link'];
			return;
		}
		// Frueher musste der Benutzername schon oben im Anmeldeformular stehen, sonst
		// passierte nichts Sinnvolles. Jetzt oeffnet der Link einen eigenen kleinen
		// Bereich, in dem man ihn eingeben kann - vorbelegt, falls oben schon etwas
		// steht.
		OC.Lostpassword.openForm();
	},

	getForm : function(){
		return $('#lost-password-form');
	},

	openForm : function(){
		var form = OC.Lostpassword.getForm();
		if (!form.length) {
			return;
		}
		OC.Lostpassword.resetForm();
		var feld = $('#lost-password-user');
		if (!feld.val()) {
			feld.val($('#user').val() || '');
		}
		form.removeAttr('hidden');
		// Eigener Schritt: Die Anmeldung weicht, damit die Karte nur einen Hauptknopf hat.
		$('form[name="login"], #alternative-logins').attr('hidden', 'hidden');
		$('#lost-password, #login-throttle-reset').attr('aria-expanded', 'true');
		// Der Schritt nennt sich auch im Fenstertitel (WCAG 2.4.2); closeForm()
		// stellt den Titel der Anmeldung wieder her.
		if (OC.Lostpassword.loginTitle === undefined) {
			OC.Lostpassword.loginTitle = document.title;
		}
		if (OC.theme.title) {
			document.title = t('core', 'Reset password') + ' - ' + OC.theme.title;
		}
		feld.focus();
	},

	closeForm : function(event){
		if (event) {
			event.preventDefault();
		}
		OC.Lostpassword.getForm().attr('hidden', 'hidden');
		$('form[name="login"], #alternative-logins').removeAttr('hidden');
		if (OC.Lostpassword.loginTitle !== undefined) {
			document.title = OC.Lostpassword.loginTitle;
		}
		OC.Lostpassword.resetForm();
		$('#lost-password, #login-throttle-reset')
			.attr('aria-expanded', 'false')
			.focus();
	},

	/**
	 * Setzt den Bereich in den Ausgangszustand. Ohne das blieben nach einem
	 * erfolgreichen Versand Feld, Knopf und Einleitung dauerhaft ausgeblendet -
	 * beim naechsten Oeffnen stuende nur noch "Schliessen" da.
	 */
	resetForm : function(){
		$('#lost-password-user, #lost-password-submit').removeAttr('hidden');
		$('#lost-password-form label, .lost-password-intro').removeAttr('hidden');
		$('#lost-password-user').removeAttr('aria-invalid');
		OC.Lostpassword.setStatus('', null);
	},

	/**
	 * Rueckmeldung im Zuruecksetzen-Bereich. art: 'update' fuer Erfolg,
	 * 'warning' fuer Fehler, null blendet sie aus.
	 */
	setStatus : function(html, art){
		var node = $('#lost-password-status');
		if (!node.length) {
			return;
		}
		node.removeClass('update warning');
		if (!html) {
			node.attr('hidden', 'hidden').empty();
			return;
		}
		if (art) {
			node.addClass(art);
		}
		node.removeAttr('hidden').html(html);
	},

	sendFromForm : function(event){
		if (event) {
			event.preventDefault();
		}
		var feld = $('#lost-password-user');
		var user = $.trim(feld.val());
		if (!user.length) {
			// Die Meldung haengt am Feld (WCAG 3.3.1)
			feld.attr({'aria-invalid': 'true', 'aria-describedby': 'lost-password-status'}).focus();
			OC.Lostpassword.setStatus(
				t('core', 'Please enter your username or email address.'),
				'warning'
			);
			return;
		}
		feld.removeAttr('aria-invalid aria-describedby');
		$('#lost-password-submit').prop('disabled', true);
		// Alte Meldung weg, damit kein falscher Zustand stehen bleibt.
		OC.Lostpassword.setStatus('', null);
		$.post(
			OC.generateUrl('/lostpassword/email'),
			{
				user : user
			},
			OC.Lostpassword.sendFromFormDone
		).fail(function(){
			OC.Lostpassword.setStatus(OC.Lostpassword.sendErrorMsg, 'warning');
		}).always(function(){
			$('#lost-password-submit').prop('disabled', false);
		});
	},

	sendFromFormDone : function(result){
		if (result && result.status === 'success') {
			// Nach dem Versand gibt es hier nichts mehr einzugeben.
			$('#lost-password-user, #lost-password-submit').attr('hidden', 'hidden');
			$('#lost-password-form label, .lost-password-intro').attr('hidden', 'hidden');
			OC.Lostpassword.setStatus(OC.Lostpassword.sendSuccessMsg, 'update');
			// Das ausgeblendete Feld hatte den Fokus: er geht auf „Zurück zur Anmeldung“.
			$('#lost-password-cancel').focus();
			return;
		}
		OC.Lostpassword.setStatus(
			(result && result.msg) ? result.msg : OC.Lostpassword.sendErrorMsg,
			'warning'
		);
	},

	sendLinkDone : function(result){
		var sendErrorMsg;

		if (result && result.status === 'success'){
			OC.Lostpassword.sendLinkSuccess();
		} else {
			if (result && result.msg){
				sendErrorMsg = result.msg;
			} else {
				sendErrorMsg = OC.Lostpassword.sendErrorMsg;
			}
			OC.Lostpassword.sendLinkError(sendErrorMsg);
		}
	},

	sendLinkSuccess : function(msg){
		var node = OC.Lostpassword.getSendStatusNode();
		// update is the better success message styling
		node.addClass('update').css({width:'auto'});
		OC.Lostpassword.showSendStatus(node, 'status', OC.Lostpassword.sendSuccessMsg);
	},

	sendLinkError : function(msg){
		var node = OC.Lostpassword.getSendStatusNode();
		node.addClass('warning');
		OC.Lostpassword.showSendStatus(node, 'alert', msg);
		// Neu laden hilft nicht weiter: '#lost-password' rendert der Server nur
		// direkt nach dem Fehlversuch (showLoginForm entfernt loginMessages).
		// Ohne Sperrhinweis gibt es also keinen zweiten Weg - der neue Versuch
		// muss hier angeboten werden.
		node.after(OC.Lostpassword.getRetryButton());
	},

	/**
	 * Knopf „Erneut anfordern“ nach einer fehlgeschlagenen Anforderung.
	 *
	 * Bisher war die Fehlermeldung selbst der einzige Auslöser für einen neuen
	 * Versuch - nur per Klick, Eingabe- und Leertaste taten nichts (SC 2.1.1).
	 * Ein echter Knopf ist per Tab erreichbar, löst auf beide Tasten aus und wird
	 * als Schaltfläche gemeldet; die Meldung bleibt reine Meldung (role="alert").
	 * type="button", weil er im Anmeldeformular vor „Anmelden“ steht und sonst
	 * dessen Standardknopf wäre: Die Eingabetaste im Passwortfeld schickte dann
	 * die Anforderung, statt anzumelden.
	 *
	 * @return {jQuery}
	 */
	getRetryButton : function(){
		return $('<button type="button" id="lost-password-retry"></button>')
			.text(t('core', 'Request again'))
			.on('click', OC.Lostpassword.resetLink);
	},

	/**
	 * Zeigt das Ergebnis der Anforderung und meldet es Hilfsmitteln.
	 *
	 * role="status" bzw. "alert" macht die Meldung zur Statusmeldung (SC 4.1.3).
	 * Der Fokus wandert auf sie, wenn er sonst verloren wäre - der angeklickte
	 * Link '#lost-password' ist gerade durch sie ersetzt worden (SC 2.4.3) - oder
	 * wenn er noch auf dem Link im Sperrhinweis steht: Die Meldung ist dann das
	 * Ergebnis genau dieser Aktion, und eine frisch eingefügte Live-Region lesen
	 * nicht alle Screenreader zuverlässig vor. Aus einem Feld, in das der Nutzer
	 * inzwischen gewechselt ist, wird er nie herausgezogen.
	 *
	 * @param {jQuery} node Knoten aus getSendStatusNode()
	 * @param {string} role 'status' oder 'alert'
	 * @param {string} html Meldung, darf <br> enthalten
	 */
	showSendStatus : function(node, role, html){
		var active = document.activeElement;
		node.attr('role', role).html(html);
		if (!active || active === document.body || $(active).is('#login-throttle-reset')) {
			node.focus();
		}
	},

	getSendStatusNode : function(){
		// tabindex="-1": per Skript fokussierbar, aber kein zusätzlicher Tab-Halt.
		var node = $('<p id="lost-password" tabindex="-1"></p>');
		// Der Knopf „Erneut anfordern“ gehört zur vorigen Meldung. Hatte er den
		// Fokus, fällt der jetzt auf body - showSendStatus holt ihn zur Meldung.
		$('#lost-password-retry').remove();
		if ($('#lost-password').length){
			// Der Link „Falsches Passwort. Zurücksetzen?“ oder eine frühere Meldung.
			// Auch im Sperrzustand: Der Fehlversuch, der die Sperre auslöst, wird
			// noch geprüft und als falsches Passwort gemeldet, die Seite danach
			// zeigt beide Links. Dann ersetzt auch die Meldung des Links im
			// Sperrhinweis diesen Link.
			$('#lost-password').replaceWith(node);
		} else {
			// Kein '#lost-password': Die Anforderung kam vom Link im Sperrhinweis,
			// und die Seite meldet keinen frischen Fehlversuch (etwa nach dem Neuladen
			// während der Sperre). Die Meldung steht dann dort, wo sonst
			// '#lost-password' steht - im Knopfbereich vor „Anmelden“. Bisher hing
			// sie an '#remember_login'; ist „Angemeldet bleiben“ abgeschaltet, fehlt
			// das Feld, und die Meldung erschien nie.
			$('form[name="login"] .submit-wrap').first().prepend(node);
		}
		return node;
	},

	resetPassword : function(event){
		$('#password').parent().removeClass('shake');

		event.preventDefault();
		if ($('#password').val() === $('#retypepassword').val()){
			// Eine Abweichung vom vorigen Versuch ist erledigt, auch wenn beide
			// Felder ohne Tastendruck (Einfügen, Passwortmanager) gefüllt wurden.
			OC.Lostpassword.clearMismatch();
			$('#reset-password #submit').addClass('icon-loading-small');
			$.post(
					$('#password').parents('form').attr('action'),
					{
						password : $('#password').val(),
						proceed: $('#encrypted-continue').is(':checked') ? 'true' : 'false'
					},
					OC.Lostpassword.resetDone
			);
		} else {
			// Die Passwörter weichen ab. Beide Felder werden geleert, die Eingabe
			// beginnt von vorn - deshalb springt der Fokus ins erste Feld. Den Grund
			// erfahren Hilfsmittel jetzt dort: Beide Felder sind als ungültig
			// markiert und per aria-describedby (Vorlage) mit der Meldung verbunden
			// (SC 3.3.1). Die Meldung selbst ist eine Live-Region (role="alert") und
			// wird auch vorgelesen, wenn der Fokus schon im ersten Feld stand und
			// sich darum nichts Neues ankündigt (SC 4.1.3).
			$('#password').val('');
			$('#retypepassword').val('');
			$('#password').parent().addClass('shake');
			$('#password, #retypepassword').attr('aria-invalid', 'true');
			$('#message').addClass('warning');
			$('#message').text(t('core', 'Passwords do not match'));
			$('#message').show();
			$('#password').focus();
		}
		if($('#encrypted-continue').is(':checked')) {
			$('#reset-password #submit').hide();
			$('#reset-password #float-spinner').removeClass('hidden');
		}
	},

	resetDone : function(result){
		var resetErrorMsg;
		if (result && result.status === 'success'){
			OC.Lostpassword.redirect(decodeURIComponent(window.location.pathname.split('/').pop()));
		} else {
			$('#reset-password #submit').removeClass('icon-loading-small');

			if (result && result.msg){
				resetErrorMsg = result.msg;
			} else if (result && result.encryption) {
				resetErrorMsg = OC.Lostpassword.encryptedMsg;
			} else {
				resetErrorMsg = OC.Lostpassword.resetErrorMsg;
			}
			OC.Lostpassword.resetError(resetErrorMsg);
		}
	},

	/**
	 * Nach dem Speichern zur Anmeldung, Konto vorbelegt. Den Hinweis
	 * „Passwort gespeichert“ zeigt login.js einmal (Merker in sessionStorage,
	 * nicht in der Adresse: dort ließe er sich fälschen).
	 */
	redirect : function(uid){
		try {
			sessionStorage.setItem('oco.passwordSaved', '1');
		} catch (e) {
			// ohne Speicher nur ohne Hinweis
		}
		window.location = OC.generateUrl('/login') + (uid ? '?user=' + encodeURIComponent(uid) : '');
	},

	resetError : function(msg){
		var node = OC.Lostpassword.getResetStatusNode();
		// Derselbe Knoten wie auf der Anmeldeseite, hier nur für Fehler. Der Fokus
		// bleibt auf „Passwort zurücksetzen“ - die Rolle sorgt dafür, dass die
		// Meldung trotzdem vorgelesen wird (SC 4.1.3).
		node.addClass('warning').attr('role', 'alert');
		node.html(msg);
	},

	getResetStatusNode : function (){
		if (!$('#lost-password').length){
			$('#reset-password .submit-wrap').prepend($('<p id="lost-password"></p>'));
		} else {
			$('#lost-password').replaceWith($('<p id="lost-password"></p>'));
		}
		return $('#lost-password');
	},

	/**
	 * Nimmt „Passwörter stimmen nicht überein“ samt aria-invalid zurück.
	 */
	clearMismatch : function(){
		$('#message').removeClass('warning').text('');
		$('#password, #retypepassword').removeAttr('aria-invalid');
	},

	onPasswordKeypress : function(){
		// Die Warnung gilt nur, solange die Passwörter voneinander abweichen:
		// Wer nach dem Leeren der Felder neu tippt, beginnt von vorn. Auf der
		// Anmeldeseite gibt es kein '#retypepassword', dort bleibt alles, wie es ist.
		if ($('#retypepassword').length && $('#retypepassword').val().length === 0) {
			OC.Lostpassword.clearMismatch();
		}
	}

};

$(document).ready(function () {
	OC.Lostpassword.init();
});
