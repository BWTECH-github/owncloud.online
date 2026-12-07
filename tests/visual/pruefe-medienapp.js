/**
 * Vorschau der DATEILISTE nur mit der Media-Viewer-App.
 *
 * Ohne die App zeigen Bildzeilen der Dateiliste das Dateityp-Symbol statt
 * einer Vorschau, die sich nicht oeffnen liesse (S.previewGuard). Die
 * Start-Ansicht ist seit der Entkopplung (Commit aca62331) App-unabhaengig:
 * ihre Kacheln laden Vorschauen ueber /core/preview.png und tragen keine
 * Hinweis-Spans mehr - in KEINEM Modus.
 *
 * Aufruf mit gesetzter Umgebungsvariable OC_MEDIENAPP=aus, nachdem die App
 * abgeschaltet wurde - das Skript schaltet sie nicht selbst.
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;
const ERWARTET = (process.env.OC_MEDIENAPP || 'an').toLowerCase();

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-medienapp.js');
	process.exit(2);
}

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 1440, height: 900 } });

	const vorschauen = [];
	seite.on('request', (r) => {
		if (/preview=1|core\/preview\.png/.test(r.url())) { vorschauen.push(r.url().slice(-40)); }
	});

	await seite.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');

	/* ---------- Start-Ansicht ---------- */
	vorschauen.length = 0;
	await seite.goto(`${BASIS}/index.php/apps/dashboard/`, { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(3500);

	const dash = await seite.evaluate(() => ({
		appDa: !!(window.OC && OC.appswebroots && OC.appswebroots['files_mediaviewer']),
		karten: document.querySelectorAll('.oco-dash-card').length,
		hinweise: document.querySelectorAll('.oco-dash-card-hint').length,
		text: (document.querySelector('.oco-dash-card-hint') || {}).textContent || '',
		mitVorschau: document.querySelectorAll('.oco-dash-card-preview.oco-has-preview').length
	}));
	const dashVorschauen = vorschauen.length;

	/* ---------- Dateiliste ---------- */
	vorschauen.length = 0;
	await seite.goto(`${BASIS}/index.php/apps/files/`, { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#fileList tr[data-file]', { timeout: 30000 }).catch(() => {});
	await seite.waitForTimeout(1500);
	// Die Liste laedt seitenweise nach; die Bilder stehen alphabetisch hinter
	// den Textdateien und waeren sonst gar nicht im Dokument - der Test haette
	// null Bildzeilen gemessen und damit nichts bewiesen.
	for (let i = 0; i < 8; i++) {
		await seite.evaluate(() => {
			const b = document.getElementById('app-content') || document.scrollingElement;
			b.scrollTop = b.scrollHeight;
		});
		await seite.waitForTimeout(600);
	}
	await seite.waitForTimeout(1500);
	const bilder = await seite.evaluate(
		() => document.querySelectorAll('#fileList tr[data-mime^="image/"]').length);

	console.log(`\n--- Vorschau und Media-Viewer-App (erwartet: ${ERWARTET}) ---`);
	console.log(`App vorhanden:                    ${dash.appDa ? 'ja' : 'nein'}`);
	console.log(`Kacheln / davon mit Hinweis:      ${dash.karten} / ${dash.hinweise}`);
	console.log(`Hinweistext:                      "${dash.text}"`);
	console.log(`Kacheln mit echter Vorschau:      ${dash.mitVorschau}`);
	console.log(`Vorschau-Anfragen Start-Ansicht:  ${dashVorschauen}`);
	console.log(`Bildzeilen / Vorschau-Anfragen:   ${bilder} / ${vorschauen.length}`);

	await browser.close();

	let ok;
	if (ERWARTET === 'aus') {
		// Seit der Entkopplung der Start-Ansicht (aca62331) unterscheidet die
		// App nur noch die DATEILISTE: Bildzeilen bekommen Symbole statt
		// Vorschauen. Die Kacheln laden ihre Vorschau app-unabhaengig und
		// tragen nie mehr Hinweis-Spans - die alte Erwartung (hinweise ===
		// karten, dashVorschauen === 0) konnte deshalb nie mehr bestehen.
		// dashVorschauen wird nur noch protokolliert: sein Wert haengt davon
		// ab, ob die zuletzt verwendeten Dateien vorschaufaehig sind.
		ok = !dash.appDa && dash.karten > 0 && dash.hinweise === 0
			&& bilder > 0 && vorschauen.length === 0;
	} else {
		// bilder > 0 ist die Vorbedingung, nicht Beiwerk: ohne sie besteht der
		// Vergleich auch bei null gemessenen Bildzeilen (0 === 0) und beweist
		// nichts - genau der Vakuum-Fall, vor dem der Kommentar zum
		// Nachladen weiter oben warnt. Auch die Kacheln müssen da sein,
		// sonst ist "keine Hinweise" nur die Aussage einer leeren Seite.
		ok = dash.appDa && dash.karten > 0 && dash.hinweise === 0
			&& bilder > 0 && vorschauen.length === bilder;
	}
	console.log(`\n${ok ? 'WIE ERWARTET' : 'ABWEICHUNG'}`);
	process.exit(ok ? 0 : 1);
})();
