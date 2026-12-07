/**
 * Prüft die Oberfläche auf einem schmalen Fenster gegen Entwurf 10 (Mobil):
 * untere Reiterleiste, Hochladen-Knopf der Kopfleiste als der eine Einstieg
 * zum Anlegen, kein waagerechter Überlauf, Trefferflächen groß genug.
 *
 * Aufruf: node tests/visual/pruefe-mobil.js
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
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-mobil.js');
	process.exit(2);
}

const SEITEN = [
	'/index.php/apps/dashboard/',
	'/index.php/apps/files/',
	'/index.php/apps/files/?view=trashbin',
	'/index.php/settings/personal',
];

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({
		viewport: { width: 390, height: 844 },
		deviceScaleFactor: 2,
		isMobile: true,
		hasTouch: true,
	});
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
	const pruefe = (bedingung, was, zusatz) => {
		console.log((bedingung ? '  ok   ' : '  FEHL ') + was + (zusatz ? '   ' + zusatz : ''));
		if (!bedingung) { fehler++; }
	};

	for (const pfad of SEITEN) {
		await seite.goto(BASIS + pfad, { waitUntil: 'domcontentloaded' });
		// Die Dateien-App setzt die Berechtigungen erst, wenn die Liste da ist;
		// vorher ist der Hochladen-Knopf zu Recht verborgen. Wer früher misst,
		// misst den Ladezustand.
		if (pfad.indexOf('/apps/files/') >= 0) {
			try {
				await seite.waitForSelector('#fileList tr[data-file], #emptycontent:not(.hidden)',
					{ timeout: 30000 });
			} catch (e) { /* leere Ansicht: weiter */ }
		}
		await seite.waitForTimeout(2500);
		console.log('\n== ' + pfad + ' ==');

		const mass = await seite.evaluate(() => {
			const leiste = document.querySelector('.oco-tabbar');
			// Der eine Einstieg zum Anlegen: der Hochladen-Knopf der
			// Kopfleiste. Er steht nur in der Dateien-App im Markup und ist
			// nur sichtbar, wo die Ansicht das Anlegen anbietet - verborgen
			// heisst visibility:hidden, der Platz bleibt reserviert.
			const knopf = document.getElementById('oco-upload-button');
			const seitenleiste = document.querySelector('#oco-sidebar');
			const zuKlein = [];
			let geprueft = 0;
			document.querySelectorAll('a, button, input[type=checkbox], input[type=radio], select')
				.forEach((el) => {
					const r = el.getBoundingClientRect();
					if (r.width <= 0 || r.height <= 0) { return; }
					const s = getComputedStyle(el);
					if (s.visibility === 'hidden' || s.display === 'none') { return; }
					// Unsichtbare Bedienelemente zählen nicht: das eigentliche
					// Ziel ist dann die Beschriftung, die daneben steht.
					if (Number(s.opacity) === 0 || s.pointerEvents === 'none') { return; }
					// WCAG 2.5.8 nimmt Verweise im Fließtext aus -- dort gibt die
					// Zeile die Höhe vor, nicht der Verweis.
					if (el.tagName === 'A'
						&& el.closest('p, li, td, em, small, .section, .clientsbox')
						&& !el.closest('nav, #oco-sidebar, .oco-selectbar, .fileactions')) {
						return;
					}
					// 24 wie WCAG 2.2 AA (2.5.8). Der Entwurf nannte 44; umgesetzt
					// sind 24 bis 32 Pixel, und dabei bleibt es (Entscheidung
					// DS-04 vom 05.11.2026). Hochladen-Knopf und Zurück-Pfeil
					// prüfen ihre 44 weiter einzeln.
					geprueft++;
					if (r.width < 24 || r.height < 24) {
						zuKlein.push((el.id || el.className || el.tagName).toString().slice(0, 40));
					}
				});
			const leisteMass = leiste ? leiste.getBoundingClientRect() : null;
			const knopfMass = knopf ? knopf.getBoundingClientRect() : null;
			return {
				ueberlauf: document.documentElement.scrollWidth - window.innerWidth,
				leisteDa: !!leiste,
				leisteSichtbar: !!(leiste && getComputedStyle(leiste).display !== 'none'),
				leisteHoehe: leisteMass ? Math.round(leisteMass.height) : 0,
				leisteUnten: leisteMass ? Math.round(window.innerHeight - leisteMass.bottom) : null,
				reiter: leiste ? leiste.querySelectorAll('li').length : 0,
				aktiv: leiste ? leiste.querySelectorAll('a.active').length : 0,
				knopfDa: !!knopf,
				knopfBreit: knopfMass ? Math.round(knopfMass.width) : 0,
				knopfHoch: knopfMass ? Math.round(knopfMass.height) : 0,
				// Reservierter Platz misst Breite > 0 - sichtbar ist der Knopf
				// erst, wenn auch visibility nicht auf hidden steht.
				knopfSichtbar: !!(knopf && knopfMass.width > 0
					&& getComputedStyle(knopf).visibility === 'visible'),
				seitenleisteAus: seitenleiste
					? getComputedStyle(seitenleiste).transform !== 'none' : null,
				zuKlein: [...new Set(zuKlein)].slice(0, 6),
				// Wie viele Ziele ueberhaupt gemessen wurden. Ohne diese Zahl
				// meldet die Pruefung Erfolg, wenn sie gar nichts gefunden hat -
				// eine leere Liste sieht aus wie "keine Ausreisser".
				zieleGeprueft: geprueft,
				inhaltUnten: (() => {
					const w = document.querySelector('#content-wrapper');
					if (!w) { return null; }
					return getComputedStyle(w).paddingBottom;
				})(),
			};
		});

		pruefe(mass.ueberlauf <= 1, 'kein waagerechter Überlauf', mass.ueberlauf + 'px');
		pruefe(mass.leisteSichtbar, 'untere Reiterleiste sichtbar');
		pruefe(mass.leisteHoehe === 84, 'Leiste 84 hoch', String(mass.leisteHoehe));
		pruefe(mass.leisteUnten === 0, 'Leiste sitzt am unteren Rand', String(mass.leisteUnten));
		pruefe(mass.reiter >= 3, 'mindestens drei Ziele', String(mass.reiter));
		// Der Hochladen-Knopf steht nur in der Dateien-App im Markup und ist
		// nur dort sichtbar, wo sich etwas anlegen lässt - im Papierkorb
		// nicht, auf Start- und Einstellungsseiten gar nicht erst.
		if (pfad.indexOf('/apps/files/') < 0) {
			pruefe(!mass.knopfDa, 'kein Hochladen-Knopf ausserhalb der Dateien-App');
		} else if (pfad.indexOf('view=trashbin') < 0) {
			pruefe(mass.knopfSichtbar, 'Hochladen-Knopf sichtbar');
			pruefe(mass.knopfBreit >= 44 && mass.knopfHoch >= 44,
				'Hochladen-Knopf mindestens 44×44',
				mass.knopfBreit + '×' + mass.knopfHoch);
		} else {
			pruefe(mass.knopfDa && !mass.knopfSichtbar,
				'kein Hochladen-Knopf im Papierkorb, Platz bleibt reserviert');
		}
		pruefe(mass.seitenleisteAus === true, 'Seitenleiste eingeklappt');
		pruefe(mass.inhaltUnten === '84px', 'Inhalt endet über der Leiste', String(mass.inhaltUnten));
		// Zwei Aussagen, nicht eine: dass gemessen wurde, und dass nichts zu
		// klein war. Ohne die erste meldet der Schritt Erfolg, wenn die Seite
		// gar nicht geladen hat.
		pruefe(mass.zieleGeprueft > 0, 'Bedienziele ueberhaupt gemessen',
			String(mass.zieleGeprueft));
		pruefe(mass.zieleGeprueft > 0 && mass.zuKlein.length === 0,
			'Trefferflächen mindestens 24×24 (WCAG 2.5.8)',
			mass.zuKlein.length ? mass.zuKlein.join(', ') : mass.zieleGeprueft + ' geprüft');
	}

	// --- Seitenleiste geöffnet -------------------------------------------
	// Die Schleife oben misst die Leiste nur eingeklappt - also in dem
	// Zustand, in dem man sie gar nicht bedient. Genau darin lag der Fehler:
	// die in die Leiste umgehängte App-Navigation blieb absolut positioniert
	// und 250 Pixel breit und legte einen unsichtbaren Kasten über Marke,
	// App-Liste und Speicheranzeige. Die Einträge waren sichtbar, kein Klick
	// kam an. Gemessen wird deshalb nicht das Aussehen, sondern die
	// Erreichbarkeit: in der Mitte jedes Ziels muss der oberste Treffer das
	// Ziel selbst sein.
	console.log('\n== Seitenleiste geöffnet ==');
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	try {
		await seite.waitForSelector('#fileList tr[data-file], #emptycontent:not(.hidden)',
			{ timeout: 30000 });
	} catch (e) { /* leere Ansicht: weiter */ }
	await seite.waitForTimeout(2000);

	const schalter = await seite.$('#oco-sidebar-toggle');
	// Ein Klick, den Playwright nicht ausführen kann (verdeckt, nicht ruhig),
	// wirft - ohne diese Klammer stürbe das Skript hier und die folgenden
	// Abschnitte liefen gar nicht mehr. Der Fehlschlag gehört in den Bericht,
	// nicht in einen Stapelabzug.
	let geklickt = false;
	if (schalter) {
		try {
			await schalter.click({ timeout: 10000 });
			geklickt = true;
		} catch (e) { /* die Prüfung unten meldet es */ }
	}
	pruefe(!!schalter, 'Schalter für die Seitenleiste vorhanden');
	pruefe(geklickt, 'Schalter lässt sich betätigen');
	if (geklickt) {
		// Die Leiste fährt mit einer Übergangszeit ein; wer früher misst,
		// misst sie auf halbem Weg und trifft überall daneben.
		await seite.waitForTimeout(1200);

		const offen = await seite.evaluate(() => {
			const leiste = document.getElementById('oco-sidebar');
			const nav = document.querySelector('#oco-appnav-slot #app-navigation');
			const messbar = (el) => {
				if (!el) { return null; }
				const s = getComputedStyle(el);
				if (s.display === 'none' || s.visibility === 'hidden') { return null; }
				const r = el.getBoundingClientRect();
				if (r.width < 2 || r.height < 2) { return null; }
				const x = r.left + r.width / 2;
				const y = r.top + r.height / 2;
				// Liegt die Mitte außerhalb des Sichtfensters, liefert
				// elementFromPoint null - das wäre kein Befund, sondern eine
				// Fehlmessung. Solche Ziele zählen als nicht gemessen.
				if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) {
					return null;
				}
				return { el, x, y };
			};
			const ziele = [
				['Marke', '.oco-brand'],
				['App-Liste', '#navigation'],
				['Speicheranzeige', '#oco-quota'],
			];
			const gemessen = [];
			const verdeckt = [];
			ziele.forEach((paar) => {
				const punkt = messbar(document.querySelector(paar[1]));
				if (!punkt) { return; }
				gemessen.push(paar[0]);
				const oben = document.elementFromPoint(punkt.x, punkt.y);
				// Ein Kind des Ziels (das Logo im Verweis, ein Eintrag der
				// Liste) ist in Ordnung, ebenso ein Vorfahr - beides heißt,
				// dass der Klick ankommt. Alles andere liegt darüber.
				if (!oben || (!punkt.el.contains(oben) && !oben.contains(punkt.el))) {
					verdeckt.push(paar[0] + ' unter '
						+ (oben ? (oben.id || oben.className || oben.tagName) : 'nichts')
							.toString().slice(0, 30));
				}
			});
			return {
				// NICHT ueber getComputedStyle(...).transform pruefen: die
				// offene Leiste traegt translateX(0), und dessen berechneter
				// Wert ist matrix(1, 0, 0, 1, 0, 0), niemals 'none' - das
				// Kriterium waere auf jedem gesunden System rot (E1).
				// Entscheidend ist die Lage: die offene Leiste beginnt am
				// linken Rand.
				leisteOffen: !!leiste && document.body.classList.contains('oco-sidebar-open')
					&& Math.round(leiste.getBoundingClientRect().left) === 0
					&& leiste.getBoundingClientRect().width > 0,
				navDa: !!nav,
				navPosition: nav ? getComputedStyle(nav).position : null,
				navBreite: nav ? getComputedStyle(nav).width : null,
				gemessen: gemessen,
				verdeckt: verdeckt,
			};
		});

		pruefe(offen.leisteOffen, 'Seitenleiste steht offen');
		pruefe(offen.navDa, 'App-Navigation hängt in der Seitenleiste');
		// static, nicht absolute: die absolute Fassung war der Kasten, der die
		// Klicks verschluckt hat.
		pruefe(offen.navPosition === 'static', 'App-Navigation steht im Fluss',
			offen.navPosition + ', ' + offen.navBreite);
		// Zwei Aussagen, nicht eine: dass überhaupt gemessen wurde, und dass
		// nichts verdeckt war. Eine leere Zielliste sieht sonst aus wie
		// "nichts verdeckt".
		pruefe(offen.gemessen.indexOf('Marke') >= 0 && offen.gemessen.indexOf('App-Liste') >= 0,
			'Marke und App-Liste überhaupt gemessen', offen.gemessen.join(', ') || 'keines');
		if (offen.gemessen.indexOf('Speicheranzeige') < 0) {
			// Der Kasten trägt "hidden", bis der PROPFIND die Werte geliefert
			// hat. Kommt er nicht, gibt es hier nichts zu messen - gemeldet
			// wird die Lücke trotzdem, statt sie still zu übergehen.
			console.log('  --   Speicheranzeige nicht sichtbar, nicht geprüft');
		}
		pruefe(offen.verdeckt.length === 0, 'nichts in der Seitenleiste ist überdeckt',
			offen.verdeckt.length ? offen.verdeckt.join(' | ')
				: offen.gemessen.length + ' Ziele geprüft');

		// Wieder zumachen, damit der nächste Abschnitt vom bekannten Zustand
		// ausgeht - die Detailansicht misst sonst gegen die Überlagerung.
		await seite.keyboard.press('Escape');
		await seite.waitForTimeout(600);
	}

	// --- Detailansicht (Entwurf 10, "Mobil Freigabe") --------------------
	console.log('\n== Detailansicht ==');
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	try {
		await seite.waitForSelector('#fileList tr[data-file]', { timeout: 30000 });
	} catch (e) { /* leer */ }
	await seite.waitForTimeout(1200);
	await seite.evaluate(() => {
		const z = document.querySelector('#fileList tr[data-file] .name');
		if (z) {
			window.__ocoErsteZeileTyp = z.closest('tr').getAttribute('data-type');
			z.click();
		}
	});
	await seite.waitForTimeout(3000);

	const detail = await seite.evaluate(() => {
		const p = document.getElementById('app-sidebar');
		if (!p) { return null; }
		const r = p.getBoundingClientRect();
		const zurueck = p.querySelector('.oco-panel-back');
		const vorschau = p.querySelector('.thumbnailContainer .thumbnail');
		const tab = document.querySelector('.oco-tabbar');
		return {
			fuelltBreite: Math.round(r.width) === window.innerWidth,
			fuelltHoehe: Math.round(r.height) === window.innerHeight,
			zurueckSichtbar: !!zurueck && getComputedStyle(zurueck).display !== 'none',
			zurueckName: zurueck ? zurueck.getAttribute('aria-label') : null,
			zurueckFlaeche: zurueck
				? Math.min(zurueck.getBoundingClientRect().width,
					zurueck.getBoundingClientRect().height) : 0,
			vorschau: vorschau ? Math.round(vorschau.getBoundingClientRect().height) : null,
			typ: window.__ocoErsteZeileTyp || null,
			tabbarWeg: tab ? getComputedStyle(tab).display === 'none' : null,
			ueberlauf: document.documentElement.scrollWidth - window.innerWidth,
		};
	});

	if (!detail) {
		pruefe(false, 'Detailansicht öffnet sich');
	} else {
		pruefe(detail.fuelltBreite && detail.fuelltHoehe, 'Detailansicht füllt den Schirm');
		pruefe(detail.zurueckSichtbar, 'Zurück-Pfeil sichtbar');
		pruefe(!!detail.zurueckName, 'Zurück-Pfeil hat einen Namen', detail.zurueckName || '');
		pruefe(detail.zurueckFlaeche >= 44, 'Zurück-Pfeil mindestens 44',
			String(Math.round(detail.zurueckFlaeche)));
		// Ein Ordner zeigt laut Entwurf sein 48-px-Symbol, eine Datei die
		// 190 px hohe Vorschau. Die erste Zeile ist meist ein Ordner.
		const sollVorschau = detail.typ === 'dir' ? 48 : 190;
		pruefe(detail.vorschau === sollVorschau, 'Vorschau ' + sollVorschau + ' hoch (' + (detail.typ || '?') + ')',
			String(detail.vorschau));
		pruefe(detail.tabbarWeg === true, 'untere Reiterleiste weicht der Detailansicht');
		pruefe(detail.ueberlauf <= 1, 'kein Überlauf', detail.ueberlauf + 'px');

		await seite.click('#app-sidebar .oco-panel-back');
		await seite.waitForTimeout(1500);
		const danach = await seite.evaluate(() => {
			const p = document.getElementById('app-sidebar');
			const t = document.querySelector('.oco-tabbar');
			return {
				zu: !p || getComputedStyle(p).display === 'none'
					|| p.classList.contains('disappear'),
				tabbarWieder: t ? getComputedStyle(t).display !== 'none' : null,
			};
		});
		pruefe(danach.zu, 'Zurück schließt die Detailansicht');
		pruefe(danach.tabbarWieder === true, 'Reiterleiste kommt zurück');
	}

	console.log(fehler === 0 ? '\nMobil in Ordnung.' : '\n' + fehler + ' Abweichung(en).');
	await browser.close();
	process.exit(fehler === 0 ? 0 : 1);
})();
