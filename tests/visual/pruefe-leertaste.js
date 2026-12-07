/**
 * Prueft, dass der zentrale Leertasten-Handler (OCO.wireButtonAnchors in
 * core/js/owncloud-online-shell.js) keine Eingabe mehr verschluckt - und dass
 * er die Anker, fuer die er gebaut wurde, weiterhin bedient.
 *
 * Getippt wird mit echten Tastendruecken (type + press('Space')), nicht per
 * Wertzuweisung: nur so laeuft der keydown-Weg, um den es geht.
 *
 * Aufruf:
 *   OC_URL=http://127.0.0.1:18130 OC_USER=admin OC_PASSWORD='...' \
 *     node tests/visual/pruefe-leertaste.js
 */
'use strict';

const { chromium } = require('playwright');

const URL = process.env.OC_URL || 'http://127.0.0.1:18130';
const USER = process.env.OC_USER || 'admin';
const PASS = process.env.OC_PASSWORD || '';
const TIPPTEXT = { a: 'mein', b: 'ordner', ganz: 'mein ordner' };

const ergebnisse = [];
let feldImAnker = null;

function melde(name, bestanden, detail) {
	ergebnisse.push({ name, bestanden, detail });
	console.log(`  ${bestanden ? 'OK   ' : 'FEHLT'}  ${name}${detail ? '  -> ' + detail : ''}`);
}

async function anmelden(seite) {
	await seite.goto(`${URL}/index.php/login`, { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', USER);
	await seite.fill('#password', PASS);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'domcontentloaded' }),
		seite.click('#submit, input[type=submit]')
	]);
	if (seite.url().includes('/login')) {
		throw new Error('Anmeldung fehlgeschlagen - die Seite steht noch auf /login');
	}
}

/**
 * Tippt "mein" + Leertaste + "ordner" in das Feld und gibt zurueck, was
 * ankommt. Vorher wird das Feld ueber die Tastatur geleert, damit kein
 * Vorgabewert das Ergebnis verfaelscht.
 */
async function tippeMitLeerzeichen(seite, wahl) {
	const feld = seite.locator(wahl).first();
	await feld.click();
	await feld.press('Control+a');
	await feld.press('Delete');
	await seite.keyboard.type(TIPPTEXT.a);
	await seite.keyboard.press('Space');
	await seite.keyboard.type(TIPPTEXT.b);
	return feld.inputValue();
}

