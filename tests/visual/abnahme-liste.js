/**
 * Abnahme der gemeldeten Befunde - jeder Punkt live gemessen, mit Screenshot.
 *
 *   OC_PASSWORD=... [OC_BASIS=http://172.16.17.252] node tests/visual/abnahme-liste.js
 *
 * Misst mit zwei Geraetepunkten je Pixel: mehrere Befunde (das Kreuz am
 * Tag-Chip) waren auf einem einfachen Schirm unsichtbar und nur auf einem
 * heutigen Laptop zu sehen.
 */
const { chromium } = require('playwright');
const BASIS = process.env.OC_BASIS || 'http://127.0.0.1:18130';
const PW = process.env.OC_PASSWORD;
const AUS = process.env.AUS || '.';
const MARKE = process.env.MARKE || 'lokal';

let fehler = 0;
let uebersprungen = 0;
const ergebnisse = [];
function pruefe(nr, name, ok, info) {
	console.log((ok ? 'PASS ' : 'FAIL ') + nr + ' ' + name + (info !== undefined ? '  ' + JSON.stringify(info).slice(0, 200) : ''));
	ergebnisse.push({ nr, name, ok });
	if (!ok) { fehler++; }
}

/**
 * Fuer Pruefungen, deren Voraussetzung auf dieser Instanz fehlt (App nicht
 * installiert, unsicherer Ursprung). Ein Fehlschlag waere hier gelogen - ein
 * stilles PASS aber auch, weil dann niemand merkt, dass nichts gemessen wurde.
 */
function ueberspringe(nr, name, grund) {
	console.log('SKIP ' + nr + ' ' + name + '  ' + grund);
	ergebnisse.push({ nr, name, ok: null, grund });
	uebersprungen++;
}

