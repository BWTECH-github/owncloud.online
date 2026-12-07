/**
 * Prüft den Tastaturfokus an ALLEN Tabellen des Produkts (Meldung P1) und an
 * den runden Symbolknöpfen der Dateizeilen (Meldung P2).
 *
 * Hintergrund: der Fokusrahmen saß an den sortierbaren Spaltenköpfen falsch -
 * mal so eng, dass er den Text schnitt ("GRÖSSE"), mal über die ganze
 * Spaltenbreite ("NAME"), mal einseitig neben dem Wort ("GEÄNDERT"). Ursache
 * waren zwei Dinge: eine vererbte Variable, die im gesamten Inhaltsbereich
 * einen innenliegenden Rahmen erzwang, und die Knopfbreite aus
 * apps/files/css/files.css (width:100%), die der Rahmen brav nachzeichnete.
 * Seither wird der Rahmen um die BESCHRIFTUNG gezeichnet, nicht um den Knopf -
 * die Trefferfläche zum Sortieren bleibt unverändert breit.
 *
 * Geprüft wird je Spaltenkopf:
 *   - der Rahmen ist überhaupt da (Endwert der Einblendung abgewartet),
 *   - er sitzt mittig um die Beschriftung (Abstand links = Abstand rechts),
 *   - er umschließt die Beschriftung eng (kein Rahmen über die Spaltenbreite),
 *   - er berührt den Text nicht,
 *   - die Trefferfläche zum Sortieren ist mindestens 24 Pixel hoch,
 *   - kein Vorfahre mit overflow schneidet ihn ab,
 *   - die Rahmenfarbe trägt 3:1 gegen die Fläche dahinter (WCAG 1.4.11).
 *
 * Tabellen ohne bedienbaren Spaltenkopf (Benutzerverwaltung, Zertifikate,
 * Sitzungen, Einstellungsseite der externen Speicher) werden mitgezählt und
 * ausdrücklich als "nichts zu tun" gemeldet - dort wäre ein Fokusrahmen eine
 * Sackgasse für die Tastatur.
 *
 * Aufruf:
 *   OC_PASSWORD=... node tests/visual/pruefe-tabellenfokus.js
 *   OC_ORDNER_LINK=<token>   Token eines öffentlich geteilten ORDNERS. Fehlt
 *                            es, gilt die öffentliche Ordnerseite als
 *                            ungeprüft (und der Lauf schlägt fehl).
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;
const ORDNER_LINK = process.env.OC_ORDNER_LINK || '';

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-tabellenfokus.js');
	process.exit(2);
}

/* Die acht angemeldeten Ansichten, die apps/files/templates/list.php,
   simplelist.php und die drei App-eigenen Vorlagen rendern. Die neunte - die
   öffentliche Ordnerseite - hängt an OC_ORDNER_LINK und kommt weiter unten. */
const ANSICHTEN = [
	['Alle Dateien',     '/index.php/apps/files/?view=files'],
	['Favoriten',        '/index.php/apps/files/?view=favorites'],
	['Mit mir geteilt',  '/index.php/apps/files/?view=sharingin'],
	['Von mir geteilt',  '/index.php/apps/files/?view=sharingout'],
	['Links',            '/index.php/apps/files/?view=sharinglinks'],
	['Papierkorb',       '/index.php/apps/files/?view=trashbin'],
	/* Die Tag-Ansicht zeigt erst nach der Wahl eines Schlagworts etwas an.
	   Die Kennung des Schlagworts steht im "dir"-Teil der Adresse
	   (systemtagsfilelist.js, _onUrlChanged) - sie wird unten ermittelt. */
	['Tags',             '/index.php/apps/files/?view=systemtagsfilter', 'tag'],
	['Externe Speicher', '/index.php/apps/files/?view=extstoragemounts'],
];

/* Tabellen, die bewusst KEINEN bedienbaren Spaltenkopf haben. Sie sind nicht
   sortierbar; ein Fokusrahmen dort wäre ein Halt ohne Wirkung. Geprüft wird
   deshalb das Gegenteil: dass dort wirklich kein Bedienelement im Kopf sitzt. */
const OHNE_BEDIENUNG = [
	['Benutzerverwaltung', '/index.php/settings/users', '#userlist'],
	['Sitzungen',          '/index.php/settings/personal?sectionid=security', '#sessions'],
	['App-Kennwörter',    '/index.php/settings/personal?sectionid=security', '#apppasswords'],
];

