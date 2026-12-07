'use strict';
/**
 * Misst, was der Umbau auf einen Ansichtsbehaelter kostet und spart.
 *
 * Nicht geschaetzt: die Groesse eines gerenderten Ansichtsbehaelters wird am
 * lebenden Dokument gemessen. Vor dem Umbau lieferte der Server acht davon,
 * heute einen - die Ersparnis ist also das Siebenfache dieser Groesse.
 */
const { chromium } = require('playwright');
const B = process.env.OC_URL || 'http://127.0.0.1:18130';
const F = 180000;

(async () => {
	const br = await chromium.launch();
	const s = await br.newPage({ viewport: { width: 1600, height: 900 } });
	s.setDefaultTimeout(F); s.setDefaultNavigationTimeout(F);
	await s.goto(B + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin');
	await s.fill('#password', process.env.OC_PASSWORD);
	await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');

	// Wie gross ist die ausgelieferte Seite? Der Rohtext vom Server, nicht das
	// aufgebaute Dokument - nur der geht ueber die Leitung.
	let roh = 0;
	s.on('response', (r) => {
		if (r.url().includes('/apps/files/') && !r.url().includes('/views/')
			&& r.request().resourceType() === 'document') {
			r.body().then((b) => { roh = b.length; }).catch(() => {});
		}
	});

	const t0 = Date.now();
	await s.goto(B + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	const tDom = Date.now() - t0;
	// Auf die Sache warten, nicht auf die Uhr: die Liste steht, wenn Zeilen da sind.
	await s.waitForFunction(() => {
		const b = document.querySelector('#app-content-view');
		return b && b.querySelector('tbody tr');
	}, undefined, { timeout: F });
	const tListe = Date.now() - t0;

	const mass = await s.evaluate(() => {
		const b = document.querySelector('#app-content-view');
		return {
			behaelterBytes: b ? b.outerHTML.length : 0,
			behaelterElemente: b ? b.querySelectorAll('*').length : 0,
			dokumentElemente: document.querySelectorAll('*').length,
			tabellen: document.querySelectorAll('[id="filestable"]').length,
			listen: document.querySelectorAll('[id="fileList"]').length,
			zeilen: b ? b.querySelectorAll('tbody tr').length : 0,
			dokumentBytes: document.documentElement.outerHTML.length,
		};
	});

	// Wie lange dauert ein Ansichtswechsel - der Weg, der neu dazukam?
	const wechsel = [];
	for (const v of ['trashbin', 'favorites', 'trashbin']) {
		const e = s.locator('#app-navigation li[data-id="' + v + '"] a').first();
		const k = await e.evaluate((el) => {
			const r = el.getBoundingClientRect();
			return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
		});
		const t = Date.now();
		await s.mouse.click(k.x, k.y);
		await s.waitForFunction((ziel) => {
			const b = document.querySelector('#app-content-view');
			return b && b.getAttribute('data-view') === ziel && !b.hasAttribute('data-view-loading');
		}, v, { timeout: 90000 }).catch(() => {});
		wechsel.push({ ansicht: v, ms: Date.now() - t });
	}

	const sieben = mass.behaelterBytes * 7;
	console.log('');
	console.log('=== Ausgelieferte Seite ===');
	console.log('  Rohtext vom Server:      ' + roh + ' Bytes');
	console.log('  Ansichtsbehaelter:       ' + mass.behaelterBytes + ' Bytes, '
		+ mass.behaelterElemente + ' Elemente, ' + mass.zeilen + ' Zeilen');
	console.log('  Dokument gesamt:         ' + mass.dokumentElemente + ' Elemente');
	console.log('');
	console.log('=== Was der Umbau spart ===');
	console.log('  Behaelter frueher:       8   (heute 1)');
	console.log('  Doppelte Kennungen:      filestable ' + mass.tabellen
		+ ', fileList ' + mass.listen + '   (frueher je 8)');
	console.log('  Eingespartes Markup:     ~' + sieben + ' Bytes je Seitenaufruf');
	console.log('    (sieben Behaelter, gemessen an der Groesse des heutigen)');
	console.log('  Eingesparte Elemente:    ~' + (mass.behaelterElemente * 7)
		+ ' je Seitenaufruf');
	console.log('');
	console.log('=== Was der Umbau kostet ===');
	console.log('  Erster Wechsel je Ansicht holt ihr Markup nach:');
	wechsel.forEach((w) => console.log('    ' + w.ansicht + ': ' + w.ms + ' ms'));
	console.log('    (der dritte Eintrag ist derselbe wie der erste - danach aus dem Speicher)');
	console.log('');
	console.log('=== Aufbau ===');
	console.log('  Dokument steht:          ' + tDom + ' ms');
	console.log('  Liste zeigt Zeilen:      ' + tListe + ' ms');
	await br.close();
})();
