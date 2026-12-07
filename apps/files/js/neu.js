/*
 * Copyright (c) 2026 BW-Tech GmbH
 *
 * This file is licensed under the Affero General Public License version 3
 * or later.
 *
 * See the COPYING-README file.
 */

/* global Files */

/**
 * „Neu“ - der eine Einstieg zum Anlegen.
 *
 * Der Knopf steht oben in der Seitenleiste (core/templates/layout.user.php),
 * auf Start und in jeder Ansicht der Dateien an derselben Stelle; solange die
 * Leiste eine Schublade ist, schwebt er über der Reiterleiste
 * (core/js/owncloud-online-shell.js, setupSidebarToggle). Er öffnet immer das
 * Neu-Menü der Dateien-App (newfilemenu.js) mit allen Einträgen, die Apps
 * dort eintragen (Textdatei, ONLYOFFICE …) - gleiche Einträge, gleiche
 * Reihenfolge, gleiche Texte.
 *
 * Wohin angelegt wird:
 *  - In einem Ordner, der das Anlegen erlaubt, in diesen Ordner - über die
 *    Liste selbst, wie bisher.
 *  - Überall sonst (Start, Favoriten, Geteilt, Papierkorb, Tags, ein Ordner
 *    ohne Schreibrecht) in den Stammordner „Alle Dateien“ über WurzelListe.
 *    Die Seite bleibt stehen; eine Meldung sagt, wo es liegt, mit „Öffnen“.
 *
 * Start lädt die Skripte der Apps nicht - sie setzen die Dateien-App voraus.
 * Ihre Einträge kommen dort vom Server (apps/dashboard/lib/NeuEintraege.php,
 * Texte aus den Katalogen der Apps). Der Name wird auf Start abgefragt,
 * angelegt und geöffnet wird in „Alle Dateien“ durch die App selbst
 * (_auftragAusfuehren). Den Auftrag trägt sessionStorage desselben Reiters:
 * eine Adresse mit Auftrag ließe sich von außen herstellen und legte dann
 * ungefragt Dateien an.
 */
