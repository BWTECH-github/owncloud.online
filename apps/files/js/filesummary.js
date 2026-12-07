/**
* ownCloud
*
* @author Vincent Petry
* @copyright Copyright (c) 2014 Vincent Petry <pvince81@owncloud.com>
*
* This library is free software; you can redistribute it and/or
* modify it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE
* License as published by the Free Software Foundation; either
* version 3 of the License, or any later version.
*
* This library is distributed in the hope that it will be useful,
* but WITHOUT ANY WARRANTY; without even the implied warranty of
* MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
* GNU AFFERO GENERAL PUBLIC LICENSE for more details.
*
* You should have received a copy of the GNU Affero General Public
* License along with this library.  If not, see <http://www.gnu.org/licenses/>.
*
*/

(function() {
	var INFO_TEMPLATE =
		'<span class="info">' +
			'<span class="dirinfo"></span>' +
			'<span class="connector">{{connectorLabel}}</span>' +
			'<span class="fileinfo"></span>' +
			'<span class="hiddeninfo"></span>' +
			'<span class="filter"></span>' +
		'</span>';

	/**
	 * Wie die Zelle der Zusammenfassung heißt, die unter einer Spalte steht.
	 *
	 * Die Zusammenfassung ist eine Zeile dieser Tabelle: sie führt dieselben
	 * Zellen wie die Zeilen darüber, in derselben Reihenfolge. Für die drei
	 * Spalten, die jede Zeile selbst baut (apps/files/js/filelist.js,
	 * _createRow), heißen Kopf und Zelle im Bestand verschieden - und für den
	 * Freigabestatus (apps/files_sharing/js/sharedfilelist.js). Hier steht
	 * die Übersetzung, und nur sie.
	 *
	 * Alle übrigen Spalten der sieben Ansichten - oco-col-origin,
	 * oco-col-left, oco-col-rights, column-expiration - heißen im Kopf wie in
	 * der Zelle und brauchen keinen Eintrag. Eine Spalte, die später
	 * hinzukommt, ebenfalls nicht: sie bekommt ihren Namen unverändert und
	 * steht damit von selbst richtig.
	 */
	var SPALTENKLASSEN = {
		'column-name': 'filename',
		'column-size': 'filesize',
		'column-mtime': 'date',
		'column-sharestate': 'share-state'
	};

	/**
	 * Der Name der Fußzelle zu einer Kopfzelle.
	 *
	 * @param {HTMLElement} th Kopfzelle
	 * @return {string} Klassen der zugehörigen Zelle der Zusammenfassung
	 */
	function zellenKlasse(th) {
		var klassen = String(th.className || '').split(/\s+/);
		var i;
		for (i = 0; i < klassen.length; i++) {
			if (SPALTENKLASSEN.hasOwnProperty(klassen[i])) {
				return SPALTENKLASSEN[klassen[i]];
			}
		}
		// 'hidden' ist ein Zustand des Kopfes, kein Name einer Spalte - und
		// an der Fußzelle wäre es fatal: die Zelle verschwände, und alle
		// folgenden Werte rutschten eine Spalte nach links.
		return klassen.filter(function(k) {
			return k && k !== 'hidden';
		}).join(' ');
	}

	/**
	 * The FileSummary class encapsulates the file summary values and
	 * the logic to render it in the given container
	 *
	 * @constructs FileSummary
	 * @memberof OCA.Files
	 *
	 * @param $tr table row element
	 * @param {OC.Backbone.Model} [options.filesConfig] files app configuration
	 */
	var FileSummary = function($tr, options) {
		options = options || {};
		this.$el = $tr;
		this.$table = $tr ? $tr.closest('table') : null;
		// Die Kopfzeile führt "alles auswählen" genau dann, wenn die Zeilen
		// dieser Liste ein Auswahlkästchen tragen: apps/files/templates/list.php
		// und apps/files_trashbin/templates/index.php legen es an,
		// apps/files/templates/simplelist.php nicht - und genau diese Listen
		// setzen _allowSelection. Der Kopf steht im Markup des Servers und ist
		// damit schon vor der ersten Zeile da; die Klasse has-favorites dagegen
		// kommt erst mit den Erweiterungen und wird deshalb bei jeder
		// Aktualisierung neu gelesen (siehe _renderLead).
		this._hasSelection = !!(this.$table && this.$table.find('.select-all').length);
		this._filesConfig = options.config;
		if (this._filesConfig) {
			this._showHidden = !!this._filesConfig.get('showhidden');
			// Mit Kontext binden, damit destroy() genau diesen Beobachter wieder
			// abmelden kann. Das Modell gehört der Files-App und überlebt die
			// Zusammenfassung.
			this._filesConfig.on('change:showhidden', this._onShowHiddenChanged, this);
		}
		this.clear();
		this.render();
		this._watchHeader();
		this._watchWidth();
	};

	FileSummary.prototype = {
		_showHidden: null,

		/**
		 * Die Tabelle, in deren Fuß diese Zusammenfassung steht.
		 * @type jQuery
		 */
		$table: null,

		/**
		 * Führt die Liste Auswahlkästchen? Siehe Konstruktor.
		 * @type boolean
		 */
		_hasSelection: false,

		/**
		 * Zuletzt gesetzte Platzhalter der Namenszelle - der Vergleichswert,
		 * mit dem _renderLead unnötiges Neubauen erkennt.
		 * @type string
		 */
		_lead: null,

		/**
		 * Zuletzt gebaute Zellenfolge - der Vergleichswert, mit dem
		 * _renderCells unnötiges Neubauen erkennt.
		 * @type string
		 */
		_cells: null,

		/**
		 * Beobachter der Kopfzeile. Siehe _watchHeader.
		 * @type MutationObserver
		 */
		_headWatch: null,

		/**
		 * Gebremster Rückruf an der Fensterbreite. Siehe _watchWidth.
		 * @type Function
		 */
		_widthWatch: null,

		/**
		 * Konfigurationsmodell der Files-App (geteilt, nicht im Besitz dieser
		 * Zusammenfassung).
		 * @type OC.Backbone.Model
		 */
		_filesConfig: null,

		/**
		 * Ereignis-Handler: die Einstellung "versteckte Dateien anzeigen" hat
		 * sich geändert.
		 */
		_onShowHiddenChanged: function() {
			this._showHidden = !!this._filesConfig.get('showhidden');
			this.update();
		},

		/**
		 * Baut die Zusammenfassung ab: trennt die Beobachter von Kopfzeile und
		 * Fensterbreite, meldet sich vom Konfigurationsmodell ab und entfernt
		 * die eigene Zeile. Ohne diese drei Abmeldungen bliebe bei jedem
		 * Neuaufbau der Dateiliste je ein weiterer Beobachter zurück - am
		 * Modell, an der Kopfzeile und am Fenster.
		 */
		destroy: function() {
			if (this._headWatch) {
				this._headWatch.disconnect();
				this._headWatch = null;
			}
			if (this._widthWatch) {
				$(window).off('resize', this._widthWatch);
				this._widthWatch = null;
			}
			if (this._filesConfig) {
				this._filesConfig.off('change:showhidden', this._onShowHiddenChanged, this);
				this._filesConfig = null;
			}
			if (this.$el) {
				this.$el.remove();
				this.$el = null;
			}
			this.$table = null;
		},

		summary: {
			totalFiles: 0,
			totalDirs: 0,
			totalHidden: 0,
			totalSize: 0,
			filter:'',
			sumIsPending:false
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
		 * Adds file
		 * @param {OC.Files.FileInfo} file file to add
		 * @param {boolean} update whether to update the display
		 */
		add: function(file, update) {
			if (file.name && file.name.toLowerCase().indexOf(this.summary.filter) === -1) {
				return;
			}
			if (file.type === 'dir' || file.mime === 'httpd/unix-directory') {
				this.summary.totalDirs++;
			}
			else {
				this.summary.totalFiles++;
			}
			if (this._isHiddenFile(file)) {
				this.summary.totalHidden++;
			}

			var size = parseInt(file.size, 10) || 0;
			if (size >=0) {
				this.summary.totalSize += size;
			} else {
				this.summary.sumIsPending = true;
			}
			if (!!update) {
				this.update();
			}
		},
		/**
		 * Removes file
		 * @param {OC.Files.FileInfo} file file to remove
		 * @param {boolean} update whether to update the display
		 */
		remove: function(file, update) {
			if (file.name && file.name.toLowerCase().indexOf(this.summary.filter) === -1) {
				return;
			}
			if (file.type === 'dir' || file.mime === 'httpd/unix-directory') {
				this.summary.totalDirs--;
			}
			else {
				this.summary.totalFiles--;
			}
			if (this._isHiddenFile(file)) {
				this.summary.totalHidden--;
			}
			var size = parseInt(file.size, 10) || 0;
			if (size >=0) {
				this.summary.totalSize -= size;
			}
			if (!!update) {
				this.update();
			}
		},
		
		/**
		 * Update file Info about hidden
		 * @param {OC.Files.FileInfo} newFile file with updated name
		 * @param {OC.Files.FileInfo} oldFile file with old name
		 */
		updateHidden: function(newFile, oldFile) {
			if (this._isHiddenFile(newFile) && !this._isHiddenFile(oldFile)) {
				this.summary.totalHidden++;
				this.update();
			} else if (!this._isHiddenFile(newFile) && this._isHiddenFile(oldFile)) {
				this.summary.totalHidden--;
				this.update();
			}
		},

		setFilter: function(filter, files){
			this.summary.filter = filter.toLowerCase();
			this.calculate(files);
		},
		/**
		 * Returns the total of files and directories
		 */
		getTotal: function() {
			return this.summary.totalDirs + this.summary.totalFiles;
		},
		/**
		 * Recalculates the summary based on the given files array
		 * @param files array of files
		 */
		calculate: function(files) {
			var file;
			var summary = {
				totalDirs: 0,
				totalFiles: 0,
				totalHidden: 0,
				totalSize: 0,
				filter: this.summary.filter,
				sumIsPending: false
			};

			for (var i = 0; i < files.length; i++) {
				file = files[i];
				if (file.name && file.name.toLowerCase().indexOf(this.summary.filter) === -1) {
					continue;
				}
				if (file.type === 'dir' || file.mime === 'httpd/unix-directory') {
					summary.totalDirs++;
				}
				else {
					summary.totalFiles++;
				}
				if (this._isHiddenFile(file)) {
					summary.totalHidden++;
				}
				var size = parseInt(file.size, 10) || 0;
				if (size >=0) {
					summary.totalSize += size;
				} else {
					summary.sumIsPending = true;
				}
			}
			this.setSummary(summary);
		},
		/**
		 * Clears the summary
		 */
		clear: function() {
			this.calculate([]);
		},
		/**
		 * Sets the current summary values
		 * @param summary map
		 */
		setSummary: function(summary) {
			this.summary = summary;
			if (typeof this.summary.filter === 'undefined') {
				this.summary.filter = '';
			}
			this.update();
		},

		_infoTemplate: function(data) {
			if (!this._infoTemplateCompiled) {
				this._infoTemplateCompiled = Handlebars.compile(INFO_TEMPLATE);
			}
			return this._infoTemplateCompiled(_.extend({
				connectorLabel: t('files', '{dirs} and {files}', {dirs: '', files: ''})
			}, data));
		},

		/**
		 * Die Spalten der Tabelle, gelesen an ihrer Kopfzeile.
		 *
		 * Gezählt wird, was der Kopf tatsächlich zeigt, nicht was im Dokument
		 * steht: eine Kopfzelle auf display:none erzeugt gar keine Spalte -
		 * eine Fußzelle mehr wäre also eine Spalte mehr, und alle Werte
		 * rutschten. Genau so steht in "Von Dir geteilt" ein verstecktes
		 * "Ablaufdatum" im Kopf.
		 *
		 * null heißt: der Kopf zeigt gerade gar nichts. Das ist der Zustand
		 * der leeren Liste (apps/files/js/filelist.js, updateEmptyContent
		 * setzt dann 'hidden' auf jede Kopfzelle) und keine Aussage über die
		 * Tabelle - die Zellen bleiben dann, wie sie sind, bis der Kopf
		 * wieder etwas zeigt. Den Anstoß dazu gibt _watchHeader.
		 *
		 * @return {Array|null} Klassen der Fußzellen, in Spaltenreihenfolge
		 */
		_columns: function() {
			if (!this.$table) {
				return null;
			}
			var spalten = [];
			var name = -1;
			this.$table.find('thead tr').first().children('th').each(function() {
				if (window.getComputedStyle(this).display === 'none') {
					return;
				}
				var klasse = zellenKlasse(this);
				if (klasse === 'filename') {
					name = spalten.length;
				}
				spalten.push(klasse);
			});
			if (!spalten.length) {
				return null;
			}
			// Die Zusammenfassung steht in der Namensspalte. Kennt der Kopf
			// keine (alle sieben Ansichten kennen eine - aber eine Tabelle
			// ohne Namensspalte wäre kein Grund, den Text fallen zu lassen),
			// nimmt sie die erste.
			if (name === -1) {
				spalten[0] = 'filename';
			}
			return spalten;
		},

		/**
		 * Baut die Zellen: eine je Spalte der Kopfzeile.
		 *
		 * Vorher standen hier drei fest verdrahtete Zellen - Name, Größe,
		 * Zeit. Das stimmte in drei der sieben Ansichten. Der Papierkorb hat
		 * keine Größenspalte, dafür Ursprungsort und Restzeit; "Von Dir
		 * geteilt" hat Rechte statt Größe; "Mit Dir geteilt" zusätzlich den
		 * Freigabestatus. Gemessen stand die Zeitzelle der Zusammenfassung
		 * dort unter "RECHTE", "FREIGABESTATUS" beziehungsweise
		 * "URSPRÜNGLICHER ORT", und im Papierkorb hing eine tote Größenzelle
		 * in der Reihe, die apps/files_trashbin/css/trash.css eigens
		 * ausblenden musste.
		 *
		 * Neu gebaut wird nur, wenn sich die Spaltenfolge geändert hat: die
		 * Zusammenfassung wird bei jeder Änderung an der Liste aufgefrischt,
		 * und ein Neubau bei jedem Aufruf hieße, die Zellen sekündlich
		 * wegzuwerfen.
		 */
		_renderCells: function() {
			var spalten = this._columns();
			if (!spalten) {
				return;
			}
			var muster = spalten.join('|');
			if (muster === this._cells) {
				return;
			}
			this._cells = muster;
			// Die Namenszelle ist neu, also sind auch ihre Plätze neu.
			this._lead = null;

			var zellen = '';
			for (var i = 0; i < spalten.length; i++) {
				zellen += spalten[i] === 'filename'
					? '<td class="filename">' + this._infoTemplate() + '</td>'
					: '<td' + (spalten[i] ? ' class="' + spalten[i] + '"' : '') + '></td>';
			}
			this.$el.empty().append(zellen);
		},

		/**
		 * Hört auf die Kopfzeile.
		 *
		 * Die Spalten stehen nicht von Anfang an fest. Der Kopf blendet beim
		 * Wechsel zwischen leerer und gefüllter Liste alle Spalten aus und
		 * wieder ein (filelist.js, updateEmptyContent), und die Spalte
		 * "Rechte" hängt core/js/owncloud-online-screens.js erst ein, wenn
		 * die Geteilt-Ansicht steht - unter Umständen also nach der ersten
		 * Zeile und nach der Zusammenfassung. Ohne diesen Beobachter bliebe
		 * die Fußzeile dann bei der alten Spaltenzahl stehen, bis irgendeine
		 * andere Änderung sie zufällig auffrischt. Genau dieses Bild - eine
		 * Zeile, die sich erst beim Überfahren zurechtruckt - hat die App in
		 * den Zeilen schon einmal gezeigt.
		 *
		 * Nur die Kopfzeile, nicht die ganze Tabelle: sie ändert sich selten,
		 * der Rumpf bei jeder Zeile. Und update() schreibt ausschließlich in
		 * die Fußzeile - der Beobachter kann sich nicht selbst auslösen.
		 */
		_watchHeader: function() {
			if (!this.$table || typeof MutationObserver === 'undefined') {
				return;
			}
			var $kopf = this.$table.find('thead');
			if (!$kopf.length) {
				return;
			}
			var self = this;
			this._headWatch = new MutationObserver(function() {
				self.update();
			});
			this._headWatch.observe($kopf[0], {
				childList: true,
				subtree: true,
				attributes: true,
				attributeFilter: ['class', 'style']
			});
		},

		/**
		 * Hört auf die Fensterbreite.
		 *
		 * Spalten verschwinden nicht nur über das Dokument, sondern auch über
		 * die Blätter: apps/files/css/mobile.css nimmt unter 768 Pixeln Größe
		 * und Zeit heraus, core/css/owncloud-online-screens.css die Größe
		 * unter 900 und die Zeit unter 600. Am Dokument ändert sich dabei
		 * nichts - _watchHeader sieht davon also nichts, und die Fußzeile
		 * behielte beim Ziehen am Fenster eine Zelle, für die es keine Spalte
		 * mehr gibt.
		 *
		 * Gebremst, weil das Ziehen am Fensterrand ein Dauerfeuer ist. 100
		 * Millisekunden: die Zellen sind erst nach dem Loslassen zu prüfen,
		 * und ein Neubau findet nur statt, wenn sich die Spaltenfolge
		 * wirklich geändert hat (_renderCells).
		 */
		_watchWidth: function() {
			var self = this;
			this._widthWatch = _.debounce(function() {
				self.update();
			}, 100);
			$(window).on('resize', this._widthWatch);
		},

		/**
		 * Setzt die Plätze, die in der Namenszelle VOR dem Text liegen.
		 *
		 * Die Zusammenfassung ist eine Zeile dieser Tabelle und keine Fußnote
		 * daneben: ihre Namenszelle wird genauso aufgebaut wie die Namenszelle
		 * jeder Datenzeile darüber - Stern, Kästchen, Symbol, dann der Text.
		 * Der Text steht damit dort, wo in den Zeilen darüber der Name steht,
		 * und die Zusammenfassung fluchtet in JEDER Ansicht von selbst.
		 *
		 * Die Platzhalter sind leer und tragen dieselben Klassen wie die
		 * Elemente, für die sie stehen. Ihre Breite kommt deshalb aus
		 * DENSELBEN Regeln, die die Zeilen setzen - hier steht keine Zahl, und
		 * im Blatt steht kein Einzug mehr. Wer die Zeile umbaut, verschiebt
		 * die Zusammenfassung automatisch mit.
		 *
		 * Aufgerufen bei jeder Aktualisierung und nicht einmalig beim Bauen:
		 * die Klasse has-favorites setzt apps/files/js/tagsplugin.js erst,
		 * wenn die Erweiterungen an die Liste gehängt werden, und das ist nach
		 * dem Bau der Zusammenfassung. Ein einmaliger Blick sähe den Stern nie.
		 */
		_renderLead: function() {
			var $cell = this.$el.children('td.filename');
			if (!$cell.length) {
				return;
			}
			var lead = '';
			// Der Stern - derselbe leere Platzhalter, den tagsplugin.js in jede
			// Datenzeile legt, und damit auch dieselbe Breite.
			if (this.$table && this.$table.hasClass('has-favorites')) {
				lead += '<span class="favorite"></span>';
			}
			// Das Auswahlkästchen. Es ist in der Zeile ein Bedienelement; in
			// der Zusammenfassung gibt es nichts auszuwählen, also steht hier
			// nur sein Platz.
			if (this._hasSelection) {
				lead += '<span class="selection"></span>';
			}
			// Das Dateisymbol.
			lead += '<span class="thumbnail"></span>';

			if (lead === this._lead) {
				return;
			}
			this._lead = lead;
			$cell.children('.favorite, .selection, .thumbnail').remove();
			$cell.prepend(lead);
		},

		/**
		 * Renders the file summary element
		 */
		update: function() {
			if (!this.$el) {
				return;
			}
			this._renderCells();
			this._renderLead();
			// Die Zahl der Einträge, wie das Modell sie kennt - nicht wie viele
			// Zeilen gerade gerendert sind. Der Kartenkopf der Entwurfsebene
			// (core/js/owncloud-online-screens.js) liest sie hier ab; er zählte
			// vorher die Zeilen im Dokument und meldete deshalb bei 250 Dateien
			// "16 Einträge", eine Zahl, die beim Rollen mitwanderte.
			this.$el.attr('data-gesamt', this.getTotal());
			if (!this.summary.totalFiles && !this.summary.totalDirs) {
				this.$el.addClass('hidden');
				return;
			}
			// There's a summary and data -> Update the summary
			this.$el.removeClass('hidden');
			var $dirInfo = this.$el.find('.dirinfo');
			var $fileInfo = this.$el.find('.fileinfo');
			var $connector = this.$el.find('.connector');
			var $filterInfo = this.$el.find('.filter');
			var $hiddenInfo = this.$el.find('.hiddeninfo');

			// Substitute old content with new translations
			$dirInfo.html(n('files', '%n folder', '%n folders', this.summary.totalDirs));
			$fileInfo.html(n('files', '%n file', '%n files', this.summary.totalFiles));
			$hiddenInfo.html(' (' + n('files', 'including %n hidden', 'including %n hidden', this.summary.totalHidden) + ')');
			var fileSize = this.summary.sumIsPending ? t('files', 'Pending') : OC.Util.humanFileSize(this.summary.totalSize);
			this.$el.find('.filesize').html(fileSize);

			// Show only what's necessary (may be hidden)
			if (this.summary.totalDirs === 0) {
				$dirInfo.addClass('hidden');
				$connector.addClass('hidden');
			} else {
				$dirInfo.removeClass('hidden');
			}
			if (this.summary.totalFiles === 0) {
				$fileInfo.addClass('hidden');
				$connector.addClass('hidden');
			} else {
				$fileInfo.removeClass('hidden');
			}
			if (this.summary.totalDirs > 0 && this.summary.totalFiles > 0) {
				$connector.removeClass('hidden');
			}
			$hiddenInfo.toggleClass('hidden', this.summary.totalHidden === 0 || this._showHidden)
			if (this.summary.filter === '') {
				$filterInfo.html('');
				$filterInfo.addClass('hidden');
			} else {
				$filterInfo.html(' ' + n('files', 'matches \'{filter}\'', 'match \'{filter}\'', this.summary.totalDirs + this.summary.totalFiles, {filter: this.summary.filter}));
				$filterInfo.removeClass('hidden');
			}
		},

		/**
		 * Zeigt die Zusammenfassung erstmals an.
		 *
		 * Hier stand der Aufbau der Zellen; er steht jetzt in _renderCells
		 * und läuft bei jeder Auffrischung mit, weil die Spalten der Tabelle
		 * nicht von Anfang an feststehen. Diese Zeile bleibt zunächst leer:
		 * beim Bauen der Dateiliste ist die Tabelle noch leer, der Kopf zeigt
		 * keine Spalte, und eine Zusammenfassung ohne Inhalt ist ohnehin
		 * verborgen.
		 */
		render: function() {
			if (!this.$el) {
				return;
			}
			this.$el.addClass('hidden');
			this.update();
		}
	};
	OCA.Files.FileSummary = FileSummary;
})();

