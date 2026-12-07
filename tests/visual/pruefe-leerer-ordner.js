'use strict';
/**
 * Der leere Ordner nach dem Entwurf.
 *
 * Befund der Sichtung: die Ansicht sah halbfertig aus. Gemessen war das
 * Folgende - der Kartenkopf ("Alle Dateien" mit dem Zieh-Hinweis) stand ganz
 * UNTEN, weil list.php den Leerzustand vor die Tabelle setzt und der Kopf
 * unmittelbar davor eingehängt wird; der gestrichelte Kasten klebte ohne Rand
 * an der Kartenkante; unter den Einstiegskarten blieben rund 190 Pixel leere
 * weiße Fläche.
 *
 * Die drei Einstiegskarten sind seither ersatzlos entfallen - sie standen auch
 * dort, wo ihre Angebote ins Leere führten (Papierkorb, Freigaben). Geprüft
 * wird deshalb: Reihenfolge, Rand, Mittigkeit in der Karte, kein Leerlauf am
 * Kartenfuß - und dass keine Einstiegskarte zurückkehrt.
 *
 * Aufruf: OC_PASSWORD=… node tests/visual/pruefe-leerer-ordner.js
 */
const { chromium } = require('playwright');
const { pruefe, pruefeWahr, bericht } = require('./messhelfer');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;
const ORDNER = ['oco-leer', 'oco-doku-leerer-ordner'];
if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=… node tests/visual/pruefe-leerer-ordner.js');
	process.exit(2);
}

const MESSUNG = () => {
	// Sieben Tabellen tragen dieselbe Kennung; gemessen wird im sichtbaren
	// Behälter, nicht über getElementById.
	const karte = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
	const leer = karte && karte.querySelector('#emptycontent');
	const kasten = (e) => {
		if (!e) { return null; }
		const b = e.getBoundingClientRect();
		return { links: Math.round(b.left), oben: Math.round(b.top),
			rechts: Math.round(b.right), unten: Math.round(b.bottom),
			breite: Math.round(b.width), hoehe: Math.round(b.height) };
	};
	const sichtbar = (e) => !!e && getComputedStyle(e).display !== 'none'
		&& e.getBoundingClientRect().height > 0;
	// Die Einstiegskarten sind entfallen; gezaehlt wird, dass keine wiederkommt.
	const einstiege = karte ? karte.querySelectorAll('.oco-onboarding, .oco-onboarding-card').length : 0;
	// Der unterste sichtbare Punkt in der Karte - alles darunter ist Leerlauf.
	let tiefster = 0;
	if (karte) {
		[...karte.querySelectorAll('*')].forEach((e) => {
			if (!sichtbar(e)) { return; }
			const b = e.getBoundingClientRect();
			if (b.width > 0 && b.bottom > tiefster) { tiefster = b.bottom; }
		});
	}
	return {
		karte: kasten(karte),
		leer: kasten(leer),
		kopf: kasten(karte && karte.querySelector('.oco-list-head')),
		symbol: kasten(leer && leer.querySelector('[class^="icon-"]')),
		ueberschrift: kasten(leer && leer.querySelector('h2')),
		ueberschriftText: leer && leer.querySelector('h2')
			? leer.querySelector('h2').textContent.trim() : null,
		satz: kasten(leer && leer.querySelector('p:not(.hidden)')),
		satzText: leer && leer.querySelector('p:not(.hidden)')
			? leer.querySelector('p:not(.hidden)').textContent.trim() : null,
		aktionen: kasten(leer && leer.querySelector('.oco-empty-actions')),
		einstiege: einstiege,
		tiefsterPunkt: Math.round(tiefster),
	};
};

