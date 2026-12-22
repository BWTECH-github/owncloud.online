/**
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 *
 * Die Karten „Manuelle Dateisperre“ und „Zwei-Faktor-Authentifizierung“ zeigen,
 * was der Server gespeichert hat - nicht, was zuletzt angeklickt wurde.
 *
 * Beide Skripte hängen ihre Handler in $(document).ready an die Felder der
 * Vorlage. Der Test baut diese Felder nach und lädt das Skript der Karte erst
 * danach (tests/karma.config.js liefert die beiden Dateien aus, ohne sie
 * einzubinden).
 */
describe('Settings cards show the stored state', function() {
	var setValueStub;
	var setupGroupsStub;
	var select2Stub;
	var originalSelect2;
	var requests;
	var loaded = 0;

	function loadCard(name, done) {
		var script = document.createElement('script');
		loaded++;
		script.src = '/base/settings/js/panels/' + name + '.js?' + loaded;
		script.onload = function() {
			done();
		};
		script.onerror = function() {
			done.fail('settings/js/panels/' + name + '.js was not served');
		};
		document.head.appendChild(script);
	}

	function change($field, groups) {
		$field.trigger(groups === undefined ? 'change' : $.Event('change', {val: groups}));
	}

	beforeEach(function() {
		requests = [];
		// Jede Anfrage bleibt offen, bis der Test sie beantwortet.
		setValueStub = sinon.stub(OC.AppConfig, 'setValue').callsFake(function() {
			var request = $.Deferred();
			requests.push(request);
			return request;
		});
		// select2 gehört nicht zum Testaufbau; die Karten brauchen davon nur val.
		setupGroupsStub = sinon.stub(OC.Settings, 'setupGroupsSelect');
		originalSelect2 = $.fn.select2;
		select2Stub = sinon.stub();
		$.fn.select2 = select2Stub;
	});

	afterEach(function() {
		setValueStub.restore();
		setupGroupsStub.restore();
		$.fn.select2 = originalSelect2;
	});

	describe('Manual File Locking', function() {
		var $message;
		var $default;
		var $switch;
		var $groups;

		beforeEach(function(done) {
			$('#testArea').append(
				'<div class="section" id="persistentlocking">' +
				'<span id="persistentlocking_msg" class="msg"></span>' +
				'<input type="number" name="lock_timeout_default" id="lockTimeoutDefault" min="0" value="1800">' +
				'<input type="number" name="lock_timeout_max" id="lockTimeoutMax" min="0" value="86400">' +
				'<input type="checkbox" name="enable_lock_file_action" id="manualFileLockOnClientsEnabled" class="checkbox" value="1">' +
				'<input name="lock_breakers_groups_list" type="hidden" id="lock_breakers_groups_list" value="">' +
				// das Suchfeld, das select2 in die Karte legt
				'<input type="text" class="select2-input">' +
				'</div>'
			);
			$message = $('#persistentlocking_msg');
			$default = $('#lockTimeoutDefault');
			$switch = $('#manualFileLockOnClientsEnabled');
			$groups = $('#lock_breakers_groups_list');
			loadCard('persistentlocking', done);
		});

		it('writes "Saved" only after the answer of the server', function() {
			$default.val('1900');
			change($default);
			expect(setValueStub.calledOnce).toEqual(true);
			expect(setValueStub.calledWith('core', 'lock_timeout_default', '1900')).toEqual(true);
			expect($message.text()).toEqual('');

			requests[0].resolve();
			expect($message.text()).toEqual('Saved');
			expect($message.hasClass('success')).toEqual(true);
		});

		it('puts a refused value back and reports the error', function() {
			$default.val('2100');
			change($default);
			requests[0].reject();
			expect($default.val()).toEqual('1800');
			expect($message.hasClass('error')).toEqual(true);
			expect($message.text()).toEqual('An error occurred. Please try again');
		});

		it('stores the switch for the app "files" and puts it back when the server refuses it', function() {
			$switch.prop('checked', true);
			change($switch);
			expect(setValueStub.calledWith('files', 'enable_lock_file_action', 'yes')).toEqual(true);

			requests[0].reject();
			expect($switch.prop('checked')).toEqual(false);
			expect($message.hasClass('error')).toEqual(true);
		});

		it('goes back to the last stored state, not to the first one', function() {
			$switch.prop('checked', true);
			change($switch);
			requests[0].resolve();
			expect($switch.prop('checked')).toEqual(true);

			$switch.prop('checked', false);
			change($switch);
			requests[1].reject();
			expect($switch.prop('checked')).toEqual(true);
		});

		it('keeps the reason for a rejected entry when an older answer arrives', function() {
			$default.val('2000');
			change($default);
			$default.val('-5');
			change($default);
			expect(setValueStub.calledOnce).toEqual(true);
			expect($message.hasClass('error')).toEqual(true);
			var reason = $message.text();
			expect(reason).not.toEqual('');
			expect($default.val()).toEqual('2000');

			requests[0].resolve();
			expect($message.text()).toEqual(reason);
			expect($message.hasClass('error')).toEqual(true);
		});

		it('ignores the search field of the group list', function() {
			$('#persistentlocking .select2-input').val('adm').trigger('change');
			expect(setValueStub.notCalled).toEqual(true);
			expect($message.text()).toEqual('');
		});

		it('puts the group list back to the stored groups', function() {
			change($groups, ['support']);
			expect(setValueStub.calledWith('core', 'lock-breaker-groups', '["support"]')).toEqual(true);
			requests[0].reject();
			// leer gespeichert: select2 nimmt eine leere Liste nur als ''
			expect(select2Stub.calledOnce).toEqual(true);
			expect(select2Stub.calledWith('val', '')).toEqual(true);
			expect($message.hasClass('error')).toEqual(true);

			change($groups, ['support']);
			requests[1].resolve();
			expect($message.text()).toEqual('Saved');
			expect($message.hasClass('success')).toEqual(true);

			change($groups, ['support', 'sales']);
			requests[2].reject();
			expect(select2Stub.calledTwice).toEqual(true);
			expect(select2Stub.secondCall.args).toEqual(['val', ['support']]);
		});
	});

	describe('Two-factor Authentication', function() {
		var $enforce;
		var $excluded;

		beforeEach(function(done) {
			$('#testArea').append(
				'<div class="section" id="2fa">' +
				'<input type="checkbox" id="enforce_2fa" name="enforce_2fa" class="checkbox" value="1">' +
				'<input name="enforce_2fa_excluded_groups" type="hidden" id="enforce_2fa_excluded_groups" value="support">' +
				'</div>'
			);
			$enforce = $('#enforce_2fa');
			$excluded = $('#enforce_2fa_excluded_groups');
			loadCard('enforce2fa', done);
		});

		it('unticks the switch again when the server refuses to enforce', function() {
			$enforce.prop('checked', true);
			change($enforce);
			expect(setValueStub.calledWith('core', 'enforce_2fa', 'yes')).toEqual(true);

			requests[0].reject();
			expect($enforce.prop('checked')).toEqual(false);
		});

		it('keeps the enforcement ticked when switching it off is refused', function() {
			$enforce.prop('checked', true);
			change($enforce);
			requests[0].resolve();
			expect($enforce.prop('checked')).toEqual(true);

			$enforce.prop('checked', false);
			change($enforce);
			expect(setValueStub.secondCall.calledWith('core', 'enforce_2fa', 'no')).toEqual(true);
			requests[1].reject();
			expect($enforce.prop('checked')).toEqual(true);
		});

		it('puts the excluded groups back to the stored ones', function() {
			change($excluded, ['support', 'sales']);
			expect(setValueStub.calledWith('core', 'enforce_2fa_excluded_groups', '["support","sales"]')).toEqual(true);

			requests[0].reject();
			expect(select2Stub.calledOnce).toEqual(true);
			expect(select2Stub.firstCall.args).toEqual(['val', ['support']]);
		});
	});
});
