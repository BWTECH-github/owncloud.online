(function () {
	var SetPassword = {
		init : function() {
			$('#set-password #submit').click(this.onClickSetPassword);
		},

		onClickSetPassword : function(event){
			$('#set-password #submit').addClass('icon-loading-small');

			var passwordObj = $('#password');
			var retypePasswordObj = $('#retypepassword');
			passwordObj.parent().removeClass('shake');
			event.preventDefault();
			// Alte Meldung weg: sonst stünden Abweichung und Serverfehler gleichzeitig da.
			SetPassword._showMessage('');
			if (passwordObj.val() === retypePasswordObj.val()) {
				$.post(
					passwordObj.parents('form').attr('action'),
					{password: passwordObj.val()}
				).done(function (result) {
					OCA.UserManagement.SetPassword._resetDone(result);
				}).fail(function (result) {
					OCA.UserManagement.SetPassword._onSetPasswordFail(result);
					$('#set-password #submit').removeClass('icon-loading-small');
				});
			} else {
				$('#set-password #submit').removeClass('icon-loading-small');
				//Password mismatch happened
				passwordObj.val('');
				retypePasswordObj.val('');
				passwordObj.parent().addClass('shake');
				$('#password, #retypepassword').attr('aria-invalid', 'true');
				SetPassword._showMessage(t('settings', 'Passwords do not match'));
				passwordObj.focus();
			}
		},

		/**
		 * Eine Meldung unter den Feldern (#message, role="alert"); leerer Text
		 * blendet sie aus und nimmt die Fehlermarkierung der Felder zurück.
		 */
		_showMessage: function(text) {
			var message = $('#message');
			if (!text) {
				message.removeClass('warning').text('').attr('hidden', 'hidden');
				$('#password, #retypepassword').removeAttr('aria-invalid');
				return;
			}
			message.addClass('warning').text(text).removeAttr('hidden');
		},

		_onSetPasswordFail: function(result) {
			var errorMessage;
			try {
				errorMessage = JSON.parse(result.responseText).message;
			} catch (e) {
				// keine JSON-Antwort (z. B. Proxy-Fehlerseite)
			}
			if (!errorMessage) {
				errorMessage = t('settings', 'Failed to set password. Please contact your administrator.');
			}
			SetPassword._showMessage(errorMessage);
			$('#submit').prop('disabled', false);
		},

		_resetDone : function(result){
			if (result && result.status === 'success') {
				// Zur Anmeldung mit vorbelegtem Konto; den Hinweis zeigt login.js (Merker wie in core/js/lostpassword.js).
				var uid = decodeURIComponent($('#set-password').attr('action').split('/').pop());
				try {
					sessionStorage.setItem('oco.passwordSaved', '1');
				} catch (e) {
					// ohne Speicher nur ohne Hinweis
				}
				OC.redirect(OC.generateUrl('/login') + '?user=' + encodeURIComponent(uid));
			}
		}
	};

	if (!OCA.UserManagement) {
		OCA.UserManagement = {};
	}
	OCA.UserManagement.SetPassword = SetPassword;
})();

$(document).ready(function () {
	OCA.UserManagement.SetPassword.init();
});
