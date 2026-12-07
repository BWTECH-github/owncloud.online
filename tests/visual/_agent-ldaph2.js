'use strict';
const { chromium } = require('playwright');
const BASIS = 'http://127.0.0.1:18130';
(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 900 } });
	s.setDefaultTimeout(60000);
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', 'Redesign-2026!'); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');
	await s.goto(BASIS + '/index.php/settings/admin?sectionid=authentication', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3000);
	console.log(JSON.stringify(await s.evaluate(() => {
		const h = document.querySelector('#ldapSettings .header h2');
		const st = getComputedStyle(h);
		const v = document.querySelector('#oauth2 h2');
		const sv = getComputedStyle(v);
		return { ldap: { fs: st.fontSize, fw: st.fontWeight, color: st.color, mb: st.marginBottom, ff: st.fontFamily.slice(0, 24) },
			oauth2: { fs: sv.fontSize, fw: sv.fontWeight, color: sv.color, mb: sv.marginBottom } };
	}), null, 1));
	await b.close();
})();
