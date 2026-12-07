'use strict';
/**
 * Menüs mit der Maus, so wie Safari sie bedient.
 *
 * Safari (macOS und iOS) gibt Links und Knöpfen beim Klicken keinen Fokus: beim
 * Drücken fällt er vom Menüeintrag auf den Rumpf. Wer Menüs bei focusout
 * schließt, schließt sie damit, bevor der Klick ankommt – Einträge reagieren
 * nicht, der Umschalter öffnet das eben geschlossene Menü wieder.
 *
 * Playwright-WebKit unter Windows zeigt dieses Verhalten nicht, und ein Klick
 * ohne Pause zwischen Drücken und Loslassen verdeckt den Fehler, weil der
 * Zeitgeber des focusout-Handlers erst nach dem Klick läuft. Deshalb bildet
 * die Probe beides nach: SAFARI_FOKUS (Vorgabe an) nimmt beim Drücken den Fokus
 * weg, KLICK_MS (Vorgabe 150) hält die Taste wie ein Mensch.
 *
 * Geprüft wird jedes Menü, das ein Nutzer im Redesign oben, in der Liste und
 * auf der Startseite erreicht, dazu der Tastaturweg, damit die Ausnahme für den
 * gedrückten Zeiger das Schließen per Tabulator und Escape nicht mitnimmt.
 *
 * Aufruf (Git Bash):
 *   NODE_PATH=C:/git/owncloud.online-redesign/node_modules OC_URL=http://127.0.0.1:18254 \
 *   OC_PASSWORD=… OC_ZIEL=/opt/rd-qa node tests/visual/pruefe-safari-menues.js
 * BROWSER=webkit,chromium,firefox wählt die Browser; SAFARI_FOKUS=0 und
 * KLICK_MS=0 schalten die Nachbildung ab. Meldungen für die Glocke legt
 * glocke-testdaten.sh per occ an (OC_ZIEL = Instanzpfad in WSL).
 * Rückgabe: 0 alles bestanden, 1 Befunde, 2 Anmeldung oder Aufbau gescheitert.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
const pw = require('playwright');
const { execSync } = require('child_process');
const path = require('path');
const { pruefe, pruefeWahr, bericht } = require('./messhelfer');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;
const BROWSER = (process.env.BROWSER || 'webkit,chromium,firefox').split(',');
const KLICK_MS = Number(process.env.KLICK_MS === undefined ? 150 : process.env.KLICK_MS);
const SAFARI_FOKUS = process.env.SAFARI_FOKUS !== '0';
// Git Bash schreibt Pfad-Variablen beim Start von node um (siehe pruefe-glocke.js).
const ZIEL = (process.env.OC_ZIEL || '').replace(/^[A-Za-z]:\/Program Files\/Git(?=\/)/, '');
const HELFER = '/mnt/c/' + path.resolve(__dirname, 'glocke-testdaten.sh').replace(/\\/g, '/').replace(/^[A-Za-z]:\//, '');

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt.');
	process.exit(2);
}

function helfer(args) {
	if (!/^\/[A-Za-z0-9._\/-]+$/.test(ZIEL)) {
		throw new Error('OC_ZIEL fehlt oder ist kein einfacher Pfad');
	}
	// wsl.exe reicht Windows-Umgebungsvariablen nicht durch - ausdrücklich per env.
	return execSync('wsl.exe -u root -e env OC_ZIEL=' + ZIEL + ' bash ' + HELFER + ' ' + args,
		{ encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

/** Nimmt beim Drücken den Fokus weg, wie Safari es bei Links und Knöpfen tut. */
function safariFokus() {
	document.addEventListener('mousedown', function (e) {
		var ziel = e.target;
		if (!ziel.closest || !ziel.closest('a, button, input[type=button], input[type=submit], '
			+ 'input[type=checkbox], input[type=radio]')) {
			return;
		}
		e.preventDefault();
		if (document.activeElement && document.activeElement !== document.body) {
			document.activeElement.blur();
		}
	}, true);
}

