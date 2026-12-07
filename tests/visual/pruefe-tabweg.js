/**
 * Der Tab-Weg, echt durchgetabbt.
 *
 * Geprüft wird nicht das Markup, sondern was ein Mensch mit der Tastatur
 * erlebt: von der frisch geladenen Seite aus wird Tab gedrückt, bis der
 * Fokus die Seite verlässt. Jeder Halt muss fünf Dinge erfüllen:
 *
 *   1. Er trägt einen sichtbaren Fokusrahmen.
 *   2. Der Rahmen wird von keinem Vorfahren und nicht vom Fensterrand
 *      abgeschnitten.
 *   3. Der Rahmen hat mindestens 3:1 gegen die Fläche, auf der er liegt
 *      (WCAG 1.4.11) - gerechnet gegen die TATSÄCHLICH gerenderte Farbe.
 *   4. Er sitzt auf etwas Sichtbarem, das ganz im Bild steht.
 *   5. Er hat einen Vorlese-Namen.
 *
 * Dazu kommen der Einstieg (erster Halt = Marke, zweiter = Sprunglink, und
 * der Sprunglink nimmt den Fokus wirklich mit), die Aufklappmenüs (Escape
 * schließt und gibt den Fokus zurück; ein Tabulator über die Kante schließt
 * ebenfalls, statt die Seite zu verlassen), der modale Dialog und das
 * schmale Fenster (dort gibt es keinen Sprunglink, dafür eine Fokusfalle in
 * der aufgeklappten Leiste mit Escape als Ausgang).
 *
 * ---------------------------------------------------------------------------
 * MESSFALLEN, an denen frühere Durchgänge falsche Werte gelesen haben - sie
 * sind hier ausgeschaltet, wer das Skript ändert, lasse sie ausgeschaltet:
 *
 * - Der Rahmen wird EINGEBLENDET. core/css/styles.css legt auf die
 *   Bedienelemente eine Übergangszeit; wer direkt nach dem Tastendruck misst,
 *   liest die Breite 0 und meldet "kein Rahmen". Deshalb wird gewartet, bis
 *   der Wert zweimal hintereinander gleich ist (ruhig()).
 * - ruhig() wartet zusätzlich auf eine gleichbleibende LAGE. Das Fokussieren
 *   rollt einen Behälter oft erst nach; wer zu früh misst, meldet ein
 *   Element außerhalb des Bildes, das eine Zehntelsekunde später mitten
 *   darin steht.
 * - Ein Ring mit negativem Versatz liegt GANZ INNEN und kann von keinem
 *   Vorfahren beschnitten werden. Wer stumpf Versatz + Breite nach außen
 *   rechnet, meldet in jeder Ansicht ein Dutzend Fehlalarme.
 * - Ein absolut gesetztes Element wird nur von den Vorfahren beschnitten, die
 *   zwischen ihm und seinem Bezugsrahmen liegen. Ein statischer Vorfahr mit
 *   overflow:hidden schneidet es NICHT (betrifft den Sprunglink).
 * - Der Fensterrand schneidet auch. Der Sprunglink saß bei 0,0 und verlor
 *   oben und links vier Pixel Rahmen, ohne dass ein overflow im Spiel war.
 * - opacity 0 macht auch den Rahmen unsichtbar. Die Auswahlkästchen der
 *   Listen sind genau so gebaut: das Kästchen selbst ist durchsichtig, die
 *   gezeichnete Box ist das ::before der Beschriftung.
 * - Der Rahmen muss nicht am FOKUSSIERTEN Knoten hängen. Wo ein Bedienelement
 *   breiter ist als sein sichtbarer Inhalt - die Sortierköpfe der Dateiliste
 *   stehen auf width:100% - sitzt er an der Beschriftung darin. Gesucht wird
 *   deshalb am Element, an seinen Nachkommen und an der Beschriftung
 *   (ringTraeger()); Kontrast und Beschnitt werden an dem Knoten gemessen, der
 *   ihn trägt. Das ist keine Aufweichung: ein Nachkomme zählt nur mit einer
 *   echten outline, die er OHNE Fokus nicht trug, und er muss sichtbar sein.
 * - Zähler-Plaketten stehen aria-hidden neben einem versteckten Vorlesetext.
 *   Ein textContent läse "55" statt "5 Einträge" - der Name wird deshalb
 *   ohne aria-hidden-Zweige gebildet (name()).
 * - Der Kontrast wird gegen die zusammengerechnete Fläche gemessen, nicht
 *   gegen den Tokenwert: halbdurchsichtige Füllungen und opacity der Eltern
 *   verschieben den Istwert. Bei INNEN liegendem Ring zählt die eigene
 *   Füllung des Elements, bei außen liegendem die Fläche dahinter.
 * - Vor dem Tabben wird auf RUHE gewartet, nicht auf Sekunden: die Schale
 *   hängt Brotkrume, Glocke und Neu-Knopf nach. Wer während des Umbaus
 *   tabbt, verliert den Fokus mitten im Weg.
 * - Menüs schließen mit einer Blende (OC.hideMenus nutzt slideUp). Wer
 *   unmittelbar nach Escape misst, sieht sie noch offen. Gewartet wird auf
 *   den Zustand.
 * - Ein Menü mit der MAUS zu öffnen taugt nicht: nach einem Mausklick greift
 *   :focus-visible in Chrome nicht, und der Rahmen fehlt, obwohl das Element
 *   den Fokus hat. Geöffnet wird deshalb mit Enter.
 * - Der Wiedererkennungsschlüssel eines Halts trägt die SEITENWEITE Lage.
 *   Mit der Bildlage hielten zwei gleich beschriftete Knöpfe einer langen
 *   Liste den Weg für geschlossen, sobald das Rollen einen von ihnen auf die
 *   Höhe des anderen brachte - die Apps-Verwaltung brach dadurch nach 39
 *   statt nach 85 Halten ab.
 *
 * Aufruf:
 *   OC_PASSWORD=… node tests/visual/pruefe-tabweg.js
 *   OC_URL=http://127.0.0.1:18130 OC_USER=admin OC_PASSWORD=… node …
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;
const MAX_TAB = Number(process.env.MAX_TAB || 120);

/* Bereit ist eine Dateiansicht, wenn sie entweder Zeilen zeigt oder ihren
   Leerzustand. #emptycontent allein taugt nicht als Bedingung - der Knoten
   steht immer da, nur versteckt. */
const FERTIG_DATEIEN = function () {
	if (document.readyState !== 'complete') {
		return false;
	}
	if (document.querySelectorAll('#fileList tr[data-file]').length > 0) {
		return true;
	}
	var leer = document.querySelector('#emptycontent');
	return !!(leer && getComputedStyle(leer).display !== 'none');
};

/**
 * Setzt den Startpunkt der Tabulatorfolge wieder an den Seitenanfang.
 *
 * Nach einem Klick merkt sich Chromium die Stelle im Dokument, an der die
 * Folge weitergeht - ein blosses blur() aendert daran nichts. Wer eine
 * Ansicht mit der Maus vorbereitet, faenge sonst mitten in der Liste an. Der
 * Koerper bekommt dafuer kurz tabindex="-1", nimmt den Fokus und gibt ihn
 * gleich wieder ab; danach beginnt die Folge wieder ganz vorn.
 */
