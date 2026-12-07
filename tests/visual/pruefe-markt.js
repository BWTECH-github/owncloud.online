/**
 * Der Markt neben der Einstellungs-Navigation - Abnahme.
 *
 * Geprueft wird der Auftrag "die Einstellungs-Navigation bleibt stehen, wenn
 * man den Markt oeffnet", und zwar an dem, was ein Mensch sieht und bedient,
 * nicht am Markup:
 *
 *   1  Die Einstellungs-Navigation steht auf der Marktseite links und fuehrt
 *      ohne Umweg in jeden anderen Einstellungsbereich (echter Klick, echte
 *      Zieladresse).
 *   2  Die Marktspalte steht DANEBEN, nicht darueber und nicht darunter.
 *   3  Der Markt funktioniert weiter: Katalog laedt, Kategorie filtert,
 *      installierte Apps sind zu sehen, das Suchfeld greift.
 *   4  Beide Spalten sehen aus wie ein Produkt: gleiche Breite, gleiche
 *      Schrift, gleiche Eintragshoehe, gleiche Farbe des aktiven Eintrags,
 *      gleiche Gruppenueberschrift.
 *   5  Man erkennt, wo man ist: "Markt" ist links aktiv UND traegt
 *      aria-current, in der Marktspalte ist der offene Bereich markiert.
 *   6  Der Tabulator laeuft ohne Sprung ueber beide Spalten, und jeder Halt
 *      darin traegt einen sichtbaren Rahmen mit mindestens 3:1.
 *   7  Bei 1440, 1280 und 1024 nutzbar: kein waagerechtes Rollen, und keine
 *      Kachel breiter als ihr Behaelter.
 *   8  Ist die Markt-App abgeschaltet, sieht die Einstellungsseite normal aus
 *      und der Eintrag ist weg (die App wird dafuer wirklich ab- und wieder
 *      angeschaltet).
 *
 * MESSFALLEN, die hier ausgeschaltet sind - wer das Skript aendert, lasse sie
 * ausgeschaltet:
 *
 * - Nie auf Sekunden warten, immer auf eine Bedingung (waitForFunction).
 * - Der Fokusrahmen wird EINGEBLENDET. Gemessen wird erst, wenn zwei
 *   Messungen im Abstand von mindestens 120 ms gleich sind - NICHT ueber
 *   requestAnimationFrame, der feuert vor dem Ende des Uebergangs.
 * - :focus-visible greift in Chrome nach einem MAUSKLICK nicht. Fokussiert
 *   wird deshalb mit der Tastatur.
 * - Der Ring darf am Element, an einem Nachkommen oder am umschliessenden
 *   Bedienelement liegen (dieselbe Regel wie ringTraeger() in
 *   tests/visual/pruefe-tabweg.js). Kontrast und Lage werden an dem Knoten
 *   gemessen, der ihn traegt.
 * - Kontrast wird an der TATSAECHLICH gerenderten Farbe gerechnet, nicht am
 *   Tokenwert: halbdurchsichtige Fuellungen verschieben den Istwert.
 * - Der Katalog wird nachgeladen. "Keine Kacheln" heisst kurz nach dem Laden
 *   gar nichts - gewartet wird auf die Kacheln oder auf den Leerzustand.
 * - Die Kachel meldet KEINEN Querlauf, wenn sie aus ihrer Karte laeuft (die
 *   Karte hat overflow: visible). Deshalb wird zusaetzlich die Kachelbreite
 *   gegen die Innenbreite der Karte geprueft.
 *
 * Aufruf:
 *   OC_PASSWORD='…' node tests/visual/pruefe-markt.js
 *   OC_URL=http://127.0.0.1:18130 OC_USER=admin OC_PASSWORD='…' node …
 *
 * Kriterium 8 schaltet die App ueber occ. Der Aufruf geht an die Instanz, die
 * OC_URL bedient; ihr Pfad steht in OCC_PFAD. Schlaegt er fehl, faellt
 * Kriterium 8 durch - es wird NICHT stillschweigend uebersprungen.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
'use strict';

const { chromium } = require('playwright');
const { execFileSync } = require('child_process');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;
const OCC_PFAD = process.env.OCC_PFAD || '/opt/oco-schnell';
const MARKT = '/index.php/apps/market/';
const EINST = '/index.php/settings/admin?sectionid=general';

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt.');
	process.exit(2);
}

const ergebnisse = [];
function melde(kriterium, ok, text) {
	ergebnisse.push({ kriterium, ok, text });
	console.log((ok ? 'GRUEN ' : 'ROT   ') + kriterium + ': ' + text);
}

/* ------------------------------------------------------------------ occ --- */

