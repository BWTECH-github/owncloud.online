'use strict';
/**
 * Die Rückfrage vor dem Löschen darf das Layout nicht verrücken.
 *
 * Der Verdacht aus der Sichtung war, der Dialog nehme dem Fenster den
 * Rollbalken und schiebe den Inhalt um dessen Breite. Nachgemessen wird
 * deshalb nicht ein einzelnes Element, sondern JEDES: vor dem Öffnen, bei
 * offenem Dialog und nach dem Schließen wird der Kasten aller Elemente unter
 * <body> aufgenommen und verglichen. Wandert eines davon, nennt der Bericht
 * seinen Pfad und beide Kästen.
 *
 * Zusätzlich geprüft: der Rumpf der Rückfrage besteht aus Abschnitten, die
 * OC.dialogs mit "\n\n" trennt. Im HTML fällt ein Zeilenumbruch sonst zu
 * einem Leerzeichen zusammen - Dateiname und Frist standen in einer Zeile.
 *
 * Aufruf: OC_PASSWORD=… node tests/visual/pruefe-dialog-sprung.js
 */
const { chromium } = require('playwright');
const { pruefe, pruefeWahr, bericht } = require('./messhelfer');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;
if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=… node tests/visual/pruefe-dialog-sprung.js');
	process.exit(2);
}

/** Kasten jedes Elements unter <body>, adressiert über seinen Pfad im Baum. */
const ALLE_KAESTEN = () => {
	const raus = {};
	const gehe = (e, pfad) => {
		const b = e.getBoundingClientRect();
		raus[pfad] = [Math.round(b.left * 100) / 100, Math.round(b.top * 100) / 100,
			Math.round(b.width * 100) / 100, Math.round(b.height * 100) / 100];
		let i = 0;
		for (const k of e.children) {
			gehe(k, pfad + '/' + k.tagName + '[' + (i++) + ']' + (k.id ? '#' + k.id : ''));
		}
	};
	gehe(document.body, 'BODY');
	return raus;
};

/** Elemente, die es in beiden Aufnahmen gibt und die sich bewegt haben. */
function verschobene(a, b) {
	const raus = [];
	Object.keys(a).forEach((k) => {
		if (!b[k]) { return; }
		const d = [0, 1, 2, 3].map((i) => b[k][i] - a[k][i]);
		// Ein halbes Pixel ist Rundung, kein Sprung.
		if (d.some((x) => Math.abs(x) > 0.5)) {
			raus.push(k + ' ' + JSON.stringify(a[k]) + ' -> ' + JSON.stringify(b[k]));
		}
	});
	return raus;
}

(async () => {
	// Ohne --hide-scrollbars: im Kopflosbetrieb blendet Playwright die
	// Rollbalken aus, und genau deren Breite ist der vermutete Sprung. Mit
	// versteckten Rollbalken wäre die Messung blind für den gesuchten Fehler.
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

	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector(
		"#app-content > div[id^='app-content-']:not(.hidden) tbody tr[data-file]", { timeout: 120000 });
	await seite.waitForSelector('#app-content .oco-list-head', { timeout: 120000 });
	// Die Liste lädt beim Rollen nach. Erst messen, wenn Zeilenzahl und
	// Rollhöhe zweimal hintereinander gleich sind - sonst wächst die Tabelle
	// zwischen den Aufnahmen und der Bericht meldet einen Sprung, den der
	// Dialog nicht verursacht hat.
	await seite.waitForFunction(() => {
		const s = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
		const jetzt = s.querySelectorAll('tbody tr').length + '|' + s.scrollHeight;
		const gleich = window.__ocoRuhe === jetzt;
		window.__ocoRuhe = jetzt;
		return gleich;
	}, null, { timeout: 60000, polling: 400 });

	const sammlung = [];
	const vorher = await seite.evaluate(ALLE_KAESTEN);

	// Der Weg der App selbst: do_delete ist die Methode, die die Rückfrage
	// vorschaltet. Kein Klick über Playwright - der rollt das Ziel ins Bild
	// und bewegt damit die Liste, bevor der Dialog überhaupt da ist.
	await seite.evaluate(() => {
		const liste = OCA.Files.App.fileList;
		liste.do_delete(liste.files[0].name);
	});
	await seite.waitForSelector('.oc-dialog .oc-dialog-buttonrow button.primary', { timeout: 120000 });
	const offen = await seite.evaluate(ALLE_KAESTEN);

	const beimOeffnen = verschobene(vorher, offen);
	pruefe(sammlung, 'kein Element bewegt sich beim Öffnen', beimOeffnen.length, 0,
		beimOeffnen.slice(0, 5).join(' | '));
	pruefeWahr(sammlung, 'genug gemessen (mehr als 200 Elemente)',
		Object.keys(vorher).length > 200, Object.keys(vorher).length + ' Elemente');

	// Der Rumpf: "\n\n" muss im Bild als Absatz ankommen. Gemessen wird
	// gegen die Darstellung ohne die Regel - ist sie wirkungslos, sind beide
	// Höhen gleich.
	const rumpf = await seite.evaluate(() => {
		const p = document.querySelector('.oc-dialog .oc-dialog-content p');
		if (!p) { return null; }
		const text = p.textContent || '';
		const mitRegel = p.getBoundingClientRect().height;
		const alt = p.style.whiteSpace;
		p.style.whiteSpace = 'normal';
		const ohneRegel = p.getBoundingClientRect().height;
		p.style.whiteSpace = alt;
		return { umbruecheImText: (text.match(/\n/g) || []).length,
			mitRegel: Math.round(mitRegel), ohneRegel: Math.round(ohneRegel),
			weissraum: getComputedStyle(p).whiteSpace };
	});
	if (rumpf && rumpf.umbruecheImText > 0) {
		pruefe(sammlung, 'Zeilenumbrüche im Rumpf bleiben erhalten',
			rumpf.mitRegel > rumpf.ohneRegel, true,
			rumpf.mitRegel + 'px mit Regel, ' + rumpf.ohneRegel + 'px ohne');
	} else {
		pruefeWahr(sammlung, 'Rumpf der Rückfrage gemessen', !!rumpf,
			rumpf ? 'ohne Umbrüche - nichts zu prüfen' : 'kein Rumpf gefunden');
	}

	await seite.evaluate(() => {
		const knopf = [...document.querySelectorAll('.oc-dialog .oc-dialog-buttonrow button')]
			.find((b) => !b.classList.contains('primary'));
		if (knopf) { knopf.click(); }
	});
	await seite.waitForSelector('.oc-dialog', { state: 'hidden', timeout: 120000 });
	const zu = await seite.evaluate(ALLE_KAESTEN);

	// Beim Schließen bleiben die Kästen des Dialogs selbst zurück (er wird
	// nur ausgeblendet). Verglichen wird deshalb gegen den Stand VOR dem
	// Öffnen - dort gab es ihn noch gar nicht.
	const beimSchliessen = verschobene(vorher, zu);
	pruefe(sammlung, 'kein Element bewegt sich beim Schließen', beimSchliessen.length, 0,
		beimSchliessen.slice(0, 5).join(' | '));

	pruefe(sammlung, 'keine JavaScript-Fehler', jsFehler.length, 0, jsFehler.join(' | '));

	const fehler = bericht(sammlung, 'Rückfrage vor dem Löschen');
	await browser.close();
	process.exit(fehler === 0 ? 0 : 1);
})();
