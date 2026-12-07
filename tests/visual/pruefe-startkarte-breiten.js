'use strict';
/**
 * Wieviel Platz bleibt dem Dateinamen? — über alle Fensterbreiten gemessen.
 *
 * Der Anlass: Kästchen und Aktionsmenü kosten die Zeile zwei Spalten und zwei
 * Abstände. Auf breiten Schirmen fällt das nicht auf, auf 390 Pixern stand
 * jeder Eintrag als „o…" da. Diese Datei misst die Namensspalte, statt sie zu
 * schätzen — und hält fest, dass sie nirgends unter dem Stand vor dem Umbau
 * liegt (142 px bei 390).
 *
 * Aufruf: OC_PASSWORD=… node tests/visual/pruefe-startkarte-breiten.js
 */
const { chromium } = require('playwright');
const { pruefeWahr, bericht } = require('./messhelfer');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt.');
	process.exit(2);
}

/** Breite → wieviel der Name mindestens tragen muss. */
const BREITEN = [
	[390, 140],
	[600, 140],
	[768, 180],
	[1024, 250],
	[1100, 250],
	[1101, 250],
	[1279, 250],
	[1280, 250],
	[1400, 250],
	[1401, 250],
	[1600, 400],
];

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 1600, height: 900 } });
	seite.setDefaultTimeout(180000);
	seite.setDefaultNavigationTimeout(180000);
	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');

	const s = [];
	for (const [breite, mindestens] of BREITEN) {
		await seite.setViewportSize({ width: breite, height: 900 });
		await seite.goto(BASIS + '/index.php/apps/dashboard/', { waitUntil: 'domcontentloaded' });
		await seite.waitForSelector('.oco-table-row', { timeout: 120000 });
		await seite.waitForSelector('.oco-dash-shell.oco-dash-bereit', { timeout: 120000 });
		const m = await seite.evaluate(() => {
			const z = document.querySelector('.oco-table-row');
			const name = z.querySelector('.oco-col--name');
			const doc = document.documentElement;
			const sichtbar = [...z.querySelectorAll('.oco-col')]
				.filter((c) => c.offsetParent !== null)
				.map((c) => (c.className.match(/oco-col--(\w+)/) || [, '?'])[1]);
			const kopf = [...document.querySelectorAll('.oco-table-head > .oco-col')]
				.filter((c) => c.offsetParent !== null);
			const zeile = [
				z.querySelector('.oco-col--pick'),
				...z.querySelectorAll('.oco-row-link > .oco-col'),
				z.querySelector('.oco-col--actions'),
			].filter((c) => c && c.offsetParent !== null);
			let versatz = 0;
			for (let i = 0; i < Math.min(kopf.length, zeile.length); i++) {
				versatz = Math.max(versatz, Math.abs(
					kopf[i].getBoundingClientRect().left - zeile[i].getBoundingClientRect().left));
			}
			return {
				name: Math.round(name.getBoundingClientRect().width),
				spalten: sichtbar.join('+'),
				ueberlauf: doc.scrollWidth - doc.clientWidth,
				versatz: Math.round(versatz),
				// Name abgeschnitten? scrollWidth > clientWidth heißt: der Text
				// passt nicht und wird mit Auslassung gekürzt.
				gekuerzt: name.scrollWidth > name.clientWidth + 1,
				text: name.textContent.trim(),
			};
		});
		pruefeWahr(s, breite + ' · Name trägt mindestens ' + mindestens + ' px',
			m.name >= mindestens, m.name + ' px, Spalten: ' + m.spalten);
		pruefeWahr(s, breite + ' · kein waagerechter Überlauf', m.ueberlauf <= 0, m.ueberlauf + ' px');
		pruefeWahr(s, breite + ' · Kopf und Zeile fluchten', m.versatz <= 3, m.versatz + ' px');
		// Belegbild für die beiden Bereiche, die der Umbau angefasst hat.
		if (breite === 390 || breite === 1280) {
			await seite.screenshot({ path: 'tests/visual/bilder/startkarte-' + breite + '.png' });
		}
	}

	const fehler = bericht(s, 'Startkarte über die Fensterbreiten');
	await browser.close();
	console.log(fehler === 0 ? 'BESTANDEN' : 'DURCHGEFALLEN');
	process.exit(fehler === 0 ? 0 : 1);
})();
