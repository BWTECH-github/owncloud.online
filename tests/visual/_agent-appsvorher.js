'use strict';
/** Wegwerf: Apps-Liste ohne Kandidat, zum Vergleich. */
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
	await s.goto(BASIS + '/index.php/settings/admin?sectionid=apps', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3500);
	console.log(JSON.stringify(await s.evaluate(() => {
		const z = document.querySelector('.oco-app-zeile');
		return [...z.children].map((e) => {
			const st = getComputedStyle(e);
			const r = e.getBoundingClientRect();
			return { tag: e.tagName, kl: e.className.slice(0, 30), h: Math.round(r.height), mt: st.marginTop, mb: st.marginBottom };
		});
	}), null, 1));
	const el = await s.$('#app-content');
	if (el) { await el.screenshot({ path: OUT + 'z-apps-vorher.png' }); }
	await b.close();
})();
