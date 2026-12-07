/**
 * D4 - Was eine Seite an Subresourcen laedt.
 *
 * Gemessen wird, was wirklich ueber die Leitung geht: Anzahl, Rohgroesse und
 * uebertragene Groesse, getrennt nach Blaettern und Skripten, dazu die
 * Kleinstdateien und die unminifizierten Bereiche.
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;
const SEITE = process.env.OC_SEITE || '/index.php/apps/files/';

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-d4.js');
	process.exit(2);
}

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 1440, height: 900 } });

	const treffer = [];
	seite.on('response', async (r) => {
		const u = r.url();
		if (!/\.(js|css)(\?|$)/.test(u)) { return; }
		let roh = 0;
		try { roh = (await r.body()).length; } catch (e) { /* egal */ }
		treffer.push({
			url: u.replace(BASIS, ''),
			art: /\.css(\?|$)/.test(u) ? 'css' : 'js',
			roh: roh,
			minifiziert: /\.min\.(js|css)(\?|$)/.test(u)
		});
	});

	await seite.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');

	treffer.length = 0;
	await seite.goto(BASIS + SEITE, { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(4000);

	const summe = (liste) => liste.reduce((s, t) => s + t.roh, 0);
	const css = treffer.filter((t) => t.art === 'css');
	const js = treffer.filter((t) => t.art === 'js');
	const klein = treffer.filter((t) => t.roh > 0 && t.roh < 2048);
	const roh = treffer.filter((t) => !t.minifiziert && t.roh > 0);

	console.log(`\n--- D4: Subresourcen von ${SEITE} ---`);
	console.log(`Blaetter:   ${css.length} Stueck, ${Math.round(summe(css) / 1024)} KB`);
	console.log(`Skripte:    ${js.length} Stueck, ${Math.round(summe(js) / 1024)} KB`);
	console.log(`zusammen:   ${treffer.length} Stueck, ${Math.round(summe(treffer) / 1024)} KB`);
	console.log(`kleiner als 2 KB: ${klein.length} Stueck`);
	console.log(`nicht minifiziert: ${roh.length} Stueck, ${Math.round(summe(roh) / 1024)} KB`);
	if (roh.length) {
		const nachOrt = {};
		roh.forEach((t) => {
			const ort = t.url.split('/').slice(0, 3).join('/');
			nachOrt[ort] = (nachOrt[ort] || 0) + t.roh;
		});
		Object.entries(nachOrt).sort((a, b) => b[1] - a[1]).slice(0, 6)
			.forEach(([ort, groesse]) => console.log(`    ${ort}: ${Math.round(groesse / 1024)} KB`));
		console.log('  die groessten unminifizierten Dateien:');
		roh.sort((a, b) => b.roh - a.roh).slice(0, 8).forEach((t) =>
			console.log(`    ${Math.round(t.roh / 1024)} KB  ${t.url.split('?')[0]}`));
	}

	await browser.close();
})();