const sichtbar = (seite, selektor) => seite.locator(selektor).first().isVisible().catch(() => false);

/** Wartet, bis Warten sich gelohnt hat: true, sobald der Selektor sichtbar ist. */
async function erscheint(seite, selektor, ms) {
	return seite.locator(selektor).first().waitFor({ state: 'visible', timeout: ms || 5000 })
		.then(() => true, () => false);
}

async function verschwindet(seite, selektor, ms) {
	return seite.locator(selektor).first().waitFor({ state: 'hidden', timeout: ms || 3000 })
		.then(() => true, () => false);
}

async function adresse(seite, muster, ms) {
	return seite.waitForURL(muster, { timeout: ms || 8000 }).then(() => true, () => false);
}

async function dateien(seite) {
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await seite.locator('#fileList tr[data-file]').first().waitFor({ state: 'visible', timeout: 20000 });
}

/** Öffnet das Benutzermenü und wartet, bis es aufgeklappt ist und den Fokus trägt. */
async function benutzermenue(seite) {
	await seite.click('#expand');
	await erscheint(seite, '#expanddiv a');
	await seite.waitForFunction(() => document.getElementById('expanddiv').contains(document.activeElement),
		null, { timeout: 3000 }).catch(() => {});
}

async function pruefeBenutzermenue(seite, e) {
	for (const [name, teil, muster] of [
		['Einstellungen', 'settings/personal', /settings\/personal/],
		['Benutzer', 'settings/users', /settings\/users/],
	]) {
		await dateien(seite);
		await benutzermenue(seite);
		const eintrag = seite.locator('#expanddiv a[href*="' + teil + '"]').first();
		if (!await eintrag.isVisible().catch(() => false)) {
			pruefeWahr(e, 'Benutzermenü: ' + name, null, 'Eintrag nicht sichtbar');
			continue;
		}
		await eintrag.click({ delay: KLICK_MS, timeout: 4000 }).catch(() => {});
		pruefeWahr(e, 'Benutzermenü: Klick auf ' + name + ' öffnet die Seite', await adresse(seite, muster));
	}

	await dateien(seite);
	await benutzermenue(seite);
	await seite.click('#expand', { delay: KLICK_MS });
	pruefeWahr(e, 'Benutzermenü: Umschalter klappt das offene Menü zu', await verschwindet(seite, '#expanddiv'));
	await seite.waitForTimeout(300);
	pruefe(e, 'Benutzermenü: aria-expanded danach', await seite.getAttribute('#expand', 'aria-expanded'), 'false');

	await benutzermenue(seite);
	await seite.mouse.click(700, 500, { delay: KLICK_MS });
	pruefeWahr(e, 'Benutzermenü: Klick daneben schließt', await verschwindet(seite, '#expanddiv'));
}

async function pruefeGlocke(seite, e) {
	helfer('vorbereiten');
	helfer('erzeugen Safari-Probe-Ausblenden');
	helfer('erzeugen Safari-Probe-Link ' + BASIS + '/index.php/settings/personal');
	await dateien(seite);
	const knopf = seite.locator('#notifications-button, .notifications-button').first();
	await knopf.waitFor({ state: 'visible', timeout: 15000 });
	await seite.waitForFunction(() => document.querySelectorAll('#header .notification').length >= 2,
		null, { timeout: 10000 }).catch(() => {});
	await knopf.click();
	await erscheint(seite, '#header .notification-container .notification-delete');
	await seite.waitForTimeout(250);
	const vorher = await seite.locator('#header .notification').count();
	const ausblenden = seite.locator('#header .notification', { hasText: 'Safari-Probe-Ausblenden' })
		.locator('.notification-delete').first();
	await ausblenden.click({ delay: KLICK_MS, timeout: 4000 }).catch(() => {});
	await seite.waitForTimeout(700);
	pruefe(e, 'Glocke: Ausblenden wirkt', await seite.locator('#header .notification').count(), vorher - 1);
	pruefeWahr(e, 'Glocke: Liste bleibt nach dem Ausblenden offen',
		await sichtbar(seite, '#header .notification-container'));

	if (!await sichtbar(seite, '#header .notification-container')) {
		await knopf.click();
		await erscheint(seite, '#header .notification-container a.notification-link');
	}
	await seite.locator('#header a.notification-link').first()
		.click({ delay: KLICK_MS, timeout: 4000 }).catch(() => {});
	pruefeWahr(e, 'Glocke: Verweis der Meldung öffnet die Seite', await adresse(seite, /settings\/personal/));
	helfer('vorbereiten');
}

