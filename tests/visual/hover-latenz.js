/**
 * Hover-Latenz (Event Timing API): wie lange braucht die sichtbare Reaktion
 * auf pointerover/pointerout? Redesign gegen Core, sichtbarer Browser.
 *
 * Massstab: max 32 ms wie der Core. Am 08.09.2026 lag das Redesign bei 48-72 ms,
 * Ursache waren CSS-Uebergaenge (transition) auf :hover-Rueckmeldungen - siehe
 * Kommentar zu --oco-motion-base in core/css/owncloud-tokens.css. Wer wieder
 * einen Uebergang auf Hover setzt, sieht es hier.
 *
 *   OC_PASSWORD=... OC_CORE_PASSWORD=... node tests/visual/hover-latenz.js
 *   (OC_BASIS / OC_CORE_BASIS: Vorgabe 127.0.0.1:18130 bzw. :8091)
 */
const { chromium } = require('playwright');
async function lauf(name, basis, pw, drossel) {
	const browser = await chromium.launch({ headless: false });
	const ctx = await browser.newContext({ viewport: { width: 1500, height: 850 } });
	const seite = await ctx.newPage();
	seite.setDefaultTimeout(30000);
	const cdp = await ctx.newCDPSession(seite);
	await seite.goto(basis + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', 'admin'); await seite.fill('#password', pw); await seite.click('#submit');
	await seite.waitForSelector('#app-navigation, #oco-sidebar, #navigation, #header');
	await cdp.send('Emulation.setCPUThrottlingRate', { rate: drossel });
	async function messen(titel, pfad, warten) {
		await seite.goto(basis + pfad, { waitUntil: 'domcontentloaded' });
		if (warten) { await seite.waitForSelector(warten).catch(() => {}); }
		await seite.waitForTimeout(1500);
		await seite.evaluate(() => {
			window.__ev = [];
			try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { window.__ev.push([e.name, Math.round(e.duration), Math.round(e.processingStart - e.startTime)]); } }).observe({ type: 'event', durationThreshold: 16, buffered: false }); } catch (e) { window.__evFehler = String(e); }
		});
		for (let y = 100; y < 820; y += 10) { await seite.mouse.move(120, y, { steps: 2 }); }
		for (let i = 0; i < 50; i++) { await seite.mouse.move(300 + ((i * 131) % 1100), 120 + ((i * 71) % 650), { steps: 5 }); }
		await seite.waitForTimeout(400);
		const erg = await seite.evaluate(() => { const ev = window.__ev; const nachArt = {}; for (const [n, d] of ev) { nachArt[n] = nachArt[n] || { n: 0, max: 0 }; nachArt[n].n++; nachArt[n].max = Math.max(nachArt[n].max, d); } return { langsameEreignisse: ev.length, nachArt: nachArt, fehler: window.__evFehler || null }; });
		console.log((name + ' x' + drossel + ' ' + titel).padEnd(36), JSON.stringify(erg));
	}
	await messen('Start', '/index.php/apps/dashboard/', '.oco-dash-card');
	await messen('Dateien', '/index.php/apps/files/', '#fileList tr');
	await messen('Einstellungen', '/index.php/settings/admin?sectionid=general', '#app-navigation');
	await browser.close();
}
(async () => {
	if (!process.env.OC_PASSWORD || !process.env.OC_CORE_PASSWORD) {
		console.error('OC_PASSWORD (Redesign) und OC_CORE_PASSWORD (Core-Referenz) setzen.');
		process.exit(2);
	}
	await lauf('CORE    ', process.env.OC_CORE_BASIS || 'http://127.0.0.1:8091', process.env.OC_CORE_PASSWORD, 1);
	await lauf('REDESIGN', process.env.OC_BASIS || 'http://127.0.0.1:18130', process.env.OC_PASSWORD, 1);
})().catch((e) => { console.error('FEHLER', e.message); process.exit(1); });
