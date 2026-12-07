/**
 * „Neu“ auf Start und in den Dateien: dieselben Einträge, dieselbe
 * Reihenfolge, dieselben Texte.
 *
 * In den Dateien tragen die Apps ihre Einträge per Skript ein; auf Start
 * kommen sie vom Server (apps/dashboard/lib/NeuEintraege.php). Ändert eine
 * App ihre Einträge, laufen die beiden Listen auseinander - diese Prüfung
 * merkt es. Dazu: der Knopf steht auf beiden Seiten an derselben Stelle,
 * trägt aria-haspopup/aria-expanded und das Menü liegt ganz im Fenster.
 *
 * Aufruf: OC_URL=… OC_USER=… OC_PASSWORD=… [IGNORE_HTTPS=1] node tests/visual/pruefe-neu-gleich.js
 * Das Konto braucht Anlegerecht im Stammordner; angelegt wird nichts.
 */
'use strict';

const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-neu-gleich.js');
	process.exit(2);
}

const ergebnisse = [];
function pruefe(name, bedingung, zusatz) {
	ergebnisse.push({ name, ok: !!bedingung, zusatz: zusatz || '' });
}

async function menueLesen(seite) {
	await seite.click('#oco-upload-button');
	await seite.waitForSelector('.newFileMenu .menuitem', { state: 'visible', timeout: 10000 });
	const daten = await seite.evaluate(() => {
		const knopf = document.getElementById('oco-upload-button');
		const menue = Array.from(document.querySelectorAll('.newFileMenu'))
			.find((m) => m.getClientRects().length > 0);
		const k = knopf.getBoundingClientRect();
		const r = menue.getBoundingClientRect();
		return {
			knopf: { x: Math.round(k.left), y: Math.round(k.top), b: Math.round(k.width), h: Math.round(k.height) },
			haspopup: knopf.getAttribute('aria-haspopup'),
			expanded: knopf.getAttribute('aria-expanded'),
			steuert: knopf.getAttribute('aria-controls') === menue.id,
			imFenster: r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight,
			eintraege: Array.from(menue.querySelectorAll('.menuitem')).map((e) =>
				(e.getAttribute('data-action') || '') + '=' + (e.textContent || '').replace(/\s+/g, ' ').trim()),
		};
	});
	await seite.keyboard.press('Escape');
	return daten;
}

(async () => {
	const optionen = {};
	if (process.env.IGNORE_HTTPS === '1') {
		optionen.ignoreHTTPSErrors = true;
	}
	const browser = await chromium.launch();
	const seite = await (await browser.newContext(Object.assign({ viewport: { width: 1440, height: 900 } }, optionen))).newPage();
	await seite.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');
	if (await seite.locator('#user').count()) {
		console.error('Anmeldung fehlgeschlagen.');
		await browser.close();
		process.exit(2);
	}

	await seite.goto(`${BASIS}/index.php/apps/dashboard/`, { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('.oco-dash-shell.oco-dash-bereit', { timeout: 30000 }).catch(() => {});
	const start = await menueLesen(seite);

	await seite.goto(`${BASIS}/index.php/apps/files/?dir=/`, { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#fileList tr[data-file], #emptycontent:not(.hidden)', { timeout: 30000 }).catch(() => {});
	await seite.waitForTimeout(500);
	const dateien = await menueLesen(seite);

	await seite.goto(`${BASIS}/index.php/apps/files/?view=favorites`, { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(1500);
	const favoriten = await menueLesen(seite);

	pruefe('Start und „Alle Dateien“: dieselben Einträge in derselben Reihenfolge',
		JSON.stringify(start.eintraege) === JSON.stringify(dateien.eintraege),
		'Start: ' + start.eintraege.join(' | ') + ' · Dateien: ' + dateien.eintraege.join(' | '));
	pruefe('Favoriten: dieselben Einträge (Ziel „Alle Dateien“)',
		JSON.stringify(favoriten.eintraege) === JSON.stringify(dateien.eintraege),
		favoriten.eintraege.join(' | '));
	pruefe('Knopf auf Start und in den Dateien an derselben Stelle',
		JSON.stringify(start.knopf) === JSON.stringify(dateien.knopf)
			&& JSON.stringify(start.knopf) === JSON.stringify(favoriten.knopf),
		JSON.stringify([start.knopf, dateien.knopf, favoriten.knopf]));
	for (const [ort, d] of [['Start', start], ['Dateien', dateien], ['Favoriten', favoriten]]) {
		pruefe(ort + ': aria-haspopup=menu, aria-expanded=true, aria-controls', d.haspopup === 'menu'
			&& d.expanded === 'true' && d.steuert, d.haspopup + '/' + d.expanded + '/' + d.steuert);
		pruefe(ort + ': Menü ganz im Fenster', d.imFenster);
	}

	await browser.close();
	let fehler = 0;
	for (const e of ergebnisse) {
		console.log((e.ok ? 'ok    ' : 'FEHLER') + '  ' + e.name + (e.zusatz ? '  [' + e.zusatz + ']' : ''));
		if (!e.ok) {
			fehler++;
		}
	}
	process.exit(fehler ? 1 : 0);
})();
