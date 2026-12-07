/**
 * Gruppenwahl der Benutzerverwaltung: Form, Lage und Tastatur der offenen Liste.
 *
 * Nutzerbefund 01.10.2026 (Redesign-Server, Administration -> Benutzer):
 * "Button wird kleiner beim anklicken und das was unten kommt für den box
 * ist oben irgendwie abgeschnitten noch nicht sauber". Gemessen war: beim
 * Öffnen verschwand der Auslöser und an seine Stelle trat ein zweiter Knopf
 * aus core/js/multiselect.js mit anderem Radius, anderem Polster und einem
 * um 3 Pixel versetzten Dreieck; die Liste hing ohne Oberkante an dessen
 * runden unteren Ecken und klappte in den letzten Zeilen nach unten aus dem
 * sichtbaren Bereich (auf 18130 bis zu 114 Pixel abgeschnitten).
 *
 * Geprüft wird je Fenstergröße, Zeile (erste/letzte) und Spalte (Gruppen,
 * Gruppenadministrator für):
 *   - der Auslöser bleibt sichtbar und behält Maß und Form,
 *   - die Liste trägt rundum Rahmen, Radius und Schatten,
 *   - sie setzt mit kleinem Abstand am Auslöser an, mindestens so breit wie er,
 *   - sie liegt ganz im sichtbaren Bereich (Treffertest an fünf Punkten -
 *     unabhängig davon, WER abschneidet oder überdeckt),
 *   - bei vielen Gruppen rollt sie, statt aus dem Bild zu laufen.
 * Dazu die Tastatur (Enter, Pfeile, Pos1/Ende, Escape), der sichtbare Fokus,
 * gesperrte Gruppen, der Zweitklick auf den Auslöser und das Feld im
 * Anlegen-Formular.
 *
 * Nur lesend: Listen werden geöffnet und geschlossen, kein Kästchen wird
 * angehakt. Die 40 Scheingruppen der Rollprobe (und die Sperre von "admin")
 * entstehen allein im Browser - page.route ergänzt die Antwort von
 * /settings/groups/available, nichts davon erreicht den Server. Deshalb darf
 * das Skript auch gegen den Redesign-Server laufen.
 *
 * Aufruf:  OC_URL=http://127.0.0.1:18130 OC_PASSWORD=... node tests/visual/pruefe-gruppenwahl-lage.js
 *          OC_IGNORE_HTTPS=1 für selbst signierte Zertifikate,
 *          OC_VIEWPORTS=390x844,1024x768 schränkt die Fenstergrößen ein.
 * Rückgabe: 0 alles bestanden, 1 mindestens ein Befund, 2 Anmeldung gescheitert.
 */
'use strict';

const { chromium } = require('playwright');

const BASE_URL = process.env.OC_URL || 'http://127.0.0.1:18130';
const USER = process.env.OC_USER || 'admin';
const PASSWORD = process.env.OC_PASSWORD;
const VIEWPORTS = (process.env.OC_VIEWPORTS || '1440x900,1024x768,390x844')
	.split(',').map((size) => size.split('x').map(Number));
const FAKE_GROUP_COUNT = 40;
const ROW_LABEL = { first: 'erste', last: 'letzte' };

if (!PASSWORD) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-gruppenwahl-lage.js');
	process.exit(2);
}

const results = [];
function check(name, condition, detail) {
	results.push({ name, ok: !!condition, detail: detail || '' });
}

