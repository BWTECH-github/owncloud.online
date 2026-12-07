/**
 * Paket E - Mobile Einstellungen und Reiterleiste.
 *
 * Geprueft wird, was der Befund behauptet: dass core/css/mobile.css die
 * Unternavigation der Einstellungen auf dem Telefon unerreichbar macht, und
 * dass die Datei bei genau 768 Pixeln greift, obwohl das Redesign 768 noch
 * zur Tablet-Stufe zaehlt.
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-e-mobil.js');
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

	/* ---------- Einstellungen auf dem Telefon ---------- */
	await seite.goto(`${BASIS}/index.php/settings/personal`, { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(2000);

	const nav = await seite.evaluate(() => {
		const n = document.getElementById('app-navigation');
		if (!n) { return { da: false }; }
		const s = getComputedStyle(n);
		const r = n.getBoundingClientRect();
		const eintraege = Array.from(n.querySelectorAll('a'))
			.filter((a) => a.getBoundingClientRect().width > 0);
		return {
			da: true,
			position: s.position,
			breite: Math.round(r.width),
			links: Math.round(r.left),
			sichtbar: r.width > 0 && r.height > 0 && s.display !== 'none',
			imBild: r.left >= -5 && r.right <= window.innerWidth + 5,
			erreichbareEintraege: eintraege.length,
			deckung: (() => {
				// Liegt der Inhalt darueber?
				const inhalt = document.getElementById('app-content');
				if (!inhalt) { return 'kein Inhalt'; }
				const si = getComputedStyle(inhalt);
				return `Inhalt z=${si.zIndex} pos=${si.position}`;
			})()
		};
	});

	pruefe('Unternavigation ist im Bild', nav.da && nav.sichtbar && nav.imBild,
		nav.da ? `Breite ${nav.breite}, links ${nav.links}, ${nav.deckung}` : 'nicht vorhanden');
	pruefe('Ihre Eintraege sind anklickbar', nav.erreichbareEintraege > 0,
		`${nav.erreichbareEintraege} sichtbare Eintraege`);

	// Laesst sich ein Eintrag wirklich betaetigen?
	let gewechselt = 'nicht versucht';
	const ziel = seite.locator('#app-navigation a').nth(1);
	if (await ziel.count()) {
		const vorher = seite.url();
		// Grosszuegiges Zeitlimit: die Instanz braucht fuer den Seitenwechsel
		// mehrere Sekunden, und ein Zeitueberschreiten sagt nichts ueber die
		// Erreichbarkeit des Eintrags.
		await ziel.click({ timeout: 20000 }).catch((e) => { gewechselt = 'Klick abgewiesen: ' + String(e).split(String.fromCharCode(10))[0].slice(0, 60); });
		await seite.waitForTimeout(1500);
		if (gewechselt === 'nicht versucht') {
			gewechselt = seite.url() !== vorher ? 'ja' : 'Adresse unveraendert';
		}
	}
	pruefe('Ein Eintrag laesst sich betaetigen', gewechselt === 'ja', gewechselt);

	/* ---------- Grenze bei 768 ---------- */
	await seite.setViewportSize({ width: 768, height: 1024 });
	await seite.waitForTimeout(1200);
	const bei768 = await seite.evaluate(() => {
		const n = document.getElementById('app-navigation');
		return {
			breite: n ? Math.round(n.getBoundingClientRect().width) : 0,
			erzwungen: n ? getComputedStyle(n).position : '-'
		};
	});
	pruefe('Bei 768 gilt noch die Tablet-Stufe', bei768.breite !== 250,
		`Breite ${bei768.breite} (250 = die Telefonregel greift)`);

	await browser.close();

	let fehler = 0;
	console.log('\n--- Paket E: Einstellungen auf dem Telefon ---');
	ergebnisse.forEach((e) => {
		if (!e.ok) { fehler++; }
		console.log(`${e.ok ? 'OK  ' : 'FEHL'}  ${e.name}${e.zusatz ? '  (' + e.zusatz + ')' : ''}`);
	});
	console.log(`\n${ergebnisse.length - fehler}/${ergebnisse.length} bestanden`);
	process.exit(fehler ? 1 : 0);
})();
