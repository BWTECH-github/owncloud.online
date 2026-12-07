/**
 * ownCloud
 *
 * @author Juan Pablo Villafañez Ramos <jvillafanez@owncloud.com>
 * @author Jesus Macias Portela <jesus@owncloud.com>
 * @copyright Copyright (c) 2018, ownCloud GmbH
 *
 * This file is licensed under the Affero General Public License version 3
 * or later.
 *
 * See the COPYING-README file.
 *
 */

if (!OCA.External) {
	OCA.External = {};
}

if (!OCA.External.StatusManager) {
	OCA.External.StatusManager = {};
}

OCA.External.StatusManager = {

	mountStatus: null,
	mountPointList: null,

	/**
	 * Function
	 * @param {callback} afterCallback
	 */

	getMountStatus: function (afterCallback) {
		var self = this;
		if (typeof afterCallback !== 'function' || self.isGetMountStatusRunning) {
			return;
		}

		if (self.mountStatus) {
			afterCallback(self.mountStatus);
		}
	},

	/**
	 * Function Check mount point status from cache
	 * @param {string} mount_point
	 */

	getMountPointListElement: function (mount_point) {
		var element;
		$.each(this.mountPointList, function (key, value) {
			if (value.mount_point === mount_point) {
				element = value;
				return false;
			}
		});
		return element;
	},

	/**
	 * Function Check mount point status from cache
	 * @param {string} mount_point
	 * @param {string} mount_point
	 */

	getMountStatusForMount: function (mountData, afterCallback) {
		var self = this;
		if (typeof afterCallback !== 'function' || self.isGetMountStatusRunning) {
			return $.Deferred().resolve();
		}

		var defObj;
		if (self.mountStatus[mountData.mount_point]) {
			defObj = $.Deferred();
			afterCallback(mountData, self.mountStatus[mountData.mount_point]);
			defObj.resolve();  // not really useful, but it'll keep the same behaviour
		} else {
			defObj = $.ajax({
				type: 'GET',
				url: OC.webroot + '/index.php/apps/files_external/' + ((mountData.type === 'personal') ? 'userstorages' : 'userglobalstorages') + '/' + mountData.id,
				data: {'testOnly' : false},
				success: function (response) {
					if (response && response.status === 0) {
						self.mountStatus[mountData.mount_point] = response;
					} else {
						var statusCode = response.status ? response.status : 1;
						var statusMessage = response.statusMessage ? response.statusMessage : t('files_external', 'Empty response from the server')
						// failure response with error message
						self.mountStatus[mountData.mount_point] = {
							type: mountData.type,
							status: statusCode,
							id: mountData.id,
							error: statusMessage,
							userProvided: response.userProvided
						};
					}
					afterCallback(mountData, self.mountStatus[mountData.mount_point]);
				},
				error: function (jqxhr, state, error) {
					var message;
					if (mountData.location === 3) {
						// In this case the error is because  mount point use Login credentials and don't exist in the session
						message = t('files_external', 'Couldn\'t access. Please logout and login to activate this mount point');
					} else {
						message = t('files_external', 'Couldn\'t get the information from the remote server: {code} {type}', {
							code: jqxhr.status,
							type: error
						});
					}
					self.mountStatus[mountData.mount_point] = {
						type: mountData.type,
						status: 1,
						location: mountData.location,
						error: message
					};
					afterCallback(mountData, self.mountStatus[mountData.mount_point]);
				}
			});
		}
		return defObj;
	},

	/**
	 * Function to get external mount point list from the files_external API
	 * @param {function} afterCallback function to be executed
	 */

	getMountPointList: function (afterCallback) {
		var self = this;
		if (typeof afterCallback !== 'function' || self.isGetMountPointListRunning) {
			return;
		}

		if (self.mountPointList) {
			afterCallback(self.mountPointList);
		} else {
			self.isGetMountPointListRunning = true;
			$.ajax({
				type: 'GET',
				url: OC.linkToOCS('apps/files_external/api/v1') + 'mounts?format=json',
				success: function (response) {
					self.mountPointList = [];
					_.each(response.ocs.data, function (mount) {
						var element = {};
						element.mount_point = mount.name;
						element.type = mount.scope;
						element.location = "";
						element.id = mount.id;
						element.backendText = mount.backend;
						element.backend = mount.class;

						self.mountPointList.push(element);
					});
					afterCallback(self.mountPointList);
				},
				error: function (jqxhr, state, error) {
					self.mountPointList = [];
					OC.Notification.show(t('files_external', 'Couldn\'t get the list of external mount points: {type}', 
						{type: error}), {type: 'error'}
					);
				},
				complete: function () {
					self.isGetMountPointListRunning = false;
				}
			});
		}
	},

	/**
	 * Function to manage action when a mountpoint status = 1 (Errored). Show a dialog to be redirected to settings page.
	 * @param {string} name MountPoint Name
	 */

	/**
	 * Der erste Satz des Fehlerdialogs: Einleitung und Meldung des Servers.
	 *
	 * Die Einleitung ist ein eigener Text mit Doppelpunkt am Ende; das
	 * Leerzeichen danach verlieren manche Übersetzungen (de: „Meldung:Leere
	 * Antwort …“), und eine Meldung mit eigenem Punkt ergab „..“. Ohne Meldung
	 * steht der allgemeine Verbindungsfehler da.
	 *
	 * @param {string} error Meldung des Servers
	 * @return {string}
	 */
	_errorSentence: function (error) {
		var meldung = String(error || '').trim().replace(/[.\s]+$/, '');
		if (!meldung) {
			return t('files_external', 'Storage connection error. See server log for details.');
		}
		return t('files_external', 'There was an error with message: ').trim() + ' ' + meldung + '.';
	},

	manageMountPointError: function (name) {
		this.getMountStatus($.proxy(function (allMountStatus) {
			if (allMountStatus.hasOwnProperty(name) && allMountStatus[name].status > 0 && allMountStatus[name].status < 7) {
				var mountData = allMountStatus[name];
				var fehler = this._errorSentence(mountData.error);
				if (mountData.type === "system") {
					// Die Kennwortabfrage nur, wenn Anmeldedaten fehlen (2) oder
					// abgelehnt wurden (4). Ist der Server nicht erreichbar (5, 6),
					// hilft ein neues Passwort nicht: dann die Fehlermeldung.
					if (mountData.userProvided && (mountData.status === 2 || mountData.status === 4)) {
						this.showCredentialsDialog(name, mountData);
					} else if (!OC.isUserAdmin()) {
						// Eine System-Einhängung ändert nur die Verwaltung. Die
						// Frage nach der „admin settings page“ führte hier auf die
						// persönliche Seite, wo es nichts zu ändern gibt.
						OC.dialogs.alert(fehler + ' ' + t('core', 'Please contact your administrator.'),
							t('files_external', 'External mount error'), undefined, true);
					} else {
						OC.dialogs.confirm(fehler + ' ' + t('files_external', 'Do you want to review the mount point configuration in the admin settings?'), t('files_external', 'External mount error'), function (e) {
							if (e === true) {
								OC.redirect(OC.generateUrl('/settings/admin?sectionid=storage'));
							}
						}, true);
					}
				} else {
					OC.dialogs.confirm(fehler + ' ' + t('files_external', 'Do you want to review the mount point configuration in your personal settings?'), t('files_external', 'External mount error'), function (e) {
						if (e === true) {
							OC.redirect(OC.generateUrl('/settings/personal?sectionid=storage'));
						}
					}, true);
				}
			}
		}, this));
	},

	/**
	 * Function to process a mount point in relation with their status, Called from Async Queue.
	 * @param {object} mountData
	 * @param {object} mountStatus
	 */

	processMountStatusIndividual: function (mountData, mountStatus) {

		var mountPoint = mountData.mount_point;
		if (mountStatus.status > 0) {
			if (OCA.External.StatusManager.Utils.isCorrectViewAndRootFolder()) {
				OCA.External.StatusManager.Utils.showIconError(mountPoint, $.proxy(OCA.External.StatusManager.manageMountPointError, OCA.External.StatusManager));
			}
			return false;
		} else {
			if (OCA.External.StatusManager.Utils.isCorrectViewAndRootFolder()) {
				OCA.External.StatusManager.Utils.restoreFolder(mountPoint);
				OCA.External.StatusManager.Utils.toggleLink(mountPoint, true, true);
			}
			return true;
		}
	},

	/**
	 * Function to process a mount point in relation with their status
	 * @param {object} mountData
	 * @param {object} mountStatus
	 */

	processMountList: function (mountList) {
		var mountStatus = OCA.External.StatusManager.mountStatus;
		var elementList = null;
		var ungeprueft = $();
		$.each(mountList, function (name, value) {
			var trElement = $('#fileList tr[data-file=\"' + OCA.External.StatusManager.Utils.jqSelEscape(value.mount_point) + '\"]'); //FileList.findFileEl(OCA.External.StatusManager.Utils.jqSelEscape(value.mount_point));
			if (elementList) {
				elementList = elementList.add(trElement);
			} else {
				elementList = trElement;
			}
			// Nur wer wirklich auf den Server wartet, zeigt „wird geprüft“: ein
			// Ergebnis aus dem Zwischenspeicher steht sofort fest, die Marke
			// blitzte sonst bei jedem Laden der Liste kurz auf.
			if (!mountStatus || !mountStatus[value.mount_point]) {
				ungeprueft = ungeprueft.add(trElement);
			}
		});

		if (elementList instanceof $) {
			if (OCA.External.StatusManager.Utils.isCorrectViewAndRootFolder()) {
				// Disable row until check status
				elementList.addClass('externalDisabledRow');
				OCA.External.StatusManager.Utils.toggleLink(elementList.find('a.name'), false, false);
				OCA.External.StatusManager.Utils.setStatusChip(ungeprueft, 'pruefung');
			}
		}
	},

	/**
	 * Function to process the whole mount point list in relation with their status (Async queue)
	 */

	launchFullConnectivityCheckOneByOne: function () {
		var self = this;
		// getMountPointList ruft nur mit einer Liste zurück (bei einem Fehler gar
		// nicht); der frühere Zweig für eine fehlende Liste mit der Meldung über
		// „Windows-Netzlaufwerke“ war unerreichbar.
		this.getMountPointList(function (list) {
			if (list && list.length > 0) {
				self.processMountList(list);

				if (!self.mountStatus) {
					self.mountStatus = {};
				}

				var ajaxQueue = [];
				$.each(list, function (key, value) {
					var queueElement = {
						funcName: $.proxy(self.getMountStatusForMount, self),
						funcArgs: [value,
							$.proxy(self.processMountStatusIndividual, self)]
					};
					ajaxQueue.push(queueElement);
				});

				var rolQueue = new OCA.External.StatusManager.RollingQueue(ajaxQueue, 4, function () {
					if (!self.notificationHasShown) {
						var showNotification = false;
						$.each(self.mountStatus, function (key, value) {
							// Jeder Fehlerstatus (1 bis 6), nicht nur der allgemeine:
							// Bei abgelehnter Anmeldung oder nicht erreichbarem
							// Server fehlte der Hinweis sonst.
							if (value.status > 0) {
								self.notificationHasShown = true;
								showNotification = true;
							}
						});
						if (showNotification) {
							OC.Notification.show(t('files_external', 'Some of the configured external mount points are not connected. Please click on the red row(s) for more information'), 
								{type: 'error'}
							);
						}
					}
				});
				rolQueue.runQueue();
			}
		});
	},


	/**
	 * Function to process a mount point list in relation with their status (Async queue)
	 * @param {object} mountListData
	 * @param {boolean} recheck delete cached info and force api call to check mount point status
	 */

	launchPartialConnectivityCheck: function (mountListData, recheck) {
		if (mountListData.length === 0) {
			return;
		}

		var self = this;
		var ajaxQueue = [];
		$.each(mountListData, function (key, value) {
			if (recheck && value.mount_point in self.mountStatus) {
				delete self.mountStatus[value.mount_point];
			}
			var queueElement = {
				funcName: $.proxy(self.getMountStatusForMount, self),
				funcArgs: [value,
					$.proxy(self.processMountStatusIndividual, self)]
			};
			ajaxQueue.push(queueElement);
		});
		new OCA.External.StatusManager.RollingQueue(ajaxQueue, 4).runQueue();
	},


	/**
	 * Function to relaunch some mount point status check
	 * @param {string} mountListNames
	 * @param {boolean} recheck delete cached info and force api call to check mount point status
	 */

	recheckConnectivityForMount: function (mountListNames, recheck) {
		if (mountListNames.length === 0) {
			return;
		}

		var self = this;
		var mountListData = [];

		if (!self.mountStatus) {
			self.mountStatus = {};
		}

		$.each(mountListNames, function (key, value) {
			var mountData = self.getMountPointListElement(value);
			if (mountData) {
				mountListData.push(mountData);
			}
		});

		// for all mounts in the list, delete the cached status values
		if (recheck) {
			$.each(mountListData, function (key, value) {
				if (value.mount_point in self.mountStatus) {
					delete self.mountStatus[value.mount_point];
				}
			});
		}

		self.processMountList(mountListData);
		self.launchPartialConnectivityCheck(mountListData, recheck);
	},

	credentialsDialogTemplate:
		'<div id="files_external_div_form"><div>' +
		'<p>{{credentials_text}}</p>' +
		'<form novalidate>' +
		// Beschriftung sichtbar über jedem Feld (Feldpaar). Vorher trugen die
		// Felder nur Platzhalter, die beim Tippen verschwanden (WCAG 3.3.2).
		'<div class="oco-feldpaar">' +
		'<label for="{{id}}-username">{{label_username}}</label>' +
		'<input type="text" id="{{id}}-username" name="username" aria-required="true" autocomplete="username"/>' +
		'</div>' +
		'<div class="oco-feldpaar">' +
		'<label for="{{id}}-password">{{label_password}}</label>' +
		'<input type="password" id="{{id}}-password" name="password" aria-required="true" autocomplete="off"/>' +
		'</div>' +
		'</form>' +
		'</div></div>',

	/**
	 * Fragt die Anmeldedaten eines Speichers ab, dessen Anmeldeart der
	 * Benutzer selbst ausfüllt (bei uns die Netzlaufwerke).
	 *
	 * Der Server speichert und prüft die Verbindung in derselben Anfrage
	 * (UserGlobalStoragesController::update) und antwortet mit dem Ergebnis.
	 * Das wird hier ausgewertet: Vorher schloss der Dialog immer, meldete
	 * „gespeichert“ als Fehler und stieß eine zweite Prüfung an. Jede
	 * Fehleingabe waren so zwei abgelehnte SMB-Anmeldungen, und nach zwei
	 * Fehleingaben war das Konto für alle gesperrt.
	 *
	 * @param {string} mountPoint
	 * @param {Object} mountData
	 */
	showCredentialsDialog: function (mountPoint, mountData) {
		var self = this;
		var id = _.uniqueId('files-external-credentials-');
		var template = Handlebars.compile(OCA.External.StatusManager.credentialsDialogTemplate);
		var dialog = $(template({
			// Handlebars maskiert selbst; t() hätte „&“ im Namen ein zweites
			// Mal maskiert („Vertrieb &amp; Marketing“).
			credentials_text: t('files_external', 'Please enter the credentials for the {mount} mount', {
				'mount': mountPoint
			}, undefined, {escape: false}),
			id: id,
			label_username: t('files_external', 'Username'),
			label_password: t('files_external', 'Password')
		}));

		$('body').append(dialog);

		var $form = dialog.find('form');
		var $username = dialog.find('[name=username]');
		var $password = dialog.find('[name=password]');
		var laeuft = false;

		// Fehler am Feld (MASSSTAB 3.2): Text unter dem Feld, aria-invalid,
		// role=alert. Ohne Feld (Server nicht erreichbar) steht er unter dem
		// Formular.
		var fehlerWeg = function () {
			$form.find('.oco-feldfehler').remove();
			$form.find('input').removeAttr('aria-invalid aria-describedby');
		};
		var fehlerZeigen = function ($feld, text) {
			fehlerWeg();
			var $text = $('<p class="oco-feldfehler" role="alert"></p>')
				.attr('id', id + '-fehler')
				.text(text);
			if ($feld) {
				$feld.attr({'aria-invalid': 'true', 'aria-describedby': id + '-fehler'})
					.after($text)
					.focus();
			} else {
				$form.append($text.addClass('oco-feldfehler--zeile'));
			}
		};
		$form.on('input', 'input', function () {
			if ($(this).attr('aria-invalid')) {
				fehlerWeg();
			}
		});

		// Während der Prüfung (bis zur Zeitgrenze des Servers) sind Felder,
		// Knöpfe und das eigene Kreuz gesperrt; jeder weitere Klick hätte
		// erneut gesendet und als Fehlversuch gezählt. Nur das Kreuz dieses
		// Dialogs: $('.oc-dialog-close') traf die Kreuze aller Dialoge.
		var sperren = function (an) {
			var $rahmen = dialog.ocdialog('widget');
			$rahmen.find('.oc-dialog-buttonrow button, .oc-dialog-close').prop('disabled', an);
			$form.find('input').prop('disabled', an);
			$rahmen.attr('aria-busy', an ? 'true' : null);
			dialog.ocdialog('option', 'closeOnEscape', !an);
		};

		var zeileAktualisieren = function (status) {
			var element = self.getMountPointListElement(mountPoint);
			if (element && OCA.External.StatusManager.Utils.isCorrectViewAndRootFolder()) {
				self.processMountStatusIndividual(element, status);
			}
		};

		var apply = function () {
			if (laeuft) {
				return false;
			}
			var username = $.trim($username.val());
			var password = $password.val();
			// Leere Felder gar nicht erst senden: jede Prüfung ist eine
			// Anmeldung am Server und zählt bei einer Ablehnung mit.
			if (!username || !password) {
				fehlerZeigen(username ? $password : $username,
					t('files_external', 'Enter user name and password.'));
				return false;
			}
			laeuft = true;
			sperren(true);
			$.ajax({
				type: 'PUT',
				url: OC.generateUrl('apps/files_external/userglobalstorages/{id}', {
					id: mountData.id
				}),
				data: {
					backendOptions: {
						user: username,
						password: password
					}
				},
				success: function (data) {
					var status = (data && typeof data.status === 'number') ? data.status : 1;
					if (status === 0) {
						self.mountStatus[mountPoint] = data;
						laeuft = false;
						dialog.ocdialog('close');
						OC.Notification.showTemporary(t('files_external', 'Credentials saved'));
						zeileAktualisieren(data);
						return;
					}
					// Der Server nennt den Grund mit festem Text je Status
					// (StoragesController::statusMessage), nie mit Netzdetails.
					var text = (data && data.statusMessage)
						|| t('files_external', 'Storage connection error. See server log for details.');
					var ergebnis = {
						type: mountData.type,
						status: status,
						id: mountData.id,
						error: text,
						userProvided: true
					};
					self.mountStatus[mountPoint] = ergebnis;
					zeileAktualisieren(ergebnis);
					// Abgelehnt oder unvollständig: am Passwort, der Benutzername
					// bleibt stehen. Server nicht erreichbar: unter dem Formular,
					// an den Feldern ist nichts falsch.
					fehlerZeigen((status === 2 || status === 4) ? $password : null, text);
				},
				error: function (xhr) {
					var antwort = xhr && xhr.responseJSON;
					var text = (antwort && antwort.message)
						|| t('files_external', 'Credentials saving failed');
					fehlerZeigen((xhr && xhr.status === 400) ? $username : null, text);
				},
				complete: function () {
					if (!laeuft) {
						return;
					}
					laeuft = false;
					sperren(false);
					// Nach dem Entsperren: ein gesperrtes Feld nimmt keinen Fokus,
					// und der gesperrte Knopf hatte ihn verloren.
					var $ziel = $form.find('[aria-invalid="true"]').first();
					if (!$ziel.length) {
						$ziel = dialog.ocdialog('widget').find('.oc-dialog-buttonrow button.primary');
					}
					$ziel.focus();
				}
			});
			return false;
		};

		dialog.ocdialog({
			modal: true,
			title: t('files_external', 'Credentials required'),
			buttons: [{
				text: t('core', 'Cancel'),
				click: function () {
					dialog.ocdialog('close');
				}
			}, {
				text: t('files_external', 'Save'),
				click: apply,
				defaultButton: true
			}],
			closeOnEscape: true
		}).bind('ocdialogclose', function () {
			dialog.ocdialog('destroy').remove();
		});

		// Eingabetaste im Feld löst über den Dialog „Speichern“ aus
		// (defaultButton); das Absenden des Formulars bleibt nur als Rückfall.
		$form.on('submit', apply);
		$username.focus();
	}
};

