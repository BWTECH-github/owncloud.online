'use strict';
/** Wegwerf: Detailmessung Authentifizierung / Speicher / Arbeitsabläufe. */
const { chromium } = require('playwright');
const BASIS = 'http://127.0.0.1:18130';
const OUT = 'C:/Users/l.gross/AppData/Local/Temp/claude/c--git-owncloud-online/74bdd78e-0fd9-4c96-938b-7ebce28885c6/scratchpad/';
const ZIEL = process.argv[2] || 'authentication';

(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 1200 } });
	s.setDefaultTimeout(60000);
	const fehler = [];
	s.on('pageerror', (e) => fehler.push('PAGEERROR ' + e.message.slice(0, 200)));
	s.on('console', (m) => { if (m.type() === 'error') { fehler.push('CONSOLE ' + m.text().slice(0, 200)); } });
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', 'Redesign-2026!'); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');
	await s.goto(BASIS + '/index.php/settings/admin?sectionid=' + ZIEL, { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(4000);

	const d = await s.evaluate(() => {
		const r = {};
		const inhalt = document.getElementById('app-content');
		r.appContentKlasse = inhalt.className;
		const sc = getComputedStyle(inhalt);
		r.appContent = { display: sc.display, gap: sc.gap, gtc: sc.gridTemplateColumns, pad: sc.padding };

		// Hüllen-DIVs des Controllers
		r.huellen = [...inhalt.children].map((e) => {
			const st = getComputedStyle(e); const b = e.getBoundingClientRect();
			return { tag: e.tagName, id: e.id, kl: e.className, disp: st.display, mt: st.marginTop, mb: st.marginBottom, y: Math.round(b.top), h: Math.round(b.height) };
		});

		// LDAP-Reiterleiste
		const tabs = document.querySelector('.ldapSettingsTabs, #ldapSettings, .ldapWizardControls');
		if (tabs) {
			r.tabsGefunden = tabs.className + '#' + tabs.id;
		}
		const ul = [...document.querySelectorAll('ul')].find((u) => u.querySelector("a[href*='ldapSettings-'], a[href^='#ldapSettings']"));
		if (ul) {
			const st = getComputedStyle(ul);
			r.ldapUl = { kl: ul.className, id: ul.id, parentKl: ul.parentElement.className, parentId: ul.parentElement.id, disp: st.display, ls: st.listStyleType, pl: st.paddingLeft, borderBottom: st.borderBottom };
			r.ldapLi = [...ul.children].map((li) => { const a = li.querySelector('a'); const cs = getComputedStyle(a || li); return { kl: li.className, t: (a || li).textContent.trim().slice(0, 20), href: a ? a.getAttribute('href') : null, color: cs.color, deco: cs.textDecorationLine, disp: getComputedStyle(li).display }; });
		}
		// Panels
		r.ldapPanels = [...document.querySelectorAll("[id^='ldapSettings-']")].map((e) => ({ id: e.id, disp: getComputedStyle(e).display, h: Math.round(e.getBoundingClientRect().height) }));
		r.jqUi = typeof window.jQuery !== 'undefined' && typeof window.jQuery.fn.tabs === 'function';

		// OAuth2-Tabelle
		const t = document.querySelector('#oauth2 table');
		if (t) {
			r.oauth2 = { th: [...t.querySelectorAll('th')].map((x) => x.textContent.trim()) };
			r.oauth2Zellen = [...t.querySelectorAll('tbody tr')].slice(0, 3).map((tr) => [...tr.children].map((td) => {
				const st = getComputedStyle(td);
				const kind = td.firstElementChild;
				return { txt: td.textContent.trim().slice(0, 24), kl: td.className, kind: kind ? kind.tagName + '.' + kind.className + '[' + (kind.type || '') + ']' : null,
					kindMasse: kind ? (() => { const kb = kind.getBoundingClientRect(); const ks = getComputedStyle(kind); return { w: Math.round(kb.width), h: Math.round(kb.height), radius: ks.borderRadius, bg: ks.backgroundColor, shadow: ks.boxShadow.slice(0, 40), app: ks.appearance, title: kind.title || kind.getAttribute('aria-label') || null }; })() : null };
			}));
		}
		// Tabellen allgemein
		r.tabellen = [...inhalt.querySelectorAll('table')].map((x) => { const st = getComputedStyle(x); const bb = x.getBoundingClientRect(); return { kl: x.className, id: x.id, y: Math.round(bb.top), h: Math.round(bb.height), mt: st.marginTop, mb: st.marginBottom, parent: x.parentElement.tagName + '#' + x.parentElement.id + '.' + x.parentElement.className }; });

		// Submit-Knöpfe: welchem Abschnitt gehören sie?
		r.knoepfe = [...inhalt.querySelectorAll("input[type='submit'], button")].slice(0, 20).map((x) => {
			const bb = x.getBoundingClientRect(); const st = getComputedStyle(x);
			const sec = x.closest('.section');
			return { txt: (x.value || x.textContent).trim().slice(0, 24), y: Math.round(bb.top), x: Math.round(bb.left), mt: st.marginTop, sec: sec ? (sec.id || sec.className) : null,
				vor: x.previousElementSibling ? x.previousElementSibling.tagName + '.' + x.previousElementSibling.className : null };
		});

		// p + folgendes Bedienelement: Abstand messen
		r.pAbstand = [];
		[...inhalt.querySelectorAll('.section p, .section h2, .section label')].forEach((p) => {
			const n = p.nextElementSibling;
			if (!n) { return; }
			if (!/^(INPUT|SELECT|TEXTAREA|BUTTON|UL|OL|TABLE|DIV|FIELDSET)$/.test(n.tagName)) { return; }
			const pb = p.getBoundingClientRect(); const nb = n.getBoundingClientRect();
			if (pb.height === 0 || nb.height === 0) { return; }
			r.pAbstand.push({ p: p.tagName + '.' + p.className, txt: p.textContent.trim().replace(/\s+/g, ' ').slice(0, 30), n: n.tagName + '.' + n.className,
				luecke: Math.round(nb.top - pb.bottom), pMb: getComputedStyle(p).marginBottom, nMt: getComputedStyle(n).marginTop });
		});
		r.pAbstand = r.pAbstand.slice(0, 25);
		return r;
	});
	console.log(JSON.stringify({ fehler: fehler.slice(0, 12), ...d }, null, 1));
	await s.screenshot({ path: OUT + 'detail-' + ZIEL + '.png', fullPage: true });
	await b.close();
})();
