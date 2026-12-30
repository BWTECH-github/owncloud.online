/*
 * Copyright (c) 2018
 *
 * This file is licensed under the Affero General Public License version 3
 * or later.
 *
 * See the COPYING-README file.
 *
 */

/**
 * The file upload code uses several hooks to interact with blueimps jQuery file upload library:
 * 1. the core upload handling hooks are added when initializing the plugin,
 * 2. if the browser supports progress events they are added in a separate set after the initialization
 * 3. every app can add it's own triggers for fileupload
 *    - files adds d'n'd handlers and also reacts to done events to add new rows to the filelist
 *    - TODO pictures upload button
 *    - TODO music upload button
 */

/* global jQuery, humanFileSize, md5 */

/**
 * File upload object
 *
 * @class OC.FileUpload
 * @classdesc
 *
 * Represents a file upload
 *
 * @param {OC.Uploader} uploader uploader
 * @param {Object} data blueimp data
 */
OC.FileUpload = function(uploader, data) {
	this.uploader = uploader;
	this.data = data;
	if (!data) {
		throw 'Missing "data" argument in OC.FileUpload constructor';
	}
	var basePath = '';
	if (this.uploader.fileList) {
		basePath = this.uploader.fileList.getCurrentDirectory();
	}
	var path = OC.joinPaths(basePath, this.getFile().relativePath || '', this.getFile().name);
	this.id = 'web-file-upload-' + md5(path) + '-' + (new Date()).getTime();
};
OC.FileUpload.CONFLICT_MODE_DETECT = 0;
OC.FileUpload.CONFLICT_MODE_OVERWRITE = 1;
OC.FileUpload.CONFLICT_MODE_AUTORENAME = 2;
OC.FileUpload.CONFLICT_MODE_AUTORENAME_SERVER = 3;
OC.FileUpload.prototype = {

	/**
	 * Unique upload id
	 *
	 * @type string
	 */
	id: null,

	/**
	 * Pause vor einem neuen Versuch: Es läuft keine Anfrage, aufgegeben ist der
	 * Upload trotzdem nicht.
	 *
	 * @type bool
	 */
	isWaitingForRetry: false,

	/**
	 * Der Zielordner oder der Ordner für die Blöcke wird gerade angelegt, die
	 * Datei selbst ist noch nicht unterwegs.
	 *
	 * @type bool
	 */
	isWaitingForFolder: false,

	/**
	 * Fortschritt des Zusammenbaus auf dem Server in Prozent, null ohne Meldung
	 *
	 * @type {int|null}
	 */
	assemblyPercent: null,

	/**
	 * Upload element
	 *
	 * @type Object
	 */
	$uploadEl: null,

	/**
	 * Target folder
	 *
	 * @type string
	 */
	_targetFolder: '',

	/**
	 * @type int
	 */
	_conflictMode: OC.FileUpload.CONFLICT_MODE_DETECT,

	/**
	 * New name from server after autorename
	 *
	 * @type String
	 */
	_newName: null,

	/**
	 * Returns the unique upload id
	 *
	 * @return string
	 */
	getId: function() {
		return this.id;
	},

	/**
	 * Returns the file to be uploaded
	 *
	 * @return {File} file
	 */
	getFile: function() {
		return this.data.files[0];
	},

	/**
	 * Return the final filename.
	 *
	 * @return {String} file name
	 */
	getFileName: function() {
		// autorenamed name
		if (this._newName) {
			return this._newName;
		}

		var fileName = this.getFile().name;
		return this.sanitizeFileName(fileName);
	},

	/**
	 * Return the sanitized file name.
	 *
	 * @return {String} file name
	 */
	sanitizeFileName: function(fileName) {
		return fileName.trim();
	},

	/**
	 * Return the sanitized path.
	 *
	 * @return {String} path
	 */
	sanitizePath: function(path) {
		if(!path){
			return path;
		}

		var pathSegments = path.split('/');
		var sanitizedPathSegments = [];

		for (var i = 0; i < pathSegments.length; i++) {
			sanitizedPathSegments.push(pathSegments[i].trim());
		}

		return sanitizedPathSegments.join('/');
	},

	getLastModified: function() {
		var file = this.getFile();
		if (file.lastModifiedDate) {
			return file.lastModifiedDate.getTime() / 1000;
		}
		if (file.lastModified) {
			return file.lastModified / 1000;
		}
		return null;
	},

	setTargetFolder: function(targetFolder) {
		this._targetFolder = targetFolder;
	},

	getTargetFolder: function() {
		return this._targetFolder;
	},

	/**
	 * Get full path for the target file, including relative path,
	 * without the file name.
	 *
	 * @return {String} full path
	 */
	getFullPath: function() {
		var relativePath = this.getFile().relativePath;
		var sanitizedRelativePath =  this.sanitizePath(relativePath);
		return OC.joinPaths(this._targetFolder, sanitizedRelativePath || '');
	},

	/**
	 * Returns conflict resolution mode.
	 *
	 * @return {int} conflict mode
	 */
	getConflictMode: function() {
		return this._conflictMode || OC.FileUpload.CONFLICT_MODE_DETECT;
	},

	/**
	 * Set conflict resolution mode.
	 * See CONFLICT_MODE_* constants.
	 *
	 * @param {int} mode conflict mode
	 */
	setConflictMode: function(mode) {
		this._conflictMode = mode;
	},

	/**
	 * Returns whether the upload is in progress
	 *
	 * @return {bool}
	 */
	isPending: function() {
		if (!this.data || !this.data.state) {
			// this should not be possible!
			var stack = new Error().stack;
			console.error(stack);
			return false;
		}
		return this.data.state() === 'pending';
	},

	deleteUpload: function() {
		delete this.data.jqXHR;
	},

	/**
	 * Trigger autorename and append "(2)".
	 * Multiple calls will increment the appended number.
	 */
	autoRename: function() {
		var name = this.sanitizeFileName(this.getFile().name);
		if (!this._renameAttempt) {
			this._renameAttempt = 1;
		}

		var dotPos = name.lastIndexOf('.');
		var extPart = '';
		if (dotPos > 0) {
			this._newName = name.substr(0, dotPos);
			extPart = name.substr(dotPos);
		} else {
			this._newName = name;
		}

		// generate new name
		this._renameAttempt++;
		this._newName = this._newName + ' (' + this._renameAttempt + ')' + extPart;
	},

	/**
	 * Submit the upload
	 */
	submit: function() {
		var self = this;
		var data = this.data;
		var file = this.getFile();

		/**
		 * If the variable file is a directory, we just create it and return.
		 * Files being handled separately
		 */
		if (file.isDirectory){
			return this.uploader.ensureFolderExists(OC.joinPaths(this._targetFolder, this.sanitizePath(file.fullPath)));
		}

		// it was a folder upload, so make sure the parent directory exists already
		var folderPromise;
		if (file.relativePath) {
			folderPromise = this.uploader.ensureFolderExists(this.getFullPath());
		} else {
			folderPromise = $.Deferred().resolve().promise();
		}

		if (this.uploader.url) {
			if (_.isFunction(this.uploader.url)) {
				this.data.url = this.uploader.url(this.getFileName(), this.getFullPath());
			} else {
				this.data.url = this.uploader.url;
			}
		} else if (this.uploader.fileList) {
			this.data.url = this.uploader.fileList.getUploadUrl(this.getFileName(), this.getFullPath());
		}

		if (!this.data.headers) {
			this.data.headers = {};
		}

		// webdav without multipart
		this.data.multipart = false;
		this.data.type = 'PUT';

		delete this.data.headers['If-None-Match'];
		if (this._conflictMode === OC.FileUpload.CONFLICT_MODE_DETECT
			|| this._conflictMode === OC.FileUpload.CONFLICT_MODE_AUTORENAME) {
			this.data.headers['If-None-Match'] = '*';
		}
		if (this._conflictMode === OC.FileUpload.CONFLICT_MODE_AUTORENAME_SERVER) {
			// server-side autorename (not supported on all endpoints)
			this.data.headers['OC-Autorename'] = '1';
		}

		var lastModified = this.getLastModified();
		if (lastModified) {
			// preserve timestamp
			this.data.headers['X-OC-Mtime'] = '' + lastModified;
		}

		var userName = this.uploader.davClient.getUserName();
		var password = this.uploader.davClient.getPassword();
		if (userName) {
			// copy username/password from DAV client
			this.data.headers['Authorization'] =
				'Basic ' + btoa(userName + ':' + (password || ''));
		}
		this.data.headers['requesttoken'] = OC.requestToken;

		// prevent global error handler to kick in on timeout
		this.data.allowAuthErrors = true;

		var chunkFolderPromise;
		var isPublicUpload = !OC.getCurrentUser().uid;
		if ($.support.blobSlice
			&& this.uploader.fileUploadParam.maxChunkSize
			&& this.getFile().size > this.uploader.fileUploadParam.maxChunkSize
		) {
			data.isChunked = true;
			if (isPublicUpload) {
				// Public share link: there is no user principal for the new-DAV
				// uploads/<uid> collection, so use the legacy "-chunking-" protocol
				// against public.php/webdav. The server assembles on the final chunk
				// (see OCA\DAV Sabre\File::createFileChunked), so there is no folder
				// to create up front and no final MOVE.
				data.isLegacyChunk = true;
				data.legacyTransferId = '' + (new Date()).getTime() + Math.floor(Math.random() * 1000000);
				data.legacyChunkCount = Math.ceil(this.getFile().size / this.uploader.fileUploadParam.maxChunkSize);
				chunkFolderPromise = $.Deferred().resolve().promise();
			} else {
				chunkFolderPromise = this.uploader.davClient.createDirectory(
					'uploads/' + OC.getCurrentUser().uid + '/' + this.getId()
				);
				// TODO: if fails, it means same id already existed, need to retry
			}
		} else {
			chunkFolderPromise = $.Deferred().resolve().promise();
		}

		// wait for creation of the required directory before uploading
		this.aborted = false;
		this.isWaitingForFolder = true;
		$.when(folderPromise, chunkFolderPromise).then(function() {
			self.isWaitingForFolder = false;
			if (!self.aborted) {
				data.submit();
			} else if (data.isChunked) {
				// Der Abbruch kam, bevor es den Ordner für die Blöcke gab
				self._deleteChunkFolder();
			}
		}, function(status) {
			self.isWaitingForFolder = false;
			if (self.aborted) {
				return;
			}
			if (status === undefined) {
				// Dass der Zielordner fehlt, hat ensureFolderExists() schon
				// gemeldet - einmal, nicht für jede Datei darin.
				data.textStatus = 'abort';
				data.skipped = true;
			}
			self._folderStatus = status;
			self.abort();
		});

	},

	/**
	 * Process end of transfer
	 */
	done: function() {
		// Legacy public chunking assembles server-side on the final chunk, so
		// there is nothing to finalize here.
		if (!this.data.isChunked || this.data.isLegacyChunk) {
			var xhr = this.data.response && this.data.response().jqXHR;
			if (xhr && OC.Files.Client.isForeignPage('PUT', xhr)) {
				// Die Datei hat den Server nie erreicht, hier stand „Fertig“.
				OC._processAjaxError({status: 0});
				return $.Deferred().reject(0, {
					message: t('files', 'Failed to upload the file "{fileName}": {error}', {
						fileName: this.getFileName(),
						error: t('files', 'no connection to the server')
					}, undefined, {escape: false})
				}).promise();
			}
			return $.Deferred().resolve().promise();
		}

		var self = this;
		var uid = OC.getCurrentUser().uid;
		var mtime = this.getLastModified();
		var size = this.getFile().size;
		var headers = {};
		if (mtime) {
			headers['X-OC-Mtime'] = mtime;
		}
		if (size) {
			headers['OC-Total-Length'] = size;
		}
		headers['OC-LazyOps'] = 1;

		var doneDeferred = $.Deferred();

		this.uploader.davClient.move(
			'uploads/' + uid + '/' + this.getId() + '/.file',
			'files/' + uid + '/' + OC.joinPaths(this.getFullPath(), this.getFileName()),
			true,
			headers
		).then(function (status, response) {
			// a 202 response means the server is performing the final MOVE in an async manner,
			// so we need to poll its status
			if (status === 202) {
				var pollRetries = 0;
				var maxPollRetries = 5;
				var uploader = self.uploader;
				// Der Server meldet beim Zusammenbau regelmäßig Stand und
				// Zeitstempel. Bleiben die Meldungen aus, ist der Vorgang
				// vermutlich abgebrochen (etwa durch einen PHP-FPM-Neustart):
				// das sagen, aber weiter nachfragen - ein sehr langsamer
				// Server kann trotzdem noch fertig werden.
				var lastMarker = null;
				var lastChange = Date.now();
				var stallNotice = null;
				var clearStallNotice = function() {
					if (stallNotice) {
						OC.Notification.hide(stallNotice);
						stallNotice = null;
					}
				};
				var poll = function() {
					$.ajax(response.xhr.getResponseHeader('oc-jobstatus-location')).then(function(data) {
						// je nach Content-Type liefert jQuery String oder
						// bereits geparstes Objekt; Nicht-JSON (HTML-Fehler-
						// seite, Redirect) darf das Polling nicht abbrechen
						var obj = data;
						if (typeof data === 'string') {
							try {
								obj = JSON.parse(data);
							} catch (parseError) {
								obj = null;
							}
						}
						if (obj && obj.status === 'finished') {
							clearStallNotice();
							doneDeferred.resolve(status, response);
						} else if (obj && obj.status === 'error') {
							clearStallNotice();
							// eine Meldung mit dem Grund; der Fehlercode des
							// Servers (507, 409 ...) wählt die passende Behandlung
							doneDeferred.reject(obj.errorCode || 500, {
								message: obj.errorMessage
									? t('files', 'Could not assemble "{file}": {error}', {file: self.getFileName(), error: obj.errorMessage}, undefined, {escape: false})
									: undefined
							});
						} else if (obj && (obj.status === 'started' || obj.status === 'init' || obj.status === 'initial')) {
							// LazyOpsPlugin schreibt vor dem Start "init", nicht "initial"
							pollRetries = 0;
							var now = Date.now();
							var marker = obj.heartbeat + ':' + obj.progress;
							if (marker !== lastMarker) {
								lastMarker = marker;
								lastChange = now;
								clearStallNotice();
							}
							if (obj.total > 0 && obj.progress >= 0) {
								self.assemblyPercent = uploader._assemblyPercent = Math.min(100, Math.floor(obj.progress * 100 / obj.total));
							}
							var silentFor = now - lastChange;
							if (silentFor >= uploader._assemblyGiveUpTimeout) {
								clearStallNotice();
								doneDeferred.reject(status, {
									message: t('files', 'The server did not report whether "{file}" was assembled. Reload the folder later to check whether the file is there.', {file: self.getFileName()}, undefined, {escape: false})
								});
								return;
							}
							if (!stallNotice && silentFor >= uploader._assemblyStallTimeout) {
								stallNotice = OC.Notification.show(t('files', 'The server has not reported any progress on "{file}" for {minutes} minutes. It may have stopped assembling the file; this page keeps checking.', {file: self.getFileName(), minutes: Math.round(silentFor / 60000)}, undefined, {escape: false}), {type: 'error'});
							}
							// call it again after some short delay
							setTimeout(poll, stallNotice ? 10000 : 1000);
						} else {
							// unbekannter Status oder kaputte Antwort:
							// wie transienten Fehler behandeln
							schedulePollRetry();
						}
					}, function() {
						// transienter Poll-Fehler (5xx, Netzausfall):
						// begrenzt mit Backoff weiterpollen, sonst haengt
						// die UI ewig in "Processing files..."
						schedulePollRetry();
					});
				};
				var schedulePollRetry = function() {
					pollRetries++;
					if (pollRetries > maxPollRetries) {
						// Der Server meldet sich nicht mehr: das sagen, statt
						// "status code 202" zu zeigen
						clearStallNotice();
						doneDeferred.reject(status, {
							message: t('files', 'The server did not report whether "{file}" was assembled. Reload the folder later to check whether the file is there.', {file: self.getFileName()}, undefined, {escape: false})
						});
						return;
					}
					// Backoff: 1s, 2s, 4s, 8s, 16s
					setTimeout(poll, 1000 * Math.pow(2, pollRetries - 1));
				};

				// start the polling
				poll();
			} else {
				doneDeferred.resolve(status, response);
			}

		}).fail( function(status, response) {
			if (_.contains([0, 502, 504], status)) {
				// Geantwortet hat nicht der Server, sondern niemand oder ein Proxy,
				// dem es zu lange dauerte. Zusammengesetzt wird dann oft trotzdem.
				response = {
					message: t('files', 'The server did not report whether "{file}" was assembled. Reload the folder later to check whether the file is there.', {file: self.getFileName()}, undefined, {escape: false})
				};
			}
			doneDeferred.reject(status, response);
		});

		return doneDeferred.promise();
	},

	_deleteChunkFolder: function() {
		// Nur das v2-Chunking eingeloggter Nutzer hat eine uploads/<uid>-
		// Kollektion. Auf Public-Link-Seiten (Legacy-Chunking, uid=null)
		// wuerde das DELETE auf uploads/null einen 401 liefern und damit den
		// globalen Ajax-Handler in einen Seiten-Reload treiben; liegen
		// gebliebene Legacy-Chunks raeumt der Server-Reaper auf.
		if (this.data.isLegacyChunk || !OC.getCurrentUser().uid) {
			return;
		}
		// delete transfer directory for this upload
		this.uploader.davClient.remove(
			'uploads/' + OC.getCurrentUser().uid + '/' + this.getId()
		);
	},

	/**
	 * Abort the upload
	 */
	abort: function() {
		// Zuerst markieren: Ein nach einem Stillstand geplanter Wiederholversuch
		// (fileuploadfail, setTimeout(retry)) prüft das Flag und setzt einen
		// abgebrochenen Upload nicht wieder fort.
		this.aborted = true;
		if (this.data.isChunked && !this.isWaitingForFolder) {
			this._deleteChunkFolder();
		}
		this.data.stalled = false;
		if (this.isWaitingForRetry || this.isWaitingForFolder) {
			// Es läuft keine Anfrage, die das Ende melden könnte. Ohne jqXHR
			// meldet blueimp es selbst, wie bei einem nie abgeschickten Upload.
			this.isWaitingForRetry = false;
			this.deleteUpload();
			this.data.textStatus = 'abort';
		}
		this.data.abort();
		this.deleteUpload();
	},

	/**
	 * retry the upload
	 */
	retry: function() {
		if (!this.data.stalled) {
			console.log('Retrying upload ' + this.id);
			this.data.stalled = true;
			this.data.abort();
		}
	},

	/**
	 * Fail the upload
	 */
	fail: function() {
		this.deleteUpload();
		if (this.data.isChunked) {
			this._deleteChunkFolder();
		}
	},

	/**
	 * Kann der Browser die Datei lesen? Bleibt die Antwort des Servers aus,
	 * unterscheidet nur das eine abgerissene Verbindung von einer Datei, die ein
	 * anderes Programm gesperrt oder seit der Auswahl geändert hat.
	 *
	 * @return {Promise} löst mit true oder false auf
	 */
	isReadable: function() {
		var deferred = $.Deferred();
		var file = this.getFile();
		if (!(file instanceof window.Blob)) {
			return deferred.resolve(true).promise();
		}
		var reader = new window.FileReader();
		reader.onload = function() {
			deferred.resolve(true);
		};
		reader.onerror = function() {
			deferred.resolve(false);
		};
		reader.readAsArrayBuffer(file.slice(0, 1));
		return deferred.promise();
	},

	/**
	 * Returns the server response
	 *
	 * @return {Object} response
	 */
	getResponse: function() {
		var response = this.data.response();
		if (response.errorThrown) {
			if (response.errorThrown === 'timeout') {
				return {
					status: 0,
					message: t('files', 'Upload timeout for file "{file}"', {file: this.getFileName()}, undefined, {escape: false})
				};
			}

			// attempt parsing Sabre exception is available
			// responseXML ist nur bei XML-Antworten gesetzt — Proxy-Fehlerseiten
			// (502/504-HTML) und leere Bodies liefern null/undefined
			var xml = response.jqXHR && response.jqXHR.responseXML;
			if (xml && xml.documentElement
				&& xml.documentElement.localName === 'error'
				&& xml.documentElement.namespaceURI === 'DAV:') {
				var messages = xml.getElementsByTagNameNS('http://sabredav.org/ns', 'message');
				var exceptions = xml.getElementsByTagNameNS('http://sabredav.org/ns', 'exception');
				if (messages.length) {
					response.message = messages[0].textContent;
				}
				if (exceptions.length) {
					response.exception = exceptions[0].textContent;
				}
				return response;
			}
		}

		if (typeof response.result !== 'string' && response.result) {
			//fetch response from iframe
			response = $.parseJSON(response.result[0].body.innerText);
			if (!response) {
				// likely due to internal server error
				response = {status: 500};
			}
		} else if (response.result) {
			response = response.result;
		} else if (response.jqXHR) {
			// Die Meldungen gehen als Text an OC.Notification.show(), das selbst
			// maskiert - t() darf deshalb nicht zusätzlich maskieren, sonst
			// stehen &quot; und &amp; sichtbar im Hinweis.
			if (response.jqXHR.status === 0 && response.jqXHR.statusText === 'error') {
				// timeout (IE11)
				return {
					status: 0,
					message: t('files', 'Upload timeout for file "{file}"', {file: this.getFileName()}, undefined, {escape: false})
				};
			}
			// Unter HTTP/2 gibt es keinen Statustext, jQuery setzt dann nur
			// "error". Ohne den Statuscode bliebe unsichtbar, ob ein Proxy mit
			// 413, 502 oder 504 abgebrochen hat.
			var statusText = response.jqXHR.statusText;
			var error = response.jqXHR.status
				? 'HTTP ' + response.jqXHR.status + (statusText && statusText !== 'error' ? ' ' + statusText : '')
				: statusText;
			return {
				status: response.jqXHR.status,
				httpError: error,
				message: t('files', 'Unknown error "{error}" uploading file "{file}"', {error: error, file: this.getFileName()}, undefined, {escape: false})
			};
		}
		return response;
	},

	/**
	 * Returns the status code from the response
	 *
	 * @return {int} status code
	 */
	getResponseStatus: function() {
		if (this.uploader.isXHRUpload()) {
			var xhr = this.data.response().jqXHR;
			if (xhr) {
				return xhr.status;
			}
			// Gescheitert schon am Ordner für die Blöcke
			return this._folderStatus || null;
		}
		return this.getResponse().status;
	},

	/**
	 * Returns the response header by name
	 *
	 * @param {String} headerName header name
	 * @return {Array|String} response header value(s)
	 */
	getResponseHeader: function(headerName) {
		headerName = headerName.toLowerCase();
		if (this.uploader.isXHRUpload()) {
			return this.data.response().jqXHR.getResponseHeader(headerName);
		}

		var headers = this.getResponse().headers;
		if (!headers) {
			return null;
		}

		var value =  _.find(headers, function(value, key) {
			return key.toLowerCase() === headerName;
		});
		if (_.isArray(value) && value.length === 1) {
			return value[0];
		}
		return value;
	}
};

