/**
 * Prueft die Detailleiste (#app-sidebar) - die acht Punkte der Abnahme.
 *
 *   A  Panel ist ein Kasten mit Rundung, das Schließkreuz sitzt DARIN
 *   B  Rechte-Kästchen vollstaendig lesbar, Ablaufdatum ueberlappt nichts
 *   C  Text und das Info-"i" haben Platz zum Rand
 *   D  Knöpfe im Kommentar-/Aktivitaetsstrom tragen das Aussehen des Entwurfs
 *   E  Vorschau: ein Symbol bleibt ein Symbol (48 Pixel, mittig)
 *   F  Die Knöpfe der Linkzeile sind mittige Symbolknöpfe und passen hinein
 *   G  Alle Reiter und alle Freigabefunktionen sind erreichbar
 *   H  Reiterleiste in Produktfarben, WCAG-konform, mit Reiter-Semantik
 *
 * Aufruf:  OC_PASSWORD=... node tests/visual/pruefe-detailleiste.js
 * Optional: OC_URL, OC_USER, OC_BREITE (Vorgabe 1440), OC_EMPFAENGER
 *
 * Die Testdaten legt das Skript SELBST an und raeumt sie wieder weg: eine
 * Benutzer- oder Gruppenfreigabe und zwei oeffentliche Links an OC_DATEI
 * (Vorgabe probe-1.txt). Gebraucht werden ausserdem diese Datei und ein
 * Ordner (OC_ORDNER, Vorgabe Beispielordner) - beide muessen im Wurzelordner
 * des Kontos liegen.
 *
 * Wen es freigibt, sucht es ueber dieselbe Schnittstelle wie der Dialog
 * selbst (sharees). Gibt es einen zweiten Benutzer, nimmt es den; sonst die
 * Gruppe, in der das Konto steckt. Beides erzeugt dieselbe Zeile in der
 * Freigabeliste - und genau die wird gemessen.
 *
 * Was schon vor dem Lauf da war, bleibt unangetastet: weggeraeumt wird nur,
 * was dieser Lauf selbst angelegt hat.
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;
const BREITE = Number(process.env.OC_BREITE || 1440);
const DATEI = process.env.OC_DATEI || 'probe-1.txt';
const ORDNER = process.env.OC_ORDNER || 'Beispielordner';

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-detailleiste.js');
	process.exit(2);
}

/* ----------------------------------------------------------------------
 * Testdaten: anlegen und wieder wegraeumen
 *
 * Ueber die OCS-Schnittstelle, nicht ueber die Oberflaeche: die Oberflaeche
 * ist der Prueflings, sie darf nicht auch noch das Werkzeug sein. Faellt das
 * Anlegen aus (keine zweite Person, keine Gruppe, Freigabe abgeschaltet),
 * melden die betroffenen Punkte weiter UNGEPRUEFT - nie gruen.
 * -------------------------------------------------------------------- */

const OCS = BASIS + '/ocs/v1.php';
const FREIGABEN = OCS + '/apps/files_sharing/api/v1/shares';
const OCS_KOPF = {
	'OCS-APIREQUEST': 'true',
	Authorization: 'Basic ' + Buffer.from(BENUTZER + ':' + PASSWORT).toString('base64'),
	'Content-Type': 'application/x-www-form-urlencoded'
};

/** Ein OCS-Aufruf. Liefert { code, daten } oder wirft nicht. */
async function ocs(adresse, verfahren, felder) {
	const trenn = adresse.indexOf('?') === -1 ? '?' : '&';
	const einstellung = { method: verfahren || 'GET', headers: OCS_KOPF };
	if (felder) { einstellung.body = new URLSearchParams(felder).toString(); }
	try {
		const antwort = await fetch(adresse + trenn + 'format=json', einstellung);
		const roh = await antwort.json();
		return { code: roh.ocs.meta.statuscode, text: roh.ocs.meta.message || '', daten: roh.ocs.data };
	} catch (e) {
		return { code: -1, text: String(e).slice(0, 120), daten: null };
	}
}

/**
 * Sucht einen Freigabeempfaenger so, wie es der Dialog selbst tut.
 *
 * Die Suche hat eine Mindestlaenge (shareapi_search_min_length, Vorgabe 2-3);
 * ein leeres Suchwort liefert nichts. Deshalb werden mehrere Woerter probiert.
 */
async function empfaengerSuchen() {
	const woerter = [];
	if (process.env.OC_EMPFAENGER) { woerter.push(process.env.OC_EMPFAENGER); }
	woerter.push(BENUTZER, 'admin', 'user', 'test');
	for (const wort of woerter) {
		if (!wort || wort.length < 2) { continue; }
		const a = await ocs(FREIGABEN.replace('/shares', '/sharees')
			+ '?search=' + encodeURIComponent(wort) + '&itemType=file&perPage=200');
		if (a.code !== 100 || !a.daten) { continue; }
		const d = a.daten;
		const listen = [
			[(d.exact && d.exact.users) || [], 0],
			[d.users || [], 0],
			[(d.exact && d.exact.groups) || [], 1],
			[d.groups || [], 1]
		];
		for (const [liste, art] of listen) {
			for (const eintrag of liste) {
				const mit = eintrag.value && eintrag.value.shareWith;
				if (!mit) { continue; }
				// Sich selbst kann man nicht freigeben - eine Gruppe, in der
				// man steckt, schon.
				if (art === 0 && mit === BENUTZER) { continue; }
				return { art, mit, name: eintrag.label || mit };
			}
		}
	}
	return null;
}

/**
 * Legt an, was die Punkte B, F und G brauchen.
 *
 * @return {Promise<{ids: number[], empfaenger: ?string, grund: ?string}>}
 */
async function testdatenAnlegen() {
	const ids = [];
	let empfaenger = null;
	let grund = null;

	const vorhanden = await ocs(FREIGABEN + '?path=' + encodeURIComponent('/' + DATEI));
	const alt = (vorhanden.code === 100 && Array.isArray(vorhanden.daten)) ? vorhanden.daten : [];
	const hatPerson = alt.some((s) => Number(s.share_type) === 0 || Number(s.share_type) === 1);
	const links = alt.filter((s) => Number(s.share_type) === 3).length;

	if (hatPerson) {
		empfaenger = '(schon vorhanden)';
	} else {
		const ziel = await empfaengerSuchen();
		if (!ziel) {
			grund = 'kein Freigabeempfaenger auffindbar (weder Benutzer noch Gruppe)';
		} else {
			const a = await ocs(FREIGABEN, 'POST', {
				path: '/' + DATEI, shareType: String(ziel.art), shareWith: ziel.mit, permissions: '19'
			});
			if (a.code === 100 && a.daten && a.daten.id) {
				ids.push(a.daten.id);
				empfaenger = ziel.name + (ziel.art === 1 ? ' (Gruppe)' : '');
			} else {
				grund = 'Freigabe liess sich nicht anlegen: ' + a.code + ' ' + a.text;
			}
		}
	}

	// Zwei Links, damit auch die zweite Zeile der Linkliste gemessen wird.
	for (let i = links; i < 2; i++) {
		const a = await ocs(FREIGABEN, 'POST', {
			path: '/' + DATEI, shareType: '3', permissions: '1', name: 'Pruefling ' + (i + 1)
		});
		if (a.code === 100 && a.daten && a.daten.id) { ids.push(a.daten.id); }
		else if (!grund) { grund = 'Link liess sich nicht anlegen: ' + a.code + ' ' + a.text; }
	}
	return { ids, empfaenger, grund };
}

/** Loescht genau die Freigaben, die dieser Lauf angelegt hat. */
async function testdatenWegraeumen(ids) {
	const uebrig = [];
	for (const id of ids) {
		const a = await ocs(FREIGABEN + '/' + id, 'DELETE');
		if (a.code !== 100) { uebrig.push(id + ' (' + a.code + ')'); }
	}
	return uebrig;
}

const ergebnisse = [];
function pruefe(punkt, name, ok, wert) {
	ergebnisse.push({ punkt, name, ok: ok === true, wert });
}
function ungeprueft(punkt, name, grund) {
	ergebnisse.push({ punkt, name, ok: null, wert: grund });
}

/** Kontrastverhaeltnis zweier gerenderter rgb()-Farben (WCAG-Formel). */
function kontrast(a, b) {
	const leucht = (s) => {
		const m = String(s).match(/[\d.]+/g).map(Number);
		const k = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
		return 0.2126 * k(m[0]) + 0.7152 * k(m[1]) + 0.0722 * k(m[2]);
	};
	const l1 = leucht(a);
	const l2 = leucht(b);
	return Math.round(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)) * 100) / 100;
}

/** Ueberlappen sich zwei Rechtecke? */
function ueberlappt(a, b) {
	return a.left < b.right - 1 && b.left < a.right - 1
		&& a.top < b.bottom - 1 && b.top < a.bottom - 1;
}

async function anmelden(browser) {
	const kontext = await browser.newContext({ viewport: { width: BREITE, height: 900 } });
	const seite = await kontext.newPage();
	const jsFehler = [];
	seite.on('pageerror', (e) => jsFehler.push(String(e).slice(0, 200)));
	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'domcontentloaded' }),
		seite.click('#submit'),
	]);
	if (await seite.$('#body-login')) {
		console.error('Anmeldung fehlgeschlagen.');
		process.exit(2);
	}
	return { seite, jsFehler };
}

