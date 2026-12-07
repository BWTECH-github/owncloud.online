/**
 * Gegen- und Funktionsproben zur Haertungsrunde vom 05.09.2026.
 *
 * Geprueft werden die Punkte, die sich nur am laufenden System messen lassen:
 *
 *   1. Sitzungs-Cookie: SameSite=Lax, HttpOnly, und Secure NUR bei https
 *      (ueber http muss es fehlen, sonst waere die Anmeldung unmoeglich).
 *   2. Schutzkopfzeilen: Referrer-Policy und Permissions-Policy vorhanden,
 *      HSTS ueber http abwesend, und in der Richtlinie stehen base-uri,
 *      frame-ancestors und object-src.
 *   3. Richtlinie des Altbestands (/status.php): keine offenen Sternchen mehr.
 *   4. md-Helfer der App-Verwaltung: rohes HTML aus der Beschreibung wird
 *      Text, kein Element traegt eine Kennung (DOM-Clobbering), die
 *      Markdown-Auszeichnung bleibt erhalten.
 *   5. Drosselung am Linkkennwort: 429 mit Retry-After statt Schlafen.
 *   6. resend/token: dieselbe Antwort fuer vorhandenes und unbekanntes Konto.
 *
 * Es wird eine Testdatei samt Freigabe angelegt und am Ende wieder entfernt.
 *
 * Aufruf:
 *   OC_URL=http://127.0.0.1:18130 OC_USER=admin OC_PASSWORD='...' \
 *     node tests/visual/pruefe-haertung.js
 */
'use strict';

const { chromium, request } = require('playwright');

const URL = process.env.OC_URL || 'http://127.0.0.1:18130';
const USER = process.env.OC_USER || 'admin';
const PASS = process.env.OC_PASSWORD || '';

const ergebnisse = [];
function melde(name, bestanden, detail) {
	ergebnisse.push({ name, bestanden });
	console.log(`  ${bestanden ? 'OK   ' : 'FEHLT'}  ${name}${detail ? '  -> ' + detail : ''}`);
}