/* Läuft im Browser: Maße von Auslöser und offener Liste eines Feldes. */
function measureField(field) {
	const rect = (el) => {
		const b = el.getBoundingClientRect();
		return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, width: b.width, height: b.height };
	};
	const isVisible = (el) => !!el && el.getClientRects().length > 0
		&& getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
	const trigger = field.querySelector('.groupsListContainer');
	const style = getComputedStyle(trigger);
	const list = field.querySelector('ul.multiselectoptions');
	const data = {
		trigger: rect(trigger),
		triggerVisible: isVisible(trigger),
		shape: [style.borderTopLeftRadius, style.borderBottomLeftRadius, style.paddingLeft, style.paddingRight, style.borderTopWidth].join(' '),
		expanded: trigger.getAttribute('aria-expanded'),
		visibleButtons: Array.from(field.querySelectorAll('.multiselect.button')).filter(isVisible).length,
		list: null
	};
	if (!isVisible(list)) {
		return data;
	}
	const listStyle = getComputedStyle(list);
	const box = rect(list);
	// Treffertest: was liegt an fünf Punkten knapp innerhalb der Liste ganz
	// oben? Abgeschnittenes (overflow eines Vorfahren), Überdecktes
	// (Reiterleiste, klebende Kopfzeile) und Außerhalb-des-Fensters fallen
	// hier alle gleich auf.
	const points = [
		[box.left + 4, box.top + 4], [box.right - 4, box.top + 4],
		[box.left + 4, box.bottom - 4], [box.right - 4, box.bottom - 4],
		[(box.left + box.right) / 2, (box.top + box.bottom) / 2]
	];
	const describe = (el) => (el ? el.tagName.toLowerCase() + (el.id ? '#' + el.id : '')
		+ (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/)[0] : '') : 'nichts');
	const covered = points.filter(([x, y]) => {
		const el = document.elementFromPoint(x, y);
		return !el || !list.contains(el);
	}).map(([x, y]) => Math.round(x) + ',' + Math.round(y) + '=' + describe(document.elementFromPoint(x, y)));
	data.list = {
		box,
		borders: [listStyle.borderTopWidth, listStyle.borderRightWidth, listStyle.borderBottomWidth, listStyle.borderLeftWidth].map(parseFloat),
		radii: [listStyle.borderTopLeftRadius, listStyle.borderTopRightRadius, listStyle.borderBottomRightRadius, listStyle.borderBottomLeftRadius].map(parseFloat),
		shadow: listStyle.boxShadow,
		scrolls: list.scrollHeight > list.clientHeight + 1,
		scrollable: listStyle.overflowY === 'auto' || listStyle.overflowY === 'scroll',
		items: list.querySelectorAll('li').length,
		covered
	};
	return data;
}

async function login(page) {
	// Gleich zur Benutzerseite weiterleiten lassen: über die Startseite kämen
	// deren Nachzügler (Vorschaubilder) erst an, wenn die Prüfung schon die
	// Benutzerseite bewertet.
	await page.goto(`${BASE_URL}/index.php/login?redirect_url=${encodeURIComponent('/index.php/settings/users')}`,
		{ waitUntil: 'domcontentloaded' });
	await page.fill('input[name="user"]', USER);
	await page.fill('input[name="password"]', PASSWORD);
	await Promise.all([
		page.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}),
		page.press('input[name="password"]', 'Enter')
	]);
	if (/\/login/.test(page.url()) && await page.locator('input[name="password"]').count()) {
		console.error('Anmeldung fehlgeschlagen.');
		process.exit(2);
	}
}

async function openUsersPage(page) {
	await page.goto(`${BASE_URL}/index.php/settings/users`, { waitUntil: 'domcontentloaded' });
	// Die erste Zeile im tbody ist die verborgene Vorlage; gewartet wird auf
	// echte, gefüllte Zeilen.
	await page.waitForFunction(() => Array.from(document.querySelectorAll('#userlist tbody tr'))
		.filter((row) => row.getBoundingClientRect().height > 0 && row.querySelector('th.name')
			&& row.querySelector('th.name').textContent.trim()).length > 0, null, { timeout: 30000 });
	await page.waitForTimeout(600);
}

/* Markiert die erste bzw. letzte echte Zeile und rollt sie an den oberen
   bzw. unteren Rand des Rollbereichs - so ist "unten kein Platz" für die
   letzte Zeile in jedem Fenster der Fall. */