OCA.External.StatusManager.Utils = {

	/**
	 * Markiert die Zeile eines nicht verbundenen Speichers und hängt den
	 * Fehlerdialog an den Verweis.
	 *
	 * Vorher sollte hier ein Fehlersymbol erscheinen: Das Bild kam als zweiter
	 * Parameter, den changeFolderIcon() nie annahm, und hätte ohnehin auf
	 * einen Pfad „…dir-external.svg-error“ gezeigt. Erkennbar war die Zeile
	 * nur an einer blassen Fläche (1,14:1). Jetzt trägt sie die Marke
	 * „Nicht verbunden“ (WCAG 1.4.1).
	 *
	 * @param {string} folder Name des Einhängepunkts
	 * @param {Function} clickAction öffnet den Fehlerdialog
	 */
	showIconError: function (folder, clickAction) {
		var trFolder = $('#fileList tr[data-file="' + OCA.External.StatusManager.Utils.jqSelEscape(folder) + '"]');
		this.toggleLink(folder, false, clickAction);
		trFolder.removeClass('externalDisabledRow').addClass('externalErroredRow');
		this.setStatusChip(trFolder, 'fehler');
	},

	/**
	 * @param folder string with the folder or jQuery element pointing to the tr element
	 */
	restoreFolder: function (folder) {
		var trFolder;
		if (folder instanceof $) {
			trFolder = folder;
		} else {
			// can't use here FileList.findFileEl(OCA.External.StatusManager.Utils.jqSelEscape(folder)); return incorrect instance of filelist
			trFolder = $('#fileList tr[data-file="' + OCA.External.StatusManager.Utils.jqSelEscape(folder) + '"]');
		}
		trFolder.removeClass('externalErroredRow').removeClass('externalDisabledRow');
		this.setStatusChip(trFolder, null);
	},

	/**
	 * Statusmarke am Namen der Zeile (MASSSTAB: Statusmarke .oco-chip).
	 *
	 * Sie steht im Verweis und gehört damit zu seinem Namen: Eine
	 * Sprachausgabe liest „Projekte Nicht verbunden“, und ein Klick darauf
	 * öffnet wie bisher den Fehlerdialog. Solange die Prüfung läuft, ist der
	 * Verweis stumm (toggleLink) – die Marke sagt warum, aria-busy meldet es.
	 *
	 * @param {jQuery} $tr Zeilen der Dateiliste
	 * @param {string|null} zustand 'pruefung', 'fehler' oder null (entfernen)
	 */
	setStatusChip: function ($tr, zustand) {
		$tr.each(function () {
			var $zeile = $(this);
			var $link = $zeile.find('td.filename a.name').first();
			$link.children('.oco-extstatus').remove();
			$zeile.removeAttr('aria-busy');
			if (!zustand) {
				return;
			}
			var text = (zustand === 'pruefung')
				? t('files_external', 'Checking connection …')
				: t('files_external', 'Not connected');
			// Führendes Leerzeichen: Name und Marke bleiben getrennte Wörter
			// (WCAG 2.5.3, wie die Marke „Geteilt“ in counters.js)
			$link.append($('<span></span>')
				.addClass('oco-chip oco-extstatus oco-extstatus--' + zustand)
				.text(' ' + text));
			if (zustand === 'pruefung') {
				$zeile.attr('aria-busy', 'true');
			}
		});
	},

	toggleLink: function (filename, active, action) {
		var link;
		if (filename instanceof $) {
			link = filename;
		} else {
			link = $("#fileList tr[data-file=\"" + this.jqSelEscape(filename) + "\"] > td:first-child a.name");
		}
		if (active) {
			link.off('click.connectivity');
			// Außerhalb von "Alle Dateien" gibt es OCA.Files.App.fileList
			// nicht (eine Dateitabelle für alle Ansichten); dort gehört die
			// Zeile der Liste "Externer Speicher".
			var fileList = OCA.Files.App.fileList || (OCA.External.App && OCA.External.App.fileList);
			if (fileList && fileList.fileActions) {
				fileList.fileActions.display(link.parent(), true, fileList);
			}
		} else {
			// .fileactions sits beside a.name (link.parent() is td.filename), not inside it - OC-WCAG-286
			link.parent().find('.fileactions, .nametext .action').remove();  // from files/js/fileactions (display)
			link.off('click.connectivity');
			link.on('click.connectivity', function (e) {
				if (action && $.isFunction(action)) {
					action(filename);
				}
				e.preventDefault();
				return false;
			});
		}
	},

	isCorrectViewAndRootFolder: function () {
		// correct views = files & extstoragemounts
		if (OCA.Files.App.getActiveView() === 'files' || OCA.Files.App.getActiveView() === 'extstoragemounts') {
			return OCA.Files.App.getCurrentAppContainer().find('#dir').val() === '/';
		}
		return false;
	},

	/* escape a selector expression for jQuery */
	jqSelEscape: function (expression) {
		if (expression) {
			return expression.replace(/[!"#$%&'()*+,.\/:;<=>?@\[\\\]^`{|}~]/g, '\\$&');
		}
		return null;
	},

	/* Copied from http://stackoverflow.com/questions/2631001/javascript-test-for-existence-of-nested-object-key */
	checkNested: function (cobj /*, level1, level2, ... levelN*/) {
		var args = Array.prototype.slice.call(arguments),
			obj = args.shift();

		for (var i = 0; i < args.length; i++) {
			if (!obj || !obj.hasOwnProperty(args[i])) {
				return false;
			}
			obj = obj[args[i]];
		}
		return true;
	}
};