async function detailleiste(seite, datei, reiter) {
	await seite.goto(BASIS + '/index.php/apps/files/?dir=%2F', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#fileList tr[data-file="' + datei + '"]');
	await seite.click('#fileList tr[data-file="' + datei + '"] .action-menu');
	await seite.waitForTimeout(400);
	await seite.locator('.fileActionsMenu a:visible').filter({ hasText: /Details/ }).first().click();
	await seite.waitForSelector('#app-sidebar .tabHeaders');
	await seite.waitForTimeout(600);
	if (await seite.locator('#app-sidebar .oco-segment-more-button').count()) {
		await seite.click('#app-sidebar .oco-segment-more-button');
		await seite.waitForTimeout(300);
	}
	await seite.evaluate((id) => {
		const a = document.querySelector('#app-sidebar .tabHeader[data-tabid="' + id + '"] a');
		if (a) { a.click(); }
	}, reiter);
	await seite.waitForTimeout(1200);
}

/**
 * Legt eine Probedatei an und haengt ein Systemetikett daran. Ohne das misst
 * Pruefung 4 nichts: das Kreuz gibt es nur an einem gesetzten Etikett, und die
 * Testinstanzen verlieren ihre Etiketten bei jedem Neuaufbau.
 */
async function tagsSicherstellen(anfrage) {
	const kopf = { Authorization: 'Basic ' + Buffer.from('admin:' + PW).toString('base64') };
	const xml = { ...kopf, 'Content-Type': 'application/xml' };
	// Pruefung 6 und 10 brauchen einen Ordner mit Inhalt.
	await anfrage.fetch(BASIS + '/remote.php/webdav/Beispielordner', { method: 'MKCOL', headers: kopf });
	for (const name of ['inhalt.txt', 'zweite.txt']) {
		await anfrage.fetch(BASIS + '/remote.php/webdav/Beispielordner/' + name, { method: 'PUT', headers: kopf, data: 'Probe' });
	}
	await anfrage.fetch(BASIS + '/remote.php/webdav/tagprobe.txt', { method: 'PUT', headers: kopf, data: 'Tag-Probe' });
	const eigenschaften = await anfrage.fetch(BASIS + '/remote.php/webdav/tagprobe.txt', {
		method: 'PROPFIND', headers: { ...xml, Depth: '0' },
		data: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><oc:fileid/></d:prop></d:propfind>',
	});
	const dateiId = ((await eigenschaften.text()).match(/<oc:fileid>(\d+)<\/oc:fileid>/) || [])[1];
	if (!dateiId) { return null; }
	// 409 heisst: das Etikett gibt es schon - dann reicht die Liste unten.
	await anfrage.fetch(BASIS + '/remote.php/dav/systemtags/', {
		method: 'POST', headers: { ...kopf, 'Content-Type': 'application/json' },
		data: JSON.stringify({ name: 'Abnahme', userVisible: true, userAssignable: true }),
	});
	const liste = await anfrage.fetch(BASIS + '/remote.php/dav/systemtags/', {
		method: 'PROPFIND', headers: { ...xml, Depth: '1' },
		data: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><oc:id/><oc:display-name/></d:prop></d:propfind>',
	});
	const tagId = ((await liste.text()).match(/<oc:id>(\d+)<\/oc:id>\s*<oc:display-name>Abnahme</) || [])[1];
	if (!tagId) { return null; }
	await anfrage.fetch(BASIS + '/remote.php/dav/systemtags-relations/files/' + dateiId + '/' + tagId, { method: 'PUT', headers: kopf });
	return 'tagprobe.txt';
}

/** Welche Apps laufen hier? Danach richtet sich, was geprueft werden kann. */
async function aktiveApps(anfrage) {
	const antwort = await anfrage.fetch(BASIS + '/ocs/v2.php/cloud/apps?filter=enabled&format=json', {
		headers: { Authorization: 'Basic ' + Buffer.from('admin:' + PW).toString('base64'), 'OCS-APIREQUEST': 'true' },
	});
	try { return new Set(JSON.parse(await antwort.text()).ocs.data.apps); } catch (e) { return new Set(); }
}

(async () => {
	const browser = await chromium.launch({ headless: true });
	// ignoreHTTPSErrors: der Testserver traegt ein selbstsigniertes Zertifikat
	// (kein oeffentliches DNS, siehe BWTalk/server/tls-einrichten.sh). Ohne das
	// bricht der Lauf gegen https:// schon an der Anmeldeseite ab.
	const ctx = await browser.newContext({
		viewport: { width: 1500, height: 1000 },
		deviceScaleFactor: 2,
		permissions: ['clipboard-read', 'clipboard-write'],
		ignoreHTTPSErrors: true,
	});
	const seite = await ctx.newPage();
	seite.setDefaultTimeout(30000);
	const jsFehler = [];
	// Mit der Adresse: eine Meldung ohne Fundort kostet beim Nachgehen mehr
	// Zeit als die Meldung selbst wert ist.
	seite.on('pageerror', (e) => jsFehler.push(e.message.slice(0, 100) + ' @ ' + seite.url().replace(BASIS, '').slice(0, 60)));

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', 'admin');
	await seite.fill('#password', PW);
	await seite.click('#submit');
	await seite.waitForSelector('#oco-sidebar, #app-navigation');
	const apps = await aktiveApps(ctx.request);
	console.log('== Abnahme auf ' + BASIS + ' (' + MARKE + ') ==');

	// (1) Seitenleiste: Menue, Theming, KI-Symbol
	await seite.evaluate(() => localStorage.setItem('oco-apps-gruppe', 'offen'));
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#oco-apps-liste');
	await seite.waitForTimeout(2500);
	const nav = await seite.evaluate(() => ({
		titel: (document.querySelector('#oco-apps-klapp span') || {}).textContent.trim(),
		eintraege: [...document.querySelectorAll('#oco-apps-liste li a')].map((a) => a.textContent.trim()),
		kiSymbol: !!document.querySelector('#oco-apps-liste #ai-assist-nav img.oco-icon'),
	}));
	pruefe('1a', 'Gruppe heisst "Menue"', nav.titel === 'Menü', nav.titel);
	if (apps.has('theme-owncloudonline')) {
		pruefe('1b', 'Theming steht im Menue', nav.eintraege.includes('Theming'), nav.eintraege);
	} else {
		ueberspringe('1b', 'Theming steht im Menue', 'Theme-App auf dieser Instanz nicht installiert');
	}
	if (apps.has('ai_documents')) {
		pruefe('1c', 'KI-Assistent hat ein Symbol', nav.kiSymbol, { symbol: nav.kiSymbol });
	} else {
		ueberspringe('1c', 'KI-Assistent hat ein Symbol', 'ai_documents auf dieser Instanz nicht installiert');
	}
	await seite.screenshot({ path: AUS + '/abnahme-' + MARKE + '-1-menue.png', clip: { x: 0, y: 0, width: 250, height: 950 } });

	// (2) Startseite: keine BWTalk-Spalte, Kacheln mit Plakette
	await seite.goto(BASIS + '/index.php/apps/dashboard/', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('.oco-dash-card');
	await seite.waitForTimeout(2500);
	const start = await seite.evaluate(() => ({
		bwtalk: !!document.querySelector('.bwtalk-dash, #oco-dash-plugins .bwtalk-dash'),
		karten: [...document.querySelectorAll('.oco-dash-card')].map((k) => ({
			mime: k.dataset.mime,
			scrollto: /scrollto=/.test(k.getAttribute('href')),
			plakette: !!k.querySelector('.oco-dash-card-glyph'),
			vorschau: k.querySelector('.oco-dash-card-preview').classList.contains('oco-has-preview'),
		})),
	}));
	pruefe('2a', 'Keine BWTalk-Spalte auf der Startseite', !start.bwtalk);
	pruefe('2b', 'Kacheln: Plakette statt Streifenmuster, Sprung markiert', start.karten.length > 0 && start.karten.every((k) => k.scrollto && (k.plakette || k.vorschau)), start.karten.slice(0, 3));
	await seite.screenshot({ path: AUS + '/abnahme-' + MARKE + '-2-start.png', clip: { x: 250, y: 60, width: 1000, height: 260 } });

	// (3) Sprung markiert die Datei
	await seite.locator('.oco-dash-card').first().click();
	await seite.waitForSelector('#fileList tr', { timeout: 20000 });
	await seite.waitForTimeout(2000);
	const markiert = await seite.evaluate(() => {
		const tr = document.querySelector('#fileList tr.searchresult');
		return tr ? { datei: tr.getAttribute('data-file'), bg: getComputedStyle(tr).backgroundColor, balken: getComputedStyle(tr.querySelector('td:first-child')).boxShadow.slice(0, 40) } : null;
	});
	pruefe('3', 'Angesprungene Datei ist markiert', !!(markiert && /207, 247, 238/.test(markiert.bg)), markiert);

	// (4) Kreuz am Tag-Chip - der Befund, der auf einfachen Schirmen unsichtbar war
	const tagDatei = await tagsSicherstellen(ctx.request);
	if (tagDatei) {
		await detailleiste(seite, tagDatei, 'systemTagsTabView');
		const kreuz = await seite.evaluate(() => {
			const k = document.querySelector('#app-sidebar .systemtags-select2-container .select2-search-choice-close');
			if (!k) { return null; }
			const c = getComputedStyle(k);
			const r = k.getBoundingClientRect();
			return { display: c.display, bild: c.backgroundImage.replace(/.*\//, '').replace(/["')]/g, ''), w: Math.round(r.width), h: Math.round(r.height) };
		});
		pruefe('4', 'Kreuz am Tag-Chip sichtbar (close.svg, 24x24)', !!(kreuz && kreuz.display === 'block' && /close\.svg/.test(kreuz.bild) && kreuz.w === 24), kreuz);
		const box = await seite.locator('#app-sidebar .systemtags-select2-container').boundingBox();
		if (box) { await seite.screenshot({ path: AUS + '/abnahme-' + MARKE + '-4-tags.png', clip: { x: box.x - 5, y: box.y - 5, width: box.width + 10, height: Math.min(box.height + 10, 120) } }); }
	} else {
		pruefe('4', 'Datei mit Tags vorhanden', false, 'keine Probedatei');
	}

	// (5) "Mit Dir geteilt": eigene Spalte, Aktionen in der Namenszelle
	await seite.goto(BASIS + '/index.php/apps/files/?view=sharingin', { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(3000);
	const geteilt = await seite.evaluate(() => {
		const kopf = [...document.querySelectorAll('#filestable thead th')].filter((t) => t.offsetParent !== null).map((t) => t.textContent.trim());
		const tr = document.querySelector('#fileList tr[data-file]');
		if (!tr) { return { kopf, zeilen: 0 }; }
		const owner = tr.querySelector('td.share-owner');
		const aktionen = tr.querySelector('.fileactions');
		const name = tr.querySelector('td.filename');
		return {
			kopf,
			zeilen: 1,
			ownerSpalte: owner ? { text: owner.textContent.trim(), w: Math.round(owner.getBoundingClientRect().width), abgeschnitten: owner.scrollWidth > owner.clientWidth + 1 } : null,
			aktionenInNamenszelle: !!(aktionen && name && name.contains(aktionen)),
			zeilenhoehe: Math.round(tr.getBoundingClientRect().height),
		};
	});
	if (geteilt.zeilen === 0) {
		ueberspringe('5', 'Spalte "Geteilt von"', 'keine eingehende Freigabe auf dieser Instanz');
	} else {
		pruefe('5a', 'Spalte "Geteilt von" im Kopf', geteilt.kopf.some((k) => /Geteilt von|Shared by/.test(k)), geteilt.kopf);
		pruefe('5b', 'Freigebender ungekuerzt in eigener Spalte', !!geteilt.ownerSpalte && !geteilt.ownerSpalte.abgeschnitten && geteilt.ownerSpalte.text.length > 0, geteilt.ownerSpalte);
		pruefe('5c', 'Aktionen stehen in der Namenszelle (kein Umbruch)', geteilt.aktionenInNamenszelle, { inNamenszelle: geteilt.aktionenInNamenszelle, hoehe: geteilt.zeilenhoehe });
	}
	await seite.screenshot({ path: AUS + '/abnahme-' + MARKE + '-5-geteilt.png', clip: { x: 250, y: 60, width: 1240, height: 320 } });

	// (6) Ordner mit mehreren Freigaben: Symbol neben den Punkten, nicht darunter
	await seite.goto(BASIS + '/index.php/apps/files/?dir=%2FBeispielordner', { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(2500);
	const ordner = await seite.evaluate(() => {
		const zeilen = [...document.querySelectorAll('#fileList tr[data-file]')];
		return zeilen.slice(0, 4).map((tr) => {
			const teile = [...tr.querySelectorAll('.fileactions .action')].map((a) => Math.round(a.getBoundingClientRect().y));
			// Das Freigabe-Abzeichen ist KEIN Element, sondern ::after an der
			// Vorschau (apps/files/css/files.css). Es haengt sich an den
			// naechsten positionierten Vorfahren - steht die Vorschau auf
			// `static`, ist das die ganze Namenszelle, und das Abzeichen landet
			// unten rechts unter dem Drei-Punkte-Menue. Genau so war es
			// gemeldet, und genau das konnte die Messung oben nicht sehen:
			// querySelectorAll findet keine Pseudoelemente.
			const vorschau = tr.querySelector('td.filename .thumbnail');
			return {
				datei: tr.getAttribute('data-file'),
				aktionenY: [...new Set(teile)],
				hoehe: Math.round(tr.getBoundingClientRect().height),
				abzeichen: vorschau && vorschau.classList.contains('sharetree-item')
					? { anker: getComputedStyle(vorschau).position, breite: getComputedStyle(vorschau, '::after').width }
					: null,
			};
		});
	});
	const abzeichenLos = ordner.filter((z) => z.abzeichen && z.abzeichen.anker === 'static');
	pruefe('6a', 'Zeilenaktionen stehen nebeneinander, nicht untereinander', ordner.every((z) => z.aktionenY.length <= 1 && z.hoehe <= 60), ordner.map((z) => ({ d: z.datei, y: z.aktionenY, h: z.hoehe })));
	pruefe('6b', 'Freigabe-Abzeichen haengt an der Vorschau, nicht an der Zelle', abzeichenLos.length === 0, { geprueft: ordner.filter((z) => z.abzeichen).length, ohneAnker: abzeichenLos });
	await seite.screenshot({ path: AUS + '/abnahme-' + MARKE + '-6-ordner.png', clip: { x: 250, y: 60, width: 1240, height: 400 } });

	// (7) Einstellungen: Kartenabstaende, Textrhythmus, Kaestchen
	const abstaende = async (bereich) => {
		await seite.goto(BASIS + '/index.php/settings/admin?sectionid=' + bereich, { waitUntil: 'domcontentloaded' });
		await seite.waitForTimeout(2200);
		return seite.evaluate(() => {
			const k = [...document.querySelectorAll('#app-content > .section, #app-content > div > .section')].filter((e) => e.offsetParent !== null);
			const l = [];
			for (let i = 1; i < k.length; i++) {
				const a = k[i - 1].getBoundingClientRect();
				const b = k[i].getBoundingClientRect();
				if (Math.abs(a.x - b.x) < 5) { l.push(Math.round(b.y - a.bottom)); }
			}
			return l;
		});
	};
	for (const [nr, b] of [['7a', 'authentication'], ['7b', 'workflow']]) {
		const l = await abstaende(b);
		if (l.length === 0) {
			ueberspringe(nr, 'Kartenabstand ' + b, 'weniger als zwei Karten in diesem Bereich');
		} else {
			pruefe(nr, 'Kartenabstand ' + b, l.every((x) => x >= 18), l);
		}
	}
	await seite.screenshot({ path: AUS + '/abnahme-' + MARKE + '-7-auth.png', clip: { x: 250, y: 60, width: 1240, height: 700 } });

	// (8) Sicherheit: Passwortrichtlinien lesbar, Kaestchen mit Abstand
	await seite.goto(BASIS + '/index.php/settings/admin?sectionid=security', { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(2500);
	/**
	 * Der Abstand entsteht in zwei verschiedenen Mustern: die Schalterzeilen
	 * setzen das Label auf `display: flex` und trennen Schalter (36er ::before)
	 * und Text ueber `column-gap`, die schlichten Kaestchen (16er/20er ::before)
	 * ueber `margin-right` am ::before. Wer nur den Rand misst, liest bei den
	 * Schalterzeilen zu Recht 0 und meldet einen Fehler, den es nicht gibt.
	 */
	const kastenLuecken = () => [...document.querySelectorAll('#app-content input[type=checkbox].checkbox + label, #app-content input[type=radio].radio + label')]
		.filter((l) => l.offsetParent !== null)
		.map((l) => {
			const vor = getComputedStyle(l, '::before');
			const eigen = getComputedStyle(l);
			const schalter = parseFloat(vor.width) > 24;
			return {
				text: l.textContent.trim().slice(0, 30),
				muster: schalter ? 'schalter' : 'kaestchen',
				luecke: schalter ? parseFloat(eigen.columnGap) || 0 : parseFloat(vor.marginRight) || 0,
			};
		});
	const sicherheit = await seite.evaluate((fn) => {
		const zahl = document.querySelector('#password-policy input[type=number]');
		const zeilen = [...document.querySelectorAll('#password-policy li')].map((li) => Math.round(li.getBoundingClientRect().x));
		return {
			zahlenfeld: zahl ? { w: Math.round(zahl.getBoundingClientRect().width), inhalt: zahl.clientWidth - 16, sichtbar: zahl.scrollWidth <= zahl.clientWidth + 2 } : null,
			kaesten: new Function('return (' + fn + ')()')(),
			spuren: [...new Set(zeilen)].length,
		};
	}, kastenLuecken.toString());
	if (apps.has('password_policy')) {
		pruefe('8a', 'Passwortrichtlinien: Zahl im Feld sichtbar', !!(sicherheit.zahlenfeld && sicherheit.zahlenfeld.sichtbar && sicherheit.zahlenfeld.inhalt >= 30), sicherheit.zahlenfeld);
		pruefe('8b', 'Passwortrichtlinien: eine gemeinsame Spur', sicherheit.spuren >= 1 && sicherheit.spuren <= 2, { spuren: sicherheit.spuren });
	} else {
		ueberspringe('8a/8b', 'Passwortrichtlinien', 'password_policy auf dieser Instanz nicht installiert');
	}
	await seite.screenshot({ path: AUS + '/abnahme-' + MARKE + '-8-sicherheit.png', clip: { x: 250, y: 60, width: 1240, height: 900 } });
	// Zusaetzlich die Seite mit den gemeldeten Faellen (WND-Kaestchen, OAuth 2.0).
	await seite.goto(BASIS + '/index.php/settings/admin?sectionid=authentication', { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(2200);
	const kaestenAuth = await seite.evaluate((fn) => new Function('return (' + fn + ')()')(), kastenLuecken.toString());
	const alleKaesten = [...sicherheit.kaesten, ...kaestenAuth];
	const zuEng = alleKaesten.filter((k) => k.luecke < 6);
	pruefe('8c', 'Kaestchen und Schalter halten Abstand zum Text', alleKaesten.length > 0 && zuEng.length === 0, { geprueft: alleKaesten.length, zuEng });

	// (9) Link-Dialog: neues Design, Passwortgenerator, Mailfeld
	await detailleiste(seite, 'welcome.txt', 'shareTabView');
	const knopf = seite.locator('#app-sidebar button, #app-sidebar a').filter({ hasText: /Öffentlichen Link erstellen|Create public link/ }).first();
	if (await knopf.count()) {
		await knopf.click();
		await seite.waitForSelector('.oc-dialog .linkPassText');
		await seite.waitForTimeout(800);
		const dlg = await seite.evaluate(() => {
			const f = document.querySelector('.oc-dialog input[name=linkName]');
			const r = document.querySelector('.oc-dialog input[type=radio]');
			const c = getComputedStyle(f);
			return {
				feldHoehe: Math.round(f.getBoundingClientRect().height),
				feldRand: c.borderColor,
				radio: r ? Math.round(r.getBoundingClientRect().width) : null,
				knoepfe: document.querySelectorAll('.oc-dialog .linkPass--knopf').length,
				mailfeld: !!document.querySelector('.oc-dialog .mailView form'),
			};
		});
		pruefe('9a', 'Link-Dialog im neuen Design (40er Felder, 24er Waehler)', dlg.feldHoehe === 40 && dlg.radio === 24, dlg);
		pruefe('9b', 'Passwortgenerator mit drei Knoepfen', dlg.knoepfe === 3, { knoepfe: dlg.knoepfe });
		// Erzeugen + Kopieren wirklich ausfuehren
		await seite.click('.oc-dialog .linkPassGenerate');
		await seite.waitForTimeout(400);
		const erzeugt = await seite.evaluate(() => document.querySelector('.oc-dialog .linkPassText').value);
		await seite.click('.oc-dialog .linkPassCopy');
		await seite.waitForTimeout(500);
		// navigator.clipboard gibt es nur an sicheren Urspruengen (https oder
		// localhost). Ueber die IP des Servers ist das Objekt schlicht nicht da.
		const ablage = await seite.evaluate(() => (navigator.clipboard ? navigator.clipboard.readText() : null));
		if (ablage === null) {
			pruefe('9c', 'Passwort erzeugt', erzeugt.length >= 20, { laenge: erzeugt.length });
			ueberspringe('9c+', 'Passwort in der Zwischenablage', 'unsicherer Ursprung - keine Zwischenablage im Browser');
		} else {
			pruefe('9c', 'Passwort erzeugt und kopiert', erzeugt.length >= 20 && ablage === erzeugt, { laenge: erzeugt.length, kopiert: ablage === erzeugt });
		}
		await seite.screenshot({ path: AUS + '/abnahme-' + MARKE + '-9-linkdialog.png' });
		await seite.keyboard.press('Escape');
		await seite.waitForTimeout(600);
	} else {
		pruefe('9a', 'Link-Dialog erreichbar', false, 'kein Knopf');
	}

	// (10) Verschieben-Dialog: Pfadleiste mit Abstand, Liste gestaltet
	await seite.goto(BASIS + '/index.php/apps/files/?dir=%2FBeispielordner', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#fileList tr[data-file]');
	await seite.waitForTimeout(800);
	await seite.click('#fileList tr[data-file]:first-child .action-menu');
	await seite.waitForTimeout(400);
	await seite.locator('.fileActionsMenu a:visible').filter({ hasText: /Verschieben|Move/ }).first().click();
	await seite.waitForSelector('#oc-dialog-filepicker-content .dirtree');
	await seite.waitForTimeout(900);
	const picker = await seite.evaluate(() => {
		const teile = [...document.querySelectorAll('#oc-dialog-filepicker-content .dirtree > *')].map((e) => {
			const r = e.getBoundingClientRect();
			return { t: e.textContent.trim().slice(0, 18), x: Math.round(r.x), r: Math.round(r.right) };
		});
		return {
			wurzel: teile[0] ? teile[0].t : null,
			luecke: teile.length > 1 ? teile[1].x - teile[0].r : null,
			listeRand: getComputedStyle(document.querySelector('#oc-dialog-filepicker-content .filelist')).borderTopWidth,
		};
	});
	pruefe('10', 'Verschieben-Dialog: "Alle Dateien" mit Abstand, Liste gerahmt', picker.wurzel === 'Alle Dateien' && picker.luecke >= 4 && picker.listeRand !== '0px', picker);
	await seite.screenshot({ path: AUS + '/abnahme-' + MARKE + '-10-verschieben.png' });
	await seite.keyboard.press('Escape');

	// (12) Startseite: hochladen, oeffnen, Vorschau in der Liste
	await seite.goto(BASIS + '/index.php/apps/dashboard/', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('.oco-dash-bereit', { timeout: 60000 });
	await seite.waitForTimeout(1500);

	// Hochladen haengt seit dem Neu-Menue am Menueeintrag; geprueft wird hier
	// der Weg, den das Ablegen benutzt (verstecktes Dateifeld).
	pruefe('12a', 'Hochladeweg auf der Startseite vorhanden',
		await seite.locator('#file_upload_start').count() > 0 && await seite.locator('.oco-dash-neu').count() > 0);

	// Ablegen nachstellen: die Flaeche muss erscheinen, die Datei ankommen.
	const abgelegt = await seite.evaluate(async () => {
		const dt = new DataTransfer();
		dt.items.add(new File(['Abnahme'], 'abnahme-ablage.txt', { type: 'text/plain' }));
		document.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true }));
		const sichtbar = !document.getElementById('oco-dash-drop').hidden;
		document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
		return sichtbar;
	});
	pruefe('12b', 'Ablageflaeche erscheint beim Ziehen', abgelegt);
	await seite.waitForTimeout(4000);
	const angekommen = await seite.evaluate(async () => {
		const a = await fetch('/remote.php/dav/files/admin/abnahme-ablage.txt', {
			method: 'HEAD', credentials: 'same-origin', headers: { requesttoken: OC.requestToken },
		});
		return a.status;
	});
	pruefe('12c', 'Abgelegte Datei liegt im Wurzelordner', angekommen >= 200 && angekommen < 300, angekommen);

	await seite.goto(BASIS + '/index.php/apps/dashboard/', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('.oco-dash-bereit', { timeout: 60000 });
	await seite.waitForTimeout(1500);
	const startseite = await seite.evaluate(() => ({
		kachelOeffnet: /openfile=/.test((document.querySelector('.oco-dash-card') || {}).getAttribute('href') || ''),
		menueOeffnen: !!document.querySelector('.oco-row-action[data-action="open"]'),
		bilder: [...document.querySelectorAll('.oco-table-row[data-mime^="image/"]')].length,
		mitVorschau: [...document.querySelectorAll('.oco-table-row .oco-file-icon.oco-has-preview')].length,
	}));
	pruefe('12d', 'Kachel oeffnet die Datei, Zeilenmenue bietet Oeffnen', startseite.kachelOeffnet && startseite.menueOeffnen, startseite);
	pruefe('12e', 'Bilder in der Startliste tragen ihre Vorschau', startseite.bilder === 0 || startseite.mitVorschau === startseite.bilder, startseite);
	await seite.screenshot({ path: AUS + '/abnahme-' + MARKE + '-12-start.png', clip: { x: 250, y: 60, width: 1240, height: 700 } });

	// (13) Medienbetrachter: Overlay liegt im Bild, nicht darunter
	// Erst in den Kacheln suchen, sonst in der Liste "Meine Dateien" - dort
	// steht immer ein Bild, auch wenn zuletzt nur Text bearbeitet wurde.
	const bildZiel = await seite.evaluate(() => {
		const kachel = [...document.querySelectorAll('.oco-dash-card')].find((x) => /^image\//.test(x.getAttribute('data-mime') || ''));
		if (kachel) { return kachel.getAttribute('href'); }
		const zeile = [...document.querySelectorAll('.oco-table-row[data-mime]')].find((x) => /^image\//.test(x.getAttribute('data-mime') || ''));
		if (!zeile) { return null; }
		const verweis = zeile.querySelector('.oco-row-link');
		return verweis ? verweis.getAttribute('href') + '&openfile=' + encodeURIComponent(zeile.getAttribute('data-name')) : null;
	});
	if (bildZiel) {
		await seite.goto(BASIS + bildZiel, { waitUntil: 'domcontentloaded' });
		await seite.waitForTimeout(6000);
		const betrachter = await seite.evaluate(() => {
			const w = document.querySelector('#files_mediaviewer .wrapper') || document.querySelector('#slideshow');
			if (!w) { return null; }
			const r = w.getBoundingClientRect();
			return { y: Math.round(r.y), h: Math.round(r.height), sicht: getComputedStyle(w).display };
		});
		pruefe('13', 'Betrachter oeffnet sich im sichtbaren Bereich', !!(betrachter && betrachter.h > 200 && betrachter.y < 50), betrachter);
		await seite.screenshot({ path: AUS + '/abnahme-' + MARKE + '-13-betrachter.png' });
	} else {
		ueberspringe('13', 'Medienbetrachter', 'kein Bild in "Zuletzt verwendet"');
	}

	// Aufraeumen: die abgelegte Probe wieder entfernen
	await seite.evaluate(async () => {
		await fetch('/remote.php/dav/files/admin/abnahme-ablage.txt', {
			method: 'DELETE', credentials: 'same-origin', headers: { requesttoken: OC.requestToken },
		});
	});

	// (14) "Zuletzt verwendet" zaehlt auch Herunterladen und Oeffnen
	const startliste = async () => seite.evaluate(async (basis) => {
		const a = await fetch(basis + '/index.php/apps/dashboard/', { credentials: 'same-origin' });
		const html = await a.text();
		return [...html.matchAll(/class="oco-dash-card-name">([^<]+)</g)].map((m) => m[1]);
	}, BASIS);

	const vorHerunterladen = await startliste();
	// Eine Datei nehmen, die NICHT schon vorn steht - sonst beweist der Lauf nichts.
	const kandidat = await seite.evaluate(async ([basis, vorn]) => {
		const a = await fetch(basis + '/remote.php/dav/files/' + encodeURIComponent(OC.getCurrentUser().uid) + '/', {
			method: 'PROPFIND',
			headers: { Depth: '1', requesttoken: OC.requestToken },
			credentials: 'same-origin',
		});
		const text = await a.text();
		const namen = [...text.matchAll(/<d:href>[^<]*\/([^/<]+)<\/d:href>/g)]
			.map((m) => decodeURIComponent(m[1]))
			.filter((n) => /\.[a-z0-9]+$/i.test(n));
		return namen.find((n) => !vorn.includes(n)) || null;
	}, [BASIS, vorHerunterladen]);

	if (kandidat) {
		const geladen = await seite.evaluate(async ([basis, name]) => {
			const a = await fetch(basis + '/remote.php/webdav/' + encodeURIComponent(name), {
				credentials: 'same-origin',
				headers: { requesttoken: OC.requestToken },
			});
			await a.blob();
			return a.status;
		}, [BASIS, kandidat]);
		await seite.waitForTimeout(1200);
		const nachHerunterladen = await startliste();
		pruefe('14a', 'Heruntergeladene Datei steht in "Zuletzt verwendet" vorn',
			geladen === 200 && nachHerunterladen[0] === kandidat,
			{ datei: kandidat, status: geladen, jetzt: nachHerunterladen.slice(0, 3) });

		// Vorschauen sind kein Benutzen: Startseite und Dateiliste laden viele
		// Miniaturen - die Reihenfolge darf sich davon nicht aendern.
		await seite.goto(BASIS + '/index.php/apps/dashboard/', { waitUntil: 'networkidle' });
		await seite.waitForTimeout(2500);
		await seite.goto(BASIS + '/index.php/apps/files/?dir=%2F', { waitUntil: 'networkidle' });
		await seite.waitForTimeout(2500);
		const nachVorschauen = await startliste();
		pruefe('14b', 'Vorschauen zaehlen nicht als Benutzen',
			JSON.stringify(nachVorschauen) === JSON.stringify(nachHerunterladen),
			{ vorher: nachHerunterladen.slice(0, 3), nachher: nachVorschauen.slice(0, 3) });
	} else {
		ueberspringe('14', 'Zuletzt verwendet nach Herunterladen', 'keine Datei ausserhalb der ersten Kacheln');
	}

	// (15) Startseite: "Neu" legt Ordner an - wie in "Alle Dateien"
	await seite.goto(BASIS + '/index.php/apps/dashboard/', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('.oco-dash-bereit', { timeout: 60000 });
	await seite.waitForTimeout(1200);
	pruefe('15a', 'Neu-Knopf auf der Startseite', await seite.locator('.oco-dash-neu').count() > 0);
	await seite.click('.oco-dash-neu');
	await seite.waitForTimeout(500);
	const neuEintraege = await seite.evaluate(() => [...document.querySelectorAll('#oco-dash-neu-menue .oco-row-action')].map((e) => e.textContent.trim()));
	pruefe('15b', 'Menue bietet Ordner und Hochladen', neuEintraege.length === 2, neuEintraege);

	const ordnerName = 'Abnahme-Ordner-' + String(Date.now()).slice(-6);
	await seite.evaluate(() => document.querySelector('#oco-dash-neu-menue [data-action="ordner"]').click());
	await seite.waitForTimeout(800);
	const namensfeld = seite.locator('.oc-dialog input[type=text]').first();
	if (await namensfeld.count()) {
		await namensfeld.fill(ordnerName);
		await seite.locator('.oc-dialog button.primary, .oc-dialog .oc-dialog-buttonrow button').last().click();
		await seite.waitForTimeout(4000);
	}
	const ordnerDa = await seite.evaluate(async (name) => {
		const a = await fetch('/remote.php/dav/files/admin/' + encodeURIComponent(name), {
			method: 'PROPFIND', headers: { Depth: '0', requesttoken: OC.requestToken }, credentials: 'same-origin',
		});
		return a.status;
	}, ordnerName);
	pruefe('15c', 'Angelegter Ordner liegt im Wurzelordner', ordnerDa === 207, { name: ordnerName, status: ordnerDa });
	await seite.evaluate(async (name) => {
		await fetch('/remote.php/dav/files/admin/' + encodeURIComponent(name), {
			method: 'DELETE', headers: { requesttoken: OC.requestToken }, credentials: 'same-origin',
		});
	}, ordnerName);

	// (16) Wer von der Startseite oeffnet, landet nach dem Schliessen wieder dort
	await seite.goto(BASIS + '/index.php/apps/dashboard/', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('.oco-dash-bereit', { timeout: 60000 });
	await seite.waitForTimeout(1000);
	const rueckZiel = await seite.evaluate(() => {
		const k = [...document.querySelectorAll('.oco-dash-card')].find((x) => /^image\//.test(x.getAttribute('data-mime') || ''));
		return k ? k.getAttribute('href') : null;
	});
	if (rueckZiel) {
		pruefe('16a', 'Kachel traegt den Rueckweg', /back=dashboard/.test(rueckZiel), rueckZiel.slice(-40));
		await seite.goto(BASIS + rueckZiel, { waitUntil: 'domcontentloaded' });
		await seite.waitForTimeout(6000);
		const betrachterOffen = await seite.evaluate(() => !!document.querySelector('#files_mediaviewer .wrapper, #slideshow'));
		await seite.keyboard.press('Escape');
		await seite.waitForTimeout(4000);
		pruefe('16b', 'Nach dem Schliessen wieder auf der Startseite',
			betrachterOffen && /apps\/dashboard/.test(seite.url()), { offen: betrachterOffen, url: seite.url().slice(-30) });
	} else {
		ueberspringe('16', 'Rueckweg zur Startseite', 'kein Bild in "Zuletzt verwendet"');
	}

	pruefe('11', 'Keine JS-Fehler auf allen Seiten', jsFehler.length === 0, jsFehler);
	await browser.close();
	console.log('---');
	const zusatz = uebersprungen ? ', ' + uebersprungen + ' uebersprungen' : '';
	console.log(fehler === 0 ? 'ALLES PASS (' + (ergebnisse.length - uebersprungen) + ' Pruefungen' + zusatz + ')' : fehler + ' FEHLER von ' + (ergebnisse.length - uebersprungen) + zusatz);
	process.exit(fehler === 0 ? 0 : 1);
})().catch((e) => { console.error('FEHLER ' + e.message); process.exit(1); });
