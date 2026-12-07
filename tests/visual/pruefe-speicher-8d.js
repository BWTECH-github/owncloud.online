'use strict';
const { chromium } = require('playwright');
const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
	const fehler = [];
	seite.on('pageerror', (e) => fehler.push('JS: ' + e.message));
	await seite.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', 'admin');
	await seite.fill('#password', process.env.OC_PASSWORD);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');
	const antwort = await seite.goto(BASIS + '/index.php/settings/personal?sectionid=storage', { waitUntil: 'networkidle' });
	console.log('HTTP ' + antwort.status());
	const daten = await seite.evaluate(() => {
		const t = (s) => [...document.querySelectorAll(s)].map((e) => e.textContent.replace(/\s+/g, ' ').trim());
		const balken = document.querySelector('.oco-segmentbalken');
		return {
			karten: [...document.querySelectorAll('#app-content .section')].map((e) => (e.querySelector('h2') || {}).textContent || '(ohne Titel)'),
			kopf: (document.querySelector('.oco-speicher-kopf') || {}).textContent?.replace(/\s+/g, ' ').trim() || 'FEHLT',
			segmente: balken ? [...balken.children].map((e) => e.className.replace(/.*--/, '') + ' ' + e.style.width) : 'FEHLT',
			legende: t('.oco-legende li'),
			extra: t('.oco-speicher-extra li'),
			ordner: t('.oco-ordnerliste li'),
			tipps: t('.oco-tipp-liste li').length,
			quotatextSichtbar: (() => { const q = document.querySelector('#quotatext'); if (!q) return 'FEHLT'; const r = q.getBoundingClientRect(); return r.left > -100 && r.width > 1; })(),
			ueberlauf: document.documentElement.scrollWidth > document.documentElement.clientWidth,
		};
	});
	console.log(JSON.stringify(daten, null, 1));
	await seite.screenshot({ path: 'tests/visual/bilder/screen8d-speicher.png', fullPage: true });
	if (fehler.length) { console.log('FEHLER: ' + fehler.join(' | ')); }
	// Beobachten allein ist kein Test (C17): ohne ok-Bedingung und Exit-Code
	// bestand dieser Lauf auch auf einer leeren Seite. Pflicht ist, was
	// unabhaengig vom Datenbestand gelten muss: die Seite antwortet, der
	// Speicher-Kopf und die sichtbare Kontingent-Anzeige stehen da, nichts
	// laeuft ueber, kein Skriptfehler. Segmente/Legende/Ordner haengen an den
	// Daten des Kontos und bleiben Messwerte.
	const ok = antwort.status() === 200 && daten.kopf !== 'FEHLT'
		&& daten.quotatextSichtbar === true && !daten.ueberlauf && !fehler.length;
	console.log(ok ? 'BESTANDEN' : 'DURCHGEFALLEN');
	await browser.close();
	process.exit(ok ? 0 : 1);
})();
