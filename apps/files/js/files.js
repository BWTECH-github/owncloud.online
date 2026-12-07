/*
 * Copyright (c) 2014
 *
 * This file is licensed under the Affero General Public License version 3
 * or later.
 *
 * See the COPYING-README file.
 *
 */

/* global getURLParameter */
/**
 * Utility class for file related operations
 */
(function() {
	var Files = {
		/**
		 * Übersetzt die bekannten englischen Fehlermeldungen des DAV-Servers.
		 *
		 * Die Meldungen kommen roh aus den Sabre-Ausnahmen (apps/dav) und
		 * landeten so in deutschen Sätzen: „„x“ konnte nicht verschoben
		 * werden: Rename operation failed“ (Prüfung 07.10.2026). Übersetzt
		 * wird hier im Browser und nicht auf dem Server, weil dieselben Texte
		 * dort ins Protokoll gehen - das soll für die Administration
		 * einheitlich englisch und durchsuchbar bleiben.
		 *
		 * Unbekannte Meldungen kommen unverändert zurück: Speicher-Wrapper
		 * (Datei-Firewall, Virenscanner, Kontingent) liefern ihre Texte
		 * bereits übersetzt.
		 *
		 * @param {string} message Meldung aus <s:message>
		 * @return {string} übersetzte oder unveränderte Meldung
		 */
		translateServerMessage: function(message) {
			if (typeof message !== 'string' || message === '') {
				return message;
			}
			var keineBerechtigung = t('files', 'You don’t have permission to upload or create files here');
			var wartung = t('files', 'The server is in maintenance mode – please try again later.');
			var umbenennen = t('files', 'Renaming failed.');
			var bekannt = {
				'Writing the file was not allowed': t('files', 'Writing the file was not allowed.'),
				'The computed checksum does not match the one received from the client.': t('files', 'The checksum does not match – please upload the file again.'),
				'Uploading failed due to invalid or corrupt file transfer.': t('files', 'The transfer was faulty – please upload the file again.'),
				'Could not write file contents': t('files', 'Writing the file was not allowed.'),
				'Rename operation failed': umbenennen,
				'There was an error while renaming the file or directory': umbenennen,
				'Permission denied to rename this file': t('files', 'You are not allowed to rename this file.'),
				'Permission denied to rename this folder': t('files', 'You are not allowed to rename this folder.'),
				'Permission denied to put into this file': keineBerechtigung,
				'Destination directory is not writable': keineBerechtigung,
				'Creation of empty directories is forbidden in case of no available quota': t('files', 'Not enough free space'),
				'Source file or directory cannot be deleted': t('files', 'The source cannot be removed from its current place.'),
				'It is not allowed to move one mount point into another one': t('files', 'A shared or external folder cannot be moved into another one.'),
				'Mount is not movable': t('files', 'This shared or external folder cannot be moved.'),
				'Destination path contains a blacklisted or excluded name': t('files', 'The target name is not allowed.'),
				'Storage is temporarily not available': t('files', 'The storage is temporarily not available.'),
				'System in maintenance mode.': wartung,
				'System in single user mode.': wartung,
				'Upgrade needed': t('files', 'The server is being updated – please try again later.')
			};
			if (Object.prototype.hasOwnProperty.call(bekannt, message)) {
				return bekannt[message];
			}
			// Meldungen mit angehängtem Namen
			if (message.indexOf('Permission denied to create file') === 0) {
				return keineBerechtigung;
			}
			if (/^Target file .* is locked by another process\.$/.test(message)) {
				return t('files', 'The target file is locked by another process.');
			}
			return message;
		},

		// file space size sync
		_updateStorageStatistics: function(currentDir) {
			var state = Files.updateStorageStatistics;
			if (state.dir){
				if (state.dir === currentDir) {
					return;
				}
				// cancel previous call, as it was for another dir
				state.call.abort();
			}
			state.dir = currentDir;
			state.call = $.getJSON(OC.filePath('files','ajax','getstoragestats.php') + '?dir=' + encodeURIComponent(currentDir),function(response) {
				state.dir = null;
				state.call = null;
				Files.updateMaxUploadFilesize(response);
			}).fail(function() {
				OC.Notification.show(
					t('files', 'Encountered problem accessing the folder {name}', {name: currentDir}),
					{type : 'error'}
				);
			});
		},
		/**
		 * Update storage statistics such as free space, max upload,
		 * etc based on the given directory.
		 *
		 * Note this function is debounced to avoid making too
		 * many ajax calls in a row.
		 *
		 * @param dir directory
		 * @param force whether to force retrieving
		 */
		updateStorageStatistics: function(dir, force) {
			if (!OC.currentUser) {
				return;
			}

			if (force) {
				Files._updateStorageStatistics(dir);
			}
			else {
				Files._updateStorageStatisticsDebounced(dir);
			}
		},

		updateMaxUploadFilesize:function(response) {
			if (response === undefined) {
				return;
			}
			if (response.data !== undefined && response.data.uploadMaxFilesize !== undefined) {
				$('#free_space').val(response.data.freeSpace);
				$('#upload.button').attr('data-original-title', response.data.maxHumanFilesize);
				$('#usedSpacePercent').val(response.data.usedSpacePercent);
				$('#owner').val(response.data.owner);
				$('#ownerDisplayName').val(response.data.ownerDisplayName);
				Files.displayStorageWarnings();
			}
			if (response[0] === undefined) {
				return;
			}
			if (response[0].uploadMaxFilesize !== undefined) {
				$('#upload.button').attr('data-original-title', response[0].maxHumanFilesize);
				$('#usedSpacePercent').val(response[0].usedSpacePercent);
				Files.displayStorageWarnings();
			}

		},

		/**
		 * Fix path name by removing double slash at the beginning, if any
		 */
		fixPath: function(fileName) {
			if (fileName.substr(0, 2) == '//') {
				return fileName.substr(1);
			}
			return fileName;
		},

		/**
		 * Checks whether the given file name is valid.
		 * @param name file name to check
		 * @return true if the file name is valid.
		 * Throws a string exception with an error message if
		 * the file name is not valid
		 */
		isFileNameValid: function (name) {
			var trimmedName = name.trim();
			if (trimmedName === '.'	|| trimmedName === '..')
			{
				throw t('files', '"{name}" is an invalid file name.', {name: name});
			} else if (trimmedName.length === 0) {
				throw t('files', 'File name cannot be empty.');
			} else if (trimmedName.indexOf("/") >= 0) {
				throw t('files', 'File name cannot contain "/".');
			} else if (trimmedName.indexOf("\\") >= 0) {
				// Der Server verbietet Schraegstrich UND Rueckwaertsschraeg-
				// strich gleichermassen (Storage/Common.php,
				// scanForInvalidCharacters). Geprueft wurde hier aber nur der
				// Schraegstrich: der Rueckwaertsschraegstrich lief durch, der
				// Server antwortete mit 400 und die Oberflaeche meldete nur
				// "konnte nicht erstellt werden", ohne das stoerende Zeichen
				// zu nennen.
				throw t('files', 'File name cannot contain "{char}".', {char: '\\'});
			} else if (OC.fileIsBlacklisted(trimmedName)) {
				throw t('files', '"{name}" has a forbidden file type/extension.', {name: name});
			}

			return true;
		},
		displayStorageWarnings: function() {
			if (!OC.Notification.isHidden()) {
				return;
			}

			var currentUser = OC.getCurrentUser().uid;
			var usedSpacePercent = $('#usedSpacePercent').val(),
				owner = $('#owner').val(),
				ownerDisplayName = $('#ownerDisplayName').val();
			if (usedSpacePercent > 98) {
				if (owner !== currentUser) {
					OC.Notification.show(t('files', 'Storage of {owner} is full, files can not be updated or synced anymore!', 
						{owner: ownerDisplayName}), {type: 'error'}
					);
					return;
				}
				OC.Notification.show(t('files', 
					'Your storage is full, files can not be updated or synced anymore!'), 
					{type : 'error'}
				);
				return;
			}
			if (usedSpacePercent > 90) {
				if (owner !== currentUser) {
					OC.Notification.show(t('files', 'Storage of {owner} is almost full ({usedSpacePercent}%)', 
						{
							usedSpacePercent: usedSpacePercent,  
							owner: ownerDisplayName
						}),
						{  
							type: 'error'
						}
					);
					return;
				}
				OC.Notification.show(t('files', 'Your storage is almost full ({usedSpacePercent}%)',
					{usedSpacePercent: usedSpacePercent}), 
					{type : 'error'}
				);
			}
		},

		/**
		 * Returns the download URL of the given file(s)
		 * @param {string} filename string or array of file names to download
		 * @param {string} [dir] optional directory in which the file name is, defaults to the current directory
		 * @param {bool} [isDir=false] whether the given filename is a directory and might need a special URL
		 */
		getDownloadUrl: function(filename, dir, isDir) {
			if (!_.isArray(filename) && !isDir) {
				var pathSections = dir.split('/');
				pathSections.push(filename);
				var encodedPath = '';
				_.each(pathSections, function(section) {
					if (section !== '') {
						encodedPath += '/' + encodeURIComponent(section);
					}
				});
				return OC.linkToRemoteBase('webdav') + encodedPath;
			}

			if (_.isArray(filename)) {
				var filesPart = '';
				_.each(filename, function(name) {
					filesPart += '&files[]=' + encodeURIComponent(name);
				});
				return this.getAjaxUrl('download', {dir: dir}) + filesPart;
			}

			var params = {
				dir: dir,
				files: filename
			};
			return this.getAjaxUrl('download', params);
		},

		/**
		 * Returns the ajax URL for a given action
		 * @param action action string
		 * @param params optional params map
		 */
		getAjaxUrl: function(action, params) {
			var q = '';
			if (params) {
				q = '?' + OC.buildQueryString(params);
			}
			return OC.filePath('files', 'ajax', action + '.php') + q;
		},

		/**
		 * Fetch the icon url for the mimetype
		 * @param {string} mime The mimetype
		 * @param {Files~mimeicon} ready Function to call when mimetype is retrieved
		 * @deprecated use OC.MimeType.getIconUrl(mime)
		 */
		getMimeIcon: function(mime, ready) {
			ready(OC.MimeType.getIconUrl(mime));
		},

		/**
		 * Generates a preview URL based on the URL space.
		 * @param urlSpec attributes for the URL
		 * @param {int} urlSpec.x width
		 * @param {int} urlSpec.y height
		 * @param {String} urlSpec.file path to the file
		 * @return preview URL
		 * @deprecated used OCA.Files.FileList.generatePreviewUrl instead
		 */
		generatePreviewUrl: function(urlSpec) {
			console.warn('DEPRECATED: please use generatePreviewUrl() from an OCA.Files.FileList instance');
			return OCA.Files.App.fileList.generatePreviewUrl(urlSpec);
		},

		/**
		 * Lazy load preview
		 * @deprecated used OCA.Files.FileList.lazyLoadPreview instead
		 */
		lazyLoadPreview : function(path, mime, ready, width, height, etag) {
			console.warn('DEPRECATED: please use lazyLoadPreview() from an OCA.Files.FileList instance');
			return FileList.lazyLoadPreview({
				path: path,
				mime: mime,
				callback: ready,
				width: width,
				height: height,
				etag: etag
			});
		},

		/**
		 * Initialize the files view
		 */
		initialize: function() {
			Files.bindKeyboardShortcuts(document, $);

			// TODO: move file list related code (upload) to OCA.Files.FileList
			$('#file_action_panel').attr('activeAction', false);

			// drag&drop support using jquery.fileupload
			// TODO use OC.dialogs
			$(document).bind('drop dragover', function (e) {
					e.preventDefault(); // prevent browser from doing anything, if file isn't dropped in dropZone
				});

			// display storage warnings
			setTimeout(Files.displayStorageWarnings, 100);

			// only possible at the moment if user is logged in or the files app is loaded
			if (OC.currentUser && OCA.Files.App) {
				// start on load - we ask the server every 5 minutes
				// Nicht an EINE Liste gebunden: die Ansicht "Alle Dateien" wird
				// beim Wechsel abgebaut, und zwischen zwei Ansichten gibt es
				// keine Liste, die die Statistik fuehren koennte. Der
				// Zeitgeber fragt deshalb jedes Mal nach der gerade lebenden.
				var func = function() {
					var liste = OCA.Files.App.fileList;
					if (liste) {
						liste.updateStorageStatistics();
					}
				};
				var updateStorageStatisticsInterval = 5*60*1000;
				var updateStorageStatisticsIntervalId = setInterval(func, updateStorageStatisticsInterval);

				// TODO: this should also stop when switching to another view
				// Use jquery-visibility to de-/re-activate file stats sync
				if ($.support.pageVisibility) {
					$(document).on({
						'show': function() {
							if (!updateStorageStatisticsIntervalId) {
								updateStorageStatisticsIntervalId = setInterval(func, updateStorageStatisticsInterval);
							}
						},
						'hide': function() {
							clearInterval(updateStorageStatisticsIntervalId);
							updateStorageStatisticsIntervalId = 0;
						}
					});
				}
			}


			$('#upload').tooltip({placement:'right'});

			//FIXME scroll to and highlight preselected file
			/*
			if (getURLParameter('scrollto')) {
				FileList.scrollTo(getURLParameter('scrollto'));
			}
			*/
		},

		/**
		 * Handles the download and calls the callback function once the download has started
		 * - browser sends download request and adds parameter with a token
		 * - server notices this token and adds a set cookie to the download response
		 * - browser now adds this cookie for the domain
		 * - JS periodically checks for this cookie and then knows when the download has started to call the callback
		 *
		 * @param {string} url download URL
		 * @param {function} callback function to call once the download has started
		 */
		handleDownload: function(url, callback) {
			var randomToken = Math.random().toString(36).substring(2),
				checkForDownloadCookie = function() {
					// Successful request should return cookie with token, failed with -1
					if (OC.Util.isCookieSetToValue('ocDownloadStarted', randomToken) ||
						OC.Util.isCookieSetToValue('ocDownloadStarted', '-1')) {
						callback();
						return true;
					}

					return false
				};

			if (url.indexOf('?') >= 0) {
				url += '&';
			} else {
				url += '?';
			}
			OC.redirect(url + 'downloadStartSecret=' + randomToken);
			OC.Util.waitFor(checkForDownloadCookie, 500);
		}
	};

	Files._updateStorageStatisticsDebounced = _.debounce(Files._updateStorageStatistics, 250);
	// Auch ohne app.js (Start laedt nur den Uploader): Namensraum anlegen
	OCA.Files = OCA.Files || {};
	OCA.Files.Files = Files;
})();

