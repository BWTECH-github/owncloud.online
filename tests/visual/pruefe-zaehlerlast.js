/**
 * Dauerprüfung für die Zähler-Regel der Seitenleiste.
 *
 * core/js/owncloud-online-counters.js zählt die vier Zahlen neben den
 * Dateiansichten NICHT mehr bei jedem Seitenaufbau, sondern nur noch, wenn es
 * einen Grund gibt (kein Stand / Marke / Zeitnetz / anderer Reiter / neu
 * geladen). Gemessen hat das einundzwanzig Anfragen auf drei gedrückt. Diese
 * Ersparnis stand bisher in keinem Test - die nächste Änderung hätte sie still
 * zurücknehmen können.
 *
 * Festgehalten wird hier:
 *
 *   1. erster Aufbau ohne gemerkten Stand -> gezählt, Grund 'kein Stand'
 *   2. vier Seitenwechsel danach          -> NULL Zählanfragen, alle Gründe null
 *   3. F5                                 -> gezählt, Grund 'neu geladen'
 *   4. eine gewöhnliche Datei löschen     -> NULL Zählanfragen
 *   5. eine favorisierte Datei löschen    -> gezählt, und die Zahl stimmt
 *   6. Stern setzen und wieder entfernen  -> die Zahl zieht beide Male nach
 *
 * ---------------------------------------------------------------------------
 * WARUM DIE SIGNATUREN SO GENAU GENOMMEN WERDEN
 *
 * Der Zähler, die Freigabeansichten und der Teilen-Dialog rufen DIESELBE
 * Adresse. Wer Anfragen nach Adresse gruppiert, verschmilzt sie und misst sich
 * arm. Unterschieden wird deshalb an der genauen Parameterliste:
 *
 *   ausgehend   GET .../api/v1/shares  mit EXAKT {format}
 *   eingehend   GET .../api/v1/shares  mit EXAKT {format, shared_with_me, state}
 *   favoriten   REPORT auf /remote.php/dav/files/<uid>/ mit GENAU EINER
 *               angeforderten Eigenschaft (fileid)
 *
 * Alles mit share_types oder include_tags ist eine ANSICHT, kein Zähler
 * (apps/files_sharing/js/sharedfilelist.js). Ein REPORT mit voller
 * Eigenschaftsliste ist die Favoritenansicht, nicht der Zähler
 * (apps/files/js/favoritesfilelist.js).
 *
 * Bis zum 28.08.2026 gab es eine vierte Stelle mit der Signatur des
 * ausgehenden Zählers: die Rechte-Chips in "Von Dir geteilt"
 * (owncloud-online-screens.js). Sie ist entfallen - die Chips lesen die Rechte
 * jetzt aus der Liste, die die Ansicht ohnehin geladen hat. Erst dadurch darf
 * "Von Dir geteilt" in Schritt 2 überhaupt vorkommen.
 *
 * ---------------------------------------------------------------------------
 * MESSFALLEN, die dieses Skript ausgeschaltet hält:
 *
 * - Der Zähler bewahrt seinen Stand im sessionStorage und einen Zeitstempel im
 *   localStorage (Präfix oco-zaehler-<uid>-). Ein Kontext, in dem schon einmal
 *   gezählt wurde, liefert nie den Grund 'kein Stand'.
 * - Die Anmeldung selbst reicht dafür NICHT aus: die Landeseite zählt bereits,
 *   und wer sie verlässt, bevor die Antwort da ist, lässt eine MARKE stehen -
 *   der nächste Aufbau meldet dann 'Marke' statt 'kein Stand' (gemessen).
 *   Der Ausgangszustand wird deshalb hergestellt, indem die Fächer des Zählers
 *   geleert werden, statt sich auf die frische Sitzung zu verlassen.
 * - Die Netze sind verschieden weit (eingehend 300 s, ausgehend und Favoriten
 *   900 s). Wer zwischen den Schritten trödelt, bekommt den Grund 'Zeitnetz'
 *   und meldet einen Fehler, den es nicht gibt - Schritt 2 läuft in einem Zug.
 * - Die sichtbare Zahl steht in span[aria-hidden]. Der textContent der Plakette
 *   läse "6" plus den Vorlesetext "6 Einträge" zusammen.
 * - Gewartet wird auf Bedingungen, nie auf Sekunden. Die einzige Ausnahme ist
 *   das Abwarten von RUHE im Mitschnitt: dass etwas NICHT passiert, lässt sich
 *   nicht anders zeigen als dadurch, dass eine Weile nichts mehr kommt.
 * - Der Nachzieh-Sammler bündelt 300 ms lang. Wer sofort nach dem Klick misst,
 *   misst vor der Anfrage.
 *
 * Aufruf:
 *   OC_PASSWORD=… node tests/visual/pruefe-zaehlerlast.js
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
'use strict';

const { chromium, request } = require('playwright');
const { pruefe, pruefeWahr, bericht } = require('./messhelfer');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-zaehlerlast.js');
	process.exit(2);
}

const BASIC = 'Basic ' + Buffer.from(NUTZER + ':' + PASSWORT).toString('base64');
const PRAEFIX = 'oco-zaehl-' + Date.now();
const DATEIEN = {
	gewoehnlich: PRAEFIX + '-gewoehnlich.txt',
	favorit: PRAEFIX + '-favorit.txt',
	stern: PRAEFIX + '-stern.txt'
};

const s = [];

/* ---------------------------------------------------------------- Signaturen */

