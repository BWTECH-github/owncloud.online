/**
 * D3 - Sammeln sich Beobachter und Ereigniszuhoerer an?
 *
 * start() laeuft bei jeder Aenderung an der Dateiliste erneut. Funktionen ohne
 * Idempotenzschutz legen dabei jedes Mal einen weiteren Beobachter oder
 * Zuhoerer an. Gemessen wird ueber gezaehlte Konstruktoraufrufe, nicht ueber
 * den Quelltext - nur so faellt auf, was sich wirklich haeuft.
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-d3.js');
	process.exit(2);
}

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 1440, height: 900 } });

	// Zaehler VOR allem anderen einhaengen.
	await seite.addInitScript(() => {
		// Getrennt gezaehlt wird nach Herkunft: die Apps des Servers legen
		// selbst hunderte Beobachter an, das ist nicht unsere Arbeit. Nur was
		// aus den Redesign-Skripten stammt, gehoert in diese Messung.
		window.__ocoZaehler = { observer: 0, listener: 0, ocoObserver: 0, ocoListener: 0 };
		const ausRedesign = () => {
			const stapel = new Error().stack || '';
			return /owncloud-online-(shell|screens|counters)/.test(stapel);
		};
		const EchterObserver = window.MutationObserver;
		window.MutationObserver = function (fn) {
			window.__ocoZaehler.observer++;
			if (ausRedesign()) { window.__ocoZaehler.ocoObserver++; }
			return new EchterObserver(fn);
		};
		window.MutationObserver.prototype = EchterObserver.prototype;

		// Zuhoerer an Elementen, die mit der Liste verschwinden, sind kein
		// Leck - sie gehen mit ihrem Element. Gezaehlt wird deshalb getrennt,
		// was an dauerhaften Zielen haengt: document, window, body.
		window.__ocoZaehler.dauerhaft = 0;
		const echtesAdd = EventTarget.prototype.addEventListener;
		EventTarget.prototype.addEventListener = function (typ) {
			window.__ocoZaehler.listener++;
			if (ausRedesign()) {
				window.__ocoZaehler.ocoListener++;
				if (this === document || this === window || this === document.body) {
					window.__ocoZaehler.dauerhaft++;
				}
			}
			return echtesAdd.apply(this, arguments);
		};
	});

	await seite.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');

	await seite.goto(`${BASIS}/index.php/apps/files/`, { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#fileList tr[data-file]', { timeout: 30000 });
	await seite.waitForTimeout(2000);

	const nachLaden = await seite.evaluate(() => ({ ...window.__ocoZaehler }));

	// Fuenf Ansichtswechsel - jeder baut die Liste neu auf.
	const ansichten = ['favorites', 'sharingin', 'sharingout', 'trashbin', 'files'];
	for (const v of ansichten) {
		await seite.evaluate((view) => {
			const a = document.querySelector('#app-navigation li[data-id="' + view + '"] a');
			if (a) { a.click(); }
		}, v);
		await seite.waitForTimeout(1600);
	}

	const nachWechseln = await seite.evaluate(() => ({
		...window.__ocoZaehler,
		brotkrumen: document.querySelectorAll('#oco-breadcrumb-slot .oco-breadcrumb').length,
		koepfe: document.querySelectorAll('.oco-list-head').length,
		leisten: document.querySelectorAll('.oco-selectbar').length,
		panels: document.querySelectorAll('.oco-uploads').length
	}));

	console.log('\n--- D3: Anhaeufung ueber fuenf Ansichtswechsel ---');
	console.log(`MutationObserver gesamt   nach Laden: ${nachLaden.observer}   danach: ${nachWechseln.observer}   (+${nachWechseln.observer - nachLaden.observer})`);
	console.log(`davon aus dem Redesign    nach Laden: ${nachLaden.ocoObserver}   danach: ${nachWechseln.ocoObserver}   (+${nachWechseln.ocoObserver - nachLaden.ocoObserver})`);
	console.log(`Zuhoerer gesamt           nach Laden: ${nachLaden.listener}   danach: ${nachWechseln.listener}   (+${nachWechseln.listener - nachLaden.listener})`);
	console.log(`davon aus dem Redesign    nach Laden: ${nachLaden.ocoListener}   danach: ${nachWechseln.ocoListener}   (+${nachWechseln.ocoListener - nachLaden.ocoListener})`);
	console.log(`davon an document/window/body: nach Laden: ${nachLaden.dauerhaft}   danach: ${nachWechseln.dauerhaft}   (+${nachWechseln.dauerhaft - nachLaden.dauerhaft})`);
	console.log(`Brotkrumen im Dokument: ${nachWechseln.brotkrumen}`);
	console.log(`Kartenkoepfe: ${nachWechseln.koepfe} · Auswahlleisten: ${nachWechseln.leisten} · Upload-Panels: ${nachWechseln.panels}`);

	await browser.close();
})();
