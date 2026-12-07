'use strict';
/**
 * Die Karte "Meine Dateien" auf der Start-Ansicht — gemessen, nicht geschätzt.
 *
 * Zwei Dinge stehen hier auf dem Prüfstand:
 *
 *   1. Die Beschriftung. Die Karte hieß "Alle Dateien" und zeigte doch nur
 *      acht Zeilen der obersten Ebene. Geprüft wird, dass dort jetzt "Meine
 *      Dateien" steht, die Gesamtzahl daneben und ein Verweis in die Ansicht,
 *      die "Alle Dateien" zu Recht heißt.
 *
 *   2. Die Handgriffe. Je Zeile ein Kästchen und ein Aktionsmenü mit
 *      "Herunterladen" und "Teilen", dazu die Mehrfachauswahl. Geprüft wird
 *      nicht, ob die Knöpfe da sind, sondern ob sie etwas tun: das Menü wird
 *      geöffnet, der Download ausgelöst (Playwright fängt ihn ab) und der
 *      Freigabeweg bis zum geöffneten Freigabe-Reiter verfolgt.
 *
 * Aufruf: OC_PASSWORD=… node tests/visual/pruefe-startkarte.js
 */
const { chromium } = require('playwright');
const { FEHLT, pruefe, pruefeWahr, bericht } = require('./messhelfer');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=… node tests/visual/pruefe-startkarte.js');
	process.exit(2);
}

