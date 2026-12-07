/*
 * Copyright (c) 2014
 *
 * @author Vincent Petry
 * @copyright Copyright (c) 2014 Vincent Petry <pvince81@owncloud.com>
 *
 * This file is licensed under the Affero General Public License version 3
 * or later.
 *
 * See the COPYING-README file.
 *
 */

/* global dragOptions, folderDropOptions, OC */
(function() {

	if (!OCA.Files) {
		/**
		 * Namespace for the files app
		 * @namespace OCA.Files
		 */
		OCA.Files = {};
	}

	/**
	 * @namespace OCA.Files.App
	 */
	OCA.Files.App = {
		/**
		 * Navigation control
		 *
		 * @member {OCA.Files.Navigation}
		 */
		navigation: null,

		/**
		 * File list for the "All files" section.
		 *
		 * @member {OCA.Files.FileList}
		 */
		fileList: null,

		/**
		 * Backbone model for storing files preferences
		 */
		_filesConfig: null,

		/**
		 * Observer for overlay media viewers that do not emit changeViewerMode.
		 */
		_viewerObserver: null,

		/**
		 * Initializes the files app
		 */
		initialize: function() {
			this.navigation = new OCA.Files.Navigation($('#app-navigation'));
			var showHidden = $('#showHiddenFiles').val() === "1";
			if ($('#fileNotFound').val() === "1") {
				OC.Notification.show(t('files', 'File could not be found'), {type: 'error'});
			}

			this._filesConfig = new OC.Backbone.Model({
				showhidden: showHidden,
				// Detailleiste angeheftet (je Benutzer, filelist.js _detailsAngeheftet)
				detailspinned: $('#detailsPinned').val() === '1'
			});

			var urlParams = OC.Util.History.parseUrlQuery();
			// Die Parameter des ERSTEN Aufrufs festhalten. _onPopState weiter
			// unten schreibt die Adresse neu (dir und fileid bleiben, der Rest
			// faellt weg); _buildFileList laeuft danach und las bis dahin eine
			// bereits bereinigte Adresse. scrollto, details und openfile kamen
			// deshalb nie an: gemessen lieferte parseUrlQuery() dort nur noch
			// {dir}. Die Markierung nach einem Sprung entstand allein ueber
			// fileid, das Rollen zur Datei und das Oeffnen gar nicht.
			this._startParams = urlParams;

			this._onActionsUpdated = _.bind(this._onActionsUpdated, this);
			OCA.Files.fileActions.on('setDefault.app-files', this._onActionsUpdated);
			OCA.Files.fileActions.on('registerAction.app-files', this._onActionsUpdated);
			window.FileActions.on('setDefault.app-files', this._onActionsUpdated);
			window.FileActions.on('registerAction.app-files', this._onActionsUpdated);

			this.files = OCA.Files.Files;

			// "Alle Dateien" ist eine Ansicht wie jede andere: sie entsteht,
			// wenn ihr Behälter gezeigt wird, und fällt beim Wechsel wieder
			// weg. Es gibt nur EINEN Behälter - eine Liste, die ihn über den
			// Wechsel hinaus festhielte, hängte an fremdem Markup.
			OCA.Files.registerView('files', {
				show: _.bind(this._buildFileList, this),
				hide: _.bind(this._destroyFileList, this)
			}, '.app-files');

			this.files.initialize();

			OC.Plugins.attach('OCA.Files.App', this);

			this._setupEvents();
			this._setupViewerObserver();
			// trigger URL change event handlers
			this._onPopState(urlParams);

		},

		/**
		 * Baut die Dateiliste der Ansicht "Alle Dateien" auf.
		 *
		 * @param $el Ansichtsbehälter
		 * @return {OCA.Files.FileList}
		 */
		_buildFileList: function($el) {
			// Wie in den übrigen Ansichten: steht die Liste schon, bleibt sie
			// stehen. Ein zweites 'show' derselben Ansicht darf keine zweite
			// Liste über dasselbe Markup legen.
			//
			// "Steht die Liste" heißt aber: sie hängt an dem Markup, das
			// gerade im Behälter steht. Der Behälter selbst taugt nicht als
			// Probe - er bleibt beim Wechsel derselbe. Seine Tabelle nicht: die
			// kommt mit dem Markup der Ansicht und geht mit ihm. Eine Liste,
			// deren Tabelle nicht mehr im Dokument hängt, ist unbrauchbar; sie
			// hier zurückzugeben hieße, dem Nutzer eine leere Karte ohne
			// Leermeldung hinzustellen, die auch kein Warten mehr heilt.
			if (this.fileList) {
				if (this.fileList.isAttached()) {
					return this.fileList;
				}
				this._destroyFileList();
			}
			// Einmalig: die gemerkten Werte des ersten Aufrufs. Beim naechsten
			// Ansichtswechsel darf der Sprung sich nicht wiederholen.
			var urlParams = this._startParams || OC.Util.History.parseUrlQuery();
			this._startParams = null;
			var fileActions = new OCA.Files.FileActions();
			// default actions
			fileActions.registerDefaultActions();
			// legacy actions
			fileActions.merge(window.FileActions);
			// regular actions
			fileActions.merge(OCA.Files.fileActions);

			// TODO: ideally these should be in a separate class / app (the embedded "all files" app)
			this.fileList = new OCA.Files.FileList(
				$el, {
					dragOptions: dragOptions,
					folderDropOptions: folderDropOptions,
					fileActions: fileActions,
					allowLegacyActions: true,
					scrollTo: urlParams.scrollto,
					// openfile=<name>: nach dem Sprung die Standardaktion
					// ausloesen (siehe FileList#openFileByName). Die Startseite
					// haengt den Wert an, wenn dort "Oeffnen" gewaehlt wurde.
					openFile: urlParams.openfile,
					// back=<name>: wohin nach dem Schliessen des Betrachters.
					zurueck: urlParams.back,
					// fid=<Kennung>: die Datei, die scrollto/openfile meinen. Liegt
					// sie nicht mehr in diesem Ordner, findet der Server sie darüber.
					fileRef: urlParams.fid,
					detailTabId: urlParams.details,
					filesClient: OC.Files.getClient(),
					sorting: {
						mode: $('#defaultFileSorting').val(),
						direction: $('#defaultFileSortingDirection').val()
					},
					config: this._filesConfig,
					enableUpload: true,
					maxChunkSize: OC.appConfig.files && OC.appConfig.files.max_chunk_size,
					uploadStallTimeout: OC.appConfig.files && OC.appConfig.files.upload_stall_timeout,
					uploadStallRetries: OC.appConfig.files && OC.appConfig.files.upload_stall_retries
				}
			);

			// for backward compatibility, the global FileList will
			// refer to the one of the "files" view
			window.FileList = this.fileList;
			return this.fileList;
		},

		/**
		 * Baut die Dateiliste der Ansicht "Alle Dateien" ab.
		 */
		_destroyFileList: function() {
			if (!this.fileList) {
				return;
			}
			this.fileList.destroy();
			this.fileList = null;
			window.FileList = null;
		},

		/**
		 * Destroy the app
		 */
		destroy: function() {
			this.navigation = null;
			this._destroyFileList();
			this.files = null;
			OCA.Files.fileActions.off('setDefault.app-files', this._onActionsUpdated);
			OCA.Files.fileActions.off('registerAction.app-files', this._onActionsUpdated);
			window.FileActions.off('setDefault.app-files', this._onActionsUpdated);
			window.FileActions.off('registerAction.app-files', this._onActionsUpdated);
			if (this._viewerObserver) {
				this._viewerObserver.disconnect();
				this._viewerObserver = null;
			}
			$('body').removeClass('oco-files-media-viewer-open oco-files-viewer-mode');
		},

		_onActionsUpdated: function(ev, newAction) {
			// Zwischen zwei Ansichten gibt es keine Dateiliste, an die etwas
			// weiterzureichen wäre - die nächste holt sich die Aktionen beim
			// Aufbau selbst.
			if (!this.fileList) {
				return;
			}
			// forward new action to the file list
			if (ev.action) {
				this.fileList.fileActions.registerAction(ev.action);
			} else if (ev.defaultAction) {
				this.fileList.fileActions.setDefault(
					ev.defaultAction.mime,
					ev.defaultAction.name
				);
			}
		},

		/**
		 * Returns the container of the currently visible app.
		 *
		 * @return app container
		 */
		getCurrentAppContainer: function() {
			return this.navigation.getActiveContainer();
		},

		/**
		 * Sets the currently active view
		 *
		 * Das Versprechen wird durchgereicht: der Wechsel kann einen Serverweg
		 * brauchen, und die Aufrufer (etwa "Ordner öffnen" aus einer anderen
		 * Ansicht) arbeiten anschließend mit der Dateiliste, die es erst nach
		 * dem Aufbau gibt. Kommt die Ansicht nicht zustande, wird das
		 * Versprechen abgelehnt - der Erfolgszweig darf dann nicht laufen, denn
		 * die Liste, mit der er arbeiten will, gibt es nicht.
		 *
		 * @param viewId view id
		 * @return jQuery.Promise
		 */
		setActiveView: function(viewId, options) {
			return this.navigation.setActiveItem(viewId, options);
		},

		/**
		 * Returns the view id of the currently active view
		 * @return view id
		 */
		getActiveView: function() {
			return this.navigation.getActiveItem();
		},

		/**
		 *
		 * @returns {Backbone.Model}
		 */
		getFilesConfig: function() {
			return this._filesConfig;
		},

		/**
		 * Setup events based on URL changes
		 */
		_setupEvents: function() {
			OC.Util.History.addOnPopStateHandler(_.bind(this._onPopState, this));

			// detect when app changed their current directory
			$('#app-content').delegate('>div', 'changeDirectory', _.bind(this._onDirectoryChanged, this));
			$('#app-content').delegate('>div', 'afterChangeDirectory', _.bind(this._onAfterDirectoryChanged, this));
			$('#app-content').delegate('>div', 'changeViewerMode', _.bind(this._onChangeViewerMode, this));

			$('#app-navigation').on('itemChanged', _.bind(this._onNavigationChanged, this));
		},

		_setupViewerObserver: function() {
			var updateViewerState = function() {
				$('body').toggleClass('oco-files-media-viewer-open', $('.viewer').length > 0);
			};

			updateViewerState();
			if (!window.MutationObserver) {
				return;
			}

			this._viewerObserver = new window.MutationObserver(updateViewerState);
			this._viewerObserver.observe(document.body, {
				childList: true,
				subtree: true
			});
		},

		/**
		 * Event handler for when the current navigation item has changed
		 */
		_onNavigationChanged: function(e) {
			var params;
			if (e && e.itemId) {
				params = {
					view: e.itemId,
					dir: '/',
					force: true
				};
				this._changeUrl(params.view, params.dir);
				OC.Apps.hideAppSidebar($('.detailsView'));
				this.navigation.getActiveContainer().trigger(new $.Event('urlChanged', params));
			}
		},

		/**
		 * Event handler for when an app notified that its directory changed
		 */
		_onDirectoryChanged: function(e) {
			if (e.dir) {
				this._changeUrl(this.navigation.getActiveItem(), e.dir, e.fileId);
			}
		},

		/**
		 * Event handler for when an app notified that its directory changed
		 */
		_onAfterDirectoryChanged: function(e) {
			if (e.dir && e.fileId) {
				this._changeUrl(this.navigation.getActiveItem(), e.dir, e.fileId);
			}
		},

		/**
		 * Event handler for when an app notifies that it needs space
		 * for viewer mode.
		 */
		_onChangeViewerMode: function(e) {
			var state = !!e.viewerModeEnabled;
			if (e.viewerModeEnabled) {
				OC.Apps.hideAppSidebar($('.detailsView'));
			}
			$('#app-navigation').toggleClass('hidden', state);
			$('.app-files').toggleClass('viewer-mode no-sidebar', state);
			$('body').toggleClass('oco-files-viewer-mode', state);
			$(document).resize();
		},

		/**
		 * Event handler for when the URL changed
		 */
		_onPopState: function(params) {
			var self = this;
			params = _.extend({
				dir: '/',
				view: 'files'
			}, params);
			if (!this.navigation.itemExists(params.view)) {
				params.view = 'files';
			}
			// Der Wechsel kann einen Serverweg brauchen: das Markup der Ansicht
			// liegt erst im Behälter, wenn das Versprechen eingelöst ist.
			// Vorher gibt es nichts, worauf 'urlChanged' wirken könnte.
			//
			// "silent" heißt hier: kein 'itemChanged', also kein neuer Eintrag
			// in der Adresszeile - beim Zurückblättern wäre das falsch. Das
			// 'show' der Ansicht feuert die Navigation selbst; es hier von Hand
			// nachzuschieben hieße, den Lebenslauf des Behälters an zwei
			// Stellen zu führen.
			//
			// Nur der Erfolgsfall ist besetzt: kam die Ansicht nicht zustande -
			// weil ihr Markup fehlschlug oder weil weitergeklickt wurde -, steht
			// eine andere im Behälter. Ihr das Verzeichnis aus DIESER Adresse zu
			// schicken, führte sie in ein fremdes Verzeichnis.
			this.navigation.setActiveItem(params.view, {silent: true}).then(function() {
				self.navigation.getActiveContainer().trigger(new $.Event('urlChanged', params));
			});
		},

		/**
		 * Encode URL params into a string, except for the "dir" attribute
		 * that gets encoded as path where "/" is not encoded
		 *
		 * @param {Object.<string>} params
		 * @return {string} encoded params
		 */
		_makeUrlParams: function(params) {
			var dir = params.dir;
			delete params.dir;
			return 'dir=' + OC.encodePath(dir) + '&' + OC.buildQueryString(params);
		},

		/**
		 * Change the URL to point to the given dir and view
		 */
		_changeUrl: function(view, dir, fileId) {
			var params = {dir: dir};
			if (view !== 'files') {
				params.view = view;
			} else if (fileId) {
				params.fileid = fileId;
			}
			var currentParams = OC.Util.History.parseUrlQuery();
			// Ersetzen statt anfügen, wenn sich der Ort nicht ändert (nur die
			// fileid oder gar nichts) oder die Adresse noch keinen Ordner
			// trägt: das ist der erste Aufbau von /apps/files/ (Suche aus der
			// Kopfleiste, „Alle Dateien“ auf Start). Vorher entstand dabei ein
			// zweiter Eintrag, und erst das zweite Zurück erreichte Start.
			if (currentParams.dir === undefined
				|| (currentParams.dir === params.dir && currentParams.view === params.view)) {
				OC.Util.History.replaceState(this._makeUrlParams(params));
			} else {
				OC.Util.History.pushState(this._makeUrlParams(params));
			}
		}
	};
})();

$(document).ready(function() {
	// wait for other apps/extensions to register their event handlers and file actions
	// in the "ready" clause
	_.defer(function() {
		OCA.Files.App.initialize();
	});
});
