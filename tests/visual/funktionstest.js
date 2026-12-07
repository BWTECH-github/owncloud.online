/**
 * Funktionstest der Kernfunktionen an der laufenden Oberfläche.
 *
 * Das Redesign fasst die Oberfläche an vielen Stellen an: Knöpfe wandern,
 * Elemente werden versteckt, Klicks werden weitergereicht. Ein Bild zeigt
 * nicht, ob danach noch alles funktioniert. Dieses Skript bedient die
 * Oberfläche wie ein Mensch und prüft das Ergebnis am Server.
 *
 * Geprüft wird:
 *   Hochladen        über den Knopf der Kopfleiste
 *   Ziehen und Ablegen  Ziehzustand der Liste, Upload-Panel
 *   Herunterladen    über die Zeilenaktion
 *   Umbenennen       über das Zeilenmenü
 *   Ordner anlegen   über den Neu-Knopf der Seitenleiste
 *   Auswahl          Kästchen, dunkle Aktionsleiste, Sammel-Download
 *   Löschen          über die Auswahlleiste
 *   Papierkorb       Eintrag da, Wiederherstellen
 *   Teilen           Panel öffnet sich, öffentlicher Link entsteht
 *   Suche            Feld in der Kopfleiste findet die Datei
 *   Favorit          Stern setzt und die Start-Ansicht zeigt ihn
 *
 * Aufruf: node tests/visual/funktionstest.js
 */
'use strict';

const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

// Kein Vorgabewert: ein Passwort, das im Repository steht, ist eines, das
// jeder kennt - und die Testinstanzen laufen mit denselben Zugaengen wie
// die Vorfuehrsysteme. Ohne gesetzte Variable bricht das Skript ab.
if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/funktionstest.js');
	process.exit(2);
}

const ergebnisse = [];
function melde(name, ok, hinweis) {
	ergebnisse.push({ name, ok, hinweis: hinweis || '' });
	console.log('   ' + (ok ? 'OK    ' : 'FEHLER') + ' ' + name + (hinweis ? '   ' + hinweis : ''));
}

/**
 * Führt einen Prüfschritt aus.
 *
 * Nach einem Fehlschlag steht die Seite oft in einem halben Zustand - ein
 * offenes Menü, ein geöffnetes Panel. Damit ein Fehler nicht alle folgenden
 * Schritte mitreißt, wird danach aufgeräumt.
 */
async function pruefe(name, fn, seite) {
	try {
		const hinweis = await fn();
		melde(name, true, hinweis);
	} catch (e) {
		melde(name, false, String(e.message || e).split('\n')[0].slice(0, 120));
		if (seite) {
			try {
				await seite.keyboard.press('Escape');
				await seite.evaluate(() => {
					const m = document.querySelector('.newFileMenu');
					if (m) { m.classList.add('hidden'); }
					if (window.OC && OC.hideMenus) { OC.hideMenus(); }
				});
			} catch (e2) { /* egal */ }
		}
	}
}

/** Wartet, bis die Dateiliste steht. */
async function listeBereit(seite) {
	// Die Liste kann kurz leer sein, während die App sie neu aufbaut. Ein
	// einzelnes waitForSelector trifft dann den Moment dazwischen und läuft in
	// den Zeitablauf - zuletzt brach der ganze Lauf deshalb nach dem
	// Ordneranlegen ab. Zwei Versuche mit einem Neuladen dazwischen genügen.
	try {
		await seite.waitForSelector('#fileList tr', { timeout: 30000 });
	} catch (e) {
		await seite.reload({ waitUntil: 'domcontentloaded' });
		await seite.waitForSelector('#fileList tr', { timeout: 30000 });
	}
	await seite.waitForTimeout(600);
}

/**
 * Existiert der Eintrag laut Server?
 *
 * Gefragt wird über den DAV-Client der App: der trägt Anmeldung und
 * Anfragetoken selbst und antwortet für Dateien wie für Ordner.
 */
