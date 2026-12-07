'use strict';
/** Wegwerf: misst die Speichern-Zeile im WND-Panel mit dem Kandidaten. */
const { chromium } = require('playwright');
const fs = require('fs');
const BASIS = 'http://127.0.0.1:18130';
const OUT = 'C:/Users/l.gross/AppData/Local/Temp/claude/c--git-owncloud-online/74bdd78e-0fd9-4c96-938b-7ebce28885c6/scratchpad/';
const CSS = fs.readFileSync(OUT + 'kandidat.css', 'utf8');
const EXTRA = process.argv[2] ? fs.readFileSync(OUT + process.argv[2], 'utf8') : '';

(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 1200 } });
	s.setDefaultTimeout(60000);
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin');
	await s.fill('#password', 'Redesign-2026!');
	await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');
	await s.goto(BASIS + '/index.php/settings/admin?sectionid=storage', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3000);
	await s.addStyleTag({ content: CSS });
	if (EXTRA) { await s.addStyleTag({ content: EXTRA }); }
	await s.waitForTimeout(400);
	console.log(JSON.stringify(await s.evaluate(() => {
		const sec = document.getElementById('wnd-custom-settings');
		return [...sec.querySelectorAll(':scope > *')].map((e) => {
			const r = e.getBoundingClientRect();
			const st = getComputedStyle(e);
			return { tag: e.tagName, kl: e.className.slice(0, 34), t: e.textContent.trim().replace(/\s+/g, ' ').slice(0, 22),
				y: Math.round(r.top), h: Math.round(r.height), mt: st.marginTop, mb: st.marginBottom, bt: st.borderTopWidth };
		});
	}), null, 1));
	const el = await s.$('#wnd-custom-settings');
	if (el) { await el.screenshot({ path: OUT + 'c-wnd-speicher-neu2.png' }); }
	await b.close();
})();
