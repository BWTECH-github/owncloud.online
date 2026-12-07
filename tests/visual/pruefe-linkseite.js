/**
 * Die öffentliche Linkseite — alle acht Varianten, alle vier Fensterbreiten.
 *
 * Was hier festgehalten wird, sind die Abnahmekriterien des Nutzers für den
 * Umbau vom 28.08.:
 *
 *   1. Der Neu-Knopf mit Hochladen/Ordner und die Ziehfläche sind gestaltet
 *      und sitzen im Kopf der Karte — nicht mehr als Pillenknopf oben links
 *      unter der Kopfleiste. Hochladen UND Ordner-Anlegen gehen weiter.
 *   2. Das Logo sitzt links bündig, die Kopfleiste ist aufgeräumt.
 *   3. Der Inhalt steht in einer Karte mit Abstand zum Fensterrand: beim
 *      Datei-Link mittig mit Vorschau, Name, Größe und Knopf; beim
 *      Ordner-Link die gewohnte Liste in derselben Karte.
 *   4. "Herunterladen" stößt nirgends an den Rand.
 *   5. Runde Ecken, ruhiges Bild, erkennbar dieselbe Anwendung.
 *   6. 390, 768, 1440 und 1920 Pixel sauber, kein waagerechtes Rollen.
 *
 * WARUM ALLE ACHT VARIANTEN: ein Test nur am Nur-Lese-Link ist grün, egal ob
 * man den Neu-Knopf richtig geführt oder pauschal ausgeblendet hat. Diese
 * Falle ist in diesem Projekt viermal wiedergekommen (siehe den Kopf von
 * pruefe-oeffentlicher-ordner.js). Deshalb prüft dieses Skript den
 * Nur-Lese-Link UND den Schreib-Link, den leeren Schreib-Ordner, die reine
 * Ablage, drei Datei-Arten, die Passwortabfrage und den toten Link.
 *
 * MESSREGELN, teuer erkauft:
 *   - Nie auf Sekunden warten, immer auf eine Bedingung.
 *   - #emptycontent existiert IMMER, nur versteckt — es taugt nicht als
 *     Wartebedingung. Gefragt wird nach seinem gerechneten display.
 *   - Der Fokusrahmen wird eingeblendet: auf den Endwert warten (zwei gleiche
 *     Messungen), sonst misst man outline-width 0.
 *   - Kontrast an der TATSÄCHLICH gerenderten Farbe, nicht am Token: eine
 *     opacity weiter oben im Baum verfälscht ihn.
 *   - Die Überlagerung der Ziehfläche wird GEZÄHLT, nicht auf Vorhandensein
 *     geprüft: sie ist schon einmal hängengeblieben und hat sich gestapelt
 *     (zwölf Stück), und vier Prüfskripte haben das nicht gefunden, weil sie
 *     nur fragten, ob eine da ist.
 *
 * Das Skript legt seine Prüfdaten selbst an und räumt sie selbst wieder weg.
 *
 * Aufruf: OC_PASSWORD=... node tests/visual/pruefe-linkseite.js
 * Rückgabe: 0 wenn alles besteht, sonst 1.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { FEHLT, pruefe, pruefeWahr, bericht, tokenFarbe } = require('./messhelfer');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;
if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-linkseite.js');
	process.exit(2);
}

const KOPF = {
	Authorization: 'Basic ' + Buffer.from(BENUTZER + ':' + PASSWORT).toString('base64'),
	'OCS-APIREQUEST': 'true'
};
const STAMM = 'oco-linkseite-' + Date.now();
const DAV = BASIS + '/remote.php/webdav/';
const LINK_PASSWORT = 'Pruef-Passwort-2026!';
const befunde = [];

async function dav(methode, pfad, koerper) {
	return (await fetch(DAV + pfad, { method: methode, headers: KOPF, body: koerper })).status;
}

/**
 * Freigabe anlegen.
 *
 * OCS v2, nicht v1: v1 antwortet auf denselben Aufruf mit 404 "Wrong path,
 * file/folder doesn't exist", obwohl der Ordner per PROPFIND da ist.
 */
async function freigabe(pfad, rechte, linkPasswort) {
	const felder = { path: '/' + pfad, shareType: '3', permissions: String(rechte) };
	if (linkPasswort) { felder.password = linkPasswort; }
	const a = await fetch(BASIS + '/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json', {
		method: 'POST', headers: KOPF, body: new URLSearchParams(felder)
	});
	const j = await a.json();
	const d = j && j.ocs && j.ocs.data;
	if (!d || !d.token) {
		throw new Error('Freigabe fehlgeschlagen: ' + JSON.stringify(j).slice(0, 300));
	}
	return { id: d.id, token: d.token };
}

async function freigabeWeg(id) {
	await fetch(BASIS + '/ocs/v2.php/apps/files_sharing/api/v1/shares/' + id + '?format=json',
		{ method: 'DELETE', headers: KOPF });
}

/* ---------------------------------------------------------------- Messungen */

