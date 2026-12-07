'use strict';
/**
 * Rückfragen dürfen nur auf eine bewusste Antwort hin handeln (OF-01).
 *
 *   a) Enter auf dem Schließen-Kreuz bricht ab - vorher löste es die
 *      Hauptaktion aus, wer abbrechen wollte, hat bestätigt.
 *   b) Eine gehaltene Eingabetaste, die schon den Auslöser betätigt hat,
 *      bestätigt nicht nebenbei die vorgewählte Antwort.
 *   c) Ein Doppelklick auf „Ja“ führt die Handlung genau einmal aus.
 *   d) Öffnet der Dialog aus einem Menüeintrag, kehrt der Fokus nach Escape
 *      zum Knopf zurück, der das Menü geöffnet hat - der Eintrag selbst ist
 *      dann verborgen (OF-13).
 *
 * Aufruf: OC_URL=http://127.0.0.1:18254 OC_PASSWORD=… node tests/visual/pruefe-dialog-enter.js
 */
const { chromium } = require('playwright');
const { pruefe, pruefeWahr, bericht } = require('./messhelfer');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;
const BREITE = parseInt(process.env.OC_BREITE || '1440', 10);
if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=… node tests/visual/pruefe-dialog-enter.js');
	process.exit(2);
}

/** Legt in der Seite den Öffner einer Rückfrage an; die Antworten landen in window.__ocoAntworten. */
const RUECKFRAGE_ANLEGEN = () => {
	window.__ocoRueckfrage = function () {
		window.__ocoAntworten = [];
		OC.dialogs.confirm('Prüfung', 'Rückfrage', function (ja, ohneAntwort) {
			window.__ocoAntworten.push([ja, !!ohneAntwort]);
		}, true);
	};
};
const RUECKFRAGE = () => window.__ocoRueckfrage();

async function offen(seite) {
	await seite.waitForSelector('.oc-dialog .oc-dialog-buttonrow button.primary', { state: 'visible', timeout: 30000 });
}

// offsetParent taugt hier nicht: der Dialog steht position: fixed, dann ist
// offsetParent immer null.
async function zu(seite) {
	await seite.waitForFunction(() => ![...document.querySelectorAll('.oc-dialog')]
		.some((d) => d.getClientRects().length > 0), null, { timeout: 30000 });
	// Die Leiche räumt message() nach dem Schließen ab; kurz warten, damit
	// der nächste Fall seinen eigenen Dialog findet.
	await seite.waitForTimeout(400);
}

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({ viewport: { width: BREITE, height: 900 } });
	const seite = await kontext.newPage();
	seite.setDefaultTimeout(120000);
	const jsFehler = [];
	seite.on('pageerror', (e) => jsFehler.push(String(e).slice(0, 160)));

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 120000 }),
		seite.click('#submit'),
	]);
	if (await seite.$('#body-login')) {
		console.error('Anmeldung fehlgeschlagen.');
		await browser.close();
		process.exit(2);
	}
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector("#app-content > div[id^='app-content-']:not(.hidden) tbody tr[data-file]", { timeout: 120000 });
	const s = [];
	await seite.evaluate(RUECKFRAGE_ANLEGEN);

	// a) Enter auf dem Kreuz
	await seite.evaluate(RUECKFRAGE);
	await offen(seite);
	let aufKreuz = false;
	for (let i = 0; i < 6 && !aufKreuz; i++) {
		await seite.keyboard.press('Shift+Tab');
		aufKreuz = await seite.evaluate(() => !!document.activeElement
			&& document.activeElement.classList.contains('oc-dialog-close'));
	}
	pruefe(s, 'a · Shift+Tab erreicht das Kreuz', aufKreuz, true);
	await seite.keyboard.press('Enter');
	await zu(seite);
	pruefe(s, 'a · Enter auf dem Kreuz: abgebrochen, nichts bestätigt',
		JSON.stringify(await seite.evaluate(() => window.__ocoAntworten)), JSON.stringify([[false, true]]));

	// b) gehaltene Eingabetaste vom Auslöser her
	await seite.evaluate(() => {
		const k = document.createElement('button');
		k.type = 'button';
		k.id = 'oco-pruef-ausloeser';
		k.textContent = 'Auslöser';
		k.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:5000';
		k.addEventListener('click', () => window.__ocoRueckfrage());
		document.body.appendChild(k);
		k.focus();
	});
	await seite.keyboard.down('Enter');
	await offen(seite);
	// Weitere keydown bei gedrückter Taste tragen repeat=true - wie die
	// Tastenwiederholung des Betriebssystems.
	for (let i = 0; i < 8; i++) {
		await seite.keyboard.down('Enter');
		await seite.waitForTimeout(40);
	}
	await seite.keyboard.up('Enter');
	await seite.waitForTimeout(300);
	const nachHalten = await seite.evaluate(() => ({
		antworten: window.__ocoAntworten,
		offen: [...document.querySelectorAll('.oc-dialog')].some((d) => d.getClientRects().length > 0),
	}));
	pruefe(s, 'b · gehaltene Eingabetaste bestätigt nichts', JSON.stringify(nachHalten.antworten), '[]');
	pruefe(s, 'b · die Rückfrage bleibt offen', nachHalten.offen, true);
	await seite.keyboard.press('Escape');
	await zu(seite);
	pruefe(s, 'b · Escape danach: abgebrochen',
		JSON.stringify(await seite.evaluate(() => window.__ocoAntworten)), JSON.stringify([[false, true]]));

	// c) Doppelklick auf „Ja“
	await seite.evaluate(RUECKFRAGE);
	await offen(seite);
	await seite.dblclick('.oc-dialog .oc-dialog-buttonrow button.primary');
	await zu(seite);
	pruefe(s, 'c · Doppelklick auf „Ja“: genau eine Antwort',
		JSON.stringify(await seite.evaluate(() => window.__ocoAntworten)), JSON.stringify([[true, false]]));

	// d) Dialog aus dem Menü „Neu“: Fokus zurück zum Knopf
	const neu = await seite.$('#oco-upload-button:not([hidden])');
	if (!neu) {
		pruefeWahr(s, 'd · Knopf „Neu“ sichtbar', false, 'nicht gefunden');
	} else {
		await neu.click();
		await seite.waitForSelector('.newFileMenu:not(.hidden) .menuitem', { state: 'visible', timeout: 30000 });
		await seite.evaluate(() => {
			document.querySelector('.newFileMenu .menuitem').focus();
			window.__ocoRueckfrage();
			OC.hideMenus();
		});
		await offen(seite);
		await seite.keyboard.press('Escape');
		await zu(seite);
		const fokus = await seite.evaluate(() => document.activeElement
			? (document.activeElement.id || document.activeElement.tagName) : 'nichts');
		pruefe(s, 'd · Fokus zurück auf „Neu“', fokus, 'oco-upload-button');
	}

	pruefe(s, 'keine JavaScript-Fehler', jsFehler.length, 0, jsFehler.join(' | '));
	const fehler = bericht(s, 'Rückfragen: Enter, Doppelklick, Fokus (' + BREITE + ')');
	await browser.close();
	process.exit(fehler === 0 ? 0 : 1);
})();
