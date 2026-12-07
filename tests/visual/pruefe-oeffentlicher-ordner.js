/**
 * Der "Neu"-Knopf auf der öffentlichen Ordnerseite - beide Fälle.
 *
 * Diese Falle ist viermal wiedergekommen: eine Regel aus
 * core/css/owncloud-online-modern.css setzt am Behälter des Knopfes
 * `display: inline-flex !important` und schlägt damit die Klasse `.hidden`,
 * die der Kern selbst anhängt, wenn der Ordner kein CREATE-Recht trägt
 * (FileList.setDirectoryPermissions). Auf einem Nur-Lese-Freigabelink stand
 * der Knopf dann sichtbar da, das Menü bot "Hochladen" und "Ordner" an, und
 * beides lief serverseitig in 403 - ein Versprechen ohne Deckung.
 *
 * Warum ausgerechnet dort: TemplateLayout::dropLegacyDesignLayer() nimmt
 * dieses Blatt bei renderAs 'user' heraus; ausgeliefert wird es nur noch auf
 * den Gastseiten. Die öffentliche Freigabeseite ist der einzige Ort, an dem
 * die Regel heute noch landet.
 *
 * BEIDE FÄLLE, IMMER. Ein Test nur am Nur-Lese-Link wäre grün, egal ob man
 * den Knopf richtig oder pauschal ausgeblendet hat. Erst die Gegenprobe am
 * Schreib-Link - mit einem echten Upload, nicht nur einem offenen Menü -
 * unterscheidet den Fix von einer Verschlimmbesserung.
 *
 * SEIT DEM UMBAU VOM 28.08. ist der Wächter zweiteilig: dieses Skript hält
 * weiter die eine Frage fest, an der es viermal gescheitert ist - ist der
 * Knopf auf einem Nur-Lese-Link WEG und auf einem Schreib-Link BEDIENBAR, mit
 * echtem Upload belegt. Alles Gestalterische (Kartenkopf, Pillenform, Menü,
 * Ziehfläche, Kontraste, alle acht Varianten, alle vier Fensterbreiten) steht
 * in tests/visual/pruefe-linkseite.js und wird hier bewusst NICHT noch einmal
 * geprüft - zwei Skripte, die dasselbe messen, veralten getrennt.
 *
 * Das Skript legt seine Prüfdaten selbst an und räumt sie selbst wieder weg.
 *
 * Aufruf: OC_PASSWORD=... node tests/visual/pruefe-oeffentlicher-ordner.js
 * Rückgabe: 0 wenn alles besteht, sonst 1.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { FEHLT, pruefe, bericht } = require('./messhelfer');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;
if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-oeffentlicher-ordner.js');
	process.exit(2);
}

const KOPF = {
	Authorization: 'Basic ' + Buffer.from(BENUTZER + ':' + PASSWORT).toString('base64'),
	'OCS-APIREQUEST': 'true'
};
const ORDNER = 'oco-pruefordner-' + Date.now();
const DAV = BASIS + '/remote.php/webdav/';
const befunde = [];

async function dav(methode, pfad, koerper) {
	const a = await fetch(DAV + pfad, { method: methode, headers: KOPF, body: koerper });
	return a.status;
}

/**
 * Freigabe anlegen.
 *
 * OCS v2, nicht v1: v1 antwortet auf denselben Aufruf mit 404 "Wrong path,
 * file/folder doesn't exist", obwohl der Ordner per PROPFIND da ist. Wer v1
 * nimmt, sucht den Fehler danach im Pfad statt in der API-Fassung.
 */
async function freigabe(pfad, rechte) {
	const daten = new URLSearchParams({
		path: '/' + pfad, shareType: '3', permissions: String(rechte)
	});
	const a = await fetch(BASIS + '/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json', {
		method: 'POST', headers: KOPF, body: daten
	});
	const j = await a.json();
	const d = j && j.ocs && j.ocs.data;
	if (!d || !d.token) {
		throw new Error('Freigabe fehlgeschlagen: ' + JSON.stringify(j).slice(0, 300));
	}
	return { id: d.id, token: d.token };
}

async function freigabeWeg(id) {
	await fetch(BASIS + '/ocs/v2.php/apps/files_sharing/api/v1/shares/' + id + '?format=json', {
		method: 'DELETE', headers: KOPF
	});
}