/** Alles, was in einem Rutsch aus dem Dokument zu holen ist. */
const messung = () => {
	const R = (s) => {
		const e = document.querySelector(s);
		if (!e) { return null; }
		const r = e.getBoundingClientRect();
		return { x: Math.round(r.left), y: Math.round(r.top), b: Math.round(r.width),
			h: Math.round(r.height), rechts: Math.round(r.right), unten: Math.round(r.bottom) };
	};
	const S = (s, ...p) => {
		const e = document.querySelector(s);
		if (!e) { return null; }
		const c = getComputedStyle(e);
		const o = {};
		p.forEach((k) => { o[k] = c[k]; });
		return o;
	};
	const blaetter = Array.from(document.querySelectorAll('link[rel=stylesheet]'))
		.map((l) => (l.href.split('/').pop() || '').split('?')[0]);
	return {
		breite: document.documentElement.clientWidth,
		waagerechtesRollen:
			document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
		blaetter,
		// Steht das neue Blatt HINTER der alten Design-Ebene? Sonst verliert
		// jede Regel bei gleicher Spezifität.
		blattReihenfolge: blaetter.indexOf('owncloud-online-public.min.css') >= 0
			? blaetter.indexOf('owncloud-online-public.min.css')
				> blaetter.indexOf('owncloud-online-modern.min.css')
			: 'ohne-blatt',
		schriftKarte: S('.oco-public-title, #emptycontent h2, .public-upload-view--title', 'fontFamily'),
		header: R('#header'),
		headerStil: S('#header', 'position', 'height'),
		logo: R('#header .logo-icon'),
		logoStil: S('#header .logo-icon', 'paddingLeft', 'backgroundPosition'),
		contentWrapper: S('#content-wrapper', 'paddingTop'),
		content: R('#content'),
		contentStil: S('#content', 'paddingTop', 'paddingLeft'),
		benachrichtigung: S('#notification-container', 'top'),
		preview: R('#preview'),
		previewStil: S('#preview', 'maxWidth', 'borderRadius', 'borderTopWidth',
			'borderTopColor', 'boxShadow'),
		ueberschriftenH1: document.querySelectorAll('h1').length,
		titel: (() => { const e = document.querySelector('.oco-public-title');
			return e ? e.textContent.trim() : null; })(),
		meta: (() => { const e = document.querySelector('.oco-public-meta');
			return e ? e.textContent.trim() : null; })(),
		kopfDownload: R('#download'),
		downloadFile: R('#downloadFile'),
		downloadFileText: (() => { const e = document.querySelector('#downloadFile');
			return e ? e.innerText.trim() : null; })(),
		downloadFileStil: S('#downloadFile', 'minWidth', 'minHeight', 'borderRadius',
			'borderTopColor', 'textOverflow'),
		directLink: R('#directLink'),
		directLinkStil: S('#directLink', 'width'),
		labelStil: S('.directLink label', 'opacity'),
		save: R('#save-to-oc-button'),
		controls: R('#controls'),
		controlsStil: S('#controls', 'position'),
		filestable: R('#filestable'),
		filestableStil: S('#filestable', 'top'),
		emptycontent: (() => { const e = document.querySelector('#emptycontent');
			if (!e) { return null; }
			const c = getComputedStyle(e); const r = e.getBoundingClientRect();
			return { display: c.display, borderStyle: c.borderTopStyle,
				borderColor: c.borderTopColor, radius: c.borderTopLeftRadius,
				x: Math.round(r.left), rechts: Math.round(r.right) }; })(),
		neuKnopf: R('#controls .actions.creatable .button.new'),
		neuKnopfStil: S('#controls .actions.creatable .button.new',
			'borderRadius', 'height', 'borderTopColor', 'fontFamily'),
		neuKnopfText: (() => { const e = document.querySelector('#controls .actions.creatable .button.new');
			return e ? e.innerText.trim() : null; })(),
		creatableVersteckt: (() => { const e = document.querySelector('#controls .actions.creatable');
			return e ? e.classList.contains('hidden') : null; })(),
		creatableDisplay: S('#controls .actions.creatable', 'display'),
		// Die Absage "Du hast keine Berechtigung..." wird auf der öffentlichen
		// Seite gar nicht mehr gerendert (apps/files/templates/list.php).
		notCreatable: document.querySelectorAll('.notCreatable').length,
		brotkrumeWurzel: (() => { const e = document.querySelector('#controls .breadcrumb .crumb');
			return e ? e.textContent.trim() : null; })(),
		kartenZaehler: (() => { const e = document.querySelector('.oco-card-count');
			return e ? e.textContent.trim() : null; })(),
		hinweisChip: (() => { const e = document.querySelector('.oco-hint-chip');
			return e ? e.textContent.trim() : null; })(),
		imgframeStil: S('#imgframe', 'backgroundColor', 'borderRadius'),
		symbolkachel: R('#imgframe img[width]'),
		dropzone: R('.public-upload-view--dropzone'),
		dropzoneStil: S('.public-upload-view--dropzone', 'borderTopStyle', 'borderTopWidth', 'opacity'),
		ueberlagerungen: document.querySelectorAll('.oco-drop-overlay').length
	};
};

/** Kontrast an der tatsächlich gerenderten Farbe, samt geerbter Deckkraft. */
const kontraste = () => {
	function rgb(s) { const m = (s || '').match(/[\d.]+/g); return m ? m.map(Number) : null; }
	function lum(c) {
		const f = c.slice(0, 3).map((v) => { v /= 255;
			return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
		return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2];
	}
	function mische(vg, hg) {
		const a = vg.length > 3 ? vg[3] : 1;
		return [0, 1, 2].map((i) => vg[i] * a + hg[i] * (1 - a));
	}
	function grund(e) {
		let n = e;
		while (n && n !== document.documentElement) {
			const b = rgb(getComputedStyle(n).backgroundColor);
			if (b && (b.length < 4 || b[3] > 0)) { return b; }
			n = n.parentElement;
		}
		return [255, 255, 255];
	}
	function wert(sel, eigenschaft) {
		const e = document.querySelector(sel);
		if (!e) { return null; }
		let vg = rgb(getComputedStyle(e)[eigenschaft || 'color']);
		if (!vg) { return null; }
		let n = e, deck = 1;
		while (n && n !== document.documentElement) {
			deck *= parseFloat(getComputedStyle(n).opacity); n = n.parentElement;
		}
		const hg = grund(e.parentElement || e);
		if (vg.length > 3) { vg = mische(vg, hg); }
		vg = mische([vg[0], vg[1], vg[2], deck], hg);
		const l1 = lum(vg), l2 = lum(hg);
		return Math.round(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)) * 100) / 100;
	}
	return {
		label: wert('.directLink label'),
		titel: wert('.oco-public-title'),
		meta: wert('.oco-public-meta'),
		knopfText: wert('#downloadFile'),
		knopfRand: wert('#downloadFile', 'borderTopColor'),
		neuKnopfRand: wert('#controls .actions.creatable .button.new', 'borderTopColor'),
		endung: wert('#fileList span.extension'),
		leerText: wert('#emptycontent p'),
		ablageText: wert('.public-upload-view--dropzone'),
		ablageRand: wert('.public-upload-view--dropzone', 'borderTopColor'),
		fusszeile: wert('footer .info')
	};
};

/** Trefferprobe an der gemessenen Mitte: liegt dort wirklich dieses Element? */
const trefferProbe = (sel) => {
	const e = document.querySelector(sel);
	if (!e) { return null; }
	const r = e.getBoundingClientRect();
	if (r.width < 1 || r.height < 1) { return { flaeche: '0x0' }; }
	const x = Math.round(r.left + r.width / 2);
	const y = Math.round(r.top + r.height / 2);
	const t = document.elementFromPoint(x, y);
	return { flaeche: Math.round(r.width) + 'x' + Math.round(r.height), x, y,
		drin: !!(t && (e.contains(t) || t.contains(e))) };
};

