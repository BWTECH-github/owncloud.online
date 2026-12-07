'use strict';
const { chromium } = require('playwright');
const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 900 } });
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', process.env.OC_PASSWORD); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');
	await s.goto(BASIS + '/index.php/settings/admin?sectionid=general', { waitUntil: 'networkidle' });
	await s.waitForTimeout(1200);
	const lesen = () => s.evaluate(() => {
		const sichtbar = [...document.querySelectorAll('.oco-wahl-hinweis')]
			.filter((p) => getComputedStyle(p).display !== 'none')
			.map((p) => p.getAttribute('data-fuer'));
		const gewaehlt = (document.querySelector('.oco-segmentwahl input:checked') || {}).value || 'keins';
		const wahl = document.querySelector('.oco-segmentwahl');
		return { gewaehlt, hinweise: sichtbar, breite: wahl ? Math.round(wahl.getBoundingClientRect().width) : 0 };
	});
	const vorher = await lesen();
	console.log('vorher: ' + JSON.stringify(vorher));
	await s.click('label[for="backgroundjobs_webcron"]');
	await s.waitForTimeout(1200);
	const nachher = await lesen();
	console.log('nach Klick auf Webcron: ' + JSON.stringify(nachher));
	// Zurückstellen auf den Ausgangswert.
	await s.click('label[for="backgroundjobs_' + vorher.gewaehlt + '"]');
	await s.waitForTimeout(1200);
	const zurueck = await lesen();
	const ok = nachher.gewaehlt === 'webcron' && nachher.hinweise.length === 1
		&& nachher.hinweise[0] === 'webcron' && zurueck.gewaehlt === vorher.gewaehlt;
	console.log(ok ? 'BESTANDEN: Segmentwahl schaltet und zeigt genau einen Hinweis'
		: 'DURCHGEFALLEN: ' + JSON.stringify(zurueck));
	await b.close();
	process.exit(ok ? 0 : 1);
})();
