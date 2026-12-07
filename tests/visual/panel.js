/**
 * Nimmt die Dateiansicht mit geoeffnetem Detailpanel auf.
 *
 * Das Panel oeffnet die App nur auf Klick - deshalb ein eigenes Skript und
 * nicht der allgemeine Schuss.
 *
 * Aufruf: node tests/visual/panel.js [datei] [ziel.png]
 */
'use strict';

const path = require('path');
const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

// Kein Vorgabewert: ein Passwort, das im Repository steht, ist eines, das
// jeder kennt - und die Testinstanzen laufen mit denselben Zugaengen wie
// die Vorfuehrsysteme. Ohne gesetzte Variable bricht das Skript ab.
if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/panel.js');
	process.exit(2);
}

const datei = process.argv[2] || 'Angebot.txt';
const ziel = process.argv[3] || 'bilder/panel.png';

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	await kontext.route('**/*', (route) => {
		route.continue({
			headers: Object.assign({}, route.request().headers(), {
				'cache-control': 'no-cache', pragma: 'no-cache',
			}),
		});
	});
	const seite = await kontext.newPage();
	const fehler = [];
	seite.on('pageerror', (e) => fehler.push(String(e)));

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded', timeout: 90000 });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 90000 }),
		seite.click('#submit'),
	]);

	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded', timeout: 90000 });
	await seite.waitForTimeout(1500);
	try {
		await seite.waitForLoadState('networkidle', { timeout: 30000 });
	} catch (e) { /* weiter */ }

	await seite.evaluate((name) => {
		OCA.Files.App.fileList.showDetailsView(name);
	}, datei);
	await seite.waitForTimeout(2500);

	const dateiname = path.isAbsolute(ziel) ? ziel : path.join(__dirname, ziel);
	await seite.screenshot({ path: dateiname });
	console.log('Bild: ' + dateiname);
	if (fehler.length) {
		fehler.slice(0, 8).forEach((f) => console.log('  ' + f));
	}
	await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
