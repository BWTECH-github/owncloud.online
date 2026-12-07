'use strict';
/** Wegwerf: prüft den Kartenabstand über alle Bereiche. */
const { chromium } = require('playwright');
const BASIS = 'http://127.0.0.1:18130';
const BER = [['admin','apps'],['admin','general'],['admin','storage'],['admin','security'],['admin','theme-owncloudonline'],
	['admin','authentication'],['admin','openidconnect'],['admin','encryption'],['admin','workflow'],['admin','sharing'],
	['admin','help'],['admin','additional'],['personal','general'],['personal','security'],['personal','customgroups'],['personal','additional']];
(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 1000 } });
	s.setDefaultTimeout(60000);
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', 'Redesign-2026!'); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');
	for (const [a, id] of BER) {
		await s.goto(`${BASIS}/index.php/settings/${a}?sectionid=${id}`, { waitUntil: 'domcontentloaded' });
		await s.waitForTimeout(2000);
		const m = await s.evaluate(() => {
			const c = document.getElementById('app-content');
			const st = getComputedStyle(c);
			const secs = [...c.querySelectorAll('.section')].filter((e) => e.getBoundingClientRect().height > 0);
			const luecken = [];
			for (let i = 1; i < secs.length; i++) {
				const p = secs[i - 1].getBoundingClientRect(); const n = secs[i].getBoundingClientRect();
				if (Math.abs(n.left - p.left) < 4) { luecken.push(Math.round(n.top - p.bottom)); }
			}
			return { disp: st.display, karten: secs.length, mb: secs.length ? getComputedStyle(secs[0]).marginBottom : '-', luecken };
		});
		console.log(`${a}/${id}\t${m.disp}\tKarten ${m.karten}\tmb ${m.mb}\tLücken ${JSON.stringify(m.luecken)}`);
	}
	await b.close();
})();
