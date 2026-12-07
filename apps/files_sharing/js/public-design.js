/**
 * Die Anzeige der öffentlichen Linkseite.
 *
 * Reine Anzeige, kein Ablauf: das Herunterladen bleibt derselbe Anker, das
 * Hochladen bleibt dasselbe verborgene Dateifeld, das Anlegen eines Ordners
 * bleibt dasselbe Menü. Angefasst wird die Hülle.
 *
 * Vier Aufgaben:
 *  1. Der Wurzelkrumen der Brotkrume heißt wie die Freigabe, nicht
 *     "Alle Dateien".
 *  2. Der "Neu"-Knopf bekommt sein Wort sichtbar — ohne die CSS-Ausnahme,
 *     die die alte Design-Ebene dafür brauchte.
 *  3. Kartenkopf: Eintragszähler und Hinweischip neben der Brotkrume.
 *  4. Die Ziehfläche über der Liste — dieselbe wie in der angemeldeten
 *     Oberfläche, samt allen vier Schutzmaßnahmen gegen das Hängenbleiben.
 *
 * EINSTIEGSPUNKT: OC.Plugins 'OCA.Sharing.PublicFileList'.
 * apps/files_sharing/js/public.js ruft OC.Plugins.attach() unmittelbar nach
 * dem Bau der FileList und VOR changeDirectory. Wer stattdessen im
 * $(document).ready auf window.FileList zugreift, findet undefined: public.js
 * startet seine App mit _.defer, die Liste entsteht erst im nächsten Tick.
 * Der Haken hatte bisher keinen Abnehmer.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
(function () {
	'use strict';

	if (typeof OC === 'undefined' || !OC.Plugins) {
		return;
	}

	/** Kleiner Baustein - textContent, damit nichts als Markup gedeutet wird. */
	function el(tag, klasse, text) {
		var e = document.createElement(tag);
		if (klasse) { e.className = klasse; }
		if (text !== undefined && text !== null) { e.textContent = text; }
		return e;
	}

	function symbol(pfad, klasse) {
		var i = document.createElement('img');
		i.className = klasse || '';
		i.alt = '';
		i.src = OC.imagePath('core', pfad);
		return i;
	}

	/** Darf in dieser Ansicht angelegt werden? Der Kern sagt es über .hidden. */
	function darfAnlegen() {
		var b = document.querySelector('#controls .actions.creatable');
		return !!(b && !b.classList.contains('hidden'));
	}

	/* ------------------------------------------------------------------
	 * 1. Der Name der Freigabe als Wurzel der Brotkrume
	 * ------------------------------------------------------------------
	 * Die Wurzel hieß "Alle Dateien". Quelle ist apps/files/js/filelist.js:
	 * rootName faellt auf t('files','All files') zurueck, weil die
	 * oeffentliche FileList keinen eigenen appName bekommt (public.js
	 * uebergibt nur id: 'files.public').
	 *
	 * Die Vorlage kennt den richtigen Namen laengst: ShareController setzt
	 * $_['filename'] auf den Namen des freigegebenen Knotens, und public.php
	 * legt ihn als verstecktes Feld #filename ab. changeDirectory rendert die
	 * Brotkrume danach ohnehin neu - ein zweites render() ist nicht noetig.
	 *
	 * BEWUSST KEIN zweiter Titel daneben: auf der Wurzel eines Freigabelinks
	 * hat die Brotkrume genau EINEN Krumen, und der traegt schon den
	 * Ordnernamen. Ein Kartentitel waere derselbe Text zweimal. */
	function brotkrumeBenennen(fileList) {
		var feld = document.getElementById('filename');
		var name = feld && feld.value ? feld.value : '';
		if (name && fileList.breadcrumb) {
			fileList.breadcrumb.rootName = name;
		}
	}

	/* ------------------------------------------------------------------
	 * 2. Die Beschriftung des "Neu"-Knopfs
	 * ------------------------------------------------------------------
	 * filelist.js haengt das Wort in eine <span class="hidden-visually">.
	 * Die alte Design-Ebene hob dieses Versteck mit acht !important wieder
	 * auf (owncloud-online-modern.css) - geloescht statt ueberschrieben: hier
	 * verliert die Spanne schlicht ihre Klasse. Der Text bleibt derselbe, er
	 * kommt weiter aus t('files','New'). */
	function knopfBeschriften() {
		var span = document.querySelector('#controls .actions.creatable .button.new .hidden-visually');
		if (span) {
			span.classList.remove('hidden-visually');
			span.classList.add('oco-btn-label');
		}
	}

	/* ------------------------------------------------------------------
	 * 3. Kartenkopf: Zaehler und Hinweischip
	 * ------------------------------------------------------------------ */
	function kartenkopf() {
		var controls = document.getElementById('controls');
		if (!controls) {
			return;
		}
		var krume = controls.querySelector('.breadcrumb');
		var zaehler = el('span', 'oco-card-count');
		if (krume && krume.nextSibling) {
			controls.insertBefore(zaehler, krume.nextSibling);
		} else {
			controls.appendChild(zaehler);
		}

		var chip = null;
		var chipSetzen = function () {
			if (darfAnlegen()) {
				if (!chip) {
					chip = el('span', 'oco-hint-chip');
					chip.appendChild(symbol('actions/upload.svg', 'oco-chip-icon'));
					chip.appendChild(el('span', null, t('core', 'Drag files here to upload')));
					var behaelter = controls.querySelector('.actions.creatable');
					if (behaelter) {
						controls.insertBefore(chip, behaelter);
					} else {
						controls.appendChild(chip);
					}
				}
			} else if (chip) {
				// Entfernen, nicht verstecken.
				chip.remove();
				chip = null;
			}
		};
		chipSetzen();

		// Der Kern schaltet .hidden am Behaelter, wenn sich das Anlege-Recht
		// aendert (FileList.setDirectoryPermissions beim Ordnerwechsel).
		var behaelter = controls.querySelector('.actions.creatable');
		if (behaelter && typeof MutationObserver === 'function') {
			new MutationObserver(chipSetzen).observe(behaelter,
				{ attributes: true, attributeFilter: ['class'] });
		}

		var liste = document.getElementById('fileList');
		var zaehlerFuellen = function () {
			var zeilen = liste ? liste.querySelectorAll('tr[data-file]').length : 0;
			zaehler.textContent = zeilen > 0
				? '· ' + n('core', '%n entry', '%n entries', zeilen)
				: '';
		};
		zaehlerFuellen();
		// Beobachtet wird die Liste selbst, nicht ein Ereignis der App: das
		// 'updated' der FileList feuert nur beim vollstaendigen Neuaufbau
		// (setFiles), nicht beim Einfuegen einer einzelnen Zeile. Nach einem
		// Upload oder einem Loeschen stuende der Zaehler sonst still. Die
		// Beobachtung haengt am bleibenden Knoten und ueberlebt jeden
		// Ordnerwechsel.
		if (liste && typeof MutationObserver === 'function') {
			new MutationObserver(zaehlerFuellen).observe(liste, { childList: true });
		}
	}

	/* ------------------------------------------------------------------
	 * 4. Das Neu-Menue rechtsbuendig unter die Knopfkante
	 * ------------------------------------------------------------------
	 * apps/files/css/files.css richtet das Menue mit margin-left: -56px und
	 * margin-top: 25px auf die alte Werkzeugleiste aus. Gemessen stand es
	 * damit bei x = -51, also links ausserhalb des Fensters. Dasselbe Rezept
	 * wie in core/js/owncloud-online-shell.js: nach dem Klick per
	 * setTimeout(…, 0) nachfassen, wenn showAt das Menue gesetzt hat. */
	function menueAusrichten() {
		var knopf = document.querySelector('#controls .actions.creatable .button.new');
		if (!knopf) {
			return;
		}
		knopf.addEventListener('click', function () {
			window.setTimeout(function () {
				var menue = document.querySelector('.newFileMenu');
				if (!menue || menue.classList.contains('hidden')) {
					return;
				}
				var k = knopf.getBoundingClientRect();
				menue.style.margin = '0';
				menue.style.left = 'auto';
				menue.style.right = Math.round(
					document.documentElement.clientWidth - k.right) + 'px';
				menue.style.top = Math.round(k.bottom + 6) + 'px';
			}, 0);
		});
	}

	/* ------------------------------------------------------------------
	 * 5. Die Ziehflaeche
	 * ------------------------------------------------------------------
	 * Uebernommen aus core/js/owncloud-online-screens.js (S.dropZone), das
	 * auf dieser Seite nicht ankommt - TemplateLayout::dropShellScripts()
	 * entfernt screens.js fuer jedes renderAs ausser 'user'. Drei
	 * Anpassungen: Horcher an #content statt #app-content (das ist auch der
	 * dropZone der Uploader-Instanz), Ueberlagerung am Elternknoten der
	 * Tabelle (= #preview), Ziel des Ablegens aus der uebergebenen Liste.
	 *
	 * ALLE VIER SCHUTZMASSNAHMEN des Fixes vom 27.08. sind mitgenommen; die
	 * Flaeche ist hier schon einmal haengengeblieben:
	 *  - Wiedereintrittssperre am bleibenden Knoten (sonst stapeln sich die
	 *    Ueberlagerungen - gemessen waren es zwoelf),
	 *  - Entfernen statt hidden-Attribut (das wirkt nur ueber die
	 *    Browservorgabe [hidden]{display:none} und verliert gegen eine
	 *    Autorenregel display:flex),
	 *  - dragleave ueber relatedTarget/contains statt Tiefenzaehler (der
	 *    zaehlte bei dragenter nur Dateizuege hoch, bei dragleave aber jedes
	 *    Ereignis herunter),
	 *  - window-dragend als Sicherheitsnetz fuer den abgebrochenen Zug.
	 *
	 * Am Ablegen selbst wird nichts geaendert: kein preventDefault, kein
	 * stopPropagation. Der Upload gehoert der App (jquery.fileupload). */
	function ziehflaeche(fileList) {
		var inhalt = document.getElementById('content');
		if (!inhalt || inhalt.__ocoZiehen) {
			return;
		}
		inhalt.__ocoZiehen = true;

		var overlay = null;

		// Die Tabelle bei jedem Zugriff frisch lesen: in der Closure
		// festgehalten zeigte sie nach einem Neuaufbau auf einen abgehaengten
		// Knoten - nicht null, also faellt es nicht auf.
		var tabelle = function () {
			return document.getElementById('filestable');
		};

		var aufraeumen = function () {
			if (overlay) {
				overlay.remove();
				overlay = null;
			}
			var liste = tabelle();
			if (liste) {
				liste.classList.remove('oco-dragover');
			}
		};

		var ziel = function () {
			var pfad = (fileList && typeof fileList.getCurrentDirectory === 'function')
				? fileList.getCurrentDirectory() : '/';
			// Auf der Wurzel der Freigabe liefert getCurrentDirectory '/', und
			// dann stand da woertlich "Loslassen, um nach / hochzuladen". Der
			// Empfaenger kennt keinen Pfad, nur den Namen der Freigabe - genau
			// den nennt auch die Brotkrume darueber.
			if (pfad === '/' || pfad === '') {
				var feld = document.getElementById('filename');
				pfad = (feld && feld.value) ? feld.value : pfad;
			}
			// escape:false ist Absicht: t() maskiert Platzhalterwerte, die
			// Senke hier ist aber textContent. Ohne das stuende ein Ordner
			// "Mueller & Co" woertlich als "Mueller &amp; Co" da. Die Signatur
			// ist translate(app, text, vars, count, options) - das undefined
			// fuer count ist deshalb Pflicht.
			return t('core', 'Release to upload to {folder}', { folder: pfad },
				undefined, { escape: false });
		};

		var overlayZeigen = function () {
			var liste = tabelle();
			if (!liste || !liste.parentElement) {
				return null;
			}
			liste.classList.add('oco-dragover');
			// isConnected faengt den Fall ab, dass ein Neuaufbau mitten im Zug
			// den Behaelter geleert hat.
			if (overlay && overlay.isConnected) {
				return overlay;
			}
			overlay = el('div', 'oco-drop-overlay');
			var kachel = el('div', 'oco-drop-tile');
			kachel.appendChild(symbol('actions/upload.svg', 'oco-icon'));
			overlay.appendChild(kachel);
			overlay.appendChild(el('div', 'oco-drop-title', t('core', 'Drop to upload')));
			overlay.appendChild(el('div', 'oco-drop-sub', ziel()));
			liste.parentElement.appendChild(overlay);
			return overlay;
		};

		var hatDateien = function (e) {
			var dt = e.dataTransfer;
			if (!dt) { return false; }
			var typen = dt.types || [];
			for (var i = 0; i < typen.length; i++) {
				if (typen[i] === 'Files') { return true; }
			}
			return false;
		};

		inhalt.addEventListener('dragenter', function (e) {
			if (!hatDateien(e)) {
				return;
			}
			// Das Gatter: ein laufender Zug in einem Ordner ohne Anlege-Recht
			// verliert seine Ueberlagerung sofort.
			if (!darfAnlegen()) {
				aufraeumen();
				return;
			}
			overlayZeigen();
		});

		inhalt.addEventListener('dragleave', function (e) {
			// Gefragt ist nur eines: hat der Zeiger den Inhaltsbereich
			// verlassen? relatedTarget nennt das Element, das er nun betritt;
			// null heisst "aus dem Fenster hinaus". Ein Wechsel von Zeile zu
			// Zeile innerhalb der Liste raeumt nicht auf.
			if (e.relatedTarget === null || !inhalt.contains(e.relatedTarget)) {
				aufraeumen();
			}
		});

		inhalt.addEventListener('drop', aufraeumen);
		window.addEventListener('dragend', aufraeumen);
		// Escape bricht den Zug ab, ohne dass ein dragleave kommt.
		document.addEventListener('keydown', function (e) {
			if (e.key === 'Escape') { aufraeumen(); }
		});
	}

	OC.Plugins.register('OCA.Sharing.PublicFileList', {
		attach: function (fileList) {
			if (!fileList) {
				return;
			}
			brotkrumeBenennen(fileList);
			knopfBeschriften();
			kartenkopf();
			menueAusrichten();
			ziehflaeche(fileList);
		}
	});
}());
