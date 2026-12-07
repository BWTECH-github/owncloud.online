/**
 * Paket E, Screen 4 - die Filterchips der Suche.
 *
 * Geprueft wird nicht, ob Chips dastehen, sondern ob sie wirken - und zwar
 * serverseitig. Der Beweis liegt in den Bildern: der Bestand traegt vierzig
 * Textdateien und sechs Bilder, die Suche liefert dreissig Treffer je Seite.
 * Wer erst im Browser filtert, findet unter den ersten dreissig Treffern
 * hoechstens zufaellig ein Bild. Erscheinen nach dem Klick auf "Bilder" alle
 * sechs, hat der Server gefiltert.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
'use strict';

const { chromium } = require('playwright');
const { FEHLT, pruefe, pruefeWahr, bericht } = require('./messhelfer');
// Die Filterleiste steht nur bei offener Suche. Der Durchgang in
// barrierefreiheit.js sieht sie deshalb nie - hier laeuft dieselbe Pruefung
// auf der Seite mit geoeffneter Trefferliste.
const { pruefungImBrowser } = require('./barrierefreiheit');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-e-screen4.js');
	process.exit(2);
}

const s = [];

/** Die Datei, die fuer den Freigabenfilter geteilt wird. */
const GETEILT = 'probe-3.txt';
/** Der Ordner, der fuer den Freigabenfilter geteilt wird. */
const GETEILTER_ORDNER = 'probe-ordner-zwei';
/** Eine Datei darin - sie hat keine eigene Freigabe. */
const DATEI_IM_ORDNER = 'probe-innen.txt';

/**
 * Legt eine Datei in einem Ordner an (WebDAV).
 *
 * Fuer die Gegenprobe zur Ordnerfreigabe: diese Datei bekommt keine eigene
 * Freigabe, sie liegt nur in einem freigegebenen Ordner.
 */
async function dateiAnlegen(seite, pfad) {
	return seite.evaluate(async (p) => {
		const antwort = await fetch(
			OC.linkToRemoteBase('dav') + '/files/' + encodeURIComponent(OC.getCurrentUser().uid) + p,
			{
				method: 'PUT',
				headers: { requesttoken: OC.requestToken },
				credentials: 'same-origin',
				body: 'Inhalt fuer die Gegenprobe'
			}
		);
		return antwort.status;
	}, pfad);
}

async function dateiLoeschen(seite, pfad) {
	await seite.evaluate(async (p) => {
		await fetch(
			OC.linkToRemoteBase('dav') + '/files/' + encodeURIComponent(OC.getCurrentUser().uid) + p,
			{
				method: 'DELETE',
				headers: { requesttoken: OC.requestToken },
				credentials: 'same-origin'
			}
		);
	}, pfad);
}

/**
 * Legt eine oeffentliche Freigabe an und gibt ihre Kennung zurueck.
 *
 * Ueber die OCS-Schnittstelle, nicht ueber die Oberflaeche: geprueft wird der
 * Filter, nicht der Freigabedialog.
 */
async function freigabeAnlegen(seite, pfad) {
	return seite.evaluate(async (name) => {
		const daten = new URLSearchParams();
		daten.set('path', name);
		daten.set('shareType', '3');
		const antwort = await fetch(
			OC.linkToOCS('apps/files_sharing/api/v1', 2) + 'shares?format=json',
			{
				method: 'POST',
				headers: {
					requesttoken: OC.requestToken,
					'Content-Type': 'application/x-www-form-urlencoded'
				},
				credentials: 'same-origin',
				body: daten.toString()
			}
		);
		const json = await antwort.json();
		return (json && json.ocs && json.ocs.data) ? json.ocs.data.id : null;
	}, pfad);
}

async function freigabeLoeschen(seite, kennung) {
	if (!kennung) {
		return;
	}
	await seite.evaluate(async (id) => {
		await fetch(
			OC.linkToOCS('apps/files_sharing/api/v1', 2) + 'shares/' + id + '?format=json',
			{
				method: 'DELETE',
				headers: { requesttoken: OC.requestToken },
				credentials: 'same-origin'
			}
		);
	}, kennung);
}

/**
 * Klickt einen Chip und wartet auf die Antwort des Servers.
 *
 * Eine feste Wartezeit reicht nicht: die Antwort kam auf einer frisch
 * gestarteten Instanz einmal nach acht Sekunden, und der Lauf mass dann noch
 * die Liste des vorigen Filters - sechs Bilder statt zwei Ordner. Gewartet
 * wird deshalb auf die Antwort selbst.
 */
