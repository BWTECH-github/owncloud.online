/**
 * Prüft die Benutzertabelle der Administration gegen Screen 9 des Entwurfs:
 * Zeilenhöhe, Kontingentbalken, Belegungstext, Name für Hilfsmittel.
 *
 * Aufruf: node tests/visual/pruefe-benutzerliste.js
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

// Kein Vorgabewert: ein Passwort, das im Repository steht, ist eines, das
// jeder kennt - und die Testinstanzen laufen mit denselben Zugaengen wie
// die Vorfuehrsysteme. Ohne gesetzte Variable bricht das Skript ab.
if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-benutzerliste.js');
	process.exit(2);
}

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const seite = await kontext.newPage();

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'domcontentloaded' }),
		seite.click('#submit'),
	]);
	if (await seite.$('#body-login')) {
		console.error('Anmeldung fehlgeschlagen.');
		await browser.close();
		process.exit(2);
	}

	await seite.goto(BASIS + '/index.php/settings/users', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#userlist tbody tr:not(:first-child)', { timeout: 30000 });
	await seite.waitForTimeout(1500);

	const befund = await seite.evaluate(() => {
		// Die erste Zeile ist die verborgene Vorlage für das Skript.
		const zeile = document.querySelector('#userlist tbody tr:not(:first-child)');
		if (!zeile) { return { fehler: 'keine Benutzerzeile' }; }
		const balken = zeile.querySelector('.oco-quota-bar');
		const fuellung = zeile.querySelector('.oco-quota-bar .oco-bar > span');
		const text = zeile.querySelector('.oco-quota-bar .oco-bar-text');
		const s = balken ? getComputedStyle(balken) : null;
		return {
			uid: (zeile.querySelector(".name")||{textContent:""}).textContent.trim(),
			hoehe: Math.round(zeile.getBoundingClientRect().height),
			balkenDa: !!balken,
			balkenSichtbar: !!(s && s.display !== 'none'),
			breite: fuellung ? fuellung.style.width : null,
			text: text ? text.textContent : null,
			name: balken ? balken.getAttribute('aria-label') : null,
			rolle: balken ? balken.getAttribute('role') : null,
			spur: (() => {
				const t = zeile.querySelector('.oco-quota-bar .oco-bar');
				if (!t) { return null; }
				const r = t.getBoundingClientRect();
				return { h: Math.round(r.height), b: Math.round(r.width) };
			})(),
		};
	});

	console.log(JSON.stringify(befund, null, 2));

	let fehler = 0;
	const pruefe = (bedingung, was) => {
		console.log((bedingung ? '  ok   ' : '  FEHL ') + was);
		if (!bedingung) { fehler++; }
	};

	pruefe(befund.balkenDa, 'Balken im Markup vorhanden');
	pruefe(befund.balkenSichtbar, 'Balken sichtbar (Belegung bekannt)');
	pruefe(!!befund.text && /\d/.test(befund.text || ''), 'Belegungstext mit Zahl');
	pruefe(!!befund.name, 'Balken hat einen Namen für Hilfsmittel');
	pruefe(befund.hoehe >= 60, 'Zeilenhöhe mindestens 60 (Entwurf: 66), ist ' + befund.hoehe);
	if (befund.spur) {
		pruefe(befund.spur.h === 6, 'Balkenhöhe 6, ist ' + befund.spur.h);
	}

	console.log(fehler === 0 ? '\nBenutzerliste in Ordnung.' : '\n' + fehler + ' Abweichung(en).');
	await browser.close();
	process.exit(fehler === 0 ? 0 : 1);
})();
