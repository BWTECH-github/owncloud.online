'use strict';
/**
 * Alle Aufklappfelder der Oberflaeche - mit echten Mausklicks.
 *
 * Warum echte Maus und nicht element.click(): ein Klick ueber den Selektor
 * umgeht Ueberdeckungen. Genau daran scheiterte die erste Fassung dieser
 * Pruefung - sie meldete gruen, waehrend im Bild zwei Kaesten uebereinander
 * standen. Geklickt wird deshalb auf die Bildmitte des Feldes.
 *
 * Warum kein waitForTimeout: die Antwort auf /settings/groups/available
 * braucht auf dieser Instanz zwischen drei und neun Sekunden. Ein festes
 * Fenster traf mal und mal nicht; gewartet wird auf die Liste selbst.
 */
const { chromium } = require('playwright');
const { tokenFarbe } = require('./messhelfer');
const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const FRIST = 120000;

const befunde = [];
function pruefe(name, bedingung, wert) {
	const ok = !!bedingung;
	if (!ok) { befunde.push(name + ': ' + JSON.stringify(wert)); }
	console.log('  ' + (ok ? 'ok  ' : 'FEHL') + '   ' + name + '   ' + JSON.stringify(wert));
}

/** Klickt auf die Bildmitte eines Elements - wie eine Hand es taete. */
async function mausAuf(seite, halter) {
	const k = await halter.evaluate((el) => {
		el.scrollIntoView({ block: 'center' });
		const r = el.getBoundingClientRect();
		return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
	});
	await seite.mouse.click(k.x, k.y);
}

