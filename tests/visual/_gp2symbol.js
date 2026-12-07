/**
 * Gegenprüfung Runde 2: Setzt sich S.teilenSymbol() durch, oder bleiben
 * icon-public-Symbole in "Von Dir geteilt" stehen? (Wegwerf-Skript.)
 * Aufruf: OC_PASSWORD=… node tests/visual/_gp2symbol.js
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

	for (let runde = 1; runde <= 5; runde++) {
		await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
		await seite.waitForFunction(() => {
			const sicht = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
			return !!(window.OC && sicht && sicht.querySelector('tbody tr[data-file]'));
		}, undefined, { timeout: 20000 });
		const a = await seite.waitForSelector('#app-navigation li[data-id="sharingout"] > a', { state: 'visible' });
		const box = await a.boundingBox();
		await seite.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
		await seite.waitForFunction(() => {
			const sicht = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
			if (!sicht || sicht.getAttribute('data-view') !== 'sharingout') { return false; }
			const z = sicht.querySelector('tbody tr[data-file]');
			return z && z.offsetParent !== null;
		}, undefined, { timeout: 12000 });

		// Alle 200 ms den Symbolstand festhalten, 6 s lang
		const verlauf = [];
		const start = Date.now();
		while (Date.now() - start < 6000) {
			const stand = await seite.evaluate(() => {
				const sicht = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
				const zeilen = sicht ? [...sicht.querySelectorAll('tbody tr[data-file]')] : [];
				let shared = 0, publik = 0, ohne = 0;
				zeilen.forEach((tr) => {
					const i = tr.querySelector('td.filename .fileactions .action-share .icon');
					if (!i) { ohne++; }
					else if (i.className.indexOf('icon-shared') !== -1) { shared++; }
					else if (i.className.indexOf('icon-public') !== -1) { publik++; }
					else { ohne++; }
				});
				return { t: 0, zeilen: zeilen.length, shared, publik, ohne };
			});
			stand.t = Date.now() - start;
			const letzter = verlauf[verlauf.length - 1];
			if (!letzter || letzter.shared !== stand.shared || letzter.publik !== stand.publik) {
				verlauf.push(stand);
			}
			if (stand.publik === 0 && stand.zeilen > 0 && stand.shared === stand.zeilen
				&& Date.now() - start > 2500) { break; }
			await seite.waitForTimeout(200);
		}
		console.log('== Runde ' + runde + ' == '
			+ verlauf.map((v) => 't+' + v.t + 'ms: shared=' + v.shared + ' public=' + v.publik
				+ '/' + v.zeilen).join('  ->  '));
	}

	await browser.close();
})().catch((e) => { console.error('abgebrochen: ' + e); process.exit(2); });
