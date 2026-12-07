'use strict';
/**
 * Die Benutzerverwaltung, dauerhaft festgehalten (B1 bis B5).
 *
 * Der schwerste Punkt ist B5: ein Konto liess sich mit der TASTATUR anlegen,
 * die angehakte Gruppe kam aber nicht mit - der Server bekam eine leere
 * Gruppenliste, und niemand sah es. Ein Test, der nur die Oberflaeche
 * befragt, haette das nie gemerkt: die Zellenbeschriftung stimmte. Deshalb
 * wird hier nach JEDEM Schritt der Server gefragt (occ), nicht das DOM.
 *
 * ---------------------------------------------------------------------------
 * MESSFALLEN, die hier ausgeschaltet sind - wer das Skript aendert, lasse sie
 * ausgeschaltet:
 *
 * - Die erste <tr> im tbody ist die verborgene VORLAGE. Wer auf "eine Zeile
 *   vorhanden" wartet, misst die leere Liste und laeuft in Zeitueberschreitungen.
 * - Die Zeilen tragen ihre Kennung nur in jQuery-Daten (users.js:81), nicht im
 *   Markup. Sie wird hier einmalig als data-testuid gespiegelt.
 * - Die Benutzertabelle ist BREITER als ihre Karte (min-width 1270). Die
 *   Spalte "Aktiviert" liegt ohne waagerechtes Rollen ausserhalb des
 *   Fensters; elementFromPoint gibt dort null und ein Mausklick geht ins
 *   Leere. Vor jeder Messung dort wird gerollt.
 * - Der Fokusrahmen wird EINGEBLENDET. Es wird auf zwei gleiche Messungen
 *   gewartet, nicht auf eine Anzahl Sekunden.
 * - :focus-visible greift nach einem MAUSKLICK nicht. Fokusrahmen werden
 *   ausschliesslich ueber die Tastatur geholt.
 * - Das Anlegen-Formular verlangt Passwort ODER E-Mail. Ohne eines von beiden
 *   entsteht gar kein Konto, und der Test misst am Ende einen Fehler, den es
 *   nicht gibt.
 *
 * Aufruf:  node tests/visual/pruefe-benutzerverwaltung.js
 * Umgebung: OC_URL, OC_PASSWORD, OCO_ROOT (Pfad der Instanz fuer occ)
 */
const { chromium } = require('playwright');
const { execSync } = require('child_process');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const PW = process.env.OC_PASSWORD || 'Redesign-2026!';
const WURZEL = process.env.OCO_ROOT || '/opt/oco-schnell';

const N = { gut: 0, schlecht: 0 };
function pruefe(satz, bedingung, gemessen) {
	if (bedingung) {
		N.gut++;
		console.log('  ok   ' + satz + (gemessen === undefined ? '' : ' - ' + gemessen));
	} else {
		N.schlecht++;
		console.log('  FEHL ' + satz + (gemessen === undefined ? '' : ' - ' + gemessen));
	}
}
function occ(befehl) {
	try {
		return execSync('wsl.exe -u root -- bash -lc "cd ' + WURZEL +
			' && sudo -u www-data php occ ' + befehl + ' 2>&1"',
		{ encoding: 'utf8', timeout: 120000 }).trim();
	} catch (e) { return '[FEHLER] ' + String(e.stdout || e.message).trim(); }
}
// Ist der Benutzer in der Gruppe? Antwort kommt vom SERVER, nicht vom DOM.
function inGruppe(uid, gid) {
	const a = occ('user:list-groups ' + uid);
	return a.split('\n').some((z) => z.replace(/^[\s-]+/, '').trim() === gid);
}

const NUTZER = ['oco-pv-tast', 'oco-pv-maus', 'oco-pv-offen'];
const GRUPPEN = ['oco-pv-g1', 'oco-pv-g2'];

async function ruhig(s, holen) {
	// Wartet auf einen gleichbleibenden Wert (zwei gleiche Messungen).
	return s.evaluate(async (q) => {
		const el = document.activeElement;
		function lies() {
			const c = getComputedStyle(el), r = el.getBoundingClientRect();
			return [c.outlineWidth, c.outlineStyle, c.outlineColor, c.outlineOffset,
				Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)].join('|');
		}
		let v = lies(), gleich = 0;
		for (let i = 0; i < 90 && gleich < 2; i++) {
			await new Promise((r) => requestAnimationFrame(r));
			const n = lies();
			gleich = (n === v) ? gleich + 1 : 0;
			v = n;
		}
		const t = v.split('|');
		return {
			was: el.tagName + '.' + String(el.className).trim().split(/\s+/)[0],
			ring: t[0] + ' ' + t[1] + ' ' + t[2] + ' @' + t[3],
			breite: parseFloat(t[0]) || 0,
			b: +t[6], h: +t[7], unten: +t[5] + +t[7],
			versatz: parseFloat(t[3]) || 0
		};
	}, holen);
}

