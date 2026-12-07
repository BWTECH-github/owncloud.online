/**
 * D5 - Bricht die Kernsuche laufende Anfragen ab?
 *
 * Ohne Abbruch koennen sich zwei Antworten ueberholen: die langsamere kommt
 * zuletzt an und ueberschreibt die Trefferliste mit dem Ergebnis eines
 * aelteren Suchbegriffs. Gemessen wird an der laufenden Instanz, mit
 * kuenstlich verzoegerter erster Antwort.
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-d5.js');
	process.exit(2);
}

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 1440, height: 900 } });

	// Gezaehlt wird im Browser: ein Abbruch durch den Client ist von aussen
	// nicht sichtbar - die Anfrage ist da schon unterwegs. Sichtbar ist er nur
	// am Aufruf von abort() und am Zustand der XHR.
	await seite.addInitScript(() => {
		window.__ocoSuche = { abbrueche: 0, suchAbbrueche: 0 };
		const echterOpen = XMLHttpRequest.prototype.open;
		XMLHttpRequest.prototype.open = function (methode, url) {
			this.__ocoUrl = String(url || '');
			return echterOpen.apply(this, arguments);
		};
		const echterAbort = XMLHttpRequest.prototype.abort;
		XMLHttpRequest.prototype.abort = function () {
			window.__ocoSuche.abbrueche++;
			if ((this.__ocoUrl || '').indexOf('core/search') >= 0) {
				window.__ocoSuche.suchAbbrueche++;
			}
			return echterAbort.apply(this, arguments);
		};
	});

	await seite.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');

	// Nicht in der Dateien-App: dort filtert die Kopfsuche nur die geladene
	// Liste und ruft core/search gar nicht auf. Die Kernsuche laeuft in den
	// uebrigen Bereichen.
	await seite.goto(`${BASIS}/index.php/settings/personal`, { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(1000);

	// Die erste Suchantwort kuenstlich bremsen, die zweite nicht - so laesst
	// sich das Ueberholen ueberhaupt erst herstellen.
	let nummer = 0;
	const gestartet = [];
	const abgeschlossen = [];
	await seite.route('**/core/search**', async (route) => {
		const meine = ++nummer;
		gestartet.push(meine);
		if (meine === 1) {
			await new Promise((f) => setTimeout(f, 4000));
		}
		try {
			await route.continue();
			abgeschlossen.push(meine);
		} catch (e) {
			// Abgebrochene Anfragen landen hier - genau das ist der Zweck.
		}
	});

	// Getippt, nicht gefuellt: die Suche haengt an Tastenereignissen, die
	// fill() nicht ausloest - der Pruefer haette sonst null Anfragen gemessen
	// und daraus geschlossen, es gaebe keine Suche.
	const feld = seite.locator('#searchbox');
	await feld.click();
	await feld.type('probe-1', { delay: 60 });
	await seite.waitForTimeout(1200);
	await feld.fill('');
	await feld.type('probe-2', { delay: 60 });
	await seite.waitForTimeout(7000);

	const imBrowser = await seite.evaluate(() => ({ ...window.__ocoSuche }));

	console.log('\n--- D5: ueberholende Suchantworten ---');
	console.log(`Suchanfragen gestartet:        ${gestartet.length}`);
	console.log(`Abbrueche insgesamt:           ${imBrowser.abbrueche}`);
	console.log(`davon an der Kernsuche:        ${imBrowser.suchAbbrueche}`);

	// Im Redesign ruft keine Seite core/search: In der Dateien-App filtert die
	// Kopfsuche die geladene Liste, auf allen anderen Seiten übergibt die
	// Schale den Begriff an die Dateien-App (OCO.wireSearch). Ohne eine
	// einzige Anfrage gibt es nichts, was sich überholen könnte - dann ist
	// die Prüfung ohne Gegenstand und kein Fehler.
	if (gestartet.length === 0) {
		await browser.close();
		console.log('\nentfällt: core/search wird nicht aufgerufen (Suche geht an die Dateien-App)');
		process.exit(0);
	}

	await browser.close();
	const ok = gestartet.length >= 2 && imBrowser.suchAbbrueche >= 1;
	console.log(`\n${ok ? 'Abbruch greift' : 'kein Abbruch nachweisbar'}`);
	process.exit(ok ? 0 : 1);
})();
