'use strict';
/** Wegwerf: welche Regel färbt Links und die roten Beschriftungen? */
const { chromium } = require('playwright');
const BASIS = 'http://127.0.0.1:18130';
(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 1000 } });
	s.setDefaultTimeout(60000);
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', 'Redesign-2026!'); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');
	const cdp = await s.context().newCDPSession(s);
	await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
	await s.goto(BASIS + '/index.php/settings/admin?sectionid=security', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(2500);
	// rote Beschriftungen in password-policy
	const info = await s.evaluate(() => {
		const li = [...document.querySelectorAll('#password-policy li')];
		return li.map((x) => {
			const lab = x.querySelector('label'); const sp = x.querySelector('span');
			return { t: x.textContent.trim().replace(/\s+/g, ' ').slice(0, 40),
				labColor: lab ? getComputedStyle(lab).color : null,
				spanColor: sp ? getComputedStyle(sp).color : null,
				labFs: lab ? getComputedStyle(lab).fontSize : null,
				spanFs: sp ? getComputedStyle(sp).fontSize : null };
		});
	});
	console.log(JSON.stringify(info, null, 1));
	// Welche Regeln treffen ein rotes span?
	const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: false });
	const q = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#password-policy li:last-child span' });
	if (q.nodeId) {
		const m = await cdp.send('CSS.getMatchedStylesForNode', { nodeId: q.nodeId });
		(m.matchedCSSRules || []).forEach((r) => {
			const hat = (r.rule.style.cssProperties || []).find((p) => p.name === 'color');
			if (hat) { console.log('REGEL', r.rule.selectorList.text, '=>', hat.value, '@', (r.rule.origin || '') + ' ' + ((r.rule.style.styleSheetId && m.cssKeyframesRules) ? '' : '')); }
		});
		(m.inherited || []).forEach((inh) => {
			(inh.matchedCSSRules || []).forEach((r) => {
				const hat = (r.rule.style.cssProperties || []).find((p) => p.name === 'color');
				if (hat) { console.log('GEERBT', r.rule.selectorList.text, '=>', hat.value); }
			});
		});
	}
	await b.close();
})();
