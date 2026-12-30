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

	// Länge des Verlaufs beim Laden der Seite, bevor Betrachter eigene
	// Einträge anlegen (Texteditor: #editor) - Grenze für den Rückweg nach
	// Start (beobachteRueckweg).
	var VERLAUF_BEIM_LADEN = window.history.length;

	// Letzte Eingabeart: „Details“ aus dem Zeilenmenü holt den Fokus nur nach
	// einer Taste in die Leiste (_fokusInLeiste), nicht nach einem Mausklick.
	var letzteEingabeTastatur = false;
	document.addEventListener('keydown', function() {
		letzteEingabeTastatur = true;
	}, true);
	document.addEventListener('pointerdown', function() {
		letzteEingabeTastatur = false;
	}, true);

	// Anker ohne Ziel ist ein Knopf: role sagt es an, die Leertaste liefert
	// der zentrale Handler der Schale.
	var TEMPLATE_ADDBUTTON = '<a href="#" class="button new" role="button">' +
		'<span class="icon {{iconClass}}"></span>' +
		'<span class="hidden-visually">{{addText}}</span>' +
		'</a>';

	/**
	 * Laufende Nummer für den Ereignis-Namensraum je Instanz.
	 *
	 * Mehrere Dateilisten (Alle Dateien, Geteilt, Papierkorb, ...) hängen
	 * gleichzeitig an denselben gemeinsamen Zielen: $(window), #app-content und
	 * dem Scroll-Container. Ohne eigenen Namensraum würde destroy() der einen
	 * Liste die Handler aller anderen mit abmelden.
	 */
	var nextInstanceId = 1;

	/**
	 * Grund einer Ablehnung, die „dieser Abruf wurde aufgegeben" bedeutet.
	 *
	 * Aufgegeben ist weder Erfolg noch Fehlschlag: es gibt schlicht kein
	 * Ergebnis, weil die Liste abgebaut wurde oder ein neuerer Abruf übernommen
	 * hat. Die eigene Marke hält das auseinander von einer Ablehnung, die aus
	 * einem Fehler in der Verarbeitung stammt — die darf nicht stillschweigend
	 * verschwinden.
	 */
	var ABGEBROCHEN = {aufgegeben: true};

	/**
	 * Trennzeichen im Dateinamen, hinter denen eine Zeile enden darf.
	 */
	var NAMENSTRENNER = /[-_.]/;

	/**
	 * Schreibt den Namen ohne Endung in seine Spanne – mit Umbruchstellen.
	 *
	 * Lange Namen brechen um (apps/files/css/files.css, .innernametext). Von
	 * sich aus kennt der Browser darin nur Leerzeichen und Bindestriche vor
	 * Buchstaben als Umbruchstellen: „Abnahme_Upload_20261008_083419“ ist für
	 * ihn EIN Wort, und in einer schmalen Spalte brach es irgendwo mitten
	 * darin („…083419.t / xt“, Nutzerbefund 08.10.2026 bei 1280 Pixeln mit
	 * offener Seitenleiste). Hinter Bindestrich, Unterstrich und Punkt steht
	 * deshalb ein <wbr>: dort darf die Zeile enden. Mitten in einem Stück
	 * bricht sie nur noch, wenn das Stück allein nicht in die Zeile passt
	 * (overflow-wrap im Blatt).
	 *
	 * Bei einer kurzen Endung stehen die letzten bis zu drei Zeichen in
	 * .oco-name-schluss: das Blatt hält sie mit der Endung zusammen, damit
	 * „.txt“ nie allein in einer Zeile steht (core/css/owncloud-online-screens.css).
	 *
	 * textContent bleibt der Name: <wbr> trägt keinen Text, .text(),
	 * Vorlesen und Kopieren sehen ihn unverändert.
	 *
	 * @param {HTMLElement} inner die Spanne .innernametext
	 * @param {string} basename Name ohne Endung
	 * @param {boolean} festeEndung Schluss mit der Endung zusammenhalten
	 * @param {boolean} endungFrei es folgt eine lange Endung, die in eine
	 *     eigene Zeile darf
	 */
	function setzeNamenstext(inner, basename, festeEndung, endungFrei) {
		var zeichen = Array.from ? Array.from(basename) : basename.split('');
		var start = festeEndung ? Math.max(0, zeichen.length - 3) : zeichen.length;
		var i, naechstes, span;
		// Steht ein Trenner oder Leerzeichen in den letzten drei Zeichen,
		// beginnt der Schluss dahinter – sonst ginge die Umbruchstelle davor
		// verloren („Version_3.md“ brach als „Version_3.m / d“).
		for (i = start; i < zeichen.length; i++) {
			if (NAMENSTRENNER.test(zeichen[i]) || /\s/.test(zeichen[i])) {
				start = i + 1;
			}
		}
		var schluss = zeichen.slice(start);
		var vorne = zeichen.slice(0, start);
		var stueck = '';
		inner.textContent = '';
		for (i = 0; i < vorne.length; i++) {
			stueck += vorne[i];
			naechstes = (i + 1 < vorne.length) ? vorne[i + 1] : schluss[0];
			// Nicht am Ende und nicht vor einem weiteren Trenner oder
			// Leerzeichen: „a__b“ soll nicht zwischen den Strichen brechen.
			if (NAMENSTRENNER.test(vorne[i]) && naechstes !== undefined &&
				!NAMENSTRENNER.test(naechstes) && !/\s/.test(naechstes)) {
				inner.appendChild(document.createTextNode(stueck));
				inner.appendChild(document.createElement('wbr'));
				stueck = '';
			}
		}
		if (stueck) {
			inner.appendChild(document.createTextNode(stueck));
		}
		// Eine lange Endung ohne Klammer darf in eine eigene Zeile:
		// „archiv / .sehrlangeendung“ statt „archiv.sehrlangeendun / g“.
		if (endungFrei && zeichen.length) {
			inner.appendChild(document.createElement('wbr'));
		}
		if (schluss.length) {
			span = document.createElement('span');
			span.className = 'oco-name-schluss';
			span.textContent = schluss.join('');
			inner.appendChild(span);
		}
	}

	/**
	 * Füllt den Namensteil einer Namensspanne (.nametext) und markiert, ob
	 * seine Endung am Namen bleibt.
	 *
	 * Eine lange Endung (mehr als sechs Zeichen samt Punkt) und ein
	 * versteckter Name ganz ohne Namensteil bleiben ohne Klammer: sie dürften
	 * sonst nicht umbrechen und liefen aus einer schmalen Spalte.
	 *
	 * @param {jQuery} $nameSpan die Spanne .nametext
	 * @param {string} basename Name ohne Endung
	 * @param {string|false} extension Endung samt Punkt
	 */
	function setzeNamensspanne($nameSpan, basename, extension) {
		var festeEndung = !!(extension && basename && extension.length <= 6);
		var endungFrei = !!(extension && basename && !festeEndung);
		$nameSpan.toggleClass('oco-endung-fest', festeEndung);
		$nameSpan.find('span.innernametext').each(function() {
			setzeNamenstext(this, basename, festeEndung, endungFrei);
		});
	}

	/**
	 * @class OCA.Files.FileList
	 * @classdesc
	 *
	 * The FileList class manages a file list view.
	 * A file list view consists of a controls bar and
	 * a file list table.
	 *
	 * @param $el container element with existing markup for the #controls
	 * and a table
	 * @param {Object} [options] map of options, see other parameters
	 * @param {Object} [options.scrollContainer] scrollable container, defaults to the
 * view container #app-content-view, or $(window) outside the shell
	 * @param {Object} [options.dragOptions] drag options, disabled by default
	 * @param {Object} [options.folderDropOptions] folder drop options, disabled by default
	 * @param {boolean} [options.detailsViewEnabled=true] whether to enable details view
	 * @param {boolean} [options.enableUpload=false] whether to enable uploader
	 * @param {OC.Files.Client} [options.filesClient] files client to use
	 */
	var FileList = function($el, options) {
		this.initialize($el, options);
	};
	/**
	 * @memberof OCA.Files
	 */
	FileList.prototype = {
		SORT_INDICATOR_ASC_CLASS: 'icon-triangle-n',
		SORT_INDICATOR_DESC_CLASS: 'icon-triangle-s',

		id: 'files',
		appName: t('files', 'Files'),
		isEmpty: true,
		useUndo:true,

		/**
		 * Top-level container with controls and file list
		 */
		$el: null,

		/**
		 * Files table
		 */
		$table: null,

		/**
		 * List of rows (table tbody)
		 */
		$fileList: null,

		/**
		 * @type OCA.Files.BreadCrumb
		 */
		breadcrumb: null,

		/**
		 * @type OCA.Files.FileSummary
		 */
		fileSummary: null,

		/**
		 * @type OCA.Files.DetailsView
		 */
		_detailsView: null,

		/**
		 * Files client instance
		 *
		 * @type OC.Files.Client
		 */
		filesClient: null,

		/**
		 * Whether the file list was initialized already.
		 * @type boolean
		 */
		initialized: false,

		/**
		 * Last clicked row
		 */
		$currentRow: null,

		/**
		 * Number of files per page
		 *
		 * Nie kleiner als zwanzig: hat der Rollbehälter beim Aufbau noch keine
		 * Höhe - schmales Fenster, Ansichtswechsel, verzögertes Layout -, käme
		 * sonst 0 heraus. Eine Seite von null Zeilen rendert nichts, während
		 * die Leermeldung versteckt bleibt (die Liste ist ja nicht leer): eine
		 * leere Karte ohne jede Erklärung.
		 *
		 * @return {int} page size
		 */
		pageSize: function() {
			return Math.max(20, Math.ceil(this.$container.height() / 50));
		},

		/**
		 * Array of files in the current folder.
		 * The entries are of file data.
		 *
		 * @type Array.<OC.Files.FileInfo>
		 */
		files: [],

		/**
		 * Current directory entry
		 *
		 * @type OC.Files.FileInfo
		 */
		dirInfo: null,

		/**
		 * File actions handler, defaults to OCA.Files.FileActions
		 * @type OCA.Files.FileActions
		 */
		fileActions: null,

		/**
		 * Whether selection is allowed, checkboxes and selection overlay will
		 * be rendered
		 */
		_allowSelection: true,

		/**
		 * Map of file id to file data
		 * @type Object.<int, Object>
		 */
		_selectedFiles: {},

		/**
		 * Summary of selected files.
		 * @type OCA.Files.FileSummary
		 */
		_selectionSummary: null,

		/**
		 * If not empty, only files containing this string will be shown
		 * @type String
		 */
		_filter: '',

		/**
		 * Die Kriterien der Suchchips (Art, Zeitraum, nur Freigaben) - oder
		 * null, wenn keines gesetzt ist. Der Namensfilter oben und diese
		 * Kriterien wirken zusammen als UND.
		 * @type Object|null
		 */
		_filterCriteria: null,

		/**
		 * @type Backbone.Model
		 */
		_filesConfig: undefined,

		/**
		 * Sort attribute
		 * @type String
		 */
		_sort: 'name',

		/**
		 * Sort direction: 'asc' or 'desc'
		 * @type String
		 */
		_sortDirection: 'asc',

		/**
		 * Sort comparator function for the current sort
		 * @type Function
		 */
		_sortComparator: null,

		/**
		 * Stores shareTree items and infos
		 *
		 * @type Array
		 */
		_shareTreeCache: {},

		/**
		 * Whether to do a client side sort.
		 * When false, clicking on a table header will call reload().
		 * When true, clicking on a table header will simply resort the list.
		 */
		_clientSideSort: true,

		/**
		 * Current directory
		 * @type String
		 */
		_currentDirectory: null,

		_dragOptions: null,
		_folderDropOptions: null,

		/**
		 * @type OC.Uploader
		 */
		_uploader: null,

		/**
		 * Ereignis-Namensraum dieser Instanz, mit führendem Punkt.
		 * Jede Bindung außerhalb der eigenen Zeilen trägt ihn, damit destroy()
		 * sie punktgenau wieder lösen kann.
		 * @type String
		 */
		_eventNamespace: null,

		/**
		 * Initialize the file list and its components
		 *
		 * @param $el container element with existing markup for the #controls
		 * and a table
		 * @param options map of options, see other parameters
		 * @param options.scrollContainer scrollable container, defaults to the
		 * view container #app-content-view, or $(window) outside the shell
		 * @param options.dragOptions drag options, disabled by default
		 * @param options.folderDropOptions folder drop options, disabled by default
		 * @param options.scrollTo name of file to scroll to after the first load
		 * @param {OC.Files.Client} [options.filesClient] files API client
		 * @param {OC.Backbone.Model} [options.filesConfig] files app configuration
		 * @private
		 */
		initialize: function($el, options) {
			var self = this;
			options = options || {};
			if (this.initialized) {
				return;
			}

			// Eigener Ereignis-Namensraum, bevor die erste Bindung gesetzt wird
			var ns = this._eventNamespace = '.filelist' + (nextInstanceId++);

			if (options.config) {
				this._filesConfig = options.config;
			} else if (!_.isUndefined(OCA.Files) && !_.isUndefined(OCA.Files.App)) {
				this._filesConfig = OCA.Files.App.getFilesConfig();
			} else {
				this._filesConfig = new OC.Backbone.Model({
					'showhidden': false
				});
			}

			if (options.dragOptions) {
				this._dragOptions = options.dragOptions;
			}
			if (options.folderDropOptions) {
				this._folderDropOptions = options.folderDropOptions;
			}
			if (options.filesClient) {
				this.filesClient = options.filesClient;
			} else {
				// default client if not specified
				this.filesClient = OC.Files.getClient();
			}

			this.$el = $el;
			if (options.id) {
				this.id = options.id;
			}
			// Rollbehaelter. Im Entwurf rollt genau EIN Kasten: der
			// Ansichtsbehaelter #app-content-view. Das darueberliegende
			// #app-content traegt overflow:hidden (owncloud-online-screens.css)
			// und kann gar kein scroll-Ereignis mehr feuern.
			//
			// Frueher nannte jede Ansicht ihren Behaelter selbst, und jede
			// nannte #app-content - acht gleiche Zeilen in sechs Dateien. Wer
			// sie vergass (Favoriten, Tags, Externe Speicher), bekam eine
			// Liste, die nach der ersten Seite nichts mehr nachlud: bei 34
			// Favoriten standen 16 Zeilen da, die uebrigen 18 waren ohne Umweg
			// nicht erreichbar (gemessen am 01.09.2026). Deshalb steht die
			// Antwort jetzt an EINER Stelle, und keine Ansicht kann sie mehr
			// verfehlen.
			//
			// closest() schliesst das Element selbst ein - die Ansichten
			// bekommen den Behaelter als $el uebergeben. Ausserhalb der Schale
			// (oeffentliche Linkseite, Testaufbauten ohne Dokument) bleibt es
			// beim Fenster; die Linkseite nennt ihren eigenen Kasten.
			this.$container = options.scrollContainer || $el.closest('#app-content-view');
			if (!this.$container || !this.$container.length) {
				this.$container = $(window);
			}
			this.$table = $el.find('table:first');
			this.$fileList = $el.find('#fileList');

			if (!_.isUndefined(this._filesConfig)) {
				// Das Konfigurationsmodell gehört der Files-App und überlebt diese
				// Liste. Deshalb mit Kontext binden: destroy() kann genau diese
				// Bindung wieder lösen, ohne die der übrigen Listen zu treffen.
				this._filesConfig.on('change:showhidden', this._onShowHiddenChanged, this);

				this.$el.toggleClass('hide-hidden-files', !this._filesConfig.get('showhidden'));
			}

			if (_.isUndefined(options.detailsViewEnabled) || options.detailsViewEnabled) {
				this._detailsView = new OCA.Files.DetailsView();
				// Die Leiste steht im Baum HINTER der Liste - so laeuft der
				// Tabulator von der Liste in die Leiste und nicht rueckwaerts.
				// Die Reihenfolge in der Sicht macht die Flex-Reihe, nicht
				// mehr 'order' (siehe owncloud-online-screens.css).
				this._detailsView.$el.insertAfter(this.$el);
				this._detailsView.$el.addClass('disappear');
				// Wer die angeheftete Leiste mit dem Kreuz schließt, will sie nicht
				// mehr dauernd sehen: Das löst sie auch.
				this._detailsView.$el.on('click' + ns, 'a.close', _.bind(function() {
					if (this._filesConfig && this._filesConfig.get('detailspinned')) {
						this.setDetailsPinned(false);
					}
				}, this));
				// Tabulator aus der Leiste zurück in die Liste (_onKeyDownLeiste)
				this._detailsView.$el.on('keydown' + ns, _.bind(this._onKeyDownLeiste, this));
			}

			this._initFileActions(options.fileActions);

			if (this._detailsView) {
				this._detailsView.addDetailView(new OCA.Files.MainFileInfoDetailView({fileList: this, fileActions: this.fileActions}));
			}

			this.files = [];
			this._selectedFiles = {};
			this._selectionSummary = new OCA.Files.FileSummary(undefined, {config: this._filesConfig});
			// dummy root dir info
			this.dirInfo = new OC.Files.FileInfo({});

			this.fileSummary = this._createSummary();

			if (options.sorting) {
				this.setSort(options.sorting.mode, options.sorting.direction, false, false);
			} else {
				this.setSort('name', 'asc', false, false);
			}

			var breadcrumbOptions = {
				onClick: _.bind(this._onClickBreadCrumb, this),
				getCrumbUrl: function(part) {
					return self.linkTo(part.dir);
				},
				rootName: this.appName === t('files', 'Files') ? t('files', 'All files') : this.appName,
				rootIconClass: 'nav-icon-' + this.id,
			};
			// if dropping on folders is allowed, then also allow on breadcrumbs
			if (this._folderDropOptions) {
				breadcrumbOptions.onDrop = _.bind(this._onDropOnBreadCrumb, this);
				breadcrumbOptions.onOver = function() {
					self.$el.find('td.filename.ui-droppable').droppable('disable');
				};
				breadcrumbOptions.onOut = function() {
					self.$el.find('td.filename.ui-droppable').droppable('enable');
				};
				}
			this.breadcrumb = new OCA.Files.BreadCrumb(breadcrumbOptions);

			var $controls = this.$el.find('#controls');
			if ($controls.length > 0) {
				$controls.prepend(this.breadcrumb.$el);
				this.$table.addClass('has-controls');
			}

			this._renderNewButton();

			// Alle Bedienelemente delegiert am eigenen Container binden statt
			// direkt am jeweiligen Knopf: der Container bleibt beim Abbau im
			// Dokument stehen, delegierte Bindungen löst destroy() mit einem
			// einzigen off(ns) wieder — und ein neu gerendertes Markup (Kopfzeile,
			// Auswahlleiste) bleibt ohne Nachbinden bedienbar.
			this.$el.on('click' + ns, 'thead th .columntitle', _.bind(this._onClickHeader, this));

			this._onResize = _.debounce(_.bind(this._onResize, this), 100);
			$('#app-content').on('appresized' + ns, this._onResize);
			$(window).on('resize' + ns, this._onResize);

			this.$el.on('show' + ns, this._onResize);

			this.updateSearch();

			this.$fileList.on('click' + ns, 'td.filename>a.name, td.filesize, td.date', _.bind(this._onClickFile, this));
			// Rand und Zwischenräume der Namenszelle (siehe _onClickNameCell)
			this.$fileList.on('click' + ns, 'td.filename', _.bind(this._onClickNameCell, this));
			// Symbol der Zeile: öffnet wie der Name (siehe _onClickThumbnail)
			this.$fileList.on('click' + ns, 'td.filename>label>.thumbnail, td.filename>.thumbnail', _.bind(this._onClickThumbnail, this));

			// Rechtsklick auf eine Zeile öffnet ihr Aktionsmenü („…“). Dort
			// stehen die Aktionen, die nicht Standard sind - etwa „In Galerie
			// öffnen“, wenn der Media Viewer die Bilder öffnet. Mit gedrückter
			// Umschalttaste bleibt das Menü des Browsers.
			this.$fileList.on('contextmenu' + ns, 'tr[data-file]', _.bind(this._onContextMenuFile, this));

			// Tastatur auf dem Namen: eigener Zuhörer statt Raten am Klick.
			// Die Leertaste erzeugt auf einem Anker überhaupt keinen Klick
			// (der Browser rollt nur die Seite), Enter erzeugt einen, der von
			// einem Mausklick nicht zu unterscheiden ist. Beides ist nur über
			// keydown sauber zu fassen.
			this.$fileList.on('keydown' + ns, 'td.filename>a.name', _.bind(this._onKeyDownFileName, this));
			// Tastatur über die Zeilen: der Tabulator geht durch alle
			// Bedienelemente der Zeile und dann in die nächste; Pfeil hoch/runter
			// springen von Zeile zu Zeile, Pfeil links/rechts durch die Zeile
			// (_onKeyDownRow). Bekommt ein Name per Tastatur den Fokus, zeigt die
			// offene Detailleiste seine Datei (_onFocusName).
			this.$fileList.on('keydown' + ns, 'tr[data-file]', _.bind(this._onKeyDownRow, this));
			// Klicks, die zwischen zwei Zellen oder Zeilen enden (Druck in der
			// einen, Loslassen in der nächsten), meldet der Browser an der Zeile
			// bzw. am Tabellenrumpf - dort hörte niemand zu (_onClickZwischenraum).
			this.$fileList.on('mousedown' + ns, _.bind(function(event) {
				this._druckZeile = $(event.target).closest('tr[data-file]')[0] || null;
			}, this));
			this.$fileList.on('click' + ns, _.bind(this._onClickZwischenraum, this));
			this.$fileList.on('focusin' + ns, 'td.filename>a.name', _.bind(this._onFocusName, this));

			// 'click' statt 'change': das change-Ereignis kennt keine
			// Modifikatortasten, e.shiftKey war dort immer false und der
			// Umschalt-Klick auf das Kaestchen waehlte deshalb keinen Bereich
			// aus. Der Klick auf die Beschriftung erzeugt ebenfalls einen Klick
			// auf das Kaestchen, und die Leertaste tut es auch - die
			// Tastaturbedienung bleibt also erhalten.
			this.$fileList.on('click' + ns, 'td.filename>.selectCheckBox', _.bind(this._onClickFileCheckbox, this));
			this.$el.on('urlChanged' + ns, _.bind(this._onUrlChanged, this));
			this.$el.on('click' + ns, '.select-all', _.bind(this._onClickSelectAll, this));
			this.$el.on('click' + ns, '.download', _.bind(this._onClickDownloadSelected, this));
			this.$el.on('click' + ns, '.delete-selected', _.bind(this._onClickDeleteSelected, this));

			// Auch <button>: in apps/files sind die Bedienelemente der Auswahl-Leiste
			// Buttons, in den uebrigen Listen-Templates noch <a>. [OC-WCAG-181..184]
			this.$el.find('.selectedActions a, .selectedActions button').tooltip({placement:'top'});

			// Tooltips für Zeilen-Elemente delegiert registrieren statt pro Zeile
			// im Render-Pfad — Bootstrap erzeugt die Instanz dann erst bei mouseenter
			this.$fileList.tooltip({
				selector: 'span.modified, span.nametext.extra-data',
				placement: function(tip, trigger) {
					return $(trigger).hasClass('modified') ? 'top' : 'right';
				}
			});

			// Scroll-Events drosseln (analog zum debounced _onResize),
			// sonst feuern Layout-Reads bei jedem Scroll-Tick
			this._onScroll = _.throttle(_.bind(this._onScroll, this), 100);

			// Der Rollbehälter ist der Ansichtsbehälter #app-content-view; er
			// überlebt die Liste, denn beim Ansichtswechsel wird nur sein Inhalt
			// ausgetauscht. Der Namensraum der Instanz trägt auch dann, wenn der
			// Behälter gar keine Kennung hat.
			this.$container.on('scroll' + ns, this._onScroll);

			// scrollTo und openFile haengen NICHT aneinander: die Weiterleitung
			// ueber fileid (ViewController::showFile) baut die Adresse neu und
			// setzt scrollto selbst - openfile kann dabei allein ankommen.
			if (options.scrollTo || options.openFile) {
				this.$fileList.one('updated', function() {
					// Die Startseite nennt Ordner und Namen, wie sie sie beim
					// Zeichnen kannte, und spart so die Weiterleitung über
					// fileid (eine zweite volle Anfrage je Klick). Liegt die
					// Datei inzwischen woanders oder heißt anders, sucht der
					// Server sie über ihre Kennung (ViewController::showFile).
					if (self._sucheUeberKennung(options)) {
						return;
					}
					if (options.scrollTo) {
						self.scrollTo(options.scrollTo, options.detailTabId);
					}
					// openfile=<name> fuehrt die Standardaktion aus. Damit
					// oeffnet die Startseite eine Datei wirklich, statt nur zu
					// ihr zu springen; welcher Betrachter zustaendig ist,
					// entscheidet weiterhin die Dateiliste (Medienbetrachter,
					// Texteditor, Galerie ...).
					if (options.openFile) {
						var ausgefuehrt = self.openFileByName(options.openFile);
						// Rueckweg erst danach: der Beobachter wartet auf die
						// Flaeche, die die Aktion gerade aufmacht - oder, beim
						// Herunterladen, auf das Startsignal des Downloads.
						self.beobachteRueckweg(options.zurueck, ausgefuehrt);
					}
				});
			}

			if (options.enableUpload) {
				// TODO: auto-create this element
				var $uploadEl = this.$el.find('#file_upload_start');
				if ($uploadEl.exists()) {
					this._uploader = new OC.Uploader($uploadEl, {
						fileList: this,
						filesClient: this.filesClient,
						dropZone: $('#content'),
						maxChunkSize: options.maxChunkSize,
						uploadStallTimeout: options.uploadStallTimeout,
						uploadStallRetries: options.uploadStallRetries
					});

					this.setupUploadEvents(this._uploader);
				}
			}

			OC.Plugins.attach('OCA.Files.FileList', this);
		},

		/**
		 * Ereignis-Handler: die Einstellung "versteckte Dateien anzeigen" hat
		 * sich geändert.
		 */
		_onShowHiddenChanged: function() {
			var showHidden = !!this._filesConfig.get('showhidden');
			this.$el.toggleClass('hide-hidden-files', !showHidden);
			this.updateSelectionSummary();

			if (!showHidden) {
				// Ausblenden kann die Seite zu kurz machen — dann muss die
				// nächste Seite nachgerendert werden.
				this._onScroll();
			}
		},

		/**
		 * Baut diese Instanz vollständig ab.
		 *
		 * Der Container ($el) bleibt im Dokument stehen, deshalb genügt es nicht,
		 * ihn wegzuwerfen: jede Bindung, die initialize() gesetzt hat, muss hier
		 * wieder abgemeldet werden. Nach dem Aufruf hält kein gemeinsam genutztes
		 * Objekt mehr eine Referenz auf diese Liste — weder das
		 * Konfigurationsmodell, die Dateiaktionen, die globale Suche und die
		 * Plugin-Registrierung noch $(window), #app-content oder der
		 * Scroll-Container.
		 *
		 * Auch keine offene Versprechenskette: ein laufender Abruf wird
		 * abgebrochen, und sein Rückruf erkennt die abgeräumte Liste (siehe
		 * abortReload und _makeReloadCallback). Ohne das lief reloadCallback
		 * nach dem Abbau weiter und griff auf fileSummary zu, das hier auf null
		 * gesetzt wird — „Cannot read properties of null (reading 'calculate')".
		 */
		destroy: function() {
			// Der Namensraum ist die Lebendigkeitsmarke dieser Liste: gesetzt von
			// initialize(), gelöscht am Ende dieser Methode. Ein zweiter Aufruf hat
			// nichts mehr abzubauen — und dürfte es auch nicht versuchen, denn
			// off(null) räumt in jQuery jeden Handler eines Elements ab, auch die
			// der übrigen Dateilisten am window und am Scroll-Container.
			if (!this._eventNamespace) {
				return;
			}
			var ns = this._eventNamespace;

			// 1. Gedrosselte Handler stoppen und laufende Abrufe abbrechen, damit
			//    kein wartender Aufruf mehr in eine halb abgebaute Liste läuft.
			this._onResize.cancel();
			this._onScroll.cancel();
			this._onFileActionsUpdated.cancel();
			this.abortReload();
			// Der Rückweg-Takt hängt an keinem Ereignis und überlebt den Abbau
			// sonst — er würde später in eine ganz andere Ansicht umleiten.
			this.rueckwegAbbrechen();

			// 2. Bindungen an gemeinsam genutzten Elementen lösen.
			$(window).off(ns);
			$('#app-content').off(ns);
			this.$container.off(ns);

			// 3. Bindungen am eigenen Container lösen — er überlebt den Abbau.
			//    Was am Markup hängt, wird über die eigene Tabelle gesucht, nicht
			//    über den Container: der trägt beim Abbau einer verwaisten Liste
			//    schon das Markup der nächsten Ansicht, und deren Bedienelemente
			//    gehen diese Liste nichts an.
			this.$el.off(ns);
			this.$fileList.off(ns);
			this.$fileList.tooltip('destroy');
			this.$table.find('.selectedActions a, .selectedActions button').tooltip('destroy');

			// 4. Beobachter auf geteilten Modellen abmelden.
			this.fileActions.off('registerAction', this._onFileActionsUpdated);
			this.fileActions.off('setDefault', this._onFileActionsUpdated);
			if (this._filesConfig) {
				this._filesConfig.off('change:showhidden', this._onShowHiddenChanged, this);
			}
			if (this._currentFileModel) {
				this._currentFileModel.off();
				this._currentFileModel = null;
			}

			// 5. Untergeordnete Bestandteile abbauen; jeder hängt seinerseits an
			//    geteilten Objekten oder an Markup außerhalb der Tabelle.
			if (this.fileSummary) {
				this.fileSummary.destroy();
				this.fileSummary = null;
			}
			if (this._selectionSummary) {
				this._selectionSummary.destroy();
				this._selectionSummary = null;
			}
			if (this.breadcrumb) {
				this.breadcrumb.$el.remove();
				this.breadcrumb = null;
			}
			if (this._newFileMenu) {
				this._newFileMenu.remove();
				this._newFileMenu = null;
			}
			if (this._newButton) {
				this._newButton.tooltip('destroy');
				this._newButton.remove();
				this._newButton = null;
			}
			if (this._detailsView) {
				this._detailsView.remove();
				this._detailsView = null;
			}
			if (this._uploader) {
				this._uploader.destroy();
				this._uploader = null;
			}

			// 6. Globale Verweise auf diese Liste auflösen.
			if (OCA.Search && OCA.Search.files && OCA.Search.files.fileList === this) {
				OCA.Search.files.setFileList(null);
			}
			OC.Plugins.detach('OCA.Files.FileList', this);

			// 7. Eigene Zeilen wegräumen. Nur die eigenen: das Verzeichnisfeld
			//    (#dir) wurde hier früher über den Container gesucht und
			//    geleert — beim Abbau einer verwaisten Liste hätte das das Feld
			//    der bereits eingehängten nächsten Ansicht getroffen. Nötig ist
			//    es ohnehin nicht: der Behälter wirft nach 'hide' sein ganzes
			//    Markup weg, ein neuer Aufbau startet auf frischer Vorlage.
			this.$fileList.empty();

			// 8. Marke löschen: ab hier gilt die Liste als abgebaut.
			this._eventNamespace = null;
		},

		/**
		 * Zurück zur Wurzel, weil sich ein Ordner nicht laden ließ. Steht die
		 * Liste schon dort, sagt sie das an Ort und Stelle.
		 *
		 * @param {int} status HTTP-Status
		 */
		_goHomeAfterFailure: function(status) {
			if (this.getCurrentDirectory() === '/') {
				this._showLoadFailed(status);
			} else {
				this.changeDirectory('/');
			}
		},

		/**
		 * Sagt anstelle der Zeilen, dass sich der Inhalt nicht laden ließ, und
		 * bietet einen neuen Versuch an.
		 *
		 * Pfadleiste und Adresse nennen dann schon den neuen Ordner. Die Zeilen
		 * des vorigen blieben bisher stehen und sahen aus wie sein Inhalt.
		 *
		 * @param {int} [status] HTTP-Status, 0 ohne Antwort
		 * @param {bool} [staying] der Nutzer verlässt die Seite nicht gerade
		 */
		_showLoadFailed: function(status, staying) {
			var self = this;
			if (status === 401) {
				// Sitzung abgelaufen: Die Seite lädt gleich neu (core/js/js.js)
				return;
			}
			if (status === 0 && !staying) {
				// Verlässt der Nutzer gerade die Seite, bricht der Browser den
				// Abruf ab. Das ist erst einen Augenblick später zu erkennen, so
				// lange bleibt die Maske stehen.
				this.showMask();
				this._loadFailedTimer = window.setTimeout(function() {
					if (!self.isDestroyed()) {
						self._showLoadFailed(status, !OC._userIsNavigatingAway);
					}
				}, 100);
				return;
			}
			this.hideMask();
			this.setFiles([]);
			this.$el.find('#emptycontent').addClass('hidden');
			var $retry = $('<button type="button" class="oco-btn-primary oco-btn-gross"></button>')
				.text(t('files', 'Try again'))
				.on('click', function() {
					// Scheitert es wieder, steht dieser Hinweis gleich wieder da.
					self.changeDirectory(self.getCurrentDirectory(), false, true).catch(function(fehler) {
						console.warn('Verzeichniswechsel fehlgeschlagen', fehler);
					});
				});
			$('<div class="emptyfilelist emptycontent oco-load-failed" role="alert"></div>')
				.append('<div class="icon-error"></div>')
				.append($('<h2></h2>').text(t('files', 'The content could not be loaded')))
				.append($('<p></p>').text(status >= 400
					? t('files', 'server response {status}', {status: status})
					: t('files', 'no connection to the server')))
				.append($('<div class="oco-empty-actions"></div>').append($retry))
				.insertBefore(this.$table);
		},

		/**
		 * Sagt, ob destroy() schon gelaufen ist.
		 *
		 * Der Ereignis-Namensraum ist die Lebendigkeitsmarke: initialize() setzt
		 * ihn, destroy() löscht ihn als letztes. Ein Rückruf, der nach dem Abbau
		 * noch ankommt, erkennt daran, dass er nichts mehr anfassen darf.
		 *
		 * @return {boolean}
		 */
		isDestroyed: function() {
			return !this._eventNamespace;
		},

		/**
		 * Sagt, ob diese Liste noch an dem Markup hängt, das im Dokument steht.
		 *
		 * Der Container ($el) ist der gemeinsame Ansichtsbehälter und bleibt
		 * immer im Dokument — er taugt nicht als Probe. Die Tabelle dagegen
		 * gehört dieser Liste: sie kommt mit dem Markup der Ansicht und geht mit
		 * ihm. Hängt der eigene <tbody> nicht mehr im Dokument, schreibt die
		 * Liste in einen herausgerissenen Knoten, den niemand mehr sieht.
		 *
		 * @return {boolean}
		 */
		isAttached: function() {
			var knoten = this.$fileList && this.$fileList.length ? this.$fileList[0] : null;
			return !!knoten && $.contains(document.documentElement, knoten);
		},

		/**
		 * Bricht einen laufenden Abruf ab.
		 *
		 * Zwei Sorten Abruf landen in _reloadCall. Was $.ajax liefert, trägt
		 * abort() und lässt sich wirklich abbrechen. Die Promise aus
		 * OC.Files.Client (WebDAV) trägt es nicht — dort bleibt es dabei, dass
		 * der Rückruf ins Leere läuft, dafür sorgt _makeReloadCallback. Beides
		 * zusammen heißt: nach diesem Aufruf fasst der alte Abruf die Liste
		 * nicht mehr an.
		 *
		 * Die Zuweisung auf null steht VOR dem abort(): jQuery ruft die
		 * fail-Handler noch im abort() auf, und die sollen die Liste bereits als
		 * „kein laufender Abruf mehr" vorfinden.
		 */
		abortReload: function() {
			var call = this._reloadCall;
			this._reloadCall = null;
			if (call && typeof call.abort === 'function') {
				call.abort();
			}
		},

		/**
		 * Erzeugt den Rückruf für den gerade gestarteten Abruf.
		 *
		 * Der Rückruf gilt nur für genau diesen Abruf. Ist inzwischen ein
		 * anderer unterwegs oder wurde die Liste abgebaut, läuft er ins Leere,
		 * statt in eine Liste zu schreiben, die es so nicht mehr gibt. Eine
		 * Promise lässt sich nicht abbestellen — der Rückruf muss selbst
		 * erkennen, dass er zu spät kommt.
		 *
		 * Aufgegeben ist nicht dasselbe wie fehlgeschlagen, deshalb die
		 * Ablehnung statt eines Rückgabewerts: reloadCallback meldet einen
		 * echten Fehlschlag mit false, und changeDirectory springt daraufhin ins
		 * alte Verzeichnis zurück. Genau das wäre hier falsch — der Abruf hat
		 * kein Ergebnis, weil niemand mehr eines braucht.
		 *
		 * Muss aufgerufen werden, NACHDEM _reloadCall gesetzt wurde.
		 *
		 * @return {Function}
		 */
		_makeReloadCallback: function() {
			var self = this;
			var call = this._reloadCall;
			return function() {
				if (self.isDestroyed() || self._reloadCall !== call) {
					return $.Deferred().reject(ABGEBROCHEN).promise();
				}
				return self.reloadCallback.apply(self, arguments);
			};
		},

		/**
		 * Initializes the file actions, set up listeners.
		 *
		 * @param {OCA.Files.FileActions} fileActions file actions
		 */
		_initFileActions: function(fileActions) {
			var self = this;
			this.fileActions = fileActions;
			if (!this.fileActions) {
				this.fileActions = new OCA.Files.FileActions();
				this.fileActions.registerDefaultActions();
			}

			if (this._detailsView) {
				this.fileActions.registerAction({
					name: 'Details',
					displayName: t('files', 'Details'),
					mime: 'all',
					order: -50,
					iconClass: 'icon-details',
					permissions: OC.PERMISSION_READ,
					actionHandler: function(fileName, context) {
						var warOffen = !self._detailsView.$el.hasClass('disappear');
						self._updateDetailsView(fileName);
						if (warOffen) {
							self._fokusInLeiste();
						}
					}
				});
			}

			this._onFileActionsUpdated = _.debounce(_.bind(this._onFileActionsUpdated, this), 100);
			this.fileActions.on('registerAction', this._onFileActionsUpdated);
			this.fileActions.on('setDefault', this._onFileActionsUpdated);
		},

		/**
		 * Returns a unique model for the given file name.
		 *
		 * @param {string|object} fileName file name or jquery row
		 * @return {OCA.Files.FileInfoModel} file info model
		 */
		getModelForFile: function(fileName) {
			var self = this;
			var $tr;
			// jQuery object ?
			if (fileName.is) {
				$tr = fileName;
				fileName = $tr.attr('data-file');
			} else {
				$tr = this.findFileEl(fileName);
			}

			if (!$tr || !$tr.length) {
				return null;
			}

			// if requesting the selected model, return it
			// also take the file id into account if possible because
			// the file name may not be unique
			if (this._currentFileModel &&
				this._currentFileModel.get('name') === fileName &&
				(!this.$currentRow || this.$currentRow.data('id') === this._currentFileModel.id)
			) {
				return this._currentFileModel;
			}

			// TODO: note, this is a temporary model required for synchronising
			// state between different views.
			// In the future the FileList should work with Backbone.Collection
			// and contain existing models that can be used.
			// This method would in the future simply retrieve the matching model from the collection.
			var model = new OCA.Files.FileInfoModel(this.elementToFile($tr), {
				filesClient: this.filesClient
			});
			if (!model.get('path')) {
				model.set('path', this.getCurrentDirectory(), {silent: true});
			}

			model.on('change', function(model) {
				// re-render row
				var highlightState = $tr.hasClass('highlighted');
				$tr = self.updateRow(
					$tr,
					model.toJSON(),
					{updateSummary: true, silent: false, animate: true}
				);

				// restore selection state
				var selected = !!self._selectedFiles[$tr.data('id')];
				self._selectFileEl($tr, selected);

				$tr.toggleClass('highlighted', highlightState);
			});
			model.on('busy', function(model, state) {
				self.showFileBusyState($tr, state);
			});

			return model;
		},

		/**
		 * Displays the details view for the given file and
		 * selects the given tab
		 *
		 * @param {string} fileName file name for which to show details
		 * @param {string} [tabId] optional tab id to select
		 */
		showDetailsView: function(fileName, tabId) {
			if (!this._detailsView) {
				return;
			}
			this._updateDetailsView(fileName, true);
			if (tabId) {
				this._detailsView.selectTab(tabId);
			}
		},

		/**
		 * Update the details view to display the given file
		 *
		 * @param {string} fileName file name from the current list
		 * @param {boolean} [show=true] whether to open the sidebar if it was closed
		 */
		_updateDetailsView: function(fileName, show) {
			if (!this._detailsView) {
				return;
			}

			// show defaults to true
			show = _.isUndefined(show) || !!show;
			var oldFileInfo = this._currentFileModel;
			if (oldFileInfo) {
				// TODO: use more efficient way, maybe track the highlight
				this.$fileList.children().filterAttr('data-id', '' + oldFileInfo.get('id')).removeClass('highlighted');
			}

			if (!fileName) {
				this._detailsView.setFileInfo(null);
				if (this._currentFileModel) {
					this._currentFileModel.off();
				}
				this._currentFileModel = null;
				// Angeheftet bleibt die Leiste offen; ist die Liste geladen, zeigt
				// sie wieder eine Datei (_angehefteteLeisteFuellen).
				if (!this._detailsAngeheftet()) {
					OC.Apps.hideAppSidebar(this._detailsView.$el);
				}
				return;
			}

			if (show && this._detailsView.$el.hasClass('disappear')) {
				OC.Apps.showAppSidebar(this._detailsView.$el);
			} else if (show === false) {
				OC.Apps.hideAppSidebar(this._detailsView.$el);
			}

			var $tr = this.findFileEl(fileName);
			var model = this.getModelForFile($tr);

			this._currentFileModel = model;

			$tr.addClass('highlighted');

			if (show === false) {
				this._detailsView.setFileInfo(null);
			} else {
				this._detailsView.setFileInfo(model);
				this._detailsView.$el.scrollTop(0);
			}
		},

		/**
		 * Event handler for when the window size changed
		 */
		_onResize: function() {
			var containerWidth = this.$el.width();
			var actionsWidth = 0;
			$.each(this.$el.find('#controls .actions'), function(index, action) {
				actionsWidth += $(action).outerWidth();
			});

			// subtract app navigation toggle when visible
			containerWidth -= $('#app-navigation-toggle').width();

			this.breadcrumb.setMaxWidth(containerWidth - actionsWidth - 10);

			this.$table.find('>thead').width($('#app-content').width() - OC.Util.getScrollBarWidth());
		},

		/**
		 * Event handler for when the URL changed
		 */
		_onUrlChanged: function(e) {
			if (e && _.isString(e.dir)) {
				var currentDir = this.getCurrentDirectory();
				// this._currentDirectory is NULL when fileList is first initialised
				if (!e.force) {
					if( (this._currentDirectory || this.$el.find('#dir').val()) && currentDir === e.dir) {
						return;
					}
				}
				// Scheitert der Wechsel, lehnt changeDirectory die Zusage ab.
				// Hier hoerte niemand zu - die Ablehnung verliess die Seite als
				// unbehandelter Fehler ("Could not load directory"), gemessen
				// beim Aufruf eines Ordners, den es nicht mehr gibt. Der Nutzer
				// hat seinen Hinweis da laengst bekommen (reloadCallback zeigt
				// ihn) und steht wieder im Wurzelverzeichnis; hier bleibt nur,
				// es fuer die Fehlersuche zu vermerken.
				this.changeDirectory(e.dir, false, true).catch(function (fehler) {
					console.warn('Verzeichniswechsel fehlgeschlagen', fehler);
				});
			}
		},

		/**
		 * Selected/deselects the given file element and updated
		 * the internal selection cache.
		 *
		 * @param {Object} $tr single file row element
		 * @param {bool} state true to select, false to deselect
		 */
		_selectFileEl: function($tr, state, showDetailsView) {
			var $checkbox = $tr.find('td.filename>.selectCheckBox');
			var oldData = !!this._selectedFiles[$tr.data('id')];
			var data;
			$checkbox.prop('checked', state);
			$tr.toggleClass('selected', state);
			// already selected ?
			if (state === oldData) {
				return;
			}
			data = this.elementToFile($tr);
			if (state) {
				this._selectedFiles[$tr.data('id')] = data;
				this._selectionSummary.add(data);
			}
			else {
				delete this._selectedFiles[$tr.data('id')];
				this._selectionSummary.remove(data);
			}
			if (this._detailsView && !this._detailsView.$el.hasClass('disappear') && !this._detailsAngeheftet()) {
				// hide sidebar
				this._updateDetailsView(null);
			}
			this.$el.find('.select-all').prop('checked', this._selectionSummary.getTotal() === this.files.length);
		},

		/**
		 * Rechtsklick auf eine Dateizeile: Aktionsmenü der Zeile öffnen.
		 *
		 * @param {Event} event
		 */
		_onContextMenuFile: function(event) {
			if (event.shiftKey) {
				return;
			}
			var $trigger = $(event.currentTarget).find('.fileactions .action-menu').first();
			if (!$trigger.length) {
				return;
			}
			event.preventDefault();
			$trigger.trigger('click');
		},

		/**
		 * Zweiter Klick einer Folge (Doppelklick)?
		 *
		 * Wer vom Explorer kommt, öffnet mit Doppelklick. Hier öffnet schon
		 * der erste Klick; der zweite traf die Zeile, die in der neuen Liste
		 * an derselben Stelle stand, und öffnete auch die (gemessen am
		 * 02.12.2026: Doppelklick auf einen Ordner öffnete danach eine Datei
		 * im Editor), oder löste dieselbe Aktion ein zweites Mal aus. Der
		 * Browser zählt die Klicks einer Folge selbst (detail), unabhängig
		 * davon, was unter dem Zeiger liegt.
		 *
		 * In der angemeldeten Oberfläche fängt das schon die Schale ab
		 * (owncloud-online-shell.js, OCO.mehrfachklickSchutz); die Linkseite
		 * lädt die Schale nicht. Tastatur und per Skript ausgelöste Klicks
		 * tragen detail 0 bzw. kein Ursprungsereignis. Nur der zweite Klick
		 * zählt als Folgeklick: wer danach weiterklickt, meint es so, und
		 * würde sonst bis zur nächsten Pause ins Leere klicken.
		 *
		 * @param {Object} event Klick
		 * @returns {boolean}
		 */
		_istFolgeklick: function(event) {
			var ursprung = event && event.originalEvent;
			return !!(ursprung && ursprung.isTrusted && ursprung.detail === 2);
		},

		/**
		 * Event handler for when clicking on files to select them
		 */
		_onClickFile: function(event) {
			if (this._istFolgeklick(event)) {
				// auch dem Anker nicht zu seinem href folgen lassen
				event.preventDefault();
				return;
			}
			this._setCurrentRow($(event.currentTarget).closest('tr'));

			var $link = $(event.target).closest('a');
			if ($link.attr('href') === '#' || $link.hasClass('disable-click')) {
				event.preventDefault();
				return;
			}
			var $tr = $(event.target).closest('tr');
			if ($tr.hasClass('dragging')) {
				return;
			}
			if (this._allowSelection && (event.ctrlKey || event.shiftKey)) {
				event.preventDefault();
				if (event.shiftKey) {
					this._selectRangeTo($tr);
				}
				else {
					this._lastChecked = $tr;
				}
				var $checkbox = $tr.find('td.filename>.selectCheckBox');
				this._selectFileEl($tr, !$checkbox.prop('checked'));
				this.updateSelectionSummary();
			} else {
				// Nur ein Klick auf den Namen selbst loest die Standardaktion aus
				// (Datei herunterladen, Ordner oeffnen). Der Anker um den Namen ist
				// deutlich breiter als der Text - fileactions.js haengt die
				// Zeilenaktionen mit hinein, gemessen reicht er 417 bis 785 Pixel
				// ueber das Namensende hinaus. Wer rechts daneben auf die leere
				// Flaeche klickt, meint die Zeile, nicht die Datei.
				//
				// Die Pruefung hing bisher zusaetzlich an einer vorhandenen
				// Detailleiste: ohne sie (oeffentliche Linkseite) galt JEDER Klick
				// in der Zeile als Klick auf den Namen und startete den Download.
				// Jetzt entscheidet allein, wo geklickt wurde; fehlt die
				// Detailleiste, bleibt der Klick daneben folgenlos.
				//
				// Die Tastatur läuft NICHT über diesen Weg, sondern über
				// _onKeyDownFileName. Sie hier am Klick zu erraten - an
				// originalEvent.detail === 0 - war falsch: dieselbe Kennung
				// tragen auch alle per Skript ausgelösten Klicks
				// (element.click() aus Hilfstechnik, fremden Anwendungen und
				// Prüfskripten). Die öffneten damit Ordner bzw. starteten
				// Downloads, statt die Detailleiste zu zeigen.
				//
				// Ordner sind davon ausgenommen: bei ihnen öffnet der ganze
				// Anker den Ordner, nicht nur der Text. Ein Ordner lädt nichts
				// herunter und startet keinen Editor - ein Fehlklick kostet dort
				// einen Schritt zurück, kein ungewolltes Dokument. Gemessen
				// (1440 Pixel): 42 Pixel Text in einem 628 Pixel breiten Anker;
				// wer daneben klickte, bekam die Detailleiste statt des Ordners.
				// Die Details eines Ordners bleiben über Größe und Datum (laufen
				// auch hier durch, aber nicht durch a.name) und über die
				// Zeilenaktionen erreichbar.
				var $ziel = $(event.target);
				var aufDemNamen = $ziel.is('.nametext')
					|| $ziel.closest('.nametext').length > 0
					|| (this._istOrdnerZeile($tr) && $ziel.closest('a.name').length > 0);
				if (aufDemNamen) {
					this._triggerDefaultAction($tr, event);
				} else if (this._detailsView) {
					this._zeileWaehlenPerKlick($tr);
					event.preventDefault();
				} else {
					// Ohne Detailleiste gibt es hier nichts zu zeigen. Der Klick
					// wird trotzdem angehalten, damit der Anker um den Namen nicht
					// doch noch seinem href folgt.
					event.preventDefault();
				}
			}
		},

		/**
		 * @param {jQuery} $tr Zeile
		 * @returns {boolean} true für einen Ordner
		 */
		_istOrdnerZeile: function($tr) {
			return $tr.attr('data-type') === 'dir';
		},

		/**
		 * Klick auf die Namenszelle selbst - ihren Rand und die Zwischenräume
		 * zwischen Stern, Kästchen, Name und Zeilenaktionen (Flex-Reihe mit
		 * 14 Pixeln Abstand und 18 Pixeln Polster, zusammen rund 80 Pixel je
		 * Zeile).
		 *
		 * Bei einem Ordner öffnet auch diese Fläche den Ordner, damit die ganze
		 * Namenszelle gilt und nicht nur der Anker darin. Bei Dateien bleibt sie
		 * ohne Wirkung wie bisher. Alles, was ein eigenes Ziel hat - Stern,
		 * Kästchen samt Beschriftung, Anker, Zeilenaktionen, das Feld beim
		 * Umbenennen -, kommt hier nicht an: es zählt nur der Klick, dessen
		 * Ziel die Zelle selbst ist. Mit Strg oder Umschalt bleibt es wie
		 * bisher bei keiner Wirkung; die Mehrfachauswahl läuft über den Namen
		 * und das Kästchen.
		 *
		 * @param {Object} event Klick
		 */
		_onClickNameCell: function(event) {
			if (event.target !== event.currentTarget || this._istFolgeklick(event)) {
				return;
			}
			if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) {
				return;
			}
			var $tr = $(event.currentTarget).closest('tr');
			if ($tr.hasClass('dragging') || $tr.data('renaming')) {
				return;
			}
			if (!this._istOrdnerZeile($tr)) {
				// Bei Dateien wählt die freie Fläche der Namenszelle die Zeile wie
				// ein Klick neben den Namen. Vorher blieb sie ohne Wirkung: Klicks
				// auf den Rand der Zeile, zwischen Symbol und Name kamen nicht an
				// (Rückmeldung 04.12.2026, gemessen: 4 von 11 Stellen).
				this._zeileWaehlenPerKlick($tr);
				return;
			}
			var $link = $(event.currentTarget).children('a.name');
			if (!$link.length || $link.attr('href') === '#' || $link.hasClass('disable-click')) {
				return;
			}
			this._setCurrentRow($tr);
			this._triggerDefaultAction($tr, event);
		},

		/**
		 * Klick auf das Symbol einer Zeile: öffnet wie der Klick auf den Namen.
		 *
		 * Das Symbol steckt in der Beschriftung des Kästchens (<label>): ein
		 * Klick darauf wählte die Zeile aus, statt sie zu öffnen. Wer auf das
		 * Ordnersymbol klickte - das größte Ziel der Zeile -, bekam ein
		 * Häkchen und die Auswahlleiste und musste ein zweites Mal klicken,
		 * diesmal auf den Namen (Befund 02.12.2026: „nimmt nicht alle Klicks
		 * an“). Symbol und Name sind ein Ding; zum Auswählen steht das
		 * Kästchen sichtbar daneben.
		 *
		 * Mit Strg oder Umschalt bleibt es beim Auswählen (Mehrfachauswahl).
		 * Gibt es für die Zeile nichts zu öffnen (Papierkorb, ausstehende
		 * Freigabe), bleibt es ebenfalls dabei: preventDefault ruft nur
		 * _triggerDefaultAction, wenn es eine Aktion ausgelöst hat.
		 *
		 * @param {Object} event Klick
		 */
		_onClickThumbnail: function(event) {
			if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) {
				return;
			}
			if (this._istFolgeklick(event)) {
				// weder öffnen noch (über die Beschriftung) auswählen
				event.preventDefault();
				return;
			}
			var $tr = $(event.currentTarget).closest('tr');
			if (!$tr.attr('data-file') || $tr.hasClass('dragging') || $tr.data('renaming')) {
				return;
			}
			var $link = $tr.find('td.filename>a.name');
			if (!$link.length || $link.attr('href') === '#' || $link.hasClass('disable-click')) {
				return;
			}
			this._setCurrentRow($tr);
			this._triggerDefaultAction($tr, event);
		},

		/**
		 * Löst die Standardaktion einer Zeile aus: Ordner öffnen, Datei mit
		 * der eingetragenen Anwendung öffnen bzw. herunterladen.
		 *
		 * Gemeinsamer Rumpf für Maus (_onClickFile) und Tastatur
		 * (_onKeyDownFileName) - beide müssen dasselbe tun, und zwar
		 * nachweislich dasselbe und nicht zweimal Ähnliches.
		 *
		 * @param {jQuery} $tr angesprochene Zeile
		 * @param {Object} event auslösendes Ereignis (Klick oder Tastendruck)
		 * @returns {boolean} true, wenn eine Aktion ausgelöst wurde
		 */
		_triggerDefaultAction: function($tr, event) {
			if ($tr.data('renaming')) {
				return false;
			}
			var filename = $tr.attr('data-file');
			this.fileActions.currentFile = $tr.find('td');
			var mime = this.fileActions.getCurrentMimeType();
			var type = this.fileActions.getCurrentType();
			var permissions = this.fileActions.getCurrentPermissions();
			var defaultActions = this.fileActions.getDefaultFileActions(mime, type, permissions);
			var context = {
				$file: $tr,
				fileList: this,
				fileActions: this.fileActions,
				dir: $tr.attr('data-path') || this.getCurrentDirectory()
			};

			// don't show app drawer for directories as we want to open them per default
			if (defaultActions.length > 1 && type !== 'dir') {
				var appSelectMenu = new OCA.Files.FileActionsApplicationSelectMenu();
				appSelectMenu.show(context, $tr.find('td.filename'));
				event.preventDefault();
				return true;
			}

			var action = this.fileActions.getDefault(mime, type, permissions);
			if (!action && type !== 'dir') {
				// Für Dateien ist ab Werk KEINE Standardaktion eingetragen
				// (setDefault gibt es nur für 'dir'). Der Klick auf den Namen
				// lief deshalb ohne preventDefault durch und der Anker folgte
				// seinem href - der WebDAV-Adresse der Datei. War sie inzwischen
				// in einem anderen Reiter gelöscht, antwortete der Server mit
				// 404 und der Browser verließ die Anwendung zugunsten einer
				// rohen XML-Fehlerseite; eine Meldung bekam der Nutzer nie. Die
				// eingetragene Aktion "Herunterladen" lädt dieselbe Adresse,
				// prüft aber vorher, ob es die Datei noch gibt, und sagt sonst
				// Bescheid. Denselben Rückfall nimmt triggerAction() bereits.
				action = this.fileActions.get(mime, type, permissions)['Download'];
			}
			var ausgeloest = false;
			if (action) {
				event.preventDefault();
				// also set on global object for legacy apps
				window.FileActions.currentFile = this.fileActions.currentFile;
				if (type === 'dir') {
					// Der angeklickte Ordner bleibt hervorgehoben, bis seine
					// Liste da ist - :active endet mit dem Loslassen, und ohne
					// diese Marke stünde die alte Liste bis dahin unverändert
					// da (hideMask nimmt sie wieder weg).
					$tr.addClass('oco-oeffnet');
				}
				if (type !== 'dir') {
					this.fileActions.meldeGeoeffnet(parseInt($tr.attr('data-id'), 10));
				}
				action(filename, context);
				ausgeloest = true;
			}
			if (event.type !== 'keydown') {
				// deselect row - nur nach dem Mausklick. Bei Tastaturbedienung
				// wäre der Fokusverlust ein Fehler: der Fokus fiele auf <body>
				// und man müsste sich in die Liste zurück tabben.
				$(event.target).closest('a').blur();
			}
			return ausgeloest;
		},

		/**
		 * Enter und Leertaste auf dem Dateinamen lösen dieselbe Aktion aus wie
		 * ein Klick auf den Namenstext.
		 *
		 * Warum eigens: Der Anker <a class="name"> trägt ein echtes href, aber
		 * die Zielprüfung des Klickwegs verlangt die innere Span .nametext -
		 * und die ist bei Tastaturbedienung nie das Ziel, weil Spans keinen
		 * Fokus tragen. Enter landete deshalb im Zweig für die Detailleiste
		 * bzw. folgte am Ende doch dem href (ganzer Seitenaufbau statt
		 * Ordnerwechsel), und die Leertaste tat gar nichts: auf einem Verweis
		 * löst sie keinen Klick aus, sondern rollt die Seite.
		 */
		_onKeyDownFileName: function(event) {
			if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') {
				return;
			}
			// Nur der Anker selbst. Die Zeilenaktionen stehen als
			// <span class="fileactions"> neben diesem Anker in td.filename
			// (fileactions.js, OC-WCAG-286); ihre eigenen Tastendrücke dürfen
			// auch künftig nicht zusätzlich die Datei öffnen.
			if (event.target !== event.currentTarget) {
				return;
			}
			// Mit Modifikator ist etwas anderes gemeint (neues Fenster, Auswahl).
			if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) {
				return;
			}
			var $link = $(event.currentTarget);
			// Führt der Name nirgends hin - im Papierkorb ist href="#" -, bleibt
			// es beim bisherigen Weg über role="button" und OCO.wireButtonAnchors.
			if ($link.attr('href') === '#' || $link.hasClass('disable-click')) {
				return;
			}
			var $tr = $link.closest('tr');
			if ($tr.hasClass('dragging') || $tr.data('renaming')) {
				return;
			}
			this._setCurrentRow($tr);
			if (this._triggerDefaultAction($tr, event)) {
				event.preventDefault();
				return;
			}
			// Keine Aktion eingetragen: dann soll die Leertaste wenigstens das
			// tun, was Enter von selbst täte - dem Verweis folgen. Sonst
			// rollte sie nur die Liste weg.
			if (event.key !== 'Enter') {
				event.preventDefault();
				var ziel = $link.attr('href');
				if (ziel) {
					OC.redirect(ziel);
				}
			}
		},

		/**
		 * Tastatur über die Zeilen der Liste.
		 *
		 * Jede Zeile hat bis zu fünf Bedienelemente (Stern, Kästchen, Name,
		 * Teilen, Menü). Der Tabulator geht wieder durch alle - erst durch die
		 * Zeile, dann in die nächste (Rückmeldung 08.12.2026). Vom 04.12. an
		 * sprang er von Name zu Name: Teilen, Menü und damit die Details waren
		 * nur noch über die Pfeiltasten erreichbar, und das findet niemand.
		 * - Pfeil runter/hoch: Name der nächsten/vorigen Zeile (schnell durch
		 *   lange Listen).
		 * - Pfeil links/rechts: durch die Bedienelemente der Zeile, vom letzten
		 *   nach rechts in die offene Detailleiste.
		 * Die Detailleiste folgt dem Namen, der den Fokus bekommt (_onFocusName),
		 * und steht in der Tabulator-Reihenfolge direkt hinter der Zeile, deren
		 * Datei sie zeigt (_leisteSchritt).
		 * Menüs, Umbenennen und Eingabefelder in der Zeile behalten ihre Tasten.
		 *
		 * @param {Event} event keydown
		 */
		_onKeyDownRow: function(event) {
			if (event.altKey || event.ctrlKey || event.metaKey || event.isDefaultPrevented()) {
				return;
			}
			var $tr = $(event.currentTarget);
			var $ziel = $(event.target);
			if ($tr.data('renaming') || $ziel.is('input:not([type="checkbox"]), textarea, select')
				|| $ziel.closest('.fileActionsMenu, [role="menu"]').length) {
				return;
			}
			var taste = event.key;
			if (taste === 'Tab') {
				if (this._leisteSchritt($tr[0], event.shiftKey)) {
					event.preventDefault();
				}
				return;
			}
			if ((taste === 'ArrowDown' || taste === 'ArrowUp') && !event.shiftKey) {
				var nachbar = this._nachbarZeile($tr[0], taste === 'ArrowUp');
				if (nachbar) {
					event.preventDefault();
					this._zeileFokussieren(nachbar);
				}
				return;
			}
			if (taste === 'ArrowRight' || taste === 'ArrowLeft') {
				var liste = this._bedienelemente($tr[0]);
				var i = liste.indexOf(document.activeElement);
				var j = i + (taste === 'ArrowRight' ? 1 : -1);
				if (i >= 0 && j >= 0 && j < liste.length) {
					event.preventDefault();
					liste[j].focus();
				} else if (i >= 0 && j === liste.length && this._leisteSchritt($tr[0], false)) {
					event.preventDefault();
				}
			}
		},

		/**
		 * Zeile, deren Datei die Detailleiste gerade zeigt - nur wenn die
		 * Leiste offen ist und als Spalte neben der Liste steht. Als Dialog über
		 * der Liste (schmale Fenster, aria-modal) gilt der Fokus-Kreis des
		 * Dialogs.
		 *
		 * @return {Element|null}
		 */
		_leistenZeile: function() {
			var leiste = this._detailsView && this._detailsView.el;
			if (!leiste || this._detailsView.$el.hasClass('disappear') || !this._currentFileModel
				|| leiste.getAttribute('aria-modal') === 'true' || !leiste.getClientRects().length) {
				return null;
			}
			var $tr = this.findFileEl(this._currentFileModel.get('name'));
			return $tr.length ? $tr[0] : null;
		},

		/**
		 * Fokussierbare Elemente der Detailleiste, in Lesereihenfolge.
		 *
		 * @return {Element[]}
		 */
		_leistenElemente: function() {
			return _.filter(this._detailsView.el.querySelectorAll('a[href], button, input, select, textarea, [tabindex]'), function(el) {
				return el.tabIndex >= 0 && !el.disabled && el.getClientRects().length > 0;
			});
		},

		/**
		 * Nach „Details“ aus dem Zeilenmenü per Tastatur bei schon offener Leiste
		 * (angeheftet oder für eine andere Datei): Der Fokus fiel mit dem Menü
		 * ins Leere - gemessen auf testoo: BODY. owncloud-online-screens.js fängt
		 * ihn nur ein, wenn sich die Leiste dabei erst öffnet. Hier landet er
		 * auf dem ersten Element der Leiste, wie beim Tabulator aus der Zeile.
		 * Zweimal nachsehen, weil die Zeile ihre Aktionen erst nach diesem
		 * Aufruf neu aufbaut.
		 */
		_fokusInLeiste: function() {
			if (!letzteEingabeTastatur) {
				return;
			}
			var self = this;
			var einfangen = function() {
				var aktiv = document.activeElement;
				if ((aktiv && aktiv !== document.body && aktiv !== document.documentElement) || !self._leistenZeile()) {
					return;
				}
				var ziele = self._leistenElemente();
				if (ziele.length) {
					ziele[0].focus();
				}
			};
			setTimeout(einfangen, 60);
			setTimeout(einfangen, 400);
		},

		/**
		 * Die Detailleiste steht im Baum hinter der ganzen Liste; der Tabulator
		 * erreichte sie erst nach der letzten Zeile (Rückmeldung 08.12.2026:
		 * „wie komme ich mit Tab auf die Details rechts?“). Jetzt gehört sie
		 * hinter die Zeile, deren Datei sie zeigt: Stern, Kästchen, Name,
		 * Teilen, Menü, Detailleiste, nächste Zeile - rückwärts ebenso.
		 * Wer den Tabulator gedrückt hält, überspringt sie, weil die Leiste dem
		 * Namen erst nach einer kurzen Pause folgt (_onFocusName).
		 *
		 * @param {Element} tr Zeile mit dem Fokus
		 * @param {boolean} zurueck Umschalt+Tab
		 * @return {boolean} true, wenn der Fokus in die Leiste ging
		 */
		_leisteSchritt: function(tr, zurueck) {
			var zeile = this._leistenZeile();
			if (!zeile) {
				return false;
			}
			var eigene = this._bedienelemente(tr);
			var rand = zurueck ? eigene[0] : eigene[eigene.length - 1];
			if (!rand || document.activeElement !== rand
				|| zeile !== (zurueck ? this._nachbarZeile(tr, true) : tr)) {
				return false;
			}
			var ziele = this._leistenElemente();
			var ziel = zurueck ? ziele[ziele.length - 1] : ziele[0];
			if (!ziel) {
				return false;
			}
			ziel.focus();
			return true;
		},

		/**
		 * Tasten in der Detailleiste: Tabulator am Ende weiter in die Zeile nach
		 * der, deren Datei sie zeigt, Umschalt+Tab am Anfang zurück in diese
		 * Zeile.
		 * Escape bei angehefteter Leiste: zurück zum Namen der Zeile, die Leiste
		 * bleibt. Sonst leerte owncloud-online-screens.js sie
		 * (_updateDetailsView(null)), und sie stand leer da. Nicht angeheftet
		 * schliesst Escape sie wie gewohnt; den Fokus setzt dort
		 * owncloud-online-screens.js zurück in die Zeile.
		 *
		 * @param {Event} event keydown
		 */
		_onKeyDownLeiste: function(event) {
			if (event.altKey || event.ctrlKey || event.metaKey || event.isDefaultPrevented()) {
				return;
			}
			var zeile = this._leistenZeile();
			if (!zeile) {
				return;
			}
			if (event.key === 'Escape') {
				var name = zeile.querySelector('td.filename>a.name');
				if (name && this._detailsAngeheftet()) {
					event.preventDefault();
					name.focus();
				}
				return;
			}
			if (event.key !== 'Tab') {
				return;
			}
			var ziele = this._leistenElemente();
			if (!ziele.length || document.activeElement !== (event.shiftKey ? ziele[0] : ziele[ziele.length - 1])) {
				return;
			}
			var eigene;
			if (event.shiftKey) {
				eigene = this._bedienelemente(zeile);
				if (eigene.length) {
					event.preventDefault();
					eigene[eigene.length - 1].focus();
				}
				return;
			}
			var naechste = this._nachbarZeile(zeile, false);
			eigene = naechste ? this._bedienelemente(naechste) : [];
			if (eigene.length) {
				event.preventDefault();
				eigene[0].focus();
			}
		},

		/**
		 * Klick, den keine Zelle bekommt: Druck und Loslassen lagen in zwei
		 * Zellen (der Browser meldet ihn an der Zeile) oder in zwei Zeilen (am
		 * Tabellenrumpf). Gemeint war die Zeile, in der gedrückt wurde.
		 *
		 * @param {Event} event click am Tabellenrumpf
		 */
		_onClickZwischenraum: function(event) {
			var ziel = event.target;
			var tr = ziel === this.$fileList[0] ? this._druckZeile
				: (ziel.nodeType === 1 && ziel.matches('tr[data-file]') ? ziel : null);
			if (!tr || !tr.isConnected || event.button !== 0
				|| event.ctrlKey || event.shiftKey || event.altKey || event.metaKey || this._istFolgeklick(event)) {
				return;
			}
			var $tr = $(tr);
			if ($tr.hasClass('dragging') || $tr.data('renaming')) {
				return;
			}
			this._zeileWaehlenPerKlick($tr);
		},

		/**
		 * Mausklick auf eine Zeile ohne Öffnen: Die Leiste zeigt die Datei, der
		 * Fokus bleibt in der Liste, auf dieser Zeile. Von hier geht der
		 * Tabulator zur nächsten. Ohne Fokus „fing“ ihn die Leiste ein
		 * (owncloud-online-screens.js) und legte ihn mit Rahmen auf ihre
		 * Überschrift - nach jedem Mausklick.
		 *
		 * @param {jQuery} $tr Zeile
		 */
		_zeileWaehlenPerKlick: function($tr) {
			if (!this._detailsView || !$tr.attr('data-file')) {
				return;
			}
			this._setCurrentRow($tr);
			this._updateDetailsView($tr.attr('data-file'));
			var name = $tr.find('td.filename>a.name')[0];
			if (name && name.getClientRects().length && !$tr[0].contains(document.activeElement)) {
				// Ohne Tastaturrahmen: Die Zeile ist hervorgehoben. Mit der ersten
				// Taste (oder wenn der Fokus geht) gilt wieder der Rahmen.
				var ohneRahmen = function() {
					name.classList.remove('oco-zeigerfokus');
					name.removeEventListener('keydown', ohneRahmen);
					name.removeEventListener('blur', ohneRahmen);
				};
				name.classList.add('oco-zeigerfokus');
				name.addEventListener('keydown', ohneRahmen);
				name.addEventListener('blur', ohneRahmen);
				name.focus({preventScroll: true});
			}
		},

		/**
		 * Sichtbare Dateizeile neben der gegebenen. Fehlt die nächste, weil die
		 * Liste erst die ersten Seiten gezeichnet hat, wird die nächste Seite
		 * gezeichnet.
		 *
		 * @param {Element} tr Zeile
		 * @param {boolean} zurueck vorige statt nächste
		 * @return {Element|null}
		 */
		_nachbarZeile: function(tr, zurueck) {
			var suche = function() {
				var el = zurueck ? tr.previousElementSibling : tr.nextElementSibling;
				while (el && (!el.hasAttribute('data-file') || el.offsetParent === null)) {
					el = zurueck ? el.previousElementSibling : el.nextElementSibling;
				}
				return el;
			};
			var el = suche();
			if (!el && !zurueck) {
				var neu = this._nextPage(false);
				el = neu && neu.length ? suche() : null;
			}
			return el;
		},

		/**
		 * Fokussierbare Bedienelemente einer Zeile, in Lesereihenfolge.
		 *
		 * @param {Element} tr Zeile
		 * @return {Element[]}
		 */
		_bedienelemente: function(tr) {
			return _.filter(tr.querySelectorAll('a[href], button, input, [tabindex]'), function(el) {
				return el !== tr && el.tabIndex >= 0 && !el.disabled && el.getClientRects().length > 0;
			});
		},

		/**
		 * Fokus auf eine Zeile: auf ihren Namen, sonst auf die Zeile selbst.
		 *
		 * @param {Element} tr Zeile
		 */
		_zeileFokussieren: function(tr) {
			var name = tr.querySelector('td.filename>a.name');
			var ziel = name && name.getClientRects().length ? name : tr;
			if (ziel === tr && !tr.hasAttribute('tabindex')) {
				tr.setAttribute('tabindex', '-1');
			}
			ziel.focus();
		},

		/**
		 * Bekommt ein Name per Tastatur den Fokus, wird seine Zeile die
		 * gewählte: die Markierung sofort, die offene oder angeheftete
		 * Detailleiste zeigt die Datei nach einer kurzen Pause - wer den
		 * Tabulator gedrückt hält, lädt die Leiste nicht für jede überflogene
		 * Zeile. Ein Mausklick fokussiert den Namen ebenfalls, wählt aber über
		 * _onClickFile; :focus-visible trennt die beiden.
		 *
		 * @param {Event} event focusin
		 */
		_onFocusName: function(event) {
			var name = event.currentTarget;
			if (!this._detailsView || !this._perTastatur(name)) {
				return;
			}
			if (this._detailsView.$el.hasClass('disappear') && !this._detailsAngeheftet()) {
				return;
			}
			var $tr = $(name).closest('tr');
			var datei = $tr.attr('data-file');
			this.$fileList.children('.highlighted').not($tr).removeClass('highlighted');
			$tr.addClass('highlighted');
			clearTimeout(this._fokusWahl);
			if (this._currentFileModel && this._currentFileModel.get('name') === datei
				&& !this._detailsView.$el.hasClass('disappear')) {
				return;
			}
			var self = this;
			this._fokusWahl = setTimeout(function() {
				if (document.activeElement === name && $tr[0].isConnected) {
					self._updateDetailsView(datei);
				}
			}, 120);
		},

		/**
		 * @param {Element} el
		 * @return {boolean} true, wenn der Fokus per Tastatur kam
		 */
		_perTastatur: function(el) {
			try {
				return el.matches(':focus-visible');
			} catch (e) {
				// ältere Browser ohne :focus-visible
				return false;
			}
		},

		/**
		 * Angeheftete Detailleiste: Sie bleibt offen - beim Wechsel des
		 * Ordners, nach dem Neuladen, beim nächsten Besuch - und zeigt immer
		 * eine Datei, ohne Auswahl die erste. Gilt je Benutzer
		 * (files/details_pinned) und nur, wo die Leiste eine Spalte neben der
		 * Liste ist (ab 1280 Pixel); darunter läge sie über der Liste.
		 *
		 * @return {boolean}
		 */
		_detailsAngeheftet: function() {
			return !!(this._detailsView && this._filesConfig && this._filesConfig.get('detailspinned'))
				&& !(window.matchMedia && !window.matchMedia('(min-width: 1280px)').matches);
		},

		/**
		 * Heftet die Detailleiste an oder löst sie (Knopf oben links in der
		 * Leiste) und merkt es sich beim Benutzer.
		 *
		 * @param {boolean} anheften
		 */
		setDetailsPinned: function(anheften) {
			anheften = !!anheften;
			if (this._filesConfig) {
				this._filesConfig.set('detailspinned', anheften);
			}
			$.post(OC.generateUrl('/apps/files/api/v1/detailspinned'), {pin: anheften});
			this._angehefteteLeisteFuellen();
		},

		/**
		 * Angeheftet, aber keine Datei in der Leiste: die markierte, sonst die
		 * erste der Liste.
		 */
		_angehefteteLeisteFuellen: function() {
			if (!this._detailsAngeheftet()) {
				return;
			}
			if (this._currentFileModel && !this._detailsView.$el.hasClass('disappear')
				&& this.findFileEl(this._currentFileModel.get('name')).length) {
				return;
			}
			var $tr = this.$fileList.children('tr.highlighted[data-file]').first();
			if (!$tr.length) {
				$tr = this.$fileList.children('tr[data-file]').first();
			}
			if ($tr.length) {
				this._updateDetailsView($tr.attr('data-file'));
			}
		},

		/**
		 * Waehlt alle Zeilen zwischen der zuletzt angeklickten und der
		 * uebergebenen aus - der Bereich beim Umschalt-Klick.
		 *
		 * @param {jQuery} $tr angeklickte Zeile
		 */
		_selectRangeTo: function($tr) {
			var $lastTr = $(this._lastChecked);
			var lastIndex = $lastTr.index();
			var currentIndex = $tr.index();
			var $rows = this.$fileList.children('tr');

			// last clicked checkbox below current one ?
			if (lastIndex > currentIndex) {
				var aux = lastIndex;
				lastIndex = currentIndex;
				currentIndex = aux;
			}

			// auto-select everything in-between
			for (var i = lastIndex + 1; i < currentIndex; i++) {
				this._selectFileEl($rows.eq(i), true);
			}
		},

		/**
		 * Event handler for when clicking on a file's checkbox
		 */
		_onClickFileCheckbox: function(e) {
			var $tr = $(e.target).closest('tr');
			var state = !$tr.hasClass('selected');
			// Umschalt-Klick waehlt den Bereich seit der zuletzt angeklickten
			// Zeile - genau wie der Umschalt-Klick auf die Zeile selbst. Hier
			// fehlte die Auswertung ganz: das Kaestchen ist im neuen Layout aber
			// das naechstliegende Ziel, und ein Bereich liess sich damit nicht
			// mehr waehlen.
			if (this._allowSelection && e.shiftKey) {
				this._selectRangeTo($tr);
				this._selectFileEl($tr, state);
				this.updateSelectionSummary();
				return;
			}
			this._selectFileEl($tr, state);
			this._lastChecked = $tr;
			this.updateSelectionSummary();
			if (this._detailsView && !this._detailsView.$el.hasClass('disappear') && !this._detailsAngeheftet()) {
				// hide sidebar
				this._updateDetailsView(null);
			}
		},

		/**
		 * Event handler for when selecting/deselecting all files
		 * modifiedFiles if not passed then this.files would be used.
		 * modifiedFiles was introduced, so that if we have to alter
		 * any fields of this.files, its better to use modifiedFiles
		 * instead of directly making change in this.files.
		 */
		_onClickSelectAll: function(e, modifiedFiles) {
			var filesViewed = modifiedFiles ? modifiedFiles : this.files;
			var checked = $(e.target).prop('checked');
			this.$fileList.find('td.filename>.selectCheckBox').prop('checked', checked)
				.closest('tr').toggleClass('selected', checked);
			this._selectedFiles = {};
			this._selectionSummary.clear();
			if (checked) {
				for (var i = 0; i < filesViewed.length; i++) {
					var fileData = filesViewed[i];
					this._selectedFiles[fileData.id] = fileData;
					this._selectionSummary.add(fileData);
				}
			}
			this.updateSelectionSummary();
			if (this._detailsView && !this._detailsView.$el.hasClass('disappear') && !this._detailsAngeheftet()) {
				// hide sidebar
				this._updateDetailsView(null);
			}
		},

		/**
		 * Event handler for when clicking on "Download" for the selected files
		 */
		_onClickDownloadSelected: function(event) {
			var files;
			var dir = this.getCurrentDirectory();
			if (this.isAllSelected() && this.getSelectedFiles().length > 1) {
				files = OC.basename(dir);
				dir = OC.dirname(dir) || '/';
			}
			else {
				files = _.pluck(this.getSelectedFiles(), 'name');
			}

			var downloadFileaction = $('#selectedActionsList').find('.download');

			// don't allow a second click on the download action
			if(downloadFileaction.hasClass('disabled')) {
				event.preventDefault();
				return;
			}

			var disableLoadingState = function(){
				OCA.Files.FileActions.updateFileActionSpinner(downloadFileaction, false);
			};

			OCA.Files.FileActions.updateFileActionSpinner(downloadFileaction, true);
			if(this.getSelectedFiles().length > 1) {
				OCA.Files.Files.handleDownload(this.getDownloadUrl(files, dir, true), disableLoadingState);
			}
			else {
				first = this.getSelectedFiles()[0];
				OCA.Files.Files.handleDownload(this.getDownloadUrl(first.name, dir, true), disableLoadingState);
			}
			return false;
		},

		/**
		 * Event handler for when clicking on "Delete" for the selected files
		 */
		_onClickDeleteSelected: function(event) {
			var files = null;
			if (!this.isAllSelected()) {
				files = _.pluck(this.getSelectedFiles(), 'name');
			}
			this.do_delete(files);
			event.preventDefault();
			return false;
		},

		/**
		 * Event handler when clicking on a table header
		 */
		_onClickHeader: function(e) {
			if (this.$table.hasClass('multiselect')) {
				return;
			}
			// Der Spaltentitel ist in apps/files ein <button>, in den uebrigen
			// Listen-Templates noch ein <a>. Der Klick landet in beiden Faellen
			// auf einem inneren <span>; closest('[data-sort]') findet den
			// Titel unabhaengig vom Elementtyp. [OC-WCAG-046/047/048]
			var sort = $(e.target).closest('[data-sort]').attr('data-sort');
			if (sort) {
				if (this._sort === sort) {
					this.setSort(sort, (this._sortDirection === 'desc')?'asc':'desc', true, true);
				}
				else {
					if ( sort === 'name' ) {	//default sorting of name is opposite to size and mtime
						this.setSort(sort, 'asc', true, true);
					}
					else {
						this.setSort(sort, 'desc', true, true);
					}
				}
			}
		},

		/**
		 * Event handler when clicking on a bread crumb
		 */
		_onClickBreadCrumb: function(e) {
			var $el = $(e.target).closest('.crumb'),
				$targetDir = $el.data('dir');

			if ($targetDir !== undefined && e.which === 1) {
				e.preventDefault();
				// Auch hier gilt: die Ablehnung ist bereits gemeldet worden.
				this.changeDirectory($targetDir).catch(function (fehler) {
					console.warn('Verzeichniswechsel fehlgeschlagen', fehler);
				});
				this.updateSearch();
			}
		},

		/**
		 * Event handler for when scrolling the list container.
		 * This appends/renders the next page of entries when reaching the bottom.
		 */
		_onScroll: function(e) {
			var behaelter = this.$container[0];
			// Rollt der Behälter selbst - im Entwurf ist das der Regelfall -,
			// ist SEINE Rollhöhe das Maß. Verglichen wurde früher die Höhe der
			// Liste; seit Behälter und Liste dasselbe Element sind
			// (#app-content-view), lautete die Bedingung sinngemäß
			// "scrollTop > -300" und war damit bei jedem Rollereignis wahr -
			// auch am obersten Rand.
			if (behaelter && behaelter.nodeType === 1) {
				if (behaelter.scrollTop + behaelter.clientHeight > behaelter.scrollHeight - 300) {
					this._nextPage(true);
				}
				return;
			}
			// Rollt statt dessen das Fenster (öffentliche Linkseite), zählt die
			// Höhe der Liste - sie ist dort der wachsende Teil der Seite.
			if (this.$container.scrollTop() + this.$container.height() > this.$el.height() - 300) {
				this._nextPage(true);
			}
		},

		/**
		 * Event handler when dropping on a breadcrumb
		 */
		_onDropOnBreadCrumb: function( event, ui ) {
			var self = this;
			var $target = $(event.target);
			if (!$target.is('.crumb')) {
				$target = $target.closest('.crumb');
			}
			var targetPath = $(event.target).data('dir');
			var dir = this.getCurrentDirectory();
			while (dir.substr(0,1) === '/') {//remove extra leading /'s
				dir = dir.substr(1);
			}
			dir = '/' + dir;
			if (dir.substr(-1,1) !== '/') {
				dir = dir + '/';
			}
			// do nothing if dragged on current dir
			if (targetPath === dir || targetPath + '/' === dir) {
				return;
			}

			var files = this.getSelectedFiles();
			if (files.length === 0) {
				// single one selected without checkbox?
				files = _.map(ui.helper.find('tr'), function(el) {
					return self.elementToFile($(el));
				});
			}

			this.move(_.pluck(files, 'name'), targetPath);

			// re-enable td elements to be droppable
			// sometimes the filename drop handler is still called after re-enable,
			// it seems that waiting for a short time before re-enabling solves the problem
			setTimeout(function() {
				self.$el.find('td.filename.ui-droppable').droppable('enable');
			}, 10);
		},

		/**
		 * Sets a new page title
		 */
		setPageTitle: function(title){
			if (title) {
				title += ' - ';
			} else {
				title = '';
			}
			title += this.appName;
			// Sets the page title with the " - ownCloud" suffix as in templates
			window.document.title = title + ' - ' + oc_defaults.title;

			return true;
		},
		/**
		 * Returns the file info for the given file name from the internal collection.
		 *
		 * @param {string} fileName file name
		 * @return {OCA.Files.FileInfo} file info or null if it was not found
		 *
		 * @since 8.2
		 */
		findFile: function(fileName) {
			return _.find(this.files, function(aFile) {
				return (aFile.name === fileName);
			}) || null;
		},
		/**
		 * Returns the tr element for a given file name, but only if it was already rendered.
		 *
		 * @param {string} fileName file name
		 * @return {Object} jQuery object of the matching row
		 */
		findFileEl: function(fileName){
			// use filterAttr to avoid escaping issues
			var $fileEl = this.$fileList.find('tr').filterAttr('data-file', fileName);

			// take the file id into account if possible because the file name
			// may not be unique which results in multiple elements
			if (this.$currentRow && $fileEl.length > 1) {
				$fileEl = $fileEl.filter('[data-id="' + this.$currentRow.data('id') + '"]');
			}

			return $fileEl;
		},

		/**
		 * Returns the file data from a given file element.
		 * @param $el file tr element
		 * @return file data
		 */
		elementToFile: function($el){
			$el = $($el);
			var data = {
				id: parseInt($el.attr('data-id'), 10),
				name: $el.attr('data-file'),
				mimetype: $el.attr('data-mime'),
				mtime: parseInt($el.attr('data-mtime'), 10),
				type: $el.attr('data-type'),
				etag: $el.attr('data-etag'),
				permissions: parseInt($el.attr('data-permissions'), 10)
			};
			var size = $el.attr('data-size');
			if (size) {
				data.size = parseInt(size, 10);
			}
			var icon = $el.attr('data-icon');
			if (icon) {
				data.icon = icon;
			}
			var mountType = $el.attr('data-mounttype');
			if (mountType) {
				data.mountType = mountType;
			}
			var path = $el.attr('data-path');
			if (path) {
				data.path = path;
			}
			return data;
		},

		/**
		 * Appends the next page of files into the table
		 * @param animate true to animate the new elements
		 * @return array of DOM elements of the newly added files
		 */
		_nextPage: function(animate) {
			var index = this.$fileList.children().length,
				count = this.pageSize(),
				hidden,
				tr,
				fileData,
				newTrs = [],
				isAllSelected = this.isAllSelected(),
				showHidden = this._filesConfig.get('showhidden');

			if (index >= this.files.length) {
				return false;
			}

			// Die geladene Liste gehört zu einem anderen Verzeichnis: der
			// Wechsel ist angestoßen, die neue Liste noch unterwegs. Ein
			// Rollereignis aus dieser Lücke - etwa der nachlaufende Aufruf des
			// gedrosselten _onScroll nach dem Klick auf einen Ordner weit unten -
			// hängte sonst Zeilen des alten Verzeichnisses an, gerendert mit dem
			// Pfad des neuen. Im Papierkorb fehlte ihnen dabei zusätzlich die
			// Endung .d<Zeit>: jede Vorschau zielte auf eine Datei, die es dort
			// nicht gibt (500 und Konsolenfehler).
			if (this._filesDirectory !== this.getCurrentDirectory()) {
				return false;
			}

			while (count > 0 && index < this.files.length) {
				fileData = this.files[index];
				hidden = !this._rowMatches(fileData);
				tr = this._renderRow(fileData, {updateSummary: false, silent: true, hidden: hidden});
				this.$fileList.append(tr);
				if (isAllSelected || this._selectedFiles[fileData.id]) {
					tr.addClass('selected');
					tr.find('.selectCheckBox').prop('checked', true);
				}
				if (animate) {
					tr.addClass('appear transparent');
				}
				newTrs.push(tr);
				index++;
				// only count visible rows
				if (showHidden || !tr.hasClass('hidden-file')) {
					count--;
				}
			}

			// trigger event for newly added rows
			if (newTrs.length > 0) {
				this.$fileList.trigger($.Event('fileActionsReady', {fileList: this, $files: newTrs}));
			}

			if (animate) {
				// defer, for animation
				window.setTimeout(function() {
					for (var i = 0; i < newTrs.length; i++ ) {
						newTrs[i].removeClass('transparent');
					}
				}, 0);
			}

			return newTrs;
		},

		/**
		 * Event handler for when file actions were updated.
		 * This will refresh the file actions on the list.
		 */
		_onFileActionsUpdated: function() {
			var self = this;
			var $files = this.$fileList.find('tr');
			if (!$files.length) {
				return;
			}

			$files.each(function() {
				self.fileActions.display($(this).find('td.filename'), false, self);
			});
			this.$fileList.trigger($.Event('fileActionsReady', {fileList: this, $files: $files}));

		},

		/**
		 * Blättert so lange nach, bis der Rollbehälter überläuft.
		 *
		 * Eine Seite ist so bemessen, dass sie den sichtbaren Bereich füllt
		 * (pageSize = Höhe / 50). Bei Zeilen von 52 px reicht das knapp - und
		 * bei einem Behälter, der beim Aufbau noch keine Höhe hat, gar nicht:
		 * pageSize wäre dann 0 und es entstünde keine einzige Zeile, während
		 * die Leermeldung versteckt bleibt (isEmpty ist false). Es stünde eine
		 * leere Karte ohne Erklärung da.
		 *
		 * Läuft der Behälter nicht über, gibt es auch kein Rollereignis - und
		 * ohne Rollereignis kein Nachladen. Deshalb wird hier von Hand
		 * nachgelegt, bis entweder der Behälter überläuft oder nichts mehr
		 * übrig ist. Die Schranke von 40 Runden ist eine Notbremse gegen einen
		 * Behälter, der nie überläuft (Höhe 0); mehr als 40 Seiten wären auch
		 * kein Nachladen mehr.
		 *
		 * @private
		 */
		_behaelterFuellen: function() {
			var behaelter = this.$container[0];
			if (!behaelter || behaelter.nodeType !== 1) {
				return;
			}
			for (var runde = 0; runde < 40; runde++) {
				if (behaelter.scrollHeight > behaelter.clientHeight + 1) {
					return;
				}
				var neue = this._nextPage(false);
				if (!neue || !neue.length) {
					return;
				}
			}
		},

		/**
		 * Sets the files to be displayed in the list.
		 * This operation will re-render the list and update the summary.
		 * @param filesArray array of file data (map)
		 */
		setFiles: function(filesArray) {
			var self = this;

			this.$table.siblings('.oco-load-failed').remove();

			// detach to make adding multiple rows faster
			this.files = filesArray;
			// Zu welchem Verzeichnis diese Liste gehört - siehe _nextPage.
			this._filesDirectory = this.getCurrentDirectory();

			this.$fileList.empty();

			// clear "Select all" checkbox
			this.$el.find('.select-all').prop('checked', false);

			// Save full files list while rendering

			this.isEmpty = this.files.length === 0;
			this._nextPage();
			this._behaelterFuellen();

			this.updateEmptyContent();

			this.fileSummary.calculate(this.files);

			this._selectedFiles = {};
			this._selectionSummary.clear();
			this.updateSelectionSummary();
			$(window).scrollTop(0);

			this.$fileList.trigger(jQuery.Event('updated'));
			this._angehefteteLeisteFuellen();

			_.defer(function() {
				self.$el.closest('#app-content').trigger(jQuery.Event('apprendered'));
			});
		},

		/**
		 * Returns whether the given file info must be hidden
		 *
		 * @param {OC.Files.FileInfo} fileInfo file info
		 *
		 * @return {boolean} true if the file is a hidden file, false otherwise
		 */
		_isHiddenFile: function(file) {
			return file.name && file.name.charAt(0) === '.';
		},

		/**
		 * Returns the icon URL matching the given file info
		 *
		 * @param {OC.Files.FileInfo} fileInfo file info
		 *
		 * @return {string} icon URL
		 */
		_getIconUrl: function(fileInfo) {
			var mimeType = fileInfo.mimetype || 'application/octet-stream';
			if (mimeType === 'httpd/unix-directory') {
				// use default folder icon
				if (fileInfo.mountType === 'shared' || fileInfo.mountType === 'shared-root') {
					return OC.MimeType.getIconUrl('dir-shared');
				} else if (fileInfo.mountType === 'external-root') {
					return OC.MimeType.getIconUrl('dir-external');
				}
				return OC.MimeType.getIconUrl('dir');
			}
			return OC.MimeType.getIconUrl(mimeType);
		},

		/**
		 * Creates a new table row element using the given file data.
		 * @param {OC.Files.FileInfo} fileData file info attributes
		 * @param options map of attributes
		 * @return new tr element (not appended to the table)
		 */
		_createRow: function(fileData, options) {
			var td, simpleSize, basename, extension,
				icon = fileData.icon || this._getIconUrl(fileData),
				name = fileData.name,
				// TODO: get rid of type, only use mime type
				type = fileData.type || 'file',
				mtime = parseInt(fileData.mtime, 10),
				mime = fileData.mimetype,
				path = fileData.path,
				dataIcon = null,
				linkUrl;
			options = options || {};

			if (isNaN(mtime)) {
				mtime = new Date().getTime();
			}

			if (type === 'dir') {
				mime = mime || 'httpd/unix-directory';

				if (fileData.mountType && fileData.mountType.indexOf('external') === 0) {
					icon = OC.MimeType.getIconUrl('dir-external');
					dataIcon = icon;
				}
			}

			//containing tr
			var tr = $('<tr></tr>').attr({
				"data-id" : fileData.id,
				"data-type": type,
				"data-size": fileData.size,
				"data-file": name,
				"data-mime": mime,
				"data-mtime": mtime,
				"data-etag": fileData.etag,
				"data-permissions": fileData.permissions || this.getDirectoryPermissions()
			});

			if (dataIcon) {
				// icon override
				tr.attr('data-icon', dataIcon);
			}

			if (fileData.mountType) {
				// dirInfo (parent) only exist for the "real" file list
				if (this.dirInfo.id) {
					// FIXME: HACK: detect shared-root
					if (fileData.mountType === 'shared' && this.dirInfo.mountType !== 'shared' && this.dirInfo.mountType !== 'shared-root') {
						// if parent folder isn't share, assume the displayed folder is a share root
						fileData.mountType = 'shared-root';
					} else if (fileData.mountType === 'external' && this.dirInfo.mountType !== 'external' && this.dirInfo.mountType !== 'external-root') {
						// if parent folder isn't external, assume the displayed folder is the external storage root
						fileData.mountType = 'external-root';
					}
				}
				tr.attr('data-mounttype', fileData.mountType);
			}

			if (!_.isUndefined(path)) {
				tr.attr('data-path', path);
			}
			else {
				path = this.getCurrentDirectory();
			}

			// filename td
			td = $('<td class="filename"></td>');


			// linkUrl
			if (mime === 'httpd/unix-directory') {
				linkUrl = this.linkTo(path + '/' + name);
			}
			else {
				linkUrl = this.getDownloadUrl(name, path, type === 'dir');
			}
			if (this._allowSelection) {
				td.append(
					'<input id="select-' + this.id + '-' + fileData.id +
					'" type="checkbox" class="selectCheckBox checkbox"/><label for="select-' + this.id + '-' + fileData.id + '">' +
					'<div class="thumbnail" style="background-image:url(' + icon + ');"></div>' +
					'<span class="hidden-visually">' + t('files', 'Select') + '</span>' +
					'</label>'
				);
			} else {
				// Groesse und Ausschnitt gehoeren ins Blatt (files.css): der
				// Inline-Wert 32px schlug jede Regel und schnitt das 22 px
				// breite Symbol links und rechts ab.
				td.append('<div class="thumbnail" style="background-image:url(' + icon + ');"></div>');
			}
			var linkElem = $('<a></a>').attr({
				"class": "name"
			});

			// Fuehrt der Name nirgends hin, ist er kein Bedienelement.
			//
			// Im Papierkorb liefert getDownloadUrl() '#' - geloeschte Dateien
			// kann man nicht herunterladen (apps/files_trashbin/js/filelist.js).
			// _onClickFile bricht bei diesem Ziel ab und macht nur die Zeile zur
			// laufenden.
			//
			// Der Anker trug hier zuerst gar nichts (Sprachausgabe: "Verweis",
			// der nirgends hinfuehrt), danach role="button". Beides war falsch:
			// die Aktionsanker der Zeile - im Papierkorb "Wiederherstellen" und
			// das Menue - liegen INNERHALB dieses Ankers, und die Kinder eines
			// Knopfes gelten als rein darstellend (ARIA: presentational
			// children). Mit der Rolle verschwanden genau die beiden Aktionen
			// aus dem Baum der Sprachausgabe, die den Papierkorb ausmachen.
			//
			// Ohne href ist das <a> gar kein Bedienelement mehr: kein Tabhalt,
			// keine Ansage als Verweis, keine Verschachtelung - und die
			// Aktionen darin bleiben einzeln erreichbar. Klasse und Klickpfad
			// bleiben unveraendert, Blatt und Fremdcode greifen weiter ueber
			// a.name zu.
			if (linkUrl !== '#') {
				linkElem.attr('href', linkUrl);
			}

			// from here work on the display name
			name = fileData.displayName || name;

			// show hidden files (starting with a dot) completely in gray
			if(name.indexOf('.') === 0) {
				basename = '';
				extension = name;
			// split extension from filename for non dirs
			} else if (mime !== 'httpd/unix-directory' && name.indexOf('.') !== -1) {
				basename = name.substr(0, name.lastIndexOf('.'));
				extension = name.substr(name.lastIndexOf('.'));
			} else {
				basename = name;
				extension = false;
			}
			var nameSpan=$('<span></span>').addClass('nametext');
			var innernameSpan = $('<span></span>').addClass('innernametext');
			nameSpan.append(innernameSpan);
			linkElem.append(nameSpan);
			if (extension) {
				nameSpan.append($('<span></span>').addClass('extension').text(extension));
			}
			setzeNamensspanne(nameSpan, basename, extension);
			if (fileData.extraData) {
				if (fileData.extraData.charAt(0) === '/') {
					fileData.extraData = fileData.extraData.substr(1);
				}
				// Tooltip wird delegiert am $fileList-Container gehandhabt (s. initialize)
				nameSpan.addClass('extra-data').attr('title', fileData.extraData);
			}
			// dirs can show the number of uploaded files
			if (mime === 'httpd/unix-directory') {
				linkElem.append($('<span></span>').attr({
					'class': 'uploadtext',
					'currentUploads': 0
				}));
			}
			td.append(linkElem);
			tr.append(td);

			// size column
			//
			// Keine Einfaerbung nach Dateigroesse mehr. Sie stand als
			// style-Attribut in der Zelle und schlug damit jede Regel des
			// Blattes; gedeckelt war sie auf #757575, was auf Weiss 4,61:1
			// traegt - auf einer markierten Zeile (Mint) aber nur noch 3,99:1
			// und damit unter der Grenze von WCAG 1.4.3. Ausserdem trug allein
			// die Farbe die Aussage "grosse Datei" (1.4.1); die Zahl daneben
			// sagt dasselbe genauer. Die Farbe kommt jetzt aus dem Blatt
			// (--oco-text-secondary, 5,05:1 auf der Mint-Zeile).
			if (typeof(fileData.size) !== 'undefined' && fileData.size >= 0) {
				simpleSize = humanFileSize(parseInt(fileData.size, 10), true);
			} else {
				simpleSize = t('files', 'Pending');
			}

			td = $('<td></td>').attr({ "class": "filesize" }).text(simpleSize);
			tr.append(td);

			// date column
			//
			// Auch hier keine Einfaerbung nach Alter mehr - gleiche Begruendung
			// wie bei der Groesse: sie stand inline, schlug das Blatt und fiel
			// auf getoenten Zeilen unter 4,5:1. Der Text "vor 9 Tagen" sagt das
			// Alter ohnehin.
			var formatted;
			var text;
			if (mtime > 0) {
				formatted = OC.Util.formatDate(mtime);
				text = OC.Util.relativeModifiedDate(mtime);
			} else {
				formatted = t('files', 'Unable to determine date');
				text = '?';
			}
			td = $('<td></td>').attr({ "class": "date" });
			// Tooltip wird delegiert am $fileList-Container gehandhabt (s. initialize)
			td.append($('<span></span>').attr({
				"class": "modified",
				"title": formatted
			}).text(text)
			);
			tr.find('.filesize').text(simpleSize);
			tr.append(td);
			return tr;
		},

		/**
		 * Adds an entry to the files array and also into the DOM
		 * in a sorted manner.
		 *
		 * @param {OC.Files.FileInfo} fileData map of file attributes
		 * @param {Object} [options] map of attributes
		 * @param {boolean} [options.updateSummary] true to update the summary
		 * after adding (default), false otherwise. Defaults to true.
		 * @param {boolean} [options.silent] true to prevent firing events like "fileActionsReady",
		 * defaults to false.
		 * @param {boolean} [options.animate] true to animate the thumbnail image after load
		 * defaults to true.
		 * @return new tr element (not appended to the table)
		 */
		add: function(fileData, options) {
			var index = -1;
			var $tr;
			var $rows;
			var $insertionPoint;
			options = _.extend({animate: true}, options || {});

			// there are three situations to cover:
			// 1) insertion point is visible on the current page
			// 2) insertion point is on a not visible page (visible after scrolling)
			// 3) insertion point is at the end of the list

			$rows = this.$fileList.children();
			index = this._findInsertionIndex(fileData);
			if (index > this.files.length) {
				index = this.files.length;
			}
			else {
				$insertionPoint = $rows.eq(index);
			}

			// is the insertion point visible ?
			if ($insertionPoint.length) {
				// only render if it will really be inserted
				$tr = this._renderRow(fileData, options);
				$insertionPoint.before($tr);
			}
			else {
				// if insertion point is after the last visible
				// entry, append
				if (index === $rows.length) {
					$tr = this._renderRow(fileData, options);
					this.$fileList.append($tr);
				}
			}

			this.isEmpty = false;
			this.files.splice(index, 0, fileData);

			if ($tr && options.animate) {
				$tr.addClass('appear transparent');
				window.setTimeout(function() {
					$tr.removeClass('transparent');
				});
			}

			if (options.scrollTo) {
				this.scrollTo(fileData.name);
			}

			// defaults to true if not defined
			if (typeof(options.updateSummary) === 'undefined' || !!options.updateSummary) {
				this.fileSummary.add(fileData, true);
				this.updateEmptyContent();
			}

			return $tr;
		},

		/**
		 * Creates a new row element based on the given attributes
		 * and returns it.
		 *
		 * @param {OC.Files.FileInfo} fileData map of file attributes
		 * @param {Object} [options] map of attributes
		 * @param {int} [options.index] index at which to insert the element
		 * @param {boolean} [options.updateSummary] true to update the summary
		 * after adding (default), false otherwise. Defaults to true.
		 * @param {boolean} [options.animate] true to animate the thumbnail image after load
		 * defaults to true.
		 * @return new tr element (not appended to the table)
		 */
		_renderRow: function(fileData, options) {
			options = options || {};
			var type = fileData.type || 'file',
				mime = fileData.mimetype,
				path = fileData.path || this.getCurrentDirectory(),
				permissions = parseInt(fileData.permissions, 10) || 0;

			if (fileData.isShareMountPoint) {
				permissions = permissions | OC.PERMISSION_UPDATE;
			}

			if (type === 'dir') {
				mime = mime || 'httpd/unix-directory';
			}
			var tr = this._createRow(
				fileData,
				options
			);
			var filenameTd = tr.find('td.filename');

			// TODO: move dragging to FileActions ?
			// enable drag only for deletable files
			if (this._dragOptions && permissions & OC.PERMISSION_DELETE) {
				filenameTd.draggable(this._dragOptions);
			}
			// allow dropping on folders
			if (this._folderDropOptions && mime === 'httpd/unix-directory') {
				tr.droppable(this._folderDropOptions);
			}

			if (options.hidden) {
				tr.addClass('hidden');
			}

			if (this._isHiddenFile(fileData)) {
				tr.addClass('hidden-file');
			}

			if(_.keys(this._shareTreeCache).length) {
				filenameTd.find('.thumbnail:not(.sharetree-item)').addClass('sharetree-item');
			}

			// display actions
			this.fileActions.display(filenameTd, !options.silent, this);

			if (this._canHavePreview(fileData, mime)) {
				var iconDiv = filenameTd.find('.thumbnail');
				// lazy load / newly inserted td ?
				// the typeof check ensures that the default value of animate is true
				if (options.hidden) {
					// vom Filter versteckte Zeile: Preview-Request aufschieben,
					// bis die Zeile sichtbar wird (siehe setFilter), sonst feuert
					// der Filter-Prerender einen Request pro versteckter Datei
					tr.attr('data-preview-pending', 'true');
				}
				else if (typeof(options.animate) === 'undefined' || !!options.animate) {
					this.lazyLoadPreview({
						path: path + '/' + fileData.name,
						mime: mime,
						etag: fileData.etag,
						// Seitenverhaeltnis wahren: der Mittenausschnitt des
						// Servers schnitt Breitbilder links und rechts ab.
						a: 1,
						callback: function(url) {
							iconDiv.css('background-image', 'url("' + url + '")');
						}
					});
				}
				else {
					// set the preview URL directly
					var urlSpec = {
							file: path + '/' + fileData.name,
							c: fileData.etag
						};
					var previewUrl = this.generatePreviewUrl(urlSpec);
					previewUrl = previewUrl.replace('(', '%28').replace(')', '%29');
					iconDiv.css('background-image', 'url("' + previewUrl + '")');
				}
			}
			return tr;
		},
		/**
		 * Ob es für die Zeile überhaupt eine Vorschau geben kann.
		 *
		 * Eine leere Datei hat bei keinem Vorschaudienst eine Vorschau
		 * (OC\Preview\TXT::isAvailable verlangt Inhalt, ein Bild ohne Bytes
		 * lässt sich nicht lesen). Die Anfrage endete mit 404 und einem
		 * Konsolenfehler; die Zeile behält das Typsymbol aus _createRow.
		 *
		 * @param {OC.Files.FileInfo} fileData
		 * @param {string} mime
		 * @return {boolean}
		 */
		_canHavePreview: function(fileData, mime) {
			return mime !== 'httpd/unix-directory' && parseInt(fileData.size, 10) !== 0;
		},

		/**
		 * Returns the current directory
		 * @method getCurrentDirectory
		 * @return current directory
		 */
		getCurrentDirectory: function(){
			return this._currentDirectory || this.$el.find('#dir').val() || '/';
		},
		/**
		 * Returns the directory permissions
		 * @return permission value as integer
		 */
		getDirectoryPermissions: function() {
			return parseInt(this.$el.find('#permissions').val(), 10);
		},
		/**
		 * Changes the current directory and reload the file list.
		 * @param {string} targetDir target directory (non URL encoded)
		 * @param {boolean} [changeUrl=true] if the URL must not be changed (defaults to true)
		 * @param {boolean} [force=false] set to true to force changing directory
		 * @param {string} [fileId] optional file id, if known, to be appended in the URL
		 * @return {Promise} empty
		 */
		changeDirectory: function(targetDir, changeUrl, force, fileId) {
			var self = this;
			var currentDir = this.getCurrentDirectory();
			targetDir = targetDir || '/';

			return new Promise(function(resolve, reject) {

				if (!force && currentDir === targetDir) {
					resolve();
					return;
				}
				// Wer selbst weiternavigiert, will nicht mehr zurückgebracht
				// werden — der Rückweg gilt nur für die Datei, die er von der
				// Startseite aus geöffnet hat.
				self.rueckwegAbbrechen();
				var herkunft = self._wechselHerkunft();
				self._setCurrentDir(targetDir, changeUrl, fileId);
				// discard finished uploads list, we'll get it through a regular reload
				self._uploads = {};
				self.reload().then(function(success){
					if (!success) {
						// Echter Fehlschlag: zurück ins alte Verzeichnis. Danach
						// ist hier Schluss — ohne das return holte die Liste
						// anschließend noch den Freigabebaum eines Verzeichnisses,
						// das sie gerade wieder verlassen hat.
						self.changeDirectory(currentDir, true);
						reject(new Error('Could not load directory "' + targetDir + '"'));
						return;
					}
					self._fokusNachWechsel(herkunft, currentDir, targetDir);
					self._updateShareTree().then(function() {
						self._setShareTreeIcons();
					}).catch(function(error) {
						// Share-Info-Fehler dürfen die Navigation nicht als
						// unhandled rejection verlassen — Icons bleiben dann weg
						console.error('Could not update share tree', error);
					});
					resolve();
				}, function(grund) {
					// Aufgegeben: die Liste ist abgebaut, oder ein neuerer Abruf hat
					// übernommen. Dann gibt es hier nichts mehr zu tun — und erst
					// recht nichts zurückzunehmen: ins alte Verzeichnis
					// zurückzuspringen käme dem Wechsel in die Quere, der gerade
					// läuft. Eingelöst wird trotzdem, damit kein Versprechen offen
					// hängen bleibt.
					// false ist kein Fehler mehr: reloadCallback hat eine
					// gescheiterte Abfrage (401, 403, 404, 500, 503) schon selbst
					// behandelt - Meldung gezeigt, zur Wurzel gewechselt - und gibt
					// das mit false zurück. jQuery 2 reicht den Rückgabewert eines
					// Fehlerrückrufs in then() als Ablehnung weiter.
					if (grund === false) {
						if (herkunft) {
							self._fokusInLeerzustand();
						}
					} else if (grund !== ABGEBROCHEN) {
						// Kein aufgegebener Abruf, sondern ein Fehler beim
						// Verarbeiten der Antwort. Der darf nicht spurlos in dieser
						// Zusage verschwinden.
						console.error('Could not process directory listing', grund);
					}
					resolve();
				});
			});
		},

		/**
		 * Woher ein Ordnerwechsel kommt: 'liste' (Ordner in der Liste
		 * geöffnet), 'krume' (Brotkrume) oder null - dann bleibt der Fokus, wo
		 * er ist (Seitenleiste, Adresse, Zurück im Browser, Mausklick).
		 *
		 * @return {string|null}
		 */
		_wechselHerkunft: function() {
			var aktiv = document.activeElement;
			if (!aktiv || aktiv === document.body) {
				return null;
			}
			// Nur der Weg mit der Tastatur braucht den Fokus danach in der Liste;
			// nach einem Mausklick stünde sonst ein Fokusring auf dem ersten Eintrag.
			if (!this._fokusSichtbar(aktiv)) {
				return null;
			}
			if (this.$el && $.contains(this.$el.get(0), aktiv)) {
				return 'liste';
			}
			return $(aktiv).closest('#oco-breadcrumb-slot, .breadcrumb').length ? 'krume' : null;
		},

		/**
		 * Zeigt der Browser den Fokus an diesem Element an (Tastatur statt Maus)?
		 *
		 * @param {Element} el fokussiertes Element
		 * @return {boolean}
		 */
		_fokusSichtbar: function(el) {
			try {
				return el.matches(':focus-visible');
			} catch (e) {
				// Browser ohne :focus-visible
				return true;
			}
		},

		/**
		 * Nach einem Wechsel aus der Liste oder der Brotkrume stand der Fokus
		 * auf <body>: die Zeile bzw. Krume, auf der er lag, ist neu gezeichnet.
		 * Eine Sprachausgabe sagte nichts, der nächste Tab begann irgendwo
		 * (WCAG 2.4.3). Er geht in die neue Liste - beim Weg nach oben an den
		 * Ordner, aus dem man kam, sonst an den ersten Eintrag, in einem leeren
		 * Ordner an das Erste, was der Leerzustand anbietet. Aus der Liste nur,
		 * wenn er wirklich verloren ist; die Brotkrume zeichnet die Schale erst
		 * danach neu.
		 *
		 * @param {string|null} herkunft siehe _wechselHerkunft()
		 * @param {string} vonDir bisheriges Verzeichnis
		 * @param {string} nachDir neues Verzeichnis
		 */
		_fokusNachWechsel: function(herkunft, vonDir, nachDir) {
			if (!herkunft) {
				return;
			}
			var aktiv = document.activeElement;
			if (herkunft === 'liste' && aktiv && aktiv !== document.body
				&& $.contains(document.documentElement, aktiv)) {
				return;
			}
			var $ziel = $();
			var basis = nachDir === '/' ? '/' : nachDir + '/';
			if (vonDir.indexOf(basis) === 0 && vonDir.length > basis.length) {
				$ziel = this.findFileEl(vonDir.substr(basis.length).split('/')[0]);
			}
			if (!$ziel.length) {
				$ziel = this.$fileList.find('tr').first();
			}
			$ziel = $ziel.find('td.filename a.name').first();
			if ($ziel.length) {
				$ziel.focus();
				return;
			}
			this._fokusInLeerzustand();
		},

		/**
		 * Setzt einen verlorenen Fokus auf das Erste, was anstelle der Zeilen
		 * steht: im leeren Ordner die Knöpfe, die die Schale gleich danach
		 * einsetzt (owncloud-online-screens.js, emptyState), sonst „Erneut
		 * versuchen“ (_showLoadFailed).
		 */
		_fokusInLeerzustand: function() {
			var self = this;
			window.setTimeout(function() {
				var jetzt = document.activeElement;
				if (jetzt && jetzt !== document.body) {
					return;
				}
				self.$el.find('#emptycontent:not(.hidden), .oco-load-failed').find('a[href], button')
					.filter(':visible').first().focus();
			}, 250);
		},

		linkTo: function(dir) {
			return OC.linkTo('files', 'index.php')+"?dir="+ encodeURIComponent(dir).replace(/%2F/g, '/');
		},

		_isValidPath: function(path) {
			var sections = path.split('/');
			var i;
			for (i = 0; i < sections.length; i++) {
				if (sections[i] === '..') {
					return false;
				}
			}
			var specialChars = [decodeURIComponent('%00'), decodeURIComponent('%0A')];
			for (i = 0; i < specialChars.length; i++) {
				if (path.indexOf(specialChars[i]) !== -1) {
					return false;
				}
			}
			return true;
		},

		/**
		 * Sets the current directory name and updates the breadcrumb.
		 * @param targetDir directory to display
		 * @param changeUrl true to also update the URL, false otherwise (default)
		 * @param {string} [fileId] file id
		 */
		_setCurrentDir: function(targetDir, changeUrl, fileId) {
			targetDir = targetDir.replace(/\\/g, '/');
			if (!this._isValidPath(targetDir)) {
				OC.Notification.show(t('files', 'Invalid path'), {type: 'error'});
				targetDir = '/';
				changeUrl = true;
			}
			var previousDir = this.getCurrentDirectory(),
				baseDir = OC.basename(targetDir);

			if (baseDir !== '') {
				this.setPageTitle(baseDir);
			}
			else {
				this.setPageTitle();
			}

			if (targetDir.length > 0 && targetDir[0] !== '/') {
				targetDir = '/' + targetDir;
			}
			this._currentDirectory = targetDir;

			// legacy stuff
			this.$el.find('#dir').val(targetDir);

			if (changeUrl !== false) {
				var params = {
					dir: targetDir,
					previousDir: previousDir
				};
				if (fileId) {
					params.fileId = fileId;
				}
				this.$el.trigger(jQuery.Event('changeDirectory', params));
			}
			this.breadcrumb.setDirectory(this.getCurrentDirectory());
		},

		/**
		 * Sets the currently clicked row
		 * We use this event to give the findFileEl a unique identifier.
		 */
		_setCurrentRow: function($rowEl) {
			this.$currentRow = $rowEl;
		},

		/**
		 * Sets the current sorting and refreshes the list
		 *
		 * @param sort sort attribute name
		 * @param direction sort direction, one of "asc" or "desc"
		 * @param update true to update the list, false otherwise (default)
		 * @param persist true to save changes in the database (default)
		 */
		setSort: function(sort, direction, update, persist) {
			var comparator = FileList.Comparators[sort] || FileList.Comparators.name;
			this._sort = sort;
			this._sortDirection = (direction === 'desc')?'desc':'asc';
			this._sortComparator = comparator;

			if (direction === 'desc') {
				this._sortComparator = function(fileInfo1, fileInfo2) {
					return -comparator(fileInfo1, fileInfo2);
				};
			}
			this.$el.find('thead th .sort-indicator')
				.removeClass(this.SORT_INDICATOR_ASC_CLASS)
				.removeClass(this.SORT_INDICATOR_DESC_CLASS)
				.toggleClass('hidden', true)
				.addClass(this.SORT_INDICATOR_DESC_CLASS);

			this.$el.find('thead th.column-' + sort + ' .sort-indicator')
				.removeClass(this.SORT_INDICATOR_ASC_CLASS)
				.removeClass(this.SORT_INDICATOR_DESC_CLASS)
				.toggleClass('hidden', false)
				.addClass(direction === 'desc' ? this.SORT_INDICATOR_DESC_CLASS : this.SORT_INDICATOR_ASC_CLASS);
			if (update) {
				if (this._clientSideSort) {
					this.files.sort(this._sortComparator);
					this.setFiles(this.files);
				}
				else {
					this.reload();
				}
			}

			if (persist && OC.getCurrentUser().uid !== null) {
				$.post(OC.generateUrl('/apps/files/api/v1/sorting'), {
					mode: sort,
					direction: direction,
					view: this.id
				});
			}
		},

		/**
		 * Returns list of webdav properties to request
		 */
		_getWebdavProperties: function() {
			return [].concat(this.filesClient.getPropfindProperties());
		},

		/**
		 * Reloads the file list using ajax call
		 *
		 * @return ajax call object
		 */
		reload: function() {
			this._selectedFiles = {};
			this._selectionSummary.clear();
			if (this._currentFileModel) {
				this._currentFileModel.off();
			}
			this._currentFileModel = null;
			this.$el.find('.select-all').prop('checked', false);
			this.showMask();
			// Ein noch laufender Abruf gehört zu einem Verzeichnis, das niemand
			// mehr sehen will. Er wird abgebrochen, damit er die Zeilen dieses
			// Abrufs nicht überschreibt, wenn er später zurückkommt.
			this.abortReload();
			try {
				this._reloadCall = this.filesClient.getFolderContents(
					this.getCurrentDirectory(), {
						includeParent: true,
						properties: this._getWebdavProperties()
					}
				);
			} catch (e) {
				if (e instanceof DOMException) {
					console.error(e);
					this.changeDirectory('/');
					OC.Notification.show(t('files', 'Invalid path'), {timeout: 7, type: 'error'});
					return;
				}
				throw e;
			}
			if (this._detailsView) {
				// close sidebar
				this._updateDetailsView(null);
			}
			var callBack = this._makeReloadCallback();
			return this._reloadCall.then(callBack, callBack);
		},
		reloadCallback: function(status, result) {
			delete this._reloadCall;
			this.hideMask();

			// Die Meldungen nennen den Ordner, der sich nicht laden ließ - vor dem
			// Sprung zur Wurzel gelesen, danach stünde hier immer „/“.
			var dir = this.getCurrentDirectory();

			if (status === 401) {
				return false;
			}

			// Firewall Blocked request?
			if (status === 403 || status === 400) {
				this._goHomeAfterFailure(status);
				OC.Notification.show(t('files', 'This operation is forbidden'), {type: 'error'});
				return false;
			}

			// Did share service die or something else fail?
			if (status === 500) {
				this._goHomeAfterFailure(status);
				OC.Notification.show(
					t('files', 'Directory "{dir}" is unavailable, please contact the administrator', {dir: dir}, undefined, {escape: false}),
					{type: 'error'}
				);
				return false;
			}

			if (status === 503) {
				this._goHomeAfterFailure(status);
				// TODO: read error message from exception
				OC.Notification.show(
					t('files', 'Storage for "{dir}" is temporarily not available', {dir: dir}, undefined, {escape: false}),
					{type: 'error'}
				);
				return false;
			}

			if (status === 404) {
				// check if shared file root
				var currentDir = OC.basename(this.getCurrentDirectory());
				var currentDirInfo = this.findFileEl(currentDir);
				if (currentDirInfo.attr('data-mounttype') == 'shared-root') {
					OC.Notification.show(t('files', 'Shared directory "{dir}" is not available, remove the share or contact it\'s owner to reshare.', {dir: dir}, undefined, {escape: false}),
						{type: 'error'}
					);
				} else {
					OC.Notification.show(
						t('files', 'Directory "{dir}" not found', {dir: dir}, undefined, {escape: false}),
						{type: 'error'}
					);
				}

				this._goHomeAfterFailure(status);
				return false;
			}

			// Keine Verbindung (0), ein Proxy ohne Server dahinter (502, 504) oder
			// ein anderer Fehler: hier bleiben, ein neuer Versuch kann gelingen.
			// Überholte Abrufe kommen nicht hierher (siehe _makeReloadCallback).
			if (!status || status >= 400) {
				this._showLoadFailed(status);
				return false;
			}

			// Einen Ordner, den es nicht gibt, meldet der DAV-Client NICHT als
			// 404: gemessen auf 18130 loest er mit Status 207 und einer LEEREN
			// Liste auf. Keiner der Zweige oben greift dann, result.shift()
			// liefert undefined, und die Abfrage der Rechte warf
			// "Cannot read properties of undefined (reading 'permissions')".
			// Die Folge war doppelt: kein Hinweis an den Nutzer, und der Rest
			// dieser Funktion (setFiles) lief nie - die Liste blieb auf dem
			// Stand des vorigen Ordners stehen.
			//
			// Ein Ordner, der wirklich leer ist, liefert immer mindestens
			// seinen eigenen Knoten; eine Laenge von 0 heisst deshalb
			// eindeutig "nicht da". Behandelt wird das wie der 404 oben.
			if (!result.length) {
				OC.Notification.show(
					t('files', 'Directory "{dir}" not found', {dir: dir}, undefined, {escape: false}),
					{type: 'error'}
				);
				this.changeDirectory('/');
				return false;
			}

			// TODO: parse remaining quota from PROPFIND response
			// kein force: Debounce in files.js respektieren, sonst feuert jeder
			// Ordnerwechsel sofort einen zusätzlichen getstoragestats-Request
			this.updateStorageStatistics();

			// first entry is the root
			this.dirInfo = result.shift();

			if (this.dirInfo.permissions) {
				this.setDirectoryPermissions(this.dirInfo.permissions);
			}

			result.sort(this._sortComparator);
			this.setFiles(result);

			if (this.dirInfo) {
				var newFileId = this.dirInfo.id;
				// update fileid in URL
				var params = {
					dir: this.getCurrentDirectory()
				};
				if (newFileId) {
					params.fileId = newFileId;
				}
				this.$el.trigger(jQuery.Event('afterChangeDirectory', params));
			}
			return true;
		},

		updateStorageStatistics: function(force) {
			OCA.Files.Files.updateStorageStatistics(this.getCurrentDirectory(), force);
		},

		/**
		 * @deprecated do not use nor override
		 */
		getAjaxUrl: function(action, params) {
			return OCA.Files.Files.getAjaxUrl(action, params);
		},

		getDownloadUrl: function(files, dir, isDir) {
			return OCA.Files.Files.getDownloadUrl(files, dir || this.getCurrentDirectory(), isDir);
		},

		getUploadUrl: function(fileName, dir) {
			if (_.isUndefined(dir)) {
				dir = this.getCurrentDirectory();
			}

			var pathSections = dir.split('/');
			if (!_.isUndefined(fileName)) {
				pathSections.push(fileName);
			}
			var encodedPath = '';
			_.each(pathSections, function(section) {
				if (section !== '') {
					encodedPath += '/' + encodeURIComponent(section);
				}
			});
			var uid = encodeURIComponent(OC.getCurrentUser().uid);
			return OC.linkToRemoteBase('dav') + '/files/' + uid + encodedPath;
		},

		/**
		 * Fetch shareTypes of a certain directory
		 * @param {String} dir directory string
		 * @return {Promise} object with name and shareTypes
		 */
		getDirShareInfo: function(dir) {
			// Dir can't be empty
			if (typeof dir !== 'string' || dir.length === 0) {
				return Promise.reject('getDirShareInfo(). param must be typeof string and can not be empty!');
			}

			// trim trailing slashes BEVOR der Cache geprüft wird — gespeichert
			// wird unten unter OC.joinPaths(...) ohne Trailing-Slash, sonst
			// matcht der Lookup-Key nie und der Cache greift nicht
			dir = dir.replace(/\/$/, "");

			// avoiding a unnecessary API calls ('' entspricht dem Root-Verzeichnis)
			if (typeof this._shareTreeCache[dir] !== 'undefined' || dir === '') {
				return Promise.resolve();
			}

			var self       = this;
			var client     = this.filesClient;
			var options    = {
				properties : ['{' + OC.Files.Client.NS_OWNCLOUD + '}share-types']
			};

			return new Promise( function(resolve, reject) {
				client.getFileInfo(dir, options).done(function(s, dirInfo) {

					// Auf der oeffentlichen Linkseite liefert der DAV-Endpunkt
					// keine Datei-Eigenschaften zurueck; core/js/files/client.js
					// loest die Zusage dann mit undefined ein. Der Zugriff auf
					// dirInfo.path warf deshalb bei JEDEM Ordnerwechsel ein
					// "Cannot read properties of undefined (reading 'path')".
					// Ohne Angaben gibt es hier schlicht nichts zwischenzu-
					// speichern - die Zusage wird eingeloest, nicht abgelehnt.
					if (!dirInfo) {
						resolve();
						return;
					}

					var path = OC.joinPaths(dirInfo.path, dirInfo.name);

					if (dirInfo.shareTypes !== undefined) {
						// Fetch all shares for directory in question
						$.get( OC.linkToOCS('apps/files_sharing/api/v1', 2) + 'shares?' + OC.buildQueryString({format: 'json', path: path, reshares : true }), function(e) {
							self._shareTreeCache[path] = {
								name : dirInfo.name,
								shares : e.ocs.data
							};
							resolve();
						}).fail(function(error) {
							// ohne fail-Handler bliebe das Promise ewig pending
							reject(error);
						});
					} else {
						resolve();
					}
				}).fail(function(error) {
					reject(error);
				});
			});
		},

		/**
		 * Fetch shareInfos recursively from current
		 * directory down to root
		 * @param {String} dir directory string
		 * @return {Promise} array of objects with name and shareTypes
		 */
		getPathShareInfo: function(path) {
			if (typeof path !== 'string') {
				console.error('getDirShareInfo(). param must be typeof string!');
				return Promise.reject();
			}

			var crumbs     = [];
			var pathToHere = '';
			var parts      = (path === '/' || path.length === 0) ? ['/'] : path.split('/');

			for (var i = 0; i < parts.length; i++) {
				var part = parts[i];
				pathToHere += part + '/';

				crumbs.push(this.getDirShareInfo(pathToHere));
			}

			return Promise.all(crumbs);
		},

		_updateShareTree: function() {
			var self = this;
			var dir  = this.getCurrentDirectory();

			// Purge shareTreeCache in root dir
			if (dir === '/') {
				this._purgeShareTreeCache();
				return Promise.resolve();
			}

			return this.getPathShareInfo(dir).then(function () {
				var breadcrumbs = dir.split('/');

				// Diff keys in shareTreeCache against the current dir
				// removing deeper nested shares
				var cache = _.omit(self._shareTreeCache, function(value, key) {
					var diffs = _.difference(key.split('/'), breadcrumbs);
					return diffs.length > 0;
				});

				self._setShareTreeCache(cache);
			});
		},

		_setShareTreeCache: function(data) {
			this._shareTreeCache = data;
		},

		_purgeShareTreeCache: function() {
			this._setShareTreeCache({});
		},

		_setShareTreeIcons: function() {
			// Add share-tree icon to files and folders
			// each per <tr> in the table

			if (_.keys(this._shareTreeCache).length > 0) {
				this.$fileList.find('tr td.filename .thumbnail:not(.sharetree-item)').addClass('sharetree-item');
			} else {
				this.$fileList.find('tr td.filename .thumbnail.sharetree-item').removeClass('sharetree-item');
			}
		},

		_setShareTreeUserGroupView: function() {
			var self  = this;
			var $list = $('<ul>', { id : 'shareTreeUserGroupList' });

			if (! _.keys(self._shareTreeCache).length > 0) {
				return;
			}

			$('.shareeTreeUserGroupListView').html($list);

			// Shared folders
			_.each(self._shareTreeCache, function(folder) {

				var shares = _.filter(folder.shares, function(share) {
					return (
						share.share_type === OC.Share.SHARE_TYPE_USER ||
						share.share_type === OC.Share.SHARE_TYPE_GROUP ||
						share.share_type === OC.Share.SHARE_TYPE_GUEST ||
						share.share_type === OC.Share.SHARE_TYPE_REMOTE );
				});

				_.each(shares, function(share) {

					var shareWith = share.share_with_displayname;

					if (share.share_type === OC.Share.SHARE_TYPE_GROUP) {
						shareWith += ' (' + t('files', 'group') + ')';
					} else if (share.share_type === OC.Share.SHARE_TYPE_REMOTE) {
						shareWith += ' (' + t('files_sharing', 'Federated share') + ')';
					}

					var $path = $('<span>',   { class : 'shareTree-item-path', text : t('files', 'via') + " " + folder.name });
					var $name = $('<strong>', { class : 'shareTree-item-name', text : shareWith, title: shareWith });
					var $icon = $('<div>',    { class : 'shareTree-item-avatar' });

					if (oc_config.enable_avatars) {
					       $icon.avatar(share.share_with, 32);
					}

					$('<li class="shareTree-item">').append( $icon, $name, $path).appendTo($list).click(function() {
						self.changeDirectory(share.path.replace(folder.name, ''), true).then(function() {
							self._updateDetailsView(folder.name, true);
						}).catch(function(e) {
							console.error(e);
						});
					});

					$name.tooltip({placement: 'bottom'});
				});
			});
		},

		_setShareTreeLinkView: function() {
			var self  = this;
			var $list = $('<ul>', { id : 'shareTreeLinkList' });

			if (! _.keys(self._shareTreeCache).length > 0) {
				return;
			}

			$('.shareeTreeLinkListView').html($list);

			// Shared folders
			_.each(self._shareTreeCache, function(folder) {

				var shares = _.filter(folder.shares, function(share) {
					return share.share_type === OC.Share.SHARE_TYPE_LINK;
				});

				_.each(shares, function(share) {

					var shareName = (!_.isEmpty(share.name)) ? share.name : share.token;

					var $path = $('<span>',   { class : 'shareTree-item-path', text : t('files', 'via') + " " + folder.name });
					var $name = $('<strong>', { class : 'shareTree-item-name', text : shareName });
					var $icon = $('<span>',   { class : 'shareTree-item-icon link-entry--icon icon-public-white' });

					$('<li class="shareTree-item">').append( $icon, $name, $path).appendTo($list).click(function() {
						self.changeDirectory(share.path.replace(folder.name, ''), true).then(function() {
							self._updateDetailsView(folder.name, true);
						}).catch(function(e) {
							console.error(e);
						});
					});
				});
			});
		},

		/**
		 * Generates a preview URL based on the URL space.
		 * @param urlSpec attributes for the URL
		 * @param {int} urlSpec.x width
		 * @param {int} urlSpec.y height
		 * @param {String} urlSpec.file path to the file
		 * @return {String} preview URL
		 */
		generatePreviewUrl: function(urlSpec) {
			urlSpec = urlSpec || {};
			if (!urlSpec.x) {
				urlSpec.x = this.$table.data('preview-x') || 32;
			}
			if (!urlSpec.y) {
				urlSpec.y = this.$table.data('preview-y') || 32;
			}
			urlSpec.x *= window.devicePixelRatio;
			urlSpec.y *= window.devicePixelRatio;
			urlSpec.x = Math.ceil(urlSpec.x);
			urlSpec.y = Math.ceil(urlSpec.y);
			urlSpec.forceIcon = 0;
			var parts = urlSpec.file.split('/');
			var encoded = [];
			for (var i = 0; i < parts.length; i++) {
				encoded.push(encodeURIComponent(parts[i]));
			}
			var file = encoded.join('/');
			delete urlSpec.file;
			urlSpec.preview = 1;

			return OC.linkToRemoteBase('dav') + '/files/' + OC.getCurrentUser().uid + file + '?' + $.param(urlSpec);
		},

		/**
		 * Lazy load a file's preview.
		 *
		 * @param path path of the file
		 * @param mime mime type
		 * @param callback callback function to call when the image was loaded
		 * @param etag file etag (for caching)
		 */
		lazyLoadPreview : function(options) {
			var self = this;
			var path = options.path;
			var mime = options.mime;
			var ready = options.callback;
			var etag = options.etag;
			// Provider-Regex einmalig bauen und cachen — die Liste ändert sich
			// zur Laufzeit nicht, und dies läuft pro gerenderter Zeile
			if (_.isUndefined(this._allMimesPattern)) {
				var enabledPreviewProviders = oc_appconfig.core.enabledPreviewProviders || [];
				// We join all supported mimes into a single regex
				// leere Liste ergäbe das Pattern '' (matcht alles) → dann keine Previews
				this._allMimesPattern = enabledPreviewProviders.length ?
					new RegExp(enabledPreviewProviders.join('|')) : null;
			}
			var allMimesPattern = this._allMimesPattern;

			// get mime icon url
			var iconURL = OC.MimeType.getIconUrl(mime);
			var previewURL,
				urlSpec = {};
			ready(iconURL); // set mimeicon URL

			var img = new Image();

			if (oc_appconfig.core.previewsEnabled && allMimesPattern && allMimesPattern.test(mime)) {
				urlSpec.file = OCA.Files.Files.fixPath(path);
				if (options.x) {
					urlSpec.x = options.x;
				}
				if (options.y) {
					urlSpec.y = options.y;
				}
				if (options.a) {
					urlSpec.a = options.a;
				}
				if (options.mode) {
					urlSpec.mode = options.mode;
				}

				if (etag) {
					// use etag as cache buster
					urlSpec.c = etag;
				}

				previewURL = self.generatePreviewUrl(urlSpec);
				previewURL = previewURL.replace('(', '%28');
				previewURL = previewURL.replace(')', '%29');

				// preload image to prevent delay
				// this will make the browser cache the image
				img.onload = function () {
					// if loading the preview image failed (no preview for the mimetype) then img.width will < 5
					if (img.width > 5) {
						ready(previewURL, img);
					} else if (options.error) {
						options.error();
					}
				};
				if (options.error) {
					img.onerror = options.error;
				}
				img.src = previewURL;
			} else {
				ready(iconURL, img);
			}
		},

		/**
		 * Lädt das beim versteckten Rendern übersprungene Preview nach,
		 * sobald die Zeile sichtbar wird (siehe _renderRow / setFilter).
		 *
		 * @param {jQuery} $tr row element
		 */
		_loadPendingPreview: function($tr) {
			if ($tr.attr('data-preview-pending') !== 'true') {
				return;
			}
			$tr.removeAttr('data-preview-pending');
			var iconDiv = $tr.find('td.filename .thumbnail');
			this.lazyLoadPreview({
				path: ($tr.attr('data-path') || this.getCurrentDirectory()) + '/' + $tr.attr('data-file'),
				mime: $tr.attr('data-mime'),
				etag: $tr.attr('data-etag'),
				// Wie beim ersten Aufbau: Seitenverhaeltnis wahren.
				a: 1,
				callback: function(url) {
					iconDiv.css('background-image', 'url("' + url + '")');
				}
			});
		},

		/**
		 * @deprecated
		 */
		setDirectoryPermissions: function(permissions) {
			var isCreatable = (permissions & OC.PERMISSION_CREATE) !== 0;
			this.$el.find('#permissions').val(permissions);
			this.$el.find('.creatable').toggleClass('hidden', !isCreatable);
			this.$el.find('.notCreatable').toggleClass('hidden', isCreatable);
		},
		/**
		 * Shows/hides action buttons
		 *
		 * @param show true for enabling, false for disabling
		 */
		showActions: function(show){
			this.$el.find('.actions,#file_action_panel').toggleClass('hidden', !show);
			if (show){
				// make sure to display according to permissions
				var permissions = this.getDirectoryPermissions();
				var isCreatable = (permissions & OC.PERMISSION_CREATE) !== 0;
				this.$el.find('.creatable').toggleClass('hidden', !isCreatable);
				this.$el.find('.notCreatable').toggleClass('hidden', isCreatable);
				// remove old style breadcrumbs (some apps might create them)
				this.$el.find('#controls .crumb').remove();
				// refresh breadcrumbs in case it was replaced by an app
				this.breadcrumb.render();
			}
			else{
				this.$el.find('.creatable, .notCreatable').addClass('hidden');
			}
		},
		/**
		 * Enables/disables viewer mode.
		 * In viewer mode, apps can embed themselves under the controls bar.
		 * In viewer mode, the actions of the file list will be hidden.
		 * @param show true for enabling, false for disabling
		 */
		setViewerMode: function(show){
			this.showActions(!show);
			this.$el.find('#filestable').toggleClass('hidden', show);
			this.$el.trigger(new $.Event('changeViewerMode', {viewerModeEnabled: show}));
		},
		/**
		 * Removes a file entry from the list
		 * @param name name of the file to remove
		 * @param {Object} [options] map of attributes
		 * @param {boolean} [options.updateSummary] true to update the summary
		 * after removing, false otherwise. Defaults to true.
		 * @return deleted element
		 */
		remove: function(name, options){
			options = options || {};
			var fileEl = this.findFileEl(name);
			var fileId = fileEl.data('id');
			var index = fileEl.index();
			if (!fileEl.length) {
				return null;
			}
			if (this._selectedFiles[fileId]) {
				// remove from selection first
				this._selectFileEl(fileEl, false);
				this.updateSelectionSummary();
			}
			if (this._dragOptions && (fileEl.data('permissions') & OC.PERMISSION_DELETE)) {
				// file is only draggable when delete permissions are set
				fileEl.find('td.filename').draggable('destroy');
			}
			this.files.splice(index, 1);
			if (this._currentFileModel && this._currentFileModel.get('id') === fileId) {
				// Note: in the future we should call destroy() directly on the model
				// and the model will take care of the deletion.
				// Here we only trigger the event to notify listeners that
				// the file was removed.
				this._currentFileModel.trigger('destroy');
				this._updateDetailsView(null);
			}
			fileEl.remove();
			// TODO: improve performance on batch update
			this.isEmpty = !this.files.length;
			if (typeof(options.updateSummary) === 'undefined' || !!options.updateSummary) {
				this.updateEmptyContent();
				this.fileSummary.remove({type: fileEl.attr('data-type'), size: fileEl.attr('data-size')}, true);
			}

			var lastIndex = this.$fileList.children().length;
			// if there are less elements visible than one page
			// but there are still pending elements in the array,
			// then directly append the next page
			if (lastIndex < this.files.length && lastIndex < this.pageSize()) {
				this._nextPage(true);
			}

			return fileEl;
		},
		/**
		 * Finds the index of the row before which the given
		 * fileData should be inserted, considering the current
		 * sorting
		 *
		 * @param {OC.Files.FileInfo} fileData file info
		 */
		_findInsertionIndex: function(fileData) {
			// binäre Suche (lower bound): this.files ist stets nach
			// _sortComparator sortiert; liefert denselben Index wie der
			// frühere lineare Scan, aber in O(log n) statt O(n) Vergleichen
			var low = 0;
			var high = this.files.length;
			while (low < high) {
				var mid = (low + high) >>> 1;
				if (this._sortComparator(fileData, this.files[mid]) > 0) {
					low = mid + 1;
				} else {
					high = mid;
				}
			}
			return low;
		},
		/**
		 * Normalisiert einen Ordnerpfad auf die Form '/a/b/' (Wurzel: '/').
		 *
		 * @param {String} path Pfad
		 * @return {String} Pfad mit führendem und schließendem Schrägstrich
		 */
		_normalizeDirPath: function(path) {
			path = String(path || '/');
			if (path.charAt(0) !== '/') {
				path = '/' + path;
			}
			return path.replace(/\/+$/, '') + '/';
		},

		/**
		 * Moves or copies files to a given target folder.
		 *
		 * Die Quelle ist options.dir, nicht mehr nur der aktuelle Ordner: in
		 * Favoriten und "Mit dir geteilt" liegen die Zeilen einer Liste in
		 * verschiedenen Ordnern (data-path), dort wäre getCurrentDirectory()
		 * der falsche Ausgangspunkt.
		 *
		 * @param {String} operation 'move' oder 'copy'
		 * @param {Array} fileNames Dateinamen im Quellordner
		 * @param {String} targetPath absoluter Zielordner
		 * @param {Object} [options]
		 * @param {String} [options.dir] Quellordner, Vorgabe: aktueller Ordner
		 */
		_moveOrCopy: function(operation, fileNames, targetPath, options) {
			var self = this;
			options = options || {};
			var istKopie = (operation === 'copy');
			var dir = this._normalizeDirPath(options.dir || this.getCurrentDirectory());
			var ziel = this._normalizeDirPath(targetPath);
			var zielName = OC.basename(ziel.replace(/\/$/, '')) || t('files', 'All files');
			if (!_.isArray(fileNames)) {
				fileNames = [fileNames];
			}

			var erfolge = 0;
			var anfragen = [];
			var zielInDieserListe = false;

			var fehler = function(fileName, status, result) {
				var message = (result && typeof result.message !== 'undefined') ? result.message : undefined;
				// bekannte englische DAV-Meldungen übersetzt (sonst „konnte
				// nicht verschoben werden: Rename operation failed“)
				if (typeof message !== 'undefined' && OCA.Files.Files) {
					message = OCA.Files.Files.translateServerMessage(message);
				}
				var text;
				if (status === 412) {
					// TODO: some day here we should invoke the conflict dialog
					text = istKopie
						? t('files', 'Could not copy "{file}", target exists', {file: fileName})
						: t('files', 'Could not move "{file}", target exists', {file: fileName});
				} else if (status === 423 && !istKopie) {
					text = t('files', 'Could not move "{file}" because either the file or the target are locked.',
						{file: fileName, message: message});
				} else if (status === 507) {
					text = t('files', 'Not enough free space', {file: fileName, message: message});
				} else if (!istKopie && typeof message !== 'undefined') {
					text = t('files', 'Could not move "{file}": {message}', {file: fileName, message: message});
				} else {
					text = istKopie
						? t('files', 'Could not copy "{file}"', {file: fileName})
						: t('files', 'Could not move "{file}"', {file: fileName});
				}
				OC.Notification.show(text, {type: 'error'});
			};

			_.each(fileNames, function(fileName) {
				var $tr = self.findFileEl(fileName);
				var quelle = dir + fileName;

				// Ein Ordner darf nicht in sich selbst oder in einen seiner
				// Unterordner wandern - der Server lehnt das ab (403), die
				// Meldung hier ist verständlicher und spart die Anfrage.
				if ($tr.attr('data-type') === 'dir' && ziel.indexOf(quelle + '/') === 0) {
					OC.Notification.showTemporary(t('files', 'Cannot move a folder into itself'));
					return;
				}
				// Gleicher Ordner: dort liegt die Datei schon. Der Server
				// antwortete darauf mit 412, und die Meldung dazu ("Ziel
				// existiert") klang nach einem Fehler - dabei hat der Nutzer
				// nur den Ordner nicht gewechselt.
				if (ziel === dir) {
					OC.Notification.showTemporary(t('files', '"{file}" is already in this folder', {file: fileName}));
					return;
				}

				self.showFileBusyState($tr, true);
				var anfrage = self.filesClient[istKopie ? 'copy' : 'move'](quelle, ziel + fileName)
					.done(function() {
						erfolge++;
						// if still viewing the same directory
						if (OC.joinPaths(self.getCurrentDirectory(), '/') === dir) {
							// Ordnergröße nur nachrechnen, wenn der Zielordner in
							// dieser Liste steht - sonst ist oldFile leer.
							var oldFile = self.findFileEl(zielName);
							if (ziel === dir + zielName + '/' && oldFile.length) {
								zielInDieserListe = true;
								var oldSize = oldFile.data('size') || 0;
								var newSize = oldSize + ($tr.data('size') || 0);
								oldFile.data('size', newSize);
								oldFile.find('td.filesize').text(OC.Util.humanFileSize(newSize));
							}
							if (!istKopie) {
								// TODO: also update entry in FileList.files
								self.remove(fileName);
							}
						}
					})
					.fail(function(status, result) {
						fehler(fileName, status, result);
					})
					.always(function() {
						self.showFileBusyState($tr, false);
					});
				anfragen.push(anfrage);
			});

			if (!anfragen.length) {
				return;
			}

			// Eine Sammelmeldung nach der letzten Antwort - nicht eine je Datei.
			$.when.apply($, anfragen).always(function() {
				if (erfolge > 0) {
					OC.Notification.showTemporary(istKopie
						? n('files', 'Copied %n item to {target}', 'Copied %n items to {target}', erfolge, {target: zielName})
						: n('files', 'Moved %n item to {target}', 'Moved %n items to {target}', erfolge, {target: zielName})
					);
				}
				// Neu laden, wenn die Liste den neuen Stand nicht selbst kennt:
				// Kopien in den gerade angezeigten Ordner, und Verschiebungen
				// aus einem anderen Ordner als dem angezeigten (Favoriten,
				// Geteilt: die Zeile bleibt, ihr data-path wäre veraltet).
				var zielIstAktuell = (OC.joinPaths(self.getCurrentDirectory(), '/') === ziel);
				var quelleIstAktuell = (OC.joinPaths(self.getCurrentDirectory(), '/') === dir);
				if (erfolge > 0 && ((istKopie && zielIstAktuell) || (!istKopie && !quelleIstAktuell))) {
					self.reload();
				}
			});
		},

		/**
		 * Moves a file to a given target folder.
		 *
		 * @param fileNames array of file names to move
		 * @param targetPath absolute target path
		 * @param {Object} [options] siehe _moveOrCopy (options.dir = Quellordner)
		 */
		move: function(fileNames, targetPath, options) {
			this._moveOrCopy('move', fileNames, targetPath, options);
		},

		/**
		 * Copies a file to a given target folder.
		 *
		 * @param fileNames array of file names to copy
		 * @param targetPath absolute target path
		 * @param {Object} [options] siehe _moveOrCopy (options.dir = Quellordner)
		 */
		copy: function(fileNames, targetPath, options) {
			this._moveOrCopy('copy', fileNames, targetPath, options);
		},

		/**
		 * Öffnet die Ordnerwahl zum Verschieben oder Kopieren.
		 *
		 * @param {Array} files Dateinamen (Strings, im aktuellen Ordner) oder
		 * Objekte {name, path?, permissions?} - path ist der Quellordner
		 * (Vorgabe: aktueller Ordner), etwa aus data-path der Zeile in
		 * Favoriten/Geteilt; getSelectedFiles() liefert genau diese Form.
		 */
		openMoveCopyDialog: function(files) {
			var self = this;
			if (!_.isArray(files)) {
				files = [files];
			}
			var aktuell = this.getCurrentDirectory();
			// Nach Quellordner gruppiert: je Gruppe ein move/copy-Aufruf.
			var gruppen = {};
			var verschiebbar = true;
			_.each(files, function(datei) {
				if (_.isString(datei)) {
					datei = {name: datei};
				}
				if (!datei || !datei.name) {
					return;
				}
				var quelle = self._normalizeDirPath(datei.path || aktuell);
				if (!gruppen[quelle]) {
					gruppen[quelle] = [];
				}
				gruppen[quelle].push(datei.name);
				// Verschieben nur, wenn jede Datei gelöscht werden darf -
				// dieselbe Regel wie beim Ziehen (_createRow); Kopieren geht
				// mit Leserecht.
				var rechte = datei.permissions;
				if (_.isUndefined(rechte)) {
					var $tr = self.findFileEl(datei.name);
					rechte = $tr.length ? parseInt($tr.data('permissions'), 10) : 0;
				}
				if (!(rechte & OC.PERMISSION_DELETE)) {
					verschiebbar = false;
				}
			});
			if (_.isEmpty(gruppen)) {
				return;
			}

			var knoepfe = [{text: t('files', 'Copy'), value: 'copy', defaultButton: !verschiebbar}];
			if (verschiebbar) {
				knoepfe.push({text: t('files', 'Move'), value: 'move', defaultButton: true});
			}

			OC.dialogs.filepicker(
				t('files', 'Move or copy'),
				function(ziel, aktion) {
					var operation = (aktion === 'copy') ? 'copy' : 'move';
					_.each(gruppen, function(namen, quelle) {
						self[operation](namen, ziel, {dir: quelle});
					});
				},
				false,
				'httpd/unix-directory',
				true,
				{
					startDir: (aktuell === '/') ? '' : aktuell,
					buttons: knoepfe
				}
			);
		},

		/**
		 * Updates the given row with the given file info
		 *
		 * @param {Object} $tr row element
		 * @param {OCA.Files.FileInfo} fileInfo file info
		 * @param {Object} options options
		 *
		 * @return {Object} new row element
		 */
		updateRow: function($tr, fileInfo, options) {
			var index = $tr.index();
			var bisher = this.files[index];
			options = _.extend({silent: true}, options, {updateSummary: false});
			// Bleibt der Sortierwert gleich, bleibt die Zeile, wo sie ist. Vorher
			// wurde sie entfernt und neu einsortiert: bei gleichem Wert (Dateien
			// derselben Minute) landete sie vor allen gleichen und sprang nach
			// oben - gemessen am 04.12.2026 nach dem Klick auf eine Zeile, weil das
			// Laden der Detailleiste sie neu zeichnet. Wer gleich die nächste
			// anklickte, traf eine andere Datei oder die gerade verschwundene.
			if (bisher && this._sortComparator(bisher, fileInfo) === 0) {
				var fokus = this._fokusInZeile($tr);
				var $neu = this._renderRow(fileInfo, options);
				// Gleicher Stand der Datei: Die Vorschau bleibt stehen, bis die neue
				// geladen ist, statt kurz dem Typsymbol zu weichen.
				if (bisher.etag && bisher.etag === fileInfo.etag && $tr.attr('data-file') === fileInfo.name) {
					$neu.find('.thumbnail').css('background-image', $tr.find('.thumbnail').css('background-image'));
				}
				$tr.replaceWith($neu);
				this.files[index] = fileInfo;
				this.$fileList.trigger($.Event('fileActionsReady', {fileList: this, $files: $neu}));
				this._fokusZurueck($neu, fokus);
				return $neu;
			}
			this.files.splice(index, 1);
			$tr.remove();
			$tr = this.add(fileInfo, options);
			// Kein Einblenden: Die Zeile war schon da, sie steht nur woanders.
			$tr.removeClass('appear transparent');
			this.$fileList.trigger($.Event('fileActionsReady', {fileList: this, $files: $tr}));
			return $tr;
		},

		/**
		 * Welches Element einer Zeile den Fokus hat, als Selektor - die Zeile
		 * wird ersetzt, der Fokus soll bleiben, wo er war.
		 *
		 * @param {jQuery} $tr Zeile
		 * @return {string|null}
		 */
		_fokusInZeile: function($tr) {
			var aktiv = document.activeElement;
			if (!aktiv || !$tr[0].contains(aktiv)) {
				return null;
			}
			if (aktiv === $tr[0]) {
				return 'tr';
			}
			var arten = ['td.filename>a.name', '.selectCheckBox', '.action-favorite', '.action-share', '.action-menu'];
			for (var i = 0; i < arten.length; i++) {
				if ($(aktiv).is(arten[i])) {
					return arten[i];
				}
			}
			return 'td.filename>a.name';
		},

		/**
		 * @param {jQuery} $tr neue Zeile
		 * @param {string|null} art Ergebnis von _fokusInZeile
		 */
		_fokusZurueck: function($tr, art) {
			if (!art) {
				return;
			}
			var ziel = art === 'tr' ? $tr[0] : ($tr.find(art)[0] || $tr.find('td.filename>a.name')[0]);
			if (ziel) {
				ziel.focus({preventScroll: true});
			}
		},

		/**
		 * Triggers file rename input field for the given file name.
		 * If the user enters a new name, the file will be renamed.
		 *
		 * @param oldName file name of the file to rename
		 */
		rename: function(oldName) {
			var self = this;
			var tr, td, input, form;
			tr = this.findFileEl(oldName);
			var oldFileInfo = this.files[tr.index()];
			tr.data('renaming',true);
			td = tr.children('td.filename');
			// Das Feld ersetzt den Dateinamen und hat keine eigene
			// Beschriftung; zu sehen ist nur der Spaltenkopf „Name“. Der
			// Name des Feldes enthält ihn (WCAG 2.5.3) - „Umbenennen“ stand
			// nirgends.
			input = $('<input type="text" class="filename"/>')
				.attr('aria-label', t('files', 'Name'))
				.val(oldName);
			form = $('<form></form>');
			form.append(input);
			td.children('a.name').hide();
			td.append(form);
			input.focus();
			//preselect input
			var len = input.val().lastIndexOf('.');
			if ( len === -1 ||
				tr.data('type') === 'dir' ) {
				len = input.val().length;
			}
			input.selectRange(0, len);
			var checkInput = function () {
				var filename = input.val().trim();
				if (filename !== oldName) {
					// Files.isFileNameValid(filename) throws an exception itself
					OCA.Files.Files.isFileNameValid(filename);
					if (self.inList(filename, oldFileInfo.path)) {
						throw t('files', '{newName} already exists', {newName: filename});
					}
				}
				return true;
			};

			// Meldung am Eingabefeld zeigen bzw. wieder abraeumen.
			//
			// container: 'body' - sonst haengt der Kasten in der Tabellenzelle
			// und wird vom waagerechten Ueberlauf der Liste abgeschnitten.
			var zeigeFehler = function (meldung) {
				input.attr('title', meldung);
				input.tooltip({placement: 'bottom', container: 'body', trigger: 'manual'});
				input.tooltip('fixTitle');
				input.tooltip('show');
				input.addClass('error');
			};

			// Prueft den eingegebenen Namen und meldet ihn in einem Schritt.
			// Rueckgabe: true, wenn der Name genommen werden kann.
			var pruefeUndMelde = function () {
				try {
					checkInput();
					input.tooltip('hide');
					input.removeClass('error');
					return true;
				} catch (error) {
					zeigeFehler(error);
					return false;
				}
			};

			function restore() {
				// destroy statt hide: mit container 'body' steht der Kasten
				// nicht mehr im Feld, sondern im Dokumentrumpf - hide allein
				// liesse ihn nach dem Entfernen des Feldes als Leiche stehen.
				input.tooltip('destroy');
				tr.data('renaming',false);
				form.remove();
				td.children('a.name').show();
			}

			// Nach Abbrechen oder Speichern verschwindet das Feld; ohne Ziel
			// stand der Fokus auf dem Dokument und der naechste Tab begann oben
			// auf der Seite (WCAG 2.4.3). Er geht an den Namen der Zeile - nicht,
			// wenn der Nutzer ihn selbst weitergegeben hat (Tab, Klick: das Feld
			// speichert dann beim Verlassen).
			var perBlur = false;
			function fokusZurueck() {
				var aktiv = document.activeElement;
				if (perBlur || (aktiv && aktiv !== document.body && $.contains(document.documentElement, aktiv))) {
					return;
				}
				tr.find('td.filename a.name').first().focus();
			}

			function updateInList(newFileInfo, oldFileInfo) {
				// updateRow ersetzt die Zeile; der Fokus gehoert an die neue
				tr = self.updateRow(tr, newFileInfo);
				self.fileSummary.updateHidden(newFileInfo, oldFileInfo);
				self._updateDetailsView(newFileInfo.name, false);
				fokusZurueck();
			}

			// TODO: too many nested blocks, move parts into functions
			form.submit(function(event) {
				event.stopPropagation();
				event.preventDefault();

				var newName = input.val().trim();

				// Die Namenspruefung muss VOR dem Entfernen des Formulars laufen.
				// Vorher stand form.remove() davor: warf checkInput (Name bereits
				// vergeben, ungueltiges Zeichen), hing die Fehlermeldung an einem
				// Feld, das gar nicht mehr im Dokument stand, und das oben mit
				// td.children('a.name').hide() versteckte Namensfeld kam nie
				// wieder zum Vorschein - die Zeile blieb ohne Namen und ohne
				// Aktionsmenue haengen, nur ein Neuladen half. Jetzt bleibt das
				// Feld mit sichtbarer Meldung stehen und ist weiter bedienbar.
				//
				// Auch die alte Vorabpruefung auf die Klasse 'error' faellt weg:
				// sie stammte aus dem keyup-Zweig und liess Enter nach einem
				// eingefuegten (statt getippten) Namen wirkungslos verpuffen.
				if (!pruefeUndMelde()) {
					input.focus();
					return false;
				}

				try {
					input.tooltip('destroy');
					form.remove();

					if (newName !== oldName) {
						// mark as loading (temp element)
						self.showFileBusyState(tr, true);
						tr.attr('data-file', newName);
						var basename = newName;
						if (tr.data('type') !== 'dir') {
							var extension = '';
							if (newName.indexOf('.') > 0) {
								var lastDotIndex = newName.lastIndexOf('.');
								basename = newName.substr(0, lastDotIndex);
								extension = newName.substr(lastDotIndex);
							}
							td.find('a.name span.nametext span.extension').text(extension);
						}
						setzeNamensspanne(td.find('a.name span.nametext'), basename, extension || false);
						td.children('a.name').show();
						fokusZurueck();

						var path = tr.attr('data-path') || self.getCurrentDirectory();
						self.filesClient.move(OC.joinPaths(path, oldName), OC.joinPaths(path, newName))
							.done(function() {
								newFileInfo = Object.create(oldFileInfo);
								newFileInfo.name = newName;

								/**
								 * Indicate that extraData has a path
								 * so we adjust it with the new file name
								 */
								if (newFileInfo.extraData &&
									newFileInfo.extraData.indexOf('/') !== -1
								) {
									newFileInfo.extraData = oldFileInfo.path + '/' + newName;
								}


								updateInList(newFileInfo, oldFileInfo);
							})
							.fail(function(status) {
								// TODO: 409 means current folder does not exist, redirect ?
								if (status === 404) {
									// source not found, so remove it from the list
									OC.Notification.show(t('files', 'Could not rename "{fileName}", it does not exist any more',
										{fileName: oldName}), {timeout: 7, type: 'error'}
									);

									self.remove(newName, {updateSummary: true});
									return;
								} else if (status === 412) {
									// target exists
									OC.Notification.show(
										t('files', 'The name "{targetName}" is already used in the folder "{dir}". Please choose a different name.',
										{
											targetName: newName,
											dir: path,
										}),
										{
											type: 'error'
										}
									);
								} else if (status === 401) {
									// Gleiche Lage wie beim Anlegen: 401 heisst
									// abgelaufene Sitzung, nicht "Name geht nicht".
									OC.Notification.show(
										t('files', 'Your session has expired. Please log in again.'),
										{type: 'error'}
									);
								} else if (status === 423) {
									// restore the item to its previous state
									OC.Notification.show(t('files', 'The file "{fileName}" is locked and can not be renamed.',
										{fileName: oldName}), {type: 'error'}
									);
								} else {
									// restore the item to its previous state
									OC.Notification.show(t('files', 'Could not rename "{fileName}"',
										{fileName: oldName}), {type: 'error'}
									);
								}
								updateInList(oldFileInfo, oldFileInfo);
							});
					} else {
						// add back the old file info when cancelled
						self.files.splice(tr.index(), 1);
						tr.remove();
						tr = self.add(oldFileInfo, {updateSummary: false, silent: true});
						self.$fileList.trigger($.Event('fileActionsReady', {fileList: self, $files: $(tr)}));
						fokusZurueck();
					}
				} catch (error) {
					// Der Name ist oben schon geprueft - hier kann nur noch
					// Unerwartetes landen. Damit die Zeile dann nicht namenlos
					// und ohne Aktionsmenue zurueckbleibt, wird der Name wieder
					// eingeblendet und der Grund genannt.
					tr.data('renaming', false);
					td.children('a.name').show();
					fokusZurueck();
					OC.Notification.show(String(error), {type: 'error'});
				}
				return false;
			});
			// 'input' zusaetzlich zu 'keyup': beim Einfuegen ueber das
			// Kontextmenue oder per Drag&Drop feuert kein keyup, der eingefuegte
			// Name wurde deshalb nie geprueft und Enter loeschte kommentarlos
			// Name und Aktionsmenue der Zeile.
			input.on('keyup input', function(event) {
				if (event.type === 'keyup' && event.keyCode === 27) {
					restore();
					fokusZurueck();
					return;
				}
				// verify filename on typing
				pruefeUndMelde();
			});
			input.click(function(event) {
				event.stopPropagation();
				event.preventDefault();
			});
			input.blur(function() {
				// Mit dem Fokus verschwindet die Fehlermeldung, und Escape
				// greift nicht mehr (der Ausstieg haengt an keyup IM Feld). Ein
				// fehlerhafter Name darf hier deshalb nicht einfach stehen
				// bleiben: das Umbenennen wird abgebrochen, die Zeile mit Namen
				// und Aktionsmenue wiederhergestellt und der Grund als Meldung
				// genannt.
				var fehler = null;
				try {
					checkInput();
				} catch (error) {
					fehler = error;
				}
				if (fehler !== null) {
					restore();
					OC.Notification.show(String(fehler), {type: 'error', timeout: 7});
					return;
				}
				perBlur = true;
				form.trigger('submit');
				perBlur = false;
			});
		},

		/**
		 * Create an empty file inside the current directory.
		 *
		 * @param {string} name name of the file
		 *
		 * @return {Promise} promise that will be resolved after the
		 * file was created
		 *
		 * @since 8.2
		 */
		createFile: function(name) {
			var self = this;
			var deferred = $.Deferred();
			var promise = deferred.promise();

			OCA.Files.Files.isFileNameValid(name);

			if (this.lastAction) {
				this.lastAction();
			}

			name = this.getUniqueName(name);
			var targetPath = this.getCurrentDirectory() + '/' + name;

			self.filesClient.putFileContents(
					targetPath,
					'',
					{
						contentType: 'text/plain',
						overwrite: true
					}
				)
				.done(function() {
					// TODO: error handling / conflicts
					self.addAndFetchFileInfo(targetPath, '', {scrollTo: true}).then(function(status, data) {
						deferred.resolve(status, data);
					}, function() {
						OC.Notification.show(t('files', 'Could not create file "{file}"',
							{file: name}), {type: 'error'}
						);
					});
				})
				.fail(function(status) {
					if (status === 412) {
						OC.Notification.show(t('files', 'Could not create file "{file}" because it already exists',
							{file: name}), {type: 'error'}
						);
					} else {
						OC.Notification.show(t('files', 'Could not create file "{file}"',
							{file: name}), {type: 'error'}
						);
					}
					deferred.reject(status);
				});

			return promise;
		},

		/**
		 * Create a directory inside the current directory.
		 *
		 * @param {string} name name of the directory
		 *
		 * @return {Promise} promise that will be resolved after the
		 * directory was created
		 *
		 * @since 8.2
		 */
		createDirectory: function(name) {
			var self = this;
			var deferred = $.Deferred();
			var promise = deferred.promise();

			OCA.Files.Files.isFileNameValid(name);

			if (this.lastAction) {
				this.lastAction();
			}

			name = this.getUniqueName(name);
			var targetPath = this.getCurrentDirectory() + '/' + name;

			this.filesClient.createDirectory(targetPath)
				.done(function() {
					self.addAndFetchFileInfo(targetPath, '', {scrollTo:true}).then(function(status, data) {
						deferred.resolve(status, data);
					}, function() {
						OC.Notification.show(t('files', 'Could not create folder "{dir}"',
							{dir: name}), {type: 'error'}
						);
					});
				})
				.fail(function(createStatus) {
					// Nach einer abgelaufenen Sitzung antwortet der Server mit 401.
					// Der Zweig unten machte daraus "Der Ordner konnte nicht
					// erstellt werden" - eine Auskunft, die zum Nachsehen am Namen
					// verleitet, waehrend in Wahrheit die Anmeldung weg ist. Der
					// wahre Grund wird jetzt genannt, die irrefuehrende Meldung
					// unterbleibt.
					if (createStatus === 401) {
						OC.Notification.show(
							t('files', 'Your session has expired. Please log in again.'),
							{type: 'error'}
						);
						deferred.reject(createStatus);
						return;
					}
					// method not allowed, folder might exist already
					if (createStatus === 405) {
						// add it to the list, for completeness
						self.addAndFetchFileInfo(targetPath, '', {scrollTo:true})
							.done(function(status, data) {
								OC.Notification.show(t('files', 'Could not create folder "{dir}" because it already exists',
									{dir: name}), {type: 'error'}
								);
								// still consider a failure
								deferred.reject(createStatus, data);
							})
							.fail(function() {
								OC.Notification.show(t('files', 'Could not create folder "{dir}"',
									{dir: name}), {type: 'error'}
								);
								deferred.reject(status);
							});
					} else {
						OC.Notification.show(t('files', 'Could not create folder "{dir}"',
							{dir: name}), {type: 'error'}
						);
						deferred.reject(createStatus);
					}
				});

			return promise;
		},

		/**
		 * Add file into the list by fetching its information from the server first.
		 *
		 * If the given directory does not match the current directory, nothing will
		 * be fetched.
		 *
		 * @param {String} fileName file name
		 * @param {String} [dir] optional directory, defaults to the current one
		 * @param {Object} options same options as #add
		 * @return {Promise} promise that resolves with the file info, or an
		 * already resolved Promise if no info was fetched. The promise rejects
		 * if the file was not found or an error occurred.
		 *
		 * @since 9.0
		 */
		addAndFetchFileInfo: function(fileName, dir, options) {
			var self = this;
			var deferred = $.Deferred();
			if (_.isUndefined(dir)) {
				dir = this.getCurrentDirectory();
			} else {
				dir = dir || '/';
			}

			var targetPath = OC.joinPaths(dir, fileName);

			if ((OC.dirname(targetPath) || '/') !== this.getCurrentDirectory()) {
				// no need to fetch information
				deferred.resolve();
				return deferred.promise();
			}

			var addOptions = _.extend({
				animate: true,
				scrollTo: false
			}, options || {});

			this.filesClient.getFileInfo(targetPath, {
					properties: this._getWebdavProperties()
				})
				.then(function(status, data) {
					// remove first to avoid duplicates
					self.remove(data.name);
					self.add(data, addOptions);
					deferred.resolve(status, data);
				})
				.fail(function(status) {
					OC.Notification.show(t('files', 'Could not create file "{file}"',
						{file: fileName}), {type: 'error'}
					);
					deferred.reject(status);
				});

			return deferred.promise();
		},

		/**
		 * Returns whether the given file name exists in the list
		 *
		 * @param {string} file file name
		 * @param {string} pathToSearch only look in certain path
		 *
		 * @return {boolean} true if the file exists in the list, false otherwise
		 */
		inList:function(file, pathToSearch) {
			if(pathToSearch === undefined){
				return this.findFile(file);
			}

			return _.find(this.files, function(aFile) {
				return (aFile.name === file && aFile.path === pathToSearch);
			});
		},

		/**
		 * Shows busy state on a given file row or multiple
		 *
		 * @param {string|Array.<string>} files file name or array of file names
		 * @param {bool} [busy=true] busy state, true for busy, false to remove busy state
		 *
		 * @since 8.2
		 */
		showFileBusyState: function(files, state) {
			var self = this;
			if (!_.isArray(files) && !files.is) {
				files = [files];
			}

			if (_.isUndefined(state)) {
				state = true;
			}

			_.each(files, function(fileName) {
				// jquery element already ?
				var $tr;
				if (_.isString(fileName)) {
					$tr = self.findFileEl(fileName);
				} else {
					$tr = $(fileName);
				}

				var $thumbEl = $tr.find('.thumbnail');
				$tr.toggleClass('busy', state);

				if (state) {
					$thumbEl.attr('data-oldimage', $thumbEl.css('background-image'));
					$thumbEl.css('background-image', 'url('+ OC.imagePath('core', 'loading.gif') + ')');
				} else {
					$thumbEl.css('background-image', $thumbEl.attr('data-oldimage'));
					$thumbEl.removeAttr('data-oldimage');
				}
			});
		},

		/**
		 * Delete the given files from the given dir
		 * @param files file names list (without path)
		 * @param dir directory in which to delete the files, defaults to the current
		 * directory
		 */
		do_delete:function(files, dir) {
			var self = this;
			if (files && files.substr) {
				files=[files];
			}
			if (!files) {
				// delete all files in directory
				files = _.pluck(this.files, 'name');
			}
			if (files) {
				this.showFileBusyState(files, true);
			}
			// Finish any existing actions
			if (this.lastAction) {
				this.lastAction();
			}

			dir = dir || this.getCurrentDirectory();

			function removeFromList(file) {
				var fileEl = self.remove(file, {updateSummary: false});
				// FIXME: not sure why we need this after the
				// element isn't even in the DOM any more
				fileEl.find('.selectCheckBox').prop('checked', false);
				fileEl.removeClass('selected');
				self.fileSummary.remove({type: fileEl.attr('data-type'), size: fileEl.attr('data-size')});
				// TODO: this info should be returned by the ajax call!
				self.updateEmptyContent();
				self.fileSummary.update();
				self.updateSelectionSummary();
				// FIXME: don't repeat this, do it once all files are done
				self.updateStorageStatistics();
			}

			_.each(files, function(file) {
				self.filesClient.remove(dir + '/' + file)
					.done(function() {
						removeFromList(file);
					})
					.fail(function(status) {
						if (status === 404) {
							// the file already did not exist, remove it from the list
							removeFromList(file);
						} else {
							// only reset the spinner for that one file
							if (status === 423) {
								OC.Notification.show(t('files', 'The file "{fileName}" is locked and cannot be deleted.',
									{fileName: file}), {type: 'error'}
								);
							} else {
								OC.Notification.show(t('files', 'Error deleting file "{fileName}".',
									{fileName: file}), {type: 'error'}
								);
							}
							var deleteAction = self.findFileEl(file).find('.action.delete');
							deleteAction.removeClass('icon-loading-small').addClass('icon-delete');
							self.showFileBusyState(files, false);
						}
					});
			});
		},
		/**
		 * Creates the file summary section
		 */
		_createSummary: function() {
			var $tr = $('<tr class="summary"></tr>');
			this.$el.find('tfoot').append($tr);

			return new OCA.Files.FileSummary($tr, {config: this._filesConfig});
		},
		updateEmptyContent: function() {
			var permissions = this.getDirectoryPermissions();
			var isCreatable = (permissions & OC.PERMISSION_CREATE) !== 0;
			this.$el.find('#emptycontent').toggleClass('hidden', !this.isEmpty);
			this.$el.find('#emptycontent .uploadmessage').toggleClass('hidden', !isCreatable || !this.isEmpty);
			this.$el.find('#emptycontent .nouploadmessage').toggleClass('hidden', isCreatable || !this.isEmpty);
			this.$el.find('#filestable thead th').toggleClass('hidden', this.isEmpty);
		},
		/**
		 * Shows the loading mask.
		 *
		 * @see OCA.Files.FileList#hideMask
		 */
		showMask: function() {
			// Hier beginnt ein neuer Abruf, der Fehler des vorigen zählt nicht mehr
			window.clearTimeout(this._loadFailedTimer);

			// in case one was shown before
			var $mask = this.$el.find('.mask');
			if ($mask.exists()) {
				return;
			}

			this.$table.addClass('hidden');
			this.$el.find('#emptycontent').addClass('hidden');
			this.$table.siblings('.oco-load-failed').addClass('hidden');

			$mask = $('<div class="mask transparent"></div>');

			$mask.css('background-image', 'url('+ OC.imagePath('core', 'loading.gif') + ')');
			$mask.css('background-repeat', 'no-repeat');
			this.$el.append($mask);

			$mask.removeClass('transparent');

			// Schonfrist: Die meisten Abrufe sind in einem Augenblick da
			// (gemessen am 02.12.2026: 110 bis 290 ms bei 120 ms Laufzeit je
			// Anfrage). Die Platzhalterzeilen sofort zu zeigen, hieß bei
			// jedem Ordnerwechsel: Liste weg, graue Balken, neue Liste - ein
			// Aufblitzen, unruhiger als das kurze Warten selbst. Die bisherige
			// Liste bleibt deshalb 250 ms stehen (owncloud-online-screens.css,
			// .oco-liste-frist) und ist so lange gesperrt (inert): ihre
			// Zeilen gehören zum alten Verzeichnis, eine Aktion darauf träfe
			// den falschen Pfad. Erst danach kommen die Platzhalter.
			// Maske und hidden-Klasse sitzen wie bisher sofort - wer danach
			// fragt (Leerzustand, Filter), bekommt dieselbe Antwort wie vorher.
			var self = this;
			window.clearTimeout(this._maskFrist);
			this.$el.addClass('oco-liste-frist');
			this.$table.attr('inert', '');
			this._maskFrist = window.setTimeout(function() {
				self.$el.removeClass('oco-liste-frist');
			}, 250);
		},
		/**
		 * Hide the loading mask.
		 * @see OCA.Files.FileList#showMask
		 */
		hideMask: function() {
			window.clearTimeout(this._maskFrist);
			this.$el.removeClass('oco-liste-frist');
			this.$table.removeAttr('inert');
			this.$fileList.children('.oco-oeffnet').removeClass('oco-oeffnet');
			this.$el.find('.mask').remove();
			this.$table.removeClass('hidden');
		},
		/**
		 * Fuehrt die Standardaktion einer Datei aus, als haette der Nutzer sie
		 * angeklickt. Gibt es keine (unbekannter Typ, fehlende Rechte), bleibt
		 * es beim Sprung - die Zeile ist dann markiert, mehr passiert nicht.
		 *
		 * @param {String} name Dateiname in der aktuellen Ansicht
		 * @returns {String|null} Name der ausgefuehrten Aktion, sonst null
		 */
		openFileByName: function(name) {
			var modell = this.getModelForFile(name);
			if (!modell) {
				return null;
			}
			var aktion = this.fileActions.getDefaultFileAction(
				modell.get('mimetype'),
				modell.isDirectory() ? 'dir' : 'file',
				modell.get('permissions')
			);
			if (!aktion) {
				return null;
			}
			this.fileActions.triggerAction(aktion.name, modell, this);
			return aktion.name;
		},

		/**
		 * Fehlt die Datei, die scrollto/openfile meinen, in diesem Ordner,
		 * geht es über ihre Kennung (fid) an ihren heutigen Ort - ohne neuen
		 * Verlaufseintrag. Die Zieladresse trägt kein fid mehr, ein zweites
		 * Mal sucht also niemand.
		 *
		 * @param {Object} options Optionen der Liste (scrollTo, openFile, zurueck, fileRef)
		 * @returns {boolean} true, wenn die Seite zur Suche weitergeleitet wird
		 */
		_sucheUeberKennung: function(options) {
			var gesucht = options.openFile || options.scrollTo;
			// findFile fragt die geladenen Daten, nicht die Zeilen: große Ordner
			// zeichnen ihre Zeilen erst beim Rollen.
			if (!gesucht || !/^[1-9]\d*$/.test(String(options.fileRef || '')) || this.findFile(gesucht)) {
				return false;
			}
			var ziel = OC.generateUrl('/apps/files/') + '?fileid=' + options.fileRef;
			if (options.openFile) {
				ziel += '&openfile=' + encodeURIComponent(options.openFile);
				if (options.zurueck === 'dashboard') {
					ziel += '&back=dashboard';
				}
			}
			this._ersetzeAdresse(ziel);
			return true;
		},

		/**
		 * Eigene Methode, damit die Tests die Weiterleitung abfangen können.
		 *
		 * @param {String} ziel
		 */
		_ersetzeAdresse: function(ziel) {
			window.location.replace(ziel);
		},

		/**
		 * Bricht einen laufenden Rückweg-Beobachter ab.
		 *
		 * Muss überall greifen, wo die Liste den Boden unter den Füßen verliert
		 * oder der Nutzer selbst weiternavigiert — sonst tickt der Takt weiter
		 * und leitet später in eine Arbeit hinein um, die längst eine andere ist.
		 */
		rueckwegAbbrechen: function() {
			if (this._rueckwegTakt) {
				window.clearInterval(this._rueckwegTakt);
				this._rueckwegTakt = null;
			}
		},

		/**
		 * Bringt den Nutzer nach dem Schließen dorthin zurück, wo er die
		 * Datei geöffnet hat.
		 *
		 * Wer auf der Startseite eine Datei anklickt, will nach dem Schließen
		 * wieder auf der Startseite sein — nicht in „Alle Dateien" stehen, wo
		 * er nie hinwollte. Die Adresse trägt dafür back=dashboard.
		 *
		 * Warum ein Beobachter und kein Ereignis: die Betrachter sind fremde
		 * Apps (Medienbetrachter, Galerie, Texteditor) und melden ihr Schließen
		 * nicht einheitlich. Beobachtet wird deshalb, ob eine ihrer Flächen im
		 * Dokument liegt.
		 *
		 * Kein Zeitlimit: eine Rückkehr, die nach Ablauf einer Frist von selbst
		 * feuert, reißt den Nutzer aus dem Lesen (WCAG 2.2.1/2.2.4, Stufe A) —
		 * am 09.09.2026 gegen 18130 mit 5577 ms nachgemessen. Umgeleitet wird
		 * ausschließlich auf ein Ereignis hin:
		 *   - Betrachter war offen und ist wieder zu, oder
		 *   - der Download hat nachweislich begonnen (Keks ocDownloadStarted,
		 *     den Files.handleDownload selbst setzt).
		 * Passiert keines von beidem, bleibt die Seite einfach stehen.
		 *
		 * @param {String} ziel Name des Rückwegs, derzeit nur 'dashboard'
		 * @param {String|null} aktion Name der ausgeführten Standardaktion
		 */
		beobachteRueckweg: function(ziel, aktion) {
			if (ziel !== 'dashboard' || !aktion) {
				return;
			}
			// Steht die Seite schon dort, wäre die Weiterleitung ein Wettlauf
			// mit der laufenden Navigation — im Abnahmelauf einmal als
			// „Avoided redundant navigation" aufgetaucht.
			if (window.location.pathname.indexOf('/apps/dashboard') !== -1) {
				return;
			}
			var self = this;
			// Kein .oc-dialog: das ist die Klasse *jedes* Kerndialogs
			// (Konflikt, Löschen, Umbenennen). Nur echte Betrachterflächen.
			var WAEHLER = '#files_mediaviewer .wrapper, #slideshow, #editor, #editor_container, #pdframe';
			var offen = function() {
				var treffer = document.querySelectorAll(WAEHLER);
				for (var i = 0; i < treffer.length; i++) {
					var el = treffer[i];
					// Abgelegte, aber ausgeblendete Flächen zählen nicht.
					// Geprüft wird der berechnete Stil, nicht offsetParent:
					// die Betrachter liegen position:fixed über der Seite, und
					// dort ist offsetParent immer null - die Prüfung hätte jede
					// Fläche für geschlossen gehalten.
					if (el.hidden || el.classList.contains('hidden')) {
						continue;
					}
					var stil = window.getComputedStyle(el);
					if (stil.display === 'none' || stil.visibility === 'hidden') {
						continue;
					}
					var r = el.getBoundingClientRect();
					if (r.width > 100 && r.height > 100) {
						return true;
					}
				}
				return false;
			};
			// Zurück nach Start ohne neuen Verlaufseintrag. Vorher legte
			// OC.redirect einen an: das erste Zurück von Start führte in den
			// Ordner der Datei, das zweite öffnete den Betrachter wieder. Kam
			// der Aufruf aus Start in diesem Reiter (Merker aus dashboard.js),
			// geht es im Verlauf Schritt für Schritt zurück, bis Start lädt -
			// so zählt nicht, wie viele Einträge ein Betrachter angelegt oder
			// beim Schließen schon selbst zurückgenommen hat. Sonst ersetzt
			// Start die laufende Seite.
			var vonStart = false;
			try {
				vonStart = window.sessionStorage.getItem('oco.vonStart') === '1';
				window.sessionStorage.removeItem('oco.vonStart');
			} catch (e) {
				vonStart = false;
			}
			var startErsetzt = function() {
				window.location.replace(OC.generateUrl('/apps/dashboard/'));
			};
			var zurueck = function() {
				self.rueckwegAbbrechen();
				if (!vonStart || VERLAUF_BEIM_LADEN < 2) {
					startErsetzt();
					return;
				}
				// Jeder Schritt innerhalb dieser Seite meldet popstate; der
				// Schritt auf Start verlässt sie. Mehr Schritte, als die Seite
				// Einträge angelegt hat, gibt es nicht.
				var rest = window.history.length - VERLAUF_BEIM_LADEN + 1;
				var ende = function() {
					window.removeEventListener('popstate', schritt);
					window.removeEventListener('pagehide', ende);
				};
				var schritt = function() {
					if (rest-- <= 0) {
						ende();
						startErsetzt();
						return;
					}
					window.history.back();
				};
				window.addEventListener('popstate', schritt);
				// Kommt die Seite später aus dem Zwischenspeicher zurück
				// (Vorwärts), darf sie nicht weiter zurückschreiten.
				window.addEventListener('pagehide', ende);
				schritt();
			};

			this.rueckwegAbbrechen();

			if (aktion === 'Download') {
				// Der Download läuft über OC.redirect auf die DAV-Adresse; erst
				// wenn der Server den Keks gesetzt hat, ist er angestoßen und
				// eine eigene Navigation bricht ihn nicht mehr ab.
				var vorher = document.cookie;
				var wartenAufDownload = 0;
				this._rueckwegTakt = window.setInterval(function() {
					if (document.cookie !== vorher && /(^|;\s*)ocDownloadStarted=/.test(document.cookie)) {
						zurueck();
						return;
					}
					// Kommt das Startsignal nicht, wird nur der Takt beendet.
					// Der Nutzer bleibt stehen, wo er ist — kein Zeitlimit.
					wartenAufDownload += 200;
					if (wartenAufDownload >= 60000) {
						self.rueckwegAbbrechen();
					}
				}, 200);
				return;
			}

			var wargeoeffnet = false;
			var wartenAufOeffnen = 0;
			this._rueckwegTakt = window.setInterval(function() {
				if (offen()) {
					wargeoeffnet = true;
					wartenAufOeffnen = 0;
					return;
				}
				if (wargeoeffnet) {
					zurueck();
					return;
				}
				// Macht binnen zwei Minuten nichts auf, gibt der Takt auf —
				// wieder ohne Weiterleitung, damit kein Zeitlimit entsteht.
				wartenAufOeffnen += 400;
				if (wartenAufOeffnen >= 120000) {
					self.rueckwegAbbrechen();
				}
			}, 400);
		},

		scrollTo:function(file, detailTabId) {
			if (!_.isArray(file)) {
				file = [file];
			}
			if (!_.isUndefined(detailTabId)) {
				var filename = file[file.length - 1];
				//Double check if the area that you are scrolling is beyond the page limit?
				var pageSize = this.pageSize();
				var index = _.findIndex(this.files, function (obj) {
					return obj.name === filename;
				});
				if (index >= pageSize) {
					var numberOfMorePagesToScroll = Math.floor(index / pageSize);
					while (numberOfMorePagesToScroll > 0) {
						this._nextPage();
						numberOfMorePagesToScroll--;
					}
				}
				this.showDetailsView(filename, detailTabId);
			}
			// Die Markierung bleibt, bis der Nutzer selbst weitermacht: den
			// Zeiger von der Zeile nimmt oder irgendwo klickt. Vorher hing sie
			// an $tr.one('hover') (jquery-migrate bildet es auf mouseenter ab):
			// der erste Zeigerkontakt nahm sie weg - auch wenn der Zeiger nach
			// dem Sprung von der Startseite bloß zufällig über der Zeile stand.
			// Tasten heben sie NICHT auf: wer per Tastatur kommt, muss erst mit
			// Tab zur Zeile, der erste Tastendruck darf sie nicht löschen. Die
			// Zeile bekommt den Fokus (tabindex -1), damit die Tabfolge dort
			// weitergeht und Vorlesesoftware sie nennt.
			this.highlightFiles(file, function($tr) {
				$tr.addClass('searchresult');
				var aufheben = function() {
					$tr.removeClass('searchresult');
					$tr.off('mouseleave', aufheben);
					$(document).off('mousedown', aufheben);
				};
				$tr.on('mouseleave', aufheben);
				$(document).on('mousedown', aufheben);
				if (!$tr.attr('tabindex')) {
					$tr.attr('tabindex', '-1');
				}
				$tr[0].focus({ preventScroll: true });
			});
		},
		/**
		 * @deprecated use setFilter(filter)
		 */
		filter:function(query) {
			this.setFilter('');
		},
		/**
		 * @deprecated use setFilter('')
		 */
		unfilter:function() {
			this.setFilter('');
		},
		/**
		 * hide files matching the given filter
		 * @param filter Namensfilter (Teilzeichenkette, ohne Gross/Klein)
		 * @param criteria optional die Kriterien der Suchchips:
		 *   {kind: ''|'folder'|'document'|'image'|'media'|'other',
		 *    days: 0|Zahl, sharedOnly: bool}. null oder leer heisst "keine".
		 *   "person" bleibt dem Server ueberlassen - die Zeilen tragen keinen
		 *   Eigentuemer.
		 */
		setFilter:function(filter, criteria) {
			var self = this;
			var total = 0;
			criteria = this._normalizeFilterCriteria(criteria);
			if (this._filter === filter
				&& JSON.stringify(this._filterCriteria) === JSON.stringify(criteria)) {
				return;
			}
			this._filter = filter;
			this._filterCriteria = criteria;
			// Die Zusammenfassung kennt nur den Namensfilter (filesummary.js).
			// Sie bekommt deshalb nur die Dateien, die die Chips durchlassen -
			// so stimmen Fusszeile und Kartenkopf (data-gesamt) ohne
			// Aenderung dort.
			this.fileSummary.setFilter(filter, criteria
				? _.filter(this.files, _.bind(this._matchesFilterCriteria, this))
				: this.files);
			total = this.fileSummary.getTotal();
			if (!this.$el.find('.mask').exists()) {
				this.hideIrrelevantUIWhenNoFilesMatch();
			}

			var visibleCount = 0;

			function filterRows(tr) {
				var $e = $(tr);
				if (!self._rowMatches(self.elementToFile($e))) {
					$e.addClass('hidden');
				} else {
					visibleCount++;
					$e.removeClass('hidden');
					// beim Rendern übersprungenes Preview nachladen
					self._loadPendingPreview($e);
				}
			}

			var $trs = this.$fileList.find('tr');
			do {
				_.each($trs, filterRows);

				// prerender the file list until all items are found.
				// skip this with an empty filter to keep the pagination.
				if (visibleCount < total && (filter !== '' || criteria)) {
					$trs = this._nextPage(false);
				}
			} while (visibleCount < total && $trs.length > 0);

			this.$container.trigger('scroll');
		},
		/**
		 * Bringt die Kriterien auf eine Form: null, wenn keines greift.
		 */
		_normalizeFilterCriteria: function(criteria) {
			if (!criteria) {
				return null;
			}
			var kind = criteria.kind || '';
			var days = parseInt(criteria.days, 10) || 0;
			var sharedOnly = !!criteria.sharedOnly;
			if (kind === '' && days <= 0 && !sharedOnly) {
				return null;
			}
			return {kind: kind, days: days, sharedOnly: sharedOnly};
		},
		/**
		 * Ob eine Zeile Namensfilter UND Chipkriterien besteht.
		 * @param fileInfo Eintrag aus this.files oder aus elementToFile
		 */
		_rowMatches: function(fileInfo) {
			if (this._filter
				&& String(fileInfo.name).toLowerCase().indexOf(this._filter.toLowerCase()) === -1) {
				return false;
			}
			return this._matchesFilterCriteria(fileInfo);
		},
		/**
		 * Spiegel von lib/private/Search/ResultFilter.php (matchesKind,
		 * isDocument): dieselbe Zuordnung Mimetyp zu Chip, damit Trefferkarte
		 * und Ordnerliste dasselbe meinen.
		 */
		_matchesFilterCriteria: function(fileInfo) {
			var criteria = this._filterCriteria;
			if (!criteria) {
				return true;
			}
			var mime = fileInfo.mimetype || fileInfo.mime || '';
			var isDir = fileInfo.type === 'dir' || mime === 'httpd/unix-directory';
			if (criteria.kind === 'folder') {
				if (!isDir) {
					return false;
				}
			} else if (criteria.kind !== '') {
				// Ein Ordner ist weder Bild noch Dokument; ohne diese Zeile
				// fiele er unter "Sonstige".
				if (isDir) {
					return false;
				}
				var isImage = mime.indexOf('image/') === 0;
				var isMedia = mime.indexOf('audio/') === 0 || mime.indexOf('video/') === 0;
				var isDocument = this._isDocumentMimetype(mime);
				switch (criteria.kind) {
					case 'image':
						if (!isImage) { return false; }
						break;
					case 'media':
						if (!isMedia) { return false; }
						break;
					case 'document':
						if (!isDocument) { return false; }
						break;
					case 'other':
						if (isImage || isMedia || isDocument) { return false; }
						break;
				}
			}
			if (criteria.days > 0) {
				// mtime in Millisekunden (client.js getTime, data-mtime)
				var mtime = parseInt(fileInfo.mtime, 10);
				if (!mtime || mtime < Date.now() - criteria.days * 86400000) {
					return false;
				}
			}
			if (criteria.sharedOnly && !this._isSharedEntry(fileInfo)
				&& !(this.dirInfo && this._isSharedEntry(this.dirInfo))) {
				// Der zweite Blick gilt dem Ordner selbst: liegt er in einer
				// Freigabe, liegt auch sein Inhalt darin - so rechnet der
				// Server (ResultFilter::isOwnShare ueber die Vorfahren).
				return false;
			}
			return true;
		},
		/**
		 * Eigene Freigabe (shareTypes), empfangene Freigabe (shareOwner,
		 * Einhaengepunkt) - die Attribute setzt apps/files_sharing/js/share.js.
		 */
		_isSharedEntry: function(fileInfo) {
			if (!fileInfo) {
				return false;
			}
			var mountType = fileInfo.mountType;
			return (fileInfo.shareTypes && fileInfo.shareTypes.length > 0)
				|| !!fileInfo.shareOwner
				|| mountType === 'shared' || mountType === 'shared-root';
		},
		_isDocumentMimetype: function(mime) {
			if (mime.indexOf('text/') === 0) {
				return true;
			}
			if (_.contains(['application/pdf', 'application/rtf',
				'application/msword', 'application/epub+zip'], mime)) {
				return true;
			}
			return _.some(['application/vnd.openxmlformats-officedocument.',
				'application/vnd.oasis.opendocument.', 'application/vnd.ms-'],
				function(prefix) { return mime.indexOf(prefix) === 0; });
		},
		hideIrrelevantUIWhenNoFilesMatch:function() {
			if ((this._filter || this._filterCriteria)
				&& this.fileSummary.summary.totalDirs + this.fileSummary.summary.totalFiles === 0) {
				this.$el.find('#filestable thead th').addClass('hidden');
				this.$el.find('#emptycontent').addClass('hidden');
				$('#searchresults').addClass('filter-empty');
				$('#searchresults .emptycontent').addClass('emptycontent-search');
				// Die Meldung stand frueher nur dann in der Liste, wenn es gar
				// keine Trefferkarte gab. Das stammt aus dem alten Aufbau, in
				// dem die Trefferliste UEBER der Dateiliste lag und sie
				// verdeckte. Im Entwurf steht sie als eigene Karte darunter -
				// die Bedingung liess die obere Karte damit als leere weisse
				// Flaeche ohne jeden Hinweis stehen.
				this.$el.find('.nofilterresults').removeClass('hidden').
					find('p').text(t('files', 'No entries in this folder match {filter}', {filter:this._filter}));
			} else {
				$('#searchresults').removeClass('filter-empty');
				$('#searchresults .emptycontent').removeClass('emptycontent-search');
				this.$el.find('#filestable thead th').toggleClass('hidden', this.isEmpty);
				if (!this.$el.find('.mask').exists()) {
					this.$el.find('#emptycontent').toggleClass('hidden', !this.isEmpty);
				}
				this.$el.find('.nofilterresults').addClass('hidden');
			}
		},
		/**
		 * get the current filter
		 * @param filter
		 */
		getFilter:function(filter) {
			return this._filter;
		},
		/**
		 * Die Kriterien der Suchchips, null wenn keines gesetzt ist.
		 */
		getFilterCriteria:function() {
			return this._filterCriteria;
		},
		/**
		 * update the search object to use this filelist when filtering
		 */
		updateSearch:function() {
			if (OCA.Search.files) {
				OCA.Search.files.setFileList(this);
			}
			if (OC.Search) {
				OC.Search.clear();
			}
		},
		/**
		 * Update UI based on the current selection
		 */
		updateSelectionSummary: function() {
			var summary = this._selectionSummary.summary;
			var selection;

			var showHidden = !!this._filesConfig.get('showhidden');
			if (summary.totalFiles === 0 && summary.totalDirs === 0) {
				// Elementunabhaengige Selektoren: der Spaltentitel ist in apps/files
				// ein <button>, in den uebrigen Listen-Templates noch ein <a>.
				// [OC-WCAG-046/047/048]
				this.$el.find('#headerName .name.columntitle>span:first').text(t('files','Name'));
				this.$el.find('#headerSize .columntitle>span:first').text(t('files','Size'));
				// Der Titel der Datumsspalte wird nicht angefasst: das Ein- und
				// Ausblenden erledigt files.css im Zustand .multiselect. Der
				// fruehere Selektor '#modified a>span:first' konnte ohnehin nie
				// greifen - #modified WAR der Anker, ein <a> darin gibt es nicht -
				// und haette in den Freigabe- und Papierkorb-Ansichten die
				// dortigen Titel faelschlich mit "Geaendert" ueberschrieben.
				// [OC-WCAG-240]
				this.$el.find('table').removeClass('multiselect');
				this.$el.find('.selectedActions').addClass('hidden');
			}
			else {
				this.$el.find('.selectedActions').removeClass('hidden');
				this.$el.find('#headerSize .columntitle>span:first').text(OC.Util.humanFileSize(summary.totalSize));

				var directoryInfo = n('files', '%n folder', '%n folders', summary.totalDirs);
				var fileInfo = n('files', '%n file', '%n files', summary.totalFiles);

				if (summary.totalDirs > 0 && summary.totalFiles > 0) {
					var selectionVars = {
						dirs: directoryInfo,
						files: fileInfo
					};
					selection = t('files', '{dirs} and {files}', selectionVars);
				} else if (summary.totalDirs > 0) {
					selection = directoryInfo;
				} else {
					selection = fileInfo;
				}

				if (!showHidden && summary.totalHidden > 0) {
					var hiddenInfo = n('files', 'including %n hidden', 'including %n hidden', summary.totalHidden);
					selection += ' (' + hiddenInfo + ')';
				}

				this.$el.find('#headerName .name.columntitle>span:first').text(selection);
				this.$el.find('table').addClass('multiselect');
				this.$el.find('.delete-selected').toggleClass('hidden', !this.isSelectedDeletable());
			}
		},

		/**
		 * Check whether all selected files are deletable
		 */
		isSelectedDeletable: function() {
			return _.reduce(this.getSelectedFiles(), function(deletable, file) {
				return deletable && (file.permissions & OC.PERMISSION_DELETE);
			}, true);
		},

		/**
		 * Returns whether all files are selected
		 * @return true if all files are selected, false otherwise
		 */
		isAllSelected: function() {
			return this.$el.find('.select-all').prop('checked');
		},

		/**
		 * Returns the file info of the selected files
		 *
		 * @return array of file names
		 */
		getSelectedFiles: function() {
			return _.values(this._selectedFiles);
		},

		getUniqueName: function(name) {
			if (this.findFileEl(name).exists()) {
				var numMatch;
				var parts=name.split('.');
				var extension = "";
				if (parts.length > 1) {
					extension=parts.pop();
				}
				var base=parts.join('.');
				numMatch=base.match(/\((\d+)\)/);
				var num=2;
				if (numMatch && numMatch.length>0) {
					num=parseInt(numMatch[numMatch.length-1], 10)+1;
					base=base.split('(');
					base.pop();
					base=$.trim(base.join('('));
				}
				name=base+' ('+num+')';
				if (extension) {
					name = name+'.'+extension;
				}
				// FIXME: ugly recursion
				return this.getUniqueName(name);
			}
			return name;
		},

		/**
		 * Shows a "permission denied" notification
		 */
		_showPermissionDeniedNotification: function() {
			const message = t('files', 'You don’t have permission to upload or create files here');
			OC.Notification.show(message, {type: 'error'});
		},

		/**
		 * Setup file upload events related to the file-upload plugin
		 *
		 * @param {OC.Uploader} uploader
		 */
		setupUploadEvents: function(uploader) {
			var self = this;

			self._uploads = {};

			// detect the progress bar resize
			uploader.on('resized', this._onResize);

			uploader.on('drop', function(e, data) {
				self._uploader.log('filelist handle fileuploaddrop', e, data);

				if (self.$el.hasClass('hidden')) {
					// do not upload to invisible lists
					e.preventDefault();
					return;
				}

				var dropTarget = $(e.originalEvent.delegatedEvent.target);
				// check if dropped inside this container and not another one
				if (dropTarget.length
					&& !self.$el.is(dropTarget) // dropped on list directly
					&& !self.$el.has(dropTarget).length // dropped inside list
					&& !dropTarget.is(self.$container) // dropped on main container
					) {
					return false;
				}

				// find the closest tr or crumb to use as target
				dropTarget = dropTarget.closest('tr, .crumb');

				// if dropping on tr or crumb, drag&drop upload to folder
				if (dropTarget && (dropTarget.data('type') === 'dir' ||
					dropTarget.hasClass('crumb'))) {

					// remember as context
					data.context = dropTarget;

					// if permissions are specified, only allow if create permission is there
					var permissions = dropTarget.data('permissions');
					if (!_.isUndefined(permissions) && (permissions & OC.PERMISSION_CREATE) === 0) {
						// Ein Rückgabewert kommt beim Uploader nicht an: Trotz der
						// Meldung ging die Datei in den gerade offenen Ordner
						e.preventDefault();
						self._showPermissionDeniedNotification();
						return;
					}
					var dir = dropTarget.data('file');
					// if from file list, need to prepend parent dir
					if (dir) {
						var parentDir = self.getCurrentDirectory();
						if (parentDir[parentDir.length - 1] !== '/') {
							parentDir += '/';
						}
						dir = parentDir + dir;
					}
					else{
						// read full path from crumb
						dir = dropTarget.data('dir') || '/';
					}

					// add target dir
					data.targetDir = dir;
				} else {
					// cancel uploads to current dir if no permission
					var isCreatable = (self.getDirectoryPermissions() & OC.PERMISSION_CREATE) !== 0;
					if (!isCreatable) {
						e.preventDefault();
						self._showPermissionDeniedNotification();
						return;
					}

					// we are dropping somewhere inside the file list, which will
					// upload the file to the current directory
					data.targetDir = self.getCurrentDirectory();
				}
			});
			uploader.on('add', function(e, data) {
				self._uploader.log('filelist handle fileuploadadd', e, data);

				// add ui visualization to existing folder
				if (data.context && data.context.data('type') === 'dir') {
					// add to existing folder

					// update upload counter ui
					var uploadText = data.context.find('.uploadtext');
					var currentUploads = parseInt(uploadText.attr('currentUploads'), 10);
					currentUploads += 1;
					uploadText.attr('currentUploads', currentUploads);

					var translatedText = n('files', 'Uploading %n file', 'Uploading %n files', currentUploads);
					if (currentUploads === 1) {
						self.showFileBusyState(uploadText.closest('tr'), true);
						uploadText.text(translatedText);
						uploadText.show();
					} else {
						uploadText.text(translatedText);
					}
				}

				if (!data.targetDir) {
					data.targetDir = self.getCurrentDirectory();
				}

			});
			/*
			 * when file upload done successfully add row to filelist
			 * update counter when uploading to sub folder
			 */
			uploader.on('done', function(e, upload) {
				self._uploader.log('filelist handle fileuploaddone', e, data);

				var data = upload.data;
				var status = data.jqXHR.status;
				if (status < 200 || status >= 300) {
					// error was handled in OC.Uploads already
					return;
				}

				var fileName = upload.getFileName();
				var fetchInfoPromise = self.addAndFetchFileInfo(fileName, upload.getFullPath());
				if (!self._uploads) {
					self._uploads = {};
				}
				if (OC.isSamePath(OC.dirname(upload.getFullPath() + '/'), self.getCurrentDirectory())) {
					self._uploads[fileName] = fetchInfoPromise;
				}

				var uploadText = self.$fileList.find('tr .uploadtext');
				self.showFileBusyState(uploadText.closest('tr'), false);
				uploadText.fadeOut();
				uploadText.attr('currentUploads', 0);
			});
			uploader.on('createdfolder', function(fullPath) {
				self.addAndFetchFileInfo(OC.basename(fullPath), OC.dirname(fullPath));
			});
			uploader.on('stop', function() {
				self._uploader.log('filelist handle fileuploadstop');

				// prepare list of uploaded file names in the current directory
				// and discard the other ones
				var promises = _.values(self._uploads);
				var fileNames = _.keys(self._uploads);
				self._uploads = [];

				// as soon as all info is fetched
				$.when.apply($, promises).then(function() {
					// highlight uploaded files
					self.highlightFiles(fileNames);
					self.updateStorageStatistics();
				});

				var uploadText = self.$fileList.find('tr .uploadtext');
				self.showFileBusyState(uploadText.closest('tr'), false);
				uploadText.fadeOut();
				uploadText.attr('currentUploads', 0);
			});
			uploader.on('fail', function(e, data) {
				self._uploader.log('filelist handle fileuploadfail', e, data);
				self._uploads = [];

				//if user pressed cancel hide upload chrome
				//cleanup uploading to a dir
				var uploadText = self.$fileList.find('tr .uploadtext');
				self.showFileBusyState(uploadText.closest('tr'), false);
				uploadText.fadeOut();
				uploadText.attr('currentUploads', 0);
				self.updateStorageStatistics();
			});

		},

		/**
		 * Scrolls the container to make the given row visible
		 *
		 * @param $fileRow row to make visible
		 * @param {Function} callback callback to call after scroll is complete
		 */
		_scrollToRow: function($fileRow, callback) {
			var currentOffset = this.$container.scrollTop();
			var additionalOffset = 0;
			var $controls = this.$el.find('#controls');
			if ($controls.exists()) {
				additionalOffset += $controls.height() + $controls.offset().top;
			}

			// Animation
			var $scrollContainer = this.$container;
			if ($scrollContainer[0] === window) {
				// need to use "body" to animate scrolling
				// when the scroll container is the window
				$scrollContainer = $('body');
			}
			$scrollContainer.animate({
				// Scrolling to the top of the new element
				scrollTop: currentOffset + $fileRow.offset().top - $fileRow.height() * 2 - additionalOffset
			}, {
				duration: 500,
				complete: callback
			});
		},

		/**
		 * Scroll to the last file of the given list
		 * Highlight the list of files
		 * @param files array of filenames,
		 * @param {Function} [highlightFunction] optional function
		 * to be called after the scrolling is finished
		 */
		highlightFiles: function(files, highlightFunction) {
			// Detection of the uploaded element
			var filename = files[files.length - 1];
			var $fileRow = this.findFileEl(filename);

			while(!$fileRow.exists() && this._nextPage(false) !== false) { // Checking element existence
				$fileRow = this.findFileEl(filename);
			}

			if (!$fileRow.exists()) { // Element not present in the file list
				return;
			}

			var _this = this;
			this._scrollToRow($fileRow, function() {
				// Highlighting function
				var highlightRow = highlightFunction;

				if (!highlightRow) {
					highlightRow = function($fileRow) {
						$fileRow.addClass("highlightUploaded");
						setTimeout(function() {
							$fileRow.removeClass("highlightUploaded");
						}, 2500);
					};
				}

				// Loop over uploaded files
				for(var i=0; i<files.length; i++) {
					var $fileRow = _this.findFileEl(files[i]);

					if($fileRow.length !== 0) { // Checking element existence
						highlightRow($fileRow);
					}
				}
			});
		},

		_renderNewButton: function() {
			// if an upload button (legacy) already exists or no actions container exist, skip
			var $actionsContainer = this.$el.find('#controls .actions');
			if (!$actionsContainer.length || this.$el.find('.button.upload').length) {
				return;
			}
			if (!this._addButtonTemplate) {
				this._addButtonTemplate = Handlebars.compile(TEMPLATE_ADDBUTTON);
			}
			var $newButton = $(this._addButtonTemplate({
				addText: t('files', 'New'),
				iconClass: 'icon-add'
			}));

			$actionsContainer.prepend($newButton);
			$newButton.tooltip({'placement': 'bottom'});

			$newButton.click(_.bind(this._onClickNewButton, this));
			this._newButton = $newButton;
		},

		_onClickNewButton: function(event) {
			var $target = $(event.target);
			if (!$target.hasClass('.button')) {
				$target = $target.closest('.button');
			}
			this._newButton.tooltip('hide');
			event.preventDefault();
			if ($target.hasClass('disabled')) {
				return false;
			}
			if (!this._newFileMenu) {
				this._newFileMenu = new OCA.Files.NewFileMenu({
					fileList: this
				});
				$('body').append(this._newFileMenu.$el);
			}
			this._newFileMenu.showAt($target);

			return false;
		},

		/**
		 * Register a tab view to be added to all views
		 */
		registerTabView: function(tabView) {
			if (this._detailsView) {
				this._detailsView.addTabView(tabView);
			}
		},

		/**
		 * Register a detail view to be added to all views
		 */
		registerDetailView: function(detailView) {
			if (this._detailsView) {
				this._detailsView.addDetailView(detailView);
			}
		}
	};

	/**
	 * Sort comparators.
	 * @namespace OCA.Files.FileList.Comparators
	 * @private
	 */
	FileList.Comparators = {
		/**
		 * Compares two file infos by name, making directories appear
		 * first.
		 *
		 * @param {OC.Files.FileInfo} fileInfo1 file info
		 * @param {OC.Files.FileInfo} fileInfo2 file info
		 * @return {int} -1 if the first file must appear before the second one,
		 * 0 if they are identify, 1 otherwise.
		 */
		name: function(fileInfo1, fileInfo2) {
			if (fileInfo1.type === 'dir' && fileInfo2.type !== 'dir') {
				return -1;
			}
			if (fileInfo1.type !== 'dir' && fileInfo2.type === 'dir') {
				return 1;
			}
			return OC.Util.naturalSortCompare(fileInfo1.name, fileInfo2.name);
		},
		/**
		 * Compares two file infos by size.
		 *
		 * @param {OC.Files.FileInfo} fileInfo1 file info
		 * @param {OC.Files.FileInfo} fileInfo2 file info
		 * @return {int} -1 if the first file must appear before the second one,
		 * 0 if they are identify, 1 otherwise.
		 */
		size: function(fileInfo1, fileInfo2) {
			// Bei gleicher Größe nach Name: eine feste Reihenfolge, sonst konnte
			// eine neu gezeichnete Zeile ihren Platz unter gleichen wechseln.
			return (fileInfo1.size - fileInfo2.size) || FileList.Comparators.name(fileInfo1, fileInfo2);
		},
		/**
		 * Compares two file infos by timestamp.
		 *
		 * @param {OC.Files.FileInfo} fileInfo1 file info
		 * @param {OC.Files.FileInfo} fileInfo2 file info
		 * @return {int} -1 if the first file must appear before the second one,
		 * 0 if they are identify, 1 otherwise.
		 */
		mtime: function(fileInfo1, fileInfo2) {
			// Bei gleicher Zeit nach Name, wie bei der Größe.
			return (fileInfo1.mtime - fileInfo2.mtime) || FileList.Comparators.name(fileInfo1, fileInfo2);
		}
	};

	/**
	 * File info attributes.
	 *
	 * @typedef {Object} OC.Files.FileInfo
	 *
	 * @lends OC.Files.FileInfo
	 *
	 * @deprecated use OC.Files.FileInfo instead
	 *
	 */
	OCA.Files.FileInfo = OC.Files.FileInfo;

	OCA.Files.FileList = FileList;
})();

$(document).ready(function() {
	// FIXME: unused ?
	OCA.Files.FileList.useUndo = (window.onbeforeunload)?true:false;
	$(window).bind('beforeunload', function () {
		if (OCA.Files.FileList.lastAction) {
			OCA.Files.FileList.lastAction();
		}
	});
	// pagehide statt unload (Chrome blockiert unload, siehe core/js/js.js).
	$(window).on('pagehide', function () {
		$(window).trigger('beforeunload');
	});

});