async function pruefeDateiliste(seite, e) {
	await dateien(seite);
	const neu = seite.locator('#oco-upload-button:visible, #controls a.button.new:visible').first();
	await neu.click();
	await erscheint(seite, '.newFileMenu .menuitem');
	await seite.locator('.newFileMenu .menuitem[data-action="folder"], .newFileMenu .menuitem:has(.icon-folder)')
		.first().click({ delay: KLICK_MS, timeout: 4000 }).catch(() => {});
	pruefeWahr(e, 'Neu-Menü: Klick auf „Neuer Ordner“ zeigt das Namensfeld',
		await erscheint(seite, '.newFileMenu form input'));
	await seite.keyboard.press('Escape');

	await dateien(seite);
	const zeile = seite.locator('#fileList tr[data-file]').first();
	await zeile.hover();
	await zeile.locator('.action-menu, a.action.menu').first().click({ timeout: 4000 });
	await erscheint(seite, '.fileActionsMenu a.action');
	await seite.locator('.fileActionsMenu a.action[data-action="Details"]').first()
		.click({ delay: KLICK_MS, timeout: 4000 }).catch(() => {});
	pruefeWahr(e, 'Zeilenmenü: Klick auf Details öffnet die Leiste',
		await erscheint(seite, '#app-sidebar:not(.disappear)'));
}

async function pruefeStartseite(seite, e) {
	await seite.goto(BASIS + '/index.php/apps/dashboard/', { waitUntil: 'domcontentloaded' });
	const knopf = seite.locator('.oco-row-menu:visible').first();
	if (!await knopf.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false)) {
		pruefeWahr(e, 'Startseite: Zeilenmenü', null, 'kein Eintrag auf der Startseite');
		return;
	}
	const menueId = await knopf.getAttribute('aria-controls');
	await knopf.click();
	await erscheint(seite, '#' + menueId + ' .oco-row-action');
	await seite.waitForTimeout(100);
	await seite.locator('#' + menueId + ' .oco-row-action[data-action="open"]').first()
		.click({ delay: KLICK_MS, timeout: 4000 }).catch(() => {});
	pruefeWahr(e, 'Startseite: Zeilenmenü, Klick auf Öffnen wirkt',
		await seite.waitForURL((u) => !/apps\/dashboard/.test(String(u)), { timeout: 8000 }).then(() => true, () => false));

	await seite.goto(BASIS + '/index.php/apps/dashboard/', { waitUntil: 'domcontentloaded' });
	const neu = seite.locator('.oco-dash-neu').first();
	await neu.waitFor({ state: 'visible', timeout: 15000 });
	await neu.click();
	await erscheint(seite, '#oco-dash-neu-menue .oco-row-action');
	await seite.waitForTimeout(100);
	await seite.locator('#oco-dash-neu-menue .oco-row-action[data-action="ordner"]').first()
		.click({ delay: KLICK_MS, timeout: 4000 }).catch(() => {});
	pruefeWahr(e, 'Startseite: Neu-Menü, Klick auf „Neuer Ordner“ öffnet den Dialog',
		await erscheint(seite, '.oc-dialog'));
	await seite.keyboard.press('Escape');

	await seite.goto(BASIS + '/index.php/apps/dashboard/', { waitUntil: 'domcontentloaded' });
	await neu.waitFor({ state: 'visible', timeout: 15000 });
	await neu.click();
	await erscheint(seite, '#oco-dash-neu-menue .oco-row-action');
	await seite.waitForTimeout(100);
	await neu.click({ delay: KLICK_MS });
	pruefeWahr(e, 'Startseite: Knopf klappt das offene Menü zu', await verschwindet(seite, '#oco-dash-neu-menue'));
}

