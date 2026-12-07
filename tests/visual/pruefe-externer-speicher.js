/**
 * Prüft die Verwaltungsseite „Externer Speicher" (apps/files_external) auf
 * Lesbarkeit: Spaltenköpfe, der Auswähler „Speicher hinzufügen", und nach dem
 * Auswählen je einer Speicherart (WebDAV, SMB, WND, S3, Lokal - soweit
 * angeboten) jedes Feld, jede Auswahl, jedes Kästchen und jedes Symbol der
 * neuen Zeile. Gemessen wird bei 1280, 1440, 1600 und 1920 Pixel Breite und
 * auf einem Telefon (390 x 844).
 *
 * Als Fehler zählt:
 *   - ein Text, der in seinem Feld oder seiner Zelle nicht ganz Platz hat
 *     (Auswahlfeld: Breite eines Klons, der nur die gewählte Zeile trägt;
 *     Eingabefeld: Breite von Wert bzw. Platzhalter samt Polster),
 *   - ein Element, das außerhalb des sichtbaren Bereichs seiner Karte liegt
 *     (ab 1280 px auch: die Tabelle braucht einen Querrollbalken),
 *   - zwei Bedienelemente einer Zeile, die sich überlappen,
 *   - auf dem Telefon: die Seite selbst rollt quer,
 *   - eine Tab-Reihenfolge, die sichtbar zurückspringt (WCAG 2.4.3),
 *   - ein Barrierefreiheitsbaum ohne Tabellenrollen.
 * Dazu Konsolenfehler und Antworten mit Status >= 400 der Speicherseite.
 *
 * Gespeichert wird nichts: eine frisch gewählte Speicherart hat leere
 * Pflichtfelder, js/settings.js speichert sie erst, wenn alle gefüllt sind.
 * Mit OC_NUR_LESEN=1 bricht das Skript nach der Anmeldung zusätzlich jede
 * Anfrage ab, die nicht GET/HEAD ist - so darf es auch gegen ein System
 * laufen, an dem nichts geändert werden darf.
 *
 * Aufruf:
 *   OC_PASSWORD=... node tests/visual/pruefe-externer-speicher.js
 * Weitere Variablen: OC_URL (Vorgabe http://127.0.0.1:18130), OC_USER
 * (admin), OC_NUR_LESEN=1, OC_BILDER=<Ordner für Bildschirmfotos>,
 * OC_ZUSATZ_CSS=<Datei, die vor dem Messen eingespielt wird>,
 * OC_PERSOENLICH=1 (zusätzlich die persönliche Seite messen).
 *
 * Rückgabewert: 0 = alles lesbar, 1 = Befunde, 2 = Aufruf-/Anmeldefehler.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const BASE = process.env.OC_URL || 'http://127.0.0.1:18130';
const USER = process.env.OC_USER || 'admin';
const PASSWORD = process.env.OC_PASSWORD;
const READ_ONLY = process.env.OC_NUR_LESEN === '1';
const SHOT_DIR = process.env.OC_BILDER || '';
const EXTRA_CSS = process.env.OC_ZUSATZ_CSS || '';
const WITH_PERSONAL = process.env.OC_PERSOENLICH === '1';

if (!PASSWORD) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-externer-speicher.js');
	process.exit(2);
}

const DESKTOP_WIDTHS = [1280, 1440, 1600, 1920];
// Kennungen der Speicherarten, die gemessen werden - in dieser Reihenfolge,
// soweit die Seite sie anbietet. wnd_custom_collaborative hat die meisten
// Felder (acht plus Anmeldung), googledrive einen Knopf statt Feldern.
const WANTED_BACKENDS = [/^dav$/, /^smb$/, /^smb-coll$/, /^wnd_custom$/, /^wnd_custom_collaborative$/,
	/s3/, /^local$/, /^sftp$/, /^googledrive$/, /^owncloud$/];

/**
 * Misst im Browser. Läuft als page.evaluate und darf deshalb nichts von
 * außen benutzen.
 */
