'use strict';
/**
 * Die Geteilt-Marke: grüner Chip mit Punkt, immer sichtbar, nichts springt.
 */
const { chromium } = require('playwright');
const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1920, height: 1000 } });
	s.setDefaultTimeout(180000); s.setDefaultNavigationTimeout(180000);
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', process.env.OC_PASSWORD); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');
	await s.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await s.waitForSelector('#fileList tr[data-file="geteilt-probe.txt"]', { timeout: 120000 });
	// Der Zustand haengt am Chip beim Namen, nicht mehr an der Aktion rechts.
	const wahl = '#fileList tr[data-file="geteilt-probe.txt"] .oco-status-chip';
	await s.waitForSelector(wahl, { timeout: 120000 });
	const ergebnisse = [];
	const pruefe = (name, wahr, zusatz) => {
		ergebnisse.push(!!wahr);
		console.log((wahr ? '  ok   ' : '  FEHL ') + name + (zusatz ? '   (' + zusatz + ')' : ''));
	};

	// 1. Ohne Maus: sichtbar, grün, mit Punkt, Text bleibt in der Box.
	const ruhe = await s.evaluate((w) => {
		const e = document.querySelector(w);
		const st = getComputedStyle(e);
		const vor = getComputedStyle(e, '::before');
		const r = e.getBoundingClientRect();
		// Läuft der Text aus der Box? scrollWidth > clientWidth hieße ja.
		return { opacity: st.opacity, bg: st.backgroundColor, radius: st.borderRadius,
			punkt: vor.width + '/' + vor.borderRadius, breite: Math.round(r.width),
			ueberlauf: e.scrollWidth > e.clientWidth + 1 };
	}, wahl);
	pruefe('immer sichtbar', ruhe.opacity === '1', 'opacity ' + ruhe.opacity);
	pruefe('grüner Grund', ruhe.bg !== 'rgba(0, 0, 0, 0)', ruhe.bg);
	pruefe('Pillenform', parseFloat(ruhe.radius) > 8, ruhe.radius);
	pruefe('Punkt vorhanden', ruhe.punkt.indexOf('7px/50%') === 0, ruhe.punkt);
	pruefe('Text bleibt in der Box', !ruhe.ueberlauf, 'Breite ' + ruhe.breite);

	// 2. Unter der Maus: Lage stabil über 5 Sekunden.
	const el = await s.$(wahl);
	const box = await el.boundingBox();
	await s.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	const lagen = await s.evaluate(async (w) => {
		const e = document.querySelector(w);
		const l = new Set();
		for (let i = 0; i < 25; i++) {
			const r = e.getBoundingClientRect();
			l.add(Math.round(r.left) + ',' + Math.round(r.width));
			await new Promise((f) => setTimeout(f, 200));
		}
		return [...l];
	}, wahl);
	pruefe('Lage stabil unter der Maus', lagen.length === 1, lagen.join(' | '));

	// 2b. Die Aktion rechts darf ihren Text nicht mehr auslaufen lassen.
	const aktion = await s.evaluate(() => {
		const a = document.querySelector('#fileList tr[data-file="geteilt-probe.txt"] .action-share');
		const t = a ? a.querySelector(':scope > span:not(.icon)') : null;
		if (!a) { return { fehlt: true }; }
		const rA = a.getBoundingClientRect();
		const rT = t ? t.getBoundingClientRect() : { width: 0 };
		return { aktionsBreite: Math.round(rA.width), textBreite: Math.round(rT.width) };
	});
	pruefe('Aktionstext nur fuers Ohr', !aktion.fehlt && aktion.textBreite <= 1 && aktion.aktionsBreite <= 28, JSON.stringify(aktion));

	// 3. Auch in der Ansicht "Von Dir geteilt".
	await s.goto(BASIS + '/index.php/apps/files/?view=sharingout', { waitUntil: 'domcontentloaded' });
	// Der Chip kommt asynchron aus counters.js - auf IHN warten, nicht auf
	// die Zeile. Wer zu frueh misst, meldet einen Fehler, den es nicht gibt.
	await s.waitForSelector('.oco-status-chip', { timeout: 120000 }).catch(() => {});
	const dort = await s.evaluate(() => {
		const e = document.querySelector('.oco-status-chip');
		if (!e) { return { fehlt: true }; }
		const st = getComputedStyle(e);
		return { opacity: st.opacity, bg: st.backgroundColor };
	});
	pruefe('gilt auch in Von-Dir-geteilt', !dort.fehlt && dort.opacity === '1' && dort.bg !== 'rgba(0, 0, 0, 0)', JSON.stringify(dort));

	await s.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await s.waitForSelector('#fileList tr[data-file="geteilt-probe.txt"]', { timeout: 120000 });
	await s.screenshot({ path: 'tests/visual/bilder/geteilt-chip.png', clip: { x: 250, y: 140, width: 1400, height: 360 } });
	const ok = ergebnisse.every(Boolean);
	console.log(ok ? 'BESTANDEN' : 'DURCHGEFALLEN');
	await b.close();
	process.exit(ok ? 0 : 1);
})();
