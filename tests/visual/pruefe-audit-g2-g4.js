'use strict';
/** G2 (Zähler im Titel) und G4 (verschluckte Regel) am laufenden System. */
const { chromium } = require('playwright');
const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 1000 } });
	s.setDefaultTimeout(120000); s.setDefaultNavigationTimeout(120000);
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', process.env.OC_PASSWORD); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');

	// G4: Die Regel nach dem Kommentarblock muss wieder gelten.
	await s.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3000);
	const g4 = await s.evaluate(() => {
		const probe = document.createElement('div');
		probe.className = 'oco-panel-back';
		const halter = document.getElementById('app-sidebar') || document.body;
		const warVersteckt = halter.classList.contains('disappear');
		halter.appendChild(probe);
		const wert = getComputedStyle(probe).display;
		probe.remove();
		return { display: wert, halter: halter.id || 'body', sidebarVersteckt: warVersteckt };
	});
	console.log('G4 (.oco-panel-back auf 1440px): ' + JSON.stringify(g4));

	// G2: Titel und Kartenkopf dürfen den Zähler nicht enthalten.
	const g2 = [];
	for (const ansicht of ['favorites', 'sharingout', 'sharingin']) {
		await s.goto(BASIS + '/index.php/apps/files/?view=' + ansicht, { waitUntil: 'domcontentloaded' });
		await s.waitForTimeout(3000);
		const m = await s.evaluate(() => {
			const kopf = document.querySelector('#header .oco-title');
			const karte = document.querySelector('.oco-karte-kopf .oco-karte-titel, .oco-listenkopf-titel, .oco-karte-titel');
			const zaehler = document.querySelector('#oco-appnav-slot #app-navigation li.active .oco-nav-counter, #oco-appnav-slot #app-navigation li > a.active .oco-nav-counter');
			return {
				titel: kopf ? kopf.textContent.trim() : 'FEHLT',
				karte: karte ? karte.textContent.replace(/\s+/g, ' ').trim().slice(0, 60) : 'keine',
				zahl: zaehler ? zaehler.textContent.trim() : '',
			};
		});
		const verschmutzt = m.zahl !== '' && (m.titel.indexOf(m.zahl) >= 0);
		g2.push({ ansicht, ...m, verschmutzt });
		console.log('G2 ' + ansicht.padEnd(12) + 'Titel="' + m.titel + '" Zähler="' + m.zahl + '"'
			+ (verschmutzt ? '  << ZÄHLER IM TITEL' : ''));
	}
	const ok = g4.display === 'none' && !g2.some((x) => x.verschmutzt);
	console.log(ok ? 'BESTANDEN' : 'DURCHGEFALLEN');
	await b.close();
	process.exit(ok ? 0 : 1);
})();