/**
 * Ordnet eine Anfrage einer Zählgruppe zu - oder gibt null zurück.
 *
 * Verglichen wird die MENGE der Parameterschlüssel, nicht ein Teilstring der
 * Adresse: 'format=json' steckt auch in 'format=json&share_types=3'.
 */
function zaehlSignatur(anfrage) {
	let u;
	try { u = new URL(anfrage.url()); } catch (e) { return null; }
	const art = anfrage.method().toUpperCase();

	if (art === 'GET' && /\/apps\/files_sharing\/api\/v1\/shares$/.test(u.pathname)) {
		const schluessel = [...u.searchParams.keys()].sort().join(',');
		if (schluessel === 'format') { return 'ausgehend'; }
		if (schluessel === 'format,shared_with_me,state') { return 'eingehend'; }
		return null;
	}

	if (art === 'REPORT' && /\/remote\.php\/dav\/files\//.test(u.pathname)) {
		const rumpf = anfrage.postData() || '';
		// Beide - Zähler und Favoritenansicht - filtern auf oc:favorite. Der
		// Unterschied liegt in der Zahl der angeforderten Eigenschaften.
		const teil = rumpf.match(/<[a-z]+:prop\s*>([\s\S]*?)<\/[a-z]+:prop\s*>/i);
		if (!teil) { return null; }
		const eigenschaften = (teil[1].match(/<[^/!?][^>]*>/g) || []).length;
		return eigenschaften === 1 && /fileid/.test(teil[1]) ? 'favoriten' : null;
	}
	return null;
}

/* ------------------------------------------------------------------ Werkzeug */

async function anmelden(seite) {
	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');
	return !/\/login/.test(seite.url());
}

/**
 * Wartet, bis die Seite steht und der Zähler seine Gründe hinterlegt hat.
 *
 * Bleiben die Gründe aus, wird NICHT abgebrochen: ein Rückfall auf einen
 * Zähler ohne diese Auskunft soll die einzelnen Schritte rot machen und dabei
 * die gemessenen Zahlen zeigen, statt den Lauf mit einer Fristmeldung zu
 * beenden, aus der niemand etwas lernt.
 */
async function seiteBereit(seite) {
	await seite.waitForFunction(() => document.readyState === 'complete');
	try {
		await seite.waitForFunction(() => window.__ocoZaehlGruende !== undefined,
			null, { timeout: 5000 });
	} catch (e) { /* absichtlich still - die Schritte melden es */ }
}

/** Wartet, bis eine Weile keine Anfrage mehr dazugekommen ist. */
async function ruhe(mitschnitt, runden = 5, abstand = 250) {
	let letzte = -1;
	let gleich = 0;
	while (gleich < runden) {
		if (mitschnitt.length === letzte) { gleich++; } else { gleich = 0; letzte = mitschnitt.length; }
		await new Promise((r) => setTimeout(r, abstand));
	}
}

