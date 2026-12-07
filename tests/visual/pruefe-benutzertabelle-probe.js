/**
 * Probe: was macht die Benutzertabelle so breit, und was bringt jede
 * einzelne Gegenmaßnahme?
 *
 * Gemessen wird stufenweise; jede Stufe kommt zur vorigen hinzu. Damit steht
 * hinter jeder Vermutung eine Zahl statt eines Gefühls.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
'use strict';
const { chromium } = require('playwright');
const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const PASSWORT = process.env.OC_PASSWORD || 'Redesign-2026!';
const BREITE = parseInt(process.env.OC_VIEWPORT || '1440', 10);

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: BREITE, height: 1000 } });
	seite.setDefaultTimeout(180000);
	seite.setDefaultNavigationTimeout(180000);
	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', 'admin');
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');
	await seite.goto(BASIS + '/index.php/settings/users', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#userlist tbody tr:nth-child(2)', { timeout: 180000 });
	await seite.waitForTimeout(1500);

	const ergebnis = await seite.evaluate(() => {
		const tab = document.getElementById('userlist');
		const steuer = document.getElementById('controls');
		const inhalt = document.getElementById('app-content');
		const raus = [];
		const blatt = document.createElement('style');
		document.head.appendChild(blatt);
		let regeln = '';
		const stufe = (name, css) => {
			regeln += css || '';
			blatt.textContent = regeln;
			raus.push({
				name,
				tabelle: Math.round(tab.getBoundingClientRect().width),
				steuer: Math.round(steuer.getBoundingClientRect().width),
				ueberlauf: inhalt.scrollWidth - inhalt.clientWidth
			});
		};
		stufe('unverändert', '');
		stufe('#controls-Breite zurückgesetzt',
			'#body-settings #controls { width: auto !important; min-width: 0 !important; }'
			+ '#body-settings #newuser { flex-wrap: wrap; }');
		stufe('+ Zellenpolster 18 -> 10',
			'#body-settings.oco-shell #userlist thead th, #body-settings.oco-shell #userlist tbody td'
			+ ' { padding-left: 10px !important; padding-right: 10px !important; }');
		stufe('+ Gruppenknopf max 130',
			'#userlist td.groups .groupsListContainer, #userlist td.subadmins .groupsListContainer'
			+ ' { max-width: 130px !important; overflow: hidden !important; }');
		stufe('+ quota-Auswahl 10em -> 100px',
			'#userlist select.quota-user { width: 100px !important; }');
		stufe('+ Namensspalten max 150',
			'#userlist th.name, #userlist td.displayName { max-width: 150px !important; }');
		const spalten = [...tab.querySelectorAll('thead th')].map((th) => (th.id || th.className.trim().split(' ')[0] || '?')
			+ '=' + Math.round(th.getBoundingClientRect().width));
		blatt.remove();
		return { raus, verfuegbar: inhalt.clientWidth, spalten };
	});
	console.log('Viewport ' + BREITE + ' | #app-content clientWidth=' + ergebnis.verfuegbar);
	ergebnis.raus.forEach((s) => console.log('  ' + s.name.padEnd(34)
		+ 'Tabelle=' + String(s.tabelle).padStart(5)
		+ '  #controls=' + String(s.steuer).padStart(5)
		+ '  Überlauf=' + String(s.ueberlauf).padStart(5)));
	console.log('Spalten am Ende: ' + ergebnis.spalten.join(' '));
	await browser.close();
})();