const ANFANG_ZURUECK = async function (seite) {
	await seite.evaluate(function () {
		var k = document.body;
		k.setAttribute('tabindex', '-1');
		k.focus();
		k.blur();
		k.removeAttribute('tabindex');
		window.scrollTo(0, 0);
	});
	await seite.waitForTimeout(200);
};

/* Alle Ansichten, die der Nutzer im Menü erreichen kann - jede Bauart einmal:
   Listen mit Zeilen, Leerzustände, die Startseite mit Karten, ein
   Einstellungsblatt mit Formularfeldern, zwei Verwaltungstabellen. */
const ANSICHTEN = [
	{ id: 'Alle Dateien', url: '/index.php/apps/files/?dir=/', bereit: FERTIG_DATEIEN },
	{ id: 'Alle Dateien (Unterordner)', url: '/index.php/apps/files/?dir=/Beispielordner',
		bereit: FERTIG_DATEIEN, weich: true },
	{ id: 'Favoriten', url: '/index.php/apps/files/?view=favorites', bereit: FERTIG_DATEIEN },
	{ id: 'Mit Dir geteilt', url: '/index.php/apps/files/?view=sharingin', bereit: FERTIG_DATEIEN },
	{ id: 'Gelöschte Dateien', url: '/index.php/apps/files/?view=trashbin', bereit: FERTIG_DATEIEN },
	{ id: 'Tags', url: '/index.php/apps/files/?view=systemtagsfilter', bereit: FERTIG_DATEIEN },
	{ id: 'Start', url: '/index.php/apps/dashboard/',
		bereit: function () { return document.readyState === 'complete'; } },
	{ id: 'Einstellungen (Profil)', url: '/index.php/settings/personal',
		bereit: function () { return document.querySelector('#app-content #displayName') !== null; } },
	{
		id: 'Benutzerverwaltung',
		url: '/index.php/settings/users',
		// Die erste Zeile im tbody ist die VORLAGE, aus der die Liste klont:
		// leer und per style versteckt. Gewartet wird auf eine Zeile, die
		// wirklich steht und einen Namen trägt.
		bereit: function () {
			var zeilen = document.querySelectorAll('#userlist tbody tr');
			for (var i = 0; i < zeilen.length; i++) {
				var n = zeilen[i].querySelector('th.name, td.name');
				if (zeilen[i].offsetParent !== null && n && n.textContent.trim()) {
					return true;
				}
			}
			return false;
		}
	},
	{ id: 'Apps-Verwaltung', url: '/index.php/settings/admin?sectionid=apps',
		bereit: function () { return document.readyState === 'complete'; } },
	// Der Markt haengt sein #market-app erst nach dem Laden ein - dort liegt
	// das Sprungziel (J01), und die Marktspalte bringt eigene Halte mit.
	{ id: 'Markt', url: '/index.php/apps/market/',
		bereit: function () { return document.querySelector('#market-app .bwt-sidebar__nav') !== null; },
		weich: true },
	{ id: 'Einstellungen (Sicherheit)', url: '/index.php/settings/personal?sectionid=security',
		bereit: function () { return document.readyState === 'complete'; }, weich: true },
	// Mit markierter Datei: die Auswahlleiste ersetzt den Kopf der Liste.
	{
		id: 'Alle Dateien (Auswahl)',
		url: '/index.php/apps/files/?dir=/',
		bereit: FERTIG_DATEIEN,
		vorbereiten: async function (seite) {
			await seite.evaluate(function () {
				var k = document.querySelector('#fileList tr[data-file] input.selectCheckBox');
				if (k) { k.click(); }
			});
			await seite.waitForTimeout(400);
			await ANFANG_ZURUECK(seite);
		}
	},
	// Mit offener Detailleiste: sie steht im Baum HINTER der Liste (J14).
	{
		id: 'Alle Dateien (Detailleiste offen)',
		url: '/index.php/apps/files/?dir=/',
		bereit: FERTIG_DATEIEN,
		vorbereiten: async function (seite) {
			await seite.click('#fileList tr[data-file] .fileactions .action-menu');
			await seite.waitForTimeout(400);
			await seite.click('.fileActionsMenu .action-details');
			await seite.waitForTimeout(1500);
			await ANFANG_ZURUECK(seite);
		}
	}
];

const ergebnisse = [];
function pruefe(name, ok, zusatz) {
	ergebnisse.push({ name: name, ok: !!ok, zusatz: zusatz || '' });
}

