/**
 * D1 - Kostet die Beobachtung in owncloud-online-counters.js etwas, und wird
 * ihr Ergebnis ueberhaupt gelesen?
 *
 * Gemessen wird an der laufenden Instanz: ob owncloud-online-modern.css in der
 * Produktoberflaeche ausgeliefert wird (nur dieses Blatt liest die Klasse und
 * die Variable), wie oft die Messfunktion in zehn Sekunden Betrieb laeuft, und
 * wie viele Vorschaubilder die Dateiliste anfordert, die anschliessend vom
 * Typsymbol ueberdeckt werden.
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-d1.js');
	process.exit(2);
}

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 1440, height: 900 } });

	const blaetter = [];
	const vorschauen = [];
	seite.on('request', (r) => {
		const u = r.url();
		if (/\.css(\?|$)/.test(u)) { blaetter.push(u.split('/').pop().split('?')[0]); }
		if (/preview=1|\/preview\?|ajax\/preview/.test(u)) { vorschauen.push(u.slice(-60)); }
	});

	await seite.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');

	blaetter.length = 0;
	vorschauen.length = 0;
	await seite.goto(`${BASIS}/index.php/apps/files/`, { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#fileList tr[data-file]', { timeout: 30000 }).catch(() => {});
	await seite.waitForTimeout(1000);

	// Zaehler in die Messfunktion einhaengen und zehn Sekunden Betrieb messen.
	await seite.evaluate(() => {
		window.__ocoMessungen = 0;
		const urspruenglich = Element.prototype.getBoundingClientRect;
		Element.prototype.getBoundingClientRect = function () {
			window.__ocoMessungen++;
			return urspruenglich.apply(this, arguments);
		};
		window.__ocoVariable = 0;
		const setzen = CSSStyleDeclaration.prototype.setProperty;
		CSSStyleDeclaration.prototype.setProperty = function (name) {
			if (name === '--oco-files-search-bottom') { window.__ocoVariable++; }
			return setzen.apply(this, arguments);
		};
	});

	// Normalbetrieb nachstellen: scrollen und die Ansicht wechseln.
	for (let i = 0; i < 6; i++) {
		await seite.mouse.wheel(0, 300);
		await seite.waitForTimeout(400);
	}
	await seite.waitForTimeout(7000);

	const messung = await seite.evaluate(() => ({
		rects: window.__ocoMessungen,
		variable: window.__ocoVariable,
		modernGeladen: Array.from(document.styleSheets)
			.some((s) => (s.href || '').indexOf('owncloud-online-modern') >= 0),
		zeilen: document.querySelectorAll('#fileList tr[data-file]').length,
		typsymbole: document.querySelectorAll('#fileList tr.oco-typeicon').length
	}));

	console.log('\n--- D1: laeuft die Arbeit ins Leere? ---');
	console.log(`owncloud-online-modern.css geladen: ${messung.modernGeladen ? 'JA' : 'nein'}`);
	console.log(`Blaetter der Seite: ${blaetter.filter((b) => b.indexOf('modern') >= 0).join(', ') || 'kein modern-Blatt'}`);
	// Die Zeile "body.oco-files-view gesetzt" ist entfallen: die Klasse wird
	// seit dem 28.08.2026 nirgends mehr gesetzt. Gelesen hat sie nur
	// owncloud-online-modern.css, und dieses Blatt liefert die
	// Produktoberfläche nicht mehr aus; der einzige Treffer in einem aktiven
	// Blatt war eine wirkungslose Dublette. Nachgemessen wurde vorher, ob die
	// Suchleiste ohne die Klasse springt - sie tut es an keiner Stelle.
	console.log(`getBoundingClientRect in ~10 s:     ${messung.rects}`);
	console.log(`--oco-files-search-bottom gesetzt:  ${messung.variable} mal`);
	console.log(`Zeilen / davon mit Typsymbol:       ${messung.zeilen} / ${messung.typsymbole}`);
	console.log(`Vorschaubilder angefordert:         ${vorschauen.length}`);

	await browser.close();
})();
