/**
* ownCloud
*
* @author Vincent Petry
* @copyright Copyright (c) 2014 Vincent Petry <pvince81@owncloud.com>
*
* This library is free software; you can redistribute it and/or
* modify it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE
* License as published by the Free Software Foundation; either
* version 3 of the License, or any later version.
*
* This library is distributed in the hope that it will be useful,
* but WITHOUT ANY WARRANTY; without even the implied warranty of
* MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
* GNU AFFERO GENERAL PUBLIC LICENSE for more details.
*
* You should have received a copy of the GNU Affero General Public
* License along with this library.  If not, see <http://www.gnu.org/licenses/>.
*
*/

describe('OCA.Files.App tests', function() {
	var App = OCA.Files.App;
	var pushStateStub;
	var replaceStateStub;
	var parseUrlQueryStub;
	var oldLegacyFileActions;

	// Es gibt nur EINEN Ansichtsbehälter (#app-content-view, 06270bf2f9). Der
	// Server legt die Startansicht hinein (data-view), jede weitere holt die
	// Navigation über /apps/files/views/{view} - hier vom fakeServer.
	function respondView(viewId) {
		fakeServer.respondWith(
			'GET',
			OC.generateUrl('/apps/files/views/{view}', {view: viewId}),
			[200, {'Content-Type': 'application/json'},
				JSON.stringify({markup: '<div class="view-' + viewId + '"></div>'})]
		);
	}

	beforeEach(function() {
		$('#testArea').append(
			'<div id="content" class="app-files">' +
			'<div id="app-navigation">' +
			'<ul><li data-id="files"><a>Files</a></li>' +
			'<li data-id="other"><a>Other</a></li></ul>' +
			'</div>' +
			'<div id="app-content">' +
			'<div id="app-content-view" data-view="files">' +
			'</div>' +
			'</div>' +
			'</div>'
		);
		respondView('files');
		respondView('other');

		oldLegacyFileActions = window.FileActions;
		window.FileActions = new OCA.Files.FileActions();
		OCA.Files.legacyFileActions = window.FileActions;
		OCA.Files.fileActions = new OCA.Files.FileActions();

		pushStateStub = sinon.stub(OC.Util.History, 'pushState');
		replaceStateStub = sinon.stub(OC.Util.History, 'replaceState');
		parseUrlQueryStub = sinon.stub(OC.Util.History, 'parseUrlQuery');
		parseUrlQueryStub.returns({});

		App.initialize();
	});
	afterEach(function() {
		App.destroy();

		window.FileActions = oldLegacyFileActions;

		pushStateStub.restore();
		replaceStateStub.restore();
		parseUrlQueryStub.restore();
	});

	describe('initialization', function() {
		it('initializes the default file list with the default file actions', function() {
			expect(App.fileList).toBeDefined();
			expect(App.fileList.fileActions.actions.all).toBeDefined();
			expect(App.fileList.$el.is('#app-content-view')).toEqual(true);
		});
		it('merges the legacy file actions with the default ones', function() {
			var legacyActionStub = sinon.stub();
			var actionStub = sinon.stub();
			// legacy action
			window.FileActions.register(
					'all',
					'LegacyTest',
					OC.PERMISSION_READ,
					OC.imagePath('core', 'actions/test'),
					legacyActionStub
			);
			// legacy action to be overwritten
			window.FileActions.register(
					'all',
					'OverwriteThis',
					OC.PERMISSION_READ,
					OC.imagePath('core', 'actions/test'),
					legacyActionStub
			);

			// regular file actions
			OCA.Files.fileActions.register(
					'all',
					'RegularTest',
					OC.PERMISSION_READ,
					OC.imagePath('core', 'actions/test'),
					actionStub
			);

			// overwrite
			OCA.Files.fileActions.register(
					'all',
					'OverwriteThis',
					OC.PERMISSION_READ,
					OC.imagePath('core', 'actions/test'),
					actionStub
			);

			// Eine stehende Liste bleibt beim zweiten 'show' stehen
			// (_buildFileList) - für einen frischen Aufbau erst abbauen.
			App.destroy();
			App.initialize();

			var actions = App.fileList.fileActions.actions;
			expect(actions.all.OverwriteThis.action).toBe(actionStub);
			expect(actions.all.LegacyTest.action).toBe(legacyActionStub);
			expect(actions.all.RegularTest.action).toBe(actionStub);
			// default one still there
			expect(actions.dir.Open.action).toBeDefined();
		});
	});

	describe('URL handling', function() {
		beforeEach(function() {
			// Eine Adresse ohne Ordner wird ersetzt statt ergänzt
			// (c2407f6d27) - hier geht es um den Wechsel aus einem Ordner.
			parseUrlQueryStub.returns({dir: '/'});
		});
		it('pushes the state to the URL when current app changed directory', function() {
			$('#app-content-view').trigger(new $.Event('changeDirectory', {dir: 'sub dir'}));
			expect(pushStateStub.calledOnce).toEqual(true);
			var params = OC.parseQueryString(pushStateStub.getCall(0).args[0]);
			expect(params.dir).toEqual('sub dir');
			expect(params.view).not.toBeDefined();

			$('li[data-id=other]>a').click();
			fakeServer.respond();
			pushStateStub.reset();

			$('#app-content-view').trigger(new $.Event('changeDirectory', {dir: 'sub dir'}));
			expect(pushStateStub.calledOnce).toEqual(true);
			params = OC.parseQueryString(pushStateStub.getCall(0).args[0]);
			expect(params.dir).toEqual('sub dir');
			expect(params.view).toEqual('other');
		});
		it('replaces the state when the address has no folder yet', function() {
			parseUrlQueryStub.returns({});
			$('#app-content-view').trigger(new $.Event('changeDirectory', {dir: 'sub dir'}));
			expect(pushStateStub.notCalled).toEqual(true);
			expect(replaceStateStub.calledOnce).toEqual(true);
			var params = OC.parseQueryString(replaceStateStub.getCall(0).args[0]);
			expect(params.dir).toEqual('sub dir');
		});
		it('replaces the state to the URL when fileid is known', function() {
			$('#app-content-view').trigger(new $.Event('changeDirectory', {dir: 'sub dir'}));
			expect(pushStateStub.calledOnce).toEqual(true);
			var params = OC.parseQueryString(pushStateStub.getCall(0).args[0]);
			expect(params.dir).toEqual('sub dir');
			expect(params.view).not.toBeDefined();
			expect(replaceStateStub.notCalled).toEqual(true);

			parseUrlQueryStub.returns({dir: 'sub dir'});

			$('#app-content-view').trigger(new $.Event('afterChangeDirectory', {dir: 'sub dir', fileId: 123}));

			expect(pushStateStub.calledOnce).toEqual(true);
			expect(replaceStateStub.calledOnce).toEqual(true);
			params = OC.parseQueryString(replaceStateStub.getCall(0).args[0]);
			expect(params.dir).toEqual('sub dir');
			expect(params.view).not.toBeDefined();
			expect(params.fileid).toEqual('123');
		});
		describe('onpopstate', function() {
			var showHandlerFiles, showHandlerOther, hideHandlerFiles, hideHandlerOther;

			beforeEach(function() {
				showHandlerFiles = sinon.stub();
				showHandlerOther = sinon.stub();
				hideHandlerFiles = sinon.stub();
				hideHandlerOther = sinon.stub();
				OCA.Files.registerView('files', {show: showHandlerFiles, hide: hideHandlerFiles}, '.appspec');
				OCA.Files.registerView('other', {show: showHandlerOther, hide: hideHandlerOther}, '.appspec');
			});
			afterEach(function() {
				OCA.Files.unregisterView('.appspec');
			});
			it('sends "urlChanged" event to current app', function() {
				var handler = sinon.stub();
				$('#app-content-view').on('urlChanged', handler);
				App._onPopState({view: 'files', dir: '/somedir'});
				expect(handler.calledOnce).toEqual(true);
				expect(handler.getCall(0).args[0].view).toEqual('files');
				expect(handler.getCall(0).args[0].dir).toEqual('/somedir');
			});
			it('sends "show" event to current app and sets navigation', function() {
				App._onPopState({view: 'other', dir: '/somedir'});
				// das Markup der Ansicht kommt erst vom Server
				expect(showHandlerOther.notCalled).toEqual(true);
				fakeServer.respond();
				expect(showHandlerFiles.notCalled).toEqual(true);
				expect(hideHandlerFiles.calledOnce).toEqual(true);
				expect(showHandlerOther.calledOnce).toEqual(true);
				expect(hideHandlerOther.notCalled).toEqual(true);
				expect($('#app-content-view').attr('data-view')).toEqual('other');
				expect($('#app-content-view .view-other').length).toEqual(1);

				showHandlerFiles.reset();
				showHandlerOther.reset();
				hideHandlerFiles.reset();
				hideHandlerOther.reset();

				App._onPopState({view: 'files', dir: '/somedir'});
				fakeServer.respond();
				expect(showHandlerFiles.calledOnce).toEqual(true);
				expect(hideHandlerFiles.notCalled).toEqual(true);
				expect(showHandlerOther.notCalled).toEqual(true);
				expect(hideHandlerOther.calledOnce).toEqual(true);

				expect(App.navigation.getActiveItem()).toEqual('files');
				expect($('#app-content-view').attr('data-view')).toEqual('files');
			});
			it('does not send "show" or "hide" event to current app when already visible', function() {
				App._onPopState({view: 'files', dir: '/somedir'});
				expect(showHandlerFiles.notCalled).toEqual(true);
				expect(hideHandlerFiles.notCalled).toEqual(true);
			});
			it('state defaults to files app with root dir', function() {
				var handler = sinon.stub();
				parseUrlQueryStub.returns({});
				$('#app-content-view').on('urlChanged', handler);
				App._onPopState();
				expect(handler.calledOnce).toEqual(true);
				expect(handler.getCall(0).args[0].view).toEqual('files');
				expect(handler.getCall(0).args[0].dir).toEqual('/');
			});
			it('activates files app if invalid view is passed', function() {
				App._onPopState({view: 'invalid', dir: '/somedir'});

				expect(App.navigation.getActiveItem()).toEqual('files');
				expect($('#app-content-view').attr('data-view')).toEqual('files');
			});
		});
		describe('navigation', function() {
			it('switches the navigation item and the view when onpopstate', function() {
				App._onPopState({view: 'other', dir: '/somedir'});
				fakeServer.respond();
				expect(App.navigation.getActiveItem()).toEqual('other');
				expect($('#app-content-view').attr('data-view')).toEqual('other');
				expect($('li[data-id=files]').hasClass('active')).toEqual(false);
				expect($('li[data-id=other]').hasClass('active')).toEqual(true);
				expect($('li[data-id=other]>a').attr('aria-current')).toEqual('page');

				App._onPopState({view: 'files', dir: '/somedir'});
				fakeServer.respond();

				expect(App.navigation.getActiveItem()).toEqual('files');
				expect($('#app-content-view').attr('data-view')).toEqual('files');
				expect($('li[data-id=files]').hasClass('active')).toEqual(true);
				expect($('li[data-id=other]').hasClass('active')).toEqual(false);
				expect($('li[data-id=other]>a').attr('aria-current')).not.toBeDefined();
			});
			it('clicking on navigation switches the view', function() {
				$('li[data-id=other]>a').click();
				fakeServer.respond();
				expect(App.navigation.getActiveItem()).toEqual('other');
				expect($('#app-content-view').attr('data-view')).toEqual('other');
				expect($('li[data-id=files]').hasClass('active')).toEqual(false);
				expect($('li[data-id=other]').hasClass('active')).toEqual(true);

				$('li[data-id=files]>a').click();
				fakeServer.respond();
				expect(App.navigation.getActiveItem()).toEqual('files');
				expect($('#app-content-view').attr('data-view')).toEqual('files');
				expect($('li[data-id=files]').hasClass('active')).toEqual(true);
				expect($('li[data-id=other]').hasClass('active')).toEqual(false);
			});
			it('clicking on navigation sends "show" and "urlChanged" event', function() {
				var handler = sinon.stub();
				var showHandler = sinon.stub();
				$('#app-content-view').on('urlChanged', handler);
				OCA.Files.registerView('other', {show: showHandler}, '.appspec');
				$('li[data-id=other]>a').click();
				fakeServer.respond();
				expect(handler.calledOnce).toEqual(true);
				expect(handler.getCall(0).args[0].view).toEqual('other');
				expect(handler.getCall(0).args[0].dir).toEqual('/');
				expect(showHandler.calledOnce).toEqual(true);
				OCA.Files.unregisterView('.appspec');
			});
			it('clicking on activate navigation only sends "urlChanged" event', function() {
				var handler = sinon.stub();
				var showHandler = sinon.stub();
				$('#app-content-view').on('urlChanged', handler);
				OCA.Files.registerView('files', {show: showHandler}, '.appspec');
				$('li[data-id=files]>a').click();
				expect(handler.calledOnce).toEqual(true);
				expect(handler.getCall(0).args[0].view).toEqual('files');
				expect(handler.getCall(0).args[0].dir).toEqual('/');
				expect(showHandler.notCalled).toEqual(true);
				OCA.Files.unregisterView('.appspec');
			});
			it('clicking on the active item after a switch to a cached view sends "urlChanged"', function() {
				// Beim zweiten Besuch liegt das Markup von "other" schon vor,
				// der Wechsel läuft synchron durch. Danach muss der Klick auf
				// den angewählten Eintrag wieder in dessen Wurzel führen.
				$('li[data-id=other]>a').click();
				fakeServer.respond();
				$('li[data-id=files]>a').click();
				fakeServer.respond();
				$('li[data-id=other]>a').click();
				expect($('#app-content-view').attr('data-view')).toEqual('other');

				var handler = sinon.stub();
				$('#app-content-view').on('urlChanged', handler);
				$('li[data-id=other]>a').click();
				expect(handler.calledOnce).toEqual(true);
				expect(handler.getCall(0).args[0].view).toEqual('other');
				expect(handler.getCall(0).args[0].dir).toEqual('/');
			});
		});
		describe('viewer mode', function() {
			it('toggles the sidebar when viewer mode is enabled', function() {
				$('#app-content-view').trigger(
					new $.Event('changeViewerMode', {viewerModeEnabled: true}
				));
				expect($('#app-navigation').hasClass('hidden')).toEqual(true);
				expect($('.app-files').hasClass('viewer-mode no-sidebar')).toEqual(true);

				$('#app-content-view').trigger(
					new $.Event('changeViewerMode', {viewerModeEnabled: false}
				));

				expect($('#app-navigation').hasClass('hidden')).toEqual(false);
				expect($('.app-files').hasClass('viewer-mode no-sidebar')).toEqual(false);
			});
		});
	});
});