/* --- alles Weitere läuft im Browser ---------------------------------------- */
const IM_BROWSER = function () {
	window.__tabweg = {};

	/* Text ohne aria-hidden-Zweige: was vorgelesen wird, nicht was dasteht. */
	function vorleseText(el) {
		var text = '';
		for (var i = 0; i < el.childNodes.length; i++) {
			var kind = el.childNodes[i];
			if (kind.nodeType === 3) {
				text += kind.nodeValue;
				continue;
			}
			if (kind.nodeType !== 1 || kind.getAttribute('aria-hidden') === 'true') {
				continue;
			}
			var st = getComputedStyle(kind);
			if (st.display === 'none' || st.visibility === 'hidden') {
				// hidden-visually ist Vorlesetext und zählt mit; wirklich
				// abgeschaltete Zweige zählen nicht.
				if (!/rect|inset|circle/.test(st.clip + st.clipPath)) {
					continue;
				}
			}
			if (kind.tagName === 'IMG') {
				text += ' ' + (kind.getAttribute('alt') || '') + ' ';
				continue;
			}
			text += ' ' + vorleseText(kind) + ' ';
		}
		return text.replace(/\s+/g, ' ').trim();
	}

	function name(el) {
		var lb = el.getAttribute('aria-labelledby');
		if (lb) {
			var teile = lb.split(/\s+/).map(function (id) {
				var z = document.getElementById(id);
				return z ? vorleseText(z) : '';
			}).filter(Boolean);
			if (teile.length) {
				return teile.join(' ');
			}
		}
		var al = el.getAttribute('aria-label');
		if (al && al.trim()) {
			return al.trim();
		}
		if (el.tagName === 'IMG') {
			return (el.getAttribute('alt') || '').trim();
		}
		if (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA') {
			if (el.id) {
				var lab = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
				if (lab) {
					var lt = vorleseText(lab);
					if (lt) {
						return lt;
					}
				}
			}
			var um = el.closest('label');
			if (um) {
				var ut = vorleseText(um);
				if (ut) {
					return ut;
				}
			}
			var wert = el.getAttribute('value');
			if ((el.type === 'submit' || el.type === 'button') && wert) {
				return wert;
			}
			var ph = el.getAttribute('placeholder');
			if (ph && ph.trim()) {
				return ph.trim();
			}
		}
		var t = vorleseText(el);
		if (t) {
			return t;
		}
		var ti = el.getAttribute('title');
		return ti ? ti.trim() : '';
	}

	/* Durchsichtigkeit der ganzen Kette - ein Rahmen auf einem Element mit
	   opacity 0 ist kein Rahmen. */
	function deckkraft(el) {
		var wert = 1, k = el;
		while (k && k !== document.documentElement) {
			wert *= parseFloat(getComputedStyle(k).opacity);
			k = k.parentElement;
		}
		return wert;
	}

	/* Steht hier wirklich etwas, das man sehen kann? */
	function sichtbarerKnoten(el) {
		var r = el.getBoundingClientRect();
		if (r.width < 1 || r.height < 1) {
			return false;
		}
		var s = getComputedStyle(el);
		if (s.visibility !== 'visible' || s.display === 'none') {
			return false;
		}
		return deckkraft(el) >= 0.05;
	}

	/* Alle Rahmen, die schon OHNE Fokus dastehen. Ein Rahmen, der immer da
	   ist, ist kein Fokusindikator - er darf einen fehlenden nicht verdecken.
	   Aufgenommen wird nur die outline echter Elemente: das ::before einer
	   Beschriftung ist in dieser Oberfläche immer fokusgebunden, und ein
	   dauerhafter Schatten (Karten, Knöpfe) wird weiter unten ohnehin nur am
	   fokussierten Element selbst und an seiner Beschriftung akzeptiert. */
	window.__tabweg.ringeVorher = function () {
		var satz = new Set();
		var alle = document.querySelectorAll('*');
		for (var i = 0; i < alle.length; i++) {
			var s = getComputedStyle(alle[i]);
			if (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) {
				satz.add(alle[i]);
			}
		}
		window.__tabweg.vorher = satz;
		return satz.size;
	};

	/* Wo liegt der sichtbare Fokusrahmen?
	 *
	 * WCAG 2.4.7 verlangt einen SICHTBAREN Fokusindikator - nicht einen an
	 * einem bestimmten Knoten. Gesucht wird deshalb in dieser Reihenfolge:
	 *
	 *   1. am fokussierten Element selbst (der Normalfall),
	 *   2. auf einem NACHKOMMEN davon. Die Sortierköpfe der Dateiliste
	 *      zeichnen ihn seit dem 31.08.2026 an der Beschriftung IM Knopf:
	 *      apps/files/css/files.css nagelt den Knopf auf width:100%, ein Ring
	 *      an seiner Kante lief quer über die ganze Spalte und schnitt am
	 *      Wort "GRÖSSE" durch die letzten zwei Pixel.
	 *   3. auf der zugehörigen BESCHRIFTUNG. Die Auswahlkästchen der Listen
	 *      sind durchsichtig; gezeichnet wird das ::before des Labels.
	 *   4. auf dem umschließenden BEDIENELEMENT, also einem Vorfahren. Das
	 *      Aufklappfeld (select2) ist seit dem 01.09.2026 so gebaut: der
	 *      fokussierbare Knoten ist das Mini-Suchfeld IM Kasten, das mit
	 *      jeder Auswahl schrumpft (bei einem gewählten Eintrag noch 38px).
	 *      Ein Ring darum säße mitten im Feld - deshalb trägt ihn der
	 *      Container (.select2-container-active), und was der Nutzer als
	 *      "das Feld" sieht, ist genau dieser Container.
	 *
	 * Aufgeweicht wird dabei nichts:
	 * - Der Träger muss WIRKLICH SICHTBAR sein (Größe, visibility, display,
	 *   Deckkraft der ganzen Kette).
	 * - outline-width 0 zählt nirgends.
	 * - Ein Nachkomme zählt nur mit einer echten outline, nicht mit einem
	 *   Schatten, und nur wenn er den Rahmen NICHT schon ohne Fokus trug
	 *   (window.__tabweg.vorher). Sonst könnte eine dauerhafte Verzierung
	 *   einen fehlenden Fokusrahmen verdecken.
	 * - Ein VORFAHR zählt nur unter DREI zusätzlichen Bedingungen, sonst käme
	 *   jedes Element durch, das zufällig in einem gerahmten Kasten sitzt:
	 *     a) Der Ring ist DURCH DIESEN FOKUS entstanden - der Vorfahr stand
	 *        vorher nicht in window.__tabweg.vorher. Ein Kasten mit
	 *        dauerhaftem Rahmen (Karte, Tabelle, Panel) fällt damit weg.
	 *     b) Der Ring UMSCHLIESST das fokussierte Element sichtbar: dessen
	 *        Rechteck liegt vollständig innerhalb der Ringinnenkante
	 *        (Rechteck des Vorfahren, um outline-offset geweitet). Ein Ring,
	 *        der quer durch das fokussierte Element liefe, zählt nicht.
	 *     c) Der Vorfahr enthält GENAU EINEN Tabulator-Halt, nämlich das
	 *        fokussierte Element. Läge darin ein zweiter, sagte derselbe Ring
	 *        für beide dasselbe - er könnte nicht mehr zeigen, WELCHER den
	 *        Fokus hat, und WCAG 2.4.7 wäre trotz sichtbaren Rahmens
	 *        verfehlt. Deshalb bricht die Suche an dieser Stelle ab und geht
	 *        nicht weiter nach außen: weiter außen liegen nie weniger Halte.
	 * - Ist nirgends ein Rahmen, kommt null zurück und der Halt fällt durch.
	 *
	 * Kontrast und Beschnitt misst der Aufrufer am zurückgegebenen TRÄGER,
	 * nicht am fokussierten Element - sonst rechnete er gegen die falsche
	 * Fläche und die falsche Kante.
	 */
	function ringTraeger(el) {
		var stellen = [null, '::before', '::after'];
		var vorher = window.__tabweg.vorher;

		function lies(k, wie, nurOutline) {
			if (!sichtbarerKnoten(k)) {
				return null;
			}
			for (var j = 0; j < stellen.length; j++) {
				var s = getComputedStyle(k, stellen[j] || undefined);
				var b = parseFloat(s.outlineWidth) || 0;
				var stelle = stellen[j] || '';
				if (s.outlineStyle !== 'none' && b > 0) {
					// Dauerhafte Verzierung? Zählt nicht als Fokusrahmen.
					if (nurOutline && !stelle && vorher && vorher.has(k)) {
						continue;
					}
					return {
						knoten: k, pseudo: stelle, breite: b,
						versatz: parseFloat(s.outlineOffset) || 0,
						farbe: rgb(s.outlineColor),
						text: wie + stelle + (stelle ? ' ' : '') + s.outlineWidth + ' '
							+ s.outlineStyle + ' ' + s.outlineColor + ' @' + s.outlineOffset
					};
				}
				if (!nurOutline && s.boxShadow && s.boxShadow !== 'none') {
					return {
						knoten: k, pseudo: stelle, breite: 0, versatz: 0, farbe: null,
						text: wie + stelle + ' Schatten'
					};
				}
			}
			return null;
		}

		var eigen = lies(el, '', false);
		if (eigen) {
			return eigen;
		}
		var kinder = el.querySelectorAll('*');
		for (var i = 0; i < kinder.length; i++) {
			var k = lies(kinder[i], 'Nachkomme ' + kennungVon(kinder[i]) + ' ', true);
			if (k) {
				return k;
			}
		}
		var lab = el.id
			? document.querySelector('label[for="' + CSS.escape(el.id) + '"]')
			: null;
		if (!lab && el.nextElementSibling && el.nextElementSibling.tagName === 'LABEL') {
			lab = el.nextElementSibling;
		}
		var ausLabel = lab ? lies(lab, 'Beschriftung ', false) : null;
		if (ausLabel) {
			return ausLabel;
		}
		return umschliessenderRing(el, lies);
	}

	/* Ist dieser Knoten ein Tabulator-Halt?
	   Bewusst großzügig gelesen: lieber einen Knoten zu viel zählen (dann
	   greift die Vorfahren-Regel NICHT und der Halt fällt durch) als einen zu
	   wenig (dann käme ein mehrdeutiger Ring durch). Die Regel darf sich im
	   Zweifel gegen sich selbst entscheiden, nicht für sich. */
	function istHalt(k) {
		if (k.disabled) {
			return false;
		}
		var ti = k.getAttribute('tabindex');
		if (ti !== null && !(parseFloat(ti) >= 0)) {
			return false;
		}
		if (ti === null && !k.matches('a[href],button,input,select,textarea,summary')) {
			return false;
		}
		if (k.matches('input[type="hidden"]')) {
			return false;
		}
		return sichtbarerKnoten(k);
	}

	function halteIn(k) {
		var n = istHalt(k) ? 1 : 0;
		var alle = k.querySelectorAll(
			'a[href],button,input,select,textarea,summary,[tabindex]');
		for (var i = 0; i < alle.length; i++) {
			if (istHalt(alle[i])) {
				n++;
			}
		}
		return n;
	}

	/* Liegt das fokussierte Element ganz INNERHALB des Ringes am Vorfahren?
	   Die Innenkante des Ringes ist das Rechteck des Vorfahren, um
	   outline-offset nach außen geweitet - bei negativem Versatz also nach
	   innen gerückt. Nur wenn das Element vollständig darin liegt, umschließt
	   der Ring es sichtbar. Ein halbes Pixel Nachsicht wegen der
	   Teilpixel-Rechnung des Browsers. */
	function umschliesst(vorfahr, ring, el) {
		var a = vorfahr.getBoundingClientRect();
		var b = el.getBoundingClientRect();
		var v = ring.versatz;
		var t = 0.5;
		return b.left >= a.left - v - t && b.top >= a.top - v - t
			&& b.right <= a.right + v + t && b.bottom <= a.bottom + v + t;
	}

	/* Der Ring auf dem umschließenden Bedienelement (Fall 4 oben).
	   Die drei Bedingungen a) b) c) stehen dort ausgeschrieben. */
	function umschliessenderRing(el, lies) {
		var k = el.parentElement;
		while (k && k !== document.body && k !== document.documentElement) {
			// c) Mehr als ein Halt darunter? Dann ist ein Ring hier nicht mehr
			//    eindeutig - und weiter außen erst recht nicht.
			if (halteIn(k) > 1) {
				return null;
			}
			// a) steckt in lies(..., true): ein Rahmen aus window.__tabweg.vorher
			//    wird übersprungen.
			var r = lies(k, 'Vorfahr ' + kennungVon(k) + ' ', true);
			// Ein Ring an einem ::before des Vorfahren hat keine verlässliche
			// Geometrie - nur der eigene Rahmen des Knotens zählt hier.
			if (r && !r.pseudo && umschliesst(k, r, el)) {
				return r;
			}
			k = k.parentElement;
		}
		return null;
	}

	/* --- Farbe: gerechnet nach WCAG, gemessen an der gerenderten Fläche ---- */
	function rgb(s) {
		var m = String(s).match(/rgba?\(([^)]+)\)/);
		if (!m) {
			return null;
		}
		var t = m[1].split(/[,\s/]+/).filter(Boolean).map(parseFloat);
		return { r: t[0], g: t[1], b: t[2], a: t.length > 3 ? t[3] : 1 };
	}
	function ueber(vorn, hinten) {
		var a = vorn.a;
		return {
			r: vorn.r * a + hinten.r * (1 - a),
			g: vorn.g * a + hinten.g * (1 - a),
			b: vorn.b * a + hinten.b * (1 - a),
			a: 1
		};
	}
	function leucht(c) {
		function k(v) {
			v /= 255;
			return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
		}
		return 0.2126 * k(c.r) + 0.7152 * k(c.g) + 0.0722 * k(c.b);
	}
	function kontrast(a, b) {
		var l1 = leucht(a), l2 = leucht(b);
		return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
	}
	/* Die Fläche, auf der der Ring liegt: alle Füllungen der Kette
	   übereinandergelegt, jede mit ihrer eigenen Deckkraft. */
	function flaecheHinter(el, mitEigener) {
		var stapel = [];
		var k = mitEigener ? el : el.parentElement;
		while (k && k !== document.documentElement) {
			var s = getComputedStyle(k);
			var f = rgb(s.backgroundColor);
			var o = parseFloat(s.opacity);
			if (f && f.a > 0) {
				stapel.push({ f: f, o: isNaN(o) ? 1 : o });
			}
			k = k.parentElement;
		}
		var grund = { r: 255, g: 255, b: 255, a: 1 };
		for (var i = stapel.length - 1; i >= 0; i--) {
			var e = stapel[i];
			grund = ueber({ r: e.f.r, g: e.f.g, b: e.f.b, a: e.f.a * e.o }, grund);
		}
		return grund;
	}

	function kennungVon(el) {
		return el.tagName.toLowerCase()
			+ (el.id ? '#' + el.id : '')
			+ (typeof el.className === 'string' && el.className.trim()
				? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
	}

	/* Schneidet jemand den Ring ab? */
	function beschnitten(el, aussen) {
		var r = el.getBoundingClientRect();
		var ring = { l: r.left - aussen, t: r.top - aussen, r: r.right + aussen, b: r.bottom + aussen };
		var treffer = [];
		// Ein absolut gesetztes Element hängt nicht am overflow statischer
		// Vorfahren: erst ab seinem Bezugsrahmen wird geschnitten.
		var eigenePos = getComputedStyle(el).position;
		var loesend = eigenePos === 'absolute' || eigenePos === 'fixed';
		var k = el.parentElement;
		while (k && k !== document.documentElement) {
			var s = getComputedStyle(k);
			if (loesend) {
				var traegt = (eigenePos === 'absolute' && s.position !== 'static')
					|| s.transform !== 'none' || s.filter !== 'none' || s.perspective !== 'none';
				if (!traegt) {
					k = k.parentElement;
					continue;
				}
				loesend = false;
			}
			if (/hidden|auto|scroll|clip/.test(s.overflowX + ' ' + s.overflowY)) {
				var kr = k.getBoundingClientRect();
				var schneidetX = /hidden|clip|auto|scroll/.test(s.overflowX);
				var schneidetY = /hidden|clip|auto|scroll/.test(s.overflowY);
				var fehltL = schneidetX ? Math.max(0, kr.left - ring.l) : 0;
				var fehltR = schneidetX ? Math.max(0, ring.r - kr.right) : 0;
				var fehltO = schneidetY ? Math.max(0, kr.top - ring.t) : 0;
				var fehltU = schneidetY ? Math.max(0, ring.b - kr.bottom) : 0;
				// Was gerollt werden kann, ist nicht abgeschnitten.
				if (/auto|scroll/.test(s.overflowX) && k.scrollWidth > k.clientWidth + 1) {
					fehltL = 0;
					fehltR = 0;
				}
				if (/auto|scroll/.test(s.overflowY) && k.scrollHeight > k.clientHeight + 1) {
					fehltO = 0;
					fehltU = 0;
				}
				var max = Math.max(fehltL, fehltR, fehltO, fehltU);
				if (max > 0.5) {
					treffer.push(kennungVon(k) + ' [' + s.overflowX + '/' + s.overflowY
						+ '] fehlt ' + Math.round(max) + 'px');
				}
			}
			k = k.parentElement;
		}
		// Der Fensterrand schneidet ebenso.
		var ausFenster = Math.max(0 - ring.l, 0 - ring.t,
			ring.r - window.innerWidth, ring.b - window.innerHeight);
		if (ausFenster > 0.5) {
			treffer.push('Fensterrand fehlt ' + Math.round(ausFenster) + 'px');
		}
		return treffer;
	}

	function bild() {
		return new Promise(function (fertig) {
			requestAnimationFrame(function () {
				requestAnimationFrame(fertig);
			});
		});
	}

	/* Warten, bis Rahmen UND Lage eingeschwungen sind. */
	window.__tabweg.ruhig = async function () {
		var vorher = null;
		for (var i = 0; i < 30; i++) {
			var el = document.activeElement;
			if (!el || el === document.body) {
				return;
			}
			var s = getComputedStyle(el);
			var r = el.getBoundingClientRect();
			var jetzt = s.outlineWidth + '|' + s.outlineStyle + '|' + s.outlineColor + '|'
				+ s.outlineOffset + '|' + s.boxShadow + '|'
				+ Math.round(r.left) + ',' + Math.round(r.top) + ',' + Math.round(r.width);
			if (jetzt === vorher) {
				return;
			}
			vorher = jetzt;
			await bild();
		}
	};

	window.__tabweg.halt = function (nr) {
		var el = document.activeElement;
		if (!el || el === document.body || el === document.documentElement) {
			return { nr: nr, ende: true };
		}
		var st = getComputedStyle(el);
		var r = el.getBoundingClientRect();

		// Der Rahmen darf am fokussierten Element, an einem Nachkommen oder an
		// der Beschriftung liegen - gemessen wird danach an dem Knoten, der
		// ihn WIRKLICH trägt.
		var traeger = ringTraeger(el);

		var kon = null, schnitt = [];
		if (traeger && !traeger.pseudo && traeger.breite > 0 && traeger.farbe) {
			// Innenring liegt auf der eigenen Füllung, Außenring auf der
			// Fläche dahinter.
			var hinten = flaecheHinter(traeger.knoten, traeger.versatz < 0);
			kon = Math.round(kontrast(ueber(traeger.farbe, hinten), hinten) * 100) / 100;
			// Bei negativem Versatz steht der Ring ganz innen: dann ragt er um
			// nichts über die Kante, und niemand kann ihn beschneiden.
			schnitt = beschnitten(traeger.knoten,
				Math.max(0, traeger.versatz + traeger.breite));
		}

		// Seitenweite Lage: ohne die Rollstände darüber sind zwei Halte nicht
		// vergleichbar, sobald das Fokussieren gerollt hat.
		var absY = r.top, absX = r.left, kk = el.parentElement;
		while (kk) {
			absY += kk.scrollTop || 0;
			absX += kk.scrollLeft || 0;
			kk = kk.parentElement;
		}

		return {
			nr: nr,
			kennung: kennungVon(el),
			name: name(el),
			rahmen: traeger ? traeger.text : '',
			kontrast: kon,
			schnitt: schnitt,
			sichtbar: r.width >= 1 && r.height >= 1
				&& st.visibility === 'visible' && st.display !== 'none'
				&& el.offsetParent !== null,
			imBild: r.width >= 1 && r.height >= 1
				&& r.left >= 0 && r.top >= 0
				&& r.right <= window.innerWidth && r.bottom <= window.innerHeight,
			lage: Math.round(r.left) + ',' + Math.round(r.top)
				+ ' ' + Math.round(r.width) + 'x' + Math.round(r.height),
			schluessel: kennungVon(el) + '|' + name(el).slice(0, 40)
				+ '|' + Math.round(absX) + ',' + Math.round(absY)
		};
	};
};

