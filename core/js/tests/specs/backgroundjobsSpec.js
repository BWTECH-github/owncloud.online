/**
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 *
 * Hintergrundaufgaben im AJAX-Betrieb (core/js/backgroundjobs.js): Eine Seite
 * stößt nach dem Laden eine Aufgabe an, aber nicht die Seiten, auf denen man
 * sich erst ausweist (Gast-Vorlage, body#body-login).
 *
 * Das Skript erledigt alles in $(document).ready; der Test lädt es deshalb je
 * Fall neu (tests/karma.config.js liefert es aus, ohne es einzubinden).
 */
describe('Background jobs in AJAX mode', function() {
	var getStub;
	var originalBodyId;
	var loaded = 0;

	function loadScriptOnPage(bodyId, done) {
		var script = document.createElement('script');
		loaded++;
		document.body.id = bodyId;
		script.src = '/base/core/js/backgroundjobs.js?' + loaded;
		script.onload = function() {
			done();
		};
		script.onerror = function() {
			done.fail('core/js/backgroundjobs.js was not served');
		};
		document.head.appendChild(script);
	}

	beforeEach(function() {
		originalBodyId = document.body.id;
		getStub = sinon.stub($, 'get');
	});

	afterEach(function() {
		getStub.restore();
		document.body.id = originalBodyId;
	});

	['body-user', 'body-settings', 'body-public'].forEach(function(bodyId) {
		describe('on a page with #' + bodyId, function() {
			beforeEach(function(done) {
				loadScriptOnPage(bodyId, done);
			});

			it('runs one job', function() {
				expect(getStub.calledOnce).toEqual(true);
				expect(getStub.calledWith(OC.webroot + '/cron.php')).toEqual(true);
			});
		});
	});

	describe('on the login page', function() {
		beforeEach(function(done) {
			loadScriptOnPage('body-login', done);
		});

		// Der Aufruf wäre mit der alten Sitzungskennung unterwegs, während die
		// Anmeldung eine neue vergibt - und seine Antwort überschriebe sie.
		it('does not run a job next to the login', function() {
			expect(getStub.called).toEqual(false);
		});
	});
});
