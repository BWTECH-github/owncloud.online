/*
 * Copyright (c) 2014
 *
 * This file is licensed under the Affero General Public License version 3
 * or later.
 *
 * See the COPYING-README file.
 *
 */
(function() {
	var DELETED_REGEXP = new RegExp(/^(.+)\.d[0-9]+$/);

	/**
	 * Convert a file name in the format filename.d12345 to the real file name.
	 * This will use basename.
	 * The name will not be changed if it has no ".d12345" suffix.
	 * @param {String} name file name
	 * @return {String} converted file name
	 */
	function getDeletedFileName(name) {
		name = OC.basename(name);
		var match = DELETED_REGEXP.exec(name);
		if (match && match.length > 1) {
			name = match[1];
		}
		return name;
	}

	/**
	 * @class OCA.Trashbin.FileList
	 * @augments OCA.Files.FileList
	 * @classdesc List of deleted files
	 *
	 * @param $el container element with existing markup for the #controls
	 * and a table
	 * @param [options] map of options
	 */
	var FileList = function($el, options) {
		this.initialize($el, options);
	};
	FileList.prototype = _.extend({}, OCA.Files.FileList.prototype,
		/** @lends OCA.Trashbin.FileList.prototype */ {
		id: 'trashbin',
		appName: t('files_trashbin', 'Deleted files'),

		/**
		 * @private
		 */
		initialize: function() {
			var result = OCA.Files.FileList.prototype.initialize.apply(this, arguments);
			// Die Löschfrist in Tagen steht am Kopf der Spalte, die der Server
			// gerendert hat (templates/index.php). Fehlt die Spalte, gibt es
			// keine feste Frist ('auto'/'disabled') - dann bekommt auch die
			// Zeile keine Zelle. Eine Quelle für beides: Kopf und Zeile können
			// nicht verschieden viele Spalten haben.
			this._retentionDays = parseInt(
				this.$el.find('#filestable thead th.oco-col-left').attr('data-retention'), 10) || 0;
			// Delegiert im Namensraum der Oberklasse binden, damit destroy() der
			// Oberklasse die Bindung mit abräumt.
			this.$el.on('click' + this._eventNamespace, '.undelete', _.bind(this._onClickRestoreSelected, this));

			this.setSort('mtime', 'desc');
			/**
			 * Override crumb making to add "Deleted Files" entry
			 * and convert files with ".d" extensions to a more
			 * user friendly name.
			 */
			this.breadcrumb._makeCrumbs = function() {
				var parts = OCA.Files.BreadCrumb.prototype._makeCrumbs.apply(this, arguments);
				for (var i = 1; i < parts.length; i++) {
					parts[i].name = getDeletedFileName(parts[i].name);
				}
				return parts;
			};

			OC.Plugins.attach('OCA.Trashbin.FileList', this);
			return result;
		},

		/**
		 * Meldet die eigene Plugin-Registrierung ab und übergibt an die
		 * Oberklasse.
		 */
		destroy: function() {
			OC.Plugins.detach('OCA.Trashbin.FileList', this);

			OCA.Files.FileList.prototype.destroy.apply(this, arguments);
		},

		/**
		 * Override to only return read permissions
		 */
		getDirectoryPermissions: function() {
			return OC.PERMISSION_READ | OC.PERMISSION_DELETE;
		},

		_setCurrentDir: function(targetDir) {
			OCA.Files.FileList.prototype._setCurrentDir.apply(this, arguments);

			var baseDir = OC.basename(targetDir);
			if (baseDir !== '') {
				this.setPageTitle(getDeletedFileName(baseDir));
			}
		},

		/**
		 * Die Löschfrist der Instanz in Tagen, 0 wenn es keine feste gibt.
		 * Siehe initialize().
		 * @type int
		 */
		_retentionDays: 0,

		/**
		 * Die Zeile des Papierkorbs.
		 *
		 * Sie trägt zwei Spalten mehr als die der Dateiliste: den Ort, aus dem
		 * der Eintrag stammt, und die Zeit bis zur endgültigen Löschung. Beide
		 * entstehen HIER, beim Bau der Zeile - vorher hängte ein Beobachter in
		 * core/js/owncloud-online-screens.js sie nachträglich an, und bis er
		 * zuschlug stand jede Zelle eine Spalte zu weit links.
		 *
		 * Eine Größe zeigt der Papierkorb nicht: sie ist für einen gelöschten
		 * Eintrag ohne Belang, und elementToFile nimmt sie ohnehin wieder aus
		 * dem Datensatz. Die Oberklasse baut die Zelle trotzdem - sie kennt keine
		 * Liste der gewünschten Spalten, sondern schreibt Name, Größe und Zeit
		 * fest hintereinander. Deshalb fällt die Zelle hier wieder weg.
		 */
		_createRow: function(fileData) {
			var $tr = OCA.Files.FileList.prototype._createRow.apply(this, arguments);
			$tr.find('td.filesize').remove();

			// Beide Zellen VOR die Zeitspalte. Die Zeitspalte bleibt damit die
			// letzte, und darauf baut die Aktion "endgültig löschen" auf: sie hängt
			// ihren Knopf an context.$file.find('td:last') (js/app.js).
			var $date = $tr.children('td.date');
			$date.before(this._createOriginCell(fileData));
			var mtime = parseInt($tr.attr('data-mtime'), 10);
			if (this._retentionDays > 0) {
				$date.before(this._createExpiryCell(mtime));
			}
			// Gleichnamige Dateien bekommen jede ihre eigene Löschsekunde, auch
			// eine, die erst noch kommt. „In einer Stunde“ gelöscht ist keine.
			var now = new Date().getTime();
			if (mtime > now) {
				$date.find('.modified').text(OC.Util.relativeModifiedDate(now));
			}
			return $tr;
		},

		/**
		 * Die Zelle "Ursprünglicher Ort".
		 *
		 * Der Ort steht im Datensatz: ajax/list.php liefert zu jedem Eintrag
		 * 'extraData' - den vollständigen Pfad, unter dem der Eintrag vor dem
		 * Löschen lag. Helper::getTrashFiles liest ihn aus der Spalte `location`
		 * von oc_files_trash. Der Ordner ist alles davor.
		 *
		 * Innerhalb eines gelöschten Ordners kennt der Server den Ort nicht: in
		 * der Tabelle steht nur der Ordner selbst, nicht sein Inhalt. Dann bleibt
		 * die Zelle leer - lieber keine Angabe als eine erfundene.
		 *
		 * @param {Object} fileData Datensatz der Zeile
		 * @return {jQuery} die Zelle
		 */
		_createOriginCell: function(fileData) {
			var $td = $('<td></td>').addClass('oco-col-origin');
			var folder = this._originFolder(fileData.extraData);
			if (folder) {
				// Ein langer Pfad wird in der Spalte abgeschnitten (das Blatt setzt
				// text-overflow); der Titel nennt ihn vollständig.
				$td.text(folder).attr('title', folder);
			}
			return $td;
		},

		/**
		 * Der Ordner aus einem vollständigen Ursprungspfad.
		 *
		 * @param {String} path Ursprungspfad einschließlich Name
		 * @return {String} Ordner mit führendem Schrägstrich, '' wenn unbekannt
		 */
		_originFolder: function(path) {
			if (!path) {
				return '';
			}
			var cut = path.lastIndexOf('/');
			// Ohne Schrägstrich nennt der Pfad nur den Namen - der Eintrag lag dann
			// im Wurzelverzeichnis.
			var folder = cut === -1 ? '' : path.substring(0, cut);
			// Das Wurzelverzeichnis schreibt der Server als '.'; den führenden
			// Schrägstrich schneidet die Oberklasse aus extraData heraus, er kann
			// also fehlen oder dastehen.
			folder = folder.replace(/^\.(?=$|\/)/, '').replace(/^\/+/, '');
			return '/' + folder;
		},

		/**
		 * Die Zelle "Endgültig gelöscht in".
		 *
		 * Der Zeitpunkt ergibt sich aus dem Löschzeitpunkt der Zeile und der
		 * Frist am Spaltenkopf. moment ist ohnehin geladen (core/js/js.js setzt
		 * dort die Sprache des Benutzers) und formatiert die Spanne übersetzt -
		 * das erspart einen eigenen Pluraltext.
		 *
		 * Mit Vorsilbe ("in einem Monat"): sie wiederholt zwar das "in" der
		 * Überschrift, aber ohne sie stünde im Deutschen der falsche Fall da -
		 * moment liefert dann "ein Monat" statt "einem Monat".
		 *
		 * Ist der Zeitpunkt schon vorbei, steht ein Strich: die Aufräumung läuft
		 * im Hintergrund, der Eintrag kann jeden Augenblick verschwinden. Eine
		 * Spanne wäre dort in die falsche Richtung gerechnet.
		 *
		 * @param {int} deletedAt Löschzeitpunkt in Millisekunden
		 * @return {jQuery} die Zelle
		 */
		_createExpiryCell: function(deletedAt) {
			var $td = $('<td></td>').addClass('oco-col-left');
			if (!deletedAt) {
				return $td;
			}
			var expiresAt = deletedAt + this._retentionDays * 86400000;
			var days = Math.ceil((expiresAt - Date.now()) / 86400000);
			$td.text(days > 0 ? moment(expiresAt).fromNow(false) : '—');
			$td.attr('title', OC.Util.formatDate(expiresAt));
			// Unter drei Tagen wird es dringend. Das Blatt gibt der Angabe dann
			// Warnfarbe UND mehr Gewicht, damit sie nicht allein an der Farbe hängt
			// (WCAG 1.4.1).
			if (days <= 3) {
				$td.addClass('oco-col-left--soon');
			}
			return $td;
		},

		_renderRow: function(fileData, options) {
			options = options || {};
			// make a copy to avoid changing original object
			fileData = _.extend({}, fileData);
			var dir = this.getCurrentDirectory();
			var dirListing = dir !== '' && dir !== '/';
			// show deleted time as mtime
			if (fileData.mtime) {
				fileData.mtime = parseInt(fileData.mtime, 10);
			}
			if (!dirListing) {
				fileData.displayName = fileData.name;
				fileData.name = fileData.name + '.d' + Math.floor(fileData.mtime / 1000);
			}
			return OCA.Files.FileList.prototype._renderRow.call(this, fileData, options);
		},

		getAjaxUrl: function(action, params) {
			var q = '';
			if (params) {
				q = '?' + OC.buildQueryString(params);
			}
			return OC.filePath('files_trashbin', 'ajax', action + '.php') + q;
		},

		setupUploadEvents: function() {
			// override and do nothing
		},

		linkTo: function(dir){
			return OC.linkTo('files', 'index.php')+"?view=trashbin&dir="+ encodeURIComponent(dir).replace(/%2F/g, '/');
		},

		elementToFile: function($el) {
			var fileInfo = OCA.Files.FileList.prototype.elementToFile($el);
			if (this.getCurrentDirectory() === '/') {
				fileInfo.displayName = getDeletedFileName(fileInfo.name);
			}
			// no size available
			delete fileInfo.size;
			return fileInfo;
		},

		updateEmptyContent: function(){
			var exists = this.$fileList.find('tr:first').exists();
			this.$el.find('#emptycontent').toggleClass('hidden', exists);
			this.$el.find('#filestable th').toggleClass('hidden', !exists);
		},

		_removeCallback: function(result) {
			if (result.status !== 'success') {
				OC.dialogs.alert(result.data.message, t('files_trashbin', 'Error'));
			}

			var files = result.data.success;
			var $el;
			for (var i = 0; i < files.length; i++) {
				$el = this.remove(OC.basename(files[i].filename), {updateSummary: false});
				this.fileSummary.remove({type: $el.attr('data-type'), size: $el.attr('data-size')});
			}
			this.fileSummary.update();
			this.updateEmptyContent();
			this.enableActions();
		},

		/**
		 * Event handler for when selecting/deselecting all files
		 */
		_onClickSelectAll: function(e) {
			/*
			trashbinFiles is a variable which is a clone of this.files.
			Any change to trashbinFiles will not have any change to this.files
			 */
			var trashbinFiles = [];
			for (var i = 0, len = this.files.length; i < len; i++) {
				trashbinFiles[i] = {};
				for (var prop in this.files[i]) {
					trashbinFiles[i][prop] = this.files[i][prop];
				}
			}

			for (var i = 0; i < trashbinFiles.length; i++) {
				trashbinFiles[i].name = trashbinFiles[i].name + '.d' +
					Math.floor(trashbinFiles[i].mtime/1000);
			}
			OCA.Files.FileList.prototype._onClickSelectAll.call(this, e, trashbinFiles);
		},

		_onClickRestoreSelected: function(event) {
			event.preventDefault();
			var self = this;
			var allFiles = this.$el.find('.select-all').is(':checked');
			var files = [];
			var params = {};
			this.disableActions();
			if (allFiles) {
				this.showMask();
				params = {
					allfiles: true,
					dir: this.getCurrentDirectory()
				};
			}
			else {
				files = _.pluck(this.getSelectedFiles(), 'name');
				for (var i = 0; i < files.length; i++) {
					var deleteAction = this.findFileEl(files[i]).children("td.date").children(".action.delete");
					deleteAction.removeClass('icon-delete').addClass('icon-loading-small');
				}
				params = {
					files: JSON.stringify(files),
					dir: this.getCurrentDirectory()
				};
			}

			$.post(OC.filePath('files_trashbin', 'ajax', 'undelete.php'),
				params,
				function(result) {
					if (allFiles) {
						if (result.status !== 'success') {
							OC.dialogs.alert(result.data.message, t('files_trashbin', 'Error'));
						}
						self.hideMask();
						// simply remove all files
						self.setFiles([]);
						self.enableActions();
					}
					else {
						self._removeCallback(result);
					}
				}
			);
		},

		_onClickDeleteSelected: function(event) {
			event.preventDefault();
			var self = this;
			var allFiles = this.$el.find('.select-all').is(':checked');
			var files = [];
			var params = {};
			if (allFiles) {
				params = {
					allfiles: true,
					dir: this.getCurrentDirectory()
				};
			}
			else {
				files = _.pluck(this.getSelectedFiles(), 'name');
				params = {
					files: JSON.stringify(files),
					dir: this.getCurrentDirectory()
				};
			}

			this.disableActions();
			if (allFiles) {
				this.showMask();
			}
			else {
				for (var i = 0; i < files.length; i++) {
					var deleteAction = this.findFileEl(files[i]).children("td.date").children(".action.delete");
					deleteAction.removeClass('icon-delete').addClass('icon-loading-small');
				}
			}

			$.post(OC.filePath('files_trashbin', 'ajax', 'delete.php'),
					params,
					function(result) {
						if (allFiles) {
							if (result.status !== 'success') {
								OC.dialogs.alert(result.data.message, t('files_trashbin', 'Error'));
							}
							self.hideMask();
							// simply remove all files
							self.setFiles([]);
							self.enableActions();
						}
						else {
							self._removeCallback(result);
						}
					}
			);
		},

		generatePreviewUrl: function(urlSpec) {
			return OC.filePath('files_trashbin', 'ajax', 'preview.php') + '?' + $.param(urlSpec);
		},

		getDownloadUrl: function() {
			// no downloads
			return '#';
		},

		enableActions: function() {
			this.$el.find('.action').css('display', 'inline');
			this.$el.find('input:checkbox').removeClass('u-hidden');
		},

		disableActions: function() {
			this.$el.find('.action').css('display', 'none');
			this.$el.find('input:checkbox').addClass('u-hidden');
		},

		updateStorageStatistics: function() {
			// no op because the trashbin doesn't have
			// storage info like free space / used space
		},

		/**
		 * Gelöschte Dateien haben keinen Freigabebaum. Die Oberklasse fragt
		 * ihn beim Öffnen eines Ordners über den normalen Dateipfad ab
		 * (PROPFIND /remote.php/dav/files/<user>/<Ordner>.d<zeit>) - den
		 * gibt es für einen gelöschten Ordner nicht: Antwort 404 und
		 * „Could not update share tree“ in der Konsole.
		 */
		_updateShareTree: function() {
			return Promise.resolve();
		},

		_setShareTreeIcons: function() {
			// nichts zu markieren, siehe _updateShareTree
		},

		isSelectedDeletable: function() {
			return true;
		},

		/**
		 * Reloads the file list using ajax call
		 *
		 * @return ajax call object
		 */
		reload: function() {
			this._selectedFiles = {};
			this._selectionSummary.clear();
			this.$el.find('.select-all').prop('checked', false);
			this.showMask();
			// Abbrechen über die Oberklasse: sie bricht auch beim Abbau der
			// Liste ab, und ihr Rückruf läuft ins Leere, wenn er dennoch
			// zurückkommt.
			this.abortReload();
			this._reloadCall = $.ajax({
				url: this.getAjaxUrl('list'),
				data: {
					dir : this.getCurrentDirectory(),
					sort: this._sort,
					sortdirection: this._sortDirection
				}
			});
			var callBack = this._makeReloadCallback();
			return this._reloadCall.then(callBack, callBack);
		},
		reloadCallback: function(result) {
			delete this._reloadCall;
			this.hideMask();

			if (!result || result.status === 'error') {
				// if the error is not related to folder we're trying to load, reload the page to handle logout etc
				if (result.data.error === 'authentication_error' ||
					result.data.error === 'token_expired' ||
					result.data.error === 'application_not_enabled'
				) {
					OC.redirect(OC.generateUrl('apps/files'));
				}
				OC.Notification.show(result.data.message);
				return false;
			}

			if (result.status === 401) {
				return false;
			}

			// Firewall Blocked request?
			if (result.status === 403) {
				this._goHomeAfterFailure(result.status);
				OC.Notification.show(t('files_trashbin', 'This operation is forbidden'));
				return false;
			}

			// Did share service die or something else fail?
			if (result.status === 500) {
				this._goHomeAfterFailure(result.status);
				OC.Notification.show(t('files_trashbin', 'This directory is unavailable, please check the logs or contact the administrator'));
				return false;
			}

			if (result.status === 404) {
				// Der Sprung zur Wurzel geschah bis dahin wortlos: wer einen
				// veralteten Verweis oeffnete, sah einfach den Papierkorb und
				// erfuhr nie, dass sein Ordner nicht existiert - waehrend die
				// Dateiansicht fuer denselben Fall sauber Bescheid gibt
				// (apps/files/js/filelist.js). Dieselbe Auskunft gibt es jetzt
				// auch hier, und der falsche Pfad steht mit drin.
				var fehlend = this.getCurrentDirectory();
				this.changeDirectory('/');
				OC.Notification.show(
					t('files_trashbin', 'Directory "{dir}" not found', {dir: fehlend}, undefined, {escape: false}),
					{type: 'error'}
				);
				return false;
			}
			// Keine Verbindung oder eine Antwort, die nicht vom Papierkorb kommt
			if (!result.data) {
				this._showLoadFailed(result.status);
				return false;
			}

			this.setFiles(result.data.files);
			return true;
		},

	});

	OCA.Trashbin.FileList = FileList;
})();