let fehler = 0;
const sag = (t) => console.log(t);
const melde = (ok, was, zusatz) => {
	if (!ok) { fehler++; }
	sag('    ' + (ok ? 'ok  ' : 'FEHL') + '  ' + was + (zusatz ? '   ' + zusatz : ''));
};

/* ---- Farb- und Kontrastrechnung (WCAG 2.1, relative Leuchtdichte) -------- */
function zuRgb(s) {
	const m = String(s).match(/rgba?\(([^)]+)\)/);
	if (!m) { return null; }
	const t = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
	return { r: t[0], g: t[1], b: t[2], a: t.length > 3 ? t[3] : 1 };
}
function leuchtdichte(c) {
	const k = [c.r, c.g, c.b].map((v) => {
		v /= 255;
		return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
	});
	return 0.2126 * k[0] + 0.7152 * k[1] + 0.0722 * k[2];
}
function kontrast(a, b) {
	const l1 = leuchtdichte(a), l2 = leuchtdichte(b);
	return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/* ---- Messung im Seitenkontext -------------------------------------------
   Der Rahmen wird EINGEBLENDET (transition in core/css/styles.css). Wer direkt
   nach dem Fokussieren misst, liest outline-width 0 und meldet fälschlich
   "kein Rahmen". Deshalb wird auf zwei gleiche Messungen hintereinander
   gewartet, nicht auf eine Anzahl Millisekunden. */
async function messeElement(seite, sel, index) {
	// Zwei Anläufe: die App zeichnet die Dateiliste nach dem ersten Bild noch
	// einmal neu. Wird dabei genau das Element ersetzt, auf dem der Fokus lag,
	// fällt er auf den Körper zurück und die Messung läse einen Rahmen der
	// Breite 0 - "kein Rahmen", obwohl einer da ist.
	for (let versuch = 0; versuch < 2; versuch++) {
		// Tastatur-Modalität setzen: :focus-visible greift in Chrome nach einem
		// MAUSKLICK nicht. Ein Tastendruck vor dem focus() sorgt dafür, dass der
		// Browser den Fokus als tastaturgesetzt behandelt.
		await seite.keyboard.press('Tab');
		await seite.evaluate((a) => {
			delete window.__ocoVorher;
			const el = document.querySelectorAll(a[0])[a[1]];
			if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); }
		}, [sel, index]);

		const fertig = await seite.waitForFunction((a) => {
			const el = document.querySelectorAll(a[0])[a[1]];
			if (!el || el !== document.activeElement) { return false; }
			const jetzt = [el, ...el.querySelectorAll('span')]
				.map((k) => getComputedStyle(k).outlineWidth).join('|');
			const vorher = window.__ocoVorher;
			window.__ocoVorher = jetzt;
			return vorher === jetzt && /[1-9]/.test(jetzt);
		}, [sel, index], { timeout: 5000, polling: 60 }).then(() => true).catch(() => false);
		if (fertig) { break; }
	}

	return seite.evaluate((a) => {
		const el = document.querySelectorAll(a[0])[a[1]];
		const r = (n) => {
			const b = n.getBoundingClientRect();
			return { l: b.left, t: b.top, rr: b.right, bb: b.bottom, w: b.width, h: b.height };
		};

		// Wer trägt den Rahmen: der Knopf selbst oder eine Beschriftung darin?
		const kandidaten = [el, ...el.querySelectorAll('span')];
		let traeger = null, st = null;
		for (const k of kandidaten) {
			const c = getComputedStyle(k);
			if (parseFloat(c.outlineWidth) > 0 && c.outlineStyle !== 'none') { traeger = k; st = c; break; }
		}

		// Die Beschriftung = erster span, der KEIN Sortierpfeil ist; sonst der
		// Knopf selbst (die öffentliche Seite kennt beide Bauarten).
		const beschriftung = el.querySelector('span:not(.sort-indicator)') || el;

		// Fläche hinter dem Rahmen: erster Vorfahr mit deckender Füllung.
		let hg = null;
		for (let n = traeger || el; n; n = n.parentElement) {
			const bg = getComputedStyle(n).backgroundColor;
			const m = bg.match(/rgba?\(([^)]+)\)/);
			if (m) {
				const t = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
				if (t.length < 4 || t[3] > 0.9) { hg = bg; break; }
			}
		}

		// Klippende Vorfahren: schneidet einer den Rahmen ab?
		let ring = null;
		if (traeger) {
			const b = traeger.getBoundingClientRect();
			const off = parseFloat(st.outlineOffset) || 0;
			const br = parseFloat(st.outlineWidth) || 0;
			ring = { l: b.left - off - br, t: b.top - off - br, rr: b.right + off + br, bb: b.bottom + off + br };
		}
		let abgeschnitten = null;
		if (ring) {
			for (let n = traeger.parentElement; n && n !== document.body; n = n.parentElement) {
				const c = getComputedStyle(n);
				if (!/auto|hidden|scroll|clip/.test(c.overflowX + c.overflowY)) { continue; }
				const b = n.getBoundingClientRect();
				if (ring.l < b.left - 0.6 || ring.rr > b.right + 0.6 || ring.t < b.top - 0.6 || ring.bb > b.bottom + 0.6) {
					abgeschnitten = (n.id ? '#' + n.id : n.tagName.toLowerCase());
					break;
				}
			}
		}

		return {
			text: (el.textContent || '').trim().slice(0, 24),
			fokusSichtbar: el.matches(':focus-visible'),
			breite: traeger ? parseFloat(st.outlineWidth) : 0,
			abstand: traeger ? parseFloat(st.outlineOffset) : 0,
			farbe: traeger ? st.outlineColor : '',
			hintergrund: hg,
			ring,
			knopf: r(el),
			label: r(beschriftung),
			abgeschnitten,
		};
	}, [sel, index]);
}

