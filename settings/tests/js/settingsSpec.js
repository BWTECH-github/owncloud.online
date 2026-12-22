/**
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 *
 * OC.Settings.saveField: Ein Feld zeigt den Stand des Servers, nicht den Wunsch.
 */
describe('OC.Settings.saveField', function() {
	var setValueStub;
	var requests;
	var $field;
	var saved;
	var failed;

	beforeEach(function() {
		requests = [];
		// Jede Anfrage bleibt offen, bis der Test sie beantwortet.
		setValueStub = sinon.stub(OC.AppConfig, 'setValue').callsFake(function() {
			var request = $.Deferred();
			requests.push(request);
			return request;
		});
		$field = $('<input type="checkbox">');
		$('#testArea').append($field);
		saved = sinon.stub();
		failed = sinon.stub();
	});

	afterEach(function() {
		setValueStub.restore();
	});

	function save(value) {
		OC.Settings.saveField($field, 'core', 'enforce_2fa', value, {saved: saved, failed: failed});
	}

	it('hands the value to OC.AppConfig and reports the stored value', function() {
		save('yes');
		expect(setValueStub.calledOnce).toEqual(true);
		expect(setValueStub.calledWith('core', 'enforce_2fa', 'yes')).toEqual(true);
		expect(saved.notCalled).toEqual(true);

		requests[0].resolve();
		expect(saved.calledOnce).toEqual(true);
		expect(saved.calledWith(true)).toEqual(true);
		expect(failed.notCalled).toEqual(true);
	});

	it('reports a refused value so that the field can go back', function() {
		save('yes');
		requests[0].reject();
		expect(failed.calledOnce).toEqual(true);
		expect(saved.notCalled).toEqual(true);
	});

	it('sends the entries of one field one after the other', function() {
		save('yes');
		save('no');
		expect(setValueStub.calledOnce).toEqual(true);

		requests[0].resolve();
		expect(setValueStub.calledTwice).toEqual(true);
		expect(setValueStub.secondCall.calledWith('core', 'enforce_2fa', 'no')).toEqual(true);
	});

	it('skips an entry that was overtaken while it was waiting', function() {
		save('1');
		save('2');
		save('3');
		expect(setValueStub.calledOnce).toEqual(true);

		requests[0].resolve();
		expect(setValueStub.calledTwice).toEqual(true);
		expect(setValueStub.secondCall.calledWith('core', 'enforce_2fa', '3')).toEqual(true);
		expect(saved.calledOnce).toEqual(true);
		expect(saved.calledWith(false)).toEqual(true);

		requests[1].resolve();
		expect(setValueStub.calledTwice).toEqual(true);
		expect(saved.calledTwice).toEqual(true);
		expect(saved.secondCall.calledWith(true)).toEqual(true);
		expect(failed.notCalled).toEqual(true);
	});

	it('keeps the newer entry when an older one fails', function() {
		save('yes');
		save('no');
		requests[0].reject();
		expect(failed.notCalled).toEqual(true);

		requests[1].resolve();
		expect(saved.calledOnce).toEqual(true);
		expect(saved.calledWith(true)).toEqual(true);
		expect(failed.notCalled).toEqual(true);
	});

	it('tells an older stored entry apart from the latest one', function() {
		save('yes');
		save('no');
		requests[0].resolve();
		expect(saved.calledOnce).toEqual(true);
		expect(saved.calledWith(false)).toEqual(true);

		requests[1].reject();
		expect(failed.calledOnce).toEqual(true);
	});

	it('does not mix up the entries of two fields', function() {
		var $other = $('<input type="checkbox">');
		$('#testArea').append($other);
		var otherFailed = sinon.stub();
		save('yes');
		OC.Settings.saveField($other, 'files', 'enable_lock_file_action', 'yes', {failed: otherFailed});
		expect(setValueStub.calledTwice).toEqual(true);

		requests[1].reject();
		expect(otherFailed.calledOnce).toEqual(true);
		expect(failed.notCalled).toEqual(true);
	});

	it('works without callbacks', function() {
		OC.Settings.saveField($field, 'core', 'enforce_2fa', 'yes');
		requests[0].resolve();
		OC.Settings.saveField($field, 'core', 'enforce_2fa', 'no');
		requests[1].reject();
		expect(setValueStub.calledTwice).toEqual(true);
	});
});