const START = '/index.php/apps/dashboard/';

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({
		viewport: { width: 1600, height: 900 },
		acceptDownloads: true,
	});
	const seite = await kontext.newPage();
	seite.setDefaultTimeout(180000);
	seite.setDefaultNavigationTimeout(180000);

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');
	if (await seite.$('#body-login')) {
		console.error('Anmeldung fehlgeschlagen.');
		await browser.close();
		process.exit(2);
	}

	const s = [];

	const startOeffnen = async () => {
		await seite.goto(BASIS + START, { waitUntil: 'domcontentloaded' });
		await seite.waitForSelector('.oco-dash-table-card .oco-table-row', { timeout: 120000 });
		// Erst wenn js/dashboard.js seine Marke gesetzt hat, hängen Menü und
		// Auswahl. Ohne dieses Warten klickt der Lauf auf einer ausgelasteten
		// Instanz gegen eine Seite ohne Skript — und meldet einen Fehler, den
		// es nicht gibt. Genau das ist hier einmal passiert.
		await seite.waitForSelector('.oco-dash-shell.oco-dash-bereit', { timeout: 120000 });
	};
	// Prüfbestand für die Abschnitte 5 bis 7: Die Karte zeigt die ersten acht
	// Einträge des Wurzelordners, Ordner zuerst (apps/dashboard,
	// getRootListing). Dateien erscheinen nur bei einem Konto mit weniger als
	// acht Ordnern - sonst bleiben diese Abschnitte "nicht gemessen".
	await startOeffnen();

	/* --- 1. Beschriftung -------------------------------------------------- */

	const kopf = await seite.evaluate(() => {
		const nimm = (sel) => {
			const e = document.querySelector(sel);
			return e ? e.textContent.replace(/\s+/g, ' ').trim() : '‹fehlt›';
		};
		// Im Kopf stehen zwei .oco-card-link: der Knopf „Neu“ und der Verweis.
		const verweis = document.querySelector('.oco-card-head a.oco-card-link');
		return {
			titel: nimm('#oco-dash-files-title'),
			zaehler: nimm('.oco-dash-table-card .oco-card-count'),
			verweisText: verweis ? verweis.textContent.trim() : '‹fehlt›',
			verweisZiel: verweis ? verweis.getAttribute('href') : '‹fehlt›',
			verweisSichtbar: verweis ? verweis.getBoundingClientRect().width > 0 : '‹fehlt›',
			zeilen: document.querySelectorAll('.oco-dash-table-card .oco-table-row').length,
		};
	});
	pruefe(s, '1 · Karte heißt "Meine Dateien"', kopf.titel, 'Meine Dateien');
	pruefeWahr(s, '1 · Zähler nennt die Gesamtzahl',
		/·\s*\d+\s+(Eintrag|Einträge)/.test(kopf.zaehler), kopf.zaehler);
	pruefe(s, '1 · Verweis heißt "Alle Dateien"', kopf.verweisText, 'Alle Dateien');
	pruefeWahr(s, '1 · Verweis führt in die Dateiansicht',
		typeof kopf.verweisZiel === 'string' && /\/apps\/files\/?$/.test(kopf.verweisZiel), kopf.verweisZiel);
	pruefe(s, '1 · Verweis ist sichtbar', kopf.verweisSichtbar, true);
	pruefeWahr(s, '1 · Karte zeigt Zeilen', kopf.zeilen > 0, kopf.zeilen + ' Zeilen');

	/* --- 2. Aufbau der Zeile ---------------------------------------------- */

	const aufbau = await seite.evaluate(() => {
		const zeilen = [...document.querySelectorAll('.oco-dash-table-card .oco-table-row')];
		const erste = zeilen[0];
		if (!erste) { return null; }
		const kasten = erste.querySelector('input.oco-dash-pick');
		const label = erste.querySelector('.oco-col--pick label');
		const knopf = erste.querySelector('.oco-row-menu');
		const link = erste.querySelector('a.oco-row-link');
		const lr = label ? label.getBoundingClientRect() : null;
		const kr = knopf ? knopf.getBoundingClientRect() : null;
		return {
			kaestchenJeZeile: document.querySelectorAll('.oco-table-row input.oco-dash-pick').length,
			menuesJeZeile: document.querySelectorAll('.oco-table-row .oco-row-menu').length,
			zeilenZahl: zeilen.length,
			alleAuswaehlen: !!document.querySelector('input.oco-dash-pick-all'),
			// Der Kopf darf nicht mehr komplett aria-hidden sein, sonst wäre das
			// Kästchen darin fokussierbar und für die Sprachausgabe unsichtbar.
			kopfAriaHidden: document.querySelector('.oco-table-head').hasAttribute('aria-hidden'),
			// Der Knopf darf nicht die Pillenform der allgemeinen Knopfregel
			// tragen (core/css/owncloud-online-screens.css) - sonst säße statt
			// eines Symbolknopfes ein 36 hoher Rahmen in der Zeile.
			knopfForm: knopf ? (() => {
				const c = getComputedStyle(knopf);
				return c.borderStyle + '/' + c.paddingLeft + '/' + Math.round(parseFloat(c.width));
			})() : '‹fehlt›',
			linkZiel: link ? link.getAttribute('href') : '‹fehlt›',
			kastenName: kasten ? (kasten.labels && kasten.labels[0]
				? kasten.labels[0].textContent.trim() : '') : '‹fehlt›',
			knopfName: knopf ? knopf.textContent.replace(/\s+/g, ' ').trim() : '‹fehlt›',
			knopfExpanded: knopf ? knopf.getAttribute('aria-expanded') : '‹fehlt›',
			labelFlaeche: lr ? Math.round(Math.min(lr.width, lr.height)) : '‹fehlt›',
			knopfFlaeche: kr ? Math.round(Math.min(kr.width, kr.height)) : '‹fehlt›',
			// Spaltenflucht: Kopf und Zeile müssen dieselben linken Kanten haben.
			versatz: (() => {
				const kopfZ = [...document.querySelectorAll('.oco-table-head > .oco-col')];
				const zeilZ = [
					erste.querySelector('.oco-col--pick'),
					...erste.querySelectorAll('.oco-row-link > .oco-col'),
					erste.querySelector('.oco-col--actions'),
				];
				const raus = [];
				for (let i = 0; i < Math.min(kopfZ.length, zeilZ.length); i++) {
					if (!kopfZ[i] || !zeilZ[i] || kopfZ[i].offsetParent === null) { continue; }
					raus.push(Math.round(Math.abs(
						kopfZ[i].getBoundingClientRect().left - zeilZ[i].getBoundingClientRect().left)));
				}
				return raus;
			})(),
		};
	});
	if (!aufbau) {
		pruefe(s, '2 · Zeile vorhanden', FEHLT, 'eine Zeile');
	} else {
		pruefe(s, '2 · Kästchen in jeder Zeile', aufbau.kaestchenJeZeile, aufbau.zeilenZahl);
		pruefe(s, '2 · Aktionsmenü in jeder Zeile', aufbau.menuesJeZeile, aufbau.zeilenZahl);
		pruefe(s, '2 · Kästchen "Alle auswählen" im Kopf', aufbau.alleAuswaehlen, true);
		pruefe(s, '2 · Kopf nicht mehr komplett aria-hidden', aufbau.kopfAriaHidden, false);
		pruefe(s, '2 · Menüknopf bleibt ein Symbolknopf', aufbau.knopfForm, 'none/0px/32');
		pruefeWahr(s, '2 · Zeile öffnet weiterhin die Datei',
			typeof aufbau.linkZiel === 'string' && aufbau.linkZiel.indexOf('/apps/files/') >= 0,
			aufbau.linkZiel);
		pruefeWahr(s, '2 · Kästchen trägt den Dateinamen',
			typeof aufbau.kastenName === 'string' && aufbau.kastenName.length > 0, aufbau.kastenName);
		pruefeWahr(s, '2 · Menüknopf nennt Aktion und Datei',
			typeof aufbau.knopfName === 'string' && /^Aktionen · .+/.test(aufbau.knopfName), aufbau.knopfName);
		pruefe(s, '2 · Menü ist zu (aria-expanded)', aufbau.knopfExpanded, 'false');
		pruefeWahr(s, '2 · Trefferfläche Kästchen ≥ 24 (WCAG 2.5.8)',
			aufbau.labelFlaeche >= 24, aufbau.labelFlaeche + ' px');
		pruefeWahr(s, '2 · Trefferfläche Menüknopf ≥ 24 (WCAG 2.5.8)',
			aufbau.knopfFlaeche >= 24, aufbau.knopfFlaeche + ' px');
		pruefeWahr(s, '2 · Spalten von Kopf und Zeile fluchten',
			aufbau.versatz.length >= 5 && aufbau.versatz.every((v) => v <= 3),
			aufbau.versatz.join('/') + ' px');
	}

	/* --- 3. Menü öffnen --------------------------------------------------- */

	await seite.click('.oco-table-row .oco-row-menu >> nth=0');
	await seite.waitForSelector('.oco-row-actions:not([hidden])', { timeout: 30000 });
	const menue = await seite.evaluate(() => {
		const m = document.querySelector('.oco-row-actions:not([hidden])');
		if (!m) { return null; }
		const r = m.getBoundingClientRect();
		const mitte = document.elementFromPoint(Math.round(r.left + r.width / 2), Math.round(r.top + 8));
		const punkte = [...m.querySelectorAll('.oco-row-action')];
		return {
			offen: document.querySelectorAll('.oco-row-actions:not([hidden])').length,
			expanded: document.querySelector('.oco-table-row .oco-row-menu').getAttribute('aria-expanded'),
			// Nicht geklippt: der Punkt im Menü gehört auch wirklich zum Menü.
			obenAuf: !!(mitte && m.contains(mitte)),
			imBild: r.top >= 0 && r.left >= 0 && r.bottom <= window.innerHeight && r.right <= window.innerWidth,
			texte: punkte.map((p) => p.textContent.replace(/\s+/g, ' ').trim()),
			ziele: punkte.map((p) => p.getAttribute('href')),
			fokusImMenue: !!(document.activeElement && m.contains(document.activeElement)),
			rolle: m.getAttribute('role'),
			ordner: (document.querySelector('.oco-table-row') || { getAttribute: () => null })
				.getAttribute('data-folder') === '1',
		};
	});
	if (!menue) {
		pruefe(s, '3 · Menü öffnet', FEHLT, 'offenes Menü');
	} else {
		pruefe(s, '3 · genau ein Menü offen', menue.offen, 1);
		pruefe(s, '3 · aria-expanded steht auf true', menue.expanded, 'true');
		pruefe(s, '3 · Menü wird nicht geklippt', menue.obenAuf, true);
		pruefe(s, '3 · Menü liegt im Bild', menue.imBild, true);
		pruefe(s, '3 · Fokus steht im Menü', menue.fokusImMenue, true);
		pruefe(s, '3 · Menü trägt role="menu"', menue.rolle, 'menu');
		// Je Typ: ein Ordner bietet zuerst „Ordner öffnen“, eine Datei nicht.
		const soll = menue.ordner ? ['Ordner öffnen', 'Herunterladen', 'Teilen'] : ['Herunterladen', 'Teilen'];
		pruefe(s, '3 · Einträge (' + (menue.ordner ? 'Ordner' : 'Datei') + ')', menue.texte.join(' | '), soll.join(' | '));
		const iHerunter = menue.texte.indexOf('Herunterladen');
		const iTeilen = menue.texte.indexOf('Teilen');
		if (menue.ordner) {
			pruefeWahr(s, '3 · Ordner öffnen führt in die Dateiansicht',
				typeof menue.ziele[0] === 'string' && /\/apps\/files\/\?dir=/.test(menue.ziele[0]), menue.ziele[0]);
		}
		pruefeWahr(s, '3 · Herunterladen zeigt auf einen echten Weg',
			typeof menue.ziele[iHerunter] === 'string'
			&& (/\/remote\.php\/webdav\//.test(menue.ziele[iHerunter])
				|| /ajax\/download\.php/.test(menue.ziele[iHerunter])), menue.ziele[iHerunter]);
		pruefeWahr(s, '3 · Teilen öffnet den Freigabe-Reiter',
			typeof menue.ziele[iTeilen] === 'string' && /details=shareTabView/.test(menue.ziele[iTeilen]), menue.ziele[iTeilen]);
	}
	await seite.screenshot({ path: 'tests/visual/bilder/startkarte-menue.png' });

	/* --- 4. Tastatur: Escape schließt, Fokus kehrt zurück ------------------ */

	await seite.keyboard.press('Escape');
	await seite.waitForSelector('.oco-row-actions:not([hidden])', { state: 'detached', timeout: 15000 })
		.catch(() => {});
	const nachEsc = await seite.evaluate(() => ({
		offen: document.querySelectorAll('.oco-row-actions:not([hidden])').length,
		fokusAufKnopf: !!(document.activeElement && document.activeElement.classList.contains('oco-row-menu')),
		expanded: document.querySelector('.oco-table-row .oco-row-menu').getAttribute('aria-expanded'),
	}));
	pruefe(s, '4 · Escape schließt das Menü', nachEsc.offen, 0);
	pruefe(s, '4 · Fokus kehrt an den Knopf zurück', nachEsc.fokusAufKnopf, true);
	pruefe(s, '4 · aria-expanded wieder false', nachEsc.expanded, 'false');

	/* --- 5. Herunterladen tut etwas --------------------------------------- */

	// Eine Datei, kein Ordner: der Download kommt dann direkt, nicht als ZIP.
	const dateiZeile = await seite.evaluate(() => {
		const z = [...document.querySelectorAll('.oco-table-row')]
			.find((r) => r.getAttribute('data-folder') === '0');
		return z ? z.getAttribute('data-name') : null;
	});
	if (!dateiZeile) {
		pruefe(s, '5 · Datei zum Herunterladen vorhanden', FEHLT, 'eine Datei');
	} else {
		await seite.click(`.oco-table-row[data-name="${dateiZeile}"] .oco-row-menu`);
		await seite.waitForSelector('.oco-row-actions:not([hidden])', { timeout: 30000 });
		const [herunter] = await Promise.all([
			seite.waitForEvent('download', { timeout: 120000 }).catch(() => null),
			seite.click('.oco-row-actions:not([hidden]) .oco-row-action[data-action="download"]'),
		]);
		pruefeWahr(s, '5 · Herunterladen startet einen Download', !!herunter,
			herunter ? herunter.suggestedFilename() : 'kein Download');
		if (herunter) {
			pruefe(s, '5 · heruntergeladen wird die richtige Datei',
				herunter.suggestedFilename(), dateiZeile);
		}
	}

	/* --- 6. Mehrfachauswahl ----------------------------------------------- */

	await startOeffnen();
	const namen = await seite.evaluate(() => [...document.querySelectorAll('.oco-table-row')]
		.filter((z) => z.getAttribute('data-folder') === '0')
		.slice(0, 2).map((z) => z.getAttribute('data-name')));
	if (namen.length < 2) {
		pruefe(s, '6 · zwei Dateien für die Mehrfachauswahl', FEHLT, 'zwei Dateien');
	} else {
		for (const name of namen) {
			await seite.click(`.oco-table-row[data-name="${name}"] .oco-col--pick label`);
		}
		await seite.waitForSelector('.oco-dash-selectbar:not([hidden])', { timeout: 30000 });
		const leiste = await seite.evaluate(() => {
			const l = document.querySelector('.oco-dash-selectbar');
			const teilen = l.querySelector('[data-action="share"]');
			const r = l.getBoundingClientRect();
			return {
				text: l.querySelector('.oco-selectbar-count').textContent.trim(),
				hoehe: Math.round(r.height),
				teilenSichtbar: !teilen.hasAttribute('hidden'),
				markierteZeilen: document.querySelectorAll('.oco-table-row.oco-is-picked').length,
				alleZustand: (() => {
					const a = document.querySelector('.oco-dash-pick-all');
					return a.indeterminate ? 'gemischt' : (a.checked ? 'an' : 'aus');
				})(),
			};
		});
		pruefe(s, '6 · Leiste meldet zwei Einträge', leiste.text, '2 Einträge ausgewählt');
		pruefe(s, '6 · Leiste behält ihre Höhe (44)', leiste.hoehe, 44);
		pruefe(s, '6 · "Teilen" entfällt bei zwei Zeilen', leiste.teilenSichtbar, false);
		pruefe(s, '6 · beide Zeilen sind hervorgehoben', leiste.markierteZeilen, 2);
		pruefe(s, '6 · "Alle auswählen" steht auf gemischt', leiste.alleZustand, 'gemischt');
		await seite.screenshot({ path: 'tests/visual/bilder/startkarte-auswahl.png' });

		const [zip] = await Promise.all([
			seite.waitForEvent('download', { timeout: 180000 }).catch(() => null),
			seite.click('.oco-dash-selectbar [data-action="download"]'),
		]);
		pruefeWahr(s, '6 · Sammel-Download startet', !!zip, zip ? zip.suggestedFilename() : 'kein Download');
		if (zip) {
			pruefe(s, '6 · Sammel-Download ist ein ZIP', /\.zip$/.test(zip.suggestedFilename()), true,
				zip.suggestedFilename());
		}

		// Escape hebt die Auswahl auf.
		await seite.keyboard.press('Escape');
		await seite.waitForTimeout(300);
		const nachEsc2 = await seite.evaluate(() => ({
			leisteVersteckt: document.querySelector('.oco-dash-selectbar').hasAttribute('hidden'),
			markiert: document.querySelectorAll('.oco-table-row.oco-is-picked').length,
		}));
		pruefe(s, '6 · Escape hebt die Auswahl auf', nachEsc2.leisteVersteckt, true);
		pruefe(s, '6 · keine Zeile bleibt markiert', nachEsc2.markiert, 0);

		// "Alle auswählen" schaltet alle Zeilen.
		await seite.click('.oco-table-head .oco-col--pick label');
		await seite.waitForSelector('.oco-dash-selectbar:not([hidden])', { timeout: 30000 });
		const alleAn = await seite.evaluate(() => ({
			markiert: document.querySelectorAll('.oco-table-row.oco-is-picked').length,
			zeilen: document.querySelectorAll('.oco-table-row').length,
		}));
		pruefe(s, '6 · "Alle auswählen" markiert jede Zeile', alleAn.markiert, alleAn.zeilen);
		await seite.click('.oco-table-head .oco-col--pick label');
		await seite.waitForTimeout(300);
		const alleAus = await seite.evaluate(() =>
			document.querySelectorAll('.oco-table-row.oco-is-picked').length);
		pruefe(s, '6 · nochmal geklickt hebt alles wieder auf', alleAus, 0);
	}

	/* --- 7. Teilen führt zur Freigabe ------------------------------------- */

	await startOeffnen();
	const teilZiel = await seite.evaluate(() => {
		const z = [...document.querySelectorAll('.oco-table-row')]
			.find((r) => r.getAttribute('data-folder') === '0');
		return z ? z.getAttribute('data-name') : null;
	});
	if (!teilZiel) {
		pruefe(s, '7 · Datei zum Teilen vorhanden', FEHLT, 'eine Datei');
	} else {
		await seite.click(`.oco-table-row[data-name="${teilZiel}"] .oco-row-menu`);
		await seite.waitForSelector('.oco-row-actions:not([hidden])', { timeout: 30000 });
		await seite.click('.oco-row-actions:not([hidden]) .oco-row-action[data-action="share"]');
		await seite.waitForLoadState('domcontentloaded');
		const panel = await seite.waitForSelector('#app-sidebar .shareTabView', { timeout: 120000 })
			.then(() => true).catch(() => false);
		const freigabe = await seite.evaluate(() => {
			const sb = document.querySelector('#app-sidebar');
			const reiter = document.querySelector('#app-sidebar .tabHeader.selected');
			// .fileName trägt neben dem Namen noch den Hinweistext des privaten
			// Links; gemeint ist nur der Name in seinem eigenen Element.
			const name = document.querySelector('#app-sidebar .fileName .fileName-text')
				|| document.querySelector('#app-sidebar .fileName');
			return {
				panelSichtbar: sb ? sb.getBoundingClientRect().width > 0 : false,
				reiter: reiter ? reiter.textContent.replace(/\s+/g, ' ').trim() : '‹fehlt›',
				datei: name ? name.textContent.trim() : '‹fehlt›',
			};
		});
		pruefe(s, '7 · Freigabe-Reiter ist da', panel, true);
		pruefe(s, '7 · Panel ist sichtbar', freigabe.panelSichtbar, true);
		pruefe(s, '7 · der Freigabe-Reiter ist gewählt', freigabe.reiter, 'Freigabe');
		pruefeWahr(s, '7 · es ist die angeklickte Datei',
			typeof freigabe.datei === 'string' && freigabe.datei.indexOf(teilZiel) === 0,
			freigabe.datei.slice(0, 60));
		await seite.screenshot({ path: 'tests/visual/bilder/startkarte-teilen.png' });
	}

	/* --- 8. Zeile bleibt zu öffnen ---------------------------------------- */

	await startOeffnen();
	const zeilenName = await seite.evaluate(() =>
		document.querySelector('.oco-table-row').getAttribute('data-name'));
	await seite.click('.oco-table-row .oco-row-link >> nth=0');
	await seite.waitForLoadState('domcontentloaded');
	const gelandet = await seite.evaluate(() => window.location.pathname + window.location.search);
	pruefeWahr(s, '8 · Klick auf die Zeile führt in die Dateiansicht',
		gelandet.indexOf('/apps/files/') >= 0, zeilenName + ' → ' + gelandet);

	/* --- 9. Tastatur: Ring sichtbar, Menü per Enter ----------------------- */

	await startOeffnen();
	// Erst hin, dann zurück: Chrome zeigt :focus-visible nur, wenn zuletzt die
	// Tastatur im Spiel war. Ein blosses element.focus() aus dem Skript reicht
	// dafür nicht.
	await seite.evaluate(() => document.querySelector('.oco-table-row .oco-dash-pick').focus());
	await seite.keyboard.press('Shift+Tab');
	await seite.keyboard.press('Tab');
	const ringKasten = await seite.evaluate(() => {
		const k = document.activeElement;
		if (!k || !k.classList.contains('oco-dash-pick')) { return { wo: k ? k.className : 'nichts' }; }
		const label = k.nextElementSibling;
		// Der Fokusring des Kästchens ist eine outline an label::before
		// (core/css/owncloud-online-screens.css), kein box-shadow mehr.
		const v = getComputedStyle(label, '::before');
		const ring = v.boxShadow !== 'none' ? v.boxShadow
			: (v.outlineStyle !== 'none' && parseFloat(v.outlineWidth) > 0
				? 'outline ' + v.outlineWidth + ' ' + v.outlineStyle + ' ' + v.outlineColor : 'none');
		return { wo: 'Kästchen', ring: ring };
	});
	pruefe(s, '9 · Tabulator erreicht das Kästchen', ringKasten.wo, 'Kästchen');
	pruefeWahr(s, '9 · Kästchen zeigt einen Fokusring',
		typeof ringKasten.ring === 'string' && ringKasten.ring !== 'none', ringKasten.ring);

	// Zwei weiter: Zeilenverweis, dann Menüknopf.
	await seite.keyboard.press('Tab');
	await seite.keyboard.press('Tab');
	const ringKnopf = await seite.evaluate(() => {
		const k = document.activeElement;
		const c = k ? getComputedStyle(k) : null;
		return {
			wo: k && k.classList.contains('oco-row-menu') ? 'Menüknopf' : (k ? k.className : 'nichts'),
			ring: !c ? '‹fehlt›' : (c.boxShadow !== 'none' ? c.boxShadow
				: (c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0
					? 'outline ' + c.outlineWidth + ' ' + c.outlineStyle + ' ' + c.outlineColor : 'none')),
		};
	});
	pruefe(s, '9 · Tabulator erreicht den Menüknopf', ringKnopf.wo, 'Menüknopf');
	pruefeWahr(s, '9 · Menüknopf zeigt einen Fokusring',
		typeof ringKnopf.ring === 'string' && ringKnopf.ring !== 'none', ringKnopf.ring);

	await seite.keyboard.press('Enter');
	await seite.waitForSelector('.oco-row-actions:not([hidden])', { timeout: 30000 });
	const perTastatur = await seite.evaluate(() => ({
		offen: document.querySelectorAll('.oco-row-actions:not([hidden])').length,
		fokus: document.activeElement ? document.activeElement.className : 'nichts',
	}));
	pruefe(s, '9 · Enter öffnet das Menü', perTastatur.offen, 1);
	pruefeWahr(s, '9 · Fokus springt in das Menü',
		typeof perTastatur.fokus === 'string' && perTastatur.fokus.indexOf('oco-row-action') >= 0,
		perTastatur.fokus);
	// Pfeiltaste wandert zum zweiten Eintrag.
	await seite.keyboard.press('ArrowDown');
	const nachPfeil = await seite.evaluate(() => {
		const a = document.activeElement;
		return a ? a.getAttribute('data-action') : 'nichts';
	});
	// Zweiter Eintrag: beim Ordner „Herunterladen“, bei der Datei „Teilen“.
	const ersteIstOrdner = await seite.evaluate(() => {
		const z = document.querySelector('.oco-table-row');
		return !!z && z.getAttribute('data-folder') === '1';
	});
	pruefe(s, '9 · Pfeil ab wandert zum zweiten Eintrag', nachPfeil, ersteIstOrdner ? 'download' : 'share');

	/* --- 10. Menü und Auswahl kommen sich nicht ins Gehege --------------- */

	await startOeffnen();
	const zwei = await seite.evaluate(() => [...document.querySelectorAll('.oco-table-row')]
		.slice(0, 2).map((z) => z.getAttribute('data-name')));
	for (const name of zwei) {
		await seite.click(`.oco-table-row[data-name="${name}"] .oco-col--pick label`);
	}
	await seite.waitForSelector('.oco-dash-selectbar:not([hidden])', { timeout: 30000 });
	await seite.click('.oco-table-row .oco-row-menu >> nth=0');
	await seite.waitForSelector('.oco-row-actions:not([hidden])', { timeout: 30000 });
	await seite.keyboard.press('Escape');
	await seite.waitForTimeout(300);
	const beides = await seite.evaluate(() => ({
		menueOffen: document.querySelectorAll('.oco-row-actions:not([hidden])').length,
		markiert: document.querySelectorAll('.oco-table-row.oco-is-picked').length,
	}));
	pruefe(s, '10 · Escape schließt nur das Menü', beides.menueOffen, 0);
	pruefe(s, '10 · die Auswahl bleibt dabei bestehen', beides.markiert, 2);

	// Zweites Escape hebt dann die Auswahl auf.
	await seite.keyboard.press('Escape');
	await seite.waitForTimeout(300);
	const danach = await seite.evaluate(() =>
		document.querySelectorAll('.oco-table-row.oco-is-picked').length);
	pruefe(s, '10 · zweites Escape hebt die Auswahl auf', danach, 0);

	// Nach der Wahl im Menü geht es zu.
	await startOeffnen();
	const datei = await seite.evaluate(() => {
		const z = [...document.querySelectorAll('.oco-table-row')]
			.find((r) => r.getAttribute('data-folder') === '0');
		return z ? z.getAttribute('data-name') : null;
	});
	if (datei) {
		await seite.click(`.oco-table-row[data-name="${datei}"] .oco-row-menu`);
		await seite.waitForSelector('.oco-row-actions:not([hidden])', { timeout: 30000 });
		const [holen] = await Promise.all([
			seite.waitForEvent('download', { timeout: 120000 }).catch(() => null),
			seite.click('.oco-row-actions:not([hidden]) .oco-row-action[data-action="download"]'),
		]);
		await seite.waitForTimeout(500);
		const zu = await seite.evaluate(() => ({
			offen: document.querySelectorAll('.oco-row-actions:not([hidden])').length,
			expanded: document.querySelector('.oco-table-row .oco-row-menu').getAttribute('aria-expanded'),
		}));
		pruefeWahr(s, '10 · der Download läuft trotz schließendem Menü', !!holen,
			holen ? holen.suggestedFilename() : 'kein Download');
		pruefe(s, '10 · das Menü ist nach der Wahl zu', zu.offen, 0);
		pruefe(s, '10 · aria-expanded steht wieder auf false', zu.expanded, 'false');
	}

	const fehler = bericht(s, 'Startkarte "Meine Dateien"');
	await browser.close();
	console.log(fehler === 0 ? 'BESTANDEN' : 'DURCHGEFALLEN');
	process.exit(fehler === 0 ? 0 : 1);
})();
