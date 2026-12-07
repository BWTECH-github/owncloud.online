'use strict';
/**
 * Die klappbare Apps-Gruppe der Seitenleiste (Ersatz des Drei-Punkte-Menüs).
 *
 * Geprüft wird der volle Vertrag: zu als Ausgangszustand, Klick öffnet,
 * Klick schließt, die Wahl übersteht das Neuladen, und bei aktiver App aus
 * der Gruppe rendert sie offen, egal was gemerkt ist.
 */
const { chromium } = require('playwright');
const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 1000 } });
	s.setDefaultTimeout(180000); s.setDefaultNavigationTimeout(180000);
	const fehler = [];
	s.on('pageerror', (e) => fehler.push(e.message.slice(0, 120)));
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', process.env.OC_PASSWORD); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');
	await s.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await s.waitForSelector('#oco-apps-klapp', { timeout: 120000 });

	const stand = () => s.evaluate(() => ({
		expanded: document.getElementById('oco-apps-klapp').getAttribute('aria-expanded'),
		// SICHTBARKEIT messen, nicht das Attribut: eine display-Regel kann
		// das hidden-Attribut uebersteuern - genau das war der Fehler, den
		// die Attribut-Messung als gruen durchgewinkt hat.
		versteckt: document.getElementById('oco-apps-liste').getBoundingClientRect().height === 0,
		gemerkt: (() => { try { return window.localStorage.getItem('oco-apps-gruppe'); } catch (e) { return '?'; } })(),
	}));
	const ergebnisse = [];
	const pruefe = (name, wahr, zusatz) => {
		ergebnisse.push(!!wahr);
		console.log((wahr ? '  ok   ' : '  FEHL ') + name + (zusatz ? '   (' + zusatz + ')' : ''));
	};

	// 1. Ausgangszustand: zu (kein aktiver Eintrag in der Gruppe, nichts gemerkt).
	await s.evaluate(() => { try { window.localStorage.removeItem('oco-apps-gruppe'); } catch (e) {} });
	await s.reload({ waitUntil: 'domcontentloaded' });
	await s.waitForSelector('#oco-apps-klapp', { timeout: 120000 });
	let m = await stand();
	pruefe('Ausgangszustand ist zu', m.expanded === 'false' && m.versteckt, JSON.stringify(m));

	// 2. Klick öffnet.
	await s.click('#oco-apps-klapp');
	m = await stand();
	pruefe('Klick öffnet', m.expanded === 'true' && !m.versteckt && m.gemerkt === 'offen', JSON.stringify(m));

	// 3. Die Wahl übersteht das Neuladen.
	await s.reload({ waitUntil: 'domcontentloaded' });
	await s.waitForSelector('#oco-apps-klapp', { timeout: 120000 });
	m = await stand();
	pruefe('offen übersteht Neuladen', m.expanded === 'true' && !m.versteckt, JSON.stringify(m));

	// 4. Klick schließt.
	await s.click('#oco-apps-klapp');
	m = await stand();
	pruefe('Klick schließt', m.expanded === 'false' && m.versteckt && m.gemerkt === 'zu', JSON.stringify(m));

	// 5. Aktive App der Gruppe erzwingt offen — trotz gemerkt "zu".
	const appVerweis = await s.evaluate(() => {
		const a = document.querySelector('#oco-apps-liste li a');
		return a ? a.getAttribute('href') : null;
	});
	pruefe('Gruppe hat einen App-Verweis', !!appVerweis, appVerweis || '-');
	if (appVerweis) {
		await s.goto(appVerweis.indexOf('http') === 0 ? appVerweis : BASIS + appVerweis, { waitUntil: 'domcontentloaded' });
		await s.waitForSelector('#oco-apps-klapp', { timeout: 120000 }).catch(() => {});
		const daNav = await s.$('#oco-apps-klapp');
		if (daNav) {
			m = await stand();
			pruefe('aktive App erzwingt offen', m.expanded === 'true' && !m.versteckt, JSON.stringify(m));
		} else {
			pruefe('aktive App erzwingt offen', false, 'Seitenleiste ohne Klappknopf auf der App-Seite');
		}
	}

	// 6. Sichtbarkeit der Symbole: brightness(0) muss ankommen.
	await s.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await s.waitForSelector('#oco-apps-klapp', { timeout: 120000 });
	await s.click('#oco-apps-klapp').catch(() => {});
	const symbol = await s.evaluate(() => {
		const i = document.querySelector('#oco-apps-liste li a img');
		return i ? getComputedStyle(i).filter : 'kein Bild';
	});
	pruefe('Symbole abgedunkelt', /brightness\(0\)/.test(symbol), symbol);

	if (fehler.length) { console.log('SKRIPTFEHLER: ' + [...new Set(fehler)].join(' | ')); }
	const ok = ergebnisse.every(Boolean) && !fehler.length;
	console.log(ok ? 'BESTANDEN' : 'DURCHGEFALLEN');
	await b.close();
	process.exit(ok ? 0 : 1);
})();
