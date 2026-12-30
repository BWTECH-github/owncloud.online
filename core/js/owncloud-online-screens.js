/**
 * owncloud.online — die Screens des Redesigns
 *
 * Der Entwurf zeigt Bauteile, die die Apps nicht mitbringen: den Kartenkopf
 * ueber der Dateiliste, die dunkle Auswahlleiste, die Knoepfe im Leerzustand,
 * den Ziehzustand, das Upload-Panel, den Hinweis im Papierkorb und den
 * Segmentschalter im Detailpanel.
 *
 * Sie werden hier zusaetzlich eingesetzt und bedienen die vorhandenen
 * Bedienelemente der Apps. An den Apps selbst wird nichts geaendert - faellt
 * dieses Skript aus, bleibt die Oberflaeche vollstaendig bedienbar.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
(function () {
	'use strict';

	var S = {};

	// Letzte Eingabeart. Die Detailleiste „fängt“ einen verlorenen Fokus nur
	// für die Tastatur ein (siehe einfangen unten). Öffnet sie sich beim Laden
	// der Seite von selbst (angeheftet) oder nach einem Mausklick, bleibt der
	// Fokus, wo er war - vorher stand dann ein Rahmen um ihre Überschrift.
	S.letzteEingabeTastatur = false;
	document.addEventListener('keydown', function () {
		S.letzteEingabeTastatur = true;
	}, true);
	document.addEventListener('pointerdown', function () {
		S.letzteEingabeTastatur = false;
	}, true);

	/** Kurzform fuer ein Bild aus core/img mit Deckkraft nach dem Entwurf. */
	function symbol(pfad, klasse) {
		var bild = document.createElement('img');
		bild.alt = '';
		bild.className = 'oco-icon ' + (klasse || 'oco-icon--action');
		bild.src = OC.imagePath('core', pfad);
		return bild;
	}

	/**
	 * Haengt einen Beobachter genau einmal je Element an.
	 *
	 * start() laeuft bei jeder Aenderung an der Dateiliste erneut - bei jedem
	 * Verzeichniswechsel, bei jeder nachgeladenen Zeilenseite. Ohne diese
	 * Sperre kam pro Durchlauf ein weiterer Beobachter dazu, der wiederum bei
	 * jeder Aenderung mitlief. Gemessen waren es nach fuenf Ansichtswechseln
	 * 256 zusaetzliche Beobachter.
	 */
	function beobachteEinmal(ziel, schluessel, rueckruf, optionen) {
		if (!ziel || typeof MutationObserver === 'undefined' || ziel[schluessel]) {
			return null;
		}
		ziel[schluessel] = true;
		var beobachter = new MutationObserver(rueckruf);
		beobachter.observe(ziel, optionen);
		return beobachter;
	}

	function el(tag, klasse, text) {
		var n = document.createElement(tag);
		if (klasse) {
			n.className = klasse;
		}
		if (text !== undefined) {
			n.textContent = text;
		}
		return n;
	}

	/**
	 * Darf in der laufenden Ansicht hochgeladen und angelegt werden?
	 *
	 * Die Antwort führt die Schale (owncloud-online-shell.js, darfAnlegen) -
	 * hier wird sie nur abgeholt. Drei Anzeigen hängen daran: der Zieh-Hinweis
	 * in der Kartenkopfzeile, die Ziehfläche samt Überlagerung und die Knöpfe
	 * im Leerzustand. Vorher beantwortete jede die Frage selbst oder gar
	 * nicht - deshalb bot der Papierkorb das Ablegen an.
	 *
	 * Fehlt die Schale wider Erwarten, gilt "nein": lieber kein Versprechen
	 * als ein wirkungsloses.
	 *
	 * @return {boolean}
	 */
	function darfAnlegen() {
		return !!(window.OCO && typeof OCO.darfAnlegen === 'function' && OCO.darfAnlegen());
	}

	/**
	 * Der Ansichtsbehaelter - aber nur, wenn er gerade die genannte Ansicht
	 * traegt.
	 *
	 * Die Dateien-App rendert EINEN Behaelter; welche Ansicht darin steht,
	 * sagt data-view. Frueher hatte jede Ansicht ihren eigenen Behaelter mit
	 * eigener Kennung (#app-content-trashbin), und alle standen gleichzeitig
	 * im Dokument.
	 *
	 * @param {String} kennung Kennung des Navigationseintrags
	 * @return {Element|null}
	 */
	function ansichtsBehaelter(kennung) {
		var behaelter = document.getElementById('app-content-view');
		if (!behaelter || behaelter.getAttribute('data-view') !== kennung) {
			return null;
		}
		return behaelter;
	}

	/* ======================================================================
	 * 1. Kartenkopf ueber der Dateiliste
	 * ==================================================================== */

	/**
	 * Der Kopf traegt den Namen der Ansicht, die Anzahl der Eintraege und den
	 * gestrichelten Hinweis zum Ziehen. Die Anzahl steht in der
	 * Zusammenfassung am Fuss der Liste - von dort wird sie gelesen, damit sie
	 * nicht zweimal gezaehlt wird.
	 */
	/**
	 * Gibt der Dateitabelle die Auszeichnung, die eine Tabelle braucht.
	 *
	 * Ohne scope raet die Sprachausgabe, zu welcher Spalte eine Zelle gehoert;
	 * ohne aria-sort weiss niemand, wonach gerade sortiert ist; ohne Namen
	 * heisst sie schlicht "Tabelle". Alle drei kommen von der App nicht mit.
	 */
	S.tableSemantics = function () {
		var tabelle = document.querySelector('#app-content table#filestable');
		if (!tabelle) {
			return;
		}

		if (!tabelle.getAttribute('aria-label')) {
			var titel = document.querySelector('.oco-card-title, .oco-title');
			tabelle.setAttribute('aria-label',
				(titel && titel.textContent.trim()) || t('files', 'Files'));
		}

		var koepfe = tabelle.querySelectorAll('thead th');
		for (var i = 0; i < koepfe.length; i++) {
			if (!koepfe[i].getAttribute('scope')) {
				koepfe[i].setAttribute('scope', 'col');
			}

			// Sortierbar ist ein Kopf, der einen Sortierknopf traegt. Die App
			// markiert die laufende Sortierung an ihm mit .sort-indicator.
			var knopf = koepfe[i].querySelector('[data-sort]');
			if (!knopf) {
				koepfe[i].removeAttribute('aria-sort');
				continue;
			}

			// Der Sortierkopf ist im Kern ein <a> ohne href: anklickbar, aber
			// nicht fokussierbar und ohne Rolle. Sortieren war damit nur mit
			// der Maus moeglich.
			//
			// Ein echtes <button> waere die sauberere Bauart, kostet hier aber
			// sechzehn geteilte Regeln aus apps.css und den Sortierschluessel,
			// den die App am Anker fuehrt. Rolle, Fokusreihenfolge und
			// Tastenbedienung erreichen dasselbe, ohne die App anzufassen.
			if (knopf.tagName === 'A' && !knopf.getAttribute('href')
				&& !knopf.__ocoTastatur) {
				knopf.__ocoTastatur = true;
				knopf.setAttribute('role', 'button');
				knopf.setAttribute('tabindex', '0');
				// Eigene Tastenbehandlung (auch fuer die Eingabetaste, die ein
				// Anker ohne href nicht kennt) - der zentrale Handler der
				// Schale laesst dieses Element deshalb in Ruhe.
				knopf.setAttribute('data-oco-taste', '1');
				knopf.addEventListener('keydown', function (ereignis) {
					if (ereignis.key !== 'Enter' && ereignis.key !== ' '
						&& ereignis.key !== 'Spacebar') {
						return;
					}
					ereignis.preventDefault();
					this.click();
				});
			}
			var anzeiger = knopf.querySelector('.sort-indicator');
			var aktiv = anzeiger && !anzeiger.classList.contains('hidden');
			if (!aktiv) {
				koepfe[i].setAttribute('aria-sort', 'none');
			} else {
				koepfe[i].setAttribute('aria-sort',
					anzeiger.classList.contains('icon-triangle-n') ? 'ascending' : 'descending');
			}
		}
	};

	/**
	 * Meldet Aufklappknoepfe als solche an.
	 *
	 * Der Knopf „Neu“ der Seitenleiste oeffnet das Neu-Menue - ohne
	 * aria-haspopup kuendigt ihn die Sprachausgabe als gewoehnliche
	 * Schaltflaeche an, und ohne aria-expanded bleibt offen, ob das Menue
	 * gerade offen steht.
	 */
	S.menuButtons = function () {
		var knopf = document.getElementById('oco-upload-button');
		// Start und Dateien öffnen dasselbe Menü (apps/files/js/neu.js).
		if (!knopf) {
			return;
		}
		knopf.setAttribute('aria-haspopup', 'menu');
		if (!knopf.getAttribute('aria-expanded')) {
			knopf.setAttribute('aria-expanded', 'false');
		}
		if (knopf.__ocoMenuWatch || typeof MutationObserver === 'undefined') {
			return;
		}
		knopf.__ocoMenuWatch = true;

		// Entprellt: der Rueckruf lief vorher bei jeder Mutation der ganzen
		// Seite sofort - auch bei jedem Fortschritts-Tick eines Uploads.
		var geplant = false;
		var anstossen = function () {
			if (geplant) {
				return;
			}
			geplant = true;
			if (typeof window.requestAnimationFrame === 'function') {
				window.requestAnimationFrame(pflegen);
			} else {
				window.setTimeout(pflegen, 50);
			}
		};

		var pflegen = function () {
			geplant = false;
			// Es kann mehrere geben: je Liste eines und eines für den
			// Stammordner (neu.js). Offen ist der Knopf, wenn eines sichtbar ist.
			var menues = document.querySelectorAll('.newFileMenu, #new .popovermenu');
			var offen = false;
			Array.prototype.forEach.call(menues, function (menue) {
				// Die Klasse allein reicht nicht: geoeffnet wird ueber
				// removeClass('hidden') + OC.showMenu (core/js/js.js),
				// geschlossen aber ueber OC.hideMenus() -> jQuery slideUp().
				// slideUp setzt am Ende nur inline style="display:none" und
				// fasst keine Klasse an - die Klasse 'hidden' kaeme nie zurueck.
				// getClientRects() ist leer bei display:none (Klasse, Inline-Stil,
				// hidden-Attribut, verborgener Vorfahr) - anders als offsetParent
				// auch bei position:fixed richtig, und neu.js legt das Menü fest
				// ins Fenster. Gelesen nur im entprellten Rueckruf.
				if (menue.getClientRects().length > 0) {
					offen = true;
				}
				// Der Beobachter geht an den Menueknoten selbst statt an die
				// ganze Seite. Er wird hier gesetzt, weil die Dateien-App ihr
				// Menue erst beim ersten Klick baut und beim Ansichtswechsel
				// verwirft - der Knoten von eben ist spaeter ein anderer.
				beobachteEinmal(menue, '__ocoMenuKnoten', anstossen, {
					attributes: true,
					attributeFilter: ['class', 'style', 'hidden'],
				});
			});
			knopf.setAttribute('aria-expanded', offen ? 'true' : 'false');
		};
		pflegen();
		// Nur die direkten Kinder von <body>, ohne subtree und ohne Attribute:
		// genau dort haengt die Dateien-App ihr Menue ein
		// (apps/files/js/filelist.js). Das feuert ein paar Mal je Sitzung
		// statt bei jeder Aenderung irgendwo im Dokument.
		beobachteEinmal(document.body, '__ocoMenuBody', anstossen, {
			childList: true,
		});
	};

	/**
	 * Trägt Zeilenbezug und Zustand in die Vorlese-Namen der Dateizeilen.
	 * Nur aria-Attribute; Markup und Abläufe bleiben unberührt.
	 *
	 * Drei Lücken aus dem Tab-Protokoll (echter Tab-Weg, Auftrag C):
	 * - Der Zeilenlink las Dateiname, Statuschip und Aktionsleiste als ein
	 *   Wort vor ("funktionstest.txtGeteilt GeteiltAktionen") - die
	 *   Aktionen stehen im Kern-Markup mit IM Anker.
	 * - "Aktionen" und "Teilen" sagten nicht, zu WELCHER Zeile sie
	 *   gehören - bei zwanzig Zeilen sind das zwanzig gleiche Halte.
	 * - Der Stern nannte nur den Zustand ("Favorit"/"Favorisiert"), nicht
	 *   die Zeile, und meldete sich nicht als Umschalter.
	 */
	S.rowActionNames = function () {
		var zeilen = document.querySelectorAll('#fileList > tr');
		for (var i = 0; i < zeilen.length; i++) {
			var tr = zeilen[i];
			// Der ANZEIGE-Name aus der Namensspanne, nicht data-file: im
			// Papierkorb trägt data-file das technische Suffix
			// (".d1787767340"), das niemand vorgelesen bekommen soll.
			var innen = tr.querySelector('.innernametext');
			var endung = tr.querySelector('.nametext .extension');
			var name = ((innen ? innen.textContent : '')
				+ (endung ? endung.textContent : '')).replace(/\s+/g, ' ').trim();
			if (!name) {
				name = tr.getAttribute('data-file') || '';
			}
			if (!name) {
				continue;
			}

			// Zeilenlink: nur Dateiname und Status - nicht die Aktionsleiste,
			// die im selben Anker steht und den Namen sonst zu einem
			// Bandwurm verkettet.
			var link = tr.querySelector('td.filename a.name');
			if (link) {
				// Alle Statusmarken der Zeile: Freigabezustand (counters.js)
				// und Zustand eines externen Speichers
				// (apps/files_external/js/statusmanager.js).
				var chips = tr.querySelectorAll('.oco-status-chip, .oco-extstatus');
				var teile = [];
				for (var c = 0; c < chips.length; c++) {
					var chipText = chips[c].getAttribute('aria-label')
						|| chips[c].textContent.replace(/\s+/g, ' ').trim();
					if (chipText) {
						teile.push(chipText);
					}
				}
				var status = teile.join(', ');
				var linkSoll = status ? name + ', ' + status : name;
				if (link.getAttribute('aria-label') !== linkSoll) {
					link.setAttribute('aria-label', linkSoll);
				}
			}

			// Auswahl-Kästchen: "Auswählen: <Dateiname>" statt zwanzigmal
			// wortgleich "Auswählen".
			var kasten = tr.querySelector('td.filename .selectCheckBox');
			if (kasten) {
				var altLabel = kasten.labels && kasten.labels[0]
					? kasten.labels[0].textContent.replace(/\s+/g, ' ').trim() : '';
				var kastenSoll = (altLabel || t('files', 'Select')) + ': ' + name;
				if (kasten.getAttribute('aria-label') !== kastenSoll) {
					kasten.setAttribute('aria-label', kastenSoll);
				}
			}

			// Zeilenmenü: "Aktionen: <Dateiname>".
			var menue = tr.querySelector('.fileactions .action-menu');
			if (menue) {
				var menueSoll = t('files', 'Actions') + ': ' + name;
				if (menue.getAttribute('aria-label') !== menueSoll) {
					menue.setAttribute('aria-label', menueSoll);
				}
			}

			// Teilen-/Geteilt-, Wiederherstellen- und bei einer ausstehenden
			// Freigabe Annehmen/Ablehnen: der Kern pflegt den Wortlaut (auch
			// "Geteilt mit ..."), hier kommt nur die Zeile dazu. Der Name muss
			// am Anker stehen - unter 769 Pixeln blendet mobile.css den Text
			// der Aktionen mit display:none aus, und Annehmen/Ablehnen standen
			// dort ganz ohne Namen da.
			var aktionen = tr.querySelectorAll('.fileactions .action-share, .fileactions .action-restore, '
				+ '.fileactions .action-accept, .fileactions .action-reject');
			for (var k = 0; k < aktionen.length; k++) {
				var wort = (aktionen[k].textContent || '').replace(/\s+/g, ' ').trim();
				if (!wort) {
					continue;
				}
				var aktionSoll = wort + ': ' + name;
				if (aktionen[k].getAttribute('aria-label') !== aktionSoll) {
					aktionen[k].setAttribute('aria-label', aktionSoll);
				}
			}

			// Stern: Umschalter mit Zustand. Der Wortlaut "Favorit" kommt
			// aus dem Bestand (tagsplugin.js), aria-pressed sagt gesetzt/
			// nicht gesetzt an - so braucht es keine neuen Textschlüssel.
			var stern = tr.querySelector('td.filename .action-favorite');
			if (stern) {
				stern.setAttribute('role', 'button');
				stern.setAttribute('aria-pressed',
					stern.querySelector('.icon-starred') ? 'true' : 'false');
				var sternSoll = t('files', 'Favorite') + ': ' + name;
				if (stern.getAttribute('aria-label') !== sternSoll) {
					stern.setAttribute('aria-label', sternSoll);
				}
			}
		}

		// Die Leertaste fuer Anker mit role="button" liefert die Schale
		// zentral (OCO.wireButtonAnchors) - fuer den Stern der Liste ebenso
		// wie fuer den der Detailleiste. Ein zweiter Handler hier wuerde
		// denselben Klick ein zweites Mal ausloesen und den Stern sofort
		// wieder zuruecksetzen.
	};

	/**
	 * Meldet den Speicherbalken der Seitenleiste als Fortschrittsanzeige.
	 *
	 * Das Gerüst (owncloud-online-shell.js, fillQuota) füllt Text und
	 * Balkenbreite, trägt aber keine Rolle ein - für die Sprachausgabe
	 * war der Balken ein leeres div. Hier nur aria; die Werte kommen aus
	 * dem sichtbaren Prozenttext, ein Beobachter zieht sie nach, wenn
	 * fillQuota (asynchron über WebDAV) sie schreibt.
	 */
	S.quotaBarAria = function () {
		var kasten = document.getElementById('oco-quota');
		if (!kasten) {
			return;
		}
		var pflegen = function () {
			var balken = kasten.querySelector('.oco-quota-bar');
			if (!balken) {
				return;
			}
			var prozentEl = kasten.querySelector('.oco-quota-percent');
			var titelEl = kasten.querySelector('.oco-quota-title');
			var textEl = kasten.querySelector('.oco-quota-text');
			var prozent = prozentEl ? parseInt(prozentEl.textContent, 10) : NaN;
			if (isNaN(prozent)) {
				// Ohne Kontingent gibt es keinen Anteil - dann ist der Balken
				// reine Zier, die Zahlen stehen im sichtbaren Text daneben.
				balken.setAttribute('aria-hidden', 'true');
				balken.removeAttribute('role');
				return;
			}
			balken.removeAttribute('aria-hidden');
			balken.setAttribute('role', 'progressbar');
			balken.setAttribute('aria-valuemin', '0');
			balken.setAttribute('aria-valuemax', '100');
			balken.setAttribute('aria-valuenow', String(prozent));
			if (textEl && textEl.textContent.trim()) {
				balken.setAttribute('aria-valuetext', textEl.textContent.trim());
			}
			if (titelEl && titelEl.textContent.trim()) {
				balken.setAttribute('aria-label', titelEl.textContent.trim());
			}
		};
		pflegen();
		beobachteEinmal(kasten, '__ocoQuotaAria', pflegen, {
			childList: true, subtree: true, characterData: true,
		});
	};

	/**
	 * Nimmt das unsichtbare Hochlade-Feld des Profilbilds aus dem Tab-Weg.
	 * Es ist 0 mal 0 Pixel groß (hiddenuploadfield) - der Tab-Halt landete
	 * im Nichts (Tab-Protokoll, Einstellungen). Der Knopf "Wähle aus
	 * Dateien" und der Skript-Klick auf das Feld funktionieren mit
	 * tabindex="-1" unverändert.
	 */
	S.hiddenUploadTabstop = function () {
		var felder = document.querySelectorAll('input.hiddenuploadfield');
		for (var i = 0; i < felder.length; i++) {
			if (felder[i].getAttribute('tabindex') !== '-1') {
				felder[i].setAttribute('tabindex', '-1');
			}
		}
	};

	S.listHead = function () {
		var tabelle = document.querySelector('#app-content table#filestable');
		if (!tabelle) {
			return;
		}
		var eltern = tabelle.parentElement;
		var kopf = eltern.querySelector(':scope > .oco-list-head');
		if (!kopf) {
			kopf = el('div', 'oco-list-head');
			kopf.appendChild(el('span', 'oco-card-title'));
			kopf.appendChild(el('span', 'oco-card-count'));
			eltern.insertBefore(kopf, tabelle);
		}

		// Der Hinweis verspricht Hochladen per Ziehen. Das Versprechen gilt
		// nur, wo die Ansicht das Anlegen anbietet - im Papierkorb, in den
		// Freigaben, bei Favoriten und Tags sowie in Ordnern ohne
		// Schreibrecht bliebe es wirkungslos. Er wird dort deshalb gar nicht
		// erst gebaut und wieder entfernt, wenn das Recht wegfällt. Vorher
		// stand er überall im Baum und wurde per CSS ausgeblendet.
		var hinweis = kopf.querySelector('.oco-hint-chip');
		if (darfAnlegen()) {
			if (!hinweis) {
				kopf.appendChild(el('span', 'oco-hint-chip', t('core', 'Drag files here to upload')));
			}
		} else if (hinweis) {
			hinweis.remove();
		}

		var titel = kopf.querySelector('.oco-card-title');
		var zahl = kopf.querySelector('.oco-card-count');

		// Auch hier gilt: nur schreiben, wenn sich etwas geaendert hat. Sonst
		// loest jede Schreiboperation den Beobachter aus, der die naechste
		// ausloest. Der Vergleichswert haengt am Kopf, nicht an diesem Aufruf:
		// start() ruft listHead bei jeder Aenderung im Inhalt neu auf, ein
		// frischer Vergleichswert schrieb dann jedes Mal - Firefox meldet auch
		// gleichen Text als Aenderung, und die Schleife kam nie zur Ruhe.
		var aktualisieren = function () {
			// Name der Ansicht: der aktive Eintrag der Seitenleiste. Ohne den
			// Zaehler - owncloud-online-counters.js haengt ihn als Kindelement
			// in denselben Anker, und textContent liest ihn mit. Im Kartenkopf
			// stuende sonst "Favoriten1212 Eintraege · 12 Eintraege".
			var aktiv = document.querySelector('#oco-appnav-slot #app-navigation li.active > a, #oco-appnav-slot #app-navigation li > a.active');
			var name = aktiv ? S.ansichtsName(aktiv) : t('core', 'All files');

			// In einem Unterordner nennt die Karte den Ordner, nicht die
			// Ansicht.
			//
			// Hier stand nur der Name des aktiven Eintrags der Seitenleiste -
			// und der heisst in jeder Tiefe "Alle Dateien". Die Brotkrume
			// darueber zeigte "Alle Dateien / jd Ordner Zwei / jd
			// Unterordner", der Fenstertitel nannte den Ordner ebenfalls, und
			// nur die Ueberschrift der Karte behauptete weiter, man stehe in
			// der Wurzel.
			var listeJetzt = S.laufendeListe();
			if (listeJetzt && typeof listeJetzt.getCurrentDirectory === 'function') {
				var ordner = listeJetzt.getCurrentDirectory() || '/';
				if (ordner !== '/' && ordner !== '') {
					name = OC.basename(ordner);
				}
			}

			// Anzahl: der Entwurf zeigt "· 24 Eintraege". Gemeint sind die
			// Eintraege der Ansicht, nicht die gerade gerenderten Zeilen. Die
			// Liste blaettert nach (pageSize), es stehen anfangs nur etwa
			// sechzehn im Dokument - gezaehlt wurden bisher genau die, und die
			// Zahl wanderte beim Rollen mit: bei 250 Dateien erst "16", dann
			// "250", waehrend die Zusammenfassung am Fuss von Anfang an 250
			// sagte. Die Zahl des Modells hinterlegt apps/files/js/filesummary.js
			// an seiner eigenen Zeile; bei gesetztem Filter ist es die Zahl der
			// Treffer. Die Zahl der versteckten Dateien bleibt aussen vor - die
			// gehoert an den Fuss der Liste, nicht in den Kartenkopf.
			var fuss = document.querySelector('#app-content table#filestable .summary');
			var gesamt = fuss ? parseInt(fuss.getAttribute('data-gesamt'), 10) : NaN;
			var zeilen = Number.isNaN(gesamt)
				? document.querySelectorAll(
					'#app-content table#filestable tbody tr:not(.summary):not(.hidden)'
				).length
				: gesamt;

			// Waehrend des Ladens gilt die alte Zahl nicht mehr: der Kopf nennt
			// schon den neuen Ordner, die Zahl kommt erst mit seinen Zeilen.
			if (eltern.getAttribute('aria-busy') === 'true') {
				zeilen = 0;
			}

			var jetzt = name + '|' + zeilen;
			if (jetzt === kopf.__ocoStand) {
				return;
			}
			kopf.__ocoStand = jetzt;

			titel.textContent = name;
			zahl.textContent = zeilen
				? '· ' + n('core', '%n entry', '%n entries', zeilen)
				: '';
		};

		// Laden einer Ansicht: die Liste meldet sich beschaeftigt (aria-busy an
		// der Karte, die Maske steht in ihr, owncloud-online-screens.css), und
		// der Kopf leert die Zahl. Einmal am Prototyp - alle Ansichtslisten
		// erben showMask/hideMask.
		var Liste = window.OCA && OCA.Files && OCA.Files.FileList;
		if (Liste && Liste.prototype.showMask && !Liste.prototype.__ocoLadeKopf) {
			Liste.prototype.__ocoLadeKopf = true;
			var zeigen = Liste.prototype.showMask;
			var verbergen = Liste.prototype.hideMask;
			Liste.prototype.showMask = function () {
				var r = zeigen.apply(this, arguments);
				if (this.$el && this.$el[0]) {
					this.$el[0].setAttribute('aria-busy', 'true');
					if (typeof S._listHeadUpdate === 'function') {
						S._listHeadUpdate();
					}
				}
				return r;
			};
			Liste.prototype.hideMask = function () {
				// Die Zahl schreibt danach der Beobachter der Tabelle, sobald die
				// neuen Zeilen stehen - hier waere sie noch die alte.
				var r = verbergen.apply(this, arguments);
				if (this.$el && this.$el[0]) {
					this.$el[0].removeAttribute('aria-busy');
				}
				return r;
			};
		}

		aktualisieren();
		if (typeof MutationObserver !== 'undefined') {
			// Beobachtet wird die ganze Tabelle, nicht nur ihr Rumpf: die Zahl
			// des Modells steht als Merkmal an der Zusammenfassungszeile, und
			// die haengt im tfoot. Ein Beobachter auf dem tbody bekaeme davon
			// nichts mit.
			beobachteEinmal(tabelle, '__ocoKopfWatch', aktualisieren,
				{ childList: true, subtree: true, attributes: true,
					attributeFilter: ['data-gesamt'] });
		}
		S._listHeadUpdate = aktualisieren;

		// Die Spaltenzeile klebt unter dem Kartenkopf. Wie weit unten, sagt
		// core/css/owncloud-online-screens.css ueber --oco-listenkopf-hoehe -
		// bis hierher war das ein Versprechen ohne Deckung: den Kennwert setzte
		// niemand, und die Regel fiel auf ihren Ersatzwert von 56 Pixeln
		// zurueck. Der Kopf misst 57, in schmalen Fenstern mit umgebrochenem
		// Titel deutlich mehr - dann verschwaende die Spaltenzeile teilweise
		// unter ihm.
		//
		// Gesetzt wird der Wert an der Wurzel, damit ihn jede Regel erreicht,
		// und er wird nachgefuehrt, wenn sich die Kopfhoehe aendert.
		var kennwertSetzen = function (name, wert) {
			if (document.documentElement.style.getPropertyValue(name) !== wert + 'px') {
				document.documentElement.style.setProperty(name, wert + 'px');
			}
		};
		var kopfhoeheMelden = function () {
			// Abgerundet, nie aufgerundet: Bei Zoom und krummer Höhe (61,6 Pixel)
			// ergab Math.round 62 - die Spaltenzeile klebte einen halben Pixel
			// unter dem Kartenkopf, und durch den Spalt sah man beim Rollen die
			// Zeilen vorbeiziehen (Rückmeldung 04.12.2026). So liegt sie höchstens
			// einen Bruchteil darunter, und der Kartenkopf (z-index 60) deckt.
			var hoehe = Math.floor(kopf.getBoundingClientRect().height);
			if (!hoehe) {
				return;
			}
			kennwertSetzen('--oco-listenkopf-hoehe', hoehe);
			// Hoehe der klebenden Spaltenzeile: mit dem Kartenkopf zusammen haelt
			// sie scroll-padding-top des Rollbereichs frei (WCAG 2.4.11). Ohne
			// sie rollte der Browser eine per Umschalt+Tab erreichte Zeile an die
			// Oberkante - ganz unter die beiden Koepfe (gemessen bei 720x450:
			// 59 von 108 Fokusstopps, Spaltenzeile dort 67 Pixel hoch).
			var spalten = tabelle.tHead ? Math.round(tabelle.tHead.getBoundingClientRect().height) : 0;
			kennwertSetzen('--oco-spaltenkopf-hoehe', spalten);
		};
		kopfhoeheMelden();
		if (typeof ResizeObserver !== 'undefined' && !kopf.__ocoHoeheWatch) {
			kopf.__ocoHoeheWatch = true;
			var hoehenWache = new ResizeObserver(kopfhoeheMelden);
			hoehenWache.observe(kopf);
			if (tabelle.tHead) {
				hoehenWache.observe(tabelle.tHead);
			}
		}
	};

	/* ======================================================================
	 * 1b. Dateisymbole in den Zeilen
	 * ==================================================================== */

	/**
	 * Fordert keine Vorschau an, die gleich darauf verdeckt wird.
	 *
	 * Die Dateiliste laesst fuer jede Zeile eine Vorschau am Server erzeugen
	 * und laedt sie nach. Bei allem ausser Bildern legt das Blatt anschliessend
	 * das Typsymbol darueber (Regel "tr.oco-typeicon td.filename .thumbnail",
	 * mit !important) - die Uebertragung war also von vornherein umsonst.
	 * Gemessen: 46 Anfragen bei 48 Zeilen, davon 42 verdeckt.
	 *
	 * Der Eingriff bleibt ausserhalb der App: lazyLoadPreview meldet auch
	 * bisher zuerst das Typsymbol an den Aufrufer und laedt erst danach nach.
	 * Genau dieses Nachladen entfaellt hier; fuer Bilder bleibt alles, wie es
	 * war.
	 */
	/**
	 * Ist die Media-Viewer-App vorhanden?
	 *
	 * OC.appswebroots fuehrt nur Apps, die fuer diesen Benutzer aktiv sind -
	 * eine deaktivierte oder gar nicht installierte App fehlt dort.
	 */
	S.medienAppDa = function () {
		return !!(window.OC && OC.appswebroots && OC.appswebroots['files_mediaviewer']);
	};

	S.previewGuard = function () {
		if (!window.OCA) {
			return;
		}
		// Jede Liste einzeln: Freigaben, Favoriten, Papierkorb, Schlagworte und
		// Externer Speicher sind eigene Klassen, in die _.extend die Methode
		// beim Laden kopiert hat. Der Eingriff nur an OCA.Files.FileList kam
		// dort nie an - gemessen luden die Freigabeansichten Vorschauen für
		// Office-Dateien, und wo keine entstehen kann, stand eine 404 in der
		// Konsole.
		Object.keys(OCA).forEach(function (bereich) {
			var inhalt = OCA[bereich];
			if (!inhalt || typeof inhalt !== 'object') {
				return;
			}
			Object.keys(inhalt).forEach(function (name) {
				var klasse = inhalt[name];
				if (typeof klasse === 'function' && klasse.prototype
					&& typeof klasse.prototype.lazyLoadPreview === 'function') {
					S.previewGuardAn(klasse.prototype);
				}
			});
		});
	};

	/** @param {Object} liste Prototyp einer Dateiliste */
	S.previewGuardAn = function (liste) {
		if (liste.__ocoPreviewGuard) {
			return;
		}
		liste.__ocoPreviewGuard = true;

		var urspruenglich = liste.lazyLoadPreview;
		liste.lazyLoadPreview = function (options) {
			var mime = (options && options.mime) || '';
			// Ohne die Media-Viewer-App gibt es auch fuer Bilder keine
			// Vorschau: sie waere ein Bild, das sich nicht oeffnen laesst.
			var nurSymbol = mime.indexOf('image/') !== 0 || !S.medienAppDa();
			if (nurSymbol && document.body.classList.contains('oco-shell')) {
				if (options && typeof options.callback === 'function'
					&& window.OC && OC.MimeType && typeof OC.MimeType.getIconUrl === 'function') {
					options.callback(OC.MimeType.getIconUrl(mime));
				}
				return;
			}
			return urspruenglich.apply(this, arguments);
		};
	};

	/**
	 * Der Entwurf zeigt in der Zeile das Dateitypsymbol, nicht die Vorschau.
	 * Die App setzt die Vorschau als Inline-Stil, sobald sie geladen ist -
	 * deshalb steht das Symbol in einer eigenen Variablen, die eine Regel mit
	 * gleicher Wichtigkeit gewinnt. Bilder behalten ihre Vorschau.
	 */
	S.rowIcons = function () {
		if (!window.OC || !OC.MimeType || typeof OC.MimeType.getIconUrl !== 'function') {
			return;
		}
		var zeilen = document.querySelectorAll('#app-content #fileList tr[data-mime]');
		for (var i = 0; i < zeilen.length; i++) {
			var tr = zeilen[i];
			var mime = tr.getAttribute('data-mime') || '';
			if (mime.indexOf('image/') === 0) {
				continue;
			}
			if (tr.classList.contains('oco-typeicon')) {
				continue;
			}
			// Die Wurzel eines externen Speichers ist dem MIME-Typ nach ein
			// gewöhnlicher Ordner; dass er eingehängt ist, sagt nur
			// data-mounttype. Ohne diese Unterscheidung überschrieb das
			// Ordnersymbol das der Dateien-App (filelist.js nimmt dort
			// 'dir-external'), und ein externer Speicher war in der Liste
			// nicht mehr zu erkennen.
			var symbol = (mime === 'httpd/unix-directory'
				&& tr.getAttribute('data-mounttype') === 'external-root') ? 'dir-external' : mime;
			var url = OC.MimeType.getIconUrl(symbol);
			// Der Wert landet in einer CSS-Eigenschaft. Ein Anfuehrungszeichen
			// oder eine Klammer darin koennte die Regel verlassen - deshalb
			// werden nur harmlose Pfade angenommen. Der MIME-Typ kommt aus
			// einem Attribut der Zeile und ist damit vom Dateinamen abhaengig.
			if (!url || !/^[A-Za-z0-9._~:/?#[\]@!$&'*+,;=%-]+$/.test(url)) {
				continue;
			}
			tr.style.setProperty('--oco-row-icon', 'url("' + url + '")');
			tr.classList.add('oco-typeicon');
		}
	};

	/**
	 * Ein Bild für die Teilen-Aktion, in jeder Zeile dasselbe.
	 *
	 * Der Grundsatz dieser Ebene: der Zustand steht am Chip des Dateinamens,
	 * die Aktion in der Zeilenleiste öffnet nur das Freigabepanel (Abschnitt
	 * 1.5 in owncloud-online-screens.css). Der Bordbestand (core/js/share.js,
	 * markFileAsShared) wechselt das Bild der Aktion aber je nach
	 * Freigabeart: icon-shared für Personen und Gruppen, icon-public, sobald
	 * ein öffentlicher Link existiert. Gemessen in "Von Dir geteilt": zwei
	 * Zeilen mit Personenfreigabe trugen das eine Bild, drei mit
	 * Linkfreigabe das andere — bei gleichem Chip "Geteilt" an allen fünf.
	 * Zwei Bilder für dieselbe Aktion zeigen keinen Zustand an, den der
	 * Chip nicht schon trägt; die Linkfreigaben haben zudem ihre eigene
	 * Ansicht in der Seitenleiste.
	 *
	 * Angeglichen wird nur die DARSTELLUNG: die Symbolklasse. Aktion,
	 * Beschriftung und Klickweg bleiben unberührt. start() läuft nach
	 * jeder Änderung an der Liste erneut — malt der Bordbestand das Bild
	 * später um, wird es hier wieder eingefangen.
	 */
	/**
	 * Zeilenmenues, die unten aus der Karte laufen, klappen nach oben.
	 *
	 * Gemessen: bei einer Zeile am unteren Kartenrand blieben von 174 px
	 * Menuehoehe 43 px sichtbar, der Rest lag hinter der Kante (die Karte
	 * schneidet ab). OC.Util.scrollIntoView rollt #app-content - die Karte
	 * rollt aber selbst, der Aufruf lief ins Leere. Deshalb wird hier die
	 * Lage geaendert statt gerollt: das Menue haengt sich ueber die Zeile,
	 * sobald darunter kein Platz mehr ist und darueber genug.
	 */
	S.zeilenmenueLage = function () {
		if (document.body.__ocoMenueLage) {
			return;
		}
		document.body.__ocoMenueLage = true;
		$(document).on('afterShow', function (e) {
			var menue = e.target;
			if (!menue || !menue.classList || !menue.classList.contains('fileActionsMenu')) {
				return;
			}
			var zeile = menue.closest('tr');
			var karte = menue.closest('#app-content-view') || document.getElementById('app-content');
			if (!zeile || !karte) {
				return;
			}
			menue.classList.remove('oco-menu-oben');
			var m = menue.getBoundingClientRect();
			var k = karte.getBoundingClientRect();
			var z = zeile.getBoundingClientRect();
			if (m.bottom > k.bottom && (z.top - k.top) >= m.height + 4) {
				menue.classList.add('oco-menu-oben');
			}
		});
	};

	S.teilenSymbol = function () {
		var symbole = document.querySelectorAll(
			'#app-content #filestable .fileactions .action[data-action="Share"] .icon.icon-public'
		);
		for (var i = 0; i < symbole.length; i++) {
			symbole[i].classList.remove('icon-public');
			symbole[i].classList.add('icon-shared');
		}
	};

	/* ======================================================================
	 * 2. Auswahlleiste
	 * ==================================================================== */

	/**
	 * Die App markiert die Auswahl mit der Klasse .multiselect an der Tabelle
	 * und schreibt den Text ("1 Datei") in den Titel der Namensspalte. Beides
	 * wird hier gelesen; die Knoepfe reichen den Klick an die Knoepfe der App
	 * weiter.
	 */
	/**
	 * Steht gerade ein Dialog offen?
	 *
	 * Nicht "gibt es einen .oc-dialog": das Widget versteckt beim Schliessen
	 * nur, und fremder Code kann ebenso einen unsichtbaren Rest hinterlassen.
	 * Gezaehlt wird deshalb, was tatsaechlich Flaeche einnimmt.
	 */
	function offenerDialog() {
		var dialoge = document.querySelectorAll('.oc-dialog');
		for (var i = 0; i < dialoge.length; i++) {
			if (dialoge[i].offsetParent !== null || dialoge[i].getClientRects().length) {
				return true;
			}
		}
		return false;
	}

	S.selectBar = function () {
		var tabelle = document.querySelector('#app-content table#filestable');
		if (!tabelle) {
			return;
		}

		// Escape hebt die Auswahl auf. Ohne diesen Weg bleibt nur, jedes
		// Kaestchen einzeln wieder abzuwaehlen - mit der Tastatur eine
		// Zumutung, sobald zwanzig Zeilen markiert sind.
		if (!document.body.__ocoEscapeAuswahl) {
			document.body.__ocoEscapeAuswahl = true;
			document.addEventListener('keydown', function (e) {
				if (e.key !== 'Escape') {
					return;
				}
				// Im Dialog hat Escape Vorrang, ebenso in einem Textfeld - dort
				// verwirft es die Eingabe. Kaestchen und Knoepfe zaehlen nicht
				// dazu: nach dem Anklicken einer Zeile liegt der Fokus auf der
				// Auswahlbox, und genau dann soll Escape die Auswahl aufheben.
				var wo = document.activeElement || {};
				var textfeld = wo.tagName === 'TEXTAREA' || wo.tagName === 'SELECT'
					|| (wo.tagName === 'INPUT'
						&& !/^(checkbox|radio|button|submit|reset|file)$/i.test(wo.type || ''));
				// Gefragt wird nach einem SICHTBAREN Dialog. Das blosse
				// Vorhandensein eines .oc-dialog sagt nichts: geschlossene
				// Dialoge werden vom Widget nur versteckt, und ein
				// uebriggebliebener Rest haette Escape hier dauerhaft
				// stillgelegt.
				if (offenerDialog() || textfeld || wo.isContentEditable) {
					return;
				}
				// Steht der Fokus in der Detailleiste, gehoert Escape ihr: es
				// schliesst sie (watchDetailPanel). Beides auf einen Druck -
				// Leiste zu UND Auswahl weg - waere eine Wirkung zu viel.
				var leiste = document.getElementById('app-sidebar');
				if (leiste && wo.nodeType && leiste.contains(wo)) {
					return;
				}
				var liste = S.laufendeListe();
				if (!liste || typeof liste.getSelectedFiles !== 'function'
					|| !liste.getSelectedFiles().length) {
					return;
				}
				// Der Weg der App setzt auch die Auswahl der nicht gerenderten
				// Seiten und die Zusammenfassung zurück.
				var alle = liste.$el && liste.$el.find('.select-all')[0];
				if (alle && typeof liste._onClickSelectAll === 'function') {
					alle.checked = false;
					liste._onClickSelectAll({ target: alle });
				}
			});
		}
		var kopf = document.querySelector('#app-content .oco-list-head');
		var anker = kopf || tabelle;
		var leiste = document.querySelector('#app-content .oco-selectbar');
		if (!leiste) {
			leiste = el('div', 'oco-selectbar');
			leiste.setAttribute('hidden', 'hidden');
			leiste.setAttribute('role', 'toolbar');
			leiste.appendChild(el('span', 'oco-selectbar-count'));

			var aktionen = el('div', 'oco-selectbar-actions');

			var machKnopf = function (kennung, bild, beschriftung) {
				var b = el('button', 'oco-selectbar-action');
				b.type = 'button';
				b.dataset.action = kennung;
				b.appendChild(symbol(bild, 'oco-icon--on-dark'));
				b.appendChild(el('span', null, beschriftung));
				aktionen.appendChild(b);
				return b;
			};

			// Die Reihenfolge im Baum ist die Reihenfolge auf dem Schirm und in
			// der Tabfolge. "Wiederherstellen" steht vorn, weil es im
			// Papierkorb die einzige aufbauende Handlung ist; die drei
			// uebrigen Knoepfe gehoeren den Dateiansichten.
			machKnopf('restore', 'actions/history.svg', t('files_trashbin', 'Restore'))
				.setAttribute('hidden', 'hidden');
			machKnopf('download', 'actions/download.svg', t('core', 'Download'));
			// Die Sprachdatei der Dateien-App ist auf jeder ihrer Seiten
			// geladen - anders als die von files_trashbin (siehe unten).
			machKnopf('move', 'actions/external.svg', t('files', 'Move or copy'));
			machKnopf('share', 'actions/share.svg', t('core', 'Share'));
			machKnopf('delete', 'actions/delete.svg', t('core', 'Delete'));

			leiste.appendChild(aktionen);
			anker.parentElement.insertBefore(leiste, anker);

			leiste.addEventListener('click', function (e) {
				var knopf = e.target.closest('.oco-selectbar-action');
				if (!knopf) {
					return;
				}
				e.preventDefault();
				S.runSelectionAction(knopf.dataset.action);
			});
		}

		var zahl = leiste.querySelector('.oco-selectbar-count');
		var wieder = leiste.querySelector('[data-action="restore"]');
		var laden = leiste.querySelector('[data-action="download"]');
		var verschieben = leiste.querySelector('[data-action="move"]');
		var teilen = leiste.querySelector('[data-action="share"]');
		var loeschen = leiste.querySelector('[data-action="delete"]');

		// Der letzte geschriebene Zustand. Ohne diesen Vergleich schreibt jede
		// Auswertung erneut ins Dokument, der Beobachter loest daraufhin die
		// naechste aus - die Seite kommt nie zur Ruhe, die Einblendung startet
		// immer wieder von vorn. Er haengt an der Leiste, weil start() diese
		// Funktion bei jeder Aenderung im Inhalt neu aufruft (siehe listHead).
		var aktualisieren = function () {
			var an = tabelle.classList.contains('multiselect');
			if (!an) {
				if (leiste.__ocoStand !== 'aus') {
					leiste.__ocoStand = 'aus';
					// Die Leiste verschwindet, sobald die Auswahl aufgehoben
					// ist - oft ausgeloest von einem Knopf in ihr selbst. Lag
					// der Fokus dort, faellt er sonst auf <body>.
					var lagDrin = leiste.contains(document.activeElement);
					leiste.setAttribute('hidden', 'hidden');
					if (lagDrin) {
						fokusRetten(document.getElementById('app-content'));
					}
				}
				return;
			}
			// Die App schreibt die Auswahl als "1 Datei" in den Spaltentitel.
			// Der Entwurf sagt "1 Datei ausgewaehlt".
			var titel = document.querySelector('#app-content #headerName .name.columntitle > span');
			var text = titel ? titel.textContent.trim() : '';
			var markiert = document.querySelectorAll('#app-content #fileList tr.selected').length;
			var appLoeschen = document.querySelector('#app-content .delete-selected');
			var loeschbar = !(appLoeschen && appLoeschen.classList.contains('hidden'));

			// Welche Knoepfe die Leiste zeigt, haengt an der Ansicht.
			//
			// Im Papierkorb hiess die Leiste bisher "Herunterladen" und
			// "Teilen" - beides fuehrte ins Leere, denn geloeschte Dateien
			// haben weder eine Download- noch eine Freigabeaktion. Was dort
			// fehlte, war die eine Sammelaktion, die die App selbst mitbringt:
			// .selectedActions .undelete (apps/files_trashbin/templates/
			// index.php). Sie ist der Knopf, den dieser hier ausloest.
			var papierkorb = !!ansichtsBehaelter('trashbin');
			var appWieder = document.querySelector(
				'#app-content .selectedActions .undelete:not(.mobile)');

			var jetzt = text + '|' + markiert + '|' + loeschbar + '|' + papierkorb;
			if (jetzt === leiste.__ocoStand) {
				return;
			}
			leiste.__ocoStand = jetzt;

			zahl.textContent = text ? t('core', '{selection} selected', { selection: text }) : '';

			if (papierkorb && appWieder) {
				// Der Text wird hier gesetzt und nicht beim Bauen der Leiste:
				// die Sprachdatei von files_trashbin haengt am
				// Navigationseintrag, nicht an der Seite (appinfo/app.php).
				// Wird die Leiste in "Alle Dateien" gebaut, liefert t() dort
				// noch das englische Original.
				wieder.lastChild.textContent = t('files_trashbin', 'Restore');
				wieder.removeAttribute('hidden');
			} else {
				wieder.setAttribute('hidden', 'hidden');
			}

			// Herunterladen und Teilen gibt es nur ausserhalb des Papierkorbs.
			if (papierkorb) {
				laden.setAttribute('hidden', 'hidden');
			} else {
				laden.removeAttribute('hidden');
			}

			// Verschieben oder kopieren: die Arbeit macht der Dialog der
			// Dateiliste (FileList.openMoveCopyDialog). Fehlt er - im
			// Papierkorb oder solange die Liste ihn nicht mitbringt -, fehlt
			// auch der Knopf, statt ins Leere zu greifen.
			var listeApp = S.laufendeListe();
			if (!papierkorb && listeApp && typeof listeApp.openMoveCopyDialog === 'function') {
				verschieben.removeAttribute('hidden');
			} else {
				verschieben.setAttribute('hidden', 'hidden');
			}

			// Eine Sammelfreigabe kennt der Server nicht. Bei genau einer
			// markierten Datei fuehrt der Knopf ins Freigabepanel; sonst
			// entfaellt er, statt ins Leere zu greifen.
			if (markiert === 1 && !papierkorb) {
				teilen.removeAttribute('hidden');
			} else {
				teilen.setAttribute('hidden', 'hidden');
			}

			// Loeschen zeigt die App nur, wenn die Auswahl loeschbar ist.
			if (loeschbar) {
				loeschen.removeAttribute('hidden');
			} else {
				loeschen.setAttribute('hidden', 'hidden');
			}

			leiste.removeAttribute('hidden');
		};

		aktualisieren();
		if (typeof MutationObserver !== 'undefined') {
			beobachteEinmal(tabelle, '__ocoLeisteWatch', aktualisieren, {
				attributes: true,
				attributeFilter: ['class']
			});
			var kopfzeile = document.querySelector('#app-content #headerName');
			beobachteEinmal(kopfzeile, '__ocoLeisteKopf', aktualisieren, {
				childList: true, subtree: true, characterData: true
			});
		}
	};

	/** Die Auswahlleiste bedient die Knoepfe der App. */
	S.runSelectionAction = function (kennung) {
		if (kennung === 'restore') {
			// Der Knopf der App macht die Arbeit - er kennt die Auswahl, den
			// Ordner und den Weg zum Server (apps/files_trashbin/js/
			// filelist.js, _onClickRestoreSelected). Die Leiste stoesst ihn
			// nur an, damit es EINEN Ablauf gibt und nicht zwei.
			var zurueck = document.querySelector(
				'#app-content .selectedActions .undelete:not(.mobile)')
				|| document.querySelector('#app-content .selectedActions .undelete');
			if (zurueck) {
				zurueck.click();
			}
			return;
		}
		if (kennung === 'download') {
			var herunter = document.querySelector('#app-content .selectedActions .download:not(.mobile)')
				|| document.querySelector('#app-content .selectedActions .download');
			if (herunter) {
				herunter.click();
			}
			return;
		}
		if (kennung === 'delete') {
			var weg = document.querySelector('#app-content .delete-selected');
			if (weg) {
				weg.click();
			}
			return;
		}
		if (kennung === 'move') {
			// getSelectedFiles liefert FileInfo-Objekte mit name und path -
			// deshalb traegt derselbe Aufruf auch in Favoriten und Geteilt.
			var listeMove = S.laufendeListe();
			if (listeMove && typeof listeMove.openMoveCopyDialog === 'function') {
				listeMove.openMoveCopyDialog(listeMove.getSelectedFiles());
			}
			return;
		}
		if (kennung === 'share') {
			var zeile = document.querySelector('#app-content #fileList tr.selected');
			var liste = S.laufendeListe();
			if (zeile && liste && typeof liste.showDetailsView === 'function') {
				liste.showDetailsView(zeile.getAttribute('data-file'), 'shareTabView');
			}
		}
	};

	/* ======================================================================
	 * 3. Leerzustand
	 * ==================================================================== */

	/**
	 * Der Leerzustand: Symbol, Überschrift, Satz - und zwei Knöpfe, aber nur
	 * dort, wo auch angelegt werden darf.
	 *
	 * Hier standen zusätzlich drei Einstiegskarten ("Ordner anlegen",
	 * "Desktop synchronisieren", "Team einladen"). Sie sind ersatzlos
	 * entfallen: sie erschienen auch in "Mit Dir geteilt" und im Papierkorb,
	 * wo zwei der drei Angebote ins Leere führten, und sie brauchten einen
	 * eigenen Beobachter samt hidden-Attribut, weil sie neben dem
	 * Leerzustand hingen statt in ihm. Überschrift und Satz bringen die
	 * Vorlagen der App selbst mit (list.php, simplelist.php) - der
	 * aufgeräumte Zustand entsteht durchs Weglassen, nicht durch Nachbauen.
	 *
	 * Die zwei Knöpfe hängen IN #emptycontent und teilen dessen Sichtbarkeit;
	 * ein eigener Beobachter erübrigt sich damit.
	 */
	S.emptyState = function () {
		// Fehlerseiten in der Schale (core/templates/error.part.php) bringen ihren Weg selbst mit.
		var leer = document.querySelector('#app-content #emptycontent:not(.oco-fehlerseite)');
		if (!leer) {
			return;
		}

		// Zweiseitig, nicht als Einbahn: #emptycontent überlebt den
		// Ordnerwechsel innerhalb einer Ansicht (nur der Ansichtswechsel
		// ersetzt den Behälter). Wer aus einem leeren eigenen Ordner in einen
		// leeren schreibgeschützten wechselt, behielte sonst zwei Knöpfe, die
		// nichts mehr bewirken.
		var vorhanden = leer.querySelector('.oco-empty-actions');
		if (!darfAnlegen()) {
			if (vorhanden) {
				vorhanden.remove();
			}
			return;
		}
		if (vorhanden) {
			return;
		}

		var aktionen = el('div', 'oco-empty-actions');

		var hoch = el('button', 'oco-btn-primary oco-btn-gross');
		hoch.type = 'button';
		hoch.textContent = t('core', 'Upload files');
		hoch.addEventListener('click', function () {
			var feld = document.getElementById('file_upload_start');
			if (feld) {
				feld.click();
			}
		});

		var ordner = el('button', 'oco-btn-outline oco-btn-gross');
		ordner.type = 'button';
		ordner.textContent = t('core', 'Create folder');
		ordner.addEventListener('click', function () {
			// Oeffnet das Neu-Menue am Knopf „Neu“ der Seitenleiste - dem
			// einen Einstieg zum Anlegen - und geht gleich den zweiten
			// Schritt: der Knopf heisst "Ordner erstellen", das Namensfeld
			// steht sofort da (apps/files/js/neu.js, oeffnen mit Aktion).
			// Bisher klickte er den ersten Ordner-Eintrag irgendeines
			// Neu-Menues im Dokument; seit es je Liste eines und eines fuer
			// den Stammordner gibt, konnte das ein verborgenes sein.
			if (window.OCA && OCA.Files && OCA.Files.Neu) {
				OCA.Files.Neu.oeffnen('folder');
			}
		});

		aktionen.appendChild(hoch);
		aktionen.appendChild(ordner);
		leer.appendChild(aktionen);
	};

	/* ======================================================================
	 * 4. Ziehen und Hochladen
	 * ==================================================================== */

	/**
	 * Die Ziehfläche über der Dateiliste.
	 *
	 * Drei Fehler steckten hier, alle am laufenden System gemessen:
	 *
	 *  - Die Überlagerung blieb nach dem Ablegen stehen. Sie wurde mit dem
	 *    Attribut "hidden" versteckt, und das wirkt nur über die Browserregel
	 *    [hidden]{display:none} - die Autorenregel .oco-drop-overlay setzt
	 *    display:flex und schlägt sie. Deshalb wird sie jetzt ENTFERNT statt
	 *    versteckt; damit erübrigt sich auch eine Nachbesserung im Blatt.
	 *  - Die Überlagerungen stapelten sich. start() läuft bei jeder Änderung
	 *    unter #content erneut, und ohne Sperre hängte jeder Lauf ein
	 *    weiteres Ereignistrio an. Gemessen waren nach drei Zügen zwölf
	 *    Überlagerungen übereinander - erst dieser Stapel machte aus 6 %
	 *    Deckkraft das kräftige Türkis.
	 *  - Sie erschien in jeder Ansicht, auch im Papierkorb und in "Mit Dir
	 *    geteilt", wo nichts abgelegt werden kann.
	 *
	 * Am Ablegen selbst wird nichts geändert: kein preventDefault, kein
	 * stopPropagation. Der Upload gehört der App (jquery.fileupload).
	 */
	S.dropZone = function () {
		var inhalt = document.getElementById('app-content');
		if (!inhalt) {
			return;
		}
		// Nur EIN Satz Horcher je Seite. Gemerkt wird an #app-content: der
		// Knoten überlebt jeden Ansichtswechsel, die Ansichtsbehälter darin
		// werden ausgetauscht (apps/files/js/navigation.js).
		if (inhalt.__ocoZiehen) {
			return;
		}
		inhalt.__ocoZiehen = true;

		var overlay = null;

		// Die Tabelle wird bei jedem Ansichtswechsel weggeworfen. In der
		// Closure festgehalten zeigte sie danach auf einen abgehängten Knoten
		// - nicht null, also fiel es nicht auf. Deshalb bei jedem Zugriff
		// frisch lesen.
		var tabelle = function () {
			return document.querySelector('#app-content table#filestable');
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

		var overlayZeigen = function () {
			var liste = tabelle();
			if (!liste) {
				return null;
			}
			liste.classList.add('oco-dragover');
			// isConnected fängt den Fall ab, dass ein Ansichtswechsel mitten
			// im Zug den Behälter geleert hat.
			if (overlay && overlay.isConnected) {
				return overlay;
			}
			overlay = el('div', 'oco-drop-overlay');
			var kachel = el('div', 'oco-drop-tile');
			kachel.appendChild(symbol('actions/upload.svg', 'oco-icon'));
			overlay.appendChild(kachel);
			overlay.appendChild(el('div', 'oco-drop-title', t('core', 'Drop to upload')));
			overlay.appendChild(el('div', 'oco-drop-sub', S.dropTarget()));
			// Zweite Zeile: was da eigentlich kommt. Der Entwurf nennt
			// Anzahl und Groesse; bisher stand dort nur der Zielordner.
			overlay.appendChild(el('div', 'oco-drop-meta'));
			liste.parentElement.appendChild(overlay);
			return overlay;
		};

		var hatDateien = function (e) {
			var dt = e.dataTransfer;
			if (!dt) {
				return false;
			}
			var typen = dt.types || [];
			for (var i = 0; i < typen.length; i++) {
				if (typen[i] === 'Files') {
					return true;
				}
			}
			return false;
		};

		/** Anzahl und Groesse des Zuges in die zweite Zeile schreiben. */
		var metaFuellen = function (e, kasten) {
			var meta = kasten && kasten.querySelector('.oco-drop-meta');
			if (!meta || !e.dataTransfer || !e.dataTransfer.items) {
				return;
			}
			// Die Groesse gibt der Browser nur manchmal mit - beim Ziehen aus
			// manchen Anwendungen bleibt sie null. Dann nennt die Zeile nur
			// die Anzahl, statt "0 B" zu behaupten.
			var anzahl = 0;
			var bytes = 0;
			var posten = e.dataTransfer.items;
			for (var i = 0; i < posten.length; i++) {
				if (posten[i].kind !== 'file') {
					continue;
				}
				anzahl++;
				var datei = typeof posten[i].getAsFile === 'function' ? posten[i].getAsFile() : null;
				if (datei && datei.size) {
					bytes += datei.size;
				}
			}
			if (anzahl > 0 && bytes > 0 && window.OC && OC.Util
				&& typeof OC.Util.humanFileSize === 'function') {
				meta.textContent = t('core', '{count} files · {size}',
					{ count: anzahl, size: OC.Util.humanFileSize(bytes) });
			} else if (anzahl > 0) {
				// '%n file' gibt es im Katalog nicht; '%n entry' schon, in 110 der
				// 115 Sprachen. Lieber ein vorhandener Plural als ein neuer.
				meta.textContent = n('core', '%n entry', '%n entries', anzahl);
			} else {
				meta.textContent = '';
			}
		};

		// Kein preventDefault: das Ablegen selbst erledigt die App.
		inhalt.addEventListener('dragenter', function (e) {
			if (!hatDateien(e)) {
				return;
			}
			// Das Gate. Ein laufender Zug, der in eine Ansicht ohne
			// Anlege-Recht gerät, verliert seine Überlagerung sofort.
			if (!darfAnlegen()) {
				aufraeumen();
				return;
			}
			metaFuellen(e, overlayZeigen());
		});

		inhalt.addEventListener('dragleave', function (e) {
			// Kein Tiefenzähler mehr. Er zählte bei dragenter nur Dateizüge
			// hoch, bei dragleave aber JEDES Ereignis herunter - diese
			// Asymmetrie schloss die Überlagerung mitten im Zug. Und ein Zug,
			// der aus dem Fenster hinausführt, meldet kein passendes
			// dragleave mehr, sodass der Zähler nie auf null kam.
			//
			// Gefragt ist ohnehin nur eines: hat der Zeiger den Inhaltsbereich
			// verlassen? relatedTarget nennt das Element, das er nun betritt;
			// null heisst "aus dem Fenster hinaus". Beides räumt auf - ein
			// Wechsel von Zeile zu Zeile innerhalb der Liste nicht.
			if (e.relatedTarget === null || !inhalt.contains(e.relatedTarget)) {
				aufraeumen();
			}
		});

		inhalt.addEventListener('drop', aufraeumen);

		// Das Sicherheitsnetz: ein abgebrochener Zug (Escape, Ablegen
		// ausserhalb des Fensters) meldet sich nur hier. Bewusst KEIN
		// mouseleave - das feuert während eines HTML5-Zuges nicht
		// zuverlässig und war deshalb nie ein Netz, sondern nur Beiwerk.
		window.addEventListener('dragend', aufraeumen);
	};

	/** Ziel des Ablegens - der Ordner, in dem die Liste gerade steht. */
	S.dropTarget = function () {
		var liste = S.laufendeListe();
		var pfad = (liste && typeof liste.getCurrentDirectory === 'function')
			? liste.getCurrentDirectory() : '/';
		// escape:false ist Absicht: t() maskiert Platzhalterwerte, die Senke
		// hier ist aber el() mit textContent (siehe S.dropZone). Ohne das
		// stünde ein Ordner "Müller & Co" wörtlich als "Müller &amp; Co" da.
		// Die Signatur ist translate(app, text, vars, count, options) - das
		// undefined für count ist deshalb Pflicht.
		return t('core', 'Release to upload to {folder}', { folder: pfad }, undefined, { escape: false });
	};

	/**
	 * Upload-Panel unten rechts.
	 *
	 * Die Fortschrittsanzeige der App haengt im selben Behaelter wie der
	 * Neu-Knopf und ist damit nicht mehr sichtbar. Statt sie umzuhaengen,
	 * werden hier die Ereignisse von jquery.fileupload gehoert - dieselbe
	 * Quelle, aus der die App ihre eigene Anzeige speist.
	 */
	/**
	 * Die verbleibende Zeit eines Hochladevorgangs als Text.
	 *
	 * Hier standen rohe Sekunden: eine Datei von einem Gigabyte bei fuenf
	 * Megabyte je Sekunde meldete "noch ca. 200 s", zehn Gigabyte "noch ca.
	 * 2000 s". Rechnerisch stimmt das, als Anzeige ist es unbrauchbar - kaum
	 * jemand rechnet 2000 Sekunden im Kopf in eine halbe Stunde um.
	 *
	 * Ab einer Minute wird deshalb in Minuten gezaehlt, ab einer Stunde in
	 * Stunden und Minuten. Aufgerundet wird nach oben (Math.ceil): eine
	 * angesagte Zeit, die zu kurz war, aergert mehr als eine, die zu lang war.
	 *
	 * @param {number} sekunden verbleibende Sekunden
	 * @return {string} fertiger Text
	 */
	S.restzeitText = function (sekunden) {
		if (sekunden < 60) {
			return t('core', 'about {seconds} s left', { seconds: sekunden });
		}
		// Erst runden, dann in Stunden zerlegen. Andersherum kaeme bei 3599
		// Sekunden "noch ca. 60 min" heraus - richtig gerechnet, aber niemand
		// schreibt das so.
		var minuten = Math.ceil(sekunden / 60);
		if (minuten < 60) {
			return t('core', 'about {minutes} min left', { minutes: minuten });
		}
		var stunden = Math.floor(minuten / 60);
		var restMinuten = minuten - stunden * 60;
		if (!restMinuten) {
			// "noch ca. 1 h 0 min" liest sich wie ein Fehler.
			return t('core', 'about {hours} h left', { hours: stunden });
		}
		return t('core', 'about {hours} h {minutes} min left', {
			hours: stunden,
			minutes: restMinuten
		});
	};

	S.uploadPanel = function () {
		// Ohne Bedingung an das Feld der Dateiliste: "Neu" in Favoriten oder
		// Freigaben legt sein eigenes erst beim Klick an, und wer direkt dort
		// einstieg, sah von seinem Upload nichts.
		if (typeof $ === 'undefined') {
			return;
		}

		// Nur einmal je Seite. start() laeuft bei jeder Aenderung der Liste
		// erneut - ohne diese Sperre entstand pro Durchlauf ein weiteres
		// Panel samt eigenem Satz Bindungen. Gemessen waren es 74 Stueck nach
		// einem einzigen Seitenaufruf; sichtbar blieb das letzte, die
		// Fortschrittsmeldungen liefen ins erste. Deshalb stand dort
		// dauerhaft "Wartet".
		//
		// Gebunden wird am Dokument, nicht am Eingabefeld: die Dateien-App
		// tauscht das Feld beim Neuaufbau der Liste aus. Eine Bindung am
		// Feld waere danach ins Leere gelaufen - und eine Sperre am Feld
		// haette den Neubau nur verschoben.
		if (document.body.__ocoUploadPanel) {
			return;
		}
		document.body.__ocoUploadPanel = true;

		var panel = null;
		var zeilen = {};

		var aufbauen = function () {
			if (panel) {
				return panel;
			}
			panel = el('div', 'oco-uploads');
			panel.setAttribute('hidden', 'hidden');

			var kopf = el('div', 'oco-uploads-head');

			// Der Fortschritt war fuer eine Sprachausgabe stumm. Angesagt wird
			// nur die Zusammenfassung ("3 von 7 hochgeladen"), nicht jeder
			// Prozentschritt -- sonst redet sie ohne Unterlass. 'polite'
			// wartet, bis der Benutzer eine Pause macht.
			var titel = el('span', 'oco-uploads-title');
			titel.setAttribute('role', 'status');
			titel.setAttribute('aria-live', 'polite');
			titel.setAttribute('aria-atomic', 'true');
			kopf.appendChild(titel);

			kopf.appendChild(el('span', 'oco-uploads-eta'));

			// Der Entwurf sah hier "Pause" vor. Am laufenden Produkt gemessen
			// (15.09.2026, 400-MB-Datei, 40 Bloecke, OP-249 Punkt 9) hielt das
			// nicht, was der Knopf verspricht: der laufende Block wurde
			// abgebrochen, die Uebertragung lief danach aber weiter (16 % ->
			// 22 % waehrend der "Pause"), und die Beschriftung blieb auf
			// "Pause" stehen. Ein Knopf, der nicht anhaelt, ist schlimmer als
			// keiner.
			//
			// An seine Stelle tritt der Abbruch - und zwar NICHT hier im Kopf,
			// sondern an jeder Zeile einzeln (siehe zeile()). Ein Abbruch im
			// Kopf haette alle laufenden Uebertragungen mitgenommen; wer von
			// fuenf Dateien eine loswerden will, verliert damit die anderen
			// vier. Der Kopf traegt deshalb nur noch Titel, Restzeit und das
			// Schliessen-Kreuz.
			var zu = el('button', 'oco-uploads-close');
			zu.type = 'button';
			zu.setAttribute('aria-label', t('core', 'Close'));
			zu.appendChild(symbol('actions/close.svg', 'oco-icon'));
			zu.addEventListener('click', function () {
			panel.setAttribute('hidden', 'hidden');
			// Der Knopf versteckt sein eigenes Panel - danach ist der Fokus
			// nirgends. Er geht auf den Knopf „Neu“ der Seitenleiste, von wo
			// aus der naechste Schritt beginnt.
			fokusRetten(document.getElementById('oco-upload-button')
				|| document.getElementById('app-content'));
		});
			kopf.appendChild(zu);
			panel.appendChild(kopf);

			var gesamt = el('div', 'oco-uploads-total');
			// Rolle und Grenzen gleich beim Bauen: die Fortschrittsereignisse
			// feuern bei einem Server im selben Rechner oft nur ein einziges
			// Mal. Haetten sie die Rolle gesetzt, waere der Balken fuer eine
			// Sprachausgabe die ganze Uebertragung lang ein leerer Kasten
			// geblieben.
			gesamt.setAttribute('role', 'progressbar');
			gesamt.setAttribute('aria-valuemin', '0');
			gesamt.setAttribute('aria-valuemax', '100');
			gesamt.setAttribute('aria-valuenow', '0');
			// Vorhandener Katalogtext statt eines neuen: 'Upload files' steht
			// in allen Sprachen bereit.
			gesamt.setAttribute('aria-label', t('core', 'Upload files'));
			gesamt.appendChild(el('div', 'oco-uploads-total-fill'));
			panel.appendChild(gesamt);

			panel.appendChild(el('div', 'oco-uploads-list'));
			document.body.appendChild(panel);
			return panel;
		};

		// Eine Zeile je Übertragung, nicht je Dateiname: in Unterordnern
		// heißen viele Dateien gleich (README.md, index.html).
		var zaehler = 0;
		var schluessel = function (datei) {
			if (!datei.__ocoId) {
				datei.__ocoId = ++zaehler;
			}
			return datei.__ocoId;
		};
		var zeile = function (datei) {
			var name = (datei.relativePath ? datei.relativePath.replace(/^\/+|\/+$/g, '') + '/' : '')
				+ datei.name;
			var schl = schluessel(datei);
			if (zeilen[schl]) {
				return zeilen[schl];
			}
			var z = el('div', 'oco-upload-row');
			// Das Symbol folgt dem Dateityp. Bisher trug jede Zeile das
			// Textsymbol, egal ob Bild, Tabelle oder Archiv.
			var typBild = 'filetypes/text.svg';
			if (window.OC && OC.MimeType && typeof OC.MimeTypeList !== 'undefined'
				&& typeof OC.MimeType.getIconUrl === 'function') {
				var endung = (name.indexOf('.') > 0) ? name.split('.').pop().toLowerCase() : '';
				var nachEndung = {
					png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
					svg: 'image/svg+xml', webp: 'image/webp', heic: 'image/heic',
					pdf: 'application/pdf',
					doc: 'application/msword', docx: 'application/msword', odt: 'application/msword',
					xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.ms-excel',
					ods: 'application/vnd.ms-excel', csv: 'text/csv',
					ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.ms-powerpoint',
					odp: 'application/vnd.ms-powerpoint',
					zip: 'application/zip', rar: 'application/zip', gz: 'application/zip',
					'7z': 'application/zip', tar: 'application/zip',
					mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg',
					mp4: 'video/mp4', mov: 'video/quicktime', mkv: 'video/x-matroska',
					webm: 'video/webm', avi: 'video/x-msvideo'
				};
				var mime = nachEndung[endung] || 'text/plain';
				var url = OC.MimeType.getIconUrl(mime);
				if (url) {
					var bild = document.createElement('img');
					bild.alt = '';
					bild.className = 'oco-icon';
					bild.src = url;
					z.appendChild(bild);
					typBild = null;
				}
			}
			if (typBild) {
				z.appendChild(symbol(typBild, 'oco-icon'));
			}
			var mitte = el('div', 'oco-upload-body');
			mitte.appendChild(el('div', 'oco-upload-name', name));
			var balken = el('div', 'oco-upload-bar');
			balken.setAttribute('role', 'progressbar');
			balken.setAttribute('aria-valuemin', '0');
			balken.setAttribute('aria-valuemax', '100');
			balken.setAttribute('aria-valuenow', '0');
			balken.setAttribute('aria-label', name);
			balken.appendChild(el('div', 'oco-upload-bar-fill'));
			mitte.appendChild(balken);
			z.appendChild(mitte);
			z.appendChild(el('span', 'oco-upload-state', t('core', 'Waiting')));

			// Abbrechen gehoert an die Zeile, nicht in den Kopf: wer von
			// mehreren Dateien eine loswerden will, darf die uebrigen nicht
			// mitverlieren. Der Knopf bricht deshalb genau diese eine
			// Uebertragung ab.
			//
			// Das Vorlesen braucht den Dateinamen - fuenf Knoepfe, die alle
			// "Abbrechen" heissen, sind fuer eine Sprachausgabe nicht
			// unterscheidbar.
			var weg = el('button', 'oco-upload-cancel');
			weg.type = 'button';
			weg.setAttribute('aria-label', t('core', 'Cancel') + ' – ' + name);
			weg.setAttribute('title', t('core', 'Cancel'));
			weg.appendChild(symbol('actions/close.svg', 'oco-icon'));
			weg.addEventListener('click', function () {
				var uploader = z.__ocoUploader;
				var daten = z.__ocoDaten;
				if (uploader && daten) {
					// Der Uploader fuehrt die Uebertragung, nicht das Widget:
					// abort() raeumt den Blockordner am Server ab und meldet
					// "Upload abgebrochen.". clear() wirft nur Fertige und
					// Abgebrochene aus seiner Liste - die anderen laufen weiter.
					var upload = uploader.getUpload(daten);
					if (upload) {
						upload.abort();
						upload.aborted = true;
						uploader.clear();
					}
				}
				// abort() meldet sich auch über fileuploadfail, dort geht die
				// Zeile aber erst nach dem Rückruf des Uploaders (Stillstand,
				// siehe dort). Hier geht sie sofort.
				zeileEntfernen(schl);
			});
			z.appendChild(weg);

			panel.querySelector('.oco-uploads-list').appendChild(z);
			zeilen[schl] = z;
			return z;
		};

		var fertig = 0;
		var gesamtZahl = 0;

		/**
		 * Schreibt die Restzeit in den Kopf des Kastens.
		 *
		 * Eine Stelle fuer alle Wege - Fortschritt, Ende, Fehlschlag und
		 * Neubeginn. Vorher gab es nur den Schreib-, aber keinen Loeschweg;
		 * der Kasten trug die letzte gerechnete Zahl weiter, auch wenn gar
		 * nichts mehr lief.
		 *
		 * @param {string} text Neuer Text, leer zum Zuruecknehmen
		 */
		var eta = function (text) {
			var feld = panel && panel.querySelector('.oco-uploads-eta');
			if (feld) {
				feld.textContent = text || '';
			}
		};

		// Der Zeitgeber, der das Panel nach dem letzten Upload einklappt.
		// Ohne gemerkte Kennung liess er sich nicht abbestellen: wer innerhalb
		// der vier Sekunden den naechsten Upload startete, sah sein Panel
		// mitten in der Uebertragung verschwinden.
		var einklappen = null;

		/**
		 * Ist noch eine Uebertragung offen?
		 *
		 * Offen heisst: die Zeile haelt noch ihre Uebertragungsdaten. Fertige
		 * (fileuploaddone) und endgueltig gescheiterte (fileuploadfail) Zeilen
		 * geben sie frei - angehaltene behalten sie, denn genau ueber sie
		 * laeuft "Fortsetzen".
		 */
		var nochOffen = function () {
			for (var k in zeilen) {
				if (zeilen[k] && zeilen[k].__ocoDaten) {
					return true;
				}
			}
			return false;
		};

		/**
		 * Das Panel nach vier Sekunden einklappen - aber nur, wenn wirklich
		 * nichts mehr offen ist.
		 *
		 * Die Bedingung fehlte, und das kostete zwei Wege:
		 *
		 * 1. "Pause" bricht die laufenden Anfragen ab. Damit faellt der Zaehler
		 *    der aktiven Uebertragungen in jquery.fileupload auf 0 und es
		 *    feuert 'stop' - dasselbe Ereignis wie beim regulaeren Ende. Vier
		 *    Sekunden spaeter verschwand das Fortschrittsfenster samt
		 *    "Fortsetzen" und Abbrechen-Kreuz: der Upload hing angehalten in
		 *    der Luft, und niemand kam mehr an ihn heran.
		 * 2. Weist der Client einen Upload schon in 'add' ab (Kontingent
		 *    erschoepft), feuert 'stop' NIE - der Zeitgeber wurde also gar
		 *    nicht erst gestellt. Der Kasten blieb dauerhaft auf "Wartet"
		 *    stehen. Deshalb stellt ihn jetzt auch der Fehlerzweig.
		 */
		var einklappenPlanen = function () {
			if (einklappen !== null) {
				window.clearTimeout(einklappen);
				einklappen = null;
			}
			if (nochOffen()) {
				return;
			}
			einklappen = window.setTimeout(function () {
				einklappen = null;
				einklappenJetzt(false);
			}, 4000);
		};

		/**
		 * Klappt das Panel sofort ein und setzt es fuer den naechsten
		 * Durchgang zurueck.
		 *
		 * @param {boolean} fokusWar der Fokus lag auf einem eben entfernten
		 *     Knopf des Panels
		 */
		var einklappenJetzt = function (fokusWar) {
			if (einklappen !== null) {
				window.clearTimeout(einklappen);
				einklappen = null;
			}
			// Liegt der Fokus im Panel, waehrend es sich von selbst
			// schliesst, faellt er auf <body>. Das Panel schliesst nach
			// einer Weile ohne Zutun - der Fokus muss deshalb hier
			// aufgefangen werden, nicht erst beim naechsten Tastendruck.
			var lagDrin = fokusWar || panel.contains(document.activeElement);
			panel.setAttribute('hidden', 'hidden');
			if (lagDrin) {
				fokusRetten(document.getElementById('oco-upload-button')
					|| document.getElementById('app-content'));
			}
			panel.querySelector('.oco-uploads-list').textContent = '';
			// Der Kopf gehoert mit zurueckgesetzt: hier blieb die
			// Restzeit des letzten Durchgangs stehen.
			eta('');
			zeilen = {};
			fertig = 0;
			gesamtZahl = 0;
		};

		/**
		 * Nimmt die Zeile eines abgebrochenen Uploads aus dem Kasten.
		 *
		 * Abgebrochen wird über das Kreuz an der Zeile, aber auch ohne sie:
		 * "Abbrechen" oder Escape im Konfliktdialog und Kontingent- oder
		 * Sperrfehler rufen cancelUploads() des Uploaders. Jeder Weg endet in
		 * fileuploadfail mit errorThrown 'abort'. Dort wurde die Zeile bisher
		 * übergangen - eine Ausnahme aus der Zeit, als es "Pause" gab - und
		 * blieb dauerhaft auf "Wartet" und im Zähler offen.
		 *
		 * Ein zweiter Aufruf für dieselbe Zeile ändert nichts: das Kreuz löst
		 * über abort() selbst ein fileuploadfail aus.
		 *
		 * @param {number} schl Schlüssel der Übertragung (siehe schluessel)
		 */
		var zeileEntfernen = function (schl) {
			var z = zeilen[schl];
			if (!z) {
				return;
			}
			var hatteFokus = z.contains(document.activeElement);
			// Ihre Daten stehen zu lassen hieße, dass einklappenPlanen() das
			// Panel für belegt hält.
			z.__ocoDaten = null;
			if (z.parentNode) {
				z.parentNode.removeChild(z);
			}
			delete zeilen[schl];
			if (gesamtZahl > 0) {
				gesamtZahl--;
			}
			// Keine Zeile mehr: sofort zu. Sonst stand vier Sekunden ein leerer
			// Kasten mit "0 von 0 hochgeladen" da - oder "1 von 1", wenn die
			// Zeile eines eben fertigen Uploads gleichen Namens wiederverwendet
			// worden war.
			if (!Object.keys(zeilen).length) {
				einklappenJetzt(hatteFokus);
				return;
			}
			panel.querySelector('.oco-uploads-title').textContent =
				t('core', '{done} of {total} uploaded', { done: fertig, total: gesamtZahl });
			// Der Fokus lag auf einem Knopf, den es nicht mehr gibt.
			if (hatteFokus) {
				fokusRetten(panel.querySelector('.oco-upload-cancel')
					|| panel.querySelector('.oco-uploads-close')
					|| document.getElementById('app-content'));
			}
			if (!nochOffen()) {
				eta('');
			}
			einklappenPlanen();
		};

		$(document).on('fileuploadadd', function (e, data) {
			// Einen leeren Ordner legt der Uploader nur an, ein Ende meldet er
			// dafür nicht: Seine Zeile stand dauerhaft auf "Wartet" und hielt
			// den Kasten offen.
			var dateien = (data.files || []).filter(function (f) {
				return !f.isDirectory;
			});
			// Nur was OC.Uploader hochlädt - Profilbild und Logo nutzen dasselbe
			// Werkzeug, aber keinen Uploader.
			var uploader = $(e.target).data('oc-uploader');
			if (!uploader || !dateien.length) {
				return;
			}
			if (einklappen !== null) {
				window.clearTimeout(einklappen);
				einklappen = null;
			}
			aufbauen();
			dateien.forEach(function (f) {
				var z = zeile(f);
				// Die Uebertragungsdaten an der Zeile merken - nur ueber sie
				// laesst sich der Upload anhalten und fortsetzen.
				z.__ocoDaten = data;
				// Das Kreuz braucht den Uploader, der diese Datei kennt: "Neu" in
				// den Favoriten hat einen anderen als die Dateiliste.
				z.__ocoUploader = uploader;
				// Die Zeile wird ueber den Dateinamen wiederverwendet, und die
				// Tabelle lebt nach fileuploadstop noch vier Sekunden weiter.
				// Wird dieselbe Datei in dieser Zeit erneut hochgeladen, stand
				// hier noch das Fertig-Mal des ersten Durchgangs - und Pause
				// liess die neue Uebertragung ungebremst weiterlaufen.
				z.__ocoFertig = false;
				// Nicht nur das Mal, auch das SICHTBARE des ersten Durchgangs
				// muss zurueck (R3): Text "Done", aria-valuenow=100 und die
				// --done-Klasse blieben sonst die gesamte zweite Uebertragung
				// stehen - kein spaeterer Handler entfernt sie je.
				var neuBalken = z.querySelector('.oco-upload-bar');
				if (neuBalken) {
					neuBalken.setAttribute('aria-valuenow', '0');
				}
				var neuFuellung = z.querySelector('.oco-upload-bar-fill');
				if (neuFuellung) {
					neuFuellung.style.width = '0%';
				}
				var neuZustand = z.querySelector('.oco-upload-state');
				if (neuZustand) {
					neuZustand.textContent = t('core', 'Waiting');
					neuZustand.classList.remove('oco-upload-state--done');
				}
				gesamtZahl++;
			});
			panel.querySelector('.oco-uploads-title').textContent =
				t('core', '{done} of {total} uploaded', { done: fertig, total: gesamtZahl });
			// Neuer Durchgang, neue Rechnung: die alte Restzeit stimmt fuer
			// diese Dateien nicht und wuerde bis zum ersten
			// Fortschrittsereignis eine Zahl versprechen, die niemand
			// gemessen hat.
			eta('');
			panel.removeAttribute('hidden');
		});

		$(document).on('fileuploadprogress', function (e, data) {
			if (!panel || !data.files || !data.files[0]) {
				return;
			}
			var z = zeilen[schluessel(data.files[0])];
			if (!z) {
				return;
			}
			var anteil = Math.round((data.loaded / data.total) * 100);
			z.querySelector('.oco-upload-bar-fill').style.width = anteil + '%';
			// Ein Balken ohne Rolle ist fuer die Sprachausgabe ein leerer
			// Kasten. Vorlage ist _renderQuotaBar in users.js.
			var spur = z.querySelector('.oco-upload-bar');
			if (spur) {
				spur.setAttribute('role', 'progressbar');
				spur.setAttribute('aria-valuemin', '0');
				spur.setAttribute('aria-valuemax', '100');
				spur.setAttribute('aria-valuenow', String(Math.round(anteil)));
			}
			z.querySelector('.oco-upload-state').textContent = anteil + ' %';
		});

		$(document).on('fileuploadprogressall', function (e, data) {
			if (!panel) {
				return;
			}
			var anteil = Math.round((data.loaded / data.total) * 100);
			panel.querySelector('.oco-uploads-total-fill').style.width = anteil + '%';
			var gesamtSpur = panel.querySelector('.oco-uploads-total');
			if (gesamtSpur) {
				gesamtSpur.setAttribute('role', 'progressbar');
				gesamtSpur.setAttribute('aria-valuemin', '0');
				gesamtSpur.setAttribute('aria-valuemax', '100');
				gesamtSpur.setAttribute('aria-valuenow', String(anteil));
			}
			if (data.bitrate) {
				// Aufgerundet, nicht gerundet - genau wie S.restzeitText es
				// mit Minuten und Stunden haelt. Sonst meldete eine
				// Uebertragung, der noch ein halbes Megabyte fehlt, bereits
				// "noch ca. 0 s": rechnerisch nachvollziehbar, als Auskunft
				// falsch. Mit Math.ceil ist die Null der Uebertragung
				// vorbehalten, die WIRKLICH durch ist (loaded == total) - und
				// nur die nimmt den Text unten wieder weg.
				var rest = Math.max(0, Math.ceil((data.total - data.loaded) / (data.bitrate / 8)));
				// Null Sekunden sind keine Restzeit, sondern das Ende.
				//
				// Der Text wurde bisher bei JEDEM Fortschrittsereignis
				// geschrieben und NIE zurueckgenommen. Beim letzten Ereignis
				// ist loaded == total, die Rechnung ergibt 0 - im Kopf des
				// Kastens stand danach dauerhaft "noch ca. 0 s". Und weil der
				// Kopf beim Einklappen nicht geleert wird (nur die Liste),
				// begruesste derselbe Satz den naechsten Upload, bevor
				// ueberhaupt ein Byte geflossen war.
				eta(rest > 0 ? '· ' + S.restzeitText(rest) : '');
			}
		});

		$(document).on('fileuploaddone', function (e, data) {
			if (!panel || !data.files || !data.files[0]) {
				return;
			}
			var z = zeilen[schluessel(data.files[0])];
			var uploader = $(e.target).data('oc-uploader');
			var upload = uploader && uploader.getUpload(data);
			if (z && upload && upload.finished && upload.finished.state() !== 'resolved') {
				wirdZusammengesetzt(z, upload);
				return;
			}
			fertigMelden(z);
		});

		/**
		 * Alle Blöcke einer großen Datei sind da, der Server setzt sie jetzt
		 * zusammen - bei vielen Gigabyte Minuten. Hier stand schon "Fertig",
		 * auch wenn das danach scheiterte und die Datei fehlte.
		 */
		var wirdZusammengesetzt = function (z, upload) {
			var zustand = z.querySelector('.oco-upload-state');
			var zeigen = function () {
				zustand.textContent = upload.assemblyPercent === null
					? t('files', 'Processing files...')
					: t('files', 'Processing files ({percent} %)...', { percent: upload.assemblyPercent });
			};
			zeigen();
			var takt = window.setInterval(zeigen, 1000);
			// Der Zusammenbau lässt sich nicht mehr aufhalten.
			kreuzEntfernen(z);
			upload.finished.always(function () {
				window.clearInterval(takt);
			}).then(function () {
				fertigMelden(z);
				einklappenPlanen();
			}, function () {
				zustand.textContent = t('core', 'Error');
				z.__ocoDaten = null;
				einklappenPlanen();
			});
		};

		var kreuzEntfernen = function (z) {
			var kreuz = z.querySelector('.oco-upload-cancel');
			if (!kreuz) {
				return;
			}
			// Erst entfernen, dann retten - sonst fand die Suche als
			// ersten Abbrechen-Knopf genau diesen, und der Fokus fiel
			// mit ihm auf body.
			var fokusDrin = kreuz.contains(document.activeElement);
			kreuz.parentNode.removeChild(kreuz);
			if (fokusDrin) {
				fokusRetten(panel.querySelector('.oco-upload-cancel')
					|| panel.querySelector('.oco-uploads-close')
					|| document.getElementById('app-content'));
			}
		};

		var fertigMelden = function (z) {
			if (z) {
				z.querySelector('.oco-upload-bar-fill').style.width = '100%';
				// Auch der gemeldete Wert muss ans Ende: bei einem Server im
				// selben Rechner feuert das Fortschrittsereignis oft gar
				// nicht, der Balken haette sonst dauerhaft 0 gemeldet,
				// waehrend er sichtbar voll ist.
				var fertigSpur = z.querySelector('.oco-upload-bar');
				if (fertigSpur) {
					fertigSpur.setAttribute('aria-valuenow', '100');
				}
				var zustand = z.querySelector('.oco-upload-state');
				zustand.textContent = t('core', 'Done');
				zustand.classList.add('oco-upload-state--done');
				// Diese Zeile ist durch: die gemerkten Uebertragungsdaten
				// werden freigegeben.
				z.__ocoFertig = true;
				z.__ocoDaten = null;
				// An einer hochgeladenen Datei gibt es nichts mehr
				// abzubrechen - der Knopf verschwindet, statt ins Leere zu
				// zeigen.
				kreuzEntfernen(z);
			}
			fertig++;
			panel.querySelector('.oco-uploads-title').textContent =
				t('core', '{done} of {total} uploaded', { done: fertig, total: gesamtZahl });
		};

		$(document).on('fileuploadfail', function (e, data) {
			if (!panel || !data || !data.files || !data.files[0]) {
				return;
			}
			var schl = schluessel(data.files[0]);
			var uploader = $(e.target).data('oc-uploader');
			// Entschieden wird erst nach dem fail-Rückruf des Uploaders
			// (apps/files/js/file-upload.js), der nach diesem Ereignis läuft:
			// Eine große Datei setzt er nach einem Aussetzer oder Stillstand
			// selbst fort. Ihre Zeile stand bis dahin auf "Fehler", und der
			// Kasten ging zu, obwohl weiter hochgeladen wurde.
			window.setTimeout(function () {
				var f = zeilen[schl];
				var upload = uploader && uploader.getUpload(data);
				var zustandF = f && f.querySelector('.oco-upload-state');
				if (upload && upload.isWaitingForRetry) {
					if (zustandF) {
						zustandF.textContent = t('core', 'Waiting');
					}
					eta('');
					return;
				}
				// Abgebrochen, nicht gescheitert: weder Fehler noch Warten,
				// sondern weg - wie mit dem Kreuz an der Zeile.
				if (data.errorThrown === 'abort') {
					zeileEntfernen(schl);
					return;
				}
				if (f) {
					f.__ocoFertig = true;
					f.__ocoDaten = null;
				}
				// Sichtbar machen, dass diese Zeile gescheitert ist. Sie stand
				// sonst bis in alle Ewigkeit auf "Wartet" - der Grund
				// (Kontingent, Netz) steht in der Meldung oben, hier stand
				// eine Unwahrheit.
				if (zustandF) {
					zustandF.textContent = t('core', 'Error');
					zustandF.classList.remove('oco-upload-state--done');
				}
				// Nach einem Fehlschlag laeuft nichts mehr, wofuer eine Restzeit
				// gaelte - der Kopf sagte sonst weiter etwas voraus.
				if (!nochOffen()) {
					eta('');
				}
				einklappenPlanen();
			}, 0);
		});

		$(document).on('fileuploadstop', function () {
			if (!panel) {
				return;
			}
			var gesamtEnde = panel.querySelector('.oco-uploads-total');
			if (gesamtEnde) {
				gesamtEnde.setAttribute('aria-valuenow', '100');
			}
			// Ende der Uebertragung: es bleibt keine Zeit mehr uebrig.
			// Angehaltene Uebertragungen ausgenommen - dort geht es weiter,
			// und die letzte gerechnete Zeit ist die beste Auskunft, die es
			// gibt.
			if (!nochOffen()) {
				eta('');
			}
			// Das Panel klappt nach vier Sekunden ein, wie im Entwurf - aber
			// nur, wenn nichts mehr offen ist (siehe einklappenPlanen).
			einklappenPlanen();
		});
	};

	/* ======================================================================
	 * 4b. Screen 3 — Geteilt
	 * ==================================================================== */

	/** Die drei Freigabeansichten des Servers, in der Reihenfolge des Entwurfs. */
	var GETEILT = ['sharingin', 'sharingout', 'sharinglinks'];

	/**
	 * Die Spalte "Rechte" mit den Chips Bearbeiten und Ansehen.
	 *
	 * Die Spalte bedeutet in beide Richtungen etwas anderes, und die Daten
	 * stehen entsprechend woanders:
	 *
	 *   Mit mir geteilt   was ICH darf            -> data-permissions der Zeile
	 *   Von mir geteilt   was die ANDEREN duerfen -> die Freigabe-Schnittstelle
	 *
	 * Ausdruecklich NICHT data-share-permissions: das Attribut beschreibt, was
	 * mit der Datei weitergegeben werden DARF - eine Eigenschaft der Datei,
	 * nicht der einzelnen Freigabe (apps/files_sharing/js/share.js leitet es
	 * aus fileData.permissions ab). Die ausfuehrliche Begruendung samt
	 * Messwerten steht weiter unten an der Aufrufstelle.
	 *
	 * Die Beschriftung traegt beides ("Bearbeiten" / "Ansehen"), die Quelle
	 * nicht. Wer hier nur ein Feld liest, zeigt in einer der beiden Ansichten
	 * verlaesslich das Falsche.
	 *
	 * Massgeblich ist das Recht zum Aendern (UPDATE, Bit 2). Alles darunter ist
	 * Lesen; alles darueber (Anlegen, Loeschen, Weitergeben) setzt Aendern
	 * voraus und aendert an der Aussage nichts.
	 */
	var RECHT_AENDERN = 2;

	/**
	 * Die Karte "Aktive oeffentliche Links" ueber der Liste.
	 *
	 * Anders als die Tabellenspalte kennt sie keine Gegenrichtung: bei einem
	 * oeffentlichen Link sind die Rechte immer die des Empfaengers, es gibt
	 * kein "was ich darf". Die Karte zeigt deshalb je Link die Adresse, das
	 * Recht und den Weg, ihn zurueckzunehmen.
	 *
	 * Gezeichnet wird aus den Daten, die die Ansicht selbst geholt hat
	 * (apps/files_sharing/js/sharedfilelist.js meldet sie mit dem Ereignis
	 * "oco-linkfreigaben"), im selben Schritt wie die Zeilen der Liste. Vorher
	 * fragte die Karte eigens nach und wuchs nach dem ersten Bild - die Ansicht
	 * sprang (Layout-Verschiebung 0,12), und es gingen zwei Anfragen statt
	 * einer. Die Adresse (url) steht in den Rohdaten; die Dateiliste selbst
	 * uebernimmt sie nicht.
	 */
	S.linkCard = function () {
		if (document.__ocoLinkkarte || !window.jQuery || !window.OC) {
			return;
		}
		document.__ocoLinkkarte = true;

		var zeichnen = function (karte, links) {
			var zahl = karte.querySelector('.oco-card-count');
			var liste = karte.querySelector('.oco-linkcard-rows');
			liste.textContent = '';
			zahl.textContent = links.length
				? '· ' + n('core', '%n entry', '%n entries', links.length)
				: '';
			if (!links.length) {
				liste.appendChild(el('p', 'oco-dash-empty',
					t('files_sharing', 'Active public links')));
				return;
			}
			links.forEach(function (freigabe) {
				var zeile = el('div', 'oco-linkcard-row');

				var name = el('div', 'oco-linkcard-name',
					String(freigabe.file_target || freigabe.path || '').replace(/^[/]+/, ''));
				zeile.appendChild(name);

				// Die Adresse steht in einem Feld, nicht als Text: so laesst
				// sie sich mit der Tastatur auswaehlen und kopieren. Ein
				// mehrzeiliges Feld, weil die Adresse umbrechen muss - in einem
				// einzeiligen war sie bis 1024 Pixel rechts abgeschnitten.
				var feld = document.createElement('textarea');
				feld.rows = 2;
				feld.className = 'oco-linkcard-url';
				feld.readOnly = true;
				feld.value = freigabe.url || '';
				feld.setAttribute('aria-label', t('core', 'Link'));
				zeile.appendChild(feld);

				var rechte = parseInt(freigabe.permissions, 10);
				var darfAendern = !isNaN(rechte) && (rechte & RECHT_AENDERN) === RECHT_AENDERN;
				var chip = el('span',
					'oco-chip ' + (darfAendern ? 'oco-chip--edit' : 'oco-chip--view'));
				// Vorgelesen wird sonst ein nacktes "Ansehen" - das klingt wie
				// die Beschriftung einer Schaltflaeche, und genau die
				// Verwechslung soll hier weg. In der Rechte-Spalte der
				// geteilten Ansichten (S.shareRights) steht der Vorspann
				// bewusst NICHT: dort traegt die Spalte schon die Ueberschrift
				// "Rechte", und die Ansage wuerde sich verdoppeln.
				chip.appendChild(el('span', 'hidden-visually',
					t('files_sharing', 'Rights') + ': '));
				chip.appendChild(document.createTextNode(
					darfAendern ? t('files_sharing', 'Can edit') : t('files_sharing', 'Can view')));
				zeile.appendChild(chip);

				var weg = el('button', 'oco-btn-danger oco-linkcard-revoke',
					t('files_sharing', 'Revoke'));
				weg.setAttribute('type', 'button');
				weg.addEventListener('click', function () {
					if (!OC.dialogs || typeof OC.dialogs.confirm !== 'function') {
						return;
					}
					OC.dialogs.confirm(
						t('files_sharing', 'Revoke') + ': ' + (freigabe.url || ''),
						t('files_sharing', 'Revoke'),
						function (ja) {
							if (!ja) {
								return;
							}
							jQuery.ajax({
								url: OC.linkToOCS('apps/files_sharing/api/v1', 2)
									+ 'shares/' + freigabe.id,
								type: 'DELETE',
								headers: { 'OCS-APIREQUEST': 'true' }
							}).always(function () {
								var l = S.laufendeListe();
								if (l && typeof l.reload === 'function') {
									l.reload();
								}
							});
						},
						true,
						t('core', 'Cancel'),
						t('files_sharing', 'Revoke')
					);
				});
				zeile.appendChild(weg);

				liste.appendChild(zeile);
			});
		};

		jQuery(document).on('oco-linkfreigaben', function (ereignis) {
			var behaelter = ansichtsBehaelter('sharinglinks');
			if (!behaelter) {
				return;
			}
			var karte = behaelter.querySelector('.oco-linkcard-list');
			if (!karte) {
				karte = el('section', 'oco-linkcard-list');
				var kopf = el('div', 'oco-card-head');
				kopf.appendChild(el('span', 'oco-card-title',
					t('files_sharing', 'Active public links')));
				kopf.appendChild(el('span', 'oco-card-count'));
				karte.appendChild(kopf);
				karte.appendChild(el('div', 'oco-linkcard-rows'));
				behaelter.insertBefore(karte, behaelter.firstChild);
			}
			zeichnen(karte, (ereignis.freigaben || []).filter(function (f) {
				return parseInt(f.share_type, 10) === 3;
			}));
		});
	};

	/* ======================================================================
	 * Screen 8 - Konto- und Speicherkarte
	 * ==================================================================== */

	/**
	 * Tastaturbedienung fuer den Hochladeknopf am Profilbild.
	 *
	 * Vorgeschichte: die Seite zeigte ZWEI Bilder und drei bis vier Knoepfe
	 * fuer dieselbe Sache. Oben baute dieses Skript eine eigene Kontokarte mit
	 * einem zweiten Avatar und der Pille "Bild aendern", die nichts weiter tat,
	 * als auf den vorhandenen Hochladeknopf zu klicken; darunter stand das
	 * echte Formular mit Bild, Hochladen, "Aus Dateien waehlen" und
	 * "Bild entfernen". Die Regel, die das Original ausblenden sollte, wog
	 * (0,1,2,1) und verlor gegen den Aufbau bei (0,3,1,0) - sie hat nie
	 * gegriffen. Nutzerbefund: "2 upload sachen die ich nicht verstehe".
	 *
	 * Geloest wurde das durch Loeschen, nicht durch Verstecken: die
	 * nachgebaute Karte ist weg, das echte Formular ist die Kontokarte. Damit
	 * verschwinden der zweite Avatar, die Pille, ihr Klick-Umweg und der
	 * MutationObserver, der das Kartenbild nachziehen musste.
	 *
	 * Uebrig bleibt eine Luecke, die die Pille zufaellig gedeckt hatte: sie war
	 * der EINZIGE Weg, das Bild mit der Tastatur zu wechseln. Der eigentliche
	 * Ausloeser ist ein <label>, also von Haus aus kein Bedienelement, und das
	 * Dateifeld dahinter traegt .hiddenuploadfield (0 x 0) - Chrome nimmt ein
	 * Element ohne Rahmenkasten aus der Tabfolge (gemessen: der Tabgang ging
	 * vom Knopf "Aus Dateien waehlen" direkt zum Namensfeld). Das Label traegt
	 * jetzt role und tabindex aus der Vorlage; hier kommt die Taste dazu.
	 */
	S.avatarHochladenTaste = function () {
		var knopf = document.getElementById('uploadavatarbutton');
		if (!knopf || knopf.__ocoTaste) {
			return;
		}
		knopf.__ocoTaste = true;
		knopf.addEventListener('keydown', function (ev) {
			// Enter und Leertaste - beides, weil das Element sich als Knopf
			// ausgibt und ein Knopf auf beides reagiert.
			if (ev.key !== 'Enter' && ev.key !== ' ' && ev.key !== 'Spacebar') {
				return;
			}
			// Ohne das rollt die Leertaste die Seite.
			ev.preventDefault();
			// Der Klick auf das Label oeffnet den Dateidialog ueber die
			// for-Verknuepfung - nachgemessen, nicht angenommen: ein
			// Klicklauscher am Dateifeld feuert dabei.
			knopf.click();
		});
	};

	/**
	 * Der zweifarbige Speicherbalken.
	 *
	 * Der Entwurf trennt Belegtes vom Papierkorb: was im Papierkorb liegt,
	 * zaehlt zwar zum Speicher, laesst sich aber mit einem Griff freimachen.
	 * Ein einfarbiger Balken verschweigt das.
	 */
	/*
	 * Die Speicherkarte hat hier nichts mehr zu tun.
	 *
	 * Eine erste Fassung baute den Papierkorbanteil und "Speicher erweitern"
	 * im Browser zusammen - aus 'oc_appconfig.files_trashbin' und
	 * 'oc_appconfig.core.storageUpgradeUrl'. Beide gibt es nicht; der Zweig
	 * lief nie. Beides steht jetzt im Panel (settings/Panels/Personal/Quota.php)
	 * und im Template, wo die Zahlen herkommen: die Groesse des Papierkorbs
	 * kennt nur der Server, und ein Balken, dessen zweiter Abschnitt erst nach
	 * dem Zeichnen dazukommt, springt.
	 */

	/* ======================================================================
	 * Screen 9 - die Benutzertabelle verdichten
	 * ==================================================================== */

	/**
	 * Die Nebenspalten wandern in ein Ueberlaufmenue je Zeile.
	 *
	 * Der Entwurf zeigt sieben Spalten, der Kern liefert fuenfzehn. Naheliegend
	 * waere, die ueberzaehligen zu entfernen - das waere aber falsch: dieselben
	 * Spalten steuert die Spaltenauswahl am Fuss der Unternavigation. Ein
	 * Haekchen wuerde dann eine Spalte einschalten, die es nicht mehr gibt.
	 *
	 * Deshalb wird verdichtet statt entfernt. Die Nebenspalten bleiben im
	 * Markup und unter der Herrschaft ihrer Schalter; sichtbar sind sie nicht
	 * mehr als eigene Spalte, sondern im Ueberlaufmenue der Zeile. Wer eine
	 * Spalte abschaltet, sieht sie auch dort nicht - die Verdichtung aendert,
	 * WO etwas steht, nicht OB.
	 */
	// Was hier steht, verschwindet als Spalte und erscheint im Menue.
	//
	// "Letzter Zugriff" steht bewusst NICHT darin: der Entwurf fuehrt ihn als
	// eigene Spalte (Screen 9: "Letzter Zugriff 120").
	//
	// Die untergeordneten Administratoren standen hier kurzzeitig - das war ein
	// schwerer Fehler. Diese Spalte traegt keine Anzeige, sondern eine
	// Auswahl: ueber sie werden Gruppenadministratorrechte vergeben. Wer sie
	// versteckt, nimmt die Funktion aus der Oberflaeche, und das Menue haette
	// sie nur als Text gezeigt. Verdichtet wird deshalb ausschliesslich, was
	// reine Anzeige ist.
	// Geprueft ist jede einzelne, nicht nur die, die auffiel: die drei hier
	// sind im Markup leere Zellen (part.userlist.php:93-95), die erst per JS
	// mit Text gefuellt werden - reine Anzeige.
	//
	// 'password' stand hier und war derselbe Fehler wie bei den
	// Gruppenadministratoren: die Zelle traegt neben den Punkten einen Knopf
	// "neues Passwort setzen". Mit display:none faellt er aus dem Renderbaum -
	// nicht klickbar, nicht fokussierbar -, und das Menue haette nur die
	// Zeichenkette der Punkte gezeigt. Im Auslieferungszustand
	// (umgmt_show_password) haette damit niemand mehr ein Passwort setzen
	// koennen, und das ist der Notausgang, wenn sich jemand ausgesperrt hat.
	var NEBENSPALTEN = [
		{ zelle: 'storageLocation', kopf: 'storageLocation' },
		{ zelle: 'userBackend',     kopf: 'userBackend' },
		{ zelle: 'creationTime',    kopf: 'creationTime' }
	];

	S.userTable = function () {
		var liste = document.getElementById('userlist');
		if (!liste || document.body.id !== 'body-settings') {
			return;
		}
		var kopfzeile = liste.querySelector('thead tr');
		if (!kopfzeile) {
			return;
		}

		// Keine eigene Spalte für „Mehr“: der Knopf steht in der Namenszelle
		// (S.userRowMenu). Eine Spalte am rechten Rand musste kleben, um bei
		// 1440 Pixeln erreichbar zu sein - und lag dann über den Stiften der
		// Spalten darunter (Bild 47, Befund K1).

		var zeilen = liste.querySelectorAll('tbody tr');
		for (var i = 0; i < zeilen.length; i++) {
			var tr = zeilen[i];
			// Die Zeilen tragen keine Kennung - gemessen haben sie ueberhaupt
			// keine Attribute ausser dem style der Vorlagenzeile. Erkennbar
			// sind echte Zeilen an ihrer Namenszelle mit Inhalt; die Vorlage,
			// aus der die Liste klont, ist leer und per style versteckt.
			// th, nicht td: die Namenszelle ist die Zeilenueberschrift
			// (th.name mit scope=row).
			var namenszelle = tr.querySelector('th.name, td.name');
			if (!namenszelle || !namenszelle.textContent.trim()) {
				continue;
			}
			if ((tr.getAttribute('style') || '').indexOf('display:none') >= 0
				|| (tr.getAttribute('style') || '').indexOf('display: none') >= 0) {
				continue;
			}
			S.userRowAvatar(tr);
			S.userRowStatus(tr);
			S.userRowMenu(tr);
			S.userRowNamen(tr);
		}
	};

	/**
	 * Liest den Kontonamen aus der Zeilenüberschrift.
	 *
	 * Nur aus seinem eigenen Element (settings/js/users/users.js): In der Zelle
	 * stehen auch das Bild mit dem Anfangsbuchstaben, der Gast-Chip und das
	 * Menü „Mehr“. Aus der ganzen Zelle gelesen hieß eine Zeile „Löschen:
	 * kollegeAls Benutzer anmelden“.
	 */
	function zeilenKonto(tr) {
		var name = tr.querySelector('.oco-kontoname');
		return name ? name.textContent.replace(/\s+/g, ' ').trim() : '';
	}

	/**
	 * Trägt den Kontonamen in die Vorlese-Namen einer Benutzerzeile.
	 * Nur aria-Attribute; Markup und Abläufe bleiben unberührt.
	 *
	 * Gemessen (Tab-Protokoll Runde 5, Benutzerverwaltung): bei zwei Konten
	 * standen im Tab-Weg zweimal "Vollständigen Namen ändern", zweimal
	 * "Neues Passwort setzen", zweimal "Gruppenadministrator für" und
	 * dreimal "Gruppen" - kein Halt sagte, WESSEN Zeile er bedient. Bei
	 * fünfzig Konten sind das fünfzig gleiche Namen hintereinander.
	 *
	 * Das Kontingentfeld und das Überlaufmenü führen den Namen bereits
	 * ("Quota: admin" aus settings/js/users/users.js, "Mehr: admin" aus
	 * userRowMenu) - dieselbe Schreibweise gilt hier weiter.
	 *
	 * Der Wortlaut kommt aus dem Bestand: was am Element steht, bleibt
	 * stehen, es kommt nur der Doppelpunkt und der Name dahinter. So
	 * braucht es keine neuen Textschlüssel, und die Übersetzung bleibt die
	 * der App.
	 */
	S.userRowNamen = function (tr) {
		var wer = zeilenKonto(tr);
		if (!wer) {
			return;
		}
		var stellen = function (el2, grund) {
			if (!el2) {
				return;
			}
			var wort = (grund || '').replace(/\s+/g, ' ').trim();
			var endung = ': ' + wer;
			if (!wort || wort.slice(-endung.length) === endung) {
				return;
			}
			var soll = wort + ': ' + wer;
			if (el2.getAttribute('aria-label') !== soll) {
				el2.setAttribute('aria-label', soll);
			}
		};

		// Die Stifte an Name, Passwort und Post: der Kern setzt den Wortlaut
		// als aria-label UND als title. Der title wird mitgezogen, sonst
		// zeigt der Mauszeiger etwas anderes an, als vorgelesen wird
		// (WCAG 2.5.3 - der sichtbare Name muss im Vorlese-Namen stecken).
		var stifte = tr.querySelectorAll('td.displayName button.action, '
			+ 'td.password button.action, td.mailAddress button.action');
		for (var i = 0; i < stifte.length; i++) {
			var grund = stifte[i].getAttribute('data-oco-grund')
				|| stifte[i].getAttribute('aria-label') || '';
			if (grund) {
				stifte[i].setAttribute('data-oco-grund', grund);
				stellen(stifte[i], grund);
				if (stifte[i].getAttribute('title')) {
					stifte[i].setAttribute('title', grund + ': ' + wer);
				}
			}
		}

		// Gruppen und Gruppenadministration: zwei gleich gebaute Wähler in
		// jeder Zeile, im Anlegen-Formular steht ein dritter mit demselben
		// Wortlaut. Ihr Name folgt der Auswahl („Gruppen: Technik“, siehe
		// UserList._updateGroupListLabel) und wird deshalb jedes Mal frisch
		// gelesen statt wie bei den Stiften gemerkt: sonst nannte er nach einer
		// Änderung die alten Gruppen (gemessen: sichtbar „admin“, Name „Gruppen:
		// Keine Gruppe: neu“, WCAG 2.5.3).
		var waehler = tr.querySelectorAll('.groupsListContainer');
		for (var j = 0; j < waehler.length; j++) {
			stellen(waehler[j], waehler[j].getAttribute('aria-label'));
		}

		// Der Löschen-Anker trägt nur "Löschen" - in einer Liste von Konten
		// ist das der gefährlichste gleichlautende Halt überhaupt.
		var loeschen = tr.querySelector('td.remove a.action, td.remove .delete, .oco-row-menu a.delete');
		if (loeschen) {
			// Das Symbol darin entsteht ohne alt (settings/js/users/users.js).
			// Ohne Alternativtext liest manches Vorleseprogramm den Dateinamen
			// des Bildes vor; den Namen trägt der Anker.
			var lbild = loeschen.querySelector('img');
			if (lbild && lbild.getAttribute('alt') === null) {
				lbild.setAttribute('alt', '');
			}
			var lgrund = loeschen.getAttribute('data-oco-grund')
				|| loeschen.getAttribute('aria-label')
				|| (loeschen.textContent || '').replace(/\s+/g, ' ').trim()
				|| loeschen.getAttribute('title') || '';
			if (lgrund) {
				loeschen.setAttribute('data-oco-grund', lgrund);
				stellen(loeschen, lgrund);
			}
		}
	};

	/**
	 * Gleiche Namen, andere Ziele in der Einstellungsnavigation.
	 * Nur aria-Attribute; Markup und Abläufe bleiben unberührt.
	 *
	 * Gemessen (Tab-Protokoll Runde 5, Einstellungen): die Liste führt
	 * "Sicherheit" und "Zusätzlich" je zweimal - einmal unter "Persönlich",
	 * einmal unter der Verwaltung. Sehend ist der Unterschied da, die
	 * Zwischenüberschrift steht darüber. Wer die Liste der Verweise
	 * abhören lässt oder mit Tab von Halt zu Halt geht, bekommt zweimal
	 * dasselbe Wort für zwei verschiedene Seiten (WCAG 2.4.4).
	 *
	 * Ergänzt wird nur dort, wo ein Name wirklich doppelt vorkommt - sonst
	 * stünde hinter jedem Eintrag eine Klammer, die niemand braucht. Der
	 * sichtbare Text bleibt vollständig im Vorlese-Namen enthalten
	 * (WCAG 2.5.3), die Klammer kommt hinten dran. Der Abschnittsname kommt
	 * aus der Zwischenüberschrift selbst - kein neuer Textschlüssel, keine
	 * zweite Übersetzung, die auseinanderlaufen könnte.
	 */
	S.settingsNavNamen = function () {
		var liste = document.querySelector('#app-navigation ul');
		if (!liste || document.body.id !== 'body-settings') {
			return;
		}
		var eintraege = [];
		var abschnitt = '';
		var kinder = liste.children;
		for (var i = 0; i < kinder.length; i++) {
			var li = kinder[i];
			if (li.classList.contains('divider')) {
				abschnitt = li.textContent.replace(/\s+/g, ' ').trim();
				continue;
			}
			var a = li.querySelector('a');
			if (!a) {
				continue;
			}
			var wort = (a.textContent || '').replace(/\s+/g, ' ').trim();
			if (!wort) {
				continue;
			}
			eintraege.push({ a: a, wort: wort, abschnitt: abschnitt });
		}

		var zaehler = {};
		for (var j = 0; j < eintraege.length; j++) {
			zaehler[eintraege[j].wort] = (zaehler[eintraege[j].wort] || 0) + 1;
		}
		for (var k = 0; k < eintraege.length; k++) {
			var e = eintraege[k];
			var soll = (zaehler[e.wort] > 1 && e.abschnitt)
				? e.wort + ' (' + e.abschnitt + ')' : null;
			if (soll) {
				if (e.a.getAttribute('aria-label') !== soll) {
					e.a.setAttribute('aria-label', soll);
					// Die Marke sagt: dieser Wert stammt von hier.
					e.a.setAttribute('data-oco-klammer', '1');
				}
			} else if (e.a.hasAttribute('data-oco-klammer')) {
				// Wird ein doppelter Name wieder eindeutig, verschwindet auch
				// die Klammer - aber nur die eigene. Ohne die Marke räumte
				// diese Schleife JEDES aria-label an dieser Liste ab, auch
				// eines, das eine Vorlage oder eine App gesetzt hat: start()
				// läuft bei jeder Änderung an #content erneut (gemessen: ein
				// fremd gesetztes aria-label war nach rund 120 ms weg).
				e.a.removeAttribute('aria-label');
				e.a.removeAttribute('data-oco-klammer');
			}
		}
	};

	/**
	 * Das Bild wandert in die Namenszelle.
	 *
	 * Damit faellt eine Spalte weg, ohne dass etwas verlorengeht - der Name
	 * traegt sein Bild ohnehin. Verschoben wird der vorhandene Knoten, nicht
	 * geklont: die Avatar-Funktion der App zeichnet weiter hinein.
	 */
	S.userRowAvatar = function (tr) {
		var bild = tr.querySelector('td.avatar .avatardiv');
		var name = tr.querySelector('th.name, td.name');
		if (!bild || !name || name.querySelector('.avatardiv')) {
			return;
		}
		name.insertBefore(bild, name.firstChild);
	};

	/**
	 * Der Statuschip in der Kontingentspalte.
	 *
	 * Der Entwurf kennt "Voll" - erreicht ein Konto sein Kontingent, steht das
	 * in der Zeile, nicht erst im Balken darunter. Gelesen wird, was die App
	 * ohnehin ausrechnet.
	 */
	S.userRowStatus = function (tr) {
		// Am vorhandenen Signal, nicht an der Balkenbreite: die Benutzerliste
		// setzt 'oco-full' an der Zelle „Belegt“ (td.quota.usage), sobald das
		// Kontingent neunzig Prozent erreicht (settings/js/users/users.js).
		// Gelesen wurde bisher td.quota - das ist die erste Zelle mit dieser
		// Klasse, die Auswahl des Kontingents. Dort steht 'oco-full' nie, der
		// Chip entstand nie.
		var zelle = tr.querySelector('td.usage');
		if (!zelle) {
			return;
		}
		var chip = zelle.querySelector('.oco-chip--full');
		var voll = zelle.classList.contains('oco-full');
		if (voll && !chip) {
			zelle.appendChild(el('span', 'oco-chip oco-chip--full', t('settings', 'Full')));
		} else if (!voll && chip) {
			// Kontingent erhöht oder Dateien gelöscht: der Chip geht mit.
			chip.parentNode.removeChild(chip);
		}
	};

	/**
	 * Das Ueberlaufmenue am Zeilenende.
	 *
	 * Es zeigt genau die Nebenspalten, die ihr Schalter eingeschaltet hat -
	 * eine abgeschaltete Spalte traegt in der Zeile keine Zelle mit Inhalt und
	 * erscheint deshalb auch hier nicht.
	 */
	var zeilenMenueZaehler = 0;
	S.userRowMenu = function (tr) {
		// Der Vorlese-Name trägt den Benutzer der Zeile - "Mehr" allein
		// sagt bei vielen Zeilen nicht, wessen Menü sich öffnet (Tab-
		// Protokoll, Auftrag C). Denselben Namen setzt userRowNamen an die
		// übrigen Halte der Zeile; er wird deshalb an EINER Stelle
		// ermittelt (zeilenKonto). Stand die Regel hier ein zweites Mal
		// wortgleich, hieße dieselbe Zeile nach der ersten Änderung an nur
		// einer der beiden Stellen "Mehr: max" und "Löschen: max.mustermann".
		var wer = zeilenKonto(tr);
		var beschriftung = wer ? t('core', 'More') + ': ' + wer : t('core', 'More');
		var vorhanden = tr.querySelector('.oco-row-more');
		if (vorhanden) {
			if (vorhanden.getAttribute('aria-label') !== beschriftung) {
				vorhanden.setAttribute('aria-label', beschriftung);
			}
			return;
		}
		// Der Knopf steht in der Namenszelle, rechts neben dem Namen. Sie klebt
		// beim waagerechten Rollen links (settings.css) - „Mehr“ ist damit in
		// jeder Breite sichtbar, ohne eine klebende Spalte am rechten Rand,
		// unter der die übrigen Spalten verschwanden (Befund K1).
		var zelle = tr.querySelector('th.name');
		if (!zelle || zelle.querySelector('.oco-name-mehr')) {
			return;
		}
		var halter = el('span', 'oco-name-mehr');
		// Kein Menü, sondern ein aufklappbarer Bereich (Disclosure): er
		// zeigt Angaben der Zeile als Beschreibungsliste und höchstens eine
		// Aktion. Als role=menu enthielt er Einträge, mit denen sich nichts
		// tun ließ - eine Sprachausgabe meldete „Menüpunkt“ für reinen Text
		// (WCAG 1.3.1, 4.1.2).
		zeilenMenueZaehler++;
		var knopf = el('button', 'oco-row-more');
		knopf.setAttribute('type', 'button');
		knopf.setAttribute('aria-expanded', 'false');
		knopf.setAttribute('aria-controls', 'oco-row-menu-' + zeilenMenueZaehler);
		knopf.setAttribute('aria-label', beschriftung);
		knopf.appendChild(symbol('actions/more.svg', 'oco-icon'));

		var menue = el('div', 'oco-row-menu');
		menue.id = 'oco-row-menu-' + zeilenMenueZaehler;
		menue.hidden = true;

		var fuellen = function () {
			// Nur die Anzeigezeilen raeumen, nicht das ganze Menue: die
			// Einladungs-Aktion ist ein verschobener Knopf aus der Zeile. Ein
			// textContent = '' haette ihn beim zweiten Oeffnen endgueltig
			// geloescht - er steht nirgends sonst mehr.
			var alteZeilen = menue.querySelectorAll('.oco-row-menu-liste, .oco-row-menu-empty');
			for (var a = 0; a < alteZeilen.length; a++) {
				alteZeilen[a].parentNode.removeChild(alteZeilen[a]);
			}
			var liste = el('dl', 'oco-row-menu-liste');
			NEBENSPALTEN.forEach(function (spalte) {
				var quelle = tr.querySelector('td.' + spalte.zelle);
				// Kopfzellen tragen teils Klassen, teils IDs. Ein Selektor, der
				// nur eine Form kennt, laeuft beim naechsten Eintrag wieder ins
				// Leere - genau das ist bei headerAvatar schon passiert.
				var kopfZelle = document.querySelector('#userlist thead th.' + spalte.kopf)
					|| document.getElementById(spalte.kopf);
				if (!quelle || !kopfZelle) {
					return;
				}
				// Abgeschaltete Spalten bleiben abgeschaltet. Erkennbar ist das
				// am Inline-Stil: den setzt die Spaltenauswahl. Das Blatt
				// versteckt diese Spalten ohnehin - an der Darstellung liesse
				// sich beides nicht auseinanderhalten.
				if ((kopfZelle.style.display || '') === 'none') {
					return;
				}
				var wert = quelle.textContent.trim();
				if (!wert) {
					return;
				}
				var eintrag = el('div', 'oco-row-menu-item');
				eintrag.appendChild(el('dt', 'oco-row-menu-label',
					kopfZelle.textContent.trim()));
				eintrag.appendChild(el('dd', 'oco-row-menu-value', wert));
				liste.appendChild(eintrag);
			});
			if (liste.childElementCount) {
				// Vor die Aktion, die schon im Bereich stehen kann.
				menue.insertBefore(liste, menue.firstChild);
			}
			// Aktionen, die keine eigene Spalte mehr brauchen. Der Knopf
			// wandert hinein, statt neu gebaut zu werden - so behaelt er seine
			// Zuhoerer und tut genau das, was er vorher tat.
			var einladung = tr.querySelector('td.resendInvitationEmail button, '
				+ 'td.resendInvitationEmail .action');
			if (einladung && !menue.contains(einladung)) {
				einladung.classList.add('oco-row-menu-action');

				// Sichtbare Beschriftung, im selben Zeilenraster wie die
				// uebrigen Eintraege.
				//
				// Verschoben wurde bisher nur der nackte Anker: ein Bild mit
				// leerem alt und ein title-Attribut, das der Tooltip zur
				// Laufzeit wegnimmt. Im Menue klebte deshalb unter drei
				// sauber gesetzten Zeilen ein kleiner Briefumschlag ganz
				// links, ohne ein Wort - man erkannte weder, dass es eine
				// Aktion ist, noch welche. Der Vorlesename war gesetzt,
				// sichtbar war nichts.
				if (!einladung.querySelector('.oco-row-menu-label')) {
					var bild = einladung.querySelector('img');
					if (bild) {
						// 16 Pixel wie jedes andere Symbol der Schale.
						bild.classList.add('oco-icon');
					}
					einladung.appendChild(el('span', 'oco-row-menu-label',
						t('settings', 'Resend invitation email')));
					// Zwei Masse von Hand, weil sie aus einer Regel stammen,
					// die diesen Anker noch fuer ein 16-Pixel-Symbol in der
					// Zeile haelt: 'tr .action' aus core/css/styles.css gibt
					// ihm feste 16x16, und die Ruhedeckkraft der
					// Benutzerliste zeichnet ihn blass. Als volle Menuezeile
					// braucht er seine eigene Hoehe und volle Deckkraft.
					einladung.style.height = 'auto';
					einladung.style.opacity = '1';
				}

				menue.appendChild(einladung);
			}

			// Löschen wandert ebenso hinein: Seine Spalte klebte am rechten
			// Rand und lag über den Spalten darunter. Der Zuhörer hängt am
			// Tabellenrumpf (settings/js/users/users.js, '.delete') und
			// findet das Konto über die Zeile - beides bleibt gleich.
			var loeschen = tr.querySelector('td.remove a.delete');
			if (loeschen && !menue.contains(loeschen)) {
				loeschen.classList.add('oco-row-menu-action');
				if (!loeschen.querySelector('.oco-row-menu-label')) {
					var loeschBild = loeschen.querySelector('img');
					if (loeschBild) {
						loeschBild.classList.add('oco-icon');
					}
					loeschen.appendChild(el('span', 'oco-row-menu-label', t('settings', 'Delete')));
					loeschen.style.height = 'auto';
					loeschen.style.opacity = '1';
					loeschen.style.visibility = 'visible';
				}
				menue.appendChild(loeschen);
			}

			// Leer ist das Menue, wenn nach dem Fuellen nichts drinsteht - so
			// gemessen, nicht mitgezaehlt. Die fruehere Buchfuehrung
			// (var leer = !!querySelector('.oco-row-menu-action')) war
			// verdreht: bei abgeschalteten Nebenspalten (Auslieferungszustand)
			// blieb "leer" falsch, und der Klick auf "…" zeigte einen leeren
			// weissen Kasten (Nutzerbefund 08.09.).
			if (!menue.childElementCount) {
				menue.appendChild(el('div', 'oco-row-menu-item oco-row-menu-empty',
					t('settings', 'No entries')));
			}
		};

		knopf.addEventListener('click', function (e) {
			e.stopPropagation();
			var offen = menue.hidden;
			// Nur eines auf einmal.
			var andere = document.querySelectorAll('.oco-row-menu');
			for (var k = 0; k < andere.length; k++) {
				andere[k].hidden = true;
				var anderKnopf = andere[k].parentElement
					? andere[k].parentElement.querySelector('.oco-row-more') : null;
				if (anderKnopf) {
					anderKnopf.setAttribute('aria-expanded', 'false');
				}
			}
			if (offen) {
				fuellen();
				menue.hidden = false;
				knopf.setAttribute('aria-expanded', 'true');
			}
		});

		// Der Fokus bleibt beim Öffnen auf dem Knopf; Tab führt zur Aktion
		// im Bereich. Verlässt der Fokus die Zelle, klappt der Bereich zu -
		// offen läge er über den Zeilen darunter.
		zelle.addEventListener('focusout', function (e) {
			if (menue.hidden || (e.relatedTarget && zelle.contains(e.relatedTarget))) {
				return;
			}
			menue.hidden = true;
			knopf.setAttribute('aria-expanded', 'false');
		});

		if (!document.body.__ocoRowMenuZu) {
			document.body.__ocoRowMenuZu = true;
			document.addEventListener('click', function () {
				var offene = document.querySelectorAll('.oco-row-menu:not([hidden])');
				for (var m = 0; m < offene.length; m++) {
					offene[m].hidden = true;
					var kn = offene[m].parentElement
						? offene[m].parentElement.querySelector('.oco-row-more') : null;
					if (kn) {
						kn.setAttribute('aria-expanded', 'false');
					}
				}
			});
			document.addEventListener('keydown', function (e) {
				if (e.key !== 'Escape') {
					return;
				}
				var offene = document.querySelectorAll('.oco-row-menu:not([hidden])');
				for (var m = 0; m < offene.length; m++) {
					offene[m].hidden = true;
					var kn = offene[m].parentElement
						? offene[m].parentElement.querySelector('.oco-row-more') : null;
					if (kn) {
						kn.setAttribute('aria-expanded', 'false');
						kn.focus();
					}
				}
			});
		}

		halter.appendChild(knopf);
		halter.appendChild(menue);
		zelle.appendChild(halter);
	};

	S.shareRights = function () {
		var aktiv = document.querySelector(
			'#oco-appnav-slot #app-navigation li.active, '
			+ '#oco-appnav-slot #app-navigation li:has(> a.active)'
		);
		var kennung = aktiv ? aktiv.getAttribute('data-id') : null;
		if (!kennung || GETEILT.indexOf(kennung) === -1) {
			return;
		}
		// Bei oeffentlichen Links gibt es keine Gegenrichtung: die Rechte sind
		// immer die des Empfaengers. Dort traegt die Karte die Angabe, die
		// Tabelle braucht die Spalte nicht.
		if (kennung === 'sharinglinks') {
			return;
		}

		var behaelter = ansichtsBehaelter(kennung);
		if (!behaelter) {
			return;
		}
		var kopfzeile = behaelter.querySelector('thead tr');
		if (!kopfzeile) {
			return;
		}

		var kopf = kopfzeile.querySelector('.oco-col-rights');
		if (!kopf) {
			kopf = el('th', 'oco-col-rights');
			kopf.setAttribute('scope', 'col');
			kopf.textContent = t('files_sharing', 'Rights');
			var vorbild = kopfzeile.querySelector('#headerDate') || kopfzeile.lastElementChild;
			kopfzeile.insertBefore(kopf, vorbild);
		}

		// Ist die Ansicht leer, blendet die App alle Spaltenköpfe aus: sie
		// setzt die Klasse "hidden" auf jedes <th>
		// (apps/files_sharing/js/sharedfilelist.js, updateEmptyContent).
		// Dieser Kopf entsteht erst danach und war deshalb nie dabei - in
		// "Mit Dir geteilt" ohne Einträge stand "RECHTE" als einziges Wort
		// unter dem Kartenkopf, über die ganze Kartenbreite gezogen. Er teilt
		// jetzt den Zustand seiner Nachbarn, statt eine eigene Regel dafür zu
		// bekommen: so bleibt EINE Quelle für "die Köpfe sind ausgeblendet".
		var nachbar = kopfzeile.querySelector('th.column-name');
		kopf.classList.toggle('hidden', !!(nachbar && nachbar.classList.contains('hidden')));

		var eigen = kennung === 'sharingout';

		/**
		 * Die Rechte-Zelle einer Zeile - vorhandene oder neu angelegte.
		 *
		 * Der Kopf steht sofort, die Rechte kommen aber erst aus einem
		 * Aufruf an die Freigabe-Schnittstelle. Wuerde die Zelle erst mit
		 * der Antwort entstehen, haette die Zeile solange eine Zelle
		 * weniger als der Kopf Spalten - das Raster verrutscht, und wenn
		 * der Aufruf scheitert, bleibt es dauerhaft schief. Deshalb steht
		 * die Zelle von Anfang an da und wird spaeter nur gefuellt.
		 */
		var zelleFuer = function (tr) {
			var vorhanden = tr.querySelector('.oco-col-rights');
			if (vorhanden) {
				return vorhanden;
			}
			var neue = el('td', 'oco-col-rights');
			var vorbild = tr.querySelector('td.date') || tr.lastElementChild;
			tr.insertBefore(neue, vorbild);
			return neue;
		};

		/** Legt fuer jede Zeile die leere Rechte-Zelle an. */
		var zellenSichern = function () {
			var alle = behaelter.querySelectorAll('tbody tr[data-file]');
			for (var z = 0; z < alle.length; z++) {
				zelleFuer(alle[z]);
			}
		};

		var chipSetzen = function (tr, darfAendern) {
			var vorhandene = tr.querySelector('.oco-col-rights');
			if (vorhandene && vorhandene.childNodes.length) {
				return;
			}
			var zelle = el('td', 'oco-col-rights');
			if (darfAendern !== null) {
				zelle.appendChild(el('span',
					'oco-chip ' + (darfAendern ? 'oco-chip--edit' : 'oco-chip--view'),
					darfAendern
						? t('files_sharing', 'Can edit')
						: t('files_sharing', 'Can view')));
			}
			var vorhandeneLeer = tr.querySelector('.oco-col-rights');
			if (vorhandeneLeer) {
				// Die leere Zelle steht schon im Raster (zelleFuer) - nur
				// noch fuellen, keine zweite anlegen.
				while (zelle.firstChild) {
					vorhandeneLeer.appendChild(zelle.firstChild);
				}
			} else {
				var zeitzelle = tr.querySelector('td.date') || tr.lastElementChild;
				tr.insertBefore(zelle, zeitzelle);
			}
		};

		if (!eigen) {
			// "Mit mir geteilt": was ICH darf, und das steht in der Zeile.
			var zeilenRein = behaelter.querySelectorAll('tbody tr[data-file]');
			for (var i = 0; i < zeilenRein.length; i++) {
				var roh = zeilenRein[i].getAttribute('data-permissions');
				var rechte = roh === null || roh === '' ? NaN : parseInt(roh, 10);
				chipSetzen(zeilenRein[i],
					isNaN(rechte) ? null : (rechte & RECHT_AENDERN) === RECHT_AENDERN);
			}
			return;
		}

		// "Von mir geteilt": was die ANDEREN duerfen - und das steht NICHT in
		// der Zeile.
		//
		// data-share-permissions sieht danach aus, ist es aber nicht: es traegt
		// die Rechte, die der Besitzer weitergeben DARF. Gemessen stand dort
		// fuer jede Zeile 19, waehrend die Freigaben selbst 1 (nur lesen) und 3
		// (lesen und aendern) hatten. Wer dieses Attribut liest, zeigt in
		// dieser Ansicht verlaesslich das Falsche.
		//
		// Die Rechte kommen aus der Liste, die die Ansicht ohnehin geladen
		// hat. apps/files_sharing/js/sharedfilelist.js bündelt die Freigaben
		// je Datei und rettet dabei ausdrücklich das Feld permissions je
		// Freigabe (dort Zeile 497-510, mit eigenem Kommentar). Damit steht
		// alles, was diese Spalte braucht, schon im Speicher.
		//
		// Vorher stand hier eine eigene Anfrage an die Freigabe-Schnittstelle,
		// samt drei Bremsen dagegen (Chip-Zählung, Läuft-Riegel und ein
		// 30-Sekunden-Gedächtnis am Behälter). Sie holte kein einziges Feld,
		// das die Ansicht nicht schon hatte - gemessen zwei OCS-Anfragen beim
		// Aufruf von ?view=sharingout statt einer. Alle drei Bremsen sind mit
		// der Anfrage entfallen; ohne Netz braucht es sie nicht.
		//
		// Nebenwirkung, die zählt: die alte Anfrage hatte die Signatur
		// shares?format=json - bytegleich mit der Zählanfrage aus
		// owncloud-online-counters.js. Jede Messung, die nach Adresse
		// gruppiert, hat beide verschmolzen. Mit dem Wegfall gehört die
		// Signatur wieder eindeutig dem Zähler; erst dadurch kann
		// tests/visual/pruefe-zaehlerlast.js diese Ansicht überhaupt messen.
		//
		// Zugeordnet wird über die Dateikennung, nicht über den Pfad: die
		// Zeile trägt sie als data-id, die Liste als file.id. Der frühere
		// Pfadvergleich musste Ordner und Namen selbst zusammensetzen.
		var ausListe = window.OCA && OCA.Sharing && OCA.Sharing.App
			? OCA.Sharing.App._outFileList
			: null;

		// Dieselben Sicherungen, die owncloud-online-counters.js beim Lesen
		// aus einer Ansicht nimmt: es gibt nur EINEN Ansichtsbehälter, und
		// die Liste eines Unterordners führt etwas anderes als die Wurzel.
		var listeGilt = !!(ausListe && Array.isArray(ausListe.files)
			&& behaelter.getAttribute('data-view') === kennung
			&& typeof ausListe.getCurrentDirectory === 'function'
			&& ausListe.getCurrentDirectory() === '/');

		// Das Raster schließen: leere Zellen für alle Zeilen, damit Kopf und
		// Zeilen dieselbe Spaltenzahl haben - auch dann, wenn die Liste (noch)
		// nicht dasteht.
		zellenSichern();

		if (!listeGilt) {
			return;
		}

		// Zu einer Datei kann es mehrere Freigaben mit verschiedenen Rechten
		// geben. Der Entwurf zeigt einen Chip; genommen wird das
		// weitestgehende Recht - "jemand darf ändern" ist die Aussage, die
		// zählt.
		var nachKennung = {};
		ausListe.files.forEach(function (datei) {
			if (!datei || datei.id === undefined || datei.id === null) {
				return;
			}
			// Nach einem Umbenennen ersetzt FileList.updateRow den Eintrag
			// durch eine reine Dateiangabe ohne shares. Solche Einträge
			// bleiben ohne Chip, statt einen falschen zu bekommen.
			if (!Array.isArray(datei.shares)) {
				return;
			}
			var schluessel = String(datei.id);
			datei.shares.forEach(function (freigabe) {
				var r = parseInt(freigabe && freigabe.permissions, 10);
				if (isNaN(r)) {
					return;
				}
				nachKennung[schluessel] = Math.max(nachKennung[schluessel] || 0, r);
			});
		});

		var zeilenRaus = behaelter.querySelectorAll('tbody tr[data-file]');
		for (var z = 0; z < zeilenRaus.length; z++) {
			var wert = nachKennung[String(zeilenRaus[z].getAttribute('data-id'))];
			chipSetzen(zeilenRaus[z], wert === undefined
				? null
				: (wert & RECHT_AENDERN) === RECHT_AENDERN);
		}
	};

	/**
	 * Der Name einer Ansicht, ohne den angehaengten Zaehler.
	 *
	 * owncloud-online-counters.js schreibt die Zahl als Kindelement in den
	 * Anker der Seitenleiste; textContent liest sie mit. Wer den Namen
	 * anzeigen will, muss sie vorher ausklammern - sonst steht in der
	 * Kopfzeile "Favoriten12" und daneben noch einmal "12 Eintraege".
	 *
	 * .oco-nav-counter ist die Klasse, die unser Zaehler vergibt; die beiden
	 * anderen stammen aus dem Bordbestand von ownCloud.
	 *
	 * @param {Element} verweis Anker aus der Seitenleiste
	 * @returns {string}
	 */
	S.ansichtsName = function (verweis) {
		if (!verweis) {
			return '';
		}
		var name = (verweis.textContent || '').trim();
		var zaehler = verweis.querySelector
			? verweis.querySelector('.oco-nav-counter, .app-navigation-entry-utils-counter, .counter')
			: null;
		if (!zaehler) {
			// Der Zaehler kann auch neben dem Anker im selben Listenpunkt
			// haengen - dann steht er nicht in textContent und es ist
			// nichts zu tun.
			return name;
		}
		var zahl = (zaehler.textContent || '').trim();
		if (zahl === '') {
			return name;
		}
		// Nur am Ende abschneiden: ein Name wie "12 Monate" darf seine Zahl
		// behalten, wenn sie nicht der Zaehler ist.
		if (name.slice(-zahl.length) === zahl) {
			name = name.slice(0, name.length - zahl.length);
		} else {
			name = name.split(zahl).join('');
		}
		return name.trim();
	};

	/* ======================================================================
	 * 4b. Loeschen wird bestaetigt
	 * ==================================================================== */

	/**
	 * Legt eine Rueckfrage vor jedes Loeschen.
	 *
	 * Das README verlangt sie ohne Ausnahme: "Loeschvorgaenge nur mit
	 * Bestaetigungsdialog." Die App loescht sonst sofort und bietet
	 * hinterher ein Rueckgaengig an, das nach wenigen Sekunden verfaellt.
	 *
	 * Der Griff sitzt an FileList.do_delete: dort laufen alle Wege zusammen -
	 * die Auswahlleiste, das Zeilenmenue und die Entf-Taste. Wer den Knopf
	 * abfaengt, erwischt nur einen davon.
	 */
	/**
	 * Dieselbe Rueckfrage fuer den Papierkorb - dort ist sie wichtiger.
	 *
	 * Was hier verschwindet, ist weg: kein zweiter Papierkorb, kein
	 * Rueckgaengig. Der Text sagt das ausdruecklich und nennt die Zahl der
	 * betroffenen Eintraege.
	 *
	 * Zwei Wege fuehren zum endgueltigen Loeschen: die Sammelaktion ueber der
	 * Liste (_onClickDeleteSelected) und das Kreuz je Zeile (die Aktion
	 * 'Delete' der App). Beide werden umschlossen; an der App selbst wird
	 * nichts geaendert.
	 */
	S.confirmTrashDelete = function () {
		// Die Papierkorb-App haengt ihre Liste in denselben Platz wie die
		// Dateien-App; erkennbar ist sie an ihrer Kennung.
		var liste = (window.OCA && OCA.Trashbin && OCA.Trashbin.App
			&& OCA.Trashbin.App.fileList)
			|| S.laufendeListe();
		if (!liste || liste.id !== 'trashbin'
			|| !window.OC || !OC.dialogs || liste.__ocoTrashConfirm) {
			return;
		}
		liste.__ocoTrashConfirm = true;

		var frage = function (anzahl, weiter) {
			// Die Anzahl kommt aus einem Zaehltext, den die Dateien-App schon
			// in jeder Sprache mitbringt - ein eigener Plural haette in 96
			// Katalogen die richtige Formenzahl gebraucht. Der Hinweis auf die
			// Endgueltigkeit ist der einzige neue Satz.
			var was = n('files', '%n file', '%n files', anzahl);
			OC.dialogs.confirm(
				was + '\n\n' + t('core', 'This cannot be undone.'),
				t('files_trashbin', 'Delete permanently'),
				function (ja) { if (ja) { weiter(); } },
				true,
				t('core', 'Cancel'),
				t('files_trashbin', 'Delete permanently')
			);
		};

		// Sammelaktion ueber der Liste.
		//
		// Die Methode zu umschliessen reicht hier NICHT: die App bindet ihren
		// Zuhoerer beim Erzeugen der Liste mit _.bind an die damalige
		// Funktion. Wer sie spaeter auf der Instanz ersetzt, wird nie
		// aufgerufen. Deshalb wird der Klick eine Stufe frueher abgefangen -
		// in der Erfassungsphase, bevor jQuery ihn sieht.
		var knopf = document.querySelector('#app-content .delete-selected');
		if (knopf && !knopf.__ocoConfirm && typeof liste._onClickDeleteSelected === 'function') {
			knopf.__ocoConfirm = true;
			var urspruenglich = liste._onClickDeleteSelected;

			knopf.addEventListener('click', function (e) {
				e.preventDefault();
				e.stopPropagation();

				var alle = liste.$el.find('.select-all').is(':checked');
				var anzahl = alle
					? (liste.files ? liste.files.length : 0)
					: liste.getSelectedFiles().length;

				frage(anzahl, function () {
					// Den Klick zu wiederholen genuegt nicht: der Zuhoerer der
					// App haengt am selben Knopf, und das Ereignis ist hier
					// bereits gestoppt. Also die Methode selbst aufrufen -
					// dieselbe, die die App gebunden hat.
					urspruenglich.call(liste, {
						preventDefault: function () {},
						stopPropagation: function () {},
					});
				});
			}, true);
		}

		// Kreuz je Zeile bzw. Eintrag "Loeschen" im Zeilenmenue.
		//
		// Hier stand die GLOBALE Registrierung OCA.Files.fileActions. Die
		// Papierkorb-App traegt ihre Aktionen aber nicht dort ein: sie legt in
		// _createFileActions() eine eigene Instanz an und reicht sie der Liste
		// als options.fileActions durch. Der globale Umschluss griff also ins
		// Leere - die Zeilenaktion loeschte weiter ohne jede Rueckfrage,
		// waehrend das ungleich harmlosere Verschieben in den Papierkorb
		// nachfragt. Umschlossen wird deshalb die Instanz, an der die Liste
		// wirklich haengt.
		var aktionen = liste.fileActions;
		if (aktionen && aktionen.actions && aktionen.actions.all
			&& aktionen.actions.all.Delete
			&& typeof aktionen.actions.all.Delete.action === 'function'
			&& !aktionen.actions.all.Delete.__ocoConfirm) {
			var einzeln = aktionen.actions.all.Delete.action;
			aktionen.actions.all.Delete.action = function (dateiname, umfeld) {
				var argumente = arguments;
				frage(1, function () {
					einzeln.apply(null, argumente);
				});
			};
			aktionen.actions.all.Delete.__ocoConfirm = true;
		}
	};

	// Listen, in denen "Löschen" in den Papierkorb verschiebt: Alle Dateien,
	// Favoriten und Schlagworte. Die Freigabe-Ansichten (aufheben statt
	// löschen) und der externe Speicher (kein Papierkorb) brauchen einen
	// anderen Wortlaut und bleiben außen vor.
	var LOESCH_LISTEN = { files: 1, favorites: 1, systemtagsfilter: 1 };

	S.confirmDelete = function (liste) {
		liste = liste || (S.laufendeListe());
		if (liste && liste.id && !LOESCH_LISTEN[liste.id] && liste.id !== 'trashbin') {
			return;
		}
		if (!liste || typeof liste.do_delete !== 'function'
			|| !window.OC || !OC.dialogs || liste.__ocoDeleteConfirm) {
			return;
		}
		// Im Papierkorb steht dieselbe Liste unter OCA.Files.App.fileList -
		// dort wird aber endgueltig geloescht, nicht verschoben. Die Rueckfrage
		// dafuer stellt confirmTrashDelete mit dem passenden Wortlaut.
		if (liste.id === 'trashbin') {
			return;
		}
		liste.__ocoDeleteConfirm = true;

		var original = liste.do_delete;
		liste.do_delete = function (dateien, ordner) {
			var selbst = this;

			// do_delete nimmt einen Namen, eine Liste von Namen oder nichts
			// (dann ist alles gemeint).
			var namen = [];
			if (typeof dateien === 'string') {
				namen = [dateien];
			} else if (Array.isArray(dateien)) {
				namen = dateien.slice();
			} else if (this.files) {
				namen = this.files.map(function (f) { return f.name; });
			}

			// Alle Namen, ungekürzt: wer löscht, muss sehen, was. Hier stand
			// eine Kürzung auf 117 Zeichen mit „…“ - bei mehreren Dateien war
			// dann nicht mehr zu erkennen, welche gemeint sind. Eine lange
			// Liste rollt im Dialog (max-height in jquery.ocdialog.css).
			var was = namen.length ? namen.join(', ') : '';

			// Fehlt die Frist, nennt die Rueckfrage keine: der Server laesst
			// den Wert bei 'auto' und 'disabled' bewusst weg, weil dann kein
			// fester Loeschtermin existiert. Die alten 30 Tage waren an dieser
			// Stelle eine erfundene Zusage.
			var tage = (window.oc_appconfig && oc_appconfig.files_trashbin
				&& oc_appconfig.files_trashbin.retention) || 0;

			// Eingehende Freigaben und eingehängte Speicher landen nicht im
			// Papierkorb: die Rückfrage nennt dann die Handlung der Zeile
			// (Freigabe aufheben, Speicher trennen) und keine Frist.
			var arten = {};
			namen.forEach(function (n) {
				var tr = selbst.findFileEl ? selbst.findFileEl(n) : null;
				arten[(tr && tr.attr('data-mounttype')) || ''] = true;
			});
			var artenListe = Object.keys(arten);
			var einzigeArt = artenListe.length === 1 ? artenListe[0] : '';
			var titel = t('core', 'Move to the trash?');
			var knopfText = t('core', 'Delete');
			if (artenListe.indexOf('shared-root') !== -1 || artenListe.indexOf('external-root') !== -1) {
				tage = 0;
				if (einzigeArt === 'shared-root') {
					titel = knopfText = t('files', 'Unshare');
				} else if (einzigeArt === 'external-root') {
					titel = knopfText = t('files', 'Disconnect storage');
				} else {
					titel = t('core', 'Delete');
				}
			}
			var hinweis = tage > 0
				? t('core',
					'Deleted files are removed permanently after {days} days. '
					+ 'The trash does not count towards your quota.', { days: tage })
				: '';

			// Die Teile einzeln sammeln und erst dann verbinden: haengt man
			// '\n\n' fest an den Namen, endet der Rumpf ohne Frist auf zwei
			// Leerzeilen. Bleibt gar nichts uebrig, gibt es keinen Rumpf - die
			// Frage steht dann nur im Titel statt zweimal.
			var teile = [];
			if (was) {
				teile.push(was);
			}
			if (hinweis) {
				teile.push(hinweis);
			}

			OC.dialogs.confirm(
				teile.join('\n\n'),
				titel,
				function (ja) {
					if (ja) {
						original.call(selbst, dateien, ordner);
					}
				},
				true,
				t('core', 'Cancel'),
				knopfText
			);
		};
	};

	/* ======================================================================
	 * 5. Papierkorb - Hinweisbanner
	 * ==================================================================== */

	/**
	 * Der Knopf "Papierkorb leeren".
	 *
	 * Der Entwurf sieht ihn in der Kopfzeile vor; das Blatt bringt die Form
	 * (.oco-btn-danger) bereits mit, es fehlte nur das Markup. Geleert wird
	 * ueber denselben Weg, den die App fuer die Auswahl nutzt - erst nach
	 * Rueckfrage, denn dieser Schritt laesst sich nicht zuruecknehmen.
	 */
	/**
	 * Ist der Papierkorb leer?
	 *
	 * Gefragt werden ZWEI Merkmale, nicht nur die Zeilenzahl: waehrend eines
	 * Neuladens ist die Tabelle kurz leer, obwohl gleich wieder Eintraege
	 * kommen - haenge man Banner und Knopf allein an der Zeilenzahl auf,
	 * flackerten sie bei jedem Wechsel. Die App selbst meldet den Leerzustand
	 * ueber #emptycontent (updateEmptyContent nimmt dort 'hidden' weg). Erst
	 * wenn beides zusammenkommt - keine Zeile UND die App sagt "leer" -, ist
	 * der Papierkorb wirklich leer.
	 */
	function papierkorbLeer(behaelter) {
		if (behaelter.querySelectorAll('tbody tr[data-file]').length) {
			return false;
		}
		var leerzustand = behaelter.querySelector('#emptycontent');
		return !!leerzustand && !leerzustand.classList.contains('hidden');
	}

	S.trashEmpty = function () {
		var behaelter = ansichtsBehaelter('trashbin');
		if (!behaelter) {
			return;
		}
		// Ist nichts mehr da, gibt es auch nichts mehr endgueltig zu loeschen.
		// Der Knopf blieb hier eine Runde lang stehen, weil diese Funktion nur
		// beim ANBAUEN auf Zeilen geprueft hat und den Knopf nie wieder
		// entfernte: ueber dem leeren Papierkorb stand weiter ein roter
		// "Alle endgueltig loeschen".
		var vorhanden = behaelter.querySelector('.oco-trash-empty');
		// Leeren gilt dem ganzen Papierkorb. In einem gelöschten Ordner
		// würde der Aufruf nur diesen Ordner entfernen, also gibt es den
		// Knopf nur in der Wurzel.
		var korbListe = window.OCA && OCA.Trashbin && OCA.Trashbin.App
			&& OCA.Trashbin.App.fileList;
		var inWurzel = !korbListe || typeof korbListe.getCurrentDirectory !== 'function'
			|| korbListe.getCurrentDirectory() === '/';
		if (!inWurzel || papierkorbLeer(behaelter)) {
			if (vorhanden && vorhanden.parentNode) {
				vorhanden.parentNode.removeChild(vorhanden);
			}
			return;
		}
		if (vorhanden) {
			return;
		}
		// Der Papierkorb hat keinen Kartenkopf wie die Dateiliste - dort baut
		// ihn S.listHead() an #filestable. Der Knopf steht deshalb im Hinweis
		// ueber der Liste, rechts: das ist die einzige Zeile, die es in dieser
		// Ansicht ueber der Tabelle gibt.
		var kopf = behaelter.querySelector('.oco-trash-notice');
		if (!kopf) {
			return;
		}

		var knopf = el('button', 'oco-btn-danger oco-trash-empty',
			t('files_trashbin', 'Empty trash'));
		knopf.setAttribute('type', 'button');
		knopf.addEventListener('click', function () {
			if (!window.OC || !OC.dialogs || typeof OC.dialogs.confirm !== 'function') {
				return;
			}
			OC.dialogs.confirm(
				t('files_trashbin', 'Delete all files in the trash permanently?'),
				t('files_trashbin', 'Empty trash'),
				function (ja) {
					if (!ja) {
						return;
					}
					var liste = window.OCA && OCA.Trashbin && OCA.Trashbin.App
						&& OCA.Trashbin.App.fileList;
					if (!liste) {
						return;
					}
					// Alles auswaehlen und den vorhandenen Weg der App nutzen -
					// so laeuft die Loeschung durch dieselbe Pruefung wie sonst.
					//
					// Hier stand eine Runde lang liste.setAllSelected(true).
					// Diese Methode gibt es in OCA.Files.FileList nicht; der
					// typeof-Waechter darum war deshalb immer falsch, und es
					// wurde still gar nichts ausgewaehlt. Danach entscheidet
					// _onClickDeleteSelected allein am Haken der Kopfzeile
					// (.select-all), ob es alles loescht oder nur die Auswahl -
					// der Haken war nie gesetzt, also ging ein leeres
					// files=[] an den Server: Antwort 200, Papierkorb voll,
					// keine Fehlermeldung.
					//
					// Der Haken IST der Schalter der App fuer "alles". Also
					// wird er gesetzt und der zugehoerige Zuhoerer der App
					// aufgerufen - genau der Weg, den "Alle auswaehlen ->
					// Loeschen" von Hand geht und der allfiles:true schickt.
					var haken = liste.$el && liste.$el.find('.select-all')[0];
					if (haken && typeof liste._onClickSelectAll === 'function') {
						haken.checked = true;
						liste._onClickSelectAll({ target: haken });
					}
					if (typeof liste._onClickDeleteSelected === 'function') {
						liste._onClickDeleteSelected({ preventDefault: function () {} });
					}
				},
				true,
				t('core', 'Cancel'),
				t('files_trashbin', 'Empty trash')
			);
		});
		kopf.appendChild(knopf);
	};

	S.trashNotice = function () {
		var behaelter = ansichtsBehaelter('trashbin');
		if (!behaelter) {
			return;
		}
		// Auch das Band verschwindet mit dem letzten Eintrag. Es haengte
		// bisher ohne jede Zeilenpruefung an und wurde nie wieder entfernt -
		// ueber dem Leerzustand "Keine geloeschten Dateien" stand dann der
		// Satz, man koenne hier geloeschte Dateien wiederherstellen, woertlich
		// derselbe Satz, den der Leerzustand darunter schon fuehrt.
		var band = behaelter.querySelector('.oco-trash-notice');
		if (papierkorbLeer(behaelter)) {
			if (band && band.parentNode) {
				band.parentNode.removeChild(band);
			}
			return;
		}
		if (band) {
			return;
		}
		// Fehlt die Frist (Einstellung 'auto' oder 'disabled'), gibt es keinen
		// festen Loeschtermin. Der Satz nennt dann keinen - die alten 30 Tage
		// waren eine erfundene Zahl. Der Banner selbst bleibt in jedem Fall
		// stehen, denn S.trashEmpty haengt den Knopf "Papierkorb leeren" hinein.
		var tage = (window.oc_appconfig && oc_appconfig.files_trashbin
			&& oc_appconfig.files_trashbin.retention) || 0;

		var banner = el('div', 'oco-notice oco-trash-notice');
		banner.appendChild(el('span', 'oco-notice-dot', '!'));
		banner.appendChild(el('span', null, tage > 0
			? t('core',
				'Deleted files are removed permanently after {days} days. The trash does not count towards your quota.',
				{ days: tage })
			// Vorhandener, in allen Sprachen uebersetzter Schluessel statt
			// eines neuen, der ueberall englisch bliebe.
			: t('files_trashbin', 'You will be able to recover deleted files from here')));

		// Der Hinweis steht ganz oben - vor Liste und Leerzustand.
		behaelter.insertBefore(banner, behaelter.firstChild);
	};

	/* ======================================================================
	 * 6. Detail- und Freigabepanel: fuenf Reiter werden drei Segmente
	 * ==================================================================== */

	/**
	 * Die App reiht ihre Reiter als Liste auf. Der Entwurf zeigt einen
	 * Segmentschalter mit drei Feldern: Freigabe, Aktivitaet, Versionen.
	 * Reiter, die darueber hinausgehen (Kommentare, Tags), wandern nicht weg -
	 * sie werden unter "Aktivitaet" mit angeboten, damit nichts verloren geht.
	 *
	 * Der Kommentarreiter behaelt dabei SEINEN Namen. Er stand hier eine Runde
	 * lang unter "Aktivitaet" - darunter erschien dann das Kommentarformular,
	 * und niemand konnte den Reiter mehr finden. Die Platzierungsregel bleibt
	 * (Kommentare stehen an der Stelle der Aktivitaet, dort wo die
	 * Aktivitaets-App fehlt), die Beschriftung sagt aber, was der Reiter ist.
	 */
	/** Reihenfolge und Beschriftung der Segmente nach dem Entwurf. */
	var SEGMENTE = [
		{ id: 'shareTabView',    text: function () { return t('core', 'Sharing'); } },
		{ id: 'activityTabView', text: function () { return t('core', 'Activity'); } },
		{ id: 'commentsTabView', text: function () { return t('comments', 'Comments'); } },
		{ id: 'versionsTabView', text: function () { return t('core', 'Versions'); } }
	];

	/**
	 * Haengt die Reiter jenseits der drei Segmente hinter einen Knopf.
	 *
	 * Die Reiter bleiben, was sie sind - Eintraege der App, die auf ihren
	 * eigenen Klick hoeren. Sie ziehen nur eine Ebene tiefer, in eine Liste,
	 * die der Knopf auf- und zuklappt.
	 *
	 * Wichtig: die Huelle bleibt INNERHALB von .tabHeaders. Die App hoert mit
	 * einem delegierten Handler auf '.tabHeaders .tabHeader' und markiert die
	 * Auswahl ueber '>.tabHeaders li' - beides greift bei Nachfahren weiter,
	 * ausserhalb der Leiste waeren die Reiter tot.
	 *
	 * Sie steht aber NEBEN der Reihe der Segmente (role=tablist), nicht darin:
	 * eine tablist darf nur Reiter enthalten, und der Knopf ist keiner (axe
	 * aria-required-children). Die Liste im Ueberlauf ist deshalb selbst eine
	 * senkrechte tablist.
	 *
	 * @param {Element} kopf Die Reiterleiste
	 * @param {Element[]} uebrige Reiter, die nicht zu den drei Segmenten zaehlen
	 */
	S.segmentUeberlauf = function (kopf, uebrige) {
		var huelle = el('li', 'oco-segment-more');
		var knopf = el('button', 'oco-segment-more-button');
		knopf.type = 'button';
		knopf.setAttribute('aria-expanded', 'false');
		knopf.setAttribute('aria-label', t('core', 'More'));
		knopf.appendChild(symbol('actions/more.svg', 'oco-icon'));

		var liste = el('ul', 'oco-segment-more-list');
		liste.hidden = true;
		// aria-haspopup="true" bedeutet "Menü"; darin stehen aber Reiter.
		// Der Verweis auf die Liste sagt dasselbe, ohne etwas Falsches zu
		// versprechen.
		liste.id = 'oco-segment-more-list';
		knopf.setAttribute('aria-controls', liste.id);
		// Die Huelle ist nur Behaelter. Ihre Reiter stehen ausserhalb der
		// Reihe der Segmente und brauchen deshalb eine eigene tablist.
		huelle.setAttribute('role', 'presentation');
		liste.setAttribute('role', 'tablist');
		liste.setAttribute('aria-orientation', 'vertical');
		liste.setAttribute('aria-label', t('core', 'More'));

		var zu = function () {
			liste.hidden = true;
			knopf.setAttribute('aria-expanded', 'false');
		};
		var auf = function () {
			liste.hidden = false;
			knopf.setAttribute('aria-expanded', 'true');
		};

		knopf.addEventListener('click', function (e) {
			e.preventDefault();
			e.stopPropagation();
			if (liste.hidden) { auf(); } else { zu(); }
		});
		// Escape im Ueberlauf schliesst NUR den Ueberlauf.
		//
		// Der Zuhoerer hing am Knopf und liess den Tastendruck weiterlaufen.
		// Am Dokument wartet aber __ocoDetailEscape und macht daraus
		// _updateDetailsView(null): ein einziges Escape klappte deshalb die
		// Liste UND die ganze Detailleiste zu, und der Fokus landete auf dem
		// Dateinamen in der Liste - zwei Schritte fuer einen Tastendruck.
		//
		// Jetzt haengt er an der Huelle (Knopf UND Liste): steht der Fokus auf
		// einem Reiter IM Ueberlauf, kam der Tastendruck am Knopf gar nicht
		// an, und Escape schloss dort nur die Leiste. Ist die Liste offen,
		// wird der Tastendruck hier verbraucht (stopPropagation) und der Fokus
		// geht an den Knopf zurueck, von dem aus geoeffnet wurde. Ist sie
		// bereits zu, bleibt Escape unangetastet - dann ist die Detailleiste
		// zustaendig, und das zweite Escape schliesst sie wie erwartet.
		huelle.addEventListener('keydown', function (e) {
			if (e.key !== 'Escape' && e.keyCode !== 27) {
				return;
			}
			if (liste.hidden) {
				return;
			}
			zu();
			knopf.focus();
			e.preventDefault();
			e.stopPropagation();
		});
		// Klick daneben schliesst. Der Zuhoerer haengt einmal am Dokument, nicht
		// je Ueberlauf - sonst sammeln sich bei jedem Neuaufbau des Panels
		// weitere an.
		if (!document.body.hasAttribute('data-oco-more-close')) {
			document.body.setAttribute('data-oco-more-close', '1');
			document.addEventListener('click', function (e) {
				var offene = document.querySelectorAll('.oco-segment-more-list:not([hidden])');
				for (var i = 0; i < offene.length; i++) {
					var wrap = offene[i].parentNode;
					if (wrap && !wrap.contains(e.target)) {
						offene[i].hidden = true;
						var b = wrap.querySelector('.oco-segment-more-button');
						if (b) { b.setAttribute('aria-expanded', 'false'); }
					}
				}
			});
		}

		uebrige.forEach(function (li) {
			liste.appendChild(li);
			// Nach der Wahl schließt der Überlauf. Den Zustand des Knopfes
			// setzt S.segmentZustand - nicht dieser Zuhörer: die Auswahl kann
			// auch von außen kommen (der Kopf springt mit selectTab in den
			// Schlagwort-Reiter), und dann liefe hier gar nichts.
			li.addEventListener('click', zu);
		});

		huelle.appendChild(knopf);
		huelle.appendChild(liste);
		kopf.appendChild(huelle);
		kopf.classList.add('oco-has-more');
	};

	S.detailSegments = function (panel) {
		var kopf = panel.querySelector('.tabHeaders');
		if (!kopf) {
			return;
		}

		if (!kopf.classList.contains('oco-segments-done')) {
			kopf.classList.add('oco-segments-done');
			// Die Leiste selbst ist nur die Pille. Die Segmente stehen darin in
			// einer eigenen Reihe mit role=tablist, der Ueberlauf daneben:
			// eine tablist darf nur Reiter enthalten, sein Knopf ist keiner.
			// Die Reihe bleibt Nachfahre von .tabHeaders - siehe
			// segmentUeberlauf(), die App findet ihre Reiter nur dort.
			kopf.setAttribute('role', 'presentation');
			var gruppe = el('li', 'oco-segment-group');
			gruppe.setAttribute('role', 'presentation');
			var reihe = el('ul', 'oco-segment-tabs');
			reihe.setAttribute('role', 'tablist');
			gruppe.appendChild(reihe);
			kopf.insertBefore(gruppe, kopf.firstChild);

			// Reihenfolge: Freigabe, Aktivitaet, Versionen. Die Aktivitaet
			// liefert die Activity-App; fehlt sie, tritt der Kommentarstrom
			// an ihre Stelle - beide zusammen kommen nicht vor.
			var hatAktivitaet = !!kopf.querySelector('[data-tabid="activityTabView"]');
			SEGMENTE.forEach(function (seg) {
				var li = kopf.querySelector('[data-tabid="' + seg.id + '"]');
				if (!li) {
					return;
				}
				if (seg.id === 'commentsTabView' && hatAktivitaet) {
					// Beide vorhanden: der Kommentarstrom behaelt seinen Namen
					// und wandert weiter unten in den Ueberlauf.
					return;
				}
				var a = li.querySelector('a');
				if (a) {
					a.textContent = seg.text();
				}
				reihe.appendChild(li);
			});

			// Der Entwurf zeigt genau drei Segmente. Mit allen Plugins bringt
			// der Server mehr mit - Kommentare, Tags, Sperren, KI-Analyse.
			// Sie wegzublenden wuerde Funktionen nehmen, sie nebeneinander zu
			// stellen das Bild sprengen. Sie stehen deshalb hinter einem
			// Ueberlauf am rechten Rand der Leiste.
			// Der Kommentarstrom zaehlt nur als Segment, wenn die Aktivitaet
			// fehlt und er ihren Platz einnimmt. Sind beide da, gehoert er in
			// den Ueberlauf - sonst waeren es vier Felder statt drei.
			var reihenfolge = SEGMENTE
				.filter(function (s) {
					return !(s.id === 'commentsTabView' && hatAktivitaet);
				})
				.map(function (s) { return s.id; });
			var uebrige = [];
			var alle = kopf.querySelectorAll('.tabHeader');
			for (var u = 0; u < alle.length; u++) {
				if (reihenfolge.indexOf(alle[u].getAttribute('data-tabid')) === -1) {
					uebrige.push(alle[u]);
				}
			}
			if (uebrige.length) {
				S.segmentUeberlauf(kopf, uebrige);
			}

			// Die Erstwahl gehoert auf das erste Segment - "Freigabe".
			//
			// Die App waehlt _tabViews[0] vor, und ihre Reihenfolge ist eine
			// andere als unsere: sie sortiert nach 'order' und bei Gleichstand
			// nach der UEBERSETZTEN Beschriftung (detailsview.js, render()).
			// Auf Deutsch stand damit "Kommentare" vor "Freigabe" - die
			// Detailleiste ging beim ersten Oeffnen auf den Kommentarstrom
			// auf, mit einem leeren Formular statt der Freigaben, um die es
			// beim Klick auf das Teilen-Symbol ging. Wir ordnen die Reiter
			// hier um, hatten die Auswahl aber nicht nachgezogen.
			//
			// Genau EINMAL je Seitenaufbau: das Merkmal haengt am Panel, das
			// die Dateiliste einmal anlegt und behaelt - die Reiterleiste
			// dagegen wird bei jedem render() neu gebaut. Eine Marke an der
			// Leiste wuerde die spaetere Wahl des Nutzers bei jedem Wechsel
			// der Datei wieder auf "Freigabe" zuruecksetzen.
			if (!panel.__ocoErstwahl) {
				panel.__ocoErstwahl = true;
				var erstesSegment = reihenfolge[0];
				var jetztGewaehlt = kopf.querySelector('.tabHeader.selected');
				var erstesLi = erstesSegment
					? kopf.querySelector('[data-tabid="' + erstesSegment + '"]')
					: null;
				if (erstesLi && (!jetztGewaehlt || jetztGewaehlt !== erstesLi)) {
					var liste0 = S.aktiveListe(panel);
					var ansicht = liste0 && liste0._detailsView;
					if (ansicht && typeof ansicht.selectTab === 'function') {
						ansicht.selectTab(erstesSegment);
					} else {
						// Ohne Zugriff auf die Ansicht bleibt der Weg ueber den
						// Reiter selbst; die App hoert delegiert darauf.
						var anker0 = erstesLi.querySelector('a') || erstesLi;
						anker0.click();
					}
				}
			}

			// Auf schmalen Fenstern fuellt das Panel den Schirm (Entwurf 10).
			// Dann fuehrt kein Weg mehr "daneben" zur Liste zurueck - es
			// braucht einen Zurueck-Pfeil vorn in der Kopfzeile. Auf breiten
			// Fenstern blendet das Blatt ihn aus.
			var kopfzeile = panel.querySelector('.detailFileInfoContainer');
			if (kopfzeile && !kopfzeile.querySelector('.oco-panel-back')) {
				var zurueck = el('button', 'oco-panel-back');
				zurueck.type = 'button';
				zurueck.setAttribute('aria-label', t('core', 'Back'));
				zurueck.appendChild(symbol('actions/view-previous.svg', 'oco-icon'));
				zurueck.addEventListener('click', function () {
					var liste = S.aktiveListe(panel);
					if (liste && typeof liste._updateDetailsView === 'function') {
						liste._updateDetailsView(null);
					}
				});
				kopfzeile.insertBefore(zurueck, kopfzeile.firstChild);
			}

		}

		// Die Vorschau des Kopfes: liegt eine echte vor, fuellt sie die
		// Flaeche; sonst bleibt die Platzhalterflaeche des Entwurfs stehen.
		//
		// "Es steht ein Hintergrundbild darin" heißt NICHT "es gibt eine
		// Vorschau": bei Ordnern und bei jeder Datei ohne Vorschau schreibt
		// die Ansicht das Zeilensymbol in dieselbe Fläche. Mit
		// background-size: cover wuchs ein 16-Pixel-SVG dann auf 340 Pixel
		// und wurde angeschnitten. Die Ansicht kennzeichnet diesen Fall am
		// Behälter mit 'oco-ohne-vorschau'; daran hängt sich die
		// Unterscheidung.
		//
		// Nur schreiben, was sich ändert: classList.add/remove und
		// style.setProperty schreiben das Attribut auch bei gleichem Wert neu.
		// Der Beobachter in watchDetailPanel hört auf class und style und rief
		// diese Funktion dann alle 60 ms wieder auf, solange die Leiste offen
		// war (gemessen auf testoo, 09.12.2026). toggle() mit zweitem Argument
		// fasst das Attribut nur an, wenn sich etwas ändert.
		var behaelter = panel.querySelector('.thumbnailContainer');
		var vorschau = behaelter ? behaelter.querySelector('.thumbnail') : null;
		if (vorschau) {
			var bild = vorschau.style.backgroundImage;
			var echt = !!(bild && bild !== 'none' && bild.indexOf('url(') === 0
				&& !behaelter.classList.contains('oco-ohne-vorschau'));
			if (echt && vorschau.style.getPropertyValue('--oco-preview') !== bild) {
				vorschau.style.setProperty('--oco-preview', bild);
			}
			vorschau.classList.toggle('oco-has-preview', echt);
		}

		S.segmentZustand(panel, kopf);
	};

	/**
	 * Trägt den Zustand der Reiterleiste nach: ARIA, Tastatur, Überlauf.
	 *
	 * Eigene Funktion, weil detailsview.js die Leiste bei JEDEM render() neu
	 * aufbaut und die Auswahl auch von außen umgesetzt werden kann
	 * (selectTab aus dem Schlagwort-Kopf). Was nur im Klick-Zuhörer steht,
	 * geht dabei verloren.
	 *
	 * @param {Element} panel Die Detailleiste
	 * @param {Element} kopf Die Reiterleiste darin
	 */
	S.segmentZustand = function (panel, kopf) {
		var behaelter = panel.querySelector('.tabsContainer');

		// Das Schließkreuz gehört in den Kasten.
		//
		// Die App hängt es als LETZTES Kind des Panels ein und stellt es
		// absolut auf top/right 5 (detailsView.css:117). Das setzt voraus,
		// dass das Panel selbst positioniert ist - hier ist es das nicht und
		// darf es auch nicht sein: panelUeberlagert() unterscheidet genau
		// daran Spalte von Überlagerung. Das Kreuz suchte sich deshalb
		// #app-content als Bezug und saß 15 Pixel über der Panelkante,
		// mitten in der Dateiliste.
		//
		// Es wird darum in die Kopfzeile umgehängt. Der Klick bleibt heil:
		// detailsview.js hört delegiert auf '.close' am ganzen Panel, nicht
		// auf einer bestimmten Stelle darin.
		//
		// Das steht hier und nicht im einmaligen Aufbau darüber: die
		// Kopfzeile wird von einer eigenen Ansicht nachgereicht und ist beim
		// ersten Durchlauf oft noch gar nicht da.
		//
		// Ziel ist der Behälter der Kopfzeile, NICHT die Angabenzeile darin:
		// die gehört der MainFileInfoDetailView, und die schreibt bei jeder
		// Aenderung ihren gesamten Inhalt neu. Gemessen war das Kreuz nach
		// einer Größenänderung des Fensters spurlos verschwunden - es lag
		// im Bereich, den die Unteransicht wegwirft. Der Behälter dagegen
		// gehört der DetailsView; sie legt ihn nur an und hängt die
		// Unteransichten hinein.
		//
		// Früher stand an dieser Stelle ein zweiter, eigener Knopf - gebaut
		// nur, wenn kein '.close' vorhanden war. Der ist immer vorhanden; der
		// Zweig konnte nie laufen.
		var zeile = panel.querySelector('.detailFileInfoContainer');
		var kreuz = panel.querySelector('.close');
		var leiste = zeile && zeile.querySelector('.oco-detail-bar');
		// Nur umhängen, solange das Kreuz noch nicht in der Leiste sitzt.
		// Früher stand hier „parentNode !== zeile“ - das Kreuz hängt aber in
		// der Leiste, nicht direkt in der Zeile, die Bedingung galt also
		// immer. appendChild nimmt ein schon eingehängtes Kind heraus und
		// setzt es neu ein; der Beobachter in watchDetailPanel sah die
		// Änderung und rief diese Funktion 60 ms später wieder auf. Gemessen
		// auf testoo (09.12.2026): bei offener Leiste ohne jede Eingabe gut
		// 600 Änderungen je Sekunde, und das Kreuz verlor nach dem Tabulator
		// jedes Mal sofort den Fokus - der nächste Tabulator landete wieder
		// darauf, eine Schleife ohne Ausweg.
		if (zeile && kreuz && (!leiste || kreuz.parentNode !== leiste)) {
			// 'alt' an einem Anker ist ungültig und liefert keinen
			// Vorlesenamen; die Vorlage setzt jetzt aria-label, ältere
			// Zwischenstände brachten nur alt mit.
			if (!kreuz.getAttribute('aria-label')) {
				kreuz.setAttribute('aria-label', kreuz.getAttribute('alt') || t('core', 'Close'));
			}
			// Erstes Kind, nicht letztes: die Sicht folgt jetzt der
			// Dokumentordnung (das Blatt klappt den Kopf nicht mehr um), und
			// das Kreuz ist der erste Halt in der Leiste. Der Zurueck-Pfeil
			// schmaler Fenster bleibt davor.
			var zurueckPfeil = zeile.querySelector('.oco-panel-back');
			if (!leiste) {
				leiste = el('div', 'oco-detail-bar');
				zeile.insertBefore(leiste, zurueckPfeil ? zurueckPfeil.nextSibling : zeile.firstChild);
			}
			leiste.appendChild(kreuz);
		}
		// Oben in der Leiste: links „Details anheften“, rechts das Kreuz. Die
		// Zeile klebt mit deckendem Grund; was darunter durchrollt, verschwindet
		// hinter ihr. Früher lag das Kreuz frei über Stern und Text und hielt
		// dafür rechts 40 Pixel frei - der Stern endete nicht mit der Vorschau.
		var oben = zeile && zeile.querySelector('.oco-detail-bar');
		var liste = S.aktiveListe(panel);
		if (oben && liste && typeof liste.setDetailsPinned === 'function') {
			var nadel = oben.querySelector('.oco-detail-pin');
			if (!nadel) {
				nadel = el('button', 'oco-detail-pin');
				nadel.type = 'button';
				nadel.setAttribute('aria-label', t('files', 'Pin details'));
				nadel.title = t('files', 'Pin details');
				nadel.appendChild(symbol('actions/pin.svg', 'oco-icon'));
				nadel.addEventListener('click', function () {
					var dieListe = S.aktiveListe(panel);
					var an = nadel.getAttribute('aria-pressed') !== 'true';
					nadel.setAttribute('aria-pressed', an ? 'true' : 'false');
					if (dieListe) {
						dieListe.setDetailsPinned(an);
					}
				});
				oben.insertBefore(nadel, oben.firstChild);
			}
			nadel.setAttribute('aria-pressed', liste._filesConfig && liste._filesConfig.get('detailspinned') ? 'true' : 'false');
		}
		// Steckt der gewaehlte Reiter im Ueberlauf, ist er unsichtbar, und der
		// Fokus fiel nach der Wahl auf den Koerper. Er tauscht deshalb den
		// Platz mit dem letzten Reiter der Leiste - Sicht und Dokumentordnung
		// bleiben gleich, die Anzahl der Felder ebenso.
		var ueberlaufHuelle = kopf.querySelector('.oco-segment-more');
		var ueberlaufListe = ueberlaufHuelle
			&& ueberlaufHuelle.querySelector('.oco-segment-more-list');
		var imUeberlauf = ueberlaufListe && ueberlaufListe.querySelector('.tabHeader.selected');
		var segmentReihe = kopf.querySelector('.oco-segment-tabs');
		if (imUeberlauf && segmentReihe) {
			var sichtbare = [];
			for (var q = 0; q < segmentReihe.children.length; q++) {
				var kind = segmentReihe.children[q];
				if (kind.classList.contains('tabHeader') && !kind.classList.contains('hidden')) {
					sichtbare.push(kind);
				}
			}
			var tausch = sichtbare[sichtbare.length - 1];
			segmentReihe.appendChild(imUeberlauf);
			if (tausch) {
				ueberlaufListe.insertBefore(tausch, ueberlaufListe.firstChild);
			}
			var gewaehltAnker = imUeberlauf.querySelector('a');
			if (gewaehltAnker
				&& (document.activeElement === document.body
					|| ueberlaufHuelle.contains(document.activeElement))) {
				window.setTimeout(function () { gewaehltAnker.focus(); }, 0);
			}
		}

		var reiter = kopf.querySelectorAll('.tabHeader');
		var inLeiste = [];
		var j;

		for (j = 0; j < reiter.length; j++) {
			var li = reiter[j];
			var ziel = li.querySelector('a') || li;
			var gewaehlt = li.classList.contains('selected');
			var kennung = li.getAttribute('data-tabid') || '';

			// role="tab" gehört auf das fokussierbare Element, nicht auf die
			// Listenzeile darum: sonst meldet die Sprachausgabe einen Reiter,
			// den die Tastatur nie erreicht, und der Verweis darin bleibt
			// namenlos.
			if (ziel !== li) {
				li.setAttribute('role', 'presentation');
				li.removeAttribute('aria-selected');
			}
			ziel.setAttribute('role', 'tab');
			ziel.setAttribute('aria-selected', gewaehlt ? 'true' : 'false');

			// Reiter und Inhalt aneinander binden. Die Kennung des Inhalts ist
			// dieselbe wie data-tabid (detailsview.js:196), der Anker bekommt
			// eine eigene dazu.
			//
			// aria-controls steht NUR da, wenn der Inhalt wirklich im Baum
			// ist. Die App baut einen Reiterinhalt erst, wenn der Reiter das
			// erste Mal gewählt wird - und "Sperren" wird bei einer Datei
			// ohne Sperre nie gebaut. Ein Verweis auf eine Kennung, die es
			// nicht gibt, ist ein kaputter Bezug: die Sprachausgabe kündigt
			// einen Bereich an, den sie nicht erreichen kann (WCAG 2.1
			// SC 1.3.1/4.1.2). Gemessen waren direkt nach dem Öffnen drei von
			// fünf Verweisen leer. Sobald der Inhalt entsteht, läuft diese
			// Funktion über den Beobachter erneut (childList/subtree) und
			// trägt ihn nach.
			if (kennung) {
				if (!ziel.id) { ziel.id = 'oco-tab-' + kennung; }
				var inhalt = behaelter ? behaelter.querySelector('#' + kennung) : null;
				if (inhalt) {
					ziel.setAttribute('aria-controls', kennung);
					inhalt.setAttribute('role', 'tabpanel');
					inhalt.setAttribute('aria-labelledby', ziel.id);
				} else {
					ziel.removeAttribute('aria-controls');
				}
			}

			// Ein Anker mit role="tab" reagiert von sich aus nur auf die
			// Eingabetaste. Die Leertaste gehört dazu (Hausregel für
			// Anker-als-Knopf).
			if (!ziel.hasAttribute('data-oco-taste')) {
				ziel.setAttribute('data-oco-taste', '1');
				ziel.addEventListener('keydown', S.segmentTaste);
			}

			if (!li.closest('.oco-segment-more-list') && !li.classList.contains('hidden')) {
				inLeiste.push(ziel);
			}
		}

		// Jeder sichtbare Reiter der Leiste ist ein eigener Halt im
		// Tabulatorweg: Freigabe, Kommentare bzw. Aktivität, Versionen, dann
		// der Überlauf. Vorher stand hier der rollende Tabstopp des
		// WAI-ARIA-Musters - nur der gewählte Reiter war mit der
		// Tabulatortaste erreichbar, die übrigen nur mit den Pfeiltasten. Die
		// Tabulatortaste sprang deshalb von „Freigabe“ direkt auf den
		// Überlaufknopf (Rückmeldung 10.12.2026). Die Pfeiltasten wandern
		// weiterhin. Nur schreiben, was sich ändert.
		for (j = 0; j < inLeiste.length; j++) {
			if (inLeiste[j].tabIndex !== 0) { inLeiste[j].tabIndex = 0; }
		}

		// Der Überlauf: leer bleibt er weg, und er zeigt an, wenn der
		// gewählte Reiter in ihm steckt.
		var huelle = kopf.querySelector('.oco-segment-more');
		if (huelle) {
			// _updateTabVisibilities() vergibt '.hidden' nur an Einträge mit
			// passender data-tabid; die Hülle trägt keine und blieb deshalb
			// auch dann stehen, wenn nichts mehr darin war - der Knopf öffnete
			// eine leere Liste.
			var drin = huelle.querySelectorAll('.tabHeader:not(.hidden)');
			huelle.hidden = drin.length === 0;
			var mehr = huelle.querySelector('.oco-segment-more-button');
			if (mehr) {
				mehr.classList.toggle('oco-active',
					!!huelle.querySelector('.tabHeader.selected'));
			}
		}
	};

	/**
	 * Tastatur in der Reiterleiste: Leertaste wählt, Pfeile wandern.
	 *
	 * @param {KeyboardEvent} e Tastendruck an einem Reiter
	 */
	S.segmentTaste = function (e) {
		var ziel = e.currentTarget;
		if (e.key === ' ' || e.key === 'Spacebar') {
			e.preventDefault();
			ziel.click();
			return;
		}
		if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].indexOf(e.key) === -1) { return; }
		var kopf = ziel.closest('.tabHeaders');
		if (!kopf || ziel.closest('.oco-segment-more-list')) { return; }
		var alle = [];
		var liste = kopf.querySelectorAll('.tabHeader:not(.hidden) > [role="tab"]');
		for (var i = 0; i < liste.length; i++) {
			if (!liste[i].closest('.oco-segment-more-list')) { alle.push(liste[i]); }
		}
		if (alle.length < 2) { return; }
		var jetzt = alle.indexOf(ziel);
		var naechst;
		if (e.key === 'Home') {
			naechst = 0;
		} else if (e.key === 'End') {
			naechst = alle.length - 1;
		} else if (e.key === 'ArrowLeft') {
			naechst = (jetzt - 1 + alle.length) % alle.length;
		} else {
			naechst = (jetzt + 1) % alle.length;
		}
		e.preventDefault();
		// Nur wandern, nicht wählen: die Wahl bleibt Sache von Enter und
		// Leertaste. Sonst lädt jeder Pfeiltastendruck einen Reiterinhalt
		// nach. Alle Reiter bleiben im Tabulatorweg (segmentZustand).
		alle[naechst].focus();
	};

	/* ----------------------------------------------------------------------
	 * 6a2. Zustand der Detailansicht
	 *
	 * Der Merkposten steht modulweit und nicht in einer Aufrufvariablen:
	 * watchDetailPanel() laeuft bei jedem Neuaufbau der Dateiansicht erneut,
	 * und ein Aufrufwert begaenne dabei jedes Mal wieder bei "kein Dialog".
	 * Genau daran blieb die Liste gesperrt, wenn das Fenster bei offenem
	 * Panel breiter wurde: gesperrt hatte der eine Lauf, entsperren sollte
	 * ein anderer - gemessen 20 Elemente mit inert bei 1100 Pixeln.
	 * -------------------------------------------------------------------- */
	var detail = { gesperrt: [], modal: false, offen: false, ausloeser: null, liste: null, datei: null };

	/**
	 * Liegt das Panel ueber der Liste oder daneben?
	 *
	 * Das entscheidet das Blatt, nicht das Skript: im Fluss (static) ist das
	 * Panel die dritte Spalte, herausgeloest deckt es die Liste zu. Gelesen
	 * wird deshalb der gemessene Zustand. Die Breite, ab der das eine ins
	 * andere umschlaegt, steht damit genau einmal, naemlich in
	 * owncloud-online-screens.css. Zwei Zahlen fuer dieselbe Sache laufen
	 * auseinander - hier waren es 1279 im Blatt gegen 767 im Skript, und
	 * dazwischen lag das Panel ohne jede Dialogsemantik ueber der Liste.
	 */
	function panelUeberlagert(panel) {
		return !!panel && getComputedStyle(panel).position !== 'static';
	}

	/**
	 * Steht die Leiste in einem Dialog der App (Kalender: Seiteneditor im
	 * uibModal), hält dieser Dialog den Fokus und blendet den Hintergrund aus.
	 * Sperrt die Schale dann zusätzlich, bleibt die Seite nach dem Schließen
	 * inert: der Dialog nimmt die Leiste samt #app-sidebar aus dem Dokument,
	 * und der Beobachter am Panel erfährt davon nichts (gemessen bei 390 Pixeln:
	 * Kalender danach weder per Tastatur noch per Maus bedienbar).
	 */
	function inFremdemDialog(panel) {
		var eltern = panel.parentElement;
		return !!(eltern && eltern.closest('.modal, [role="dialog"], [aria-modal="true"]'));
	}

	/**
	 * Die Leiste ist aus dem Dokument verschwunden: was für sie gesperrt
	 * wurde, wird frei, und die Reiterleiste kommt zurück.
	 */
	function detailWeg() {
		if (!detail.offen && !detail.modal && !detail.gesperrt.length) {
			return;
		}
		hintergrundSperren(null, false);
		document.body.classList.remove('oco-detail-offen');
		detail.modal = false;
		detail.offen = false;
		detail.ausloeser = null;
	}

	/**
	 * Sperrt alles ausserhalb des Panels - oder gibt es wieder frei.
	 *
	 * aria-modal nimmt der Sprachausgabe den Hintergrund, die
	 * Tabulatorreihenfolge fuehrt aber weiter hinaus: ein Tastaturnutzer
	 * landete in Bedienelementen, die fuer die Sprachausgabe nicht mehr
	 * existieren. Was verdeckt ist, wird deshalb inert. Gesperrt wird über
	 * die gemeinsame Sperre der Schale (OCO.inertHalten): die Schublade
	 * sperrt teils dieselben Elemente, und frei wird ein Element erst, wenn
	 * keine der beiden es mehr hält. Fremdes inert bleibt unangetastet.
	 */
	function inertHalten(el, an) {
		// Die Schale lädt vor den Ansichten (lib/private/legacy/template.php).
		if (window.OCO && typeof OCO.inertHalten === 'function') {
			OCO.inertHalten(el, 'detail', an);
		}
	}

	function hintergrundSperren(panel, an) {
		for (var g = 0; g < detail.gesperrt.length; g++) {
			inertHalten(detail.gesperrt[g], false);
		}
		detail.gesperrt = [];
		if (!an) {
			return;
		}
		var knoten = panel;
		while (knoten && knoten !== document.body) {
			var eltern = knoten.parentElement;
			if (!eltern) {
				break;
			}
			for (var i = 0; i < eltern.children.length; i++) {
				var kind = eltern.children[i];
				// Ebenen an <body>, die über der Leiste liegen und bedienbar
				// bleiben müssen: Meldungen (Live-Region), Upload-Panel und
				// die Datumswahl der Freigabeliste.
				if (eltern === document.body && (kind.id === 'notification-container'
					|| kind.id === 'ui-datepicker-div'
					|| kind.classList.contains('oco-uploads'))) {
					continue;
				}
				if (kind !== knoten) {
					inertHalten(kind, true);
					detail.gesperrt.push(kind);
				}
			}
			knoten = eltern;
		}
	}

	/**
	 * Wohin der Fokus beim Wechsel in den Dialog springt.
	 *
	 * Ohne dieses Ziel bliebe er in der Liste stehen, die soeben inert
	 * geworden ist - und faende von dort nicht zurueck.
	 *
	 * Auf dem Telefon ist es der Zurueck-Pfeil: dort ist er das erste und
	 * wichtigste Bedienelement der Ansicht. Sonst faengt das Panel den Fokus
	 * selbst auf, wie bei einem Dialog ueblich - die Sprachausgabe liest dann
	 * Rolle und Namen vor. Das Kreuz der App taugt als Ziel nicht: gemessen
	 * bei 1100 Pixeln ist es erst zu sehen, wenn es den Fokus hat, und ein
	 * Fokusrahmen um scheinbar nichts sagt niemandem etwas.
	 */
	function detailFokusZiel(panel) {
		var zurueck = panel.querySelector('.oco-panel-back');
		if (zurueck && zurueck.offsetParent !== null) {
			return zurueck;
		}
		// Als Spalte gibt es keinen Zurueck-Pfeil. Dann ist die Ueberschrift
		// das bessere Ziel als der Behaelter: eine Sprachausgabe liest den
		// Dateinamen vor - der Nutzer erfaehrt damit, WORUEBER die Leiste
		// spricht. Der nackte Behaelter sagt nur "Gruppe" und legt einen
		// Fokusrahmen um die ganze Spalte.
		var ueberschrift = panel.querySelector('.fileName h3, .oco-panel-title');
		if (ueberschrift && ueberschrift.offsetParent !== null) {
			ueberschrift.setAttribute('tabindex', '-1');
			// Die Ueberschrift traegt einen Tooltip mit demselben Dateinamen
			// (apps/files, mainfileinfodetailview: title am h3, dazu
			// .tooltip() ueber alle [title]). Bootstrap oeffnet ihn im
			// Standard bei 'hover focus' - und weil wir hier gleich den Fokus
			// dorthin legen, klappte er beim blossen Oeffnen der Leiste auf,
			// ohne dass ein Zeiger in der Naehe war. Der schwarze Kasten stand
			// dann ueber der Zeile darunter: von "< 1 KB , vor einer Stunde"
			// war nur noch "iner Stunde" zu lesen.
			//
			// Der Tooltip bleibt - er zeigt den vollen Namen, wenn die
			// Ueberschrift abgeschnitten ist. Er reagiert nur nicht mehr auf
			// den Fokus, denn dort sagt er nichts, was die Ueberschrift nicht
			// selbst schon zeigt.
			if (typeof $ !== 'undefined') {
				var $u = $(ueberschrift);
				// Nur die Fokus-Ausloeser abmelden. Bootstrap bindet sie unter
				// dem Namensraum '.tooltip' (focusin/focusout); mouseenter und
				// mouseleave bleiben unberuehrt, der Tooltip oeffnet also
				// weiter, wenn der Zeiger auf der Ueberschrift steht.
				$u.off('focusin.tooltip focusout.tooltip');
				if ($.fn && $.fn.tooltip) {
					try { $u.tooltip('hide'); } catch (e) { /* nie gebunden */ }
				}
			}
			return ueberschrift;
		}
		panel.setAttribute('tabindex', '-1');
		return panel;
	}

	/**
	 * Haelt Dialogsemantik und Ueberlagerung zusammen.
	 *
	 * Liegt das Panel ueber der Liste, ist es ein Dialog: role, aria-modal,
	 * ein Name und ein gesperrter Hintergrund. Steht es als dritte Spalte
	 * daneben, ist es keiner - dann darf nichts davon uebrig bleiben. Beides
	 * haengt an derselben Messung und kann deshalb nicht auseinanderfallen.
	 */
	function detailZustandPflegen() {
		var panel = document.getElementById('app-sidebar');
		if (!panel) {
			return;
		}

		// Auf schmalen Fenstern fuellt das Panel den Schirm. Dann darf die
		// untere Reiterleiste nicht darueber liegen - sie gehoert zur Liste,
		// nicht zur Detailansicht. Das Blatt entscheidet ueber die Breite,
		// hier wird nur vermerkt, dass das Panel offen ist.
		var offen = !panel.classList.contains('disappear')
			&& getComputedStyle(panel).display !== 'none';
		document.body.classList.toggle('oco-detail-offen', offen);

		// Wer die Leiste geoeffnet hat, bekommt den Fokus zurueck - auch wenn
		// sie als dritte Spalte steht und gar kein Dialog ist. Gemerkt wird
		// beim Oeffnen, nicht erst beim Umschalten in den Dialogzustand.
		if (offen && !detail.offen) {
			var jetztEl = document.activeElement;
			// Ein Menueeintrag taugt als Rueckweg nicht: fileactionsmenu.js
			// ruft OC.hideMenus() VOR der Aktion (fileactionsmenu.js:80), der
			// Eintrag ist beim Schliessen der Leiste laengst aus dem Dokument.
			// Gemessen endete der Fokus dann auf dem Behaelter der Ansicht
			// statt auf der Zeile. Und wer die Leiste mit der Tastatur
			// oeffnet, steht in diesem Augenblick ohnehin schon auf <body>.
			var brauchbar = jetztEl && jetztEl !== document.body
				&& jetztEl !== document.documentElement
				&& !panel.contains(jetztEl)
				&& !(jetztEl.closest
					&& jetztEl.closest('.popovermenu, .fileActionsMenu'));
			// Kam der Weg über das Zeilenmenü, geht der Fokus beim Schließen an
			// dessen Knopf („Aktionen“) zurück – gesucht erst dann, über die
			// Datei (siehe unten). Vorher stand hier der Dateiname einer
			// hervorgehobenen Zeile; die gab es beim Öffnen oft noch nicht, und
			// der Fokus landete auf #app-content-view (Abnahme OP-260).
			detail.ausloeser = brauchbar ? jetztEl : null;
		}

		// Die Datei der Leiste, solange sie offen ist: Beim Schließen setzt die
		// Liste ihr Modell zurück, dann ist sie nicht mehr zu erfragen.
		if (offen) {
			var dieListe = S.aktiveListe(panel);
			var modell = dieListe && dieListe._currentFileModel;
			if (modell && typeof modell.get === 'function') {
				detail.liste = dieListe;
				detail.datei = modell.get('name');
			}
		}

		var fremd = inFremdemDialog(panel);
		var modal = offen && !fremd && panelUeberlagert(panel);
		if (modal) {
			panel.setAttribute('role', 'dialog');
			panel.setAttribute('aria-modal', 'true');

			// Benannt wird es nach der Datei, um die es geht.
			var name = panel.querySelector('.fileName, .file-details-container .fileName, .oco-panel-title');
			if (name) {
				if (!name.id) {
					name.id = 'oco-detail-name';
				}
				panel.setAttribute('aria-labelledby', name.id);
			}

			// Nur beim Wechsel in den Dialog den Fokus hineinlegen - sonst
			// risse ihn jeder Neuaufbau des Panels wieder an sich.
			if (!detail.modal) {
				hintergrundSperren(panel, true);
				var ziel = detailFokusZiel(panel);
				window.setTimeout(function () { ziel.focus(); }, 60);
			}
		} else {
			panel.removeAttribute('role');
			panel.removeAttribute('aria-modal');
			panel.removeAttribute('aria-labelledby');
			panel.removeAttribute('tabindex');
			if (detail.modal) {
				hintergrundSperren(panel, false);
			}
			// Auch als Spalte darf die Leiste den Fokus nicht im Nichts
			// zuruecklassen. Gemessen bei 1440 Pixeln: Zeilenmenue mit der
			// Tastatur geoeffnet, "Details" mit der Eingabetaste ausgeloest -
			// die Leiste stand offen (380 Pixel breit), document.activeElement
			// aber auf BODY. Der naechste Tabulator faengt dann wieder ganz
			// vorn an, und Escape fand niemanden, der zustaendig war.
			//
			// Genommen wird er NUR, wenn er verloren ist. Wer die Leiste mit
			// der Maus oeffnet, behaelt seinen Platz in der Liste - ihn
			// wegzuziehen waere ein zweiter Fehler. Im Dialog der App fuehrt
			// der Dialog den Fokus.
			if (offen && !detail.offen && !fremd && S.letzteEingabeTastatur) {
				// Zweimal nachsehen. Beim Tastaturweg ist der Fokus schon in
				// diesem Augenblick weg; beim Mausweg faellt er erst, wenn die
				// App die Aktionsspalte der Zeile neu aufbaut - gemessen nach
				// diesem Durchlauf. Ein einzelner Blick verpasst den zweiten
				// Fall.
				var einfangen = function () {
					var spaeter = document.activeElement;
					if (spaeter && spaeter !== document.body
						&& spaeter !== document.documentElement) {
						return;
					}
					var p2 = document.getElementById('app-sidebar');
					if (!p2 || !document.body.classList.contains('oco-detail-offen')) {
						return;
					}
					detailFokusZiel(p2).focus();
				};
				window.setTimeout(einfangen, 60);
				window.setTimeout(einfangen, 400);
			}
		}

		// Beim Schliessen faellt der Fokus sonst auf den Koerper: das Kreuz,
		// auf dem er stand, ist mit der Leiste verschwunden. Die
		// Tabulatorreihenfolge finge danach wieder ganz vorn an - egal ob die
		// Leiste ein Dialog war oder die dritte Spalte.
		if (detail.offen && !offen) {
			var wo = document.activeElement;
			var verloren = !wo || wo === document.body || panel.contains(wo) || !wo.isConnected;
			if (verloren) {
				// Der Knopf „Aktionen“ der Zeile wird erst jetzt gesucht: Die
				// Liste baut die Aktionsspalte beim Öffnen der Leiste neu auf,
				// ein früher gemerkter Knopf hinge nicht mehr im Dokument.
				var aktionen = null;
				if (detail.liste && detail.datei && typeof detail.liste.findFileEl === 'function') {
					var $zeile = detail.liste.findFileEl(detail.datei);
					aktionen = $zeile && $zeile.length ? $zeile.find('.action-menu').get(0) : null;
				}
				var zurueck = (detail.ausloeser && document.contains(detail.ausloeser))
					? detail.ausloeser
					: (aktionen
						|| document.querySelector('#fileList tr.highlighted td.filename a.name')
						|| document.getElementById('app-content-view'));
				if (zurueck) {
					if (zurueck === document.getElementById('app-content-view')
						&& !zurueck.hasAttribute('tabindex')) {
						zurueck.setAttribute('tabindex', '-1');
					}
					window.setTimeout(function () { zurueck.focus(); }, 60);
				}
			}
			detail.ausloeser = null;
			detail.liste = null;
			detail.datei = null;
		}

		detail.modal = modal;
		detail.offen = offen;
	}

	S.watchDetailPanel = function () {
		var panel = document.getElementById('app-sidebar');
		if (!panel) {
			detailWeg();
			return;
		}
		if (typeof MutationObserver === 'undefined') {
			return;
		}

		S.detailSegments(panel);
		detailZustandPflegen();

		// Die App setzt das Panel in mehreren Schritten zusammen - deshalb
		// gedrosselt.
		var laeuft = false;
		beobachteEinmal(panel, '__ocoPanelWatch', function () {
			if (laeuft) {
				return;
			}
			laeuft = true;
			window.setTimeout(function () {
				laeuft = false;
				S.detailSegments(panel);
				detailZustandPflegen();
			}, 60);
		}, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });

		// Escape schliesst den Dialog - der Weg, den jeder erwartet. Steht das
		// Panel als Spalte neben der Liste, verdeckt es nichts und es gibt
		// nichts zu schliessen. Gefragt wird das Ergebnis von
		// detailZustandPflegen(), damit es dafuer keine zweite Bedingung gibt.
		if (!document.__ocoDetailEscape) {
			document.__ocoDetailEscape = true;
			document.addEventListener('keydown', function (e) {
				var p = document.getElementById('app-sidebar');
				if (e.key !== 'Escape' || !p || inFremdemDialog(p)) {
					return;
				}
				// Ein schon verbrauchtes Escape gehoert nicht der Leiste. Die
				// Vorschlagsliste im Teilen-Dialog (jQuery UI), Menues und die
				// Datumswahl schliessen sich selbst und rufen preventDefault;
				// ohne diese Abfrage klappte derselbe Tastendruck auch die ganze
				// Leiste zu, und die halb getippte Einladung war weg. Das
				// naechste Escape schliesst die Leiste wie gewohnt.
				if (e.defaultPrevented) {
					return;
				}
				// Als Dialog ist Escape immer zustaendig. Als Spalte verdeckt
				// die Leiste nichts, und die Taste gehoert dann der Liste
				// (Auswahl aufheben) - AUSSER der Fokus steht in der Leiste.
				// Dann erwartet jeder, dass Escape genau sie schliesst; ohne
				// diesen Zweig blieb sie gemessen offen stehen.
				var zustaendig = p.getAttribute('aria-modal') === 'true'
					|| (document.body.classList.contains('oco-detail-offen')
						&& p.contains(document.activeElement));
				if (!zustaendig) {
					return;
				}
				var liste = S.aktiveListe(p);
				if (liste && typeof liste._updateDetailsView === 'function') {
					liste._updateDetailsView(null);
				}
				e.preventDefault();
				e.stopImmediatePropagation();
			});
		}

		// Der Beobachter allein reicht nicht: zieht jemand das Fenster bei
		// offenem Panel auf oder dreht das Tablet, aendert sich am Panel
		// nichts - aus der Ueberlagerung wird trotzdem eine Spalte. Ohne
		// diesen Anstoss bliebe die Liste gesperrt und das Panel ein Dialog,
		// der keiner mehr ist. Ein Bild je Aenderung genuegt: die Messung
		// liest den berechneten Stil und soll nicht an jedem Ereignis haengen.
		if (!document.__ocoDetailGroesse) {
			document.__ocoDetailGroesse = true;
			var geplant = false;
			window.addEventListener('resize', function () {
				if (geplant) {
					return;
				}
				geplant = true;
				window.requestAnimationFrame(function () {
					geplant = false;
					detailZustandPflegen();
				});
			});
		}
	};

	/* ======================================================================
	 * 6b. Fremdbedienelemente benennen
	 * ==================================================================== */

	/**
	 * Das Feld, das ein select2-Behälter ersetzt (oder null).
	 *
	 * select2 3.5 setzt seinen Behälter VOR das Originalfeld
	 * (select2.js:788 `.before(this.container)`). Der vorige Nachbar ist
	 * deshalb nie das Original, sondern das Bedienelement davor - so hießen
	 * die Suchfelder der Gruppen- und Tag-Bedingung im Workflow „Operator“.
	 * Verlässlich ist die Instanz, die select2 an Behälter und Aufklappliste
	 * hängt (select2.js:791/798); die Aufklappliste hängt beim Öffnen an
	 * <body> und kennt ihr Feld dann nur noch darüber.
	 */
	S.select2Original = function (behaelter) {
		if (!behaelter) {
			return null;
		}
		var instanz = window.jQuery ? window.jQuery(behaelter).data('select2') : null;
		if (instanz && instanz.opts && instanz.opts.element && instanz.opts.element[0]) {
			return instanz.opts.element[0];
		}
		// Rückfall ohne Instanz: die Kennung des Behälters nennt das Original
		// (s2id_<id>, select2.js:766), sonst der NÄCHSTE Nachbar, den select2
		// mit select2-offscreen versteckt. Den vorigen Nachbarn zu nehmen, war
		// der Fehler - einen Rückfall darauf gibt es bewusst nicht mehr.
		if (behaelter.id && behaelter.id.indexOf('s2id_') === 0
			&& behaelter.id.indexOf('s2id_autogen') !== 0) {
			return document.getElementById(behaelter.id.slice(5));
		}
		var danach = behaelter.nextElementSibling;
		if (danach && danach.classList.contains('select2-offscreen')
			&& /^(SELECT|INPUT)$/.test(danach.tagName)) {
			return danach;
		}
		return null;
	};

	/** Der Name eines Formularfelds: Beschriftung, aria-label/-labelledby, title. */
	S.feldName = function (feld) {
		var name = '';
		if (feld.id) {
			var lab = document.querySelector('label[for="' + feld.id + '"]');
			if (lab) {
				name = lab.textContent.trim();
			}
		}
		if (!name) {
			name = (feld.getAttribute('aria-label') || '').trim();
		}
		if (!name && feld.getAttribute('aria-labelledby')) {
			name = feld.getAttribute('aria-labelledby').split(/\s+/).map(function (id) {
				var ref = id ? document.getElementById(id) : null;
				return ref ? ref.textContent.trim() : '';
			}).filter(Boolean).join(' ');
		}
		if (!name) {
			name = (feld.getAttribute('title') || '').trim();
		}
		return name;
	};

	/**
	 * Der sichtbare Text vor einem Feld, das keine Beschriftung hat.
	 *
	 * Mehrere Gruppenfelder der Verwaltung stehen als Satz im Absatz vor dem
	 * Feld („Folgende Gruppen von der Zwei-Faktor-Pflicht ausnehmen“,
	 * „Mitglieder folgender Gruppen … benachrichtigen:“) - ohne label. Gelesen
	 * wird nur der Text unmittelbar davor im selben Absatz: Textknoten und
	 * Textauszeichnung, Zeilenumbrüche und der select2-Behälter werden
	 * übersprungen, an jedem anderen Element endet die Suche.
	 */
	S.textDavor = function (knoten) {
		var teile = [];
		for (var n = knoten ? knoten.previousSibling : null; n; n = n.previousSibling) {
			if (n.nodeType === 3) {
				teile.unshift(n.textContent);
			} else if (n.nodeType === 1) {
				if (n.tagName === 'BR' || n.classList.contains('select2-container')) {
					continue;
				}
				if (!/^(SPAN|STRONG|B|EM|I)$/.test(n.tagName)) {
					break;
				}
				teile.unshift(n.textContent);
			}
		}
		return teile.join(' ').replace(/\s+/g, ' ').trim().replace(/\s*:$/, '');
	};

	/**
	 * select2 erzeugt seine Eingabefelder selbst und gibt ihnen keinen Namen.
	 * Wer mit einem Screenreader arbeitet, hoert dort nur "Eingabefeld".
	 *
	 * Der Name steht meistens daneben - in der Beschriftung des ersetzten
	 * Auswahlfeldes oder in der Ueberschrift des Abschnitts. Von dort wird er
	 * uebernommen. An der Bibliothek wird nichts geaendert.
	 */
	S.nameForeignControls = function () {
		var felder = document.querySelectorAll(
			'.select2-input:not([aria-label]), .select2-focusser:not([aria-label])'
		);
		for (var i = 0; i < felder.length; i++) {
			var feld = felder[i];
			var behaelter = feld.closest('.select2-container, .select2-drop');
			var name = '';

			// Das ersetzte Auswahlfeld traegt den urspruenglichen Namen.
			var ersetzt = S.select2Original(behaelter);
			if (ersetzt) {
				name = S.feldName(ersetzt);
			}
			// Ohne eigenen Namen der sichtbare Text davor, sonst der
			// Platzhalter, den select2 im leeren Feld zeigt („Tags zum
			// Filtern auswählen“). Der Name muss enthalten, was zu sehen
			// ist (WCAG 2.5.3) - „Suche“ stand nirgends.
			if (!name && ersetzt) {
				name = S.textDavor(ersetzt);
			}
			if (!name) {
				var instanz = window.jQuery ? window.jQuery(behaelter).data('select2') : null;
				var platzhalter = instanz && instanz.opts ? instanz.opts.placeholder : '';
				name = typeof platzhalter === 'string' ? platzhalter.trim() : '';
			}
			if (!name) {
				name = t('core', 'Search');
			}
			feld.setAttribute('aria-label', name);

			// Einfachauswahl: select2 verweist mit aria-labelledby auf den
			// gewaehlten Wert, und das schlaegt aria-label - der berechnete
			// Name waere nur der Wert (WCAG 2.5.3, 4.1.2). Beschriftung und
			// Wert gemeinsam nennen. Eine Kette, die eine App selbst gesetzt
			// hat, bleibt unberuehrt.
			var bezug = (feld.getAttribute('aria-labelledby') || '').trim();
			if (feld.classList.contains('select2-focusser') && /^select2-chosen-\d+$/.test(bezug)) {
				var traeger = document.createElement('span');
				traeger.id = bezug + '-oco-name';
				traeger.className = 'hidden-visually';
				traeger.textContent = name;
				feld.parentNode.insertBefore(traeger, feld);
				feld.setAttribute('aria-labelledby', traeger.id + ' ' + bezug);
			}
		}

		// Die Ergebnisliste (role="listbox", bei der Mehrfachauswahl aus
		// select2-guard.js) heißt wie ihr Eingabefeld - eine Liste ohne Namen
		// meldet sich nur als "Liste" (WCAG 4.1.2). Gesucht wird, solange sie
		// noch im Behälter steckt: beim ersten Öffnen hängt select2 sie an
		// <body> um, danach fehlt der Bezug zum Feld.
		var listen = document.querySelectorAll(
			'.select2-container .select2-results[role="listbox"]:not([aria-label])');
		for (var l = 0; l < listen.length; l++) {
			var feldDazu = listen[l].closest('.select2-container')
				.querySelector('.select2-input[aria-label], .select2-focusser[aria-label]');
			if (feldDazu) {
				listen[l].setAttribute('aria-label', feldDazu.getAttribute('aria-label'));
			}
		}

		// Die kleinen Kreuze zum Entfernen einer Auswahl tragen ebenfalls
		// keinen Namen.
		var kreuze = document.querySelectorAll('.select2-search-choice-close:not([aria-label])');
		for (var j = 0; j < kreuze.length; j++) {
			var eltern = kreuze[j].parentElement;
			var wert = eltern ? eltern.textContent.trim() : '';
			// escape:false wie oben: setAttribute dekodiert keine Entities.
			// Ohne das läse eine Sprachausgabe bei der Gruppe "R&D" den Text
			// "Remove R&amp;D" - also "R ampersand D".
			kreuze[j].setAttribute('aria-label',
				wert
					? t('core', 'Remove {name}', { name: wert }, undefined, { escape: false })
					: t('core', 'Remove'));
			kreuze[j].setAttribute('role', 'button');

			// Eine Rolle allein macht noch keine Schaltflaeche: ohne tabindex
			// ist das Kreuz per Tastatur nicht erreichbar, ohne Tastenbehandlung
			// nicht ausloesbar. Es meldete sich als Knopf und war keiner.
			kreuze[j].setAttribute('tabindex', '0');
			// select2 hoert auf mousedown, nicht auf click: der zentrale
			// Handler der Schale wuerde hier nichts bewirken und bleibt weg.
			kreuze[j].setAttribute('data-oco-taste', '1');
			kreuze[j].addEventListener('keydown', function (e) {
				if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
					e.preventDefault();
					// select2 haengt an mousedown, nicht an click.
					var art = ['mousedown', 'mouseup', 'click'];
					for (var k = 0; k < art.length; k++) {
						this.dispatchEvent(new MouseEvent(art[k], {
							bubbles: true, cancelable: true, view: window,
						}));
					}
				}
			});
		}
	};

	/* ======================================================================
	 * 5c. Screen 8 — angemeldete Geräte
	 * ==================================================================== */

	/** Ab wann eine Sitzung als ruhend gilt (fünf Minuten). */
	var SITZUNG_FRISCH = 5 * 60;

	/**
	 * Statuspunkt und sichtbarer Name für „Trennen".
	 *
	 * Der Entwurf zeigt je Zeile einen Punkt (aktiv teal, alt grau) und die
	 * Aktion als roten Text. Der Kern zeigt dort ein Papierkorbsymbol ohne
	 * Beschriftung - der Name steht nur im Tooltip, und der erreicht weder
	 * Tastatur noch Sprachausgabe zuverlässig.
	 *
	 * Der Anker behält seine Klasse `icon-delete`: daran hängt der
	 * Klickhandler der Sitzungsliste (settings/js/panels/authtoken_view.js).
	 */
	S.sessionList = function () {
		if (document.body.id !== 'body-settings') {
			return;
		}
		// BEIDE Listen, nicht nur die Sitzungen.
		//
		// Die App-Passwoerter stehen in derselben Vorlage und tragen dasselbe
		// Bedienelement zum Trennen: einen Anker ohne href, also weder
		// fokussierbar noch als Knopf erkennbar. Hier stand nur '#sessions',
		// und deshalb war das Trennen eines App-Passworts ausschliesslich mit
		// der Maus moeglich - und die Aktion trug dort nicht einmal einen
		// Vorlesenamen. Der zentrale Handler der Schale (wireButtonAnchors)
		// greift ebenfalls nicht, weil er a[role="button"] verlangt, und genau
		// diese Rolle wird erst hier gesetzt.
		//
		// Der Statuspunkt bleibt den Sitzungen vorbehalten: "Diese Sitzung /
		// Aktiv / Inaktiv" ist eine Aussage ueber eine Anmeldung, nicht ueber
		// ein vergebenes Passwort.
		var bereiche = [
			{ wahl: '#sessions .token-list', punkte: true, kopf: '#sessions h2' },
			{ wahl: '#apppasswords .token-list', punkte: false, kopf: '#apppasswords h2' }
		];
		var gefunden = false;
		for (var b = 0; b < bereiche.length; b++) {
			var liste = document.querySelector(bereiche[b].wahl);
			if (!liste) {
				continue;
			}
			gefunden = true;
			zeichneSitzungen(liste, bereiche[b]);
			// Die Zeilen kommen aus einer Backbone-Ansicht und werden bei jeder
			// Änderung neu gebaut - der Beobachter setzt die Ergänzungen dann
			// erneut.
			(function (l, opt) {
				beobachteEinmal(l, '__ocoSitzungWatch', function () {
					zeichneSitzungen(l, opt);
				}, { childList: true });
			}(liste, bereiche[b]));
		}
		if (!gefunden) {
			return;
		}
	};

	/**
	 * Gibt den Fokus an ein Ersatzziel, wenn er ins Leere gefallen ist.
	 *
	 * Wird ein Bedienelement entfernt, waehrend es den Fokus hat, faellt der
	 * Fokus auf <body>: die Tab-Reihenfolge beginnt wieder am Seitenanfang,
	 * und eine Sprachausgabe verliert die Stelle. Das passiert an mehreren
	 * Stellen mit derselben Bauart - eine Liste wird nach einer Aktion neu
	 * gezeichnet, eine Leiste versteckt sich, sobald ihr Zweck entfaellt.
	 */
	function fokusRetten(ersatz) {
		var aktiv = document.activeElement;
		var verloren = !aktiv || aktiv === document.body
			|| !document.body.contains(aktiv);
		if (!ersatz || !verloren) {
			return;
		}
		// Nur was von sich aus keinen Fokus nimmt (etwa #app-content), bekommt
		// -1: erreichbar fuer den Fokus, aber nicht in der Tab-Reihenfolge -
		// sonst kaeme ein Halt dazu, den es vorher nicht gab. Ein Knopf
		// (tabIndex 0) bleibt unberuehrt: mit -1 fiel er nach der Rettung aus
		// der Tab-Reihenfolge, etwa der Neu-Knopf nach dem Einklappen des
		// Upload-Felds.
		if (!ersatz.hasAttribute('tabindex') && ersatz.tabIndex < 0) {
			ersatz.setAttribute('tabindex', '-1');
		}
		ersatz.focus();
	}

	function zeichneSitzungen(liste, opt) {
		opt = opt || { punkte: true, kopf: '#sessions h2' };
		var zeilen = liste.querySelectorAll('tr[data-id]');
		var jetzt = Math.floor(Date.now() / 1000);

		// Die schon vergebenen Vorlesenamen der Trennen-Verweise. Diese
		// Funktion laeuft mehrfach je Neuaufbau (der Beobachter loest sie
		// aus), und bereits beschriftete Zeilen ueberspringt sie unten -
		// deren Namen muessen trotzdem in der Sammlung stehen, sonst faende
		// die Dublettenpruefung sie nicht.
		var vergeben = {};
		var fertig = liste.querySelectorAll('a.oco-session-logout[aria-label]');
		for (var v = 0; v < fertig.length; v++) {
			vergeben[fertig[v].getAttribute('aria-label')] = true;
		}

		// Nach dem Trennen baut die App die ganze Liste neu (list.html('') in
		// settings/js/panels/authtoken_view.js). Der Knopf, der die Aktion
		// ausgeloest hat, verschwindet dabei unter dem Fokus.
		if (liste.__ocoFokusWeg) {
			liste.__ocoFokusWeg = false;
			var naechster = liste.querySelector('a.oco-session-logout');
			fokusRetten(naechster
				|| document.querySelector(opt.kopf)
				|| liste);
		}

		for (var i = 0; i < zeilen.length; i++) {
			var zeile = zeilen[i];
			var namenszelle = zeile.querySelector('.token-name');
			if (opt.punkte && namenszelle && !zeile.querySelector('.oco-session-dot')) {
				var zuletzt = parseInt(zeile.getAttribute('data-last-activity'), 10);
				var laufend = zeile.getAttribute('data-current') === '1';
				// Ohne Zeitstempel wird nichts behauptet: der Punkt bleibt
				// grau, statt eine Aktivität zu erfinden.
				var frisch = laufend
					|| (!isNaN(zuletzt) && (jetzt - zuletzt) < SITZUNG_FRISCH);
				var punkt = el('span', 'oco-session-dot'
					+ (frisch ? ' oco-session-dot--on' : ''));
				var name = laufend
					? t('settings', 'This session')
					: (frisch ? t('settings', 'Active') : t('settings', 'Inactive'));
				punkt.setAttribute('title', name);
				// Farbe allein ist keine Information - der Punkt bekommt
				// deshalb einen Namen, den eine Sprachausgabe vorliest.
				punkt.setAttribute('role', 'img');
				punkt.setAttribute('aria-label', name);
				namenszelle.parentNode.insertBefore(punkt, namenszelle);
			}

			var trennen = zeile.querySelector('a.icon-delete');
			if (trennen && !trennen.classList.contains('oco-session-logout')) {
				trennen.classList.add('oco-session-logout');
				trennen.textContent = t('settings', 'Disconnect');

				// Ueber zweihundert Verweise hiessen gleich "Trennen" und
				// fuehrten doch woanders hin (WCAG 2.4.4). Der sichtbare Text
				// bleibt und ist Anfang des Namens (2.5.3), die Sitzung steht
				// dahinter.
				//
				// Der Sitzungsname allein genuegt nicht: er IST der
				// User-Agent, und alle Sitzungen desselben Browsers heissen
				// damit gleich - gemessen 1000 Eintraege mit drei
				// verschiedenen Namen. Dazu kommt deshalb der Zeitpunkt der
				// letzten Aktivitaet (er steht schon in der Zeile, als title
				// der Zelle .last-activity) und, wenn selbst der doppelt
				// vorkommt, die Kennung der Sitzung. So sind die Namen
				// paarweise verschieden, ohne dass ein neuer Textbaustein
				// noetig waere.
				var sitzName = namenszelle ? namenszelle.textContent.trim() : '';
				var wann = zeile.querySelector('.last-activity');
				var wannText = wann
					? (wann.getAttribute('title') || wann.textContent || '').trim()
					: '';
				var name = t('settings', 'Disconnect');
				if (sitzName) {
					name += ': ' + sitzName;
				}
				if (wannText) {
					name += (sitzName ? ', ' : ': ') + wannText;
				}
				if (vergeben[name]) {
					name += ' (' + (zeile.getAttribute('data-id') || i) + ')';
				}
				vergeben[name] = true;
				trennen.setAttribute('aria-label', name);

				// Der Kern baut hier ein <a> ohne href. Ein solcher Anker ist
				// weder fokussierbar noch als Bedienelement erkennbar - die
				// Aktion war also nur mit der Maus zu erreichen, schon als
				// Symbol. Die Klasse icon-delete bleibt, daran haengt der
				// Klickhandler der Sitzungsliste; Rolle, Fokusreihenfolge und
				// Tastenbedienung kommen hier dazu.
				trennen.setAttribute('role', 'button');
				trennen.setAttribute('tabindex', '0');
				// Eigene Tastenbehandlung unten - der zentrale Handler der
				// Schale wuerde die Sitzung sonst zweimal trennen.
				trennen.setAttribute('data-oco-taste', '1');
				// Merken, dass der Fokus gleich mit der Zeile verschwindet -
				// der Neuaufbau der Liste holt ihn dann zurueck.
				trennen.addEventListener('click', function () {
					liste.__ocoFokusWeg = true;
				});
				trennen.addEventListener('keydown', function (ereignis) {
					if (ereignis.key !== 'Enter' && ereignis.key !== ' '
						&& ereignis.key !== 'Spacebar') {
						return;
					}
					// Die Leertaste rollt sonst die Seite.
					ereignis.preventDefault();
					this.click();
				});
			}
		}
	}

	/**
	 * Die Verbund-Kennung kopieren (Screen 8).
	 *
	 * Der Entwurf zeigt neben dem Feld eine Kopieren-Aktion. Sie ersetzt die
	 * Knöpfe, die die Kennung früher an soziale Netze schickten.
	 */
	S.verbundKennung = function () {
		var knopf = document.querySelector('.oco-verbund-kopieren');
		if (!knopf || knopf.__ocoBereit) {
			return;
		}
		knopf.__ocoBereit = true;
		var status = document.querySelector('.oco-verbund-status');

		knopf.addEventListener('click', function () {
			var wert = knopf.getAttribute('data-wert') || '';
			var melden = function (text) {
				if (status) {
					status.textContent = text;
					window.setTimeout(function () { status.textContent = ''; }, 4000);
				}
			};

			// Die Zwischenablage über navigator ist an einen sicheren Kontext
			// gebunden; auf http fällt sie aus. Dann bleibt der Weg über eine
			// Auswahl im Feld selbst.
			if (navigator.clipboard && window.isSecureContext) {
				navigator.clipboard.writeText(wert).then(function () {
					melden(t('federatedfilesharing', 'Copied'));
				}, function () {
					melden(t('federatedfilesharing', 'Could not copy - please select and copy manually'));
				});
				return;
			}
			var feld = document.getElementById('oco-cloudid');
			if (feld) {
				feld.focus();
				feld.select();
				melden(t('federatedfilesharing', 'Could not copy - please select and copy manually'));
			}
		});
	};

	/* ======================================================================
	 * 6a. Screen 4 — Filterchips der Suche
	 * ==================================================================== */

	/** Die Chipgruppe "Art". Der leere Wert heisst "keine Einschraenkung". */
	function suchArten() {
		return [
			{ wert: '', text: t('core', 'All') },
			{ wert: 'folder', text: t('core', 'Folders') },
			{ wert: 'document', text: t('core', 'Documents') },
			{ wert: 'image', text: t('core', 'Images') },
			{ wert: 'media', text: t('core', 'Media') },
			{ wert: 'other', text: t('core', 'Other') }
		];
	}

	/** Die Chipgruppe "Zeitraum", in Tagen. 0 heisst "jederzeit". */
	function suchZeiten() {
		return [
			{ wert: 0, text: t('core', 'Any time') },
			{ wert: 7, text: t('core', 'Last 7 days') },
			{ wert: 30, text: t('core', 'Last 30 days') },
			{ wert: 365, text: t('core', 'Last 12 months') }
		];
	}

	/** Der Filterzustand. Er lebt hier, nicht im DOM. */
	var suchFilter = { kind: '', days: 0, person: '', sharedOnly: false };

	function suchChip(text, gedrueckt) {
		// Zwei Klassen: die Form kommt von .oco-chip, die Masse des
		// Filterchips (34 hoch, Rahmen, groesseres Trefferfeld) von
		// .oco-chip--filter. Der Statuschip des Entwurfs ist 24 hoch und
		// traegt keinen Rahmen - beides darf sich nicht vermischen.
		var knopf = el('button', 'oco-chip oco-chip--filter', text);
		knopf.type = 'button';
		knopf.setAttribute('aria-pressed', gedrueckt ? 'true' : 'false');
		if (gedrueckt) {
			knopf.classList.add('oco-chip--on');
		}
		return knopf;
	}

	function suchGruppe(name) {
		var gruppe = el('div', 'oco-chip-group');
		gruppe.setAttribute('role', 'group');
		gruppe.setAttribute('aria-label', name);
		return gruppe;
	}

	/**
	 * Uebernimmt den Zustand in die Suche.
	 *
	 * Die Filter gehen an den Server, nicht an die geladene Liste: der Server
	 * schneidet die Treffer auf eine Seite, und wer danach filtert, filtert auf
	 * einem Ausschnitt - "Bilder" faende dann nur die Bilder unter den ersten
	 * dreissig Treffern.
	 */
	function suchFilterAnwenden() {
		if (!OC.Search || typeof OC.Search.setSearchFilters !== 'function') {
			return;
		}
		OC.Search.setSearchFilters({
			kind: suchFilter.kind,
			days: suchFilter.days,
			person: suchFilter.person,
			sharedOnly: suchFilter.sharedOnly
		});
		// Die geladene Ordnerliste filtert sich ueber den App-Filter
		// (apps/files/js/search.js -> FileList.setFilter). Den ruft
		// core/search/js/search.js nur im keyup-Zweig und nur bei
		// geaendertem Text - ein Chipwechsel bei gleichem Text erreichte die
		// Liste nie. Deshalb hier ausdruecklich mit dem aktuellen Text; die
		// Kriterien holt sich der Filter selbst aus OC.Search.getSearchFilters.
		var feld = document.getElementById('searchbox');
		if (feld && feld.value && typeof OC.Search.hasFilter === 'function'
			&& OC.Search.hasFilter('files')) {
			OC.Search.getFilter('files')(feld.value);
		}
	}

	/** Zeigt an, ob ueberhaupt etwas eingeschraenkt ist. */
	function suchFilterAktiv() {
		return suchFilter.kind !== '' || suchFilter.days !== 0
			|| suchFilter.person !== '' || suchFilter.sharedOnly;
	}

	/**
	 * Die Dauer als Zahl in der Sprache der Oberflaeche.
	 *
	 * Die Sprache kommt aus OC.getLocale(); das liest das lang-Attribut am
	 * html-Element. Eine Funktion OC.getLanguage gibt es im Kern nicht - eine
	 * erste Fassung fragte danach, bekam undefined und fiel deshalb immer auf
	 * 'en' zurueck. Auf Deutsch stand dann "0.12 s" statt "0,12 s".
	 *
	 * toLocaleString will ein BCP-47-Kennzeichen; ownCloud fuehrt Sprachen
	 * teils als 'de_DE'. Der Unterstrich loeste sonst einen RangeError aus -
	 * und der risse die ganze Trefferzeile mit.
	 */
	function sekunden(millisekunden) {
		var wert = (millisekunden || 0) / 1000;
		try {
			var sprache = 'en';
			if (OC.getLocale && OC.getLocale()) {
				sprache = OC.getLocale();
			} else if (document.documentElement.lang) {
				sprache = document.documentElement.lang;
			}
			return wert.toLocaleString(String(sprache).replace('_', '-'), {
				minimumFractionDigits: 2, maximumFractionDigits: 2
			});
		} catch (e) {
			return wert.toFixed(2);
		}
	}

	S.searchFilters = function () {
		var ergebnisse = document.getElementById('searchresults');
		if (!ergebnisse || !ergebnisse.parentNode) {
			return;
		}

		// Die erweiterte Antwort (Trefferzahl, Dauer, Personen) wird auch ohne
		// gesetzten Chip gebraucht - die Zahl steht im Entwurf neben dem
		// Suchfeld.
		if (OC.Search && typeof OC.Search.enableMetadata === 'function'
			&& !ergebnisse.__ocoSuchMeta) {
			ergebnisse.__ocoSuchMeta = true;
			OC.Search.enableMetadata();
			$(ergebnisse).on('oco:suchmeta', function (ereignis, meta) {
				suchMetaZeigen(meta);
			});
		}

		if (ergebnisse.__ocoSuchLeiste) {
			suchLeisteSichtbarkeit();
			return;
		}
		ergebnisse.__ocoSuchLeiste = true;

		var leiste = el('div', 'oco-search-filters');
		leiste.setAttribute('role', 'group');
		leiste.setAttribute('aria-label', t('core', 'Refine search'));

		// Art
		var gruppeArt = suchGruppe(t('core', 'Type'));
		suchArten().forEach(function (eintrag) {
			var knopf = suchChip(eintrag.text, suchFilter.kind === eintrag.wert);
			knopf.addEventListener('click', function () {
				suchFilter.kind = eintrag.wert;
				suchLeisteZeichnen();
				suchFilterAnwenden();
			});
			gruppeArt.appendChild(knopf);
		});
		leiste.appendChild(gruppeArt);

		// Der Zeilenumbruch der Leiste: Art oben, Zeitraum und der Rest
		// darunter. Er trägt nichts vor und ist deshalb aria-hidden - allein
		// die Breite von 100 Prozent (im Blatt) bricht die Zeile.
		//
		// Ein span und kein div: die Gruppen sind divs, und wer sie mit
		// nth-of-type ansprechen will, zählte ein weiteres div mit.
		var umbruch = el('span', 'oco-search-umbruch');
		umbruch.setAttribute('aria-hidden', 'true');
		leiste.appendChild(umbruch);

		// Zeitraum
		var gruppeZeit = suchGruppe(t('core', 'Time'));
		suchZeiten().forEach(function (eintrag) {
			var knopf = suchChip(eintrag.text, suchFilter.days === eintrag.wert);
			knopf.addEventListener('click', function () {
				suchFilter.days = eintrag.wert;
				suchLeisteZeichnen();
				suchFilterAnwenden();
			});
			gruppeZeit.appendChild(knopf);
		});
		leiste.appendChild(gruppeZeit);

		// Person - wird erst aus der Antwort gefuellt, deshalb nur der Rahmen.
		var gruppePerson = suchGruppe(t('core', 'Person'));
		gruppePerson.classList.add('oco-chip-group--people');
		gruppePerson.hidden = true;
		leiste.appendChild(gruppePerson);

		// Nur Freigaben
		var gruppeFreigaben = suchGruppe(t('core', 'Shared'));
		var schalter = suchChip(t('core', 'Shared only'), suchFilter.sharedOnly);
		schalter.classList.add('oco-chip--toggle');
		schalter.addEventListener('click', function () {
			suchFilter.sharedOnly = !suchFilter.sharedOnly;
			suchLeisteZeichnen();
			suchFilterAnwenden();
		});
		gruppeFreigaben.appendChild(schalter);
		leiste.appendChild(gruppeFreigaben);

		// Zuruecksetzen - nur sichtbar, wenn es etwas zurueckzunehmen gibt.
		var zurueck = el('button', 'oco-chip oco-chip--filter oco-chip--reset',
			t('core', 'Reset filters'));
		zurueck.type = 'button';
		zurueck.hidden = true;
		zurueck.addEventListener('click', function () {
			suchFilter = { kind: '', days: 0, person: '', sharedOnly: false };
			// Dieser Knopf versteckt sich mit dem Klick selbst - es gibt nichts
			// mehr zurueckzunehmen. Wer ihn per Tastatur bedient hat, verlor
			// damit den Fokus an <body> und begann die Tab-Reihenfolge von
			// vorn. Der Fokus geht deshalb auf den Chip, der jetzt gilt.
			var alle = leiste.querySelector('.oco-chip-group .oco-chip');
			suchLeisteZeichnen();
			if (alle) {
				alle.focus();
			}
			suchFilterAnwenden();
		});
		leiste.appendChild(zurueck);

		// Die Dauer: "gefunden in 0,12 s". Sie steht hier und nicht in der
		// Statuszeile - dort loeste sie eine zweite Ansage aus.
		var dauer = el('span', 'oco-search-dauer');
		leiste.appendChild(dauer);

		// Einhängen VOR der Dateiliste, nicht vor der Trefferkarte: die Karte
		// steht seit dem Umbau des Rasters UNTER der Liste (Filterleiste,
		// Liste, Treffer). Stünde die Leiste im DOM erst vor der Karte, liefe
		// der Tabweg gegen die Sichtreihenfolge - erst die Liste, dann die
		// Chips darüber. Gibt es keine Ansicht (andere App), bleibt es beim
		// alten Platz.
		var ansicht = null;
		var kinder = ergebnisse.parentNode.children;
		for (var k = 0; k < kinder.length; k++) {
			if (kinder[k].id === 'app-content-view') {
				ansicht = kinder[k];
				break;
			}
		}
		ergebnisse.parentNode.insertBefore(leiste, ansicht || ergebnisse);
		ergebnisse.__ocoLeiste = leiste;
		suchLeisteSichtbarkeit();

		// Die Leiste gehoert zur Trefferliste: sie erscheint und verschwindet
		// mit ihr. Die Suche schaltet #searchresults ueber die Klasse 'hidden'.
		beobachteEinmal(ergebnisse, '__ocoSuchWatch', suchLeisteSichtbarkeit, {
			attributes: true, attributeFilter: ['class']
		});
	};

	/** Zeichnet die Chips nach dem Zustand neu (gedrueckt/nicht gedrueckt). */
	function suchLeisteZeichnen() {
		var ergebnisse = document.getElementById('searchresults');
		var leiste = ergebnisse && ergebnisse.__ocoLeiste;
		if (!leiste) {
			return;
		}
		var gruppen = leiste.querySelectorAll('.oco-chip-group');
		[
			{ gruppe: gruppen[0], liste: suchArten(), ist: suchFilter.kind },
			{ gruppe: gruppen[1], liste: suchZeiten(), ist: suchFilter.days }
		].forEach(function (satz) {
			if (!satz.gruppe) {
				return;
			}
			var knoepfe = satz.gruppe.querySelectorAll('.oco-chip');
			for (var i = 0; i < knoepfe.length && i < satz.liste.length; i++) {
				var an = satz.liste[i].wert === satz.ist;
				knoepfe[i].setAttribute('aria-pressed', an ? 'true' : 'false');
				knoepfe[i].classList.toggle('oco-chip--on', an);
			}
		});

		var schalter = leiste.querySelector('.oco-chip--toggle');
		if (schalter) {
			schalter.setAttribute('aria-pressed', suchFilter.sharedOnly ? 'true' : 'false');
			schalter.classList.toggle('oco-chip--on', suchFilter.sharedOnly);
		}

		var personen = leiste.querySelectorAll('.oco-chip-group--people .oco-chip');
		for (var p = 0; p < personen.length; p++) {
			var anPerson = personen[p].getAttribute('data-uid') === suchFilter.person;
			personen[p].setAttribute('aria-pressed', anPerson ? 'true' : 'false');
			personen[p].classList.toggle('oco-chip--on', anPerson);
		}

		var zurueck = leiste.querySelector('.oco-chip--reset');
		if (zurueck) {
			zurueck.hidden = !suchFilterAktiv();
		}
	}

	/** Die Leiste erscheint und verschwindet mit der Trefferliste. */
	function suchLeisteSichtbarkeit() {
		var ergebnisse = document.getElementById('searchresults');
		var leiste = ergebnisse && ergebnisse.__ocoLeiste;
		if (!leiste) {
			return;
		}
		var zu = ergebnisse.classList.contains('hidden');
		// Escape schliesst die Trefferliste von ueberall her (search.js hoert
		// am Dokument). Lag der Fokus dabei auf einem Chip, verschwaende er mit
		// der Leiste - der Fokus geht deshalb vorher ins Suchfeld, wo der
		// naechste Schritt ohnehin stattfindet.
		if (zu && !leiste.hidden && leiste.contains(document.activeElement)) {
			var feld = document.getElementById('searchbox');
			if (feld) {
				feld.focus();
			} else {
				document.activeElement.blur();
			}
		}
		leiste.hidden = zu;
	}

	/**
	 * Dauer und Personenchips aus der Antwort.
	 *
	 * Die Dauer steht neben der Filterleiste, nicht in '#status'. Das ist die
	 * Live-Region der Trefferliste: der Kern schreibt dort die Trefferzahl,
	 * und wer sie danach ergaenzt, loest eine zweite Ansage aus - dieselbe
	 * Information zweimal, die zweite mitten in der ersten. Die Zahl bleibt
	 * damit beim Kern, die Dauer steht daneben.
	 */
	function suchMetaZeigen(meta) {
		if (!meta) {
			return;
		}
		var ergebnisse = document.getElementById('searchresults');
		var leiste = ergebnisse && ergebnisse.__ocoLeiste;
		var feld = leiste && leiste.querySelector('.oco-search-dauer');
		// Die gezeichneten Zeilen, nicht die Zahl aus der Antwort: die Liste
		// laesst Treffer aus, die im gerade geoeffneten Ordner stehen (sie
		// stehen dort ja schon). Bei ausschliesslich eigenen Treffern waere die
		// Serverzahl eine Angabe ueber eine leere Liste.
		var gezeichnet = ergebnisse
			? ergebnisse.querySelectorAll('tr.result').length : 0;

		if (feld) {
			feld.textContent = gezeichnet > 0
				? t('core', 'found in {seconds} s', { seconds: sekunden(meta.duration) })
				: '';
		}

		suchPersonenZeichnen(meta.people || [], meta.peopleTotal || 0);
		suchLeisteZeichnen();
	}

	/**
	 * Baut die Personenchips aus der Antwort.
	 *
	 * Der Server liefert die Liste nur, wenn mehr als eine Person vorkommt -
	 * ein Filter, der nichts einschraenken kann, ist kein Filter.
	 */
	function suchPersonenZeichnen(personen, gesamt) {
		var ergebnisse = document.getElementById('searchresults');
		var leiste = ergebnisse && ergebnisse.__ocoLeiste;
		var gruppe = leiste && leiste.querySelector('.oco-chip-group--people');
		if (!gruppe) {
			return;
		}

		// Eine gewaehlte Person, die in der neuen Antwort nicht mehr vorkommt,
		// bleibt in der Leiste stehen: sonst waere der aktive Filter unsichtbar
		// und nur ueber "Zuruecksetzen" wieder loszuwerden.
		var liste = personen.slice();
		var schonDa = false;
		for (var k = 0; k < liste.length; k++) {
			if (liste[k].uid === suchFilter.person) {
				schonDa = true;
			}
		}
		if (suchFilter.person !== '' && !schonDa) {
			liste.push({ uid: suchFilter.person, name: suchFilter.person, count: 0 });
		}

		// Neu gebaut wird nur, wenn sich die Namen tatsaechlich geaendert
		// haben. Vorher wurde die Gruppe bei jeder Antwort geleert und neu
		// gefuellt - wer per Tastatur auf einem Personenchip stand, verlor mit
		// dem Klick den Fokus an <body>, weil sein Knopf mitsamt der Gruppe
		// verschwand. Die Zustaende (gedrueckt/nicht) setzt suchLeisteZeichnen.
		var kennung = liste.map(function (e) { return e.uid; }).join('|')
			+ '#' + (gesamt || liste.length);
		if (gruppe.__ocoKennung === kennung) {
			gruppe.hidden = liste.length === 0;
			return;
		}

		// Wird doch neu gebaut, merkt sich der Lauf den Fokus und setzt ihn
		// auf denselben Chip zurueck.
		var hatteFokus = gruppe.contains(document.activeElement)
			? (document.activeElement.getAttribute('data-uid') || '') : null;

		gruppe.__ocoKennung = kennung;
		gruppe.hidden = liste.length === 0;
		while (gruppe.firstChild) {
			gruppe.removeChild(gruppe.firstChild);
		}
		if (liste.length === 0) {
			return;
		}

		var alle = suchChip(t('core', 'Anyone'), suchFilter.person === '');
		alle.setAttribute('data-uid', '');
		alle.addEventListener('click', function () {
			suchFilter.person = '';
			suchLeisteZeichnen();
			suchFilterAnwenden();
		});
		gruppe.appendChild(alle);

		liste.forEach(function (eintrag) {
			var name = eintrag.self ? t('core', 'My files') : eintrag.name;
			var knopf = suchChip(name, suchFilter.person === eintrag.uid);
			knopf.setAttribute('data-uid', eintrag.uid);
			knopf.addEventListener('click', function () {
				suchFilter.person = eintrag.uid;
				suchLeisteZeichnen();
				suchFilterAnwenden();
			});
			gruppe.appendChild(knopf);
		});

		// Der Server kappt die Liste nach Haeufigkeit. Wie viele nicht
		// dastehen, steht daneben - ein stiller Rest waere schlimmer als ein
		// langer Text.
		if (gesamt && gesamt > liste.length) {
			gruppe.appendChild(el('span', 'oco-chip-rest',
				t('core', '{count} more', { count: gesamt - liste.length })));
		}

		// Der Vergleich in der Schleife statt eines zusammengebauten
		// Attributselektors: eine Kennung aus einem fremden Backend (LDAP,
		// OIDC, SAML, Gäste) darf ein Anführungszeichen oder einen
		// Rückwärtsstrich enthalten, und querySelector wirft daran einen
		// SyntaxError. CSS.escape wäre hier der falsche Ausweg - der Chip
		// "Beliebige" trägt data-uid="", und [data-uid=] wirft ebenfalls.
		if (hatteFokus !== null) {
			var kinder = gruppe.children;
			for (var m = 0; m < kinder.length; m++) {
				if (kinder[m].getAttribute('data-uid') === hatteFokus) {
					kinder[m].focus();
					break;
				}
			}
		}
	}

	/**
	 * Aktiver Eintrag der Einstellungs-Unternavigation im Blick.
	 *
	 * Schmal steht die Unternavigation als Rollkasten über dem Inhalt
	 * (core/css/mobile.css). Gemessen bei 390: der Kasten endete bei y 402,
	 * der aktive Eintrag „Allgemein" lag bei y 556 - wer eine
	 * Verwaltungsseite öffnete, sah ihn nicht. Gerollt wird nur der Kasten
	 * selbst (scrollTop), nicht die Seite, wie es scrollIntoView täte.
	 */
	S.settingsNavAktiv = function () {
		if (document.body.id !== 'body-settings') {
			return;
		}
		var nav = document.getElementById('app-navigation');
		var aktiv = nav && nav.querySelector('a[aria-current="page"]');
		if (!aktiv) {
			return;
		}
		// Es rollt die Liste in der Navigation, nicht die Navigation selbst:
		// den nächsten rollenden Vorfahren bis einschließlich nav suchen.
		var rolle = aktiv.parentElement;
		while (rolle && rolle !== nav.parentElement) {
			var oy = window.getComputedStyle(rolle).overflowY;
			if ((oy === 'auto' || oy === 'scroll') && rolle.scrollHeight > rolle.clientHeight) {
				break;
			}
			rolle = rolle.parentElement;
		}
		if (!rolle || rolle === nav.parentElement) {
			return;
		}
		var kasten = rolle.getBoundingClientRect();
		var eintrag = aktiv.getBoundingClientRect();
		if (eintrag.top >= kasten.top && eintrag.bottom <= kasten.bottom) {
			return;
		}
		rolle.scrollTop += eintrag.top - kasten.top - (kasten.height - eintrag.height) / 2;
	};

	/* ======================================================================
	 * 7. Start
	 * ==================================================================== */

	function start() {
		if (!document.body.classList.contains('oco-shell')) {
			return;
		}
		S.previewGuard();
		S.listHead();
		S.tableSemantics();
		S.menuButtons();
		S.rowActionNames();
		S.quotaBarAria();
		S.hiddenUploadTabstop();
		S.rowIcons();
		S.teilenSymbol();
		S.zeilenmenueLage();
		S.selectBar();
		S.emptyState();
		S.dropZone();
		S.uploadPanel();
		S.shareRights();
		S.linkCard();
		S.avatarHochladenTaste();
		S.userTable();
		S.settingsNavNamen();
		S.settingsNavAktiv();
		S.confirmDelete();
		S.confirmTrashDelete();
		S.trashNotice();
		S.trashEmpty();
		S.verbundKennung();
		S.searchFilters();
		S.sessionList();
		S.watchDetailPanel();
		S.nameForeignControls();
	}

	// Alle lebenden Dateilisten (je Ansicht eine eigene mit eigener Detailleiste).
	var dateiListen = [];

	// Die Liste der laufenden Ansicht: Papierkorb, Favoriten, Freigaben,
	// Schlagworte und "Alle Dateien" haben je eine eigene, und nur die
	// sichtbare zählt. OCA.Files.App.fileList gibt es nur in "Alle Dateien".
	S.laufendeListe = function () {
		var sichtbar = null;
		for (var i = dateiListen.length - 1; i >= 0; i--) {
			var wurzel = dateiListen[i].$el && dateiListen[i].$el[0];
			if (wurzel && document.body.contains(wurzel) && wurzel.offsetParent !== null) {
				sichtbar = dateiListen[i];
				break;
			}
		}
		return sichtbar
			|| (window.OCA && OCA.Trashbin && OCA.Trashbin.App && OCA.Trashbin.App.fileList
				&& document.querySelector('#app-content-trashbin:not(.hidden)')
				? OCA.Trashbin.App.fileList : null)
			|| (window.OCA && OCA.Files && OCA.Files.App && OCA.Files.App.fileList)
			|| null;
	};

	// Die Liste, zu der eine Detailleiste gehört; Rückfall: die Liste von
	// "Alle Dateien".
	S.aktiveListe = function (panel) {
		for (var i = 0; i < dateiListen.length; i++) {
			var dv = dateiListen[i]._detailsView;
			if (panel && dv && dv.$el && dv.$el[0] === panel) {
				return dateiListen[i];
			}
		}
		return S.laufendeListe();
	};

	// Jede Dateiliste meldet sich beim Anlegen an diesem Haken: so bekommen
	// auch Favoriten und Schlagworte die Löschrückfrage, nicht nur die Liste
	// von "Alle Dateien" (OCA.Files.App.fileList gibt es nur dort).
	if (window.OC && OC.Plugins) {
		OC.Plugins.register('OCA.Files.FileList', {
			attach: function (liste) {
				dateiListen.push(liste);
				// Verlangt der Aufrufer einen Reiter (Kommentare, Sperre,
				// Versionen, ?details=), gilt der und nicht die Erstwahl.
				var zeigeLeiste = liste.showDetailsView;
				if (typeof zeigeLeiste === 'function') {
					liste.showDetailsView = function (name, reiter) {
						if (reiter && this._detailsView && this._detailsView.$el) {
							this._detailsView.$el[0].__ocoErstwahl = true;
						}
						return zeigeLeiste.apply(this, arguments);
					};
				}
				if (document.body && document.body.classList.contains('oco-shell')) {
					S.confirmDelete(liste);
				}
			},
			detach: function (liste) {
				var pos = dateiListen.indexOf(liste);
				if (pos !== -1) {
					dateiListen.splice(pos, 1);
				}
			}
		});
	}

	$(document).ready(function () {
		// Die Dateien-App baut ihre Liste nach dem Laden zusammen. Einmal
		// sofort, danach auf Aenderungen am Inhalt.
		start();
		var inhalt = document.getElementById('content');
		if (!inhalt || typeof MutationObserver === 'undefined') {
			return;
		}
		var laeuft = false;
		new MutationObserver(function () {
			if (laeuft) {
				return;
			}
			laeuft = true;
			window.setTimeout(function () {
				laeuft = false;
				start();
			}, 120);
		}).observe(inhalt, { childList: true, subtree: true });

		// Ob angelegt werden darf, wechselt als KLASSE an .creatable - eine
		// Attributänderung, die der Beobachter oben (childList) nicht sieht.
		// Die Schale meldet sie, und sie tut es mit EINEM Beobachter für alle
		// Abnehmer. Daran hängen der Zieh-Hinweis und die Knöpfe im
		// Leerzustand; die Ziehfläche liest den Zustand bei jedem Zug selbst.
		if (window.OCO && typeof OCO.beiAnlegeWechsel === 'function') {
			OCO.beiAnlegeWechsel(function () {
				S.listHead();
				S.emptyState();
			});
		}
	});

	window.OCOScreens = S;
}());
