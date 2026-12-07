'use strict';
/** Wegwerf: warum sind die letzten Zeilen der Passwortrichtlinien rot? */
const { chromium } = require('playwright');
const BASIS = 'http://127.0.0.1:18130';

(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 1200 } });
	s.setDefaultTimeout(60000);
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin');
	await s.fill('#password', 'Redesign-2026!');
	await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');
	await s.goto(BASIS + '/index.php/settings/admin?sectionid=security', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3000);
	console.log(JSON.stringify(await s.evaluate(() => {
		const uls = [...document.querySelectorAll('#password_policy > ul')];
		return uls.map((ul, i) => ({
			nr: i,
			ulColor: getComputedStyle(ul).color,
			zeilen: [...ul.querySelectorAll('li')].map((li) => {
				const lab = li.querySelector('label');
				const sp = li.querySelector('span');
				return {
					t: li.textContent.trim().replace(/\s+/g, ' ').slice(0, 34),
					liColor: getComputedStyle(li).color,
					labColor: lab ? getComputedStyle(lab).color : null,
					spColor: sp ? getComputedStyle(sp).color : null,
				};
			}),
		}));
	}), null, 1));
	const cdp = await s.context().newCDPSession(s);
	await cdp.send('DOM.enable');
	await cdp.send('CSS.enable');
	const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
	const q = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: "#password_policy ul:last-of-type li:last-child label" });
	if (q.nodeId) {
		const m = await cdp.send('CSS.getMatchedStylesForNode', { nodeId: q.nodeId });
		console.log('--- direkt treffende Farbregeln');
		(m.matchedCSSRules || []).forEach((r) => {
			const c = (r.rule.style.cssProperties || []).find((p) => p.name === 'color' && p.value);
			if (c) { console.log('  ' + r.rule.selectorList.text.slice(0, 100) + ' => ' + c.value); }
		});
		console.log('--- geerbt');
		(m.inherited || []).forEach((inh, i) => {
			(inh.matchedCSSRules || []).forEach((r) => {
				const c = (r.rule.style.cssProperties || []).find((p) => p.name === 'color' && p.value);
				if (c) { console.log('  Ebene ' + i + ': ' + r.rule.selectorList.text.slice(0, 90) + ' => ' + c.value); }
			});
		});
	}
	await b.close();
})();
