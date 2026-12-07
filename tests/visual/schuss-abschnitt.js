'use strict';
const { chromium } = require('playwright');
const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const ZIEL = process.argv[2] || '';
const NAME = process.argv[3] || 'abschnitt';
(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 1440, height: 900 } });
	// Der eingebaute PHP-Server ist unter Last langsam; 30 Sekunden reichen
	// für Seiten mit vielen Panels nicht.
	seite.setDefaultTimeout(120000);
	seite.setDefaultNavigationTimeout(120000);
	await seite.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', 'admin');
	await seite.fill('#password', process.env.OC_PASSWORD);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');
	// networkidle ist hier untauglich: einzelne Panels halten eine Verbindung
	// offen (Freigabe, Gäste), der Lauf liefe in den Zeitablauf.
	await seite.goto(BASIS + ZIEL, { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(2500);
	await seite.screenshot({ path: `tests/visual/bilder/${NAME}.png`, fullPage: true });
	const bau = await seite.evaluate(() => [...document.querySelectorAll('#app-content .section')].map((s) => ({
		titel: ((s.querySelector('h2') || {}).textContent || '').trim().slice(0, 40),
		klasse: s.className.slice(0, 60),
		tabelle: !!s.querySelector('table'),
		schalter: s.querySelectorAll('input[type=checkbox]').length,
		felder: s.querySelectorAll('input:not([type=checkbox]), select').length,
	})));
	console.log(JSON.stringify(bau, null, 1));
	await browser.close();
})();
