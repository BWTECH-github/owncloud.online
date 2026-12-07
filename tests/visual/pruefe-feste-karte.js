'use strict';
/**
 * Die feste Karten-Ansicht der Dateilisten:
 * Kopf und Spaltenköpfe kleben, die Karte reicht bis unten, das Detailpanel
 * bleibt beim Klick auf eine tief gerollte Datei im Bild, und das Nachladen
 * rollt weiterhin über #app-content (Roll-Container unverändert).
 */
const { chromium } = require('playwright');
const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1920, height: 900 } });
	s.setDefaultTimeout(180000); s.setDefaultNavigationTimeout(180000);
	const ergebnisse = [];
	const pruefe = (name, wahr, zusatz) => {
		ergebnisse.push(!!wahr);
		console.log((wahr ? '  ok   ' : '  FEHL ') + name + (zusatz ? '   (' + zusatz + ')' : ''));
	};
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', process.env.OC_PASSWORD); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');
	await s.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await s.waitForSelector('#fileList tr[data-file]', { timeout: 120000 });

	// 1. In der KARTE rollen (tbody): Kopfzeile und Spaltenköpfe stehen
	// fest, und - entscheidend - KEINE Zeile erscheint oberhalb des
	// Spaltenkopfs (der Fehler aus Bild 3 der Sichtung).
	const vorher = await s.evaluate(() => document.querySelectorAll('#fileList tr[data-file]').length);
	await s.evaluate(() => { const t = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)"); t.scrollTop = t.scrollHeight; });
	await s.waitForTimeout(2500);
	const geklebt = await s.evaluate(() => {
		// Der sichtbare Kartenkopf ist .oco-list-head (Name der Ansicht und
		// Zaehler); #controls ist der ausgelagerte Kern-Kopf und steht
		// ausserhalb des Rollbereichs.
		const kopf = document.querySelector('.oco-list-head') || document.querySelector('#controls');
		const th = document.querySelector('#filestable thead th');
		const kr = kopf.getBoundingClientRect();
		const tr = th.getBoundingClientRect();
		const thUnten = tr.bottom;
		// Nicht die Geometrie fragen, sondern den obersten Treffer: Zeilen
		// mit negativem y sind der weggerollte Bestand IM tbody - dort
		// abgeschnitten und unsichtbar. Sichtbar obenauf laege eine Zeile
		// nur, wenn elementFromPoint ueber dem Spaltenkopf eine traefe.
		const probeY = Math.max(2, tr.top - 12);
		const oben = document.elementFromPoint(tr.left + 200, probeY);
		const zeileDrueber = !!(oben && oben.closest && oben.closest('#fileList tr[data-file]'));
		const seiteRollt = document.documentElement.scrollHeight > document.documentElement.clientHeight;
		const appContent = document.getElementById('app-content');
		return { kopfOben: Math.round(kr.top), thOben: Math.round(tr.top),
			zeileOberhalbDesKopfs: zeileDrueber, seiteRollt,
			appContentRollt: appContent.scrollHeight > appContent.clientHeight + 2,
			imBild: kr.top >= 0 && kr.top < 200 && tr.top >= kr.bottom - 4 };
	});
	pruefe('Kopf und Spaltenköpfe stehen fest', geklebt.imBild, JSON.stringify(geklebt));
	pruefe('keine Zeile oberhalb des Spaltenkopfs', !geklebt.zeileOberhalbDesKopfs);
	pruefe('weder Seite noch #app-content rollen', !geklebt.seiteRollt && !geklebt.appContentRollt);

	// 1b. Nachladen: die Instanz hat weit mehr als 20 Dateien - nach dem
	// Rollen im tbody muessen weitere Zeilen erscheinen.
	const nachher = await s.evaluate(() => document.querySelectorAll('#fileList tr[data-file]').length);
	pruefe('Nachladen im neuen Rollbereich', nachher > vorher, vorher + ' -> ' + nachher + ' Zeilen');

	// 2. Klick auf die LETZTE Zeile (Details ueber das Zeilenmenue): das
	// Detailpanel muss im Fenster stehen, obwohl die Liste tief gerollt ist.
	const letzte = s.locator('#fileList tr[data-file]').last();
	await letzte.locator('.action-menu').click({ timeout: 30000 });
	await s.waitForSelector('#fileList .popovermenu.open a[data-action="Details"], .popovermenu.open .action-details', { timeout: 30000 });
	await s.click('#fileList .popovermenu.open a[data-action="Details"], .popovermenu.open .action-details');
	await s.waitForSelector('#app-sidebar:not(.disappear)', { timeout: 60000 }).catch(() => {});
	const panel = await s.evaluate(() => {
		const p = document.getElementById('app-sidebar');
		if (!p || p.classList.contains('disappear')) { return { offen: false }; }
		const r = p.getBoundingClientRect();
		return { offen: true, oben: Math.round(r.top), sichtbar: r.top >= 0 && r.top < window.innerHeight / 2
			&& r.bottom > window.innerHeight / 2 };
	});
	pruefe('Detailpanel im Bild trotz gerollter Liste', panel.offen && panel.sichtbar, JSON.stringify(panel));

	// 3. Karte reicht bis unten - auch in einer Ansicht mit wenigen Zeilen.
	await s.goto(BASIS + '/index.php/apps/files/?view=favorites', { waitUntil: 'domcontentloaded' });
	await s.waitForSelector('#app-content .files-filestable, #filestable', { timeout: 120000 }).catch(() => {});
	await s.waitForTimeout(2500);
	const karte = await s.evaluate(() => {
		const c = document.getElementById('app-content');
		const sichtbarer = [...c.querySelectorAll(":scope > div[id^='app-content-']")]
			.find((e) => !e.classList.contains('hidden'));
		if (!sichtbarer) { return { fehlt: true }; }
		const r = sichtbarer.getBoundingClientRect();
		const st = getComputedStyle(sichtbarer);
		return { unten: Math.round(r.bottom), fenster: window.innerHeight,
			reichtBisUnten: r.bottom >= window.innerHeight - 40,
			grund: st.backgroundColor.slice(0, 20) };
	});
	pruefe('Karte reicht bis unten (Favoriten, wenige Zeilen)', !karte.fehlt && karte.reichtBisUnten
		&& karte.grund === 'rgb(255, 255, 255)', JSON.stringify(karte));

	// 4. Der Rollbereich ist der tbody der Karte.
	await s.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await s.waitForSelector('#fileList tr[data-file]', { timeout: 120000 });
	const roller = await s.evaluate(() => {
		const t = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
		return { tbodyRollt: t.scrollHeight > t.clientHeight + 2,
			seiteRollt: document.documentElement.scrollHeight > document.documentElement.clientHeight };
	});
	pruefe('die Karte selbst ist der Rollbereich', roller.tbodyRollt && !roller.seiteRollt, JSON.stringify(roller));

	await s.screenshot({ path: 'tests/visual/bilder/feste-karte.png' });
	const ok = ergebnisse.every(Boolean);
	console.log(ok ? 'BESTANDEN' : 'DURCHGEFALLEN');
	await b.close();
	process.exit(ok ? 0 : 1);
})();
