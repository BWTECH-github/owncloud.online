'use strict';
const { chromium } = require('playwright');
const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 1000 } });
	s.setDefaultTimeout(120000); s.setDefaultNavigationTimeout(120000);
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', process.env.OC_PASSWORD); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');
	let schlecht = 0;
	let kachelnGesamt = 0;
	for (const [art, id] of [['admin', 'general'], ['admin', 'sharing'], ['admin', 'security'],
		['admin', 'apps'], ['personal', 'general'], ['personal', 'locale'], ['personal', 'storage']]) {
		await s.goto(`${BASIS}/index.php/settings/${art}?sectionid=${id}`, { waitUntil: 'domcontentloaded' });
		await s.waitForTimeout(2500);
		const m = await s.evaluate(() => {
			const inhalt = document.getElementById('app-content');
			const breite = inhalt.clientWidth;
			// Karten sind die .section-Elemente: die Panel-Huellen stehen
			// seit dem Raster-Umbau auf display:contents und haben damit
			// weder offsetParent noch eigene Geometrie.
			const kacheln = [...inhalt.querySelectorAll('.section')].filter((e) => e.offsetParent !== null);
			// Nur SICHTBARE Tabellen verlangen die volle Breite: der externe
			// Speicher traegt seine Einhaengetabelle unsichtbar unter .hidden,
			// solange die Verwaltung abgeschaltet ist - die Karte ist dann mit
			// Recht halbbreit.
			const eng = kacheln.filter((e) => {
				const t = e.querySelector('table');
				return ((t && t.offsetParent !== null) || e.querySelector('#apps-list'))
					&& e.getBoundingClientRect().width < breite * 0.9;
			})
				.map((e) => (e.querySelector('h2') || {}).textContent?.trim().slice(0, 24) || e.id.slice(-20));
			const ueber = kacheln.filter((e) => e.scrollWidth > e.clientWidth + 2)
				.map((e) => ((e.querySelector('h2') || {}).textContent?.trim().slice(0, 24) || e.id.slice(-20))
					+ ' (' + e.scrollWidth + '>' + e.clientWidth + ')');
			return { kacheln: kacheln.length, spalten: getComputedStyle(inhalt).gridTemplateColumns,
				engeTabellen: eng, ueberbreit: ueber,
				seiteUeberbreit: document.documentElement.scrollWidth > document.documentElement.clientWidth };
		});
		const mangel = m.engeTabellen.length + m.ueberbreit.length + (m.seiteUeberbreit ? 1 : 0);
		schlecht += mangel;
		kachelnGesamt += m.kacheln;
		console.log(`${art}/${id}`.padEnd(20) + m.kacheln + ' Karten | Spalten: '
			+ (m.spalten || 'keine').slice(0, 28)
			+ (mangel ? '\n   MANGEL: eng=' + JSON.stringify(m.engeTabellen) + ' überbreit=' + JSON.stringify(m.ueberbreit)
				+ (m.seiteUeberbreit ? ' SEITE ÜBERBREIT' : '') : ''));
	}
	// Null Karten ueber alle sieben Seiten sind eine leere Messung, kein
	// Bestehen (C19).
	if (kachelnGesamt === 0) {
		console.log('KEINE KARTE GESEHEN - Lauf ungültig.');
		await b.close();
		process.exit(1);
	}
	console.log(schlecht === 0 ? 'BESTANDEN' : 'DURCHGEFALLEN: ' + schlecht + ' Mängel');
	await b.close();
	process.exit(schlecht === 0 ? 0 : 1);
})();