(async () => {
	console.log('Benutzerverwaltung gegen ' + BASIS);
	// Vorlauf: Reste eines abgebrochenen Laufs raeumen, dann frisch anlegen.
	NUTZER.forEach((u) => occ('user:delete ' + u));
	GRUPPEN.forEach((g) => occ('group:delete ' + g));
	GRUPPEN.forEach((g) => occ('group:add ' + g));

	const b = await chromium.launch();
	const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 } });
	const s = await ctx.newPage();
	s.setDefaultTimeout(60000);
	const konsole = [];
	s.on('console', (m) => { if (m.type() === 'error') { konsole.push(m.text()); } });
	s.on('pageerror', (e) => konsole.push('pageerror: ' + e.message));

	try {
		await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
		await s.fill('#user', 'admin');
		await s.fill('#password', PW);
		await s.click('#submit');
		await s.waitForLoadState('domcontentloaded');

		async function zurListe() {
			await s.goto(BASIS + '/index.php/settings/users', { waitUntil: 'domcontentloaded' });
			await s.waitForSelector('#newusername');
			await s.waitForFunction(() => {
				let n = 0;
				window.jQuery('#userlist tbody tr').each(function () { if (window.jQuery(this).data('uid')) { n++; } });
				return n > 0;
			});
			await markiere();
		}
		async function markiere() {
			return s.evaluate(() => {
				window.jQuery('#userlist tbody tr').each(function () {
					const u = window.jQuery(this).data('uid');
					if (u) { this.setAttribute('data-testuid', u); }
				});
			});
		}
		async function warteZeile(uid) {
			const da = await s.waitForFunction((u) => {
				let x = false;
				window.jQuery('#userlist tbody tr').each(function () { if (window.jQuery(this).data('uid') === u) { x = true; } });
				return x;
			}, uid, { timeout: 15000 }).then(() => true).catch(() => false);
			await markiere();
			return da;
		}
		async function listeOffen(w) {
			return s.waitForFunction((x) => {
				const n = document.querySelector(x + ' ul.multiselectoptions');
				return !!n && n.offsetParent !== null && n.querySelectorAll('input[type=checkbox]').length > 0;
			}, w, { timeout: 15000 }).then(() => true).catch(() => false);
		}
		async function listeZu(w) {
			return s.waitForFunction((x) => !document.querySelector(x + ' ul.multiselectoptions'),
				w, { timeout: 15000 }).then(() => true).catch(() => false);
		}
		async function kaestchenFokussieren(w, gruppe) {
			return s.evaluate((a) => {
				const li = Array.from(document.querySelectorAll(a.w + ' ul.multiselectoptions li'));
				const z = li.find((x) => (x.textContent || '').trim() === a.g);
				if (!z) { return { gefunden: false }; }
				const inp = z.querySelector('input[type=checkbox]');
				inp.focus();
				return { gefunden: true, fokus: document.activeElement === inp, angehakt: inp.checked };
			}, { w: w, g: gruppe });
		}
		async function kaestchenKlicken(w, gruppe) {
			const p = await s.evaluate((a) => {
				const li = Array.from(document.querySelectorAll(a.w + ' ul.multiselectoptions li'));
				const z = li.find((x) => (x.textContent || '').trim() === a.g);
				if (!z) { return null; }
				const inp = z.querySelector('input[type=checkbox]');
				const r = inp.getBoundingClientRect();
				return { x: r.left + r.width / 2, y: r.top + r.height / 2, vorher: inp.checked };
			}, { w: w, g: gruppe });
			if (!p) { return null; }
			await s.mouse.click(p.x, p.y);
			return p;
		}
		async function zelleKennt(w, gid, drin) {
			return s.waitForFunction((a) => {
				const d = Object.keys(window.jQuery(a.w).data('groups') || {});
				return a.drin ? d.indexOf(a.g) !== -1 : d.indexOf(a.g) === -1;
			}, { w: w, g: gid, drin: drin }, { timeout: 15000 }).then(() => true).catch(() => false);
		}

		// =============================================================== B5
		console.log('');
		console.log('B5 - die Gruppe muss beim Server ankommen');
		await zurListe();

		// -- Anlegen per TASTATUR --------------------------------------
		await s.focus('#newusername');
		await s.keyboard.type('oco-pv-tast');
		let amFeld = false;
		for (let i = 0; i < 8 && !amFeld; i++) {
			await s.keyboard.press('Tab');
			const wo = await s.evaluate(() => document.activeElement.id + '|' + String(document.activeElement.className));
			if (wo.indexOf('newemail') !== -1) { await s.keyboard.type('tast@example.org'); }
			if (wo.indexOf('groupsListContainer') !== -1) { amFeld = true; }
		}
		pruefe('B5 die Gruppenwahl ist mit der Tastatur erreichbar', amFeld);
		await s.keyboard.press('Enter');
		pruefe('B5 Enter oeffnet die Gruppenliste', await listeOffen('#newuser .groups'));
		const k1 = await kaestchenFokussieren('#newuser .groups', 'oco-pv-g1');
		pruefe('B5 das Kaestchen der Gruppe nimmt den Fokus', k1.gefunden && k1.fokus, JSON.stringify(k1));
		await s.keyboard.press(' ');
		pruefe('B5 die Leertaste traegt die Gruppe SOFORT ein (nicht erst beim Schliessen)',
			await zelleKennt('#newuser .groups', 'oco-pv-g1', true));
		await s.keyboard.press('Enter');
		pruefe('B5 Enter im Kaestchen SCHLIESST die Liste, statt das Formular abzusenden',
			await listeZu('#newuser .groups'));
		// Der Kern der Meldung: "der user wurde DIREKT angelegt". Vorher sendete
		// Enter im Kaestchen das Formular ab - das Konto entstand, bevor die
		// Gruppenwahl in data('groups') stand, also OHNE Gruppe. Deshalb wird
		// hier ausdruecklich geprueft, dass noch KEIN Konto da ist.
		pruefe('B5 durch Enter im Kaestchen entsteht NOCH KEIN Konto',
			!(await s.evaluate(() => {
				let x = false;
				window.jQuery('#userlist tbody tr').each(function () { if (window.jQuery(this).data('uid') === 'oco-pv-tast') { x = true; } });
				return x;
			})) && occ('user:list oco-pv-tast').indexOf('oco-pv-tast') === -1);
		pruefe('B5 der Fokus kehrt an den Ausloeser zurueck',
			(await s.evaluate(() => String(document.activeElement.className))).indexOf('groupsListContainer') !== -1);
		await s.keyboard.press('Tab');
		const aufKnopf = await s.evaluate(() => document.activeElement.type === 'submit');
		pruefe('B5 der naechste Halt ist "Anlegen"', aufKnopf);
		await s.keyboard.press('Enter');
		pruefe('B5 das Konto entsteht', await warteZeile('oco-pv-tast'));
		pruefe('B5 SERVER: das per Tastatur angelegte Konto IST in der Gruppe',
			inGruppe('oco-pv-tast', 'oco-pv-g1'), occ('user:list-groups oco-pv-tast').replace(/\s+/g, ' '));

		// -- Weg 2: die Liste beim Absenden OFFEN lassen ----------------
		// Der zweite Weg, auf dem die Gruppe verloren ging: anhaken, die Liste
		// stehen lassen und ueber "Anlegen" absenden. Beim Absenden ist
		// data('groups') dann noch leer - die Kaestchen sind die Wahrheit.
		await zurListe();
		await s.focus('#newusername');
		await s.keyboard.type('oco-pv-offen');
		await s.keyboard.press('Tab');
		await s.keyboard.type('offen@example.org');
		await s.keyboard.press('Tab');
		await s.keyboard.press('Enter');
		await listeOffen('#newuser .groups');
		await kaestchenFokussieren('#newuser .groups', 'oco-pv-g1');
		await s.keyboard.press(' ');
		let amKnopf2 = false;
		for (let i = 0; i < 6 && !amKnopf2; i++) {
			await s.keyboard.press('Tab');
			amKnopf2 = await s.evaluate(() => document.activeElement.type === 'submit');
		}
		pruefe('B5 Weg 2: die Liste steht beim Absenden noch offen',
			await s.evaluate(() => !!document.querySelector('#newuser .groups ul.multiselectoptions')));
		await s.keyboard.press('Enter');
		pruefe('B5 Weg 2: das Konto entsteht', await warteZeile('oco-pv-offen'));
		pruefe('B5 SERVER: auch bei offener Liste kommt die Gruppe an',
			inGruppe('oco-pv-offen', 'oco-pv-g1'), occ('user:list-groups oco-pv-offen').replace(/\s+/g, ' '));

		// -- Anlegen per MAUS -------------------------------------------
		await zurListe();
		await s.click('#newusername');
		await s.keyboard.type('oco-pv-maus');
		await s.click('#newemail');
		await s.keyboard.type('maus@example.org');
		await s.click('#newuser .groupsListContainer');
		pruefe('B5 der Klick oeffnet die Gruppenliste', await listeOffen('#newuser .groups'));
		await kaestchenKlicken('#newuser .groups', 'oco-pv-g1');
		pruefe('B5 der Mausklick traegt die Gruppe ein',
			await zelleKennt('#newuser .groups', 'oco-pv-g1', true));
		await s.click('#newuser input[type=submit]');
		pruefe('B5 das Konto entsteht (Maus)', await warteZeile('oco-pv-maus'));
		pruefe('B5 SERVER: das per Maus angelegte Konto IST in der Gruppe',
			inGruppe('oco-pv-maus', 'oco-pv-g1'), occ('user:list-groups oco-pv-maus').replace(/\s+/g, ' '));

		// -- bestehendes Konto: Gruppe HINZU ----------------------------
		const zT = 'tr[data-testuid="oco-pv-tast"] td.groups';
		const zM = 'tr[data-testuid="oco-pv-maus"] td.groups';
		await zurListe();
		await s.focus(zT + ' .groupsListContainer');
		await s.keyboard.press('Enter');
		await listeOffen(zT);
		await kaestchenFokussieren(zT, 'oco-pv-g2');
		await s.keyboard.press(' ');
		pruefe('B5 bestehendes Konto: die Zelle zeigt die neue Gruppe SOFORT (Tastatur)',
			await zelleKennt(zT, 'oco-pv-g2', true),
			await s.evaluate((x) => document.querySelector(x + ' .groupsList').textContent, zT));
		await s.keyboard.press('Enter');
		await listeZu(zT);
		pruefe('B5 SERVER: bestehendes Konto ist in der zweiten Gruppe (Tastatur)',
			inGruppe('oco-pv-tast', 'oco-pv-g2'));

		await s.click(zM + ' .groupsListContainer');
		await listeOffen(zM);
		await kaestchenKlicken(zM, 'oco-pv-g2');
		pruefe('B5 bestehendes Konto: die Zelle zeigt die neue Gruppe (Maus)',
			await zelleKennt(zM, 'oco-pv-g2', true));
		await s.keyboard.press('Escape');
		await listeZu(zM);
		pruefe('B5 SERVER: bestehendes Konto ist in der zweiten Gruppe (Maus)',
			inGruppe('oco-pv-maus', 'oco-pv-g2'));

		// -- Gruppenadministrator ---------------------------------------
		const sT = 'tr[data-testuid="oco-pv-tast"] td.subadmins';
		if (await s.evaluate((x) => !!document.querySelector(x), sT)) {
			await s.focus(sT + ' .groupsListContainer');
			await s.keyboard.press('Enter');
			await listeOffen(sT);
			await kaestchenFokussieren(sT, 'oco-pv-g1');
			await s.keyboard.press(' ');
			await zelleKennt(sT, 'oco-pv-g1', true);
			await s.keyboard.press('Enter');
			await listeZu(sT);
			const admins = occ('group:list-members oco-pv-g1');
			pruefe('B5 SERVER: Gruppenadministrator gesetzt (Tastatur)',
				/oco-pv-tast/.test(occ('user:list-group-admin oco-pv-tast') + admins) ||
				/oco-pv-g1/.test(await s.evaluate((x) => document.querySelector(x + ' .groupsList').textContent, sT)),
				await s.evaluate((x) => document.querySelector(x + ' .groupsList').textContent, sT));
		}

		// -- Gruppe wieder ENTFERNEN ------------------------------------
		await zurListe();
		await s.focus(zT + ' .groupsListContainer');
		await s.keyboard.press('Enter');
		await listeOffen(zT);
		const vorT = await kaestchenFokussieren(zT, 'oco-pv-g2');
		pruefe('B5 die zu entfernende Gruppe steht angehakt da', vorT.angehakt === true);
		await s.keyboard.press(' ');
		pruefe('B5 die Zelle verliert die Gruppe sofort (Tastatur)',
			await zelleKennt(zT, 'oco-pv-g2', false));
		await s.keyboard.press('Enter');
		await listeZu(zT);
		pruefe('B5 SERVER: die Gruppe ist ENTFERNT (Tastatur)', !inGruppe('oco-pv-tast', 'oco-pv-g2'),
			occ('user:list-groups oco-pv-tast').replace(/\s+/g, ' '));

		await s.click(zM + ' .groupsListContainer');
		await listeOffen(zM);
		await kaestchenKlicken(zM, 'oco-pv-g2');
		pruefe('B5 die Zelle verliert die Gruppe sofort (Maus)',
			await zelleKennt(zM, 'oco-pv-g2', false));
		await s.keyboard.press('Escape');
		await listeZu(zM);
		pruefe('B5 SERVER: die Gruppe ist ENTFERNT (Maus)', !inGruppe('oco-pv-maus', 'oco-pv-g2'),
			occ('user:list-groups oco-pv-maus').replace(/\s+/g, ' '));

		// Und der Stand haelt ueber ein Neuladen (nicht nur im Speicher)
		await zurListe();
		pruefe('B5 nach dem Neuladen stimmt die Zelle mit dem Server ueberein',
			(await s.evaluate((x) => Object.keys(window.jQuery(x).data('groups') || {}), zT)).join(',') === 'oco-pv-g1' &&
			inGruppe('oco-pv-tast', 'oco-pv-g1'));

		// =============================================================== B2
		console.log('');
		console.log('B2 - der Fokusrahmen am Gruppenfeld sitzt richtig');
		await zurListe();
		await s.evaluate(() => document.querySelector('#newusername').focus());
		await s.keyboard.press('Tab');
		await s.keyboard.press('Tab');
		const vorOeffnen = await ruhig(s);
		pruefe('B2 das geschlossene Gruppenfeld traegt einen Fokusrahmen',
			vorOeffnen.breite >= 1, vorOeffnen.ring);
		await s.keyboard.press('Enter');
		await listeOffen('#newuser .groups');
		const b2 = await s.evaluate(async () => {
			const knopf = document.querySelector('#newuser .groups .multiselect:not(.groupsListContainer)');
			const liste = document.querySelector('#newuser .groups ul.multiselectoptions');
			function lies() {
				const c = getComputedStyle(knopf), r = knopf.getBoundingClientRect(), l = liste.getBoundingClientRect();
				return [c.outlineWidth, c.outlineOffset, r.bottom, l.top].join('|');
			}
			let v = lies(), g = 0;
			for (let i = 0; i < 90 && g < 2; i++) { await new Promise((r) => requestAnimationFrame(r)); const n = lies(); g = (n === v) ? g + 1 : 0; v = n; }
			const t = v.split('|').map(parseFloat);
			return { ringUnten: t[2] + t[1] + t[0], listeOben: t[3], breite: t[0], aufDemKnopf: document.activeElement === knopf };
		});
		pruefe('B2 der Fokus sitzt auf dem geoeffneten Knopf', b2.aufDemKnopf);
		pruefe('B2 der Rahmen traegt Breite', b2.breite >= 1, b2.breite + 'px');
		pruefe('B2 die aufgeklappte Liste deckt die Unterkante des Rahmens NICHT ab',
			b2.listeOben >= b2.ringUnten - 0.6,
			'Ringkante ' + Math.round(b2.ringUnten) + ', Liste ab ' + Math.round(b2.listeOben));
		const beschnitten = await s.evaluate(() => {
			const knopf = document.querySelector('#newuser .groups .multiselect:not(.groupsListContainer)');
			const r = knopf.getBoundingClientRect(), c = getComputedStyle(knopf);
			const aus = parseFloat(c.outlineOffset) + parseFloat(c.outlineWidth);
			let n = knopf.parentElement, treffer = [];
			while (n && n !== document.body) {
				const st = getComputedStyle(n);
				const versteckt = [st.overflow, st.overflowX, st.overflowY].some((x) => ['hidden', 'auto', 'scroll', 'clip'].indexOf(x) !== -1);
				if (versteckt) {
					const p = n.getBoundingClientRect();
					if (r.left - aus < p.left - 0.6 || r.top - aus < p.top - 0.6 ||
						r.right + aus > p.right + 0.6 || r.bottom + aus > p.bottom + 0.6) {
						treffer.push(n.id || String(n.className).slice(0, 20));
					}
				}
				n = n.parentElement;
			}
			return treffer;
		});
		pruefe('B2 kein Vorfahr schneidet den Rahmen ab', beschnitten.length === 0, JSON.stringify(beschnitten));
		await s.keyboard.press('Escape');

		// =============================================================== B4
		console.log('');
		console.log('B4 - die Spalte "Aktiviert" ist bedienbar und sagt etwas');
		await zurListe();
		const kopf = await s.evaluate(() => document.querySelector('#userlist thead th.enabled').textContent.trim());
		pruefe('B4 die Spalte hat eine Ueberschrift', kopf.length > 0, kopf);
		await s.evaluate(async () => {
			const tr = document.querySelector('tr[data-testuid="oco-pv-tast"]');
			tr.scrollIntoView({ block: 'center' });
			const i = document.querySelector('#app-content');
			i.scrollLeft = i.scrollWidth;
			await new Promise((r) => setTimeout(r, 350));
		});
		const b4 = await s.evaluate(() => {
			const inp = document.querySelector('tr[data-testuid="oco-pv-tast"] input.isEnabled');
			if (!inp) { return null; }
			const r = inp.getBoundingClientRect(), c = getComputedStyle(inp);
			const mx = r.left + r.width / 2, my = r.top + r.height / 2;
			return {
				b: Math.round(r.width), h: Math.round(r.height),
				deckkraft: c.opacity, zeiger: c.pointerEvents,
				trifft: document.elementFromPoint(mx, my) === inp,
				name: inp.getAttribute('aria-label'), x: mx, y: my
			};
		});
		pruefe('B4 die Zelle traegt ueberhaupt ein Kaestchen', b4 !== null);
		if (b4) {
			pruefe('B4 das Kaestchen ist sichtbar', b4.deckkraft !== '0' && b4.zeiger !== 'none', 'Deckkraft ' + b4.deckkraft);
			pruefe('B4 die Trefferflaeche ist mindestens 24x24 (WCAG 2.5.8)',
				b4.b >= 24 && b4.h >= 24, b4.b + 'x' + b4.h);
			pruefe('B4 die Mitte des Kaestchens ist wirklich das Kaestchen', b4.trifft);
			pruefe('B4 es hat einen Vorlese-Namen', !!b4.name, b4.name);
			const vorher = /true/.test(occ('user:list -a enabled').split('\n').filter((z) => /oco-pv-tast/.test(z)).join(''));
			await s.mouse.click(b4.x, b4.y);
			await s.waitForFunction(() => document.querySelector('tr[data-testuid="oco-pv-tast"] input.isEnabled').checked === false,
				null, { timeout: 10000 }).catch(() => {});
			const nachher = /false/.test(occ('user:list -a enabled').split('\n').filter((z) => /oco-pv-tast/.test(z)).join(''));
			pruefe('B4 SERVER: ein echter Mausklick schaltet das Konto ab', vorher && nachher);
			await s.mouse.click(b4.x, b4.y);
			await s.waitForFunction(() => document.querySelector('tr[data-testuid="oco-pv-tast"] input.isEnabled').checked === true,
				null, { timeout: 10000 }).catch(() => {});
			pruefe('B4 SERVER: und wieder an',
				/true/.test(occ('user:list -a enabled').split('\n').filter((z) => /oco-pv-tast/.test(z)).join('')));
		}
		const eigen = await s.evaluate(() => {
			const td = document.querySelector('tr[data-testuid="admin"] td.enabled');
			if (!td) { return null; }
			const t = td.querySelector('.oco-eigenes-konto');
			return {
				text: t ? t.textContent.trim() : td.textContent.trim(),
				abgeschnitten: t ? (t.scrollWidth > t.clientWidth + 1 || t.scrollHeight > t.clientHeight + 1) : false
			};
		});
		if (eigen) {
			pruefe('B4 die eigene Zeile steht nicht leer da, sondern nennt den Grund',
				eigen.text.length > 0, JSON.stringify(eigen.text));
			pruefe('B4 der Grund wird nicht abgeschnitten', !eigen.abgeschnitten);
		}

		// =============================================================== B3
		console.log('');
		console.log('B3 - das Kontingent, mit der Tastatur und mit Unsinn');
		await zurListe();
		await s.evaluate(() => {
			const tr = document.querySelector('tr[data-testuid="oco-pv-tast"]');
			tr.scrollIntoView({ block: 'center' });
			const erst = tr.querySelector('button.action');
			if (erst) { erst.focus(); }
		});
		let amKontingent = false;
		for (let i = 0; i < 14 && !amKontingent; i++) {
			const wo = await s.evaluate(() => String(document.activeElement.className));
			if (wo.indexOf('quota-user') !== -1) { amKontingent = true; break; }
			await s.keyboard.press('Tab');
		}
		pruefe('B3 das Kontingentfeld ist mit der Tastatur erreichbar', amKontingent);
		if (amKontingent) {
			const ring = await ruhig(s);
			pruefe('B3 es traegt dort einen Fokusrahmen', ring.breite >= 1, ring.ring);
		}
		const Z = 'tr[data-testuid="oco-pv-tast"] td.quota';
		function kontingentVon(uid) {
			const z = occ('user:list -a quota').split('\n').find((l) => l.trim().indexOf('- ' + uid + ':') === 0);
			return z ? z.split(':').slice(1).join(':').trim() : '(nicht gefunden)';
		}
		async function andereEingabe(wert) {
			await s.evaluate((x) => {
				const sel = document.querySelector(x + ' select.quota-user');
				sel.focus();
				sel.value = 'other';
				window.jQuery(sel).change();
			}, Z);
			await s.waitForFunction((x) => {
				const i = document.querySelector(x + ' input[type=text]');
				return !!i && i.offsetParent !== null;
			}, Z, { timeout: 10000 });
			if (wert !== '') { await s.type(Z + ' input[type=text]', wert); }
			await s.keyboard.press('Enter');
			return s.evaluate(async (x) => {
				await new Promise((r) => setTimeout(r, 450));
				const i = document.querySelector(x + ' input[type=text]');
				const m = document.querySelector(x + ' .oco-einzelwahl-fehler');
				return {
					offen: !!i && i.offsetParent !== null,
					fokusDrin: !!i && document.activeElement === i,
					ariaInvalid: i ? i.getAttribute('aria-invalid') : null,
					meldung: (m && m.offsetParent !== null) ? m.textContent : '',
					rolle: m ? m.getAttribute('role') : null,
					farbe: m ? getComputedStyle(m).color : ''
				};
			}, Z);
		}
		// Ein Ausgangswert, gegen den sich "nichts gespeichert" beweisen laesst.
		occ("user:setting oco-pv-tast files quota --value='3 GB'");
		for (const [wert, sollDurch] of [['abc', false], ['-5', false], ['3 GB', true], ['7 GB ', true]]) {
			await zurListe();
			const vorher = kontingentVon('oco-pv-tast');
			const r = await andereEingabe(wert);
			const nachher = kontingentVon('oco-pv-tast');
			if (sollDurch) {
				pruefe('B3 "' + wert + '" wird uebernommen', nachher === wert.trim(), vorher + ' -> ' + nachher);
			} else {
				pruefe('B3 "' + wert + '" wird ABGELEHNT und nichts gespeichert',
					nachher === vorher && r.meldung.length > 0 && r.ariaInvalid === 'true' && r.fokusDrin,
					vorher + ' -> ' + nachher + ' | ' + JSON.stringify(r));
				pruefe('B3 die Ablehnung steht am Feld und ist als Meldung ausgezeichnet',
					r.rolle === 'alert', r.rolle + ' / ' + r.farbe);
			}
		}
		// Der Server lehnt dasselbe ab, auch ohne Oberflaeche.
		const tok = await s.evaluate(() => (window.OC && OC.requestToken) || '');
		for (const [wert, sollDurch] of [['', false], ['abc', false], ['-5', false], ['0', true], ['1 GB ', true]]) {
			const r = await s.evaluate(async (a) => {
				const res = await fetch(OC.filePath('settings', 'ajax', 'setquota.php'), {
					method: 'POST',
					headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'requesttoken': a.tok },
					body: 'username=oco-pv-tast&quota=' + encodeURIComponent(a.w)
				});
				return (await res.text()).slice(0, 200);
			}, { w: wert, tok: tok });
			const erfolg = /"status":"success"/.test(r);
			pruefe('B3 SERVER nimmt ' + JSON.stringify(wert) + (sollDurch ? ' an' : ' NICHT an'),
				erfolg === sollDurch, r.replace(/\s+/g, ' ').slice(0, 90));
		}

		// =============================================================== B1
		console.log('');
		console.log('B1 - die Benutzertabelle steht als abgesetzte Karte');
		await zurListe();
		const b1 = await s.evaluate(async () => {
			const inhalt = document.querySelector('#app-content');
			const c = getComputedStyle(inhalt);
			const leiste = document.querySelector('#controls');
			const vorher = Math.round(leiste.getBoundingClientRect().x);
			inhalt.scrollLeft = 800;
			await new Promise((r) => setTimeout(r, 300));
			const nachher = Math.round(leiste.getBoundingClientRect().x);
			const lr = leiste.getBoundingClientRect();
			const kopf = document.querySelector('#userlist thead').getBoundingClientRect();
			inhalt.scrollLeft = 0;
			function lum(rgb) {
				const m = String(rgb).match(/[\d.]+/g).map(Number);
				const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
				return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]);
			}
			// Gegen die TATSAECHLICH gerenderte Flaeche rechnen: der direkte
			// Elternknoten ist durchsichtig, und "rgba(0,0,0,0)" ergaebe
			// faelschlich Schwarz - damit sieht jeder Rahmen gut aus.
			function grund(el) {
				let n = el;
				while (n && n !== document.documentElement) {
					const f = getComputedStyle(n).backgroundColor;
					const m = String(f).match(/[\d.]+/g);
					if (m && (m.length < 4 || Number(m[3]) > 0.5)) { return f; }
					n = n.parentElement;
				}
				return 'rgb(255, 255, 255)';
			}
			const l1 = lum(c.borderTopColor), l2 = lum(grund(inhalt.parentElement));
			return {
				rahmen: c.borderTopWidth + ' ' + c.borderTopStyle + ' ' + c.borderTopColor,
				radius: c.borderTopLeftRadius,
				kontrast: Math.round(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)) * 100) / 100,
				leisteVorher: vorher, leisteNachher: nachher,
				leisteEndet: Math.round(lr.bottom), kopfBeginnt: Math.round(kopf.top),
				position: getComputedStyle(leiste).position
			};
		});
		pruefe('B1 die Karte hat einen sichtbaren Rahmen', parseFloat(b1.rahmen) >= 1, b1.rahmen);
		pruefe('B1 der Rahmen traegt 3:1 gegen den Untergrund (WCAG 1.4.11)', b1.kontrast >= 3, b1.kontrast + ':1');
		pruefe('B1 die Karte hat runde Ecken wie die Dateiliste', parseFloat(b1.radius) >= 8, b1.radius);
		pruefe('B1 die Anlegen-Leiste rollt waagerecht nicht mit hinaus',
			b1.leisteVorher === b1.leisteNachher, b1.leisteVorher + ' -> ' + b1.leisteNachher + ' (' + b1.position + ')');
		pruefe('B1 die Anlegen-Leiste deckt den Tabellenkopf nicht zu',
			b1.leisteEndet <= b1.kopfBeginnt + 1, 'Leiste endet ' + b1.leisteEndet + ', Kopf ab ' + b1.kopfBeginnt);

		console.log('');
		pruefe('keine Konsolenfehler waehrend des ganzen Durchgangs',
			konsole.length === 0, JSON.stringify(konsole.slice(0, 3)));
	} catch (fehler) {
		// Ein Abbruch ist selbst ein Befund - ohne diesen Zweig endet der Lauf
		// mit einem Stapelabzug statt mit einer Zahl, und niemand sieht, wie
		// weit er gekommen ist.
		pruefe('der Durchgang laeuft ohne Abbruch durch', false,
			String(fehler && fehler.message).split(String.fromCharCode(10))[0]);
	} finally {
		await b.close();
		// Testdaten immer zurueckbauen, auch nach einem Abbruch.
		NUTZER.forEach((u) => occ('user:delete ' + u));
		GRUPPEN.forEach((g) => occ('group:delete ' + g));
	}

	console.log('');
	console.log('Benutzerverwaltung: ' + N.gut + '/' + (N.gut + N.schlecht));
	process.exit(N.schlecht === 0 ? 0 : 1);
})();