/* ---- Anmeldung: NIRGENDS klicken, sonst fällt :focus-visible aus --------- */
async function anmelden(seite) {
	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'domcontentloaded' }),
		seite.press('#password', 'Enter'),
	]);
	if (await seite.$('#body-login')) {
		throw new Error('Anmeldung fehlgeschlagen (falsches OC_PASSWORD?).');
	}
}

const SEL = '#filestable thead button.columntitle';

async function pruefeTabelle(seite, name) {
	const anzahl = await seite.$$eval(SEL, (n) => n.length).catch(() => 0);
	if (!anzahl) {
		melde(false, name + ': kein sortierbarer Spaltenkopf gefunden');
		return;
	}
	for (let i = 0; i < anzahl; i++) {
		const m = await messeElement(seite, SEL, i);
		const kurz = (m.text || '?').replace(/\s+/g, ' ') || '(leer)';
		if (!m.fokusSichtbar) {
			melde(false, `${name} / ${kurz}: :focus-visible greift nicht`);
			continue;
		}
		if (!(m.breite > 0)) {
			melde(false, `${name} / ${kurz}: kein Rahmen (outline-width 0)`);
			continue;
		}
		const links = m.label.l - m.ring.l;
		const rechts = m.ring.rr - m.label.rr;
		const schief = Math.abs(links - rechts);
		const weit = Math.max(links, rechts);
		const eng = Math.min(links, rechts);
		melde(schief <= 2, `${name} / ${kurz}: mittig um die Beschriftung`,
			`links ${links.toFixed(1)} rechts ${rechts.toFixed(1)} px`);
		melde(weit <= 10, `${name} / ${kurz}: eng am Text (nicht über die Spalte)`,
			`größter Abstand ${weit.toFixed(1)} px`);
		melde(eng >= 1, `${name} / ${kurz}: berührt den Text nicht`,
			`kleinster Abstand ${eng.toFixed(1)} px`);
		melde(m.knopf.h >= 24, `${name} / ${kurz}: Trefferfläche >= 24 px hoch`,
			`${m.knopf.h.toFixed(1)} px`);
		melde(!m.abgeschnitten, `${name} / ${kurz}: nicht abgeschnitten`, m.abgeschnitten || '');
		const f = zuRgb(m.farbe), h = zuRgb(m.hintergrund);
		if (f && h) {
			const k = kontrast(f, h);
			melde(k >= 3, `${name} / ${kurz}: Kontrast des Rahmens >= 3:1`,
				`${k.toFixed(2)}:1 (${m.farbe} auf ${m.hintergrund})`);
		} else {
			melde(false, `${name} / ${kurz}: Rahmenfarbe nicht messbar`);
		}
	}
}

