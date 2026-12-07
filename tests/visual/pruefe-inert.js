/**
 * Bleibt die Oberflaeche bedienbar, wenn sich das Fenster bei offenem
 * Detailpanel aendert?
 *
 * Das Panel sperrt auf schmalen Fenstern den Hintergrund (inert). Aufgehoben
 * wurde die Sperre bisher nur, wenn sich am Panel selbst etwas aenderte - ein
 * Wechsel von schmal auf breit tut das nicht. Wer das Fenster aufzog oder das
 * Tablet drehte, sass vor einer toten Oberflaeche.
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-inert.js');
	process.exit(2);
}

const ergebnisse = [];
function pruefe(name, ok, zusatz) {
	ergebnisse.push({ name, ok: !!ok, zusatz: zusatz || '' });
}

const gesperrt = () => document.querySelectorAll('[inert]').length;

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 390, height: 844 } });

	await seite.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');

	await seite.goto(`${BASIS}/index.php/apps/files/`, { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#fileList tr[data-file]', { timeout: 30000 });
	await seite.waitForTimeout(600);

	// Detailpanel auf schmalem Fenster oeffnen.
	await seite.evaluate(() => {
		const liste = OCA.Files.App.fileList;
		const tr = document.querySelector('#fileList tr[data-file]');
		liste.showDetailsView(tr.getAttribute('data-file'));
	});
	await seite.waitForTimeout(1500);

	const offen = await seite.evaluate(() => ({
		modal: (document.getElementById('app-sidebar') || {}).getAttribute
			? document.getElementById('app-sidebar').getAttribute('aria-modal') : null,
		gesperrt: document.querySelectorAll('[inert]').length
	}));
	pruefe('Schmal: Hintergrund gesperrt', offen.gesperrt > 1 && offen.modal === 'true',
		`${offen.gesperrt} Elemente inert, aria-modal=${offen.modal}`);

	// Jetzt das Fenster aufziehen, ohne am Panel etwas zu aendern.
	await seite.setViewportSize({ width: 1440, height: 900 });
	await seite.waitForTimeout(1500);

	const breit = await seite.evaluate(() => {
		const panel = document.getElementById('app-sidebar');
		const inert = Array.from(document.querySelectorAll('[inert]'))
			.map((e) => e.id || e.className.toString().split(' ')[0]);
		// Laesst sich der Hintergrund noch bedienen?
		const knopf = document.getElementById('oco-upload-button')
			|| document.querySelector('#app-content button, #header button');
		let erreichbar = false;
		if (knopf) {
			knopf.focus();
			erreichbar = document.activeElement === knopf;
		}
		return {
			modal: panel ? panel.getAttribute('aria-modal') : null,
			inert: inert,
			erreichbar: erreichbar
		};
	});
	pruefe('Breit: Sperre wieder aufgehoben',
		!breit.inert.some((e) => e !== 'oco-sidebar'),
		`noch gesperrt: ${breit.inert.join(', ') || 'nichts'}`);
	pruefe('Breit: Hintergrund wieder bedienbar', breit.erreichbar,
		`Fokus setzbar: ${breit.erreichbar}`);
	pruefe('Breit: keine Dialogsemantik mehr', breit.modal === null,
		`aria-modal=${breit.modal}`);

	// Und wieder zurueck auf schmal - die Sperre muss erneut greifen.
	await seite.setViewportSize({ width: 390, height: 844 });
	await seite.waitForTimeout(1200);
	const wiederSchmal = await seite.evaluate(() => ({
		gesperrt: document.querySelectorAll('[inert]').length,
		modal: (document.getElementById('app-sidebar') || {}).getAttribute
			? document.getElementById('app-sidebar').getAttribute('aria-modal') : null
	}));
	pruefe('Zurueck auf schmal: Sperre greift erneut',
		wiederSchmal.gesperrt > 1 && wiederSchmal.modal === 'true',
		`${wiederSchmal.gesperrt} Elemente inert, aria-modal=${wiederSchmal.modal}`);

	await browser.close();

	let fehler = 0;
	console.log('\n--- Detailpanel bei Fensterwechsel ---');
	ergebnisse.forEach((e) => {
		if (!e.ok) { fehler++; }
		console.log(`${e.ok ? 'OK  ' : 'FEHL'}  ${e.name}${e.zusatz ? '  (' + e.zusatz + ')' : ''}`);
	});
	console.log(`\n${ergebnisse.length - fehler}/${ergebnisse.length} bestanden`);
	process.exit(fehler ? 1 : 0);
})();
