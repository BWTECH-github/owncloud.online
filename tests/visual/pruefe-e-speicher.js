/**
 * Paket E, Screen 8 - die Speicherkarte.
 *
 * Drei Dinge werden nachgewiesen:
 *
 *   1. Die Anzeige steht in einem eigenen Abschnitt "Speicher" der
 *      Unternavigation - der Entwurf fuehrt ihn dort, bisher stand sie am Kopf
 *      des Profils.
 *   2. Der Balken traegt einen zweiten Abschnitt fuer den Papierkorb, und der
 *      liegt HINTER dem belegten Teil, nicht darin: der Papierkorb zaehlt
 *      nicht auf das Kontingent.
 *   3. Die Legende sagt genau das in Worten.
 *
 * Vorbereitung: im Papierkorb muss etwas liegen. Der Lauf legt selbst nichts
 * an; ist der Papierkorb leer, faellt Punkt 2 und 3 aus - und zwar sichtbar,
 * nicht still.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
'use strict';

const { chromium } = require('playwright');
const { FEHLT, pruefe, pruefeWahr, bericht } = require('./messhelfer');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-e-speicher.js');
	process.exit(2);
}

const s = [];

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 1440, height: 900 } });

	try {
		await seite.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
		await seite.fill('#user', NUTZER);
		await seite.fill('#password', PASSWORT);
		await seite.click('#submit');
		await seite.waitForLoadState('domcontentloaded');

		await seite.goto(`${BASIS}/index.php/settings/personal`, { waitUntil: 'domcontentloaded' });
		await seite.waitForSelector('#app-navigation', { timeout: 30000 });
		await seite.waitForTimeout(1500);

		// --- Der Abschnitt steht in der Unternavigation ----------------------
		const navigation = await seite.evaluate(() => {
			const eintraege = Array.from(document.querySelectorAll('#app-navigation a'));
			return {
				namen: eintraege.map((a) => a.textContent.trim()).filter((x) => x),
				speicher: eintraege.some((a) => /storage/i.test(a.getAttribute('href') || ''))
			};
		});
		pruefeWahr(s, 'Die Unternavigation fuehrt einen Abschnitt "Speicher"',
			navigation.speicher, navigation.namen.join(' · '));

		// --- Die Karte im Abschnitt -----------------------------------------
		await seite.goto(`${BASIS}/index.php/settings/personal?sectionid=storage`,
			{ waitUntil: 'domcontentloaded' });
		await seite.waitForSelector('#quota', { timeout: 30000 });
		await seite.waitForTimeout(800);

		const karte = await seite.evaluate(() => {
			const behaelter = document.getElementById('quota');
			if (!behaelter) {
				return null;
			}
			const belegt = behaelter.querySelector('div[style*="width"]:not(.oco-quota-trash)');
			const papierkorb = behaelter.querySelector('.oco-quota-trash');
			const legende = document.querySelector('.oco-quota-note');
			const rB = belegt ? belegt.getBoundingClientRect() : null;
			const rP = papierkorb ? papierkorb.getBoundingClientRect() : null;
			const rBehaelter = behaelter.getBoundingClientRect();
			return {
				daBalken: !!belegt,
				daPapierkorb: !!papierkorb,
				hoeheBehaelter: Math.round(rBehaelter.height),
				hoehePapierkorb: rP ? Math.round(rP.height) : null,
				// Der Papierkorb liegt hinter dem belegten Teil: seine linke
				// Kante beginnt an dessen rechter (auf zwei Pixel genau).
				schliesstAn: (rP && rB) ? Math.abs(rP.left - rB.right) <= 2 : null,
				abstand: (rP && rB) ? Math.round(rP.left - rB.right) : null,
				breiteBelegt: rB ? Math.round(rB.width) : null,
				breitePapierkorb: rP ? Math.round(rP.width) : null,
				farbePapierkorb: papierkorb ? getComputedStyle(papierkorb).backgroundColor : null,
				farbeBelegt: belegt ? getComputedStyle(belegt).backgroundColor : null,
				legende: legende ? legende.textContent.trim() : null,
				quotatext: (document.getElementById('quotatext') || {}).textContent
			};
		});

		pruefeWahr(s, 'Die Speicherkarte steht im Abschnitt', karte ? karte.daBalken : FEHLT);
		pruefe(s, 'Der Balken ist neun Pixel hoch',
			karte ? karte.hoeheBehaelter : FEHLT, 9);
		pruefeWahr(s, 'Der Papierkorbabschnitt steht im Balken',
			karte ? karte.daPapierkorb : FEHLT,
			karte && !karte.daPapierkorb ? 'Papierkorb leer? Dann sagt dieser Lauf nichts.' : '');
		pruefe(s, 'Der Papierkorbabschnitt ist ebenso hoch',
			karte ? karte.hoehePapierkorb : FEHLT, 9);
		pruefeWahr(s, 'Er liegt hinter dem belegten Teil, nicht darin',
			karte ? karte.schliesstAn : FEHLT,
			karte ? ('Abstand ' + karte.abstand + ' px, belegt ' + karte.breiteBelegt + ' px, Papierkorb ' + karte.breitePapierkorb + ' px') : '');
		pruefeWahr(s, 'Beide Abschnitte tragen verschiedene Farben',
			karte && karte.farbePapierkorb && karte.farbeBelegt
				? karte.farbePapierkorb !== karte.farbeBelegt : FEHLT,
			karte ? (karte.farbeBelegt + ' / ' + karte.farbePapierkorb) : '');
		pruefeWahr(s, 'Die Legende nennt das Kontingent',
			karte && karte.legende ? /Kontingent|quota/i.test(karte.legende) : FEHLT,
			(karte && karte.legende) || '');
		pruefeWahr(s, 'Der Text des Kerns steht weiterhin da',
			karte && karte.quotatext ? karte.quotatext.trim().length > 0 : FEHLT,
			(karte && karte.quotatext) ? karte.quotatext.trim() : '');
	} finally {
		await browser.close();
	}

	const fehler = bericht(s, 'Screen 8 - Speicherkarte');
	process.exit(fehler ? 1 : 0);
})();
