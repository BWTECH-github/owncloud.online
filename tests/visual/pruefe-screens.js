/**
 * Misst die vier Screens, die bisher nur mittelbar geprüft waren:
 * Geteilt (3), Suche (4), Leerzustand (6), Upload (7).
 *
 * Was hier steht, kommt aus designs/Redesign.dc.html und dem README --
 * Zeilenhöhen, Segmentleisten, Beschriftungen, Knöpfe.
 *
 * Aufruf: OC_PASSWORD=… node tests/visual/pruefe-screens.js
 *
 * Vier Dinge unterscheiden diese Fassung von der vorigen:
 *
 * 1. Fristen. Die Testinstanz braucht für einen Seitenaufbau bis zu 90
 *    Sekunden. Mit der Playwright-Vorgabe von 30 s starb der Lauf an der
 *    eigenen Frist, bevor er messen konnte - die Abweichung, die er melden
 *    sollte, kam nie zum Vorschein. Jetzt gilt überall 180 s für Navigation
 *    und 120 s für Selektoren.
 *
 * 2. Ausgabe. Der Lauf schloss mit „1 Abweichung(en)", ohne zu sagen welche.
 *    Jeder Schritt trägt jetzt Soll- und Istwert, jede Abweichung steht am
 *    Ende noch einmal mit Namen, Soll und Ist - ein nackter Zähler ist keine
 *    Aussage, mit der jemand arbeiten kann.
 *
 * 3. Messstelle. Im Dateibaum liegt je Ansicht eine eigene Tabelle; alle
 *    sieben tragen dieselbe Kennung `filestable`/`fileList`. `#filestable
 *    thead` traf deshalb den Kopf der VERSTECKTEN Alle-Dateien-Tabelle,
 *    während die Prüfung „Spaltenköpfe in Versalien" der Geteilt-Ansicht
 *    galt. Gemessen wird jetzt im sichtbaren Ansichtsbehälter, und dass es
 *    der richtige war, ist ein eigener Prüfschritt.
 *
 * 4. Reihenfolge. Das Ergebnis steht auf dem Schirm, BEVOR aufgeräumt wird,
 *    und jeder Vorbereitungs- und Aufräumschritt hat ein Zeitbudget.
 *    `page.evaluate` kennt keine Frist: hing die Instanz beim Anlegen der
 *    Probefreigabe oder beim Löschen der Freigaben, hing der Lauf - ohne
 *    eine einzige Zeile Protokoll.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
'use strict';

const { chromium } = require('playwright');
const { FEHLT, pruefe: messePunkt, pruefeWahr, bericht } = require('./messhelfer');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

// Kein Vorgabewert: ein Passwort, das im Repository steht, ist eines, das
// jeder kennt - und die Testinstanzen laufen mit denselben Zugaengen wie
// die Vorfuehrsysteme. Ohne gesetzte Variable bricht das Skript ab.
if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-screens.js');
	process.exit(2);
}

// Die Probe-Datei für Screen 3. Der Name steht an einer Stelle, weil ihn
// zwei Schritte brauchen: das Anlegen der Freigabe und das Aufräumen am
// Ende. Früher stand er nur im Anlege-Schritt - und wurde nie entfernt.
const PROBE = 'screens-probe.txt';

// Die Fristen. Die Instanz ist zäh; wer hier knausert, misst nicht den
// Zustand der Oberfläche, sondern die Laune des Servers.
const FRIST_SEITE = 180000;
const FRIST_ELEMENT = 120000;

// Der sichtbare Ansichtsbehälter. In den Dateilisten liegt je Ansicht eine
// eigene Tabelle im Baum - `document.getElementById('filestable')` liefert
// die erste, und das ist fast immer eine versteckte.
const SICHTBAR = "#app-content > div[id^='app-content-']:not(.hidden)";

/* ---------------------------------------------------------------------- *
 * Protokoll
 *
 * Die Schritte laufen über den gemeinsamen Messhelfer: der kennt die Marke
 * für „nicht gemessen" und macht daraus einen roten Schritt statt eines
 * stillen Vergleichs von null gegen null. Zusätzlich wird jeder Schritt
 * sofort ausgegeben - bei einem Lauf, der Minuten dauert, will man sehen,
 * wo er gerade steht, und nicht erst am Ende.
 * ---------------------------------------------------------------------- */
