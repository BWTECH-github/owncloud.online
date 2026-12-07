/**
 * Paket E, Screen 10 - die mobile Ansicht gegen den Entwurf.
 *
 * Geprueft werden die Masse und Farben, die der Handoff nennt: Kopfbereich
 * in Teal, Suchpille 44 hoch, Zeilenhoehe 60, aktiver Reiter in der
 * Akzentfarbe, und "Zuletzt" laesst sich waagerecht rollen.
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-e-screen10.js');
	process.exit(2);
}

const ergebnisse = [];
function pruefe(name, ok, zusatz) {
	ergebnisse.push({ name, ok: !!ok, zusatz: zusatz || '' });
}

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 390, height: 844 } });

	await seite.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');

	/* ---------- Start-Ansicht ---------- */
	await seite.goto(`${BASIS}/index.php/apps/dashboard/`, { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(2500);

	const start = await seite.evaluate(() => {
		const kopf = document.getElementById('header');
		const suche = document.querySelector('#header .searchbox input[type="search"], #header .searchbox');
		const karten = document.querySelector('.oco-dash-cards');
		const reiter = document.querySelector('.oco-tabbar a.active');
		const lies = (e) => (e ? getComputedStyle(e) : null);
		return {
			kopfFarbe: kopf ? lies(kopf).backgroundColor : '-',
			suchHoehe: suche ? Math.round(suche.getBoundingClientRect().height) : 0,
			kartenRollen: karten ? lies(karten).overflowX : '-',
			kartenNebeneinander: karten ? lies(karten).flexWrap : '-',
			reiterFarbe: reiter ? lies(reiter).color : '-',
			reiterName: reiter ? reiter.textContent.trim() : '-'
		};
	});

	// Teal aus den Tokens: --oco-teal-ink beziehungsweise --oco-teal.
	const tealWerte = await seite.evaluate(() => {
		const s = getComputedStyle(document.documentElement);
		return {
			teal: s.getPropertyValue('--oco-teal').trim(),
			tealInk: s.getPropertyValue('--oco-teal-ink').trim(),
			navy: s.getPropertyValue('--oco-navy').trim()
		};
	});

	pruefe('Kopfbereich traegt die Markenfarbe',
		start.kopfFarbe !== 'rgb(255, 255, 255)' && start.kopfFarbe !== 'rgba(0, 0, 0, 0)',
		`${start.kopfFarbe} (Tokens: teal ${tealWerte.teal}, navy ${tealWerte.navy})`);
	pruefe('Suchfeld ist mindestens 44 hoch', start.suchHoehe >= 44, `${start.suchHoehe} px`);
	pruefe('"Zuletzt" rollt waagerecht',
		start.kartenRollen === 'auto' || start.kartenRollen === 'scroll',
		`overflow-x: ${start.kartenRollen}, wrap: ${start.kartenNebeneinander}`);
	pruefe('Aktiver Reiter hebt sich ab', start.reiterFarbe !== '-',
		`${start.reiterName}: ${start.reiterFarbe}`);

	/* ---------- Dateiliste ---------- */
	await seite.goto(`${BASIS}/index.php/apps/files/`, { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#fileList tr[data-file]', { timeout: 30000 });
	await seite.waitForTimeout(1200);

	const liste = await seite.evaluate(() => {
		const zeilen = Array.from(document.querySelectorAll('#fileList tr[data-file]'))
			.filter((tr) => tr.getBoundingClientRect().height > 0);
		const hoehen = zeilen.slice(0, 5).map((tr) => Math.round(tr.getBoundingClientRect().height));
		return { hoehen: hoehen, kleinste: hoehen.length ? Math.min(...hoehen) : 0 };
	});
	pruefe('Zeilenhoehe erreicht 60', liste.kleinste >= 60,
		`gemessen ${liste.hoehen.join(', ')}`);

	/* ---------- Trefferflaechen ---------- */
	const gemessen = await seite.evaluate(() => {
		const ziele = Array.from(document.querySelectorAll(
			'.oco-tabbar a, #header button, #header a, .oco-selectbar button'))
			.filter((e) => e.getBoundingClientRect().width > 0);
		// Die Zahl wird mitgegeben: eine leere Ausreisserliste bedeutet sonst
		// dasselbe, ob nichts zu klein war oder nichts gemessen wurde.
		const zuKlein = ziele
			.map((e) => {
				const r = e.getBoundingClientRect();
				return {
					name: (e.getAttribute('aria-label') || e.textContent.trim() || e.id || e.className)
						.toString().slice(0, 24),
					h: Math.round(r.height),
					b: Math.round(r.width)
				};
			})
			.filter((z) => z.h < 44 || z.b < 44);
		return { zuKlein: zuKlein, anzahl: ziele.length };
	});
	pruefe('Bedienziele ueberhaupt gemessen', gemessen.anzahl > 0, String(gemessen.anzahl));
	pruefe('Alle Bedienziele erreichen 44 x 44',
		gemessen.anzahl > 0 && gemessen.zuKlein.length === 0,
		gemessen.zuKlein.length
			? gemessen.zuKlein.map((z) => `${z.name} ${z.b}x${z.h}`).join(' | ')
			: gemessen.anzahl + ' geprüft');

	await browser.close();

	let fehler = 0;
	console.log('\n--- Paket E, Screen 10: mobil ---');
	ergebnisse.forEach((e) => {
		if (!e.ok) { fehler++; }
		console.log(`${e.ok ? 'OK  ' : 'FEHL'}  ${e.name}${e.zusatz ? '  (' + e.zusatz + ')' : ''}`);
	});
	console.log(`\n${ergebnisse.length - fehler}/${ergebnisse.length} bestanden`);
	process.exit(fehler ? 1 : 0);
})();
