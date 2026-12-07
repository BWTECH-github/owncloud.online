'use strict';
const { chromium } = require('playwright');
const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 900 } });
	s.setDefaultTimeout(120000); s.setDefaultNavigationTimeout(120000);
	const fehler = [];
	s.on('pageerror', (e) => fehler.push('JS: ' + e.message));
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', process.env.OC_PASSWORD); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');

	// 1. Jede Schalterzeile muss eine sichtbare Spur haben und rechts sitzen.
	await s.goto(BASIS + '/index.php/settings/admin?sectionid=sharing', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(2500);
	const geometrie = await s.evaluate(() => {
		const zeilen = [...document.querySelectorAll('.section > p > input[type=checkbox].checkbox + label')]
			.filter((l) => l.offsetParent !== null);
		let ohneSpur = 0, zuNiedrig = 0;
		zeilen.forEach((l) => {
			const vor = getComputedStyle(l, '::before');
			const breite = parseFloat(vor.width);
			if (!breite || breite < 30) { ohneSpur += 1; }
			const zeile = l.getBoundingClientRect();
			if (zeile.height < 40) { zuNiedrig += 1; }
		});
		// Der Zaehler "nichtRechts" ist ersatzlos entfallen. Er zaehlte
		// marginLeft < 1 als Fehlschlag - seit B9b traegt die Spur bewusst
		// margin-left 0 und folgt dem Text, statt ans Zeilenende geschoben zu
		// werden. Der Zaehler meldete deshalb 32 von 32 und las sich wie ein
		// Fehlschlag, obwohl er nie in "ok" einging.
		return { geprueft: zeilen.length, ohneSpur, zuNiedrig };
	});
	console.log('Freigabe: ' + JSON.stringify(geometrie));

	// 2. Ein Schalter muss weiterhin speichern.
	const wert = () => s.evaluate(() => document.getElementById('allowResharing').checked);
	// Erst klicken, wenn das Skript des Kerns seinen Handler gebunden hat.
	// Auf dem eingebauten Server dauert das deutlich länger als das
	// Laden des Markups; ein früher Klick verpufft und der Test misst
	// „nicht gespeichert", obwohl nur zu früh geklickt wurde.
	await s.waitForFunction(() => window.OC && window.OC.AppConfig
		&& window.jQuery && window.jQuery._data
		&& (window.jQuery._data(document.getElementById('allowResharing'), 'events') || {}).change);
	const vorher = await wert();
	// Auf die Antwort des Servers warten, nicht auf eine Frist: das Speichern
	// dauert auf dem eingebauten Server regelmäßig länger als drei Sekunden.
	// Wer vorher neu lädt, misst „nicht gespeichert", obwohl nur zu früh
	// gemessen wurde - und hinterlässt die Einstellung im Zwischenzustand.
	await Promise.all([
		s.waitForResponse((r) => ['POST', 'PUT'].indexOf(r.request().method()) >= 0
			&& r.url().indexOf('config') > 0),
		s.click('label[for="allowResharing"]'),
	]);
	await s.reload({ waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(2500);
	const nachher = await wert();
	await s.waitForFunction(() => window.jQuery && window.jQuery._data
		&& (window.jQuery._data(document.getElementById('allowResharing'), 'events') || {}).change);
	await Promise.all([
		s.waitForResponse((r) => ['POST', 'PUT'].indexOf(r.request().method()) >= 0
			&& r.url().indexOf('config') > 0),
		s.click('label[for="allowResharing"]'),
	]);
	await s.reload({ waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(2500);
	const zurueck = await wert();
	console.log('„Weiterverteilen erlauben": ' + vorher + ' -> ' + nachher + ' -> ' + zurueck);

	// 3. Zwei-Faktor: das Kästchen muss sichtbar sein.
	await s.goto(BASIS + '/index.php/settings/admin?sectionid=security', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(2500);
	const zweiFaktor = await s.evaluate(() => {
		const l = document.querySelector('label[for="enforce_2fa"]');
		if (!l) { return 'FEHLT'; }
		const vor = getComputedStyle(l, '::before');
		return { spurBreite: vor.width, zeilenhoehe: Math.round(l.getBoundingClientRect().height) };
	});
	console.log('Zwei-Faktor: ' + JSON.stringify(zweiFaktor));

	if (fehler.length) { console.log('FEHLER: ' + fehler.join(' | ')); }
	// Gesammelte Seitenfehler zaehlen mit (C18) - sonst besteht der Lauf,
	// waehrend die Seite unter ihm zusammenbricht.
	const ok = geometrie.geprueft > 10 && !geometrie.ohneSpur && !geometrie.zuNiedrig
		&& vorher !== nachher && zurueck === vorher
		&& zweiFaktor !== 'FEHLT' && parseFloat(zweiFaktor.spurBreite) >= 30
		&& !fehler.length;
	console.log(ok ? 'BESTANDEN' : 'DURCHGEFALLEN');
	await b.close();
	process.exit(ok ? 0 : 1);
})();
