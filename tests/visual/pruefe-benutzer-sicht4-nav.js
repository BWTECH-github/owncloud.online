/**
 * Punkt [8], Feinmessung: was macht #app-navigation höher als sein Fenster?
 * Misst jedes direkte Kind samt Rand/Polster und die Gruppenliste im Detail.
 *
 * Aufruf: OC_PASSWORD=... node tests/visual/pruefe-benutzer-sicht4-nav.js
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt.');
	process.exit(2);
}

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const seite = await kontext.newPage();
	seite.setDefaultTimeout(180000);

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded', timeout: 120000 });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 120000 }),
		seite.click('#submit'),
	]);
	await seite.goto(BASIS + '/index.php/settings/users', { waitUntil: 'domcontentloaded', timeout: 120000 });
	await seite.waitForSelector('#usergrouplist', { timeout: 120000 });

	const befund = await seite.evaluate(() => {
		const nav = document.getElementById('app-navigation');
		const mess = (el) => {
			const s = getComputedStyle(el);
			const b = el.getBoundingClientRect();
			return {
				wer: el.id || el.className.split(' ')[0] || el.tagName,
				h: Math.round(b.height),
				top: Math.round(b.top),
				bottom: Math.round(b.bottom),
				position: s.position,
				marginTop: s.marginTop, marginBottom: s.marginBottom,
				paddingTop: s.paddingTop, paddingBottom: s.paddingBottom,
				minHeight: s.minHeight, height: s.height === b.height + 'px' ? 'auto?' : s.height,
				boxSizing: s.boxSizing
			};
		};
		const kinder = Array.from(nav.children).map(mess);
		const liste = document.getElementById('usergrouplist');
		const listeMess = mess(liste);
		const eintraege = Array.from(liste.children).map((li) => ({
			wer: li.id || li.getAttribute('data-gid') || li.tagName,
			h: Math.round(li.getBoundingClientRect().height),
			display: getComputedStyle(li).display
		}));
		const navS = getComputedStyle(nav);
		return {
			nav: { scrollHeight: nav.scrollHeight, clientHeight: nav.clientHeight,
				paddingTop: navS.paddingTop, paddingBottom: navS.paddingBottom },
			kinder,
			liste: listeMess,
			eintraege
		};
	});

	console.log(JSON.stringify(befund, null, 2));
	await browser.close();
})().catch((e) => { console.error(e); process.exit(2); });