/** Oeffnet die Detailleiste zu einem Eintrag der Dateiliste. */
async function detailsOeffnen(seite, name) {
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#fileList tr[data-file]', { timeout: 30000 });
	await seite.waitForFunction((n) => {
		const tr = document.querySelector('#fileList tr[data-file="' + n + '"]');
		return !!(tr && tr.querySelector('input.selectCheckBox'));
	}, name, { timeout: 30000 });
	await seite.evaluate((n) => {
		document.querySelector('#fileList tr[data-file="' + n + '"] input.selectCheckBox').click();
	}, name);
	await seite.waitForFunction(() => !!document.querySelector('.oco-selectbar [data-action="share"]'), null, { timeout: 20000 });
	await seite.evaluate(() => document.querySelector('.oco-selectbar [data-action="share"]').click());
	await seite.waitForFunction(() => {
		const p = document.querySelector('#app-sidebar');
		return !!(p && !p.classList.contains('disappear') && p.querySelector('.tabHeaders .tabHeader'));
	}, null, { timeout: 30000 });
	// Auf den Endzustand warten statt auf eine Frist: zweimal derselbe
	// Aufbau der Leiste, dann steht sie.
	await beruhigt(seite, () => {
		const p = document.querySelector('#app-sidebar');
		const k = p.querySelector('.tabHeaders');
		return [k.querySelectorAll('.tabHeader').length,
			!!p.querySelector('.detailFileInfoContainer > .close'),
			p.querySelector('.tabHeader.selected') ? 1 : 0].join('/');
	});
}

/** Wartet, bis derselbe gemessene Wert zweimal hintereinander herauskommt. */
async function beruhigt(seite, fn, schluessel) {
	const s = schluessel || 'std';
	await seite.waitForFunction(([quelle, k]) => {
		let wert;
		try { wert = String((0, eval)('(' + quelle + ')')()); } catch (e) { return false; }
		window.__ocoRuhe = window.__ocoRuhe || {};
		const alt = window.__ocoRuhe[k];
		window.__ocoRuhe[k] = wert;
		return alt === wert;
	}, [fn.toString(), s], { timeout: 20000, polling: 120 });
}

/** Waehlt einen Reiter mit einem echten Mausklick auf seine Mitte. */
async function reiterKlicken(seite, tabId) {
	const kasten = await seite.evaluate((id) => {
		const li = document.querySelector('#app-sidebar .tabHeader[data-tabid="' + id + '"]');
		if (!li) { return null; }
		// Steckt der Reiter im Überlauf, muss der erst auf.
		if (li.closest('.oco-segment-more-list') && li.closest('.oco-segment-more-list').hidden) {
			document.querySelector('#app-sidebar .oco-segment-more-button').click();
		}
		const a = li.querySelector('a');
		const r = a.getBoundingClientRect();
		return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
	}, tabId);
	if (!kasten) { return false; }
	// Liegt an der gemessenen Stelle wirklich der Reiter?
	const trifft = await seite.evaluate(([k, id]) => {
		const e = document.elementFromPoint(k.x, k.y);
		return !!(e && e.closest('.tabHeader[data-tabid="' + id + '"]'));
	}, [kasten, tabId]);
	if (!trifft) { return false; }
	await seite.mouse.click(kasten.x, kasten.y);
	await seite.waitForFunction((id) => {
		const t = document.querySelector('#app-sidebar .tabsContainer #' + id);
		return !!(t && getComputedStyle(t).display !== 'none');
	}, tabId, { timeout: 20000 });
	return true;
}

