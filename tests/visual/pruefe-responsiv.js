/**
 * Prüft das responsive Verhalten gegen die Stufen des README:
 *
 *   ab 1280   alle drei Spalten
 *   1024-1279 Aktivitätsspalte weg, Detailpanel als Overlay 380 breit
 *   768-1023  Seitenleiste einklappbar über den Burger, Inhalt volle Breite
 *   unter 768 Mobil-Layout wie Entwurf 10
 *
 * Gemessen wird zweimal: bei frisch geladener Seite und beim Ziehen der
 * Fenstergröße ohne Neuladen. Das ist nicht dasselbe -- was beim Laden über
 * eine Medienabfrage entsteht, kann beim Ziehen hängenbleiben, wenn Skripte
 * einmalig Maße gerechnet haben.
 *
 * Aufruf: node tests/visual/pruefe-responsiv.js
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

// Kein Vorgabewert: ein Passwort, das im Repository steht, ist eines, das
// jeder kennt - und die Testinstanzen laufen mit denselben Zugaengen wie
// die Vorfuehrsysteme. Ohne gesetzte Variable bricht das Skript ab.
if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-responsiv.js');
	process.exit(2);
}

/** Die Stufen, jeweils mit einer Breite mittendrin und einer am Rand. */
const BREITEN = [1920, 1440, 1280, 1279, 1100, 1024, 1023, 900, 768, 767, 600, 390];

/** Was auf der jeweiligen Breite gelten muss. */
function erwartung(breite) {
	if (breite >= 1280) { return 'drei-spalten'; }
	if (breite >= 1024) { return 'ohne-aktivitaet'; }
	if (breite >= 768) { return 'seitenleiste-einklappbar'; }
	return 'mobil';
}

async function messen(seite) {
	return seite.evaluate(() => {
		const sicht = (el) => {
			if (!el) { return false; }
			const s = getComputedStyle(el);
			if (s.display === 'none' || s.visibility === 'hidden') { return false; }
			const r = el.getBoundingClientRect();
			return r.width > 0 && r.height > 0;
		};
		const breit = (el) => (el ? Math.round(el.getBoundingClientRect().width) : 0);

		const seitenleiste = document.getElementById('oco-sidebar');
		const burger = document.getElementById('oco-sidebar-toggle');
		const panel = document.getElementById('app-sidebar');
		// Die Aktivitätsspalte gibt es nur in der Start-Ansicht. Auf anderen
		// Seiten ist sie zu Recht nicht da -- die Prüfung darf das nicht mit
		// "richtig ausgeblendet" verwechseln.
		const aktivitaet = document.querySelector('.oco-activity');
		const inhalt = document.getElementById('content-wrapper');
		const tabbar = document.querySelector('.oco-tabbar');

		return {
			fenster: window.innerWidth,
			seitenleisteSichtbar: sicht(seitenleiste),
			seitenleisteFest: seitenleiste
				? getComputedStyle(seitenleiste).position !== 'fixed' : null,
			seitenleisteBreite: breit(seitenleiste),
			burgerSichtbar: sicht(burger),
			panelSichtbar: sicht(panel),
			panelBreite: breit(panel),
			panelUeberlagert: panel
				? ['fixed', 'absolute'].indexOf(getComputedStyle(panel).position) >= 0 : null,
			aktivitaetDa: !!aktivitaet,
			aktivitaetSichtbar: sicht(aktivitaet),
			tabbarSichtbar: sicht(tabbar),
			inhaltBreite: breit(inhalt),
			ueberlauf: document.documentElement.scrollWidth - window.innerWidth,

			// Hart abgeschnittener Text: der Inhalt ist breiter als sein Kasten,
			// der Kasten schneidet ab -- und es sind keine Auslassungspunkte
			// vorgesehen. Mit Auslassungspunkten ist das Absicht, ohne sie
			// fehlt dem Leser wortlos ein Stück.
			abgeschnitten: (() => {
				const raus = [];
				const kandidaten = document.querySelectorAll(
					'#oco-sidebar a, #oco-sidebar button, #header *, .oco-card-title, '
					+ '.oco-tabbar a, .tabHeader a, th, .oco-dash-title');
				kandidaten.forEach((el) => {
					const s = getComputedStyle(el);
					if (s.display === 'none' || s.visibility === 'hidden') { return; }
					// Text nur fürs Vorlesen wird absichtlich auf einen Pixel
					// geklemmt -- das ist kein Abschnitt, sondern das Muster.
					if (el.closest('.hidden-visually, .invisible, .sr-only')) { return; }
					// Dasselbe Muster kommt auch ohne Klasse vor, direkt als
					// Regel (der Hochladen-Knopf klemmt seine Beschriftung auf
					// schmalen Fenstern so weg, damit der Name fürs Vorlesen
					// bleibt) -- am clip-Wert erkannt.
					if (s.clip === 'rect(0px, 0px, 0px, 0px)' || s.clipPath === 'inset(50%)') { return; }
					if (s.overflow === 'visible' && s.overflowX === 'visible') { return; }
					if (s.textOverflow === 'ellipsis') { return; }
					if (!el.textContent.trim()) { return; }
					if (el.scrollWidth > el.clientWidth + 2) {
						raus.push((el.id || el.className || el.tagName).toString().slice(0, 30)
							+ ' (' + el.scrollWidth + '>' + el.clientWidth + ')');
					}
				});
				return [...new Set(raus)].slice(0, 5);
			})(),

			// Ueberlappung in der Kopfleiste: die Elemente dort stehen in einer
			// Reihe; schieben sie sich uebereinander, ist die Zeile zu eng.
			ueberlappung: (() => {
				const kopf = document.getElementById('header');
				if (!kopf) { return []; }
				const teile = [...kopf.children].filter((el) => {
					const s = getComputedStyle(el);
					const r = el.getBoundingClientRect();
					return s.display !== 'none' && s.position !== 'absolute'
						&& r.width > 0 && r.height > 0;
				});
				const raus = [];
				for (let i = 0; i < teile.length; i++) {
					for (let j = i + 1; j < teile.length; j++) {
						const a = teile[i].getBoundingClientRect();
						const b = teile[j].getBoundingClientRect();
						if (a.right > b.left + 2 && b.right > a.left + 2
							&& a.bottom > b.top + 2 && b.bottom > a.top + 2) {
							raus.push((teile[i].className || teile[i].id || teile[i].tagName)
								+ ' / ' + (teile[j].className || teile[j].id || teile[j].tagName));
						}
					}
				}
				return raus.slice(0, 3);
			})(),
		};
	});
}

