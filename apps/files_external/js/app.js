/*
 * Copyright (c) 2014 Vincent Petry <pvince81@owncloud.com>
 *
 * This file is licensed under the Affero General Public License version 3
 * or later.
 *
 * See the COPYING-README file.
 *
 */

if (!OCA.External) {
	/**
	 * @namespace
	 */
	OCA.External = {};
}
/**
 * @namespace
 */
OCA.External.App = {

	fileList: null,

	initList: function($el) {
		if (this.fileList) {
			return this.fileList;
		}

		this.fileList = new OCA.External.FileList(
			$el,
			{
				fileActions: this._createFileActions()
			}
		);

		this._extendFileList(this.fileList);
		this.fileList.appName = t('files_external', 'External storage');
		return this.fileList;
	},

	/**
	 * Baut die Liste ab. Nicht nur leeren: der Behaelter wird beim Wechsel
	 * neu aufgebaut, eine ueberlebende Liste haengte danach an Markup, das
	 * nicht mehr im Dokument steht.
	 */
	removeList: function() {
		if (this.fileList) {
			this.fileList.destroy();
			this.fileList = null;
		}
	},

	_createFileActions: function() {
		// inherit file actions from the files app
		var fileActions = new OCA.Files.FileActions();
		fileActions.registerDefaultActions();

		// when the user clicks on a folder, redirect to the corresponding
		// folder in the files app instead of opening it directly
		fileActions.register('dir', 'Open', OC.PERMISSION_READ, '', function (filename, context) {
			// Der Wechsel baut die Zielansicht erst auf - ihre Dateiliste
			// gibt es also erst, wenn das Versprechen eingeloest ist.
			var pfad = OC.joinPaths(context.$file.attr('data-path'), filename);
			OCA.Files.App.setActiveView('files', {silent: true}).then(function() {
				OCA.Files.App.fileList.changeDirectory(pfad, true, true);
			});
		});
		fileActions.setDefault('dir', 'Open');
		return fileActions;
	},

	_extendFileList: function(fileList) {
		// remove size column from summary
		fileList.fileSummary.$el.find('.filesize').remove();
	}
};

$(document).ready(function() {
	OCA.Files.registerView('extstoragemounts', {
		show: function($el) { OCA.External.App.initList($el); },
		hide: function() { OCA.External.App.removeList(); }
	}, '.app-external');

	/* Status Manager */
	if ($('#filesApp').val()) {

		// Der Ansichtsbehaelter ueberlebt den Wechsel, sein Inhalt nicht -
		// deshalb haengt die Bindung an ihm und fragt, welche Ansicht er
		// gerade traegt. Nur "Alle Dateien" und "Externer Speicher" fuehren
		// Einhaengepunkte, deren Erreichbarkeit hier nachgeprueft wird.
		var MIT_EINHAENGEPUNKTEN = ['files', 'extstoragemounts'];
		var nurMitEinhaengepunkten = function(fn) {
			return function(e) {
				if (MIT_EINHAENGEPUNKTEN.indexOf($(this).attr('data-view')) === -1) {
					return;
				}
				fn.call(this, e);
			};
		};

		$('#app-content-view')
			.on('changeDirectory', nurMitEinhaengepunkten(function(e){
				if (e.dir === '/') {
					var mount_point = e.previousDir.split('/', 2)[1];
					// Every time that we return to / root folder from a mountpoint, mount_point status is rechecked
					OCA.External.StatusManager.getMountPointList(function() {
						OCA.External.StatusManager.recheckConnectivityForMount([mount_point], true);
					});
				}
			}))
			.on('fileActionsReady', nurMitEinhaengepunkten(function(e){
				if ($.isArray(e.$files)) {
					if (OCA.External.StatusManager.mountStatus === null ||
							OCA.External.StatusManager.mountPointList === null ||
							_.size(OCA.External.StatusManager.mountStatus) !== _.size(OCA.External.StatusManager.mountPointList)) {
						// Will be the very first check when the files view will be loaded
						OCA.External.StatusManager.launchFullConnectivityCheckOneByOne();
					} else {
						// When we change between general files view and external files view
						OCA.External.StatusManager.getMountPointList(function(){
							var fileNames = [];
							$.each(e.$files, function(key, value){
								fileNames.push(value.attr('data-file'));
							});
							// Recheck if launched but work from cache
							OCA.External.StatusManager.recheckConnectivityForMount(fileNames, false);
						});
					}
				}
			}));
	}
	/* End Status Manager */
});