function occ(befehl) {
	// Die Instanz laeuft in WSL; von Windows aus ist wsl.exe der Weg dorthin.
	// MSYS_NO_PATHCONV verhindert, dass die Git-Bash den Pfad umschreibt.
	return execFileSync('wsl.exe', [
		'-u', 'root', '--', 'bash', '-lc',
		'cd ' + OCC_PFAD + ' && sudo -u www-data php occ ' + befehl + ' 2>&1'
	], { encoding: 'utf8', env: Object.assign({}, process.env, { MSYS_NO_PATHCONV: '1' }) });
}

/* --------------------------------------------------------------- Browser --- */

async function anmelden(seite) {
	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded', timeout: 90000 });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 90000 }),
		seite.click('#submit'),
	]);
}

/* Die Marktseite ist fertig, wenn Vue montiert hat UND der Katalog geantwortet
   hat - entweder mit Kacheln oder mit seinem Leerzustand. */
async function marktseiteBereit(seite) {
	await seite.waitForSelector('.bwt-sidebar', { timeout: 60000 });
	await seite.waitForFunction(
		() => document.querySelectorAll('.bwt-sidebar__nav li').length > 5,
		null, { timeout: 60000 });
	// Auf die KACHELN warten, nicht auf "Kacheln oder Leerzustand": der
	// Leerzustand "No apps in …" steht schon da, waehrend /apps noch laeuft.
	// Wer ihn als Fertigmeldung nimmt, misst null Kacheln auf einer Seite, die
	// eine Sekunde spaeter sechsundzwanzig zeigt.
	await seite.waitForFunction(
		() => document.querySelectorAll('.bwt-tile').length > 0,
		null, { timeout: 60000 });
	await seite.waitForFunction(() => document.fonts.status === 'loaded');
}

/* Im Browser gebrauchte Hilfen. Als Startskript eingespielt, damit sie in
   jeder evaluate()-Insel zur Verfuegung stehen. */
const HELFER = String.raw`
window.__mk = {};
window.__mk.rechteck = function (e) {
	if (!e) { return null; }
	var r = e.getBoundingClientRect();
	return { x: Math.round(r.x), y: Math.round(r.y), b: Math.round(r.width), h: Math.round(r.height) };
};
window.__mk.rgb = function (wert) {
	var m = String(wert).match(/rgba?\(([^)]+)\)/);
	if (!m) { return null; }
	var t = m[1].split(',').map(function (x) { return parseFloat(x); });
	return { r: t[0], g: t[1], b: t[2], a: t.length > 3 ? t[3] : 1 };
};
window.__mk.mische = function (vorn, hinten) {
	if (!vorn) { return hinten; }
	var a = vorn.a === undefined ? 1 : vorn.a;
	if (a >= 1) { return { r: vorn.r, g: vorn.g, b: vorn.b, a: 1 }; }
	return {
		r: vorn.r * a + hinten.r * (1 - a),
		g: vorn.g * a + hinten.g * (1 - a),
		b: vorn.b * a + hinten.b * (1 - a), a: 1
	};
};
/* Die Flaeche, die hinter einem Knoten wirklich liegt - Tokenwerte taugen
   nicht, halbdurchsichtige Fuellungen der Vorfahren verschieben den Istwert. */
window.__mk.flaeche = function (el, eigeneZaehlt) {
	var grund = { r: 255, g: 255, b: 255, a: 1 };
	var kette = [];
	var k = eigeneZaehlt ? el : el.parentElement;
	while (k) { kette.push(k); k = k.parentElement; }
	for (var i = kette.length - 1; i >= 0; i--) {
		var f = window.__mk.rgb(getComputedStyle(kette[i]).backgroundColor);
		if (f && f.a > 0) { grund = window.__mk.mische(f, grund); }
	}
	return grund;
};
window.__mk.leucht = function (c) {
	var f = function (v) {
		v = v / 255;
		return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
	};
	return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
};
window.__mk.kontrast = function (a, b) {
	var l1 = window.__mk.leucht(a), l2 = window.__mk.leucht(b);
	var hell = Math.max(l1, l2), dunkel = Math.min(l1, l2);
	return Math.round(((hell + 0.05) / (dunkel + 0.05)) * 100) / 100;
};
window.__mk.sichtbar = function (el) {
	if (!el) { return false; }
	var r = el.getBoundingClientRect();
	if (r.width < 1 || r.height < 1) { return false; }
	var k = el, deckung = 1;
	while (k && k.nodeType === 1) {
		var s = getComputedStyle(k);
		if (s.display === 'none' || s.visibility === 'hidden') { return false; }
		deckung *= parseFloat(s.opacity);
		k = k.parentElement;
	}
	return deckung >= 0.05;
};
/* Der Ring darf am Element, an einem Nachkommen oder am umschliessenden
   Bedienelement liegen. Ein Nachkomme oder Vorfahr zaehlt nur mit einer
   echten outline - ein dauerhafter Schatten an einer Karte ist kein
   Fokusindikator. */
window.__mk.ring = function (el) {
	function lies(k) {
		if (!window.__mk.sichtbar(k)) { return null; }
		var s = getComputedStyle(k);
		var b = parseFloat(s.outlineWidth) || 0;
		if (s.outlineStyle !== 'none' && b > 0) {
			return {
				knoten: k, breite: b, versatz: parseFloat(s.outlineOffset) || 0,
				farbe: window.__mk.rgb(s.outlineColor),
				text: s.outlineWidth + ' ' + s.outlineStyle + ' ' + s.outlineColor + ' @' + s.outlineOffset
			};
		}
		if (s.boxShadow && s.boxShadow !== 'none') {
			return { knoten: k, breite: 0, versatz: 0, farbe: null, text: 'Schatten ' + s.boxShadow };
		}
		return null;
	}
	var eigen = lies(el);
	if (eigen) { return eigen; }
	var kinder = el.querySelectorAll('*');
	for (var i = 0; i < kinder.length; i++) {
		var sk = getComputedStyle(kinder[i]);
		if (sk.outlineStyle !== 'none' && (parseFloat(sk.outlineWidth) || 0) > 0) {
			var t = lies(kinder[i]);
			if (t) { t.text = 'Nachkomme ' + t.text; return t; }
		}
	}
	var v = el.parentElement;
	for (var d = 0; d < 3 && v; d++) {
		var sv = getComputedStyle(v);
		if (sv.outlineStyle !== 'none' && (parseFloat(sv.outlineWidth) || 0) > 0) {
			var u = lies(v);
			if (u) { u.text = 'Vorfahr ' + u.text; return u; }
		}
		v = v.parentElement;
	}
	return null;
};
/* Der Vorlese-/Sichtname eines Halts, ohne aria-hidden-Zweige: ein blosses
   textContent laese "55" statt "5 Eintraege". */
window.__mk.name = function (el) {
	if (!el) { return ''; }
	var l = el.getAttribute('aria-label');
	if (l) { return l.trim(); }
	var klon = el.cloneNode(true);
	Array.prototype.forEach.call(klon.querySelectorAll('[aria-hidden="true"]'),
		function (n) { n.parentNode.removeChild(n); });
	return (klon.textContent || el.getAttribute('title') || el.id || el.tagName).trim();
};
`;

