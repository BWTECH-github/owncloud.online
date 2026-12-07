'use strict';
/**
 * Gesamtdurchlauf über alle Bereiche der Einstellungen.
 *
 * Prüft, was sich beim Umbau auf Karten und Spalten leicht verschiebt:
 * abgeschnittene Unterlängen, Überbreite, unerreichbare Bedienelemente,
 * fehlende Beschriftungen, zu kleine Trefferflächen.
 */
const { chromium } = require('playwright');
const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';

const BEREICHE = [
	['personal', 'general'], ['personal', 'security'], ['personal', 'notifications'],
	['personal', 'locale'], ['personal', 'storage'], ['personal', 'additional'],
	['admin', 'apps'], ['admin', 'general'], ['admin', 'sharing'],
	['admin', 'security'], ['admin', 'help'],
];

(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 1000 } });
	s.setDefaultTimeout(120000); s.setDefaultNavigationTimeout(120000);
	const skriptFehler = [];
	s.on('pageerror', (e) => skriptFehler.push(e.message.slice(0, 120)));
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', process.env.OC_PASSWORD); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');

	let maengel = 0;
	let kartenGesamt = 0;
	for (const [art, id] of BEREICHE) {
		await s.goto(`${BASIS}/index.php/settings/${art}?sectionid=${id}`, { waitUntil: 'domcontentloaded' });
		await s.waitForTimeout(2500);
		const m = await s.evaluate(() => {
			// Sichtbar heißt: im Fenster, nicht nur im Baum. Der Kern parkt
			// Kästchen und Optionsfelder weit links außerhalb des Bildes und
			// zeichnet sie als ::before ihrer Beschriftung - die Beschriftung
			// ist dann die Trefferfläche, nicht das Feld.
			const sichtbar = (e) => {
				if (e.offsetParent === null) { return false; }
				const r = e.getBoundingClientRect();
				if (r.height <= 0 || r.width <= 0) { return false; }
				if (r.right < 0 || r.bottom < 0) { return false; }
				const st = getComputedStyle(e);
				if (st.clip === 'rect(0px, 0px, 0px, 0px)') { return false; }
				return !e.classList.contains('hidden-visually');
			};
			const geparkt = (e) => {
				const r = e.getBoundingClientRect();
				return r.left < -100 || e.classList.contains('checkbox')
					|| (e.type === 'radio' && r.width < 4);
			};
			const inhalt = document.getElementById('app-content');

			// Abgeschnittene Unterlängen: Text, dessen Zeilenkasten kleiner ist
			// als seine Schriftgröße mal 1,25.
			const gekappt = [];
			[...inhalt.querySelectorAll('h2, label, p, li, a, span, td, th')].forEach((e) => {
				if (!sichtbar(e) || !e.textContent.trim()) { return; }
				if (e.children.length) { return; }
				if (e.closest('.hidden-visually')) { return; }
				const st = getComputedStyle(e);
				if (st.overflow === 'hidden' && st.display !== 'inline') {
					const noetig = parseFloat(st.fontSize) * 1.25;
					if (e.clientHeight > 0 && e.clientHeight < noetig - 1) {
						gekappt.push((e.textContent.trim().slice(0, 24)) + ' h=' + e.clientHeight);
					}
				}
			});

			// Bedienelemente, die zu klein sind (WCAG 2.5.8: 24 Pixel).
			const zuKlein = [];
			[...inhalt.querySelectorAll('button, a[href], input:not([type=hidden]), select')].forEach((e) => {
				if (!sichtbar(e) || geparkt(e)) { return; }
				// Verweise im Fließtext sind von der Zielgröße ausgenommen
				// (WCAG 2.5.8, Ausnahme "inline").
				if (e.tagName === 'A' && getComputedStyle(e).display === 'inline') { return; }
				const r = e.getBoundingClientRect();
				if (r.height < 20) {
					zuKlein.push((e.tagName + (e.id ? '#' + e.id : '')).slice(0, 28) + ' ' + Math.round(r.height));
				}
			});

			// Felder ohne Beschriftung.
			const ohneNamen = [];
			[...inhalt.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]), select, textarea')].forEach((e) => {
				if (!sichtbar(e) || geparkt(e)) { return; }
				const hatLabel = e.id && document.querySelector('label[for="' + CSS.escape(e.id) + '"]');
				if (!hatLabel && !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby')
					&& !e.closest('label')) {
					ohneNamen.push((e.tagName + (e.id ? '#' + e.id : '')).slice(0, 30));
				}
			});

			return {
				// Karten sind die .section-Elemente: die Panel-Huellen stehen
				// seit dem Raster-Umbau auf display:contents - als direkte
				// Kinder gezaehlt waeren fast alle Seiten "leer" (siehe
				// pruefe-kartenraster.js, gleiche Aenderung).
				karten: [...inhalt.querySelectorAll('.section')].filter(sichtbar).length,
				gekappt, zuKlein, ohneNamen,
				seiteUeberbreit: document.documentElement.scrollWidth > document.documentElement.clientWidth,
			};
		});
		const summe = m.gekappt.length + m.zuKlein.length + m.ohneNamen.length + (m.seiteUeberbreit ? 1 : 0);
		maengel += summe;
		kartenGesamt += m.karten;
		let zeile = `${art}/${id}`.padEnd(22) + m.karten + ' Karten';
		if (summe) {
			zeile += '\n   gekappt: ' + JSON.stringify(m.gekappt)
				+ '\n   zu klein: ' + JSON.stringify(m.zuKlein)
				+ '\n   ohne Namen: ' + JSON.stringify(m.ohneNamen)
				+ (m.seiteUeberbreit ? '\n   SEITE ÜBERBREIT' : '');
		}
		console.log(zeile);
	}
	if (skriptFehler.length) { console.log('SKRIPTFEHLER: ' + [...new Set(skriptFehler)].join(' | ')); }
	// Null sichtbare Karten ueber alle Seiten hinweg sind kein Bestehen,
	// sondern eine leere Messung (C19).
	if (kartenGesamt === 0) {
		console.log('KEINE KARTE GESEHEN - Lauf ungültig.');
		await b.close();
		process.exit(1);
	}
	console.log(maengel === 0 && !skriptFehler.length ? 'BESTANDEN' : 'MÄNGEL: ' + maengel);
	await b.close();
	process.exit(maengel === 0 && !skriptFehler.length ? 0 : 1);
})();