const schritte = [];

const letztenZeigen = () => {
	const e = schritte[schritte.length - 1];
	const werte = e.ok ? '' : '   ist: ' + e.ist + '   soll: ' + e.soll;
	const zusatz = e.zusatz ? '   (' + e.zusatz + ')' : '';
	console.log((e.ok ? '  ok   ' : '  FEHL ') + e.name + werte + zusatz);
};

/** Ein Schritt mit Sollwert. */
const wert = (name, ist, soll, zusatz) => {
	messePunkt(schritte, name, ist, soll, zusatz);
	letztenZeigen();
};

/** Ein Schritt, der schlicht wahr sein muss. */
const wahr = (name, bedingung, zusatz) => {
	pruefeWahr(schritte, name, bedingung, zusatz);
	letztenZeigen();
};

/** Warten, ohne dass die Frist selbst den Lauf abbricht. */
const warteAuf = (seite, selektor, frist) =>
	seite.waitForSelector(selektor, { timeout: frist || FRIST_ELEMENT })
		.catch(() => null);

const warteBis = (seite, funktion, frist) =>
	seite.waitForFunction(funktion, undefined, { timeout: frist || FRIST_ELEMENT })
		.catch(() => null);

/**
 * Führt eine Zusage mit Zeitbudget aus.
 *
 * `page.evaluate` kennt keine Frist - hängt die Instanz beim Aufräumen, hängt
 * der Lauf. Das Aufräumen ist aber Kür: das Ergebnis steht zu dem Zeitpunkt
 * längst auf dem Schirm, und ein Rest auf der Testinstanz ist kein Grund, den
 * Prozess nie enden zu lassen.
 */
