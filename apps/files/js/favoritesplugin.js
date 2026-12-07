/*
 * Copyright (c) 2014 Vincent Petry <pvince81@owncloud.com>
 *
 * This file is licensed under the Affero General Public License version 3
 * or later.
 *
 * See the COPYING-README file.
 *
 */

(function(OCA) {
	/**
	 * @namespace OCA.Files.FavoritesPlugin
	 *
	 * Registers the favorites file list from the files app sidebar.
	 */
	OCA.Files.FavoritesPlugin = {
		name: 'Favorites',

		/**
		 * @type OCA.Files.FavoritesFileList
		 */
		favoritesFileList: null,

		attach: function() {
			var self = this;
			OCA.Files.registerView('favorites', {
				show: function($el) {
					self.showFileList($el);
				},
				hide: function() {
					self.hideFileList();
				}
			}, '.plugin-favorites');
		},

		detach: function() {
			this.hideFileList();
			OCA.Files.fileActions.off('setDefault.plugin-favorites', this._onActionsUpdated);
			OCA.Files.fileActions.off('registerAction.plugin-favorites', this._onActionsUpdated);
			OCA.Files.unregisterView('.plugin-favorites');
		},

		showFileList: function($el) {
			if (!this.favoritesFileList) {
				this.favoritesFileList = this._createFavoritesFileList($el);
			}
			return this.favoritesFileList;
		},

		/**
		 * Baut die Liste ab. Nicht nur leeren: der Behaelter wird beim Wechsel
		 * neu aufgebaut, eine ueberlebende Liste haengte danach an Markup, das
		 * nicht mehr im Dokument steht.
		 */
		hideFileList: function() {
			if (this.favoritesFileList) {
				this.favoritesFileList.destroy();
				this.favoritesFileList = null;
			}
		},

		/**
		 * Creates the favorites file list.
		 *
		 * @param $el container for the file list
		 * @return {OCA.Files.FavoritesFileList} file list
		 */
		_createFavoritesFileList: function($el) {
			var fileActions = this._createFileActions();
			// register favorite list for sidebar section
			return new OCA.Files.FavoritesFileList(
				$el, {
					fileActions: fileActions
				}
			);
		},

		_createFileActions: function() {
			// inherit file actions from the files app
			var fileActions = new OCA.Files.FileActions();
			// note: not merging the legacy actions because legacy apps are not
			// compatible with the sharing overview and need to be adapted first
			fileActions.registerDefaultActions();
			fileActions.merge(OCA.Files.fileActions);

			if (!this._globalActionsInitialized) {
				// in case actions are registered later
				this._onActionsUpdated = _.bind(this._onActionsUpdated, this);
				OCA.Files.fileActions.on('setDefault.plugin-favorites', this._onActionsUpdated);
				OCA.Files.fileActions.on('registerAction.plugin-favorites', this._onActionsUpdated);
				this._globalActionsInitialized = true;
			}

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

		_onActionsUpdated: function(ev) {
			if (ev.action) {
				this.favoritesFileList.fileActions.registerAction(ev.action);
			} else if (ev.defaultAction) {
				this.favoritesFileList.fileActions.setDefault(
					ev.defaultAction.mime,
					ev.defaultAction.name
				);
			}
		}
	};

})(OCA);

OC.Plugins.register('OCA.Files.App', OCA.Files.FavoritesPlugin);