/* Wartet, bis die Kachelzahl STEHT: zwei gleiche Messungen im Abstand von
   mindestens 130 ms. Ohne das liest man beim Wechsel der Ansicht die Kacheln
   der VORIGEN mit - die alte Liste bleibt waehrend des Uebergangs im Baum
   (gemessen: "User Authentication = 21", waehrend die Kategorie leer ist). */
async function kachelnRuhig(seite) {
	return seite.evaluate(async () => {
		const schlaf = (ms) => new Promise((f) => setTimeout(f, ms));
		let vorher = -1;
		for (let i = 0; i < 20; i++) {
			await schlaf(140);
			const jetzt = document.querySelectorAll('.bwt-tile').length;
			if (jetzt === vorher) { return jetzt; }
			vorher = jetzt;
		}
		return vorher;
	});
}

/* Wartet, bis der Ring am aktiven Element STEHT: zwei gleiche Messungen mit
   mindestens 120 ms Abstand. Nicht ueber requestAnimationFrame - der feuert
   lange vor dem Ende des Uebergangs. */
async function ringInRuhe(seite) {
	return seite.evaluate(async () => {
		const lies = () => {
			const el = document.activeElement;
			if (!el || el === document.body) { return null; }
			const t = window.__mk.ring(el);
			if (!t) { return { kein: true }; }
			const r = t.knoten.getBoundingClientRect();
			return {
				breite: t.breite, versatz: t.versatz, text: t.text,
				x: Math.round(r.x), y: Math.round(r.y),
				b: Math.round(r.width), h: Math.round(r.height)
			};
		};
		const schlaf = (ms) => new Promise((f) => setTimeout(f, ms));
		let vorher = lies();
		for (let i = 0; i < 12; i++) {
			await schlaf(130);
			const jetzt = lies();
			if (JSON.stringify(jetzt) === JSON.stringify(vorher)) { return jetzt; }
			vorher = jetzt;
		}
		return vorher;
	});
}

/* Der Kontrast des Ringes gegen die Flaeche, auf der er wirklich liegt.
   Bei INNEN liegendem Ring (negativer Versatz) zaehlt die eigene Fuellung des
   Traegers, bei aussen liegendem die Flaeche dahinter. */
async function ringKontrast(seite) {
	return seite.evaluate(() => {
		const el = document.activeElement;
		const t = window.__mk.ring(el);
		if (!t || !t.farbe) { return null; }
		const grund = window.__mk.flaeche(t.knoten, t.versatz < 0);
		return window.__mk.kontrast(window.__mk.mische(t.farbe, grund), grund);
	});
}