async function pruefeSchmal(seite, e) {
	await seite.setViewportSize({ width: 800, height: 900 });
	await dateien(seite);
	await seite.click('#oco-sidebar-toggle', { delay: KLICK_MS });
	const eintrag = seite.locator('#oco-sidebar a[href*="settings/"]:visible, #expand:visible').first();
	pruefeWahr(e, 'Schmal: Seitenleiste klappt auf', await erscheint(seite, '#oco-sidebar #expand'));
	await eintrag.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
	await benutzermenue(seite);
	await seite.locator('#expanddiv a[href*="settings/personal"]').first()
		.click({ delay: KLICK_MS, timeout: 4000 }).catch(() => {});
	pruefeWahr(e, 'Schmal: Benutzermenü in der Seitenleiste, Klick wirkt', await adresse(seite, /settings\/personal/));
	await seite.setViewportSize({ width: 1440, height: 900 });
}

/** iOS: Berührung statt Maus, die Seitenleiste liegt über dem Inhalt. */
async function pruefeTelefon(browser, name, e) {
	const kontext = await browser.newContext({
		viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'de-DE',
	});
	if (SAFARI_FOKUS) {
		await kontext.addInitScript(safariFokus);
	}
	const seite = await kontext.newPage();
	await anmelden(seite, name);
	helfer('vorbereiten');
	helfer('erzeugen Safari-Probe-Telefon');
	await dateien(seite);

	const knopf = seite.locator('#notifications-button, .notifications-button').first();
	await knopf.waitFor({ state: 'visible', timeout: 15000 });
	await seite.waitForFunction(() => document.querySelectorAll('#header .notification').length >= 1,
		null, { timeout: 10000 }).catch(() => {});
	await knopf.tap();
	await erscheint(seite, '#header .notification-container .notification-delete');
	await seite.waitForTimeout(250);
	await seite.locator('#header .notification-delete').first().tap({ timeout: 4000 }).catch(() => {});
	await seite.waitForTimeout(700);
	pruefe(e, 'Telefon: Glocke, Ausblenden per Berührung', await seite.locator('#header .notification').count(), 0);

	await dateien(seite);
	await seite.tap('#oco-sidebar-toggle');
	await erscheint(seite, '#oco-sidebar #expand');
	await seite.tap('#expand');
	await erscheint(seite, '#expanddiv a');
	await seite.waitForTimeout(250);
	await seite.locator('#expanddiv a[href*="settings/personal"]').first().tap({ timeout: 4000 }).catch(() => {});
	pruefeWahr(e, 'Telefon: Benutzermenü, Einstellungen per Berührung', await adresse(seite, /settings\/personal/));
	await kontext.close();
}

/** Zuletzt, denn danach ist die Sitzung zu Ende. */
async function pruefeAbmelden(seite, e) {
	await dateien(seite);
	await benutzermenue(seite);
	await seite.locator('#logout').click({ delay: KLICK_MS, timeout: 4000 }).catch(() => {});
	pruefeWahr(e, 'Benutzermenü: Abmelden wirkt', await adresse(seite, /\/login/));
}