(async () => {
	const testdaten = await testdatenAnlegen();
	console.log('Testdaten: ' + testdaten.ids.length + ' angelegt'
		+ (testdaten.empfaenger ? ', Freigabe an ' + testdaten.empfaenger : '')
		+ (testdaten.grund ? '  -- ' + testdaten.grund : ''));

	const browser = await chromium.launch();
	let jsFehler = [];
	try {
	const angemeldet = await anmelden(browser);
	const seite = angemeldet.seite;
	jsFehler = angemeldet.jsFehler;

	/* ===================================================================
	 * Datei mit Freigabe und oeffentlichem Link
	 * =================================================================== */
	await detailsOeffnen(seite, DATEI);

	/* --- A: Kasten und Schließkreuz ---------------------------------- */
	const a = await seite.evaluate(() => {
		const panel = document.querySelector('#app-sidebar');
		const cs = getComputedStyle(panel);
		const pr = panel.getBoundingClientRect();
		const x = panel.querySelector('.close');
		const o = {
			radius: parseFloat(cs.borderTopLeftRadius),
			rahmen: [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth]
				.map(parseFloat),
			doppelKnopf: !!document.querySelector('.oco-panel-close'),
			hatX: !!x
		};
		if (x) {
			const xr = x.getBoundingClientRect();
			const xs = getComputedStyle(x);
			o.pos = xs.position;
			o.elternteil = !!x.closest('#app-sidebar .detailFileInfoContainer');
			o.groesse = [Math.round(xr.width), Math.round(xr.height)];
			o.imPanel = xr.top >= pr.top - 1 && xr.bottom <= pr.bottom + 1
				&& xr.left >= pr.left - 1 && xr.right <= pr.right + 1;
			o.dTop = Math.round(xr.top - pr.top);
			o.dRight = Math.round(pr.right - xr.right);
			o.name = x.getAttribute('aria-label') || '';
			o.altAttribut = x.hasAttribute('alt');
			const oben = document.elementFromPoint(xr.left + xr.width / 2, xr.top + xr.height / 2);
			o.frei = !!(oben && oben.closest('.close'));
		}
		return o;
	});
	pruefe('A', 'Panel hat runde Ecken', a.radius >= 8, a.radius + 'px');
	pruefe('A', 'Panel hat einen Rahmen ringsum', a.rahmen.every((w) => w >= 1), a.rahmen.join('/'));
	pruefe('A', 'Schliesskreuz liegt im Panel', a.imPanel === true, 'dTop=' + a.dTop);
	pruefe('A', 'Schliesskreuz haengt in der Kopfzeile des Panels', a.elternteil === true, String(a.elternteil));
	pruefe('A', 'Schliesskreuz ist frei anklickbar', a.frei === true, String(a.frei));
	pruefe('A', 'Trefferflaeche mindestens 24x24', a.groesse[0] >= 24 && a.groesse[1] >= 24, a.groesse.join('x'));
	pruefe('A', 'Schliesskreuz hat einen Vorlesenamen', a.name.length > 0, a.name);
	pruefe('A', 'kein ungueltiges alt am Anker', a.altAttribut === false, String(a.altAttribut));
	pruefe('A', 'kein zweiter, toter Schliessknopf', a.doppelKnopf === false, String(a.doppelKnopf));

	// Das Kreuz darf beim Rollen nicht davonwandern.
	//
	// Zweierlei ist zu trennen:
	//  - Die DATEILISTE rollt. Dabei darf sich am Kreuz gar nichts aendern.
	//  - Die DETAILLEISTE selbst rollt (sie ist ihr eigener Rollbehaelter,
	//    gemessen 598 sichtbar zu 762 Inhalt). Dabei klebt das Kreuz an der
	//    Oberkante, solange die Kopfzeile im Bild ist - es liegt als
	//    'sticky' in ihr. Rollt man ueber die Kopfzeile hinaus, geht es mit
	//    ihr; das ist die Grenze dieser Loesung und steht so im Blatt.
	//
	// Damit hier wirklich gerollt WIRD, wird das Fenster vorher flacher
	// gemacht: passt der Panelinhalt hinein, laeuft ein scrollTop ins Leere
	// und die Pruefung waere gruen, ohne etwas gemessen zu haben.
	await seite.setViewportSize({ width: BREITE, height: 560 });
	await beruhigt(seite, () => {
		const p = document.querySelector('#app-sidebar');
		return p.scrollHeight + '/' + p.clientHeight;
	}, 'flach');
	const rollWeg = await seite.evaluate(() => {
		const p = document.querySelector('#app-sidebar');
		const kopf = p.querySelector('.detailFileInfoContainer');
		const x = p.querySelector('.close');
		// So weit, dass es weh tut, aber innerhalb der Kopfzeile.
		const grenze = Math.round(kopf.getBoundingClientRect().height
			- x.getBoundingClientRect().height - 16);
		const moeglich = p.scrollHeight - p.clientHeight;
		const soll = Math.max(0, Math.min(grenze, moeglich));
		['#app-content', '#app-content-view'].forEach((s) => {
			const e = document.querySelector(s);
			if (e) { e.scrollTop = 300; }
		});
		p.scrollTop = soll;
		return { soll, moeglich };
	});
	await beruhigt(seite, () => {
		const p = document.querySelector('#app-sidebar');
		const x = p.querySelector('.close');
		return Math.round(x.getBoundingClientRect().top - p.getBoundingClientRect().top);
	}, 'rollen');
	const aRoll = await seite.evaluate(() => {
		const p = document.querySelector('#app-sidebar');
		const x = p.querySelector('.close');
		const pr = p.getBoundingClientRect(), xr = x.getBoundingClientRect();
		return {
			dTop: Math.round(xr.top - pr.top),
			dRight: Math.round(pr.right - xr.right),
			gerollt: Math.round(p.scrollTop),
			sichtbar: xr.bottom > pr.top && xr.top < pr.bottom
				&& xr.left >= pr.left - 1 && xr.right <= pr.right + 1
		};
	});
	if (aRoll.gerollt < 20) {
		ungeprueft('A', 'Schliesskreuz beim Rollen', 'die Leiste liess sich nicht rollen ('
			+ aRoll.gerollt + ' von ' + rollWeg.moeglich + 'px)');
	} else {
		pruefe('A', 'Schliesskreuz bleibt beim Rollen an der Oberkante',
			aRoll.dTop === a.dTop, aRoll.dTop + ' statt ' + a.dTop + ' bei ' + aRoll.gerollt + 'px Rollweg');
		pruefe('A', 'Schliesskreuz bleibt beim Rollen sichtbar',
			aRoll.sichtbar === true, String(aRoll.sichtbar));
		pruefe('A', 'Schliesskreuz wandert beim Rollen nicht seitlich',
			aRoll.dRight === a.dRight, aRoll.dRight + ' statt ' + a.dRight);
	}
	await seite.setViewportSize({ width: BREITE, height: 900 });
	await seite.evaluate(() => {
		['#app-content', '#app-content-view', '#app-sidebar'].forEach((s) => {
			const e = document.querySelector(s);
			if (e) { e.scrollTop = 0; }
		});
	});

	/* --- H: Reiterleiste ---------------------------------------------- */
	const h = await seite.evaluate(() => {
		const kopf = document.querySelector('#app-sidebar .tabHeaders');
		const sel = kopf.querySelector('.tabHeader.selected');
		const ruh = kopf.querySelector('.tabHeader:not(.selected):not(.hidden)');
		const g = (e) => getComputedStyle(e);
		const behaelter = document.querySelector('#app-sidebar .tabsContainer');
		const reiter = Array.from(kopf.querySelectorAll('.tabHeader')).map((li) => {
			const a2 = li.querySelector('a');
			const steuert = a2 ? a2.getAttribute('aria-controls') : null;
			const ziel = steuert ? behaelter.querySelector('#' + steuert) : null;
			// Ist der Inhalt zu diesem Reiter ueberhaupt schon gebaut? Die App
			// baut ihn erst beim ersten Waehlen - und "Sperren" bei einer
			// Datei ohne Sperre nie.
			const kennung = li.getAttribute('data-tabid');
			const gebaut = kennung ? !!behaelter.querySelector('#' + kennung) : false;
			return {
				gebaut,
				id: li.getAttribute('data-tabid'),
				rolle: a2 ? a2.getAttribute('role') : null,
				gewaehlt: a2 ? a2.getAttribute('aria-selected') : null,
				steuert: a2 ? a2.getAttribute('aria-controls') : null,
				ankerId: a2 ? a2.id : null,
				klasseGewaehlt: li.classList.contains('selected'),
				inhaltRolle: ziel ? ziel.getAttribute('role') : null,
				inhaltZurueck: ziel ? ziel.getAttribute('aria-labelledby') : null,
				inhaltDa: !!ziel,
				versteckt: li.classList.contains('hidden'),
				imUeberlauf: !!li.closest('.oco-segment-more-list'),
				tabindex: a2 ? a2.getAttribute('tabindex') : null
			};
		});
		const huelle = kopf.querySelector('.oco-segment-more');
		return {
			// Die Reiter stehen in einer eigenen Reihe; der Ueberlaufknopf daneben
			// gehoert in keine tablist (axe aria-required-children).
			rolle: (kopf.querySelector('.oco-segment-tabs') || kopf).getAttribute('role'),
			fremdInTablist: [...kopf.querySelectorAll('[role="tablist"] :is(a, button, input, select, textarea, [tabindex])')]
				.filter((e) => e.getAttribute('role') !== 'tab').map((e) => e.outerHTML.slice(0, 80)),
			spur: g(kopf).backgroundColor,
			selGrund: sel ? g(sel).backgroundColor : null,
			selKante: sel ? g(sel).borderTopColor : null,
			selKanteBreit: sel ? parseFloat(g(sel).borderTopWidth) : 0,
			selText: sel ? g(sel.querySelector('a')).color : null,
			selStrich: sel ? g(sel.querySelector('a')).textDecorationLine : null,
			selFett: sel ? g(sel.querySelector('a')).fontWeight : null,
			ruhText: ruh ? g(ruh.querySelector('a')).color : null,
			reiter,
			ueberlaufSichtbar: huelle ? !huelle.hidden : false,
			ueberlaufInhalt: huelle ? huelle.querySelectorAll('.tabHeader:not(.hidden)').length : 0,
			ueberlaufName: huelle ? huelle.querySelector('.oco-segment-more-button').getAttribute('aria-label') : null,
			leiste: [kopf.scrollWidth, kopf.clientWidth]
		};
	});
	pruefe('H', 'Leiste ist eine Reiterleiste (role=tablist)', h.rolle === 'tablist', h.rolle);
	pruefe('H', 'tablist enthaelt nur Reiter (Ueberlaufknopf ausserhalb)', h.fremdInTablist.length === 0, h.fremdInTablist.join(' | '));
	pruefe('H', 'Spur traegt die Produktfarbe, nicht das neutrale Grau',
		h.spur === 'rgb(234, 251, 246)', h.spur);
	pruefe('H', 'Kante des gewaehlten Reiters >= 3:1 gegen die Spur',
		h.selKanteBreit >= 1 && kontrast(h.selKante, h.spur) >= 3,
		kontrast(h.selKante, h.spur) + ':1 bei ' + h.selKanteBreit + 'px');
	pruefe('H', 'Text des gewaehlten Reiters >= 4,5:1',
		kontrast(h.selText, h.selGrund) >= 4.5, kontrast(h.selText, h.selGrund) + ':1');
	pruefe('H', 'Text der ruhenden Reiter >= 4,5:1',
		kontrast(h.ruhText, h.spur) >= 4.5, kontrast(h.ruhText, h.spur) + ':1');
	pruefe('H', 'gewaehlt nicht nur ueber Farbe (Unterstrich + Fettung)',
		h.selStrich.indexOf('underline') >= 0 && Number(h.selFett) >= 600,
		h.selStrich + ' / ' + h.selFett);
	pruefe('H', 'jeder Reiter ist ein role=tab mit aria-selected',
		h.reiter.every((r) => r.rolle === 'tab' && (r.gewaehlt === 'true' || r.gewaehlt === 'false')),
		h.reiter.map((r) => r.rolle + ':' + r.gewaehlt).join(' '));
	pruefe('H', 'aria-selected stimmt mit der Auswahl ueberein',
		h.reiter.every((r) => (r.gewaehlt === 'true') === r.klasseGewaehlt),
		h.reiter.filter((r) => (r.gewaehlt === 'true') !== r.klasseGewaehlt).map((r) => r.id).join(',') || 'alle gleich');
	// aria-controls gehoert an einen Reiter, dessen Inhalt es gibt - und NUR
	// an den. Ein Verweis auf eine Kennung, die nicht im Baum steht, ist ein
	// kaputter Bezug (SC 1.3.1/4.1.2): die Sprachausgabe kuendigt einen
	// Bereich an, den sie nicht erreichen kann. Die App baut den Inhalt erst
	// beim ersten Waehlen, und den Reiter "Sperren" baut sie bei einer Datei
	// ohne Sperre nie.
	pruefe('H', 'aria-controls steht genau dort, wo es einen Inhalt gibt',
		h.reiter.every((r) => (!!r.steuert) === r.gebaut && (!r.steuert || r.inhaltDa)),
		h.reiter.map((r) => r.id + ':' + (r.steuert || '-') + (r.gebaut ? '(gebaut)' : '(nicht gebaut)')).join(' '));
	pruefe('H', 'gerenderter Inhalt ist ein tabpanel und verweist zurueck',
		h.reiter.filter((r) => r.inhaltDa).length > 0
		&& h.reiter.filter((r) => r.inhaltDa).every((r) => r.inhaltRolle === 'tabpanel' && r.inhaltZurueck === r.ankerId),
		h.reiter.filter((r) => r.inhaltDa).map((r) => r.id + ':' + r.inhaltRolle).join(' '));
	pruefe('H', 'rollender Tabstopp: genau ein Reiter der Leiste ist im Tabweg',
		h.reiter.filter((r) => !r.imUeberlauf && !r.versteckt && r.tabindex === '0').length === 1,
		h.reiter.filter((r) => !r.imUeberlauf && !r.versteckt).map((r) => r.id + ':' + r.tabindex).join(' '));
	pruefe('H', 'Ueberlaufknopf hat einen Vorlesenamen',
		!h.ueberlaufSichtbar || (h.ueberlaufName || '').length > 0, String(h.ueberlaufName));
	pruefe('H', 'Ueberlauf steht nur, wenn etwas darin ist',
		!h.ueberlaufSichtbar || h.ueberlaufInhalt > 0,
		h.ueberlaufSichtbar + '/' + h.ueberlaufInhalt);
	pruefe('H', 'Leiste laeuft nicht ueber', h.leiste[0] <= h.leiste[1] + 1, h.leiste.join('>'));

	// Fokusring: auf den Endwert warten, sonst misst man outline-width 0.
	await seite.evaluate(() => {
		document.querySelector('#app-sidebar .tabHeader:not(.hidden) > a').focus();
	});
	await seite.keyboard.press('Shift+Tab');
	await seite.keyboard.press('Tab');
	await beruhigt(seite, () => {
		const e = document.activeElement;
		return e ? getComputedStyle(e).outlineWidth + '|' + getComputedStyle(e).outlineColor : 'x';
	}, 'fokus');
	const fokus = await seite.evaluate(() => {
		const e = document.activeElement;
		if (!e || !e.closest('#app-sidebar .tabHeaders')) { return null; }
		const cs = getComputedStyle(e);
		const grund = getComputedStyle(e.closest('.tabHeader')).backgroundColor;
		const spur = getComputedStyle(e.closest('.tabHeaders')).backgroundColor;
		return { breite: parseFloat(cs.outlineWidth), farbe: cs.outlineColor,
			versatz: parseFloat(cs.outlineOffset), grund, spur };
	});
	if (fokus) {
		pruefe('H', 'Fokusring ist sichtbar (>= 2px)', fokus.breite >= 2, fokus.breite + 'px');
		pruefe('H', 'Fokusring >= 3:1 gegen Segment und Spur',
			kontrast(fokus.farbe, fokus.grund) >= 3 && kontrast(fokus.farbe, fokus.spur) >= 3,
			kontrast(fokus.farbe, fokus.grund) + ' / ' + kontrast(fokus.farbe, fokus.spur));
		pruefe('H', 'Fokusring liegt innen (Spur hat nur 4px Polster)',
			fokus.versatz <= 0, fokus.versatz + 'px');
	} else {
		ungeprueft('H', 'Fokusring', 'Fokus landete nicht auf einem Reiter');
	}

	// Leertaste wählt (Anker mit role=tab reagieren sonst nur auf Enter).
	const leertaste = await seite.evaluate(() => {
		const alle = Array.from(document.querySelectorAll('#app-sidebar .tabHeaders > .tabHeader:not(.hidden):not(.selected)'));
		if (!alle.length) { return null; }
		const a2 = alle[0].querySelector('a');
		a2.focus();
		return alle[0].getAttribute('data-tabid');
	});
	if (leertaste) {
		await seite.keyboard.press(' ');
		const gewechselt = await seite.evaluate((id) => {
			const t = document.querySelector('#app-sidebar .tabsContainer #' + id);
			return !!(t && getComputedStyle(t).display !== 'none');
		}, leertaste).catch(() => false);
		let ok = gewechselt;
		if (!ok) {
			ok = await seite.waitForFunction((id) => {
				const t = document.querySelector('#app-sidebar .tabsContainer #' + id);
				return !!(t && getComputedStyle(t).display !== 'none');
			}, leertaste, { timeout: 8000 }).then(() => true, () => false);
		}
		pruefe('H', 'Leertaste waehlt einen Reiter', ok === true, leertaste);
	} else {
		ungeprueft('H', 'Leertaste', 'kein zweiter Reiter vorhanden');
	}

	// Pfeiltaste wandert.
	const pfeil = await seite.evaluate(() => {
		const alle = Array.from(document.querySelectorAll('#app-sidebar .tabHeaders > .tabHeader:not(.hidden) > a'));
		if (alle.length < 2) { return null; }
		alle[0].focus();
		return alle[1].id;
	});
	if (pfeil) {
		await seite.keyboard.press('ArrowRight');
		const jetzt = await seite.evaluate(() => document.activeElement.id);
		pruefe('H', 'Pfeiltaste wandert zwischen den Reitern', jetzt === pfeil, jetzt + ' statt ' + pfeil);
	} else {
		ungeprueft('H', 'Pfeiltasten', 'weniger als zwei Reiter');
	}

	/* --- G: jeder Reiter lässt sich mit der Maus wählen -------------- */
	const reiterListe = await seite.evaluate(() => Array.from(
		document.querySelectorAll('#app-sidebar .tabHeader:not(.hidden)'))
		.map((li) => li.getAttribute('data-tabid')));
	for (const id of reiterListe) {
		const ok = await reiterKlicken(seite, id).catch(() => false);
		const inhalt = ok ? await seite.evaluate((k) => {
			const t = document.querySelector('#app-sidebar .tabsContainer #' + k);
			return !!(t && t.children.length > 0);
		}, id) : false;
		pruefe('G', 'Reiter "' + id + '" oeffnet sich und hat Inhalt', ok && inhalt, String(ok) + '/' + String(inhalt));
		// Und nur DIESER Inhalt: der Freigabereiter bekommt in der
		// Design-Ebene ein eigenes display und schlug damit das '.hidden'
		// des Kerns - er stand unter jedem anderen Reiter weiter im Bild.
		const sichtbare = await seite.evaluate(() => Array.from(
			document.querySelectorAll('#app-sidebar > .tabsContainer > .tab'))
			.filter((t) => getComputedStyle(t).display !== 'none').map((t) => t.id));
		pruefe('G', 'nur der gewaehlte Reiter "' + id + '" ist zu sehen',
			sichtbare.length === 1 && sichtbare[0] === id, sichtbare.join(','));
	}

	/* --- Zurück in den Freigabereiter --------------------------------- */
	await reiterKlicken(seite, 'shareTabView');
	await beruhigt(seite, () => {
		const t = document.querySelector('#app-sidebar #shareTabView');
		return t ? t.querySelectorAll('.shareWithList > li').length + '/' + t.querySelectorAll('.link-entry').length : 'x';
	}, 'freigabe');

	/* --- C: Innenabstand ---------------------------------------------- */
	const c = await seite.evaluate(() => {
		const karte = document.querySelector('#app-sidebar .linkShareView');
		const lokal = document.querySelector('#app-sidebar .localShareView');
		const h4 = document.querySelector('#app-sidebar .oco-share-heading');
		const panel = document.querySelector('#app-sidebar');
		const info = document.querySelector('#app-sidebar .shareWithRemoteInfo');
		const zeile = document.querySelector('#app-sidebar .oneline');
		const o = {
			inlineStil: (karte ? karte.getAttribute('style') || '' : '') + (lokal ? lokal.getAttribute('style') || '' : ''),
			kartePolster: karte ? [parseFloat(getComputedStyle(karte).paddingLeft),
				parseFloat(getComputedStyle(karte).paddingRight)] : null,
			zeileUeberlauf: zeile ? [zeile.scrollWidth, zeile.clientWidth] : null
		};
		if (h4 && karte) {
			o.h4Abstand = Math.round(h4.getBoundingClientRect().left - karte.getBoundingClientRect().left);
		}
		if (info) {
			const pr = panel.getBoundingClientRect();
			const innen = pr.right - parseFloat(getComputedStyle(panel).paddingRight);
			o.infoUeberstand = Math.round(info.getBoundingClientRect().right - innen);
		}

		// Der breite Blick: steht IRGENDETWAS ueber der inneren Kante des
		// Panels? Gemessen war es der Stern - er behielt den negativen Rand
		// des Kerns (margin: -10px) und ragte 10 Pixel hinaus. Eine einzelne
		// Regel pro Element findet so etwas nie, ein Ueberstreichen schon.
		const ps = getComputedStyle(panel);
		const prr = panel.getBoundingClientRect();
		const kanteL = prr.left + parseFloat(ps.borderLeftWidth) + parseFloat(ps.paddingLeft);
		const kanteR = prr.right - parseFloat(ps.borderRightWidth) - parseFloat(ps.paddingRight);
		o.ueberstand = [];
		panel.querySelectorAll('*').forEach((e) => {
			const r = e.getBoundingClientRect();
			if (r.width < 1 || r.height < 1) { return; }
			// Aus dem Fluss Genommenes darf bewusst herausragen: der
			// Datumswaehler (absolut) und das Quellfeld des Kopierknopfes,
			// das mit 'fixed' weit nach links aus dem Bild geschoben ist.
			// Auch was DARIN steckt, wird mitgetragen - deshalb die ganze
			// Kette bis zum Panel absuchen und nicht nur das Element selbst.
			let n = e, raus = false;
			while (n && n !== panel) {
				const ns = getComputedStyle(n);
				if (ns.position === 'absolute' || ns.position === 'fixed'
					|| parseFloat(ns.opacity) < 0.05) { raus = true; break; }
				n = n.parentElement;
			}
			if (raus) { return; }
			const dl = Math.round(r.left - kanteL);
			const dr = Math.round(kanteR - r.right);
			if (dl < -1 || dr < -1) {
				o.ueberstand.push(e.tagName + '.' + String(e.className).slice(0, 24) + ' L' + dl + ' R' + dr);
			}
		});
		return o;
	});
	pruefe('C', 'kein Inline-Polster mehr an den Karten', c.inlineStil.indexOf('padding') === -1, c.inlineStil || '(leer)');
	pruefe('C', 'Linkkarte hat seitliches Polster', c.kartePolster && c.kartePolster[0] >= 12 && c.kartePolster[1] >= 12,
		c.kartePolster ? c.kartePolster.join('/') : 'keine Karte');
	pruefe('C', 'Ueberschrift klebt nicht am Rahmen', c.h4Abstand >= 12, c.h4Abstand + 'px');
	if (typeof c.infoUeberstand === 'number') {
		pruefe('C', 'das Info-"i" steht im Panel', c.infoUeberstand <= 0, c.infoUeberstand + 'px ueber den Rand');
	} else {
		ungeprueft('C', 'Info-"i"', 'Verbundfreigabe ist abgeschaltet');
	}
	pruefe('C', 'Suchzeile laeuft nicht ueber', c.zeileUeberlauf && c.zeileUeberlauf[0] <= c.zeileUeberlauf[1] + 1,
		c.zeileUeberlauf ? c.zeileUeberlauf.join('>') : '-');
	pruefe('C', 'nichts steht ueber der inneren Kante des Panels',
		c.ueberstand.length === 0, c.ueberstand.join(' ; ') || 'nichts');

	/* --- F: die Knöpfe der Linkzeile ---------------------------------- */
	const f = await seite.evaluate(() => {
		const zeilen = Array.from(document.querySelectorAll('#app-sidebar .link-entry'));
		return zeilen.map((z) => {
			const zr = z.getBoundingClientRect();
			const titel = z.querySelector('.link-entry--title');
			return {
				titelBreite: titel ? Math.round(titel.getBoundingClientRect().width) : 0,
				ueberlauf: z.scrollWidth > z.clientWidth + 1,
				knoepfe: Array.from(z.querySelectorAll('.link-entry--icon-button')).map((k) => {
					const r = k.getBoundingClientRect();
					const cs = getComputedStyle(k);
					const bild = k.querySelector('img, span');
					const br = bild ? bild.getBoundingClientRect() : null;
					return {
						b: Math.round(r.width), hh: Math.round(r.height),
						deckkraft: parseFloat(cs.opacity),
						drin: r.right <= zr.right + 1 && r.left >= zr.left - 1,
						versatz: br ? Math.abs((br.top + br.height / 2) - (r.top + r.height / 2)) : 0,
						name: (k.getAttribute('aria-label') || k.textContent || '').trim()
					};
				})
			};
		});
	});
	if (!f.length) {
		ungeprueft('F', 'Linkzeile', 'kein oeffentlicher Link an dieser Datei');
	} else {
		const alle = f.reduce((s, z) => s.concat(z.knoepfe), []);
		pruefe('F', 'vier Symbolknoepfe je Linkzeile', f.every((z) => z.knoepfe.length >= 1),
			f.map((z) => z.knoepfe.length).join(','));
		pruefe('F', 'Knoepfe sind quadratische Symbolknoepfe (24-40)',
			alle.every((k) => k.b >= 24 && k.b <= 40 && k.hh >= 24 && k.hh <= 40),
			alle.map((k) => k.b + 'x' + k.hh).join(' '));
		pruefe('F', 'Symbol sitzt mittig im Knopf', alle.every((k) => k.versatz <= 1),
			alle.map((k) => k.versatz.toFixed(1)).join(' '));
		pruefe('F', 'kein Knopf wird abgeschnitten', alle.every((k) => k.drin), String(alle.every((k) => k.drin)));
		pruefe('F', 'Symbole nicht unter 0,7 Deckkraft (SC 1.4.11)',
			alle.every((k) => k.deckkraft >= 0.7), alle.map((k) => k.deckkraft).join(' '));
		pruefe('F', 'jeder Knopf hat einen Vorlesenamen', alle.every((k) => k.name.length > 0),
			alle.map((k) => k.name || '(leer)').join(' | '));
		pruefe('F', 'der Linkname behaelt Platz', f.every((z) => z.titelBreite >= 40),
			f.map((z) => z.titelBreite).join(','));
		pruefe('F', 'die Linkzeile laeuft nicht ueber', f.every((z) => !z.ueberlauf),
			f.map((z) => z.ueberlauf).join(','));
	}

	/* --- B: Rechte-Kästchen und Ablaufdatum --------------------------- */
	const hatZahnrad = await seite.evaluate(() => {
		const z = document.querySelector('#app-sidebar .shareWithList .toggleShareDetails');
		if (!z) { return false; }
		z.click();
		return true;
	});
	if (!hatZahnrad) {
		ungeprueft('B', 'Rechte-Kaestchen', 'keine Benutzer-/Gruppenfreigabe an dieser Datei');
		ungeprueft('G', 'Rechte je Empfaenger', 'keine Benutzer-/Gruppenfreigabe an dieser Datei');
	} else {
		await seite.waitForFunction(() => {
			const s = document.querySelector('#app-sidebar .shareWithList .coreShareOptions .shareOption');
			return !!(s && getComputedStyle(s).display !== 'none');
		}, null, { timeout: 15000 });
		await beruhigt(seite, () => {
			const li = document.querySelector('#app-sidebar .shareWithList > li');
			return li.scrollWidth + '/' + li.clientWidth + '/' + li.getBoundingClientRect().height;
		}, 'zahnrad');
		const b = await seite.evaluate(() => {
			const li = document.querySelector('#app-sidebar .shareWithList > li');
			const lr = li.getBoundingClientRect();
			const kasten = (e) => {
				const r = e.getBoundingClientRect();
				return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
			};
			const rechte = Array.from(li.querySelectorAll('.coreShareOptions label, .shareAttributes label'));
			const exp = li.querySelector('input.expiration');
			const rm = li.querySelector('.removeExpiration');
			return {
				umbruch: getComputedStyle(li).flexWrap,
				zeileUeberlauf: li.scrollWidth > li.clientWidth + 1,
				labels: rechte.map((l) => ({
					text: (l.textContent || '').trim(),
					abgeschnitten: l.scrollWidth > l.clientWidth + 1,
					drin: l.getBoundingClientRect().right <= lr.right + 1,
					umbruchErlaubt: getComputedStyle(l).whiteSpace !== 'nowrap'
				})),
				expUeberlappt: exp ? rechte.some((l) => {
					const a2 = kasten(exp);
					const b2 = kasten(l);
					return a2.left < b2.right - 1 && b2.left < a2.right - 1
						&& a2.top < b2.bottom - 1 && b2.top < a2.bottom - 1;
				}) : null,
				rmUeberlappt: (exp && rm) ? (() => {
					const a2 = kasten(rm);
					const b2 = kasten(exp);
					return a2.left < b2.right - 1 && b2.left < a2.right - 1
						&& a2.top < b2.bottom - 1 && b2.top < a2.bottom - 1;
				})() : null,
				rm: rm ? {
					b: Math.round(rm.getBoundingClientRect().width),
					hh: Math.round(rm.getBoundingClientRect().height),
					name: (rm.getAttribute('aria-label') || rm.textContent || '').trim()
				} : null,
				symbole: ['.unshare', '.toggleShareDetails'].map((s) => {
					const e = li.querySelector(s);
					if (!e) { return null; }
					const r = e.getBoundingClientRect();
					return { s, breit: Math.round(r.width), hoch: Math.round(r.height),
						rechtsBuendig: r.left - lr.left > lr.width / 2,
						name: (e.textContent || '').trim() };
				}).filter(Boolean),
				kaestchen: li.querySelectorAll('.coreShareOptions input.permissions').length
			};
		});
		pruefe('B', 'die Zeile bricht um', b.umbruch === 'wrap', b.umbruch);
		pruefe('B', 'nichts wird waagerecht abgeschnitten', b.zeileUeberlauf === false, String(b.zeileUeberlauf));
		pruefe('B', 'jede Rechte-Beschriftung ist vollstaendig lesbar',
			b.labels.length > 0 && b.labels.every((l) => !l.abgeschnitten && l.drin),
			b.labels.map((l) => l.text + (l.abgeschnitten ? '(gekappt)' : '') + (l.drin ? '' : '(draussen)')).join(' | '));
		pruefe('B', 'Beschriftungen duerfen umbrechen',
			b.labels.every((l) => l.umbruchErlaubt), b.labels.map((l) => l.umbruchErlaubt).join(' '));
		if (b.expUeberlappt === null) {
			ungeprueft('B', 'Ablaufdatum', 'kein Ablaufdatumsfeld an dieser Freigabeart');
		} else {
			pruefe('B', 'das Ablaufdatum liegt ueber keiner Beschriftung', b.expUeberlappt === false, String(b.expUeberlappt));
			pruefe('B', 'der Entfernen-Knopf liegt nicht auf dem Datumsfeld', b.rmUeberlappt === false, String(b.rmUeberlappt));
			pruefe('B', 'Entfernen-Knopf ist mindestens 24x24 und hat einen Namen',
				b.rm && b.rm.b >= 24 && b.rm.hh >= 24 && b.rm.name.length > 0,
				b.rm ? b.rm.b + 'x' + b.rm.hh + ' "' + b.rm.name + '"' : 'fehlt');
		}
		pruefe('B', 'die Symbolknoepfe stehen rechts und sind >= 24',
			b.symbole.length > 0 && b.symbole.every((s) => s.rechtsBuendig && s.breit >= 24 && s.hoch >= 24),
			b.symbole.map((s) => s.s + ' ' + s.breit + 'x' + s.hoch + (s.rechtsBuendig ? ' rechts' : ' LINKS')).join(' | '));
		pruefe('B', 'die Symbolknoepfe tragen eigene Namen',
			new Set(b.symbole.map((s) => s.name)).size === b.symbole.length,
			b.symbole.map((s) => s.name).join(' | '));
		pruefe('G', 'Rechte je Empfaenger sind erreichbar', b.kaestchen >= 1, b.kaestchen + ' Kaestchen');

		/* --- B: der Datumswaehler muss anklickbar sein ------------------
		   jQuery UI haengt den Kalender an <body> und schreibt seinen
		   z-index als style-Attribut hinein: `dpDiv.zIndex(input.zIndex()+1)`
		   ergibt in der Detailleiste 1. Gemessen lag er damit HINTER der
		   Linkkarte - unsichtbar, und ein Klick auf einen Tag traf die Karte
		   darunter. Ohne Klick kein Ablaufdatum. */
		const waehler = await seite.evaluate(() => {
			const i = document.querySelector('#app-sidebar #shareWithList input.expiration');
			if (!i) { return null; }
			const r = i.getBoundingClientRect();
			return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
		});
		if (waehler) {
			await seite.mouse.click(waehler.x, waehler.y);
			try {
				await seite.waitForSelector('#ui-datepicker-div', { state: 'visible', timeout: 10000 });
			} catch (e) { /* die Messung unten meldet es */ }
			await beruhigt(seite, () => {
				const d = document.querySelector('#ui-datepicker-div');
				return d ? Math.round(d.getBoundingClientRect().top) : -1;
			}, 'waehler');
			const w = await seite.evaluate(() => {
				const d = document.querySelector('#ui-datepicker-div');
				if (!d) { return { da: false }; }
				const dr = d.getBoundingClientRect();
				const mitte = document.elementFromPoint(dr.left + dr.width / 2, dr.top + dr.height / 2);
				const tage = [...d.querySelectorAll('td[data-handler="selectDay"] a')];
				let tagFrei = false;
				if (tage.length) {
					const tr = tage[tage.length - 1].getBoundingClientRect();
					const e = document.elementFromPoint(tr.left + tr.width / 2, tr.top + tr.height / 2);
					tagFrei = !!(e && e.closest('#ui-datepicker-div'));
				}
				return {
					da: true, z: getComputedStyle(d).zIndex, tage: tage.length, tagFrei,
					obenauf: !!(mitte && mitte.closest('#ui-datepicker-div')),
					verdeckt: mitte ? mitte.tagName + '.' + String(mitte.className).slice(0, 30) : 'nichts'
				};
			});
			pruefe('B', 'Datumswaehler oeffnet sich', w.da === true && w.tage > 0,
				w.da ? w.tage + ' waehlbare Tage' : 'kein Kalender');
			pruefe('B', 'Datumswaehler liegt obenauf und ist anklickbar',
				w.da === true && w.obenauf === true && w.tagFrei === true,
				'z-index ' + w.z + ', an der Stelle: ' + w.verdeckt);
			await seite.keyboard.press('Escape');
		} else {
			ungeprueft('B', 'Datumswaehler', 'kein Ablaufdatumsfeld in der Zeile');
		}
	}

	/* --- G: Umfang des Freigabereiters --------------------------------- */
	const g = await seite.evaluate(() => {
		const p = document.querySelector('#app-sidebar');
		const sichtbar = (e) => !!(e && e.getClientRects().length > 0);
		return {
			suchfeld: sichtbar(p.querySelector('.shareWithField')),
			freigaben: p.querySelectorAll('.shareWithList > li').length,
			ablauf: !!p.querySelector('.shareWithList input.expiration'),
			links: p.querySelectorAll('.link-entry').length,
			linkAnlegen: sichtbar(p.querySelector('.addLink, .linkShare .icon-add, [class*="addLink"]')),
			kopieren: !!p.querySelector('.link-entry .clipboardButton'),
			bearbeiten: !!p.querySelector('.link-entry .editLink'),
			entfernen: !!p.querySelector('.link-entry .removeLink')
		};
	});
	pruefe('G', 'Freigabe an Benutzer/Gruppen (Suchfeld)', g.suchfeld === true, String(g.suchfeld));
	pruefe('G', 'Link anlegen erreichbar', g.linkAnlegen === true, String(g.linkAnlegen));
	// Alles Weitere braucht Testdaten. Ohne sie ist die Aussage "gruen"
	// wertlos - dann steht hier UNGEPRUEFT, nicht bestanden.
	if (g.freigaben >= 1) {
		pruefe('G', 'bestehende Freigaben werden aufgelistet', true, g.freigaben + ' Eintraege');
		pruefe('G', 'Ablaufdatum je Empfaenger vorhanden', g.ablauf === true, String(g.ablauf));
	} else {
		ungeprueft('G', 'Freigabeliste', 'keine Benutzer-/Gruppenfreigabe an ' + DATEI);
	}
	if (g.links >= 1) {
		pruefe('G', 'oeffentliche Links werden aufgelistet', true, g.links + ' Links');
		pruefe('G', 'Link kopieren / bearbeiten / entfernen',
			g.kopieren && g.bearbeiten && g.entfernen,
			[g.kopieren, g.bearbeiten, g.entfernen].join('/'));
	} else {
		ungeprueft('G', 'Linkliste', 'kein oeffentlicher Link an ' + DATEI);
	}

	// Die Linkeinstellungen: Name, Passwort, Ablaufdatum, Rechte. Sie stehen
	// nicht im Panel, sondern in einem eigenen Dialog (oc-dialog) - deshalb
	// wird hier außerhalb des Panels gesucht und der Dialog danach wieder
	// geschlossen, sonst sperrt seine Abdeckung alle weiteren Klicks.
	const linkAuf = await seite.evaluate(() => {
		const k = document.querySelector('#app-sidebar .link-entry .editLink');
		if (!k) { return false; }
		k.click();
		return true;
	});
	if (!linkAuf) {
		ungeprueft('G', 'Linkeinstellungen', 'kein oeffentlicher Link vorhanden');
	} else {
		const da = await seite.waitForFunction(
			() => !!document.querySelector('.oc-dialog input[name="linkName"], .oc-dialog .linkPassText'),
			null, { timeout: 15000 }).then(() => true, () => false);
		const felder = await seite.evaluate(() => {
			const d = document.querySelector('.oc-dialog');
			if (!d) { return null; }
			const sichtbar = (sel) => {
				const e = d.querySelector(sel);
				return !!(e && e.getClientRects().length > 0);
			};
			const dr = d.getBoundingClientRect();
			const drin = Array.from(d.querySelectorAll('input, label, button')).every((e) => {
				if (e.getClientRects().length === 0) { return true; }
				const r = e.getBoundingClientRect();
				return r.right <= dr.right + 1 && r.left >= dr.left - 1;
			});
			return {
				name: sichtbar('input[name="linkName"]'),
				passwort: sichtbar('.linkPassText'),
				ablauf: sichtbar('.expirationDateContainer input, input.expirationDate'),
				rechte: d.querySelectorAll('input[name="publicPermissions"]').length,
				drin
			};
		});
		pruefe('G', 'Linkeinstellungen oeffnen sich', da === true && !!felder, String(da));
		if (felder) {
			pruefe('G', 'Linkname, Passwort und Ablaufdatum am Link',
				felder.name && felder.passwort && felder.ablauf,
				[felder.name, felder.passwort, felder.ablauf].join('/'));
			pruefe('G', 'Rechte am Link waehlbar', felder.rechte >= 1, felder.rechte + ' Wahlmoeglichkeiten');
			pruefe('G', 'im Linkdialog wird nichts abgeschnitten', felder.drin === true, String(felder.drin));
		}
		// Dialog wieder zu - sonst liegt seine Abdeckung über allem Weiteren.
		await seite.keyboard.press('Escape');
		await seite.evaluate(() => {
			const d = document.querySelector('.oc-dialog');
			if (d) {
				const zu = d.querySelector('.oc-dialog-close');
				if (zu) { zu.click(); }
			}
		});
		await seite.waitForFunction(() => !document.querySelector('.oc-dialog'),
			null, { timeout: 10000 }).catch(() => null);
	}

	/* --- D: Knöpfe im Kommentar-/Aktivitaetsstrom --------------------- */
	const dOffen = await reiterKlicken(seite, 'commentsTabView').catch(() => false);
	if (!dOffen) {
		ungeprueft('D', 'Kommentarknopf', 'kein Kommentarreiter vorhanden');
	} else {
		await beruhigt(seite, () => {
			const t = document.querySelector('#app-sidebar #commentsTabView');
			return t ? String(!!t.querySelector('.newCommentRow .submit')) : 'x';
		}, 'kommentar');
		const d = await seite.evaluate(() => {
			const t = document.querySelector('#app-sidebar #commentsTabView');
			const s = t.querySelector('.submit');
			const alteInputs = Array.from(t.querySelectorAll('input[type="submit"], input[type="button"]'))
				.filter((e) => e.getClientRects().length > 0);
			if (!s) { return { fehlt: true }; }
			const cs = getComputedStyle(s);
			const r = s.getBoundingClientRect();
			return {
				tag: s.tagName,
				hoehe: Math.round(r.height),
				grund: cs.backgroundColor,
				farbe: cs.color,
				rahmen: cs.borderTopColor,
				alteInputs: alteInputs.length,
				text: (s.textContent || s.value || '').trim()
			};
		});
		if (d.fehlt) {
			ungeprueft('D', 'Kommentarknopf', 'kein Absende-/Speichern-Knopf im Strom');
		} else {
			pruefe('D', 'der Knopf ist ein echtes <button>', d.tag === 'BUTTON', d.tag);
			pruefe('D', 'er traegt die Hoehe des Entwurfs (>= 40)', d.hoehe >= 40, d.hoehe + 'px');
			pruefe('D', 'er traegt die Produktfarbe', d.grund === 'rgb(0, 228, 189)', d.grund);
			pruefe('D', 'seine Beschriftung >= 4,5:1', kontrast(d.farbe, d.grund) >= 4.5,
				kontrast(d.farbe, d.grund) + ':1');
			pruefe('D', 'keine alten <input>-Knoepfe mehr im Strom', d.alteInputs === 0, d.alteInputs + ' Stueck');
			pruefe('D', 'der Knopf traegt seine Beschriftung', d.text.length > 0, d.text);
		}
	}

	/* --- E: Vorschau an Datei und Ordner ------------------------------- */
	const eDatei = await seite.evaluate(() => {
		const b2 = document.querySelector('#app-sidebar .thumbnailContainer');
		const t = b2 ? b2.querySelector('.thumbnail') : null;
		if (!t) { return null; }
		const cs = getComputedStyle(t);
		const r = t.getBoundingClientRect();
		return { symbol: b2.classList.contains('oco-ohne-vorschau'),
			echt: t.classList.contains('oco-has-preview'),
			groesse: cs.backgroundSize, b: Math.round(r.width), hh: Math.round(r.height),
			alteKlassen: /oco-typed|oco-t-/.test(t.className), text: (t.textContent || '').trim(),
			// Nichts darf auf der Vorschau liegen. Das Schliesskreuz tat es:
			// absolut auf top/right 0 sass es in der oberen rechten Ecke der
			// Kachel - bei einem Foto ein dunkles Symbol auf unbekanntem
			// Grund (SC 1.4.11), und "cleaner" sieht anders aus.
			kreuzDrauf: (() => {
				const x = document.querySelector('#app-sidebar .close');
				if (!x) { return null; }
				const a2 = x.getBoundingClientRect(), b3 = t.getBoundingClientRect();
				return a2.left < b3.right - 1 && b3.left < a2.right - 1
					&& a2.top < b3.bottom - 1 && b3.top < a2.bottom - 1;
			})() };
	});
	function pruefeVorschau(punkt, e2, was) {
		if (!e2) { ungeprueft(punkt, 'Vorschau ' + was, 'keine Kachel'); return; }
		pruefe(punkt, 'Vorschau ' + was + ': keine Reste der alten Typkachel',
			e2.alteKlassen === false && e2.text === '', e2.alteKlassen + '/' + JSON.stringify(e2.text));
		pruefe(punkt, 'Vorschau ' + was + ': nichts liegt auf der Kachel',
			e2.kreuzDrauf === false, 'Kreuz drauf: ' + e2.kreuzDrauf);
		if (e2.symbol) {
			pruefe(punkt, 'Vorschau ' + was + ': Symbol bleibt klein (48)',
				e2.groesse === '48px 48px' && e2.b <= 64 && e2.hh <= 64,
				e2.groesse + ' bei ' + e2.b + 'x' + e2.hh);
			pruefe(punkt, 'Vorschau ' + was + ': Symbol gilt nicht als Vorschau',
				e2.echt === false, String(e2.echt));
		} else {
			pruefe(punkt, 'Vorschau ' + was + ': echte Vorschau fuellt die Flaeche',
				e2.echt === true && e2.groesse === 'cover', e2.echt + '/' + e2.groesse);
		}
	}
	pruefeVorschau('E', eDatei, 'Datei');

	/* --- WCAG: Vorlesenamen und Trefferflaechen im Kopf ----------------
	   Gemessen waren drei namenlose Bedienelemente: der Vorschau-Anker
	   (loest die Standardaktion aus, kein Text, kein alt), der Stern (title
	   am span darin - das benennt den Anker nicht, und das Tooltip-Plugin
	   raeumt title ausserdem nach data-original-title weg) und das
	   Verbund-"i" (derselbe title-Fall). Dazu drei Trefferflaechen unter
	   24x24: Stern, privater Link und das "i".

	   Das "i" steht IM Freigabereiter - der muss dafuer offen sein, sonst
	   misst man 0x0 an einem Element in einem versteckten Reiter. */
	await reiterKlicken(seite, 'shareTabView');
	await beruhigt(seite, () => {
		const e = document.querySelector('#app-sidebar .shareWithRemoteInfo');
		return e ? Math.round(e.getBoundingClientRect().width) : -1;
	}, 'infoI');
	const wKopf = await seite.evaluate(() => {
		const p = document.querySelector('#app-sidebar');
		const mess = (s) => {
			const e = p.querySelector(s);
			if (!e) { return null; }
			const r = e.getBoundingClientRect();
			const lb = e.getAttribute('aria-labelledby');
			let name = e.getAttribute('aria-label') || '';
			if (!name && lb) { const t = document.getElementById(lb); name = t ? t.textContent.trim() : ''; }
			if (!name) { name = e.textContent.trim(); }
			if (!name) { name = e.getAttribute('title') || ''; }
			return { name, b: Math.round(r.width), hh: Math.round(r.height) };
		};
		return {
			vorschau: mess('.thumbnail.action-default'),
			stern: mess('.action-favorite'),
			permalink: mess('.permalink'),
			info: mess('.shareWithRemoteInfo')
		};
	});
	for (const [was, e2] of Object.entries(wKopf)) {
		if (!e2) { ungeprueft('WCAG', was + ': vorhanden', 'nicht im Panel'); continue; }
		pruefe('WCAG', was + ': hat einen Vorlesenamen', e2.name.length > 0, e2.name || '(LEER)');
		pruefe('WCAG', was + ': Trefferflaeche >= 24x24', e2.b >= 24 && e2.hh >= 24, e2.b + 'x' + e2.hh);
	}

	/* SC 1.4.11 an der WIRKLICH GEZEICHNETEN Farbe.

	   Die Deckkraft eines Symbols multipliziert sich ueber die Ebenen, und
	   die Grafik bringt oft noch eine eigene mit: star.svg zeichnet den Stern
	   schwarz und legt opacity=".5" darueber. Zusammen mit .8 am Anker und
	   ".7 !important" am span (detailsView.css) ergab das rgb(183,183,183)
	   auf Weiss - 2,01:1 statt 3:1. Im Blatt ist das nicht zu sehen; ein
	   Bild der Leiste schon.

	   Darum: ein Foto der Leiste, daraus je Symbolknopf der Ausschnitt, und
	   darin der staerkste Punkt gegen den haeufigsten (die Flaeche). Bilder
	   EINZELNER Elemente kamen leer zurueck - deshalb der Umweg ueber das
	   Gesamtbild. */
	const symbolLagen = await seite.evaluate((zz) => {
		const p = document.querySelector('#app-sidebar');
		const pr = p.getBoundingClientRect();
		return zz.map((s) => {
			const e = p.querySelector(s);
			if (!e) { return null; }
			const r = e.getBoundingClientRect();
			if (r.width < 2 || r.height < 2) { return null; }
			return { s, x: Math.round(r.left - pr.left), y: Math.round(r.top - pr.top),
				b: Math.round(r.width), h: Math.round(r.height) };
		});
	}, ['.close', '.action-favorite', '.permalink', '.oco-segment-more-button',
		'.shareWithRemoteInfo', '.link-entry .clipboardButton', '.link-entry .removeLink']);
	// Kommt kein Bild zustande (die Leiste gilt Playwright dann als
	// unsichtbar), ist das eine Aussage fuer sich - aber keine Messung.
	let panelBild = null;
	try {
		panelBild = await seite.locator('#app-sidebar').screenshot({ timeout: 15000 });
	} catch (e) {
		ungeprueft('WCAG', 'Symbolkontrast', 'kein Bild der Leiste: ' + String(e).split('\n')[0].slice(0, 80));
	}
	const symbolWerte = !panelBild ? [] : await seite.evaluate(async ([b64, lg]) => {
		const i = new Image();
		await new Promise((r) => { i.onload = r; i.src = 'data:image/png;base64,' + b64; });
		const c = document.createElement('canvas');
		c.width = i.width; c.height = i.height;
		const g = c.getContext('2d');
		g.drawImage(i, 0, 0);
		const leucht = (r, gg, b) => {
			const k = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
			return 0.2126 * k(r) + 0.7152 * k(gg) + 0.0722 * k(b);
		};
		return lg.map((l) => {
			if (!l) { return null; }
			if (l.x < 0 || l.y < 0 || l.x + l.b > c.width || l.y + l.h > c.height) {
				return { s: l.s, fehler: 'ausserhalb des Bildes' };
			}
			const d = g.getImageData(l.x, l.y, l.b, l.h).data;
			let dl = 2, hl = -1, dunkel = null, hell = null;
			const z = {};
			for (let k = 0; k < d.length; k += 4) {
				const lum = leucht(d[k], d[k + 1], d[k + 2]);
				if (lum < dl) { dl = lum; dunkel = [d[k], d[k + 1], d[k + 2]]; }
				if (lum > hl) { hl = lum; hell = [d[k], d[k + 1], d[k + 2]]; }
				const s2 = d[k] + ',' + d[k + 1] + ',' + d[k + 2];
				z[s2] = (z[s2] || 0) + 1;
			}
			const haeufig = Object.entries(z).sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number);
			const fl = leucht(haeufig[0], haeufig[1], haeufig[2]);
			const v = (a, b) => Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100;
			// Ein Symbol kann dunkler ODER heller als seine Flaeche sein.
			return { s: l.s, k: Math.max(v(dl, fl), v(hl, fl)),
				dunkel, hell, flaeche: haeufig };
		});
	}, [panelBild.toString('base64'), symbolLagen]);
	for (const w of symbolWerte) {
		if (!w) { continue; }
		if (w.fehler) { ungeprueft('WCAG', 'Symbolkontrast ' + w.s, w.fehler); continue; }
		pruefe('WCAG', 'Symbolkontrast ' + w.s + ' >= 3:1', w.k >= 3,
			w.k + ':1 auf rgb(' + w.flaeche.join(',') + ')');
	}

	/* ===================================================================
	 * Ordner: eigene Runde
	 * =================================================================== */
	await detailsOeffnen(seite, ORDNER);
	await beruhigt(seite, () => {
		const b2 = document.querySelector('#app-sidebar .thumbnailContainer');
		const t = b2 ? b2.querySelector('.thumbnail') : null;
		return t ? t.className + '|' + getComputedStyle(t).backgroundSize : 'x';
	}, 'ordner');
	const eOrdner = await seite.evaluate(() => {
		const b2 = document.querySelector('#app-sidebar .thumbnailContainer');
		const t = b2 ? b2.querySelector('.thumbnail') : null;
		if (!t) { return null; }
		const cs = getComputedStyle(t);
		const r = t.getBoundingClientRect();
		return { symbol: b2.classList.contains('oco-ohne-vorschau'),
			echt: t.classList.contains('oco-has-preview'),
			groesse: cs.backgroundSize, b: Math.round(r.width), hh: Math.round(r.height),
			alteKlassen: /oco-typed|oco-t-/.test(t.className), text: (t.textContent || '').trim(),
			kreuzDrauf: (() => {
				const x = document.querySelector('#app-sidebar .close');
				if (!x) { return null; }
				const a2 = x.getBoundingClientRect(), b3 = t.getBoundingClientRect();
				return a2.left < b3.right - 1 && b3.left < a2.right - 1
					&& a2.top < b3.bottom - 1 && b3.top < a2.bottom - 1;
			})() };
	});
	pruefe('E', 'Vorschau Ordner: ein Ordner gilt nie als Vorschau',
		eOrdner ? eOrdner.symbol === true : false,
		eOrdner ? String(eOrdner.symbol) : 'keine Kachel');
	pruefeVorschau('E', eOrdner, 'Ordner');

	const gOrdner = await seite.evaluate(() => {
		const p = document.querySelector('#app-sidebar');
		const huelle = p.querySelector('.oco-segment-more');
		return {
			versionen: (() => {
				const li = p.querySelector('.tabHeader[data-tabid="versionsTabView"]');
				return li ? li.classList.contains('hidden') : null;
			})(),
			ueberlaufSichtbar: huelle ? !huelle.hidden : false,
			ueberlaufInhalt: huelle ? huelle.querySelectorAll('.tabHeader:not(.hidden)').length : 0
		};
	});
	pruefe('G', 'am Ordner ist "Versionen" ausgeblendet (die App kennt keine)',
		gOrdner.versionen !== false, String(gOrdner.versionen));
	pruefe('G', 'der Ueberlauf am Ordner oeffnet keine leere Liste',
		!gOrdner.ueberlaufSichtbar || gOrdner.ueberlaufInhalt > 0,
		gOrdner.ueberlaufSichtbar + '/' + gOrdner.ueberlaufInhalt);

	/* ===================================================================
	 * Schmales Fenster: das Panel liegt über der Liste
	 * =================================================================== */
	await seite.setViewportSize({ width: 1100, height: 900 });
	await beruhigt(seite, () => {
		const p = document.querySelector('#app-sidebar');
		return getComputedStyle(p).position + '|' + Math.round(p.getBoundingClientRect().width);
	}, 'schmal');
	const schmal = await seite.evaluate(() => {
		const p = document.querySelector('#app-sidebar');
		const x = p.querySelector('.close');
		const cs = getComputedStyle(p);
		const pr = p.getBoundingClientRect();
		const xr = x ? x.getBoundingClientRect() : null;
		return {
			pos: cs.position,
			radiusLinks: parseFloat(cs.borderTopLeftRadius),
			imPanel: xr ? (xr.top >= pr.top - 1 && xr.right <= pr.right + 1) : null,
			panelUeberlauf: p.scrollWidth > p.clientWidth + 1
		};
	});
	pruefe('A', '1100px: Panel liegt ueber der Liste', schmal.pos === 'fixed', schmal.pos);
	pruefe('A', '1100px: linke Ecken sind rund', schmal.radiusLinks >= 8, schmal.radiusLinks + 'px');
	pruefe('A', '1100px: Schliesskreuz sitzt im Panel', schmal.imPanel === true, String(schmal.imPanel));
	pruefe('C', '1100px: nichts laeuft waagerecht ueber', schmal.panelUeberlauf === false, String(schmal.panelUeberlauf));

	await seite.setViewportSize({ width: 700, height: 900 });
	await beruhigt(seite, () => {
		const p = document.querySelector('#app-sidebar');
		return getComputedStyle(p).position + '|' + Math.round(p.getBoundingClientRect().width);
	}, 'mobil');
	const mobil = await seite.evaluate(() => {
		const p = document.querySelector('#app-sidebar');
		const behaelter = p.querySelector('.tabsContainer');
		// Der SICHTBARE Reiterinhalt: die versteckten haben ein Rechteck von
		// 0x0 an Position 0/0 - daran laesst sich kein Rand messen.
		const tab = Array.from(p.querySelectorAll('.tabsContainer > .tab'))
			.find((e) => getComputedStyle(e).display !== 'none') || null;
		const pr = p.getBoundingClientRect();
		const cs = (e) => getComputedStyle(e);
		return {
			panelUeberlauf: p.scrollWidth > p.clientWidth + 1,
			// 16 links vom Behälter plus 16 vom Reiterinhalt waren 32 doppelt.
			randDoppelt: tab ? parseFloat(cs(tab).marginLeft) > 0 && parseFloat(cs(behaelter).marginLeft) > 0 : false,
			inhaltDrin: tab ? tab.getBoundingClientRect().right <= pr.right + 1 : null,
			// Im Vollbild hat das Panel kein eigenes Polster mehr - den Rand
			// tragen Reiterleiste und Reiterbehaelter. Die Regel dafuer stand
			// eine Weile in einer Medienabfrage WEIT OBEN in der Datei und
			// verlor gegen ein spaeteres "margin: 0": gemessen L0/R0, die
			// Leiste klebte am Fensterrand.
			kopfRand: (() => {
				const k = p.querySelector('.tabHeaders');
				if (!k) { return null; }
				const r = k.getBoundingClientRect();
				return [Math.round(r.left - pr.left), Math.round(pr.right - r.right)];
			})(),
			inhaltRand: tab ? [Math.round(tab.getBoundingClientRect().left - pr.left),
				Math.round(pr.right - tab.getBoundingClientRect().right)] : null,
			// Und das Kreuz braucht dieselbe Luft wie der Kopftext.
			kreuzRand: (() => {
				const x = p.querySelector('.close');
				if (!x) { return null; }
				const r = x.getBoundingClientRect();
				return [Math.round(r.top - pr.top), Math.round(pr.right - r.right)];
			})()
		};
	});
	pruefe('C', '700px: kein doppelter Rand am Reiterinhalt', mobil.randDoppelt === false, String(mobil.randDoppelt));
	pruefe('C', '700px: nichts laeuft waagerecht ueber', mobil.panelUeberlauf === false, String(mobil.panelUeberlauf));
	pruefe('C', '700px: die Reiterleiste hat Platz zum Rand',
		!!mobil.kopfRand && mobil.kopfRand[0] >= 8 && mobil.kopfRand[1] >= 8,
		mobil.kopfRand ? mobil.kopfRand.join('/') : 'keine Leiste');
	pruefe('C', '700px: der Reiterinhalt hat Platz zum Rand',
		!!mobil.inhaltRand && mobil.inhaltRand[0] >= 8 && mobil.inhaltRand[1] >= 8,
		mobil.inhaltRand ? mobil.inhaltRand.join('/') : 'kein Inhalt');
	pruefe('C', '700px: das Schliesskreuz klebt nicht in der Ecke',
		!!mobil.kreuzRand && mobil.kreuzRand[0] >= 8 && mobil.kreuzRand[1] >= 8,
		mobil.kreuzRand ? mobil.kreuzRand.join('/') : 'kein Kreuz');

	/* --- Punkt I: der Kopf steht in Leserichtung ----------------------- */

	// Sicht und Dokumentordnung sind dasselbe geworden: das Blatt klappt den
	// Kopf nicht mehr um (kein column-reverse, kein order:-1), die Vorlagen
	// liefern Kreuz, Name/Stern, Vorschau in dieser Reihenfolge.
	await seite.setViewportSize({ width: BREITE, height: 900 });
	await detailsOeffnen(seite, DATEI);
	const kopfFolge = await seite.evaluate(() => {
		const p = document.querySelector('#app-sidebar');
		const y = (sel) => {
			const e = p.querySelector(sel);
			return e ? Math.round(e.getBoundingClientRect().top) : null;
		};
		const zeile = p.querySelector('.detailFileInfoContainer');
		return {
			kinder: [...zeile.children].map((e) => String(e.className).split(' ')[0]),
			nachbar: document.querySelector('#app-content-view')
				&& document.querySelector('#app-content-view').nextElementSibling
				? document.querySelector('#app-content-view').nextElementSibling.id : null,
			mainKinder: [...p.querySelector('.mainFileInfoView').children]
				.map((e) => String(e.className).split(' ')[0]),
			yKreuz: y('.close'), yName: y('.fileName'), yStern: y('.action-favorite'),
			yVorschau: y('.thumbnailContainer'), yReiter: y('.tabHeaders'),
			stern: (() => {
				const st = p.querySelector('.action-favorite');
				return st ? { rolle: st.getAttribute('role'), zustand: st.getAttribute('aria-pressed') } : null;
			})(),
			permalinkName: (() => {
				const i = p.querySelector('.permalink-field input');
				return i ? i.getAttribute('aria-label') : null;
			})()
		};
	});
	pruefe('I', 'das Kreuz ist das erste Bedienelement der Kopfzeile',
		kopfFolge.kinder.indexOf('close') <= 1, kopfFolge.kinder.join(' > '));
	pruefe('I', 'die Vorschau steht hinter der Angabenzeile',
		kopfFolge.mainKinder.indexOf('thumbnailContainer') > kopfFolge.mainKinder.indexOf('file-details-container'),
		kopfFolge.mainKinder.join(' > '));
	pruefe('I', 'die Leiste steht im Baum hinter der Liste',
		kopfFolge.nachbar === 'app-sidebar', String(kopfFolge.nachbar));
	pruefe('I', 'Kreuz, Name, Stern, Vorschau, Reiter stehen von oben nach unten',
		kopfFolge.yKreuz !== null && kopfFolge.yVorschau !== null
		&& kopfFolge.yKreuz <= kopfFolge.yName + 4
		&& kopfFolge.yName <= kopfFolge.yVorschau + 4
		&& kopfFolge.yVorschau <= kopfFolge.yReiter + 4,
		[kopfFolge.yKreuz, kopfFolge.yName, kopfFolge.yStern, kopfFolge.yVorschau, kopfFolge.yReiter].join(' / '));
	pruefe('I', 'der Stern ist ein Umschalter mit Zustand',
		!!kopfFolge.stern && kopfFolge.stern.rolle === 'button'
		&& ['true', 'false'].indexOf(kopfFolge.stern.zustand) >= 0,
		JSON.stringify(kopfFolge.stern));
	pruefe('I', 'das Permalink-Feld traegt einen Namen',
		!!kopfFolge.permalinkName, kopfFolge.permalinkName || '(keiner)');

	/* --- Punkt J: der Fokus geht beim Schliessen nicht verloren -------- */

	const zurueck = await seite.evaluate(async () => {
		const zu = document.querySelector('#app-sidebar .close');
		zu.focus();
		zu.click();
		await new Promise((r) => setTimeout(r, 700));
		const el = document.activeElement;
		return {
			koerper: el === document.body,
			inLeiste: !!(el.closest && el.closest('#app-sidebar')),
			sichtbar: el.offsetParent !== null || el.id === 'app-content-view',
			kennung: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '')
				+ (el.className ? '.' + String(el.className).trim().split(/\s+/)[0] : '')
		};
	});
	pruefe('J', 'nach dem Schliessen steht der Fokus nicht auf dem Koerper',
		!zurueck.koerper && !zurueck.inLeiste && zurueck.sichtbar, zurueck.kennung);

	pruefe('G', 'keine JavaScript-Fehler waehrend der Pruefung', jsFehler.length === 0, jsFehler.join(' | ') || 'keine');

	} finally {
		await browser.close();
		const uebrig = await testdatenWegraeumen(testdaten.ids);
		console.log('Testdaten weggeraeumt: ' + (testdaten.ids.length - uebrig.length) + '/' + testdaten.ids.length
			+ (uebrig.length ? '  UEBRIG: ' + uebrig.join(', ') : ''));
	}

	/* --- Ausgabe ------------------------------------------------------- */
	const rot = ergebnisse.filter((e) => e.ok === false);
	const offen = ergebnisse.filter((e) => e.ok === null);
	const gruen = ergebnisse.filter((e) => e.ok === true);
	let punkt = '';
	for (const e of ergebnisse) {
		if (e.punkt !== punkt) {
			punkt = e.punkt;
			console.log('\n--- Punkt ' + punkt + ' ---');
		}
		const zeichen = e.ok === true ? 'OK  ' : (e.ok === false ? 'ROT ' : '??  ');
		console.log(zeichen + e.name + '  [' + e.wert + ']');
	}
	console.log('\n' + gruen.length + ' gruen, ' + rot.length + ' rot, ' + offen.length + ' ungeprueft');
	if (offen.length) {
		console.log('\nUngeprueftes heisst: die Testdaten kamen nicht zustande.');
		console.log('Grund dieses Laufes: ' + (testdaten.grund || 'keiner gemeldet'));
		console.log('Meist fehlt ein zweiter Empfaenger. Einen anlegen und den Lauf');
		console.log('wiederholen (oder OC_EMPFAENGER=<Suchwort> setzen):');
		console.log('  occ user:add --password-from-env <name>');
	}
	process.exit(rot.length ? 1 : 0);
})();