/** Zustand des Knopfes auf der öffentlichen Seite - im Browser ausgeführt. */
const zustand = () => {
	const b = document.querySelector('#controls .actions.creatable');
	const knopf = document.querySelector('#controls .actions.creatable .button.new');
	if (!b) {
		return { fehlt: true };
	}
	const r = knopf ? knopf.getBoundingClientRect() : null;
	let treffer = null;
	if (r && r.width > 0) {
		// Echte Trefferprobe an der gemessenen Mitte: display none allein
		// beweist noch nicht, dass an der Stelle nichts Klickbares liegt.
		const e = document.elementFromPoint(
			Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2));
		treffer = e ? e.tagName.toLowerCase() : null;
	}
	return {
		fehlt: false,
		rechte: (document.querySelector('#permissions') || {}).value,
		versteckt: b.classList.contains('hidden'),
		display: getComputedStyle(b).display,
		// offsetParent ist hier belastbar: der Knopf wird über display
		// verborgen, nicht über visibility.
		sichtbar: !!b.offsetParent,
		breite: r ? Math.round(r.width) : 0,
		hoehe: r ? Math.round(r.height) : 0,
		treffer
	};
};

(async () => {
	let links = null;
	let browser = null;
	try {
		// --- Prüfdaten anlegen ------------------------------------------
		await dav('MKCOL', ORDNER);
		await dav('MKCOL', ORDNER + '/Unterordner');
		await dav('PUT', ORDNER + '/inhalt.txt', 'Inhalt der Pruefdatei.\n');
		await dav('PUT', ORDNER + '/Unterordner/tief.txt', 'Datei im Unterordner.\n');
		links = {
			lesen: await freigabe(ORDNER, 1),
			schreiben: await freigabe(ORDNER, 15)
		};

		browser = await chromium.launch();
		const kontext = await browser.newContext({
			viewport: { width: 1440, height: 900 }, acceptDownloads: true
		});
		await kontext.route('**/*', (route) => route.continue({
			headers: Object.assign({}, route.request().headers(), {
				'cache-control': 'no-cache', pragma: 'no-cache'
			})
		}));
		const seite = await kontext.newPage();

		// --- (a) Nur-Lese-Link ------------------------------------------
		await seite.goto(BASIS + '/s/' + links.lesen.token, { waitUntil: 'domcontentloaded', timeout: 90000 });
		// Auf eine Bedingung warten, nicht auf Sekunden. Und nicht auf
		// #emptycontent: das gibt es immer, nur versteckt.
		await seite.waitForFunction(
			() => document.querySelectorAll('#fileList tr[data-file]').length > 0,
			null, { timeout: 30000 });
		const a = await seite.evaluate(zustand);

		pruefe(befunde, 'a · Behälter im DOM (Vorbedingung)', a.fehlt ? FEHLT : 'ja', 'ja');
		pruefe(befunde, 'a · Kern hängt .hidden an', a.versteckt, true,
			'gesetzt von FileList.setDirectoryPermissions aus der DAV-Antwort');
		pruefe(befunde, 'a · Rechte ohne CREATE', a.rechte, '17', 'READ 1 + SHARE 16');
		pruefe(befunde, 'a · Knopf display none', a.display, 'none');
		pruefe(befunde, 'a · Knopf ohne offsetParent', a.sichtbar, false);
		pruefe(befunde, 'a · Knopf ohne Fläche', a.breite + 'x' + a.hoehe, '0x0');
		pruefe(befunde, 'a · nichts Klickbares an der alten Stelle',
			a.treffer === null ? 'ja' : a.treffer, 'ja');

		// Die Seite muss weiter funktionieren: Ordner betreten ...
		const ziel = await seite.evaluate(() => {
			const l = document.querySelector('#fileList tr[data-file="Unterordner"] a.name');
			if (!l) { return null; }
			// Nicht die Mitte von a.name treffen: links davon liegt die
			// Auswahlspalte, deren <label> den Klick abfängt.
			const n = l.querySelector('.nametext') || l;
			const r = n.getBoundingClientRect();
			const x = Math.round(r.left + Math.min(30, r.width / 2));
			const y = Math.round(r.top + r.height / 2);
			const e = document.elementFromPoint(x, y);
			return { x, y, drin: !!(e && l.contains(e)) };
		});
		pruefe(befunde, 'a · Ordnerzeile ist anklickbar', ziel ? ziel.drin : FEHLT, true);
		if (ziel && ziel.drin) {
			await seite.mouse.click(ziel.x, ziel.y);
		}
		let drin = { treffer: FEHLT, display: FEHLT };
		try {
			await seite.waitForFunction(
				() => !!document.querySelector('#fileList tr[data-file="tief.txt"]'),
				null, { timeout: 30000 });
			drin = await seite.evaluate(() => ({
				treffer: 'ja',
				display: getComputedStyle(document.querySelector('#controls .actions.creatable')).display
			}));
		} catch (e) { /* bleibt FEHLT */ }
		pruefe(befunde, 'a · Unterordner betreten', drin.treffer, 'ja');
		pruefe(befunde, 'a · Knopf bleibt auch im Unterordner weg', drin.display, 'none');

		// ... und Herunterladen.
		let inhalt = FEHLT;
		try {
			const [dl] = await Promise.all([
				seite.waitForEvent('download', { timeout: 30000 }),
				// Ein Klick auf eine .txt-Datei öffnet sie im Texteditor (die
				// Standardaktion), er lädt nicht herunter. Geprüft wird der
				// Herunterladeweg der Liste selbst.
				seite.evaluate(() => {
					const liste = (OCA.Sharing && OCA.Sharing.PublicApp && OCA.Sharing.PublicApp.fileList)
						|| OCA.Files.App.fileList;
					window.location.href = liste.getDownloadUrl('tief.txt');
				})
			]);
			const strom = await dl.createReadStream();
			let roh = '';
			for await (const teil of strom) { roh += teil.toString(); }
			inhalt = roh.trim();
		} catch (e) { /* bleibt FEHLT */ }
		pruefe(befunde, 'a · Datei herunterladen', inhalt, 'Datei im Unterordner.');

		// --- (b) Schreib-Link: die Gegenprobe ---------------------------
		await seite.goto(BASIS + '/s/' + links.schreiben.token, { waitUntil: 'domcontentloaded', timeout: 90000 });
		await seite.waitForFunction(
			() => document.querySelectorAll('#fileList tr[data-file]').length > 0,
			null, { timeout: 30000 });
		const b = await seite.evaluate(zustand);

		pruefe(befunde, 'b · Rechte mit CREATE', b.rechte, '31');
		pruefe(befunde, 'b · Kern hängt kein .hidden an', b.versteckt, false);
		pruefe(befunde, 'b · Knopf sichtbar', b.sichtbar, true);
		pruefe(befunde, 'b · Knopf trägt Fläche', b.breite > 0 && b.hoehe > 0, true,
			b.breite + 'x' + b.hoehe);

		let menue = FEHLT;
		try {
			await seite.click('#controls .actions.creatable .button.new', { timeout: 10000 });
			await seite.waitForFunction(() => {
				const m = document.querySelector('.newFileMenu');
				return m && getComputedStyle(m).display !== 'none';
			}, null, { timeout: 10000 });
			menue = await seite.evaluate(
				() => document.querySelectorAll('.newFileMenu .menuitem').length);
		} catch (e) { /* bleibt FEHLT */ }
		pruefe(befunde, 'b · Neu-Menü öffnet sich', menue === FEHLT ? FEHLT : menue > 0, true,
			'Einträge: ' + menue);

		// Der eigentliche Beweis: eine echte Datei hochladen.
		const name = 'hochlade-probe.txt';
		// Der Browser laedt unter dem BASISNAMEN der lokalen Datei hoch. Wer
		// den Zeitstempel in den Dateinamen schreibt statt in den Ordnernamen,
		// sucht danach im Verzeichnis nach einem Namen, den es dort nie gab -
		// der Upload gelingt (PUT 201) und der Test faellt trotzdem durch.
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oco-pruef-'));
		const tmp = path.join(tmpDir, name);
		fs.writeFileSync(tmp, 'Gegenprobe fuer den Schreibfall.\n');
		let hoch = FEHLT;
		try {
			await seite.setInputFiles('#file_upload_start', tmp);
			await seite.waitForFunction(
				(n) => !!document.querySelector('#fileList tr[data-file="' + n + '"]'),
				name, { timeout: 60000 });
			hoch = 'ja';
		} catch (e) { /* bleibt FEHLT */ }
		fs.rmSync(tmpDir, { recursive: true, force: true });
		pruefe(befunde, 'b · Upload erscheint in der Liste', hoch, 'ja');

		// Unabhängig vom DOM des laufenden Fensters nachweisen.
		await seite.goto(BASIS + '/s/' + links.schreiben.token, { waitUntil: 'domcontentloaded', timeout: 90000 });
		await seite.waitForFunction(
			() => document.querySelectorAll('#fileList tr[data-file]').length > 0,
			null, { timeout: 30000 });
		const nachweis = await seite.evaluate(
			(n) => !!document.querySelector('#fileList tr[data-file="' + n + '"]'), name);
		pruefe(befunde, 'b · Datei liegt nach dem Neuladen im Ordner', nachweis, true);
	} finally {
		if (browser) { await browser.close(); }
		// Aufräumen, auch wenn oben etwas schiefging.
		if (links) {
			await freigabeWeg(links.lesen.id);
			await freigabeWeg(links.schreiben.id);
		}
		await dav('DELETE', ORDNER);
	}

	process.exit(bericht(befunde, 'Öffentliche Ordnerseite: Neu-Knopf') ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