async function klickUndWarten(seite, selektor) {
	const antwort = seite.waitForResponse(
		(r) => r.url().indexOf('index.php/core/search') >= 0,
		{ timeout: 90000 }
	);
	await seite.click(selektor);
	await antwort;
	// Kurz nachlaufen lassen: die Zeilen werden erst im Rueckruf gezeichnet.
	await seite.waitForTimeout(1200);
}

/** Wartet, bis die Trefferliste eine neue Antwort verarbeitet hat. */
async function sucheAbwarten(seite) {
	await seite.waitForTimeout(6000);
}

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 1440, height: 900 } });

	// Die Anfragen werden mitgeschnitten: ob der Filter beim Server ankommt,
	// steht in der Adresse, nicht im Bild.
	let freigabeKennung = null;
	let ordnerFreigabe = null;
	const anfragen = [];
	seite.on('request', (r) => {
		if (r.url().indexOf('core/search') >= 0) {
			anfragen.push(r.url());
		}
	});

	try {
		await seite.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
		await seite.fill('#user', NUTZER);
		await seite.fill('#password', PASSWORT);
		await seite.click('#submit');
		await seite.waitForLoadState('domcontentloaded');

		// Gesucht wird aus einem Unterordner heraus: Treffer, die im gerade
		// geoeffneten Ordner liegen, laesst die Trefferliste bewusst aus (sie
		// stehen dort schon). Vom Wurzelordner aus waere die Liste leer.
		await seite.goto(`${BASIS}/index.php/apps/files?dir=/probe-ordner-eins`,
			{ waitUntil: 'domcontentloaded' });
		await seite.waitForSelector('#searchbox', { timeout: 30000 });

		// Eine eigene Freigabe fuer den Chip "Nur Freigaben". Sie wird am Ende
		// wieder entfernt - ein Lauf, der Freigaben zuruecklaesst, veraendert
		// die Instanz fuer den naechsten.
		freigabeKennung = await freigabeAnlegen(seite, '/' + GETEILT);

		// Zweiter Fall: ein freigegebener ORDNER. Die Datei darin bekommt keine
		// eigene Freigabe - fuer den Eigentuemer liegt sie auf dem eigenen
		// Speicher, ist also weder 'shared' noch in der Freigabeliste. Genau
		// dieser Fall fiel in der ersten Fassung durch den Filter.
		await dateiAnlegen(seite, '/' + GETEILTER_ORDNER + '/' + DATEI_IM_ORDNER);
		ordnerFreigabe = await freigabeAnlegen(seite, '/' + GETEILTER_ORDNER);

		// Die Suche haengt an keyup, nicht an 'input' - fill() allein loest
		// sie nicht aus.
		await seite.click('#searchbox');
		await seite.type('#searchbox', 'probe', { delay: 60 });
		await seite.waitForSelector('#searchresults tr.result', { timeout: 90000 });
		await sucheAbwarten(seite);

		// --- Die Leiste steht ----------------------------------------------
		const leiste = await seite.evaluate(() => {
			const l = document.querySelector('.oco-search-filters');
			if (!l) {
				return null;
			}
			const gruppen = l.querySelectorAll('.oco-chip-group');
			const chip = l.querySelector('.oco-chip--filter');
			const r = chip ? chip.getBoundingClientRect() : null;
			return {
				sichtbar: !l.hidden && l.getBoundingClientRect().height > 0,
				gruppen: gruppen.length,
				arten: gruppen[0] ? gruppen[0].querySelectorAll('.oco-chip').length : 0,
				zeiten: gruppen[1] ? gruppen[1].querySelectorAll('.oco-chip').length : 0,
				chipHoehe: r ? Math.round(r.height) : null,
				// Das Trefferfeld ist ueber ::after auf 44 gezogen. Gemessen
				// wird es dort, wo es zaehlt: vier Pixel ueber der sichtbaren
				// Kante muss der Klick noch den Chip treffen.
				trifftUeberKante: chip
					? document.elementFromPoint(r.left + r.width / 2, r.top - 4) === chip
					: null,
				rolle: l.getAttribute('role'),
				benannt: !!l.getAttribute('aria-label')
			};
		});

		pruefeWahr(s, 'Die Filterleiste steht ueber der Trefferliste',
			leiste ? leiste.sichtbar : FEHLT);
		pruefe(s, 'Vier Chipgruppen (Art, Zeit, Person, Freigaben)',
			leiste ? leiste.gruppen : FEHLT, 4);
		pruefe(s, 'Sechs Chips fuer die Art', leiste ? leiste.arten : FEHLT, 6);
		pruefe(s, 'Vier Chips fuer den Zeitraum', leiste ? leiste.zeiten : FEHLT, 4);
		pruefe(s, 'Chiphoehe nach dem Entwurf', leiste ? leiste.chipHoehe : FEHLT, 34);
		pruefeWahr(s, 'Trefferfeld reicht ueber die sichtbare Kante hinaus (44)',
			leiste ? leiste.trifftUeberKante : FEHLT);
		pruefe(s, 'Die Leiste ist eine benannte Gruppe',
			leiste ? leiste.rolle : FEHLT, 'group');
		pruefeWahr(s, 'Die Gruppe traegt einen Namen', leiste ? leiste.benannt : FEHLT);

		// --- Die Leiste nennt die Dauer -------------------------------------
		//
		// Sie steht in der Leiste und nicht in '#status': das ist die
		// Live-Region der Trefferliste, in die der Kern die Trefferzahl
		// schreibt. Ein zweiter Schreibzugriff dort loeste eine zweite Ansage
		// aus - dieselbe Information zweimal, die zweite mitten in der ersten.
		const zeilen = await seite.evaluate(() => {
			const st = document.querySelector('#searchresults #status');
			const d = document.querySelector('.oco-search-dauer');
			return {
				status: st ? st.textContent.trim() : null,
				dauer: d ? d.textContent.trim() : null
			};
		});
		pruefeWahr(s, 'Die Leiste nennt die Dauer',
			zeilen.dauer === null ? FEHLT : /gefunden in .* s/.test(zeilen.dauer),
			zeilen.dauer || '');
		// Deutsch schreibt "0,12", nicht "0.12". Eine erste Fassung fragte nach
		// OC.getLanguage - das gibt es nicht, also stand dort immer die
		// englische Schreibweise.
		pruefeWahr(s, 'mit dem Dezimaltrenner der Oberflaeche',
			zeilen.dauer === null ? FEHLT : /\d,\d\d/.test(zeilen.dauer),
			zeilen.dauer || '');
		pruefeWahr(s, 'Die Live-Region traegt nur die Zahl des Kerns',
			zeilen.status === null ? FEHLT : zeilen.status.indexOf('gefunden in') < 0,
			zeilen.status || '');

		const gesamtVorher = await seite.evaluate(
			() => document.querySelectorAll('#searchresults tr.result').length);
		pruefeWahr(s, 'Ohne Filter stehen Treffer in der Liste', gesamtVorher > 0,
			gesamtVorher + ' Zeilen');

		// --- Bilder ---------------------------------------------------------
		await klickUndWarten(seite,
			'.oco-search-filters .oco-chip-group:nth-of-type(1) .oco-chip:nth-child(4)');

		const bilder = await seite.evaluate(() => {
			const zeilen = Array.from(document.querySelectorAll('#searchresults tr.result'));
			const namen = zeilen.map((tr) => {
				const n = tr.querySelector('td.info .name');
				return n ? n.textContent.trim() : '';
			});
			return {
				anzahl: namen.length,
				nurPng: namen.length > 0 && namen.every((n) => /\.png$/.test(n)),
				gedrueckt: (function () {
					const c = document.querySelectorAll(
						'.oco-search-filters .oco-chip-group:nth-of-type(1) .oco-chip');
					return c[3] ? c[3].getAttribute('aria-pressed') : null;
				}()),
				zuruecksetzen: (function () {
					const z = document.querySelector('.oco-chip--reset');
					return z ? !z.hidden : null;
				}())
			};
		});

		pruefe(s, 'Der Bilderfilter findet alle sechs Bilder',
			bilder.anzahl === null ? FEHLT : bilder.anzahl, 6);
		pruefeWahr(s, 'In der Liste stehen nur Bilder', bilder.nurPng);
		pruefe(s, 'Der Chip "Bilder" ist gedrueckt',
			bilder.gedrueckt === null ? FEHLT : bilder.gedrueckt, 'true');
		pruefeWahr(s, '"Filter zuruecksetzen" erscheint', bilder.zuruecksetzen);

		const letzte = anfragen[anfragen.length - 1] || '';
		pruefeWahr(s, 'Der Filter geht an den Server',
			letzte.indexOf('kind=image') >= 0 && letzte.indexOf('meta=1') >= 0,
			letzte.replace(/^.*core\/search/, 'core/search').slice(0, 120));

		// --- Ordner ----------------------------------------------------------
		await klickUndWarten(seite,
			'.oco-search-filters .oco-chip-group:nth-of-type(1) .oco-chip:nth-child(2)');
		const ordner = await seite.evaluate(() => {
			const zeilen = Array.from(document.querySelectorAll('#searchresults tr.result'));
			return {
				anzahl: zeilen.length,
				ohnePunkt: zeilen.every((tr) => {
					const n = tr.querySelector('td.info .name');
					return n && n.textContent.indexOf('.') < 0;
				})
			};
		});
		pruefe(s, 'Der Ordnerfilter findet beide Probeordner',
			ordner.anzahl === null ? FEHLT : ordner.anzahl, 2);
		pruefeWahr(s, 'Unter den Ordnertreffern steht keine Datei', ordner.ohnePunkt);

		// --- Zeitraum ---------------------------------------------------------
		await klickUndWarten(seite,
			'.oco-search-filters .oco-chip-group:nth-of-type(2) .oco-chip:nth-child(2)');
		const zeitAnfrage = anfragen[anfragen.length - 1] || '';
		pruefeWahr(s, 'Der Zeitraum geht als Tageszahl an den Server',
			zeitAnfrage.indexOf('days=7') >= 0,
			zeitAnfrage.replace(/^.*core\/search/, 'core/search').slice(0, 120));

		// Der Bestand ist eben erst angelegt worden - sieben Tage muessen ihn
		// alle enthalten. Bliebe die Liste leer, filterte der Zeitraum falsch.
		const nachZeit = await seite.evaluate(
			() => document.querySelectorAll('#searchresults tr.result').length);
		pruefe(s, 'Der frische Bestand ueberlebt "Letzte 7 Tage"',
			nachZeit === null ? FEHLT : nachZeit, 2);

		// --- Nur Freigaben ------------------------------------------------------
		//
		// Dieser Chip nimmt als einziger einen anderen Weg im Server: er fragt
		// zusaetzlich die eigenen Freigaben ab (ResultFilter::ownShareIds).
		// Ohne einen Lauf hierdurch bliebe genau der Zweig ungeprueft, der
		// Klassenkonstanten und Freigabeanbieter anfasst.
		await klickUndWarten(seite, '.oco-chip--reset');
		await klickUndWarten(seite,
			'.oco-search-filters .oco-chip-group:nth-of-type(4) .oco-chip');

		const freigaben = await seite.evaluate(() => {
			const zeilen = Array.from(document.querySelectorAll('#searchresults tr.result'));
			return {
				anzahl: zeilen.length,
				namen: zeilen.map((tr) => {
					const n = tr.querySelector('td.info .name');
					return n ? n.textContent.trim() : '';
				}),
				gedrueckt: (function () {
					const c = document.querySelector(
						'.oco-search-filters .oco-chip-group:nth-of-type(4) .oco-chip');
					return c ? c.getAttribute('aria-pressed') : null;
				}())
			};
		});
		const freigabeAnfrage = anfragen[anfragen.length - 1] || '';

		pruefe(s, 'Der Chip "Nur Freigaben" ist gedrueckt',
			freigaben.gedrueckt === null ? FEHLT : freigaben.gedrueckt, 'true');
		pruefeWahr(s, 'Er geht als eigener Parameter an den Server',
			freigabeAnfrage.indexOf('sharedOnly=1') >= 0,
			freigabeAnfrage.replace(/^.*core\/search/, 'core/search').slice(0, 120));
		// Der Lauf legt vorher eine oeffentliche Freigabe auf probe-3.txt an.
		// Sie muss uebrig bleiben, und die Liste muss kuerzer sein als ohne
		// Filter - sonst filtert der Chip gar nicht.
		pruefeWahr(s, 'Die geteilte Datei ueberlebt den Filter',
			freigaben.namen.indexOf(GETEILT) >= 0, freigaben.namen.join(', '));
		// Der haeufigere Fall: eine Datei IM freigegebenen Ordner. Sie traegt
		// keine eigene Freigabe und liegt auf dem eigenen Speicher.
		pruefeWahr(s, 'Auch die Datei im freigegebenen Ordner bleibt',
			freigaben.namen.indexOf(DATEI_IM_ORDNER) >= 0, freigaben.namen.join(', '));
		pruefeWahr(s, 'Ungeteilte Treffer fallen heraus',
			freigaben.anzahl > 0 && freigaben.anzahl < gesamtVorher,
			freigaben.anzahl + ' von ' + gesamtVorher);

		// --- Zuruecksetzen -----------------------------------------------------
		await klickUndWarten(seite, '.oco-chip--reset');
		const zurueck = await seite.evaluate(() => ({
			zeilen: document.querySelectorAll('#searchresults tr.result').length,
			gedrueckteArt: (function () {
				const c = document.querySelectorAll(
					'.oco-search-filters .oco-chip-group:nth-of-type(1) .oco-chip');
				return c[0] ? c[0].getAttribute('aria-pressed') : null;
			}()),
			resetVersteckt: (function () {
				const z = document.querySelector('.oco-chip--reset');
				return z ? z.hidden : null;
			}())
		}));
		pruefe(s, 'Nach dem Zuruecksetzen steht wieder die volle Liste',
			zurueck.zeilen === null ? FEHLT : zurueck.zeilen, gesamtVorher);
		pruefe(s, 'Der Chip "Alle" ist wieder gedrueckt',
			zurueck.gedrueckteArt === null ? FEHLT : zurueck.gedrueckteArt, 'true');
		pruefeWahr(s, '"Zuruecksetzen" verschwindet wieder', zurueck.resetVersteckt);

		// --- Die alte Antwortform bleibt -----------------------------------------
		//
		// Der Endpunkt liefert nur mit 'meta' das Objekt mit Trefferzahl und
		// Personen. Ohne den Parameter muss er weiterhin das flache Feld
		// liefern - daran haengt jede App, die die Suche des Kerns benutzt.
		const alteForm = await seite.evaluate(async () => {
			const antwort = await fetch(
				OC.generateUrl('core/search') + '?query=probe&size=5',
				{ headers: { requesttoken: OC.requestToken }, credentials: 'same-origin' });
			const daten = await antwort.json();
			return {
				istFeld: Array.isArray(daten),
				anzahl: Array.isArray(daten) ? daten.length : -1,
				hatMeta: !Array.isArray(daten) && daten && daten.total !== undefined
			};
		});
		pruefeWahr(s, 'Ohne "meta" bleibt die Antwort ein flaches Feld', alteForm.istFeld);
		pruefeWahr(s, 'Die alte Form traegt Treffer', alteForm.anzahl > 0,
			alteForm.anzahl + ' Treffer');
		pruefeWahr(s, 'Die alte Form traegt keine Metadaten', alteForm.hatMeta === false);

		// --- Barrierefreiheit bei offener Suche --------------------------------
		const barriere = await seite.evaluate(pruefungImBrowser);
		pruefeWahr(s, 'Die Seite mit offener Filterleiste wurde gemessen',
			barriere.gemessen.bedienelemente > 0,
			JSON.stringify(barriere.gemessen));
		pruefe(s, 'und traegt keinen Befund', barriere.befunde.length, 0,
			barriere.befunde.slice(0, 4)
				.map((b) => b.regel + ' ' + b.wo + ': ' + b.text).join(' | '));

		// --- Die Leiste verschwindet mit der Liste ------------------------------
		await seite.fill('#searchbox', '');
		await seite.keyboard.press('Escape');
		await seite.waitForTimeout(800);
		const nachEsc = await seite.evaluate(() => {
			const l = document.querySelector('.oco-search-filters');
			const e = document.getElementById('searchresults');
			return {
				leisteWeg: l ? l.hidden : null,
				listeWeg: e ? e.classList.contains('hidden') : null
			};
		});
		pruefeWahr(s, 'Mit der Trefferliste verschwindet auch die Leiste',
			nachEsc.leisteWeg);
		pruefeWahr(s, 'Die Trefferliste ist zu', nachEsc.listeWeg);
	} finally {
		try {
			await freigabeLoeschen(seite, freigabeKennung);
			await freigabeLoeschen(seite, ordnerFreigabe);
			await dateiLoeschen(seite, '/' + GETEILTER_ORDNER + '/' + DATEI_IM_ORDNER);
		} catch (e) {
			console.log("Hinweis: Freigabe konnte nicht entfernt werden: " + e.message);
		}
		await browser.close();
	}

	const fehler = bericht(s, 'Screen 4 - Filterchips der Suche');
	process.exit(fehler ? 1 : 0);
})();