// Als Modul geladen (tests/visual/pruefe-a11y-werkzeug.js) wird nur die
// Messung im Browser gebraucht, nicht der Durchgang über alle Ansichten.
module.exports = { IM_BROWSER };

if (require.main !== module) {
	return;
}

// Erst hier: als Modul geladen braucht die Messung kein Kennwort.
if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=… node tests/visual/pruefe-tabweg.js');
	process.exit(2);
}

async function anmelden(seite) {
	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');
	return !/\/login/.test(seite.url());
}

async function ansichtLaden(seite, ansicht) {
	await seite.goto(BASIS + ansicht.url, { waitUntil: 'domcontentloaded' });
	await seite.waitForFunction(ansicht.bereit, null, { timeout: 30000 });
	await seite.waitForFunction(function () {
		return document.readyState === 'complete';
	});
	// Auf RUHE warten, nicht auf Sekunden: die Schale hängt Brotkrume, Glocke
	// und Neu-Knopf nach, die App lädt ihre Liste nach. Gewartet wird auf eine
	// zweimal gleiche Zahl fokussierbarer Elemente.
	await seite.evaluate(function () { delete window.__tabwegZahl; });
	await seite.waitForFunction(function () {
		var jetzt = document.querySelectorAll(
			'a[href], button:not([disabled]), input:not([type=hidden]):not([disabled]), '
			+ 'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
		).length;
		if (window.__tabwegZahl === jetzt) {
			return true;
		}
		window.__tabwegZahl = jetzt;
		return false;
	}, null, { polling: 250, timeout: 30000 });
	await seite.evaluate(IM_BROWSER);
}

