/**
 * Redesign gegen den Bestand: erster Bildaufbau, Ladezeit, Anfragen.
 *
 * Warum dieses Skript existiert: die Zusage "das Redesign ist schneller"
 * laesst sich nur an zwei laufenden Instanzen pruefen, nebeneinander, mit
 * denselben Daten. Aus dem Gedaechtnis oder aus der Dateigroesse allein
 * folgt sie nicht - gemessen am 22.09.2026 war das Redesign auf der
 * Dateiliste und in der Verwaltung LANGSAMER, obwohl jede einzelne
 * Aenderung fuer sich vertretbar aussah.
 *
 * Gemessen wird je Seite neunmal mit leerem Zwischenspeicher; ausgegeben
 * ist der Median. Ein Mittelwert waere hier falsch: einzelne Laeufe
 * reissen nach oben aus, wenn der eingebaute PHP-Server gerade eine
 * Anfrage anstellt.
 *
 * Grenze der Aussage: der eingebaute PHP-Server beantwortet die
 * Cache-Control-Regeln der .htaccess nicht. Die Zahlen beschreiben den
 * ERSTEN Aufruf und taugen zum Vergleich der beiden Fassungen
 * miteinander - nicht als absolute Aussage ueber den Betrieb hinter nginx.
 *
 * Aufruf:
 *   OC_PASSWORD=… \
 *   OC_URL_NEU=http://127.0.0.1:8080 OC_URL_ALT=http://127.0.0.1:8081 \
 *   node tests/visual/messe-vergleich.js
 */
'use strict';

const { chromium } = require('playwright');

const NEU = process.env.OC_URL_NEU || 'http://127.0.0.1:8080';
const ALT = process.env.OC_URL_ALT || 'http://127.0.0.1:8081';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;
const LAEUFE = Number(process.env.OC_LAEUFE || 9);

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=… node tests/visual/messe-vergleich.js');
	process.exit(2);
}

const ZIELE = [['Redesign', NEU], ['Bestand ', ALT]];
const SEITEN = [
	['Dateien      ', '/index.php/apps/files/'],
	['Einstellungen', '/index.php/settings/personal'],
	['Verwaltung   ', '/index.php/settings/admin'],
];

function median(werte) {
	const sortiert = [...werte].sort((a, b) => a - b);
	return sortiert[Math.floor(sortiert.length / 2)];
}

(async () => {
	const browser = await chromium.launch();
	const erg = {};

	for (const [name, basis] of ZIELE) {
		const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
		const seite = await ctx.newPage();
		await seite.goto(`${basis}/index.php/login`, { waitUntil: 'domcontentloaded' });
		await seite.fill('#user', NUTZER);
		await seite.fill('#password', PASSWORT);
		await seite.click('#submit');
		await seite.waitForLoadState('domcontentloaded');

		erg[name] = {};
		for (const [sname, url] of SEITEN) {
			const fcp = [], load = [], dcl = [], anfragen = [];
			for (let i = 0; i < LAEUFE; i++) {
				// Jeder Lauf in einem eigenen Reiter: derselbe Reiter behielte
				// den Zwischenspeicher, und ab dem zweiten Lauf maesse man
				// etwas anderes als beim ersten.
				const p = await ctx.newPage();
				let n = 0;
				p.on('response', () => { n++; });
				await p.goto(basis + url, { waitUntil: 'load', timeout: 60000 });
				await p.waitForTimeout(1200);
				const m = await p.evaluate(() => {
					const nav = performance.getEntriesByType('navigation')[0] || {};
					const male = performance.getEntriesByType('paint');
					const ersterInhalt = (male.find((e) => e.name === 'first-contentful-paint') || {}).startTime || 0;
					return {
						fcp: ersterInhalt,
						dcl: nav.domContentLoadedEventEnd || 0,
						load: nav.loadEventEnd || 0,
					};
				});
				fcp.push(m.fcp); dcl.push(m.dcl); load.push(m.load); anfragen.push(n);
				await p.close();
			}
			erg[name][sname] = {
				fcp: median(fcp), dcl: median(dcl), load: median(load), anfragen: median(anfragen),
			};
		}
		await ctx.close();
	}
	await browser.close();

	const spalten = ['FCP ms', 'DCL ms', 'load ms', 'Anfragen'];
	console.log(`${'Seite'.padEnd(14)} ${'Fassung'.padEnd(9)}${spalten.map((s) => s.padStart(11)).join('')}`);
	console.log('-'.repeat(14 + 1 + 9 + 11 * spalten.length));
	for (const [sname] of SEITEN) {
		for (const [name] of ZIELE) {
			const e = erg[name][sname];
			console.log(`${sname.padEnd(14)} ${name.padEnd(9)}` +
				[e.fcp, e.dcl, e.load, e.anfragen]
					.map((v) => Math.round(v).toString().padStart(11)).join(''));
		}
		const r = erg['Redesign'][sname], a = erg['Bestand '][sname];
		const proz = (x, y) => (y ? `${((x - y) / y * 100).toFixed(0)} %` : '-');
		console.log(`${''.padEnd(14)} ${'Abweich.'.padEnd(9)}` +
			[proz(r.fcp, a.fcp), proz(r.dcl, a.dcl), proz(r.load, a.load),
				`${r.anfragen - a.anfragen > 0 ? '+' : ''}${r.anfragen - a.anfragen}`]
				.map((v) => String(v).padStart(11)).join(''));
		console.log();
	}
	console.log('Positive Abweichung = das Redesign braucht laenger.');
})();