/**
 * Der Fokusrahmen wird eingeblendet. Gewartet wird auf den ENDWERT: zwei
 * gleiche Messungen hintereinander. Ohne das misst man outline-width 0.
 */
async function fokusEndwert(seite, selektor) {
	try {
		await seite.evaluate((s) => {
			window.__ocoFokus = null;
			const e = document.querySelector(s);
			if (e) { e.focus(); }
		}, selektor);
		const griff = await seite.waitForFunction((s) => {
			const e = document.querySelector(s);
			if (!e) { return { fehlt: true }; }
			const c = getComputedStyle(e);
			const jetzt = c.outlineWidth + '|' + c.outlineStyle + '|' + c.outlineColor;
			if (window.__ocoFokus === jetzt) { return { wert: jetzt }; }
			window.__ocoFokus = jetzt;
			return false;
		}, selektor, { timeout: 5000, polling: 120 });
		const a = await griff.jsonValue();
		return a.fehlt ? FEHLT : a.wert;
	} catch (e) { return FEHLT; }
}

/**
 * Auf einen eingeblendeten Zustand warten.
 *
 * owncloud-online-modern.css legt auf den Leerzustand eine halbe Sekunde
 * ocFadeUp mit fill-mode: both. Wer sofort misst, liest opacity 0 - und ein
 * Kontrast gegen eine unsichtbare Schrift ist 1:1. Dieselbe Regel wie beim
 * Fokusrahmen: auf den Endwert warten, nicht auf Sekunden.
 */
async function warteEingeblendet(seite, selektor) {
	try {
		await seite.waitForFunction((s) => {
			const e = document.querySelector(s);
			return !!e && parseFloat(getComputedStyle(e).opacity) >= 0.999;
		}, selektor, { timeout: 5000, polling: 100 });
		return true;
	} catch (e) { return false; }
}

/** Einen echten Dateizug abfeuern. `raus` = der Zeiger verlässt das Fenster. */
async function zug(seite, art, raus) {
	return seite.evaluate(({ a, r }) => {
		const ziel = document.querySelector('#content') || document.body;
		const dt = new DataTransfer();
		dt.items.add(new File(['x'], 'zug.txt', { type: 'text/plain' }));
		const e = new DragEvent(a, { bubbles: true, cancelable: true, dataTransfer: dt });
		// relatedTarget nennt das Element, das der Zeiger nun betritt; null
		// heisst "aus dem Fenster hinaus". Genau daran entscheidet die
		// Aufräumlogik, nicht an einem Tiefenzähler.
		Object.defineProperty(e, 'relatedTarget',
			{ value: r ? null : document.querySelector('#preview') });
		ziel.dispatchEvent(e);
		return document.querySelectorAll('.oco-drop-overlay').length;
	}, { a: art, r: raus });
}

const BREITEN = [390, 768, 1440, 1920];
const listeDa = () => document.querySelectorAll('#fileList tr[data-file]').length > 0;