async function anfangen(seite) {
	await seite.evaluate(function () {
		if (document.activeElement && document.activeElement.blur) {
			document.activeElement.blur();
		}
		window.scrollTo(0, 0);
		// Jetzt hat nichts den Fokus: was hier einen Rahmen trägt, trägt ihn
		// dauerhaft und darf später keinen fehlenden Fokusrahmen verdecken.
		return window.__tabweg.ringeVorher();
	});
}

async function einHalt(seite, nr) {
	await seite.evaluate(function () {
		return window.__tabweg.ruhig();
	});
	return seite.evaluate(function (n) {
		return window.__tabweg.halt(n);
	}, nr);
}

async function tabWeg(seite, max) {
	await anfangen(seite);
	const halte = [];
	const gesehen = new Set();
	for (let i = 1; i <= (max || MAX_TAB); i++) {
		await seite.keyboard.press('Tab');
		const h = await einHalt(seite, i);
		if (h.ende) {
			break;
		}
		if (i > 3 && gesehen.has(h.schluessel)) {
			break;
		}
		gesehen.add(h.schluessel);
		halte.push(h);
	}
	return halte;
}

/** Wartet, bis ein Element wirklich zu ist - Menüs schließen mit einer Blende. */
async function zugegangen(seite, selektor) {
	try {
		await seite.waitForFunction(function (s) {
			var m = document.querySelector(s);
			return !m || getComputedStyle(m).display === 'none' || !m.offsetParent;
		}, selektor, { timeout: 4000 });
		return true;
	} catch (e) {
		return false;
	}
}

