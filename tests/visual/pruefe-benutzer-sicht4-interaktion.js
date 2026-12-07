/**
 * Sichtrunde 4, Interaktionsprobe: die Umgestaltung ist reine Optik -
 * hier wird belegt, dass die Bedienpfade dabei heil geblieben sind.
 *
 *   a) Multiselect in der Tabelle öffnet und zeigt Gruppen an
 *   b) Multiselect in der Anlege-Zeile öffnet
 *   c) "Einstellungen" unten klappt auf und zeigt die Kästchen
 *   d) "Gruppe hinzufügen" öffnet das Eingabefeld
 *
 * Aufruf: OC_PASSWORD=... node tests/visual/pruefe-benutzer-sicht4-interaktion.js
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt.');
	process.exit(2);
}

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const seite = await kontext.newPage();
	seite.setDefaultTimeout(180000);

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded', timeout: 120000 });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 120000 }),
		seite.click('#submit'),
	]);
	await seite.goto(BASIS + '/index.php/settings/users', { waitUntil: 'domcontentloaded', timeout: 120000 });
	await seite.waitForFunction(() => Array.from(document.querySelectorAll('#userlist tbody tr'))
		.some((z) => z.style.display !== 'none' && z.querySelector('.name')), { timeout: 120000 });

	const befunde = [];
	const pruefe = (name, ok, zusatz) => {
		befunde.push({ name, ok, zusatz: zusatz || '' });
		console.log((ok ? '  ok   ' : '  FEHL ') + name + (zusatz ? ' - ' + zusatz : ''));
	};

	// a) Multiselect in der Tabelle
	const zelle = seite.locator('#userlist tbody tr:visible td.groups .groupsListContainer').first();
	await zelle.click();
	const liste = seite.locator('#userlist ul.multiselectoptions:visible').first();
	await liste.waitFor({ state: 'visible', timeout: 30000 });
	const eintraege = await liste.locator('li').count();
	pruefe('Tabellen-Multiselect öffnet', eintraege > 0, eintraege + ' Einträge');
	await seite.screenshot({ path: 'tests/visual/bilder/sicht4-multiselect-offen.png' });
	await seite.keyboard.press('Escape');
	await seite.locator('#headerName').first().click(); // Fokus weg, Liste zu

	// b) Multiselect in der Anlege-Zeile
	await seite.locator('#newuser .groupsListContainer').click();
	const liste2 = seite.locator('#newuser ul.multiselectoptions:visible, #controls ul.multiselectoptions:visible').first();
	await liste2.waitFor({ state: 'visible', timeout: 30000 });
	pruefe('Anlege-Multiselect öffnet', true);
	await seite.screenshot({ path: 'tests/visual/bilder/sicht4-anlege-multiselect.png' });
	await seite.keyboard.press('Escape');
	await seite.locator('#headerName').first().click();

	// c) Einstellungen unten
	await seite.locator('#app-settings .settings-button').click();
	await seite.waitForSelector('#app-settings-content:visible', { timeout: 30000 });
	const kaestchen = await seite.locator('#app-settings-content input.checkbox:visible').count();
	pruefe('Einstellungen klappen auf', kaestchen >= 5, kaestchen + ' Kästchen sichtbar');
	// Rollt die Leiste dabei? Aufgeklappt DARF sie rollen (Inhalt ist da) -
	// gemessen wird nur zugeklappt.
	await seite.screenshot({ path: 'tests/visual/bilder/sicht4-einstellungen-offen.png' });
	await seite.locator('#app-settings .settings-button').click();
	await seite.waitForSelector('#app-settings-content', { state: 'hidden', timeout: 30000 });

	const rollt = await seite.evaluate(() => {
		const nav = document.getElementById('app-navigation');
		return nav.scrollHeight - nav.clientHeight;
	});
	pruefe('Leiste rollt zugeklappt nicht', rollt <= 0, 'Überhang ' + rollt + 'px');

	// d) Gruppe hinzufügen
	await seite.locator('#newgroup-init a').click();
	await seite.waitForSelector('#newgroup-form:visible', { timeout: 30000 });
	pruefe('Gruppenformular öffnet', true);
	await seite.keyboard.press('Escape');

	const fehler = befunde.filter((b) => !b.ok).length;
	console.log(fehler === 0 ? '\nAlle Bedienpfade heil.' : '\n' + fehler + ' Abweichung(en).');
	await browser.close();
	process.exit(fehler === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