/**
 * keeps track of uploads in progress and implements callbacks for the conflicts dialog
 * @namespace
 */

OC.Uploader = function() {
	this.init.apply(this, arguments);
};

/**
 * Laufende Nummer für den Ereignis-Namensraum je Uploader-Instanz.
 * Der Uploader bindet an gemeinsam genutzte Elemente ($(window), den
 * Abbrechen-Knopf der Fortschrittsanzeige) — ohne eigenen Namensraum würde
 * destroy() der einen Instanz die Handler einer zweiten mit abmelden.
 */
OC.Uploader._nextInstanceId = 1;

OC.Uploader.prototype = _.extend({
	/**
	 * @type Array<OC.FileUpload>
	 */
	_uploads: {},

	/**
	 * List of directories known to exist.
	 *
	 * Key is the fullpath and value is boolean, true meaning that the directory
	 * was already created so no need to create it again.
	 */
	_knownDirs: {},

	/**
	 * @type OCA.Files.FileList
	 */
	fileList: null,

	/**
	 * @type OC.Files.Client
	 */
	filesClient: null,

	/**
	 * Webdav client pointing at the root "dav" endpoint
	 *
	 * @type OC.Files.Client
	 */
	davClient: null,

	/**
	 * Upload progressbar element
	 *
	 * @type Object
	 */
	$uploadprogressbar: null,

	/**
	 * @type int
	 */
	_uploadStallTimeout: 60,

	/**
	 * So oft wird ein Block noch einmal geschickt, wenn der Server zwar
	 * antwortet, diesen Block aber nicht annimmt (Pausen von 5 bis 25 Sekunden).
	 * Ist der Server gar nicht erreichbar, zählen die Versuche aus
	 * upload_stall_retries.
	 *
	 * @type int
	 */
	_maxRejectedChunks: 5,

	/**
	 * Ereignis-Namensraum dieser Instanz, mit führendem Punkt.
	 * @type String
	 */
	_eventNamespace: null,
	/**
	 * Function that will allow us to know if Ajax uploads are supported
	 * @link https://github.com/New-Bamboo/example-ajax-upload/blob/master/public/index.html
	 * also see article @link http://blog.new-bamboo.co.uk/2012/01/10/ridiculously-simple-ajax-uploads-with-formdata
	 */
	_supportAjaxUploadWithProgress: function() {
		if (window.TESTING) {
			return true;
		}
		return supportFileAPI() && supportAjaxUploadProgressEvents() && supportFormData();

		// Is the File API supported?
		function supportFileAPI() {
			var fi = document.createElement('INPUT');
			fi.type = 'file';
			return 'files' in fi;
		}

		// Are progress events supported?
		function supportAjaxUploadProgressEvents() {
			var xhr = new XMLHttpRequest();
			return !! (xhr && ('upload' in xhr) && ('onprogress' in xhr.upload));
		}

		// Is FormData supported?
		function supportFormData() {
			return !! window.FormData;
		}
	},

	/**
	 * Returns whether an XHR upload will be used
	 *
	 * @return {bool} true if XHR upload will be used,
	 * false for iframe upload
	 */
	isXHRUpload: function () {
		return !this.fileUploadParam.forceIframeTransport &&
			((!this.fileUploadParam.multipart && $.support.xhrFileUpload) ||
			$.support.xhrFormDataFileUpload);
	},

	/**
	 * Makes sure that the upload folder and its parents exists
	 *
	 * @param {String} fullPath full path
	 * @return {Promise} promise that resolves when all parent folders
	 * were created
	 */
	ensureFolderExists: function(fullPath) {
		if (!fullPath || fullPath === '/') {
			return $.Deferred().resolve().promise();
		}

		// remove trailing slash
		if (fullPath.charAt(fullPath.length - 1) === '/') {
			fullPath = fullPath.substr(0, fullPath.length - 1);
		}

		var self = this;
		var promise = this._knownDirs[fullPath];

		if (this.fileList) {
			// assume the current folder exists
			this._knownDirs[this.fileList.getCurrentDirectory()] = $.Deferred().resolve().promise();
		}

		if (!promise) {
			var deferred = new $.Deferred();
			promise = deferred.promise();
			this._knownDirs[fullPath] = promise;

			// once the promise ends, we'll remove it from the this._knownDirs
			promise.always(function() {
				delete self._knownDirs[fullPath];
			});

			// make sure all parents already exist
			var parentPath = OC.dirname(fullPath);
			var parentPromise = this._knownDirs[parentPath];
			if (!parentPromise) {
				parentPromise = this.ensureFolderExists(parentPath);
			}

			parentPromise.then(function() {
				self.filesClient.createDirectory(fullPath).always(function(status) {
					// 405 is expected if the folder already exists
					if ((status >= 200 && status < 300) || status === 405) {
						self.trigger('createdfolder', fullPath);
						deferred.resolve();
						return;
					}
					OC.Notification.show(t('files', 'Could not create folder "{dir}"', {dir: fullPath}, undefined, {escape: false}), {type: 'error'});
					deferred.reject();
				});
			}, function() {
				deferred.reject();
			});
		}

		return promise;
	},

	/**
	 * Submit the given uploads
	 *
	 * @param {Array} array of uploads to start
	 */
	submitUploads: function(uploads) {
		var self = this;
		_.each(uploads, function(upload) {
			self._uploads[upload.data.uploadId] = upload;
			upload.submit();
		});
	},

	/**
	 * Show conflict for the given file object
	 *
	 * @param {OC.FileUpload} file upload object
	 */
	showConflict: function(fileUpload) {
		//show "file already exists" dialog
		var self = this;
		var file = fileUpload.getFile();
		// already attempted autorename but the server said the file exists ? (concurrently added)
		if (fileUpload.getConflictMode() === OC.FileUpload.CONFLICT_MODE_AUTORENAME) {
			// attempt another autorename, defer to let the current callback finish
			_.defer(function() {
				self.onAutorename(fileUpload);
			});
			return;
		}
		// retrieve more info about this file
		//
		// getFullPath() liefert nur den ZIELORDNER, nicht die Datei darin (der
		// Name steckt in getFileName()). Abgefragt wurden damit die Angaben des
		// Ordners: der Konflikt-Dialog nannte beim Ablegen auf einen Ordner
		// dessen Namen, zeigte ein Ordnersymbol und dessen Groesse und Datum -
		// der Nutzer waehlte also scheinbar zwischen seiner Datei und dem
		// Zielordner. Gefragt wird jetzt nach der Datei, die tatsaechlich schon
		// dort liegt.
		var vorhandenerPfad = OC.joinPaths(fileUpload.getFullPath(), fileUpload.getFileName());
		this.filesClient.getFileInfo(vorhandenerPfad).then(function(status, fileInfo) {
			var original = fileInfo;
			var replacement = file;
			OC.dialogs.fileexists(fileUpload, original, replacement, self);
		}, function(status) {
			// Ohne Angaben zur vorhandenen Datei liesse sich der Dialog nur mit
			// erfundenen Werten fuellen ("NaN B"). Der Upload wird deshalb als
			// fehlgeschlagen gemeldet und abgebrochen - vorher fehlte hier jede
			// Fehlerbehandlung und er blieb stumm im Wartezustand haengen.
			// status ist die HTTP-Antwortnummer - als „Serverantwort 404“
			// statt als nackte Zahl hinter dem Doppelpunkt.
			OC.Notification.show(t('files', 'Failed to upload the file "{fileName}": {error}',
				{fileName: fileUpload.getFileName(), error: status
					? t('files', 'server response {status}', {status: status})
					: t('files', 'no connection to the server')}, undefined, {escape: false}), {type: 'error'});
			fileUpload.abort();
		});
	},
	/**
	 * cancels all uploads
	 */
	cancelUploads:function() {
		this.log('canceling uploads');
		jQuery.each(this._uploads, function(i, upload) {
			upload.abort();
			upload.aborted = true;
		});
		this.clear();
	},
	/**
	 * Clear uploads
	 */
	clear: function() {
		var remainingUploads = {};
		_.each(this._uploads, function(upload, key) {
			if (!upload.isDone && !upload.aborted) {
				remainingUploads[key] = upload;
			}
		});
		this._uploads = remainingUploads;
		this._knownDirs = {};
	},
	/**
	 * Returns an upload by id
	 *
	 * @param {int} data uploadId
	 * @return {OC.FileUpload} file upload
	 */
	getUpload: function(data) {
		if (_.isString(data)) {
			return this._uploads[data];
		} else if (data.uploadId) {
			return this._uploads[data.uploadId];
		}
		return null;
	},

	/**
	 * Anzahl der Uploads, deren Zusammenbau auf dem Server noch läuft
	 *
	 * @type {int}
	 */
	_finalizing: 0,

	/**
	 * Millisekunden ohne Fortschrittsmeldung des Servers beim Zusammenbau,
	 * nach denen die Seite einen möglichen Abbruch meldet (weiter prüft sie
	 * trotzdem). Der Server meldet sich alle 10 Sekunden.
	 *
	 * @type {int}
	 */
	_assemblyStallTimeout: 5 * 60 * 1000,

	/**
	 * Millisekunden ohne Fortschrittsmeldung, nach denen die Seite aufgibt
	 *
	 * @type {int}
	 */
	_assemblyGiveUpTimeout: 60 * 60 * 1000,

	/**
	 * Zuletzt gemeldeter Fortschritt des Zusammenbaus in Prozent, null ohne
	 * Meldung
	 *
	 * @type {int|null}
	 */
	_assemblyPercent: null,

	/**
	 * Vorübergehender Fehler, nach dem ein Chunk-Upload fortgesetzt werden darf
	 *
	 * @param {int} status HTTP-Status (0 = keine Antwort)
	 * @return {bool}
	 */
	_isTransientUploadError: function(status) {
		return status === 0 || status === 408 || status === 429
			|| (status >= 500 && status !== 501 && status !== 507);
	},

	/**
	 * Nimmt aus einer Auswahl heraus, was der Browser nicht lesen konnte, und
	 * nennt es: Pfade über 260 Zeichen unter Windows, fehlende Rechte, inzwischen
	 * gelöschte Dateien. jquery.fileupload.js legt dafür das Fehlerobjekt des
	 * Browsers in die Liste. Es kam als Datei „NotFoundError“ auf dem Server an,
	 * und niemand erfuhr, was fehlt.
	 *
	 * @param {Object} data Daten der Ereignisse change und drop
	 */
	_skipUnreadable: function(data) {
		var unreadable = _.filter(data.files, function(file) {
			return !!file.entry;
		});
		if (!unreadable.length) {
			return;
		}
		data.files = _.difference(data.files, unreadable);

		var paths = _.map(unreadable.slice(0, 5), function(error) {
			var path = error.entry.fullPath.replace(/^\//, '');
			return '"' + (path.length > 100 ? path.substr(0, 40) + '…' + path.substr(-55) : path) + '"';
		});
		if (unreadable.length > paths.length) {
			paths.push('…');
		}
		OC.Notification.show(
			n('files', '%n item was not uploaded because the browser cannot read it: {files}.',
				'%n items were not uploaded because the browser cannot read them: {files}.',
				unreadable.length, {files: paths.join(', ')}, {escape: false})
			+ ' ' + t('files', 'On Windows, this happens with paths longer than 260 characters.'),
			{type: 'error'}
		);
	},

	showUploadCancelMessage: _.debounce(function() {
		OC.Notification.show(t('files', 'Upload cancelled.'), {timeout : 7, type: 'error'});
	}, 500),
	/**
	 * Checks the currently known uploads.
	 * returns true if any hxr has the state 'pending' or will be sent again
	 * @returns {boolean}
	 */
	isProcessing:function() {
		var count = 0;

		jQuery.each(this._uploads, function(i, upload) {
			if (upload.isWaitingForRetry || upload.isWaitingForFolder || upload.isPending()) {
				count++;
			}
		});
		return count > 0;
	},
	/**
	 * callback for the conflicts dialog
	 *
	 * Die Uploads im Konflikt sind nie abgeschickt worden. Sie stehen nicht
	 * in _uploads, cancelUploads() erreicht sie also nicht - sie werden hier
	 * eigens beendet.
	 *
	 * @param {OC.FileUpload} upload Upload, mit dem der Dialog geöffnet wurde
	 * @param {jQuery} [conflicts] alle Konfliktzeilen des Dialogs
	 */
	onCancel:function(upload, conflicts) {
		var self = this;
		var offen = conflicts
			? _.map(conflicts, function(conflict) { return $(conflict).data('data'); })
			: [upload];
		_.each(_.compact(offen), function(konflikt) {
			self._endUnsubmitted(konflikt, false);
		});
		this.cancelUploads();
	},
	/**
	 * Beendet einen Upload, der nie abgeschickt wurde, so wie ein Abbruch
	 * endet: blueimp meldet "fail" mit errorThrown "abort". Ohne dieses Ende
	 * kam für ihn nie ein Ereignis an, und das Upload-Feld zeigte ihn
	 * dauerhaft als "Wartet". textStatus "abort" führt ihn im Fehlerzweig
	 * über den Abbruch statt über eine Fehlermeldung ("abort" als Text).
	 *
	 * @param {OC.FileUpload} upload
	 * @param {bool} skipped true, wenn die vorhandene Datei bewusst behalten
	 * wurde - dann ohne die Meldung "Upload abgebrochen."
	 */
	_endUnsubmitted: function(upload, skipped) {
		if (upload.data.jqXHR) {
			// abgeschickt: das Ende kommt von der Anfrage selbst
			upload.deleteUpload();
			return;
		}
		upload.data.textStatus = 'abort';
		upload.data.skipped = skipped;
		upload.abort();
	},
	/**
	 * callback for the conflicts dialog
	 * calls onSkip, onReplace or onAutorename for each conflict
	 * @param {object} conflicts - list of conflict elements
	 */
	onContinue:function(conflicts) {
		var self = this;
		//iterate over all conflicts
		jQuery.each(conflicts, function (i, conflict) {
			conflict = $(conflict);
			var keepOriginal = conflict.find('.original input[type="checkbox"]:checked').length === 1;
			var keepReplacement = conflict.find('.replacement input[type="checkbox"]:checked').length === 1;
			if (keepOriginal && keepReplacement) {
				// when both selected -> autorename
				self.onAutorename(conflict.data('data'));
			} else if (keepReplacement) {
				// when only replacement selected -> overwrite
				self.onReplace(conflict.data('data'));
			} else {
				// when only original selected -> skip
				// when none selected -> skip
				self.onSkip(conflict.data('data'));
			}
		});
	},
	/**
	 * handle skipping an upload
	 * @param {OC.FileUpload} upload
	 */
	onSkip:function(upload) {
		this.log('skip', null, upload);
		this._endUnsubmitted(upload, true);
	},
	/**
	 * handle replacing a file on the server with an uploaded file
	 * @param {FileUpload} data
	 */
	onReplace:function(upload) {
		this.log('replace', null, upload);
		upload.setConflictMode(OC.FileUpload.CONFLICT_MODE_OVERWRITE);
		this.submitUploads([upload]);
	},
	/**
	 * handle uploading a file and letting the server decide a new name
	 * @param {object} upload
	 */
	onAutorename:function(upload) {
		this.log('autorename', null, upload);
		upload.setConflictMode(OC.FileUpload.CONFLICT_MODE_AUTORENAME);

		do {
			upload.autoRename();
			// if file known to exist on the client side, retry
		} while (this.fileList && this.fileList.inList(upload.getFileName()));

		// resubmit upload
		this.submitUploads([upload]);
	},
	_trace:false, //TODO implement log handler for JS per class?
	log:function(caption, e, data) {
		if (this._trace) {
			console.log(caption);
			console.log(data);
		}
	},
	/**
	 * checks the list of existing files prior to uploading and shows a simple dialog to choose
	 * skip all, replace all or choose which files to keep
	 *
	 * @param {array} selection of files to upload
	 * @param {object} callbacks - object with several callback methods
	 * @param {function} callbacks.onNoConflicts
	 * @param {function} callbacks.onSkipConflicts
	 * @param {function} callbacks.onReplaceConflicts
	 * @param {function} callbacks.onChooseConflicts
	 * @param {function} callbacks.onCancel
	 */
	checkExistingFiles: function (selection, callbacks) {
		var self = this;
		var fileList = this.fileList;
		var conflicts = [];
		// only keep non-conflicting uploads
		selection.uploads = _.filter(selection.uploads, function(upload) {
			var file = upload.getFile();
			if (file.relativePath || file.isDirectory) {
				// can't check in subfolder contents, let backend handle this.
				// Ein leerer Ordner überschreibt nichts, und sein Name allein sagt
				// nicht, wo er liegt: „Akte/Leer“ galt als Konflikt mit „Leer“.
				return true;
			}
			if (!fileList) {
				// no list to check against
				return true;
			}

			var currentDirectory = fileList.getCurrentDirectory();
			var targetFolder = upload.getTargetFolder();
			// let backend handle the conflict check if files are dragged into another folder
			if (targetFolder && currentDirectory && currentDirectory !== targetFolder) {
				return true;
			}

			var fileInfo = fileList.findFile(self.sanitizeFileName(file.name));
			if (fileInfo) {
				var sharePermission = parseInt($("#sharePermission").val());
				if (sharePermission === (OC.PERMISSION_READ | OC.PERMISSION_CREATE)) {
					OC.Notification.show(t('files', 'The file {file} already exists', {file: fileInfo.name}, undefined, {escape: false}), {type: 'error'});
					return false;
				}
				conflicts.push([
					// original
					_.extend(fileInfo, {
						directory: fileInfo.directory || fileInfo.path || fileList.getCurrentDirectory()
					}),
					// replacement (File object)
					upload
				]);
				return false;
			}
			return true;
		});

		if (conflicts.length) {
			// wait for template loading
			OC.dialogs.fileexists(null, null, null, this).done(function () {
				_.each(conflicts, function (conflictData) {
					OC.dialogs.fileexists(conflictData[1], conflictData[0], conflictData[1].getFile(), this);
				});
			});
		}

		// upload non-conflicting files
		// note: when reaching the server they might still meet conflicts
		// if the folder was concurrently modified, these will get added
		// to the already visible dialog, if applicable
		callbacks.onNoConflicts(selection);
	},

	/**
	 * Return the sanitized file name.
	 *
	 * @return {String} file name
	 */
	sanitizeFileName: function(fileName) {
		return fileName.trim();
	},

	_hideProgressBar: function() {
		var self = this;
		this._assemblyPercent = null;
		window.clearInterval(this._progressBarInterval);
		if (!this.$uploadprogressbar) {
			// inzwischen abgebaut (destroy)
			return;
		}
		$('#uploadprogresswrapper .stop').fadeOut();
		this.$uploadprogressbar.fadeOut(function() {
			// Der Rückruf läuft erst nach dem Ausblenden (~400 ms). Baut ein
			// Ansichtswechsel den Uploader in dieser Zeit ab, steht in
			// $uploadEl bereits null (destroy()) — der Griff liefe ins Leere.
			// Gemessen als TypeError nach Upload plus zügigem Wechsel.
			if (self.$uploadEl) {
				self.$uploadEl.trigger(new $.Event('resized'));
			}
		});
	},

	_showProgressBar: function() {
		this.$uploadprogressbar.fadeIn();
		this.$uploadEl.trigger(new $.Event('resized'));
		if (this._progressBarInterval) {
			window.clearInterval(this._progressBarInterval);
		}
		this._progressBarInterval = window.setInterval(_.bind(this._updateProgressBar, this), 1000);
		this._lastProgress = 0;
		// Die Zeit des letzten Fortschritts stammt sonst aus der vorigen
		// Uebertragung. Meldet die neue ihr erstes Fortschrittsereignis mit
		// 0 Bytes, bevor der erste Takt des Waechters laeuft, sieht er
		// "kein Fortschritt seit Minuten" und startet sie sofort neu - nach
		// einer laengeren Pause traf das die fortgesetzte Uebertragung.
		this._lastProgressTime = new Date().getTime();
		this._assemblyPercent = null;
	},

	_updateProgressBar: function() {
		var progress = parseInt(this.$uploadprogressbar.attr('data-loaded'), 10);
		var total = parseInt(this.$uploadprogressbar.attr('data-total'), 10);
		if (progress !== this._lastProgress) {
			this._lastProgress = progress;
			this._lastProgressTime = new Date().getTime();
		} else {
			if (progress >= total) {
				// change message if we stalled at 100%
				this.$uploadprogressbar.find('.label .desktop').text(this._assemblyPercent === null
					? t('files', 'Processing files...')
					: t('files', 'Processing files ({percent} %)...', {percent: this._assemblyPercent}));
			}
			if (new Date().getTime() - this._lastProgressTime >= this._uploadStallTimeout * 1000 ) {
				if (progress >= total) {
					// Alle Bytes sind uebertragen — der Server assembliert
					// noch (Legacy-Chunking: der letzte Chunk-PUT antwortet
					// erst nach der Assembly; v2-Chunking: der finale MOVE
					// laeuft). Das dauert bei grossen Dateien Minuten; ein
					// retry() wuerde die laufende Assembly abbrechen.
					return;
				}
				// TODO: move to "fileuploadprogress" event instead and use data.uploadedBytes
				// stalling needs to be checked here because the file upload no longer triggers events
				// restart upload
				this.log('progress stalled'); // retry chunk (and prevent IE from dying)
				_.each(this._uploads, function(upload) {
					if (!upload.data) {
						return;
					}
					// Nur laufende Uploads retrien, nicht fertige/abgebrochene
					// (bei unbekanntem Zustand wie bisher retrien).
					if (upload.data.state && upload.data.state() !== 'pending') {
						return;
					}
					// Legacy-Public-Chunking hat keinen Resume-Pfad — ein
					// Abbruch waere endgueltig, daher lieber weiterlaufen
					// lassen (schlaegt bei totem Netz browserseitig fehl).
					if (upload.data.isLegacyChunk) {
						return;
					}
					upload.retry();
				});
			}
		}
	},

	/**
	 * Returns whether the given file is known to be a received shared file
	 *
	 * @param {Object} file file
	 * @return {bool} true if the file is a shared file
	 */
	_isReceivedSharedFile: function(file) {
		// Die eigene Liste, nicht window.FileList: ausserhalb der Dateien
		// (Start) ist das der FileList-Konstruktor des Browsers, und
		// "findFileEl is not a function" brach jedes Hochladen ab.
		if (!this.fileList) {
			return false;
		}
		var $tr = this.fileList.findFileEl(file.name);
		if (!$tr.length) {
			return false;
		}

		return ($tr.attr('data-mounttype') === 'shared-root' && $tr.attr('data-mime') !== 'httpd/unix-directory');
	},

	/**
	 * Baut den Uploader ab.
	 *
	 * Der Uploader gehört der Dateiliste, die ihn erzeugt hat. Wird sie
	 * abgebaut, müssen auch seine Bindungen außerhalb des Upload-Feldes weg:
	 * $(window) (beforeunload), der Abbrechen-Knopf der Fortschrittsanzeige
	 * und der Intervall-Zähler der Fortschrittsanzeige.
	 *
	 * Laufende Uploads bringt er vorher zu Ende (siehe _detach): Wer während
	 * des Hochladens zu den Favoriten wechselte, verlor sie ohne ein Wort.
	 */
	destroy: function() {
		if (this._widget && (this.isProcessing() || this._finalizing > 0 || OC.dialogs._fileexistsshown)) {
			this._detach();
			return;
		}

		if (this.$uploadEl) {
			this.$uploadEl.removeData('oc-uploader');
		}

		window.clearInterval(this._progressBarInterval);
		this._progressBarInterval = null;

		var ns = this._eventNamespace;
		if (ns) {
			$(window).off(ns);
			$('#uploadprogresswrapper .stop').off(ns);
			if (this.$uploadEl) {
				this.$uploadEl.off(ns);
			}
			this._eventNamespace = null;
		}

		if (this.$uploadEl && this.$uploadEl.data('blueimp-fileupload')) {
			this.$uploadEl.fileupload('destroy');
		}

		// Abonnenten dieses Uploaders (die Dateiliste) lösen
		this.off();

		this.fileList = null;
		this.$uploadEl = null;
		this.$uploadprogressbar = null;
	},

	/**
	 * Löst den Uploader von seiner Dateiliste, solange noch etwas läuft oder
	 * auf eine Antwort im Konfliktdialog wartet.
	 *
	 * Eingabefeld und Fortschrittsanzeige verlassen dafür das Markup der
	 * Ansicht: Das wird gleich ersetzt, und jQuery räumt dabei alles ab, was
	 * daran hängt. Das Fortschrittsfeld samt Abbrechen und die Warnung beim
	 * Verlassen der Seite bleiben. Danach liegt er ohne Arbeit in der Seite.
	 */
	_detach: function() {
		var fileList = this.fileList;
		if (!fileList) {
			return;
		}
		// Ab hier gehört das Ablegen der nächsten Ansicht
		this._widget.option('dropZone', $());
		// Die Bibliothek tauscht das Feld nach jeder Auswahl gegen eine Kopie
		this.$uploadEl = this._widget.element;
		var $parked = this.$uploadEl.add(this.$uploadprogressbar.parent());
		$parked.find('[id]').addBack('[id]').removeAttr('id');
		$('<div class="hidden" aria-hidden="true"></div>').append($parked).appendTo(document.body);

		if (!this.url) {
			this.url = function(fileName, dir) {
				return fileList.getUploadUrl(fileName, dir);
			};
		}
		this.fileList = null;
		this.off();

		// Wer inzwischen wieder in „Alle Dateien“ ist, soll sie dort auch sehen
		var show = function(fileName, dir) {
			var current = window.OCA && OCA.Files && OCA.Files.App && OCA.Files.App.fileList;
			if (current) {
				current.addAndFetchFileInfo(fileName, dir);
			}
		};
		this.on('done', function(e, upload) {
			show(upload.getFileName(), upload.getFullPath());
		});
		this.on('createdfolder', function(path) {
			show(OC.basename(path), OC.dirname(path));
		});
	},

	/**
	 * Initialize the upload object
	 *
	 * @param {Object} $uploadEl upload element
	 * @param {Object} options
	 * @param {OCA.Files.FileList} [options.fileList] file list object
	 * @param {OC.Files.Client} [options.filesClient] files client object
	 * @param {Object} [options.dropZone] drop zone for drag and drop upload
	 * @param {String|function} [options.url] optional target url or function
	 */
	init: function($uploadEl, options) {
		var self = this;
		options = options || {};

		// Eigener Ereignis-Namensraum, bevor die erste Bindung gesetzt wird
		var ns = this._eventNamespace = '.ocuploader' + (OC.Uploader._nextInstanceId++);

		this._uploads = {};
		this._knownDirs = {};

		this.fileList = options.fileList;
		this.filesClient = options.filesClient || OC.Files.getClient();
		this.davClient = new OC.Files.Client({
			host: this.filesClient.getHost(),
			root: OC.linkToRemoteBase('dav'),
			useHTTPS: OC.getProtocol() === 'https',
			userName: this.filesClient.getUserName(),
			password: this.filesClient.getPassword()
		});

		if (options.url) {
			this.url = options.url;
		}
		if (options.uploadStallTimeout) {
			this._uploadStallTimeout = options.uploadStallTimeout;
		}

		$uploadEl = $($uploadEl);
		this.$uploadEl = $uploadEl;
		// Der Uploader ist ueber sein Eingabefeld auffindbar. Das Upload-Panel
		// der Schale (core/js/owncloud-online-screens.js) kennt nur das Feld und
		// die Ereignisdaten; um eine Uebertragung anzuhalten und fortzusetzen,
		// braucht es das zugehoerige OC.FileUpload-Objekt - und das fuehrt nur
		// dieser Uploader (getUpload).
		$uploadEl.data('oc-uploader', this);

		this.$uploadprogressbar = $('#uploadprogressbar');

		if ($uploadEl.exists()) {
			$('#uploadprogresswrapper .stop').on('click' + ns, function() {
				self.cancelUploads();
			});

			this.fileUploadParam = {
				type: 'PUT',
				dropZone: options.dropZone, // restrict dropZone to content div
				autoUpload: false,
				// Upload several files at once instead of strictly one-at-a-time.
				// Over HTTP/2 these multiplex on a single connection (no extra
				// TCP/TLS handshakes), so many-small-files uploads finish roughly
				// limitConcurrentUploads× faster. The conflict/autorename pass still
				// gathers the whole selection up front (see the add() callback), so
				// only the upload dispatch becomes concurrent. Keep the cap modest so
				// a drop of a few multi-GB files does not open that many parallel
				// multi-GB transfers and starve php-fpm workers.
				sequentialUploads: false,
				limitConcurrentUploads: options.limitConcurrentUploads || 4,
				maxRetries: options.uploadStallRetries || 3,
				retryTimeout: 500,
				change: function(e, data) {
					self._skipUnreadable(data);
				},
				drop: function(e, data) {
					// lehnt die Dateiliste das Ziel ab, wird ohnehin nichts hochgeladen
					if (!e.isDefaultPrevented()) {
						self._skipUnreadable(data);
					}
				},
				//singleFileUploads is on by default, so the data.files array will always have length 1
				/**
				 * on first add of every selection

				 * - on conflict show dialog
				 *   - skip all -> remember as single skip action for all conflicting files
				 *   - replace all -> remember as single replace action for all conflicting files
				 *   - choose -> show choose dialog
				 *     - mark files to keep
				 *       - when only existing -> remember as single skip action
				 *       - when only new -> remember as single replace action
				 *       - when both -> remember as single autorename action
				 * - start uploading selection
				 * @param {object} e
				 * @param {object} data
				 * @returns {boolean}
				 */
				add: function(e, data) {
					self.log('add', e, data);
					var that = $(this), freeSpace;

					var upload = new OC.FileUpload(self, data);
					// can't link directly due to jQuery not liking cyclic deps on its ajax object
					data.uploadId = upload.getId();

					// we need to collect all data upload objects before
					// starting the upload so we can check their existence
					// and set individual conflict actions. Unfortunately,
					// there is only one variable that we can use to identify
					// the selection a data upload is part of, so we have to
					// collect them in data.originalFiles turning
					// singleFileUploads off is not an option because we want
					// to gracefully handle server errors like 'already exists'

					// create a container where we can store the data objects
					if ( ! data.originalFiles.selection ) {
						// initialize selection and remember number of files to upload
						data.originalFiles.selection = {
							uploads: [],
							filesToUpload: data.originalFiles.length,
							totalBytes: 0
						};
					}
					// TODO: move originalFiles to a separate container, maybe inside OC.Upload
					var selection = data.originalFiles.selection;

					// add uploads
					if ( selection.uploads.length < selection.filesToUpload ) {
						// remember upload
						selection.uploads.push(upload);
					}

					//examine file
					var file = upload.getFile();
					try {
						// FIXME: not so elegant... need to refactor that method to return a value
						Files.isFileNameValid(file.name);
					}
					catch (errorMessage) {
						data.textStatus = 'invalidcharacters';
						data.errorThrown = errorMessage;
					}

					if (data.targetDir) {
						upload.setTargetFolder(data.targetDir);
						delete data.targetDir;
					}

					// in case folder drag and drop is not supported file will point to a directory
					// http://stackoverflow.com/a/20448357
					if ( ! file.type && file.size % 4096 === 0 && file.size <= 102400) {
						var dirUploadFailure = false;
						try {
							var reader = new FileReader();
							reader.readAsBinaryString(file);
						} catch (NS_ERROR_FILE_ACCESS_DENIED) {
							//file is a directory
							dirUploadFailure = true;
						}

						if (dirUploadFailure) {
							data.textStatus = 'dirorzero';
							data.errorThrown = t('files',
								'Unable to upload {filename} as it is a directory or has 0 bytes',
								{filename: file.name}
							);
						}
					}

					// only count if we're not overwriting an existing shared file
					if (self._isReceivedSharedFile(file)) {
						file.isReceivedShare = true;
					} else {
						// add size (leere Ordner haben keine)
						selection.totalBytes += file.size || 0;
					}

					// check free space
					// #free_space ist direkt nach Seitenload leer (Wert kommt
					// asynchron via getstoragestats) — '' wuerde als 0
					// verglichen und jeden Upload faelschlich ablehnen
					freeSpace = parseInt($('#free_space').val(), 10);
					if (!isNaN(freeSpace) && freeSpace >= 0 && selection.totalBytes > freeSpace) {
						data.textStatus = 'notenoughspace';
						data.errorThrown = t('files',
							'Not enough free space, you are uploading {size1} but only {size2} is left', {
							'size1': humanFileSize(selection.totalBytes),
							'size2': humanFileSize(freeSpace)
						});
					}

					// end upload for whole selection on error
					if (data.errorThrown) {
						// trigger fileupload fail handler
						var fu = that.data('blueimp-fileupload') || that.data('fileupload');
						fu._trigger('fail', e, data);
						return false; //don't upload anything
					}

					// check existing files when all is collected
					if ( selection.uploads.length >= selection.filesToUpload ) {

						//remove our selection hack:
						delete data.originalFiles.selection;

						var callbacks = {

							onNoConflicts: function (selection) {
								self.submitUploads(selection.uploads);
							},
							onSkipConflicts: function (selection) {
								//TODO mark conflicting files as toskip
							},
							onReplaceConflicts: function (selection) {
								//TODO mark conflicting files as toreplace
							},
							onChooseConflicts: function (selection) {
								//TODO mark conflicting files as chosen
							},
							onCancel: function (selection) {
								$.each(selection.uploads, function(i, upload) {
									upload.abort();
								});
							}
						};

						_.each(selection.uploads, function(upload) {
							self.trigger('beforeadd', upload);
						});

						self.checkExistingFiles(selection, callbacks);

					}

					return true; // continue adding files
				},
				/**
				 * called after the first add, does NOT have the data param
				 * @param {object} e
				 */
				start: function(e) {
					self.log('start', e, null);
					//hide the tooltip otherwise it covers the progress bar
					$('#upload').tooltip('hide');
				},
				fail: function(e, data) {
					var upload = self.getUpload(data);
					// Ein einzelner vorübergehender Fehler (Netzabbruch, 408, 429,
					// 5xx außer 501/507 - etwa ein Proxy-Timeout oder ein
					// PHP-FPM-Neustart) verwarf bisher den ganzen Upload. Bei einer
					// 44-GB-Datei sind das rund 4 400 Chunks über Stunden; ein
					// Aussetzer genügte. Solche Fehler laufen jetzt über dieselbe
					// Fortsetzung wie ein Stillstand: bereits hochgeladene Chunks
					// werden gelistet und der Upload setzt dort wieder an. Nur für
					// v2-Chunking angemeldeter Nutzer - das Legacy-Chunking der
					// öffentlichen Links setzt auf dem letzten Chunk zusammen und
					// kann nicht gefahrlos wiederholt werden.
					if (upload && upload.data && !upload.data.stalled
						&& upload.data.isChunked && !upload.data.isLegacyChunk
						&& OC.getCurrentUser().uid && data.textStatus !== 'abort'
						&& self._isTransientUploadError(upload.getResponseStatus())) {
						self.log('vorübergehender Fehler, Fortsetzung', e, upload);
						upload.data.stalled = true;
						upload.data.transientError = true;
					}
					// Only chunked uploads can be resumed: the retry below lists the
					// already-uploaded chunks under uploads/<uid>/<id>. A non-chunked
					// single PUT — every public-link upload, and any file below
					// maxChunkSize — has nothing to resume, and OC.getCurrentUser().uid
					// is null on a public page. Entering this branch there produced a
					// bogus PROPFIND /remote.php/dav/uploads/null/<id> whose 401 tripped
					// the global ajax handler into a 5-second full-page reload. Guard it
					// so non-chunked/anonymous failures fall through to the normal,
					// non-reloading fail handling below.
					if (upload && upload.data && upload.data.stalled
						&& upload.data.isChunked && OC.getCurrentUser().uid) {
						self.log('retry', e, upload);
						// jQuery Widget Factory uses "namespace-widgetname" since version 1.10.0:
						var fu = $(this).data('blueimp-fileupload') || $(this).data('fileupload'),
							retries = upload.data.retries || 0,
							giveUp = function () {
								upload.isWaitingForRetry = false;
								fu._trigger('fail', e, data);
							},
							retry = function () {
								var uid = OC.getCurrentUser().uid;
								// In der Wartepause abgebrochen: nicht fortsetzen.
								if (upload.aborted) {
									return;
								}
								upload.uploader.davClient.getFolderContents(
									'uploads/' + uid + '/' + upload.getId()
								)
								.done(function (status, files) {
									// Abbruch, während die Blöcke gelistet wurden.
									if (upload.aborted) {
										return;
									}
									data.uploadedBytes = 0;
									_.each(files, function(file) {
										// only count numeric file names to omit .file and .file.zsync
										if (!isNaN(parseFloat(file.name))
											&& isFinite(file.name)
											// only count full chunks
											&& file.size === fu.options.maxChunkSize
										) {
											data.uploadedBytes += file.size;
										}
									});

									// clear the previous data:
									upload.isWaitingForRetry = false;
									upload.data.stalled = false;
									data.data = null;
									// overwrite chunk
									delete data.headers['If-None-Match'];
									data.submit();
								})
								.fail(function (status, ex) {
									if (upload.aborted) {
										return;
									}
									self.log('failed to retry', status, ex);
									giveUp();
								});
							};
						// Wer seit dem letzten Versuch weitergekommen ist, bekommt
						// wieder alle Versuche: ein langer Upload darf über Stunden
						// verteilte Einzelaussetzer überstehen.
						if (data.uploadedBytes > (upload.data.retryBytes || 0)) {
							retries = 0;
							upload.data.rejectedChunks = 0;
						}
						if (upload.data.transientError) {
							upload.data.rejectedChunks = (upload.data.rejectedChunks || 0) + 1;
						}
						if (data.uploadedBytes < data.files[0].size
							&& retries < fu.options.maxRetries
							&& !(upload.data.rejectedChunks > self._maxRejectedChunks)
							&& !upload.data.isUnreadable) {
							retries += 1;
							upload.data.retries = retries;
							upload.data.retryBytes = data.uploadedBytes;
							// Serverfehler brauchen länger als ein Stillstand, bis der
							// Dienst wieder antwortet (5, 10, 15 s statt 0,5 s-Schritten).
							var pause = upload.data.transientError
								? retries * 5000
								: retries * fu.options.retryTimeout;
							upload.data.transientError = false;
							upload.isWaitingForRetry = true;
							var timer = window.setTimeout(retry, pause);
							// Eine von Anfang an gesperrte Datei gibt der Browser auch
							// nach der Pause nicht her. Ging schon etwas durch, bleibt
							// es beim Warten: Netzlaufwerke kommen zurück.
							if (!data.uploadedBytes) {
								upload.isReadable().done(function (readable) {
									if (!readable && upload.isWaitingForRetry) {
										window.clearTimeout(timer);
										upload.data.isUnreadable = true;
										giveUp();
									}
								});
							}
							return;
						}
						// Retries erschoepft (oder alle Bytes bereits
						// uebertragen, dann gibt es nichts zu resumen): in die
						// normale Fail-Verarbeitung unten durchfallen —
						// Notification, Progressbar und upload.fail()-Cleanup.
						// Der fruehere fu.prototype.options.fail-Aufruf war
						// kaputt (fu ist die Widget-Instanz, kein Konstruktor,
						// und die Prototype-Options definieren kein fail).
						// stalled zuruecksetzen, damit ein spaeterer Resubmit
						// nicht wieder im Retry-Zweig landet.
						upload.data.stalled = false;
					}

					// Die Abonnenten erfahren erst jetzt davon: Was nach einer Pause
					// weiterläuft, ist nicht gescheitert.
					self.trigger('fail', e, data);

					var status = null;
					if (upload) {
						status = upload.getResponseStatus();
					}
					self.log('fail', e, upload);
					// Progressbar (und damit den Stall-Watchdog-Interval) nur
					// stoppen, wenn keine weiteren Uploads laufen — bei
					// parallelen Uploads wuerde ein einzelner Fehlschlag sonst
					// Anzeige und Stall-Erkennung der uebrigen deaktivieren.
					// defer analog zum done-Pfad: der fehlgeschlagene Upload
					// kann selbst noch kurz als pending gelten.
					_.defer(function() {
						if (!self.isProcessing()) {
							self._hideProgressBar();
						}
					});

					if (data.textStatus === 'abort') {
						if (!data.skipped) {
							self.showUploadCancelMessage();
						}
					} else if (status === 412) {
						// file already exists
						self.showConflict(upload);
					} else if (status === 403) {
						// permission denied
						var response = upload.getResponse();
						message = response.message;
						// If the message comes from a storage wrapper exception it should be already
						// translated. Otherwise we have a default exception message and translate it here
						if (!message || message === 'You don’t have permission to upload or create files here') {
							message = t('files', 'You don’t have permission to upload or create files here');
						} else if (OCA.Files && OCA.Files.Files) {
							// bekannte englische DAV-Meldungen („Writing the file was
							// not allowed“) übersetzt statt roh
							message = OCA.Files.Files.translateServerMessage(message);
						}
						OC.Notification.show(message, {type: 'error'});
					} else if (status === 404) {
						// target folder does not exist any more
						var dir = upload.getFullPath();
						if (dir && dir !== '/') {
							OC.Notification.show(t('files', 'Target folder "{dir}" does not exist any more', {dir: dir}, undefined, {escape: false}), {type: 'error'});
						} else {
							OC.Notification.show(t('files', 'Target folder does not exist any more'), {type: 'error'});
						}
						self.cancelUploads();
					} else if (status === 423) {
						// file is locked
						OC.Notification.show(t('files', 'The file {file} is currently locked, please try again later', {file: upload.getFileName()}, undefined, {escape: false}), {type: 'error'});
					} else if (status === 507) {
						// not enough space
						OC.Notification.show(t('files', 'Not enough free space'), {type: 'error'});
						self.cancelUploads();
					} else if (upload && status === 0 && data.errorThrown !== 'timeout') {
						upload.isReadable().done(function(readable) {
							OC.Notification.show(t('files', 'Failed to upload the file "{fileName}": {error}', {
								fileName: upload.getFileName(),
								error: readable
									? t('files', 'no connection to the server')
									: t('files', 'The browser cannot read it. It may be open in another program or have changed since you selected it.')
							}, undefined, {escape: false}), {type: 'error'});
						});
					} else {
						// HTTP connection problem or other error
						var message = '';
						if (upload) {
							var response = upload.getResponse();
							// Servermeldung übersetzt; ohne Meldung nur der Status,
							// denn den Dateinamen nennt der Satz schon
							var error = response.httpError || ((OCA.Files && OCA.Files.Files)
								? OCA.Files.Files.translateServerMessage(response.message)
								: response.message);
							if (!error) {
								error = status
									? t('files', 'server response {status}', {status: status})
									: t('files', 'no connection to the server');
							}
							message = t('files', 'Failed to upload the file "{fileName}": {error}', {fileName: upload.getFileName(), error: error}, undefined, {escape: false});
						}

						OC.Notification.show(message || data.errorThrown, {type: 'error'});
					}

					if (upload) {
						upload.fail();
					}
				},
				/**
				 * called for every successful upload
				 * @param {object} e
				 * @param {object} data
				 */
				done:function(e, data) {
					var upload = self.getUpload(data);
					var that = $(this);
					self.log('done', e, upload);
					upload.isDone = true;

					var status = upload.getResponseStatus();
					if (status < 200 || status >= 300) {
						// trigger fail handler
						var fu = that.data('blueimp-fileupload') || that.data('fileupload');
						fu._trigger('fail', e, data);
						return;
					}
				},
				/**
				 * called after last upload
				 * @param {object} e
				 * @param {object} data
				 */
				stop: function(e, data) {
					self.log('stop', e, data);
				}
			};

			if (options.maxChunkSize) {
				this.fileUploadParam.maxChunkSize = options.maxChunkSize;
			}

			// initialize jquery fileupload (blueimp)
			var fileupload = this.$uploadEl.fileupload(this.fileUploadParam);
			// jQuery Widget Factory uses "namespace-widgetname" since version 1.10.0
			this._widget = this.$uploadEl.data('blueimp-fileupload') || this.$uploadEl.data('fileupload');

			if (this._supportAjaxUploadWithProgress()) {
				//remaining time
				var bufferSize = 20;
				var buffer = [];
				var bufferIndex = 0;
				var bufferTotal = 0;
				var filledBufferSize = 0;
				for(var i = 0; i < bufferSize;i++){
					buffer[i] = 0;
				}

				// add progress handlers
				fileupload.on('fileuploadadd' + ns, function(e, data) {
					self.log('progress handle fileuploadadd', e, data);
					self.trigger('add', e, data);
				});
				// add progress handlers
				fileupload.on('fileuploadstart' + ns, function(e, data) {
					self.log('progress handle fileuploadstart', e, data);
					$('#uploadprogresswrapper .stop').show();
					$('#uploadprogresswrapper .label').show();
					self.$uploadprogressbar.progressbar({value: 0});
					self.$uploadprogressbar.find('.ui-progressbar-value').
						html('<em class="label inner"><span class="desktop">'
							+ t('files', 'Uploading...')
							+ '</span><span class="mobile">'
							+ t('files', '...')
							+ '</span></em>');
					self.$uploadprogressbar.tooltip();
					self._showProgressBar();
					self.trigger('start', e, data);
				});
				fileupload.on('fileuploadprogress' + ns, function(e, data) {
					self.log('progress handle fileuploadprogress', e, data);
					//TODO progressbar in row
					self.trigger('progress', e, data);
				});
				fileupload.on('fileuploadprogressall' + ns, function(e, data) {
					self.log('progress handle fileuploadprogressall', e, data);
					var progress = (data.loaded / data.total) * 100;
					var remainingBits = (data.total - data.loaded) * 8;
					var remainingSeconds = remainingBits / data.bitrate;

					//Take the average remaining seconds of the last bufferSize events
					//to prevent fluctuation and provide a smooth experience
					if (isFinite(remainingSeconds) && remainingSeconds >= 0) {
						bufferTotal = bufferTotal - (buffer[bufferIndex]) + remainingSeconds;
						buffer[bufferIndex] = remainingSeconds;
						bufferIndex = (bufferIndex + 1) % bufferSize;
						if (filledBufferSize < bufferSize) {
							filledBufferSize++;
						}
					}

					if (!oc_appconfig.files.hide_upload_estimation) {
						var smoothRemainingSeconds = (bufferTotal / filledBufferSize);
						var h = moment.duration(smoothRemainingSeconds, "seconds").humanize();
						self.$uploadprogressbar.find('.label .mobile').text(h);
						self.$uploadprogressbar.find('.label .desktop').text(h);
					}

					self.$uploadprogressbar.attr('data-loaded', data.loaded);
					self.$uploadprogressbar.attr('data-total', data.total);
					self.$uploadprogressbar.attr('original-title',
						t('files', '{loadedSize} of {totalSize} ({bitrate})' , {
							loadedSize: humanFileSize(data.loaded),
							totalSize: humanFileSize(data.total),
							bitrate: humanFileSize(data.bitrate) + '/s'
						})
					);
					self.$uploadprogressbar.progressbar('value', progress);
					self.trigger('progressall', e, data);
				});
				fileupload.on('fileuploadstop' + ns, function(e, data) {
					self.log('progress handle fileuploadstop', e, data);

					self.clear();
					self.trigger('stop', e, data);
				});
				fileupload.on('fileuploadfail' + ns, function(e, data) {
					self.log('progress handle fileuploadfail', e, data);
					//if user pressed cancel hide upload progress bar and cancel button
					if (data.errorThrown === 'abort') {
						self._hideProgressBar();
					}
				});

				fileupload.on('fileuploadchunksend' + ns, function(e, data) {
					// modify the request to adjust it to our own chunking
					var upload = self.getUpload(data);
					var range = data.contentRange.split(' ')[1];

					if (upload.data.isLegacyChunk) {
						// Public link: legacy "-chunking-" protocol against
						// public.php/webdav. Append the chunk suffix to the normal
						// upload URL and tag the request with OC-Chunked; the server
						// caches each chunk and assembles them on the last one.
						var startByte = parseInt(range.split('/')[0].split('-')[0], 10);
						var index = Math.floor(startByte / self.fileUploadParam.maxChunkSize);
						var baseUrl = upload.uploader.fileList.getUploadUrl(upload.getFileName(), upload.getFullPath());
						data.url = baseUrl +
							'-chunking-' + upload.data.legacyTransferId +
							'-' + upload.data.legacyChunkCount +
							'-' + index;
						data.headers = data.headers || {};
						data.headers['OC-Chunked'] = '1';
						delete data.contentRange;
						delete data.headers['Content-Range'];
						return;
					}

					var chunkId = range.split('/')[0].split('-')[0];
					data.url = OC.getRootPath() +
						'/remote.php/dav/uploads' +
						'/' + encodeURIComponent(OC.getCurrentUser().uid) +
						'/' + encodeURIComponent(upload.getId()) +
						'/' + encodeURIComponent(chunkId);
					// Die Versuche beginnen erst nach einem Fortschritt neu (retryBytes
					// in fail). Hier zurückgesetzt, ging ein abgewiesener Block ohne
					// Ende und ohne Meldung immer wieder an den Server.
					delete data.contentRange;
					delete data.headers['Content-Range'];
				});
				fileupload.on('fileuploadchunkdone' + ns, function(e, data) {
					$(data.xhr().upload).unbind('progress');
				});
				fileupload.on('fileuploaddone' + ns, function(e, data) {
					var upload = self.getUpload(data);
					// Nach dem letzten Chunk setzt der Server die Datei zusammen
					// (MOVE, bei großen Dateien Minuten); die Uploads gelten dann
					// nicht mehr als "pending", der Schutz vor dem Neuladen der
					// Seite muss diese Phase trotzdem abdecken.
					self._finalizing++;
					// Das Fortschrittsfeld der Schale wartet darauf mit „Fertig“
					upload.finished = upload.done();
					upload.finished.always(function() {
						self._finalizing = Math.max(0, self._finalizing - 1);
					}).then(function() {
						self.trigger('done', e, upload);
						// defer because sometimes the current upload is still in pending
						// state but frees itself afterwards
						_.defer(function() {
							// don't hide if there are more files to process
							if (!self.isProcessing()) {
								self._hideProgressBar();
							}
						});
					}).fail(function(status, response) {
						var message = response.message;
						self._hideProgressBar();
						if (status === 507) {
							// not enough space
							OC.Notification.show(message || t('files', 'Not enough free space'), {type: 'error'});
							self.cancelUploads();
						} else if (status === 409) {
							OC.Notification.show(message || t('files', 'Target folder does not exist any more'), {type: 'error'});
						} else {
							OC.Notification.show(message || t('files', 'Error when assembling chunks, status code {status}', {status: status}), {type: 'error'});
						}
						self.trigger('fail', e, data);
					});
				});
				fileupload.on('fileuploaddrop' + ns, function(e, data) {
					self.trigger('drop', e, data);
				});

			}
		}

		// Solange hochgeladen wird, darf die globale Fehlerbehandlung die Seite
		// bei einem Verbindungsabbruch nicht neu laden (core/js/js.js).
		if (OC._uploadInProgressChecks) {
			OC._uploadInProgressChecks.push(function() {
				return self.isProcessing() || self._finalizing > 0;
			});
		}

		// warn user not to leave the page while upload is in progress
		$(window).on('beforeunload' + ns, function(e) {
			if (self.isProcessing()) {
				return t('files', 'File upload is in progress. Leaving the page now will cancel the upload.');
			}
		});

		//add multiply file upload attribute to all browsers except konqueror (which crashes when it's used)
		if (navigator.userAgent.search(/konqueror/i) === -1) {
			this.$uploadEl.attr('multiple', 'multiple');
		}

		return this.fileUploadParam;
	}
}, OC.Backbone.Events);
