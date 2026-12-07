/**
 * Ein Bildschirmfoto einer Ansicht - für die Arbeit am Entwurf.
 *
 * Der Grund für ein eigenes Skript: Die Adressen der Stilblätter tragen einen
 * Prüfwert, der sich aus den App-Versionen und der Kernversion ergibt. Beim
 * Ändern einer CSS-Datei bleibt er gleich, der Browser liefert also die alte
 * Fassung aus dem Zwischenspeicher. Hier wird der Zwischenspeicher deshalb
 * grundsätzlich umgangen.
 *
 * Aufruf:
 *   node tests/visual/schuss.js <pfad> <ziel.png> [breite] [hoehe]
 *   node tests/visual/schuss.js /index.php/apps/files/ bilder/dateien.png
 *
 * Umgebung (alles optional):
 *   OC_URL       Adresse der Instanz  (Vorgabe http://127.0.0.1:18130)
 *   OC_USER      Benutzername          (Vorgabe admin)
 *   OC_PASSWORD  Passwort              (Pflicht, kein Vorgabewert)
 *   OC_ANONYM    auf 1 setzen, um ohne Anmeldung aufzunehmen (Login-Seite)
 */
'use strict';

const path = require('path');
const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

// Kein Vorgabewert: ein Passwort, das im Repository steht, ist eines, das
// jeder kennt - und die Testinstanzen laufen mit denselben Zugaengen wie
// die Vorfuehrsysteme. Ohne gesetzte Variable bricht das Skript ab.
if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/schuss.js');
	process.exit(2);
}
const ANONYM = process.env.OC_ANONYM === '1';

const [, , pfad, ziel, breiteRoh, hoeheRoh] = process.argv;
if (!pfad || !ziel) {
	console.error('Aufruf: node tests/visual/schuss.js <pfad> <ziel.png> [breite] [hoehe]');
	process.exit(2);
}
const breite = Number(breiteRoh) || 1440;
const hoehe = Number(hoeheRoh) || 900;

async function anmelden(seite) {
	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded', timeout: 90000 });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 90000 }),
		seite.click('#submit'),
	]);
}

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({
		viewport: { width: breite, height: hoehe },
		// Kein Zwischenspeicher: der Prüfwert in der Adresse ändert sich beim
		// Bearbeiten einer CSS-Datei nicht.
		bypassCSP: true,
	});
	await kontext.route('**/*', (route) => {
		const kopf = Object.assign({}, route.request().headers(), {
			'cache-control': 'no-cache',
			pragma: 'no-cache',
		});
		route.continue({ headers: kopf });
	});

	const seite = await kontext.newPage();
	const fehler = [];
	seite.on('pageerror', (e) => fehler.push(String(e)));
	seite.on('console', (m) => {
		if (m.type() === 'error') {
			fehler.push(m.text());
		}
	});

	if (!ANONYM) {
		await anmelden(seite);
	}
	await seite.goto(BASIS + pfad, { waitUntil: 'domcontentloaded', timeout: 90000 });

	// Der eingebaute PHP-Server ist einfädig; die Dateiliste kommt per AJAX
	// nach. Erst warten, bis nichts mehr nachlädt.
	await seite.waitForTimeout(1500);
	try {
		await seite.waitForLoadState('networkidle', { timeout: 30000 });
	} catch (e) {
		/* auch ohne Ruhe im Netz weitermachen */
	}
	await seite.waitForTimeout(1200);

	const dateiname = path.isAbsolute(ziel) ? ziel : path.join(__dirname, ziel);
	await seite.screenshot({ path: dateiname });
	console.log('Bild: ' + dateiname);
	if (fehler.length) {
		console.log('Meldungen im Browser:');
		fehler.slice(0, 12).forEach((f) => console.log('  ' + f));
	}
	await browser.close();
})().catch((e) => {
	console.error(e);
	process.exit(1);
});
