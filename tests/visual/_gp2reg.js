/**
 * Gegenprüfung Runde 2: Regressionen (Wegwerf-Skript).
 *  - Dateiliste in allen Nav-Ansichten, Neu-Knopf, Zeilenmenü, Detailleiste
 *  - Teilen-Symbol + Rechte-Chips in "Von Dir geteilt" (A3/Zusatzfund)
 *  - Öffentlicher Link ohne Anmeldung
 *  - Upload + schneller Ansichtswechsel (A4-Schutz), 3 Durchläufe
 *  - Einstellungs-Navigation klebt beim Rollen
 * Aufruf: OC_PASSWORD=… node tests/visual/_gp2reg.js
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const PASSWORT = process.env.OC_PASSWORD;
if (!PASSWORT) { console.error('OC_PASSWORD fehlt.'); process.exit(2); }

const PROBE_LINK = 'gp2-linkfrei-probe.txt';
const PROBE_UPLOAD = 'gp2-upload-probe.txt';

const fehler = [];
const seitenfehler = [];
function melde(name, ok, zusatz) {
	console.log((ok ? '  ok   ' : '  FEHL ') + name + (zusatz ? '   (' + zusatz + ')' : ''));
	if (!ok) { fehler.push(name + (zusatz ? ' — ' + zusatz : '')); }
}

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const seite = await kontext.newPage();
	seite.setDefaultTimeout(30000);
	let phase = 'Start';
	seite.on('pageerror', (e) => seitenfehler.push('[' + phase + '] ' + String(e).slice(0, 180)));
	seite.on('console', (m) => {
		if (m.type() === 'error') { seitenfehler.push('[' + phase + '] console: ' + m.text().slice(0, 180)); }
	});

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', 'admin');
	await seite.fill('#password', PASSWORT);
	await Promise.all([seite.waitForNavigation({ waitUntil: 'domcontentloaded' }), seite.click('#submit')]);

	const klick = async (sel) => {
		const el = await seite.waitForSelector(sel, { state: 'visible' });
		const box = await el.boundingBox();
		const x = Math.round(box.x + box.width / 2);
		const y = Math.round(box.y + box.height / 2);
		const deck = await seite.evaluate(([px, py, s]) => {
			const ziel = document.querySelector(s);
			const oben = document.elementFromPoint(px, py);
			return !!(ziel && oben && (ziel === oben || ziel.contains(oben) || oben.contains(ziel)));
		}, [x, y, sel]);
		if (!deck) { console.log('  --   Überdeckung bei ' + sel); }
		await seite.mouse.click(x, y);
	};

	const ansichtFertig = (id) => seite.waitForFunction((w) => {
		const sicht = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
		if (!sicht || (sicht.getAttribute('data-view') || sicht.id.replace('app-content-', '')) !== w) { return false; }
		const zeile = sicht.querySelector('tbody tr[data-file]');
		const leer = sicht.querySelector('#emptycontent, .emptycontent');
		return (zeile && zeile.offsetParent !== null) || (leer && leer.offsetParent !== null);
	}, id, { timeout: 12000 }).then(() => true).catch(() => false);

	/* ---- Nav-Bestand + Dateiliste je Ansicht -------------------------- */
	phase = 'Ansichten';
	console.log('== Ansichten ==');
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await seite.waitForFunction(() => {
		const sicht = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
		return !!(window.OC && window.jQuery && sicht && sicht.querySelector('tbody tr[data-file]'));
	}, undefined, { timeout: 20000 });

	const navIds = await seite.evaluate(() =>
		[...document.querySelectorAll('#app-navigation li[data-id]')].map((li) =>
			li.getAttribute('data-id')));
	console.log('  --   Nav-Einträge (' + navIds.length + '): ' + navIds.join(', '));

	for (const id of navIds) {
		await klick('#app-navigation li[data-id="' + id + '"] > a');
		const fertig = await ansichtFertig(id);
		const m = await seite.evaluate(() => {
			const sicht = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
			const zeilen = sicht ? [...sicht.querySelectorAll('tbody tr[data-file]')]
				.filter((r) => r.offsetParent !== null).length : -1;
			const leer = sicht ? sicht.querySelector('#emptycontent, .emptycontent') : null;
			return { zeilen, leer: !!(leer && leer.offsetParent !== null) };
		});
		melde('Ansicht ' + id + ': Liste steht', fertig && (m.zeilen > 0 || m.leer),
			'Zeilen=' + m.zeilen + ', Leerzustand=' + m.leer);
	}

	/* ---- Von Dir geteilt: Teilen-Symbol + Rechte-Chips (A3/Zusatz) ---- */
	phase = 'sharingout-Detail';
	console.log('== Von Dir geteilt: Symbol + Rechte ==');
	await klick('#app-navigation li[data-id="sharingout"] > a');
	await ansichtFertig('sharingout');
	// Rechte-Chips kommen aus einer OCS-Abfrage nach dem Listenaufbau
	await seite.waitForFunction(() => {
		const sicht = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
		const zellen = sicht ? [...sicht.querySelectorAll('tbody tr[data-file] .oco-col-rights')] : [];
		return zellen.length > 0 && zellen.every((z) => z.textContent.trim() !== '');
	}, undefined, { timeout: 15000 }).catch(() => null);
	const geteilt = await seite.evaluate(() => {
		const sicht = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
		const zeilen = sicht ? [...sicht.querySelectorAll('tbody tr[data-file]')] : [];
		const symbole = zeilen.map((tr) => {
			const a = tr.querySelector('td.filename .fileactions .action-share .icon, td.filename .fileactions [data-action="Share"] .icon, .action-share span[class*="icon"]');
			return a ? a.className : '(kein Symbol)';
		});
		const rechte = zeilen.map((tr) => {
			const z = tr.querySelector('.oco-col-rights');
			return z ? z.textContent.trim() : '(keine Zelle)';
		});
		return { anzahl: zeilen.length, symbole, rechte };
	});
	console.log('  --   Symbole: ' + JSON.stringify(geteilt.symbole));
	console.log('  --   Rechte:  ' + JSON.stringify(geteilt.rechte));
	melde('sharingout: alle Teilen-Symbole icon-shared',
		geteilt.anzahl > 0 && geteilt.symbole.every((s) => s.indexOf('icon-shared') !== -1
			&& s.indexOf('icon-public') === -1), JSON.stringify(geteilt.symbole));
	melde('sharingout: alle Rechte-Zellen gefüllt',
		geteilt.anzahl > 0 && geteilt.rechte.every((r) => r && r !== '(keine Zelle)' && r !== ''),
		JSON.stringify(geteilt.rechte));

	/* ---- Hochladen-Knopf (der eine Einstieg zum Anlegen) --------------- */
	phase = 'Hochladen-Knopf';
	console.log('== Hochladen-Knopf ==');
	await klick('#app-navigation li[data-id="files"] > a');
	await ansichtFertig('files');
	await klick('#oco-upload-button');
	const neuMenue = await seite.waitForSelector('.newFileMenu, #new .popovermenu',
		{ state: 'visible', timeout: 6000 }).then(() => true).catch(() => false);
	const neuAria = await seite.evaluate(() => {
		const k = document.getElementById('oco-upload-button');
		return k ? k.getAttribute('aria-expanded') : null;
	});
	melde('Hochladen-Knopf (#oco-upload-button) öffnet Menü', neuMenue, 'aria-expanded=' + neuAria);
	await seite.keyboard.press('Escape');

	/* ---- Zeilenmenü + Detailleiste ------------------------------------ */
	phase = 'Zeilenmenü';
	console.log('== Zeilenmenü und Detailleiste ==');
	await klick("#app-content > div[id^='app-content-']:not(.hidden) tbody tr[data-file] td.filename .fileactions .action-menu");
	const menueDa = await seite.waitForSelector('.fileActionsMenu', { state: 'visible', timeout: 6000 })
		.then(() => true).catch(() => false);
	melde('Zeilenmenü öffnet', menueDa);
	if (menueDa) {
		await klick('.fileActionsMenu a[data-action="Details"]');
		const leiste = await seite.waitForFunction(() => {
			const sb = document.getElementById('app-sidebar');
			return !!(sb && !sb.classList.contains('disappear') && sb.offsetParent !== null);
		}, undefined, { timeout: 8000 }).then(() => true).catch(() => false);
		melde('Detailleiste öffnet über Zeilenmenü → Details', leiste);
		if (leiste) {
			await klick('#app-sidebar .icon-close');
			await seite.waitForFunction(() => {
				const sb = document.getElementById('app-sidebar');
				return !sb || sb.classList.contains('disappear') || sb.offsetParent === null;
			}, undefined, { timeout: 6000 }).catch(() => null);
		}
	}

	/* ---- Öffentlicher Link ohne Anmeldung ----------------------------- */
	phase = 'Public-Link';
	console.log('== Öffentlicher Link ==');
	const probe = await seite.evaluate(async (name) => {
		const t = document.head.getAttribute('data-requesttoken');
		await fetch(OC.linkToRemoteBase('webdav') + '/' + name, {
			method: 'PUT', headers: { requesttoken: t }, body: 'öffentliche Probe'
		});
		return new Promise((fertig) => {
			jQuery.ajax({
				url: OC.linkToOCS('apps/files_sharing/api/v1', 2) + 'shares',
				method: 'POST',
				data: { format: 'json', path: '/' + name, shareType: 3, permissions: 1 },
				headers: { 'OCS-APIREQUEST': 'true' },
			}).done((res) => fertig(res && res.ocs && res.ocs.data
				? { id: res.ocs.data.id, token: res.ocs.data.token } : null))
				.fail(() => fertig(null));
		});
	}, PROBE_LINK);
	melde('Probelink angelegt', !!(probe && probe.token), JSON.stringify(probe));
	if (probe && probe.token) {
		const gast = await browser.newContext({ viewport: { width: 1280, height: 800 } });
		const gastSeite = await gast.newPage();
		const gastFehler = [];
		gastSeite.on('pageerror', (e) => gastFehler.push(String(e).slice(0, 150)));
		gastSeite.on('console', (m) => { if (m.type() === 'error') { gastFehler.push('console: ' + m.text().slice(0, 150)); } });
		const antwort = await gastSeite.goto(BASIS + '/index.php/s/' + probe.token,
			{ waitUntil: 'domcontentloaded' });
		const gastM = await gastSeite.evaluate((name) => ({
			titelDa: document.body.textContent.indexOf(name) !== -1,
			downloadDa: !!document.querySelector('#download, .directDownload, a[href*="download"]'),
			login: !!document.getElementById('body-login'),
		}), PROBE_LINK).catch(() => ({ titelDa: false, downloadDa: false, login: null }));
		melde('Public-Link lädt ohne Anmeldung', antwort.status() === 200 && !gastM.login
			&& gastM.titelDa && gastM.downloadDa && gastFehler.length === 0,
			'HTTP ' + antwort.status() + ', Name=' + gastM.titelDa + ', Download=' + gastM.downloadDa
			+ ', Fehler=' + JSON.stringify(gastFehler));
		await gast.close();
	}

	/* ---- Upload + schneller Wechsel (A4) ------------------------------ */
	phase = 'Upload-Wechsel';
	console.log('== Upload + schneller Ansichtswechsel (A4) ==');
	const tmp = path.join(os.tmpdir(), PROBE_UPLOAD);
	fs.writeFileSync(tmp, 'gegenpruefung upload ' + Date.now());
	for (let runde = 1; runde <= 3; runde++) {
		await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
		await seite.waitForFunction(() => {
			const sicht = document.querySelector("#app-content > div[id^='app-content-']:not(.hidden)");
			return !!(window.OC && sicht && sicht.querySelector('tbody tr[data-file]'));
		}, undefined, { timeout: 20000 });
		const davor = seitenfehler.length;
		await seite.setInputFiles('#file_upload_start', tmp);
		// Sobald die Zeile da ist (= Upload fertig, Fortschrittsbalken blendet
		// gerade aus), sofort die Ansicht wechseln — exakt das A4-Fenster.
		await seite.waitForSelector('tbody tr[data-file="' + PROBE_UPLOAD + '"]',
			{ timeout: 15000 }).catch(() => null);
		await klick('#app-navigation li[data-id="favorites"] > a');
		await ansichtFertig('favorites');
		// dem fadeOut-Rückruf (400 ms) Zeit geben, dann Fehlerstand messen
		await seite.waitForFunction(() => true, undefined, { timeout: 100 }).catch(() => null);
		await seite.waitForTimeout(700);
		const neu = seitenfehler.slice(davor);
		melde('A4 Runde ' + runde + ': kein Seitenfehler', neu.length === 0, JSON.stringify(neu));
		// Aufräumen der Upload-Datei für die nächste Runde
		await seite.evaluate(async (name) => {
			const t = document.head.getAttribute('data-requesttoken');
			await fetch(OC.linkToRemoteBase('webdav') + '/' + name, {
				method: 'DELETE', headers: { requesttoken: t }
			});
		}, PROBE_UPLOAD).catch(() => null);
	}

	/* ---- Einstellungs-Navigation klebt -------------------------------- */
	phase = 'Einstellungen-Sticky';
	console.log('== Einstellungs-Navigation klebt ==');
	await seite.goto(BASIS + '/index.php/settings/personal?sectionid=security',
		{ waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#app-navigation', { state: 'visible', timeout: 15000 })
		.catch(() => null);
	const sticky = await seite.evaluate(() => {
		const nav = document.getElementById('app-navigation');
		if (!nav) { return null; }
		return { vorher: Math.round(nav.getBoundingClientRect().top),
			position: getComputedStyle(nav).position };
	});
	// echtes Rollen: Mausrad über der Inhaltsspalte
	await seite.mouse.move(900, 500);
	await seite.mouse.wheel(0, 1500);
	await seite.waitForTimeout(400);
	const stickyNach = await seite.evaluate(() => {
		const nav = document.getElementById('app-navigation');
		const content = document.getElementById('content');
		return { nachher: nav ? Math.round(nav.getBoundingClientRect().top) : null,
			gerollt: content ? Math.round(content.scrollTop) : null };
	});
	melde('Einstellungs-Navigation: Oberkante konstant beim Rollen',
		!!sticky && sticky.vorher === stickyNach.nachher && (stickyNach.gerollt || 0) > 0,
		'vorher=' + (sticky && sticky.vorher) + ', nachher=' + stickyNach.nachher
		+ ', position=' + (sticky && sticky.position) + ', gerollt=' + stickyNach.gerollt);

	/* ---- Aufräumen ---------------------------------------------------- */
	phase = 'Aufräumen';
	console.log('== Aufräumen ==');
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await seite.waitForFunction(() => !!(window.OC && OC.linkToRemoteBase));
	await seite.evaluate(async ([datei1, datei2]) => {
		const t = document.head.getAttribute('data-requesttoken');
		for (const name of [datei1, datei2]) {
			await fetch(OC.linkToRemoteBase('webdav') + '/' + name, {
				method: 'DELETE', headers: { requesttoken: t }
			}).catch(() => null);
		}
		const uid = OC.getCurrentUser().uid;
		const antwort = await fetch(OC.linkToRemoteBase('dav') + '/trash-bin/' + uid + '/', {
			method: 'PROPFIND', headers: { requesttoken: t, Depth: '1' }
		});
		const text = await antwort.text();
		const dok = new DOMParser().parseFromString(text, 'application/xml');
		for (const e of [...dok.getElementsByTagNameNS('DAV:', 'response')]) {
			const href = e.getElementsByTagNameNS('DAV:', 'href')[0].textContent;
			const feld = e.getElementsByTagNameNS('http://owncloud.org/ns', 'trashbin-original-filename')[0];
			const name = feld ? feld.textContent : '';
			if (name === datei1 || name === datei2) {
				await fetch(href, { method: 'DELETE', headers: { requesttoken: t } });
			}
		}
	}, [PROBE_LINK, PROBE_UPLOAD]).catch((e) => console.log('  --   Aufräumen: ' + e));
	try { fs.unlinkSync(tmp); } catch (e) { /* egal */ }

	console.log('\n== Seitenfehler gesamt: ' + seitenfehler.length + ' ==');
	seitenfehler.slice(0, 15).forEach((f) => console.log('  !!   ' + f));
	console.log('== Abweichungen: ' + fehler.length + ' ==');
	fehler.forEach((f) => console.log('  !!   ' + f));
	await browser.close();
	process.exit(fehler.length ? 1 : 0);
})().catch((e) => { console.error('abgebrochen: ' + e); process.exit(2); });