/** Der Tastaturweg: Die Ausnahme gilt nur für einen gedrückten Zeiger. */
async function pruefeTastatur(seite, e) {
	await dateien(seite);
	await seite.focus('#expand');
	await seite.keyboard.press('Enter');
	await erscheint(seite, '#expanddiv a');
	await seite.waitForFunction(() => document.getElementById('expanddiv').contains(document.activeElement),
		null, { timeout: 3000 }).catch(() => {});
	await seite.keyboard.press('Escape');
	pruefeWahr(e, 'Tastatur: Escape schließt das Benutzermenü', await verschwindet(seite, '#expanddiv'));
	pruefe(e, 'Tastatur: Fokus zurück am Umschalter',
		await seite.evaluate(() => document.activeElement && document.activeElement.id), 'expand');

	await seite.keyboard.press('Enter');
	await erscheint(seite, '#expanddiv a');
	await seite.waitForFunction(() => document.getElementById('expanddiv').contains(document.activeElement),
		null, { timeout: 3000 }).catch(() => {});
	const anzahl = await seite.locator('#expanddiv a:visible').count();
	for (let i = 0; i < anzahl; i++) {
		await seite.keyboard.press('Tab');
	}
	pruefeWahr(e, 'Tastatur: Tabulator über das Ende schließt das Benutzermenü', await verschwindet(seite, '#expanddiv'));

	await seite.goto(BASIS + '/index.php/apps/dashboard/', { waitUntil: 'domcontentloaded' });
	const knopf = seite.locator('.oco-row-menu:visible').first();
	if (!await knopf.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false)) {
		pruefeWahr(e, 'Tastatur: Startseite', null, 'kein Eintrag auf der Startseite');
		return;
	}
	const menueId = await knopf.getAttribute('aria-controls');
	await knopf.focus();
	await seite.keyboard.press('Enter');
	await erscheint(seite, '#' + menueId + ' .oco-row-action');
	const punkte = await seite.locator('#' + menueId + ' .oco-row-action').count();
	for (let i = 0; i < punkte; i++) {
		await seite.keyboard.press('Tab');
	}
	pruefeWahr(e, 'Tastatur: Tabulator aus dem Menü der Startseite schließt es',
		await verschwindet(seite, '#' + menueId));
}

async function anmelden(seite, name) {
	seite.setDefaultTimeout(15000);
	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit, button[type=submit], input[type=submit]');
	const drin = await seite.waitForURL((u) => !/\/login(\?|$)/.test(String(u)), { timeout: 30000 })
		.then(() => true, () => false);
	if (!drin) {
		console.error(name + ': Anmeldung gescheitert (' + seite.url() + ')');
		process.exit(2);
	}
}

(async () => {
	let befunde = 0;
	for (const name of BROWSER) {
		const browser = await pw[name].launch();
		const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'de-DE' });
		if (SAFARI_FOKUS) {
			await kontext.addInitScript(safariFokus);
		}
		const seite = await kontext.newPage();
		await anmelden(seite, name);
		const e = [];
		for (const teil of [pruefeBenutzermenue, pruefeGlocke, pruefeDateiliste, pruefeStartseite, pruefeSchmal, pruefeTastatur, pruefeAbmelden]) {
			try {
				await teil(seite, e);
			} catch (fehler) {
				pruefeWahr(e, teil.name + ' lief durch', false, String(fehler.message).split('\n')[0].slice(0, 160));
			}
		}
		await kontext.close();
		// Firefox kennt keine Telefon-Nachbildung.
		if (name !== 'firefox') {
			try {
				await pruefeTelefon(browser, name, e);
			} catch (fehler) {
				pruefeWahr(e, 'pruefeTelefon lief durch', false, String(fehler.message).split('\n')[0].slice(0, 160));
			}
		}
		befunde += bericht(e, name + ' (Safari-Fokus ' + (SAFARI_FOKUS ? 'an' : 'aus') + ', Klick ' + KLICK_MS + ' ms)');
		await browser.close();
	}
	process.exit(befunde ? 1 : 0);
})().catch((fehler) => {
	console.error(fehler.message);
	process.exit(2);
});
