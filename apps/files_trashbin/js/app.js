/*
 * Copyright (c) 2014
 *
 * This file is licensed under the Affero General Public License version 3
 * or later.
 *
 * See the COPYING-README file.
 *
 */

/**
 * @namespace OCA.Trashbin
 */
OCA.Trashbin = {};
/**
 * @namespace OCA.Trashbin.App
 */
OCA.Trashbin.App = {
	fileList: null,

	/**
	 * Baut die Liste des Papierkorbs auf.
	 *
	 * Bei JEDEM Zeigen, nicht nur beim ersten: der Ansichtsbehaelter wird beim
	 * Wechsel geleert und neu gefuellt, eine ueberlebende Liste haengte danach
	 * an Markup, das nicht mehr im Dokument steht.
	 *
	 * @param $el Ansichtsbehaelter
	 */
	initialize: function($el) {
		if (this.fileList) {
			return;
		}
		var urlParams = OC.Util.History.parseUrlQuery();
		this.fileList = new OCA.Trashbin.FileList(
			$el, {
				fileActions: this._createFileActions(),
				detailsViewEnabled: false,
				scrollTo: urlParams.scrollto,
				config: OCA.Files.App.getFilesConfig()
			}
		);
	},

	/**
	 * Baut die Liste des Papierkorbs ab.
	 */
	destroy: function() {
		if (this.fileList) {
			this.fileList.destroy();
			this.fileList = null;
		}
	},

	_createFileActions: function() {
		var fileActions = new OCA.Files.FileActions();
		fileActions.register('dir', 'Open', OC.PERMISSION_READ, '', function (filename, context) {
			var dir = context.fileList.getCurrentDirectory();
			context.fileList.changeDirectory(OC.joinPaths(dir, filename));
		});

		fileActions.setDefault('dir', 'Open');

		fileActions.registerAction({
			name: 'Restore',
			displayName: t('files_trashbin', 'Restore'),
			type: OCA.Files.FileActions.TYPE_INLINE,
			mime: 'all',
			permissions: OC.PERMISSION_READ,
			iconClass: 'icon-history',
			actionHandler: function(filename, context) {
				var fileList = context.fileList;
				var tr = fileList.findFileEl(filename);
				var deleteAction = tr.children("td.date").children(".action.delete");
				deleteAction.removeClass('icon-delete').addClass('icon-loading-small');
				fileList.disableActions();
				$.post(OC.filePath('files_trashbin', 'ajax', 'undelete.php'), {
						files: JSON.stringify([filename]),
						dir: fileList.getCurrentDirectory()
					},
					_.bind(fileList._removeCallback, fileList)
				);
			}
		});

		fileActions.registerAction({
			name: 'Delete',
			// "Endgueltig loeschen", nicht "Loeschen": im Papierkorb entfernt
			// dieser Eintrag unwiederbringlich. Der richtige Wortlaut stand
			// bisher nur in render() - und render() ruft fileactions.js
			// ausschliesslich fuer TYPE_INLINE auf. Diese Aktion hat keinen
			// Typ, landet also im Zeilenmenue, und dort stand der displayName:
			// dasselbe "Loeschen" wie in der normalen Dateiliste, wo es nur in
			// den Papierkorb verschiebt.
			displayName: t('files_trashbin', 'Delete permanently'),
			mime: 'all',
			permissions: OC.PERMISSION_READ,
			iconClass: 'icon-delete',
			render: function(actionSpec, isDefault, context) {
				var $actionLink = fileActions._makeActionLink(actionSpec, context);
				$actionLink.attr('original-title', t('files_trashbin', 'Delete permanently'));
				$actionLink.children('img').attr('alt', t('files_trashbin', 'Delete permanently'));
				context.$file.find('td:last').append($actionLink);
				return $actionLink;
			},
			actionHandler: function(filename, context) {
				var fileList = context.fileList;
				$('.tipsy').remove();
				var tr = fileList.findFileEl(filename);
				var deleteAction = tr.children("td.date").children(".action.delete");
				deleteAction.removeClass('icon-delete').addClass('icon-loading-small');
				fileList.disableActions();
				$.post(OC.filePath('files_trashbin', 'ajax', 'delete.php'), {
						files: JSON.stringify([filename]),
						dir: fileList.getCurrentDirectory()
					},
					_.bind(fileList._removeCallback, fileList)
				);
			}
		});
		return fileActions;
	}
};

$(document).ready(function() {
	OCA.Files.registerView('trashbin', {
		show: function($el) { OCA.Trashbin.App.initialize($el); },
		hide: function() { OCA.Trashbin.App.destroy(); }
	}, '.app-trashbin');
});

