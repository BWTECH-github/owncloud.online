/**
 * Abnahme des Redesigns.
 *
 * Prüft die Kriterien des Handoffs an der laufenden Instanz - gemessen, nicht
 * nach Augenmaß. Was hier grün ist, stimmt in Zahlen mit dem Entwurf überein.
 *
 * Aufruf: node tests/visual/abnahme.js
 * Rückgabe: 0 wenn alles besteht, sonst 1.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { tokenFarbe } = require('./messhelfer');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

// Kein Vorgabewert: ein Passwort, das im Repository steht, ist eines, das
// jeder kennt - und die Testinstanzen laufen mit denselben Zugaengen wie
// die Vorfuehrsysteme. Ohne gesetzte Variable bricht das Skript ab.
if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/abnahme.js');
	process.exit(2);
}
const WURZEL = path.join(__dirname, '..', '..');

const befunde = [];
function pruefe(name, ist, soll) {
	const ok = String(ist) === String(soll);
	befunde.push({ name, ist, soll, ok });
}

/** rgb(0, 228, 189) -> #00e4bd */
function hex(rgb) {
	const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgb || '');
	if (!m) {
		return rgb;
	}
	return '#' + [1, 2, 3].map((i) => Number(m[i]).toString(16).padStart(2, '0')).join('');
}

/**
 * Kriterium 4: keine Hex-Werte in den neuen Blättern.
 *
 * Ausgenommen sind die Tokens selbst - dort stehen sie definitionsgemäß.
 */
function hexPruefung() {
	const blaetter = [
		'core/css/owncloud-online-shell.css',
		'core/css/owncloud-online-screens.css',
		'apps/dashboard/css/dashboard.css',
	];
	const treffer = [];
	const fehlend = [];
	blaetter.forEach((rel) => {
		const p = path.join(WURZEL, rel);
		if (!fs.existsSync(p)) {
			// Ein umbenanntes oder verschobenes Blatt darf die Prüfung nicht
			// stillschweigend bestehen lassen: sie hätte dann nichts gelesen
			// und meldete trotzdem "null Hex-Werte". Der Fehlbestand wird
			// gesammelt und unten als eigener Schritt rot ausgewiesen.
			fehlend.push(rel);
			return;
		}
		// Kommentare zählen nicht - auch nicht die über mehrere Zeilen. Der
		// Kommentarzustand wird deshalb mitgeführt, statt Zeile für Zeile zu
		// raten.
		let imKommentar = false;
		fs.readFileSync(p, 'utf8').split('\n').forEach((zeile, i) => {
			let rest = zeile;
			let code = '';
			while (rest.length) {
				if (imKommentar) {
					const zu = rest.indexOf('*/');
					if (zu === -1) { rest = ''; break; }
					imKommentar = false;
					rest = rest.slice(zu + 2);
				} else {
					const auf = rest.indexOf('/*');
					if (auf === -1) { code += rest; break; }
					code += rest.slice(0, auf);
					imKommentar = true;
					rest = rest.slice(auf + 2);
				}
			}
			if (/#[0-9a-fA-F]{3,8}\b/.test(code)) {
				treffer.push(rel + ':' + (i + 1) + '  ' + zeile.trim());
			}
		});
	});
	// Zwei Aussagen, nicht eine: dass alle Blätter überhaupt gelesen wurden,
	// und dass darin kein Hex-Wert steht. Ohne die erste ist Kriterium 4 grün,
	// sobald die Dateien nur umbenannt wurden.
	pruefe('4 · alle geprüften Blätter vorhanden (Vorbedingung)',
		fehlend.length ? fehlend.join(', ') : 'ja', 'ja');
	pruefe('4 · kein Hex-Wert in den neuen Blättern', treffer.length, 0);
	return treffer;
}