function measureInPage(opts) {
	const findings = [];
	const section = document.querySelector('#files_external');
	const table = document.querySelector('#externalStorage');
	if (!section || !table) {
		return { findings: ['Abschnitt #files_external oder Tabelle #externalStorage fehlt'], info: {} };
	}
	const canvas = document.createElement('canvas');
	const ctx = canvas.getContext('2d');
	const px = (v) => parseFloat(v) || 0;
	const textWidth = (el, text) => {
		const cs = getComputedStyle(el);
		ctx.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
		return ctx.measureText(text).width;
	};
	const shown = (el) => {
		if (!el || !el.isConnected) {
			return false;
		}
		const cs = getComputedStyle(el);
		if (cs.display === 'none' || cs.visibility === 'hidden') {
			return false;
		}
		const r = el.getBoundingClientRect();
		return r.width > 0 && r.height > 0;
	};
	const name = (el) => {
		const cell = el.closest('td,th');
		const cellName = cell ? (cell.className || cell.tagName.toLowerCase()).split(' ')[0] : '';
		const label = el.getAttribute('data-parameter') || el.getAttribute('placeholder')
			|| el.getAttribute('aria-label') || el.className || el.tagName.toLowerCase();
		return cellName + ' > ' + el.tagName.toLowerCase() + '[' + String(label).slice(0, 40) + ']';
	};
	// Sichtbarer Bereich: Schnitt aller Vorfahren, die nicht overflow: visible
	// haben, bis einschließlich der Karte. Die Innenfläche (clientWidth) zählt,
	// ein Rollbalken gehört nicht dazu.
	const clipRect = (el) => {
		const clip = { left: -1e9, right: 1e9, top: -1e9, bottom: 1e9 };
		for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
			const cs = getComputedStyle(p);
			if (cs.overflowX !== 'visible') {
				const pr = p.getBoundingClientRect();
				clip.left = Math.max(clip.left, pr.left + p.clientLeft);
				clip.right = Math.min(clip.right, pr.left + p.clientLeft + p.clientWidth);
			}
			if (p === section) {
				const pr = p.getBoundingClientRect();
				clip.left = Math.max(clip.left, pr.left);
				clip.right = Math.min(clip.right, pr.right);
			}
		}
		return clip;
	};
	const checkInside = (el, what) => {
		const r = el.getBoundingClientRect();
		const c = clipRect(el);
		if (r.left < c.left - 1 || r.right > c.right + 1) {
			findings.push(what + ': ragt aus dem sichtbaren Bereich (Element ' + Math.round(r.left) + '–'
				+ Math.round(r.right) + ', sichtbar ' + Math.round(c.left) + '–' + Math.round(c.right) + ')');
		}
	};
	// Breite, die ein Auswahlfeld braucht, um seine gewählte Zeile ganz zu
	// zeigen: ein Klon mit genau dieser einen Zeile und width:auto, an
	// derselben Stelle eingehängt (gleiche Regeln), misst Text + Polster +
	// Pfeil + Rahmen so, wie der Browser sie zeichnet.
	const selectNeed = (sel) => {
		const opt = sel.options[sel.selectedIndex];
		const text = opt ? opt.text.trim() : '';
		const clone = sel.cloneNode(false);
		const o = document.createElement('option');
		o.textContent = text;
		clone.appendChild(o);
		clone.style.cssText = 'position:absolute !important; visibility:hidden !important;'
			+ ' width:auto !important; min-width:0 !important; max-width:none !important;';
		sel.parentNode.insertBefore(clone, sel.nextSibling);
		const need = clone.getBoundingClientRect().width;
		clone.remove();
		return { text, need };
	};
	const checkSelect = (sel, what) => {
		if (!shown(sel)) {
			return;
		}
		const { text, need } = selectNeed(sel);
		const have = sel.getBoundingClientRect().width;
		if (have + 0.5 < need) {
			findings.push(what + ': „' + text + '" abgeschnitten (Feld ' + Math.round(have)
				+ ' px, gebraucht ' + Math.round(need) + ' px)');
		}
		checkInside(sel, what);
	};
	const checkInput = (inp, what) => {
		if (!shown(inp)) {
			return;
		}
		const type = (inp.getAttribute('type') || 'text').toLowerCase();
		if (type === 'checkbox' || type === 'radio' || type === 'hidden') {
			checkInside(inp.closest('label') || inp, what);
			return;
		}
		const text = (type === 'password' && inp.value) ? '' : (inp.value || inp.placeholder || '');
		if (text) {
			const cs = getComputedStyle(inp);
			const need = textWidth(inp, text) + px(cs.paddingLeft) + px(cs.paddingRight)
				+ px(cs.borderLeftWidth) + px(cs.borderRightWidth);
			const have = inp.getBoundingClientRect().width;
			if (have + 0.5 < need) {
				findings.push(what + ': „' + text + '" abgeschnitten (Feld ' + Math.round(have)
					+ ' px, gebraucht ' + Math.round(need) + ' px)');
			}
		}
		checkInside(inp, what);
	};
	// Text einer Zelle oder Beschriftung: der Textumriss muss im Element
	// liegen (kein Überstand in die Nachbarzelle, kein Abschneiden).
	// Nur für Screenreader versteckt (1 x 1 px abgeschnitten, z. B. der
	// Zusatz „(öffnet in neuem Fenster)" an Links mit target=_blank): ihr
	// Text liegt außerhalb jedes sichtbaren Umrisses und zählt nicht.
	const srOnly = (node, stop) => {
		for (let e = node.parentElement; e && e !== stop.parentElement; e = e.parentElement) {
			const cs = getComputedStyle(e);
			const r = e.getBoundingClientRect();
			if (e.classList.contains('hidden-visually') || (cs.position === 'absolute' && r.width <= 1 && r.height <= 1)) {
				return true;
			}
		}
		return false;
	};
	const checkText = (el, what) => {
		if (!shown(el)) {
			return;
		}
		// Umriss aller sichtbaren Textknoten
		const box = { left: 1e9, right: -1e9 };
		const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
		let text = '';
		for (let n = walker.nextNode(); n; n = walker.nextNode()) {
			if (!n.textContent.trim() || srOnly(n, el)) {
				continue;
			}
			const range = document.createRange();
			range.selectNodeContents(n);
			const r = range.getBoundingClientRect();
			if (!r.width) {
				continue;
			}
			box.left = Math.min(box.left, r.left);
			box.right = Math.max(box.right, r.right);
			text += n.textContent.trim() + ' ';
		}
		if (box.right < box.left) {
			return;
		}
		const er = el.getBoundingClientRect();
		if (box.left < er.left - 1 || box.right > er.right + 1) {
			findings.push(what + ': Text „' + text.trim().slice(0, 40) + '" läuft über ('
				+ Math.round(box.right - box.left) + ' px Text in ' + Math.round(er.width) + ' px)');
		}
		checkInside(el, what);
	};

	const info = {
		viewport: window.innerWidth,
		section: Math.round(section.getBoundingClientRect().width),
		table: Math.round(table.getBoundingClientRect().width),
		tableScroll: table.scrollWidth,
		tableClient: table.clientWidth,
		// Spaltenbreiten der ersten angelegten Zeile (Raster) bzw. des Kopfes
		// (alte Tabelle)
		columns: (() => {
			const row = table.querySelector('tbody tr:not(#addMountPoint)') || table.querySelector('tbody tr');
			const cs = row ? getComputedStyle(row) : null;
			if (cs && cs.display === 'grid') {
				return cs.gridTemplateColumns;
			}
			return [...table.querySelectorAll('thead th')].map((th) => Math.round(th.getBoundingClientRect().width)).join(' ');
		})(),
	};

	if (opts.desktop && table.scrollWidth > table.clientWidth + 1) {
		findings.push('Tabelle braucht einen Querrollbalken (' + table.scrollWidth + ' px Inhalt in '
			+ table.clientWidth + ' px)');
	}
	const doc = document.scrollingElement;
	if (doc.scrollWidth > window.innerWidth + 1) {
		findings.push('Die Seite rollt quer (' + doc.scrollWidth + ' px bei ' + window.innerWidth + ' px Fenster)');
	}

	// Spaltenköpfe - nur, wenn sie sichtbar sind. Im Raster stehen sie
	// absichtlich nur für Screenreader im thead (1 x 1 px, abgeschnitten).
	const thead = table.querySelector('thead');
	if (thead && thead.getBoundingClientRect().height > 1) {
		table.querySelectorAll('thead th').forEach((th, i) => {
			if (th.querySelector('.hidden-visually') && !th.textContent.replace(th.querySelector('.hidden-visually').textContent, '').trim()) {
				return;
			}
			checkText(th, 'Spaltenkopf ' + (i + 1));
		});
	}

	// Zeilen: die Hinzufügen-Zeile und jede angelegte Zeile
	table.querySelectorAll('tbody tr').forEach((tr, rowIndex) => {
		if (!shown(tr)) {
			return;
		}
		const rowName = tr.id === 'addMountPoint' ? 'Zeile „hinzufügen"'
			: 'Zeile ' + (rowIndex + 1) + ' (' + (tr.querySelector('td.backend') || {}).textContent.trim() + ')';
		tr.querySelectorAll('select').forEach((s) => checkSelect(s, rowName + ' ' + name(s)));
		tr.querySelectorAll('input').forEach((inp) => {
			if (inp.classList.contains('select2-input') || inp.closest('.select2-container')) {
				return;
			}
			checkInput(inp, rowName + ' ' + name(inp));
		});
		tr.querySelectorAll('td.configuration label, td.authentication label').forEach((l) => {
			if (l.classList.contains('hidden-visually')) {
				return;
			}
			checkText(l, rowName + ' Beschriftung');
		});
		const backendCell = tr.querySelector('td.backend');
		if (backendCell && !backendCell.querySelector('select')) {
			checkText(backendCell, rowName + ' Speicherart');
		}
		tr.querySelectorAll('td.applicable .select2-container').forEach((c) => {
			if (!shown(c)) {
				return;
			}
			checkInside(c, rowName + ' Verfügbar für');
			const choices = c.querySelector('.select2-choices');
			if (choices && choices.scrollWidth > choices.clientWidth + 1) {
				findings.push(rowName + ' Verfügbar für: Inhalt breiter als das Feld');
			}
			const search = c.querySelector('input.select2-input');
			// select2 3.5 zeigt den Platzhalter einer Mehrfachauswahl als WERT
			// des Suchfelds (Klasse select2-default), nicht als placeholder.
			const hint = search && search.classList.contains('select2-default') ? (search.value || search.placeholder) : '';
			if (hint && shown(search)) {
				const cs = getComputedStyle(search);
				const need = textWidth(search, hint) + px(cs.paddingLeft) + px(cs.paddingRight);
				const r = search.getBoundingClientRect();
				const visible = Math.min(r.right, clipRect(search).right) - r.left;
				if (visible + 0.5 < need) {
					findings.push(rowName + ' Verfügbar für: Platzhalter „' + hint + '" abgeschnitten (sichtbar '
						+ Math.round(visible) + ' px, gebraucht ' + Math.round(need) + ' px)');
				}
			}
		});
		tr.querySelectorAll('td.mountOptionsToggle img, td.remove img, td.mountOptionsToggle button, td.remove button').forEach((b) => {
			if (shown(b)) {
				checkInside(b, rowName + ' Symbol ' + (b.getAttribute('alt') || b.getAttribute('aria-label') || ''));
			}
		});
		// Tab-Reihenfolge (WCAG 2.4.3): das nächste fokussierbare Element darf
		// nicht weiter oben liegen - außer es steht ganz rechts daneben
		// (Wechsel in die nächste Spalte eines zweispaltigen Blocks).
		const focusables = [...tr.querySelectorAll('input:not([type=hidden]), select, textarea, button, a[href]')]
			.filter((e) => shown(e) && !e.disabled);
		for (let i = 1; i < focusables.length; i++) {
			const ra = focusables[i - 1].getBoundingClientRect();
			const rb = focusables[i].getBoundingClientRect();
			if (rb.top < ra.top - 8 && rb.left <= ra.right) {
				findings.push(rowName + ': Tab-Reihenfolge springt zurück (' + name(focusables[i - 1]) + ' -> '
					+ name(focusables[i]) + ')');
			}
		}
		// Überlappung zweier Bedienelemente derselben Zeile
		const ctrls = [...tr.querySelectorAll('input:not([type=hidden]), select, .select2-container, td.mountOptionsToggle img, td.remove img, td.configuration label')]
			.filter((e) => shown(e) && !e.closest('.select2-container .select2-search-field')
				&& !(e.tagName === 'INPUT' && e.closest('label') && e.closest('td.configuration')))
			.filter((e) => !(e.tagName === 'INPUT' && e.closest('.select2-container')));
		for (let a = 0; a < ctrls.length; a++) {
			for (let b = a + 1; b < ctrls.length; b++) {
				if (ctrls[a].contains(ctrls[b]) || ctrls[b].contains(ctrls[a])) {
					continue;
				}
				const ra = ctrls[a].getBoundingClientRect();
				const rb = ctrls[b].getBoundingClientRect();
				const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
				const h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
				if (w > 2 && h > 2) {
					findings.push(rowName + ': ' + name(ctrls[a]) + ' überlappt ' + name(ctrls[b]));
				}
			}
		}
	});
	return { findings, info };
}