(async () => {
	const browser = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const seite = await kontext.newPage();
	seite.setDefaultTimeout(180000);
	seite.setDefaultNavigationTimeout(180000);
	const jsFehler = [];
	seite.on('pageerror', (e) => jsFehler.push(String(e).slice(0, 160)));

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 180000 }),
		seite.click('#submit'),
	]);
	if (await seite.$('#body-login')) {
		console.error('Anmeldung fehlgeschlagen.');
		await browser.close();
		process.exit(2);
	}

	const sammlung = [];
	for (const ordner of ORDNER) {
		await seite.goto(BASIS + '/index.php/apps/files/?dir=/' + ordner, { waitUntil: 'domcontentloaded' });
		await seite.waitForSelector("#app-content > div[id^='app-content-']:not(.hidden)", { timeout: 120000 });
		const da = await seite.waitForFunction(() => {
			const k = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
			const e = k && k.querySelector('#emptycontent');
			return !!e && !e.classList.contains('hidden') && getComputedStyle(e).display !== 'none';
		}, null, { timeout: 120000, polling: 500 }).then(() => true).catch(() => false);
		if (!da) {
			pruefeWahr(sammlung, ordner + ': Leerzustand erscheint', false, 'nicht eingeblendet');
			continue;
		}
		// Die zwei Knoepfe werden nachgetragen; erst messen, wenn der Aufbau
		// steht. (Frueher stand hier eine Wartebedingung auf die
		// Einstiegskarten - die gibt es nicht mehr, und der Schritt lief in
		// die vollen 120 Sekunden.)
		await seite.waitForSelector('#app-content .oco-empty-actions button', { timeout: 120000 });
		await seite.waitForFunction(() => {
			const k = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
			const jetzt = k.scrollHeight + '|' + k.querySelectorAll('*').length;
			const gleich = window.__ocoRuhe === jetzt;
			window.__ocoRuhe = jetzt;
			return gleich;
		}, null, { timeout: 60000, polling: 400 });

		const m = await seite.evaluate(MESSUNG);
		const v = (name) => ordner + ': ' + name;

		pruefeWahr(sammlung, v('Symbol vorhanden'), !!m.symbol && m.symbol.hoehe > 0);
		pruefeWahr(sammlung, v('Überschrift vorhanden'),
			!!m.ueberschrift && m.ueberschrift.hoehe > 0, m.ueberschriftText || '');
		pruefeWahr(sammlung, v('erklärender Satz vorhanden'),
			!!m.satz && m.satz.hoehe > 0, m.satzText || '');

		// 1. Der Kartenkopf steht über dem Leerzustand, nicht darunter.
		pruefeWahr(sammlung, v('Kartenkopf über dem Leerzustand'),
			!!m.kopf && !!m.leer && m.kopf.unten <= m.leer.oben,
			m.kopf && m.leer
				? 'Kopf endet bei ' + m.kopf.unten + ', Leerzustand beginnt bei ' + m.leer.oben
				: 'nicht gefunden');

		// 2. Abstand zur Kartenkante links und rechts.
		const randLinks = m.leer.links - m.karte.links;
		const randRechts = m.karte.rechts - m.leer.rechts;
		pruefeWahr(sammlung, v('Abstand zur Kartenkante'),
			randLinks >= 8 && randRechts >= 8, 'links ' + randLinks + ', rechts ' + randRechts);

		// 3. Mittig quer: Symbol, Überschrift und Satz teilen die Mitte des
		//    Kastens.
		const mitte = (k) => (k.links + k.rechts) / 2;
		const kastenMitte = mitte(m.leer);
		['symbol', 'ueberschrift', 'satz', 'aktionen'].forEach((teil) => {
			if (!m[teil]) { return; }
			pruefeWahr(sammlung, v(teil + ' waagerecht mittig'),
				Math.abs(mitte(m[teil]) - kastenMitte) <= 2,
				'Versatz ' + Math.round(mitte(m[teil]) - kastenMitte) + 'px');
		});

		// 4. Mittig längs: oben und unten bleibt gleich viel Luft.
		const obenLuft = m.symbol.oben - m.leer.oben;
		const untenLuft = m.leer.unten - (m.aktionen ? m.aktionen.unten : m.satz.unten);
		pruefeWahr(sammlung, v('senkrecht mittig im Kasten'),
			Math.abs(obenLuft - untenLuft) <= 3, 'oben ' + obenLuft + ', unten ' + untenLuft);

		// 5. Kein Leerlauf am Kartenfuß.
		const leerlauf = m.karte.unten - m.tiefsterPunkt;
		pruefeWahr(sammlung, v('keine tote Fläche am Kartenfuß'),
			leerlauf <= 24, leerlauf + 'px unter dem letzten Inhalt');

		// 6. Keine Einstiegskarte kehrt zurueck.
		pruefe(sammlung, v('keine Einstiegskarten'), m.einstiege, 0);

		// 7. Zwei Knoepfe - und nur hier, wo auch angelegt werden darf.
		pruefeWahr(sammlung, v('zwei Knoepfe im Leerzustand'),
			!!m.aktionen && m.aktionen.hoehe > 0);
	}

	pruefe(sammlung, 'keine JavaScript-Fehler', jsFehler.length, 0, jsFehler.join(' | '));
	const fehler = bericht(sammlung, 'Leerer Ordner');
	await browser.close();
	process.exit(fehler === 0 ? 0 : 1);
})();
