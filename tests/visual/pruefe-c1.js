/**
 * C1 - Select2 3.5.4 und CVE-2016-10744 in unserem Einsatz.
 *
 * Die Bibliothek fuegt formatResult/formatSelection als HTML ein. Drei
 * Stellen im Produkt schalten das Escaping der Bibliothek ab
 * (escapeMarkup: m => m) und escapen selbst. Dieser Test prueft, ob das
 * traegt: ein Systemschlagwort mit Markup im Namen darf nirgends als
 * Element im Dokument landen.
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-c1.js');
	process.exit(2);
}

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 1440, height: 900 } });
	const meldungen = [];
	seite.on('pageerror', (e) => meldungen.push(String(e).slice(0, 120)));

	await seite.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');

	// Die Schlagwortansicht traegt das Filterfeld mit abgeschaltetem Escaping.
	await seite.goto(`${BASIS}/index.php/apps/files/?view=systemtagsfilter`,
		{ waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(3500);

	const feld = seite.locator('.systemtags-select2-container, #app-content-view[data-view="systemtagsfilter"] input.select2-input').first();
	if (await feld.count()) {
		await feld.click().catch(() => {});
		// Die Liste holt die Schlagworte per DAV nach; "Searching..." ist nur
		// der Zwischenstand und beweist nichts.
		await seite.waitForFunction(() => {
			const eintraege = Array.from(document.querySelectorAll('.select2-results li'));
			return eintraege.length > 0
				&& !eintraege.some((e) => /Searching|Suche/i.test(e.textContent));
		}, { timeout: 20000 }).catch(() => {});
		await seite.waitForTimeout(500);
	}

	const befund = await seite.evaluate(() => ({
		// Beweiskraft nur, wenn das Schlagwort wirklich gerendert wurde.
		ergebnisse: Array.from(document.querySelectorAll('.select2-results li'))
			.map((e) => e.textContent.trim().slice(0, 40)),
		xss: !!window.__xss,
		fremdeBilder: document.querySelectorAll('img[src="x"]').length,
		// So wuerde der Name aussehen, wenn er als Text ankommt.
		alsTextGefunden: document.body.textContent.indexOf('<img src=x') >= 0,
		select2Offen: !!document.querySelector('.select2-drop-active, .select2-results')
	}));

	console.log('\n--- C1: Schlagwort mit Markup im Namen ---');
	console.log(`Auswahlliste geoeffnet:      ${befund.select2Offen ? 'ja' : 'nein'}`);
	console.log(`Eintraege in der Liste:      ${befund.ergebnisse.length} -> ${befund.ergebnisse.join(' | ')}`);
	console.log(`Skript ausgefuehrt:          ${befund.xss ? 'JA' : 'nein'}`);
	console.log(`Fremde Bilder im Dokument:   ${befund.fremdeBilder}`);
	console.log(`Name erscheint als Text:     ${befund.alsTextGefunden ? 'ja (richtig)' : 'nein'}`);
	if (meldungen.length) {
		console.log(`Seitenfehler: ${meldungen.slice(0, 2).join(' | ')}`);
	}

	await browser.close();
	// Ohne gerendertes Schlagwort ist der Test kein Nachweis, sondern nur ein
	// leerer Durchlauf - dann gilt er als fehlgeschlagen.
	const gerendert = befund.ergebnisse.some((e) => e.indexOf('<img') >= 0 || e.indexOf('img src') >= 0);
	const ok = !befund.xss && befund.fremdeBilder === 0 && gerendert;
	console.log(`\n${ok ? 'KEINE AUSNUTZBARE KETTE GEFUNDEN' : (gerendert ? 'ANGRIFF GELUNGEN' : 'KEIN NACHWEIS - Schlagwort wurde nicht angezeigt')}`);
	process.exit(ok ? 0 : 1);
})();
