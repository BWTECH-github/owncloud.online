/**
 * Das Kreuz am Tag-Chip - mit ZWEI Geraetepunkten je Pixel.
 *
 * Genau daran hing der Fehler: select2 tauscht ab Faktor 1,5 die Bildquelle
 * per !important gegen sein Doppel-Sprite. Auf einem gewoehnlichen Schirm
 * (Faktor 1) sah alles richtig aus, auf jedem Laptop lag statt des Kreuzes
 * ein leerer Sprite-Ausschnitt. Deshalb misst dieses Skript mit
 * deviceScaleFactor 2.
 *
 *   OC_PASSWORD=... [OC_BASIS=http://172.16.17.252] node tests/visual/tag-kreuz.js
 */
const { chromium } = require('playwright');
const BASIS = process.env.OC_BASIS || 'http://127.0.0.1:18130';
const PW = process.env.OC_PASSWORD;
const AUS = process.env.AUS || '.';
const NAME = process.env.NAME || 'lokal';
(async () => {
	const browser = await chromium.launch({ headless: true });
	const seite = await browser.newPage({ viewport: { width: 1500, height: 900 }, deviceScaleFactor: 2 });
	seite.setDefaultTimeout(30000);
	const netz = [];
	seite.on('response', (r) => { if (/close\.svg|\.svg/.test(r.url())) netz.push(r.status() + ' ' + r.url().replace(BASIS, '').slice(0, 70)); });
	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', 'admin'); await seite.fill('#password', PW); await seite.click('#submit');
	await seite.waitForSelector('#oco-sidebar, #app-navigation');
	// Datei + zwei Tags per DAV sicherstellen
	const fid = await seite.evaluate(async ([u, pw]) => {
		const kopf = { Authorization: 'Basic ' + btoa('admin:' + pw) };
		await fetch(u + '/remote.php/dav/files/admin/_tagprobe.txt', { method: 'PUT', headers: kopf, body: 'probe' });
		const p = await fetch(u + '/remote.php/dav/files/admin/_tagprobe.txt', { method: 'PROPFIND', headers: Object.assign({ Depth: '0', 'Content-Type': 'application/xml' }, kopf), body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><oc:fileid/></d:prop></d:propfind>' });
		const t = await p.text();
		const id = (t.match(/<oc:fileid>(\d+)<\/oc:fileid>/) || [])[1];
		for (const name of ['pw_testtag', 'test']) {
			await fetch(u + '/remote.php/dav/systemtags/', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, kopf), body: JSON.stringify({ name, userVisible: true, userAssignable: true }) });
		}
		const l = await fetch(u + '/remote.php/dav/systemtags/', { method: 'PROPFIND', headers: Object.assign({ Depth: '1', 'Content-Type': 'application/xml' }, kopf), body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><oc:id/><oc:display-name/></d:prop></d:propfind>' });
		const lt = await l.text();
		const ids = [];
		lt.replace(/<oc:id>(\d+)<\/oc:id>\s*<oc:display-name>(pw_testtag|test)<\/oc:display-name>/g, (m, tid) => { ids.push(tid); return m; });
		for (const tid of ids) { await fetch(u + '/remote.php/dav/systemtags-relations/files/' + id + '/' + tid, { method: 'PUT', headers: kopf }); }
		return { id, tags: ids };
	}, [BASIS, PW]);
	console.log('Datei/Tags: ' + JSON.stringify(fid));
	await seite.goto(BASIS + '/index.php/apps/files/?dir=%2F', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#fileList tr[data-file="_tagprobe.txt"]');
	await seite.click('#fileList tr[data-file="_tagprobe.txt"] .action-menu');
	await seite.waitForTimeout(400);
	await seite.locator('.fileActionsMenu a:visible').filter({ hasText: /Details/ }).first().click();
	await seite.waitForSelector('#app-sidebar .tabHeaders');
	await seite.waitForTimeout(600);
	if (await seite.locator('#app-sidebar .oco-segment-more-button').count()) { await seite.click('#app-sidebar .oco-segment-more-button'); await seite.waitForTimeout(300); }
	await seite.evaluate(() => { const a = document.querySelector('#app-sidebar .tabHeader[data-tabid="systemTagsTabView"] a'); if (a) a.click(); });
	await seite.waitForSelector('#app-sidebar .systemtags-select2-container .select2-search-choice', { timeout: 20000 });
	await seite.waitForTimeout(1200);
	const d = await seite.evaluate(() => {
		const k = document.querySelector('#app-sidebar .systemtags-select2-container .select2-search-choice-close');
		if (!k) return { fehlt: true };
		const cs = getComputedStyle(k);
		const r = k.getBoundingClientRect();
		const chip = k.closest('.select2-search-choice').getBoundingClientRect();
		return { display: cs.display, pos: cs.position, w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y), bild: cs.backgroundImage, groesse: cs.backgroundSize, op: cs.opacity, sichtbarImChip: r.x >= chip.x && r.right <= chip.right + 1, chip: { x: Math.round(chip.x), r: Math.round(chip.right), y: Math.round(chip.y), h: Math.round(chip.height) }, obenAuf: (document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) || {}).className };
	});
	console.log('Kreuz: ' + JSON.stringify(d));
	console.log('SVG-Antworten: ' + JSON.stringify(netz.slice(-4)));
	const box = await seite.locator('#app-sidebar .systemtags-select2-container').boundingBox();
	await seite.screenshot({ path: AUS + '/tagkreuz-' + NAME + '.png', clip: { x: box.x - 5, y: box.y - 5, width: box.width + 10, height: Math.min(box.height + 10, 120) } });
	await browser.close();
})().catch((e) => { console.error('FEHLER', e.message); process.exit(1); });
