'use strict';
/** Wegwerf: simuliert `background:` -> `background-color:` in der Knopfregel. */
const { chromium } = require('playwright');
const BASIS = 'http://127.0.0.1:18130';
const OUT = 'C:/Users/l.gross/AppData/Local/Temp/claude/c--git-owncloud-online/74bdd78e-0fd9-4c96-938b-7ebce28885c6/scratchpad/';

(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 1200 } });
	s.setDefaultTimeout(60000);
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin');
	await s.fill('#password', 'Redesign-2026!');
	await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');
	await s.goto(BASIS + '/index.php/settings/admin?sectionid=authentication', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3000);
	const vorher = await s.evaluate(() => {
		const el = document.querySelector('#oauth2 table button.icon-delete');
		const st = getComputedStyle(el);
		const r = el.getBoundingClientRect();
		return { bi: st.backgroundImage, w: Math.round(r.width), h: Math.round(r.height) };
	});
	const treffer = await s.evaluate(() => {
		let n = 0;
		for (const bl of [...document.styleSheets]) {
			let regeln;
			try { regeln = bl.cssRules; } catch (e) { continue; }
			for (const r of [...regeln]) {
				if (!r.selectorText || !r.style) { continue; }
				if (/button:not\(\.primary\)/.test(r.selectorText) && r.style.background) {
					const ton = r.style.backgroundColor || r.style.background;
					r.style.removeProperty('background');
					r.style.setProperty('background-color', ton);
					n++;
				}
			}
		}
		return n;
	});
	const nachher = await s.evaluate(() => {
		const el = document.querySelector('#oauth2 table button.icon-delete');
		const st = getComputedStyle(el);
		const r = el.getBoundingClientRect();
		return { bi: st.backgroundImage.slice(0, 60), bc: st.backgroundColor, w: Math.round(r.width), h: Math.round(r.height) };
	});
	console.log('geänderte Regeln: ' + treffer);
	console.log('vorher : ' + JSON.stringify(vorher));
	console.log('nachher: ' + JSON.stringify(nachher));
	const el = await s.$('#oauth2');
	if (el) { await el.screenshot({ path: OUT + 'd-oauth2-loeschknopf-neu.png' }); }
	await b.close();
})();
