'use strict';
/** Wegwerf: welche Regel färbt die LDAP-Reiterlinks? */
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
	await s.goto(BASIS + '/index.php/settings/admin?sectionid=authentication', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3000);
	const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
	for (const sel of ["#ldapSettings .header ul li a", "#oauth2 table button.icon-delete", "#ldapSettings .header ul", "#ldapSettings .header ul li"]) {
		const q = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: sel });
		if (!q.nodeId) { console.log('--- ' + sel + ' NICHT GEFUNDEN'); continue; }
		const m = await cdp.send('CSS.getMatchedStylesForNode', { nodeId: q.nodeId });
		console.log('=== ' + sel);
		(m.matchedCSSRules || []).forEach((r) => {
			const props = (r.rule.style.cssProperties || []).filter((p) => /^(color|background|background-image|background-color|text-decoration|display|margin|padding|border)/.test(p.name) && p.value);
			if (props.length) { console.log('  ' + r.rule.selectorList.text + '  {' + props.map((p) => p.name + ':' + p.value).join('; ') + '}'); }
		});
	}
	await b.close();
})();