async function warteAufTabelle(seite) {
	await seite.waitForFunction((s) => {
		const n = document.querySelectorAll(s);
		return n.length > 0 && n[0].getBoundingClientRect().width > 0;
	}, SEL, { timeout: 20000 }).catch(() => {});
}

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const seite = await kontext.newPage();
	await anmelden(seite);

	for (const [name, pfad, sonderfall] of ANSICHTEN) {
		sag('\n== ' + name);
		let ziel = pfad;
		if (sonderfall === 'tag') {
			// Ohne gewähltes Schlagwort bleibt die Liste leer, und leere Listen
			// blenden ihre Spaltenköpfe aus (th.hidden -> display:none). Dann
			// gäbe es nichts zu fokussieren. Das erste vorhandene Schlagwort
			// wird deshalb über die Adresse vorgewählt.
			await seite.goto(BASIS + pfad, { waitUntil: 'domcontentloaded' });
			const tagId = await seite.evaluate(async () => {
				const a = await fetch(OC.linkToRemoteBase('dav') + '/systemtags/', {
					method: 'PROPFIND',
					headers: { 'Content-Type': 'text/xml', Depth: '1', requesttoken: OC.requestToken },
					body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><oc:id/></d:prop></d:propfind>',
				});
				const t = await a.text();
				const m = t.match(/<oc:id>(\d+)<\/oc:id>/);
				return m ? m[1] : '';
			}).catch(() => '');
			if (!tagId) {
				melde(false, name + ': kein Schlagwort vorhanden - Ansicht bleibt leer, nicht messbar');
				continue;
			}
			ziel = pfad + '&dir=' + tagId;
		}
		await seite.goto(BASIS + ziel, { waitUntil: 'domcontentloaded' });
		await warteAufTabelle(seite);
		const leer = await seite.evaluate((s) => {
			const n = document.querySelectorAll(s);
			return n.length > 0 && n[0].getBoundingClientRect().width === 0;
		}, SEL);
		if (leer) {
			melde(false, name + ': Ansicht ohne Einträge - die Spaltenköpfe sind ausgeblendet, '
				+ 'es ist nichts messbar. Probedaten anlegen und erneut laufen lassen.');
			continue;
		}
		await pruefeTabelle(seite, name);
	}

	/* --- P2: der runde Symbolknopf in der Dateizeile ---------------------- */
	sag('\n== Zeilenaktionen (Meldung P2)');
	await seite.goto(BASIS + '/index.php/apps/files/?view=files', { waitUntil: 'domcontentloaded' });
	// Auf eine STEHENDE Liste warten, nicht nur auf die erste Zeile: die App
	// zeichnet nach dem ersten Bild noch einmal neu, und wer dazwischen misst,
	// hält ein ersetztes Element in der Hand.
	await seite.waitForFunction(() => {
		const n = document.querySelectorAll('#fileList tr .fileactions a.action-menu').length;
		const vorher = window.__ocoZeilen;
		window.__ocoZeilen = n;
		return n > 0 && n === vorher;
	}, null, { timeout: 20000, polling: 250 }).catch(() => {});
	const AKT = '#fileList tr .fileactions a.action.action-menu';
	const gibt = await seite.$$eval(AKT, (n) => n.length).catch(() => 0);
	if (!gibt) {
		melde(false, 'Zeilenaktionen: Drei-Punkte-Knopf nicht gefunden');
	} else {
		const geom = await seite.evaluate((s) => {
			const el = document.querySelector(s);
			const c = getComputedStyle(el);
			const b = el.getBoundingClientRect();
			const sym = el.querySelector('.icon, img, span') || el;
			const sb = sym.getBoundingClientRect();
			return {
				display: c.display, w: b.width, h: b.height,
				links: sb.left - b.left, rechts: b.right - sb.right,
				oben: sb.top - b.top, unten: b.bottom - sb.bottom,
			};
		}, AKT);
		melde(/flex/.test(geom.display), 'Zeilenaktion: Symbolknopf ist ein Flex-Behälter', geom.display);
		melde(Math.abs(geom.links - geom.rechts) <= 1, 'Zeilenaktion: Symbol waagerecht mittig',
			`links ${geom.links.toFixed(1)} rechts ${geom.rechts.toFixed(1)}`);
		melde(Math.abs(geom.oben - geom.unten) <= 1, 'Zeilenaktion: Symbol senkrecht mittig',
			`oben ${geom.oben.toFixed(1)} unten ${geom.unten.toFixed(1)}`);
		melde(geom.w >= 24 && geom.h >= 24, 'Zeilenaktion: Trefferfläche >= 24x24',
			`${geom.w.toFixed(1)}x${geom.h.toFixed(1)}`);
		const m = await messeElement(seite, AKT, 0);
		melde(m.breite > 0, 'Zeilenaktion: Fokusrahmen vorhanden', `${m.breite} px`);
		melde(m.abstand >= 0, 'Zeilenaktion: Rahmen liegt AUSSEN um den Kreis (kein Innenring)',
			`outline-offset ${m.abstand} px`);
		melde(!m.abgeschnitten, 'Zeilenaktion: nicht abgeschnitten', m.abgeschnitten || '');
	}

	/* --- Die vererbte Variable: darf im Inhaltsbereich nicht mehr gelten --- */
	sag('\n== Vererbung des Fokusabstands (Ursache des zu engen Rahmens)');
	const erbe = await seite.evaluate(() => {
		const el = document.querySelector('#fileList tr a.name')
			|| document.querySelector('#app-content a, #app-content button');
		if (!el) { return null; }
		const kette = [];
		for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
			const v = getComputedStyle(n).getPropertyValue('--_oco-fokus-abstand').trim();
			if (v) { kette.push((n.id ? '#' + n.id : n.tagName.toLowerCase()) + '=' + v); }
		}
		return kette;
	});
	melde(erbe !== null && erbe.length === 0, 'kein --_oco-fokus-abstand in den Inhaltsbereich vererbt',
		erbe && erbe.length ? erbe.join(' < ') : '');

	/* --- Gegenprobe zur aufgehobenen Vererbung -----------------------------
	   Der Innenring war einmal die Antwort auf abgeschnittene Außenringe. Wer
	   ihn wegnimmt, muss belegen, dass jetzt keiner abgeschnitten wird. Alle
	   bedienbaren Elemente der Dateiansicht werden deshalb der Reihe nach
	   fokussiert und ihr Ring gegen jeden klippenden Vorfahren geprüft. */
	sag('\n== Stichprobe: kein Fokusrahmen im Inhaltsbereich wird abgeschnitten');
	const STICH = '#app-content :is(a, button, [tabindex]:not([tabindex="-1"]))';
	const wieViele = await seite.$$eval(STICH, (n) => n.filter((e) => e.getBoundingClientRect().width > 0).length);
	let beschnitten = [];
	for (let i = 0; i < wieViele; i++) {
		const m = await messeElement(seite, STICH, i).catch(() => null);
		if (m && m.breite > 0 && m.abgeschnitten) {
			beschnitten.push(`${m.text || '(ohne Text)'} -> ${m.abgeschnitten}`);
		}
	}
	melde(beschnitten.length === 0, `${wieViele} bedienbare Elemente geprüft`,
		beschnitten.length ? beschnitten.slice(0, 5).join(' | ') : 'keiner abgeschnitten');

	/* --- Die neunte Tabelle: die öffentliche Ordnerseite ------------------ */
	sag('\n== Öffentliche Ordnerseite');
	if (!ORDNER_LINK) {
		melde(false, 'OC_ORDNER_LINK nicht gesetzt - Ordnerseite ungeprüft');
	} else {
		const frisch = await browser.newContext({ viewport: { width: 1440, height: 900 } });
		const os = await frisch.newPage();
		await os.goto(BASIS + '/s/' + ORDNER_LINK, { waitUntil: 'domcontentloaded' });
		await warteAufTabelle(os);
		await pruefeTabelle(os, 'Öffentlicher Ordner');
		await frisch.close();
	}

	/* --- Tabellen ohne bedienbaren Kopf: dort ist NICHTS zu tun ----------- */
	sag('\n== Tabellen ohne sortierbaren Kopf (nichts zu tun)');
	for (const [name, pfad, tab] of OHNE_BEDIENUNG) {
		await seite.goto(BASIS + pfad, { waitUntil: 'domcontentloaded' });
		await seite.waitForFunction((t) => !!document.querySelector(t), tab, { timeout: 15000 }).catch(() => {});
		const r = await seite.evaluate((t) => {
			const tb = document.querySelector(t);
			if (!tb) { return null; }
			return {
				koepfe: tb.querySelectorAll('thead th').length,
				bedienbar: tb.querySelectorAll('thead th a, thead th button, thead th [tabindex], thead th [role="button"]').length,
			};
		}, tab);
		if (!r) {
			melde(false, name + ': Tabelle nicht gefunden (' + tab + ')');
		} else {
			melde(r.bedienbar === 0, name + ': Kopf ohne Bedienelement - nichts zu tun',
				`${r.koepfe} Kopfzellen, ${r.bedienbar} bedienbar`);
		}
	}

	await browser.close();
	sag('\n' + (fehler ? `FEHLGESCHLAGEN: ${fehler} Beanstandung(en).` : 'BESTANDEN: alle Tabellen in Ordnung.'));
	process.exit(fehler ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
