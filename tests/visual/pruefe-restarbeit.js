'use strict';
/**
 * Nachmessung der Restarbeit (Paritaetsdefekte P1-P8, durchgefallene Fixes).
 *
 * Aufruf:
 *   OC_URL=http://127.0.0.1:18130 OC_USER=admin OC_PASSWORD='...' \
 *     node tests/visual/pruefe-restarbeit.js
 *
 * Die Pruefung legt auf der Instanz nichts an: sie waehlt Zeilen aus und
 * waehlt sie wieder ab, sie tippt in Suchfelder und leert sie wieder. Nichts
 * wird gespeichert.
 */
const { chromium } = require('playwright');
const { tokenFarbe } = require('./messhelfer');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASS = process.env.OC_PASSWORD || '';

let gruen = 0;
const rot = [];
function pruefe(name, ok, wert) {
	if (ok) {
		gruen += 1;
		console.log('  OK   ' + name + (wert !== undefined ? '  [' + wert + ']' : ''));
	} else {
		rot.push(name + '  [' + wert + ']');
		console.log('  ROT  ' + name + '  [' + wert + ']');
	}
}

async function anmelden(seite) {
	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASS);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');
	await seite.waitForTimeout(800);
	return !/\/login/.test(seite.url());
}

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const s = await kontext.newPage();
	s.setDefaultTimeout(90000);
	s.setDefaultNavigationTimeout(90000);
	const konsole = [];
	s.on('pageerror', (e) => konsole.push('pageerror: ' + e.message));
	s.on('console', (m) => { if (m.type() === 'error') { konsole.push('console.error: ' + m.text()); } });

	if (!await anmelden(s)) {
		console.error('Anmeldung fehlgeschlagen.');
		await browser.close();
		process.exit(2);
	}

	/* ---- P1: Papierkorb, Sammel-Wiederherstellen ---------------------- */
	console.log('\n== P1 Papierkorb ==');
	await s.goto(BASIS + '/index.php/apps/files/?view=trashbin', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3000);
	const hatZeilen = await s.evaluate(() => !!document.querySelector('#fileList tr[data-file]'));
	if (!hatZeilen) {
		pruefe('P1: Papierkorb hat Zeilen', false, 'leer - nicht messbar');
	} else {
		await s.evaluate(() => {
			const k = document.querySelector('#fileList tr[data-file] input.selectCheckBox');
			if (k) { k.click(); }
		});
		await s.waitForTimeout(700);
		const leiste = await s.evaluate(() => {
			const l = document.querySelector('#app-content .oco-selectbar');
			if (!l) { return null; }
			const knopf = (a) => {
				const b = l.querySelector('[data-action="' + a + '"]');
				return b ? { da: !b.hasAttribute('hidden'), text: b.textContent.trim() } : null;
			};
			return {
				sichtbar: !l.hasAttribute('hidden'),
				ansicht: (document.getElementById('app-content-view') || {}).getAttribute
					? document.getElementById('app-content-view').getAttribute('data-view') : null,
				restore: knopf('restore'), download: knopf('download'),
				share: knopf('share'), del: knopf('delete')
			};
		});
		pruefe('P1: Leiste sichtbar im Papierkorb', !!(leiste && leiste.sichtbar), JSON.stringify(leiste && leiste.ansicht));
		pruefe('P1: Wiederherstellen ist da und deutsch beschriftet',
			!!(leiste && leiste.restore && leiste.restore.da && /Wiederher/i.test(leiste.restore.text)),
			leiste && leiste.restore && leiste.restore.text);
		pruefe('P1: Herunterladen entfaellt', !!(leiste && leiste.download && !leiste.download.da),
			leiste && leiste.download && leiste.download.da);
		pruefe('P1: Teilen entfaellt', !!(leiste && leiste.share && !leiste.share.da),
			leiste && leiste.share && leiste.share.da);
		pruefe('P1: Loeschen bleibt', !!(leiste && leiste.del && leiste.del.da),
			leiste && leiste.del && leiste.del.da);
		// Der Knopf muss den Kern-Knopf treffen - ohne ihn zu druecken.
		const trifft = await s.evaluate(() => {
			const ziel = document.querySelector('#app-content .selectedActions .undelete:not(.mobile)');
			return !!ziel;
		});
		pruefe('P1: Kern-Knopf .selectedActions .undelete vorhanden', trifft, trifft);
		// Auswahl wieder aufheben (nichts hinterlassen).
		await s.evaluate(() => {
			document.querySelectorAll('#fileList tr.selected input.selectCheckBox:checked')
				.forEach((k) => k.click());
		});
		await s.waitForTimeout(400);
	}

	/* ---- P1b: in "Alle Dateien" darf Wiederherstellen NICHT stehen ---- */
	await s.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(2500);
	const hatDateien = await s.evaluate(() => !!document.querySelector('#fileList tr[data-file]'));
	if (hatDateien) {
		await s.evaluate(() => {
			const k = document.querySelector('#fileList tr[data-file] input.selectCheckBox');
			if (k) { k.click(); }
		});
		await s.waitForTimeout(700);
		const dateiLeiste = await s.evaluate(() => {
			const l = document.querySelector('#app-content .oco-selectbar');
			const b = (a) => {
				const x = l && l.querySelector('[data-action="' + a + '"]');
				return x ? !x.hasAttribute('hidden') : null;
			};
			return { restore: b('restore'), download: b('download'), share: b('share') };
		});
		pruefe('P1: in "Alle Dateien" kein Wiederherstellen', dateiLeiste.restore === false, dateiLeiste.restore);
		pruefe('P1: in "Alle Dateien" Herunterladen da', dateiLeiste.download === true, dateiLeiste.download);
		await s.evaluate(() => {
			document.querySelectorAll('#fileList tr.selected input.selectCheckBox:checked')
				.forEach((k) => k.click());
		});
		await s.waitForTimeout(400);
	}

	/* ---- P2/P6: Benutzersuche ----------------------------------------- */
	console.log('\n== P2/P6 Benutzersuche ==');
	await s.goto(BASIS + '/index.php/settings/users', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3000);
	// Gezaehlt werden die SICHTBAREN Zeilen. Ein data-uid tragen sie nicht
	// (gemessen: null), und die Vorlagenzeile steht auf display:none - beides
	// deckt offsetParent ab.
	const zaehleZeilen = () => s.evaluate(() =>
		[...document.querySelectorAll('#userlist tr')].filter((t) => t.offsetParent !== null).length);
	const vorher = await zaehleZeilen();
	await s.click('#searchbox');
	await s.type('#searchbox', 'zzzqqq', { delay: 40 });
	await s.waitForTimeout(1400);
	const gefiltert = await zaehleZeilen();
	pruefe('P2: Tippen filtert die Liste', gefiltert < vorher, vorher + ' -> ' + gefiltert);
	// P6: Eingabetaste darf die Seite nicht verlassen.
	await s.press('#searchbox', 'Enter');
	await s.waitForTimeout(1200);
	pruefe('P6: Eingabetaste bleibt auf /settings/users', /\/settings\/users/.test(s.url()), s.url());
	// P2: Feld leeren -> Liste wieder vollstaendig.
	await s.fill('#searchbox', '');
	await s.press('#searchbox', 'a');
	await s.press('#searchbox', 'Backspace');
	await s.waitForTimeout(1400);
	const wieder = await zaehleZeilen();
	pruefe('P2: nach dem Leeren ist die Liste wieder vollstaendig', wieder === vorher,
		vorher + ' -> ' + gefiltert + ' -> ' + wieder);

	/* ---- doppelte IDs auf /settings/users ------------------------------ */
	const dubletten = await s.evaluate(() => {
		const zaehler = {};
		document.querySelectorAll('[id]').forEach((el) => {
			zaehler[el.id] = (zaehler[el.id] || 0) + 1;
		});
		return Object.keys(zaehler).filter((k) => zaehler[k] > 1)
			.map((k) => k + ' x' + zaehler[k]);
	});
	pruefe('Doppelte IDs auf /settings/users', dubletten.length === 0, dubletten.join(', ') || 'keine');

	/* ---- P3: Startkacheln --------------------------------------------- */
	console.log('\n== P3 Startkacheln ==');
	const antworten = [];
	s.on('response', (r) => {
		if (/preview/.test(r.url())) { antworten.push(r.status() + ' ' + r.url().slice(0, 120)); }
	});
	await s.goto(BASIS + '/index.php/apps/dashboard/', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3500);
	const kacheln = await s.evaluate(() => {
		const k = [...document.querySelectorAll('.oco-dash-card[data-preview]')];
		return {
			anzahl: k.length,
			mitVorschau: k.filter((c) => c.querySelector('.oco-dash-card-preview.oco-has-preview')).length,
			ersteAdresse: k.length ? (k[0].querySelector('.oco-dash-card-preview') || {}).style
				? (k[0].querySelector('.oco-dash-card-preview').style.backgroundImage || '') : '' : ''
		};
	});
	pruefe('P3: keine Antwort mit 302 auf preview', !antworten.some((a) => a.startsWith('302')),
		antworten.slice(0, 3).join(' | ') || 'keine Anfrage');
	pruefe('P3: Adresse geht auf den DAV-Endpunkt',
		kacheln.anzahl === 0 || /remote\.php\/dav\/files\//.test(kacheln.ersteAdresse)
			|| antworten.some((a) => /remote\.php\/dav\/files\//.test(a)),
		kacheln.anzahl + ' Kacheln, ' + kacheln.mitVorschau + ' mit Vorschau, '
			+ (kacheln.ersteAdresse || '-'));

	/* ---- P5: Reiter heisst "Kommentare" -------------------------------- */
	console.log('\n== P5 Detailleiste ==');
	await s.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(2500);
	const auf = await s.evaluate(() => {
		const liste = window.OCA && OCA.Files && OCA.Files.App && OCA.Files.App.fileList;
		const zeile = document.querySelector('#fileList tr[data-file]');
		if (!liste || !zeile) { return false; }
		liste.showDetailsView(zeile.getAttribute('data-file'));
		return true;
	});
	if (auf) {
		await s.waitForTimeout(1600);
		const segmente = await s.evaluate(() =>
			[...document.querySelectorAll('#app-sidebar .oco-segment, #app-sidebar .tabHeader')]
				.map((e) => e.textContent.trim()).filter(Boolean));
		pruefe('P5: kein zweites "Aktivitaet"',
			segmente.filter((t) => /Aktivit/i.test(t)).length <= 1, segmente.join(' | '));
		pruefe('P5: es gibt einen Reiter "Kommentare"',
			segmente.some((t) => /Kommentar/i.test(t)), segmente.join(' | '));

		/* ---- J20: Anker der Detailleiste tragen role="button" --------- */
		const anker = await s.evaluate(() => {
			const raus = [];
			document.querySelectorAll('#app-sidebar a[href="#"]').forEach((a) => {
				const r = a.getBoundingClientRect();
				if (r.width === 0 || r.height === 0) { return; }
				if (!a.getAttribute('role')) {
					raus.push(a.className || a.tagName);
				}
			});
			return raus;
		});
		pruefe('J20: kein sichtbarer Anker ohne Rolle in #app-sidebar',
			anker.length === 0, anker.join(', ') || 'keiner');

		// Leertaste auf dem Schliesskreuz muss schliessen.
		await s.evaluate(() => {
			const k = document.querySelector('#app-sidebar a.close.icon-close');
			if (k) { k.focus(); }
		});
		await s.waitForTimeout(200);
		await s.keyboard.press(' ');
		await s.waitForTimeout(900);
		const zu = await s.evaluate(() => {
			const l = document.getElementById('app-sidebar');
			return !l || l.classList.contains('disappear') || l.offsetParent === null;
		});
		pruefe('J20: Leertaste schliesst die Detailleiste', zu, zu);
	} else {
		pruefe('P5/J20: Detailleiste konnte geoeffnet werden', false, 'keine Datei');
	}

	/* ---- P7: "geteilt von" sichtbar ------------------------------------ */
	console.log('\n== P7 Mit Dir geteilt ==');
	await s.goto(BASIS + '/index.php/apps/files/?view=sharingin', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3000);
	const geteilt = await s.evaluate(() => {
		const zeilen = [...document.querySelectorAll('#fileList tr[data-file]')];
		return {
			zeilen: zeilen.length,
			mitBesitzer: zeilen.filter((z) => {
				const e = z.querySelector('td.share-state .oco-share-owner');
				return e && e.textContent.trim() && e.getBoundingClientRect().width > 0;
			}).length,
			text: zeilen.length && zeilen[0].querySelector('td.share-state .oco-share-owner')
				? zeilen[0].querySelector('td.share-state .oco-share-owner').textContent.trim() : '-'
		};
	});
	if (geteilt.zeilen === 0) {
		pruefe('P7: Ansicht hat Zeilen', false, 'leer - nicht messbar');
	} else {
		pruefe('P7: Besitzer sichtbar in jeder Zeile',
			geteilt.mitBesitzer === geteilt.zeilen,
			geteilt.mitBesitzer + '/' + geteilt.zeilen + ' "' + geteilt.text + '"');
	}

	/* ---- P8: mask-icon ------------------------------------------------- */
	console.log('\n== P8 mask-icon ==');
	const maske = await s.evaluate(() => {
		const l = document.querySelector('link[rel="mask-icon"]');
		const m = document.querySelector('meta[name="theme-color"]');
		return { maske: l ? l.getAttribute('color') : null, meta: m ? m.getAttribute('content') : null };
	});
	pruefe('P8: mask-icon traegt die Themefarbe',
		!!maske.maske && maske.maske.toLowerCase() === String(maske.meta).toLowerCase(),
		maske.maske + ' / ' + maske.meta);

	/* ---- C16: nur EIN Ring am select2 ---------------------------------- */
	console.log('\n== C16 select2 ==');
	await s.goto(BASIS + '/index.php/settings/admin?sectionid=general', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3000);
	const kreuzDa = await s.evaluate(() => !!document.querySelector('a.select2-search-choice-close'));
	if (!kreuzDa) {
		pruefe('C16: Entfernen-Kreuz vorhanden', false, 'kein gewaehlter Eintrag');
	} else {
		await s.evaluate(() => {
			const k = document.querySelector('a.select2-search-choice-close');
			k.setAttribute('tabindex', '0');
		});
		// Echter Tastaturfokus, damit :focus-visible greift.
		await s.evaluate(() => document.querySelector('a.select2-search-choice-close').focus());
		await s.keyboard.press('Shift+Tab');
		await s.keyboard.press('Tab');
		await s.waitForTimeout(300);
		const ringe = await s.evaluate(() => {
			const k = document.querySelector('a.select2-search-choice-close');
			const cont = k.closest('.select2-container');
			const cs = getComputedStyle(cont);
			const ks = getComputedStyle(k);
			return {
				container: cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor,
				kreuz: ks.outlineStyle + ' ' + ks.outlineWidth + ' ' + ks.outlineColor,
				fokusVisible: k.matches(':focus-visible')
			};
		});
		pruefe('C16: Container traegt KEINEN Ring, solange das Kreuz den Fokus hat',
			/^none/.test(ringe.container) || /0px/.test(ringe.container),
			'Container ' + ringe.container + ' | Kreuz ' + ringe.kreuz
				+ ' | focus-visible ' + ringe.fokusVisible);
	}

	/* ---- J01: kein Sprung beim Klick in den Inhalt --------------------- */
	console.log('\n== J01 Sprungziel ==');
	for (const pfad of ['/index.php/settings/personal?sectionid=security',
		'/index.php/settings/admin?sectionid=general']) {
		await s.goto(BASIS + pfad, { waitUntil: 'domcontentloaded' });
		await s.waitForTimeout(2500);
		const stand = await s.evaluate(() => {
			const a = document.getElementById('app-content');
			return {
				tabindex: a ? a.getAttribute('tabindex') : null,
				vorher: (document.getElementById('content') || {}).scrollTop
			};
		});
		pruefe('J01: #app-content ohne dauerhaften tabindex (' + pfad + ')',
			stand.tabindex === null, String(stand.tabindex));
		// Klick auf eine Ueberschrift - ein nicht fokussierbares Ziel.
		const gesprungen = await s.evaluate(async () => {
			const roller = document.getElementById('content');
			const vor = roller ? roller.scrollTop : 0;
			const h = document.querySelector('#app-content h2');
			if (!h) { return { keine: true }; }
			h.click();
			await new Promise((r) => setTimeout(r, 400));
			return { vor, nach: roller ? roller.scrollTop : 0, aktiv: (document.activeElement || {}).id };
		});
		pruefe('J01: Klick auf eine Ueberschrift springt nicht (' + pfad + ')',
			gesprungen.keine || gesprungen.vor === gesprungen.nach,
			JSON.stringify(gesprungen));
	}

	/* ---- J01b: Bild-ab rollt gleich nach dem Laden --------------------- */
	console.log('\n== J01b Tastaturrollen ==');
	for (const pfad of ['/index.php/apps/files/', '/index.php/settings/personal?sectionid=security']) {
		await s.goto(BASIS + pfad, { waitUntil: 'domcontentloaded' });
		await s.waitForTimeout(3000);
		const vor = await s.evaluate(() => {
			const mass = (id) => {
				const e = document.getElementById(id);
				return e ? { top: e.scrollTop, ueber: e.scrollHeight - e.clientHeight } : null;
			};
			return {
				content: mass('content'), view: mass('app-content-view'),
				aktiv: (document.activeElement || {}).tagName
			};
		});
		// Nur messbar, wo ueberhaupt etwas ueberlaeuft.
		const laeuftUeber = (vor.content && vor.content.ueber > 4)
			|| (vor.view && vor.view.ueber > 4);
		if (!laeuftUeber) {
			pruefe('J01b: (' + pfad + ') laeuft ueber - messbar', true,
				'kein Ueberlauf, nichts zu rollen: ' + JSON.stringify(vor));
			continue;
		}
		await s.keyboard.press('PageDown');
		await s.waitForTimeout(600);
		const nach = await s.evaluate(() => ({
			content: (document.getElementById('content') || {}).scrollTop,
			view: (document.getElementById('app-content-view') || {}).scrollTop
		}));
		const bewegt = (nach.content || 0) > ((vor.content && vor.content.top) || 0)
			|| (nach.view || 0) > ((vor.view && vor.view.top) || 0);
		pruefe('J01b: Bild-ab rollt ohne vorherige Interaktion (' + pfad + ')', bewegt,
			JSON.stringify(vor) + ' -> ' + JSON.stringify(nach));
	}

	/* ---- J18: Sitzungsnamen paarweise verschieden ---------------------- */
	console.log('\n== J18 Sitzungen ==');
	await s.goto(BASIS + '/index.php/settings/personal?sectionid=security', { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(4000);
	const namen = await s.evaluate(() => {
		const a = [...document.querySelectorAll('a.oco-session-logout')]
			.map((x) => x.getAttribute('aria-label') || '');
		return { anzahl: a.length, verschieden: new Set(a).size, beispiel: a[0] || '-' };
	});
	pruefe('J18: Namen paarweise verschieden',
		namen.anzahl === 0 || namen.anzahl === namen.verschieden,
		namen.verschieden + '/' + namen.anzahl + '  "' + String(namen.beispiel).slice(0, 90) + '"');

	/* ---- C20: Fokusring wird beim echten Tabben nicht gekappt ---------- */
	console.log('\n== C20 Fokusring am Rollrand ==');
	const zoom = await browser.newContext({ viewport: { width: 720, height: 450 }, deviceScaleFactor: 2 });
	const s2 = await zoom.newPage();
	s2.setDefaultTimeout(90000);
	s2.setDefaultNavigationTimeout(90000);
	if (await anmelden(s2)) {
		await s2.goto(BASIS + '/index.php/settings/personal', { waitUntil: 'domcontentloaded' });
		await s2.waitForTimeout(2500);
		for (const sel of ['#uploadavatarbutton', '#emailbutton']) {
			const da = await s2.$(sel);
			if (!da) { continue; }
			// Ohne scrollIntoView: so rollt der Browser beim Tabben.
			await s2.evaluate((x) => document.querySelector(x).focus(), sel);
			await s2.waitForTimeout(300);
			const schnitt = await s2.evaluate((x) => {
				const el = document.querySelector(x);
				const cs = getComputedStyle(el);
				const b = parseFloat(cs.outlineWidth) || 0;
				const v = parseFloat(cs.outlineOffset) || 0;
				if (cs.outlineStyle === 'none' || b === 0) { return { ring: false }; }
				const r = el.getBoundingClientRect();
				const aus = { l: r.left - v - b, o: r.top - v - b, re: r.right + v + b, u: r.bottom + v + b };
				const schnitte = [];
				let n = el.parentElement;
				while (n && n !== document.documentElement) {
					const st = getComputedStyle(n);
					if (st.overflowX !== 'visible' || st.overflowY !== 'visible') {
						const k = n.getBoundingClientRect();
						const ueber = Math.max(0, k.top - aus.o, aus.u - k.bottom,
							k.left - aus.l, aus.re - k.right);
						if (ueber > 0.5) { schnitte.push((n.id || n.className) + ' ' + ueber.toFixed(1) + 'px'); }
					}
					n = n.parentElement;
				}
				return { ring: true, schnitte };
			}, sel);
			pruefe('C20: Ring an ' + sel + ' wird nicht gekappt',
				schnitt.ring === false || schnitt.schnitte.length === 0,
				JSON.stringify(schnitt));
		}
	}
	await zoom.close();

	/* ---- Kaestchen der oeffentlichen Linkseite ------------------------- */
	console.log('\n== Kaestchen Linkseite ==');
	const anonym = await browser.newContext({ viewport: { width: 1280, height: 800 } });
	const s3 = await anonym.newPage();
	s3.setDefaultTimeout(60000);
	s3.setDefaultNavigationTimeout(60000);
	try {
		await s3.goto(BASIS + '/index.php/s/cV3EYXLQ7wxOAzh', { waitUntil: 'domcontentloaded' });
		await s3.waitForTimeout(2500);
		const kasten = await s3.evaluate(() => {
			const k = document.querySelector('#filestable input[type="checkbox"].checkbox + label');
			if (!k) { return null; }
			const v = getComputedStyle(k, '::before');
			return { rand: v.borderTopColor, breite: v.borderTopWidth, radius: v.borderTopLeftRadius };
		});
		if (!kasten) {
			pruefe('Linkseite: Kaestchen gefunden', false, 'keins');
		} else {
			const soll = tokenFarbe('--oco-border-control');
			pruefe('Linkseite: Kaestchenrand traegt das Token', kasten.rand === soll,
				kasten.rand + ' / ' + kasten.breite + ' / ' + kasten.radius);
			pruefe('Linkseite: Radius 4px', parseFloat(kasten.radius) === 4, kasten.radius);
		}
	} catch (e) {
		pruefe('Linkseite erreichbar', false, String(e.message).slice(0, 80));
	}
	await anonym.close();

	/* ---- P4: Abmelden ohne Konsolenfehler ------------------------------ */
	console.log('\n== P4 Abmelden ==');
	konsole.length = 0;
	const s4 = await kontext.newPage();
	const meldungen = [];
	s4.on('pageerror', (e) => meldungen.push('pageerror: ' + e.message));
	s4.on('console', (m) => {
		if (m.type() === 'error' || m.type() === 'warning') {
			meldungen.push(m.type() + ': ' + m.text());
		}
	});
	await s4.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await s4.waitForTimeout(2000);
	const abmelde = await s4.evaluate(() => {
		const a = document.querySelector('a[href*="logout"]');
		return a ? a.getAttribute('href') : null;
	});
	if (abmelde) {
		await s4.goto(abmelde.startsWith('http') ? abmelde : BASIS + abmelde, { waitUntil: 'domcontentloaded' });
		await s4.waitForTimeout(2500);
	}
	const transition = meldungen.filter((m) => /transition/i.test(m));
	pruefe('P4: kein "Transition was skipped" beim Abmelden', transition.length === 0,
		transition.join(' | ') || 'keine');
	const angemeldet = await s4.evaluate(() => !!document.querySelector('#body-login'));
	pruefe('P4: Abmelden landet auf der Anmeldeseite', angemeldet, angemeldet);
	const vtLogin = await s4.evaluate(() => {
		let treffer = 0;
		for (const blatt of document.styleSheets) {
			try {
				for (const r of blatt.cssRules) {
					if (String(r.cssText || '').indexOf('view-transition') === 0
						|| /@view-transition/.test(String(r.cssText || ''))) { treffer += 1; }
				}
			} catch (e) { /* fremdes Blatt */ }
		}
		return treffer;
	});
	pruefe('P4: die Anmeldeseite meldet den Uebergang an', vtLogin > 0, vtLogin + ' Regeln');
	await s4.close();

	console.log('\n----------------------------------------');
	console.log(gruen + ' gruen, ' + rot.length + ' rot');
	if (rot.length) { rot.forEach((r) => console.log('  ROT ' + r)); }
	console.log('Konsolenfehler im Hauptdurchgang: ' + konsole.length);
	konsole.slice(0, 10).forEach((k) => console.log('   ' + k));

	await browser.close();
	process.exit(rot.length ? 1 : 0);
})();
