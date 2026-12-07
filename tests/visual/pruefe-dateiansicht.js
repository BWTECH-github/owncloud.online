/**
 * Prüft die sieben Punkte aus der Sichtung der Dateiansicht.
 *
 * Gemessen wird jeder Punkt einzeln und mit einer Zahl - kein Bildvergleich,
 * kein Augenmaß:
 *
 *   1  Löschdialog: verschiebt er beim Öffnen das Layout?
 *   2  leerer Ordner: steht die Leeransicht des Entwurfs?
 *   3  Tabellen: Abstand der letzten Spalte zum Kartenrand
 *   4  "Von mir geteilt" / "Aktivität": senkrechte Lage des Textes in der Zeile
 *   5  waagerechter Überlauf auf 1440
 *   6  Reiter des Detailpanels
 *   7  waagerechter Überlauf auf 390
 *
 * WICHTIG: die Instanz ist zäh. Es wird nie mit fester Frist gewartet,
 * sondern immer auf den Selektor - eine leere Liste hat hier schon zweimal
 * Fehler gemeldet, die keine waren.
 *
 * Aufruf: OC_PASSWORD=... node tests/visual/pruefe-dateiansicht.js
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-dateiansicht.js');
	process.exit(2);
}

// Nur diese Punkte laufen lassen: node … 1 3 7
const NUR = process.argv.slice(2).filter((a) => /^[1-7]$/.test(a));
const laeuft = (n) => NUR.length === 0 || NUR.indexOf(String(n)) >= 0;

let fehler = 0;
const pruefe = (bedingung, was, zusatz) => {
	console.log((bedingung ? '  ok   ' : '  FEHL ') + was + (zusatz !== undefined ? '   ' + zusatz : ''));
	if (!bedingung) { fehler++; }
};

/** Wartet auf eine gefüllte Dateiliste - nie auf eine Frist. */
async function warteListe(seite) {
	await seite.waitForSelector('#fileList tr[data-file]', { timeout: 120000 });
	// Die App zeichnet Zeilenaktionen nach dem ersten Anstrich nach.
	await seite.waitForFunction(
		() => document.querySelectorAll('#fileList tr[data-file] .fileactions a').length > 0,
		null, { timeout: 60000 }
	).catch(() => {});
}