(function () {
	'use strict';

	var AUFTRAG = 'oco.neuAuftrag';
	var AUFTRAG_GUELTIG_MS = 60000;

	/** WebDAV-Adresse eines Pfads im eigenen Speicher (wie Start). */
	function davAdresse(pfad) {
		var kodiert = String(pfad).split('/').filter(function (teil) {
			return teil !== '';
		}).map(encodeURIComponent).join('/');
		return OC.linkToRemoteBase('dav') + '/files/'
			+ encodeURIComponent(OC.getCurrentUser().uid) + '/' + kodiert;
	}

	/** Adresse in „Alle Dateien“: der Ordner selbst bzw. die Zeile einer Datei. */
	function dateienAdresse(ordner, name) {
		var parameter = { dir: ordner || '/' };
		if (name) {
			parameter.scrollto = name;
		}
		return OC.generateUrl('/apps/files/') + '?' + $.param(parameter);
	}

	/**
	 * Meldung mit „Öffnen“. Die Zeile ist role=status (OC.Notification),
	 * der Fokus bleibt, wo er ist - am Knopf „Neu“.
	 */
	function melden(text, verweis) {
		var html = _.escape(text);
		if (verweis) {
			html += ' · <a href="' + _.escape(verweis) + '">' + _.escape(t('files', 'Open')) + '</a>';
		}
		return OC.Notification.showHtml(html, { timeout: 10 });
	}

	/**
	 * Der Stammordner als Ziel - so viel von OCA.Files.FileList, wie das
	 * Neu-Menü und die Einträge der Apps brauchen (Kennung, Ordner, Namen,
	 * Anlegen, add). Die Kennung ist 'files': Textdatei und ONLYOFFICE hängen
	 * sich nur an die Hauptliste.
	 *
	 * @param {Object} [optionen]
	 * @param {Function} [optionen.angelegt] (name, istOrdner) nach dem Anlegen
	 */
	var WurzelListe = function (optionen) {
		this._optionen = optionen || {};
		this._namen = null;
		this._laden = null;
		this.filesClient = OC.Files.getClient();
		this.$el = $();
		this.$fileList = $();
	};

	WurzelListe.prototype = {
		id: 'files',

		getCurrentDirectory: function () {
			return '/';
		},

		/** Der Knopf steht nur, wenn im Stammordner angelegt werden darf. */
		getDirectoryPermissions: function () {
			return OC.PERMISSION_ALL;
		},

		getUniqueName: function (name) {
			return name;
		},

		/**
		 * Holt die Namen im Stammordner (eine PROPFIND-Anfrage), damit das
		 * Namensfeld vorhandene Namen sofort anmahnt wie in der Liste. Bis die
		 * Antwort da ist, entscheidet der Server (405/412).
		 */
		laden: function () {
			var self = this;
			this._laden = this.filesClient.getFolderContents('/').then(function (status, dateien) {
				var namen = {};
				_.each(dateien, function (datei) {
					namen[datei.name] = true;
				});
				self._namen = namen;
			});
			return this._laden;
		},

		inList: function (name) {
			return !!this._namen && Object.prototype.hasOwnProperty.call(this._namen, name);
		},

		findFile: function (name) {
			return this.inList(name) ? { name: name } : null;
		},

		findFileEl: function () {
			return $();
		},

		getModelForFile: function () {
			return null;
		},

		_merken: function (name) {
			if (this._namen) {
				this._namen[name] = true;
			}
		},

		_angelegt: function (name, istOrdner) {
			this._merken(name);
			if (typeof this._optionen.angelegt === 'function') {
				this._optionen.angelegt(name, istOrdner);
			}
		},

		/**
		 * Legt einen Ordner im Stammordner an - Meldungen wie in der Liste
		 * (FileList.createDirectory).
		 */
		createDirectory: function (name) {
			var self = this;
			var deferred = $.Deferred();
			OCA.Files.Files.isFileNameValid(name);
			this.filesClient.createDirectory(OC.joinPaths('/', name))
				.done(function () {
					self._angelegt(name, true);
					deferred.resolve(201, { name: name });
				})
				.fail(function (status) {
					if (status === 401) {
						OC.Notification.show(t('files', 'Your session has expired. Please log in again.'), { type: 'error' });
					} else if (status === 405) {
						self._merken(name);
						OC.Notification.show(t('files', 'Could not create folder "{dir}" because it already exists', { dir: name }), { type: 'error' });
					} else {
						OC.Notification.show(t('files', 'Could not create folder "{dir}"', { dir: name }), { type: 'error' });
					}
					deferred.reject(status);
				});
			return deferred.promise();
		},

		/**
		 * Legt eine leere Datei an (Textdatei). Anders als die Liste
		 * überschreibt sie nicht: ohne vollständige Namensliste wäre das ein
		 * stilles Ersetzen.
		 */
		createFile: function (name) {
			var self = this;
			var deferred = $.Deferred();
			OCA.Files.Files.isFileNameValid(name);
			this.filesClient.putFileContents(OC.joinPaths('/', name), '', {
				contentType: 'text/plain',
				overwrite: false
			})
				.done(function () {
					self._angelegt(name, false);
					deferred.resolve(201, { name: name });
				})
				.fail(function (status) {
					if (status === 412) {
						self._merken(name);
						OC.Notification.show(t('files', 'Could not create file "{file}" because it already exists', { file: name }), { type: 'error' });
					} else {
						OC.Notification.show(t('files', 'Could not create file "{file}"', { file: name }), { type: 'error' });
					}
					deferred.reject(status);
				});
			return deferred.promise();
		},

		/** ONLYOFFICE meldet so, was es angelegt hat (CreateFile). */
		add: function (dateiInfo) {
			if (dateiInfo && dateiInfo.name) {
				this._angelegt(dateiInfo.name, dateiInfo.mimetype === 'httpd/unix-directory');
			}
		},

		reload: function () {
			return $.Deferred().resolve().promise();
		}
	};

	/**
	 * Eigenes Dateifeld für „Hochladen“ in den Stammordner, wenn die Dateien
	 * eine Ansicht ohne eigenen Ordner zeigen. Das Feld der Liste lädt in den
	 * Ordner der Liste - in Favoriten oder im Papierkorb gibt es keinen.
	 * Fortschritt und Abbruch zeigt das Upload-Panel der Schale; es hört auf
	 * die Ereignisse jedes Uploaders am Dokument.
	 */
	function wurzelHochladefeld() {
		var feld = document.getElementById('oco-neu-hochladen');
		if (feld) {
			return feld;
		}
		feld = document.createElement('input');
		feld.type = 'file';
		feld.id = 'oco-neu-hochladen';
		feld.multiple = true;
		feld.className = 'hiddenuploadfield';
		feld.tabIndex = -1;
		feld.setAttribute('aria-hidden', 'true');
		document.body.appendChild(feld);
		if (!OC.Uploader || !$.fn.fileupload) {
			return feld;
		}
		var einstellungen = (OC.appConfig && OC.appConfig.files) || {};
		var uploader = new OC.Uploader($(feld), {
			url: function (name, ordner) {
				return davAdresse(OC.joinPaths(ordner || '/', name));
			},
			// Ziehen und Ablegen bleibt bei der Liste.
			dropZone: $(),
			maxChunkSize: einstellungen.max_chunk_size,
			uploadStallTimeout: einstellungen.upload_stall_timeout,
			uploadStallRetries: einstellungen.upload_stall_retries
		});
		var fertig = 0;
		var fehler = 0;
		var pruefen = _.debounce(function () {
			if (uploader.isProcessing() || uploader._finalizing > 0) {
				return;
			}
			if (fertig > 0 && fehler === 0) {
				melden(t('files', 'Uploaded to "All files"'),
					dateienAdresse('/'));
			}
			fertig = 0;
			fehler = 0;
		}, 300);
		uploader.on('done', function () {
			fertig++;
			pruefen();
		});
		uploader.on('fail', function () {
			fehler++;
			pruefen();
		});
		uploader.on('stop', pruefen);
		return feld;
	}

	var Neu = {
		/** @type {HTMLElement} */
		_knopf: null,
		/** 'start' oder 'dateien' */
		_seite: '',
		/** Einträge der Apps auf Start (vom Server) */
		_eintraege: [],
		_angelegt: null,
		/** @type {WurzelListe} */
		_wurzel: null,
		/** @type {OCA.Files.NewFileMenu} */
		_wurzelMenue: null,

		/**
		 * @param {Object} optionen
		 * @param {string} optionen.seite 'start' oder 'dateien'
		 * @param {Array} [optionen.eintraege] Einträge der Apps (nur Start)
		 * @param {Function} [optionen.angelegt] (name, istOrdner) - ersetzt die
		 *        Meldung nach dem Anlegen im Stammordner (Start lädt dann seine
		 *        Karte nach)
		 */
		einrichten: function (optionen) {
			var knopf = document.getElementById('oco-upload-button');
			if (!knopf || knopf.__ocoNeu) {
				return;
			}
			knopf.__ocoNeu = true;
			optionen = optionen || {};
			// Ein früher eingerichteter Knopf (Prüfungen, ein neu gebautes
			// Gerüst) nimmt sein Menü mit.
			if (this._wurzelMenue) {
				this._wurzelMenue.remove();
			}
			this._wurzelMenue = null;
			this._wurzel = null;
			this._knopf = knopf;
			this._seite = optionen.seite || 'dateien';
			this._eintraege = optionen.eintraege || [];
			this._angelegt = optionen.angelegt || null;

			var self = this;
			knopf.addEventListener('click', function (e) {
				e.preventDefault();
				if (self._offenesMenue()) {
					OC.hideMenus();
					return;
				}
				self.oeffnen();
			});
			if (!this._beiGroesse) {
				this._beiGroesse = _.debounce(function () {
					var menue = self._offenesMenue();
					if (menue) {
						self._legen(menue);
					}
				}, 100);
				window.addEventListener('resize', this._beiGroesse);
			}

			if (this._seite === 'dateien') {
				// Sichtbar, wo angelegt werden kann: immer, wenn der
				// Stammordner es erlaubt (dorthin geht es außerhalb eines
				// Ordners), sonst nur in einem Ordner, der es erlaubt (Gäste).
				var wurzel = knopf.getAttribute('data-wurzel') === '1';
				if (window.OCO && typeof OCO.beiAnlegeWechsel === 'function') {
					OCO.beiAnlegeWechsel(function (darf) {
						knopf.hidden = !(darf || wurzel);
					});
				} else {
					knopf.hidden = !wurzel;
				}
				this._auftragAusfuehren();
			}
		},

		/** Das offene Neu-Menü, sonst null. */
		_offenesMenue: function () {
			var menue = window.OC && OC._currentMenu;
			if (menue && menue.length && menue.hasClass('newFileMenu') && menue.is(':visible')) {
				return menue.get(0);
			}
			return null;
		},

		/**
		 * Die Liste, in die angelegt wird - oder null für den Stammordner.
		 */
		_zielListe: function () {
			if (this._seite !== 'dateien' || !window.OCO || typeof OCO.darfAnlegen !== 'function'
				|| !OCO.darfAnlegen()) {
				return null;
			}
			return window.OCOScreens && typeof OCOScreens.laufendeListe === 'function'
				? OCOScreens.laufendeListe() : null;
		},

		/**
		 * Öffnet das Menü am Knopf.
		 *
		 * @param {string} [aktion] gleich diesen Eintrag wählen (etwa 'folder'
		 *        für „Ordner erstellen“ im Leerzustand)
		 */
		oeffnen: function (aktion) {
			var knopf = this._knopf;
			if (!knopf || knopf.hidden) {
				return;
			}
			var liste = this._zielListe();
			var menue;
			if (liste) {
				if (!liste._newFileMenu) {
					liste._newFileMenu = new OCA.Files.NewFileMenu({ fileList: liste });
					$('body').append(liste._newFileMenu.$el);
				}
				liste._newFileMenu.showAt($(knopf));
				menue = liste._newFileMenu.$el;
			} else {
				menue = this._wurzelMenueZeigen();
			}
			if (!menue || !menue.length) {
				return;
			}
			var element = menue.get(0);
			if (!element.id) {
				element.id = _.uniqueId('oco-neu-menue-');
			}
			knopf.setAttribute('aria-controls', element.id);
			this._begleiten(element);
			// showAt rollt beim Fokussieren womöglich die Seite; die Lage
			// stimmt erst danach.
			document.documentElement.scrollLeft = 0;
			document.body.scrollLeft = 0;
			this._legen(element);
			if (aktion) {
				var eintrag = element.querySelector('.menuitem[data-action="' + aktion + '"]');
				if (eintrag) {
					eintrag.click();
					this._legen(element);
				}
			}
		},

		/** Das Menü am Stammordner (Start und Ansichten ohne eigenen Ordner). */
		_wurzelMenueZeigen: function () {
			var self = this;
			if (!this._wurzel) {
				this._wurzel = new WurzelListe({
					angelegt: function (name, istOrdner) {
						self._nachAnlegen(name, istOrdner);
					}
				});
			}
			if (!this._wurzelMenue) {
				var optionen = { fileList: this._wurzel };
				if (this._seite === 'dateien') {
					optionen.uploadElement = wurzelHochladefeld();
				}
				var menue = new OCA.Files.NewFileMenu(optionen);
				_.each(this._eintraege, function (eintrag) {
					menue.addMenuEntry({
						id: eintrag.id,
						displayName: eintrag.displayName,
						templateName: eintrag.templateName,
						iconClass: eintrag.iconClass,
						fileType: eintrag.fileType,
						actionHandler: function (name) {
							self._auftragUebergeben(eintrag.id, name);
						}
					});
				});
				$('body').append(menue.$el);
				this._wurzelMenue = menue;
			}
			this._wurzel.laden();
			this._wurzelMenue.showAt($(this._knopf));
			var $menue = this._wurzelMenue.$el;
			if (this._seite === 'dateien') {
				// Wohin es geht, wenn die Ansicht selbst nichts anlegt: als
				// Name des Menüs und als Kopfzeile. render() baut die Liste bei
				// jedem Öffnen neu, deshalb jedes Mal.
				var ziel = t('files', 'All files');
				$menue.find('ul').first().attr('aria-label', ziel)
					.prepend($('<li role="none" class="oco-neu-ziel"></li>')
						.append($('<span class="icon icon-folder" aria-hidden="true"></span>'))
						.append($('<span></span>').text(ziel)));
			}
			return $menue;
		},

		/** Nach dem Anlegen im Stammordner: Start lädt nach, sonst Meldung. */
		_nachAnlegen: function (name, istOrdner) {
			if (typeof this._angelegt === 'function') {
				this._angelegt(name, istOrdner);
				return;
			}
			melden(t('files', '"{name}" created in "All files"', { name: name }),
				istOrdner ? dateienAdresse(OC.joinPaths('/', name)) : dateienAdresse('/', name));
		},

		/**
		 * Fokus und Zustand: Nach dem Schließen gehört der Fokus an den Knopf
		 * zurück, wenn er im verschwundenen Menü stand - sonst fiele er auf
		 * <body> (Seitenanfang). Hochladen gibt ihn schon vor dem Dateidialog
		 * an den Knopf: der Browser stellt ihn danach dorthin zurück, wo er
		 * vor dem Dialog stand, und der Menüeintrag ist dann verborgen.
		 */
		_begleiten: function (menue) {
			if (menue.__ocoNeuBegleitet) {
				return;
			}
			menue.__ocoNeuBegleitet = true;
			var knopf = this._knopf;
			var zurueck = function () {
				try {
					knopf.focus({ preventScroll: true });
				} catch (e) {
					knopf.focus();
				}
			};
			menue.addEventListener('click', function (e) {
				var eintrag = e.target.closest ? e.target.closest('.menuitem[data-action="upload"]') : null;
				if (eintrag) {
					zurueck();
				}
			}, true);
			$(menue).on('afterHide', function () {
				var aktiv = document.activeElement;
				if (!aktiv || aktiv === document.body || menue.contains(aktiv)) {
					zurueck();
				}
			});
		},

		/**
		 * Legt das Menü an den Knopf, ganz ins Fenster (8 px Rand): in der
		 * Seitenleiste linksbündig darunter, am schwebenden Knopf rechtsbündig
		 * darüber. Darüber verankert es sich am unteren Rand - wächst es um das
		 * Namensfeld, wächst es nach oben und nicht über den Knopf. Das Fenster
		 * endet über der Reiterleiste; reicht der Platz nicht, rollt das Menü.
		 */
		_legen: function (menue) {
			var knopf = this._knopf;
			if (!knopf || !knopf.getClientRects().length) {
				return;
			}
			var rand = 8;
			var abstand = 6;
			menue.style.position = 'fixed';
			menue.style.margin = '0';
			menue.style.right = 'auto';
			menue.style.bottom = 'auto';
			menue.style.maxHeight = '';
			menue.style.overflowY = '';
			var k = knopf.getBoundingClientRect();
			var m = menue.getBoundingClientRect();
			var breite = document.documentElement.clientWidth;
			var unten = window.innerHeight;
			var leiste = document.querySelector('.oco-tabbar');
			if (leiste && leiste.getClientRects().length) {
				unten = Math.min(unten, leiste.getBoundingClientRect().top);
			}
			var links = (k.left + k.width / 2 <= breite / 2) ? k.left : k.right - m.width;
			links = Math.max(rand, Math.min(links, breite - m.width - rand));
			menue.style.left = Math.round(links) + 'px';
			var platzUnten = unten - rand - (k.bottom + abstand);
			var platzOben = k.top - abstand - rand;
			if (m.height <= platzUnten || platzUnten >= platzOben) {
				menue.style.top = Math.round(k.bottom + abstand) + 'px';
				if (m.height > platzUnten) {
					menue.style.maxHeight = Math.max(120, Math.floor(platzUnten)) + 'px';
					menue.style.overflowY = 'auto';
				}
			} else {
				menue.style.top = 'auto';
				menue.style.bottom = Math.round(window.innerHeight - (k.top - abstand)) + 'px';
				if (m.height > platzOben) {
					menue.style.maxHeight = Math.max(120, Math.floor(platzOben)) + 'px';
					menue.style.overflowY = 'auto';
				}
			}
		},

		/**
		 * Start: der Eintrag einer App wird in „Alle Dateien“ ausgeführt,
		 * dort lebt die App. Der Auftrag gilt eine Minute und genau einmal.
		 */
		_auftragUebergeben: function (id, name) {
			try {
				window.sessionStorage.setItem(AUFTRAG, JSON.stringify({ id: id, name: name, zeit: Date.now() }));
			} catch (e) {
				// Ohne Speicher öffnet „Alle Dateien“ wenigstens das Menü.
			}
			OC.redirect(dateienAdresse('/'));
		},

		/**
		 * Dateien: einen Auftrag von Start ausführen, sobald der Stammordner
		 * geladen ist - mit demselben Eintrag desselben Menüs, das hier der
		 * Knopf öffnet. Der Auftrag wird vorher gelöscht: ein Neuladen legt
		 * nichts ein zweites Mal an.
		 */
		_auftragAusfuehren: function () {
			var auftrag = null;
			try {
				auftrag = JSON.parse(window.sessionStorage.getItem(AUFTRAG) || 'null');
				window.sessionStorage.removeItem(AUFTRAG);
			} catch (e) {
				auftrag = null;
			}
			if (!auftrag || typeof auftrag.id !== 'string' || typeof auftrag.name !== 'string'
				|| !(Date.now() - auftrag.zeit < AUFTRAG_GUELTIG_MS)) {
				return;
			}
			var self = this;
			warteAufStammordner(function (liste) {
				if (!liste._newFileMenu) {
					liste._newFileMenu = new OCA.Files.NewFileMenu({ fileList: liste });
					$('body').append(liste._newFileMenu.$el);
				}
				var eintrag = _.find(liste._newFileMenu._menuItems, function (e) {
					return e.id === auftrag.id;
				});
				if (!eintrag) {
					// Die App ist inzwischen aus: wenigstens das Menü.
					self.oeffnen();
					return;
				}
				try {
					Files.isFileNameValid(auftrag.name);
				} catch (fehler) {
					OC.Notification.show(String(fehler), { type: 'error' });
					return;
				}
				if (liste.inList(auftrag.name)) {
					OC.Notification.show(t('files', '{newname} already exists', { newname: auftrag.name }), { type: 'error' });
					return;
				}
				eintrag.actionHandler(auftrag.name);
			});
		}
	};

	/** Ruft fertig(liste) auf, sobald „Alle Dateien“ den Stammordner zeigt. */
	function warteAufStammordner(fertig) {
		var ns = '.ocoNeuAuftrag';
		var pruefen = function () {
			var liste = OCA.Files && OCA.Files.App && OCA.Files.App.fileList;
			if (liste && liste.dirInfo && liste.getCurrentDirectory() === '/') {
				fertig(liste);
				return true;
			}
			return false;
		};
		if (pruefen()) {
			return;
		}
		var ende = window.setTimeout(function () {
			$(document).off(ns);
		}, 30000);
		$(document).on('afterChangeDirectory' + ns, function () {
			if (pruefen()) {
				window.clearTimeout(ende);
				$(document).off(ns);
			}
		});
	}

	// Für Start: dieselbe Meldung, dieselben Adressen.
	Neu.melden = melden;
	Neu.adresse = dateienAdresse;

	OCA.Files.WurzelListe = WurzelListe;
	OCA.Files.Neu = Neu;

	// In den Dateien richtet sich „Neu“ selbst ein; Start ruft einrichten()
	// mit seinen Einträgen und seiner Rückmeldung auf (dashboard.js).
	$(document).ready(function () {
		if (document.body.classList.contains('oco-shell') && document.querySelector('#content.app-files')) {
			Neu.einrichten({ seite: 'dateien' });
		}
	});
})();