/** Prüft eine Messung gegen die Stufe. Gibt die Liste der Abweichungen zurück. */
function bewerten(breite, m, panelOffen) {
	const stufe = erwartung(breite);
	const raus = [];
	const fordere = (bedingung, was) => { if (!bedingung) { raus.push(was); } };

	fordere(m.ueberlauf <= 1, 'waagerechter Überlauf ' + m.ueberlauf + 'px');
	fordere(m.abgeschnitten.length === 0,
		'Text hart abgeschnitten: ' + m.abgeschnitten.join(', '));
	fordere(m.ueberlappung.length === 0,
		'Überlappung in der Kopfleiste: ' + m.ueberlappung.join(', '));

	if (stufe === 'mobil') {
		fordere(!m.seitenleisteFest, 'Seitenleiste steht noch im Fluss');
		fordere(m.burgerSichtbar, 'Burger fehlt');
		fordere(m.tabbarSichtbar, 'untere Reiterleiste fehlt');
	} else {
		fordere(!m.tabbarSichtbar, 'untere Reiterleiste sichtbar oberhalb 768');
	}

	if (stufe === 'seitenleiste-einklappbar') {
		fordere(!m.seitenleisteFest, 'Seitenleiste nicht einklappbar');
		fordere(m.burgerSichtbar, 'Burger fehlt');
	}

	if (stufe === 'ohne-aktivitaet' || stufe === 'drei-spalten') {
		fordere(m.seitenleisteSichtbar, 'Seitenleiste fehlt');
		fordere(m.seitenleisteFest, 'Seitenleiste schwebt statt zu stehen');
		fordere(m.seitenleisteBreite === 244,
			'Seitenleiste ' + m.seitenleisteBreite + ' statt 244');
		fordere(!m.burgerSichtbar, 'Burger sichtbar, obwohl die Leiste steht');
	}

	if (stufe === 'ohne-aktivitaet' && m.aktivitaetDa) {
		fordere(!m.aktivitaetSichtbar, 'Aktivitätsspalte noch sichtbar');
	}
	if (stufe === 'drei-spalten' && m.aktivitaetDa) {
		fordere(m.aktivitaetSichtbar, 'Aktivitätsspalte fehlt, obwohl Platz ist');
	}

	if (stufe === 'ohne-aktivitaet') {
		if (panelOffen) {
			fordere(m.panelUeberlagert, 'Detailpanel schiebt statt zu überlagern');
			fordere(Math.abs(m.panelBreite - 380) <= 2,
				'Detailpanel ' + m.panelBreite + ' statt 380');
		}
	}

	if (stufe === 'drei-spalten' && panelOffen) {
		fordere(!m.panelUeberlagert, 'Detailpanel überlagert, obwohl Platz ist');
	}

	return raus;
}

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const seite = await kontext.newPage();

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'domcontentloaded' }),
		seite.click('#submit'),
	]);
	if (await seite.$('#body-login')) {
		console.error('Anmeldung fehlgeschlagen.');
		await browser.close();
		process.exit(2);
	}

	let fehler = 0;

	// --- Durchgang 1: jede Breite frisch geladen, über mehrere Seiten ----
	const SEITEN = [
		['Start', '/index.php/apps/dashboard/'],
		['Dateien', '/index.php/apps/files/'],
		['Papierkorb', '/index.php/apps/files/?view=trashbin'],
		['Einstellungen', '/index.php/settings/personal'],
		['Administration', '/index.php/settings/users'],
	];

	for (const [name, pfad] of SEITEN) {
		console.log('== frisch geladen: ' + name + ' ==');
		for (const breite of BREITEN) {
			await seite.setViewportSize({ width: breite, height: 900 });
			await seite.goto(BASIS + pfad, { waitUntil: 'domcontentloaded' });
			await seite.waitForTimeout(1400);

			const abweichungen = bewerten(breite, await messen(seite), false);
			console.log((abweichungen.length ? '  FEHL ' : '  ok   ') + breite
				+ ' (' + erwartung(breite) + ')'
				+ (abweichungen.length ? '   ' + abweichungen.join('; ') : ''));
			fehler += abweichungen.length;
		}
		console.log('');
	}

	// --- Durchgang 2: ziehen, ohne neu zu laden --------------------------
	console.log('\n== gezogen, ohne Neuladen ==');
	await seite.setViewportSize({ width: 1920, height: 900 });
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	try {
		await seite.waitForSelector('#fileList tr[data-file]', { timeout: 20000 });
	} catch (e) { /* leer */ }
	await seite.waitForTimeout(1200);

	for (const breite of BREITEN) {
		await seite.setViewportSize({ width: breite, height: 900 });
		await seite.waitForTimeout(600);
		const abweichungen = bewerten(breite, await messen(seite), false);
		console.log((abweichungen.length ? '  FEHL ' : '  ok   ') + breite
			+ (abweichungen.length ? '   ' + abweichungen.join('; ') : ''));
		fehler += abweichungen.length;
	}

	// und wieder zurück nach oben -- der Weg zurück ist die häufigere Falle
	console.log('\n== zurück nach oben ==');
	for (const breite of [...BREITEN].reverse()) {
		await seite.setViewportSize({ width: breite, height: 900 });
		await seite.waitForTimeout(600);
		const abweichungen = bewerten(breite, await messen(seite), false);
		console.log((abweichungen.length ? '  FEHL ' : '  ok   ') + breite
			+ (abweichungen.length ? '   ' + abweichungen.join('; ') : ''));
		fehler += abweichungen.length;
	}

	// --- Durchgang 3: mit offenem Detailpanel ----------------------------
	console.log('\n== mit offenem Detailpanel ==');
	await seite.setViewportSize({ width: 1440, height: 900 });
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	try {
		await seite.waitForSelector('#fileList tr[data-file]', { timeout: 20000 });
	} catch (e) { /* leer */ }
	await seite.waitForTimeout(1000);
	await seite.evaluate(() => {
		const z = document.querySelector('#fileList tr[data-file] .name');
		if (z) { z.click(); }
	});
	await seite.waitForTimeout(2000);

	for (const breite of [1440, 1280, 1100, 1024, 900]) {
		await seite.setViewportSize({ width: breite, height: 900 });
		await seite.waitForTimeout(700);
		const m = await messen(seite);
		const abweichungen = m.panelSichtbar ? bewerten(breite, m, true) : ['Panel zu'];
		console.log((abweichungen.length ? '  FEHL ' : '  ok   ') + breite
			+ '   Panel ' + m.panelBreite + 'px'
			+ (abweichungen.length ? '   ' + abweichungen.join('; ') : ''));
		fehler += abweichungen.length;
	}

	console.log(fehler === 0
		? '\nResponsives Verhalten in Ordnung.'
		: '\n' + fehler + ' Abweichung(en).');
	await browser.close();
	process.exit(fehler === 0 ? 0 : 1);
})();
