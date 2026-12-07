/**
 * Startseite: Kacheln ohne Vorschau (Plakette, Office als <img>, Kontrastmodus)
 * und der Sprung in die Dateiliste mit sichtbarer, tastaturfester Markierung.
 * Sichtbarer Browser, weil Fokus und Hover echt sein muessen.
 *
 *   OC_PASSWORD=... node tests/visual/start-sprung.js
 */
const { chromium } = require('playwright');
const BASIS = process.env.OC_BASIS || 'http://127.0.0.1:18130';
const AUS = process.env.AUS || '.';
let fehler = 0;
function pruefe(name, ok, info) {
	console.log((ok ? 'PASS ' : 'FAIL ') + name + (info !== undefined ? '  ' + JSON.stringify(info) : ''));
	if (!ok) { fehler++; }
}
(async () => {
	const browser = await chromium.launch({ headless: false });
	const seite = await browser.newPage({ viewport: { width: 1500, height: 850 } });
	seite.setDefaultTimeout(30000);
	const jsFehler = [];
	seite.on('pageerror', (e) => jsFehler.push(e.message.slice(0, 160)));
	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', 'admin');
	await seite.fill('#password', process.env.OC_PASSWORD);
	await seite.click('#submit');
	await seite.waitForSelector('#oco-sidebar, #app-navigation');

	await seite.goto(BASIS + '/index.php/apps/dashboard/', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('.oco-dash-card');
	await seite.waitForTimeout(2500);
	const v = await seite.evaluate(() => (document.querySelector('link[href*="owncloud-online-shell.min.css"]') || {}).href || '');
	console.log('v-Hash jetzt: ' + v.replace(/.*\?v=/, ''));
	const lesen = () => seite.evaluate(() => [...document.querySelectorAll('.oco-dash-card')].map((k) => {
		const g = k.querySelector('.oco-dash-card-glyph');
		const vor = g ? getComputedStyle(g, '::before') : null;
		const img = g ? g.querySelector('img') : null;
		return { name: k.querySelector('.oco-dash-card-name').textContent.trim(), mime: k.dataset.mime, vorschau: k.querySelector('.oco-dash-card-preview').classList.contains('oco-has-preview'), glyphKlasse: g ? g.className : null, glyphSichtbar: g ? getComputedStyle(g).display !== 'none' : null, maske: vor ? (vor.maskImage || vor.webkitMaskImage || '').slice(0, 60) : null, farbe: vor ? vor.backgroundColor : null, vorInhalt: vor ? vor.content : null, img: img ? { w: img.getBoundingClientRect().width, src: img.getAttribute('src').replace(/.*\//, '') } : null, rand: g ? getComputedStyle(g).borderTopWidth : null };
	}));
	const karten = await lesen();
	console.log(JSON.stringify(karten, null, 1));
	const text = karten.filter((k) => !/^image\//.test(k.mime) && !k.img);
	pruefe('Nicht-Bilder: Plakette sichtbar, Maske gesetzt, Kategoriefarbe', text.length > 0 && text.every((k) => k.glyphSichtbar && /url\(/.test(k.maske) && k.farbe !== 'rgba(0, 0, 0, 0)' && !k.vorschau));
	const office = karten.filter((k) => /officedocument|msword|opendocument/.test(k.mime));
	pruefe('Office: Symbol als <img> auf der Plakette, kein ::before', office.length > 0 && office.every((k) => k.img && k.img.w === 24 && /x-office/.test(k.img.src) && k.vorInhalt === 'none'), office.map((k) => [k.name, k.img, k.vorInhalt]));
	const bilder = karten.filter((k) => /^image\//.test(k.mime));
	pruefe('Bilder: Vorschau statt Plakette', bilder.every((k) => k.vorschau && !k.glyphSichtbar), bilder.map((k) => k.name));
	await seite.screenshot({ path: AUS + '/start-kacheln.png', clip: { x: 250, y: 60, width: 950, height: 220 } });

	// Kontrastmodus: Zeichen und Plakette bleiben sichtbar
	await seite.emulateMedia({ forcedColors: 'active' });
	await seite.waitForTimeout(400);
	const fc = await lesen();
	// Der Rand kommt als Gerätepixel zurück (0,67 px bei 150 %) - nur "vorhanden" zählt.
	pruefe('forced-colors: Zeichenfarbe erzwungen (nicht Canvas-weiss), Plakette mit Rand', fc.filter((k) => !k.img && !k.vorschau).every((k) => k.farbe !== 'rgb(255, 255, 255)' && k.farbe !== 'rgba(0, 0, 0, 0)' && parseFloat(k.rand) > 0), fc.filter((k) => !k.img && !k.vorschau).map((k) => [k.name, k.farbe, k.rand]));
	await seite.screenshot({ path: AUS + '/start-kacheln-kontrast.png', clip: { x: 250, y: 60, width: 950, height: 220 } });
	await seite.emulateMedia({ forcedColors: 'none' });

	// Sprung: Zeiger bleibt auf der Kartenposition stehen
	const karte = seite.locator('.oco-dash-card').nth(2);
	const name = (await karte.locator('.oco-dash-card-name').textContent()).trim();
	await karte.click();
	await seite.waitForSelector('#fileList tr', { timeout: 20000 });
	await seite.waitForTimeout(2500);
	const m = await seite.evaluate(() => {
		const tr = document.querySelector('#fileList tr.searchresult');
		if (!tr) { return null; }
		const td = tr.querySelector('td:first-child');
		return { datei: tr.getAttribute('data-file'), bg: getComputedStyle(tr).backgroundColor, balken: getComputedStyle(td).boxShadow.slice(0, 60), fokus: document.activeElement === tr, tabindex: tr.getAttribute('tabindex') };
	});
	pruefe('Zeile markiert (kräftiges Teal + Balken teal-deep), Fokus auf der Zeile', !!(m && m.datei === name && m.bg === 'rgb(207, 247, 238)' && /rgb\(0, 88, 74\).*inset/.test(m.balken) && m.fokus && m.tabindex === '-1'), m);
	await seite.screenshot({ path: AUS + '/sprung-markiert.png' });
	// Tastatur: Tab nimmt die Markierung NICHT weg, Fokus geht in die Zeile
	await seite.keyboard.press('Tab');
	await seite.waitForTimeout(300);
	const nachTab = await seite.evaluate(() => { const tr = document.querySelector('#fileList tr.searchresult'); const a = document.activeElement; return { markiert: !!tr, fokusInZeile: !!(tr && tr.contains(a)), fokus: a ? (a.tagName + (a.className ? '.' + String(a.className).split(' ')[0] : '')) : null }; });
	pruefe('Tab: Markierung bleibt, Fokus wandert in die Zeile', nachTab.markiert && nachTab.fokusInZeile, nachTab);
	// Maus: über die Zeile und wieder weg
	const box = await seite.locator('#fileList tr.searchresult').boundingBox();
	await seite.mouse.move(box.x + 200, box.y + box.height / 2, { steps: 5 });
	await seite.waitForTimeout(300);
	const nochDa = await seite.evaluate(() => !!document.querySelector('#fileList tr.searchresult'));
	await seite.mouse.move(box.x + 200, box.y + box.height * 2, { steps: 5 });
	await seite.waitForTimeout(300);
	const weg = await seite.evaluate(() => !document.querySelector('#fileList tr.searchresult'));
	pruefe('Markierung bleibt beim Darüberfahren, geht beim Verlassen', nochDa && weg, { nochDa, weg });
	// Detailleiste: .highlighted bleibt leise (kein Balken)
	await seite.goto(BASIS + '/index.php/apps/files/?dir=%2F', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#fileList tr');
	await seite.waitForTimeout(800);
	const zeile = seite.locator('#fileList tr[data-file="ffx5.txt"] td.filesize');
	await zeile.click();
	await seite.waitForTimeout(800);
	const hl = await seite.evaluate(() => { const tr = document.querySelector('#fileList tr.highlighted'); return tr ? { datei: tr.getAttribute('data-file'), bg: getComputedStyle(tr).backgroundColor, balken: getComputedStyle(tr.querySelector('td:first-child')).boxShadow } : null; });
	pruefe('Detailleiste offen: leise Fläche, kein Balken', !!(hl && hl.bg === 'rgb(242, 252, 249)' && hl.balken === 'none'), hl);

	pruefe('Keine JS-Fehler', jsFehler.length === 0, jsFehler);
	await browser.close();
	console.log(fehler === 0 ? 'ALLES PASS' : fehler + ' FEHLER');
})().catch((e) => { console.error('FEHLER', e.message); process.exit(1); });
