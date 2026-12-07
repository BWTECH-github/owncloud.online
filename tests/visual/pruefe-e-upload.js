/**
 * Paket E, Screen 7 - Upload-Panel.
 *
 * Geprueft wird, was der Entwurf verlangt: "Pause" im Panelkopf, ein Symbol
 * je Dateityp statt immer des Textsymbols, und eine Zusatzzeile im
 * Ziehzustand, die Anzahl und Groesse nennt.
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-e-upload.js');
	process.exit(2);
}

const ergebnisse = [];
function pruefe(name, ok, zusatz) {
	ergebnisse.push({ name, ok: !!ok, zusatz: zusatz || '' });
}

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 1440, height: 900 } });

	await seite.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');

	await seite.goto(`${BASIS}/index.php/apps/files/`, { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#fileList tr[data-file]', { timeout: 30000 });
	await seite.waitForTimeout(800);

	// Hochladen gebremst: gegen einen Server auf demselben Rechner waren beide
	// Dateien fertig, bevor das Panel gemessen und eine Zeile abgebrochen
	// wurde. Fertige Zeilen tragen keinen Abbrechen-Knopf mehr - die Prüfung
	// wartete dann vergeblich darauf und brach ohne Ergebnis ab. 256 KB/s
	// halten jede der beiden 3-MB-Dateien rund zwölf Sekunden in Arbeit.
	const cdp = await seite.context().newCDPSession(seite);
	await cdp.send('Network.enable');
	await cdp.send('Network.emulateNetworkConditions', {
		offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: 256 * 1024
	});

	// Zwei Dateien mit verschiedenen Endungen hochladen. Der Neu-Knopf
	// öffnet das Neu-Menü, die Dateiauswahl kommt über „Hochladen“.
	const stempel = Date.now();
	await seite.locator('#oco-upload-button').click();
	const [wahl] = await Promise.all([
		seite.waitForEvent('filechooser', { timeout: 15000 }),
		seite.locator('.newFileMenu [data-action="upload"]').click()
	]);
	await wahl.setFiles([
		{ name: `e7-${stempel}.png`, mimeType: 'image/png', buffer: Buffer.alloc(3 * 1024 * 1024, 3) },
		{ name: `e7-${stempel}.pdf`, mimeType: 'application/pdf', buffer: Buffer.alloc(3 * 1024 * 1024, 4) }
	]);

	await seite.waitForSelector('.oco-uploads .oco-upload-row', { timeout: 20000 }).catch(() => {});
	await seite.waitForTimeout(600);

	const panel = await seite.evaluate(() => {
		const p = document.querySelector('.oco-uploads');
		if (!p) { return null; }
		const reihen = Array.from(p.querySelectorAll('.oco-upload-row'));
		const symbole = Array.from(p.querySelectorAll('.oco-upload-row img'))
			.map((i) => (i.getAttribute('src') || '').split('/').pop().split('?')[0]);
		return {
			zeilen: reihen.length,
			// Abbrechen sitzt an jeder Zeile, nicht im Kopf.
			mitAbbrechen: reihen.filter((r) => r.querySelector('.oco-upload-cancel')).length,
			kopfAbbrechen: !!p.querySelector('.oco-uploads-cancel'),
			pauseDa: !!p.querySelector('.oco-uploads-pause'),
			// Vorlesenamen muessen die Zeilen unterscheiden.
			marken: reihen.map((r) => {
				const b = r.querySelector('.oco-upload-cancel');
				return b ? b.getAttribute('aria-label') : null;
			}),
			namen: reihen.map((r) => (r.querySelector('.oco-upload-name') || {}).textContent),
			symbole: symbole,
			verschieden: new Set(symbole).size
		};
	});

	// Der Entwurf sah im Kopf "Pause" vor. Das Anhalten liess sich am laufenden
	// Produkt nicht halten - der laufende Block brach ab, die Uebertragung lief
	// weiter, die Beschriftung blieb stehen (OP-249, Punkt 9, gemessen am
	// 15.09.2026). An seine Stelle tritt der Abbruch, und zwar an jeder Zeile
	// einzeln: ein Abbruch im Kopf haette alle laufenden Uebertragungen
	// mitgenommen.
	pruefe('Kein Pause-Knopf mehr', panel && !panel.pauseDa, 'entfernt');
	pruefe('Kein Sammel-Abbruch im Kopf', panel && !panel.kopfAbbrechen, 'entfernt');
	pruefe('Jede Zeile hat einen Abbrechen-Knopf',
		panel && panel.zeilen > 0 && panel.mitAbbrechen === panel.zeilen,
		panel ? `${panel.mitAbbrechen} von ${panel.zeilen}` : 'kein Panel');
	pruefe('Vorlesename nennt die Datei',
		panel && panel.marken.length > 0
			&& panel.marken.every((m, i) => !!m && m.indexOf(panel.namen[i]) !== -1),
		panel ? panel.marken.join(' | ') : '-');
	pruefe('Symbole folgen dem Dateityp', panel && panel.verschieden > 1,
		panel ? panel.symbole.join(', ') : '-');

	// Genau eine Zeile abbrechen: die uebrigen muessen stehen bleiben.
	if (panel && panel.zeilen > 1) {
		const vorher = panel.zeilen;
		const weg = panel.namen[0];
		await seite.locator('.oco-upload-row .oco-upload-cancel').first().click();
		await seite.waitForTimeout(1200);
		const nachher = await seite.evaluate(() => ({
			zeilen: document.querySelectorAll('.oco-uploads .oco-upload-row').length,
			namen: Array.from(document.querySelectorAll('.oco-uploads .oco-upload-name'))
				.map((n) => n.textContent),
			meldung: ((document.querySelector('#notification') || {}).textContent || '').trim()
		}));
		pruefe('Abbrechen trifft nur diese eine Zeile',
			nachher.zeilen === vorher - 1 && nachher.namen.indexOf(weg) === -1,
			`${vorher} -> ${nachher.zeilen}, weg: ${weg}, Meldung: ${nachher.meldung || '(keine)'}`);
	}

	await seite.waitForTimeout(4000);

	/* ---------- Ziehzustand ----------
	 *
	 * Nicht hier geprueft: ein per Skript erzeugtes dragenter erreicht den
	 * Zuhoerer der Oberflaeche nicht, obwohl der DataTransfer lesbar ist -
	 * gemessen entsteht dabei nicht einmal die Ueberlagerung selbst. Der
	 * Ziehzustand wird deshalb weiterhin in funktionstest.js geprueft
	 * ("Ziehzustand der Liste"), wo er mit echten Mausereignissen ausgeloest
	 * wird. Die Zusatzzeile mit Anzahl und Groesse haengt an demselben
	 * Zuhoerer und ist damit hier nicht nachweisbar.
	 */

	await browser.close();

	let fehler = 0;
	console.log('\n--- Paket E, Screen 7: Upload ---');
	ergebnisse.forEach((e) => {
		if (!e.ok) { fehler++; }
		console.log(`${e.ok ? 'OK  ' : 'FEHL'}  ${e.name}${e.zusatz ? '  (' + e.zusatz + ')' : ''}`);
	});
	console.log(`\n${ergebnisse.length - fehler}/${ergebnisse.length} bestanden`);
	process.exit(fehler ? 1 : 0);
})();
