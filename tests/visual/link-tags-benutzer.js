/**
 * Fünf Befunde live: Benutzer-Überlaufmenü, Kreuz am Tag-Chip, Verschieben ins
 * Hauptverzeichnis, Passwortgenerator und Mailversand im Linkdialog.
 *
 *   OC_PASSWORD=... node tests/visual/link-tags-benutzer.js
 *
 * Voraussetzung auf der Instanz: SMTP eingerichtet (Fänger reicht) und
 * `occ config:app:set core shareapi_allow_public_notification --value yes`.
 */
const { chromium } = require('playwright');
const BASIS = process.env.OC_BASIS || 'http://127.0.0.1:18130';
const PW = process.env.OC_PASSWORD;
const AUS = process.env.AUS || '.';
let fehler = 0;
function pruefe(name, ok, info) {
	console.log((ok ? 'PASS ' : 'FAIL ') + name + (info !== undefined ? '  ' + JSON.stringify(info) : ''));
	if (!ok) { fehler++; }
}
async function dav(seite, methode, pfad, body) {
	return seite.evaluate(async ([m, p, b, u, pw]) => {
		const r = await fetch(u + '/remote.php/dav/files/admin' + p, { method: m, body: b, headers: { Authorization: 'Basic ' + btoa('admin:' + pw) } });
		return r.status;
	}, [methode, pfad, body || null, BASIS, PW]);
}
(async () => {
	const browser = await chromium.launch({ headless: false });
	const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
	const seite = await ctx.newPage();
	seite.setDefaultTimeout(30000);
	const jsFehler = [];
	seite.on('pageerror', (e) => jsFehler.push(e.message.slice(0, 160)));
	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', 'admin');
	await seite.fill('#password', PW);
	await seite.click('#submit');
	await seite.waitForSelector('#oco-sidebar, #app-navigation');

	// (1) Benutzer: Drei-Punkte-Menü
	await seite.goto(BASIS + '/index.php/settings/users', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#userlist tbody tr .oco-row-more');
	await seite.waitForTimeout(800);
	const zeile = seite.locator('#userlist tbody tr:visible').filter({ has: seite.locator('.oco-row-more') }).first();
	await zeile.locator('.oco-row-more').click();
	await seite.waitForTimeout(400);
	const menue = await zeile.evaluate((tr) => {
		const m = tr.querySelector('.oco-row-menu');
		return m ? { uid: tr.getAttribute('data-uid'), hidden: m.hidden, kinder: m.childElementCount, text: m.textContent.trim().slice(0, 80), h: Math.round(m.getBoundingClientRect().height) } : null;
	});
	pruefe('(1) Benutzer-Menü zeigt Einträge statt leerem Balken', !!(menue && !menue.hidden && menue.kinder >= 1 && menue.h > 20), menue);
	await seite.screenshot({ path: AUS + '/f1-benutzer-menue.png', clip: { x: 900, y: 100, width: 600, height: 300 } });

	// (3) Verschieben ins Hauptverzeichnis: Ordner + Datei anlegen
	await dav(seite, 'MKCOL', '/Probe-Verschieben');
	await dav(seite, 'PUT', '/Probe-Verschieben/zurueck.txt', 'probe');
	await seite.goto(BASIS + '/index.php/apps/files/?dir=%2FProbe-Verschieben', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#fileList tr[data-file="zurueck.txt"]');
	await seite.click('#fileList tr[data-file="zurueck.txt"] .action-menu');
	await seite.waitForTimeout(300);
	await seite.locator('.fileActionsMenu a:visible').filter({ hasText: /Verschieben|Move/ }).first().click();
	await seite.waitForSelector('#oc-dialog-filepicker-content .dirtree .home', { timeout: 15000 });
	await seite.waitForTimeout(800);
	const dialog = await seite.evaluate(() => {
		const home = document.querySelector('#oc-dialog-filepicker-content .dirtree .home');
		const leer = document.querySelector('#oc-dialog-filepicker-content .filelist li.filepicker-leer');
		return { home: home ? home.textContent.trim() : null, homeBreite: home ? Math.round(home.getBoundingClientRect().width) : 0, hinweis: leer ? leer.textContent.trim() : null };
	});
	pruefe('(3) Dialog: Wurzelkrume heißt "Alle Dateien", Hinweis bei leerem Ordner', dialog.home === 'Alle Dateien' && dialog.homeBreite > 60 && !!dialog.hinweis, dialog);
	await seite.screenshot({ path: AUS + '/f3-verschieben-dialog.png' });
	await seite.click('#oc-dialog-filepicker-content .dirtree .home');
	await seite.waitForTimeout(800);
	await seite.locator('.oc-dialog-buttonrow button').filter({ hasText: /^Verschieben$|^Move$/ }).click();
	await seite.waitForTimeout(2000);
	const wurzel = await dav(seite, 'HEAD', '/zurueck.txt');
	const alt = await dav(seite, 'HEAD', '/Probe-Verschieben/zurueck.txt');
	pruefe('(3) Datei liegt jetzt im Hauptverzeichnis', wurzel === 200 && alt === 404, { wurzel, alt });
	// Gleicher Ordner: klare Meldung statt "Ziel existiert"
	await seite.goto(BASIS + '/index.php/apps/files/?dir=%2F', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#fileList tr[data-file="zurueck.txt"]');
	await seite.click('#fileList tr[data-file="zurueck.txt"] .action-menu');
	await seite.waitForTimeout(300);
	await seite.locator('.fileActionsMenu a:visible').filter({ hasText: /Verschieben|Move/ }).first().click();
	await seite.waitForSelector('#oc-dialog-filepicker-content .dirtree .home', { timeout: 15000 });
	await seite.waitForTimeout(500);
	await seite.locator('.oc-dialog-buttonrow button').filter({ hasText: /^Verschieben$|^Move$/ }).click();
	await seite.waitForTimeout(800);
	const meldung = await seite.evaluate(() => (document.querySelector('#notification') || {}).textContent || '');
	pruefe('(3) Gleicher Ordner: verständliche Meldung', /bereits in diesem Ordner|already in this folder/.test(meldung), meldung.trim().slice(0, 80));
	await dav(seite, 'DELETE', '/zurueck.txt');
	await dav(seite, 'DELETE', '/Probe-Verschieben');

	// (2) Tag-X in der Detailleiste
	await seite.goto(BASIS + '/index.php/apps/files/?dir=%2F', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#fileList tr');
	const tagDatei = await seite.evaluate(() => { const tr = document.querySelector('#fileList tr[data-file="_agent-tags-probe.txt"]'); return tr ? tr.getAttribute('data-id') : null; });
	if (tagDatei) {
		// Die Tags wieder anheften (jeder Lauf entfernt eines): Tag-Kennungen
		// aus der Liste holen und die Zuordnung per DAV setzen.
		const tagIds = await seite.evaluate(async ([u, pw]) => {
			const r = await fetch(u + '/remote.php/dav/systemtags/', { method: 'PROPFIND', headers: { Authorization: 'Basic ' + btoa('admin:' + pw), Depth: '1', 'Content-Type': 'application/xml' }, body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><oc:id/><oc:display-name/></d:prop></d:propfind>' });
			const t = await r.text();
			const ids = [];
			t.replace(/<oc:id>(\d+)<\/oc:id>\s*<oc:display-name>(pw_testtag|test)<\/oc:display-name>/g, (m, id) => { ids.push(id); return m; });
			return ids;
		}, [BASIS, PW]);
		for (const id of tagIds) {
			await seite.evaluate(async ([u, pw, fid, tid]) => fetch(u + '/remote.php/dav/systemtags-relations/files/' + fid + '/' + tid, { method: 'PUT', headers: { Authorization: 'Basic ' + btoa('admin:' + pw) } }), [BASIS, PW, tagDatei, id]);
		}
		console.log('     Tags angeheftet: ' + JSON.stringify(tagIds) + ' an fileid ' + tagDatei);
		await seite.reload({ waitUntil: 'domcontentloaded' });
		await seite.waitForSelector('#fileList tr[data-file="_agent-tags-probe.txt"]');
		await seite.click('#fileList tr[data-file="_agent-tags-probe.txt"] .action-menu');
		await seite.waitForTimeout(300);
		await seite.locator('.fileActionsMenu a:visible').filter({ hasText: /Details/ }).first().click();
		await seite.waitForSelector('#app-sidebar .tabHeaders');
		await seite.waitForTimeout(500);
		// Der Reiter "Tags" liegt hinter dem "Mehr"-Knopf der Reiterleiste.
		if (await seite.locator('#app-sidebar .oco-segment-more-button').count()) {
			await seite.click('#app-sidebar .oco-segment-more-button');
			await seite.waitForTimeout(300);
		}
		await seite.evaluate(() => document.querySelector('#app-sidebar .tabHeader[data-tabid="systemTagsTabView"] a').click());
		await seite.waitForSelector('#app-sidebar .systemtags-select2-container .select2-search-choice', { timeout: 15000 });
		await seite.waitForTimeout(500);
		const kreuz = await seite.evaluate(() => {
			const k = document.querySelector('#app-sidebar .systemtags-select2-container .select2-search-choice-close');
			if (!k) { return null; }
			const r = k.getBoundingClientRect();
			const cs = getComputedStyle(k);
			return { display: cs.display, pos: cs.position, w: Math.round(r.width), h: Math.round(r.height), chips: document.querySelectorAll('#app-sidebar .systemtags-select2-container .select2-search-choice').length };
		});
		pruefe('(2) Tag-Kreuz sichtbar (24x24, absolut)', !!(kreuz && kreuz.display === 'block' && kreuz.pos === 'absolute' && kreuz.w === 24 && kreuz.h === 24), kreuz);
		await seite.screenshot({ path: AUS + '/f2-tags.png', clip: { x: 1000, y: 60, width: 500, height: 400 } });
		await seite.hover('#app-sidebar .systemtags-select2-container .select2-search-choice-close');
		await seite.waitForTimeout(200);
		const hover = await seite.evaluate(() => getComputedStyle(document.querySelector('#app-sidebar .systemtags-select2-container .select2-search-choice-close')).backgroundPosition);
		pruefe('(2) Hover: Glyphe bleibt (background-position center)', /50% 50%|center/.test(hover), hover);
		await seite.click('#app-sidebar .systemtags-select2-container .select2-search-choice-close');
		await seite.waitForTimeout(1200);
		const danach = await seite.evaluate(() => document.querySelectorAll('#app-sidebar .systemtags-select2-container .select2-search-choice').length);
		pruefe('(2) Klick auf das Kreuz entfernt den Tag', kreuz && danach === kreuz.chips - 1, { vorher: kreuz && kreuz.chips, nachher: danach });
	} else {
		pruefe('(2) Tag-Probedatei vorhanden', false, 'kein _agent-tags-probe.txt');
	}

	// (4)+(5) Öffentlicher Link: Passwortgenerator + Mail
	await seite.goto(BASIS + '/index.php/apps/files/?dir=%2F', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#fileList tr[data-file="welcome.txt"]');
	await seite.click('#fileList tr[data-file="welcome.txt"] .action-menu');
	await seite.waitForTimeout(300);
	await seite.locator('.fileActionsMenu a:visible').filter({ hasText: /Details/ }).first().click();
	await seite.waitForSelector('#app-sidebar .tabHeaders');
	await seite.waitForTimeout(500);
	// Der Reiter heißt "Freigabe"; sicher über seine Kennung.
	await seite.evaluate(() => document.querySelector('#app-sidebar .tabHeader[data-tabid="shareTabView"] a').click());
	await seite.waitForTimeout(800);
	await seite.locator('#app-sidebar button, #app-sidebar a').filter({ hasText: /Öffentlichen Link erstellen|Create public link/ }).first().click();
	await seite.waitForSelector('.oc-dialog .linkPassText');
	await seite.waitForTimeout(500);
	const vorher = await seite.evaluate(() => ({ typ: document.querySelector('.oc-dialog .linkPassText').type, knoepfe: document.querySelectorAll('.oc-dialog .linkPass--knopf').length, mail: !!document.querySelector('.oc-dialog .mailView form') }));
	pruefe('(4) Passwortzeile mit drei Knöpfen, Mailfeld vorhanden', vorher.typ === 'password' && vorher.knoepfe === 3 && vorher.mail, vorher);
	await seite.click('.oc-dialog .linkPassGenerate');
	await seite.waitForTimeout(300);
	const erzeugt = await seite.evaluate(() => { const f = document.querySelector('.oc-dialog .linkPassText'); return { typ: f.type, wert: f.value, gedrueckt: document.querySelector('.oc-dialog .linkPassToggle').getAttribute('aria-pressed'), status: document.querySelector('.oc-dialog .linkPass--status').textContent }; });
	const stark = (p) => p.length >= 20 && /[a-z]/.test(p) && /[A-Z]/.test(p) && /[0-9]/.test(p) && /[^A-Za-z0-9]/.test(p);
	pruefe('(4) Erzeugen: 20+ Zeichen, alle Klassen, sichtbar', erzeugt.typ === 'text' && stark(erzeugt.wert) && erzeugt.gedrueckt === 'true', { laenge: erzeugt.wert.length, typ: erzeugt.typ, status: erzeugt.status });
	await seite.click('.oc-dialog .linkPassCopy');
	await seite.waitForTimeout(400);
	const zwischenablage = await seite.evaluate(() => navigator.clipboard.readText());
	pruefe('(4) Kopieren: Zwischenablage = Passwort', zwischenablage === erzeugt.wert);
	await seite.screenshot({ path: AUS + '/f4-passwort.png' });
	await seite.click('.oc-dialog .linkPassToggle');
	await seite.waitForTimeout(200);
	const verborgen = await seite.evaluate(() => ({ typ: document.querySelector('.oc-dialog .linkPassText').type, gedrueckt: document.querySelector('.oc-dialog .linkPassToggle').getAttribute('aria-pressed') }));
	pruefe('(4) Verbergen: type=password, aria-pressed=false', verborgen.typ === 'password' && verborgen.gedrueckt === 'false', verborgen);
	// (5) Empfänger eintragen
	await seite.click('.oc-dialog .emailPrivateLinkForm--dropDown .select2-search-field input, .oc-dialog .emailPrivateLinkForm--dropDown input');
	await seite.keyboard.type('empfaenger@probe.test');
	await seite.keyboard.press('Enter');
	await seite.waitForTimeout(700);
	const mailZustand = await seite.evaluate(() => ({ chips: document.querySelectorAll('.oco-shell .oc-dialog .emailPrivateLinkForm--dropDown .select2-search-choice, .oc-dialog .emailPrivateLinkForm--dropDown .select2-search-choice').length, pwZeile: !document.querySelector('.oc-dialog .emailPrivateLinkForm--passwordRow').classList.contains('hidden'), pwAn: document.querySelector('.oc-dialog .emailPrivateLinkForm--withPassword').checked, knopf: document.querySelector('.oc-dialog .oc-dialog-buttonrow button.primary').textContent.trim() }));
	pruefe('(5) Adresse als Chip, Passwort-Kästchen sichtbar und nicht vorbelegt, Knopf "Teilen & senden"', mailZustand.chips === 1 && mailZustand.pwZeile && !mailZustand.pwAn && /Teilen & senden|Share & send/.test(mailZustand.knopf), mailZustand);
	await seite.click('.oc-dialog .emailPrivateLinkForm--withPassword');
	await seite.screenshot({ path: AUS + '/f5-mail.png' });
	await seite.click('.oc-dialog .oc-dialog-buttonrow button.primary');
	await seite.waitForTimeout(4000);
	const nachher = await seite.evaluate(() => ({ dialogOffen: !!document.querySelector('.oc-dialog:not([style*="display: none"]) .linkPassText'), fehler: (document.querySelector('.oc-dialog .error-message-global:not(.hidden)') || {}).textContent || '', links: document.querySelectorAll('#app-sidebar .linkShareView .link-entry, #app-sidebar .link-entry').length }));
	pruefe('(5) Link angelegt, Dialog zu, kein Fehler', !nachher.dialogOffen && !nachher.fehler && nachher.links >= 1, nachher);
	await seite.screenshot({ path: AUS + '/f5-nach-senden.png' });
	console.log('PASSWORT_ZUM_ABGLEICH ' + erzeugt.wert);

	pruefe('Keine JS-Fehler', jsFehler.length === 0, jsFehler);
	await browser.close();
	console.log(fehler === 0 ? 'ALLES PASS' : fehler + ' FEHLER');
})().catch((e) => { console.error('FEHLER', e.message); process.exit(1); });
