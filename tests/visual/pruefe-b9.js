/**
 * B9 - Struktur und Zustaende, Nachweis am laufenden Produkt.
 *
 * Prueft, was das Paket B9 verlangt, nicht was der Quelltext verspricht:
 * Tabellenkoepfe mit scope, Sortierrichtung, Name der Tabelle, Zustand des
 * Neu-Knopfes, Fortschrittsrollen, Escape hebt die Auswahl auf und die
 * beiden Navigationsbereiche schliessen einander auf schmalen Fenstern aus.
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-b9.js');
	process.exit(2);
}

const ergebnisse = [];
function pruefe(name, bedingung, zusatz) {
	ergebnisse.push({ name, ok: !!bedingung, zusatz: zusatz || '' });
}

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 1440, height: 900 } });

	await seite.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');
	if (await seite.locator('#user').count()) {
		console.error('Anmeldung fehlgeschlagen.');
		await browser.close();
		process.exit(2);
	}

	/* ---------- Dateiliste ---------- */
	await seite.goto(`${BASIS}/index.php/apps/files/`, { waitUntil: 'domcontentloaded' });
	// Die Liste kommt per PROPFIND nach; auf dieser Instanz dauert das bis zu
	// acht Sekunden. Feste Wartezeiten messen sonst den leeren Zwischenstand
	// und melden Fehler, die keine sind.
	await seite.waitForSelector('#fileList tr[data-file]', { timeout: 30000 }).catch(() => {});
	await seite.waitForTimeout(400);

	const tabelle = await seite.evaluate(() => {
		const th = Array.from(document.querySelectorAll('#filestable th'));
		const sichtbar = th.filter((e) => e.offsetParent !== null);
		return {
			thGesamt: th.length,
			ohneScope: sichtbar.filter((e) => !e.getAttribute('scope')).length,
			mitSort: th.filter((e) => e.getAttribute('aria-sort')).length,
			sortWert: (th.find((e) => e.getAttribute('aria-sort')) || {}).ariaSort || '',
			tabelleName: (() => {
				const t = document.getElementById('filestable');
				if (!t) { return ''; }
				return t.getAttribute('aria-label') || t.getAttribute('aria-labelledby') || '';
			})()
		};
	});
	pruefe('Sichtbare th tragen scope', tabelle.ohneScope === 0,
		`${tabelle.ohneScope} von ${tabelle.thGesamt} ohne`);
	pruefe('Sortierspalte meldet aria-sort', tabelle.mitSort >= 1, `Wert: ${tabelle.sortWert}`);
	pruefe('Tabelle hat einen Namen', tabelle.tabelleName !== '', tabelle.tabelleName);

	// Der eine Einstieg zum Anlegen ist der Hochladen-Knopf der Kopfleiste;
	// er oeffnet das Neu-Menue der Dateien-App.
	const neuKnopf = await seite.evaluate(() => {
		const k = document.getElementById('oco-upload-button');
		if (!k) { return null; }
		return { pop: k.getAttribute('aria-haspopup'), exp: k.getAttribute('aria-expanded') };
	});
	pruefe('Hochladen-Knopf meldet Menue', neuKnopf && neuKnopf.pop === 'menu',
		neuKnopf ? `haspopup=${neuKnopf.pop}` : 'Knopf fehlt');
	pruefe('Hochladen-Knopf meldet Zustand', neuKnopf && neuKnopf.exp === 'false',
		neuKnopf ? `expanded=${neuKnopf.exp}` : '');

	/* ---------- Escape hebt die Auswahl auf ---------- */
	// Ohne Zeile keine Auswahl: notfalls eine Datei anlegen, damit der Punkt
	// wirklich geprueft und nicht stillschweigend uebersprungen wird.
	if (!(await seite.locator('#fileList tr input.selectCheckBox').count())) {
		await seite.evaluate(async () => {
			const token = document.head.getAttribute('data-requesttoken');
			await fetch(OC.linkToRemoteBase('webdav') + '/b9-probe.txt', {
				method: 'PUT',
				headers: { requesttoken: token },
				body: 'Probe fuer die Auswahlpruefung.'
			});
		});
		await seite.reload({ waitUntil: 'domcontentloaded' });
		await seite.waitForSelector('#fileList tr[data-file]', { timeout: 30000 }).catch(() => {});
		await seite.waitForTimeout(400);
	}

	// Geklickt wird das Label, nicht das Kaestchen: ownCloud blendet die
	// Checkbox aus und laesst das Label die Arbeit tun. Ein erzwungener Klick
	// auf das unsichtbare Kaestchen waehlt nichts aus - die Messung meldete
	// dann "vorher 0" und damit einen Fehler, den es nicht gibt.
	const ersteZeile = seite.locator('#fileList tr[data-file] label[for^="select-files-"]').first();
	if (await ersteZeile.count()) {
		await ersteZeile.click();
		await seite.waitForTimeout(400);
		const vorher = await seite.evaluate(
			() => document.querySelectorAll('#fileList tr.selected').length);
		await seite.keyboard.press('Escape');
		await seite.waitForTimeout(350);
		const nachher = await seite.evaluate(
			() => document.querySelectorAll('#fileList tr.selected').length);
		pruefe('Escape hebt die Auswahl auf', vorher > 0 && nachher === 0,
			`vorher ${vorher}, nachher ${nachher}`);
	} else {
		pruefe('Escape hebt die Auswahl auf', false, 'keine Zeile zum Auswaehlen gefunden');
	}

	/* ---------- Zaehler mit Einheit ---------- */
	await seite.waitForTimeout(1200);
	const zaehler = await seite.evaluate(() => {
		const s = document.querySelector('.oco-nav-counter');
		if (!s) { return null; }
		return {
			text: s.textContent.trim(),
			versteckt: !!s.querySelector('.hidden-visually'),
			wort: (s.querySelector('.hidden-visually') || {}).textContent || ''
		};
	});
	if (zaehler) {
		pruefe('Zaehler nennt die Einheit', zaehler.versteckt && /\d/.test(zaehler.wort),
			`gelesen: "${zaehler.text}"`);
	} else {
		// Kein Freifahrtschein mehr (E5): Ob der Zaehler zu Recht fehlt,
		// entscheidet der Datenbestand - gibt es Freigaben, MUSS er stehen.
		const freigaben = await seite.evaluate(() =>
			document.querySelectorAll('#fileList tr[data-share-types], #fileList .action-share.shared-style').length);
		pruefe('Zaehler nennt die Einheit', freigaben === 0,
			freigaben === 0
				? 'kein Zaehler, aber auch keine Freigabe sichtbar - zulaessig'
				: freigaben + ' Freigaben sichtbar, aber kein Zaehler - Selektor kaputt?');
	}

	/* ---------- Navigationsbereiche auf schmalem Fenster ---------- */
	await seite.setViewportSize({ width: 390, height: 844 });
	await seite.waitForTimeout(700);

	// offsetParent taugt hier nicht: bei position:fixed ist es immer null -
	// die Reiterleiste haette als unsichtbar gegolten, obwohl sie am unteren
	// Rand steht. Gemessen wird deshalb die tatsaechliche Flaeche.
	const SICHTBAR = `(e) => {
		const s = getComputedStyle(e);
		if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') { return false; }
		const r = e.getBoundingClientRect();
		return r.width > 0 && r.height > 0;
	}`;

	const zu = await seite.evaluate((quelle) => {
		const sichtbar = eval(quelle);
		return Array.from(document.querySelectorAll('nav[aria-label]'))
			.filter((e) => sichtbar(e) && !e.hasAttribute('inert'))
			.map((e) => e.getAttribute('aria-label'));
	}, SICHTBAR);
	pruefe('Zugeklappt nur ein Navigationsbereich', zu.length <= 1, `gefunden: ${zu.join(' | ')}`);

	const knopf = seite.locator('#oco-sidebar-toggle');
	if (await knopf.count()) {
		await knopf.click();
		await seite.waitForTimeout(500);
		const auf = await seite.evaluate((quelle) => {
			const sichtbar = eval(quelle);
			return {
				erreichbar: Array.from(document.querySelectorAll('nav[aria-label]'))
					.filter((e) => sichtbar(e) && !e.hasAttribute('inert'))
					.map((e) => e.getAttribute('aria-label')),
				reiterInert: (() => {
					const r = document.querySelector('.oco-tabbar');
					return r ? r.hasAttribute('inert') : null;
				})()
			};
		}, SICHTBAR);
		pruefe('Aufgeklappt nur ein Navigationsbereich', auf.erreichbar.length <= 1,
			`gefunden: ${auf.erreichbar.join(' | ')}`);
		pruefe('Reiterleiste hinter der Ueberlagerung gesperrt', auf.reiterInert === true,
			`inert=${auf.reiterInert}`);
	}

	/* ---------- Fortschrittsrollen unter echtem Upload ---------- */
	// Ein leeres Dokument beweist nichts: die Balken entstehen erst, wenn
	// etwas laeuft. Also wird wirklich hochgeladen und waehrenddessen
	// gemessen - gross genug, dass der Vorgang messbar dauert.
	await seite.setViewportSize({ width: 1440, height: 900 });
	await seite.goto(`${BASIS}/index.php/apps/files/`, { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#fileList tr[data-file]', { timeout: 30000 }).catch(() => {});

	// Ueber den Knopf der Kopfleiste, nicht ueber das versteckte Feld: der
	// Knopf oeffnet das Neu-Menue der Dateien-App, und erst dessen Eintrag
	// "Hochladen" oeffnet die Dateiwahl. Ein setInputFiles am alten Feld
	// loeste deshalb gar keinen Upload aus.
	const eingabe = seite.locator('#oco-upload-button');
	let gemessen = { balken: 0, gesamt: 0, wert: null };
	if (await eingabe.count()) {
		const rollenMessung = (async () => {
			for (let i = 0; i < 60; i++) {
				const jetzt = await seite.evaluate(() => {
					const b = document.querySelector('.oco-upload-bar[role="progressbar"]');
					const g = document.querySelector('.oco-uploads-total[role="progressbar"]');
					return {
						balken: document.querySelectorAll('.oco-upload-bar[role="progressbar"]').length,
						gesamt: g ? 1 : 0,
						wert: b ? b.getAttribute('aria-valuenow') : null
					};
				}).catch(() => null);
				if (jetzt && jetzt.balken > 0) { return jetzt; }
				await seite.waitForTimeout(120);
			}
			return { balken: 0, gesamt: 0, wert: null };
		})();

		await eingabe.click();
		await seite.waitForSelector('.newFileMenu:not(.hidden)', { timeout: 10000 });
		const [wahl] = await Promise.all([
			seite.waitForEvent('filechooser', { timeout: 15000 }),
			seite.click('.newFileMenu [data-action="upload"]')
		]);
		// Eindeutiger Name je Lauf: bei gleichem Namen fragt ownCloud, ob
		// ueberschrieben werden soll - der Upload bleibt dann stehen und der
		// Balken erreicht nie 100.
		await wahl.setFiles({
			name: `b9-fortschritt-${Date.now()}.bin`,
			mimeType: 'application/octet-stream',
			buffer: Buffer.alloc(12 * 1024 * 1024, 7)
		});
		gemessen = await rollenMessung;
	}
	pruefe('Fortschrittsbalken meldet Rolle und Wert',
		gemessen.balken > 0 && gemessen.wert !== null,
		`Balken ${gemessen.balken}, Wert ${gemessen.wert}`);
	pruefe('Gesamtfortschritt meldet Rolle', gemessen.gesamt > 0,
		`gefunden ${gemessen.gesamt}`);

	/* ---------- Endwert nach Abschluss ---------- */
	// Sichtbar voll, aber 0 gemeldet - das war der Zustand, solange nur die
	// Fortschrittsereignisse den Wert pflegten.
	const ende = await seite.waitForFunction(() => {
		const b = document.querySelector('.oco-upload-bar');
		const g = document.querySelector('.oco-uploads-total');
		if (!b || !g) { return false; }
		return b.getAttribute('aria-valuenow') === '100'
			&& g.getAttribute('aria-valuenow') === '100' ? { b: '100', g: '100' } : false;
	// Der zweite Parameter von waitForFunction ist das ARGUMENT der Funktion,
	// nicht ein Optionsobjekt - die Frist stand hier an der falschen Stelle
	// und galt deshalb nicht. Die Drei-Argument-Form setzt sie richtig.
	}, null, { timeout: 40000 }).then((h) => h.jsonValue()).catch(() => null);
	pruefe('Balken meldet nach Abschluss 100', ende !== null,
		ende ? 'Zeile und Gesamt auf 100' : 'Wert blieb stehen');

	/* ---------- Kein Doppelbau ---------- */
	// start() laeuft bei jeder Aenderung der Liste erneut. Baut eine der
	// Funktionen dabei ihr Element neu, statt das vorhandene zu erkennen,
	// vervielfacht es sich unbemerkt - genau so entstanden 74 Upload-Panels.
	const doppelt = await seite.evaluate(() => ({
		panels: document.querySelectorAll('.oco-uploads').length,
		leisten: document.querySelectorAll('.oco-selectbar').length,
		koepfe: document.querySelectorAll('.oco-list-head').length,
		hinweise: document.querySelectorAll('.oco-trash-notice').length
	}));
	pruefe('Kein Element doppelt gebaut',
		doppelt.panels <= 1 && doppelt.leisten <= 1 && doppelt.koepfe <= 1
			&& doppelt.hinweise <= 1,
		`Panel ${doppelt.panels}, Leiste ${doppelt.leisten}, Kopf ${doppelt.koepfe}, Hinweis ${doppelt.hinweise}`);

	await browser.close();

	let fehler = 0;
	console.log('\n--- B9 am laufenden Produkt ---');
	ergebnisse.forEach((e) => {
		if (!e.ok) { fehler++; }
		console.log(`${e.ok ? 'OK  ' : 'FEHL'}  ${e.name}${e.zusatz ? '  (' + e.zusatz + ')' : ''}`);
	});
	console.log(`\n${ergebnisse.length - fehler}/${ergebnisse.length} bestanden`);
	process.exit(fehler ? 1 : 0);
})();
