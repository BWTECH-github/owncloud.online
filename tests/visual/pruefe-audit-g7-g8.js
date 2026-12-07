'use strict';
/**
 * G7: Symbolknöpfe außerhalb des Inhalts behalten auf Einstellungsseiten ihr
 *     Aussehen (kein Rahmen, keine Pillenform aus der Sammelregel).
 * G8: Bei offenem Detailpanel läuft der Beobachter nicht endlos.
 */
const { chromium } = require('playwright');
const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 1000 } });
	s.setDefaultTimeout(120000); s.setDefaultNavigationTimeout(120000);
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', process.env.OC_PASSWORD); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');

	// G7: Dieselben Knöpfe der Kopfleiste auf beiden Seiten messen. Die
	// Sammelregel galt nur auf Einstellungsseiten - sehen die Knöpfe dort
	// aus wie in der Dateiansicht, greift sie nicht mehr auf sie über.
	const messen = async () => s.evaluate(() => {
		const raus = {};
		[...document.querySelectorAll('#header button, #oco-sidebar button')]
			.filter((e) => e.offsetParent !== null)
			.forEach((e) => {
				const name = (e.id || e.className || e.tagName).toString().trim().slice(0, 40);
				const st = getComputedStyle(e);
				raus[name] = [st.borderTopWidth, st.borderTopLeftRadius, st.fontWeight,
					st.minHeight, st.backgroundColor, st.padding].join('|');
			});
		return raus;
	});
	await s.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3000);
	const inDateien = await messen();
	await s.goto(BASIS + '/index.php/settings/admin?sectionid=general', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(2500);
	const inEinstellungen = await messen();

	const abweichend = Object.keys(inDateien)
		.filter((k) => inEinstellungen[k] && inEinstellungen[k] !== inDateien[k])
		.map((k) => k + ': Dateien[' + inDateien[k] + '] Einstellungen[' + inEinstellungen[k] + ']');
	const g7 = { verglichen: Object.keys(inDateien).length, abweichend };
	console.log('G7: ' + g7.verglichen + ' Knöpfe verglichen'
		+ (abweichend.length ? '  ABWEICHEND: ' + abweichend.join(' | ') : ' — alle gleich'));

	// G8: Detailpanel öffnen, Beobachterläufe zählen.
	await s.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3000);
	const g8 = await s.evaluate(async () => {
		const sb = document.getElementById('app-sidebar');
		if (!sb) { return { fehlt: true }; }
		sb.classList.remove('disappear');
		// Zählen, wie oft sich die Klassen der Vorschau in zwei Sekunden ändern.
		let aenderungen = 0;
		const zaehler = new MutationObserver((liste) => { aenderungen += liste.length; });
		zaehler.observe(sb, { subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
		await new Promise((f) => setTimeout(f, 2000));
		zaehler.disconnect();
		return { aenderungen };
	});
	console.log('G8 (Attributänderungen in 2 s bei offenem Panel): ' + JSON.stringify(g8));

	// Bei 80-ms-Takt wären es rund 25 Läufe mit je mehreren Änderungen.
	const ok = g7.abweichend.length === 0 && !g8.fehlt && g8.aenderungen < 15;
	console.log(ok ? 'BESTANDEN' : 'DURCHGEFALLEN');
	await b.close();
	process.exit(ok ? 0 : 1);
})();
