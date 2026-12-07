'use strict';
const { chromium } = require('playwright');
const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 900 } });
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', process.env.OC_PASSWORD); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');
	const url = BASIS + '/index.php/settings/personal?sectionid=locale';
	await s.goto(url, { waitUntil: 'networkidle' });
	const vorher = await s.$eval('#oco-timezone', (e) => e.value);
	const zeitVorher = await s.$eval('.oco-formatvorschau .oco-legende li:nth-child(3) .oco-legende-wert', (e) => e.textContent.trim());
	// Auf eine Zone mit deutlich anderem Versatz umstellen.
	// Das Skript laedt nach dem Speichern neu - auf genau diese Navigation
	// warten, nicht auf eine Frist. Sonst misst der Test die alte Seite.
	await Promise.all([
		s.waitForNavigation({ waitUntil: 'networkidle' }),
		s.selectOption('#oco-timezone', 'Pacific/Auckland'),
	]);
	const nachher = await s.$eval('#oco-timezone', (e) => e.value);
	const zeitNachher = await s.$eval('.oco-formatvorschau .oco-legende li:nth-child(3) .oco-legende-wert', (e) => e.textContent.trim());
	console.log('vorher:  ' + vorher + '  Uhrzeit ' + zeitVorher);
	console.log('nachher: ' + nachher + '  Uhrzeit ' + zeitNachher);
	// Zurückstellen, damit die Instanz bleibt wie sie war.
	await Promise.all([
		s.waitForNavigation({ waitUntil: 'networkidle' }),
		s.selectOption('#oco-timezone', vorher),
	]);
	const zurueck = await s.$eval('#oco-timezone', (e) => e.value);
	const ok = nachher === 'Pacific/Auckland' && zeitNachher !== zeitVorher && zurueck === vorher;
	console.log(ok ? 'BESTANDEN: Zeitzone wird gespeichert und wirkt auf die Vorschau'
		: 'DURCHGEFALLEN: nachher=' + nachher + ' zurueck=' + zurueck);
	await b.close();
	process.exit(ok ? 0 : 1);
})();
