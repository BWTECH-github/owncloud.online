/**
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 *
 * OC.AppConfig.setValue meldet nur als gespeichert, was der Server gespeichert hat.
 */
describe('OC.AppConfig.setValue', function() {
	var notifyStub;
	var done;
	var fail;

	beforeEach(function() {
		notifyStub = sinon.stub(OC.AppConfig, '_notifySaved');
		done = sinon.stub();
		fail = sinon.stub();
		OC.AppConfig.setValue('core', 'enforce_2fa', 'yes').done(done).fail(fail);
	});

	afterEach(function() {
		notifyStub.restore();
	});

	it('asks for JSON', function() {
		expect(fakeServer.requests.length).toEqual(1);
		expect(fakeServer.requests[0].method).toEqual('PUT');
		expect(fakeServer.requests[0].requestHeaders.Accept).toContain('application/json');
		expect(fakeServer.requests[0].requestHeaders.Accept.indexOf('*/*')).not.toEqual(0);
	});

	it('reports a stored value', function() {
		fakeServer.requests[0].respond(200, {'Content-Type': 'application/json'}, 'true');
		expect(done.calledOnce).toEqual(true);
		expect(fail.notCalled).toEqual(true);
		expect(notifyStub.calledWith(false)).toEqual(true);
	});

	it('does not take the login page of an expired session for a stored value', function() {
		// Ohne dataType folgte der Browser der Weiterleitung zur Anmeldung, und
		// die Anfrage endete mit 200 und HTML - das galt als gespeichert.
		fakeServer.requests[0].respond(200, {'Content-Type': 'text/html'}, '<!DOCTYPE html><html><body>Login</body></html>');
		expect(done.notCalled).toEqual(true);
		expect(fail.calledOnce).toEqual(true);
		expect(notifyStub.calledWith(true)).toEqual(true);
	});

	it('reports a refused value', function() {
		fakeServer.requests[0].respond(401, {'Content-Type': 'application/json'}, '{"message":"Current user is not logged in"}');
		expect(done.notCalled).toEqual(true);
		expect(fail.calledOnce).toEqual(true);
		expect(notifyStub.calledWith(true)).toEqual(true);
	});
});
