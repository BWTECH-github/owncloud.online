'use strict';
/**
 * G5: Auf dem Telefon darf die App-Navigation in der Seitenleiste nichts
 *     überdecken — jeder Eintrag muss auch der oberste Treffer an seiner
 *     Stelle sein.
 * G6: Zwischen 768 und 1279 Pixeln muss das Detailpanel als Overlay stehen,
 *     nicht am oberen Rand kleben.
 */
const { chromium } = require('playwright');
const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 390, height: 844 } });
	s.setDefaultTimeout(120000); s.setDefaultNavigationTimeout(120000);
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', process.env.OC_PASSWORD); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');
	await s.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3000);

	// Seitenleiste öffnen (Burger).
	const burger = await s.$('#oco-burger, .oco-burger, [data-oco="burger"], #oco-sidebar-toggle');
	if (burger) { await burger.click(); await s.waitForTimeout(900); }

	const g5 = await s.evaluate(() => {
		const nav = document.querySelector('#oco-appnav-slot #app-navigation');
		if (!nav) { return { fehlt: true }; }
		const st = getComputedStyle(nav);
		// Punkte, die der Kasten früher verschluckt hat.
		const ziele = ['.oco-brand', '#oco-quota', '#oco-sidebar #settings #expand', '#navigation'];
		const verdeckt = [];
		ziele.forEach((w) => {
			const e = document.querySelector(w);
			if (!e || e.offsetParent === null) { return; }
			const r = e.getBoundingClientRect();
			if (r.width < 2 || r.height < 2) { return; }
			const oben = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
			if (oben && !e.contains(oben) && !oben.contains(e)) {
				verdeckt.push(w + ' verdeckt von ' + (oben.id || oben.className || oben.tagName).toString().slice(0, 30));
			}
		});
		return { position: st.position, breite: st.width, verdeckt };
	});
	console.log('G5 (390px, Seitenleiste): ' + JSON.stringify(g5));

	// G6: mittlere Breite, Detailpanel öffnen.
	await s.setViewportSize({ width: 1024, height: 800 });
	await s.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3000);
	const g6 = await s.evaluate(() => {
		const sb = document.getElementById('app-sidebar');
		if (!sb) { return { fehlt: true }; }
		sb.classList.remove('disappear');
		document.getElementById('app-content').classList.add('with-app-sidebar');
		const st = getComputedStyle(sb);
		return { top: st.top, position: st.position, breite: Math.round(sb.getBoundingClientRect().width) };
	});
	console.log('G6 (1024px, Detailpanel): ' + JSON.stringify(g6));

	const ok = !g5.fehlt && g5.position === 'static' && g5.verdeckt.length === 0
		&& !g6.fehlt && g6.top !== 'auto';
	console.log(ok ? 'BESTANDEN' : 'DURCHGEFALLEN');
	await b.close();
	process.exit(ok ? 0 : 1);
})();
