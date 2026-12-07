/**
 * Sucht abgeschnittene Unterlängen — das „g", „j", „p", „q", „y".
 *
 * Der Fehler entsteht immer gleich: eine Zeilenhöhe, die nicht größer ist als
 * die Schrift selbst (`font: 600 19px/1 …`), zusammen mit einem Kasten, der
 * genau so hoch ist. Die Glyphen ragen dann unter die Grundlinie hinaus und
 * werden vom Kasten beschnitten. Auf dem Bildschirm sieht das aus wie ein
 * halbes „g".
 *
 * Gemeldet wird nur, was tatsächlich Unterlängen trägt — ein Kasten mit
 * „ABC" fällt nicht auf, auch wenn er zu eng wäre. Zusätzlich wird gemessen,
 * wie viele Pixel fehlen.
 *
 * Aufruf: OC_PASSWORD=… node tests/visual/pruefe-unterlaengen.js [pfad …]
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=… node tests/visual/pruefe-unterlaengen.js');
	process.exit(2);
}

const SEITEN = process.argv.slice(2).length ? process.argv.slice(2) : [
	'/index.php/apps/dashboard/',
	'/index.php/apps/files/',
	'/index.php/apps/files/?view=favorites',
	'/index.php/apps/files/?view=sharingin',
	'/index.php/apps/files/?view=sharingout',
	'/index.php/apps/files/?view=sharinglinks',
	'/index.php/apps/files/?view=trashbin',
	'/index.php/apps/market/',
	'/index.php/settings/personal',
	'/index.php/settings/personal?sectionid=security',
	'/index.php/settings/personal?sectionid=storage',
	'/index.php/settings/personal?sectionid=locale',
	'/index.php/settings/users',
	'/index.php/settings/admin',
];

/** Im Browser ausgeführt. */
function suche() {
	const UNTERLAENGEN = /[gjpqyßQ,;]/;
	const befunde = [];
	const gesehen = new Set();
	let geprueft = 0;

	document.querySelectorAll('body *').forEach((el) => {
		const s = getComputedStyle(el);
		if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) {
			return;
		}
		// Nur Elemente mit eigenem Text.
		const eigen = [...el.childNodes]
			.filter((k) => k.nodeType === 3)
			.map((k) => k.textContent)
			.join('')
			.trim();
		if (!eigen || !UNTERLAENGEN.test(eigen)) {
			return;
		}
		const r = el.getBoundingClientRect();
		if (r.width < 4 || r.height < 4) {
			return;
		}
		geprueft++;

		const schrift = parseFloat(s.fontSize);
		const zeile = parseFloat(s.lineHeight) || schrift;

		// Wie tief reichen die Unterlängen? Für die üblichen Schriften rund
		// 21 % der Schriftgröße unter die Grundlinie. Die Zeilenbox muss die
		// Schrift also um etwa ein Fünftel überragen, sonst steht die Glyphe
		// unten an.
		const noetig = schrift * 1.22;
		const zuEng = zeile + 0.5 < noetig;

		// Beschneidet der Kasten zusätzlich?
		const schneidet = (s.overflow !== 'visible' && s.overflowY !== 'visible')
			&& (el.scrollHeight - el.clientHeight > 0 || r.height + 0.5 < noetig);

		if (!zuEng && !schneidet) {
			return;
		}

		const wo = el.tagName.toLowerCase()
			+ (el.id ? '#' + el.id : '')
			+ (typeof el.className === 'string' && el.className
				? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
		const schluessel = wo + '|' + Math.round(schrift) + '|' + Math.round(zeile);
		if (gesehen.has(schluessel)) {
			return;
		}
		gesehen.add(schluessel);

		befunde.push({
			wo,
			text: eigen.slice(0, 32),
			schrift: Math.round(schrift * 10) / 10,
			zeile: Math.round(zeile * 10) / 10,
			fehlt: Math.round((noetig - zeile) * 10) / 10,
			kasten: Math.round(r.height),
			schneidet,
		});
	});

	return { befunde, geprueft };
}

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 1440, height: 900 } });

	await seite.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');

	let gesamt = 0;
	let gemessen = 0;
	const alle = new Map();

	for (const pfad of SEITEN) {
		await seite.goto(BASIS + pfad, { waitUntil: 'domcontentloaded' });
		await seite.waitForTimeout(2200);

		let ergebnis;
		try {
			ergebnis = await seite.evaluate(suche);
		} catch (e) {
			await seite.waitForTimeout(1500);
			ergebnis = await seite.evaluate(suche);
		}
		gemessen += ergebnis.geprueft;

		console.log('\n== ' + pfad);
		console.log('   ' + ergebnis.geprueft + ' Textstellen mit Unterlängen geprüft');
		if (!ergebnis.befunde.length) {
			console.log('   nichts abgeschnitten');
			continue;
		}
		ergebnis.befunde.forEach((b) => {
			gesamt++;
			const k = b.wo + ' ' + b.schrift + '/' + b.zeile;
			alle.set(k, (alle.get(k) || 0) + 1);
			console.log('   ENG  ' + b.wo
				+ '   Schrift ' + b.schrift + ' Zeile ' + b.zeile
				+ ' (fehlen ' + b.fehlt + ' px)'
				+ (b.schneidet ? ', Kasten schneidet' : '')
				+ '   „' + b.text + '"');
		});
	}

	console.log('\n' + gesamt + ' enge Stellen, ' + gemessen + ' Textstellen geprüft.');
	// "Nichts gefunden" zaehlt nur, wenn auch etwas gemessen wurde (C19):
	// allein die Startseite liefert weit ueber hundert Textstellen - bleibt
	// die Zahl darunter, hat der Lauf die Oberflaeche nicht gesehen.
	if (gemessen < 100) {
		console.log('ZU WENIG GEMESSEN (' + gemessen + ' < 100) - Lauf ungültig.');
		await browser.close();
		process.exit(1);
	}
	if (alle.size) {
		console.log('\nNach Regel gebündelt:');
		[...alle.entries()].sort((a, b) => b[1] - a[1])
			.forEach(([k, n]) => console.log('   ' + n + '×  ' + k));
	}

	await browser.close();
	process.exit(gesamt ? 1 : 0);
})();