(async () => {
	const api = await request.newContext({
		baseURL: URL,
		extraHTTPHeaders: {
			'OCS-APIREQUEST': 'true',
			// Ausdrueckliche Kopfzeile statt httpCredentials: die schickt
			// Playwright erst nach einer 401-Aufforderung, und die kostet
			// hier einen gezaehlten Fehlversuch an der Bremse.
			Authorization: 'Basic ' + Buffer.from(`${USER}:${PASS}`).toString('base64')
		}
	});
	const browser = await chromium.launch();
	const kontext = await browser.newContext();
	const seite = await kontext.newPage();
	let freigabeId = null;

	try {
		console.log('\n== 1. Sitzungs-Cookie ==');
		const anmeldeseite = await api.get('/index.php/login');
		const setCookies = anmeldeseite.headersArray()
			.filter((h) => h.name.toLowerCase() === 'set-cookie')
			.map((h) => h.value);
		const sitzung = setCookies.find((c) => !/^oc_/.test(c));
		melde('Sitzungscookie kommt ueberhaupt', Boolean(sitzung), sitzung ? sitzung.split(';')[0].split('=')[0] : '');
		melde('SameSite=Lax gesetzt', /samesite=lax/i.test(sitzung || ''), sitzung || '');
		melde('HttpOnly gesetzt', /httponly/i.test(sitzung || ''));
		// Gegenprobe zur Bedingung: ueber http DARF Secure nicht stehen -
		// ein Secure-Cookie ueber http verwirft der Browser, die Anmeldung
		// waere dann unmoeglich.
		const istHttps = URL.startsWith('https://');
		melde(istHttps ? 'Secure gesetzt (https)' : 'Secure NICHT gesetzt (http)',
			/;\s*secure/i.test(sitzung || '') === istHttps);

		console.log('\n== 2. Schutzkopfzeilen ==');
		const kopf = anmeldeseite.headers();
		melde('Referrer-Policy vorhanden',
			kopf['referrer-policy'] === 'strict-origin-when-cross-origin', kopf['referrer-policy']);
		melde('Permissions-Policy vorhanden',
			/camera=\(\)/.test(kopf['permissions-policy'] || ''), kopf['permissions-policy']);
		melde(istHttps ? 'HSTS gesetzt (https)' : 'HSTS NICHT gesetzt (http)',
			Boolean(kopf['strict-transport-security']) === istHttps);
		const csp = kopf['content-security-policy'] || '';
		melde('base-uri in der Richtlinie', /base-uri 'self'/.test(csp));
		melde('frame-ancestors in der Richtlinie', /frame-ancestors 'self'/.test(csp));
		melde('object-src in der Richtlinie', /object-src 'none'/.test(csp));

		console.log('\n== 3. Richtlinie des Altbestands ==');
		// /index.php/204 laeuft durch base.php, erzeugt aber KEINE
		// AppFramework-Antwort - dort ist der Kopf des Altbestands zu sehen.
		// (/status.php taugt dafuer nicht: es hat einen eigenen schnellen Weg
		// am base.php vorbei, siehe unten.)
		const status = await api.get('/index.php/204', { maxRedirects: 0 });
		const alt = status.headers()['content-security-policy'] || '';
		// Gegenprobe: frueher standen hier frame-src *, img-src *, media-src *
		// und connect-src *. Kein Sternchen als Quelle mehr.
		melde('Kopf des Altbestands kommt ueberhaupt', alt !== '', alt);
		melde('keine offene Quelle (*) mehr', alt !== '' && !/(^|;)\s*[a-z-]+-src [^;]*\*/.test(alt), alt);
		melde('base-uri/frame-ancestors/object-src ergaenzt',
			/base-uri 'self'/.test(alt) && /frame-ancestors 'self'/.test(alt) && /object-src 'none'/.test(alt));
		melde('Referrer-Policy auch ohne Seitenrumpf',
			status.headers()['referrer-policy'] === 'strict-origin-when-cross-origin');

		// Der schnelle Weg von status.php umgeht base.php. Zweimal abrufen:
		// der zweite Abruf liegt sicher im Zwischenspeicher, und genau dort
		// fehlten die Schutzkopfzeilen frueher ganz.
		await api.get('/status.php');
		const schnell = await api.get('/status.php');
		melde('status.php (schneller Weg): nosniff',
			schnell.headers()['x-content-type-options'] === 'nosniff');
		melde('status.php (schneller Weg): Richtlinie',
			/default-src 'none'/.test(schnell.headers()['content-security-policy'] || ''),
			schnell.headers()['content-security-policy']);

		console.log('\n== 4. md-Helfer: kein rohes HTML, keine Element-Kennung ==');
		await seite.goto(`${URL}/index.php/login`, { waitUntil: 'domcontentloaded' });
		await seite.fill('#user', USER);
		await seite.fill('#password', PASS);
		await Promise.all([
			seite.waitForNavigation({ waitUntil: 'domcontentloaded' }),
			seite.click('#submit, input[type=submit]')
		]);
		await seite.goto(`${URL}/index.php/settings/admin?sectionid=apps`, { waitUntil: 'networkidle' });

		const mdErgebnis = await seite.evaluate(() => {
			const helfer = Handlebars.compile('{{md d}}');
			// Eine Kennung wie "oc_current_user" koennte das Skript der Seite
			// mit einer eigenen Variablen verwechseln (DOM-Clobbering); rohes
			// Markup darf nur als Text erscheinen.
			const quelle = '# oc_current_user\n\n**fett** und ein [Verweis](https://example.org/)\n\n'
				+ '<h2 id="oc_appswebroots">roh</h2> <img src=x onerror=alert(1)>';
			const html = String(helfer({ d: quelle }));
			// Dokument ohne Browsing-Kontext: laedt kein Bild, startet kein Skript.
			const behaelter = document.implementation.createHTMLDocument('').body;
			behaelter.innerHTML = html;
			// Gegenprobe: derselbe Wandler mit rohem HTML erzeugt die Elemente
			// sehr wohl - die Einstellung des Helfers ist es, die sie verhindert.
			const roh = markdownit({ html: true }).render(quelle);
			return {
				html,
				mitKennung: behaelter.querySelectorAll('[id]').length,
				rohesMarkup: behaelter.querySelectorAll('h2, img').length,
				rohAlsText: behaelter.textContent.indexOf('<h2 id="oc_appswebroots">') !== -1,
				rohHatKennung: /<h2[^>]*\bid=/.test(roh),
				ueberschrift: (behaelter.querySelector('h1') || {}).textContent || '',
				fett: behaelter.querySelectorAll('strong, b').length,
				verweis: (behaelter.querySelector('a') || {}).getAttribute
					? behaelter.querySelector('a').getAttribute('href') : null
			};
		});
		melde('Gegenprobe: mit rohem HTML entstuende ein Element mit Kennung', mdErgebnis.rohHatKennung);
		melde('rohes HTML erscheint als Text, nicht als Element',
			mdErgebnis.rohesMarkup === 0 && mdErgebnis.rohAlsText);
		melde('kein Element mit Kennung', mdErgebnis.mitKennung === 0,
			`${mdErgebnis.mitKennung} Element(e)`);
		melde('Ueberschrift bleibt erhalten', mdErgebnis.ueberschrift.trim() === 'oc_current_user',
			mdErgebnis.ueberschrift);
		melde('Auszeichnung bleibt erhalten (fett + Verweis)',
			mdErgebnis.fett === 1 && mdErgebnis.verweis === 'https://example.org/');

		console.log('\n== 5. Drosselung am Linkkennwort ==');
		const put = await api.put('/remote.php/webdav/oco-haertungsprobe.txt', {
			data: 'Haertungsprobe',
			headers: { 'Content-Type': 'text/plain' }
		});
		melde('Testdatei angelegt', put.status() === 201 || put.status() === 204, String(put.status()));
		const angelegt = await api.post('/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json', {
			form: {
				path: '/oco-haertungsprobe.txt',
				shareType: '3',
				password: 'Link-Kennwort-2026!',
				permissions: '1'
			}
		});
		const antwortFreigabe = await angelegt.json();
		const daten = (antwortFreigabe.ocs && antwortFreigabe.ocs.data) || {};
		freigabeId = daten.id !== undefined ? daten.id : null;
		const marke = daten.token;
		melde('Freigabe mit Kennwort angelegt', Boolean(marke),
			marke ? String(marke) : JSON.stringify(antwortFreigabe).slice(0, 200));

		const versuche = [];
		for (let i = 1; i <= 6; i++) {
			await seite.goto(`${URL}/index.php/s/${marke}/authenticate`, { waitUntil: 'domcontentloaded' });
			const feld = await seite.$('#password');
			if (feld === null) {
				// Ab hier antwortet die Bremse schon auf den GET.
				versuche.push({ nr: i, status: null, dauer: 0, hinweis: 'kein Formular' });
				break;
			}
			await seite.fill('#password', `falsch-${i}`);
			const start = Date.now();
			const antwort = await Promise.all([
				seite.waitForResponse((r) => r.url().includes(`/s/${marke}/authenticate`) && r.request().method() === 'POST'),
				seite.click('input[type=submit], button[type=submit]')
			]);
			const dauer = Date.now() - start;
			const r = antwort[0];
			versuche.push({
				nr: i,
				status: r.status(),
				dauer,
				retry: (await r.allHeaders())['retry-after'] || ''
			});
		}
		versuche.forEach((v) => console.log(`     Versuch ${v.nr}: HTTP ${v.status} in ${v.dauer} ms  ${v.retry ? 'Retry-After: ' + v.retry : ''}${v.hinweis || ''}`));
		const gedrosselt = versuche.filter((v) => v.status === 429);
		melde('die Bremse antwortet mit 429', gedrosselt.length > 0,
			`${gedrosselt.length} von ${versuche.length} Versuchen`);
		melde('429 traegt Retry-After', gedrosselt.every((v) => v.retry !== ''),
			gedrosselt.map((v) => v.retry).join('/'));
		// Gegenprobe zum alten Verhalten: sleepDelay hat 5, 10, 20 Sekunden
		// geschlafen. Keine Antwort darf noch so lange brauchen.
		melde('keine Antwort haelt einen Arbeiter laenger als 2 s',
			versuche.every((v) => v.dauer < 2000),
			`max ${Math.max(...versuche.map((v) => v.dauer))} ms`);

		console.log('\n== 6. resend/token: gleiche Antwort ==');
		const frisch = await request.newContext({ baseURL: URL });
		const a = await frisch.post('/index.php/resend/token/admin');
		const b = await frisch.post('/index.php/resend/token/gibtesnichtxyz');
		const laengeA = (await a.body()).length;
		const laengeB = (await b.body()).length;
		melde('gleicher Status', a.status() === b.status(), `${a.status()} / ${b.status()}`);
		melde('kein 500 (ValueError gefangen)', a.status() !== 500);
		melde('gleiche Antwortlaenge', laengeA === laengeB, `${laengeA} / ${laengeB} Bytes`);
		await frisch.dispose();
	} catch (fehler) {
		melde('Durchlauf ohne Ausnahme', false, String(fehler && fehler.message));
	} finally {
		// Aufraeumen: was hier angelegt wurde, verschwindet auch wieder.
		if (freigabeId !== null) {
			await api.delete(`/ocs/v2.php/apps/files_sharing/api/v1/shares/${freigabeId}`);
		}
		await api.delete('/remote.php/webdav/oco-haertungsprobe.txt');
		await api.dispose();
		await browser.close();
	}

	const gut = ergebnisse.filter((e) => e.bestanden).length;
	console.log(`\nErgebnis: ${gut}/${ergebnisse.length} bestanden.`);
	process.exit(gut === ergebnisse.length ? 0 : 1);
})();
