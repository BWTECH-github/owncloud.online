'use strict';
/**
 * Saubere Browserkonsole auf allen Seiten, in Chromium, Firefox und WebKit.
 *
 * Sammelt je Browser, was ein Nutzer in der Konsole sähe: Meldungen jeder Art,
 * Seitenfehler, Antworten ab 400 und gescheiterte Anfragen. Die Seiten findet
 * die Probe selbst: Seitenleiste, die Abschnitte von Einstellungen und
 * Verwaltung, dazu Anmeldung und eine öffentliche Linkfreigabe.
 *
 * Safari lädt Source-Maps nur bei offenem Web-Inspektor, im Lauf meldet WebKit
 * deshalb nichts. Dieselbe Frage beantwortet die Probe darum direkt: Jedes
 * geladene Skript und Stylesheet wird auf sourceMappingURL durchsucht, und die
 * Karte muss sich laden lassen und gültig sein. An Zahlen im Feld „names“
 * scheiterte Safari bei jquery.min.map.
 *
 * Gewollte Meldungen stehen in GEWOLLT, sie werden genannt, zählen aber nicht
 * als Befund. Alles andere ist einer.
 *
 * Aufruf (Git Bash):
 *   NODE_PATH=C:/git/owncloud.online-redesign/node_modules OC_URL=http://127.0.0.1:18254 \
 *   OC_PASSWORD=… node tests/visual/pruefe-konsole.js
 * BROWSER=chromium,firefox,webkit wählt die Browser.
 * Rückgabe: 0 sauber, 1 Befunde, 2 Anmeldung oder Aufbau gescheitert.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
const pw = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;
const BROWSER = (process.env.BROWSER || 'chromium,firefox,webkit').split(',');
const LINKPASSWORT = 'Konsole-Probe-2026!x';
const ORDNER = 'Konsolenprobe';

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt.');
	process.exit(2);
}

const GEWOLLT = [
	{
		muster: /data\/htaccesstest\.txt/,
		grund: 'Sicherheitsprüfung der Verwaltung: die Datei darf nicht erreichbar sein, 403 ist das gute Ergebnis',
	},
	{
		muster: /Failed to load resource: the server responded with a status of 403 \(Forbidden\)$/,
		grund: 'Chromium-Fassung derselben 403 (nennt die Adresse nicht)',
		nurMit: /data\/htaccesstest\.txt/,
	},
	{
		muster: /Layout was forced before the page was fully loaded/,
		grund: 'Firefox-Hinweis aus jQuery 2.1.4, geht nur mit einem Wechsel auf jQuery 3 weg',
	},
];

/** Wartet auf Ruhe im Netz, ohne an Seiten mit Abfragen hängenzubleiben. */
async function laden(seite, adresse) {
	await seite.goto(adresse, { waitUntil: 'domcontentloaded', timeout: 45000 });
	await seite.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
	await seite.waitForTimeout(600);
}

async function anmelden(seite) {
	await laden(seite, BASIS + '/index.php/login');
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit, button[type=submit], input[type=submit]');
	return seite.waitForURL((u) => !/\/login(\?|$)/.test(String(u)), { timeout: 30000 })
		.then(() => true, () => false);
}

/** Alle Seiten, die ein Nutzer über die Oberfläche erreicht. */
async function seitenFinden(seite) {
	const gefunden = new Set(['/index.php/apps/dashboard/', '/index.php/apps/files/', '/index.php/settings/users',
		'/index.php/settings/personal', '/index.php/settings/admin']);
	const einsammeln = () => seite.$$eval('#oco-sidebar a[href], a[href*="sectionid="]',
		(verweise) => verweise.map((a) => a.getAttribute('href')));
	for (const start of ['/index.php/apps/dashboard/', '/index.php/settings/personal', '/index.php/settings/admin']) {
		await laden(seite, BASIS + start);
		(await einsammeln()).forEach((h) => {
			if (/^\/index\.php\/(apps|settings)\//.test(h)) {
				gefunden.add(h);
			}
		});
	}
	// Der Markt hat keinen Eintrag in der Seitenleiste, und abgeschaltet gäbe die Seite 404.
	if (await seite.evaluate(() => !!(OC.appswebroots && OC.appswebroots.market))) {
		gefunden.add('/index.php/apps/market/');
	}
	return Array.from(gefunden).sort();
}

