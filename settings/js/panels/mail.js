var MailTestUtil;

(function () {
	MailTestUtil = {
		sendTestMail: function (mailToAddress) {
		if (mailToAddress === '') {
			// Die Meldung stand als nackte Zeichenkette im Code, lief also nie
			// durch t() - auf einer deutschen Oberflaeche erschien deshalb
			// englischer (und falscher) Text. Jetzt kommt sie aus dem
			// Textkatalog und landet zusaetzlich in der Live-Region der Karte,
			// damit eine Sprachausgabe sie mitbekommt.
			OC.Notification.showTemporary(t('settings', 'Please enter a recipient address for the test email.'));
			$('#sendtestmail_msg').removeClass('success').addClass('error')
				.text(t('settings', 'Please enter a recipient address for the test email.'));
			return;
		}

		OC.msg.startAction('#sendtestmail_msg', t('settings', 'Sending...'));
		$.post(OC.generateUrl('/settings/admin/mailtest'),
			{
				'mail_to_address': mailToAddress
			})
			.done(function (data) {
				OC.Settings.meldeErgebnis('#sendtestmail_msg', data,
					t('settings', 'An error occurred. Please try again later.'));
			})
			.fail(function (jqXHR) {
				// Ohne .fail blieb nach einem Serverfehler "Sende ..." stehen:
				// der Administrator wartete auf eine Meldung, die nie kam.
				OC.Settings.meldeErgebnis('#sendtestmail_msg', jqXHR,
					t('settings', 'An error occurred. Please try again later.'));
			});
	}
	};
})();

$(document).ready(function() {
	$('#mail_smtpauth').change(function () {
		if (!this.checked) {
			$('#mail_credentials').addClass('hidden');
		} else {
			$('#mail_credentials').removeClass('hidden');
		}
	});

	$('#mail_smtpmode').change(function () {
		if ($(this).val() !== 'smtp') {
			$('#setting_smtpauth').addClass('hidden');
			$('#setting_smtphost').addClass('hidden');
			$('#mail_smtpsecure_label').addClass('hidden');
			$('#mail_smtpsecure').addClass('hidden');
			$('#mail_credentials').addClass('hidden');
		} else {
			$('#setting_smtpauth').removeClass('hidden');
			$('#setting_smtphost').removeClass('hidden');
			$('#mail_smtpsecure_label').removeClass('hidden');
			$('#mail_smtpsecure').removeClass('hidden');
			if ($('#mail_smtpauth').is(':checked')) {
				$('#mail_credentials').removeClass('hidden');
			}
		}
	});

	$('#mail_general_settings_form').change(function () {
		OC.msg.startSaving('#mail_settings_msg');
		var post = $("#mail_general_settings_form").serialize();
		$.post(OC.generateUrl('/settings/admin/mailsettings'), post)
			.done(function (data) {
				OC.Settings.meldeErgebnis('#mail_settings_msg', data, t('settings', 'Saved'));
			})
			.fail(function (jqXHR) {
				// Es gab keinen Fehlerzweig: schlug das Speichern fehl, blieb
				// "Speichern..." stehen und die Einstellung galt als gesichert.
				OC.Settings.meldeErgebnis('#mail_settings_msg', jqXHR,
					t('settings', 'An error occurred. Please try again later.'));
			});
	});

	$('#mail_credentials_settings_submit').click(function () {
		OC.msg.startSaving('#mail_settings_msg');
		var post = $("#mail_credentials_settings").serialize();
		$.post(OC.generateUrl('/settings/admin/mailsettings/credentials'), post)
			.done(function (data) {
				OC.Settings.meldeErgebnis('#mail_settings_msg', data, t('settings', 'Saved'));
			})
			.fail(function (jqXHR) {
				OC.Settings.meldeErgebnis('#mail_settings_msg', jqXHR,
					t('settings', 'An error occurred. Please try again later.'));
			});
	});

	$('#sendtestmail').click(function (event) {
		event.preventDefault();
		var mailToAddress = $("#mail_to_address").val().trim();
		MailTestUtil.sendTestMail(mailToAddress);
	});

});