async function pickRow(page, which, column) {
	return page.evaluate(([which, column]) => {
		document.querySelectorAll('[data-check-row]').forEach((row) => row.removeAttribute('data-check-row'));
		const rows = Array.from(document.querySelectorAll('#userlist tbody tr'))
			.filter((row) => row.getBoundingClientRect().height > 0 && row.querySelector('th.name')
				&& row.querySelector('th.name').textContent.trim());
		const row = which === 'first' ? rows[0] : rows[rows.length - 1];
		row.setAttribute('data-check-row', which);
		row.scrollIntoView({ block: which === 'first' ? 'center' : 'end', inline: 'nearest' });
		// Waagerecht in die Mitte: am Rand läge das Feld auf schmalen
		// Fenstern halb unter der klebenden Namensspalte - Playwright rollte
		// dann vor dem Klick selbst weiter, und der Vorher-Wert stimmte nicht.
		const cell = row.querySelector('td.' + column);
		if (cell) {
			cell.scrollIntoView({ block: 'nearest', inline: 'center' });
		}
		return row.querySelector('th.name').textContent.trim();
	}, [which, column || 'groups']);
}

async function waitForOpenList(page, field) {
	await field.locator('ul.multiselectoptions').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
	await page.waitForTimeout(250);
}

async function closeList(page, field) {
	await page.keyboard.press('Escape');
	await page.waitForFunction((el) => !el.querySelector('ul.multiselectoptions'), await field.elementHandle(), { timeout: 5000 }).catch(() => {});
	await page.waitForTimeout(200);
}

/* Probeklick: Playwright rollt das Feld dabei so, dass der Klickpunkt frei
   ist (auf 390 Pixeln deckt die klebende Namensspalte 236 Pixel ab) - erst
   danach wird gemessen, dann geklickt. */
async function openAndMeasure(page, field) {
	await field.locator('.groupsListContainer').click({ trial: true });
	await page.waitForTimeout(150);
	const before = await field.evaluate(measureField);
	await field.locator('.groupsListContainer').click();
	await waitForOpenList(page, field);
	const opened = await field.evaluate(measureField);
	return { before, opened };
}

function assessPlacement(label, before, opened) {
	check(`${label}: Auslöser bleibt sichtbar und meldet "offen"`,
		opened.triggerVisible && opened.expanded === 'true',
		`sichtbar=${opened.triggerVisible} aria-expanded=${opened.expanded}`);
	const sameBox = ['top', 'left', 'width', 'height'].every((key) => Math.abs(before.trigger[key] - opened.trigger[key]) <= 0.5);
	const describeBox = (state) => `${state.trigger.width.toFixed(1)}x${state.trigger.height.toFixed(1)}`
		+ `@${state.trigger.left.toFixed(1)},${state.trigger.top.toFixed(1)} [${state.shape}]`;
	check(`${label}: Auslöser behält Maß und Form`,
		opened.triggerVisible && sameBox && before.shape === opened.shape,
		`zu ${describeBox(before)} / offen ${describeBox(opened)}`);
	check(`${label}: genau ein sichtbares Feld`, opened.visibleButtons === 1, `${opened.visibleButtons} sichtbar`);
	if (!opened.list) {
		check(`${label}: Liste geöffnet`, false, 'keine sichtbare Liste');
		return;
	}
	const list = opened.list;
	check(`${label}: Liste rundum mit Rahmen, Radius und Schatten`,
		list.borders.every((w) => w >= 1) && list.radii.every((r) => r >= 4) && list.shadow !== 'none',
		`Rahmen ${list.borders.join('/')} Radien ${list.radii.join('/')} Schatten ${list.shadow === 'none' ? 'keiner' : 'ja'}`);
	// Der Auslöser im Zustand "offen" ist das Maß - im Altstand ist er
	// verborgen (0x0), dann zählt der Kasten von vorher.
	const t = opened.triggerVisible ? opened.trigger : before.trigger;
	const below = list.box.top >= t.bottom - 1;
	const gap = below ? list.box.top - t.bottom : t.top - list.box.bottom;
	const flush = list.box.width >= t.width - 0.5
		&& (Math.abs(list.box.left - t.left) <= 0.5 || Math.abs(list.box.right - t.right) <= 0.5);
	check(`${label}: Liste setzt sauber am Auslöser an`,
		gap >= 2 && gap <= 8 && flush,
		`${below ? 'darunter' : 'darüber'}, Abstand ${gap.toFixed(1)} px, Breite ${list.box.width.toFixed(1)} zu ${t.width.toFixed(1)}, links ${list.box.left.toFixed(1)}/${t.left.toFixed(1)}`);
	check(`${label}: Liste ganz sichtbar`, list.covered.length === 0,
		list.covered.length ? `verdeckt: ${list.covered.join(' ')}` : `${list.box.height.toFixed(0)} px hoch, ${below ? 'darunter' : 'darüber'}`);
}