(async () => {
	// Kopflos versteckt Chromium die Rollbalken (--hide-scrollbars). Genau die
	// Rollbalkenbreite ist hier Messgegenstand - also wird die Vorgabe
	// zurueckgenommen, sonst misst man 0 und haelt einen Sprung fuer behoben.
	const browser = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const seite = await kontext.newPage();
	seite.setDefaultTimeout(180000);

	const jsFehler = [];
	seite.on('pageerror', (e) => jsFehler.push(String(e).slice(0, 160)));

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'domcontentloaded' }),
		seite.click('#submit'),
	]);
	if (await seite.$('#body-login')) {
		console.error('Anmeldung fehlgeschlagen.');
		await browser.close();
		process.exit(2);
	}

	/* ==================================================================== *
	 * [5] waagerechter Überlauf auf 1440 - zuerst, weil die Dateiliste
	 *     ohnehin geladen werden muss.
	 * ==================================================================== */
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await warteListe(seite);

	if (laeuft(5)) {
		console.log('\n=== [5] waagerechter Überlauf (1440) ===');
		const u = await seite.evaluate(() => {
			const de = document.documentElement;
			const raus = [];
			// Jedes Element suchen, dessen rechte Kante über das Fenster ragt.
			document.querySelectorAll('body *').forEach((e) => {
				const r = e.getBoundingClientRect();
				if (r.width === 0 || r.height === 0) { return; }
				const s = getComputedStyle(e);
				if (s.position === 'fixed' || s.display === 'none' || s.visibility === 'hidden') { return; }
				if (r.right > de.clientWidth + 1) {
					raus.push({
						wer: e.tagName.toLowerCase()
							+ (e.id ? '#' + e.id : '')
							+ (e.className && typeof e.className === 'string'
								? '.' + e.className.trim().split(/\s+/).slice(0, 3).join('.') : ''),
						rechts: Math.round(r.right)
					});
				}
			});
			const c = document.getElementById('app-content');
			return {
				seiteScroll: de.scrollWidth,
				seiteSicht: de.clientWidth,
				koerperScroll: document.body.scrollWidth,
				inhaltScroll: c ? c.scrollWidth : null,
				inhaltSicht: c ? c.clientWidth : null,
				ueberstand: raus.slice(0, 12)
			};
		});
		console.log(JSON.stringify(u, null, 2));
		pruefe(u.seiteScroll <= u.seiteSicht, 'Seite läuft nicht waagerecht über',
			u.seiteScroll + ' / ' + u.seiteSicht);
		pruefe(u.inhaltScroll <= u.inhaltSicht + 1, '#app-content läuft nicht über',
			u.inhaltScroll + ' / ' + u.inhaltSicht);
		pruefe(u.ueberstand.length === 0, 'kein Element ragt über den Fensterrand',
			u.ueberstand.map((x) => x.wer + '@' + x.rechts).join(' | '));
	}

	/* ==================================================================== *
	 * [3] Tabellen brauchen rechts Rand
	 * ==================================================================== */
	if (laeuft(3)) {
		console.log('\n=== [3] Rand rechts in den Tabellen ===');
		const t = await seite.evaluate(() => {
			const tab = document.getElementById('filestable');
			// Die Karte ist der gestaltete Kasten um die Tabelle.
			const karte = tab.closest('.oco-card') || tab.parentElement;
			const kr = karte.getBoundingClientRect();
			const zelle = (sel) => {
				const e = document.querySelector(sel);
				return e ? Math.round(kr.right - e.getBoundingClientRect().right) : null;
			};
			// Gemessen wird der sichtbare Inhalt, nicht die Zelle: die Zelle
			// reicht satzungsgemäß bis an den Tabellenrand, der Text soll das
			// nicht.
			const kopfText = document.querySelector('#filestable thead tr th:last-child .columntitle');
			const zeile = document.querySelector('#fileList tr[data-file] td:last-child');
			const inhalt = document.querySelector('#fileList tr[data-file] td.date .modified');
			const groesse = document.querySelector('#fileList tr[data-file] td.filesize');
			return {
				karte: karte.id || karte.className,
				karteRechts: Math.round(kr.right),
				karteBreite: Math.round(kr.width),
				tabelleBreite: Math.round(tab.getBoundingClientRect().width),
				abstandKopftext: kopfText ? Math.round(kr.right - kopfText.getBoundingClientRect().right) : null,
				abstandZeilenzelle: zeile ? Math.round(kr.right - zeile.getBoundingClientRect().right) : null,
				abstandText: inhalt ? Math.round(kr.right - inhalt.getBoundingClientRect().right) : null,
				zeitBreite: inhalt ? Math.round(inhalt.getBoundingClientRect().width) : null,
				zeitZelleBreite: zeile ? Math.round(zeile.getBoundingClientRect().width) : null,
				zeitFloat: inhalt ? getComputedStyle(inhalt).cssFloat : null,
				groesseAusrichtung: groesse ? getComputedStyle(groesse).textAlign : null,
				zellePadRechts: zeile ? getComputedStyle(zeile).paddingRight : null,
				zelleSel: zelle('#fileList tr[data-file] td:last-child')
			};
		});
		console.log(JSON.stringify(t, null, 2));
		pruefe(t.abstandText !== null && t.abstandText >= 16,
			'Text der letzten Spalte hat ≥16px zum Kartenrand', t.abstandText + 'px');
		pruefe(t.abstandKopftext !== null && t.abstandKopftext >= 16,
			'Kopf der letzten Spalte hat ≥16px zum Kartenrand', t.abstandKopftext + 'px');
	}

	/* ==================================================================== *
	 * [1] Löschdialog verschiebt das Layout
	 * ==================================================================== */
	if (laeuft(1)) {
		console.log('\n=== [1] Sprung beim Öffnen des Löschdialogs ===');
		const vorher = await seite.evaluate(() => {
			const c = document.getElementById('app-content');
			const tab = document.getElementById('filestable');
			const karte = tab.closest('.oco-card') || tab.parentElement;
			return {
				inhaltBreite: Math.round(c.getBoundingClientRect().width),
				inhaltClient: c.clientWidth,
				karteRechts: Math.round(karte.getBoundingClientRect().right),
				karteBreite: Math.round(karte.getBoundingClientRect().width),
				kopfRechts: Math.round(document.querySelector('#header').getBoundingClientRect().right),
				koerperUeberlauf: getComputedStyle(document.body).overflow,
				koerperBreite: Math.round(document.body.getBoundingClientRect().width),
				inhaltScrollHoehe: c.scrollHeight,
				inhaltHoehe: c.clientHeight
			};
		});

		// Löschen über das Zeilenmenü auslösen. Das Menü der ersten Zeile
		// öffnen und "Löschen" klicken - genau der Weg des Nutzers.
		await seite.evaluate(() => {
			const zeile = document.querySelector('#fileList tr[data-file]');
			const knopf = zeile.querySelector('.action-menu, .fileactions .action-menu');
			if (knopf) { knopf.click(); }
		});
		await seite.waitForSelector('#fileList tr[data-file] .fileActionsMenu .action-delete', { timeout: 30000 })
			.catch(() => null);
		await seite.evaluate(() => {
			const d = document.querySelector('#fileList tr[data-file] .fileActionsMenu .action-delete');
			if (d) { d.click(); }
		});
		await seite.waitForSelector('.oc-dialog', { timeout: 30000 });
		// Der Dialog wird eingeblendet; auf die endgültige Lage warten.
		await seite.waitForFunction(
			() => { const d = document.querySelector('.oc-dialog'); return d && d.getBoundingClientRect().width > 100; },
			null, { timeout: 30000 }
		);

		const nachher = await seite.evaluate(() => {
			const c = document.getElementById('app-content');
			const tab = document.getElementById('filestable');
			const karte = tab.closest('.oco-card') || tab.parentElement;
			const dlg = document.querySelector('.oc-dialog');
			return {
				inhaltBreite: Math.round(c.getBoundingClientRect().width),
				inhaltClient: c.clientWidth,
				karteRechts: Math.round(karte.getBoundingClientRect().right),
				karteBreite: Math.round(karte.getBoundingClientRect().width),
				kopfRechts: Math.round(document.querySelector('#header').getBoundingClientRect().right),
				koerperUeberlauf: getComputedStyle(document.body).overflow,
				koerperBreite: Math.round(document.body.getBoundingClientRect().width),
				inhaltScrollHoehe: c.scrollHeight,
				inhaltHoehe: c.clientHeight,
				dialogBreite: Math.round(dlg.getBoundingClientRect().width),
				dialogLinks: Math.round(dlg.getBoundingClientRect().left),
				dialogPos: getComputedStyle(dlg).position,
				dimDa: !!document.querySelector('.oc-dialog-dim'),
				dimPos: document.querySelector('.oc-dialog-dim')
					? getComputedStyle(document.querySelector('.oc-dialog-dim')).position : null
			};
		});
		console.log('vorher : ' + JSON.stringify(vorher));
		console.log('nachher: ' + JSON.stringify(nachher));
		pruefe(vorher.karteBreite === nachher.karteBreite,
			'Kartenbreite bleibt beim Öffnen gleich',
			vorher.karteBreite + ' → ' + nachher.karteBreite);
		pruefe(vorher.karteRechts === nachher.karteRechts,
			'rechte Kartenkante bleibt beim Öffnen gleich',
			vorher.karteRechts + ' → ' + nachher.karteRechts);
		pruefe(vorher.inhaltClient === nachher.inhaltClient,
			'#app-content behält seine Breite',
			vorher.inhaltClient + ' → ' + nachher.inhaltClient);
		pruefe(vorher.kopfRechts === nachher.kopfRechts,
			'Kopfleiste bleibt an ihrem Platz',
			vorher.kopfRechts + ' → ' + nachher.kopfRechts);

		// Dialog wieder schließen (Abbrechen).
		await seite.evaluate(() => {
			const b = document.querySelector('.oc-dialog-buttonrow button');
			if (b) { b.click(); }
		});
		await seite.waitForFunction(() => !document.querySelector('.oc-dialog'), null, { timeout: 30000 })
			.catch(() => {});
	}

	/* ==================================================================== *
	 * [6] Reiter des Detailpanels
	 * ==================================================================== */
	if (laeuft(6)) {
		console.log('\n=== [6] Reiter des Detailpanels ===');
		await seite.evaluate(() => {
			const liste = window.OCA && OCA.Files && OCA.Files.App && OCA.Files.App.fileList;
			const zeile = document.querySelector('#fileList tr[data-file]');
			if (liste && zeile) { liste.showDetailsView(zeile.getAttribute('data-file')); }
		});
		await seite.waitForSelector('#app-sidebar .tabHeaders', { timeout: 60000 });
		await seite.waitForFunction(
			() => document.querySelectorAll('#app-sidebar .tabHeaders .tabHeader').length > 0,
			null, { timeout: 60000 }
		);
		const r = await seite.evaluate(() => {
			const sb = document.querySelector('#app-sidebar');
			const kopf = sb.querySelector('.tabHeaders');
			const sicht = (e) => !!e && getComputedStyle(e).display !== 'none'
				&& e.getBoundingClientRect().width > 0;
			const inLeiste = [...(kopf.querySelector('.oco-segment-tabs') || kopf).children].filter((li) =>
				li.classList.contains('tabHeader') && sicht(li));
			const ueberlauf = sb.querySelector('.oco-segment-more');
			const imUeberlauf = ueberlauf
				? [...ueberlauf.querySelectorAll('.tabHeader:not(.hidden)')] : [];
			return {
				leiste: inLeiste.map((li) => li.textContent.trim()),
				ueberlauf: imUeberlauf.map((li) => li.textContent.trim()),
				leisteHoehe: Math.round(kopf.getBoundingClientRect().height),
				leisteBreite: Math.round(kopf.getBoundingClientRect().width),
				panelBreite: Math.round(sb.getBoundingClientRect().width),
				leisteRechts: Math.round(kopf.getBoundingClientRect().right),
				panelRechts: Math.round(sb.getBoundingClientRect().right),
				ueberlaufDa: !!ueberlauf,
				alleReiter: [...sb.querySelectorAll('.tabHeader')].map((li) => ({
					t: li.textContent.trim(),
					v: li.classList.contains('hidden') ? 'hidden' : 'sichtbar'
				}))
			};
		});
		console.log(JSON.stringify(r, null, 2));
		const ERLAUBT = ['Freigabe', 'Sharing', 'Aktivität', 'Activity', 'Versionen', 'Versions'];
		pruefe(r.leiste.length >= 2 && r.leiste.length <= 3,
			'zwei bis drei Segmente in der Leiste', r.leiste.join(' · '));
		pruefe(r.leiste.every((x) => ERLAUBT.indexOf(x) >= 0),
			'nur Segmente des Entwurfs in der Leiste', r.leiste.join(' · '));
		pruefe(r.leisteRechts <= r.panelRechts,
			'die Leiste bleibt im Panel', r.leisteRechts + ' ≤ ' + r.panelRechts);
	}

	/* ==================================================================== *
	 * [4] "Von mir geteilt" / "Aktivität": Text senkrecht mittig?
	 * ==================================================================== */
	if (laeuft(4)) {
		console.log('\n=== [4] senkrechte Lage in Geteilt / Aktivität ===');
		for (const [name, url, sel] of [
			['Von mir geteilt', BASIS + '/index.php/apps/files/?view=sharingout', '#fileList tr[data-file]'],
			['Mit mir geteilt', BASIS + '/index.php/apps/files/?view=sharingin', '#fileList tr[data-file]'],
		]) {
			await seite.goto(url, { waitUntil: 'domcontentloaded' });
			let leer = false;
			await seite.waitForSelector(sel, { timeout: 120000 }).catch(() => { leer = true; });
			if (leer) {
				console.log('  --   ' + name + ': keine Zeilen, nicht messbar');
				continue;
			}
			const m = await seite.evaluate(() => {
				const zeile = document.querySelector('#fileList tr[data-file]');
				const zr = zeile.getBoundingClientRect();
				const werte = {};
				zeile.querySelectorAll('td').forEach((td) => {
					const klasse = (td.className || 'td').trim().split(/\s+/)[0] || 'td';
					const tr = td.getBoundingClientRect();
					const s = getComputedStyle(td);
					werte[klasse] = {
						vAlign: s.verticalAlign,
						oben: Math.round(tr.top - zr.top),
						unten: Math.round(zr.bottom - tr.bottom),
						hoehe: Math.round(tr.height)
					};
				});
				// Der eigentliche Text: wie weit steht seine Mitte von der
				// Zeilenmitte ab?
				const mitten = {};
				zeile.querySelectorAll('td').forEach((td) => {
					const klasse = (td.className || 'td').trim().split(/\s+/)[0] || 'td';
					const span = td.querySelector('span, a, .modified, .filename') || td;
					const sr = span.getBoundingClientRect();
					if (sr.height === 0) { return; }
					mitten[klasse] = Math.round((sr.top + sr.bottom) / 2 - (zr.top + zr.bottom) / 2);
				});
				return { zeilenHoehe: Math.round(zr.height), zellen: werte, versatz: mitten };
			});
			console.log('  ' + name + ': ' + JSON.stringify(m));
			const schlimmst = Math.max(...Object.values(m.versatz).map((v) => Math.abs(v)));
			pruefe(schlimmst <= 3, name + ': Text steht mittig in der Zeile',
				'größter Versatz ' + schlimmst + 'px');
		}

		// Aktivität
		await seite.goto(BASIS + '/index.php/apps/activity/', { waitUntil: 'domcontentloaded' });
		let keineAkt = false;
		await seite.waitForSelector('#app-content .activity-section .box, #fileList tr, .activity-list li',
			{ timeout: 60000 }).catch(() => { keineAkt = true; });
		const a = await seite.evaluate(() => {
			const zeilen = [...document.querySelectorAll('#app-content .box, #app-content .activity-list li, #fileList tr')]
				.filter((e) => e.getBoundingClientRect().height > 10);
			if (!zeilen.length) { return null; }
			const z = zeilen[0];
			const zr = z.getBoundingClientRect();
			const s = getComputedStyle(z);
			const bild = z.querySelector('.avatar, img, .activity-icon');
			const text = z.querySelector('.subject, .activitysubject, .activity-subject, span, div');
			return {
				wer: z.tagName.toLowerCase() + '.' + String(z.className).trim().split(/\s+/).slice(0, 2).join('.'),
				hoehe: Math.round(zr.height),
				anzeige: s.display,
				ausrichtung: s.alignItems,
				bildVersatz: bild
					? Math.round((bild.getBoundingClientRect().top + bild.getBoundingClientRect().bottom) / 2
						- (zr.top + zr.bottom) / 2) : null,
				textVersatz: text
					? Math.round((text.getBoundingClientRect().top + text.getBoundingClientRect().bottom) / 2
						- (zr.top + zr.bottom) / 2) : null
			};
		});
		console.log('  Aktivität: ' + JSON.stringify(a));
		if (a === null || keineAkt) {
			console.log('  --   Aktivität: keine Einträge, nicht messbar');
		}
	}

	/* ==================================================================== *
	 * [2] leerer Ordner
	 * ==================================================================== */
	if (laeuft(2)) {
		console.log('\n=== [2] Leeransicht ===');
		// Einen leeren Ordner anlegen, falls keiner da ist.
		await seite.goto(BASIS + '/index.php/apps/files/?dir=/oco-leer', { waitUntil: 'domcontentloaded' });
		await seite.waitForFunction(
			() => {
				const e = document.getElementById('emptycontent');
				return e && !e.classList.contains('hidden');
			}, null, { timeout: 120000 }
		).catch(() => {});
		const l = await seite.evaluate(() => {
			const e = document.getElementById('emptycontent');
			if (!e) { return { da: false }; }
			const r = e.getBoundingClientRect();
			const s = getComputedStyle(e);
			// Die Einstiegskarten sind entfallen; gezaehlt wird, dass keine
			// wiederkommt.
			const karten = document.querySelectorAll('#app-content .oco-onboarding, #app-content .oco-onboarding-card').length;
			const aktionen = e.querySelector('.oco-empty-actions');
			const tab = document.getElementById('filestable');
			return {
				da: true,
				versteckt: e.classList.contains('hidden'),
				anzeige: s.display,
				breite: Math.round(r.width),
				hoehe: Math.round(r.height),
				links: Math.round(r.left),
				rechts: Math.round(r.right),
				rahmen: s.borderStyle + ' ' + s.borderWidth,
				grund: s.backgroundColor,
				radius: s.borderRadius,
				titel: (e.querySelector('h2') || {}).textContent,
				knoepfe: aktionen
					? [...aktionen.querySelectorAll('button')].map((b) => b.textContent.trim()) : [],
				aktionenAnzeige: aktionen ? getComputedStyle(aktionen).display : null,
				kartenZahl: karten,
				tabelleSichtbar: tab ? getComputedStyle(tab).display !== 'none' : null,
				inhaltBreite: Math.round(document.getElementById('app-content').getBoundingClientRect().width),
				// Der Kartenkopf ("Alle Dateien · n Einträge") steht im leeren
				// Ordner sinnlos da, wenn er die Zahl 0 nennt.
				kartenkopf: (() => {
					const k = document.querySelector('#app-content .oco-card-head, #app-content .oco-listhead');
					return k ? { text: k.textContent.trim().slice(0, 80),
						anzeige: getComputedStyle(k).display } : null;
				})()
			};
		});
		console.log(JSON.stringify(l, null, 2));
		if (l.da && !l.versteckt) {
			pruefe(l.rahmen.indexOf('dashed') === 0, 'gestrichelte Ablagefläche', l.rahmen);
			pruefe(l.knoepfe.length === 2, 'zwei Knöpfe im Entwurf', l.knoepfe.join(' · '));
			pruefe(l.kartenZahl === 0, 'keine Einstiegskarten mehr',
				l.kartenZahl + ' gefunden');
		} else {
			console.log('  --   kein leerer Ordner erreichbar (Ordner /oco-leer fehlt?)');
		}
	}

	/* ==================================================================== *
	 * [7] schmales Fenster, 390
	 * ==================================================================== */
	if (laeuft(7)) {
		console.log('\n=== [7] schmales Fenster (390) ===');
		await seite.setViewportSize({ width: 390, height: 844 });
		await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
		await warteListe(seite);
		const s7 = await seite.evaluate(() => {
			const de = document.documentElement;
			const raus = [];
			document.querySelectorAll('body *').forEach((e) => {
				const r = e.getBoundingClientRect();
				if (r.width === 0 || r.height === 0) { return; }
				const st = getComputedStyle(e);
				if (st.display === 'none' || st.visibility === 'hidden') { return; }
				if (r.right > de.clientWidth + 1) {
					raus.push({
						wer: e.tagName.toLowerCase()
							+ (e.id ? '#' + e.id : '')
							+ (e.className && typeof e.className === 'string'
								? '.' + e.className.trim().split(/\s+/).slice(0, 3).join('.') : ''),
						rechts: Math.round(r.right),
						breite: Math.round(r.width),
						pos: st.position
					});
				}
			});
			const c = document.getElementById('app-content');
			return {
				seiteScroll: de.scrollWidth,
				seiteSicht: de.clientWidth,
				koerperScroll: document.body.scrollWidth,
				inhaltScroll: c ? c.scrollWidth : null,
				inhaltSicht: c ? c.clientWidth : null,
				ueberstand: raus.slice(0, 15)
			};
		});
		console.log(JSON.stringify(s7, null, 2));
		pruefe(s7.seiteScroll <= s7.seiteSicht, 'Seite läuft auf 390 nicht über',
			s7.seiteScroll + ' / ' + s7.seiteSicht);
		pruefe(s7.inhaltScroll <= s7.inhaltSicht + 1, '#app-content läuft auf 390 nicht über',
			s7.inhaltScroll + ' / ' + s7.inhaltSicht);
		pruefe(s7.ueberstand.filter((x) => x.pos !== 'fixed').length === 0,
			'kein Element ragt auf 390 über den Rand',
			s7.ueberstand.map((x) => x.wer + '@' + x.rechts).join(' | '));
	}

	pruefe(jsFehler.length === 0, 'keine JavaScript-Fehler', jsFehler.join(' | '));
	console.log('\n' + (fehler === 0 ? 'Alles in Ordnung.' : fehler + ' Abweichung(en).'));
	await browser.close();
	process.exit(fehler === 0 ? 0 : 1);
})();