// TODO: move to FileList
var createDragShadow = function(event) {
	// FIXME: inject file list instance somehow
	/* global FileList, Files */

	//select dragged file
	var isDragSelected = $(event.target).parents('tr').find('td input:first').prop('checked');
	if (!isDragSelected) {
		//select dragged file
		FileList._selectFileEl($(event.target).parents('tr:first'), true, false);
	}

	// do not show drag shadow for too many files
	var selectedFiles = _.first(FileList.getSelectedFiles(), FileList.pageSize());
	selectedFiles = _.sortBy(selectedFiles, FileList._fileInfoCompare);

	if (!isDragSelected && selectedFiles.length === 1) {
		//revert the selection
		FileList._selectFileEl($(event.target).parents('tr:first'), false, false);
	}

	// build dragshadow
	var dragshadow = $('<table class="dragshadow"></table>');
	var tbody = $('<tbody></tbody>');
	dragshadow.append(tbody);

	var dir = FileList.getCurrentDirectory();

	$(selectedFiles).each(function(i,elem) {
		// TODO: refactor this with the table row creation code
		var newtr = $('<tr/>')
			.attr('data-dir', dir)
			.attr('data-file', elem.name)
			.attr('data-origin', elem.origin);
		newtr.append($('<td class="filename" />').text(elem.name).css('background-size', 32));
		newtr.append($('<td class="size" />').text(OC.Util.humanFileSize(elem.size)));
		tbody.append(newtr);
		if (elem.type === 'dir') {
			newtr.find('td.filename')
				.css('background-image', 'url(' + OC.imagePath('core', 'filetypes/folder.png') + ')');
		} else {
			var path = dir + '/' + elem.name;
			// Der Weg ueber Files.lazyLoadPreview ist seit Langem abgekuendigt
			// und schreibt bei JEDEM Ziehen eine Warnung in die Konsole. Er
			// reicht ohnehin nur an dieselbe Liste weiter - der Aufruf geht
			// jetzt direkt dorthin. Der Rueckfall bleibt, weil createDragShadow
			// auch aus Zusammenhaengen ohne fertige Liste gerufen werden kann.
			var liste = (OCA.Files && OCA.Files.App && OCA.Files.App.fileList)
				|| (typeof FileList !== 'undefined' ? FileList : null);
			if (liste && liste.lazyLoadPreview) {
				liste.lazyLoadPreview({
					path: path,
					mime: elem.mimetype,
					etag: elem.etag,
					callback: function(previewpath) {
						newtr.find('td.filename')
							.css('background-image', 'url(' + previewpath + ')');
					}
				});
			}
		}
	});

	return dragshadow;
};

