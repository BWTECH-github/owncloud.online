/**
 * Gegenprüfung Runde 2: Diagnose der Ansichts-Struktur (Wegwerf-Skript).
 * Aufruf: OC_PASSWORD=… node tests/visual/_gp2diag.js
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const PASSWORT = process.env.OC_PASSWORD;
if (!PASSWORT) { console.error('OC_PASSWORD fehlt.'); process.exit(2); }

(async () => {
	const browser = await chromium.launch();
	const seite = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
	seite.setDefaultTimeout(30000);
	seite.on('pageerror', (e) => console.log('  !!   pageerror: ' + String(e).slice(0, 150)));

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', 'admin');
	await seite.fill('#password', PASSWORT);
	await Promise.all([seite.waitForNavigation({ waitUntil: 'domcontentloaded' }), seite.click('#submit')]);

	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#app-navigation li[data-id="files"]');

	for (const id of ['files', 'favorites', 'sharingin', 'sharingout', 'sharinglinks', 'trashbin']) {
		const a = await seite.waitForSelector('#app-navigation li[data-id="' + id + '"] > a', { state: 'visible' });
		const box = await a.boundingBox();
		await seite.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
		// Ansicht aktiv
		await seite.waitForFunction((w) => {
			const li = document.querySelector('#app-navigation li[data-id="' + w + '"]');
			return li && li.classList.contains('active');
		}, id, { timeout: 15000 }).catch(() => null);
		// Liste fertig: Zeilen sichtbar ODER Leerzustand sichtbar
		await seite.waitForFunction(() => {
			const sicht = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
			if (!sicht) { return false; }
			if (sicht.querySelector('.icon-loading, .loading')) { return false; }
			const zeile = sicht.querySelector('tbody tr[data-file]');
			const leer = sicht.querySelector('#emptycontent, .emptycontent, .emptyfilelist');
			const zeileSichtbar = zeile && zeile.offsetParent !== null;
			const leerSichtbar = leer && leer.offsetParent !== null;
			return zeileSichtbar || leerSichtbar;
		}, undefined, { timeout: 10000 }).catch(() => null);

		const m = await seite.evaluate(() => {
			const sicht = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
			const koepfe = [...document.querySelectorAll('.oco-list-head')].map((k) => ({
				eltern: k.parentElement ? k.parentElement.id || k.parentElement.className : '?',
				sichtbar: k.offsetParent !== null,
				titel: (k.querySelector('.oco-card-title') || {}).textContent,
				zahl: ((k.querySelector('.oco-card-count') || {}).textContent || '').trim(),
			}));
			const tabellen = [...document.querySelectorAll('#app-content table#filestable')].map((t) => ({
				behaelter: t.closest("div[id^='app-content-']") ? t.closest("div[id^='app-content-']").id : '?',
				zeilen: t.querySelectorAll('tbody tr[data-file]').length,
			}));
			const zeilenSichtbar = sicht ? [...sicht.querySelectorAll('tbody tr[data-file]')]
				.filter((r) => r.offsetParent !== null).length : -1;
			const leer = sicht ? sicht.querySelector('#emptycontent, .emptycontent') : null;
			return {
				behaelter: sicht ? sicht.id : '?',
				h1: (document.querySelector('#header .oco-title') || {}).textContent,
				zeilenSichtbar,
				leerSichtbar: !!(leer && leer.offsetParent !== null),
				koepfe,
				tabellen,
			};
		});
		console.log('== ' + id + ' == ' + JSON.stringify(m, null, 1).replace(/\n\s*/g, ' '));
	}

	await browser.close();
})().catch((e) => { console.error('abgebrochen: ' + e); process.exit(2); });
