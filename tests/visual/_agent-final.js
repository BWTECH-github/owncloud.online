'use strict';
/** Wegwerf: Restmasse für den Bericht. */
const { chromium } = require('playwright');
const BASIS = 'http://127.0.0.1:18130';
(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 1200 } });
	s.setDefaultTimeout(60000);
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', 'Redesign-2026!'); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');

	// --- Sicherheit: password_policy Fluss
	await s.goto(BASIS + '/index.php/settings/admin?sectionid=security', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(2500);
	console.log('== password_policy Fluss');
	console.log(JSON.stringify(await s.evaluate(() => {
		const f = document.getElementById('password_policy');
		const kinder = [...f.children].map((e) => { const r = e.getBoundingClientRect(); const st = getComputedStyle(e);
			return { tag: e.tagName, kl: e.className, t: e.textContent.trim().replace(/\s+/g, ' ').slice(0, 32), y: Math.round(r.top), h: Math.round(r.height), mt: st.marginTop, mb: st.marginBottom }; });
		const l = [];
		for (let i = 1; i < kinder.length; i++) { if (kinder[i].h && kinder[i - 1].h) { l.push(kinder[i - 1].t.slice(0, 16) + ' -> ' + kinder[i].t.slice(0, 16) + ' = ' + (kinder[i].y - kinder[i - 1].y - kinder[i - 1].h) + 'px'); } }
		// Zahlenfeld: sichtbarer Inhaltskasten
		const n = f.querySelector("input[name='spv_min_chars_value']");
		const st = getComputedStyle(n);
		const inhalt = n.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight);
		// Textfeld der Sonderzeichenzeile
		const tx = document.getElementById('spv_def_special_chars_value');
		const tr = tx.getBoundingClientRect();
		const li = tx.closest('li').getBoundingClientRect();
		return { kinder, luecken: l, zahlfeldInhaltPx: inhalt, sonderzeichenFeld: { x: Math.round(tr.left), y: Math.round(tr.top), w: Math.round(tr.width), liY: Math.round(li.top), liX: Math.round(li.left) } };
	}), null, 1));

	// --- Speicher: WND Aktionszeile
	await s.goto(BASIS + '/index.php/settings/admin?sectionid=storage', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(2500);
	console.log('== WND');
	console.log(JSON.stringify(await s.evaluate(() => {
		const sec = document.getElementById('wnd-custom-settings');
		const bloecke = [...sec.querySelectorAll(':scope > .wnd-settings-section, :scope > .wnd-settings-actions')].map((e) => { const r = e.getBoundingClientRect(); const st = getComputedStyle(e);
			return { kl: e.className, t: e.textContent.trim().replace(/\s+/g, ' ').slice(0, 28), y: Math.round(r.top), h: Math.round(r.height), mt: st.marginTop, mb: st.marginBottom, bg: st.backgroundColor, pad: st.padding }; });
		const cb = document.getElementById('wnd-logging-enabled');
		const lab = document.querySelector("label[for='wnd-logging-enabled']");
		const vor = getComputedStyle(lab, '::before');
		const lr = lab.getBoundingClientRect();
		return { bloecke, kasten: { vorW: vor.width, vorMr: vor.marginRight, labX: Math.round(lr.left), labDisp: getComputedStyle(lab).display, labGap: getComputedStyle(lab).gap } };
	}), null, 1));

	// --- Authentifizierung: oauth2-Formular Kästchen
	await s.goto(BASIS + '/index.php/settings/admin?sectionid=authentication', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3000);
	console.log('== oauth2 Formular');
	console.log(JSON.stringify(await s.evaluate(() => {
		const lab = document.querySelector("label[for='allow_subdomains']");
		const v = getComputedStyle(lab, '::before'); const r = lab.getBoundingClientRect();
		const lab2 = document.querySelector("label[for='trusted']"); const r2 = lab2.getBoundingClientRect();
		const f = document.getElementById('oauth2-new-client'); const fr = f.getBoundingClientRect(); const fs = getComputedStyle(f);
		return { vorW: v.width, vorMr: v.marginRight, labDisp: getComputedStyle(lab).display, labX: Math.round(r.left), labW: Math.round(r.width),
			abstandZwischenLabels: Math.round(r2.left - (r.left + r.width)), formDisp: fs.display, formGap: fs.gap, formY: Math.round(fr.top) };
	}), null, 1));
	await b.close();
})();
