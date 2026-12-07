'use strict';
/**
 * Rauchtest nach den Auditkorrekturen: laufen die Kernwege noch?
 * Dateiliste, Suche mit Nachladen, Start-Ansicht, Menü auf/zu, Papierkorb.
 */
const { chromium } = require('playwright');
const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 1000 } });
	s.setDefaultTimeout(120000); s.setDefaultNavigationTimeout(120000);
	const fehler = [];
	s.on('pageerror', (e) => fehler.push(e.message.slice(0, 140)));
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', process.env.OC_PASSWORD); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');

	const ergebnis = {};

	// 1. Dateiliste
	await s.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3500);
	ergebnis.zeilen = await s.evaluate(() => document.querySelectorAll('#fileList tr[data-file]').length);

	// 2. Neu-Menü auf und zu — der kritische Punkt aus der Gegenprüfung.
	// Der eine Einstieg ist der Hochladen-Knopf der Kopfleiste; die alten
	// Kennungen bleiben als Rückfall für Stände ohne Schale.
	const knopf = await s.$('#oco-upload-button, #controls .button.new, #new');
	if (knopf) {
		await knopf.click();
		await s.waitForTimeout(700);
		const auf = await s.evaluate(() => {
			const k = document.querySelector('#oco-upload-button, #new, #controls .button.new');
			return k ? k.getAttribute('aria-expanded') : 'kein Knopf';
		});
		await s.keyboard.press('Escape');
		await s.click('#app-content', { position: { x: 400, y: 400 } }).catch(() => {});
		await s.waitForTimeout(900);
		const zu = await s.evaluate(() => {
			const k = document.querySelector('#oco-upload-button, #new, #controls .button.new');
			return k ? k.getAttribute('aria-expanded') : 'kein Knopf';
		});
		ergebnis.menue = auf + ' -> ' + zu;
	} else { ergebnis.menue = 'kein Knopf gefunden'; }

	// 3. Start-Ansicht (FeedService: Favoriten in Sammelabfrage)
	await s.goto(BASIS + '/index.php/apps/dashboard/', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3500);
	// Nur die echten Bausteine der Start-Ansicht zaehlen: das generische
	// '#app-content .section' zaehlte auch einen leer gelaufenen Feed gruen,
	// und '.oco-dash-row' existiert im Produkt gar nicht (R10).
	ergebnis.startKarten = await s.evaluate(() =>
		document.querySelectorAll('.oco-dash-card').length);

	// 4. Suche
	await s.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(2500);
	const feld = await s.$('#searchbox, .oco-search input, input[type=search]');
	if (feld) {
		await feld.fill('probe');
		await s.waitForTimeout(3500);
		ergebnis.suche = await s.evaluate(() => {
			const r = document.getElementById('searchresults');
			return { sichtbar: !!r && !r.classList.contains('hidden'),
				treffer: r ? r.querySelectorAll('tr.result').length : 0,
				paddingTop: r ? getComputedStyle(r).paddingTop : '-' };
		});
	} else { ergebnis.suche = 'kein Suchfeld'; }

	// 5. Papierkorb
	await s.goto(BASIS + '/index.php/apps/files/?view=trashbin', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3000);
	ergebnis.papierkorb = await s.evaluate(() => ({
		ansichtDa: !!document.getElementById('fileList'),
		zeilen: document.querySelectorAll('#fileList tr').length,
		// Die echte Klasse heisst .oco-trash-notice (screens.js) - der alte
		// Selektor .oco-trash-banner/.oco-hinweis konnte NIE matchen und
		// meldete konstruktionsbedingt immer 'kein Banner'. Ob ein Banner da
		// ist, haengt von der Fristen-Konfiguration ab - deshalb Messwert,
		// keine Pflicht.
		banner: (document.querySelector('.oco-trash-notice') || {}).textContent?.trim().slice(0, 70) || 'kein Banner',
	}));

	console.log(JSON.stringify(ergebnis, null, 1));
	if (fehler.length) { console.log('SKRIPTFEHLER: ' + [...new Set(fehler)].join(' | ')); }
	// Der Menü-Zustand wurde bisher gemessen und ausgedruckt, aber nicht
	// bewertet — ein Wert in der Konsole ist kein Nachweis, solange der Lauf
	// bei einem falschen Wert grün bleibt. Erwartet wird der volle Weg:
	// zu -> auf -> zu. Genau daran war die erste Fassung der
	// Zustandserkennung gescheitert (sie merkte das Schließen nicht).
	const menueOk = ergebnis.menue === 'true -> false';
	if (!menueOk) { console.log('MENÜ: erwartet "true -> false", gemessen "' + ergebnis.menue + '"'); }
	// Ein fehlendes Suchfeld ist ein Befund, kein Freifahrtschein: die Suche
	// gehoert zur Kopfleiste jeder Seite. Verlangt wird, dass das Feld da ist
	// und die Trefferflaeche nach der Eingabe sichtbar wird (die Trefferzahl
	// haengt von den Testdaten ab und bleibt Messwert). Der Papierkorb muss
	// als Ansicht rendern; wie viele Zeilen er hat, entscheiden die Daten.
	const sucheOk = typeof ergebnis.suche === 'object'
		&& ergebnis.suche.sichtbar && ergebnis.suche.paddingTop === '0px';
	if (!sucheOk) { console.log('SUCHE: ' + JSON.stringify(ergebnis.suche)); }
	const ok = ergebnis.zeilen > 0 && ergebnis.startKarten > 0 && !fehler.length && menueOk
		&& sucheOk && ergebnis.papierkorb.ansichtDa;
	console.log(ok ? 'BESTANDEN' : 'DURCHGEFALLEN');
	await b.close();
	process.exit(ok ? 0 : 1);
})();
