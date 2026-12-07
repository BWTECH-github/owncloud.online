/**
 * Sichtprüfung der wichtigsten Ansichten.
 *
 * Der Grund: Das Aussehen entsteht aus drei gestapelten CSS-Ebenen (Core,
 * Design-Ebene, App-Stylesheets). Wer dort etwas ändert, sieht die Wirkung an
 * einer Stelle - und übersieht die Nebenwirkung an fünf anderen. Dieses
 * Skript nimmt dieselben Ansichten immer gleich auf, damit ein Vergleich
 * zweier Stände die Nebenwirkung zeigt.
 *
 * Aufruf:
 *   node tests/visual/vergleich.js aufnehmen   # Referenz anlegen
 *   node tests/visual/vergleich.js pruefen     # gegen die Referenz vergleichen
 *
 * Umgebung (alles optional):
 *   OC_URL       Adresse der Instanz      (Vorgabe http://127.0.0.1:18117)
 *   OC_USER      Benutzername             (Vorgabe admin)
 *   OC_PASSWORD  Passwort                 (Pflicht, kein Vorgabewert)
 *
 * Es wird bewusst kein Bild-für-Bild-Vergleich gemacht: Schriftglättung und
 * Zeitangaben ("vor 2 Monaten") erzeugen sonst dauernd falschen Alarm.
 * Verglichen werden Maße und Farben der tragenden Elemente - genau die Dinge,
 * die beim Verschieben einer CSS-Regel kaputtgehen. Die Bilder entstehen
 * trotzdem, zum Draufschauen.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18117';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

// Kein Vorgabewert: ein Passwort, das im Repository steht, ist eines, das
// jeder kennt - und die Testinstanzen laufen mit denselben Zugaengen wie
// die Vorfuehrsysteme. Ohne gesetzte Variable bricht das Skript ab.
if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/vergleich.js');
	process.exit(2);
}
const HIER = __dirname;
const REFERENZ = path.join(HIER, 'referenz.json');
const BILDER = path.join(HIER, 'bilder');

const ANSICHTEN = [
	{ name: 'anmeldung', pfad: '/index.php/login', angemeldet: false },
	{ name: 'dateien', pfad: '/index.php/apps/files/' },
	{ name: 'geloescht', pfad: '/index.php/apps/files_trashbin/' },
	{ name: 'persoenlich', pfad: '/index.php/settings/personal' },
	{ name: 'verwaltung', pfad: '/index.php/settings/admin?sectionid=general' },
	{ name: 'benutzer', pfad: '/index.php/settings/users' },
	{ name: 'apps', pfad: '/index.php/settings/apps' },
	{ name: 'markt', pfad: '/index.php/apps/market/' },
];

/** Diese Elemente tragen das Layout - hier tut eine Verschiebung weh. */
const MESSPUNKTE = {
	kopfzeile: '#header',
	logo: '#header .logo, #owncloud',
	glocke: '.notifications-button',
	benutzermenue: '#settings',
	navigation: '#app-navigation',
	inhalt: '#app-content',
	karte: '#body-login .v-align, #app-content .section',
	knopf: '.login-button, .button.primary, button.primary',
};

function messen() {
	return async (page, punkte) => page.evaluate((auswahl) => {
		const zahl = (n) => Math.round(n);
		const ergebnis = {};
		for (const [name, sel] of Object.entries(auswahl)) {
			const el = document.querySelector(sel);
			if (!el) { ergebnis[name] = null; continue; }
			const r = el.getBoundingClientRect();
			const s = getComputedStyle(el);
			ergebnis[name] = {
				x: zahl(r.x), y: zahl(r.y), breite: zahl(r.width), hoehe: zahl(r.height),
				farbe: s.color, hintergrund: s.backgroundColor,
				schrift: s.fontSize, anzeige: s.display,
			};
		}
		ergebnis.__seite = {
			breiteDokument: document.documentElement.scrollWidth,
			waagerechterUeberlauf: document.documentElement.scrollWidth > window.innerWidth + 1,
			titel: document.title,
		};
		return ergebnis;
	}, punkte);
}