/** Liest die erste sichtbare Zeile der Benutzerliste im Browser. */
function ersteZeile() {
	return [...document.querySelectorAll('#userlist tbody tr')].find((z) => z.offsetParent !== null);
}

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 1600, height: 900 } });
	seite.setDefaultTimeout(FRIST); seite.setDefaultNavigationTimeout(FRIST);
	const skriptfehler = [];
	seite.on('pageerror', (e) => skriptfehler.push(e.message.slice(0, 160)));

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', 'admin');
	await seite.fill('#password', process.env.OC_PASSWORD);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');

	// ---------------------------------------------------------------- 1+2
	// Gruppen und Gruppenadministrator in der Benutzerliste (multiselect.js)
	await seite.goto(BASIS + '/index.php/settings/users', { waitUntil: 'domcontentloaded' });
	await seite.waitForFunction(
		() => [...document.querySelectorAll('#userlist tbody tr')].some((z) => z.offsetParent !== null),
		undefined, { timeout: FRIST });

	for (const spalte of ['groups', 'subadmins']) {
		console.log('');
		console.log('[' + spalte + '] Mehrfachauswahl in der Benutzerliste');
		const halter = seite.locator('#userlist tbody tr:visible').first()
			.locator('td.' + spalte + ' .groupsListContainer');
		if (!await halter.count()) { pruefe(spalte + ': Feld vorhanden', false, 'fehlt'); continue; }

		await mausAuf(seite, halter);
		let offen = true;
		await seite.waitForFunction((s) => {
			const z = [...document.querySelectorAll('#userlist tbody tr')].find((x) => x.offsetParent !== null);
			return z && z.querySelector('td.' + s + ' ul.multiselectoptions') !== null;
		}, spalte, { timeout: 60000 }).catch(() => { offen = false; });
		pruefe(spalte + ': Liste oeffnet auf Mausklick', offen, offen);
		if (!offen) { continue; }

		// Der Ausloeser bleibt stehen und meldet "offen" (seit 01.10.2026);
		// der Knopf, den multiselect.js baut, ist nur noch unsichtbarer Anker -
		// sichtbar ist genau EIN Feld. Die Liste schwebt mit 4 Pixeln Abstand
		// darunter oder, wenn unten der Platz fehlt, darueber.
		const lage = await seite.evaluate((s) => {
			const z = [...document.querySelectorAll('#userlist tbody tr')].find((x) => x.offsetParent !== null);
			const td = z.querySelector('td.' + s);
			const cont = td.querySelector('.groupsListContainer');
			const anchor = td.querySelector('div.multiselect.button:not(.groupsListContainer)');
			const liste = td.querySelector('ul.multiselectoptions');
			const lb = liste.getBoundingClientRect();
			const kb = cont.getBoundingClientRect();
			const below = lb.top >= kb.bottom - 1;
			return {
				ausloeserSichtbar: cont.offsetParent !== null,
				expanded: cont.getAttribute('aria-expanded'),
				anchorHidden: !anchor || anchor.offsetParent === null,
				gap: Math.round(below ? lb.top - kb.bottom : kb.top - lb.bottom),
				listeBreite: Math.round(lb.width),
				fieldWidth: Math.round(kb.width),
				eintraege: liste.querySelectorAll('li').length
			};
		}, spalte);
		pruefe(spalte + ': Ausloeser bleibt und meldet offen',
			lage.ausloeserSichtbar === true && lage.expanded === 'true' && lage.anchorHidden,
			{ sichtbar: lage.ausloeserSichtbar, expanded: lage.expanded, anchorHidden: lage.anchorHidden });
		pruefe(spalte + ': Liste sitzt am Feld', lage.gap >= 2 && lage.gap <= 8, lage.gap);
		pruefe(spalte + ': Liste mindestens feldbreit, hoechstens 300',
			lage.listeBreite >= lage.fieldWidth && lage.listeBreite <= 300,
			{ liste: lage.listeBreite, feld: lage.fieldWidth });
		// Der Platzhalter darf nicht gekappt werden: "Keine Gru.." war der
		// sichtbare Rest einer zu schmalen Spalte.
		const kappung = await seite.evaluate((sp) => {
			const z = [...document.querySelectorAll('#userlist tbody tr')].filter((x) => x.offsetParent !== null);
			const treffer = z.map((zeile) => {
				const t = zeile.querySelector('td.' + sp + ' .groupsList');
				return t && t.scrollWidth > t.clientWidth + 1
					? t.textContent.trim() + ' (' + t.scrollWidth + '>' + t.clientWidth + ')' : null;
			}).filter(Boolean);
			return treffer;
		}, spalte);
		pruefe(spalte + ': Beschriftung nicht gekappt', kappung.length === 0, kappung);

		// Eine leere Liste ist beim Gruppenadministrator kein Fehler: die
		// Gruppe "admin" ist dort ausgeschlossen (users.js, createGroupItem),
		// und auf einer frischen Instanz ist sie die einzige. Gemeldet wird
		// der Fall trotzdem - ein leerer Kasten ohne Hinweis ist schlechte
		// Bedienung, nur eben ein anderer Befund als ein toter Klick.
		if (lage.eintraege === 0) {
			console.log('         Hinweis: Liste ist leer (keine waehlbaren Gruppen) - Auswahl uebersprungen');
			await seite.mouse.click(60, 700);
			continue;
		}

		// Mit der Maus einen Eintrag waehlen und das Ergebnis nachlesen.
		const vorher = await seite.evaluate((s) => {
			const z = [...document.querySelectorAll('#userlist tbody tr')].find((x) => x.offsetParent !== null);
			return z.querySelector('td.' + s + ' .groupsList').textContent.trim();
		}, spalte);
		const eintrag = seite.locator('#userlist tbody tr:visible').first()
			.locator('td.' + spalte + ' ul.multiselectoptions li').first();
		await mausAuf(seite, eintrag);
		const angehakt = await eintrag.locator('input[type=checkbox]').isChecked().catch(() => null);
		pruefe(spalte + ': Mausklick erreicht den Eintrag', angehakt !== null, angehakt);

		// Schliessen durch Klick daneben - danach steht der Ausloeser wieder da.
		await seite.mouse.click(60, 700);
		let zu = true;
		await seite.waitForFunction((s) => {
			const z = [...document.querySelectorAll('#userlist tbody tr')].find((x) => x.offsetParent !== null);
			const td = z.querySelector('td.' + s);
			return td.querySelector('ul.multiselectoptions') === null
				&& td.querySelector('.groupsListContainer').offsetParent !== null;
		}, spalte, { timeout: 30000 }).catch(() => { zu = false; });
		pruefe(spalte + ': schliesst und gibt das Feld zurueck', zu, zu);
		const nachher = await seite.evaluate((s) => {
			const z = [...document.querySelectorAll('#userlist tbody tr')].find((x) => x.offsetParent !== null);
			return z.querySelector('td.' + s + ' .groupsList').textContent.trim();
		}, spalte);
		console.log('         Beschriftung: "' + vorher + '" -> "' + nachher + '"');
	}

	// ------------------------------------------------------------------ 3
	// Gruppenwahl in der Anlegezeile - dieselbe Bauart, anderer Ort.
	console.log('');
	console.log('[anlegen] Gruppenwahl in der Anlegezeile');
	const anlege = seite.locator('#newuser .groupsListContainer');
	if (await anlege.count()) {
		await mausAuf(seite, anlege);
		let auf = true;
		await seite.waitForFunction(
			() => document.querySelector('#newuser ul.multiselectoptions') !== null,
			undefined, { timeout: 60000 }).catch(() => { auf = false; });
		pruefe('anlegen: Liste oeffnet', auf, auf);
		if (auf) {
			const sichtbar = await seite.evaluate(
				() => document.querySelector('#newuser .groupsListContainer').offsetParent !== null);
			pruefe('anlegen: Ausloeser bleibt sichtbar', sichtbar === true, sichtbar);
			await seite.mouse.click(60, 700);
		}
	} else { pruefe('anlegen: Feld vorhanden', false, 'fehlt'); }

	// ------------------------------------------------------------------ 4
	// Das Kontingent ist ein echtes select. Geprueft wird die Optik, nicht das
	// Aufklappen: die Liste eines select zeichnet das Betriebssystem, sie
	// liegt ausserhalb des Dokuments und ist nicht messbar.
	console.log('');
	console.log('[kontingent] Auswahlfeld und Belegungsspalte');
	const kontingent = await seite.evaluate(() => {
		const z = [...document.querySelectorAll('#userlist tbody tr')].find((x) => x.offsetParent !== null);
		const tdQ = z.querySelector('td.quota');
		const tdU = z.querySelector('td.usage');
		if (!tdQ || !tdU) { return { fehlt: true }; }
		const sel = tdQ.querySelector('select.quota-user');
		const rQ = tdQ.getBoundingClientRect();
		const rS = sel.getBoundingClientRect();
		const balken = tdU.querySelector('.oco-quota-bar');
		const satz = tdU.querySelector('.oco-bar-text');
		const rU = tdU.getBoundingClientRect();
		const rT = satz ? satz.getBoundingClientRect() : null;
		const kopf = document.getElementById('headerUsage');
		return {
			luftOben: Math.round(rS.top - rQ.top),
			luftUnten: Math.round(rQ.bottom - rS.bottom),
			feldInZelle: Math.round(rS.width) <= Math.round(rQ.width),
			balkenSichtbar: balken ? balken.offsetParent !== null : false,
			satzText: satz ? satz.textContent.trim() : null,
			satzInZelle: rT ? (rT.bottom <= rU.bottom + 1 && rT.right <= rU.right + 1) : null,
			kopfBelegt: kopf ? kopf.textContent.trim() : null
		};
	});
	pruefe('kontingent: eigene Spalte da', !kontingent.fehlt && !!kontingent.kopfBelegt, kontingent.kopfBelegt);
	if (!kontingent.fehlt) {
		pruefe('kontingent: Feld senkrecht mittig',
			Math.abs(kontingent.luftOben - kontingent.luftUnten) <= 2,
			{ oben: kontingent.luftOben, unten: kontingent.luftUnten });
		pruefe('kontingent: Feld bleibt in der Zelle', kontingent.feldInZelle, kontingent.feldInZelle);
		pruefe('kontingent: Belegungssatz vollstaendig sichtbar', kontingent.satzInZelle !== false,
			{ satz: kontingent.satzText, drin: kontingent.satzInZelle });
	}

	// Jede Zeile einzeln: eine sichtbare Spur ohne Zahl daneben ist der
	// Zustand, den die Spezifitaetsfalle erzeugt hatte - das Skript hatte den
	// Behaelter versteckt, die Redesign-Regel zeigte ihn trotzdem, und die
	// Fuellung ohne gesetzte Breite nahm die ganze Spur ein. Im Bild war das
	// ein durchgehend gruener Balken bei einem Konto ohne jede Belegung.
	const zeilen = await seite.evaluate(() => {
		const aus = [];
		document.querySelectorAll('#userlist tbody tr').forEach((z) => {
			if (z.offsetParent === null) { return; }
			const td = z.querySelector('td.usage');
			if (!td) { return; }
			const bar = td.querySelector('.oco-quota-bar');
			const spur = td.querySelector('.oco-bar');
			const fill = spur ? spur.querySelector('span') : null;
			const satz = td.querySelector('.oco-bar-text');
			const r = td.getBoundingClientRect();
			aus.push({
				name: (z.querySelector('td.name, th.name') || {}).textContent?.trim().slice(0, 14) || '?',
				barSichtbar: bar ? bar.offsetParent !== null : false,
				spurSichtbar: spur ? spur.offsetParent !== null : false,
				fuellungGesetzt: fill ? fill.style.width !== '' : false,
				satz: satz ? satz.textContent.trim() : '',
				ueberstand: spur && spur.offsetParent
					? Math.round(spur.getBoundingClientRect().right - r.right) : 0
			});
		});
		return aus;
	});
	zeilen.forEach((z) => {
		pruefe('  Zeile "' + z.name + '": Spur nur mit gesetzter Fuellung',
			!z.spurSichtbar || z.fuellungGesetzt, { spur: z.spurSichtbar, fuellung: z.fuellungGesetzt });
		pruefe('  Zeile "' + z.name + '": kein Balken ohne Zahl',
			!z.barSichtbar || z.satz !== '', { bar: z.barSichtbar, satz: z.satz });
		pruefe('  Zeile "' + z.name + '": Spur bleibt in der Zelle', z.ueberstand <= 0, z.ueberstand);
	});

	// ------------------------------------------------------------------ 5
	// Die einfachen Auswahlfelder der Einstellungen. Genau drei Blaetter
	// tragen welche (grep "<select" in settings/templates/panels): Sprache
	// und Zeitzone, die Fassung mit Log-Stufe und Sendeweg, und die Freigabe.
	// Ein select klappt das Betriebssystem auf - messbar ist die Optik des
	// geschlossenen Feldes und ob es ueberhaupt bedienbar ist.
	const blaetter = [
		['/index.php/settings/personal?sectionid=locale', 'sprache'],
		['/index.php/settings/admin?sectionid=general', 'fassung'],
		['/index.php/settings/admin?sectionid=sharing', 'freigabe']
	];
	for (const [pfad, name] of blaetter) {
		console.log('');
		console.log('[' + name + '] einfache Auswahlfelder');
		await seite.goto(BASIS + pfad, { waitUntil: 'domcontentloaded' });
		await seite.waitForSelector('#app-content .section', { timeout: FRIST });
		await seite.waitForFunction(
			() => document.querySelectorAll('#app-content select').length > 0,
			undefined, { timeout: 60000 }).catch(() => {});
		const felder = await seite.evaluate(() => {
			const aus = [];
			document.querySelectorAll('#app-content select').forEach((s) => {
				if (s.offsetParent === null) { return; }
				const r = s.getBoundingClientRect();
				const st = getComputedStyle(s);
				const eltern = s.parentElement.getBoundingClientRect();
				aus.push({
					id: s.id || s.name || s.className,
					hoehe: Math.round(r.height),
					// Der Pfeil kommt aus dem Hintergrundbild: fehlt er, sieht
					// das Feld aus wie ein Textfeld und niemand klickt darauf.
					pfeil: st.backgroundImage !== 'none' || st.appearance !== 'none',
					// Tritt das Feld aus seinem Behaelter, ist die halbe
					// Beschriftung weg - genau der Fehler, der die
					// Gruppenwahl in der Tabelle entstellt hatte.
					drin: Math.round(r.right) <= Math.round(eltern.right) + 1,
					leer: s.options.length === 0
				});
			});
			return aus;
		});
		pruefe(name + ': Auswahlfelder gefunden', felder.length > 0, felder.length);
		felder.forEach((f) => {
			pruefe('  ' + name + ' "' + f.id + '" Hoehe 34 bis 44', f.hoehe >= 34 && f.hoehe <= 44, f.hoehe);
			pruefe('  ' + name + ' "' + f.id + '" hat einen Pfeil', f.pfeil, f.pfeil);
			pruefe('  ' + name + ' "' + f.id + '" bleibt im Behaelter', f.drin, f.drin);
			pruefe('  ' + name + ' "' + f.id + '" hat Eintraege', !f.leer, !f.leer);
		});
	}

	// ==================================================================== 6
	// A1: DAS AUFKLAPPFELD (select2) - EIN Bedienelement, viele Orte.
	//
	// Der Nutzerbefund lautete "ein kleines Fenster was man aufklappen kann,
	// sieht voll verbuggt aus" und "das gilt ueberall wo das ist". Es ist
	// tatsaechlich EIN Widget: select2 3.5.4. Geprueft wird deshalb an JEDEM
	// erreichbaren Ort dasselbe, und zwar mit denselben Zahlen.
	//
	// Warum Zahlen und nicht "sieht gut aus": der gemeldete leere Kasten IM
	// Kasten war das Suchfeld von select2, das die allgemeine Feldregel der
	// Einstellungen erwischt hatte - messbar als eigener Rahmen am
	// input.select2-input. Ein Rahmen von 0 ist der Beweis, dass er weg ist.
	//
	// Der Chip wird NUR in der Tags-Ansicht angefasst: dort ist die Auswahl
	// ein Filter. An den Einstellungs-Orten wuerde eine Auswahl die Gruppe
	// wirklich speichern - eine Pruefung darf die Instanz nicht veraendern.
	const TOKENRAHMEN = tokenFarbe('--oco-border-control');
	const FOKUSFARBE = 'rgb(0, 88, 74)';        // --oco-focus-color

	/* Wartet auf den ENDWERT: zwei gleiche Messungen mit MINDESTABSTAND.
	   Ohne den Abstand koennen zwei gleiche Frames mitten in der Einblendung
	   liegen - dann liest man eine Zwischenfarbe und jagt Phantome. */
	async function endwert(leser) {
		let letzt = null, gleich = 0;
		for (let i = 0; i < 40; i++) {
			const v = await seite.evaluate(leser);
			if (v !== null && JSON.stringify(v) === JSON.stringify(letzt)) {
				gleich += 1;
				if (gleich >= 2) { return v; }
			} else { gleich = 0; letzt = v; }
			await seite.waitForTimeout(120);
		}
		return letzt;
	}

	const a1Orte = [
		['tags', '/index.php/apps/files/?view=systemtagsfilter', '#app-content-view .select2-container'],
		['sicherheit', '/index.php/settings/admin?sectionid=security', '.select2-container'],
		['allgemein', '/index.php/settings/admin?sectionid=general', '.select2-container'],
		['teilen', '/index.php/settings/admin?sectionid=sharing', '.select2-container']
	];

	for (const [ort, pfad, sel] of a1Orte) {
		console.log('');
		console.log('[A1/' + ort + '] Aufklappfeld');
		await seite.goto(BASIS + pfad, { waitUntil: 'domcontentloaded' });
		let da = true;
		await seite.waitForFunction((q) => {
			return !![...document.querySelectorAll(q)].find((e) => e.offsetParent !== null);
		}, sel, { timeout: 60000 }).catch(() => { da = false; });
		pruefe(ort + ': Feld vorhanden', da, da);
		if (!da) { continue; }

		const stil = await seite.evaluate((q) => {
			const c = [...document.querySelectorAll(q)].find((e) => e.offsetParent !== null);
			const k = c.querySelector('.select2-choices, .select2-choice') || c;
			const s = getComputedStyle(k);
			const r = k.getBoundingClientRect();
			const inp = c.querySelector('input.select2-input');
			const si = inp ? getComputedStyle(inp) : null;
			return {
				hoehe: Math.round(r.height),
				rahmen: s.borderTopWidth + ' ' + s.borderTopStyle + ' ' + s.borderTopColor,
				radius: s.borderTopLeftRadius,
				verlauf: s.backgroundImage !== 'none',
				suchRahmenBreite: si ? si.borderTopWidth : null,
				suchRadius: si ? si.borderTopLeftRadius : null
			};
		}, sel);
		pruefe(ort + ': Kasten 42 hoch', stil.hoehe === 42, stil.hoehe);
		pruefe(ort + ': Rahmen 1px solid Tokenfarbe',
			stil.rahmen === '1px solid ' + TOKENRAHMEN, stil.rahmen);
		pruefe(ort + ': Radius 10px', stil.radius === '10px', stil.radius);
		pruefe(ort + ': kein Vendor-Verlauf', stil.verlauf === false, stil.verlauf);
		// Der Kern des Befundes: kein zweiter Kasten im Kasten.
		pruefe(ort + ': Suchfeld ohne eigenen Rahmen', stil.suchRahmenBreite === '0px', stil.suchRahmenBreite);
		pruefe(ort + ': Suchfeld ohne eigenen Radius', stil.suchRadius === '0px', stil.suchRadius);

		// Der SICHTBARE Behaelter, nicht der erste im Dokument: auf der
		// Teilen-Seite stehen zwei Felder in eingeklappten Abschnitten. Ein
		// Klick auf einen unsichtbaren Kasten landet bei 0/0 und meldet
		// faelschlich "klappt nicht auf".
		const nr = await seite.evaluate((q) => [...document.querySelectorAll(q)]
			.findIndex((e) => e.offsetParent !== null), sel);
		const halter = seite.locator(sel).nth(nr).locator('.select2-choices, .select2-choice').first();
		await mausAuf(seite, halter);
		let offen = true;
		await seite.waitForFunction(() => {
			const d = [...document.querySelectorAll('.select2-drop')].find((x) => x.offsetParent !== null);
			return d && d.offsetParent !== null;
		}, undefined, { timeout: 40000 }).catch(() => { offen = false; });
		pruefe(ort + ': klappt mit der Maus auf', offen, offen);

		if (offen) {
			const liste = await seite.evaluate(() => {
				const d = [...document.querySelectorAll('.select2-drop')].find((x) => x.offsetParent !== null);
				const ds = getComputedStyle(d);
				const c = document.querySelector('.select2-container-active');
				const dr = d.getBoundingClientRect();
				const cr = c ? c.getBoundingClientRect() : null;
				return {
					rahmen: ds.borderTopWidth + ' ' + ds.borderTopStyle + ' ' + ds.borderTopColor,
					radius: ds.borderBottomLeftRadius,
					schatten: ds.boxShadow !== 'none',
					ueberRechts: cr ? Math.abs(dr.right - cr.right) : null
				};
			});
			pruefe(ort + ': Liste mit Tokenrahmen',
				liste.rahmen === '1px solid ' + TOKENRAHMEN, liste.rahmen);
			pruefe(ort + ': Liste mit Radius 10px', liste.radius === '10px', liste.radius);
			pruefe(ort + ': Liste wirft einen Schatten', liste.schatten, liste.schatten);
			pruefe(ort + ': Liste steht buendig am Feld',
				liste.ueberRechts !== null && liste.ueberRechts <= 1, liste.ueberRechts);

			// Auf echte Zeilen warten - "Searching..." ist noch keine Liste.
			let zeilen = true;
			await seite.waitForFunction(() => {
				const d = [...document.querySelectorAll('.select2-drop')].find((x) => x.offsetParent !== null);
				return d && [...d.querySelectorAll('li.select2-result')].some((e) => e.offsetHeight > 0);
			}, undefined, { timeout: 40000 }).catch(() => { zeilen = false; });
			if (zeilen) {
				const z = await seite.evaluate(() => {
					const d = [...document.querySelectorAll('.select2-drop')].find((x) => x.offsetParent !== null);
					const li = [...d.querySelectorAll('li.select2-result')].filter((e) => e.offsetHeight > 0);
					const lab = li[0].querySelector('.select2-result-label');
					return { hoehe: Math.round(lab.getBoundingClientRect().height) };
				});
				// 36 ist der Entwurfswert; WCAG 2.5.8 verlangt 24.
				pruefe(ort + ': Zeilenhoehe mindestens 36', z.hoehe >= 36, z.hoehe);

				// Tastaturmarkierung mit einem zweiten, nicht-farblichen Merkmal
				// (WCAG 1.4.1): der Vendor markierte mit 1,13:1 gegen Weiss.
				await seite.keyboard.press('ArrowDown');
				await seite.waitForTimeout(250);
				const mark = await seite.evaluate(() => {
					const h = (([...document.querySelectorAll('.select2-drop')].find((x) => x.offsetParent !== null) || document).querySelector('.select2-highlighted'));
					if (!h) { return null; }
					const lab = h.querySelector('.select2-result-label') || h;
					const st = getComputedStyle(lab);
					return { flaeche: st.backgroundColor, balken: st.boxShadow };
				});
				pruefe(ort + ': Pfeiltaste markiert sichtbar', mark !== null, mark);
				if (mark) {
					pruefe(ort + ': Markierung traegt einen Balken (nicht nur Farbe)',
						/inset/.test(mark.balken), mark.balken);
				}
			}

			// Escape schliesst - select2 laesst die Klasse stehen und blendet
			// nur aus, deshalb wird die SICHTBARKEIT geprueft.
			await seite.keyboard.press('Escape');
			let zu = true;
			await seite.waitForFunction(() => {
				const d = [...document.querySelectorAll('.select2-drop')].find((x) => x.offsetParent !== null);
				return !d || d.offsetParent === null;
			}, undefined, { timeout: 20000 }).catch(() => { zu = false; });
			pruefe(ort + ': Escape schliesst die Liste', zu, zu);
		}

		// Tastatur: der Fokusrahmen liegt am BEHAELTER, nicht am Suchfeld.
		await seite.evaluate(() => { if (document.activeElement) { document.activeElement.blur(); } });
		await seite.waitForTimeout(300);
		await seite.evaluate((q) => {
			const c = [...document.querySelectorAll(q)].find((e) => e.offsetParent !== null);
			const f = c.querySelector('input.select2-input, a.select2-choice');
			if (f) { f.focus(); }
		}, sel);
		await seite.waitForTimeout(400);
		const fok = await endwert(() => {
			const c = document.querySelector('.select2-container-active')
				|| [...document.querySelectorAll('.select2-container')].find((e) => e.offsetParent !== null);
			if (!c) { return null; }
			const cs = getComputedStyle(c);
			const inp = c.querySelector('input.select2-input');
			const is = inp ? getComputedStyle(inp) : null;
			return {
				breite: cs.outlineWidth, farbe: cs.outlineColor,
				such: is ? is.outlineWidth : null
			};
		});
		pruefe(ort + ': Fokusrahmen 2px am Behaelter', !!fok && fok.breite === '2px', fok && fok.breite);
		pruefe(ort + ': Fokusrahmen in der Fokusfarbe', !!fok && fok.farbe === FOKUSFARBE, fok && fok.farbe);
		pruefe(ort + ': kein zweiter Rahmen am Suchfeld', !!fok && fok.such === '0px', fok && fok.such);
		await seite.keyboard.press('Escape');

		// Nur in der Tags-Ansicht: der Chip. Dort ist die Auswahl ein Filter
		// und veraendert die Instanz nicht.
		if (ort === 'tags') {
			await mausAuf(seite, halter);
			let hat = true;
			await seite.waitForFunction(() => {
				const d = [...document.querySelectorAll('.select2-drop')].find((x) => x.offsetParent !== null);
				return d && [...d.querySelectorAll('li.select2-result')].some((e) => e.offsetHeight > 0);
			}, undefined, { timeout: 40000 }).catch(() => { hat = false; });
			if (hat) {
				await seite.keyboard.press('ArrowDown');
				await seite.keyboard.press('Enter');
				await seite.waitForTimeout(900);
				const chip = await seite.evaluate(() => {
					const ch = document.querySelector('.select2-search-choice');
					if (!ch) { return null; }
					const cs = getComputedStyle(ch);
					const x = ch.querySelector('.select2-search-choice-close');
					const xs = x ? getComputedStyle(x) : null;
					const xr = x ? x.getBoundingClientRect() : null;
					return {
						radius: cs.borderTopLeftRadius, transform: cs.textTransform,
						kreuzBild: xs ? xs.backgroundImage : null,
						kreuzBreite: xr ? Math.round(xr.width) : null,
						kreuzHoehe: xr ? Math.round(xr.height) : null,
						kreuzName: x ? x.getAttribute('aria-label') : null
					};
				});
				pruefe('tags: ein Chip entsteht', chip !== null, chip);
				if (chip) {
					pruefe('tags: Chip ist eine Pille', chip.radius === '999px', chip.radius);
					// Der Vendor zwang alles klein: "Buchhaltung" wurde
					// "buchhaltung".
					pruefe('tags: Chip schreibt nicht klein', chip.transform === 'none', chip.transform);
					// Das Kreuz war ein FALSCHER Ausschnitt aus select2.png -
					// im Bild ein kleines Dreieck. Das war der Hauptgrund fuer
					// "sieht voll verbuggt aus".
					pruefe('tags: Kreuz ist ein echtes Symbol, kein Sprite',
						/close\.svg/.test(chip.kreuzBild || ''), chip.kreuzBild);
					pruefe('tags: Kreuz mindestens 24x24 (WCAG 2.5.8)',
						chip.kreuzBreite >= 24 && chip.kreuzHoehe >= 24,
						chip.kreuzBreite + 'x' + chip.kreuzHoehe);
					pruefe('tags: Kreuz hat einen Namen', !!chip.kreuzName, chip.kreuzName);
				}
			}
			// Abstand zur Kartenkante - das Feld klebte an der Kante.
			const einzug = await seite.evaluate(() => {
				const c = document.querySelector('#app-content-view .select2-container');
				const karte = c.closest('#app-content-view');
				return Math.round(c.getBoundingClientRect().left - karte.getBoundingClientRect().left);
			});
			pruefe('tags: Feld haelt Abstand zur Kartenkante', einzug >= 12, einzug);
		}
	}

	// ------------------------------------------------------------------ 7
	// Derselbe Kasten in der Detailleiste. Der Reiter "Tags" liegt hinter dem
	// Ueberlaufmenue "Mehr" - ein Klick auf die Reiterleiste allein findet
	// ihn nicht.
	console.log('');
	console.log('[A1/detailleiste] Aufklappfeld im Reiter Tags');
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await seite.waitForFunction(() => document.querySelectorAll('#fileList tr[data-file]').length > 0,
		undefined, { timeout: 60000 });
	const probeDatei = await seite.evaluate(() => {
		const z = [...document.querySelectorAll('#fileList tr[data-file]')]
			.find((t) => t.getAttribute('data-type') === 'file');
		return z ? z.getAttribute('data-file') : null;
	});
	if (!probeDatei) {
		pruefe('detailleiste: eine Datei zum Oeffnen da', false, 'keine');
	} else {
		await seite.evaluate((n) => { OCA.Files.App.fileList.showDetailsView(n); }, probeDatei);
		let mehr = true;
		await seite.waitForFunction(() => document.querySelector('#app-sidebar .oco-segment-more-button') !== null,
			undefined, { timeout: 40000 }).catch(() => { mehr = false; });
		if (mehr) {
			await mausAuf(seite, seite.locator('#app-sidebar .oco-segment-more-button'));
			await seite.waitForTimeout(600);
		}
		let reiter = true;
		await seite.waitForFunction(() => {
			const a = document.querySelector('#app-sidebar li.tabHeader[data-tabid="systemTagsTabView"] a');
			return a && a.offsetParent !== null;
		}, undefined, { timeout: 20000 }).catch(() => { reiter = false; });
		pruefe('detailleiste: Reiter Tags erreichbar', reiter, reiter);
		if (reiter) {
			await mausAuf(seite, seite.locator('#app-sidebar li.tabHeader[data-tabid="systemTagsTabView"] a'));
			let feld = true;
			await seite.waitForFunction(() => document.querySelector('#app-sidebar .select2-container') !== null,
				undefined, { timeout: 40000 }).catch(() => { feld = false; });
			pruefe('detailleiste: Aufklappfeld da', feld, feld);
			if (feld) {
				const d = await seite.evaluate(() => {
					const c = document.querySelector('#app-sidebar .select2-container');
					const k = c.querySelector('.select2-choices, .select2-choice') || c;
					const s = getComputedStyle(k);
					const inp = c.querySelector('input.select2-input');
					return {
						hoehe: Math.round(k.getBoundingClientRect().height),
						rahmen: s.borderTopWidth + ' ' + s.borderTopStyle + ' ' + s.borderTopColor,
						radius: s.borderTopLeftRadius,
						verlauf: s.backgroundImage !== 'none',
						suchRahmen: inp ? getComputedStyle(inp).borderTopWidth : null
					};
				});
				pruefe('detailleiste: Kasten 42 hoch', d.hoehe === 42, d.hoehe);
				pruefe('detailleiste: Rahmen 1px solid Tokenfarbe',
					d.rahmen === '1px solid ' + TOKENRAHMEN, d.rahmen);
				pruefe('detailleiste: Radius 10px', d.radius === '10px', d.radius);
				pruefe('detailleiste: kein Vendor-Verlauf', d.verlauf === false, d.verlauf);
				pruefe('detailleiste: Suchfeld ohne eigenen Rahmen', d.suchRahmen === '0px', d.suchRahmen);
			}
		}
	}

	console.log('');
	if (skriptfehler.length) {
		befunde.push('Skriptfehler: ' + [...new Set(skriptfehler)].join(' | '));
	}
	console.log(befunde.length
		? befunde.length + ' Abweichung(en):\n - ' + befunde.join('\n - ')
		: 'BESTANDEN');
	await browser.close();
	process.exit(befunde.length ? 1 : 0);
})();
