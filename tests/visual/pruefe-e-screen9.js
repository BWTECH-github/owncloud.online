/**
 * Paket E, Screen 9 - die verdichtete Benutzertabelle.
 *
 * Der Entwurf zeigt sieben Spalten, der Kern liefert fuenfzehn. Verdichtet
 * wird statt entfernt, weil dieselben Spalten von der Spaltenauswahl am Fuss
 * der Unternavigation gesteuert werden. Genau dieses Zusammenspiel prueft
 * dieser Lauf: ein Haekchen muss weiterhin wirken, und zwar sichtbar.
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-e-screen9.js');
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
	await seite.waitForSelector('#userlist tbody tr:not([style*="display"])', { timeout: 40000 }).catch(() => {});
	await seite.waitForTimeout(2000);

	// Der Entwurf fuehrt "Letzter Zugriff" als eigene Spalte. Ob sie steht,
	// entscheidet aber die Spaltenauswahl - im Auslieferungszustand ist sie
	// aus. Fuer den Abgleich mit dem Entwurf wird sie eingeschaltet; sonst
	// pruefte der Lauf eine Tabelle, die der Benutzer so gar nicht bestellt
	// hat.
	await seite.click('#app-settings-header');
	await seite.waitForTimeout(700);
	// Der Ausgangszustand wird gemerkt und am Ende wiederhergestellt.
	//
	// Diese Schalter liegen nicht im Browser, sondern in der
	// Serverkonfiguration - jeder Lauf veraendert sonst dauerhaft, was der
	// naechste Benutzer der Instanz vorfindet. Ein Test, der den
	// Auslieferungszustand verstellt, ist kein Test mehr, sondern eine
	// Aenderung.
	const zustandVorher = await seite.evaluate(() => ({
		lastLogin: document.getElementById('CheckboxLastLogin').checked,
		storage: document.getElementById('CheckboxStorageLocation').checked
	}));
	// try/finally, damit die Wiederherstellung auch dann laeuft, wenn ein
	// Klick scheitert. Diese Schalter liegen in der Serverkonfiguration - ein
	// abgebrochener Lauf haette sie sonst dauerhaft verstellt zurueckgelassen,
	// also genau den Schaden angerichtet, den die Wiederherstellung verhindern
	// soll.
	try {
		if (!zustandVorher.lastLogin) {
			await seite.click('label[for="CheckboxLastLogin"]');
			await seite.waitForTimeout(1800);
		}
		await seite.keyboard.press('Escape');
		await seite.click('#app-settings-header');
		await seite.waitForTimeout(700);

		const gemessen = await seite.evaluate(() => {
			const sichtbar = (e) => e && e.getBoundingClientRect().width > 0;
			const koepfe = Array.from(document.querySelectorAll('#userlist thead th'));
			return {
				spaltenGesamt: koepfe.length,
				spaltenSichtbar: koepfe.filter(sichtbar).length,
				namen: koepfe.filter(sichtbar).map((t) => t.className.split(' ')[0] || t.id),
				menueKnoepfe: document.querySelectorAll('#userlist tbody tr:not([style*="display"]) .oco-row-more').length,
				zeilen: document.querySelectorAll('#userlist tbody tr:not([style*="display"])').length
			};
		});

		// Acht statt der sieben des Entwurfs, und das mit Absicht: die Spalte
		// "Untergeordnete Administratoren" traegt keine Anzeige, sondern eine
		// Auswahl - ueber sie werden Gruppenadministratorrechte vergeben. Sie zu
		// verdichten nahm diese Funktion aus der Oberflaeche; das ist im
		// Abnahmeprotokoll als bewusste Abweichung vermerkt.
		//
		// Beide Grenzen, nicht nur die obere: ein Selektor, der zu viel versteckt,
		// ginge sonst als Erfolg durch - genau solche Fehler sind hier dreimal
		// vorgekommen.
		pruefe('Die Tabelle zeigt genau neun Spalten (sieben des Entwurfs plus zwei Bedienspalten)',
			gemessen.spaltenSichtbar === 9,
			`${gemessen.spaltenSichtbar} von ${gemessen.spaltenGesamt}: ${gemessen.namen.join(', ')}`);
		pruefe('Die tragenden Spalten sind darunter',
			['headerName', 'headerGroups', 'quota', 'headerRemove', 'lastLogin',
			'headerSubAdmins', 'password']
				.every((n) => gemessen.namen.indexOf(n) >= 0),
			gemessen.namen.join(', '));
		pruefe('Jede Zeile hat ein Ueberlaufmenue',
			gemessen.zeilen > 0 && gemessen.menueKnoepfe === gemessen.zeilen,
			`${gemessen.menueKnoepfe} Knoepfe bei ${gemessen.zeilen} Zeilen`);

		/* ---------- Das Menue zeigt die verdichteten Werte ---------- */
		await seite.click('#userlist tbody tr:not([style*="display"]) .oco-row-more');
		await seite.waitForTimeout(600);
		const menue = await seite.evaluate(() => {
			const m = document.querySelector('#userlist .oco-row-menu:not([hidden])');
			if (!m) { return null; }
			return {
				eintraege: Array.from(m.querySelectorAll('.oco-row-menu-item')).map((e) => ({
					bezeichnung: (e.querySelector('.oco-row-menu-label') || {}).textContent || '',
					wert: (e.querySelector('.oco-row-menu-value') || {}).textContent || ''
				})),
				knopfZustand: (document.querySelector('#userlist .oco-row-more') || {})
					.getAttribute('aria-expanded')
			};
		});
		pruefe('Das Menue oeffnet und meldet seinen Zustand',
			menue !== null && menue.knopfZustand === 'true',
			menue ? `aria-expanded=${menue.knopfZustand}, ${menue.eintraege.length} Eintraege` : 'blieb zu');
		if (menue) {
			pruefe('Es nennt die verdichteten Angaben', menue.eintraege.length > 0,
				menue.eintraege.map((e) => `${e.bezeichnung}: ${e.wert}`).join(' | ').slice(0, 120));
		}

		/* ---------- Zusammenspiel mit der Spaltenauswahl ---------- */
		// Eine verdichtete Spalte abschalten - danach darf sie auch im Menue
		// nicht mehr auftauchen. Das ist der Punkt, an dem beide Mechanismen
		// zusammenpassen muessen.
		await seite.keyboard.press('Escape');
		await seite.waitForTimeout(300);
		await seite.click('#app-settings-header');
		await seite.waitForTimeout(700);

		const vorher = await seite.evaluate(() => ({
			an: document.getElementById('CheckboxStorageLocation').checked
		}));
		// Sicherstellen, dass sie an ist.
		if (!vorher.an) {
			await seite.click('label[for="CheckboxStorageLocation"]');
			await seite.waitForTimeout(1500);
		}

		await seite.click('#userlist tbody tr:not([style*="display"]) .oco-row-more');
		await seite.waitForTimeout(600);
		const mitSpalte = await seite.evaluate(() => {
			const m = document.querySelector('#userlist .oco-row-menu:not([hidden])');
			return m ? m.textContent : '';
		});

		// Jetzt abschalten.
		await seite.keyboard.press('Escape');
		await seite.waitForTimeout(300);
		await seite.click('label[for="CheckboxStorageLocation"]');
		await seite.waitForTimeout(1800);
		await seite.click('#userlist tbody tr:not([style*="display"]) .oco-row-more');
		await seite.waitForTimeout(600);
		const ohneSpalte = await seite.evaluate(() => {
			const m = document.querySelector('#userlist .oco-row-menu:not([hidden])');
			return m ? m.textContent : '';
		});

		pruefe('Abgeschaltete Spalte verschwindet auch aus dem Menue',
			mitSpalte !== ohneSpalte,
			`mit: ${mitSpalte.length} Zeichen, ohne: ${ohneSpalte.length} Zeichen`);

	} finally {
		/* ---------- Ausgangszustand wiederherstellen ---------- */
		await seite.keyboard.press('Escape');
		await seite.waitForTimeout(300);
		const jetzt = await seite.evaluate(() => ({
			lastLogin: document.getElementById('CheckboxLastLogin').checked,
			storage: document.getElementById('CheckboxStorageLocation').checked
		}));
		if (jetzt.storage !== zustandVorher.storage) {
			await seite.click('label[for="CheckboxStorageLocation"]').catch(() => {});
			await seite.waitForTimeout(1500);
		}
		if (jetzt.lastLogin !== zustandVorher.lastLogin) {
			await seite.click('label[for="CheckboxLastLogin"]').catch(() => {});
			await seite.waitForTimeout(1500);
		}
		const wiederher = await seite.evaluate(() => ({
			lastLogin: document.getElementById('CheckboxLastLogin').checked,
			storage: document.getElementById('CheckboxStorageLocation').checked
		}));
		pruefe('Der Lauf hinterlaesst den Ausgangszustand',
			wiederher.lastLogin === zustandVorher.lastLogin
				&& wiederher.storage === zustandVorher.storage,
			`vorher ${JSON.stringify(zustandVorher)}, nachher ${JSON.stringify(wiederher)}`);

	}

	await browser.close();

	let fehler = 0;
	console.log('\n--- Paket E, Screen 9: Benutzertabelle ---');
	ergebnisse.forEach((e) => {
		if (!e.ok) { fehler++; }
		console.log(`${e.ok ? 'OK  ' : 'FEHL'}  ${e.name}${e.zusatz ? '  (' + e.zusatz + ')' : ''}`);
	});
	console.log(`\n${ergebnisse.length - fehler}/${ergebnisse.length} bestanden`);
	process.exit(fehler ? 1 : 0);
})();