/* ----------------------------------------------------------------- Lauf --- */

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	await kontext.addInitScript(HELFER);
	const seite = await kontext.newPage();
	const jsFehler = [];
	seite.on('pageerror', (e) => jsFehler.push(String(e)));

	await anmelden(seite);

	/* ---------------------------------------------------------- 1 und 2 --- */
	await seite.goto(BASIS + MARKT, { waitUntil: 'domcontentloaded', timeout: 90000 });
	await marktseiteBereit(seite);

	const lage = await seite.evaluate(() => {
		const nav = document.querySelector('#app-navigation.oco-subnav');
		const spalte = document.querySelector('.bwt-sidebar');
		const inhalt = document.querySelector('.bwt-shell__main');
		return {
			nav: window.__mk.rechteck(nav),
			navTag: nav ? nav.tagName : null,
			navName: nav ? nav.getAttribute('aria-label') : null,
			ziele: nav ? [...nav.querySelectorAll('li:not(.divider) > a')].map((a) => ({
				text: (a.textContent || '').trim(),
				href: a.getAttribute('href'),
			})) : [],
			ueberschriften: nav ? [...nav.querySelectorAll('li.divider')]
				.map((l) => (l.textContent || '').trim()) : [],
			spalte: window.__mk.rechteck(spalte),
			inhalt: window.__mk.rechteck(inhalt),
			navVorMarktspalte: !!(nav && spalte
				&& (nav.compareDocumentPosition(spalte) & Node.DOCUMENT_POSITION_FOLLOWING)),
		};
	});

	melde(1, !!lage.nav && lage.ziele.length >= 8,
		'Einstellungs-Navigation auf der Marktseite: '
		+ (lage.nav
			? '<' + lage.navTag + ' aria-label="' + lage.navName + '"> ' + lage.nav.b
				+ ' breit ab x=' + lage.nav.x + ', ' + lage.ziele.length + ' Ziele, Gruppen '
				+ JSON.stringify(lage.ueberschriften)
			: 'FEHLT'));

	// Der Rueckweg muss ohne Umweg gehen: ein Ziel wirklich anklicken.
	if (lage.nav && lage.ziele.length) {
		const ziel = lage.ziele.find((z) => /Allgemein|General/.test(z.text)) || lage.ziele[0];
		await Promise.all([
			seite.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 60000 }),
			seite.click('#app-navigation.oco-subnav a[href="' + ziel.href + '"]'),
		]);
		await seite.waitForSelector('#app-content', { timeout: 30000 });
		const angekommen = seite.url();
		melde(1, /settings/.test(angekommen),
			'Rueckweg per Klick auf "' + ziel.text + '" landet auf ' + angekommen);
		await seite.goto(BASIS + MARKT, { waitUntil: 'domcontentloaded', timeout: 90000 });
		await marktseiteBereit(seite);
	}

	const nebeneinander = !!lage.nav && !!lage.spalte
		&& lage.spalte.x >= lage.nav.x + lage.nav.b
		&& Math.abs(lage.spalte.y - lage.nav.y) < lage.nav.h;
	melde(2, nebeneinander,
		'Marktspalte daneben: Navigation ' + JSON.stringify(lage.nav)
		+ ' | Marktspalte ' + JSON.stringify(lage.spalte)
		+ ' | Marktinhalt ' + JSON.stringify(lage.inhalt));
	melde(2, lage.navVorMarktspalte,
		'Reihenfolge im Dokument: Einstellungs-Navigation vor Marktspalte = ' + lage.navVorMarktspalte);

	/* ---------------------------------------------------------------- 3 --- */
	const katalog = await seite.evaluate(() => ({
		kacheln: document.querySelectorAll('.bwt-tile').length,
		zaehler: [...document.querySelectorAll('.bwt-sidebar__count')].map((e) => (e.textContent || '').trim()),
	}));
	melde(3, katalog.kacheln > 0,
		'Katalog geladen: ' + katalog.kacheln + ' Kacheln, Zaehler ' + JSON.stringify(katalog.zaehler));

	// Eine Kategorie waehlen - echte Klicks auf gemessene Ziele.
	//
	// Der Katalog hat leere Kategorien (gemessen: Automation, Files und User
	// Authentication enthalten null Apps). Ein Klick darauf beweist deshalb
	// nichts. Gesucht wird die erste Kategorie, die einen ECHTEN Ausschnitt
	// liefert: mindestens eine, aber nicht alle Kacheln.
	const kategorien = await seite.evaluate(() =>
		[...document.querySelectorAll('.bwt-sidebar__nav a')]
			.filter((a) => (a.getAttribute('href') || '').includes('/by/category/'))
			.map((a) => ({ text: (a.textContent || '').trim(), href: a.getAttribute('href') })));
	let katTreffer = null;
	const katLauf = [];
	for (const kat of kategorien) {
		try {
			await seite.click('.bwt-sidebar__nav a[href="' + kat.href + '"]');
			await seite.waitForFunction((h) => location.hash === h, kat.href, { timeout: 20000 });
			const n = await kachelnRuhig(seite);
			katLauf.push(kat.text + '=' + n);
			if (!katTreffer && n > 0 && n < katalog.kacheln) {
				katTreffer = kat.text + ' (' + n + ' von ' + katalog.kacheln + ')';
			}
		} catch (e) {
			katLauf.push(kat.text + '=FEHLER');
		}
	}
	melde(3, !!katTreffer,
		'Kategorien filtern: ' + katLauf.join(', ')
		+ (katTreffer ? ' - echter Ausschnitt bei ' + katTreffer : ' - kein Ausschnitt zustande gekommen'));

	// Installierte Apps. Diese Ansicht baut eine TABELLE, keine Kacheln - wer
	// hier auf .bwt-tile wartet, laeuft in einen Zeitablauf und meldet einen
	// Fehler, der keiner ist.
	try {
		await seite.click('.bwt-sidebar__nav a[href*="#/installed"]');
		await seite.waitForFunction(() => /installed/.test(location.hash), null, { timeout: 20000 });
		await seite.waitForFunction(
			() => document.querySelectorAll('.bwt-installed-table tbody tr').length > 0,
			null, { timeout: 30000 });
		const n = await seite.evaluate(() =>
			document.querySelectorAll('.bwt-installed-table tbody tr').length);
		melde(3, n > 0, 'Installierte Apps: ' + n + ' Zeilen');
	} catch (e) {
		melde(3, false, 'Installierte Apps laden nicht: ' + e.message);
	}

	// Suchfeld
	await seite.goto(BASIS + MARKT, { waitUntil: 'domcontentloaded', timeout: 90000 });
	await marktseiteBereit(seite);
	const vorSuche = await seite.evaluate(() => document.querySelectorAll('.bwt-tile').length);
	await seite.fill('.bwt-search input', 'zzzqqq');
	try {
		await seite.waitForFunction((v) => document.querySelectorAll('.bwt-tile').length < v,
			vorSuche, { timeout: 20000 });
		const nach = await seite.evaluate(() => document.querySelectorAll('.bwt-tile').length);
		melde(3, nach < vorSuche, 'Suche filtert: ' + vorSuche + ' -> ' + nach + ' Kacheln');
	} catch (e) {
		melde(3, false, 'Suche filtert nicht, ' + vorSuche + ' Kacheln bleiben stehen');
	}
	await seite.fill('.bwt-search input', '');
	await seite.waitForFunction((v) => document.querySelectorAll('.bwt-tile').length === v,
		vorSuche, { timeout: 20000 });

	/* ---------------------------------------------------------------- 4 --- */
	const bild = await seite.evaluate(() => {
		const mess = (a) => {
			if (!a) { return null; }
			const s = getComputedStyle(a);
			return {
				h: Math.round(a.getBoundingClientRect().height),
				schrift: s.fontFamily.split(',')[0].replace(/["']/g, ''),
				groesse: s.fontSize,
				radius: s.borderTopLeftRadius,
			};
		};
		const kopf = (e) => {
			if (!e) { return null; }
			const s = getComputedStyle(e);
			return {
				schrift: s.fontFamily.split(',')[0].replace(/["']/g, ''),
				groesse: s.fontSize, gewicht: s.fontWeight,
				versal: s.textTransform, sperrung: s.letterSpacing, farbe: s.color,
			};
		};
		const nav = document.querySelector('#app-navigation.oco-subnav');
		const spalte = document.querySelector('.bwt-sidebar');
		if (!nav || !spalte) { return null; }
		const linksAktiv = nav.querySelector('li.active > a, li > a.active');
		const rechtsAktiv = spalte.querySelector('a.router-link-exact-active, a.router-link-active');
		const farbePaar = (e) => e
			? getComputedStyle(e).backgroundColor + ' / ' + getComputedStyle(e).color : null;
		return {
			breiteLinks: Math.round(nav.getBoundingClientRect().width),
			breiteRechts: Math.round(spalte.getBoundingClientRect().width),
			eintragLinks: mess(nav.querySelector('li:not(.divider) > a')),
			eintragRechts: mess(spalte.querySelector('.bwt-sidebar__nav li:not(.bwt-sidebar__section) a')),
			aktivLinks: farbePaar(linksAktiv),
			aktivRechts: farbePaar(rechtsAktiv),
			kopfLinks: kopf(nav.querySelector('li.divider')),
			kopfRechts: kopf(spalte.querySelector('.bwt-sidebar__section')),
		};
	});
	const gleich = (a, b, felder) => !!a && !!b && felder.every((f) => a[f] === b[f]);
	// Entscheidung des Nutzers: die Versalzeilen beider Spalten sind nicht
	// fett, sondern 500 - sonst lesen sich "Kategorien" und "Einstellungen"
	// wie eine weitere Ebene des Einstellungsbaums.
	const kopfGewicht = !!bild && !!bild.kopfLinks && !!bild.kopfRechts
		&& bild.kopfLinks.gewicht === '500' && bild.kopfRechts.gewicht === '500';
	const einProdukt = !!bild
		&& bild.breiteLinks === bild.breiteRechts
		&& gleich(bild.eintragLinks, bild.eintragRechts, ['h', 'schrift', 'groesse', 'radius'])
		&& bild.aktivLinks === bild.aktivRechts
		&& kopfGewicht
		&& gleich(bild.kopfLinks, bild.kopfRechts,
			['schrift', 'groesse', 'gewicht', 'versal', 'sperrung', 'farbe']);
	melde(4, einProdukt, !bild ? 'nicht messbar - eine der beiden Spalten fehlt' :
		'Ein Produkt? Breite ' + bild.breiteLinks + '/' + bild.breiteRechts
		+ ' | Eintrag ' + JSON.stringify(bild.eintragLinks) + ' gegen ' + JSON.stringify(bild.eintragRechts)
		+ ' | aktiv ' + bild.aktivLinks + ' gegen ' + bild.aktivRechts
		+ ' | Ueberschrift ' + JSON.stringify(bild.kopfLinks) + ' gegen '
		+ JSON.stringify(bild.kopfRechts)
		+ ' | Gewicht 500 beidseitig: ' + kopfGewicht);

	/* ---------------------------------------------------------------- 5 --- */
	const ort = await seite.evaluate(() => {
		const nav = document.querySelector('#app-navigation.oco-subnav');
		const spalteJa = document.querySelector('.bwt-sidebar');
		if (!nav || !spalteJa) { return null; }
		const aktiv = [...nav.querySelectorAll('li:not(.divider)')]
			.filter((li) => li.classList.contains('active') || li.querySelector('a.active'));
		const spalte = document.querySelector('.bwt-sidebar');
		const rechts = [...spalte.querySelectorAll('a.router-link-exact-active, a.router-link-active')];
		return {
			linksAktiv: aktiv.map((li) => (li.textContent || '').trim()),
			linksCurrent: aktiv.map((li) => {
				const a = li.querySelector('a');
				return a ? a.getAttribute('aria-current') : null;
			}),
			rechtsAktiv: rechts.map((a) => window.__mk.name(a)),
		};
	});
	const ortOk = !!ort
		&& ort.linksAktiv.length === 1
		&& /Markt|Market/.test(ort.linksAktiv[0])
		&& ort.linksCurrent[0] === 'page'
		&& ort.rechtsAktiv.length >= 1;
	melde(5, ortOk, !ort ? 'nicht messbar - eine der beiden Spalten fehlt' : 'Ortsangabe: links aktiv ' + JSON.stringify(ort.linksAktiv)
		+ ' (aria-current ' + JSON.stringify(ort.linksCurrent) + '), rechts aktiv '
		+ JSON.stringify(ort.rechtsAktiv));

	/* ---------------------------------------------------------------- 6 --- */
	await seite.goto(BASIS + MARKT, { waitUntil: 'domcontentloaded', timeout: 90000 });
	await marktseiteBereit(seite);
	await seite.evaluate(() => {
		if (document.activeElement && document.activeElement.blur) { document.activeElement.blur(); }
	});

	const weg = [];
	const ringMaengel = [];
	const reihenfolge = ['SCHALE', 'SUBNAV', 'MARKTNAV', 'INHALT'];
	let letzterBereich = null;
	let bruch = null;
	for (let i = 0; i < 90; i++) {
		await seite.keyboard.press('Tab');
		const halt = await seite.evaluate(() => {
			const el = document.activeElement;
			if (!el || el === document.body) { return null; }
			const bereich =
				el.closest('#app-navigation.oco-subnav') ? 'SUBNAV'
					: el.closest('.bwt-sidebar') ? 'MARKTNAV'
						: el.closest('.bwt-shell__main') ? 'INHALT'
							: 'SCHALE';
			return { bereich, name: window.__mk.name(el).slice(0, 40) };
		});
		if (!halt) { break; }
		weg.push(halt.bereich + ' | ' + halt.name);
		const rangJetzt = reihenfolge.indexOf(halt.bereich);
		const rangVorher = letzterBereich === null ? -1 : reihenfolge.indexOf(letzterBereich);
		if (rangJetzt < rangVorher && !bruch) {
			bruch = 'Sprung zurueck von ' + letzterBereich + ' nach ' + halt.bereich
				+ ' bei "' + halt.name + '"';
		}
		letzterBereich = halt.bereich;
		if (halt.bereich === 'SUBNAV' || halt.bereich === 'MARKTNAV') {
			const ring = await ringInRuhe(seite);
			if (!ring || ring.kein) {
				ringMaengel.push(halt.bereich + ' "' + halt.name + '": kein Rahmen');
			} else if (ring.breite > 0) {
				const k = await ringKontrast(seite);
				// Ein nicht gerechneter Wert ist KEIN Freispruch. Genau so
				// rutschte eine kaputte Farbzerlegung einmal durch: sie lieferte
				// NaN, und "NaN < 3" ist falsch - die Pruefung meldete gruen,
				// ohne je gerechnet zu haben.
				if (k === null || !Number.isFinite(k)) {
					ringMaengel.push(halt.bereich + ' "' + halt.name
						+ '": Kontrast nicht messbar (' + ring.text + ')');
				} else if (k < 3) {
					ringMaengel.push(halt.bereich + ' "' + halt.name + '": Kontrast ' + k
						+ ' (< 3:1), ' + ring.text);
				}
			}
		}
		if (halt.bereich === 'INHALT') { break; }
	}
	const subnavHalte = weg.filter((z) => z.startsWith('SUBNAV')).length;
	const marktHalte = weg.filter((z) => z.startsWith('MARKTNAV')).length;
	melde(6, !bruch && subnavHalte > 5 && marktHalte > 5,
		'Tabweg ueber beide Spalten: ' + weg.length + ' Halte (Schale '
		+ weg.filter((z) => z.startsWith('SCHALE')).length + ', Einstellungen ' + subnavHalte
		+ ', Markt ' + marktHalte + ')' + (bruch ? ' - ' + bruch : ' - kein Sprung zurueck'));
	melde(6, ringMaengel.length === 0,
		ringMaengel.length === 0
			? 'jeder Halt in beiden Spalten traegt einen sichtbaren Rahmen mit mindestens 3:1'
			: 'Rahmen fehlt oder zu schwach: ' + ringMaengel.join(' || '));

	// Lesbarkeit und Trefferflaeche beider Spalten - an der TATSAECHLICH
	// gerenderten Farbe, nicht am Tokenwert.
	const lesbar = await seite.evaluate(() => {
		const messe = (el) => {
			const s = getComputedStyle(el);
			const grund = window.__mk.flaeche(el, true);
			const vorn = window.__mk.mische(window.__mk.rgb(s.color), grund);
			const r = el.getBoundingClientRect();
			return {
				name: window.__mk.name(el).slice(0, 24),
				k: window.__mk.kontrast(vorn, grund),
				px: parseFloat(s.fontSize),
				fett: parseInt(s.fontWeight, 10) >= 700,
				b: Math.round(r.width), h: Math.round(r.height),
			};
		};
		const knoten = [
			...document.querySelectorAll('#app-navigation.oco-subnav li.divider'),
			...document.querySelectorAll('#app-navigation.oco-subnav li:not(.divider) > a'),
			...document.querySelectorAll('.bwt-sidebar__nav .bwt-sidebar__section'),
			...document.querySelectorAll('.bwt-sidebar__nav a'),
			...document.querySelectorAll('.bwt-search input'),
		].filter((e) => window.__mk.sichtbar(e));
		return knoten.map(messe);
	});
	// 1.4.3: gross gilt ab 24 px, oder ab 18,66 px wenn fett. Sonst 4,5:1.
	const zuBlass = lesbar.filter((m) => {
		if (!Number.isFinite(m.k)) { return true; }
		const gross = m.px >= 24 || (m.fett && m.px >= 18.66);
		return m.k < (gross ? 3 : 4.5);
	});
	// 2.5.8: Bedienziele mindestens 24x24. Die Gruppentitel sind keine Ziele.
	const zuKlein = lesbar.filter((m) => m.h > 0 && m.b > 0 && (m.b < 24 || m.h < 24)
		&& !/^(Persönlich|Personal|Administration|Admin|Kategorien|Categories|Einstellungen|Settings)$/i.test(m.name));
	melde(6, zuBlass.length === 0 && zuKlein.length === 0,
		lesbar.length + ' Texte/Ziele in beiden Spalten geprueft: '
		+ (zuBlass.length ? 'zu blass ' + JSON.stringify(zuBlass) : 'Kontrast ok')
		+ ', ' + (zuKlein.length ? 'zu klein ' + JSON.stringify(zuKlein) : 'Trefferflaechen ok'));

	/* ---------------------------------------------------------------- 7 --- */
	const breiten = {};
	for (const b of [1440, 1280, 1024, 375]) {
		await seite.setViewportSize({ width: b, height: 900 });
		await seite.waitForFunction((bb) => document.documentElement.clientWidth === bb, b, { timeout: 20000 });
		await seite.waitForFunction(() => document.querySelectorAll('.bwt-tile').length > 0, null, { timeout: 30000 });
		breiten[b] = await seite.evaluate(() => {
			const karte = document.querySelector('.bwt-shell__main');
			const kachel = document.querySelector('.bwt-tile');
			const ks = karte ? getComputedStyle(karte) : null;
			return {
				quer: document.documentElement.scrollWidth - document.documentElement.clientWidth,
				nav: window.__mk.rechteck(document.querySelector('#app-navigation.oco-subnav')),
				spalte: window.__mk.rechteck(document.querySelector('.bwt-sidebar')),
				kachel: kachel ? Math.round(kachel.getBoundingClientRect().width) : null,
				karteInnen: karte ? Math.round(karte.clientWidth
					- parseFloat(ks.paddingLeft) - parseFloat(ks.paddingRight)) : null,
				// Auf schmalen Fenstern darf die Subnavigation dem Markt nicht
				// den Platz nehmen (WCAG 1.4.10).
				navHoehe: (() => {
					const n = document.querySelector('#app-navigation.oco-subnav');
					return n ? Math.round(n.getBoundingClientRect().height) : null;
				})(),
				marktHoehe: (() => {
					const m = document.getElementById('market-app');
					return m ? m.clientHeight : null;
				})(),
			};
		});
	}
	const breitenOk = Object.keys(breiten).every((b) => {
		const m = breiten[b];
		const grund = m.quer === 0 && m.nav && m.nav.b > 0
			&& m.kachel !== null && m.karteInnen !== null && m.kachel <= m.karteInnen + 1;
		if (String(b) !== '375') { return grund; }
		// 375x900: die Subnavigation bleibt unter 200 px hoch, dem Markt
		// bleiben mindestens 300 px.
		return grund && m.navHoehe !== null && m.navHoehe <= 200
			&& m.marktHoehe !== null && m.marktHoehe >= 300;
	});
	melde(7, breitenOk, 'Breiten: ' + Object.keys(breiten).sort().map((b) =>
		b + ': quer=' + breiten[b].quer
		+ ' Nav=' + (breiten[b].nav ? breiten[b].nav.b : 'FEHLT')
		+ ' Marktspalte=' + (breiten[b].spalte ? breiten[b].spalte.b : 'FEHLT')
		+ ' Kachel=' + breiten[b].kachel + ' in Karte=' + breiten[b].karteInnen
		+ (String(b) === '375' ? ' NavHoehe=' + breiten[b].navHoehe
			+ ' Markt=' + breiten[b].marktHoehe : '')).join(' | '));
	await seite.setViewportSize({ width: 1440, height: 900 });

	/* ---------------------------------------------------------------- 8 --- */
	let achtOk = false;
	let achtText = '';
	try {
		occ('app:disable market');
		const fehlerVorher = jsFehler.length;
		await seite.goto(BASIS + EINST, { waitUntil: 'domcontentloaded', timeout: 90000 });
		await seite.waitForSelector('#app-navigation.oco-subnav', { timeout: 30000 });
		await seite.waitForFunction(() => document.body.classList.contains('oco-shell'));
		const ohne = await seite.evaluate(() => {
			const nav = document.querySelector('#app-navigation.oco-subnav');
			return {
				nav: window.__mk.rechteck(nav),
				eintraege: [...nav.querySelectorAll('li:not(.divider) > a')]
					.map((a) => (a.textContent || '').trim()),
				inhalt: window.__mk.rechteck(document.querySelector('#app-content')),
			};
		});
		const keinMarkt = !ohne.eintraege.some((t) => /^(Markt|Market)$/.test(t));
		const spalteHeil = !!ohne.nav && ohne.nav.b > 100 && !!ohne.inhalt
			&& ohne.inhalt.x >= ohne.nav.x + ohne.nav.b;
		const keineNeuenFehler = jsFehler.length === fehlerVorher;
		achtOk = keinMarkt && spalteHeil && keineNeuenFehler;
		achtText = 'ohne Markt-App: Eintrag weg=' + keinMarkt
			+ ', ' + ohne.eintraege.length + ' Eintraege, Spalte ' + JSON.stringify(ohne.nav)
			+ ', Inhalt ab x=' + (ohne.inhalt ? ohne.inhalt.x : '?')
			+ ', keine neuen JS-Fehler=' + keineNeuenFehler;
	} catch (e) {
		achtText = 'FEHLER: ' + e.message;
	} finally {
		try {
			occ('app:enable market');
		} catch (e) {
			achtText += ' | ACHTUNG: Wiedereinschalten fehlgeschlagen: ' + e.message;
			achtOk = false;
		}
	}
	melde(8, achtOk, achtText);

	/* --------------------------------------------------------- Abschluss --- */
	melde(0, jsFehler.length === 0, 'JS-Fehler im ganzen Lauf: '
		+ (jsFehler.length ? jsFehler.join(' || ') : 'keine'));

	console.log('\nTabweg:');
	weg.forEach((z, i) => console.log('  ' + (i + 1) + '. ' + z));

	await browser.close();

	const durchgefallen = ergebnisse.filter((e) => !e.ok);
	console.log('\n' + (ergebnisse.length - durchgefallen.length) + '/' + ergebnisse.length
		+ ' Pruefungen gruen.');
	if (durchgefallen.length) {
		console.log('ROT: Kriterium ' + [...new Set(durchgefallen.map((e) => e.kriterium))].join(', '));
		process.exit(1);
	}
	console.log('ALLES GRUEN.');
})().catch((e) => { console.error(e); process.exit(1); });
