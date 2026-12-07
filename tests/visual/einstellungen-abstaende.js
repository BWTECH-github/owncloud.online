const { chromium } = require('playwright');
const BASIS = process.env.OC_BASIS || 'http://127.0.0.1:18130';
const AUS = process.env.AUS || '.';
let fehler = 0;
const pruefe = (n, ok, i) => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (i !== undefined ? '  ' + JSON.stringify(i).slice(0, 220) : '')); if (!ok) fehler++; };
(async () => {
	const browser = await chromium.launch({ headless: true });
	const seite = await browser.newPage({ viewport: { width: 1440, height: 1200 } });
	seite.setDefaultTimeout(30000);
	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', 'admin'); await seite.fill('#password', process.env.OC_PASSWORD); await seite.click('#submit');
	await seite.waitForSelector('#oco-sidebar');
	const luecken = async (bereich) => {
		await seite.goto(BASIS + '/index.php/settings/admin?sectionid=' + bereich, { waitUntil: 'domcontentloaded' });
		await seite.waitForTimeout(2200);
		return seite.evaluate(() => {
			const k = [...document.querySelectorAll('#app-content > .section, #app-content > div > .section')].filter((e) => e.offsetParent !== null);
			const l = [];
			for (let i = 1; i < k.length; i++) { const a = k[i - 1].getBoundingClientRect(); const b = k[i].getBoundingClientRect(); if (Math.abs(a.x - b.x) < 5) l.push(Math.round(b.y - a.bottom)); }
			return l;
		});
	};
	for (const b of ['authentication', 'workflow', 'security']) {
		const l = await luecken(b);
		pruefe('Kartenabstand ' + b, l.length === 0 || l.every((x) => x >= 18), l);
	}
	// Textrhythmus + Passwortfelder + OAuth-Knopf
	await seite.goto(BASIS + '/index.php/settings/admin?sectionid=security', { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(2500);
	const s = await seite.evaluate(() => {
		const pp = document.querySelector('#password-policy');
		const erste = pp ? pp.querySelector('input[type=number]') : null;
		const p = pp ? pp.closest('.section').querySelector('p') : null;
		const ul = pp && pp.tagName === 'UL' ? pp : (pp ? pp.querySelector('ul') : null);
		const zeilen = pp ? [...pp.querySelectorAll('li')].map((li) => Math.round(li.getBoundingClientRect().x)) : [];
		return {
			zahlenfeld: erste ? { w: Math.round(erste.getBoundingClientRect().width), inhalt: erste.clientWidth - 16, wert: erste.value } : null,
			textAbstand: p && ul ? Math.round(ul.getBoundingClientRect().y - p.getBoundingClientRect().bottom) : null,
			spuren: [...new Set(zeilen)].length,
		};
	});
	pruefe('Passwortrichtlinien: Zahlenfeld breit genug', !!(s.zahlenfeld && s.zahlenfeld.w >= 55 && s.zahlenfeld.inhalt >= 30), s.zahlenfeld);
	pruefe('Passwortrichtlinien: Zeilen auf gemeinsamer Spur', s.spuren !== null && s.spuren <= 2, { spuren: s.spuren });
	await seite.screenshot({ path: AUS + '/einstellungen-sicherheit.png' });
	await seite.goto(BASIS + '/index.php/settings/admin?sectionid=authentication', { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(2500);
	const o = await seite.evaluate(() => {
		const k = document.querySelector('#app-content button[class*="icon-delete"], #app-content .icon-delete');
		const ldap = [...document.querySelectorAll('#ldapSettings .header ul a, #ldapSettings a')].slice(0, 3).map((a) => getComputedStyle(a).color);
		return { loeschknopf: k ? { bild: getComputedStyle(k).backgroundImage.slice(0, 50), w: Math.round(k.getBoundingClientRect().width), h: Math.round(k.getBoundingClientRect().height) } : null, ldapFarben: ldap };
	});
	pruefe('OAuth2: Loeschknopf zeigt sein Symbol', !!(o.loeschknopf && o.loeschknopf.bild !== 'none' && Math.abs(o.loeschknopf.w - o.loeschknopf.h) <= 4), o.loeschknopf);
	pruefe('LDAP-Verweise nicht mehr rot', o.ldapFarben.length === 0 || o.ldapFarben.every((c) => !/229, 0, 0/.test(c)), o.ldapFarben);
	await seite.screenshot({ path: AUS + '/einstellungen-auth.png' });
	await browser.close();
	console.log(fehler === 0 ? 'ALLES PASS' : fehler + ' FEHLER');
})().catch((e) => { console.error('FEHLER', e.message); process.exit(1); });
