'use strict';
/** Wegwerf: misst Symbolknöpfe und Hintergrundbilder. */
const { chromium } = require('playwright');
const BASIS = 'http://127.0.0.1:18130';
const OUT = 'C:/Users/l.gross/AppData/Local/Temp/claude/c--git-owncloud-online/74bdd78e-0fd9-4c96-938b-7ebce28885c6/scratchpad/';
(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 1200 } });
	s.setDefaultTimeout(60000);
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', 'Redesign-2026!'); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');
	await s.goto(BASIS + '/index.php/settings/admin?sectionid=authentication', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3500);
	const d = await s.evaluate(() => {
		const out = {};
		const bt = document.querySelector('#oauth2 table button.icon-delete');
		if (bt) {
			const st = getComputedStyle(bt); const r = bt.getBoundingClientRect();
			out.loeschKnopf = { w: r.width, h: r.height, x: Math.round(r.left), bgImage: st.backgroundImage, bgColor: st.backgroundColor,
				radius: st.borderRadius, border: st.border, minH: st.minHeight, pad: st.padding, opacity: st.opacity, disp: st.display };
		}
		const t = document.querySelector('#oauth2 table');
		if (t) { const r = t.getBoundingClientRect(); const st = getComputedStyle(t); out.tabelle = { w: r.width, scrollW: t.scrollWidth, clientW: t.clientWidth, disp: st.display, overflow: st.overflowX }; }
		// welche Regel gewinnt für das Hintergrundbild?
		const th = [...document.querySelectorAll('#oauth2 table th')].map((x) => ({ t: x.textContent.trim(), x: Math.round(x.getBoundingClientRect().left), w: Math.round(x.getBoundingClientRect().width) }));
		out.spalten = th;
		// h3 in oauth2
		out.h3 = [...document.querySelectorAll('#oauth2 h3')].map((x) => { const st = getComputedStyle(x); return { t: x.textContent.trim(), fs: st.fontSize, fw: st.fontWeight, mt: st.marginTop, mb: st.marginBottom, color: st.color }; });
		// 2fa TOTP section: Kästchen + Folgetext
		const sec = document.getElementById('twofactor-totp-admin');
		if (sec) {
			out.totp = [...sec.querySelectorAll('input, label, p, h2, table')].slice(0, 14).map((x) => { const st = getComputedStyle(x); const r = x.getBoundingClientRect(); return { tag: x.tagName, typ: x.type || '', kl: x.className, txt: x.textContent.trim().slice(0, 25), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), mr: st.marginRight, mb: st.marginBottom }; });
		}
		return out;
	});
	console.log(JSON.stringify(d, null, 1));
	const el = await s.$('#oauth2');
	if (el) { await el.screenshot({ path: OUT + 'oauth2-karte.png' }); }
	await b.close();
})();
