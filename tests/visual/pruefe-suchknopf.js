/**
 * Der Knopf zum Leeren der Suche (#oco-search-clear) - Lage, Trefferflaeche und
 * Verhalten.
 *
 * Warum ein eigenes Skript: barrierefreiheit.js misst Bedienziele gegen die
 * 24 Pixel aus WCAG 2.5.8 (AA) und meldet diesen Knopf deshalb nicht. Der
 * Entwurf verlangt 44 x 44 (WCAG 2.5.5, AAA). Gemessen waren es 32 x 44 - zu
 * schmal, ohne dass ein Werkzeug es gesagt haette. Diese Luecke schliesst die
 * Datei hier.
 *
 * Gemessen wird die VEREINIGUNG aus Knopf und seinem ::after: Das sichtbare
 * Kreuz bleibt 28 gross, die Flaeche, die den Klick annimmt, ist groesser.
 * document.elementFromPoint an den vier Ecken beweist, dass die Flaeche
 * wirklich trifft und nicht nur im Rechteck steht.
 *
 * Aufruf:
 *   OC_URL=http://127.0.0.1:18130 OC_USER=admin OC_PASSWORD='...' \
 *     node tests/visual/pruefe-suchknopf.js
 */
'use strict';

const { chromium } = require('playwright');

const URL = process.env.OC_URL || 'http://127.0.0.1:18130';
const USER = process.env.OC_USER || 'admin';
const PASS = process.env.OC_PASSWORD || '';
const SOLL = 44;

const ergebnisse = [];
function melde(name, bestanden, detail) {
	ergebnisse.push({ name, bestanden, detail });
	console.log(`  ${bestanden ? 'OK   ' : 'FEHLT'}  ${name}${detail ? '  -> ' + detail : ''}`);
}

async function anmelden(seite) {
	await seite.goto(`${URL}/index.php/login`, { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', USER);
	await seite.fill('#password', PASS);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'domcontentloaded' }),
		seite.click('#submit, input[type=submit]')
	]);
	if (seite.url().includes('/login')) {
		throw new Error('Anmeldung fehlgeschlagen - die Seite steht noch auf /login');
	}
}

/**
 * Vereinigung aus Knopfkasten und ::after, plus die Frage, wer an den vier
 * Ecken dieser Vereinigung tatsaechlich den Zeiger bekommt.
 */
async function messeTrefferflaeche(seite) {
	return seite.evaluate(() => {
		const knopf = document.getElementById('oco-search-clear');
		const feld = document.getElementById('searchbox');
		const k = knopf.getBoundingClientRect();
		const stil = getComputedStyle(knopf, '::after');
		const zahl = (wert) => parseFloat(wert) || 0;
		// left/right/top/bottom des ::after sind Abstaende zum Knopfkasten;
		// negative Werte greifen nach aussen.
		const flaeche = {
			left: k.left + zahl(stil.left),
			right: k.right - zahl(stil.right),
			top: k.top + zahl(stil.top),
			bottom: k.bottom - zahl(stil.bottom)
		};
		flaeche.breite = flaeche.right - flaeche.left;
		flaeche.hoehe = flaeche.bottom - flaeche.top;

		const ecke = (x, y) => {
			const el = document.elementFromPoint(x, y);
			return el === knopf ? 'knopf' : (el ? (el.id || el.tagName.toLowerCase()) : 'nichts');
		};
		const e = 1;
		return {
			knopf: { breite: k.width, hoehe: k.height, mitteY: k.top + k.height / 2, rechts: k.right },
			feld: { rechts: feld.getBoundingClientRect().right, mitteY: feld.getBoundingClientRect().top + feld.getBoundingClientRect().height / 2, polsterRechts: getComputedStyle(feld).paddingRight },
			flaeche,
			ecken: [
				ecke(flaeche.left + e, flaeche.top + e),
				ecke(flaeche.right - e, flaeche.top + e),
				ecke(flaeche.left + e, flaeche.bottom - e),
				ecke(flaeche.right - e, flaeche.bottom - e)
			]
		};
	});
}

async function pruefeBreite(seite, name) {
	await seite.fill('#searchbox', 'messung');
	await seite.waitForSelector('#oco-search-clear:not([hidden])', { timeout: 5000 });
	const m = await messeTrefferflaeche(seite);

	melde(`${name}: Trefferflaeche mindestens ${SOLL} x ${SOLL}`,
		m.flaeche.breite >= SOLL && m.flaeche.hoehe >= SOLL,
		`${m.flaeche.breite.toFixed(1)} x ${m.flaeche.hoehe.toFixed(1)}`);

	melde(`${name}: alle vier Ecken nehmen den Zeiger an`,
		m.ecken.every((e) => e === 'knopf'),
		m.ecken.join(', '));

	melde(`${name}: Flaeche bleibt im Innenabstand des Feldes`,
		m.flaeche.right <= m.feld.rechts + 0.5
			&& m.flaeche.breite <= parseFloat(m.feld.polsterRechts) + 0.5,
		`Flaeche rechts ${m.flaeche.right.toFixed(1)} <= Feld rechts ${m.feld.rechts.toFixed(1)}; `
			+ `Breite ${m.flaeche.breite.toFixed(1)} <= Polster ${m.feld.polsterRechts}`);

	melde(`${name}: sichtbares Kreuz bleibt klein`,
		m.knopf.breite <= 32 && m.knopf.hoehe <= 32,
		`${m.knopf.breite} x ${m.knopf.hoehe}`);

	melde(`${name}: senkrecht mittig im Feld`,
		Math.abs(m.knopf.mitteY - m.feld.mitteY) < 1,
		`Knopf ${m.knopf.mitteY.toFixed(1)} gegen Feld ${m.feld.mitteY.toFixed(1)}`);

	await seite.fill('#searchbox', '');
}

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const seite = await kontext.newPage();
	const jsFehler = [];
	seite.on('pageerror', (e) => jsFehler.push(e.message));

	try {
		await anmelden(seite);

		console.log('\n== Dateien, 1440 Pixel ==');
		await seite.goto(`${URL}/index.php/apps/files`, { waitUntil: 'domcontentloaded' });
		await seite.waitForSelector('#searchbox', { timeout: 10000 });
		await pruefeBreite(seite, '1440');

		console.log('\n== Telefonbreite, 375 Pixel ==');
		// Dort setzt eine Medienabfrage jedem Knopf der Kopfleiste 44 x 44.
		// Der Knopf zum Leeren ist ausgenommen, sonst waeren es 44 sichtbar
		// plus 8 Ueberstand je Seite - breiter als der Innenabstand des Feldes.
		await seite.setViewportSize({ width: 375, height: 780 });
		await seite.waitForTimeout(200);
		await pruefeBreite(seite, '375');

		console.log('\n== Einstellungen, 1440 Pixel ==');
		await seite.setViewportSize({ width: 1440, height: 900 });
		await seite.goto(`${URL}/index.php/settings/users`, { waitUntil: 'domcontentloaded' });
		await seite.waitForSelector('#searchbox', { timeout: 10000 });
		await pruefeBreite(seite, 'Einstellungen');

		melde('keine JS-Fehler', jsFehler.length === 0, jsFehler.join(' | ') || '0');
	} catch (fehler) {
		melde('Durchlauf', false, fehler.message);
	} finally {
		await browser.close();
	}

	const offen = ergebnisse.filter((e) => !e.bestanden);
	console.log(`\n${ergebnisse.length - offen.length}/${ergebnisse.length} bestanden`);
	process.exit(offen.length === 0 ? 0 : 1);
})();
