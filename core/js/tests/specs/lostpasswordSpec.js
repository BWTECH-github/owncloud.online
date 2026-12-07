/**
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 *
 * „Passwort vergessen“ (core/js/lostpassword.js) in der Fassung des Redesigns:
 * Der Link öffnet den eigenen Bereich #lost-password-form, die Rückmeldung
 * steht in der statischen Live-Region #lost-password-status. Aus dem Kern
 * (a2afedcf36) übernommen sind die Rolle der Fehlermeldung auf der Seite
 * „Neues Passwort“ und das idempotente init().
 */

describe('OC.Lostpassword', function() {

	function respond(body) {
		var request = fakeServer.requests[fakeServer.requests.length - 1];
		request.respond(200, {'Content-Type': 'application/json'}, JSON.stringify(body));
	}

	function renderLoginWithForm() {
		$('#testArea').append(
			'<form method="post" name="login">' +
			'<input type="text" name="user" id="user" value="">' +
			'<div class="submit-wrap"><button type="submit" id="submit">Login</button></div>' +
			'<a id="lost-password" href="#" role="button" aria-controls="lost-password-form" aria-expanded="false">Forgot password?</a>' +
			'</form>' +
			'<div id="lost-password-form" class="lost-password-form" hidden>' +
			'<label for="lost-password-user">User</label>' +
			'<input type="text" id="lost-password-user">' +
			'<button type="button" id="lost-password-submit">Send</button>' +
			'<button type="button" id="lost-password-cancel">Cancel</button>' +
			'<p id="lost-password-status" role="status" aria-live="polite" hidden></p>' +
			'</div>'
		);
	}

	it('binds its handlers only once when init() runs again', function() {
		renderLoginWithForm();
		// sendLinkError ruft init() erneut auf; ohne off() hinge danach jeder
		// Handler doppelt und ein Klick schickte die Anforderung zweimal.
		OC.Lostpassword.init();
		OC.Lostpassword.init();
		$('#lost-password').click();
		$('#lost-password-user').val('alice');
		$('#lost-password-submit').click();

		expect(fakeServer.requests.length).toEqual(1);
	});

	function message() {
		return $('#lost-password');
	}

	describe('on the new-password page', function() {
		/**
		 * Ausschnitt aus core/templates/lostpassword/resetpassword.php: #message ist
		 * von Anfang an eine Live-Region und beschreibt beide Felder.
		 */
		function renderReset(password, retype) {
			$('#testArea').append(
				'<form action="/lostpassword/set/token/alice" id="reset-password" method="post">' +
				'<div class="grouptop"><label for="password">New password</label>' +
				'<input type="password" name="password" id="password" value="' + password + '"' +
				' aria-describedby="message"></div>' +
				'<div class="groupbottom"><label for="retypepassword">Confirm Password</label>' +
				'<input type="password" name="retypepassword" id="retypepassword" value="' + retype + '"' +
				' aria-describedby="message"></div>' +
				'<div class="submit-wrap"><span id="message" role="alert"></span>' +
				'<button type="submit" id="submit">Reset password</button></div></form>'
			);
			OC.Lostpassword.init();
		}

		it('announces a failed reset as alert', function() {
			renderReset('secret', 'secret');
			$('#reset-password #submit').click();
			respond({status: 'error', msg: 'Could not reset password because the token expired'});

			expect(message().length).toEqual(1);
			expect($.contains($('#reset-password .submit-wrap')[0], message()[0])).toEqual(true);
			expect(message().attr('role')).toEqual('alert');
			expect(message().text()).toEqual('Could not reset password because the token expired');
		});

		it('marks both fields invalid on a mismatch and starts over in the first one', function() {
			renderReset('secret', 'secreet');
			$('#reset-password #submit').focus().click();

			expect(fakeServer.requests.length).toEqual(0);
			expect($('#message').text()).toEqual('Passwords do not match');
			// Beide Felder sind geleert, die Eingabe beginnt von vorn. Der Fokus
			// springt deshalb ins erste Feld - und das sagt jetzt auch, warum.
			expect($('#password').val()).toEqual('');
			expect($('#retypepassword').val()).toEqual('');
			expect($('#password').attr('aria-invalid')).toEqual('true');
			expect($('#retypepassword').attr('aria-invalid')).toEqual('true');
			expect(document.activeElement.id).toEqual('password');
		});

		it('drops the error state once the user types a new password', function() {
			renderReset('secret', 'secreet');
			$('#reset-password #submit').click();
			$('#password').val('n').trigger('keypress');

			expect($('#message').text()).toEqual('');
			expect($('#password').attr('aria-invalid')).toBeUndefined();
			expect($('#retypepassword').attr('aria-invalid')).toBeUndefined();
		});

		it('sends matching passwords without marking anything invalid', function() {
			renderReset('secret', 'secret');
			$('#reset-password #submit').click();

			expect(fakeServer.requests.length).toEqual(1);
			expect($('#password').attr('aria-invalid')).toBeUndefined();
			expect($('#retypepassword').attr('aria-invalid')).toBeUndefined();
		});

		it('clears a stale mismatch when the passwords match on the next try', function() {
			renderReset('secret', 'secreet');
			$('#reset-password #submit').click();
			// Ohne Tastendruck neu gefüllt, etwa durch Einfügen oder einen Passwortmanager.
			$('#password').val('secret');
			$('#retypepassword').val('secret');
			$('#reset-password #submit').click();

			expect(fakeServer.requests.length).toEqual(1);
			expect($('#message').text()).toEqual('');
			expect($('#password').attr('aria-invalid')).toBeUndefined();
			expect($('#retypepassword').attr('aria-invalid')).toBeUndefined();
		});
	});
});