/* Läuft im Browser: wo steht der Fokus in der offenen Liste? */
function focusState() {
	const el = document.activeElement;
	const list = el && el.closest('ul.multiselectoptions');
	if (!list) {
		return { inList: false, on: el ? (el.className || el.tagName) : '-' };
	}
	const boxes = Array.from(list.querySelectorAll('input[type="checkbox"]:not(:disabled)'));
	const label = el.nextElementSibling;
	const labelBox = label.getBoundingClientRect();
	const listBox = list.getBoundingClientRect();
	const marker = getComputedStyle(label, '::before');
	return {
		inList: true,
		index: boxes.indexOf(el),
		count: boxes.length,
		inView: labelBox.top >= listBox.top - 0.5 && labelBox.bottom <= listBox.bottom + 0.5,
		ring: marker.outlineStyle !== 'none' && parseFloat(marker.outlineWidth) >= 1,
		on: el.id
	};
}

(async () => {
	const browser = await chromium.launch();
	const context = await browser.newContext({
		viewport: { width: VIEWPORTS[0][0], height: VIEWPORTS[0][1] },
		ignoreHTTPSErrors: process.env.OC_IGNORE_HTTPS === '1',
		locale: 'de-DE'
	});
	const page = await context.newPage();
	const consoleErrors = [];
	const failedResponses = [];
	let onUsersPage = false;
	page.on('console', (msg) => { if (onUsersPage && msg.type() === 'error') { consoleErrors.push(msg.text()); } });
	page.on('pageerror', (err) => { if (onUsersPage) { consoleErrors.push('pageerror: ' + err.message); } });
	page.on('response', (res) => { if (onUsersPage && res.status() >= 400) { failedResponses.push(res.status() + ' ' + res.url()); } });

	await login(page);

	for (const [width, height] of VIEWPORTS) {
		await page.setViewportSize({ width, height });
		onUsersPage = true;
		await openUsersPage(page);
		for (const which of ['first', 'last']) {
			for (const column of ['groups', 'subadmins']) {
				const name = await pickRow(page, which, column);
				const field = page.locator(`#userlist tbody tr[data-check-row="${which}"] td.${column}`);
				if (!(await field.count())) {
					continue;
				}
				const { before, opened } = await openAndMeasure(page, field);
				assessPlacement(`${width}x${height} ${ROW_LABEL[which]} Zeile (${name}) ${column}`, before, opened);
				await closeList(page, field);
			}
		}
	}

	/* ---------- Viele Gruppen: die Liste rollt und bleibt im Bild ---------- */
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.route('**/settings/groups/available*', async (route) => {
		const response = await route.fetch();
		const json = await response.json();
		const assignable = Array.isArray(json.data.assignableGroups) ? {} : json.data.assignableGroups;
		const removable = Array.isArray(json.data.removableGroups) ? {} : json.data.removableGroups;
		for (let i = 1; i <= FAKE_GROUP_COUNT; i++) {
			const gid = 'oco-pruef-schein-' + String(i).padStart(2, '0');
			assignable[gid] = { name: 'Scheingruppe ' + String(i).padStart(2, '0') };
			removable[gid] = { name: 'Scheingruppe ' + String(i).padStart(2, '0') };
		}
		// "admin" darf in dieser Probe nicht entfernt werden: in der Zeile
		// des Administrators steht die Gruppe damit angehakt und gesperrt -
		// so lässt sich prüfen, dass gesperrte Gruppen gedämpft erscheinen
		// und die Pfeiltasten sie überspringen.
		delete removable.admin;
		json.data.assignableGroups = assignable;
		json.data.removableGroups = removable;
		await route.fulfill({ response, json });
	});
	await openUsersPage(page);
	for (const which of ['first', 'last']) {
		const name = await pickRow(page, which);
		const field = page.locator(`#userlist tbody tr[data-check-row="${which}"] td.groups`);
		const label = `viele Gruppen, ${ROW_LABEL[which]} Zeile (${name})`;
		const { before, opened } = await openAndMeasure(page, field);
		assessPlacement(label, before, opened);
		check(`${label}: Liste rollt statt aus dem Bild zu laufen`,
			!!opened.list && opened.list.scrolls && opened.list.scrollable && opened.list.items > FAKE_GROUP_COUNT,
			opened.list ? `${opened.list.items} Einträge, rollt=${opened.list.scrolls}` : 'keine Liste');
		await closeList(page, field);
	}

	/* ---------- Tastatur ---------- */
	await pickRow(page, 'first');
	const field = page.locator('#userlist tbody tr[data-check-row="first"] td.groups');
	const trigger = field.locator('.groupsListContainer');
	await trigger.focus();
	await page.keyboard.press('Enter');
	await waitForOpenList(page, field);
	const fFirst = await page.evaluate(focusState);
	check('Tastatur: Enter öffnet und setzt den Fokus auf die erste Gruppe', fFirst.inList && fFirst.index === 0, JSON.stringify(fFirst));
	const disabledInfo = await field.evaluate((td) => {
		const locked = td.querySelector('ul.multiselectoptions input[type="checkbox"]:disabled');
		const free = td.querySelector('ul.multiselectoptions input[type="checkbox"]:not(:disabled)');
		if (!locked || !free) {
			return { present: false };
		}
		return {
			present: true,
			lockedColor: getComputedStyle(locked.nextElementSibling).color,
			freeColor: getComputedStyle(free.nextElementSibling).color,
			lockedCursor: getComputedStyle(locked.nextElementSibling).cursor,
			focusOnLocked: document.activeElement === locked
		};
	});
	check('Gesperrte Gruppe gedämpft und von der Tastatur übersprungen',
		disabledInfo.present && disabledInfo.lockedColor !== disabledInfo.freeColor
			&& disabledInfo.lockedCursor === 'default' && !disabledInfo.focusOnLocked,
		JSON.stringify(disabledInfo));
	check('Tastatur: Fokus auf der Gruppe ist sichtbar', fFirst.inList && fFirst.ring, JSON.stringify(fFirst));
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('ArrowDown');
	const fDown = await page.evaluate(focusState);
	check('Tastatur: Pfeil runter geht zur nächsten Gruppe', fDown.inList && fDown.index === Math.min(2, fDown.count - 1), JSON.stringify(fDown));
	await page.keyboard.press('ArrowUp');
	const fUp = await page.evaluate(focusState);
	check('Tastatur: Pfeil hoch geht zur vorigen Gruppe', fUp.inList && fUp.index === Math.min(1, fUp.count - 1), JSON.stringify(fUp));
	await page.keyboard.press('End');
	const fEnd = await page.evaluate(focusState);
	check('Tastatur: Ende springt zur letzten Gruppe und rollt sie ins Bild',
		fEnd.inList && fEnd.index === fEnd.count - 1 && fEnd.inView, JSON.stringify(fEnd));
	await page.keyboard.press('Home');
	const fHome = await page.evaluate(focusState);
	check('Tastatur: Pos1 springt zur ersten Gruppe', fHome.inList && fHome.index === 0 && fHome.inView, JSON.stringify(fHome));
	await page.keyboard.press('Escape');
	await page.waitForTimeout(400);
	const afterEscape = await field.evaluate((td) => ({
		closed: !td.querySelector('ul.multiselectoptions'),
		expanded: td.querySelector('.groupsListContainer').getAttribute('aria-expanded'),
		focusOnTrigger: document.activeElement === td.querySelector('.groupsListContainer')
	}));
	check('Tastatur: Escape schließt, Fokus zurück am Auslöser',
		afterEscape.closed && afterEscape.expanded === 'false' && afterEscape.focusOnTrigger, JSON.stringify(afterEscape));

	await page.keyboard.press('ArrowDown');
	await waitForOpenList(page, field);
	const fArrowOpen = await page.evaluate(focusState);
	check('Tastatur: Pfeil runter am Auslöser öffnet die Liste', fArrowOpen.inList && fArrowOpen.index === 0, JSON.stringify(fArrowOpen));
	await page.keyboard.press('Enter');
	await page.waitForTimeout(400);
	const afterEnter = await field.evaluate((td) => ({
		closed: !td.querySelector('ul.multiselectoptions'),
		focusOnTrigger: document.activeElement === td.querySelector('.groupsListContainer')
	}));
	check('Tastatur: Enter in der Liste schließt, Fokus zurück am Auslöser',
		afterEnter.closed && afterEnter.focusOnTrigger, JSON.stringify(afterEnter));

	/* ---------- Zweitklick auf das Feld schließt ---------- */
	// Steht aus dem Schritt davor noch eine Liste offen (Altstand: Enter
	// schloss dort nicht), erst schließen - sonst ist der Auslöser verborgen
	// und es gibt keinen Punkt zum Klicken.
	if (await field.locator('ul.multiselectoptions').count()) {
		await closeList(page, field);
	}
	const triggerBox = await trigger.boundingBox();
	if (!triggerBox) {
		check('Maus: Zweitklick auf das Feld schließt die Liste', false, 'Auslöser nicht sichtbar');
	} else {
		const centerX = triggerBox.x + triggerBox.width / 2;
		const centerY = triggerBox.y + triggerBox.height / 2;
		await page.mouse.click(centerX, centerY);
		await waitForOpenList(page, field);
		const openedByClick = await field.evaluate((td) => !!td.querySelector('ul.multiselectoptions'));
		await page.mouse.click(centerX, centerY);
		await page.waitForTimeout(500);
		const afterSecondClick = await field.evaluate((td) => ({
			closed: !td.querySelector('ul.multiselectoptions'),
			expanded: td.querySelector('.groupsListContainer').getAttribute('aria-expanded'),
			selects: td.querySelectorAll('select.multiselect').length
		}));
		check('Maus: Zweitklick auf das Feld schließt die Liste',
			openedByClick && afterSecondClick.closed && afterSecondClick.expanded === 'false' && afterSecondClick.selects === 0,
			JSON.stringify({ openedByClick, ...afterSecondClick }));
	}

	/* ---------- Anlegen-Formular: dieselbe Wahl ---------- */
	const newUserField = page.locator('#newuser .groups');
	if (await newUserField.count() && await newUserField.locator('.groupsListContainer').isVisible()) {
		const { before, opened } = await openAndMeasure(page, newUserField);
		assessPlacement('Anlegen-Formular', before, opened);
		await closeList(page, newUserField);
	} else {
		check('Anlegen-Formular: Gruppenwahl sichtbar', false, 'Feld nicht sichtbar');
	}
	await page.unroute('**/settings/groups/available*');

	check('Konsole ohne Fehler', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
	check('Keine Antwort >= 400', failedResponses.length === 0, failedResponses.slice(0, 3).join(' | '));

	await browser.close();

	let failures = 0;
	console.log('\n--- Gruppenwahl: Form, Lage, Tastatur ---');
	results.forEach((r) => {
		if (!r.ok) { failures++; }
		console.log(`${r.ok ? 'OK  ' : 'FEHL'}  ${r.name}${r.detail ? '  (' + r.detail + ')' : ''}`);
	});
	console.log(`\n${results.length - failures}/${results.length} bestanden`);
	process.exit(failures ? 1 : 0);
})().catch((err) => {
	console.error('Abbruch:', err);
	process.exit(1);
});