const mitBudget = (zusage, ms, was) => {
	// Die Uhr wird abgestellt, sobald das Rennen entschieden ist. Ohne das
	// meldet der Verlierer sich trotzdem: der erste Entwurf schrieb
	// „Zeitbudget ausgeschöpft" 120 Sekunden nach dem Start - mitten in einen
	// ganz anderen Abschnitt, obwohl der Schritt längst durch war. Eine
	// Prüfung, die falsche Meldungen streut, ist keinen Deut besser als eine,
	// die schweigt.
	let uhr = null;
	const wecker = new Promise((fertig) => {
		uhr = setTimeout(() => {
			console.log('  --   ' + was + ': Zeitbudget von ' + Math.round(ms / 1000)
				+ ' s ausgeschöpft, Rest bleibt liegen (tests/visual/aufraeumen.sh)');
			fertig(null);
		}, ms);
	});
	return Promise.race([zusage.catch(() => null), wecker])
		.finally(() => { if (uhr !== null) { clearTimeout(uhr); } });
};

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const seite = await kontext.newPage();
	seite.setDefaultTimeout(FRIST_SEITE);
	seite.setDefaultNavigationTimeout(FRIST_SEITE);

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

	/* ---- Screen 3: Geteilt ------------------------------------------- */
	console.log('== 3 · Geteilt ==');

	// Die Ansicht braucht mindestens eine Freigabe, sonst misst der Lauf eine
	// leere Liste. Frueher wurde der Schritt dann stillschweigend
	// uebersprungen; jetzt legt der Lauf sich seine Grundlage selbst an, statt
	// sich auf den Zustand der Instanz zu verlassen.
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	// Kein blindes Warten: gebraucht wird das OC-Objekt samt seinen
	// Adresshelfern, nicht eine abgelaufene Sekundenzahl.
	await warteBis(seite, () => !!(window.OC && window.OC.linkToRemoteBase && window.OC.linkToOCS));
	// Mit Budget: `page.evaluate` kennt keine Frist, und diese beiden Anfragen
	// liegen VOR jeder Messung. Hängt die Instanz hier, hängt der ganze Lauf -
	// ohne eine einzige Zeile im Protokoll, und von aussen sieht das aus wie
	// ein Test, der nichts zu sagen hat. Kommt die Vorbereitung nicht durch,
	// laufen die Schritte trotzdem an und melden ehrlich, was sie vorfinden.
	await mitBudget(seite.evaluate(async (name) => {
		const t = document.head.getAttribute('data-requesttoken');
		await fetch(OC.linkToRemoteBase('webdav') + '/' + name, {
			method: 'PUT', headers: { requesttoken: t }, body: 'probe'
		});
		await fetch(OC.linkToOCS('apps/files_sharing/api/v1', 2) + 'shares?format=json', {
			method: 'POST',
			headers: {
				requesttoken: t,
				'OCS-APIREQUEST': 'true',
				'Content-Type': 'application/x-www-form-urlencoded'
			},
			body: 'path=/' + name + '&shareType=3&permissions=1'
		});
	}, PROBE), 120000, 'Probefreigabe anlegen');

	await seite.goto(BASIS + '/index.php/apps/files/?view=sharingout',
		{ waitUntil: 'domcontentloaded' });
	await warteAuf(seite, SICHTBAR + ' tbody tr[data-file]');

	const geteilt = await seite.evaluate((sel) => {
		const KEIN = '‹fehlt›';
		const sicht = document.querySelector(sel);
		const zeile = sicht ? sicht.querySelector('tr[data-file]') : null;
		// Bewusst der Kopf DIESER Ansicht: `#filestable thead` liefert den der
		// ersten Tabelle im Baum, und die ist hier versteckt.
		const th = sicht ? sicht.querySelector('thead th') : null;
		return {
			// Es gibt nur EINEN Behaelter - welche Ansicht er traegt, sagt data-view.
			behaelter: sicht ? sicht.getAttribute('data-view') : KEIN,
			zeilen: sicht ? sicht.querySelectorAll('tr[data-file]').length : KEIN,
			zeilenhoehe: zeile ? Math.round(zeile.getBoundingClientRect().height) : KEIN,
			kopfVersalien: th ? getComputedStyle(th).textTransform : KEIN,
		};
	}, SICHTBAR);

	// Erst beweisen, dass die richtige Ansicht unter dem Messgerät lag. Ohne
	// diesen Schritt sagt „Spaltenköpfe in Versalien" nichts darüber aus, in
	// welcher der sieben Tabellen die Versalien standen.
	wert('Geteilt: gemessen wird im sichtbaren Behälter',
		geteilt.behaelter, 'sharingout');
	// Nicht ueberspringen, wenn nichts da ist: ein Schritt, der gar nicht
	// erscheint, sieht im Bericht aus wie einer, den es nie gab - der Lauf
	// meldet dann weniger Schritte und wirkt trotzdem bestanden.
	wahr('Geteilt-Ansicht trägt Zeilen', geteilt.zeilen !== FEHLT && geteilt.zeilen > 0,
		'Zeilen: ' + geteilt.zeilen);
	wert('Zeilenhöhe 60 (Entwurf)', geteilt.zeilenhoehe, 60);
	wert('Spaltenköpfe in Versalien', geteilt.kopfVersalien, 'uppercase');

	/* ---- Fehlerzustand (README: Fläche warn-bg, Text warn-ink, Radius 12) */
	console.log('\n== Fehlerzustand ==');
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await warteAuf(seite, SICHTBAR + ' tr[data-file]');
	await warteBis(seite, () => !!(window.OC && OC.Notification && OC.Notification.showTemporary));
	await seite.evaluate(() => { OC.Notification.showTemporary('Beispielfehler'); })
		.catch(() => { /* der Schritt unten meldet es */ });
	// Auf die Meldung selbst warten: #notification steht als leere Hülle immer
	// im Baum, gemeint ist der Zustand MIT Text und Höhe.
	await warteBis(seite, () => {
		const n = document.querySelector('#notification');
		return !!n && n.textContent.trim().length > 0 && n.getBoundingClientRect().height > 0;
	}, 30000);

	const meldung = await seite.evaluate(() => {
		const KEIN = '‹fehlt›';
		const n = document.querySelector('#notification');
		if (!n || n.getBoundingClientRect().height === 0) { return null; }
		const st = getComputedStyle(n);
		const r = n.getBoundingClientRect();
		const kopf = document.getElementById('header');
		const karte = document.querySelector('.oco-card, #filestable');
		return {
			flaeche: st.backgroundColor,
			text: st.color,
			radius: st.borderTopLeftRadius,
			unterKopfzeile: kopf
				? Math.round(r.top) >= Math.round(kopf.getBoundingClientRect().bottom) : KEIN,
			ueberKarte: karte
				? Math.round(r.top) < Math.round(karte.getBoundingClientRect().bottom) : KEIN,
		};
	});
	if (!meldung) {
		wahr('Meldung erscheint', false, 'kein sichtbares #notification');
	} else {
		wert('Fläche warn-bg (#FBEFE4)', meldung.flaeche, 'rgb(251, 239, 228)');
		wert('Text warn-ink (#9a5a1e)', meldung.text, 'rgb(154, 90, 30)');
		wert('Radius 12', meldung.radius, '12px');
		wert('unter der Kopfleiste, nicht darüber', meldung.unterKopfzeile, true);
		wert('über der betroffenen Karte', meldung.ueberKarte, true);
	}

	/* ---- Ladezustand (README: Platzhalterzeilen, keine Spinner) ------- */
	console.log('\n== Ladezustand ==');
	// Der Ordner unten wird gleich angelegt; hier zählt der Weg dorthin --
	// während die App lädt, liegt ihre Maske über der Liste. Die Maske ist
	// flüchtig: erscheint sie nicht, ist das kein Mangel, sondern eine
	// Instanz, die schneller war als der Beobachter. Deshalb ein Hinweis
	// statt eines Prüfschritts.
	await seite.goto(BASIS + '/index.php/apps/files/?dir=/', { waitUntil: 'domcontentloaded' });
	const maskeDa = await warteAuf(seite, '#app-content .mask', 20000);
	const laden = maskeDa ? await seite.evaluate(() => {
		const k = document.querySelector('#app-content .mask');
		if (!k) { return null; }
		const st = getComputedStyle(k);
		const vor = getComputedStyle(k, '::before');
		return {
			bild: st.backgroundImage,
			streifen: vor.backgroundImage,
			animation: vor.animationName,
			dauer: vor.animationDuration,
		};
	}) : null;
	if (!laden) {
		console.log('  --   Maske nicht angetroffen (zu schnell geladen) - kein Prüfschritt');
	} else {
		wert('kein Spinnerbild in der Maske', laden.bild, 'none');
		wahr('Platzhalterzeilen statt leerer Fläche',
			laden.streifen.indexOf('repeating-linear-gradient') >= 0,
			laden.streifen.slice(0, 40));
		wert('Pulsanimation', laden.animation, 'oco-puls');
		wert('Puls über 1,2 s', laden.dauer, '1.2s');
	}

	/* ---- Screen 6: Leerzustand --------------------------------------- */
	console.log('\n== 6 · Leerzustand ==');
	// Ein frischer Ordner ist zuverlässig leer.
	const ordner = 'oco-leer-' + Math.floor(Date.now() / 1000);
	await mitBudget(seite.evaluate(async (name) => {
		await window.OC.Files.getClient().createDirectory('/' + name);
	}, ordner), 120000, 'Probeordner anlegen');
	await seite.goto(BASIS + '/index.php/apps/files/?dir=/' + ordner,
		{ waitUntil: 'domcontentloaded' });
	// Die App zeigt den Leerzustand erst, wenn der Ladeschleier weg ist --
	// und der bleibt, bis die Ordnerabfrage durch ist. Auf der Testinstanz
	// dauert das gut zehn Sekunden; wer vorher misst, misst den Ladezustand.
	await warteAuf(seite, SICHTBAR + ' #emptycontent:not(.hidden)');

	const leer = await seite.evaluate((sel) => {
		const KEIN = '‹fehlt›';
		const sicht = document.querySelector(sel);
		if (!sicht) { return { behaelter: KEIN }; }
		const kasten = sicht.querySelector('#emptycontent');
		const sichtbarkeit = (el) => !!el && getComputedStyle(el).display !== 'none';
		const aktionen = sicht.querySelector('.oco-empty-actions');
		const knoepfe = aktionen ? [...aktionen.querySelectorAll('a, button')] : [];
		return {
			behaelter: sicht.getAttribute('data-view'),
			sichtbar: sichtbarkeit(kasten),
			text: kasten ? kasten.textContent.replace(/\s+/g, ' ').trim().slice(0, 60) : KEIN,
			aktionenDa: sichtbarkeit(aktionen),
			knoepfe: knoepfe.map((k) => k.textContent.trim()),
			// `[].every(…)` ist wahr - eine leere Knopfleiste hätte den
			// Höhenschritt sonst grün gemeldet. Die Zahl wandert deshalb mit
			// in die Antwort und wird eigens geprüft.
			zuNiedrig: knoepfe
				.filter((k) => Math.round(k.getBoundingClientRect().height) < 36).length,
			flaechen: knoepfe.map((k) => Math.round(k.getBoundingClientRect().height)),
			// Die drei Einstiegskarten sind ersatzlos entfallen (sie standen
			// auch im Papierkorb und in den Freigaben). Geprueft wird jetzt,
			// dass sie WEG sind - nicht, dass sie da sind.
			karten: sicht.querySelectorAll('.oco-onboarding, .oco-onboarding-card').length,
		};
	}, SICHTBAR);
	wert('Leerzustand: gemessen wird im sichtbaren Behälter',
		leer.behaelter, 'files');
	wahr('Leerzustand sichtbar', leer.sichtbar === true, leer.text);
	wahr('Aktionen unter dem Text', leer.aktionenDa === true);
	wahr('zwei Wege weiter', Array.isArray(leer.knoepfe) && leer.knoepfe.length >= 2,
		Array.isArray(leer.knoepfe) ? leer.knoepfe.join(' | ') : String(leer.knoepfe));
	wert('kein Knopf unter 36 hoch', leer.zuNiedrig, 0,
		Array.isArray(leer.flaechen) ? leer.flaechen.join(', ') : '');
	wert('keine Einstiegskarten mehr', leer.karten, 0);

	/* ---- Screen 7: Upload -------------------------------------------- */
	console.log('\n== 7 · Upload ==');
	// Den ECHTEN Mechanismus messen (N5): Die fruehere Messung las
	// body::after - die einzige Regel dafuer lag in owncloud-online-modern.css,
	// das die Produktoberflaeche seit D4 nicht mehr laedt; der Schritt war
	// dauerhaft rot. Im Produkt zeigt der Ziehzustand sich als
	// #filestable.oco-dragover plus dynamisch erzeugtem .oco-drop-overlay
	// (screens.js), und der Handler springt nur auf Dateizuege an - deshalb
	// der DataTransfer mit einer Datei, wie in funktionstest.js.
	// Gezaehlt wird, nicht nur geschaut. Der Fehler, durch den der Nutzer
	// stolperte, lief genau durch die Luecke dieses Schrittes: geprueft war
	// nur, dass waehrend des Zuges IRGENDEINE Ueberlagerung ohne
	// hidden-Attribut da ist. Dass sie danach verschwindet, und dass es nur
	// EINE ist, prüfte niemand - live standen zwölf uebereinander und blieben
	// nach dem Ablegen stehen.
	const zug = await seite.evaluate(() => {
		const inhalt = document.getElementById('app-content')
			|| document.getElementById('content');
		if (!inhalt) { return { fehlt: true }; }
		const dt = new DataTransfer();
		dt.items.add(new File(['x'], 'x.txt', { type: 'text/plain' }));
		inhalt.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true }));
		const tabelle = document.querySelector('#app-content table#filestable');
		const gefaerbt = !!tabelle && tabelle.classList.contains('oco-dragover');
		const waehrend = document.querySelectorAll('.oco-drop-overlay').length;
		inhalt.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true }));
		return {
			gefaerbt: gefaerbt,
			waehrend: waehrend,
			danach: document.querySelectorAll('.oco-drop-overlay').length,
			wiederAus: !!tabelle && !tabelle.classList.contains('oco-dragover'),
		};
	});
	wahr('Ziehzustand faerbt die Liste (oco-dragover)', zug.gefaerbt === true);
	wert('genau EINE Ueberlagerung waehrend des Zuges', zug.waehrend, 1);
	wert('nach dem Ablegen KEINE Ueberlagerung mehr', zug.danach, 0);
	wahr('Faerbung endet mit dem Ablegen', zug.wiederAus === true);

	// Und dort, wo nichts abgelegt werden kann, entsteht gar nichts.
	for (const ansicht of ['trashbin', 'sharingin']) {
		await seite.goto(BASIS + '/index.php/apps/files/?view=' + ansicht,
			{ waitUntil: 'domcontentloaded' });
		await warteAuf(seite, SICHTBAR);
		const ohne = await seite.evaluate(() => {
			const inhalt = document.getElementById('app-content');
			const dt = new DataTransfer();
			dt.items.add(new File(['x'], 'x.txt', { type: 'text/plain' }));
			inhalt.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true }));
			return {
				overlays: document.querySelectorAll('.oco-drop-overlay').length,
				gefaerbt: document.querySelectorAll('table#filestable.oco-dragover').length,
				hinweis: document.querySelectorAll('#app-content .oco-hint-chip').length,
			};
		});
		wert(ansicht + ': keine Ueberlagerung beim Ziehen', ohne.overlays, 0);
		wert(ansicht + ': keine Faerbung beim Ziehen', ohne.gefaerbt, 0);
		wert(ansicht + ': kein Zieh-Hinweis', ohne.hinweis, 0);
	}
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await warteAuf(seite, SICHTBAR + ' tr[data-file]');

	// Auswahlzustand (Screenshot-Befund V2): files.css riss den Tabellenkopf
	// bei .multiselect auf position:fixed - Kopfzeile weg, Zeilen sprangen.
	// Gemessen wird der echte Weg: Kaestchen anklicken, dann muss der Kopf
	// stehen bleiben (nicht fixed, im Bild), die dunkle Leiste erscheinen,
	// und nach dem Abwaehlen beides zurueck.
	// Erst zurueck in den Wurzelordner: die Schritte davor stehen im leeren
	// Ordner des Leerzustands, dort gibt es keine Zeile zum Anklicken.
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	const kaestchenSelektor = SICHTBAR + ' tr[data-file] td.filename label';
	await warteAuf(seite, kaestchenSelektor);
	const auswahlKaestchen = await seite.$(kaestchenSelektor);
	if (auswahlKaestchen) {
		await auswahlKaestchen.click();
		await warteAuf(seite, '.oco-selectbar:not([hidden])', 30000);
		const auswahl = await seite.evaluate((sel) => {
			const KEIN = '‹fehlt›';
			const sicht = document.querySelector(sel);
			const kopf = sicht ? sicht.querySelector('thead') : null;
			const nameKnopf = sicht ? sicht.querySelector('thead .columntitle') : null;
			const leiste = document.querySelector('.oco-selectbar');
			const r = nameKnopf ? nameKnopf.getBoundingClientRect() : null;
			return {
				kopfLage: kopf ? getComputedStyle(kopf).position : KEIN,
				kopfSichtbar: r ? (r.height > 0 && r.top >= 0 && r.top < window.innerHeight) : KEIN,
				leisteDa: !!leiste && !leiste.hasAttribute('hidden'),
			};
		}, SICHTBAR);
		wahr('Kopfzeile bleibt bei Auswahl stehen',
			auswahl.kopfLage !== FEHLT && auswahl.kopfLage !== 'fixed'
				&& auswahl.kopfSichtbar === true,
			'position: ' + auswahl.kopfLage + ', im Bild: ' + auswahl.kopfSichtbar);
		wahr('Auswahlleiste erscheint', auswahl.leisteDa === true);
		await auswahlKaestchen.click();
		await warteBis(seite, () => {
			const l = document.querySelector('.oco-selectbar');
			return !l || l.hasAttribute('hidden');
		}, 30000);
		const danach = await seite.evaluate(() => ({
			leisteWeg: !document.querySelector('.oco-selectbar')
				|| document.querySelector('.oco-selectbar').hasAttribute('hidden'),
		}));
		wahr('Auswahlleiste verschwindet nach dem Abwählen', danach.leisteWeg === true);
	} else {
		wahr('Auswahlzustand: Zeile zum Anklicken vorhanden', false, kaestchenSelektor);
	}

	// Das Fortschrittspanel entsteht beim Hochladen; der Funktionstest fährt
	// den vollen Ablauf. Hier zählt nur, dass die Hülle bereitsteht.
	const uploadHuelle = await seite.evaluate(() => ({
		panel: !!document.querySelector('.oco-uploads, #uploadprogresswrapper'),
		knopf: !!document.getElementById('oco-upload-button'),
	}));
	wahr('Neu-Knopf in der Kopfleiste', uploadHuelle.knopf === true);
	wahr('Platz für den Fortschritt vorhanden', uploadHuelle.panel === true);

	/* ---- Screen 4: Suche --------------------------------------------- */
	console.log('\n== 4 · Suche ==');
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await warteAuf(seite, SICHTBAR + ' tr[data-file]');
	const suchfeld = '#header .searchbox input[type=search]';
	await warteAuf(seite, suchfeld);
	await seite.click(suchfeld);
	await seite.type(suchfeld, 'welcome', { delay: 60 });
	// Die Filterung läuft entprellt. Statt einer festen Wartezeit auf den
	// Zustand warten, der gemessen werden soll: sichtbare Zeilen, die alle
	// zum Suchwort passen.
	await warteBis(seite, () => {
		const sicht = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
		if (!sicht) { return false; }
		const zeilen = [...sicht.querySelectorAll('tr[data-file]')]
			.filter((tr) => tr.getBoundingClientRect().height > 0);
		return zeilen.length > 0 && zeilen.every((tr) =>
			(tr.getAttribute('data-file') || '').toLowerCase().indexOf('welcome') >= 0);
	}, 60000);

	const suche = await seite.evaluate((sel) => {
		const KEIN = '‹fehlt›';
		const sicht = document.querySelector(sel);
		const feld = document.querySelector('#header .searchbox input[type=search]');
		const sichtbar = sicht ? [...sicht.querySelectorAll('tr[data-file]')]
			.filter((tr) => tr.getBoundingClientRect().height > 0) : [];
		return {
			feldWert: feld ? feld.value : KEIN,
			feldHoehe: feld ? Math.round(feld.getBoundingClientRect().height) : KEIN,
			feldRadius: feld ? getComputedStyle(feld).borderTopLeftRadius : KEIN,
			treffer: sicht ? sichtbar.length : KEIN,
			// Wieder kein `every` auf einer womöglich leeren Menge: gezählt
			// wird, was NICHT passt.
			danebenTreffer: sichtbar.filter((tr) =>
				(tr.getAttribute('data-file') || '').toLowerCase().indexOf('welcome') < 0).length,
			danebenNamen: sichtbar.filter((tr) =>
				(tr.getAttribute('data-file') || '').toLowerCase().indexOf('welcome') < 0)
				.map((tr) => tr.getAttribute('data-file')).slice(0, 5).join(', '),
		};
	}, SICHTBAR);
	wert('Suchfeld hält die Eingabe', suche.feldWert, 'welcome');
	// Der Sollwert kommt aus core/css/owncloud-tokens.css, nicht aus der
	// Erinnerung: `--oco-btn-pill: 38px`. Vorher stand hier „36 hoch
	// (Entwurf)" mit einem Fenster von 34 bis 40 - der Schritt bestand also
	// auch dann, wenn die Höhe gar nicht mehr zum Entwurf passte, und sein
	// Name nannte eine Zahl, die es im Entwurf nicht mehr gibt. Ein Fenster
	// verdeckt genau das, was die Prüfung zeigen soll.
	wert('Suchfeld so hoch wie --oco-btn-pill', suche.feldHoehe, 38);
	wert('Suchfeld als Pille (--oco-radius-pill)', suche.feldRadius, '999px');
	wahr('Treffer sichtbar', suche.treffer !== FEHLT && suche.treffer > 0,
		String(suche.treffer));
	wert('nur Treffer stehen in der Liste', suche.danebenTreffer, 0, suche.danebenNamen);

	/* ---- Schlussbericht ---------------------------------------------- *
	 * Ein Zähler allein ist keine Aussage: „1 Abweichung(en)" hat schon
	 * einmal einen halben Tag gekostet, weil niemand sah, welcher Schritt
	 * gemeint war. Deshalb steht jede Abweichung hier noch einmal mit
	 * Namen, Soll und Ist - auch dann, wenn die Zeile im langen Protokoll
	 * weiter oben untergegangen ist.
	 *
	 * Der Bericht steht VOR dem Aufräumen, und das ist kein Schönheits-
	 * grund: Das Aufräumen spricht die Freigabe-Schnittstelle an und dauert
	 * auf der zähen Instanz Minuten. Stand es davor, verschwand das Ergebnis
	 * hinter einem Abbruch, der mit dem Gemessenen nichts zu tun hatte.
	 * ------------------------------------------------------------------ */
	const gefallen = schritte.filter((s) => !s.ok);
	console.log('\n=== Ergebnis ===');
	console.log((schritte.length - gefallen.length) + '/' + schritte.length + ' Schritte bestanden');
	if (gefallen.length === 0) {
		console.log('\nScreens in Ordnung.');
	} else {
		console.log('\n' + gefallen.length + ' Abweichung(en):');
		gefallen.forEach((s) => {
			console.log('  FEHL  ' + s.name
				+ '\n          ist:  ' + s.ist
				+ '\n          soll: ' + s.soll
				+ (s.zusatz ? '\n          ' + s.zusatz : ''));
		});
	}

	/* ---- Aufräumen ---------------------------------------------------- */
	console.log('\n(räume auf)');
	await mitBudget(seite.evaluate(async (name) => {
		try { await window.OC.Files.getClient().remove('/' + name); } catch (e) { /* egal */ }
	}, ordner), 60000, 'Probeordner');

	// Die Probe-Datei aus Screen 3 samt ihrer Freigaben. Ohne diesen Schritt
	// bleibt pro Lauf ein weiterer öffentlicher Link auf der Instanz stehen:
	// die Datei trägt jedes Mal denselben Namen, das PUT überschreibt sie
	// nur, und das POST legt darauf eine zusätzliche Link-Freigabe an. Erst
	// die Freigaben löschen, dann die Datei - der Pfad wird für die
	// OCS-Abfrage gebraucht, danach gibt es ihn nicht mehr.
	//
	// Die Löschungen laufen in Bündeln statt einzeln nacheinander: aus den
	// Läufen VOR dieser Aufräumung liegen dutzende Link-Freigaben auf
	// derselben Datei, und jede einzelne Anfrage kostet auf dem eingebauten
	// PHP-Server Sekunden.
	await mitBudget(seite.evaluate(async (name) => {
		const kopf = {
			requesttoken: document.head.getAttribute('data-requesttoken'),
			'OCS-APIREQUEST': 'true'
		};
		const wurzel = OC.linkToOCS('apps/files_sharing/api/v1', 2);
		try {
			const antwort = await fetch(
				wurzel + 'shares?format=json&path=/' + encodeURIComponent(name),
				{ headers: kopf }
			);
			const daten = await antwort.json();
			const freigaben = (daten.ocs && daten.ocs.data) || [];
			for (let i = 0; i < freigaben.length; i += 4) {
				await Promise.all(freigaben.slice(i, i + 4).map((f) =>
					fetch(wurzel + 'shares/' + f.id + '?format=json',
						{ method: 'DELETE', headers: kopf }).catch(() => null)));
			}
		} catch (e) { /* keine Freigaben oder keine Antwort: weiter */ }
		try { await window.OC.Files.getClient().remove('/' + name); } catch (e) { /* egal */ }
	}, PROBE), 180000, 'Probedatei samt Freigaben');

	await browser.close();
	process.exit(gefallen.length === 0 ? 0 : 1);
})().catch(async (fehler) => {
	// Ein Absturz darf nicht wie ein bestandener Lauf aussehen: was bis
	// dahin gemessen wurde, kommt trotzdem auf den Tisch.
	console.error('\nLauf abgebrochen: ' + (fehler && fehler.message ? fehler.message : fehler));
	if (schritte.length) { bericht(schritte, 'bis zum Abbruch gemessen'); }
	process.exit(2);
});
