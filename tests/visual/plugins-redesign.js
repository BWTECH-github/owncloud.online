const { chromium } = require('playwright');
const BASIS = process.env.OC_BASIS || 'http://127.0.0.1:18130';
const AUS = process.env.AUS || '.';
let fehler = 0;
const pruefe = (n, ok, i) => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (i !== undefined ? '  ' + JSON.stringify(i).slice(0, 250) : '')); if (!ok) fehler++; };
(async () => {
	const browser = await chromium.launch({ headless: true });
	const seite = await browser.newPage({ viewport: { width: 1500, height: 950 } });
	seite.setDefaultTimeout(30000);
	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', 'admin'); await seite.fill('#password', process.env.OC_PASSWORD); await seite.click('#submit');
	await seite.waitForSelector('#oco-sidebar');
	// Custom Groups
	await seite.goto(BASIS + '/index.php/settings/personal?sectionid=customgroups', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('.section[id=customgroups]', { timeout: 20000 }).catch(() => {});
	await seite.waitForTimeout(2000);
	// Ohne Gruppe kann das Panel nicht geprueft werden - dann eine anlegen.
	if (!(await seite.locator('.section[id=customgroups] .group-list tr.group').count())) {
		const neu = seite.locator('.section[id=customgroups] input[type=text]').first();
		if (await neu.count()) { await neu.fill('Testgruppe'); await neu.press('Enter'); await seite.waitForTimeout(2500); }
	}
	const gruppe = seite.locator('.section[id=customgroups] .group-list tr.group .group-display-name').first();
	if (await gruppe.count()) {
		await gruppe.click(); await seite.waitForTimeout(1500);
		const cg = await seite.evaluate(() => {
			const karte = document.querySelector('.section[id=customgroups]');
			const panel = document.querySelector('#app-content .section #app-sidebar');
			const k = karte.getBoundingClientRect(); const p = panel ? panel.getBoundingClientRect() : null;
			return { karteBreite: Math.round(k.width), panel: p ? { x: Math.round(p.x), w: Math.round(p.width), pos: getComputedStyle(panel).position } : null, contentDisplay: getComputedStyle(document.querySelector('#app-content')).display };
		});
		pruefe('Custom Groups: Panel innen, Karte behaelt Breite', cg.karteBreite > 700 && cg.panel && cg.panel.pos === 'static', cg);
		// Benutzerliste beim Hineinklicken
		const feld = seite.locator('.member-input-field, input.member-input-field').first();
		if (await feld.count()) {
			await feld.click(); await seite.waitForTimeout(1500);
			const treffer = await seite.evaluate(() => [...document.querySelectorAll('ul.ui-autocomplete li')].filter((l) => l.offsetParent !== null).length);
			pruefe('Custom Groups: Benutzerliste oeffnet beim Hineinklicken', treffer > 0, { treffer });
		} else { pruefe('Custom Groups: Mitgliederfeld vorhanden', false); }
		await seite.screenshot({ path: AUS + '/plugin-customgroups.png' });
	} else { pruefe('Custom Groups: Gruppe vorhanden', false, 'keine Gruppe'); }
	// Guests
	await seite.goto(BASIS + '/index.php/settings/admin?sectionid=sharing', { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(1800);
	const g = await seite.evaluate(() => {
		const l = document.querySelector('#guests label[for=guestGroup]'); const f = document.querySelector('#guestGroup');
		if (!l || !f) return null;
		return { luecke: Math.round((f.getBoundingClientRect().x - l.getBoundingClientRect().right) * 100) / 100 };
	});
	pruefe('Guests: Abstand zwischen Beschriftung und Feld', !!(g && g.luecke >= 7), g);
	// AI Documents
	await seite.goto(BASIS + '/index.php/settings/admin?sectionid=additional', { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(2500);
	const ai = await seite.evaluate(() => {
		const karten = [...document.querySelectorAll('#ai-documents-admin .ai-doc-card')];
		return karten.map((k) => ({ titel: (k.querySelector('h3') || {}).textContent, knopf: !!k.querySelector('.ai-doc-save-settings'), felder: k.querySelectorAll('.ai-doc-setting').length, msg: !!k.querySelector('span.msg') }));
	});
	// Nur Kaesten MIT Feldern brauchen einen Speichern-Knopf.
	const mitFeldern = ai.filter((k) => k.felder > 0);
	pruefe('AI Documents: jeder Kasten mit Feldern hat eigenen Speichern-Knopf', mitFeldern.length >= 2 && mitFeldern.every((k) => k.knopf && k.msg), mitFeldern);
	await seite.screenshot({ path: AUS + '/plugin-aidocs.png' });
	await browser.close();
	console.log(fehler === 0 ? 'ALLES PASS' : fehler + ' FEHLER');
})().catch((e) => { console.error('FEHLER', e.message); process.exit(1); });