async function login(page) {
	await page.goto(BASE + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await page.fill('#user', USER);
	await page.fill('#password', PASSWORD);
	await Promise.all([
		page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
		page.click('#submit'),
	]);
	if (await page.$('#body-login')) {
		console.error('Anmeldung fehlgeschlagen.');
		process.exit(2);
	}
	// Die Startseite fertig laden lassen, damit keine ihrer Anfragen in die
	// Speicherseite hinein antwortet und dort mitgezählt wird.
	await page.waitForLoadState('networkidle').catch(() => {});
}

// Konsole und Antworten >= 400 zählen nur, solange die Speicherseite offen
// ist. Nach der Anmeldung lädt erst die Startseite; ihre Fehler (auf dem
// Redesign-Server am 01.10.2026 ein 404 auf das Vorschaubild einer
// gelöschten Datei) gehören nicht zu dieser Prüfung und stehen getrennt.
function guard(page, log) {
	const onStoragePage = () => page.url().includes('sectionid=storage');
	const where = () => page.url().replace(/^https?:\/\/[^/]+/, '');
	page.on('console', (m) => {
		if (m.type() === 'error') {
			(onStoragePage() ? log.console : log.elsewhere).push(m.text() + '   (Seite ' + where() + ')');
		}
	});
	page.on('pageerror', (e) => (onStoragePage() ? log.console : log.elsewhere).push('JS: ' + e.message));
	page.on('response', (r) => {
		if (r.status() >= 400) {
			(onStoragePage() ? log.http : log.elsewhere).push(r.status() + ' ' + r.request().method() + ' '
				+ r.url() + '   (Seite ' + where() + ')');
		}
	});
}

async function blockWrites(context, log) {
	await context.route('**/*', (route) => {
		const m = route.request().method();
		if (m !== 'GET' && m !== 'HEAD') {
			log.blocked.push(m + ' ' + route.request().url());
			return route.abort();
		}
		return route.continue();
	});
}

async function openPage(page, url) {
	const res = await page.goto(BASE + url, { waitUntil: 'networkidle' });
	if (EXTRA_CSS) {
		await page.addStyleTag({ content: fs.readFileSync(EXTRA_CSS, 'utf8') });
	}
	await page.waitForTimeout(300);
	return res;
}

async function shot(page, file) {
	if (!SHOT_DIR) {
		return;
	}
	const el = await page.$('#files_external');
	if (!el) {
		return;
	}
	// Die Schale rollt in einem inneren Bereich (#content-wrapper hat
	// overflow: hidden); ein Elementbild einer Karte, die höher ist als das
	// Fenster, bliebe oben leer. Für das Bild wird das Fenster so hoch wie
	// die Karte und danach zurückgesetzt.
	const size = page.viewportSize();
	const bottom = await el.evaluate((e) => {
		e.scrollIntoView({ block: 'start' });
		return Math.ceil(e.getBoundingClientRect().bottom + e.scrollHeight);
	});
	await page.setViewportSize({ width: size.width, height: Math.min(Math.max(size.height, bottom + 40), 8000) });
	await page.waitForTimeout(200);
	await el.screenshot({ path: path.join(SHOT_DIR, file) });
	await page.setViewportSize(size);
}

async function addRows(page) {
	const values = await page.$$eval('#addMountPoint select.selectBackend option', (os) =>
		os.map((o) => o.value).filter(Boolean));
	const picked = [];
	for (const re of WANTED_BACKENDS) {
		const v = values.find((x) => re.test(x));
		if (v && !picked.includes(v)) {
			picked.push(v);
		}
	}
	for (const v of picked) {
		await page.selectOption('#addMountPoint select.selectBackend', v);
		await page.waitForTimeout(400);
		// settings.js öffnet nach der Wahl die Benutzerauswahl - schließen,
		// sonst liegt sie beim Messen und im Bild über der Tabelle.
		await page.keyboard.press('Escape');
		await page.evaluate(() => {
			if (window.$) {
				window.$('.select2-container').each(function () {
					try { window.$(this).next('input,select').select2('close'); } catch (e) { /* nicht offen */ }
				});
				window.$('#select2-drop-mask, .select2-drop').hide();
			}
		});
	}
	return picked;
}

// Das Raster darf die Tabelle für Screenreader nicht auflösen: der
// Barrierefreiheitsbaum muss weiter Tabelle, Zeilen, Spaltenköpfe und Zellen
// melden. (Chromium behält die Rollen trotz display: grid/block - wenn nicht,
// fällt es hier auf.)
async function checkTableRoles(page, label, total) {
	const snap = await page.locator('#externalStorage').ariaSnapshot();
	const count = (role) => (snap.match(new RegExp('^\\s*- ' + role + '\\b', 'gm')) || []).length;
	const roles = { table: count('table'), row: count('row'), columnheader: count('columnheader'), cell: count('cell') };
	const ok = roles.table === 1 && roles.row >= 2 && roles.columnheader >= 5 && roles.cell >= 5;
	console.log('  ' + (ok ? 'ok  ' : 'FEHL') + ' Tabellenrollen ' + label + ': ' + JSON.stringify(roles));
	if (!ok) {
		total.count++;
	}
}

async function measure(page, label, desktop, total) {
	const { findings, info } = await page.evaluate(measureInPage, { desktop });
	console.log('\n== ' + label + '  Fenster ' + info.viewport + ', Karte ' + info.section + ', Tabelle '
		+ info.table + ' (Inhalt ' + info.tableScroll + '/' + info.tableClient + '), Spalten ' + info.columns);
	// Auf dem Telefon zählt „benutzbar": ein Platzhalter, der länger ist als
	// das Telefon breit (WND: 532 px Hinweistext), wird gemeldet, aber nicht
	// als Fehler - Überlauf aus der Karte und Querrollen der Seite schon.
	const hints = desktop ? [] : findings.filter((f) => f.includes('abgeschnitten'));
	const errors = findings.filter((f) => !hints.includes(f));
	if (!errors.length) {
		console.log('  ok   alles lesbar' + (hints.length ? ' (' + hints.length + ' Hinweise)' : ''));
	}
	errors.forEach((f) => console.log('  FEHL ' + f));
	hints.forEach((f) => console.log('  HINW ' + f));
	total.count += errors.length;
}

(async () => {
	if (SHOT_DIR) {
		fs.mkdirSync(SHOT_DIR, { recursive: true });
	}
	const browser = await chromium.launch();
	const total = { count: 0 };
	const log = { console: [], http: [], blocked: [], elsewhere: [] };
	const pages = [{ url: '/index.php/settings/admin?sectionid=storage', tag: 'admin' }];
	if (WITH_PERSONAL) {
		pages.push({ url: '/index.php/settings/personal?sectionid=storage', tag: 'persoenlich' });
	}

	const runs = DESKTOP_WIDTHS.map((w) => ({ width: w, height: 900, mobile: false }))
		.concat([{ width: 390, height: 844, mobile: true }]);
	for (const run of runs) {
		const context = await browser.newContext({
			viewport: { width: run.width, height: run.height },
			deviceScaleFactor: run.mobile ? 2 : 1,
			isMobile: run.mobile,
			hasTouch: run.mobile,
			ignoreHTTPSErrors: true,
			locale: 'de-DE',
		});
		const page = await context.newPage();
		guard(page, log);
		await login(page);
		if (READ_ONLY) {
			await blockWrites(context, log);
		}
		for (const p of pages) {
			const res = await openPage(page, p.url);
			if (!res || res.status() >= 400 || !(await page.$('#externalStorage'))) {
				console.log('\n== ' + p.tag + ' ' + run.width + ': keine Tabelle (HTTP ' + (res ? res.status() : '-') + ')');
				continue;
			}
			if (!(await page.$('#addMountPoint:visible'))) {
				console.log('\n== ' + p.tag + ' ' + run.width + ': Hinzufügen-Zeile nicht sichtbar (Einhängen für Benutzer aus?)');
			}
			await measure(page, p.tag + ' ' + run.width + ' leer', !run.mobile, total);
			await shot(page, p.tag + '-' + run.width + '-leer.png');
			const picked = await addRows(page);
			await measure(page, p.tag + ' ' + run.width + ' mit ' + picked.join(', '), !run.mobile, total);
			if (picked.length) {
				await checkTableRoles(page, p.tag + ' ' + run.width, total);
			}
			await shot(page, p.tag + '-' + run.width + '-zeilen.png');
			if (run.mobile && SHOT_DIR) {
				await page.screenshot({ path: path.join(SHOT_DIR, p.tag + '-' + run.width + '-seite.png'), fullPage: true });
			}
		}
		await context.close();
	}
	await browser.close();

	console.log('\nKonsole (Speicherseite): ' + (log.console.length ? '' : 'leer'));
	[...new Set(log.console)].forEach((c) => console.log('  ' + c.slice(0, 240)));
	console.log('Antworten >= 400 (Speicherseite): ' + (log.http.length ? '' : 'keine'));
	[...new Set(log.http)].forEach((h) => console.log('  ' + h.slice(0, 240)));
	if (log.elsewhere.length) {
		console.log('Andere Seiten (zählen nicht):');
		[...new Set(log.elsewhere)].forEach((h) => console.log('  ' + h.slice(0, 240)));
	}
	if (READ_ONLY) {
		console.log('Abgebrochene Schreibanfragen: ' + (log.blocked.length ? '' : 'keine'));
		[...new Set(log.blocked)].forEach((b) => console.log('  ' + b.slice(0, 200)));
	}
	console.log('\nBefunde gesamt: ' + total.count);
	process.exit(total.count || log.console.length || log.http.length ? 1 : 0);
})().catch((e) => {
	console.error(e);
	process.exit(2);
});
