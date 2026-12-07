'use strict';
/** Wegwerf: misst Abstände/Formatierung in der Administration. */
const { chromium } = require('playwright');
const BASIS = 'http://127.0.0.1:18130';
const OUT = 'C:/Users/l.gross/AppData/Local/Temp/claude/c--git-owncloud-online/74bdd78e-0fd9-4c96-938b-7ebce28885c6/scratchpad/';
const ZIEL = process.argv[2] || 'security';

(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 1200 } });
	s.setDefaultTimeout(60000);
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', 'Redesign-2026!'); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');
	await s.goto(BASIS + '/index.php/settings/admin?sectionid=' + ZIEL, { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3000);

	const daten = await s.evaluate(() => {
		const px = (v) => Math.round(parseFloat(v) * 10) / 10;
		const inhalt = document.getElementById('app-content');
		const raus = {};

		// 1) Alle .section-Karten mit Abständen
		raus.sections = [...inhalt.querySelectorAll('.section')].map((e) => {
			const st = getComputedStyle(e); const r = e.getBoundingClientRect();
			const h2 = e.querySelector('h2');
			return {
				id: e.id || '(ohne)', klassen: e.className,
				titel: h2 ? h2.textContent.trim().slice(0, 50) : '(kein h2)',
				y: Math.round(r.top), h: Math.round(r.height), w: Math.round(r.width),
				mt: st.marginTop, mb: st.marginBottom, pad: st.padding,
				bg: st.backgroundColor, border: st.borderTopWidth + ' ' + st.borderTopColor,
				radius: st.borderRadius, box: st.boxShadow.slice(0, 40),
			};
		});

		// 2) Alle Zahlenfelder
		raus.zahlen = [...inhalt.querySelectorAll("input[type='number']")].map((e) => {
			const st = getComputedStyle(e); const r = e.getBoundingClientRect();
			return {
				name: e.name, wert: e.value, w: px(r.width), h: px(r.height),
				inhaltW: px(st.width), pad: st.padding, border: st.borderLeftWidth,
				box: st.boxSizing, color: st.color, fs: st.fontSize, bg: st.backgroundColor,
				scrollW: e.scrollWidth, clientW: e.clientWidth,
			};
		});

		// 3) Textfelder in Abschnitten
		raus.texte = [...inhalt.querySelectorAll("input[type='text']")].slice(0, 12).map((e) => {
			const st = getComputedStyle(e); const r = e.getBoundingClientRect();
			return { id: e.id || e.name, w: px(r.width), h: px(r.height), x: Math.round(r.left), pad: st.padding, ml: st.marginLeft };
		});

		// 4) Kästchen + Folgetext (Abstand)
		raus.kaesten = [...inhalt.querySelectorAll("input[type='checkbox']")].slice(0, 30).map((e) => {
			const st = getComputedStyle(e); const r = e.getBoundingClientRect();
			const lab = e.closest('label') || (e.id && document.querySelector(`label[for='${e.id}']`)) || e.nextElementSibling;
			let vor = null;
			if (lab && lab.tagName === 'LABEL') {
				const sv = getComputedStyle(lab, '::before');
				vor = { w: sv.width, h: sv.height, ml: sv.marginLeft, mr: sv.marginRight, pos: sv.position, left: sv.left, content: sv.content };
			}
			return {
				name: e.name || e.id, klasse: e.className,
				x: Math.round(r.left), y: Math.round(r.top), w: px(r.width), h: px(r.height),
				mr: st.marginRight, ml: st.marginLeft, pos: st.position, app: st.appearance,
				labTag: lab ? lab.tagName : null, labKl: lab ? lab.className : null,
				labPl: lab ? getComputedStyle(lab).paddingLeft : null,
				labMl: lab ? getComputedStyle(lab).marginLeft : null,
				vor,
			};
		});

		// 5) li-Verschachtelung in password-policy
		const pp = document.getElementById('password-policy');
		if (pp) {
			raus.pp = [...pp.querySelectorAll('li')].map((li) => {
				const st = getComputedStyle(li); const r = li.getBoundingClientRect();
				return {
					kl: li.className, txt: li.textContent.trim().replace(/\s+/g, ' ').slice(0, 45),
					x: Math.round(r.left), ml: st.marginLeft, pl: st.paddingLeft, disp: st.display,
					kinder: [...li.children].map((c) => c.tagName + '.' + (c.className || '') + '@' + Math.round(c.getBoundingClientRect().left)),
				};
			});
			const ul = pp.querySelector('ul');
			if (ul) { const st = getComputedStyle(ul); raus.ppUl = { pl: st.paddingLeft, ml: st.marginLeft, ls: st.listStyleType, mt: st.marginTop, mb: st.marginBottom }; }
			const p0 = pp.querySelector('p');
			if (p0) { const st = getComputedStyle(p0); raus.ppP = { mt: st.marginTop, mb: st.marginBottom }; }
			const sub = pp.querySelector("input[type='submit']");
			if (sub) { const st = getComputedStyle(sub); const r = sub.getBoundingClientRect(); raus.ppSubmit = { y: Math.round(r.top), mt: st.marginTop, w: Math.round(r.width) }; }
		}

		// 6) h2 + p Abstände
		raus.h2p = [...inhalt.querySelectorAll('.section > h2')].slice(0, 12).map((h) => {
			const st = getComputedStyle(h); const n = h.nextElementSibling;
			return { t: h.textContent.trim().slice(0, 40), mt: st.marginTop, mb: st.marginBottom, fs: st.fontSize,
				next: n ? n.tagName + '.' + n.className : null, nextMt: n ? getComputedStyle(n).marginTop : null };
		});

		// 7) Reiter / Links ohne Format
		raus.links = [...inhalt.querySelectorAll('a')].slice(0, 40).map((a) => {
			const st = getComputedStyle(a); const r = a.getBoundingClientRect();
			return { t: a.textContent.trim().slice(0, 30), kl: a.className, color: st.color, deco: st.textDecorationLine,
				bg: st.backgroundColor, pad: st.padding, w: Math.round(r.width), h: Math.round(r.height), parent: a.parentElement.tagName + '.' + a.parentElement.className };
		}).filter((a) => a.t);

		// 8) Tabellen
		raus.tabellen = [...inhalt.querySelectorAll('table')].map((t) => {
			const st = getComputedStyle(t); const r = t.getBoundingClientRect();
			return { kl: t.className, id: t.id, y: Math.round(r.top), h: Math.round(r.height), mt: st.marginTop, mb: st.marginBottom, parent: t.parentElement.tagName + '.' + t.parentElement.className };
		});
		return raus;
	});
	console.log(JSON.stringify(daten, null, 1));
	await s.screenshot({ path: OUT + 'einst-' + ZIEL + '.png', fullPage: true });
	await b.close();
})();
