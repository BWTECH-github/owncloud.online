/**
 * Gegenprüfung Runde 2: h1/Kartentitel/Zähler mit belastbaren Wartebedingungen
 * und Überdeckungsprobe je Klick (Wegwerf-Skript).
 * Aufruf: OC_PASSWORD=… node tests/visual/_gp2mess.js
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const PASSWORT = process.env.OC_PASSWORD;
if (!PASSWORT) { console.error('OC_PASSWORD fehlt.'); process.exit(2); }

const fehler = [];
function wert(name, ist, soll, zusatz) {
	const ok = String(ist) === String(soll);
	console.log((ok ? '  ok   ' : '  FEHL ') + name
		+ (ok ? '' : '   ist: ' + JSON.stringify(ist) + '   soll: ' + JSON.stringify(soll))
		+ (zusatz ? '   (' + zusatz + ')' : ''));
	if (!ok) { fehler.push(name); }
}

(async () => {
	const browser = await chromium.launch();
	const seite = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
	seite.setDefaultTimeout(30000);
	seite.on('pageerror', (e) => console.log('  !!   pageerror: ' + String(e).slice(0, 150)));

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', 'admin');
	await seite.fill('#password', PASSWORT);
	await Promise.all([seite.waitForNavigation({ waitUntil: 'domcontentloaded' }), seite.click('#submit')]);

	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await seite.waitForFunction(() => !!(window.OC && window.jQuery
		&& document.querySelector('#app-navigation li[data-id="favorites"]')));
	// Erst loslegen, wenn die Ansicht wirklich angekommen ist
	await seite.waitForFunction(() => {
		const sicht = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
		return sicht && sicht.querySelector('tbody tr[data-file]');
	}, undefined, { timeout: 15000 }).catch(() => null);

	const klick = async (id) => {
		const sel = '#app-navigation li[data-id="' + id + '"] > a';
		const el = await seite.waitForSelector(sel, { state: 'visible' });
		const box = await el.boundingBox();
		const x = Math.round(box.x + box.width / 2);
		const y = Math.round(box.y + box.height / 2);
		const deck = await seite.evaluate(([px, py, s]) => {
			const ziel = document.querySelector(s);
			const oben = document.elementFromPoint(px, py);
			return {
				ok: !!(ziel && oben && (ziel === oben || ziel.contains(oben) || oben.contains(ziel))),
				oben: oben ? oben.tagName + '#' + (oben.id || '') + '.' + String(oben.className).slice(0, 50) : 'nichts',
			};
		}, [x, y, sel]);
		await seite.mouse.click(x, y);
		const aktiv = await seite.waitForFunction((w) => {
			const li = document.querySelector('#app-navigation li[data-id="' + w + '"]');
			return !!(li && li.classList.contains('active'));
		}, id, { timeout: 6000 }).then(() => true).catch(() => false);
		if (!deck.ok || !aktiv) {
			console.log('  --   Klick ' + id + ': Überdeckung ok=' + deck.ok
				+ ' (oben: ' + deck.oben + '), aktiv geworden=' + aktiv);
		}
		return aktiv;
	};

	const fertigWarten = () => seite.waitForFunction(() => {
		const sicht = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
		if (!sicht) { return false; }
		if (sicht.querySelector('.icon-loading:not(.hidden)')) { return false; }
		const zeile = sicht.querySelector('tbody tr[data-file]');
		const leer = sicht.querySelector('#emptycontent, .emptycontent');
		return (zeile && zeile.offsetParent !== null) || (leer && leer.offsetParent !== null);
	}, undefined, { timeout: 12000 }).then(() => true).catch(() => false);

	const messen = () => seite.evaluate(() => {
		const sicht = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
		const kopf = document.querySelector('.oco-list-head');
		const badge = (id) => {
			const s = document.querySelector('#app-navigation li[data-id="' + id + '"] .oco-nav-counter');
			if (!s) { return null; }
			const z = s.querySelector('span[aria-hidden]');
			return z ? z.textContent.trim() : '';
		};
		return {
			ansicht: sicht ? (sicht.getAttribute('data-view') || sicht.id) : '?',
			h1: (document.querySelector('#header .oco-title') || { textContent: '?' }).textContent.trim(),
			kopfSichtbar: !!(kopf && kopf.offsetParent !== null),
			kopfTitel: kopf ? (kopf.querySelector('.oco-card-title') || {}).textContent : '?',
			kopfZahl: kopf ? ((kopf.querySelector('.oco-card-count') || {}).textContent || '').trim() : '?',
			zeilen: sicht ? [...sicht.querySelectorAll('tbody tr[data-file]')]
				.filter((r) => r.offsetParent !== null).length : -1,
			leer: !!(sicht && (() => { const l = sicht.querySelector('#emptycontent, .emptycontent'); return l && l.offsetParent !== null; })()),
			badges: { favorites: badge('favorites'), sharingin: badge('sharingin'),
				sharingout: badge('sharingout'), sharinglinks: badge('sharinglinks') },
		};
	});

	const label = (id) => seite.evaluate((w) => {
		const a = document.querySelector('#app-navigation li[data-id="' + w + '"] > a');
		if (!a) { return null; }
		const k = a.cloneNode(true);
		const z = k.querySelector('.oco-nav-counter');
		if (z) { z.remove(); }
		return k.textContent.trim();
	}, id);

	const weg = ['favorites', 'trashbin', 'files', 'favorites', 'files', 'sharingin',
		'sharingout', 'sharinglinks', 'trashbin', 'sharingout', 'favorites', 'sharinglinks', 'files'];
	for (const id of weg) {
		await klick(id);
		await fertigWarten();
		const soll = await label(id);
		await seite.waitForFunction((erw) => {
			const el = document.querySelector('#header .oco-title');
			return !!el && el.textContent.trim() === erw;
		}, soll, { timeout: 4000 }).catch(() => null);
		// Kartenkopf braucht nach dem Listen-Neuaufbau einen Beobachterlauf
		await seite.waitForFunction((erw) => {
			const k = document.querySelector('.oco-list-head .oco-card-title');
			return !!k && k.textContent === erw;
		}, soll, { timeout: 4000 }).catch(() => null);
		const m = await messen();
		wert('h1 ' + id, m.h1, soll);
		wert('Kartentitel ' + id, m.kopfTitel, soll, 'sichtbar=' + m.kopfSichtbar);
		const zahlKopf = (String(m.kopfZahl).match(/\d+/) || [''])[0];
		wert('Kartenzahl ' + id + ' = sichtbare Zeilen', zahlKopf,
			m.zeilen === 0 ? '' : String(m.zeilen), 'Kopf "' + m.kopfZahl + '", leer=' + m.leer);
		// Zähler-Abgleich in den Ansichten mit Badge
		if (['favorites', 'sharingin', 'sharingout', 'sharinglinks'].indexOf(id) !== -1) {
			const b = m.badges[id];
			wert('Zähler ' + id + ' = Zeilen', b === '' ? '0' : b, String(m.zeilen));
		}
	}

	console.log('\n== Abweichungen: ' + fehler.length + ' ==');
	fehler.forEach((f) => console.log('  !!   ' + f));
	await browser.close();
	process.exit(fehler.length ? 1 : 0);
})().catch((e) => { console.error('abgebrochen: ' + e); process.exit(2); });