(async () => {
	const hexTreffer = hexPruefung();

	const browser = await chromium.launch();
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	await kontext.route('**/*', (route) => route.continue({
		headers: Object.assign({}, route.request().headers(), {
			'cache-control': 'no-cache', pragma: 'no-cache',
		}),
	}));
	const seite = await kontext.newPage();

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded', timeout: 90000 });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 90000 }),
		seite.click('#submit'),
	]);

	// Kriterium 8: Standardseite nach der Anmeldung ist die Start-Ansicht.
	pruefe('8 · Start-Ansicht nach der Anmeldung',
		/\/apps\/dashboard/.test(seite.url()) ? 'ja' : seite.url(), 'ja');

	const start = await seite.evaluate(() => {
		const da = (s) => !!document.querySelector(s);
		return {
			begruessung: (document.querySelector('#header .oco-title') || {}).textContent || '',
			suche: da('#header .searchbox input[type=search]'),
			hochladen: da('#oco-upload-button'),
			// Der Neu-Knopf steht serverseitig NUR in der Dateien-App im
			// Markup (core/templates/layout.user.php: if appid === 'files').
			// Auf der Start-Ansicht darf er deshalb gar nicht da sein.
			hochladenAuchNichtVersteckt: !!document.getElementById('oco-upload-button'),
			zuletzt: document.querySelectorAll('.oco-dash-card').length,
			angeheftet: da('.oco-dash-chips, .oco-dash-block .oco-dash-empty'),
			tabelle: da('.oco-dash-table-card'),
			aktivitaet: da('.oco-activity'),
		};
	});
	// Die Begrüßung steht in der Sprache der Oberfläche - auf einer frisch
	// installierten Instanz ohne gesetzte Sprache ist das Englisch.
	pruefe('8 · Begrüßung in der Kopfleiste',
		/^(Guten Morgen|Guten Tag|Guten Abend|Good morning|Hello|Good evening)/.test(start.begruessung)
			? 'ja' : start.begruessung, 'ja');
	pruefe('8 · Suchfeld', start.suche, true);
	// Fruehere Fassung: pruefe('8 - Hochladen', start.hochladen, true).
	// Das Kriterium widersprach einer getroffenen Entscheidung. Commit
	// dfdcf7a2ac ("ein Einstieg statt zwei") hat den zweiten Einstieg
	// abgeschafft: der Neu-Knopf steht serverseitig nur noch in der
	// Dateien-App im Markup, Start-Ansicht und Einstellungen haben ihn gar
	// nicht. Geprueft wird jetzt die Entscheidung, nicht der alte Entwurf.
	pruefe('8 · Neu-Knopf NICHT auf der Start-Ansicht',
		start.hochladenAuchNichtVersteckt, false);
	pruefe('8 · Zuletzt verwendet', start.zuletzt > 0, true);
	pruefe('8 · Angeheftet', start.angeheftet, true);
	pruefe('8 · Alle Dateien', start.tabelle, true);
	pruefe('8 · Aktivität', start.aktivitaet, true);

	// Die übrigen Maße werden in der Dateiansicht gemessen.
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded', timeout: 90000 });
	await seite.waitForTimeout(1500);
	try {
		await seite.waitForLoadState('networkidle', { timeout: 30000 });
	} catch (e) { /* weiter */ }
	await seite.waitForTimeout(1000);

	const mass = await seite.evaluate(() => {
		const cs = (s) => { const e = document.querySelector(s); return e ? getComputedStyle(e) : null; };
		const rect = (s) => { const e = document.querySelector(s); return e ? e.getBoundingClientRect() : null; };

		const leiste = cs('#oco-sidebar');
		const kopf = cs('#header');
		const aktiv = document.querySelector('#oco-fileviews li > a.active, #oco-appnav-slot #app-navigation li.active > a');
		const aktivCs = aktiv ? getComputedStyle(aktiv) : null;
		const spalte = cs('#filestable thead th.column-name');
		// Nur echte Datenzeilen: "#fileList tr" trifft auch die verborgene
		// Vorlagenzeile und die Zusammenfassung am Fuss. Bei leerer Liste
		// haette der Schritt dann irgendeine Zeile gemessen statt zu merken,
		// dass nichts da ist.
		const zeile = rect('#fileList tr[data-file]');
		// Rahmen und Radius gehoeren dem BEHAELTER, nicht dem Kartenkopf.
		// owncloud-online-screens.css:81-85 sagt das woertlich: "Der
		// Kartenkopf ist die erste Zeile IN der Karte, nicht selbst eine
		// Karte"; die Kante zeichnet #app-content-view (screens.css:5413ff).
		// Die alte Messung an .oco-list-head/#filestable las deshalb 0px
		// Radius und als "Rahmenfarbe" die geerbte Textfarbe #1f2733 - ein
		// Dauerfehler, der keinen Mangel beschrieb.
		const karte = cs('#app-content-view');
		const symbol = cs('#oco-sidebar .oco-icon--nav');
		const feld = document.querySelector('#header .searchbox input[type=search]');

		return {
			leisteBreite: leiste && leiste.width,
			leisteGrund: leiste && leiste.backgroundColor,
			leisteRahmen: leiste && leiste.borderRightColor,
			kopfHoehe: kopf && kopf.height,
			kopfGrund: kopf && kopf.backgroundColor,
			kopfRahmen: kopf && kopf.borderBottomColor,
			aktivGrund: aktivCs && aktivCs.backgroundColor,
			aktivFarbe: aktivCs && aktivCs.color,
			aktivGewicht: aktivCs && aktivCs.fontWeight,
			aktivGroesse: aktivCs && aktivCs.fontSize,
			aktivRadius: aktivCs && aktivCs.borderRadius,
			aktivHoehe: aktiv && Math.round(aktiv.getBoundingClientRect().height),
			zeilenHoehe: zeile && Math.round(zeile.height),
			spalteTransform: spalte && spalte.textTransform,
			spalteLaufweite: spalte && spalte.letterSpacing,
			karteRadius: karte && karte.borderTopLeftRadius,
			karteRahmen: karte && karte.borderLeftColor,
			karteSchatten: cs('.oco-dash-card') ? cs('.oco-dash-card').boxShadow : null,
			symbolDeckkraft: symbol && symbol.opacity,
			symbolIstBild: !!document.querySelector('#oco-sidebar img.oco-icon'),
			feldVorhanden: !!feld,
			// ACHTUNG Messfalle, in dfdcf7a2ac einmal teuer bezahlt: der
			// Knopf wird ueber visibility verborgen (shell.css:1467 setzt
			// #oco-upload-button[hidden] auf display:inline-flex und
			// visibility:hidden, damit der Platz reserviert bleibt). Damit
			// bleibt offsetParent gesetzt - wer offsetParent liest, misst
			// "sichtbar", auch wenn nichts zu sehen ist.
			hochKnopfDa: !!document.getElementById('oco-upload-button'),
			hochKnopfSicht: document.getElementById('oco-upload-button')
				? getComputedStyle(document.getElementById('oco-upload-button')).visibility
				: '‹fehlt›',
		};
	});

	// Vorbedingung. Ohne diese Pruefung wird ein Schritt gruen, der gar nichts
	// gemessen hat - derselbe Fehlertyp, den pruefe-c1.js schon vermeidet:
	// ein leerer Durchlauf ist kein Beweis.
	pruefe('0 · Dateiliste traegt Zeilen (Vorbedingung)',
		mass.zeilenHoehe !== null && mass.zeilenHoehe !== undefined && mass.zeilenHoehe > 0,
		true);
	pruefe('0 · Seitenleiste vorhanden (Vorbedingung)', mass.leisteBreite !== null, true);
	pruefe('0 · aktiver Navigationseintrag vorhanden (Vorbedingung)',
		mass.aktivHoehe !== null && mass.aktivHoehe !== undefined, true);

	pruefe('1 · Seitenleiste 244 breit', mass.leisteBreite, '244px');
	pruefe('1 · Seitenleiste Fläche', hex(mass.leisteGrund), '#eafbf6');
	pruefe('1 · Seitenleiste Rahmen rechts', hex(mass.leisteRahmen), '#d4efe7');
	pruefe('2 · Kopfleiste 64 hoch', mass.kopfHoehe, '64px');
	pruefe('2 · Kopfleiste weiß', hex(mass.kopfGrund), '#ffffff');
	pruefe('2 · Kopfleiste Rahmen unten', hex(mass.kopfRahmen), '#e3e8ef');
	pruefe('3 · aktiver Eintrag Fläche', hex(mass.aktivGrund), '#00e4bd');
	pruefe('3 · aktiver Eintrag Text', hex(mass.aktivFarbe), '#062b27');
	pruefe('3 · aktiver Eintrag 13px', mass.aktivGroesse, '13px');
	pruefe('3 · aktiver Eintrag 600', mass.aktivGewicht, '600');
	pruefe('3 · aktiver Eintrag Radius 9', mass.aktivRadius, '9px');
	pruefe('3 · aktiver Eintrag 40 hoch', mass.aktivHoehe, 40);
	pruefe('5 · Tabellenzeile 52 hoch', mass.zeilenHoehe, 52);
	pruefe('5 · Spaltenkopf Versalien', mass.spalteTransform, 'uppercase');
	pruefe('5 · Spaltenkopf Laufweite', mass.spalteLaufweite, '0.66px');
	pruefe('6 · Karte Radius 14', mass.karteRadius, '14px');
	// Sollwert bewusst nicht mehr #e3e8ef: die Kartenrahmen tragen seit dem
	// Kontrastdurchgang var(--oco-border-control). #e3e8ef ergab
	// auf der Arbeitsflaeche #F5F7FA 1,15:1 - unter der 3:1-Schwelle aus
	// WCAG 2.1 SC 1.4.11, die fuer die Karten der Start-Ansicht (jede ein
	// <a>) bindend ist. Die Kante wurde fuer alle Karten gleich gezogen.
	// Der Sollwert ist das Token selbst (seit 09.09. #78899F statt #7E90A8).
	pruefe('6 · Karte Rahmen', hex(mass.karteRahmen), hex(tokenFarbe('--oco-border-control')));
	pruefe('8 · Neu-Knopf in der Dateien-App vorhanden', mass.hochKnopfDa, true);
	pruefe('8 · Neu-Knopf in der Dateien-App sichtbar', mass.hochKnopfSicht, 'visible');
	pruefe('7 · Symbole als Bild', mass.symbolIstBild, true);
	pruefe('7 · Symbol Deckkraft Navigation', mass.symbolDeckkraft, '0.6');

	// Kriterium 10: sichtbarer Tastaturfokus.
	//
	// Fruehere Fassung: die Kaskade nach einer box-shadow-Regel mit
	// --oco-focus-ring absuchen. Das war zweimal falsch. Erstens wird der Ring
	// seit dem Umbau mit OUTLINE gezeichnet (owncloud-online-shell.css:77-81,
	// --oco-focus-width / --oco-focus-color); --oco-focus-ring steht nur noch
	// in apps/dashboard/css/dashboard.css und erreicht das Suchfeld nie.
	// Zweitens stimmte die Begruendung nicht: kopflos greift :focus-visible an
	// einem Textfeld sehr wohl - eigene Probe, sowohl nach .focus() als auch
	// nach echtem Tastenweg, jeweils outline 2px solid rgb(0,88,74).
	// Gemessen wird deshalb die Sache selbst.
	//
	// Zwei verschiedene Ringe, je nach Seite: in der Produktoberflaeche
	// #00584A (--oco-teal-deep, an body.oco-shell gebunden), auf Anmeldeseite
	// und oeffentlichen Links #262B45 aus der Alt-Regel OC-A11Y-02 in
	// styles.css. Hier wird die Produktoberflaeche gemessen.
	const FELD = '#header .searchbox input[type=search]';
	await seite.focus(FELD);
	// Ueber die Tastatur weg und zurueck: damit liegt :focus-visible sicher an
	// und nicht nur :focus.
	await seite.keyboard.press('Shift+Tab');
	await seite.keyboard.press('Tab');
	// Der Rahmen wird eingeblendet. Ohne Warten auf den ENDWERT misst man den
	// Einblendzustand, also outline-width 0. Bedingung: zwei aufeinander
	// folgende identische Messungen UND eine Breite groesser null.
	let fokusFehler = null;
	try {
		await seite.waitForFunction((sel) => {
			const e = document.querySelector(sel);
			if (!e || document.activeElement !== e) { return false; }
			const cs = getComputedStyle(e);
			const jetzt = [cs.outlineWidth, cs.outlineStyle, cs.outlineColor, cs.outlineOffset].join('|');
			const vorher = window.__ocoFokusMessung;
			window.__ocoFokusMessung = jetzt;
			return parseFloat(cs.outlineWidth) > 0 && vorher === jetzt;
		}, FELD, { timeout: 20000 });
	} catch (e) {
		fokusFehler = e.message.split(/\r?\n/)[0];
	}

	const fokus = await seite.evaluate((sel) => {
		const e = document.querySelector(sel);
		if (!e) { return null; }
		const cs = getComputedStyle(e);
		// Kontrast an der TATSAECHLICH gerenderten Nachbarfarbe, nicht am Token:
		// eine opacity weiter oben im Baum verfaelscht ihn lautlos.
		const zerlege = (s) => {
			const m = /rgba?\(([^)]+)\)/.exec(s || '');
			if (!m) { return null; }
			const z = m[1].split(',').map(parseFloat);
			return [z[0], z[1], z[2], z.length > 3 ? z[3] : 1];
		};
		const lum = (c) => {
			const f = c.slice(0, 3).map((v) => {
				const s = v / 255;
				return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
			});
			return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2];
		};
		// Erste nicht durchsichtige Flaeche oberhalb des Feldes, samt der
		// aufgelaufenen Deckkraft aller Vorfahren.
		let n = e; let deck = 1; let grund = [255, 255, 255, 1];
		while (n) {
			deck *= parseFloat(getComputedStyle(n).opacity);
			const f = zerlege(getComputedStyle(n).backgroundColor);
			if (f && f[3] > 0 && n !== e) { grund = f; break; }
			n = n.parentElement;
		}
		const ring = zerlege(cs.outlineColor) || [0, 0, 0, 1];
		const misch = (v, h, a) => v.map((x, i) => x * a + h[i] * (1 - a));
		const g = misch(grund.slice(0, 3), [255, 255, 255], deck);
		const r = misch(ring.slice(0, 3), g, ring[3] * deck);
		const la = lum(r); const lb = lum(g);
		const k = (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
		return {
			breite: cs.outlineWidth,
			art: cs.outlineStyle,
			farbe: cs.outlineColor,
			abstand: cs.outlineOffset,
			kontrast: Math.round(k * 100) / 100
		};
	}, FELD);

	pruefe('10 · Fokusring am Suchfeld: gemessen',
		fokusFehler ? ('nicht gemessen: ' + fokusFehler) : 'ja', 'ja');
	pruefe('10 · Fokusring Breite', fokus && fokus.breite, '2px');
	pruefe('10 · Fokusring durchgezogen', fokus && fokus.art, 'solid');
	pruefe('10 · Fokusring Farbe', fokus && hex(fokus.farbe), '#00584a');
	pruefe('10 · Fokusring innen (-2px)', fokus && fokus.abstand, '-2px');
	// 3:1 gegen die Nachbarfarbe ist die Schwelle aus WCAG 2.1 SC 1.4.11.
	pruefe('10 · Fokusring Kontrast >= 3:1',
		fokus && fokus.kontrast >= 3 ? 'ja' : String(fokus && fokus.kontrast), 'ja');

	await browser.close();

	// Ausgabe
	let fehler = 0;
	console.log('');
	befunde.forEach((b) => {
		if (b.ok) {
			console.log('  OK    ' + b.name);
		} else {
			fehler++;
			console.log('  FEHLT ' + b.name + '   ist: ' + b.ist + '   soll: ' + b.soll);
		}
	});
	if (hexTreffer.length) {
		console.log('\n  Hex-Werte:');
		hexTreffer.slice(0, 20).forEach((t) => console.log('    ' + t));
	}
	console.log('\n  ' + (befunde.length - fehler) + ' von ' + befunde.length + ' bestanden.\n');
	process.exit(fehler ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
