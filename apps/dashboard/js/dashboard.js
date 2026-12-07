/**
 * Start-Ansicht.
 *
 * Zwei Aufgaben:
 *  1. Die Begruessung in die Kopfleiste schreiben. Die Tageszeit muss die des
 *     Betrachters sein - deshalb hier und nicht auf dem Server.
 *  2. Die Aktivitaetsspalte nachladen. Erste Wahl ist die Activity-App; fehlt
 *     sie, liefert die App selbst einen Ersatz aus Dateien und Freigaben.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
(function () {
	'use strict';

	/** Die Avatarpalette des Entwurfs, zyklisch vergeben. */
	var PALETTE = [
		{ bg: 'var(--oco-avatar-1-bg)', fg: 'var(--oco-avatar-1-fg)' },
		{ bg: 'var(--oco-avatar-2-bg)', fg: 'var(--oco-avatar-2-fg)' },
		{ bg: 'var(--oco-avatar-3-bg)', fg: 'var(--oco-avatar-3-fg)' },
		{ bg: 'var(--oco-avatar-4-bg)', fg: 'var(--oco-avatar-4-fg)' }
	];

	function initialen(name) {
		var teile = String(name || '').trim().split(/[\s._-]+/).filter(Boolean);
		if (!teile.length) {
			return '?';
		}
		if (teile.length === 1) {
			return teile[0].substr(0, 2).toUpperCase();
		}
		return (teile[0][0] + teile[teile.length - 1][0]).toUpperCase();
	}

	/** Summe der Zeichen entscheidet die Farbe - gleicher Name, gleiche Farbe. */
	function farbe(name) {
		var summe = 0;
		var text = String(name || '');
		for (var i = 0; i < text.length; i++) {
			summe += text.charCodeAt(i);
		}
		return PALETTE[summe % PALETTE.length];
	}

	function begruessung() {
		var stunde = new Date().getHours();
		if (stunde < 11) {
			return t('dashboard', 'Good morning');
		}
		if (stunde < 18) {
			return t('dashboard', 'Hello');
		}
		return t('dashboard', 'Good evening');
	}

	function titelSetzen(vorname) {
		var titel = document.querySelector('#header .oco-title');
		if (!titel) {
			return;
		}
		titel.textContent = vorname
			? begruessung() + ', ' + vorname
			: begruessung();
		// Der Titel weicht sonst der Brotkrume - hier gibt es keine.
		document.body.classList.remove('oco-has-breadcrumb');
	}

	/** Zeitstempel als "vor 3 Stunden". OC.Util bringt das schon mit. */
	function wann(stempel) {
		if (window.OC && OC.Util && OC.Util.relativeModifiedDate) {
			return OC.Util.relativeModifiedDate(stempel * 1000);
		}
		return new Date(stempel * 1000).toLocaleString();
	}

	function eintragZeichnen(eintrag) {
		var zeile = document.createElement('div');
		zeile.className = 'oco-activity-item';

		var wer = eintrag.who || eintrag.user || eintrag.affecteduser || '';
		var av = document.createElement('span');
		av.className = 'oco-activity-avatar';
		var f = farbe(wer);
		av.style.background = f.bg;
		av.style.color = f.fg;
		av.textContent = initialen(wer);
		zeile.appendChild(av);

		var text = document.createElement('div');
		text.className = 'oco-activity-body';

		// Mit Ziel wird der Satz zum Verweis auf die Datei (IA 1.8).
		var satz = document.createElement(eintrag.link ? 'a' : 'div');
		satz.className = 'oco-activity-text';
		if (eintrag.link) {
			satz.href = eintrag.link;
		}
		satz.textContent = eintrag.text || '';
		text.appendChild(satz);

		var zeit = document.createElement('div');
		zeit.className = 'oco-activity-when';
		zeit.textContent = wann(eintrag.stamp);
		text.appendChild(zeit);

		zeile.appendChild(text);
		return zeile;
	}

	function stromZeichnen(behaelter, eintraege) {
		behaelter.textContent = '';
		if (!eintraege || !eintraege.length) {
			var leer = document.createElement('p');
			leer.className = 'oco-dash-empty';
			leer.textContent = t('dashboard', 'No activity yet');
			behaelter.appendChild(leer);
			return;
		}
		eintraege.forEach(function (e) {
			behaelter.appendChild(eintragZeichnen(e));
		});
	}

	/**
	 * Der Satz eines Eintrags als reiner Text.
	 *
	 * In der v2-Schnittstelle der Activity-App ist "subject" nur die Kennung
	 * des Ereignisses ("deleted_self", "restored_self"); auf der Startseite
	 * standen genau diese Kennungen. Den übersetzten Satz trägt
	 * "subject_prepared", mit Platzhaltern für Dateien, Personen und Listen.
	 * Aufgelöst wird wie im PlainTextParser der Activity-App (die v1-
	 * Schnittstelle liefert so ihr "subject"). Am Ende werden HTML-Entitäten
	 * dekodiert und übrige Auszeichnung verworfen - der Satz landet als
	 * textContent im Dokument, nie als HTML.
	 */
	function klartext(vorbereitet) {
		var ausParameter = function (s) {
			return s
				.replace(/<parameter>([\s\S]*?)<\/parameter>/g, '$1')
				.replace(/<user display-name="([\s\S]*?)">[\s\S]*?<\/user>/g, '$1')
				.replace(/<federated-cloud-id display-name="([\s\S]*?)" user="[\s\S]*?" server="[\s\S]*?">[\s\S]*?<\/federated-cloud-id>/g, '$1')
				.replace(/<file link="[\s\S]*?" id="[\s\S]*?">([\s\S]*?)<\/file>/g, '$1');
		};
		var satz = String(vorbereitet || '').replace(/<collection>([\s\S]*?)<\/collection>/g, function (ganz, inhalt) {
			var teile = inhalt.match(/<(parameter|user|federated-cloud-id|file)\b[\s\S]*?<\/\1>/g) || [inhalt];
			teile = teile.map(ausParameter);
			if (teile.length === 1) {
				return teile[0];
			}
			var letzter = teile.pop();
			return t('dashboard', '{first} and {last}', { first: teile.join(', '), last: letzter }, null, { escape: false });
		});
		satz = ausParameter(satz);
		if (window.DOMParser) {
			satz = new DOMParser().parseFromString(satz, 'text/html').documentElement.textContent || '';
		}
		return satz;
	}

	/**
	 * Die Activity-App liefert je Eintrag den Satz (subject_prepared, siehe
	 * klartext) und den Zeitpunkt als ISO-Zeichenkette. Beides wird auf unsere
	 * Form gebracht.
	 *
	 * Die Antwort kommt je nach Fassung als blanke Liste oder in einer
	 * OCS-Huelle - beides wird angenommen.
	 */
	/**
	 * Das Ziel eines Eintrags: der Verweis an der Datei im Satz (springt zur
	 * markierten Zeile), sonst der Verweis des Eintrags. Nur Adressen dieser
	 * Instanz - ein fremdes Ziel wird kein Verweis.
	 */
	function dateiZiel(e) {
		var treffer = /<file link="([^"]*)"/.exec(String(e.subject_prepared || ''));
		var roh = treffer ? treffer[1] : (e.link || '');
		if (!roh) {
			return '';
		}
		try {
			var ziel = new URL(new DOMParser().parseFromString(roh, 'text/html').documentElement.textContent, window.location.href);
			return ziel.origin === window.location.origin ? ziel.href : '';
		} catch (fehler) {
			return '';
		}
	}

	function ausActivityApp(daten) {
		var roh = [];
		if (daten && daten.ocs && daten.ocs.data) {
			roh = daten.ocs.data;
		} else if (Array.isArray(daten)) {
			roh = daten;
		} else if (daten && Array.isArray(daten.data)) {
			roh = daten.data;
		}
		// Einträge zum Stammordner („/ wurde erstellt“ beim ersten Anmelden)
		// sagen nichts und lasen sich wie ein Fehler - sie entfallen.
		return roh.filter(function (e) {
			return !(e.object_type === 'files' && (!e.object_name || e.object_name === '/'));
		}).map(function (e) {
			return {
				text: e.subject_prepared ? klartext(e.subject_prepared) : (e.subject || ''),
				link: dateiZiel(e),
				who: e.user || e.affecteduser || '',
				stamp: e.datetime ? Math.round(new Date(e.datetime).getTime() / 1000) : 0
			};
		});
	}

	function aktivitaetLaden(wurzel) {
		var behaelter = wurzel.querySelector('.oco-activity-list');
		if (!behaelter) {
			return;
		}
		var hatApp = wurzel.getAttribute('data-has-activity') === '1';

		// Ein gescheiterter Abruf ist kein leerer Strom: vorher stand dann
		// „Bislang keine Aktivitäten“ da.
		var fehler = function () {
			behaelter.textContent = '';
			var satz = document.createElement('p');
			satz.className = 'oco-dash-empty';
			satz.textContent = t('dashboard', 'Activity could not be loaded.');
			var knopf = document.createElement('button');
			knopf.type = 'button';
			knopf.className = 'oco-activity-retry';
			knopf.textContent = t('dashboard', 'Try again');
			knopf.addEventListener('click', function () {
				behaelter.textContent = '';
				var laedt = document.createElement('p');
				laedt.className = 'oco-dash-empty';
				laedt.textContent = behaelter.getAttribute('data-loading') || '';
				behaelter.appendChild(laedt);
				// Der Knopf verschwindet - der Fokus geht an den Kopf der Spalte.
				var titel = document.getElementById('oco-activity-title');
				if (titel) {
					titel.setAttribute('tabindex', '-1');
					titel.focus();
				}
				aktivitaetLaden(wurzel);
			});
			behaelter.appendChild(satz);
			behaelter.appendChild(knopf);
		};

		var ersatz = function () {
			$.getJSON(OC.generateUrl('/apps/dashboard/api/activity'))
				.done(function (daten) { stromZeichnen(behaelter, daten.entries); })
				.fail(fehler);
		};

		if (!hatApp) {
			ersatz();
			return;
		}

		// Die Activity-App meldet ihre v2-Schnittstelle als gewoehnliche
		// App-Route an, nicht als OCS-Route (apps-external/activity/appinfo/
		// routes.php). Ueber /ocs/v2.php antwortet sie mit 500 "Invalid query".
		$.ajax({
			url: OC.generateUrl('/apps/activity/api/v2/activity'),
			data: { format: 'json', limit: 8 }
		}).done(function (daten) {
			var eintraege = ausActivityApp(daten);
			if (eintraege.length) {
				stromZeichnen(behaelter, eintraege);
			} else {
				ersatz();
			}
		}).fail(ersatz);
	}

	/**
	 * Macht eine Adresse fuer CSS-url("...") sicher.
	 *
	 * Frueher stand hier eine Positivliste erlaubter Zeichen, und wer sie nicht
	 * bestand, bekam gar keine Vorschau. Die Liste kannte die runden Klammern
	 * nicht - encodeURIComponent laesst sie aber stehen. Eine Datei
	 * "Foto (1).jpg" verlor damit ihre Vorschau, ohne dass es dafuer einen
	 * Grund gab. Gefaehrlich sind in url("...") nur das Anfuehrungszeichen und
	 * der umgekehrte Schraegstrich; beide werden kodiert.
	 *
	 * @param {String} url
	 * @return {String}
	 */
	function fuerCss(url) {
		return String(url).replace(/"/g, '%22').replace(/\\/g, '%5C');
	}

	/**
	 * Die Adresse der Vorschau einer Datei.
	 *
	 * Genau der Weg, den auch die Dateiliste geht (apps/files/js/filelist.js,
	 * generatePreviewUrl): der DAV-Endpunkt der eigenen Dateien mit
	 * preview=1. Hier stand frueher `/core/preview.png?file=...` - diese
	 * Route gibt es in keinem der beiden Baeume, der Server antwortete mit
	 * 302 auf die Startseite, und die Kachel blieb bei ihrem Platzhalter.
	 *
	 * Kodiert wird Pfadteil fuer Pfadteil: encodeURIComponent ueber den
	 * ganzen Pfad wuerde auch die Schraegstriche kodieren, und der Server
	 * suchte dann eine Datei mit Schraegstrichen im Namen.
	 *
	 * @param {String} pfad Pfad unterhalb des Benutzerordners, mit fuehrendem /
	 * @param {String} [stempel] Zeitpunkt der letzten Aenderung als Cache-Schluessel
	 * @param {Number} breite
	 * @param {Number} hoehe
	 * @param {Boolean} [fuellend] true: das Bild füllt die Fläche und wird dafür
	 *        beschnitten (Miniatur der Zeile); sonst passt es ganz hinein (Kachel)
	 * @return {String}
	 */
	function vorschauAdresse(pfad, stempel, breite, hoehe, fuellend) {
		var teile = pfad.split('/');
		var kodiert = [];
		for (var i = 0; i < teile.length; i++) {
			kodiert.push(encodeURIComponent(teile[i]));
		}
		// a=1 haelt das Seitenverhaeltnis; ohne mode passt das Bild ganz in
		// breite x hoehe, mit mode=cover fuellt es sie. forceIcon=0 liefert
		// lieber gar nichts als ein Typsymbol - der onload-Tausch unten laesst
		// dann den Platzhalter des Entwurfs stehen.
		return OC.linkToRemoteBase('dav') + '/files/'
			+ encodeURIComponent(OC.getCurrentUser().uid)
			+ kodiert.join('/')
			+ '?preview=1&x=' + breite + '&y=' + hoehe + '&a=1' + (fuellend ? '&mode=cover' : '') + '&forceIcon=0'
			// Der Zeitstempel wirkt wie das etag der Dateiliste: ohne ihn
			// zeigte die Startseite nach einer Aenderung bis zu 24 Stunden die
			// alte Vorschau (PreviewPlugin setzt Cache-Control auf einen Tag).
			+ (stempel ? '&c=' + encodeURIComponent(stempel) : '');
	}

	/**
	 * In welcher Größe die Vorschau einer Kachel geholt wird.
	 *
	 * Drei feste Stufen im Seitenverhältnis der Fläche (16:9, dashboard.css):
	 * der Server legt je Größe eine Vorschau ab, beliebige Maße würden seinen
	 * Zwischenspeicher füllen. Gewählt wird nach der Breite der Fläche mal der
	 * Pixeldichte (höchstens 2) - so bleibt ein Bildschirmfoto auch auf einem
	 * großen, dichten Bildschirm lesbar. Eine verborgene Fläche hat keine
	 * Breite und bekommt die kleinste Stufe.
	 *
	 * @param {Element} flaeche
	 * @return {Number[]} Breite und Höhe
	 */
	function kachelMass(flaeche) {
		var dichte = Math.min(window.devicePixelRatio || 1, 2);
		var bedarf = flaeche.getBoundingClientRect().width * dichte;
		var breite = bedarf <= 640 ? 640 : (bedarf <= 960 ? 960 : 1280);
		return [breite, breite * 9 / 16];
	}

	var vorschauMuster;
	var seitenMuster;

	/**
	 * Typen, an denen ein Vorschaudienst für Dokumente zu erkennen ist: PDF
	 * sowie Text, Tabelle und Präsentation von Microsoft und OpenDocument.
	 */
	var DOKUMENTPROBEN = [
		'application/pdf',
		'application/msword',
		'application/vnd.ms-excel',
		'application/vnd.ms-powerpoint',
		'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
		'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
		'application/vnd.openxmlformats-officedocument.presentationml.presentation',
		'application/vnd.oasis.opendocument.text',
		'application/vnd.oasis.opendocument.spreadsheet',
		'application/vnd.oasis.opendocument.presentation'
	];

	/**
	 * Die Vorschaudienste des Servers, einmal je Seitenaufruf aufbereitet:
	 * alle zusammen (vorschauMuster) und die für Dokumente (seitenMuster).
	 *
	 * Ein Dienst für Dokumente ist einer, der wenigstens einen der Typen aus
	 * DOKUMENTPROBEN abdeckt - der Dokumentenserver (ONLYOFFICE) meldet alle
	 * seine Formate in einem einzigen Muster, Text und CSV eingeschlossen. Der
	 * Textdienst des Kerns gehört nicht dazu: Er setzt die ersten Zeichen der
	 * ersten Zeilen riesig auf ein Quadrat - keine Vorschau (Sichtbefund
	 * 08.09. und 03.12.2026).
	 */
	function vorschauDienste() {
		if (vorschauMuster !== undefined) {
			return;
		}
		var kern = window.oc_appconfig && window.oc_appconfig.core;
		var dienste = (kern && kern.previewsEnabled && kern.enabledPreviewProviders) || [];
		vorschauMuster = null;
		seitenMuster = null;
		try {
			var seiten = dienste.filter(function (dienst) {
				var muster = new RegExp(dienst);
				return DOKUMENTPROBEN.some(function (typ) {
					return muster.test(typ);
				});
			});
			vorschauMuster = dienste.length ? new RegExp(dienste.join('|')) : null;
			seitenMuster = seiten.length ? new RegExp(seiten.join('|')) : null;
		} catch (fehler) {
			// Ein Muster, das der Browser nicht versteht (die Liste stammt aus
			// PHP): ohne Vorschauen weiter, statt die Startseite anzuhalten.
		}
	}

	/**
	 * Kann der Server für dieses Bild überhaupt eine Vorschau erzeugen?
	 *
	 * Dieselbe Prüfung wie lazyLoadPreview in apps/files/js/filelist.js:
	 * Vorschauen eingeschaltet und ein Vorschaudienst für den Typ aktiv. Ohne
	 * sie fragte die Startseite etwa für jedes SVG an (ab Werk ohne Dienst) -
	 * Antwort 404 und ein Konsolenfehler bei jedem Aufruf der Startseite.
	 *
	 * @param {String} mime
	 * @return {Boolean}
	 */
	function bildMitVorschau(mime) {
		vorschauDienste();
		return mime.indexOf('image/') === 0 && !!vorschauMuster && vorschauMuster.test(mime);
	}

	/**
	 * Liefert der Server die erste Seite dieses Dokuments als Bild (PDF,
	 * Text, Tabelle, Präsentation)? Nur mit einem Dienst für Dokumente, siehe
	 * vorschauDienste.
	 *
	 * @param {String} mime
	 * @return {Boolean}
	 */
	function seiteMitVorschau(mime) {
		vorschauDienste();
		return mime.indexOf('image/') !== 0 && !!seitenMuster && seitenMuster.test(mime);
	}

	/**
	 * Größe, in der die erste Seite eines Dokuments geholt wird: eine feste
	 * Stufe (der Server legt je Größe eine Vorschau ab), hoch genug für eine
	 * Seite im Hochformat in voller Breite der Kachel.
	 */
	var SEITENMASS = [640, 960];

	/**
	 * Dokumentseiten laden nacheinander, höchstens zwei zugleich: Ihre
	 * Vorschau entsteht beim ersten Mal auf dem Dokumentenserver und hält so
	 * lange - mit ONLYOFFICE bis zu 30 Sekunden je Datei - einen Prozess des
	 * Webservers fest. Bis zu zwölf Kacheln auf einmal sollen das nicht tun.
	 */
	var seitenSchlange = [];
	var seitenUnterwegs = 0;

	function seitenWeiter() {
		while (seitenUnterwegs < 2 && seitenSchlange.length) {
			seitenUnterwegs++;
			seitenSchlange.shift()(function () {
				seitenUnterwegs--;
				seitenWeiter();
			});
		}
	}

	/** Steht die Kachel gerade in der Reihe? Was nicht hineinpasst, blendet dashboard.css aus. */
	function kachelSichtbar(karte) {
		return karte.getClientRects().length > 0;
	}

	/**
	 * Echte Vorschauen in die Kacheln von „Zuletzt verwendet“.
	 *
	 * Bilder zeigen sich selbst, ganz und unbeschnitten. Dokumente zeigen ihre
	 * erste Seite, wo der Server sie liefert (seiteMitVorschau) - vorher stand
	 * dort nur ein kleines Typzeichen (Nutzerbefund 03.12.2026). Alles andere
	 * behält das Typzeichen. Geladen wird nur, was in der Reihe steht, je
	 * Kachel einmal; die Fläche wechselt erst, wenn das Bild da ist.
	 */
	function kachelvorschauenLaden(wurzel) {
		var karten = wurzel.querySelectorAll('.oco-dash-card[data-preview]');

		// Das Oeffnen der Kachel laeuft ueber die Dateiansicht - dafuer wird
		// die Media-Viewer-App nicht gebraucht. Die frueher hier stehende
		// Abfrage auf OC.appswebroots['files_mediaviewer'] hat ohne diese App
		// jede Kachel mit einem irrefuehrenden Installationshinweis statt der
		// Vorschau belegt.
		Array.prototype.forEach.call(karten, function (karte) {
			var pfad = karte.getAttribute('data-preview');
			var mime = karte.getAttribute('data-mime') || '';
			var dokument = seiteMitVorschau(mime);
			if (!pfad || !(dokument || bildMitVorschau(mime))) {
				return;
			}
			// Was nicht zu sehen ist - die verborgene Liste (Auswahl „Zuletzt
			// verwendet“/„Zuletzt geändert“) und Kacheln, die nicht in die
			// Reihe passen -, lädt erst, wenn es sich zeigt.
			var flaeche = karte.querySelector('.oco-dash-card-preview');
			if (!flaeche || !kachelSichtbar(karte) || karte.getAttribute('data-vorschau') === '1') {
				return;
			}
			karte.setAttribute('data-vorschau', '1');
			var mass = dokument ? SEITENMASS : kachelMass(flaeche);
			var url = fuerCss(vorschauAdresse(pfad, karte.getAttribute('data-mtime'), mass[0], mass[1]));
			// Schon geladen (die Kacheln wurden nach dem Hochladen oder bei der
			// Rückkehr auf die Seite neu gezeichnet): gleich zeigen, sonst
			// blitzte für einen Augenblick der Platzhalter auf.
			if (geladeneVorschauen[url]) {
				vorschauZeigen(flaeche, url, geladeneVorschauen[url]);
				return;
			}
			var laden = function (fertig) {
				// Inzwischen aus der Reihe genommen (startNachladen): nichts
				// mehr holen, die nächste Seite ist dran.
				if (!document.body.contains(flaeche)) {
					fertig();
					return;
				}
				var bild = new Image();
				bild.onload = function () {
					fertig();
					var art = 'bild';
					if (dokument) {
						// Ein Quadrat ist bei einer Textdatei keine Seite,
						// sondern das Schriftbild des Textdienstes im Kern (er
						// springt ein, wenn der Dokumentenserver nicht
						// antwortet): Typzeichen lassen.
						if (mime.indexOf('text/') === 0 && bild.naturalWidth === bild.naturalHeight) {
							return;
						}
						art = bild.naturalHeight > bild.naturalWidth ? 'seite' : 'blatt';
						if (seiteLeer(bild, art === 'seite')) {
							art = 'leer';
						}
					}
					geladeneVorschauen[url] = art;
					vorschauZeigen(flaeche, url, art);
				};
				bild.onerror = fertig;
				bild.src = url;
			};
			if (dokument) {
				seitenSchlange.push(laden);
				seitenWeiter();
			} else {
				laden(function () {});
			}
		});
	}

	function vorschauenLaden(wurzel) {
		kachelvorschauenLaden(wurzel);
		zeilenvorschauenLaden(wurzel);
	}

	/**
	 * Adressen, deren Bild in diesem Seitenaufruf schon geladen wurde, mit
	 * ihrer Art: 'bild', 'seite' (Dokument im Hochformat), 'blatt' (Dokument
	 * im Querformat, etwa eine Folie) oder 'leer' (Dokument, dessen
	 * sichtbarer Teil nichts zeigt).
	 */
	var geladeneVorschauen = {};

	/**
	 * Zeigt der Teil der Seite, der in der Kachel zu sehen wäre, nichts - eine
	 * leere Tabelle, ein leeres Dokument, Inhalt erst weiter unten?
	 *
	 * Dann sagt das Typzeichen mehr als eine weiße Fläche mit kleiner
	 * Plakette (Nutzerbild 03.12.2026: zwei leere Tabellen als weiße
	 * Kacheln). Geprüft wird ein verkleinertes Abbild des Ausschnitts:
	 * einfarbig heißt leer. Lässt sich das Bild nicht lesen, gilt es als
	 * nicht leer.
	 *
	 * @param {HTMLImageElement} bild
	 * @param {Boolean} hochkant true: zu sehen ist nur der Kopf der Seite
	 *        (volle Breite, 16:9 wie die Fläche), sonst das ganze Bild
	 * @return {Boolean}
	 */
	function seiteLeer(bild, hochkant) {
		try {
			var leinwand = document.createElement('canvas');
			leinwand.width = 160;
			leinwand.height = 90;
			var stift = leinwand.getContext('2d');
			var hoehe = hochkant ? Math.min(bild.naturalHeight, bild.naturalWidth * 9 / 16) : bild.naturalHeight;
			stift.imageSmoothingQuality = 'high';
			stift.drawImage(bild, 0, 0, bild.naturalWidth, hoehe, 0, 0, leinwand.width, leinwand.height);
			var punkte = stift.getImageData(0, 0, leinwand.width, leinwand.height).data;
			var tief = [255, 255, 255];
			var hoch = [0, 0, 0];
			for (var i = 0; i < punkte.length; i += 4) {
				for (var farbe = 0; farbe < 3; farbe++) {
					var wert = punkte[i + farbe];
					if (wert < tief[farbe]) {
						tief[farbe] = wert;
					}
					if (wert > hoch[farbe]) {
						hoch[farbe] = wert;
					}
				}
			}
			return hoch[0] - tief[0] < 8 && hoch[1] - tief[1] < 8 && hoch[2] - tief[2] < 8;
		} catch (fehler) {
			return false;
		}
	}

	/**
	 * Ein Bild und ein Dokument im Querformat stehen ganz in der Fläche. Eine
	 * Seite im Hochformat füllt die Breite und zeigt ihren Kopf - ganz
	 * eingepasst bliebe von ihr ein schmaler Streifen (dashboard.css). Eine
	 * leere Seite behält das Typzeichen.
	 */
	function vorschauZeigen(flaeche, url, art) {
		if (art === 'leer') {
			return;
		}
		flaeche.style.backgroundImage = 'url("' + url + '")';
		flaeche.classList.add('oco-has-preview');
		flaeche.classList.toggle('oco-dash-card-preview--dokument', art !== 'bild');
		flaeche.classList.toggle('oco-dash-card-preview--seite', art === 'seite');
	}

	/**
	 * Dieselbe Miniatur wie in der Dateiliste, auch in der Liste "Meine Dateien".
	 *
	 * Die Zeilen trugen bisher immer das Typsymbol. Fuer ein Bild sah dieselbe
	 * Datei damit auf der Startseite anders aus als unter "Alle Dateien" - dort
	 * zeigt apps/files/js/filelist.js die echte Vorschau. Geladen wird ueber
	 * denselben DAV-Weg wie bei den Kacheln, nur in Zeilengroesse; scheitert
	 * das Bild, bleibt das Typsymbol stehen.
	 */
	function zeilenvorschauenLaden(wurzel) {
		var zeilen = wurzel.querySelectorAll('.oco-table-row[data-mime]');
		Array.prototype.forEach.call(zeilen, function (zeile) {
			var mime = zeile.getAttribute('data-mime') || '';
			if (!bildMitVorschau(mime) || zeile.getAttribute('data-folder') === '1') {
				return;
			}
			var ordner = zeile.getAttribute('data-dir') || '/';
			var name = zeile.getAttribute('data-name') || '';
			if (!name) {
				return;
			}
			var pfad = (ordner === '/' ? '' : ordner) + '/' + name;
			var url = fuerCss(vorschauAdresse(pfad, zeile.getAttribute('data-mtime'), 64, 64, true));
			var symbol = zeile.querySelector('.oco-file-icon');
			if (!symbol) {
				return;
			}
			var zeigen = function () {
				geladeneVorschauen[url] = true;
				symbol.src = url;
				symbol.classList.add('oco-has-preview');
			};
			if (geladeneVorschauen[url]) {
				zeigen();
				return;
			}
			var bild = new Image();
			bild.onload = zeigen;
			bild.src = url;
		});
	}

	/* ======================================================================
	 * Zeilenmenü: Herunterladen und Teilen
	 *
	 * Beide Ziele stehen fertig im Markup (templates/index.php) - hier wird
	 * nur auf- und zugeklappt. Kein einziger neuer Serverweg: Herunterladen
	 * geht über WebDAV beziehungsweise apps/files/ajax/download.php, Teilen
	 * über die Freigabeleiste der Dateiansicht.
	 * ==================================================================== */

	/** Das eine offene Menü - mehr als eines gibt es nie. */
	var offenesMenue = null;

	function menueSchliessen(fokusZurueck) {
		if (!offenesMenue) {
			return;
		}
		var offen = offenesMenue;
		offenesMenue = null;
		offen.menue.setAttribute('hidden', 'hidden');
		offen.knopf.setAttribute('aria-expanded', 'false');
		// Der Fokus darf nicht auf <body> fallen, wenn das Menü unter ihm
		// verschwindet - er gehört zurück an den Knopf, der es geöffnet hat.
		if (fokusZurueck) {
			offen.knopf.focus();
		}
	}

	/**
	 * Legt das Menü an den Knopf.
	 *
	 * Rechtsbündig unter dem Knopf; passt es unten nicht mehr ins Fenster,
	 * klappt es darüber. Gemessen wird erst, wenn es sichtbar ist - vorher
	 * hat es keine Größe.
	 *
	 * Auf dem Telefon endet das Fenster an der Reiterleiste: sie liegt fest
	 * über dem unteren Rand und über dem Menü (z-index 2800 gegen 2100).
	 * Was dort hineinragte, war weder zu sehen noch zu treffen.
	 * getClientRects() ist leer, solange die Leiste display:none trägt.
	 */
	function menueLegen(knopf, menue) {
		var k = knopf.getBoundingClientRect();
		var m = menue.getBoundingClientRect();
		var rand = 8;
		var links = Math.max(rand, Math.min(k.right - m.width, window.innerWidth - m.width - rand));
		var oben = k.bottom + 4;
		var bottomLimit = window.innerHeight;
		var tabbar = document.querySelector('.oco-tabbar');
		if (tabbar && tabbar.getClientRects().length) {
			bottomLimit = Math.min(bottomLimit, tabbar.getBoundingClientRect().top);
		}
		if (oben + m.height > bottomLimit - rand) {
			oben = Math.max(rand, k.top - m.height - 4);
		}
		menue.style.left = Math.round(links) + 'px';
		menue.style.top = Math.round(oben) + 'px';
	}

	function menueOeffnen(knopf, menue) {
		menueSchliessen(false);
		// Der Kern führt genau ein Menü (Kopfleiste, Benutzermenü). Es
		// bleibt sonst neben diesem offen stehen.
		if (window.OC && OC.hideMenus) {
			OC.hideMenus();
		}
		menue.removeAttribute('hidden');
		knopf.setAttribute('aria-expanded', 'true');
		offenesMenue = { knopf: knopf, menue: menue };
		menueLegen(knopf, menue);
		var erster = menue.querySelector('.oco-row-action');
		if (erster) {
			// preventScroll: das Menü liegt fest im Fenster; ein Bildlauf des
			// Behälters würde es nur von seinem Knopf wegrücken.
			try {
				erster.focus({ preventScroll: true });
			} catch (e) {
				erster.focus();
			}
		}
	}

	/** Verdrahtet ein Zeilenmenü (gesetzt von zeilenmenues). */
	var menueVerdrahten = null;

	function zeilenmenues(wurzel) {
		var menues = wurzel.querySelectorAll('.oco-row-actions');
		if (!menues.length) {
			return;
		}

		wurzel.addEventListener('click', function (e) {
			var knopf = e.target.closest ? e.target.closest('.oco-row-menu') : null;
			if (!knopf) {
				return;
			}
			e.preventDefault();
			var menue = document.getElementById(knopf.getAttribute('aria-controls'));
			if (!menue) {
				return;
			}
			if (offenesMenue && offenesMenue.menue === menue) {
				menueSchliessen(true);
				return;
			}
			menueOeffnen(knopf, menue);
		});

		// Safari (macOS und iOS) fokussiert Links und Knöpfe beim Klicken nicht:
		// Beim Drücken fällt der Fokus vom Eintrag auf den Rumpf, und focusout
		// schlösse das Menü, bevor der Klick ankommt. Der Knopf öffnete das eben
		// geschlossene Menü dann wieder. Solange ein Zeiger im Menü oder an seinem
		// Knopf gedrückt ist, gilt der Fokusverlust darum nicht als Verlassen -
		// wer anderswo drückt, etwa auf die Glocke, verlässt es weiterhin.
		// In der Erfassungsphase, damit das Loslassen auch dann ankommt, wenn
		// ein Zuhörer darunter den Aufstieg stoppt.
		var gedrueckt = null;
		var zeigerDrauf = function (e) {
			gedrueckt = e.target;
		};
		var zeigerLos = function () {
			window.setTimeout(function () {
				gedrueckt = null;
			}, 0);
		};
		document.addEventListener('mousedown', zeigerDrauf, true);
		document.addEventListener('touchstart', zeigerDrauf, true);
		// dragend: Ein gezogener Verweis meldet kein mouseup mehr.
		['mouseup', 'touchend', 'touchcancel', 'dragend'].forEach(function (art) {
			document.addEventListener(art, zeigerLos, true);
		});

		// Verlässt der Fokus das Menü (Tabulator), schließt es - aber ohne
		// den Fokus zurückzuholen, sonst käme man nie hinaus.
		// Je Menü einmal: nach dem Hochladen kommen neue Zeilen samt Menüs
		// (startNachladen), deren Menüs hier nachträglich verdrahtet werden.
		menueVerdrahten = function (menue) {
			if (menue.__ocoVerdrahtet) {
				return;
			}
			menue.__ocoVerdrahtet = true;
			menue.addEventListener('focusout', function () {
				window.setTimeout(function () {
					if (!offenesMenue || offenesMenue.menue !== menue
						|| menue.contains(document.activeElement)) {
						return;
					}
					if (gedrueckt && (menue.contains(gedrueckt)
						|| offenesMenue.knopf.contains(gedrueckt))) {
						return;
					}
					menueSchliessen(false);
				}, 0);
			});

			// Nach der Wahl geht das Menü zu. Erst im nächsten Durchlauf:
			// während der Zustellung des Klicks das angeklickte Element zu
			// verstecken, kann den Verweis um seine Wirkung bringen.
			menue.addEventListener('click', function (e) {
				if (!e.target.closest || !e.target.closest('.oco-row-action')) {
					return;
				}
				window.setTimeout(function () {
					menueSchliessen(false);
				}, 0);
			});
		};
		Array.prototype.forEach.call(menues, menueVerdrahten);

		document.addEventListener('mousedown', function (e) {
			if (!offenesMenue || !e.target.closest) {
				return;
			}
			// Der öffnende Knopf ist ausgenommen: sonst schließt dieser
			// mousedown das Menü, und der unmittelbar folgende click liest
			// aria-expanded="false" und öffnet es sofort wieder — mit der
			// Maus wäre das Menü dann gar nicht mehr zuzuklappen.
			if (e.target.closest('.oco-row-actions')
				|| e.target.closest('.oco-row-menu')
				|| e.target.closest('[aria-haspopup="true"]')) {
				return;
			}
			menueSchliessen(false);
		});

		document.addEventListener('keydown', function (e) {
			if (!offenesMenue) {
				return;
			}
			if (e.key === 'Escape' || e.key === 'Esc') {
				e.preventDefault();
				menueSchliessen(true);
				return;
			}
			if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') {
				return;
			}
			var punkte = Array.prototype.slice.call(
				offenesMenue.menue.querySelectorAll('.oco-row-action'));
			if (!punkte.length) {
				return;
			}
			e.preventDefault();
			var jetzt = punkte.indexOf(document.activeElement);
			var naechster = e.key === 'ArrowDown'
				? (jetzt + 1) % punkte.length
				: (jetzt <= 0 ? punkte.length - 1 : jetzt - 1);
			punkte[naechster].focus();
		});

		// Das Menü liegt fest im Fenster. Rollt der Inhalt darunter weg oder
		// ändert sich die Fenstergröße, stimmt seine Lage nicht mehr - dann
		// ist Zumachen ehrlicher als Nachziehen.
		window.addEventListener('resize', function () {
			menueSchliessen(false);
		});
		// Bildlauf steigt nicht auf, deshalb in der Erfassungsphase.
		document.addEventListener('scroll', function () {
			menueSchliessen(false);
		}, true);
	}

	/* ======================================================================
	 * Mehrfachauswahl
	 *
	 * Auch hier kein neuer Serverweg: mehrere Dateien holt
	 * apps/files/ajax/download.php als ZIP - genau der Aufruf, den die
	 * Dateiliste für ihre Auswahl absetzt. Eine Sammelfreigabe kennt der
	 * Server dagegen nicht; "Teilen" erscheint deshalb nur bei genau einer
	 * ausgewählten Zeile, wie in der Dateiliste auch.
	 * ==================================================================== */

	/**
	 * Die ZIP-Adresse für mehrere Einträge desselben Ordners.
	 *
	 * Die Karte listet ausschließlich die oberste Ebene des
	 * Benutzerverzeichnisses (FeedService::getRootListing) - alle Zeilen
	 * liegen also im selben Ordner. Genau das setzt auch der Endpunkt voraus:
	 * ein 'dir', dazu die Namen darin.
	 */
	function sammelDownload(ordner, namen) {
		var url = OC.filePath('files', 'ajax', 'download.php')
			+ '?dir=' + encodeURIComponent(ordner);
		namen.forEach(function (name) {
			url += '&files%5B%5D=' + encodeURIComponent(name);
		});
		return url;
	}

	/**
	 * Die Liste kann nach dem Hochladen neu gezeichnet werden
	 * (startNachladen): Kästchen und „Alle auswählen“ werden deshalb bei jedem
	 * Ereignis frisch gesucht, die Zuhörer hängen am Behälter. Gibt die
	 * Funktion zurück, die Leiste und Zeilen auf den Stand der Kästchen
	 * bringt.
	 */
	function auswahl(wurzel) {
		var leiste = wurzel.querySelector('.oco-dash-selectbar');
		if (!leiste) {
			return function () {};
		}
		var alleKasten = function () {
			return wurzel.querySelector('.oco-dash-pick-all');
		};
		var alleKaestchen = function () {
			return Array.prototype.slice.call(wurzel.querySelectorAll('.oco-dash-pick'));
		};
		var zahl = leiste.querySelector('.oco-selectbar-count');
		var teilen = leiste.querySelector('[data-action="share"]');

		var zeileVon = function (kasten) {
			return kasten.closest('.oco-table-row');
		};
		var gewaehlt = function () {
			return alleKaestchen().filter(function (k) {
				return k.checked;
			});
		};

		var aktualisieren = function () {
			var kaestchen = alleKaestchen();
			var alle = alleKasten();
			var g = gewaehlt();
			kaestchen.forEach(function (k) {
				var zeile = zeileVon(k);
				if (zeile) {
					zeile.classList.toggle('oco-is-picked', k.checked);
				}
			});
			if (alle) {
				alle.checked = g.length > 0 && g.length === kaestchen.length;
				alle.indeterminate = g.length > 0 && g.length < kaestchen.length;
			}
			if (!g.length) {
				// Die Leiste verschwindet - lag der Fokus in ihr, fällt er
				// sonst auf <body>.
				if (leiste.contains(document.activeElement) && alle) {
					alle.focus();
				}
				leiste.setAttribute('hidden', 'hidden');
				return;
			}
			zahl.textContent = t('dashboard', '{selection} selected', {
				selection: n('dashboard', '%n entry', '%n entries', g.length)
			});
			if (g.length === 1) {
				teilen.removeAttribute('hidden');
			} else {
				teilen.setAttribute('hidden', 'hidden');
			}
			leiste.removeAttribute('hidden');
		};

		wurzel.addEventListener('change', function (e) {
			var ziel = e.target;
			if (!ziel.classList) {
				return;
			}
			if (ziel.classList.contains('oco-dash-pick-all')) {
				var an = ziel.checked;
				alleKaestchen().forEach(function (k) {
					k.checked = an;
				});
				aktualisieren();
			} else if (ziel.classList.contains('oco-dash-pick')) {
				aktualisieren();
			}
		});

		leiste.addEventListener('click', function (e) {
			var knopf = e.target.closest ? e.target.closest('.oco-selectbar-action') : null;
			if (!knopf) {
				return;
			}
			e.preventDefault();
			var zeilen = gewaehlt().map(zeileVon).filter(Boolean);
			if (!zeilen.length) {
				return;
			}
			// Beide Aktionen greifen auf die fertigen Verweise der Zeile
			// zurück - so gibt es die Adressen nur einmal, im Markup.
			var wahl = knopf.getAttribute('data-action') === 'share' ? 'share' : 'download';
			if (wahl === 'share' || zeilen.length === 1) {
				var verweis = zeilen[0].querySelector(
					'.oco-row-action[data-action="' + wahl + '"]');
				if (verweis) {
					window.location.href = verweis.getAttribute('href');
				}
				return;
			}
			window.location.href = sammelDownload(
				zeilen[0].getAttribute('data-dir') || '/',
				zeilen.map(function (z) {
					return z.getAttribute('data-name');
				})
			);
		});

		// Escape hebt die Auswahl auf - wie in der Dateiliste
		// (core/js/owncloud-online-screens.js). Ein offenes Menü hat Vorrang.
		//
		// Beide Handler hängen am selben Knoten, und der des Menüs wurde
		// zuerst angemeldet - er läuft also zuerst und setzt offenesMenue auf
		// null. Die Abfrage darauf allein würde deshalb nicht greifen: ein
		// Escape hätte das Menü geschlossen UND die Auswahl aufgehoben.
		// Maßgeblich ist, dass der Handler des Menüs die Taste bereits
		// verbraucht hat.
		document.addEventListener('keydown', function (e) {
			if (offenesMenue || e.defaultPrevented || (e.key !== 'Escape' && e.key !== 'Esc')) {
				return;
			}
			var wo = document.activeElement;
			var textfeld = wo && (wo.tagName === 'TEXTAREA' || wo.tagName === 'SELECT'
				|| (wo.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|reset|file)$/i.test(wo.type || ''))
				|| wo.isContentEditable);
			if (textfeld || !gewaehlt().length) {
				return;
			}
			e.preventDefault();
			alleKaestchen().forEach(function (k) {
				k.checked = false;
			});
			aktualisieren();
		});

		// Der Browser stellt Kästchen nach einem Neuladen wieder her; ohne
		// diesen Aufruf zeigte die Leiste dann nichts an, obwohl Zeilen
		// ausgewählt sind.
		aktualisieren();
		return aktualisieren;
	}

	/* ======================================================================
	 * Hochladen: Knopf und Ablegen
	 *
	 * Derselbe Uploader wie in "Alle Dateien" (apps/files/js/file-upload.js):
	 * grosse Dateien gehen in Teilen (Chunking v2) und setzen nach einem
	 * Aussetzer fort, Fortschritt, Anhalten und Abbruch stehen im
	 * Hochladefeld der Schale (owncloud-online-screens.js, S.uploadPanel),
	 * ein vorhandener Name fuehrt zum Konfliktdialog der Dateien. Vorher lud
	 * Start jede Datei mit einem einzigen PUT hoch - ohne Fortschritt, ohne
	 * Abbruch und an der Groessengrenze des Webservers fuer eine Anfrage.
	 * Abgelegt wird im Wurzelordner; abgelegte Ordner kommen samt Inhalt mit.
	 * ================================================================== */

	function davAdresse(pfad) {
		var kodiert = String(pfad).split('/').filter(function (teil) {
			return teil !== '';
		}).map(encodeURIComponent).join('/');
		return OC.linkToRemoteBase('dav') + '/files/'
			+ encodeURIComponent(OC.getCurrentUser().uid) + '/' + kodiert;
	}

	/** Start-Behälter und Auswahl-Abgleich (gesetzt beim Start der Seite). */
	var startWurzel = null;
	var auswahlAbgleichen = function () {};

	/**
	 * Setzt einen Block der frisch geladenen Seite an die Stelle des alten.
	 * Fehlt er hier, kommt er vor den ersten Nachbarn, den es hier schon gibt
	 * (gleiche Kennung oder gleiches aria-labelledby); fehlt er dort, geht er.
	 * Gibt false zurück, wenn ein neuer Block keinen Platz fand.
	 */
	function blockTauschen(wurzel, neu, selektor) {
		var alt = wurzel.querySelector(selektor);
		var frisch = neu.querySelector(selektor);
		if (alt && frisch) {
			alt.parentNode.replaceChild(document.importNode(frisch, true), alt);
			return true;
		}
		if (alt) {
			alt.parentNode.removeChild(alt);
			return true;
		}
		if (!frisch) {
			return true;
		}
		for (var n = frisch.nextElementSibling; n; n = n.nextElementSibling) {
			var bezug = n.getAttribute('aria-labelledby');
			var gegen = n.id ? document.getElementById(n.id)
				: (bezug ? wurzel.querySelector('[aria-labelledby="' + bezug + '"]') : null);
			if (gegen && wurzel.contains(gegen)) {
				gegen.parentNode.insertBefore(document.importNode(frisch, true), gegen);
				return true;
			}
		}
		return false;
	}

	/**
	 * Nach dem Hochladen: Start gezielt nachladen statt die ganze Seite.
	 *
	 * Vorher lud Start neu - der Fokus stand danach am Seitenanfang, wer per
	 * Tastatur hochgeladen hatte, begann von vorn. Jetzt holt die Seite sich
	 * selbst und tauscht nur, was das Hochladen ändert: Hinweis „Speicher fast
	 * voll“, „Zuletzt verwendet“, Zahl und Liste von „Meine Dateien“. Die
	 * Listen kommen weiter vom Server (nachbauen hieße Größe, Datum und
	 * Freigaben zu erfinden). Der Fokus bleibt, wo er war; lag er in der
	 * ersetzten Liste, geht er auf den ersten Eintrag. Scheitert das
	 * Nachladen, lädt Start wie bisher neu.
	 *
	 * Leise läuft dasselbe, wenn man auf die Seite zurückkehrt
	 * (rueckkehrBeobachten): Dann bleibt alles, womit gerade gearbeitet wird -
	 * ein offenes Zeilenmenü oder eine Auswahl lassen die Liste stehen -, und
	 * scheitert das Nachladen, bleibt die Seite, wie sie ist.
	 *
	 * @param {String} [neuerName] eben angelegter Eintrag, der vorn stehen soll
	 * @param {Boolean} [leise]
	 */
	function startNachladen(neuerName, leise) {
		var wurzel = startWurzel;
		var neuLaden = function () {
			if (!leise) {
				window.location.reload();
			}
		};
		if (!wurzel || !window.fetch || !window.DOMParser) {
			neuLaden();
			return;
		}
		// Ein eben angelegter Ordner steht vorn und hervorgehoben (?neu=).
		var adresse = window.location.href.split('#')[0];
		if (neuerName) {
			adresse += (adresse.indexOf('?') === -1 ? '?' : '&') + 'neu=' + encodeURIComponent(neuerName);
		}
		fetch(adresse, {
			credentials: 'same-origin',
			headers: { 'X-Requested-With': 'XMLHttpRequest' }
		}).then(function (antwort) {
			if (!antwort.ok) {
				throw new Error(String(antwort.status));
			}
			return antwort.text();
		}).then(function (html) {
			var neu = new window.DOMParser().parseFromString(html, 'text/html')
				.querySelector('.oco-dash-shell');
			if (!neu) {
				// Etwa die Anmeldeseite nach abgelaufener Sitzung.
				throw new Error('keine Startseite');
			}
			var tauschen = function () {
				try {
					startTauschen(wurzel, neu, leise, neuLaden);
				} catch (fehler) {
					neuLaden();
				}
			};
			// Mitten in einem Klick wird leise nichts getauscht: Rückt die
			// Kachel unter dem Zeiger weg, kommt der Klick nirgends an.
			if (leise && zeigerUnten) {
				nachDemLoslassen(tauschen);
			} else {
				tauschen();
			}
		}).catch(neuLaden);
	}

	/** Ist gerade eine Maustaste oder ein Finger unten (gesetzt in rueckkehrBeobachten)? */
	var zeigerUnten = false;

	function nachDemLoslassen(danach) {
		var los = function () {
			document.removeEventListener('pointerup', los, true);
			document.removeEventListener('pointercancel', los, true);
			// erst nach dem Klick, den das Loslassen auslöst
			window.setTimeout(danach, 0);
		};
		document.addEventListener('pointerup', los, true);
		document.addEventListener('pointercancel', los, true);
	}

	/**
	 * Woran zu sehen ist, ob „Meine Dateien“ sich geändert hat: Name, Zeit und
	 * Freigaben je Zeile. Stimmt das, bleibt die Liste bei der leisen Rückkehr
	 * stehen, wie sie ist.
	 */
	function listenStand(behaelter) {
		var zeilen = behaelter.querySelectorAll('.oco-dash-table-card .oco-table-row');
		return Array.prototype.map.call(zeilen, function (zeile) {
			var geteilt = zeile.querySelector('.oco-col--shared');
			return [
				zeile.getAttribute('data-name'),
				zeile.getAttribute('data-mtime'),
				zeile.getAttribute('data-folder'),
				geteilt ? geteilt.textContent.replace(/\s+/g, ' ').trim() : ''
			].join('|');
		}).join('\n');
	}

	/**
	 * Bringt „Zuletzt verwendet“ auf den Stand der frisch geladenen Seite, ohne
	 * die Kacheln auszutauschen: Was bleibt, bleibt als Element stehen - mit
	 * seiner Vorschau, seinem Fokus und einem Klick, der gerade läuft - und rückt
	 * nur an seine neue Stelle; neu entsteht nur, was neu ist. Die Auswahl im
	 * Titel bleibt unberührt. Gibt false zurück, wenn der Abschnitt hier oder
	 * dort fehlt oder anders gebaut ist; dann tauscht der Aufrufer ihn als Ganzes.
	 */
	function kachelnAbgleichen(wurzel, neu) {
		var abschnitt = 'section[aria-labelledby="oco-dash-recent-title"]';
		var alt = wurzel.querySelector(abschnitt);
		var frisch = neu.querySelector(abschnitt);
		if (!alt || !frisch) {
			return false;
		}
		var listenNeu = frisch.querySelectorAll('[data-recent-list]');
		var paare = [];
		for (var i = 0; i < listenNeu.length; i++) {
			var art = listenNeu[i].getAttribute('data-recent-list');
			var hier = Array.prototype.filter.call(alt.querySelectorAll('[data-recent-list]'), function (liste) {
				return liste.getAttribute('data-recent-list') === art;
			})[0];
			if (!hier) {
				return false;
			}
			paare.push([hier, listenNeu[i]]);
		}
		if (!paare.length || paare.length !== alt.querySelectorAll('[data-recent-list]').length) {
			return false;
		}
		// Dieselbe Datei im selben Stand: Pfad und Änderungszeit. Eine geänderte
		// Datei bekommt eine neue Kachel, ihre Vorschau ist eine andere.
		var schluessel = function (karte) {
			return karte.getAttribute('data-preview') + '\n' + karte.getAttribute('data-mtime');
		};
		paare.forEach(function (paar) {
			var liste = paar[0];
			var vorhanden = {};
			Array.prototype.forEach.call(liste.querySelectorAll('.oco-dash-card'), function (karte) {
				vorhanden[schluessel(karte)] = karte;
			});
			var stelle = liste.firstElementChild;
			Array.prototype.forEach.call(paar[1].querySelectorAll('.oco-dash-card'), function (karte) {
				var bleibt = vorhanden[schluessel(karte)];
				if (bleibt) {
					delete vorhanden[schluessel(karte)];
					bleibt.setAttribute('href', karte.getAttribute('href'));
					var meta = bleibt.querySelector('.oco-dash-card-meta');
					var metaNeu = karte.querySelector('.oco-dash-card-meta');
					if (meta && metaNeu && meta.textContent !== metaNeu.textContent) {
						meta.textContent = metaNeu.textContent;
					}
				} else {
					bleibt = document.importNode(karte, true);
				}
				// Nur umhängen, was nicht schon an seiner Stelle steht: Ein
				// umgehängtes Element verliert Fokus und Hover.
				if (bleibt === stelle) {
					stelle = stelle.nextElementSibling;
				} else {
					liste.insertBefore(bleibt, stelle);
				}
			});
			Object.keys(vorhanden).forEach(function (k) {
				liste.removeChild(vorhanden[k]);
			});
		});
		return true;
	}

	/**
	 * Der Tausch selbst (siehe startNachladen).
	 */
	function startTauschen(wurzel, neu, leise, neuLaden) {
		var fokus = document.activeElement;
		var fokusKennung = fokus ? fokus.id : '';
		var fokusKachel = fokus && fokus.getAttribute ? fokus.getAttribute('data-preview') : null;
		var lagen = kachelLagen(wurzel);
		// Leise bleibt die Liste stehen, wenn mit ihr gearbeitet wird (Menü
		// offen, Zeilen ausgewählt) oder sich an ihr nichts geändert hat.
		var listeFrei = !leise || (!offenesMenue && !wurzel.querySelector('.oco-dash-pick:checked')
			&& listenStand(wurzel) !== listenStand(neu));
		if (listeFrei) {
			menueSchliessen(false);
		}
		var liste = '.oco-dash-table-card > .oco-dash-leer, .oco-dash-table-card > .oco-table';
		var zuletzt = 'section[aria-labelledby="oco-dash-recent-title"]';
		var platz = blockTauschen(wurzel, neu, '.oco-dash-speicher')
			&& (kachelnAbgleichen(wurzel, neu) || blockTauschen(wurzel, neu, zuletzt))
			&& (!listeFrei || blockTauschen(wurzel, neu, liste));
		if (listeFrei) {
			// Die Zahl der Einträge steht hinter dem Kartentitel.
			var zahlAlt = wurzel.querySelector('.oco-dash-table-card .oco-card-count');
			var zahlNeu = neu.querySelector('.oco-dash-table-card .oco-card-count');
			var titel = document.getElementById('oco-dash-files-title');
			if (zahlAlt) {
				zahlAlt.parentNode.removeChild(zahlAlt);
			}
			if (zahlNeu && titel) {
				titel.parentNode.insertBefore(document.importNode(zahlNeu, true), titel.nextSibling);
			}
		}
		if (!platz) {
			neuLaden();
			return;
		}
		Array.prototype.forEach.call(wurzel.querySelectorAll('.oco-row-actions'), function (menue) {
			if (menueVerdrahten) {
				menueVerdrahten(menue);
			}
		});
		vorschauenLaden(wurzel);
		kachelnGleiten(wurzel, lagen);
		auswahlAbgleichen();
		if (!fokus || fokus === document.body || document.activeElement === fokus) {
			return;
		}
		// Der Fokus lag im getauschten Teil: an dieselbe Stelle zurück (dasselbe
		// Element, wenn es nur umgehängt wurde; sonst die Auswahl im Titel oder
		// dieselbe Kachel), zuletzt auf den ersten Eintrag der Liste.
		var ziel = document.body.contains(fokus) ? fokus : null;
		if (!ziel && fokusKennung) {
			ziel = document.getElementById(fokusKennung);
		}
		if (!ziel && fokusKachel) {
			ziel = Array.prototype.filter.call(wurzel.querySelectorAll('.oco-dash-card'), function (karte) {
				return karte.getAttribute('data-preview') === fokusKachel && kachelSichtbar(karte);
			})[0];
		}
		ziel = ziel || wurzel.querySelector('.oco-table .oco-row-link')
			|| wurzel.querySelector('.oco-dash-table-card .oco-card-link');
		if (ziel) {
			try {
				ziel.focus({ preventScroll: !!leise });
			} catch (e) {
				ziel.focus();
			}
		}
	}

	/**
	 * Wo die Kacheln gerade stehen: Pfad => Rechteck. Maß für das Gleiten nach
	 * einem Tausch (kachelnGleiten).
	 */
	function kachelLagen(wurzel) {
		var lagen = {};
		Array.prototype.forEach.call(sichtbareKacheln(wurzel), function (karte) {
			lagen[karte.getAttribute('data-preview')] = karte.getBoundingClientRect();
		});
		return lagen;
	}

	/** Die Kacheln, die gerade in der Reihe stehen (gezeigte Liste, soweit der Platz reicht). */
	function sichtbareKacheln(wurzel) {
		return Array.prototype.filter.call(wurzel.querySelectorAll('[data-recent-list] .oco-dash-card'), kachelSichtbar);
	}

	/**
	 * Wie viele Kacheln in die Reihe passen, entscheidet dashboard.css nach
	 * der Breite des Abschnitts. Wird er breiter - Fenster, Zoom,
	 * Seitenleiste -, kommen Kacheln dazu; ihre Vorschau wird dann nachgeholt.
	 * Beobachtet wird die Wurzel, weil startNachladen den Abschnitt
	 * austauschen kann.
	 */
	function kachelnBeobachten(wurzel) {
		if (!window.ResizeObserver) {
			return;
		}
		new ResizeObserver(function () {
			kachelvorschauenLaden(wurzel);
		}).observe(wurzel);
	}

	/**
	 * Nach einem Tausch gleitet jede Kachel von ihrer alten an ihre neue Stelle,
	 * eine neue blendet ein: So ist zu sehen, was sich geändert hat - die eben
	 * geöffnete Datei rückt nach vorn -, statt dass die Reihe umspringt. Ein
	 * Zustandswechsel im Maß von --oco-motion-base; wer Bewegung abbestellt
	 * hat (prefers-reduced-motion), bekommt keine.
	 */
	function kachelnGleiten(wurzel, vorher) {
		if (!window.Element || !Element.prototype.animate
			|| (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
			return;
		}
		var bewegung = { duration: 180, easing: 'ease-out' };
		Array.prototype.forEach.call(sichtbareKacheln(wurzel), function (karte) {
			var alt = vorher[karte.getAttribute('data-preview')];
			if (!alt) {
				karte.animate([{ opacity: 0 }, { opacity: 1 }], bewegung);
				return;
			}
			var neu = karte.getBoundingClientRect();
			var dx = alt.left - neu.left;
			var dy = alt.top - neu.top;
			if (Math.abs(dx) < 1 && Math.abs(dy) < 1) {
				return;
			}
			karte.animate([{ transform: 'translate(' + dx + 'px, ' + dy + 'px)' }, { transform: 'none' }], bewegung);
		});
	}

	/**
	 * Hält Start aktuell, wenn man auf die Seite zurückkehrt.
	 *
	 * „Zuletzt verwendet“ stimmte nur bis zum nächsten Seitenaufruf: Wer eine
	 * Datei in einem anderen Reiter oder Fenster öffnete oder änderte und
	 * zurückkam, sah die alte Reihe (Nutzerbefund 03.12.2026). Jetzt lädt Start
	 * leise nach, sobald die Seite wieder sichtbar wird, das Fenster den Fokus
	 * zurückbekommt oder der Browser sie aus seinem Vor-/Zurück-Speicher holt.
	 * Nicht nach einem kurzen Blick weg (unter drei Sekunden), nicht öfter als
	 * alle zehn Sekunden und nicht während eines Hochladens - dessen Ende lädt
	 * ohnehin nach.
	 */
	function rueckkehrBeobachten() {
		var wegSeit = 0;
		var zuletzt = 0;
		var auffrischen = function (sofort) {
			var jetzt = Date.now();
			var warWeg = wegSeit && jetzt - wegSeit >= 3000;
			wegSeit = 0;
			if (!sofort && (!warWeg || jetzt - zuletzt < 10000)) {
				return;
			}
			if (window.OC && OC._isUploadInProgress && OC._isUploadInProgress()) {
				return;
			}
			zuletzt = jetzt;
			startNachladen(null, true);
		};
		var weg = function () {
			if (!wegSeit) {
				wegSeit = Date.now();
			}
		};
		// Für startNachladen: Solange eine Taste oder ein Finger unten ist, wird
		// leise nichts getauscht.
		document.addEventListener('pointerdown', function () {
			zeigerUnten = true;
		}, true);
		['pointerup', 'pointercancel'].forEach(function (art) {
			document.addEventListener(art, function () {
				zeigerUnten = false;
			}, true);
		});
		document.addEventListener('visibilitychange', function () {
			if (document.visibilityState === 'hidden') {
				weg();
			} else {
				auffrischen(false);
			}
		});
		window.addEventListener('blur', weg);
		window.addEventListener('focus', function () {
			auffrischen(false);
		});
		window.addEventListener('pageshow', function (e) {
			if (e.persisted) {
				auffrischen(true);
			}
		});
	}

	/**
	 * Richtet den Uploader am Eingabefeld ein. Fertig ist ein Durchgang erst,
	 * wenn keine Uebertragung mehr laeuft und auch das Zusammensetzen der
	 * Teile auf dem Server (_finalizing) vorbei ist; dann wird Start gezielt
	 * nachgeladen (startNachladen). Nach einem Fehler bleibt die Seite stehen,
	 * damit die Meldung lesbar bleibt.
	 */
	function uploaderEinrichten(feld) {
		if (!feld || !OC.Uploader || !$.fn.fileupload) {
			return null;
		}
		var einstellungen = (OC.appConfig && OC.appConfig.files) || {};
		var uploader = new OC.Uploader($(feld), {
			url: function (name, ordner) {
				return davAdresse(OC.joinPaths(ordner || '/', name));
			},
			dropZone: $(document),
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
			var neuLaden = fertig > 0 && fehler === 0;
			fertig = 0;
			fehler = 0;
			if (neuLaden) {
				startNachladen();
			}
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
		return uploader;
	}

	/**
	 * Ablegen auf der Seite. Der Zaehler ist noetig, weil dragleave auch beim
	 * Wechsel zwischen Kindelementen feuert - ohne ihn flackert die Flaeche.
	 */
	/**
	 * „Neu“ in der Seitenleiste: dasselbe Menü wie in den Dateien
	 * (apps/files/js/neu.js) - Hochladen, Ordner und die Einträge der Apps.
	 * Ordner und Hochladen bleiben auf Start und gehen in den Stammordner;
	 * die Einträge der Apps legen in „Alle Dateien“ an und öffnen dort den
	 * Editor. Nach einem neuen Ordner lädt die Karte „Meine Dateien“ nach und
	 * zeigt ihn vorn und hervorgehoben (FeedService::getRootListing), die
	 * Meldung nennt ihn und führt hinein. Der Fokus bleibt am Knopf.
	 */
	function neuEinrichten(wurzel) {
		if (!window.OCA || !OCA.Files || !OCA.Files.Neu) {
			return;
		}
		var eintraege = [];
		try {
			eintraege = JSON.parse(wurzel.getAttribute('data-neu-eintraege') || '[]');
		} catch (e) {
			eintraege = [];
		}
		OCA.Files.Neu.einrichten({
			seite: 'start',
			eintraege: eintraege,
			angelegt: function (name, istOrdner) {
				startNachladen(name);
				if (istOrdner) {
					OCA.Files.Neu.melden(t('files', 'Folder "{name}" created', { name: name }),
						OCA.Files.Neu.adresse(OC.joinPaths('/', name)));
				} else {
					OCA.Files.Neu.melden(t('files', '"{name}" created in "All files"', { name: name }),
						OCA.Files.Neu.adresse('/', name));
				}
			}
		});
	}

	function hochladenVerdrahten(wurzel) {
		var input = document.getElementById('file_upload_start');
		var flaeche = document.getElementById('oco-dash-drop');
		// Auswahl und Ablegen nimmt der Uploader selbst entgegen (Feld und
		// dropZone); hier bleibt nur die sichtbare Ablageflaeche.
		uploaderEinrichten(input);
		neuEinrichten(wurzel);
		// Die Knöpfe des Leerzustands (IA 1.10) tun dasselbe wie das Neu-Menü:
		// „Ordner erstellen“ öffnet es gleich mit dem Namensfeld.
		var leer = wurzel.querySelector('.oco-dash-leer-knoepfe');
		if (leer) {
			leer.addEventListener('click', function (e) {
				var knopf = e.target.closest('button[data-action]');
				if (!knopf) {
					return;
				}
				if (knopf.getAttribute('data-action') === 'ordner') {
					if (window.OCA && OCA.Files && OCA.Files.Neu) {
						OCA.Files.Neu.oeffnen('folder');
					}
				} else if (input) {
					input.click();
				}
			});
		}
		if (!flaeche) {
			return;
		}
		var tiefe = 0;
		// Ein- und Ausblenden immer über dieselbe Stelle: aria-hidden muss
		// mitlaufen, sonst steht die eingeblendete Fläche zwar im Bild, ist
		// für die Sprachausgabe aber weiterhin nicht da.
		var flaecheZeigen = function (an) {
			flaeche.hidden = !an;
			flaeche.setAttribute('aria-hidden', an ? 'false' : 'true');
			if (!an) {
				tiefe = 0;
			}
		};
		var hatDateien = function (ereignis) {
			var dt = ereignis.dataTransfer;
			if (!dt) {
				return false;
			}
			var typen = Array.prototype.slice.call(dt.types || []);
			return typen.indexOf('Files') !== -1;
		};
		document.addEventListener('dragenter', function (e) {
			if (!hatDateien(e)) {
				return;
			}
			tiefe++;
			flaecheZeigen(true);
		});
		document.addEventListener('dragover', function (e) {
			if (hatDateien(e)) {
				e.preventDefault();
			}
		});
		document.addEventListener('dragleave', function (e) {
			if (!hatDateien(e)) {
				return;
			}
			tiefe = Math.max(0, tiefe - 1);
			if (tiefe === 0) {
				flaecheZeigen(false);
			}
		});
		document.addEventListener('drop', function (e) {
			if (!hatDateien(e)) {
				return;
			}
			e.preventDefault();
			flaecheZeigen(false);
		});
		// Notausgänge: bricht der Zug ab, ohne dass dragleave den Zähler
		// ausgleicht, läge die Fläche sonst über der ganzen Seite und
		// schluckte jeden Klick.
		document.addEventListener('dragend', function () {
			flaecheZeigen(false);
		});
		document.addEventListener('keydown', function (e) {
			if ((e.key === 'Escape' || e.key === 'Esc') && !flaeche.hidden) {
				flaecheZeigen(false);
			}
		});
	}

	/**
	 * „Freigabe annehmen“ im Block „Neu mit dir geteilt“ (IA 1.5) - derselbe
	 * Aufruf wie in der Ansicht „Mit dir geteilt“. Danach wird der Name zum
	 * Verweis auf das angenommene Ziel, der Knopf entfällt, der Fokus geht
	 * auf den Verweis.
	 */
	function freigabenVerdrahten(wurzel) {
		wurzel.addEventListener('click', function (e) {
			var knopf = e.target.closest('.oco-dash-share-accept');
			if (!knopf || knopf.disabled) {
				return;
			}
			knopf.disabled = true;
			$.ajax({
				url: OC.linkToOCS('apps/files_sharing/api/v1/shares/pending', 2)
					+ encodeURIComponent(knopf.getAttribute('data-share-id')) + '?format=json',
				type: 'POST',
				headers: { 'OCS-APIRequest': 'true' }
			}).done(function (antwort) {
				var daten = antwort && antwort.ocs && antwort.ocs.data && antwort.ocs.data[0];
				var zeile = knopf.closest('.oco-dash-share');
				var name = zeile && zeile.querySelector('.oco-dash-share-name');
				if (!daten || !name) {
					window.location.reload();
					return;
				}
				var ziel = String(daten.file_target || daten.path || '');
				var teile = ziel.replace(/\/+$/, '').split('/');
				var dateiname = teile.pop();
				var ordner = teile.join('/') || '/';
				var verweis = document.createElement('a');
				verweis.className = 'oco-dash-share-name';
				verweis.href = daten.item_type === 'folder'
					? OC.generateUrl('/apps/files/?dir={dir}', { dir: ziel })
					: OC.generateUrl('/apps/files/?dir={dir}&scrollto={name}', { dir: ordner, name: dateiname });
				verweis.textContent = dateiname;
				name.replaceWith(verweis);
				knopf.remove();
				verweis.focus();
			}).fail(function () {
				knopf.disabled = false;
				OC.Notification.show(t('dashboard', 'Share could not be accepted.'), { type: 'error' });
			});
		});
	}

	/**
	 * Auswahl über den Kacheln: „Zuletzt verwendet“ oder „Zuletzt geändert“.
	 * Beide Listen stehen schon in der Seite, die Auswahl zeigt eine davon und
	 * merkt sie sich je Konto. Am Wurzelelement verdrahtet, weil startNachladen
	 * den Abschnitt nach dem Hochladen austauscht.
	 */
	function zuletztUmschalten(wurzel) {
		wurzel.addEventListener('change', function (e) {
			var auswahl = e.target;
			if (!auswahl || auswahl.id !== 'oco-dash-recent-mode') {
				return;
			}
			var art = auswahl.value === 'changed' ? 'changed' : 'used';
			Array.prototype.forEach.call(wurzel.querySelectorAll('[data-recent-list]'), function (liste) {
				liste.hidden = liste.getAttribute('data-recent-list') !== art;
			});
			vorschauenLaden(wurzel);
			$.post(OC.generateUrl('/apps/dashboard/api/recent-mode'), { mode: art });
		});
	}

	$(document).ready(function () {
		var wurzel = document.querySelector('.oco-dash-shell');
		if (!wurzel) {
			return;
		}
		titelSetzen(wurzel.getAttribute('data-firstname'));
		aktivitaetLaden(wurzel);
		freigabenVerdrahten(wurzel);
		vorschauenLaden(wurzel);
		kachelnBeobachten(wurzel);
		zuletztUmschalten(wurzel);
		zeilenmenues(wurzel);
		auswahlAbgleichen = auswahl(wurzel);
		startWurzel = wurzel;
		hochladenVerdrahten(wurzel);
		rueckkehrBeobachten();
		// Merker für den Rückweg aus dem Betrachter (apps/files/js/filelist.js,
		// beobachteRueckweg): diese Datei wurde in diesem Reiter von Start aus
		// geöffnet, Start steht also direkt davor im Verlauf.
		wurzel.addEventListener('click', function (e) {
			var verweis = e.target.closest && e.target.closest('a[href*="back=dashboard"]');
			if (!verweis) {
				return;
			}
			try {
				window.sessionStorage.setItem('oco.vonStart', '1');
			} catch (fehler) {
				// Ohne Speicher ersetzt der Rückweg die Seite - auch richtig.
			}
		}, true);
		// Von hier an hängen die Handler. Die Marke ist nicht Zierde: die
		// Testinstanz braucht bis zu neunzig Sekunden je Seitenaufbau, und ein
		// Pruefskript, das vorher klickt, misst eine Seite ohne Skript und
		// meldet einen Fehler, den es nicht gibt.
		wurzel.classList.add('oco-dash-bereit');
	});
}());
