'use strict';
/**
 * Die Passwortkarte muss einen echten Absendeweg haben.
 *
 * Ohne method sendet ein Formular als GET — das Passwort stünde in der
 * Adresszeile, im Verlauf und in jedem Zugriffsprotokoll. Und ohne geladenes
 * Skript passiert beim Absenden gar nichts.
 *
 * Dazu darf die Karte in keinem Zustand springen (Abnahme OP-258: beim falschen
 * alten Passwort brachen die Felder um, je nach Breite und Zoom anders). Gemessen
 * werden Felder und Knopf im Ruhezustand, mit Stärkeanzeige, beim Laden, beim
 * Fehler und beim Erfolg – bei 1440, 1024 und 390 Pixeln und bei 200 % Zoom.
 * Laden und Erfolg kommen aus einer abgefangenen Antwort; das Passwort des
 * Kontos ändert sich dabei nicht.
 */
const { chromium } = require('playwright');
const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const BREITEN = [
	{ name: '1440', width: 1440, height: 900, zoom: 1 },
	{ name: '1024', width: 1024, height: 768, zoom: 1 },
	{ name: '390', width: 390, height: 844, zoom: 1 },
	{ name: '1440 bei 200 %', width: 720, height: 450, zoom: 2 },
];

// Lage relativ zur Karte: Der Inhalt scrollt in einem eigenen Behälter, und der
// Fokus auf dem Knopf schiebt ihn bei kleiner Höhe ein Stück – das ist kein Sprung.
async function lage(s) {
	return s.evaluate(() => {
		const karte = document.getElementById('passwordform').getBoundingClientRect();
		return ['pass1', 'pass2', 'passwordbutton'].map((id) => {
			const r = document.getElementById(id).getBoundingClientRect();
			return [id, Math.round(r.left - karte.left), Math.round(r.top - karte.top), Math.round(r.width)];
		});
	});
}

// Mehr als 1 px Versatz in Lage oder Breite gilt als Sprung.
function verrutscht(vorher, nachher) {
	const raus = [];
	vorher.forEach((x, i) => {
		const y = nachher[i];
		if (Math.abs(x[1] - y[1]) > 1 || Math.abs(x[2] - y[2]) > 1 || Math.abs(x[3] - y[3]) > 1) {
			raus.push(x[0] + ' ' + JSON.stringify(x.slice(1)) + ' -> ' + JSON.stringify(y.slice(1)));
		}
	});
	return raus;
}

(async () => {
	const b = await chromium.launch();
	let ok = true;

	for (const breite of BREITEN) {
		const kontext = await b.newContext({ viewport: { width: breite.width, height: breite.height }, deviceScaleFactor: breite.zoom });
		const s = await kontext.newPage();
		s.setDefaultTimeout(120000); s.setDefaultNavigationTimeout(120000);
		await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
		await s.fill('#user', BENUTZER); await s.fill('#password', process.env.OC_PASSWORD); await s.click('#submit');
		await s.waitForLoadState('domcontentloaded');
		await s.goto(BASIS + '/index.php/settings/personal?sectionid=security', { waitUntil: 'domcontentloaded' });
		await s.waitForTimeout(3000);

		if (breite === BREITEN[0]) {
			const m = await s.evaluate(() => {
				const f = document.getElementById('passwordform');
				if (!f) { return { fehlt: true }; }
				const daten = window.jQuery ? window.jQuery._data(f, 'events') : null;
				const knopf = document.getElementById('passwordbutton');
				return {
					method: (f.getAttribute('method') || '(keins)').toLowerCase(),
					handler: !!(knopf && window.jQuery && (window.jQuery._data(knopf, 'events') || {}).click) || !!(daten && daten.submit),
					felder: ['pass1', 'pass2'].filter((i) => !!document.getElementById(i)).length,
				};
			});
			console.log(JSON.stringify(m));
			ok = ok && !m.fehlt && m.method === 'post' && m.handler && m.felder === 2;
		}

		const ruhe = await lage(s);
		const schritte = [];

		// Stärkeanzeige: Text unter dem Balken, Platz schon vorher frei
		await s.fill('#pass1', 'falsch-absichtlich');
		await s.fill('#pass2', 'NeuesPasswort-2026!');
		await s.waitForTimeout(900);
		schritte.push(['Stärke', await lage(s)]);

		// Laden: Antwort zurückhalten
		let freigeben;
		const gehalten = new Promise((r) => { freigeben = r; });
		await s.route('**/settings/personal/changepassword', async (route) => { await gehalten; await route.continue(); });
		let posts = 0;
		s.on('request', (r) => { if (r.method() === 'POST' && r.url().indexOf('changepassword') > 0) { posts += 1; } });
		await s.click('#passwordbutton');
		await s.waitForTimeout(400);
		schritte.push(['Laden', await lage(s)]);
		freigeben();
		await s.waitForFunction(() => document.getElementById('password-error').textContent.trim() !== '');
		await s.unroute('**/settings/personal/changepassword');
		schritte.push(['Fehler', await lage(s)]);
		const fehler = await s.evaluate(() => {
			const e = document.getElementById('password-error');
			return {
				text: e.textContent.trim(),
				rolle: e.getAttribute('role'),
				altesFeld: [document.getElementById('pass1').getAttribute('aria-describedby'), document.getElementById('pass1').getAttribute('aria-invalid')],
			};
		});

		// Erfolg: abgefangene Antwort, das Passwort bleibt, wie es ist
		await s.route('**/settings/personal/changepassword', (route) => route.fulfill({
			status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'success' }),
		}));
		await s.fill('#pass1', 'egal');
		await s.fill('#pass2', 'NeuesPasswort-2026!');
		await s.click('#passwordbutton');
		await s.waitForFunction(() => document.getElementById('password-changed').classList.contains('success'));
		schritte.push(['Erfolg', await lage(s)]);
		const erfolg = await s.evaluate(() => {
			const e = document.getElementById('password-changed');
			return { text: e.textContent.trim(), rolle: e.getAttribute('role'), fehlerLeer: document.getElementById('password-error').textContent === '' };
		});

		const adresse = s.url();
		const inDerAdresse = /pass|password/i.test(adresse.split('?')[1] || '');
		const ueberlauf = await s.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

		const fehlerListe = [];
		for (const [name, l] of schritte) {
			const v = verrutscht(ruhe, l);
			if (v.length) { fehlerListe.push(name + ': ' + v.join(', ')); }
		}
		if (fehler.rolle !== 'alert' || fehler.altesFeld[0] !== 'password-error' || fehler.altesFeld[1] !== 'true') { fehlerListe.push('Fehlermeldung ' + JSON.stringify(fehler)); }
		if (erfolg.rolle !== 'status' || !erfolg.text || !erfolg.fehlerLeer) { fehlerListe.push('Erfolgsmeldung ' + JSON.stringify(erfolg)); }
		if (inDerAdresse) { fehlerListe.push('Passwort in der Adresse'); }
		if (posts < 1) { fehlerListe.push('kein POST an changepassword'); }
		if (ueberlauf) { fehlerListe.push('waagerechter Überlauf'); }

		console.log(breite.name + ': ' + (fehlerListe.length ? fehlerListe.join(' | ') : 'stabil') + ' – Fehler „' + fehler.text + '“, Erfolg „' + erfolg.text + '“');
		ok = ok && fehlerListe.length === 0;
		await kontext.close();
	}

	console.log(ok ? 'BESTANDEN' : 'DURCHGEFALLEN');
	await b.close();
	process.exit(ok ? 0 : 1);
})();
