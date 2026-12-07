'use strict';
/** Wegwerf: Kartenbilder für den Bericht. */
const { chromium } = require('playwright');
const BASIS = 'http://127.0.0.1:18130';
const OUT = 'C:/Users/l.gross/AppData/Local/Temp/claude/c--git-owncloud-online/74bdd78e-0fd9-4c96-938b-7ebce28885c6/scratchpad/';
const ZIELE = [
	['security', '#password-policy', 'a-passwortrichtlinien-ist'],
	['security', "[id='2fa']", 'b-2fa-kasten-ist'],
	['storage', '#wnd-custom-settings', 'c-wnd-speicher-ist'],
	['authentication', '#app-content', 'd-authentifizierung-ist'],
	['workflow', '#app-content', 'e-workflow-ist'],
];
(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 1200 } });
	s.setDefaultTimeout(60000);
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', 'Redesign-2026!'); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');
	let letzt = '';
	for (const [ber, sel, name] of ZIELE) {
		if (letzt !== ber) { await s.goto(BASIS + '/index.php/settings/admin?sectionid=' + ber, { waitUntil: 'domcontentloaded' }); await s.waitForTimeout(3500); letzt = ber; }
		const el = await s.$(sel);
		if (!el) { console.log('FEHLT ' + sel + ' in ' + ber); continue; }
		try { await el.screenshot({ path: OUT + name + '.png' }); console.log('OK ' + name); } catch (e) { console.log('FEHLER ' + name + ' ' + e.message.slice(0, 80)); }
	}
	await b.close();
})();