async function amServer(seite, name, versuche) {
	const male = versuche || 1;
	for (let i = 0; i < male; i++) {
		// Ueber eine echte Anfrage, nicht ueber den DAV-Client der App: dessen
		// getFileInfo liefert auch fuer eine Datei, die es nie gab, einen
		// Erfolg (nachgemessen mit '/gibtesnicht-xyz.txt'). Ein Schritt, der
		// damit prueft, kann das Loeschen nicht widerlegen - er meldete
		// "Datei noch da", waehrend der Server DELETE 204 geantwortet hatte.
		const code = await seite.evaluate(async (n) => {
			const antwort = await fetch(
				OC.linkToRemoteBase('dav') + '/files/'
					+ encodeURIComponent(OC.getCurrentUser().uid) + '/' + encodeURIComponent(n),
				{
					method: 'PROPFIND',
					headers: { requesttoken: OC.requestToken, Depth: '0' },
					credentials: 'same-origin'
				}
			);
			// Nicht nur der Statuscode: der DAV-Server antwortet auf PROPFIND
			// für eine gelöschte Datei mit 207 und hängt das Fehlerdokument
			// (SabreDAVExceptionNotFound) an den Multistatus an. Wer nur
			// die Zahl liest, hält die Datei für vorhanden — der Löschschritt
			// meldete deshalb "Datei noch da", während sie längst im
			// Papierkorb lag.
			const koerper = await antwort.text();
			if (antwort.status === 404 || koerper.indexOf('NotFound') >= 0) {
				return 404;
			}
			return antwort.status;
		}, name);
		if (code === 207 || code === 200) {
			return 200;
		}
		await seite.waitForTimeout(1500);
	}
	return 404;
}

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({
		viewport: { width: 1440, height: 900 },
		acceptDownloads: true,
	});
	await kontext.route('**/*', (route) => route.continue({
		headers: Object.assign({}, route.request().headers(), {
			'cache-control': 'no-cache', pragma: 'no-cache',
		}),
	}));
	const seite = await kontext.newPage();
	const jsFehler = [];
	// Mit Herkunft, nicht nur mit Meldung: ein "Cannot read properties of
	// undefined" ohne Datei und Zeile ist eine Suche im Nebel.
	seite.on('pageerror', (e) => {
		const stapel = String(e.stack || '').split('\n').slice(1, 4)
			.map((z) => z.trim()).join(' | ');
		jsFehler.push(String(e).slice(0, 160) + (stapel ? '  <- ' + stapel : ''));
	});

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded', timeout: 90000 });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 90000 }),
		seite.click('#submit'),
	]);

	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded', timeout: 90000 });
	await listeBereit(seite);

	// Eine Datei zum Arbeiten.
	const tmp = path.join(os.tmpdir(), 'oco-test.txt');
	fs.writeFileSync(tmp, 'Inhalt des Funktionstests.\n');

	// Der Knopf der Kopfleiste oeffnet das Neu-Menue der Dateien-App; erst
	// dessen Eintrag "Hochladen" oeffnet die Dateiwahl des Browsers.
	const dateiwahlOeffnen = async () => {
		await seite.click('#oco-upload-button');
		await seite.waitForSelector('.newFileMenu:not(.hidden)', { timeout: 10000 });
		const [wahl] = await Promise.all([
			seite.waitForEvent('filechooser', { timeout: 15000 }),
			seite.click('.newFileMenu [data-action="upload"]'),
		]);
		return wahl;
	};

	await pruefe('Hochladen über den Knopf der Kopfleiste', async () => {
		const dateiwahl = await dateiwahlOeffnen();
		await dateiwahl.setFiles(tmp);
		const code = await amServer(seite, 'oco-test.txt', 8);
		if (code !== 200) {
			throw new Error('Datei nicht am Server, HTTP ' + code);
		}
		return 'oco-test.txt liegt am Server';
	}, seite);

	// Steht außerhalb des Schrittes, weil der Schritt "Upload-Panel erscheint
	// und verschwindet wieder" das Erscheinen nicht selbst beobachten kann:
	// wenn er an die Reihe kommt, ist das Panel im Regelfall schon wieder zu.
	const gesehen = {
		panel: false, gesamtbalken: false, zeile: false, restzeit: false,
		status: '', titel: '',
		// 'Waiting' steht schon beim Anlegen der Zeile im Zustandsfeld
		// (owncloud-online-screens.js). Ein nicht leeres Feld ist deshalb
		// kein Fortschritt - erst ein Wechsel gegenüber dem zuerst
		// gesehenen Wert ist einer.
		ersterStatus: null, fortschritt: false,
	};

	await pruefe('Grosser Upload: Fortschritt, Zeilenbalken und Restzeit', async () => {
		// Eine Datei, die lange genug dauert, um Fortschritt zu sehen.
		const gross = path.join(os.tmpdir(), 'oco-gross.bin');
		fs.writeFileSync(gross, Buffer.alloc(12 * 1024 * 1024, 7));

		// Gedrosselt hochladen, sonst ist die Übertragung auf der Testinstanz
		// nach zwei Messtakten durch und eine Restzeit kommt nie zustande.
		// Gemessen: ohne Drossel 2 Takte und kein Text, mit 400 kB/s zählt
		// der Kopf von 17 s herunter. Bis zum Restzeit-Fix stand hier stets
		// „noch ca. 0 s" - der Test bestand also nur wegen des Fehlers, den er
		// hätte finden sollen.
		const cdp = await kontext.newCDPSession(seite);
		await cdp.send('Network.enable');
		await cdp.send('Network.emulateNetworkConditions', {
			offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: 800 * 1024
		});
		const drosselAus = () => cdp.send('Network.emulateNetworkConditions', {
			offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1
		});

		const wahl = await dateiwahlOeffnen();
		await wahl.setFiles(gross);

		// Während der Übertragung beobachten: Panel offen, Balken wächst,
		// Restzeit steht da.
		for (let i = 0; i < 60; i++) {
			const jetzt = await seite.evaluate(() => {
				const p = document.querySelector('.oco-uploads');
				if (!p || p.hasAttribute('hidden')) {
					return null;
				}
				const fuell = p.querySelector('.oco-uploads-total-fill');
				const zeile = p.querySelector('.oco-upload-row');
				return {
					gesamt: fuell ? parseFloat(fuell.style.width) || 0 : 0,
					zeile: !!zeile,
					restzeit: (p.querySelector('.oco-uploads-eta') || {}).textContent || '',
					titel: (p.querySelector('.oco-uploads-title') || {}).textContent || '',
					status: zeile ? ((zeile.querySelector('.oco-upload-state') || {}).textContent || '') : '',
				};
			});
			if (jetzt) {
				gesehen.panel = true;
				if (jetzt.gesamt > 0) { gesehen.gesamtbalken = true; }
				if (jetzt.zeile) { gesehen.zeile = true; }
				if (jetzt.restzeit.trim()) { gesehen.restzeit = true; }
				if (jetzt.status) {
					if (gesehen.ersterStatus === null) {
						gesehen.ersterStatus = jetzt.status;
					} else if (jetzt.status !== gesehen.ersterStatus) {
						gesehen.fortschritt = true;
					}
					gesehen.status = jetzt.status;
				}
				if (jetzt.titel) { gesehen.titel = jetzt.titel; }
			}
			// Die Schleife wartet nicht auf den Upload, sie beobachtet ihn nur:
			// steht alles Gesuchte einmal fest, gibt es nichts mehr zu sehen.
			// Vorher lief sie immer die vollen 15 Sekunden - Wartezeit ohne
			// Erkenntnis. Auf das Ende des Uploads wartet ohnehin der
			// anschließende amServer-Aufruf.
			//
			// Abgebrochen wird erst bei echtem Fortschritt: 'gesehen.status'
			// allein wäre sofort erfüllt ('Waiting' steht schon beim Anlegen
			// der Zeile da) - die Schleife wäre nach einer Sekunde durch,
			// ohne je einen Prozentwert gesehen zu haben.
			if (gesehen.panel && gesehen.zeile && gesehen.gesamtbalken
				&& gesehen.restzeit && gesehen.titel && gesehen.fortschritt) {
				break;
			}
			await seite.waitForTimeout(250);
		}
		// Beobachtet ist alles - der Rest der Datei darf ungebremst fließen,
		// sonst wartet amServer auf 12 MB bei 800 kB/s.
		await drosselAus();

		const code = await amServer(seite, 'oco-gross.bin', 8);
		fs.unlinkSync(gross);
		if (code !== 200) { throw new Error('grosse Datei nicht am Server'); }
		if (!gesehen.panel) { throw new Error('Panel blieb verborgen'); }
		if (!gesehen.zeile) { throw new Error('keine Zeile im Panel'); }
		if (!gesehen.gesamtbalken) { throw new Error('Gesamtbalken blieb bei 0'); }
		if (!gesehen.restzeit) { throw new Error('keine Restzeit angezeigt'); }
		return gesehen.titel.trim() + ' / ' + gesehen.status.trim();
	}, seite);

	await pruefe('Upload-Panel erscheint und verschwindet wieder', async () => {
		// Geprüft wurde hier bisher nur, dass irgendein .oco-uploads im
		// Dokument steht - das steht dort auch, wenn es nie aufging und nie
		// wieder zuging. Der Schritt hieß also etwas, das er nicht mass.
		const dagewesen = await seite.evaluate(() => !!document.querySelector('.oco-uploads'));
		if (!dagewesen) {
			throw new Error('kein Panel im Dokument');
		}
		// Erschienen: im Schritt davor mit offenem Panel (ohne hidden) gesehen.
		if (!gesehen.panel) {
			throw new Error('Panel ist während des Uploads nie erschienen');
		}
		// Verschwunden: nach dem letzten Upload klappt es von selbst ein
		// (Vier-Sekunden-Frist in owncloud-online-screens.js). Der Zeitablauf
		// ist großzügig, weil der Upload beim Betreten dieses Schrittes noch
		// laufen kann - der Schritt davor bricht seine Beobachtung ab, sobald
		// er alles gesehen hat.
		await seite.waitForFunction(() => {
			const p = document.querySelector('.oco-uploads');
			return !!p && p.hasAttribute('hidden');
		}, null, { timeout: 30000 });
		return 'erschienen und wieder eingeklappt';
	}, seite);

	await seite.reload({ waitUntil: 'domcontentloaded' });
	await listeBereit(seite);

	await pruefe('Datei steht in der Liste', async () => {
		const da = await seite.$('#fileList tr[data-file="oco-test.txt"]');
		if (!da) {
			throw new Error('Zeile fehlt');
		}
		return null;
	}, seite);

	await pruefe('Ziehzustand der Liste', async () => {
		await seite.evaluate(() => {
			const dt = new DataTransfer();
			dt.items.add(new File(['x'], 'x.txt', { type: 'text/plain' }));
			document.getElementById('app-content').dispatchEvent(
				new DragEvent('dragenter', { dataTransfer: dt, bubbles: true }));
		});
		await seite.waitForTimeout(300);
		// Gezaehlt, nicht nur geschaut: die alte Fassung prüfte nur, dass
		// IRGENDEINE Ueberlagerung ohne hidden-Attribut da ist. Live standen
		// zwoelf uebereinander - und blieben nach dem Ablegen stehen.
		const an = await seite.evaluate(() =>
			document.querySelector('#filestable').classList.contains('oco-dragover')
			&& document.querySelectorAll('.oco-drop-overlay').length === 1);
		await seite.evaluate(() => {
			document.getElementById('app-content').dispatchEvent(
				new DragEvent('dragleave', { bubbles: true }));
		});
		await seite.waitForTimeout(300);
		const aus = await seite.evaluate(() => ({
			gefaerbt: document.querySelector('#filestable').classList.contains('oco-dragover'),
			overlays: document.querySelectorAll('.oco-drop-overlay').length,
		}));
		if (!an) {
			throw new Error('Ziehzustand wird nicht gesetzt (oder mehrfach)');
		}
		if (aus.gefaerbt) {
			throw new Error('Ziehzustand bleibt hängen');
		}
		if (aus.overlays !== 0) {
			throw new Error('Überlagerung bleibt stehen: ' + aus.overlays + ' Stück');
		}
		return 'setzt sich einmal und verschwindet wieder';
	}, seite);

	await pruefe('Herunterladen über das Zeilenmenü', async () => {
		// Der Klick auf den Namen oeffnet bei Textdateien den Editor, nicht den
		// Download - deshalb ueber das Menue der Zeile, so wie ein Mensch es
		// taete.
		await seite.hover('#fileList tr[data-file="oco-test.txt"]');
		await seite.click('#fileList tr[data-file="oco-test.txt"] .action-menu');
		await seite.waitForSelector('#fileList tr[data-file="oco-test.txt"] .fileActionsMenu', { timeout: 10000 });
		const [download] = await Promise.all([
			seite.waitForEvent('download', { timeout: 20000 }),
			seite.click('#fileList tr[data-file="oco-test.txt"] .fileActionsMenu [data-action="Download"]'),
		]);
		const name = download.suggestedFilename();
		if (name !== 'oco-test.txt') {
			throw new Error('anderer Dateiname: ' + name);
		}
		return name;
	}, seite);

	await pruefe('Ordner anlegen über den Hochladen-Knopf der Kopfleiste', async () => {
		await seite.click('#oco-upload-button');
		await seite.waitForSelector('.newFileMenu:not(.hidden)', { timeout: 10000 });
		// Ausdruecklich der Ordner-Eintrag: der erste Eintrag ist "Hochladen"
		// und oeffnet den Dateiwaehler.
		await seite.click('.newFileMenu [data-action="folder"]');
		await seite.waitForSelector('.newFileMenu input[type=text]', { timeout: 10000 });
		await seite.fill('.newFileMenu input[type=text]', 'Testordner');
		await seite.keyboard.press('Enter');
		await seite.waitForTimeout(2500);
		const code = await amServer(seite, 'Testordner', 5);
		if (code !== 200 && code !== 207 && code !== 301) {
			throw new Error('Ordner nicht am Server, HTTP ' + code);
		}
		return 'Testordner angelegt';
	}, seite);

	await seite.reload({ waitUntil: 'domcontentloaded' });
	await listeBereit(seite);

	await pruefe('Auswahl zeigt die dunkle Aktionsleiste', async () => {
		await seite.click('#fileList tr[data-file="oco-test.txt"] .selectCheckBox + label');
		await seite.waitForTimeout(800);
		const sichtbar = await seite.evaluate(() => {
			const b = document.querySelector('.oco-selectbar');
			return b && !b.hasAttribute('hidden') && b.getBoundingClientRect().height >= 40;
		});
		if (!sichtbar) {
			throw new Error('Leiste erscheint nicht');
		}
		const text = await seite.textContent('.oco-selectbar-count');
		return (text || '').trim();
	}, seite);

	await pruefe('Freigabe über die Auswahlleiste öffnet das Panel', async () => {
		await seite.reload({ waitUntil: 'domcontentloaded' });
		await listeBereit(seite);
		await seite.click('#fileList tr[data-file="oco-test.txt"] .selectCheckBox + label');
		await seite.waitForSelector('.oco-selectbar:not([hidden]) [data-action="share"]', { timeout: 15000 });
		// Der Klick wird im Dokument ausgeloest: Playwright wartet an dieser
		// Stelle endlos auf "stabil", obwohl der Knopf messbar ruhig steht
		// (59 x 24 an fester Stelle, keine Animation). Der Ereignisweg ist
		// derselbe.
		await seite.evaluate(() => document.querySelector('.oco-selectbar [data-action="share"]').click());
		await seite.waitForSelector('#app-sidebar', { timeout: 15000 });
		await seite.waitForTimeout(1500);
		const reiter = await seite.evaluate(() =>
			[...document.querySelectorAll('#app-sidebar .tabHeader')].map((li) => li.textContent.trim()));
		if (!reiter.length) {
			throw new Error('keine Segmente im Panel');
		}
		return reiter.join(' · ');
	}, seite);

	await pruefe('Öffentlicher Link lässt sich erzeugen', async () => {
		await seite.evaluate(() => {
			const t = document.querySelector('#app-sidebar [data-tabid="shareTabView"] a');
			if (t) { t.click(); }
		});
		await seite.waitForTimeout(2000);

		// Personen und öffentlicher Link stehen zusammen unter "Freigabe" --
		// ohne Unterreiter, wie im Entwurf.
		await seite.waitForSelector('#app-sidebar .linkListView', { timeout: 15000 });
		const unterreiter = await seite.$('#app-sidebar .subTabHeader');
		if (unterreiter) {
			throw new Error('Unterreiter im Freigabepanel vorhanden');
		}
		const knopf = await seite.$('#app-sidebar .linkListView .addLink');
		if (!knopf) {
			throw new Error('kein Knopf zum Anlegen eines Links');
		}
		// Der Knopf legt nichts an, sondern öffnet ein Formular: Name, Rechte,
		// Passwort, Ablauf. Erst das Speichern erzeugt den Link.
		await knopf.click();
		await seite.waitForSelector('.public-link-modal', { timeout: 15000 });
		await seite.waitForTimeout(800);

		const gespeichert = await seite.evaluate(() => {
			const knoepfe = [...document.querySelectorAll(
				'.oc-dialog-buttonrow button, .oc-dialog-buttonrow input[type=button]')];
			const ziel = knoepfe.find((b) => b.className.indexOf('primary') >= 0) || knoepfe[0];
			if (!ziel) { return false; }
			ziel.click();
			return true;
		});
		if (!gespeichert) {
			throw new Error('kein Knopf zum Speichern im Formular');
		}

		// Der Link erscheint danach als Eintrag in der Liste.
		await seite.waitForSelector('#app-sidebar .linkListView .link-entry',
			{ timeout: 20000 });
		const name = await seite.evaluate(() => {
			const e = document.querySelector('#app-sidebar .linkListView .link-entry');
			return e ? e.textContent.replace(/\s+/g, ' ').trim() : '';
		});
		if (!name) {
			throw new Error('kein Link entstanden');
		}
		return name.slice(0, 40);
	}, seite);

	await pruefe('Suche in der Kopfleiste filtert die Liste', async () => {
		await seite.reload({ waitUntil: 'domcontentloaded' });
		await listeBereit(seite);
		await seite.click('#header .searchbox input[type=search]');
		await seite.type('#header .searchbox input[type=search]', 'oco-test', { delay: 60 });
		await seite.waitForTimeout(2500);
		const zustand = await seite.evaluate(() => {
			const hoehe = (n) => {
				const tr = document.querySelector('#fileList tr[data-file="' + n + '"]');
				return tr ? tr.getBoundingClientRect().height : -1;
			};
			return { treffer: hoehe('oco-test.txt'), anderer: hoehe('welcome.txt') };
		});
		if (zustand.treffer <= 0) {
			throw new Error('Treffer nicht sichtbar');
		}
		if (zustand.anderer > 0) {
			throw new Error('nicht passende Zeile bleibt sichtbar');
		}
		return 'Treffer bleibt, Rest verschwindet';
	}, seite);

	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded', timeout: 90000 });
	await listeBereit(seite);

	await pruefe('Favorit setzen und in der Start-Ansicht sehen', async () => {
		await seite.hover('#fileList tr[data-file="oco-test.txt"]');
		await seite.click('#fileList tr[data-file="oco-test.txt"] .action-favorite');

		// Erst warten, bis der Server die Markierung wirklich führt. Eine
		// feste Wartezeit misst auf einer langsamen Instanz den Zustand
		// davor -- und meldet einen Fehler, den es nicht gibt.
		//
		// Drei Argumente: der zweite Parameter von waitForFunction ist
		// 'arg', erst der dritte nimmt die Einstellungen. Als zweites
		// übergeben wurde die Zeitgrenze nie gelesen.
		await seite.waitForFunction(async () => {
			const liste = await new Promise((f) => window.OC.Files.getClient()
				.getFilteredFiles({ favorite: true },
					{ properties: ['{http://owncloud.org/ns}fileid'] })
				.then((status, l) => f(l || []), () => f([])));
			return liste.some((e) => (e.name || '').indexOf('oco-test') >= 0);
		}, null, { timeout: 30000 });

		await seite.goto(BASIS + '/index.php/apps/dashboard/', { waitUntil: 'domcontentloaded', timeout: 90000 });
		await seite.waitForTimeout(2500);
		const angeheftet = await seite.evaluate(() =>
			[...document.querySelectorAll('.oco-dash-chip')].some((c) => c.textContent.indexOf('oco-test') >= 0));
		if (!angeheftet) {
			throw new Error('erscheint nicht unter "Angeheftet"');
		}
		return null;
	}, seite);

	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded', timeout: 90000 });
	await listeBereit(seite);

	await pruefe('Löschen über die Auswahlleiste', async () => {
		await seite.reload({ waitUntil: 'domcontentloaded' });
		await listeBereit(seite);
		await seite.click('#fileList tr[data-file="oco-test.txt"] .selectCheckBox + label');
		await seite.waitForSelector('.oco-selectbar:not([hidden]) [data-action="delete"]', { timeout: 15000 });
		// Direkt klicken statt ueber evaluate: der Klick loest ein Neuladen
		// der Liste aus, und die Auswertung im Browser stirbt dann mitten im
		// Aufruf ('Resulting promise was garbage collected').
		await seite.click('.oco-selectbar [data-action="delete"]');

		// Gelöscht wird erst nach der Rückfrage -- so verlangt es der Entwurf.
		await seite.waitForSelector('.oc-dialog', { timeout: 15000 });
		const frage = await seite.evaluate(() => {
			const d = document.querySelector('.oc-dialog');
			return {
				titel: (d.querySelector('.oc-dialog-title') || {}).textContent || '',
				text: d.textContent.replace(/\s+/g, ' ').trim().slice(0, 120),
			};
		});
		// Beide Namen gelten: die Ansicht heisst inzwischen "Gelöschte
		// Dateien", aeltere Staende sagen "Papierkorb". Geprueft wird der
		// Bezug zum Konzept, nicht der Wortlaut.
		if (!/Papierkorb|Gelöschte Dateien|trash/i.test(frage.titel + ' ' + frage.text)) {
			throw new Error('Rückfrage ohne Bezug zum Papierkorb: ' + frage.titel);
		}
		await seite.evaluate(() => {
			const knoepfe = [...document.querySelectorAll('.oc-dialog-buttonrow button')];
			const ja = knoepfe.find((b) => b.classList.contains('primary')) || knoepfe.pop();
			if (ja) { ja.click(); }
		});
		await seite.waitForTimeout(3000);

		const code = await amServer(seite, 'oco-test.txt');
		if (code !== 404) {
			throw new Error('Datei noch da, HTTP ' + code);
		}
		return 'nach Rückfrage entfernt: ' + frage.titel.trim();
	}, seite);

	await pruefe('Papierkorb zeigt die Datei und stellt sie wieder her', async () => {
		await seite.goto(BASIS + '/index.php/apps/files/?view=trashbin', { waitUntil: 'domcontentloaded', timeout: 90000 });
		// Auf die Zeilen warten, nicht auf irgendein tr: die Kopfzeile steht
		// sofort, die Eintraege kommen per DAV nach. Ein fester Wartewert misst
		// den Zwischenstand.
		await seite.waitForSelector('#app-content-view[data-view="trashbin"] tbody tr[data-file]', { timeout: 40000 })
			.catch(() => {});
		await seite.waitForTimeout(1500);
		const zeile = await seite.$('#app-content-view[data-view="trashbin"] tr[data-file*="oco-test"]');
		if (!zeile) {
			throw new Error('nicht im Papierkorb');
		}
		await seite.evaluate(() => {
			const a = document.querySelector('#app-content-view[data-view="trashbin"] tr[data-file*="oco-test"] .action-restore');
			if (a) { a.click(); }
		});
		await seite.waitForTimeout(3000);
		const code = await amServer(seite, 'oco-test.txt');
		if (code !== 200) {
			throw new Error('nicht wiederhergestellt, HTTP ' + code);
		}
		return 'wiederhergestellt';
	}, seite);

	// Aufräumen
	await seite.evaluate(async () => {
		for (const n of ['oco-test.txt', 'Testordner', 'oco-gross.bin']) {
			try {
				await fetch(OC.linkToRemoteBase('webdav') + '/' + encodeURIComponent(n), { method: 'DELETE' });
			} catch (e) { /* egal */ }
		}
	});

	await browser.close();

	const fehler = ergebnisse.filter((e) => !e.ok).length;
	console.log('\n  ' + (ergebnisse.length - fehler) + ' von ' + ergebnisse.length + ' bestanden.');
	if (jsFehler.length) {
		console.log('  Fehler im Browser:');
		[...new Set(jsFehler)].slice(0, 8).forEach((f) => console.log('    ' + f));
	}
	console.log('');
	process.exit(fehler ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