/** Legt einen Ordner mit einer Datei an und teilt ihn per Link. */
async function linkAnlegen(seite, ordner, passwort) {
	return seite.evaluate(async ({ ordner, passwort }) => {
		const dav = OC.linkToRemote('dav/files/' + OC.getCurrentUser().uid + '/' + ordner);
		const kopf = { requesttoken: OC.requestToken };
		await fetch(dav, { method: 'MKCOL', headers: kopf, credentials: 'same-origin' });
		await fetch(dav + '/probe.txt', { method: 'PUT', headers: kopf, credentials: 'same-origin', body: 'Konsolenprobe' });
		const daten = new URLSearchParams({ path: '/' + ordner, shareType: '3', permissions: '1' });
		if (passwort) {
			daten.set('password', passwort);
		}
		const antwort = await fetch(OC.linkToOCS('apps/files_sharing/api/v1', 2) + 'shares?format=json', {
			method: 'POST',
			credentials: 'same-origin',
			headers: Object.assign({ 'OCS-APIREQUEST': 'true', 'Content-Type': 'application/x-www-form-urlencoded' }, kopf),
			body: daten.toString(),
		});
		const inhalt = await antwort.json();
		return inhalt.ocs.meta.statuscode === 200 ? { id: inhalt.ocs.data.id, token: inhalt.ocs.data.token } : null;
	}, { ordner, passwort });
}

async function linkEntfernen(seite, ordner, id) {
	await seite.evaluate(async ({ ordner, id }) => {
		const kopf = { requesttoken: OC.requestToken, 'OCS-APIREQUEST': 'true' };
		await fetch(OC.linkToOCS('apps/files_sharing/api/v1', 2) + 'shares/' + id + '?format=json',
			{ method: 'DELETE', headers: kopf, credentials: 'same-origin' });
		await fetch(OC.linkToRemote('dav/files/' + OC.getCurrentUser().uid + '/' + ordner),
			{ method: 'DELETE', headers: kopf, credentials: 'same-origin' });
	}, { ordner, id });
}

