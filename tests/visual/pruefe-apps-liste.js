'use strict';
const { chromium } = require('playwright');
const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 900 } });
	const fehler = [];
	s.on('pageerror', (e) => fehler.push('JS: ' + e.message));
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', process.env.OC_PASSWORD); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');
	await s.goto(BASIS + '/index.php/settings/admin?sectionid=apps', { waitUntil: 'networkidle' });
	await s.waitForTimeout(2000);

	const zahlen = () => s.evaluate(() => [...document.querySelectorAll('.oco-apps-chip')]
		.map((c) => c.textContent.replace(/\s+/g, ' ').trim()));
	console.log('Chips: ' + (await zahlen()).join(' | '));

	// Filter „Deaktiviert"
	await s.click('.oco-apps-chip[data-filter="aus"]');
	await s.waitForTimeout(400);
	const nurAus = await s.evaluate(() => [...document.querySelectorAll('.oco-app-zeile')]
		.filter((z) => !z.hidden).every((z) => String(window.jQuery(z.querySelector('input.enable')).data('active')) === 'false'));
	console.log('Filter „Deaktiviert" zeigt nur Deaktivierte: ' + nurAus);

	// Suche - der Filter muss vorher wieder auf „Alle" stehen, sonst misst
	// der Test die Schnittmenge aus Filter und Suche.
	await s.click('.oco-apps-chip[data-filter="alle"]');
	await s.waitForTimeout(400);
	const filterZurueck = await s.$eval('.oco-apps-chip[data-filter="alle"]', (e) => e.getAttribute('aria-pressed'));
	console.log('Filter zurück auf „Alle": ' + filterZurueck);
	await s.fill('#oco-apps-suchfeld', 'Federation');
	await s.waitForTimeout(400);
	const treffer = await s.evaluate(() => [...document.querySelectorAll('.oco-app-zeile')]
		.filter((z) => !z.hidden).map((z) => z.getAttribute('data-app-name')));
	console.log('Suche „Federation": ' + JSON.stringify(treffer));

	// Umschalten: eine unkritische App aus- und wieder einschalten.
	// „Federation" ist aktiviert und unkritisch - eine App mit disabled-Knopf
	// (fehlende Abhängigkeiten) würde nur den Test beschäftigen.
	await s.fill('#oco-apps-suchfeld', 'Federation');
	await s.waitForTimeout(400);
	const vorher = await s.evaluate(() => {
		const z = [...document.querySelectorAll('.oco-app-zeile')].filter((x) => !x.hidden)[0];
		return z ? String(window.jQuery(z.querySelector('input.enable')).data('active')) : null;
	});
	await s.click('.oco-app-zeile:not([hidden]) input.enable');
	// Auf den Zustandswechsel warten statt blind sechs Sekunden (C19). Die
	// Drei-Argument-Form: der zweite Parameter ist das ARGUMENT der Funktion,
	// erst der dritte das Optionsobjekt. Nach Ablauf misst der naechste
	// evaluate ohnehin - ein haengender Server macht den Lauf rot, nicht zaeh.
	await s.waitForFunction((alterWert) => {
		const z = [...document.querySelectorAll('.oco-app-zeile')].filter((x) => !x.hidden)[0];
		return z && String(window.jQuery(z.querySelector('input.enable')).data('active')) !== alterWert;
	}, vorher, { timeout: 8000 }).catch(() => {});
	const nachher = await s.evaluate(() => {
		const z = [...document.querySelectorAll('.oco-app-zeile')].filter((x) => !x.hidden)[0];
		return z ? String(window.jQuery(z.querySelector('input.enable')).data('active')) : null;
	});
	const chipNachher = await s.evaluate(() => {
		const z = [...document.querySelectorAll('.oco-app-zeile')].filter((x) => !x.hidden)[0];
		return z ? (z.querySelector('.oco-app-status') || {}).textContent.trim() : null;
	});
	console.log('Umschalten: ' + vorher + ' -> ' + nachher + ' (Chip: ' + chipNachher + ')');

	// Zurückstellen.
	await s.click('.oco-app-zeile:not([hidden]) input.enable');
	await s.waitForFunction((alterWert) => {
		const z = [...document.querySelectorAll('.oco-app-zeile')].filter((x) => !x.hidden)[0];
		return z && String(window.jQuery(z.querySelector('input.enable')).data('active')) !== alterWert;
	}, nachher, { timeout: 8000 }).catch(() => {});
	const zurueck = await s.evaluate(() => {
		const z = [...document.querySelectorAll('.oco-app-zeile')].filter((x) => !x.hidden)[0];
		return z ? String(window.jQuery(z.querySelector('input.enable')).data('active')) : null;
	});
	console.log('Zurückgestellt auf: ' + zurueck);
	const warnung = await s.evaluate(() => {
		const z = [...document.querySelectorAll('.oco-app-zeile')].filter((x) => !x.hidden)[0];
		const w = z ? z.querySelector('.warning') : null;
		return w && !w.classList.contains('hidden') ? w.textContent.trim() : '';
	});
	if (warnung) { console.log('WARNUNG der App: ' + warnung); }
	if (fehler.length) { console.log('FEHLER: ' + fehler.join(' | ')); }
	const ok = nurAus && filterZurueck === 'true' && treffer.length === 1
		&& vorher !== nachher && zurueck === vorher && !fehler.length;
	console.log(ok ? 'BESTANDEN' : 'DURCHGEFALLEN');
	await b.close();
	process.exit(ok ? 0 : 1);
})();
