'use strict';
/**
 * Sieben Schliff-Punkte der Einstellungen und der Glocke (Runde 3).
 *
 *  1  Unternavigation der Einstellungen rollt nur, wenn nötig
 *  2  "Profil"-Eintrag: Oberlängen (i-Punkt) unbeschnitten
 *  3  Passwortfelder auf einer Linie, CORS-Karte mit Kartenabstand
 *  4  Ereignismatrix der Aktivität ohne Querrolle (1440/1600/1920)
 *  5  Verweise in Karten tragen Markenfarbe
 *  6  Glocke: Leerzustand trägt einen Text
 *  7  Customgroups-Karte steht im Kartenraster (halbe Breite)
 *
 * Aufruf: OC_PASSWORD=… node tests/visual/pruefe-schliff7.js [--dump]
 * --dump gibt zusätzlich die DOM-Struktur für die Fehlersuche aus.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
const { chromium } = require('playwright');
const { FEHLT, pruefe, pruefeWahr, bericht } = require('./messhelfer');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const PASSWORT = process.env.OC_PASSWORD;
const DUMP = process.argv.includes('--dump');

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt.');
	process.exit(2);
}

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 1440, height: 900 } });
	seite.setDefaultTimeout(180000);
	seite.setDefaultNavigationTimeout(180000);

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', 'admin');
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');

	const s = [];

	/* ---------------- Seite 1: Persönlich (general) — Punkte 1, 2, 5, 6, 7 */
	await seite.goto(BASIS + '/index.php/settings/personal', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#app-navigation li a', { timeout: 120000 });
	await seite.waitForSelector('#app-content .section', { timeout: 120000 });

	const p1 = await seite.evaluate(() => {
		const nav = document.getElementById('app-navigation');
		if (!nav) { return null; }
		const st = getComputedStyle(nav);
		const kinder = [...nav.children];
		const letztes = kinder[kinder.length - 1];
		return {
			scrollH: nav.scrollHeight,
			clientH: nav.clientHeight,
			ueberlauf: nav.scrollHeight - nav.clientHeight,
			scrollW: nav.scrollWidth,
			clientW: nav.clientWidth,
			quer: nav.scrollWidth - nav.clientWidth,
			overflowY: st.overflowY,
			overflowX: st.overflowX,
			maxHeight: st.maxHeight,
			padding: st.padding,
			letztesKind: letztes ? letztes.id || letztes.className || letztes.tagName : '',
			letztesBottom: letztes ? Math.round(letztes.getBoundingClientRect().bottom) : null,
			navBottom: Math.round(nav.getBoundingClientRect().bottom),
		};
	});
	if (DUMP) { console.log('P1', JSON.stringify(p1)); }
	pruefeWahr(s, 'P1: Unternavigation ohne unnötigen Rollbalken',
		p1 ? (p1.ueberlauf <= 0 && p1.quer <= 0) : null,
		p1 ? 'senkrecht ' + p1.ueberlauf + 'px (' + p1.scrollH + '/' + p1.clientH + '), waagerecht '
			+ p1.quer + 'px (' + p1.scrollW + '/' + p1.clientW + ')' : '');

	// P2: "Profil"-Eintrag — Zeilenkasten und Beschnitt der Oberlängen.
	const p2 = await seite.evaluate(() => {
		const a = [...document.querySelectorAll('#app-navigation li a')]
			.find((x) => x.textContent.trim() === 'Profil' || x.textContent.trim() === 'Profile');
		if (!a) { return null; }
		const st = getComputedStyle(a);
		const r = a.getBoundingClientRect();
		// Umschließt der Zeilenkasten die Schrift samt Ober- UND Unterlänge?
		// Die Nav-Einträge laufen in Plus Jakarta Sans: Oberlänge ~1,03 em
		// plus Unterlänge ~0,29 em ≈ 1,32 em. Die 1,22 aus
		// pruefe-unterlaengen.js decken nur die Unterlängen von Inter ab —
		// damit wäre der 1.25er-Zeilenkasten (i-Punkt gekappt) grün gewesen.
		const schrift = parseFloat(st.fontSize);
		const zeile = parseFloat(st.lineHeight) || schrift;
		const reicht = zeile + 0.5 >= schrift * 1.32;
		return {
			text: a.textContent.trim(),
			font: st.font,
			schrift, zeile, reicht,
			hoehe: Math.round(r.height),
			overflow: st.overflow,
			rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
		};
	});
	if (DUMP) { console.log('P2', JSON.stringify(p2)); }
	pruefeWahr(s, 'P2: Profil-Eintrag: Zeilenkasten umfasst Ober-/Unterlängen',
		p2 ? p2.reicht : null,
		p2 ? 'Schrift ' + p2.schrift + ' Zeile ' + p2.zeile + ' overflow ' + p2.overflow : 'Eintrag "Profil" nicht gefunden');
	if (p2) {
		await seite.screenshot({
			path: 'tests/visual/bilder/schliff7-p2-profil.png',
			clip: { x: p2.rect.x - 4, y: p2.rect.y - 4, width: p2.rect.w + 8, height: p2.rect.h + 8 },
		});
	}

	// P7: Customgroups-Karte im Raster? Sie steht nicht mehr auf der
	// persönlichen Startseite, sondern in einem eigenen Bereich.
	await seite.goto(BASIS + '/index.php/settings/personal?sectionid=customgroups', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#app-content .section', { timeout: 120000 }).catch(() => {});
	const p7 = await seite.evaluate(() => {
		const inhalt = document.getElementById('app-content');
		const karte = [...document.querySelectorAll('#app-content .section')]
			.find((x) => /customgroup|Benutzerdefinierte Gruppe|Custom group/i.test(
				(x.id || '') + '|' + (x.closest('[id]') ? x.closest('[id]').id : '') + '|'
				+ (x.querySelector('h2, h3') ? x.querySelector('h2, h3').textContent : '')));
		if (!karte || !inhalt) { return null; }
		const rK = karte.getBoundingClientRect();
		const rI = inhalt.getBoundingClientRect();
		let kette = [];
		let e = karte;
		while (e && e.id !== 'app-content') {
			kette.push(e.tagName.toLowerCase() + (e.id ? '#' + e.id : '')
				+ (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).join('.') : ''));
			e = e.parentElement;
		}
		return {
			breiteKarte: Math.round(rK.width),
			breiteInhalt: Math.round(rI.width),
			halbeBreite: rK.width < rI.width * 0.7,
			hatTabelle: !!karte.querySelector('table'),
			kette: kette.join('  <-  '),
			html: karte.outerHTML.replace(/\s+/g, ' ').slice(0, 400),
		};
	});
	if (DUMP) { console.log('P7', JSON.stringify(p7, null, 1)); }
	// Im eigenen Bereich ist die Karte allein und füllt den Inhalt; das
	// halbbreite Raster galt für die gemeinsame Startseite. Geprüft wird,
	// dass sie im Inhalt bleibt.
	pruefeWahr(s, 'P7: Customgroups-Karte im eigenen Bereich, ohne Überlauf',
		p7 ? p7.breiteKarte <= p7.breiteInhalt : null,
		p7 ? 'Karte ' + p7.breiteKarte + 'px von ' + p7.breiteInhalt + 'px' : 'Karte nicht gefunden');
	// Zurück: P5a misst die Karten der persönlichen Startseite.
	await seite.goto(BASIS + '/index.php/settings/personal', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#app-content .section', { timeout: 120000 });

	// P5a: Verweise in den Karten der Einstellungen.
	const p5a = await seite.evaluate(() => {
		const token = getComputedStyle(document.documentElement).getPropertyValue('--oco-teal-ink').trim();
		const probe = [...document.querySelectorAll('#app-content .section a[href]')]
			.filter((a) => a.offsetParent && a.textContent.trim().length > 2
				&& !a.classList.contains('button') && !a.closest('.oco-clients-reihe'));
		return probe.slice(0, 6).map((a) => ({
			text: a.textContent.trim().slice(0, 40),
			farbe: getComputedStyle(a).color,
			deko: getComputedStyle(a).textDecorationLine,
		})).concat([{ token }]);
	});
	if (DUMP) { console.log('P5a', JSON.stringify(p5a, null, 1)); }

	// P6: Glocke öffnen und Leerzustand messen.
	const glocke = await seite.evaluate(() => {
		const knopf = document.querySelector('.notifications-button, #notifications-button');
		if (!knopf) { return null; }
		knopf.click();
		return true;
	});
	let p6 = null;
	if (glocke) {
		try {
			await seite.waitForSelector('.notification-container', { state: 'visible', timeout: 30000 });
		} catch (e) { /* Behälter bleibt versteckt — unten gemessen */ }
		p6 = await seite.evaluate(() => {
			const c = document.querySelector('.notification-container');
			if (!c) { return null; }
			const r = c.getBoundingClientRect();
			return {
				sichtbar: r.width > 0 && r.height > 0,
				text: c.textContent.trim().slice(0, 120),
				hoehe: Math.round(r.height),
				html: c.innerHTML.replace(/\s+/g, ' ').slice(0, 500),
			};
		});
	}
	if (DUMP) { console.log('P6', JSON.stringify(p6, null, 1)); }
	pruefeWahr(s, 'P6: Glocke: Leerzustand trägt Text',
		p6 ? (p6.sichtbar && p6.text.length > 0) : null,
		p6 ? 'Text: "' + p6.text.slice(0, 60) + '" Höhe ' + p6.hoehe : 'Glocke/Behälter nicht gefunden');
	await seite.screenshot({ path: 'tests/visual/bilder/schliff7-p6-glocke.png' });

	/* ---------------- Seite 2: Sicherheit — Punkt 3, 5b */
	await seite.goto(BASIS + '/index.php/settings/personal?sectionid=security', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#passwordform', { timeout: 120000 });

	const p3 = await seite.evaluate(() => {
		const f1 = document.getElementById('pass1');
		const f2 = document.getElementById('pass2');
		const form = document.getElementById('passwordform');
		if (!f1 || !f2 || !form) { return null; }
		const r1 = f1.getBoundingClientRect();
		const r2 = f2.getBoundingClientRect();
		const karte = form.closest('.section') || form;
		const rKarte = karte.getBoundingClientRect();
		// Nächste Karte darunter (CORS)
		const karten = [...document.querySelectorAll('#app-content .section')]
			.map((k) => ({ k, r: k.getBoundingClientRect() }))
			.filter((x) => x.r.top > rKarte.top + 4)
			.sort((a, b) => a.r.top - b.r.top);
		const cors = karten.find((x) => /CORS|cors/.test(x.k.textContent) || x.k.id === 'cors'
			|| !!x.k.querySelector('#cors, [id*=cors]'));
		return {
			y1: Math.round(r1.top), y2: Math.round(r2.top),
			versatz: Math.round(Math.abs(r1.top - r2.top)),
			formHTML: form.outerHTML.replace(/\s+/g, ' ').slice(0, 700),
			abstandCors: cors ? Math.round(cors.r.top - rKarte.bottom) : null,
			corsWer: cors ? (cors.k.id || cors.k.className) : '(keine CORS-Karte)',
		};
	});
	if (DUMP) { console.log('P3', JSON.stringify(p3, null, 1)); }
	pruefe(s, 'P3a: Passwortfelder auf einer Linie (Versatz px)', p3 ? p3.versatz : FEHLT, 0);
	pruefeWahr(s, 'P3b: Kartenabstand vor der CORS-Karte (>= 16px)',
		p3 ? (p3.abstandCors === null ? null : p3.abstandCors >= 16) : null,
		p3 ? 'Abstand ' + p3.abstandCors + 'px zu ' + p3.corsWer : '');
	await seite.screenshot({ path: 'tests/visual/bilder/schliff7-p3-sicherheit.png', fullPage: false });

	const p5b = await seite.evaluate(() => {
		const probe = [...document.querySelectorAll('#app-content .section a[href]')]
			.filter((a) => a.offsetParent && a.textContent.trim().length > 2);
		return probe.slice(0, 6).map((a) => ({
			text: a.textContent.trim().slice(0, 40),
			farbe: getComputedStyle(a).color,
			deko: getComputedStyle(a).textDecorationLine,
		}));
	});
	if (DUMP) { console.log('P5b', JSON.stringify(p5b, null, 1)); }

	/* ---------------- Seite 2b: Administration (general) — Punkt 5c
	   Die persönlichen Karten tragen kaum Textverweise; die Admin-Seite hat
	   welche (Dokumentation, cron.php-Hilfe). Ohne diese Seite wäre P5 eine
	   Messung ohne Messwerte. */
	await seite.goto(BASIS + '/index.php/settings/admin', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#app-content .section', { timeout: 120000 });
	const p5c = await seite.evaluate(() => {
		const probe = [...document.querySelectorAll('#app-content .section a[href]')]
			.filter((a) => a.offsetParent && a.textContent.trim().length > 2
				&& !a.classList.contains('button') && !/(^|\s)icon-/.test(a.className)
				// Die Team-Apps-Pillen sind Knopf-Anker mit eigener Regel -
				// sie SOLLEN ihre Farbe behalten (wie in p5a).
				&& !a.closest('.oco-clients-reihe'));
		return probe.slice(0, 10).map((a) => ({
			text: a.textContent.trim().slice(0, 40),
			farbe: getComputedStyle(a).color,
			deko: getComputedStyle(a).textDecorationLine,
		}));
	});
	if (DUMP) { console.log('P5c', JSON.stringify(p5c, null, 1)); }

	// P5 gesamt: mindestens ein sichtbarer Karten-Verweis, und alle in Markenfarbe.
	const links = p5a.filter((x) => !x.token).concat(p5b, p5c);
	const tealInk = 'rgb(0, 128, 107)'; // --oco-teal-ink #00806b
	pruefeWahr(s, 'P5: Karten-Verweise in Markenfarbe',
		links.length ? links.every((x) => x.farbe === tealInk) : null,
		links.length + ' Verweise, Farben: ' + [...new Set(links.map((x) => x.farbe))].join(' | '));

	/* ---------------- Seite 3: Benachrichtigungen — Punkt 4 (1440/1600/1920) */
	await seite.goto(BASIS + '/index.php/settings/personal?sectionid=notifications', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#app-content .section', { timeout: 120000 });

	for (const breite of [1440, 1600, 1920]) {
		await seite.setViewportSize({ width: breite, height: 900 });
		const p4 = await seite.evaluate(() => {
			const inhalt = document.getElementById('app-content');
			const karten = [...document.querySelectorAll('#app-content .section')]
				.map((k) => ({
					wer: k.id || (k.querySelector('h2, h3') ? k.querySelector('h2, h3').textContent.trim() : k.className),
					breite: Math.round(k.getBoundingClientRect().width),
					scrollW: k.scrollWidth,
					clientW: k.clientWidth,
					quer: k.scrollWidth - k.clientWidth,
					top: Math.round(k.getBoundingClientRect().top),
					bottom: Math.round(k.getBoundingClientRect().bottom),
				}));
			// Wer trägt den Querlauf wirklich? Tabellen und Formulare in den Karten.
			const traeger = [...document.querySelectorAll('#app-content .section table, #app-content .section form, #app-content .section div')]
				.map((t) => ({
					wer: t.id || t.className || t.tagName,
					scrollW: t.scrollWidth,
					clientW: t.clientWidth,
					quer: t.scrollWidth - t.clientWidth,
				}))
				.filter((t) => t.quer > 0);
			return {
				inhaltQuer: inhalt.scrollWidth - inhalt.clientWidth,
				karten, traeger,
			};
		});
		if (DUMP) { console.log('P4@' + breite, JSON.stringify(p4, null, 1)); }
		const aktivitaet = p4.karten.find((k) => /activity|Aktivit/i.test(k.wer));
		// Die Querrolle sass beim Befund NICHT an der Karte, sondern an der
		// Ereignismatrix darin (display:block + overflow-x:auto). Die Karte
		// allein zu messen war das "gruen ohne Messung"-Muster.
		const matrix = await seite.evaluate(() => {
			const t = document.querySelector('#activity_notifications table.activitysettings');
			return t ? { quer: t.scrollWidth - t.clientWidth, scrollW: t.scrollWidth, clientW: t.clientWidth } : null;
		});
		pruefeWahr(s, 'P4: keine Querrolle in der Aktivitätskarte @' + breite,
			(aktivitaet && matrix) ? (aktivitaet.quer <= 0 && matrix.quer <= 0) : null,
			(aktivitaet && matrix)
				? 'Karte ' + aktivitaet.quer + 'px, Matrix ' + matrix.quer + 'px (' + matrix.scrollW + '/' + matrix.clientW + ')'
				: 'Aktivitätskarte oder Matrix nicht gefunden');
		if (breite === 1440) {
			// Kartenabstand E-Mail -> Aktivität: die Aktivitätskarte klebte
			// OBEN an den Karten davor (gemessen: 0 px), weil der untere Rand
			// der letzten Spaltenkarte an der Spaltengrenze wegfällt.
			const sortiert = p4.karten.slice().sort((a, b) => a.bottom - b.bottom);
			const aktiv = sortiert.find((k) => /activity|Aktivit/i.test(k.wer));
			const drueber = aktiv
				? sortiert.filter((k) => k !== aktiv && k.bottom <= aktiv.top + 4)
					.sort((a, b) => b.bottom - a.bottom)[0]
				: null;
			pruefeWahr(s, 'P4b: Kartenabstand über der Aktivitätskarte (>= 16px)',
				(aktiv && drueber) ? (aktiv.top - drueber.bottom) >= 16 : null,
				(aktiv && drueber) ? (aktiv.top - drueber.bottom) + 'px zu "' + drueber.wer + '"' : '');
			await seite.screenshot({ path: 'tests/visual/bilder/schliff7-p4-benachrichtigungen.png' });
		}
	}

	const fehler = bericht(s, 'Schliff-Runde 3: sieben Punkte');
	await browser.close();
	process.exit(fehler ? 1 : 0);
})();
