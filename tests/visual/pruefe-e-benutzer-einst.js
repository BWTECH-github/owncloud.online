/**
 * Die Einstellungen der Benutzerverwaltung (unten links in der Spalte).
 *
 * Dort lassen sich Spalten der Tabelle ein- und ausblenden - "E-Mail
 * anzeigen", "Letzte Anmeldung", "Speicherort". Geprueft wird, ob das im
 * Redesign erreichbar ist und ob eine Umschaltung die Tabelle wirklich
 * aendert.
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-e-benutzer-einst.js');
	process.exit(2);
}

const ergebnisse = [];
function pruefe(name, ok, zusatz) {
	ergebnisse.push({ name, ok: !!ok, zusatz: zusatz || '' });
}

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 1440, height: 900 } });

	await seite.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');

	await seite.goto(`${BASIS}/index.php/settings/users`, { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#userlist tbody tr', { timeout: 30000 }).catch(() => {});
	await seite.waitForTimeout(1500);

	const zustand = await seite.evaluate(() => {
		const bereich = document.getElementById('app-settings');
		const kopf = document.getElementById('app-settings-header');
		const inhalt = document.getElementById('app-settings-content');
		const lies = (e) => (e ? getComputedStyle(e) : null);
		const r = (e) => (e ? e.getBoundingClientRect() : null);
		return {
			bereichDa: !!bereich,
			kopfDa: !!kopf,
			kopfSichtbar: kopf ? (r(kopf).height > 0 && lies(kopf).display !== 'none') : false,
			kopfUnten: kopf ? Math.round(window.innerHeight - r(kopf).bottom) : -1,
			inhaltDa: !!inhalt,
			inhaltOffen: inhalt ? lies(inhalt).display !== 'none' : false,
			schalter: inhalt
				? Array.from(inhalt.querySelectorAll('input[type="checkbox"]')).map((c) => c.id)
				: []
		};
	});

	pruefe('Einstellungsbereich vorhanden', zustand.bereichDa && zustand.kopfDa,
		`Bereich ${zustand.bereichDa}, Kopf ${zustand.kopfDa}`);
	pruefe('Sein Knopf ist sichtbar', zustand.kopfSichtbar,
		`Hoehe messbar: ${zustand.kopfSichtbar}, Abstand nach unten ${zustand.kopfUnten}`);

	// Aufklappen und eine Spalte umschalten.
	let gewechselt = 'nicht versucht';
	if (zustand.kopfSichtbar) {
		await seite.click('#app-settings-header', { timeout: 10000 }).catch(() => {});
		await seite.waitForTimeout(900);

		const offen = await seite.evaluate(() => {
			const inhalt = document.getElementById('app-settings-content');
			return {
				offen: inhalt ? getComputedStyle(inhalt).display !== 'none' : false,
				schalter: inhalt
					? Array.from(inhalt.querySelectorAll('input[type="checkbox"]'))
						.map((c) => ({ id: c.id, an: c.checked }))
					: []
			};
		});
		pruefe('Einstellungen klappen auf', offen.offen,
			`${offen.schalter.length} Schalter: ${offen.schalter.map((s) => s.id).join(', ')}`);

		// Geprueft wird die Wirkung, nicht der Haken: eine Spalte, die sich
		// einschalten laesst, muss danach in der Tabelle stehen. Genommen wird
		// "Speicherort" - sie ist im Auslieferungszustand aus und traegt eine
		// eigene Zelle, ist also eindeutig nachweisbar.
		const id = 'CheckboxStorageLocation';
		const vorhanden = await seite.locator('label[for="' + id + '"]').count();
		if (vorhanden) {
		  // try/finally: der Schalter liegt in der Serverkonfiguration. Bricht
		  // ein Klick ab, bliebe er sonst verstellt zurueck und der naechste
		  // Benutzer der Instanz faende einen Zustand vor, den niemand gewaehlt
		  // hat.
		  const standVorher = await seite.evaluate(
			  (sel) => document.getElementById(sel).checked, id);
		  try {
			const vorher = await seite.evaluate((sel) => ({
				an: document.getElementById(sel).checked,
				// Nicht die Existenz pruefen - die Zelle steht immer im Markup,
				// seit die Spalte verdichtet wird. Gemessen wird der
				// Inline-Stil des Kopfes: den setzt die Spaltenauswahl, und
				// nur er sagt, ob die Spalte eingeschaltet ist.
				spalte: (() => {
					const k = document.querySelector('#userlist th.storageLocation');
					return k ? (k.style.display || 'gesetzt') : 'kein Kopf';
				})()
			}), id);

			await seite.click('label[for="' + id + '"]', { timeout: 15000 }).catch(() => {});
			await seite.waitForTimeout(1500);

			const nachher = await seite.evaluate((sel) => ({
				an: document.getElementById(sel).checked,
				// Nicht die Existenz pruefen - die Zelle steht immer im Markup,
				// seit die Spalte verdichtet wird. Gemessen wird der
				// Inline-Stil des Kopfes: den setzt die Spaltenauswahl, und
				// nur er sagt, ob die Spalte eingeschaltet ist.
				spalte: (() => {
					const k = document.querySelector('#userlist th.storageLocation');
					return k ? (k.style.display || 'gesetzt') : 'kein Kopf';
				})()
			}), id);

			pruefe('Eine Spalte laesst sich umschalten', vorher.an !== nachher.an,
				`${id}: ${vorher.an} -> ${nachher.an}`);
			pruefe('Die Umschaltung wirkt auf die Spalte',
				vorher.spalte !== nachher.spalte,
				`Inline-Stil des Kopfes: "${vorher.spalte}" -> "${nachher.spalte}"`);

		  } finally {
			  const standJetzt = await seite.evaluate(
				  (sel) => document.getElementById(sel).checked, id);
			  if (standJetzt !== standVorher) {
				  await seite.click('label[for="' + id + '"]', { timeout: 15000 }).catch(() => {});
				  await seite.waitForTimeout(1000);
			  }
			  const standWieder = await seite.evaluate(
				  (sel) => document.getElementById(sel).checked, id);
			  pruefe('Der Lauf hinterlaesst den Ausgangszustand',
				  standWieder === standVorher,
				  `vorher ${standVorher}, nachher ${standWieder}`);
		  }
		} else {
			pruefe('Eine Spalte laesst sich umschalten', false, 'Schalter nicht gefunden');
			pruefe('Die Tabelle nimmt die Spalte auf', false, 'Schalter nicht gefunden');
		}
	} else {
		pruefe('Einstellungen klappen auf', false, 'Knopf nicht sichtbar');
		pruefe('Eine Spalte laesst sich umschalten', false, 'Knopf nicht sichtbar');
	}

	await browser.close();

	let fehler = 0;
	console.log('\n--- Einstellungen der Benutzerverwaltung ---');
	ergebnisse.forEach((e) => {
		if (!e.ok) { fehler++; }
		console.log(`${e.ok ? 'OK  ' : 'FEHL'}  ${e.name}${e.zusatz ? '  (' + e.zusatz + ')' : ''}`);
	});
	console.log(`\n${ergebnisse.length - fehler}/${ergebnisse.length} bestanden`);
	process.exit(fehler ? 1 : 0);
})();