/** Die sichtbare Zahl einer Ansicht - NIE der textContent der Plakette. */
function badgeLesen(seite, id) {
	return seite.evaluate((kennung) => {
		const el = document.querySelector('#oco-fileviews li[data-id="' + kennung + '"] a '
			+ '.oco-nav-counter span[aria-hidden], '
			+ '#app-navigation li[data-id="' + kennung + '"] a .oco-nav-counter span[aria-hidden]');
		// Leer heisst null - der Zähler löscht die Spalte bei 0.
		if (!el) { return 0; }
		const zahl = parseInt(el.textContent, 10);
		return Number.isNaN(zahl) ? 0 : zahl;
	}, id);
}

/** Wartet, bis die Plakette den Sollwert trägt (Bedingung, keine Frist). */
async function badgeWartenAuf(seite, id, soll) {
	try {
		await seite.waitForFunction(([kennung, wert]) => {
			const el = document.querySelector('#oco-fileviews li[data-id="' + kennung + '"] a '
				+ '.oco-nav-counter span[aria-hidden], '
				+ '#app-navigation li[data-id="' + kennung + '"] a .oco-nav-counter span[aria-hidden]');
			const ist = el ? (parseInt(el.textContent, 10) || 0) : 0;
			return ist === wert;
		}, [id, soll], { timeout: 15000 });
		return true;
	} catch (e) {
		return false;
	}
}

/** Echter Mausklick auf die gemessene Mitte - erst nach elementFromPoint. */
async function klickAufMitte(seite, ort, erkennung) {
	const kasten = await ort.boundingBox();
	if (!kasten) { throw new Error('Ziel hat keine Fläche: ' + erkennung); }
	const x = Math.round(kasten.x + kasten.width / 2);
	const y = Math.round(kasten.y + kasten.height / 2);
	const trifft = await seite.evaluate(([px, py, k]) => {
		const el = document.elementFromPoint(px, py);
		return !!(el && el.closest(k));
	}, [x, y, erkennung]);
	if (!trifft) { throw new Error('an der gemessenen Stelle liegt nicht ' + erkennung); }
	await seite.mouse.click(x, y);
}

/**
 * Löscht eine Zeile über das Zeilenmenü.
 *
 * Das Redesign legt vor JEDES Löschen eine Rückfrage (S.confirmDelete in
 * core/js/owncloud-online-screens.js umschliesst FileList.do_delete). Ohne
 * Bestätigung geschieht gar nichts - ein Klick auf den Menüpunkt allein
 * löscht nicht, und ein Skript, das darauf wartet, läuft in die Frist.
 */
async function zeileLoeschen(seite, name) {
	const menue = seite.locator('tr[data-file="' + name + '"] a.action-menu');
	await menue.waitFor({ state: 'visible', timeout: 15000 });
	await menue.click();

	const punkt = seite.locator('tr[data-file="' + name + '"] .fileActionsMenu a.action-delete');
	await punkt.waitFor({ state: 'visible', timeout: 15000 });
	await klickAufMitte(seite, punkt, '.action-delete');

	const ja = seite.locator('.oc-dialog:visible .oc-dialog-buttonrow button.primary');
	await ja.waitFor({ state: 'visible', timeout: 15000 });
	await klickAufMitte(seite, ja, 'button');

	await seite.waitForFunction((n) => !document.querySelector('tr[data-file="' + n + '"]'),
		name, { timeout: 20000 });
}

/**
 * Räumt die eigenen Testdaten weg - Ablage UND Papierkorb.
 *
 * Der Papierkorb führt seine Einträge mit angehängtem Löschzeitpunkt
 * (name.d<Sekunden>); wer den blossen Namen schickt, bekommt eine
 * Erfolgsmeldung und lässt die Datei liegen (gemessen: fünfzehn Leichen aus
 * fünf Läufen). Der Zeitpunkt steht in der Liste als mtime in Millisekunden.
 *
 * allfiles=true wird BEWUSST nicht benutzt: das leerte den ganzen Papierkorb
 * und zerstörte fremde Testdaten.
 */