async function kartenPruefen(kontext, adressen, schonGesehen, ausgabe) {
	const muster = /(?:\/\/|\/\*)[#@][ \t]*sourceMappingURL=([^\s*"'`]+)/g;
	for (const adresse of adressen) {
		const ohneV = adresse.split('?')[0];
		if (schonGesehen.has(ohneV)) {
			continue;
		}
		schonGesehen.add(ohneV);
		const antwort = await kontext.request.get(adresse).catch(() => null);
		if (!antwort || !antwort.ok()) {
			continue;
		}
		const text = await antwort.text();
		for (const treffer of text.matchAll(muster)) {
			if (treffer[1].startsWith('data:')) {
				continue;
			}
			const kurz = ohneV.replace(BASIS, '');
			const karte = await kontext.request.get(new URL(treffer[1], ohneV).toString()).catch(() => null);
			if (!karte || !karte.ok()) {
				ausgabe.push('Karte fehlt: ' + kurz + ' -> ' + treffer[1] + (karte ? ' (HTTP ' + karte.status() + ')' : ''));
				continue;
			}
			try {
				const inhalt = JSON.parse(await karte.text());
				if (!Array.isArray(inhalt.names) || inhalt.names.some((n) => typeof n !== 'string')) {
					ausgabe.push('Karte ungültig (names): ' + kurz + ' -> ' + treffer[1]);
				}
			} catch (fehler) {
				ausgabe.push('Karte ist kein JSON: ' + kurz + ' -> ' + treffer[1]);
			}
		}
	}
}

async function durchlauf(name, seitenListe, gesehen) {
	const browser = await pw[name].launch();
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'de-DE' });
	const seite = await kontext.newPage();
	let ort = 'Anmeldung';
	const meldungen = [];
	const dateien = new Set();

	const beobachten = (s) => {
		s.on('console', (m) => meldungen.push({ ort, text: m.type() + ': ' + m.text().slice(0, 300) }));
		s.on('pageerror', (e) => meldungen.push({ ort, text: 'Seitenfehler: ' + String(e.message).slice(0, 300) }));
		s.on('response', (r) => {
			if (r.status() >= 400) {
				meldungen.push({ ort, text: 'HTTP ' + r.status() + ' ' + r.url().replace(BASIS, '').slice(0, 160) });
			}
			const art = r.request().resourceType();
			if (art === 'script' || art === 'stylesheet') {
				dateien.add(r.url());
			}
		});
		s.on('requestfailed', (r) => {
			const grund = (r.failure() || {}).errorText || '';
			// Abbrüche durch den Seitenwechsel selbst sind keine Fehler.
			if (!/ABORT|cancel/i.test(grund)) {
				meldungen.push({ ort, text: 'Anfrage gescheitert: ' + r.url().replace(BASIS, '').slice(0, 160) + ' (' + grund + ')' });
			}
		});
	};
	beobachten(seite);

	if (!await anmelden(seite)) {
		console.error(name + ': Anmeldung gescheitert (' + seite.url() + ')');
		process.exit(2);
	}
	const liste = seitenListe.length ? seitenListe : await seitenFinden(seite);
	if (!seitenListe.length) {
		liste.forEach((p) => seitenListe.push(p));
	}
	for (const pfad of liste) {
		ort = pfad.replace('/index.php', '');
		await laden(seite, BASIS + pfad).catch((e) => meldungen.push({ ort, text: 'Aufruf: ' + e.message.split('\n')[0].slice(0, 160) }));
	}

	// Detailleiste und Freigabe: der Teil der Dateiansicht, der erst beim Klick lädt.
	ort = '/apps/files/ Detailleiste';
	await laden(seite, BASIS + '/index.php/apps/files/');
	const zeile = seite.locator('#fileList tr[data-file]').first();
	await zeile.waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});
	await zeile.hover().catch(() => {});
	await zeile.locator('.action-menu, a.action.menu').first().click({ timeout: 5000 }).catch(() => {});
	await seite.locator('.fileActionsMenu a.action[data-action="Details"]').first().click({ timeout: 5000 }).catch(() => {});
	await seite.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
	await seite.waitForTimeout(800);

	// Öffentliche Linkseite, ohne Anmeldung.
	ort = '/apps/files/ Link anlegen';
	const ordner = ORDNER + '-' + name;
	let link = await linkAnlegen(seite, ordner, null);
	let mitPasswort = false;
	if (!link) {
		link = await linkAnlegen(seite, ordner, LINKPASSWORT);
		mitPasswort = true;
	}
	if (link) {
		const gast = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'de-DE' });
		const gastSeite = await gast.newPage();
		beobachten(gastSeite);
		ort = '/s/<token> (Linkseite)';
		await laden(gastSeite, BASIS + '/index.php/s/' + link.token);
		if (mitPasswort) {
			await gastSeite.fill('#password', LINKPASSWORT);
			await gastSeite.click('#password-submit, input[type=submit]');
			await gastSeite.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
			await gastSeite.waitForTimeout(600);
		}
		await gast.close();
		ort = '/apps/files/ Link entfernen';
		await linkEntfernen(seite, ordner, link.id);
	} else {
		meldungen.push({ ort, text: 'Probe: Linkfreigabe ließ sich nicht anlegen, Linkseite ungeprüft' });
	}

	const karten = [];
	await kartenPruefen(kontext, dateien, gesehen, karten);

	const gewollt = new Map();
	const befunde = [];
	const alleTexte = meldungen.map((m) => m.text).join('\n');
	meldungen.forEach((m) => {
		const regel = GEWOLLT.find((g) => g.muster.test(m.text) && (!g.nurMit || g.nurMit.test(alleTexte)));
		if (regel) {
			gewollt.set(regel.grund, (gewollt.get(regel.grund) || 0) + 1);
		} else {
			befunde.push(m.ort + '  ' + m.text);
		}
	});

	console.log('\n=== ' + name + ' ' + browser.version() + ': ' + liste.length + ' Seiten + Anmeldung, Detailleiste, Linkseite'
		+ ' (Link ' + (link ? (mitPasswort ? 'mit Kennwort' : 'ohne Kennwort') : 'fehlt') + '), '
		+ dateien.size + ' Skripte und Stylesheets');
	gewollt.forEach((anzahl, grund) => console.log('gewollt  ' + anzahl + '×  ' + grund));
	karten.forEach((k) => console.log('BEFUND   ' + k));
	befunde.forEach((b) => console.log('BEFUND   ' + b));
	console.log((befunde.length + karten.length) ? 'FEHL  ' + (befunde.length + karten.length) + ' Befund(e)' : 'OK    sauber');
	await browser.close();
	return befunde.length + karten.length;
}

(async () => {
	const seitenListe = [];
	const gesehen = new Set();
	let befunde = 0;
	for (const name of BROWSER) {
		befunde += await durchlauf(name, seitenListe, gesehen);
	}
	console.log('\nSeiten: ' + seitenListe.join(' '));
	process.exit(befunde ? 1 : 0);
})().catch((fehler) => {
	console.error(fehler.message);
	process.exit(2);
});
