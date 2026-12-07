'use strict';
/**
 * Kopftext und Zellentext müssen in jeder Ansicht fluchten.
 *
 * Vorgeschichte: die feste Karten-Ansicht hatte den Tabellenkopf vom Rumpf
 * getrennt (thead/tbody als eigene Blöcke). Der Browser rechnet die
 * Spaltenbreiten dann getrennt — gemessen bis 44 px Versatz im Papierkorb,
 * in den Geteilt-Ansichten lief das Kopfraster ganz aus dem Zeilenraster.
 * Seitdem bleibt die Tabelle eine Tabelle und der Kopf klebt nur.
 */
const { chromium } = require('playwright');
const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const TOLERANZ = 3;

const ANSICHTEN = [
	['Alle Dateien', '/index.php/apps/files/'],
	['Favoriten', '/index.php/apps/files/?view=favorites'],
	['Mit dir geteilt', '/index.php/apps/files/?view=sharingin'],
	['Von dir geteilt', '/index.php/apps/files/?view=sharingout'],
	['Über Link geteilt', '/index.php/apps/files/?view=sharinglinks'],
	['Papierkorb', '/index.php/apps/files/?view=trashbin'],
];

(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1600, height: 900 } });
	s.setDefaultTimeout(180000); s.setDefaultNavigationTimeout(180000);
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', process.env.OC_PASSWORD); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');

	let maengel = 0;
	let gemessen = 0;
	for (const [name, url] of ANSICHTEN) {
		await s.goto(BASIS + url, { waitUntil: 'domcontentloaded' });
		// Auf Zeilen warten; leere Ansichten überspringen wir sichtbar.
		// Es gibt MEHRERE Tabellen im Baum (je Ansicht eine); gewartet wird
		// auf eine Zeile im sichtbaren Behaelter.
		const da = await s.waitForSelector("#app-content > div[id^='app-content-']:not(.hidden) table tbody tr td", { timeout: 60000 })
			.then(() => true).catch(() => false);
		if (!da) { console.log(name.padEnd(20) + 'keine Zeilen — übersprungen'); continue; }
		await s.waitForTimeout(1200);
		const m = await s.evaluate(() => {
			// Dieselbe Falle wie oben: die sichtbare Tabelle steht im
			// sichtbaren Behaelter, getElementById liefert die erste im Baum.
			const beh = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
			const tab = beh ? beh.querySelector('table') : null;
			if (!tab) { return { leer: true }; }
			const kopfZellen = [...tab.querySelectorAll('thead th')].filter((t) => t.offsetParent !== null);
			const ersteZeile = [...tab.querySelectorAll('tbody tr')].find((z) => z.offsetParent !== null
				&& !z.classList.contains('summary'));
			if (!ersteZeile) { return { leer: true }; }
			const zellen = [...ersteZeile.children].filter((t) => t.offsetParent !== null);
			const raus = [];
			// Spaltenraster: linke Kanten von Kopf und Zelle müssen gleich sein.
			const n = Math.min(kopfZellen.length, zellen.length);
			for (let i = 0; i < n; i++) {
				const k = kopfZellen[i].getBoundingClientRect();
				const z = zellen[i].getBoundingClientRect();
				raus.push({ spalte: (kopfZellen[i].textContent || '').replace(/\s+/g, ' ').trim().slice(0, 16) || ('#' + i),
					kopfLinks: Math.round(k.left * 10) / 10, zelleLinks: Math.round(z.left * 10) / 10,
					versatz: Math.round(Math.abs(k.left - z.left) * 10) / 10 });
			}
			return { spalten: raus, kopfZahl: kopfZellen.length, zellZahl: zellen.length };
		});
		if (m.leer) { console.log(name.padEnd(20) + 'keine sichtbare Zeile'); continue; }
		gemessen += 1;
		const schlecht = m.spalten.filter((x) => x.versatz > TOLERANZ);
		maengel += schlecht.length;
		// Ein Kopfraster mit mehr Spalten als die Zeile Zellen hat ist selbst ein Mangel.
		const rasterBruch = m.kopfZahl !== m.zellZahl;
		if (rasterBruch) { maengel += 1; }
		console.log(name.padEnd(20) + m.kopfZahl + ' Köpfe / ' + m.zellZahl + ' Zellen'
			+ (schlecht.length ? '   VERSATZ: ' + schlecht.map((x) => x.spalte + ' ' + x.versatz + 'px').join(', ') : '   alle bündig')
			+ (rasterBruch ? '   RASTERBRUCH' : ''));
	}
	console.log('\n' + gemessen + ' Ansichten gemessen, ' + maengel + ' Mängel');
	const ok = gemessen >= 4 && maengel === 0;
	console.log(ok ? 'BESTANDEN' : 'DURCHGEFALLEN');
	await b.close();
	process.exit(ok ? 0 : 1);
})();
