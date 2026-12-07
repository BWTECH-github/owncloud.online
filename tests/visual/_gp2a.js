/**
 * Gegenprüfung Runde 2, Teil A: Segmente, h1/Kartentitel, Zähler.
 * Wegwerf-Skript, wird am Ende der Prüfung gelöscht.
 *
 * Aufruf: OC_PASSWORD=… node tests/visual/_gp2a.js
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;
if (!PASSWORT) { console.error('OC_PASSWORD fehlt.'); process.exit(2); }

const PROBE_LINK = 'gp2-link-probe.txt';
const PROBE_FAV = 'gp2-fav-probe.txt';

const fehler = [];
const seitenfehler = [];

function melde(name, ist, soll, ok, zusatz) {
	const zeile = (ok ? '  ok   ' : '  FEHL ') + name
		+ (ok ? '' : '   ist: ' + JSON.stringify(ist) + '   soll: ' + JSON.stringify(soll))
		+ (zusatz ? '   (' + zusatz + ')' : '');
	console.log(zeile);
	if (!ok) { fehler.push(name + ' ist=' + JSON.stringify(ist) + ' soll=' + JSON.stringify(soll)); }
}
function wert(name, ist, soll, zusatz) {
	melde(name, ist, soll, String(ist) === String(soll), zusatz);
}
function wahr(name, bed, zusatz) {
	melde(name, bed, true, bed === true, zusatz);
}

/* Echter Mausklick auf die Bildmitte des Elements, mit Überdeckungsprobe. */
async function klick(seite, selektor) {
	const el = await seite.waitForSelector(selektor, { state: 'visible', timeout: 15000 });
	const box = await el.boundingBox();
	const x = Math.round(box.x + box.width / 2);
	const y = Math.round(box.y + box.height / 2);
	const deck = await seite.evaluate(([px, py, sel]) => {
		const ziel = document.querySelector(sel);
		const oben = document.elementFromPoint(px, py);
		const ok = !!(ziel && oben && (ziel === oben || ziel.contains(oben) || oben.contains(ziel)));
		return { ok, oben: oben ? oben.tagName + '.' + String(oben.className).slice(0, 60) : 'nichts' };
	}, [x, y, selektor]);
	if (!deck.ok) {
		console.log('  --   Überdeckung bei ' + selektor + ': oben liegt ' + deck.oben);
	}
	await seite.mouse.click(x, y);
	return deck;
}

const NAV_A = (id) => '#app-navigation li[data-id="' + id + '"] > a';

async function warteAnsicht(seite, id) {
	// aktiv gesetzt UND sichtbarer Behälter trägt die Ansicht
	await seite.waitForFunction((wunsch) => {
		const li = document.querySelector('#app-navigation li[data-id="' + wunsch + '"]');
		const aktiv = li && (li.classList.contains('active')
			|| (li.querySelector('a') && li.querySelector('a').classList.contains('active')));
		const sicht = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
		return !!(aktiv && sicht && (sicht.id === 'app-content-' + wunsch
			|| sicht.getAttribute('data-view') === wunsch));
	}, id, { timeout: 20000 }).catch(() => null);
}

async function navLabel(seite, id) {
	return seite.evaluate((wunsch) => {
		const a = document.querySelector('#app-navigation li[data-id="' + wunsch + '"] > a, #oco-fileviews li[data-id="' + wunsch + '"] > a');
		if (!a) { return null; }
		const klon = a.cloneNode(true);
		const z = klon.querySelector('.oco-nav-counter, .app-navigation-entry-utils-counter, .counter');
		if (z) { z.remove(); }
		return klon.textContent.trim();
	}, id);
}