//options for file drag/drop
//start&stop handlers needs some cleaning up
// TODO: move to FileList class
var dragOptions={
	// Zeilenaktionen starten keinen Zug: jquery.ui.mouse ruft in _mouseDown
	// preventDefault, damit verloere der Anker seinen Klickfokus - und die
	// Schale zoege ihn danach in das gerade geoeffnete Menue (ein Fokusring
	// nach dem blossen Mausklick). Die Vorgabe des Plugins nennt nur
	// input,textarea,button,select,option.
	cancel: 'input,textarea,button,select,option,a.action',
	revert: 'invalid',
	revertDuration: 300,
	opacity: 0.7,
	zIndex: 100,
	appendTo: 'body',
	cursorAt: { left: 24, top: 18 },
	helper: createDragShadow,
	cursor: 'move',

	start: function(event, ui){
		var $selectedFiles = $('td.filename input:checkbox:checked');
		if (!$selectedFiles.length) {
			$selectedFiles = $(this);
		}
		$selectedFiles.closest('tr').addClass('animate-opacity dragging');
		$selectedFiles.closest('tr').filter('.ui-droppable').droppable( 'disable' );

	},
	stop: function(event, ui) {
		var $selectedFiles = $('td.filename input:checkbox:checked');
		if (!$selectedFiles.length) {
			$selectedFiles = $(this);
		}

		var $tr = $selectedFiles.closest('tr');
		$tr.removeClass('dragging');
		$tr.filter('.ui-droppable').droppable( 'enable' );

		setTimeout(function() {
			$tr.removeClass('animate-opacity');
		}, 300);
	},
	drag: function(event, ui) {
		var scrollingArea = FileList.$container;
		var currentScrollTop = $(scrollingArea).scrollTop();
		var scrollArea = Math.min(Math.floor($(window).innerHeight() / 2), 100);

		var bottom = $(window).innerHeight() - scrollArea;
		var top = $(window).scrollTop() + scrollArea;
		if (event.pageY < top) {
			$('html, body').animate({

				scrollTop: $(scrollingArea).scrollTop(currentScrollTop - 10)
			}, 400);

		} else if (event.pageY > bottom) {
			$('html, body').animate({
				scrollTop: $(scrollingArea).scrollTop(currentScrollTop + 10)
			}, 400);
		}

	}
};
// sane browsers support using the distance option
if ( $('html.ie').length === 0) {
	dragOptions['distance'] = 20;
}

// TODO: move to FileList class
var folderDropOptions = {
	hoverClass: "canDrop",
	drop: function( event, ui ) {
		// don't allow moving a file into a selected folder
		/* global FileList */
		if ($(event.target).parents('tr').find('td input:first').prop('checked') === true) {
			return false;
		}

		var $tr = $(this).closest('tr');
		if (($tr.data('permissions') & OC.PERMISSION_CREATE) === 0) {
			FileList._showPermissionDeniedNotification();
			return false;
		}
		var targetPath = FileList.getCurrentDirectory() + '/' + $tr.data('file');

		var files = FileList.getSelectedFiles();
		if (files.length === 0) {
			// single one selected without checkbox?
			files = _.map(ui.helper.find('tr'), function(el) {
				return FileList.elementToFile($(el));
			});
		}

		FileList.move(_.pluck(files, 'name'), targetPath);
	},
	tolerance: 'pointer'
};

// override core's fileDownloadPath (legacy)
function fileDownloadPath(dir, file) {
	return OCA.Files.Files.getDownloadUrl(file, dir);
}

// for backward compatibility
window.Files = OCA.Files.Files;