async function anmelden(page) {
	await page.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await page.fill('input#user', BENUTZER);
	await page.fill('input#password', PASSWORT);
	// Nicht auf die Navigation warten: das Anmeldeformular loest sie ueber
	// JavaScript aus, waitForNavigation laeuft dabei in den Zeitablauf.
	// Stattdessen auf die Kopfzeile der angemeldeten Ansicht warten.
	await page.click('button#submit, input#submit', { noWaitAfter: true });
	await page.waitForSelector('#header #settings', { timeout: 20000 });
	await page.waitForLoadState('networkidle').catch(() => {});
}

async function abmelden(page) {
	await page.context().clearCookies();
}

async function aufnehmen() {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
	const page = await kontext.newPage();
	// Der eingebaute PHP-Server beantwortet nur eine Anfrage gleichzeitig. Bei
	// 36 Stylesheets je Seite reichen die 30 Sekunden Voreinstellung nicht.
	page.setDefaultNavigationTimeout(90000);
	page.setDefaultTimeout(30000);
	const lese = messen();
	const stand = {};

	fs.mkdirSync(BILDER, { recursive: true });

	for (const ansicht of ANSICHTEN) {
		if (ansicht.angemeldet === false) {
			await abmelden(page);
		} else if (!stand.__angemeldet) {
			await anmelden(page);
			stand.__angemeldet = true;
		}
		await page.goto(BASIS + ansicht.pfad, { waitUntil: 'domcontentloaded' });
		// networkidle allein reicht nicht: laeuft es in den Zeitablauf, wurde
		// frueher trotzdem gemessen - und alle Messpunkte fehlten. Erst auf ein
		// tragendes Element warten, dann messen.
		await page.waitForSelector(ansicht.angemeldet === false ? '#body-login .v-align' : '#header', { timeout: 20000 });
		await page.waitForLoadState('networkidle').catch(() => {});
		await page.waitForTimeout(800);
		stand[ansicht.name] = await lese(page, MESSPUNKTE);
		await page.screenshot({ path: path.join(BILDER, ansicht.name + '.png') });
	}
	delete stand.__angemeldet;

	await browser.close();
	return stand;
}

function vergleichen(alt, neu) {
	const abweichungen = [];
	for (const ansicht of Object.keys(alt)) {
		const a = alt[ansicht], n = neu[ansicht];
		if (!n) { abweichungen.push(`${ansicht}: fehlt im neuen Stand`); continue; }
		for (const punkt of Object.keys(a)) {
			const wa = a[punkt], wn = n[punkt];
			if (wa === null && wn === null) continue;
			if (wa === null || wn === null) {
				abweichungen.push(`${ansicht}/${punkt}: ${wa === null ? 'neu vorhanden' : 'verschwunden'}`);
				continue;
			}
			for (const feld of Object.keys(wa)) {
				const va = wa[feld], vn = wn[feld];
				if (typeof va === 'number' && typeof vn === 'number') {
					if (Math.abs(va - vn) > 2) {
						abweichungen.push(`${ansicht}/${punkt}/${feld}: ${va} -> ${vn}`);
					}
				} else if (va !== vn) {
					abweichungen.push(`${ansicht}/${punkt}/${feld}: ${va} -> ${vn}`);
				}
			}
		}
	}
	return abweichungen;
}

(async () => {
	const befehl = process.argv[2];
	if (befehl !== 'aufnehmen' && befehl !== 'pruefen') {
		console.error('Aufruf: node tests/visual/vergleich.js aufnehmen|pruefen');
		process.exit(2);
	}

	const stand = await aufnehmen();

	if (befehl === 'aufnehmen') {
		fs.writeFileSync(REFERENZ, JSON.stringify(stand, null, 1) + '\n', 'utf8');
		console.log(`Referenz geschrieben: ${REFERENZ}`);
		console.log(`Bilder: ${BILDER}`);
		return;
	}

	if (!fs.existsSync(REFERENZ)) {
		console.error('Keine Referenz vorhanden. Zuerst "aufnehmen" ausfuehren.');
		process.exit(2);
	}
	const alt = JSON.parse(fs.readFileSync(REFERENZ, 'utf8'));
	const abweichungen = vergleichen(alt, stand);
	if (abweichungen.length === 0) {
		console.log('Keine Abweichung zur Referenz.');
		return;
	}
	console.log(`${abweichungen.length} Abweichungen:`);
	for (const a of abweichungen) console.log('  ' + a);
	process.exitCode = 1;
})();
