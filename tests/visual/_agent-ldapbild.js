'use strict';
/** Wegwerf: Bild der LDAP-Reiterleiste vorher/nachher. */
const { chromium } = require('playwright');
const fs = require('fs');
const BASIS = 'http://127.0.0.1:18130';
const OUT = 'C:/Users/l.gross/AppData/Local/Temp/claude/c--git-owncloud-online/74bdd78e-0fd9-4c96-938b-7ebce28885c6/scratchpad/';
const CSS = fs.readFileSync(OUT + 'kandidat.css', 'utf8');

(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 900 } });
	s.setDefaultTimeout(60000);
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin');
	await s.fill('#password', 'Redesign-2026!');
	await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');
	await s.goto(BASIS + '/index.php/settings/admin?sectionid=authentication', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3500);
	let el = await s.$('#ldapSettings > .header');
	if (el) { await el.screenshot({ path: OUT + 'd-ldap-reiter-ist.png' }); }
	console.log('vorher: ' + JSON.stringify(await s.evaluate(() => {
		const a = document.querySelector('#ldapSettings .header ul li a');
		const st = getComputedStyle(a);
		return { color: st.color, deco: st.textDecorationLine, disp: getComputedStyle(a.parentElement).display };
	})));
	await s.addStyleTag({ content: CSS });
	await s.waitForTimeout(400);
	el = await s.$('#ldapSettings > .header');
	if (el) { await el.screenshot({ path: OUT + 'd-ldap-reiter-neu.png' }); }
	console.log('nachher: ' + JSON.stringify(await s.evaluate(() => {
		const a = document.querySelector('#ldapSettings .header ul li a');
		const st = getComputedStyle(a);
		return { color: st.color, deco: st.textDecorationLine, disp: getComputedStyle(a.parentElement).display };
	})));
	await b.close();
})();
