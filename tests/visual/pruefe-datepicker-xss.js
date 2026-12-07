/**
 * CVE-2021-41183 im echten Seitenkontext: core/js/js.js überschreibt
 * $.datepicker._generateHTML zur Laufzeit, der Backport in core/vendor/jquery-ui
 * wirkt dort also nicht. tests/js/jquery_ui_xss_test.js prüft nur die
 * Vendor-Dateien - diese Probe öffnet einen Kalender mit bösartigen
 * Textoptionen auf einer angemeldeten Seite und zählt eingeschleuste Elemente.
 *
 *   OC_URL=https://… OC_USER=… OC_PASSWORD=… node tests/visual/pruefe-datepicker-xss.js
 */
'use strict';
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '../..');
const PW = [process.env.PLAYWRIGHT_MODULE, path.join(ROOT, 'node_modules', 'playwright'), '/opt/node22/lib/node_modules/playwright'].find((p) => p && fs.existsSync(p));
const { chromium } = require(PW);
const URL = process.env.OC_URL || 'http://127.0.0.1:18130';
(async () => {
	const b = await chromium.launch();
	const p = await (await b.newContext({ ignoreHTTPSErrors: true })).newPage();
	await p.goto(URL + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await p.fill('#user', process.env.OC_USER || 'admin'); await p.fill('#password', process.env.OC_PASSWORD || '');
	await Promise.all([p.waitForNavigation({ timeout: 30000 }).catch(() => {}), p.click('#submit, button[type=submit]')]);
	await p.goto(URL + '/index.php/apps/files/', { waitUntil: 'load' });
	const r = await p.evaluate(async () => {
		window.__xss = 0;
		const boese = (n) => '<img class="xss-' + n + '" src=x onerror="window.__xss++">';
		const $in = $('<input type="text">').appendTo('body');
		$in.datepicker({ showWeek: true, showButtonPanel: true, weekHeader: boese('week'), dayNames: Array(7).fill("x' onmouseover='window.__xss++"), dayNamesMin: Array(7).fill(boese('daymin')), calculateWeek: () => boese('calc'), prevText: boese('prev'), nextText: boese('next'), currentText: boese('cur'), closeText: boese('close') });
		$in.datepicker('show');
		await new Promise((res) => setTimeout(res, 800));
		const dp = document.getElementById('ui-datepicker-div');
		const out = { gerendert: !!dp, bilder: dp ? dp.querySelectorAll('img[class^="xss-"]').length : -1, attribute: dp ? dp.querySelectorAll('[onmouseover]').length : -1, ausgefuehrt: window.__xss };
		$in.datepicker('destroy').remove();
		return out;
	});
	await b.close();
	const sicher = r.gerendert && r.bilder === 0 && r.attribute === 0 && r.ausgefuehrt === 0;
	console.log(JSON.stringify(r));
	console.log(sicher ? 'Datepicker XSS OK' : 'Datepicker XSS VERWUNDBAR');
	process.exit(sicher ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