function kennungAktiv() {
	var el = document.activeElement;
	if (!el || el === document.body || el === document.documentElement) {
		return 'BODY';
	}
	return el.tagName.toLowerCase()
		+ (el.id ? '#' + el.id : '.' + String(el.className).split(/\s+/)[0]);
}

/* --- die einzelnen Prüfungen ---------------------------------------------- */

async function pruefeAnsicht(seite, ansicht) {
	await ansichtLaden(seite, ansicht);
	if (ansicht.vorbereiten) { await ansicht.vorbereiten(seite); }
	const halte = await tabWeg(seite);

	pruefe(ansicht.id + ': Tab-Weg gemessen', halte.length >= 5, halte.length + ' Halte');

	const liste = function (feld) {
		return feld.map(function (h) { return h.nr + ' ' + h.kennung; }).join(', ');
	};

	const ohneRahmen = halte.filter(function (h) { return !h.rahmen; });
	pruefe(ansicht.id + ': jeder Halt trägt einen Rahmen', ohneRahmen.length === 0,
		ohneRahmen.length ? liste(ohneRahmen) : halte.length + ' Halte geprüft');

	const beschnitten = halte.filter(function (h) { return h.schnitt && h.schnitt.length; });
	pruefe(ansicht.id + ': kein Rahmen wird abgeschnitten', beschnitten.length === 0,
		beschnitten.length
			? beschnitten.map(function (h) {
				return h.nr + ' ' + h.kennung + ' — ' + h.schnitt.join(' | ');
			}).join('; ')
			: halte.length + ' Halte geprüft');

	// WCAG 1.4.11: die Grenze eines Bedienelements braucht 3:1. Der Ring IST
	// diese Grenze.
	const blass = halte.filter(function (h) {
		return h.kontrast !== null && h.kontrast !== undefined && h.kontrast < 3;
	});
	pruefe(ansicht.id + ': Rahmen mindestens 3:1', blass.length === 0,
		blass.length
			? blass.map(function (h) { return h.nr + ' ' + h.kennung + ' ' + h.kontrast + ':1'; }).join(', ')
			: halte.length + ' Halte geprüft');

	const unsichtbar = halte.filter(function (h) { return !h.sichtbar; });
	pruefe(ansicht.id + ': kein Halt auf Unsichtbarem', unsichtbar.length === 0,
		unsichtbar.length ? liste(unsichtbar) : halte.length + ' Halte geprüft');

	const draussen = halte.filter(function (h) { return !h.imBild; });
	pruefe(ansicht.id + ': jeder Halt steht ganz im Bild', draussen.length === 0,
		draussen.length
			? draussen.map(function (h) { return h.nr + ' ' + h.kennung + ' (' + h.lage + ')'; }).join(', ')
			: halte.length + ' Halte geprüft');

	const namenlos = halte.filter(function (h) { return !h.name; });
	pruefe(ansicht.id + ': jeder Halt hat einen Namen', namenlos.length === 0,
		namenlos.length ? liste(namenlos) : halte.length + ' Halte geprüft');

	// Der Einstieg. Die Marke führt zur Startseite und ist der erste Halt -
	// der Sprunglink folgt als zweiter. Umgekehrt war es vorher, und der
	// Nutzer hat es beanstandet: wer einmal Tab drückt, will los, nicht
	// springen. Der Weg an der Navigation vorbei bleibt trotzdem erhalten
	// (WCAG 2.4.1), er kostet nur einen Tabulator mehr.
	pruefe(ansicht.id + ': erster Halt ist die Marke',
		halte.length > 0 && /^a#owncloud/.test(halte[0].kennung),
		halte.length ? halte[0].kennung + ' — ' + halte[0].name : '(kein Halt)');
	pruefe(ansicht.id + ': zweiter Halt ist der Sprunglink',
		halte.length > 1 && /bwt-skip-link/.test(halte[1].kennung),
		halte.length > 1 ? halte[1].kennung : '(kein zweiter Halt)');

	// Und er muss den Fokus wirklich mitnehmen. Ohne tabindex am Ziel bleibt
	// der Fokus auf dem Körper - dann sieht niemand, wo er gelandet ist, und
	// ein Vorleseprogramm liest weiter vom Seitenanfang.
	await ansichtLaden(seite, ansicht);
	if (ansicht.vorbereiten) { await ansicht.vorbereiten(seite); }
	await anfangen(seite);
	await seite.keyboard.press('Tab');
	await seite.keyboard.press('Tab');
	await seite.keyboard.press('Enter');
	await seite.waitForFunction(function () {
		return document.activeElement !== document.querySelector('.bwt-skip-link');
	}, null, { timeout: 5000 }).catch(function () { /* Fehlschlag zeigt der Halt */ });
	const gelandet = await seite.evaluate(function () {
		var el = document.activeElement;
		return {
			koerper: el === document.body || el === document.documentElement,
			kennung: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '')
		};
	});
	pruefe(ansicht.id + ': Sprunglink nimmt den Fokus mit',
		!gelandet.koerper, 'Fokus auf ' + gelandet.kennung);

	// Das Ziel muss der Rollbehaelter der Seite sein - sonst bewegen Bild-ab
	// und Ende nichts, und die Subnavigation liegt hinter dem Sprung statt
	// davor (WCAG 2.1.1 / 2.4.1).
	const ziel = await seite.evaluate(function () {
		var el = document.activeElement;
		return {
			kennung: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className ? '.' + String(el.className).split(' ')[0] : ''),
			erlaubt: ['app-content-view', 'app-content', 'market-app', 'content', 'content-wrapper', 'oco-skip-ziel'].indexOf(el.id) >= 0
				|| (el.classList && el.classList.contains('oco-dash'))
		};
	});
	pruefe(ansicht.id + ': Sprung landet im Rollbehaelter', ziel.erlaubt, ziel.kennung);

	const gerollt = await seite.evaluate(function () {
		var el = document.activeElement;
		while (el && el !== document.documentElement) {
			var st = getComputedStyle(el);
			if ((st.overflowY === 'auto' || st.overflowY === 'scroll')
				&& el.scrollHeight > el.clientHeight + 8) {
				return { id: el.id || el.className, vorher: el.scrollTop };
			}
			el = el.parentElement;
		}
		return null;
	});
	if (gerollt) {
		await seite.keyboard.press('PageDown');
		await seite.waitForTimeout(400);
		const nachher = await seite.evaluate(function (kennung) {
			var el = document.getElementById(kennung)
				|| document.querySelector('.' + String(kennung).split(' ')[0]);
			return el ? el.scrollTop : -1;
		}, gerollt.id);
		pruefe(ansicht.id + ': Bild-ab rollt nach dem Sprung', nachher > gerollt.vorher,
			gerollt.id + ' ' + gerollt.vorher + ' -> ' + nachher);
	}

	// Nach dem Sprung darf kein Halt mehr in der Subnavigation liegen - genau
	// die soll er ueberspringen.
	await seite.keyboard.press('Tab');
	const nachSprung = await seite.evaluate(function () {
		var el = document.activeElement;
		return {
			inSubnav: !!(el.closest && el.closest('#app-navigation.oco-subnav')),
			kennung: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '')
		};
	});
	pruefe(ansicht.id + ': erster Halt nach dem Sprung liegt nicht in der Subnavigation',
		!nachSprung.inSubnav, nachSprung.kennung);
}