async function wegraeumen(api, seite) {
	for (const name of Object.values(DATEIEN)) {
		await api.delete('/remote.php/webdav/' + name).catch(() => {});
	}
	const marke = await seite.evaluate(() => window.OC && OC.requestToken).catch(() => null);
	if (!marke) { return; }
	let liste = [];
	try {
		const antwort = await seite.request.get(BASIS
			+ '/index.php/apps/files_trashbin/ajax/list.php?dir=/&sort=mtime&sortdirection=desc');
		const daten = await antwort.json();
		liste = (daten && daten.data && daten.data.files) || [];
	} catch (e) { return; }
	const eigene = liste
		.filter((f) => Object.values(DATEIEN).indexOf(f.name) !== -1)
		.map((f) => f.name + '.d' + Math.floor(f.mtime / 1000));
	if (!eigene.length) { return; }
	await seite.request.post(BASIS + '/index.php/apps/files_trashbin/ajax/delete.php', {
		form: { dir: '/', files: JSON.stringify(eigene) },
		headers: { requesttoken: marke }
	}).catch(() => {});
}

/* -------------------------------------------------------------------- Lauf */

(async () => {
	const api = await request.newContext({
		baseURL: BASIS,
		extraHTTPHeaders: { 'OCS-APIREQUEST': 'true', Authorization: BASIC }
	});

	let browser = null;

	// Ausserhalb des try deklariert: der catch-Zweig raeumt mit dieser Seite auf.

	// Stand sie im try, endete jeder Abbruch in einem ReferenceError - das

	// Aufraeumen fiel aus und die Testdateien blieben liegen.

	let seite = null;
	try {
		// ---- Testdaten. Angelegt wird über die Schnittstelle, nicht über die
		// Oberfläche: nur die GEMESSENEN Handlungen sollen den Beobachter und
		// den Nachzieher auslösen.
		for (const name of Object.values(DATEIEN)) {
			const antwort = await api.put('/remote.php/webdav/' + name, { data: 'Zaehlerlast' });
			if (antwort.status() >= 300) { throw new Error('PUT ' + name + ': ' + antwort.status()); }
		}
		const stern = await api.fetch('/remote.php/webdav/' + DATEIEN.favorit, {
			method: 'PROPPATCH',
			headers: { 'Content-Type': 'application/xml' },
			data: '<?xml version="1.0"?><d:propertyupdate xmlns:d="DAV:" '
				+ 'xmlns:oc="http://owncloud.org/ns"><d:set><d:prop>'
				+ '<oc:favorite>1</oc:favorite></d:prop></d:set></d:propertyupdate>'
		});
		if (stern.status() >= 300) { throw new Error('PROPPATCH: ' + stern.status()); }

		browser = await chromium.launch();
		const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
		seite = await kontext.newPage();

		let mitschnitt = [];
		kontext.on('request', (r) => {
			const art = zaehlSignatur(r);
			if (art) { mitschnitt.push({ art, url: r.url() }); }
		});
		const frisch = () => { mitschnitt = []; return mitschnitt; };
		const arten = () => mitschnitt.map((m) => m.art).sort().join(',');

		if (!await anmelden(seite)) { throw new Error('Anmeldung fehlgeschlagen'); }

		/* ---- Schritt 0: erster Aufbau ohne gemerkten Stand ---------------- */
		// Die Fächer leeren stellt genau den Zustand her, den ein Benutzer beim
		// allerersten Aufbau hat. Auf die frische Sitzung allein ist kein
		// Verlass (siehe Messfallen im Kopf).
		//
		// ERST die Landeseite auszählen lassen, DANN leeren: ihre Antworten
		// treffen sonst NACH dem Leeren ein und legen den Stand gleich wieder
		// an - gemessen als 'kein Stand' erwartet, 'null' bekommen.
		await seiteBereit(seite);
		await ruhe(mitschnitt);
		await seite.evaluate(() => {
			[window.sessionStorage, window.localStorage].forEach((fach) => {
				const weg = [];
				for (let i = 0; i < fach.length; i++) {
					const k = fach.key(i);
					if (k && k.indexOf('oco-zaehler-') === 0) { weg.push(k); }
				}
				weg.forEach((k) => fach.removeItem(k));
			});
		});

		frisch();
		await seite.goto(BASIS + '/index.php/apps/files/?dir=/', { waitUntil: 'domcontentloaded' });
		await seiteBereit(seite);
		await ruhe(mitschnitt);

		// Fehlt das Objekt ganz (Rueckfall auf einen Zaehler ohne diese Auskunft),
		// tragen die Schritte 'undefined' - rot, aber lesbar.
		const gruende0 = (await seite.evaluate(() => window.__ocoZaehlGruende)) || {};
		pruefe(s, 'Aufbau ohne Stand: Grund favoriten', String(gruende0.favoriten), 'kein Stand');
		pruefe(s, 'Aufbau ohne Stand: Grund eingehend', String(gruende0.eingehend), 'kein Stand');
		pruefe(s, 'Aufbau ohne Stand: Grund ausgehend', String(gruende0.ausgehend), 'kein Stand');
		pruefe(s, 'Aufbau ohne Stand: je Gruppe eine Anfrage',
			arten(), 'ausgehend,eingehend,favoriten', JSON.stringify(mitschnitt.map((m) => m.art)));

		const favoritenSoll = await badgeLesen(seite, 'favorites');
		pruefeWahr(s, 'Die Favoritenzahl ist gemessen und schliesst die Testdatei ein',
			favoritenSoll >= 1, 'Plakette: ' + favoritenSoll);

		/* ---- Schritt 1: vier Seitenwechsel, in einem Zug ------------------ */
		frisch();
		const wege = [
			['Favoriten', '/index.php/apps/files/?view=favorites'],
			['Mit Dir geteilt', '/index.php/apps/files/?view=sharingin'],
			['Von Dir geteilt', '/index.php/apps/files/?view=sharingout'],
			['Start', '/index.php/apps/dashboard/']
		];
		const gruendeUnterwegs = [];
		for (const [name, weg] of wege) {
			await seite.goto(BASIS + weg, { waitUntil: 'domcontentloaded' });
			await seiteBereit(seite);
			gruendeUnterwegs.push({
				name,
				gruende: await seite.evaluate(() => window.__ocoZaehlGruende)
			});
		}
		await ruhe(mitschnitt);
		pruefe(s, 'Vier Seitenwechsel: keine einzige Zählanfrage',
			mitschnitt.length, 0, mitschnitt.map((m) => m.art + ' ' + m.url).join(' | '));
		// Ausdruecklich NICHT als Zeichenkette pruefen: fehlt das Objekt ganz,
		// steht dort 'undefined', und ein Muster auf Gruende faende darin nichts
		// - der Schritt waere gruen, ohne etwas gemessen zu haben. Verlangt wird
		// deshalb ein echtes Objekt mit allen drei Feldern, jedes null.
		const gruendeGepruft = gruendeUnterwegs.every((z) => z.gruende
			&& typeof z.gruende === 'object'
			&& ['favoriten', 'eingehend', 'ausgehend'].every((k) => k in z.gruende && z.gruende[k] === null));
		pruefeWahr(s, 'Vier Seitenwechsel: jeder Grund ist null', gruendeGepruft,
			gruendeUnterwegs.map((z) => z.name + ': ' + JSON.stringify(z.gruende)).join('  '));

		/* ---- Schritt 2: F5 ------------------------------------------------ */
		await seite.goto(BASIS + '/index.php/apps/files/?dir=/', { waitUntil: 'domcontentloaded' });
		await seiteBereit(seite);
		frisch();
		await seite.reload({ waitUntil: 'domcontentloaded' });
		await seiteBereit(seite);
		await ruhe(mitschnitt);
		const gruendeF5 = (await seite.evaluate(() => window.__ocoZaehlGruende)) || {};
		pruefe(s, 'Neu geladen: Grund favoriten', String(gruendeF5.favoriten), 'neu geladen');
		pruefe(s, 'Neu geladen: Grund eingehend', String(gruendeF5.eingehend), 'neu geladen');
		pruefe(s, 'Neu geladen: Grund ausgehend', String(gruendeF5.ausgehend), 'neu geladen');
		pruefe(s, 'Neu geladen: je Gruppe eine Anfrage',
			arten(), 'ausgehend,eingehend,favoriten', JSON.stringify(mitschnitt.map((m) => m.art)));

		/* ---- Schritt 3: eine gewöhnliche Datei löschen -------------------- */
		// Kein Stern, keine Freigabe - der Beobachter erkennt die Zeile als
		// folgenlos (artDerZeile liefert null) und zählt nicht nach.
		const zeileGewoehnlich = await seite.evaluate((n) => {
			const tr = document.querySelector('tr[data-file="' + n + '"]');
			return tr ? { tags: tr.getAttribute('data-tags') || '',
				freigaben: tr.getAttribute('data-share-types') || '' } : null;
		}, DATEIEN.gewoehnlich);
		pruefeWahr(s, 'Die gewöhnliche Testdatei steht in der Liste und ist wirklich gewöhnlich',
			!!zeileGewoehnlich && !zeileGewoehnlich.tags && !zeileGewoehnlich.freigaben,
			JSON.stringify(zeileGewoehnlich));

		frisch();
		await zeileLoeschen(seite, DATEIEN.gewoehnlich);
		await ruhe(mitschnitt);
		pruefe(s, 'Gewöhnliche Datei gelöscht: keine Zählanfrage',
			mitschnitt.length, 0, mitschnitt.map((m) => m.art).join(','));

		/* ---- Schritt 4: eine favorisierte Datei löschen ------------------- */
		frisch();
		await zeileLoeschen(seite, DATEIEN.favorit);
		const nachLoeschen = await badgeWartenAuf(seite, 'favorites', favoritenSoll - 1);
		await ruhe(mitschnitt);
		pruefeWahr(s, 'Favorit gelöscht: die Favoriten sind nachgezählt worden',
			mitschnitt.some((m) => m.art === 'favoriten'),
			mitschnitt.map((m) => m.art).join(',') || 'nichts');
		pruefeWahr(s, 'Favorit gelöscht: die Zahl stimmt danach',
			nachLoeschen, 'erwartet ' + (favoritenSoll - 1)
				+ ', ist ' + await badgeLesen(seite, 'favorites'));

		/* ---- Schritt 5: Stern setzen und wieder entfernen ----------------- */
		const sternKnopf = seite.locator('tr[data-file="' + DATEIEN.stern + '"] a.action-favorite');
		await sternKnopf.waitFor({ state: 'visible', timeout: 15000 });

		frisch();
		await sternKnopf.click();
		const nachSetzen = await badgeWartenAuf(seite, 'favorites', favoritenSoll);
		await ruhe(mitschnitt);
		pruefeWahr(s, 'Stern gesetzt: die Favoriten sind nachgezählt worden',
			mitschnitt.some((m) => m.art === 'favoriten'),
			mitschnitt.map((m) => m.art).join(',') || 'nichts');
		pruefeWahr(s, 'Stern gesetzt: die Zahl zieht nach',
			nachSetzen, 'erwartet ' + favoritenSoll + ', ist ' + await badgeLesen(seite, 'favorites'));

		frisch();
		await sternKnopf.click();
		const nachEntfernen = await badgeWartenAuf(seite, 'favorites', favoritenSoll - 1);
		await ruhe(mitschnitt);
		pruefeWahr(s, 'Stern entfernt: die Favoriten sind nachgezählt worden',
			mitschnitt.some((m) => m.art === 'favoriten'),
			mitschnitt.map((m) => m.art).join(',') || 'nichts');
		pruefeWahr(s, 'Stern entfernt: die Zahl zieht nach',
			nachEntfernen, 'erwartet ' + (favoritenSoll - 1)
				+ ', ist ' + await badgeLesen(seite, 'favorites'));

		/* ---- Aufräumen: erst die Ablage, dann der Papierkorb -------------- */
		await wegraeumen(api, seite);
	} catch (e) {
		pruefeWahr(s, 'Der Lauf ist ohne Abbruch durchgekommen', false,
			String(e && e.message).split('\n')[0]);
		// Auch nach einem Abbruch aufräumen - sonst bleibt Streu liegen.
		await wegraeumen(api, seite).catch(() => {});
	} finally {
		if (browser) { await browser.close(); }
		await api.dispose();
	}

	const fehler = bericht(s, 'Zählerlast der Seitenleiste');
	process.exit(fehler ? 1 : 0);
})();
