/**
 * Gegenprüfung Runde 2: Favoriten-Erstbesuch — bleibt die Liste leer?
 * (Wegwerf-Skript.) Aufruf: OC_PASSWORD=… node tests/visual/_gp2fav.js
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const PASSWORT = process.env.OC_PASSWORD;
if (!PASSWORT) { console.error('OC_PASSWORD fehlt.'); process.exit(2); }

(async () => {
	const browser = await chromium.launch();

	for (let runde = 1; runde <= 3; runde++) {
		const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
		const seite = await kontext.newPage();
		seite.setDefaultTimeout(30000);
		seite.on('pageerror', (e) => console.log('  !!   pageerror: ' + String(e).slice(0, 150)));
		const reports = [];
		seite.on('response', (r) => {
			if (r.request().method() === 'REPORT') {
				reports.push({ url: r.url().replace(BASIS, ''), status: r.status() });
			}
		});

		await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
		await seite.fill('#user', 'admin');
		await seite.fill('#password', PASSWORT);
		await Promise.all([seite.waitForNavigation({ waitUntil: 'domcontentloaded' }), seite.click('#submit')]);
		await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
		await seite.waitForFunction(() => {
			const sicht = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
			return !!(window.OC && window.jQuery && sicht && sicht.querySelector('tbody tr[data-file]'));
		}, undefined, { timeout: 20000 });

		const a = await seite.waitForSelector('#app-navigation li[data-id="favorites"] > a', { state: 'visible' });
		const box = await a.boundingBox();
		await seite.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
		// Erst den Ansichtswechsel abwarten, dann den Aufbau beobachten
		const gewechselt = await seite.waitForFunction(() => {
			const sicht = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
			return sicht && sicht.getAttribute('data-view') === 'favorites';
		}, undefined, { timeout: 8000 }).then(() => true).catch(() => false);
		console.log('  Ansichtswechsel angekommen: ' + gewechselt);

		// 12 Sekunden lang jede Sekunde den Zustand festhalten
		const bilder = [];
		for (let i = 0; i < 12; i++) {
			const z = await seite.evaluate(() => {
				const sicht = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
				if (!sicht) { return { sicht: '?' }; }
				const tabelle = sicht.querySelector('table#filestable');
				const tbody = tabelle ? tabelle.querySelector('tbody') : null;
				const leer = sicht.querySelector('#emptycontent, .emptycontent');
				const laden = sicht.querySelector('.icon-loading:not(.hidden)');
				return {
					ansicht: sicht.getAttribute('data-view') || sicht.id,
					roh: tbody ? tbody.querySelectorAll('tr[data-file]').length : -1,
					sichtbar: tbody ? [...tbody.querySelectorAll('tr[data-file]')]
						.filter((r) => r.offsetParent !== null).length : -1,
					tabelleZu: tabelle ? getComputedStyle(tabelle).display : '?',
					tabelleKlasse: tabelle ? tabelle.className : '?',
					leerSichtbar: !!(leer && leer.offsetParent !== null),
					laedt: !!laden,
				};
			});
			bilder.push(z);
			if (z.ansicht === 'favorites' && (z.sichtbar > 0 || z.leerSichtbar)) { break; }
			await seite.waitForTimeout(1000);
		}
		console.log('== Runde ' + runde + ' ==');
		bilder.forEach((b, i) => console.log('  t+' + i + 's ' + JSON.stringify(b)));
		console.log('  REPORTs: ' + JSON.stringify(reports));
		await kontext.close();
	}

	await browser.close();
})().catch((e) => { console.error('abgebrochen: ' + e); process.exit(2); });