(async () => {
	const links = [];
	let browser = null;
	try {
		/* -------------------------------------------------- Prüfdaten anlegen */
		await dav('MKCOL', STAMM);
		await dav('MKCOL', STAMM + '/Projektunterlagen');
		await dav('MKCOL', STAMM + '/Projektunterlagen/Bilder');
		await dav('PUT', STAMM + '/Projektunterlagen/Angebot.pdf', 'PDF');
		await dav('PUT', STAMM + '/Projektunterlagen/Notizen.txt', 'Notiz\n');
		await dav('MKCOL', STAMM + '/Leerer-Ordner');
		await dav('MKCOL', STAMM + '/Ablage');
		await dav('MKCOL', STAMM + '/Geschuetzt');
		await dav('PUT', STAMM + '/Bild.png',
			fs.readFileSync(path.join(__dirname, '..', '..', 'core', 'img', 'logo.png')));
		await dav('PUT', STAMM + '/Archiv.zip', Buffer.from('PK\0\0\0\0'));
		await dav('PUT', STAMM + '/Liesmich.txt', 'Erste Zeile.\nZweite Zeile.\n');

		const V = {};
		V.bild = await freigabe(STAMM + '/Bild.png', 1);
		V.zip = await freigabe(STAMM + '/Archiv.zip', 1);
		V.txt = await freigabe(STAMM + '/Liesmich.txt', 1);
		V.ordnerR = await freigabe(STAMM + '/Projektunterlagen', 1);
		V.ordnerRW = await freigabe(STAMM + '/Projektunterlagen', 15);
		V.leerRW = await freigabe(STAMM + '/Leerer-Ordner', 15);
		V.ablage = await freigabe(STAMM + '/Ablage', 4);
		V.passwort = await freigabe(STAMM + '/Geschuetzt', 1, LINK_PASSWORT);
		Object.values(V).forEach((s) => links.push(s.id));
		const widerrufen = await freigabe(STAMM + '/Liesmich.txt', 1);
		await freigabeWeg(widerrufen.id);

		browser = await chromium.launch();
		const kontext = await browser.newContext({
			viewport: { width: 1440, height: 900 }, acceptDownloads: true
		});
		await kontext.route('**/*', (r) => r.continue({
			headers: Object.assign({}, r.request().headers(),
				{ 'cache-control': 'no-cache', pragma: 'no-cache' })
		}));
		const seite = await kontext.newPage();
		let variante = '-';
		const konsole = {};
		seite.on('console', (m) => { if (m.type() === 'error') {
			konsole[variante] = (konsole[variante] || 0) + 1; } });
		seite.on('pageerror', () => { konsole[variante] = (konsole[variante] || 0) + 1; });

		async function oeffne(name, token, warten, breite) {
			variante = name;
			await seite.setViewportSize({ width: breite || 1440, height: 900 });
			await seite.goto(BASIS + '/s/' + token, { waitUntil: 'domcontentloaded', timeout: 90000 });
			if (warten) {
				try { await seite.waitForFunction(warten, null, { timeout: 30000 }); }
				catch (e) { return null; }
			} else {
				await seite.waitForLoadState('load');
			}
			return seite.evaluate(messung);
		}

		/* ============================================================ Kriterium 6
		 * Kein waagerechtes Rollen, bei allen vier Breiten, in jeder Variante. */
		for (const [name, token, warten] of [
			['V1 Datei/Vorschau', V.bild.token, () => !!document.querySelector('#imgframe img')],
			['V2 Datei/Symbol', V.zip.token, null],
			['V3 Textdatei', V.txt.token, null],
			['V4 Ordner lesen', V.ordnerR.token, listeDa],
			['V5 Ordner schreiben', V.ordnerRW.token, listeDa],
			['V6 Ablage', V.ablage.token, () => !!document.querySelector('.public-upload-view--dropzone')]
		]) {
			for (const b of BREITEN) {
				const m = await oeffne(name, token, warten, b);
				pruefe(befunde, '6 · ' + name + ' @' + b + ' kein waagerechtes Rollen',
					m ? m.waagerechtesRollen : FEHLT, false);
				if (m && m.preview) {
					// Kriterium 3/4: die Karte hat IMMER Luft zum Fensterrand.
					pruefe(befunde, '3 · ' + name + ' @' + b + ' Karte hat Rand links',
						m.preview.x >= 16, true, 'x=' + m.preview.x);
					pruefe(befunde, '4 · ' + name + ' @' + b + ' Karte hat Rand rechts',
						m.breite - m.preview.rechts >= 16, true,
						'Abstand=' + (m.breite - m.preview.rechts));
				}
				if (m && m.downloadFile) {
					pruefe(befunde, '4 · ' + name + ' @' + b + ' Herunterladen stößt nicht an den Rand',
						m.breite - m.downloadFile.rechts >= 16, true,
						'Abstand=' + (m.breite - m.downloadFile.rechts));
				}
				if (m && m.kopfDownload) {
					pruefe(befunde, '4 · ' + name + ' @' + b + ' Kopf-Download stößt nicht an den Rand',
						m.breite - m.kopfDownload.rechts >= 16, true,
						'Abstand=' + (m.breite - m.kopfDownload.rechts));
				}
			}
		}

		/* ============================================== V1: Datei mit Vorschau */
		const v1 = await oeffne('V1 Datei/Vorschau', V.bild.token,
			() => !!document.querySelector('#imgframe img'), 1440);
		pruefe(befunde, 'V1 · Blatt der Linkseite kommt an',
			v1 ? v1.blaetter.indexOf('owncloud-online-public.min.css') >= 0 : FEHLT, true);
		pruefe(befunde, 'V1 · Blatt steht HINTER der alten Design-Ebene',
			v1 ? v1.blattReihenfolge : FEHLT, true,
			'sonst verliert es bei gleicher Spezifität');
		pruefe(befunde, '5 · V1 Karte trägt --oco-radius-card-lg',
			v1 && v1.previewStil ? v1.previewStil.borderRadius : FEHLT, '14px');
		pruefe(befunde, '5 · V1 Karte trägt --oco-border-control',
			v1 && v1.previewStil ? v1.previewStil.borderTopColor : FEHLT, tokenFarbe('--oco-border-control'));
		pruefe(befunde, '3 · V1 Karte ist die schmale (640)',
			v1 && v1.previewStil ? v1.previewStil.maxWidth : FEHLT, '640px');
		pruefe(befunde, '3 · V1 Karte hat 48px Luft nach oben',
			v1 && v1.contentStil ? v1.contentStil.paddingTop : FEHLT, '48px');
		pruefe(befunde, '2 · V1 Kopfleiste steht im Fluss',
			v1 && v1.headerStil ? v1.headerStil.position : FEHLT, 'static');
		pruefe(befunde, '2 · V1 Kopfleiste ist 64 hoch',
			v1 && v1.headerStil ? v1.headerStil.height : FEHLT, '64px');
		pruefe(befunde, '2 · V1 Logo steht links bündig',
			v1 && v1.logoStil ? v1.logoStil.backgroundPosition : FEHLT, '0% 50%');
		pruefe(befunde, '2 · V1 Logo ohne Vorlauf aus header.css',
			v1 && v1.logoStil ? v1.logoStil.paddingLeft : FEHLT, '0px');
		pruefe(befunde, '2 · V1 Logo beginnt am Innenabstand der Leiste',
			v1 && v1.logo ? v1.logo.x : FEHLT, 24);
		pruefe(befunde, '2 · V1 Logo im Seitenverhältnis von logo.svg (56x36)',
			v1 && v1.logo ? v1.logo.b + 'x' + v1.logo.h : FEHLT, '56x36');
		pruefe(befunde, 'V1 · kein Vorlauf mehr am Inhalt (Leiste ist im Fluss)',
			v1 && v1.contentWrapper ? v1.contentWrapper.paddingTop : FEHLT, '0px');
		pruefe(befunde, 'V1 · Meldungsleiste unter der Kopfleiste',
			v1 && v1.benachrichtigung ? v1.benachrichtigung.top : FEHLT, '64px');
		pruefe(befunde, '3 · V1 Dateiname steht sichtbar in der Karte',
			v1 ? v1.titel : FEHLT, 'Bild.png');
		pruefe(befunde, '3 · V1 Größe steht als eigene Zeile', v1 && v1.meta ? true : FEHLT, true,
			'gemessen: ' + (v1 ? v1.meta : '-'));
		pruefe(befunde, 'V1 · genau eine h1 auf der Seite', v1 ? v1.ueberschriftenH1 : FEHLT, 1);
		pruefe(befunde, '1 · V1 kein zweiter Herunterladen-Knopf in der Kopfleiste',
			v1 ? v1.kopfDownload === null : FEHLT, true);
		pruefe(befunde, '4 · V1 Knopf heißt nur noch "Herunterladen"',
			v1 && v1.downloadFileText ? v1.downloadFileText.indexOf('Bild.png') < 0 : FEHLT, true,
			'gemessen: ' + (v1 ? v1.downloadFileText : '-'));
		pruefe(befunde, '4 · V1 Knopf ist mindestens 220 breit',
			v1 && v1.downloadFileStil ? v1.downloadFileStil.minWidth : FEHLT, '220px');
		pruefe(befunde, '4 · V1 Knopf ist 44 hoch',
			v1 && v1.downloadFileStil ? v1.downloadFileStil.minHeight : FEHLT, '44px');
		pruefe(befunde, '4 · V1 Knopf schneidet den Text nicht mehr ab',
			v1 && v1.downloadFileStil ? v1.downloadFileStil.textOverflow : FEHLT, 'clip');
		pruefe(befunde, 'V1 · direkter Link nimmt die volle Kartenbreite',
			v1 && v1.directLink && v1.preview
				? v1.directLink.b > v1.preview.b - 80 : FEHLT, true,
			v1 && v1.directLink ? v1.directLink.b + ' von ' + v1.preview.b : '-');
		pruefe(befunde, 'V1 · Beschriftung ohne Deckkraftdämpfung',
			v1 && v1.labelStil ? v1.labelStil.opacity : FEHLT, '1');
		pruefe(befunde, '5 · V1 Vorschau steht auf einer Bühne',
			v1 && v1.imgframeStil ? v1.imgframeStil.backgroundColor : FEHLT, 'rgb(237, 241, 246)');
		pruefe(befunde, '1 · V1 federierter Knopf bleibt erhalten',
			v1 && v1.save ? v1.save.b > 0 : FEHLT, true);

		const k1 = await seite.evaluate(kontraste);
		pruefe(befunde, 'WCAG · V1 Dateiname ≥ 4,5:1', k1.titel >= 4.5, true, k1.titel + ':1');
		pruefe(befunde, 'WCAG · V1 Größe ≥ 4,5:1', k1.meta >= 4.5, true, k1.meta + ':1');
		pruefe(befunde, 'WCAG · V1 Beschriftung "Direkter Link" ≥ 4,5:1',
			k1.label >= 4.5, true, k1.label + ':1');
		pruefe(befunde, 'WCAG · V1 Knopfschrift ≥ 4,5:1',
			k1.knopfText >= 4.5, true, k1.knopfText + ':1');
		pruefe(befunde, 'WCAG · V1 Knopfrand ≥ 3:1 (1.4.11)',
			k1.knopfRand >= 3, true, k1.knopfRand + ':1');
		pruefe(befunde, 'WCAG · V1 Fußzeile ≥ 4,5:1', k1.fusszeile >= 4.5, true, k1.fusszeile + ':1');

		const fokusKnopf = await fokusEndwert(seite, '#downloadFile');
		pruefe(befunde, 'WCAG · V1 Fokusrahmen am Hauptknopf sichtbar',
			fokusKnopf === FEHLT ? FEHLT : /^2px\|solid/.test(fokusKnopf), true, fokusKnopf);
		const fokusFeld = await fokusEndwert(seite, '#directLink');
		pruefe(befunde, 'WCAG · V1 Fokusrahmen am Feld sichtbar',
			fokusFeld === FEHLT ? FEHLT : /^2px\|solid/.test(fokusFeld), true, fokusFeld);

		const treffer1 = await seite.evaluate(trefferProbe, '#downloadFile');
		pruefe(befunde, 'WCAG · V1 Hauptknopf ist an seiner Mitte klickbar',
			treffer1 ? treffer1.drin : FEHLT, true, treffer1 ? treffer1.flaeche : '-');

		/* ================================================ V2: MIME-Symbolkachel */
		const v2 = await oeffne('V2 Datei/Symbol', V.zip.token,
			() => !!document.querySelector('#imgframe img[width]'), 1440);
		pruefe(befunde, '5 · V2 Symbolkachel ist 88x88',
			v2 && v2.symbolkachel ? v2.symbolkachel.b + 'x' + v2.symbolkachel.h : FEHLT, '88x88');
		pruefe(befunde, '3 · V2 Dateiname steht sichtbar', v2 ? v2.titel : FEHLT, 'Archiv.zip');

		/* ========================================== V4: Ordner-Link, nur Lesen */
		const v4 = await oeffne('V4 Ordner lesen', V.ordnerR.token, listeDa, 1440);
		pruefe(befunde, '3 · V4 Liste steht in der Karte (1120)',
			v4 && v4.previewStil ? v4.previewStil.maxWidth : FEHLT, '1120px');
		pruefe(befunde, '5 · V4 Karte trägt runde Ecken',
			v4 && v4.previewStil ? v4.previewStil.borderRadius : FEHLT, '14px');
		pruefe(befunde, '1 · V4 Kartenkopf steht im Fluss',
			v4 && v4.controlsStil ? v4.controlsStil.position : FEHLT, 'static');
		pruefe(befunde, '1 · V4 Kartenkopf liegt IN der Karte',
			v4 && v4.controls && v4.preview
				? v4.controls.y >= v4.preview.y && v4.controls.unten <= v4.preview.unten : FEHLT, true);
		pruefe(befunde, 'V4 · Tabelle ohne den 44er Versatz der festen Leiste',
			v4 && v4.filestableStil ? v4.filestableStil.top : FEHLT, '0px');
		pruefe(befunde, 'V4 · Wurzelkrume heißt wie die Freigabe, nicht "Alle Dateien"',
			v4 ? v4.brotkrumeWurzel : FEHLT, 'Projektunterlagen');
		pruefe(befunde, 'V4 · Eintragszähler im Kartenkopf',
			v4 && v4.kartenZaehler ? /\d/.test(v4.kartenZaehler) : FEHLT, true,
			'gemessen: ' + (v4 ? v4.kartenZaehler : '-'));
		pruefe(befunde, 'V4 · Absage "keine Berechtigung" wird nicht gerendert',
			v4 ? v4.notCreatable : FEHLT, 0);
		// DIE FALLE: auf einem Nur-Lese-Link darf der Knopf nicht da sein.
		pruefe(befunde, '1 · V4 Kern hängt .hidden an', v4 ? v4.creatableVersteckt : FEHLT, true);
		pruefe(befunde, '1 · V4 Neu-Knopf ist weg (display none)',
			v4 && v4.creatableDisplay ? v4.creatableDisplay.display : FEHLT, 'none');
		pruefe(befunde, '1 · V4 Neu-Knopf ohne Fläche',
			v4 && v4.neuKnopf ? v4.neuKnopf.b + 'x' + v4.neuKnopf.h : FEHLT, '0x0');
		pruefe(befunde, '1 · V4 kein Hinweischip auf einem Nur-Lese-Link',
			v4 ? v4.hinweisChip === null : FEHLT, true);
		pruefe(befunde, '1 · V4 keine gestrichelte Ablagefläche',
			v4 && v4.emptycontent ? v4.emptycontent.borderStyle : FEHLT, 'none');
		pruefe(befunde, '4 · V4 Kopf-Download bleibt (einziges "Alles herunterladen")',
			v4 && v4.kopfDownload ? v4.kopfDownload.b > 0 : FEHLT, true);
		const k4 = await seite.evaluate(kontraste);
		pruefe(befunde, 'WCAG · V4 Dateiendung ungedämpft ≥ 4,5:1',
			k4.endung >= 4.5, true, k4.endung + ':1');

		// Die Mehrfachauswahl darf ihre Kopfzeile nicht ins Nichts springen lassen.
		await seite.evaluate(() => { const c = document.querySelector('#select_all_files');
			if (c) { c.click(); } });
		let multi = FEHLT;
		try {
			await seite.waitForFunction(() => !!document.querySelector('table.multiselect'),
				null, { timeout: 5000 });
			multi = await seite.evaluate(() => {
				const t = document.querySelector('#filestable thead');
				const r = t.getBoundingClientRect();
				const tab = document.querySelector('#filestable').getBoundingClientRect();
				return { position: getComputedStyle(t).position,
					buendig: Math.abs(r.left - tab.left) < 3 };
			});
		} catch (e) { /* bleibt FEHLT */ }
		pruefe(befunde, 'V4 · Auswahl-Kopfzeile bleibt im Fluss',
			multi === FEHLT ? FEHLT : multi.position, 'static');
		pruefe(befunde, 'V4 · Auswahl-Kopfzeile steht über der Tabelle',
			multi === FEHLT ? FEHLT : multi.buendig, true);

		/* ==================================== V5: Ordner-Link mit Schreibrecht */
		const v5 = await oeffne('V5 Ordner schreiben', V.ordnerRW.token, listeDa, 1440);
		pruefe(befunde, '1 · V5 Kern hängt kein .hidden an', v5 ? v5.creatableVersteckt : FEHLT, false);
		pruefe(befunde, '1 · V5 Neu-Knopf trägt die Pillenform',
			v5 && v5.neuKnopfStil ? v5.neuKnopfStil.borderRadius : FEHLT, '999px');
		pruefe(befunde, '1 · V5 Neu-Knopf hat --oco-btn-small',
			v5 && v5.neuKnopfStil ? v5.neuKnopfStil.height : FEHLT, '36px');
		pruefe(befunde, '1 · V5 Neu-Knopf trägt --oco-border-control',
			v5 && v5.neuKnopfStil ? v5.neuKnopfStil.borderTopColor : FEHLT, tokenFarbe('--oco-border-control'));
		pruefe(befunde, '1 · V5 Neu-Knopf zeigt sein Wort',
			v5 && v5.neuKnopfText ? v5.neuKnopfText.length > 0 : FEHLT, true,
			'gemessen: ' + (v5 ? v5.neuKnopfText : '-'));
		// DER KERN VON KRITERIUM 1: er sitzt IM Kartenkopf, nicht mehr oben links.
		pruefe(befunde, '1 · V5 Neu-Knopf sitzt im Kartenkopf',
			v5 && v5.neuKnopf && v5.controls
				? v5.neuKnopf.y >= v5.controls.y && v5.neuKnopf.unten <= v5.controls.unten
				: FEHLT, true);
		pruefe(befunde, '1 · V5 Neu-Knopf steht rechts in der Karte',
			v5 && v5.neuKnopf && v5.preview
				? v5.preview.rechts - v5.neuKnopf.rechts < 60 : FEHLT, true,
			v5 && v5.neuKnopf ? 'Abstand zur Kartenkante: '
				+ (v5.preview.rechts - v5.neuKnopf.rechts) : '-');
		pruefe(befunde, '1 · V5 Hinweischip im Kartenkopf',
			v5 && v5.hinweisChip ? v5.hinweisChip.length > 0 : FEHLT, true,
			'gemessen: ' + (v5 ? v5.hinweisChip : '-'));
		const trefferNeu = await seite.evaluate(trefferProbe,
			'#controls .actions.creatable .button.new');
		pruefe(befunde, '1 · V5 Neu-Knopf ist an seiner Mitte klickbar',
			trefferNeu ? trefferNeu.drin : FEHLT, true,
			'files.css setzt z-index -30 am Behälter');
		pruefe(befunde, 'WCAG · V5 Neu-Knopf ist mindestens 24x24',
			trefferNeu && trefferNeu.flaeche !== '0x0'
				? trefferNeu.flaeche.split('x').every((n) => Number(n) >= 24) : FEHLT, true,
			trefferNeu ? trefferNeu.flaeche : '-');
		const k5 = await seite.evaluate(kontraste);
		pruefe(befunde, 'WCAG · V5 Neu-Knopf-Rand ≥ 3:1 (1.4.11)',
			k5.neuKnopfRand >= 3, true, k5.neuKnopfRand + ':1');

		/* --- Das Menü: rechtsbündig unter der Knopfkante, gleich breite Zeilen */
		let menue = FEHLT;
		try {
			await seite.mouse.click(trefferNeu.x, trefferNeu.y);
			await seite.waitForFunction(() => {
				const m = document.querySelector('.newFileMenu');
				return m && !m.classList.contains('hidden') && getComputedStyle(m).display !== 'none';
			}, null, { timeout: 10000 });
			menue = await seite.evaluate(() => {
				const m = document.querySelector('.newFileMenu');
				const k = document.querySelector('#controls .actions.creatable .button.new');
				const mr = m.getBoundingClientRect(); const kr = k.getBoundingClientRect();
				const e = Array.from(m.querySelectorAll('.menuitem')).map((x) => ({
					tag: x.tagName.toLowerCase(),
					b: Math.round(x.getBoundingClientRect().width),
					h: Math.round(x.getBoundingClientRect().height) }));
				return {
					anzahl: e.length,
					imFenster: mr.left >= 0,
					rechtsbuendig: Math.abs(mr.right - kr.right) <= 3,
					unterDemKnopf: mr.top >= kr.bottom - 1,
					// "Hochladen" ist als einziger Eintrag ein <button> und bekam
					// aus core/css/inputs.css eine eigene Breite - gemessen 73 in
					// einer 140er Zeile.
					gleichBreit: e.length > 1 && e.every((x) => x.b === e[0].b),
					breiten: e.map((x) => x.tag + ':' + x.b + 'x' + x.h).join(' ')
				};
			});
		} catch (e) { /* bleibt FEHLT */ }
		pruefe(befunde, '1 · V5 Menü öffnet sich', menue === FEHLT ? FEHLT : menue.anzahl > 1, true,
			menue === FEHLT ? '' : menue.anzahl + ' Einträge');
		pruefe(befunde, '1 · V5 Menü steht im Fenster',
			menue === FEHLT ? FEHLT : menue.imFenster, true,
			'files.css schob es mit margin-left -56px nach links hinaus');
		pruefe(befunde, '1 · V5 Menü ist rechtsbündig unter der Knopfkante',
			menue === FEHLT ? FEHLT : menue.rechtsbuendig, true);
		pruefe(befunde, '1 · V5 Menü hängt unter dem Knopf',
			menue === FEHLT ? FEHLT : menue.unterDemKnopf, true);
		pruefe(befunde, '1 · V5 Menüeinträge sind gleich breit',
			menue === FEHLT ? FEHLT : menue.gleichBreit, true,
			menue === FEHLT ? '' : menue.breiten);
		await seite.keyboard.press('Escape');

		/* --- Die Ziehfläche: GEZÄHLT, nicht auf Vorhandensein geprüft -------- */
		pruefe(befunde, '1 · V5 vor dem Zug keine Überlagerung',
			await seite.evaluate(() => document.querySelectorAll('.oco-drop-overlay').length), 0);
		pruefe(befunde, '1 · V5 beim Ziehen genau EINE Überlagerung',
			await zug(seite, 'dragenter', false), 1);
		pruefe(befunde, '1 · V5 zweites dragenter stapelt nicht',
			await zug(seite, 'dragenter', false), 1);
		pruefe(befunde, '1 · V5 drittes dragenter stapelt nicht',
			await zug(seite, 'dragenter', false), 1);
		pruefe(befunde, '1 · V5 Liste ist im Ziehzustand',
			await seite.evaluate(
				() => document.querySelector('#filestable').classList.contains('oco-dragover')),
			true);
		pruefe(befunde, '1 · V5 nach dem Ablegen keine Überlagerung',
			await zug(seite, 'drop', false), 0);
		await zug(seite, 'dragenter', false);
		pruefe(befunde, '1 · V5 nach dem Verlassen des Fensters keine Überlagerung',
			await zug(seite, 'dragleave', true), 0);
		await zug(seite, 'dragenter', false);
		await seite.keyboard.press('Escape');
		pruefe(befunde, '1 · V5 nach Escape keine Überlagerung',
			await seite.evaluate(() => document.querySelectorAll('.oco-drop-overlay').length), 0);
		await zug(seite, 'dragenter', false);
		await seite.evaluate(() => window.dispatchEvent(new DragEvent('dragend', { bubbles: true })));
		pruefe(befunde, '1 · V5 nach dragend keine Überlagerung',
			await seite.evaluate(() => document.querySelectorAll('.oco-drop-overlay').length), 0);
		pruefe(befunde, '1 · V5 Ziehzustand der Liste ist zurückgenommen',
			await seite.evaluate(
				() => document.querySelector('#filestable').classList.contains('oco-dragover')),
			false);

		/* --- Der Funktionsbeweis: echte Datei, echter Ordner ---------------- */
		await seite.goto(BASIS + '/s/' + V.ordnerRW.token,
			{ waitUntil: 'domcontentloaded', timeout: 90000 });
		await seite.waitForFunction(listeDa, null, { timeout: 30000 });
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oco-linkseite-'));
		const dateiname = 'hochlade-probe.txt';
		fs.writeFileSync(path.join(tmpDir, dateiname), 'Beweis fuer den Schreibfall.\n');
		let hoch = FEHLT;
		try {
			await seite.setInputFiles('#file_upload_start', path.join(tmpDir, dateiname));
			await seite.waitForFunction(
				(n) => !!document.querySelector('#fileList tr[data-file="' + n + '"]'),
				dateiname, { timeout: 60000 });
			hoch = 'ja';
		} catch (e) { hoch = FEHLT; }
		fs.rmSync(tmpDir, { recursive: true, force: true });
		pruefe(befunde, '1 · V5 Hochladen geht weiter', hoch, 'ja');
		// Der Zaehler im Kartenkopf haengt an einem MutationObserver auf
		// #fileList, nicht am 'updated' der FileList: das feuert nur beim
		// vollstaendigen Neuaufbau. Nach einem Upload muss er trotzdem stimmen.
		const zaehlerNachUpload = await seite.evaluate(() => {
			const z = document.querySelector('.oco-card-count');
			const zeilen = document.querySelectorAll('#fileList tr[data-file]').length;
			return { text: z ? z.textContent : null, zeilen };
		});
		pruefe(befunde, '1 · V5 Zaehler folgt dem Upload',
			zaehlerNachUpload.text
				? zaehlerNachUpload.text.indexOf(String(zaehlerNachUpload.zeilen)) >= 0 : FEHLT,
			true, 'gemessen: ' + zaehlerNachUpload.text + ' bei ' + zaehlerNachUpload.zeilen + ' Zeilen');

		const ordnername = 'neuer-ordner-probe';
		let ordner = FEHLT;
		try {
			const t = await seite.evaluate(trefferProbe, '#controls .actions.creatable .button.new');
			await seite.mouse.click(t.x, t.y);
			await seite.waitForFunction(() => { const m = document.querySelector('.newFileMenu');
				return m && !m.classList.contains('hidden'); }, null, { timeout: 10000 });
			await seite.click('.newFileMenu a.menuitem');
			await seite.fill('.newFileMenu input[type=text]', ordnername);
			await seite.press('.newFileMenu input[type=text]', 'Enter');
			await seite.waitForFunction(
				(n) => !!document.querySelector('#fileList tr[data-file="' + n + '"]'),
				ordnername, { timeout: 30000 });
			ordner = 'ja';
		} catch (e) { ordner = FEHLT; }
		pruefe(befunde, '1 · V5 Ordner-Anlegen geht weiter', ordner, 'ja');

		// Unabhängig vom DOM des laufenden Fensters nachweisen.
		const pf = await (await fetch(DAV + STAMM + '/Projektunterlagen',
			{ method: 'PROPFIND', headers: Object.assign({ Depth: '1' }, KOPF) })).text();
		pruefe(befunde, '1 · V5 hochgeladene Datei liegt per PROPFIND im Ordner',
			pf.indexOf(dateiname) >= 0, true);
		pruefe(befunde, '1 · V5 angelegter Ordner liegt per PROPFIND im Ordner',
			pf.indexOf(ordnername) >= 0, true);

		/* ================================ V5b: leerer Ordner mit Schreibrecht */
		const v5b = await oeffne('V5b Ordner leer', V.leerRW.token, () => {
			const e = document.querySelector('#emptycontent');
			return !!e && getComputedStyle(e).display !== 'none';
		}, 1440);
		pruefe(befunde, '1 · V5b gestrichelte Ablagefläche im leeren Schreib-Ordner',
			v5b && v5b.emptycontent ? v5b.emptycontent.borderStyle : FEHLT, 'dashed');
		pruefe(befunde, '1 · V5b Ablagefläche trägt --oco-radius-dropzone',
			v5b && v5b.emptycontent ? v5b.emptycontent.radius : FEHLT, '18px');
		pruefe(befunde, '3 · V5b Ablagefläche bleibt in der Karte',
			v5b && v5b.emptycontent && v5b.preview
				? v5b.emptycontent.rechts <= v5b.preview.rechts : FEHLT, true,
			v5b && v5b.emptycontent
				? v5b.emptycontent.rechts + ' gegen ' + v5b.preview.rechts : '-');
		pruefeWahr(befunde, 'V5b Leerzustand ist eingeblendet (Messvorbedingung)',
			await warteEingeblendet(seite, '#emptycontent'),
			'modern.css blendet ihn mit ocFadeUp ein');
		const k5b = await seite.evaluate(kontraste);
		pruefe(befunde, 'WCAG · V5b Text des Leerzustands ≥ 4,5:1',
			k5b.leerText >= 4.5, true, k5b.leerText + ':1');

		/* ============================================ V6: reine Dateiablage */
		const v6 = await oeffne('V6 Ablage', V.ablage.token,
			() => !!document.querySelector('.public-upload-view--dropzone'), 1440);
		pruefe(befunde, '1 · V6 Ablagefläche ist gestrichelt, nicht gepunktet',
			v6 && v6.dropzoneStil ? v6.dropzoneStil.borderTopStyle : FEHLT, 'dashed');
		pruefe(befunde, '1 · V6 Ablagefläche ohne Deckkraftdämpfung',
			v6 && v6.dropzoneStil ? v6.dropzoneStil.opacity : FEHLT, '1');
		pruefe(befunde, '3 · V6 steht in der Karte',
			v6 && v6.previewStil ? v6.previewStil.borderRadius : FEHLT, '14px');
		const k6 = await seite.evaluate(kontraste);
		pruefe(befunde, 'WCAG · V6 Text der Ablagefläche ≥ 4,5:1',
			k6.ablageText >= 4.5, true, k6.ablageText + ':1');
		// Die Fläche liegt in einem <label> um das Dateifeld: ein Klick öffnet
		// die Dateiauswahl. Damit ist sie ein Bedienelement, und ihre einzige
		// Grenze braucht 3:1 (WCAG 1.4.11).
		pruefe(befunde, 'WCAG · V6 Rand der Ablagefläche ≥ 3:1 (1.4.11)',
			k6.ablageRand >= 3, true, k6.ablageRand + ':1');

		/* ================================= V7 und V8: bewusst nicht angefasst */
		variante = 'V7 Passwort';
		await seite.goto(BASIS + '/s/' + V.passwort.token,
			{ waitUntil: 'domcontentloaded', timeout: 90000 });
		const v7 = await seite.evaluate(() => ({
			istGastseite: document.body.id === 'body-login',
			feld: !!document.querySelector('#password'),
			blaetter: Array.from(document.querySelectorAll('link[rel=stylesheet]'))
				.map((l) => (l.href.split('/').pop() || '').split('?')[0])
		}));
		pruefe(befunde, 'V7 · Passwortabfrage bleibt das Gastlayout', v7.istGastseite, true);
		pruefe(befunde, 'V7 · Passwortfeld ist da', v7.feld, true);
		// Der Filter am Grundlayout: die Gastseiten dürfen das neue Blatt NICHT
		// bekommen, sonst trifft jede künftige unspezifische Regel darin auch
		// die Anmeldeseite.
		pruefe(befunde, 'V7 · Blatt der Linkseite kommt NICHT an',
			v7.blaetter.indexOf('owncloud-online-public.min.css') < 0, true);
		pruefe(befunde, 'V7 · alte Design-Ebene trägt die Seite weiter',
			v7.blaetter.indexOf('owncloud-online-modern.min.css') >= 0, true);

		variante = 'V8 Toter Link';
		await seite.goto(BASIS + '/s/' + widerrufen.token,
			{ waitUntil: 'domcontentloaded', timeout: 90000 });
		const v8 = await seite.evaluate(() => ({
			istGastseite: document.body.id === 'body-login',
			blaetter: Array.from(document.querySelectorAll('link[rel=stylesheet]'))
				.map((l) => (l.href.split('/').pop() || '').split('?')[0])
		}));
		pruefe(befunde, 'V8 · toter Link bleibt das Gastlayout', v8.istGastseite, true);
		pruefe(befunde, 'V8 · Blatt der Linkseite kommt NICHT an',
			v8.blaetter.indexOf('owncloud-online-public.min.css') < 0, true);

		/* ============================================ Tote Dateien sind weg */
		for (const pfad of ['apps/files_sharing/templates/part.404.php',
			'apps/files_sharing/css/404.css', 'apps/files_sharing/css/404.min.css']) {
			pruefe(befunde, 'Tot · ' + pfad + ' ist gelöscht',
				fs.existsSync(path.join(__dirname, '..', '..', pfad)), false);
		}
		// Nichts doppelt: die öffentliche Seite wird nicht mehr aus zwei
		// Generationen zugleich bedient.
		const modern = fs.readFileSync(path.join(__dirname, '..', '..',
			'core', 'css', 'owncloud-online-modern.css'), 'utf8');
		pruefe(befunde, 'Nichts doppelt · modern.css kennt kein #body-public mehr',
			(modern.match(/#body-public/g) || []).length, 0);

		/* ================================================== Konsolenfehler */
		const laut = Object.keys(konsole).filter((k) => !/V8/.test(k));
		pruefeWahr(befunde, 'Keine neuen Konsolenfehler auf der Linkseite',
			laut.length === 0, JSON.stringify(konsole));
	} finally {
		if (browser) { await browser.close(); }
		for (const id of links) { try { await freigabeWeg(id); } catch (e) { /* egal */ } }
		await dav('DELETE', STAMM);
	}

	process.exit(bericht(befunde, 'Öffentliche Linkseite — acht Varianten') ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
