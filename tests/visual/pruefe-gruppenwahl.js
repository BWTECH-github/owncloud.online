/**
 * Gruppen-Auswahl mit der Tastatur (Nachtrag zu Paket B).
 *
 * Geprueft wird, was ein Administrator ohne Maus wirklich schafft: die
 * Gruppenwahl im Anlegen-Formular und in der Benutzerliste anspringen,
 * oeffnen, eine Gruppe waehlen und wieder schliessen - mit Fokus, der
 * hinterher wieder am Ausloeser steht.
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-gruppenwahl.js');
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

	await seite.goto(`${BASIS}/index.php/settings/users`, { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#userlist tbody tr', { timeout: 30000 }).catch(() => {});
	await seite.waitForTimeout(800);

	/* ---------- Auszeichnung ---------- */
	const markup = await seite.evaluate(() => {
		const alle = Array.from(document.querySelectorAll('.groupsListContainer'));
		return alle.map((e) => ({
			rolle: e.getAttribute('role'),
			tab: e.getAttribute('tabindex'),
			pop: e.getAttribute('aria-haspopup'),
			exp: e.getAttribute('aria-expanded'),
			name: e.getAttribute('aria-label')
		}));
	});
	pruefe('Jede Gruppenwahl meldet sich als Knopf',
		markup.length > 0 && markup.every((m) => m.rolle === 'button' && m.tab === '0'),
		`${markup.length} gefunden`);
	pruefe('Jede Gruppenwahl kuendigt ihre Liste an',
		markup.every((m) => m.pop === 'listbox' && m.exp === 'false'));
	pruefe('Jede Gruppenwahl traegt einen Namen',
		markup.every((m) => m.name && m.name.length > 1),
		markup.map((m) => m.name).join(' | '));

	/* ---------- Erreichbar per Tabulator ---------- */
	const erreichbar = await seite.evaluate(() => {
		const ziel = document.querySelector('#newuser .groupsListContainer');
		if (!ziel) { return 'nicht vorhanden'; }
		ziel.focus();
		return document.activeElement === ziel ? 'ja' : 'nein';
	});
	pruefe('Gruppenwahl im Anlegen-Formular nimmt den Fokus', erreichbar === 'ja', erreichbar);

	/* ---------- Mit der Tastatur oeffnen ---------- */
	await seite.keyboard.press('Enter');
	// Die Gruppenliste wird per Ajax nachgeladen; eine feste Wartezeit misst
	// den Zwischenstand und meldet Fehler, die keine sind.
	await seite.waitForFunction(() => {
		const b = document.querySelector('#newuser .groupsListContainer');
		return b && b.getAttribute('aria-expanded') === 'true';
	}, { timeout: 20000 }).catch(() => {});
	await seite.waitForTimeout(400);

	const offen = await seite.evaluate(() => {
		const behaelter = document.querySelector('#newuser .groupsListContainer');
		// Die Optionsliste haengt jquery.multiselect neben den Knopf, nicht
		// zwingend innerhalb von #newuser.
		const liste = document.querySelector('.groups .multiselectoptions')
			|| document.querySelector('#newuser .multiselectoptions');
		const wo = document.activeElement;
		return {
			zustand: behaelter ? behaelter.getAttribute('aria-expanded') : '-',
			listeDa: !!liste && getComputedStyle(liste).display !== 'none',
			fokusInAuswahl: !!(wo && (wo.classList.contains('multiselect')
				|| (liste && liste.contains(wo)))),
			fokusAuf: wo ? (wo.className || wo.tagName) : '-'
		};
	});
	pruefe('Enter oeffnet die Gruppenliste', offen.listeDa, `Liste sichtbar: ${offen.listeDa}`);
	pruefe('Zustand wird gemeldet', offen.zustand === 'true', `aria-expanded=${offen.zustand}`);
	pruefe('Fokus wandert in die geoeffnete Auswahl', offen.fokusInAuswahl,
		`Fokus auf: ${offen.fokusAuf}`);

	/* ---------- Eine Gruppe mit der Tastatur waehlen ---------- */
	const kaestchen = seite.locator('.groups .multiselectoptions input[type="checkbox"]').first();
	let gewaehlt = 'keine Gruppe vorhanden';
	if (await kaestchen.count()) {
		await kaestchen.focus();
		await seite.keyboard.press('Space');
		await seite.waitForTimeout(500);
		gewaehlt = await kaestchen.isChecked() ? 'ja' : 'nein';
	}
	pruefe('Gruppe laesst sich mit der Leertaste waehlen',
		gewaehlt === 'ja' || gewaehlt === 'keine Gruppe vorhanden',
		gewaehlt);

	/* ---------- Schliessen und Fokusrueckgabe ---------- */
	// Nur die Tastatur, kein Mausklick: der frühere Schritt schloss die Liste
	// mit document.body.click() aus einem evaluate-Block. Das ist ein per
	// JavaScript ausgeloester Mausklick und beweist den Tastaturweg nicht -
	// die Aufgabe "per Tastatur ein Konto mit Gruppe anlegen" blieb damit
	// ungeprueft.
	await seite.keyboard.press('Escape');
	await seite.waitForFunction(() => {
		const b = document.querySelector('#newuser .groupsListContainer');
		return b && b.getAttribute('aria-expanded') === 'false';
	}, { timeout: 20000 }).catch(() => {});
	await seite.waitForTimeout(300);

	const zu = await seite.evaluate(() => {
		const behaelter = document.querySelector('#newuser .groupsListContainer');
		return {
			zustand: behaelter ? behaelter.getAttribute('aria-expanded') : '-',
			fokusZurueck: document.activeElement === behaelter,
			fokusAuf: document.activeElement
				? (document.activeElement.className || document.activeElement.tagName) : '-'
		};
	});
	pruefe('Nach dem Schliessen wieder zugeklappt gemeldet', zu.zustand === 'false',
		`aria-expanded=${zu.zustand}`);
	pruefe('Fokus kehrt an den Ausloeser zurueck', zu.fokusZurueck, `Fokus auf: ${zu.fokusAuf}`);

	/* ---------- Kommt die Auswahl ueberhaupt an? ---------- */
	// Erst beim Schliessen feuert 'dropdownclosed', und erst dieser Weg
	// schreibt die getroffene Auswahl in die Daten des Feldes. Ohne
	// schliessbare Liste kam eine per Tastatur gewaehlte Gruppe nie an - die
	// Auszeichnung allein beweist also gar nichts.
	const uebernommen = await seite.evaluate(() => {
		const behaelter = document.querySelector('#newuser .groupsListContainer');
		const gruppen = window.jQuery
			? (jQuery(behaelter).closest('.groups').data('groups') || {})
			: {};
		return {
			namen: Object.keys(gruppen),
			beschriftung: (behaelter.querySelector('.groupsList') || {}).textContent || ''
		};
	});
	pruefe('Gewaehlte Gruppe ist im Formular angekommen',
		uebernommen.namen.length > 0,
		`Daten: ${uebernommen.namen.join(', ') || 'leer'} · Beschriftung: "${uebernommen.beschriftung}"`);

	/* ---------- Dasselbe in der Benutzerliste ---------- */
	const inListe = await seite.evaluate(() => {
		// Die erste Zeile in #userlist tbody ist die verborgene Vorlage, aus
		// der die Liste ihre Eintraege klont - sie hat weder Groesse noch
		// Bedienbarkeit. Gesucht ist die erste wirklich sichtbare Zeile.
		const zeile = Array.from(document.querySelectorAll('#userlist tbody tr'))
			.find((tr) => tr.getBoundingClientRect().height > 0);
		const ziel = zeile && zeile.querySelector('.groups .groupsListContainer');
		if (!ziel) { return 'keine Zeile'; }
		ziel.id = 'oco-pruef-gruppenwahl';
		ziel.focus();
		return document.activeElement === ziel ? 'ja' : 'nein';
	});
	if (inListe !== 'keine Zeile') {
		await seite.keyboard.press('Enter');
		await seite.waitForFunction(() => {
			const b = document.getElementById('oco-pruef-gruppenwahl');
			return b && b.getAttribute('aria-expanded') === 'true';
		}, { timeout: 20000 }).catch(() => {});
		await seite.waitForTimeout(400);
		const offen2 = await seite.evaluate(() => {
			const b = document.getElementById('oco-pruef-gruppenwahl');
			const zeile = b && b.closest('tr');
			const l = zeile && zeile.querySelector('.multiselectoptions');
			return {
				zustand: b ? b.getAttribute('aria-expanded') : '-',
				listeDa: !!l && getComputedStyle(l).display !== 'none'
			};
		});
		pruefe('Bestehendes Konto: Enter oeffnet die Gruppenliste', offen2.listeDa,
			`aria-expanded=${offen2.zustand}`);
	} else {
		pruefe('Bestehendes Konto: Enter oeffnet die Gruppenliste', false, 'keine Zeile gefunden');
	}

	/* ---------- Der Kopfknopf enthaelt keinen Flow-Inhalt mehr ---------- */
	const knopfInhalt = await seite.evaluate(() => {
		const k = document.getElementById('expand');
		if (!k) { return 'kein Knopf'; }
		return Array.from(k.querySelectorAll('div, p, ul, ol, table')).length;
	});
	pruefe('Kopfknopf ohne unzulaessigen Inhalt', knopfInhalt === 0,
		`${knopfInhalt} Block-Elemente`);

	await browser.close();

	let fehler = 0;
	console.log('\n--- Gruppen-Auswahl mit der Tastatur ---');
	ergebnisse.forEach((e) => {
		if (!e.ok) { fehler++; }
		console.log(`${e.ok ? 'OK  ' : 'FEHL'}  ${e.name}${e.zusatz ? '  (' + e.zusatz + ')' : ''}`);
	});
	console.log(`\n${ergebnisse.length - fehler}/${ergebnisse.length} bestanden`);
	process.exit(fehler ? 1 : 0);
})();