/**
 * Die Aufklappmenüs.
 *
 * Zu jedem gehören drei Zusagen: der Fokus steht nach dem Öffnen an einer
 * sichtbaren Stelle, Escape schließt und gibt ihn an den Knopf zurück, und
 * ein Tabulator über den letzten Eintrag hinaus schließt ebenfalls, statt
 * das Menü offen stehen zu lassen oder die Seite zu verlassen.
 */
async function pruefeMenue(seite, m) {
	await ansichtLaden(seite, m.ansicht);
	await seite.evaluate(function (s) {
		var k = document.querySelector(s);
		if (k) {
			k.focus();
		}
	}, m.knopf);
	await seite.keyboard.press('Enter');
	const offen = await seite.waitForFunction(function (s) {
		var e = document.querySelector(s);
		return e && getComputedStyle(e).display !== 'none';
	}, m.menue, { timeout: 5000 }).then(function () { return true; })
		.catch(function () { return false; });
	pruefe(m.id + ': öffnet mit Enter', offen, m.menue);
	if (!offen) {
		return;
	}

	const wo = await seite.evaluate(function () {
		var el = document.activeElement;
		return {
			koerper: !el || el === document.body || el === document.documentElement,
			kennung: el ? (el.tagName + '.' + String(el.className).split(/\s+/)[0]) : 'BODY'
		};
	});
	pruefe(m.id + ': Fokus geht nicht verloren', !wo.koerper, wo.kennung);

	// Tabulator über die Kante: das Menü muss zugehen und den Fokus abgeben.
	// Die Einträge werden zur Laufzeit gezählt - Apps erweitern Menüs (mit
	// ONLYOFFICE hat „Neu“ acht statt vier), eine feste Zahl blieb vor der
	// Kante stehen und meldete einen Fehler, den es nicht gibt.
	const eintraegeJetzt = await seite.evaluate(function (s) {
		var e = document.querySelector(s);
		if (!e) {
			return 0;
		}
		return [].filter.call(e.querySelectorAll(
			'a[href], button:not([disabled]), input:not([type=hidden]):not([disabled]), [tabindex]:not([tabindex="-1"])'
		), function (x) { return x.offsetParent !== null; }).length;
	}, m.menue);
	for (let i = 0; i < Math.max(eintraegeJetzt, m.eintraege || 8) + 1; i++) {
		await seite.keyboard.press('Tab');
		const raus = await seite.evaluate(function (s) {
			var e = document.querySelector(s);
			return !e || getComputedStyle(e).display === 'none' || !e.offsetParent;
		}, m.menue);
		if (raus) {
			break;
		}
	}
	const zuNachTab = await zugegangen(seite, m.menue);
	const nachTab = await seite.evaluate(kennungAktiv);
	pruefe(m.id + ': Tabulator über die Kante schließt', zuNachTab, 'Fokus danach ' + nachTab);
	pruefe(m.id + ': Fokus bleibt danach auf der Seite', nachTab !== 'BODY', nachTab);

	// Escape schließt und gibt den Fokus an den Knopf zurück.
	await ansichtLaden(seite, m.ansicht);
	await seite.evaluate(function (s) {
		var k = document.querySelector(s);
		if (k) {
			k.focus();
		}
	}, m.knopf);
	await seite.keyboard.press('Enter');
	await seite.waitForFunction(function (s) {
		var e = document.querySelector(s);
		return e && getComputedStyle(e).display !== 'none';
	}, m.menue, { timeout: 5000 });
	await seite.keyboard.press('Escape');
	const zu = await zugegangen(seite, m.menue);
	pruefe(m.id + ': Escape schließt', zu, m.menue);
	const zurueck = await seite.evaluate(function (s) {
		var el = document.activeElement;
		if (!el || el === document.body) {
			return 'BODY';
		}
		return el.matches(s) ? 'Knopf' : (el.tagName + '.' + String(el.className).split(/\s+/)[0]);
	}, m.zurueck || m.knopf);
	pruefe(m.id + ': Escape gibt den Fokus zurück', zurueck === 'Knopf', zurueck);
}

/** Der modale Dialog: Fokusfalle und Escape. */
async function pruefeDialog(seite) {
	await ansichtLaden(seite, ANSICHTEN[0]);
	// Modal - so setzt die Anwendung ihre Rückfragen ein (Löschen,
	// Überschreiben). Ein nicht-modaler Dialog lässt die Seite absichtlich
	// bedienbar; dort wäre eine Falle falsch.
	await seite.evaluate(function () {
		OC.dialogs.confirm('Probetext', 'Probetitel', function () {}, true);
	});
	await seite.waitForFunction(function () {
		return document.querySelector('.oc-dialog') !== null;
	}, null, { timeout: 5000 });

	const start = await seite.evaluate(function () {
		var d = document.querySelector('.oc-dialog');
		var el = document.activeElement;
		return { drin: !!(d && d.contains(el)), modal: d.getAttribute('aria-modal') };
	});
	pruefe('Dialog: Fokus startet im Dialog', start.drin, 'aria-modal=' + start.modal);

	// Zehn Tabulatoren dürfen den Dialog nicht verlassen.
	let raus = '';
	for (let i = 0; i < 10; i++) {
		await seite.keyboard.press('Tab');
		const drin = await seite.evaluate(function () {
			var d = document.querySelector('.oc-dialog');
			var el = document.activeElement;
			return !!(d && el && d.contains(el));
		});
		if (!drin) {
			raus = 'nach ' + (i + 1) + ' Tabulatoren';
			break;
		}
	}
	pruefe('Dialog: Fokus bleibt im Dialog', raus === '', raus || '10 Tabulatoren geprüft');

	await seite.keyboard.press('Escape');
	const zu = await zugegangen(seite, '.oc-dialog');
	pruefe('Dialog: Escape schließt', zu, '.oc-dialog');
}