async function messeKopf(seite) {
	return seite.evaluate(() => {
		const KEIN = '‹fehlt›';
		const titel = document.querySelector('#header .oco-title');
		// sichtbarer Kartenkopf: der, dessen Behälter nicht versteckt ist
		const koepfe = [...document.querySelectorAll('.oco-list-head')];
		const sichtbar = koepfe.filter((k) => k.offsetParent !== null);
		const kopf = sichtbar[0] || null;
		const sicht = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
		let zeilen = KEIN;
		if (sicht) {
			zeilen = [...sicht.querySelectorAll('table#filestable tbody tr[data-file]')]
				.filter((tr) => tr.offsetParent !== null && !tr.classList.contains('hidden')).length;
		}
		return {
			h1: titel ? titel.textContent.trim() : KEIN,
			kartenTitel: kopf ? (kopf.querySelector('.oco-card-title') || {}).textContent : KEIN,
			kartenZahl: kopf ? ((kopf.querySelector('.oco-card-count') || {}).textContent || '').trim() : KEIN,
			sichtbareKoepfe: sichtbar.length,
			behaelter: sicht ? (sicht.getAttribute('data-view') || sicht.id) : KEIN,
			zeilen,
		};
	});
}

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const seite = await kontext.newPage();
	seite.setDefaultTimeout(30000);
	seite.on('pageerror', (e) => { seitenfehler.push(String(e).slice(0, 200)); });
	seite.on('console', (m) => {
		if (m.type() === 'error') { seitenfehler.push('console: ' + m.text().slice(0, 200)); }
	});

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'domcontentloaded' }),
		seite.click('#submit'),
	]);
	if (await seite.$('#body-login')) { console.error('Anmeldung fehlgeschlagen.'); process.exit(2); }

	/* ---- Vorbereitung: Probedaten ------------------------------------ */
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await seite.waitForFunction(() => !!(window.OC && OC.linkToRemoteBase && OC.linkToOCS && window.jQuery));
	await warteAnsicht(seite, 'files');

	await seite.evaluate(async ([datei1, datei2]) => {
		const t = document.head.getAttribute('data-requesttoken');
		for (const name of [datei1, datei2]) {
			await fetch(OC.linkToRemoteBase('webdav') + '/' + name, {
				method: 'PUT', headers: { requesttoken: t }, body: 'gegenpruefung'
			});
		}
		// Favorit setzen per PROPPATCH
		await fetch(OC.linkToRemoteBase('webdav') + '/' + datei2, {
			method: 'PROPPATCH',
			headers: { requesttoken: t, 'Content-Type': 'application/xml' },
			body: '<?xml version="1.0"?><d:propertyupdate xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">'
				+ '<d:set><d:prop><oc:favorite>1</oc:favorite></d:prop></d:set></d:propertyupdate>'
		});
	}, [PROBE_LINK, PROBE_FAV]);

	/* ---- Nav-Bestand -------------------------------------------------- */
	const navIds = await seite.evaluate(() =>
		[...document.querySelectorAll('#app-navigation li[data-id]')].map((li) => ({
			id: li.getAttribute('data-id'),
			label: (li.querySelector('a') ? li.querySelector('a').textContent.trim() : ''),
		})));
	console.log('== Nav-Einträge: ' + JSON.stringify(navIds));

	/* ---- 1) Segmente in den drei Freigabe-Ansichten ------------------- */
	console.log('\n== 1 · Segmente ==');
	for (const id of ['sharingin', 'sharingout', 'sharinglinks']) {
		await klick(seite, NAV_A(id));
		await warteAnsicht(seite, id);
		const seg = await seite.evaluate(() => ({
			shared: document.querySelectorAll('.oco-shared-segments').length,
			generisch: document.querySelectorAll('.oco-segments').length,
			einzeln: [...document.querySelectorAll('[class*="oco-segment"]')]
				.map((e) => e.className).filter((c, i, a) => a.indexOf(c) === i),
		}));
		wert('Segmente ' + id + ': .oco-shared-segments im DOM', seg.shared, 0);
		wert('Segmente ' + id + ': .oco-segments im DOM', seg.generisch, 0);
		console.log('       [class*=oco-segment] Klassen: ' + JSON.stringify(seg.einzeln));
	}

	/* ---- 2) h1 + Kartentitel über gemischte Wege ---------------------- */
	console.log('\n== 2 · h1 und Kartentitel ==');
	const weg = ['files', 'favorites', 'trashbin', 'files', 'favorites', 'files',
		'sharingin', 'sharingout', 'sharinglinks', 'trashbin', 'sharingout', 'files'];
	for (const id of weg) {
		await klick(seite, NAV_A(id));
		await warteAnsicht(seite, id);
		const soll = await navLabel(seite, id);
		// auf den Sollzustand warten (Beobachterläufe brauchen einen Moment),
		// aber höchstens 4 s - dann ehrlich den Istzustand melden.
		await seite.waitForFunction((erw) => {
			const el = document.querySelector('#header .oco-title');
			return !!el && el.textContent.trim() === erw;
		}, soll, { timeout: 4000 }).catch(() => null);
		const m = await messeKopf(seite);
		wert('h1 nach Klick auf ' + id, m.h1, soll, 'Behälter: ' + m.behaelter);
		wert('Kartentitel ' + id, m.kartenTitel, soll,
			'Zahl: "' + m.kartenZahl + '", Zeilen sichtbar: ' + m.zeilen
			+ ', sichtbare Köpfe: ' + m.sichtbareKoepfe);
		// Kartenzahl gegen sichtbare Zeilen
		const zahlAusKopf = (String(m.kartenZahl).match(/\d+/) || [''])[0];
		const erwartet = m.zeilen === 0 ? '' : String(m.zeilen);
		wert('Kartenzahl = sichtbare Zeilen (' + id + ')', zahlAusKopf, erwartet);
	}

	/* ---- 3) Zähler ---------------------------------------------------- */
	console.log('\n== 3 · Zähler ==');
	// Frisch zählen: Gedächtnis leeren, neu laden
	await seite.evaluate(() => {
		['sharingin', 'sharingout', 'sharinglinks'].forEach((k) =>
			sessionStorage.removeItem('oco-zaehler-' + k));
	});
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await warteAnsicht(seite, 'files');
	// Warten bis Favoriten- und Ausgehend-Zähler stehen (Favorit + Link-Probe existieren)
	await seite.waitForFunction(() => {
		const f = document.querySelector('#app-navigation li[data-id="favorites"] .oco-nav-counter');
		const o = document.querySelector('#app-navigation li[data-id="sharingout"] .oco-nav-counter');
		return f && f.textContent.trim() === '' ? false : !!(f);
	}, undefined, { timeout: 10000 }).catch(() => null);

	const badge = (id) => seite.evaluate((wunsch) => {
		const s = document.querySelector(
			'#app-navigation li[data-id="' + wunsch + '"] .oco-nav-counter, '
			+ '#oco-fileviews li[data-id="' + wunsch + '"] .oco-nav-counter');
		if (!s) { return { da: false }; }
		const sichtbarNr = [...s.children].filter((c) => !c.classList.contains('hidden-visually'))
			.map((c) => c.textContent.trim()).join('');
		const verborgen = [...s.children].filter((c) => c.classList.contains('hidden-visually'))
			.map((c) => c.textContent.trim()).join('');
		const ariaHiddenAufZahl = s.querySelector('span[aria-hidden="true"]') !== null;
		return { da: true, roh: s.textContent.trim(), sichtbarNr, verborgen, ariaHiddenAufZahl };
	}, id);

	// Noch KEIN Link auf der Probe: Stand vor dem Anlegen merken
	const vorher = {};
	for (const id of ['favorites', 'sharingin', 'sharingout', 'sharinglinks']) {
		vorher[id] = await badge(id);
		console.log('  --   Badge ' + id + ': ' + JSON.stringify(vorher[id]));
	}

	// Badge-Zahl gegen sichtbare Zeilenzahl je Ansicht
	for (const id of ['favorites', 'sharingin', 'sharingout', 'sharinglinks']) {
		await klick(seite, NAV_A(id));
		await warteAnsicht(seite, id);
		await seite.waitForFunction(() => {
			const sicht = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
			return sicht && !sicht.querySelector('.icon-loading');
		}, undefined, { timeout: 15000 }).catch(() => null);
		const zeilen = await seite.evaluate(() => {
			const sicht = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
			return sicht ? [...sicht.querySelectorAll('table#filestable tbody tr[data-file]')]
				.filter((tr) => tr.offsetParent !== null).length : -1;
		});
		const b = await badge(id);
		const zahl = b.da ? (b.sichtbarNr === '' ? '0' : b.sichtbarNr) : '‹fehlt›';
		wert('Zähler ' + id + ' = Zeilen der Ansicht', zahl, String(zeilen));
		if (b.da && b.sichtbarNr !== '') {
			wahr('Zähler ' + id + ': Wortlaut ohne Doppelziffer',
				b.verborgen.startsWith(b.sichtbarNr + ' ') && b.ariaHiddenAufZahl === true,
				'sichtbar "' + b.sichtbarNr + '", Sprachausgabe "' + b.verborgen + '"');
		}
	}

	// Verschiebung beim Eintreffen: Beschriftungslage vor/nach Befüllen
	await klick(seite, NAV_A('files'));
	await warteAnsicht(seite, 'files');
	const schub = await seite.evaluate(() => {
		const lis = [...document.querySelectorAll('#app-navigation li[data-id]')];
		const lage = () => lis.map((li) => {
			const a = li.querySelector('a');
			const r = a.getBoundingClientRect();
			return Math.round(r.left) + ',' + Math.round(r.top) + ',' + Math.round(r.width);
		}).join('|');
		const spans = [...document.querySelectorAll('#app-navigation .oco-nav-counter')];
		const inhalte = spans.map((s) => s.innerHTML);
		const voll = lage();
		spans.forEach((s) => { s.textContent = ''; });   // Zustand VOR dem Eintreffen
		const leer = lage();
		spans.forEach((s, i) => { s.innerHTML = inhalte[i]; }); // Eintreffen
		const wieder = lage();
		return { gleichLeer: voll === leer, gleichWieder: voll === wieder };
	});
	wahr('Nav-Einträge: Lage identisch ohne/mit Zahl', schub.gleichLeer && schub.gleichWieder);

	// Start-Ansicht: stehen die Zähler auch dort?
	const startHref = await seite.evaluate(() => {
		const a = document.querySelector('#appmenu a[href*="dashboard"], nav a[href*="dashboard"]');
		return a ? a.getAttribute('href') : null;
	});
	console.log('  --   Start-Link: ' + startHref);
	await seite.goto(BASIS + '/index.php/apps/dashboard/', { waitUntil: 'domcontentloaded' });
	await seite.waitForFunction(() => {
		const s = document.querySelector('#oco-fileviews li[data-id="favorites"] .oco-nav-counter, #app-navigation li[data-id="favorites"] .oco-nav-counter');
		return !!(s && s.textContent.trim() !== '');
	}, undefined, { timeout: 10000 }).catch(() => null);
	const startBadges = {};
	for (const id of ['favorites', 'sharingout', 'sharinglinks']) {
		startBadges[id] = await badge(id);
	}
	wahr('Start: Favoriten-Zähler steht', startBadges.favorites.da
		&& startBadges.favorites.sichtbarNr !== '',
		JSON.stringify(startBadges));

	// Link anlegen -> Zahl zieht nach (ohne Neuladen), Link löschen -> zieht nach
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await warteAnsicht(seite, 'files');
	await seite.waitForFunction(() => !!(window.jQuery && OC.linkToOCS));
	await seite.waitForFunction(() => {
		const s = document.querySelector('#app-navigation li[data-id="sharinglinks"] .oco-nav-counter');
		return !!s; // Spalte reserviert
	});
	const linksVor = (await badge('sharinglinks')).sichtbarNr || '0';
	const ausVor = (await badge('sharingout')).sichtbarNr || '0';
	const shareId = await seite.evaluate(async (name) => {
		return new Promise((fertig) => {
			jQuery.ajax({
				url: OC.linkToOCS('apps/files_sharing/api/v1', 2) + 'shares',
				method: 'POST',
				data: { format: 'json', path: '/' + name, shareType: 3, permissions: 1 },
				headers: { 'OCS-APIREQUEST': 'true' },
			}).done((res) => fertig(res && res.ocs && res.ocs.data ? res.ocs.data.id : null))
				.fail(() => fertig(null));
		});
	}, PROBE_LINK);
	wahr('Probelink angelegt (Id ' + shareId + ')', shareId !== null);
	await seite.waitForFunction(([vor]) => {
		const s = document.querySelector('#app-navigation li[data-id="sharinglinks"] .oco-nav-counter span[aria-hidden]');
		return s && s.textContent.trim() === String(parseInt(vor, 10) + 1);
	}, [linksVor], { timeout: 8000 }).catch(() => null);
	const linksNach = (await badge('sharinglinks')).sichtbarNr || '0';
	const ausNach = (await badge('sharingout')).sichtbarNr || '0';
	wert('Link angelegt: sharinglinks zieht nach', linksNach, String(parseInt(linksVor, 10) + 1));
	wert('Link angelegt: sharingout zieht nach', ausNach, String(parseInt(ausVor, 10) + 1));

	await seite.evaluate(async (id) => {
		return new Promise((fertig) => {
			jQuery.ajax({
				url: OC.linkToOCS('apps/files_sharing/api/v1', 2) + 'shares/' + id,
				method: 'DELETE',
				data: { format: 'json' },
				headers: { 'OCS-APIREQUEST': 'true' },
			}).always(() => fertig(null));
		});
	}, shareId);
	await seite.waitForFunction(([vor]) => {
		const s = document.querySelector('#app-navigation li[data-id="sharinglinks"] .oco-nav-counter');
		const z = s ? s.querySelector('span[aria-hidden]') : null;
		const wert = z ? z.textContent.trim() : '';
		return (vor === '0') ? (s && s.textContent.trim() === '') : (wert === vor);
	}, [linksVor], { timeout: 8000 }).catch(() => null);
	const linksZurueck = (await badge('sharinglinks')).sichtbarNr || '0';
	wert('Link gelöscht: sharinglinks zieht zurück', linksZurueck, linksVor);

	/* ---- Aufräumen ---------------------------------------------------- */
	console.log('\n== Aufräumen ==');
	await seite.evaluate(async ([datei1, datei2]) => {
		const t = document.head.getAttribute('data-requesttoken');
		for (const name of [datei1, datei2]) {
			await fetch(OC.linkToRemoteBase('webdav') + '/' + name, {
				method: 'DELETE', headers: { requesttoken: t }
			});
		}
		// Papierkorb-Einträge der Proben endgültig löschen
		const uid = OC.getCurrentUser().uid;
		const antwort = await fetch(OC.linkToRemoteBase('dav') + '/trash-bin/' + uid + '/', {
			method: 'PROPFIND', headers: { requesttoken: t, Depth: '1' }
		});
		const text = await antwort.text();
		const dok = new DOMParser().parseFromString(text, 'application/xml');
		const eintraege = [...dok.getElementsByTagNameNS('DAV:', 'response')];
		for (const e of eintraege) {
			const href = e.getElementsByTagNameNS('DAV:', 'href')[0].textContent;
			const namensfeld = e.getElementsByTagNameNS('http://owncloud.org/ns', 'trashbin-original-filename')[0];
			const name = namensfeld ? namensfeld.textContent : '';
			if (name === datei1 || name === datei2) {
				await fetch(href, { method: 'DELETE', headers: { requesttoken: t } });
			}
		}
	}, [PROBE_LINK, PROBE_FAV]).catch((e) => console.log('  --   Aufräumen: ' + e));

	console.log('\n== Seitenfehler gesamt: ' + seitenfehler.length + ' ==');
	seitenfehler.slice(0, 10).forEach((f) => console.log('  !!   ' + f));
	console.log('== Abweichungen: ' + fehler.length + ' ==');
	fehler.forEach((f) => console.log('  !!   ' + f));

	await browser.close();
	process.exit(fehler.length || seitenfehler.length ? 1 : 0);
})().catch((e) => { console.error('Lauf abgebrochen: ' + e); process.exit(2); });