async function pruefeFeld(seite, name, wahl) {
	try {
		await seite.waitForSelector(wahl, { state: 'visible', timeout: 8000 });
		const wert = await tippeMitLeerzeichen(seite, wahl);
		melde(name, wert === TIPPTEXT.ganz, `Feldwert "${wert}"`);
		return wert;
	} catch (e) {
		melde(name, false, 'nicht pruefbar: ' + e.message.split('\n')[0]);
		return null;
	}
}

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext();
	const seite = await kontext.newPage();

	try {
		await anmelden(seite);

		/* -------------------------------------------------- 1. Neu-Menue --- */
		console.log('\n== Neu-Menue in "Alle Dateien" (der gemeldete Fall) ==');
		await seite.goto(`${URL}/index.php/apps/files/`, { waitUntil: 'networkidle' });

		const schale = await seite.evaluate(() => ({
			ocoShell: document.body.classList.contains('oco-shell'),
			handler: !!document.__ocoAnkerTaste
		}));
		melde('Vorbedingung: Schale und Handler sind aktiv',
			schale.ocoShell && schale.handler, JSON.stringify(schale));

		await seite.click('#oco-upload-button, #app-navigation .button.new, a.button.new');
		await seite.click('.newFileMenu a.menuitem[data-action="folder"]');
		await pruefeFeld(seite, 'Neu-Menue: Ordnername mit Leerzeichen',
			'.newFileMenu .filenameform input[type=text]');

		// Das Feld lag frueher IM Anker des Menueeintrags; seit dem Umbau steht
		// das Formular daneben. Festgehalten wird der heutige Stand - liegt es
		// nicht im Anker, ist die Gegenprobe unten (alte Suchrichtung) ohne
		// Gegenstand.
		const lage = await seite.evaluate(() => {
			const f = document.querySelector('.newFileMenu .filenameform input[type=text]');
			if (!f) { return { gefunden: false }; }
			const anker = f.closest('a[role="button"]');
			return { gefunden: true, imAnker: !!anker, ankerKlasse: anker ? anker.className : null };
		});
		feldImAnker = lage.gefunden ? lage.imAnker === true : null;
		melde('Feld liegt nicht mehr im Anker des Menueeintrags',
			lage.gefunden && lage.imAnker === false, JSON.stringify(lage));

		// Die Knoepfe DESSELBEN Formulars liegen ebenfalls im Anker. Zwei
		// Dinge muessen stimmen: Der Handler darf die Leertaste nicht abfangen
		// (kein preventDefault - sonst waere der Knopf tot), und das Ergebnis
		// muss dem Mausklick gleichen. Der Mausklick ist der Massstab, weil er
		// den Weg des Nutzers abbildet, den es schon immer gab.
		const wache = () => seite.evaluate(() => {
			window.__ocoAbgefangen = false;
			window.__ocoWache = (e) => {
				if (e.key === ' ') { window.__ocoAbgefangen = e.defaultPrevented; }
			};
			// Letzte Stufe des Ablaufs: Was bis hierher niemand verhindert hat,
			// wurde auch nicht abgefangen.
			document.addEventListener('keydown', window.__ocoWache, false);
		});
		await wache();
		await seite.focus('.newFileMenu .filenameform button.cancel');
		await seite.keyboard.press('Space');
		await seite.waitForTimeout(400);
		const perTaste = await seite.evaluate(() => ({
			abgefangen: window.__ocoAbgefangen,
			formulare: document.querySelectorAll('.newFileMenu .filenameform').length
		}));
		melde('Knopf im Anker: Leertaste wird NICHT abgefangen',
			perTaste.abgefangen === false, JSON.stringify(perTaste));

		// Massstab: derselbe Vorgang mit der Maus.
		await seite.goto(`${URL}/index.php/apps/files/`, { waitUntil: 'networkidle' });
		await seite.click('#oco-upload-button, #app-navigation .button.new, a.button.new');
		await seite.click('.newFileMenu a.menuitem[data-action="folder"]');
		await seite.waitForSelector('.newFileMenu .filenameform button.cancel');
		await seite.click('.newFileMenu .filenameform button.cancel');
		await seite.waitForTimeout(400);
		const perMaus = await seite.evaluate(() =>
			document.querySelectorAll('.newFileMenu .filenameform').length);
		melde('Knopf im Anker: Leertaste wirkt wie der Mausklick',
			perTaste.formulare === perMaus,
			`Leertaste ${perTaste.formulare} Formular(e), Maus ${perMaus}`);

		await seite.keyboard.press('Escape');

		/* ------------------------------------------------- 2. Umbenennen --- */
		console.log('\n== Umbenennen in der Dateiliste ==');
		await seite.goto(`${URL}/index.php/apps/files/`, { waitUntil: 'networkidle' });
		const umbenannt = await seite.evaluate(() => {
			const zeile = document.querySelector('#fileList tr[data-file]');
			if (!zeile) { return 'keine Datei vorhanden'; }
			OCA.Files.App.fileList.rename(zeile.getAttribute('data-file'));
			return 'gestartet';
		});
		if (umbenannt === 'gestartet') {
			await pruefeFeld(seite, 'Umbenennen: Name mit Leerzeichen',
				'#fileList tr .filename form input[type=text]');
			await seite.keyboard.press('Escape');
		} else {
			melde('Umbenennen', false, umbenannt);
		}

		/* ------------------------------------------------------ 3. Suche --- */
		console.log('\n== Suchfeld ==');
		await seite.goto(`${URL}/index.php/apps/files/`, { waitUntil: 'networkidle' });
		const suchfeld = await seite.evaluate(() => {
			const knopf = document.querySelector('#oco-suche-schalter, .oco-suche-schalter, #searchbox');
			if (knopf && knopf.tagName !== 'INPUT') { knopf.click(); }
			return !!document.querySelector('#searchbox, input[type=search]');
		});
		if (suchfeld) {
			await pruefeFeld(seite, 'Suche: Begriff mit Leerzeichen', '#searchbox, input[type=search]');
		} else {
			melde('Suche', false, 'kein Suchfeld auf dieser Seite');
		}

		/* -------------------------------------- 4. Teilen-Feld, Kommentar --- */
		console.log('\n== Detailleiste: Teilen und Kommentar ==');
		await seite.goto(`${URL}/index.php/apps/files/`, { waitUntil: 'networkidle' });
		const leiste = await seite.evaluate(() => {
			const zeile = document.querySelector('#fileList tr[data-file]');
			if (!zeile) { return false; }
			OCA.Files.App.fileList.showDetailsView(zeile.getAttribute('data-file'));
			return true;
		});
		if (leiste) {
			// Der Reiter wird erst beim Anklicken gebaut - jeder fuer sich, und
			// ein fehlender darf die uebrigen Pruefungen nicht mitreissen.
			const reiter = async (tabid, name, wahl) => {
				try {
					const kopf = await seite.$(`#app-sidebar .tabHeaders li[data-tabid="${tabid}"]`);
					if (!kopf) { melde(name, false, 'Reiter nicht vorhanden'); return; }
					// Bei 1280 steht der Reiter im Überlauf: erst den öffnen.
					if (!(await kopf.isVisible())) {
						await seite.click('#app-sidebar .oco-segment-more-button');
						await seite.waitForSelector(`#app-sidebar .oco-segment-more-list li[data-tabid="${tabid}"]`,
							{ state: 'visible', timeout: 12000 });
					}
					await kopf.click();
					await seite.waitForSelector(wahl, { state: 'visible', timeout: 12000 });
					await pruefeFeld(seite, name, wahl);
				} catch (e) {
					melde(name, false, 'nicht pruefbar: ' + e.message.split('\n')[0]);
				}
			};
			await reiter('shareTabView', 'Teilen: Empfaengerfeld mit Leerzeichen',
				'#app-sidebar .shareTabView input[type=text]:not(.hidden)');
			// Der Kommentarbereich ist ein <textarea>, kein contenteditable.
			await reiter('commentsTabView', 'Kommentar: Text mit Leerzeichen',
				'#app-sidebar .newCommentForm textarea.message');
		} else {
			melde('Detailleiste', false, 'keine Datei vorhanden');
		}

		/* --------------------------------- 5. Benutzer- und Gruppenmasken --- */
		console.log('\n== Benutzerverwaltung ==');
		await seite.goto(`${URL}/index.php/settings/users`, { waitUntil: 'networkidle' });
		await pruefeFeld(seite, 'Benutzer anlegen: Anzeigename mit Leerzeichen', '#newusername');
		// Das Passwortfeld ist auf dieser Instanz ausgeblendet, weil die Maske
		// auf Einladung per Mail steht (users.js, anlegenPasswortZeigen). Nur
		// sein Feldpaar einblenden - NICHT ueber #CheckBoxPasswordOnUserCreate,
		// denn dessen Klick schreibt core/umgmt_set_password in die
		// Einstellungen und bliebe stehen.
		await seite.evaluate(() => { window.jQuery('#newuserpassword').closest('.oco-feldpaar').removeClass('hidden'); });
		await pruefeFeld(seite, 'Benutzer anlegen: Passwort mit Leerzeichen', '#newuserpassword');
		await pruefeFeld(seite, 'Benutzer anlegen: E-Mail mit Leerzeichen', '#newemail');

		const gruppeAuf = await seite.evaluate(() => {
			const a = document.querySelector('#newgroup-init a');
			if (!a) { return false; }
			a.click();
			return true;
		});
		if (gruppeAuf) {
			await seite.waitForTimeout(400);
			await pruefeFeld(seite, 'Gruppe anlegen: Name mit Leerzeichen', '#newgroupname');
		} else {
			melde('Gruppe anlegen', false, '#newgroup-init nicht gefunden');
		}

		/* ------------------------------- 6. Funktionsprobe: J20 lebt noch --- */
		console.log('\n== Funktionsprobe: die Leertaste bedient den Anker weiterhin ==');
		await seite.goto(`${URL}/index.php/settings/users`, { waitUntil: 'networkidle' });
		const j20 = await seite.evaluate(async () => {
			// Ein Anker, der sich als Knopf ausgibt und keinen eigenen
			// Tastenweg mitbringt: genau der Fall, fuer den der Handler da ist.
			const a = document.querySelector('#newgroup-init a[role="button"]');
			if (!a) { return { gefunden: false }; }
			let geklickt = false;
			a.addEventListener('click', () => { geklickt = true; }, { once: true });
			a.focus();
			const fokussiert = document.activeElement === a;
			a.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
			return { gefunden: true, fokussiert, geklickt };
		});
		melde('Anker mit role="button" reagiert weiterhin auf die Leertaste',
			j20.gefunden && j20.geklickt === true, JSON.stringify(j20));

		/* ------------------ 6b. Gegenprobe: die alte Logik bricht es wieder -- */
		console.log('\n== Gegenprobe: mit der frueheren Suchrichtung ist das Feld wieder taub ==');
		await seite.goto(`${URL}/index.php/apps/files/`, { waitUntil: 'networkidle' });
		await seite.click('#oco-upload-button, #app-navigation .button.new, a.button.new');
		await seite.click('.newFileMenu a.menuitem[data-action="folder"]');
		await seite.waitForSelector('.newFileMenu .filenameform input[type=text]');
		// Die frueher wirksame Fassung noch einmal danebenlegen: sie sucht mit
		// closest() nach OBEN und findet den umschliessenden Anker auch dann,
		// wenn im Feld getippt wird.
		await seite.evaluate(() => {
			window.__ocoAlt = (e) => {
				if (e.key !== ' ' && e.key !== 'Spacebar') { return; }
				const a = (e.target && e.target.closest) ? e.target.closest('a[role="button"]') : null;
				if (a && !a.hasAttribute('data-oco-taste')) { e.preventDefault(); a.click(); }
			};
			document.addEventListener('keydown', window.__ocoAlt);
		});
		const mitAlt = await tippeMitLeerzeichen(seite, '.newFileMenu .filenameform input[type=text]');
		if (feldImAnker === false) {
			console.log('  (Gegenprobe entfaellt: das Feld liegt nicht mehr im Anker, die alte Suchrichtung findet keinen)');
		} else {
			melde('GEGENPROBE: mit der alten Logik verschwindet das Leerzeichen wieder',
				mitAlt === 'meinordner', `Feldwert "${mitAlt}" (erwartet "meinordner")`);
		}
		await seite.evaluate(() => document.removeEventListener('keydown', window.__ocoAlt));
		const ohneAlt = await tippeMitLeerzeichen(seite, '.newFileMenu .filenameform input[type=text]');
		melde('GEGENPROBE: ohne sie ist es sofort wieder da',
			ohneAlt === TIPPTEXT.ganz, `Feldwert "${ohneAlt}"`);
		await seite.keyboard.press('Escape');

		/* --------------------------- 7. Oeffentliche Linkseite (Kontrolle) -- */
		console.log('\n== Anmeldemaske (ohne Schale) ==');
		const anonym = await browser.newContext();
		const anonSeite = await anonym.newPage();
		await anonSeite.goto(`${URL}/index.php/login`, { waitUntil: 'domcontentloaded' });
		const feld = anonSeite.locator('#user');
		await feld.click();
		await feld.press('Control+a');
		await feld.press('Delete');
		await anonSeite.keyboard.type(TIPPTEXT.a);
		await anonSeite.keyboard.press('Space');
		await anonSeite.keyboard.type(TIPPTEXT.b);
		const anonWert = await feld.inputValue();
		melde('Anmeldemaske: Benutzername mit Leerzeichen',
			anonWert === TIPPTEXT.ganz, `Feldwert "${anonWert}"`);
		await anonym.close();
	} catch (e) {
		melde('Durchlauf', false, e.message.split('\n')[0]);
	} finally {
		await browser.close();
	}

	const durchgefallen = ergebnisse.filter((e) => !e.bestanden);
	console.log(`\n${ergebnisse.length - durchgefallen.length}/${ergebnisse.length} bestanden.`);
	if (durchgefallen.length) {
		console.log('Nicht bestanden:');
		durchgefallen.forEach((e) => console.log(`  - ${e.name}: ${e.detail}`));
	}
	process.exit(durchgefallen.length ? 1 : 0);
})();