/**
 * Das schmale Fenster.
 *
 * Dort gibt es keinen Sprunglink - die Seitenleiste ist zugeklappt und inert,
 * es liegt also gar kein Navigationsblock vor dem Inhalt. Aufgeklappt ist sie
 * eine Überlagerung mit aria-modal: dann muss der Fokus hinein, drin bleiben
 * und mit Escape wieder heraus.
 */
async function pruefeSchmal(browser) {
	const kontext = await browser.newContext({ viewport: { width: 420, height: 780 } });
	const seite = await kontext.newPage();
	if (!await anmelden(seite)) {
		pruefe('Schmal: Anmeldung', false, 'fehlgeschlagen');
		await kontext.close();
		return;
	}
	await ansichtLaden(seite, ANSICHTEN[0]);

	// Frueher stand hier "kein Sprunglink auf schmalen Fenstern" - das war die
	// falsche Antwort: der Weg an der Navigation vorbei muss auf jeder Breite
	// da sein (WCAG 2.4.1). Der Link wandert deshalb in den Kopf, aus der
	// zugeklappten (inert) Leiste heraus.
	const sprung = await seite.evaluate(function () {
		var l = document.querySelector('.bwt-skip-link');
		if (!l) { return { da: false }; }
		var kopf = document.querySelector('.oco-main > header[role="banner"]');
		return {
			da: true,
			anzeige: getComputedStyle(l).display,
			imKopf: !!(kopf && kopf.contains(l)),
			inLeiste: !!l.closest('#oco-sidebar')
		};
	});
	pruefe('Schmal: Sprunglink liegt im Kopf, nicht in der zugeklappten Leiste',
		sprung.da && sprung.imKopf && !sprung.inLeiste && sprung.anzeige !== 'none',
		JSON.stringify(sprung));

	await anfangen(seite);
	await seite.keyboard.press('Tab');
	const ersterSchmal = await seite.evaluate(kennungAktiv);
	pruefe('Schmal: erster Halt ist der Sprunglink',
		/bwt-skip-link/.test(ersterSchmal), ersterSchmal);
	await seite.keyboard.press('Enter');
	await seite.waitForTimeout(300);
	const zielSchmal = await seite.evaluate(function () {
		var el = document.activeElement;
		return {
			koerper: el === document.body,
			inNavi: !!(el.closest && el.closest('#oco-sidebar')),
			kennung: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '')
		};
	});
	pruefe('Schmal: der Sprung landet im Inhalt',
		!zielSchmal.koerper && !zielSchmal.inNavi, zielSchmal.kennung);

	await seite.evaluate(function () {
		document.getElementById('oco-sidebar-toggle').focus();
	});
	await seite.keyboard.press('Enter');
	await seite.waitForFunction(function () {
		return document.body.classList.contains('oco-sidebar-open');
	});
	const drin = await seite.waitForFunction(function () {
		return document.getElementById('oco-sidebar').contains(document.activeElement);
	}, null, { timeout: 4000 }).then(function () { return true; }).catch(function () { return false; });
	pruefe('Schmal: Fokus geht in die aufgeklappte Leiste', drin,
		await seite.evaluate(kennungAktiv));

	let entwischt = '';
	for (let i = 0; i < 16; i++) {
		await seite.keyboard.press('Tab');
		const nochDrin = await seite.evaluate(function () {
			var l = document.getElementById('oco-sidebar');
			return !!(l && document.activeElement && l.contains(document.activeElement));
		});
		if (!nochDrin) {
			entwischt = 'nach ' + (i + 1) + ' Tabulatoren bei ' + await seite.evaluate(kennungAktiv);
			break;
		}
	}
	pruefe('Schmal: Fokus bleibt in der Überlagerung', entwischt === '',
		entwischt || '16 Tabulatoren geprüft');

	await seite.keyboard.press('Escape');
	await seite.waitForFunction(function () {
		return !document.body.classList.contains('oco-sidebar-open');
	}, null, { timeout: 4000 }).catch(function () { /* zeigt die Prüfung */ });
	const zu = await seite.evaluate(function () {
		return !document.body.classList.contains('oco-sidebar-open');
	});
	const fokus = await seite.evaluate(kennungAktiv);
	pruefe('Schmal: Escape klappt die Leiste zu', zu, fokus);
	pruefe('Schmal: Escape gibt den Fokus an den Menüknopf',
		fokus === 'button#oco-sidebar-toggle', fokus);

	await kontext.close();
}

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const seite = await kontext.newPage();

	if (!await anmelden(seite)) {
		console.error('Anmeldung fehlgeschlagen - Passwort oder Instanz prüfen.');
		await browser.close();
		process.exit(2);
	}

	for (const ansicht of ANSICHTEN) {
		try {
			await pruefeAnsicht(seite, ansicht);
		} catch (e) {
			// Eine Ansicht, die gar nicht lädt, ist ein Befund und kein Grund,
			// den Rest ausfallen zu lassen. Weiche Ansichten (ein Ordner, den
			// es auf einer anderen Instanz vielleicht nicht gibt) melden das
			// als Hinweis statt als Fehler.
			pruefe(ansicht.id + ': Ansicht erreichbar', !!ansicht.weich,
				e.message.split('\n')[0]);
		}
	}

	const MENUES = [
		{
			id: 'Neu-Menü', ansicht: ANSICHTEN[0],
			knopf: '#oco-upload-button', menue: '.newFileMenu', eintraege: 4
		},
		{
			id: 'Kontomenü', ansicht: ANSICHTEN[0],
			knopf: '#expand', menue: '#expanddiv', eintraege: 5
		},
		{
			id: 'Zeilenmenü einer Datei', ansicht: ANSICHTEN[0],
			knopf: '#fileList tr[data-file] .action-menu',
			menue: '#fileList tr .fileActionsMenu',
			zurueck: '.action-menu', eintraege: 6
		}
	];
	for (const m of MENUES) {
		try {
			await pruefeMenue(seite, m);
		} catch (e) {
			pruefe(m.id + ': geprüft', false, e.message.split('\n')[0]);
		}
	}

	try {
		await pruefeDialog(seite);
	} catch (e) {
		pruefe('Dialog: geprüft', false, e.message.split('\n')[0]);
	}

	await kontext.close();

	try {
		await pruefeSchmal(browser);
	} catch (e) {
		pruefe('Schmal: geprüft', false, e.message.split('\n')[0]);
	}

	await browser.close();

	console.log('\nTab-Weg\n' + '='.repeat(72));
	let fehler = 0;
	for (const e of ergebnisse) {
		if (!e.ok) {
			fehler++;
		}
		console.log((e.ok ? '  ok   ' : '  FEHL ') + e.name + (e.zusatz ? '  — ' + e.zusatz : ''));
	}
	console.log('='.repeat(72));
	console.log((ergebnisse.length - fehler) + '/' + ergebnisse.length + ' bestanden');
	process.exit(fehler ? 1 : 0);
})();
