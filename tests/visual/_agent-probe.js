'use strict';
/** Wegwerf: prüft die Kandidatenregeln im Browser (kein Eingriff auf der Instanz). */
const { chromium } = require('playwright');
const fs = require('fs');
const BASIS = 'http://127.0.0.1:18130';
const OUT = 'C:/Users/l.gross/AppData/Local/Temp/claude/c--git-owncloud-online/74bdd78e-0fd9-4c96-938b-7ebce28885c6/scratchpad/';
const CSS = fs.readFileSync(OUT + 'kandidat.css', 'utf8');
const ZIELE = [
	['security', '#password-policy', 'a-passwortrichtlinien-neu'],
	['storage', '#wnd-custom-settings', 'c-wnd-speicher-neu'],
	['authentication', '#app-content', 'd-authentifizierung-neu'],
	['workflow', '#app-content', 'e-workflow-neu'],
	['sharing', '#app-content', 'z-teilen-neu'],
	['security', '#app-content', 'z-sicherheit-neu'],
	['general', '#app-content', 'z-allgemein-neu'],
	['apps', '#app-content', 'z-apps-neu'],
];

(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 1200 } });
	s.setDefaultTimeout(60000);
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin');
	await s.fill('#password', 'Redesign-2026!');
	await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');
	let letzt = '';
	for (const [ber, sel, name] of ZIELE) {
		if (letzt !== ber) {
			await s.goto(BASIS + '/index.php/settings/admin?sectionid=' + ber, { waitUntil: 'domcontentloaded' });
			await s.waitForTimeout(3000);
			await s.addStyleTag({ content: CSS });
			await s.waitForTimeout(600);
			letzt = ber;
		}
		const m = await s.evaluate(() => {
			const c = document.getElementById('app-content');
			const secs = [...c.querySelectorAll('.section')].filter((e) => e.getBoundingClientRect().height > 0);
			const l = [];
			for (let i = 1; i < secs.length; i++) {
				const p = secs[i - 1].getBoundingClientRect();
				const n = secs[i].getBoundingClientRect();
				if (Math.abs(n.left - p.left) < 4) { l.push(Math.round(n.top - p.bottom)); }
			}
			const z = c.querySelector("input[type='number']");
			const st = z ? getComputedStyle(z) : null;
			const del = document.querySelector('#oauth2 table button.icon-delete');
			return {
				luecken: l.slice(0, 8),
				zahl: z ? { w: Math.round(z.getBoundingClientRect().width), inhalt: z.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight) } : null,
				del: del ? { bgImage: getComputedStyle(del).backgroundImage.slice(0, 46), w: Math.round(del.getBoundingClientRect().width) } : null,
			};
		});
		console.log(name + ' -> ' + JSON.stringify(m));
		const el = await s.$(sel);
		if (el) {
			try { await el.screenshot({ path: OUT + name + '.png' }); } catch (e) { console.log('  Bild fehlgeschlagen: ' + e.message.slice(0, 60)); }
		}
	}
	await b.close();
})();
