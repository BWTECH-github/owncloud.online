'use strict';
/**
 * Sichtbarer Durchgang durch alle Ansichten - zum Mitschauen.
 *
 * Anders als die Messskripte laeuft dieser Lauf MIT Fenster (headless: false)
 * und mit gebremsten Bewegungen, damit ein Mensch mitlesen kann, was passiert.
 * Geklickt wird ausschliesslich mit echten Mauskoordinaten auf die Bildmitte
 * des Ziels - nie ueber den Selektor, denn ein Selektorklick geht durch
 * Ueberdeckungen hindurch und beweist damit nichts.
 *
 * Aufruf:
 *   OC_PASSWORD='...' node tests/visual/live-durchgang.js
 *   OC_PASSWORD='...' node tests/visual/live-durchgang.js --schnell   (ohne Bremse)
 */
const { chromium } = require('playwright');
const BASIS = process.env.OC_BASIS || 'http://127.0.0.1:18130';
const FRIST = 180000;
const SCHNELL = process.argv.includes('--schnell');

const befunde = [];
const schritte = [];

function pruefe(name, bedingung, wert) {
	const ok = !!bedingung;
	if (!ok) { befunde.push(name + ' -> ' + JSON.stringify(wert)); }
	console.log('   ' + (ok ? 'ok  ' : 'FEHL') + '  ' + name + '  ' + JSON.stringify(wert));
	return ok;
}

function titel(text) {
	console.log('');
	console.log('=== ' + text + ' ' + '='.repeat(Math.max(0, 60 - text.length)));
	schritte.push(text);
}

/** Haelt kurz an, damit ein Mensch sieht, was gerade geschah. */
async function zeigen(seite, ms) {
	if (!SCHNELL) { await seite.waitForTimeout(ms); }
}

/**
 * Klickt auf die Bildmitte eines Elements - wie eine Hand es taete.
 * Rollt das Ziel vorher ins Bild und meldet, was an der Klickstelle
 * tatsaechlich obenauf liegt: liegt dort etwas anderes, ist der Klick
 * verdeckt und das ist der eigentliche Befund.
 */
async function mausAuf(seite, halter, was) {
	const lage = await halter.evaluate((el) => {
		el.scrollIntoView({ block: 'center', inline: 'center' });
		const r = el.getBoundingClientRect();
		const x = Math.round(r.x + r.width / 2);
		const y = Math.round(r.y + r.height / 2);
		const oben = document.elementFromPoint(x, y);
		return {
			x: x, y: y,
			traegt: el.contains(oben) || (oben && oben.contains(el)),
			obenauf: oben ? (oben.tagName + '.' + (oben.className || '').toString().slice(0, 40)) : 'nichts'
		};
	});
	if (!lage.traegt) {
		befunde.push((was || 'Klickziel') + ' ist verdeckt von ' + lage.obenauf);
		console.log('   FEHL  Klick auf ' + was + ' waere verdeckt von ' + lage.obenauf);
	}
	// Zeiger sichtbar hinbewegen, dann klicken - nicht springen.
	await seite.mouse.move(lage.x, lage.y, { steps: SCHNELL ? 1 : 12 });
	await zeigen(seite, 250);
	await seite.mouse.click(lage.x, lage.y);
	return lage;
}

/** Der sichtbare Ansichtsbehaelter - im Dateibaum liegen sieben Tabellen. */
const SICHTBAR = "#app-content > div[id^='app-content-']:not(.hidden)";

(async () => {
	const browser = await chromium.launch({
		headless: false,
		args: ['--window-position=0,0'],
		slowMo: SCHNELL ? 0 : 120
	});
	const seite = await browser.newPage({ viewport: { width: 1600, height: 900 } });
	seite.setDefaultTimeout(FRIST);
	seite.setDefaultNavigationTimeout(FRIST);
	const skriptfehler = [];
	seite.on('pageerror', (e) => skriptfehler.push(e.message.slice(0, 160)));

	console.log('Instanz: ' + BASIS + '   (Fenster oeffnet sich - bitte nicht schliessen)');

	// ---------------------------------------------------------------- Anmelden
	titel('Anmelden');
	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#user', { timeout: FRIST });
	await seite.fill('#user', 'admin');
	await zeigen(seite, 400);
	await seite.fill('#password', process.env.OC_PASSWORD);
	await zeigen(seite, 400);
	await mausAuf(seite, seite.locator('#submit'), 'Anmeldeknopf');
	await seite.waitForLoadState('domcontentloaded');
	await seite.waitForSelector('#app-navigation, .oco-nav', { timeout: FRIST });
	pruefe('Anmeldung durchgelaufen', !/\/login/.test(seite.url()), seite.url().replace(BASIS, ''));
	await zeigen(seite, 900);

	// ------------------------------------------------------ Seitenleiste, Apps
	titel('Seitenleiste: Apps-Gruppe auf- und zuklappen');
	const klapp = seite.locator('.oco-nav-gruppe button, .oco-nav-gruppe [aria-expanded]').first();
	if (await klapp.count()) {
		const vorher = await klapp.getAttribute('aria-expanded');
		await mausAuf(seite, klapp, 'Klappknopf der Apps-Gruppe');
		await seite.waitForTimeout(600);
		const nachher = await klapp.getAttribute('aria-expanded');
		pruefe('Klappzustand wechselt', vorher !== nachher, vorher + ' -> ' + nachher);
		// Nicht das Attribut, sondern die gerenderte Hoehe entscheidet.
		const hoehe = await seite.evaluate(() => {
			const ul = document.querySelector('.oco-nav-gruppe ul');
			return ul ? Math.round(ul.getBoundingClientRect().height) : -1;
		});
		pruefe('Liste folgt dem Zustand', nachher === 'true' ? hoehe > 0 : hoehe === 0, { zustand: nachher, hoehe: hoehe });
		await mausAuf(seite, klapp, 'Klappknopf zurueck');
		await zeigen(seite, 700);
	} else { pruefe('Apps-Gruppe vorhanden', false, 'kein Klappknopf gefunden'); }

	// ------------------------------------------------------ Die Dateiansichten
	const ANSICHTEN = [
		['Alle Dateien', '/index.php/apps/files/'],
		['Favoriten', '/index.php/apps/files/?view=favorites'],
		['Mit Dir geteilt', '/index.php/apps/files/?view=sharingin'],
		['Von Dir geteilt', '/index.php/apps/files/?view=sharingout'],
		['Über Link geteilt', '/index.php/apps/files/?view=sharinglinks'],
		['Gelöschte Dateien', '/index.php/apps/files/?view=trashbin'],
	];

	for (const [name, pfad] of ANSICHTEN) {
		titel('Ansicht: ' + name);
		await seite.goto(BASIS + pfad, { waitUntil: 'domcontentloaded' });
		// Warten, bis der sichtbare Behaelter steht - nie auf die Uhr.
		await seite.waitForFunction((sel) => {
			const b = document.querySelector(sel);
			return b && (b.querySelector('tbody tr') || b.querySelector('#emptycontent:not(.hidden)')
				|| b.querySelector('.emptyfilelist'));
		}, SICHTBAR, { timeout: FRIST }).catch(() => {});
		await zeigen(seite, 800);

		const lage = await seite.evaluate((sel) => {
			const b = document.querySelector(sel);
			if (!b) { return { fehlt: true }; }
			const kopf = b.querySelector('.oco-list-head');
			const tab = b.querySelector('table');
			const karte = b.closest('.oco-karte') || b;
			const kr = karte.getBoundingClientRect();
			const zeilen = b.querySelectorAll('tbody tr[data-file], tbody tr[data-id]').length;
			// Spaltenflucht: sitzt jede Kopfzelle ueber ihrer Datenzelle?
			let versatz = 0;
			const kz = tab ? tab.querySelectorAll('thead th') : [];
			const erste = tab ? tab.querySelector('tbody tr') : null;
			if (erste && kz.length) {
				const dz = erste.children;
				for (let i = 0; i < Math.min(kz.length, dz.length); i++) {
					if (kz[i].offsetParent === null) { continue; }
					const a = Math.round(kz[i].getBoundingClientRect().left);
					const c = Math.round(dz[i].getBoundingClientRect().left);
					versatz = Math.max(versatz, Math.abs(a - c));
				}
			}
			return {
				kopfDa: !!kopf,
				kopfText: kopf ? kopf.textContent.trim().slice(0, 40) : null,
				zeilen: zeilen,
				leerzustand: !!b.querySelector('#emptycontent:not(.hidden), .emptyfilelist:not(.hidden)'),
				versatz: versatz,
				ueberbreiteKarte: Math.round(karte.scrollWidth - karte.clientWidth),
				kartenfuss: Math.round(window.innerHeight - kr.bottom)
			};
		}, SICHTBAR);

		if (lage.fehlt) { pruefe(name + ': Ansichtsbehaelter da', false, 'fehlt'); continue; }
		pruefe(name + ': Kartenkopf vorhanden', lage.kopfDa, lage.kopfText);
		pruefe(name + ': Spalten fluchten', lage.versatz <= 2, lage.versatz + 'px');
		pruefe(name + ': Karte laeuft nicht ueber', lage.ueberbreiteKarte <= 0, lage.ueberbreiteKarte + 'px');
		pruefe(name + ': Karte endet mit Rand', lage.kartenfuss >= 4 && lage.kartenfuss <= 60, lage.kartenfuss + 'px');
		console.log('         ' + lage.zeilen + ' Zeilen, Leerzustand: ' + lage.leerzustand);

		// In der Hauptansicht zusaetzlich das Zeilenmenue mit der Maus oeffnen.
		if (pfad === '/index.php/apps/files/' && lage.zeilen > 0) {
			const menue = seite.locator(SICHTBAR + ' tbody tr').first()
				.locator('.oco-row-menu-btn, .action-menu, .fileactions .action-menu').first();
			if (await menue.count()) {
				await mausAuf(seite, menue, 'Zeilenmenue');
				const offen = await seite.waitForSelector('.oco-row-menu-list:not(.hidden), .fileActionsMenu:not(.hidden)',
					{ timeout: 30000 }).then(() => true).catch(() => false);
				pruefe('Zeilenmenue oeffnet auf Mausklick', offen, offen);
				if (offen) {
					const sitz = await seite.evaluate(() => {
						const m = document.querySelector('.oco-row-menu-list:not(.hidden), .fileActionsMenu:not(.hidden)');
						const r = m.getBoundingClientRect();
						return { rechts: Math.round(window.innerWidth - r.right), unten: Math.round(r.bottom),
							breite: Math.round(r.width) };
					});
					pruefe('Zeilenmenue bleibt im Fenster', sitz.rechts >= 0, sitz);
					await zeigen(seite, 900);
					await seite.keyboard.press('Escape');
					await zeigen(seite, 400);
				}
			}
		}
	}

	// ------------------------------------------------------ Die Einstellungen
	const BLAETTER = [
		['Profil', '/index.php/settings/personal?sectionid=general'],
		['Sicherheit', '/index.php/settings/personal?sectionid=security'],
		['Benachrichtigungen', '/index.php/settings/personal?sectionid=notifications'],
		['Sprache und Region', '/index.php/settings/personal?sectionid=locale'],
		['Benutzer', '/index.php/settings/users'],
		['Fassung (Admin)', '/index.php/settings/admin?sectionid=general'],
		['Teilen (Admin)', '/index.php/settings/admin?sectionid=sharing'],
	];

	for (const [name, pfad] of BLAETTER) {
		titel('Einstellungen: ' + name);
		await seite.goto(BASIS + pfad, { waitUntil: 'domcontentloaded' });
		await seite.waitForSelector('#app-content', { timeout: FRIST });
		await seite.waitForFunction(
			() => document.querySelectorAll('#app-content .section, #app-content .oco-karte, #userlist').length > 0,
			undefined, { timeout: FRIST }).catch(() => {});
		await zeigen(seite, 800);

		const lage = await seite.evaluate(() => {
			const ac = document.getElementById('app-content');
			const st = getComputedStyle(ac);
			const aktiv = document.querySelector('#app-navigation .active, .oco-unternav .active, #app-settings .active');
			let symbol = null;
			if (aktiv) {
				const s = getComputedStyle(aktiv);
				const v = getComputedStyle(aktiv, '::before');
				symbol = { bild: s.backgroundImage !== 'none', vor: v.content && v.content !== 'none' && v.content !== '""' };
			}
			return {
				ueberbreite: Math.round(ac.scrollWidth - ac.clientWidth),
				grund: st.backgroundColor,
				aktiverEintrag: aktiv ? aktiv.textContent.trim().slice(0, 24) : null,
				symbol: symbol,
				karten: document.querySelectorAll('#app-content .oco-karte').length,
				senkrechtRollbar: Math.round(ac.scrollHeight - ac.clientHeight)
			};
		});
		pruefe(name + ': laeuft nicht waagerecht ueber', lage.ueberbreite <= 0, lage.ueberbreite + 'px');
		console.log('         Grund ' + lage.grund + ', ' + lage.karten + ' Karten, senkrecht +'
			+ lage.senkrechtRollbar + 'px, aktiv: ' + lage.aktiverEintrag
			+ (lage.symbol ? ' (Symbol: Bild=' + lage.symbol.bild + ' ::before=' + lage.symbol.vor + ')' : ''));

		// Auf der Benutzerseite die Gruppenwahl mit der Maus oeffnen und waehlen.
		if (pfad === '/index.php/settings/users') {
			await seite.waitForFunction(
				() => [...document.querySelectorAll('#userlist tbody tr')].some((z) => z.offsetParent !== null),
				undefined, { timeout: FRIST });
			await zeigen(seite, 600);
			const feld = seite.locator('#userlist tbody tr:visible').first().locator('td.groups .groupsListContainer');
			await mausAuf(seite, feld, 'Gruppenwahl');
			const auf = await seite.waitForFunction(() => {
				const z = [...document.querySelectorAll('#userlist tbody tr')].find((x) => x.offsetParent !== null);
				return z && z.querySelector('td.groups ul.multiselectoptions') !== null;
			}, undefined, { timeout: 90000 }).then(() => true).catch(() => false);
			pruefe('Gruppenwahl oeffnet auf Mausklick', auf, auf);
			if (auf) {
				const bild = await seite.evaluate(() => {
					const z = [...document.querySelectorAll('#userlist tbody tr')].find((x) => x.offsetParent !== null);
					const td = z.querySelector('td.groups');
					// Seit 01.10.2026 bleibt der Ausloeser stehen; der Knopf aus
					// multiselect.js ist nur noch unsichtbarer Anker. Die Liste
					// schwebt mit 4 Pixeln Abstand darunter oder darueber.
					const cont = td.querySelector('.groupsListContainer');
					const anchor = td.querySelector('div.multiselect.button:not(.groupsListContainer)');
					const liste = td.querySelector('ul.multiselectoptions');
					const lb = liste.getBoundingClientRect();
					const kb = cont.getBoundingClientRect();
					const below = lb.top >= kb.bottom - 1;
					return {
						singleField: cont.offsetParent !== null && (!anchor || anchor.offsetParent === null),
						abstand: Math.round(below ? lb.top - kb.bottom : kb.top - lb.bottom),
						listeBreite: Math.round(lb.width),
						fieldWidth: Math.round(kb.width),
						eintraege: liste.querySelectorAll('li').length
					};
				});
				pruefe('genau ein Feld, der Ausloeser bleibt', bild.singleField === true, bild.singleField);
				pruefe('Liste sitzt am Feld', bild.abstand >= 2 && bild.abstand <= 8, bild.abstand + 'px');
				pruefe('Liste mindestens feldbreit, hoechstens 300',
					bild.listeBreite >= bild.fieldWidth && bild.listeBreite <= 300, bild);
				await zeigen(seite, 1200);
				if (bild.eintraege > 0) {
					const e = seite.locator('#userlist tbody tr:visible').first()
						.locator('td.groups ul.multiselectoptions li').first();
					await mausAuf(seite, e, 'Eintrag in der Gruppenliste');
					await zeigen(seite, 900);
				}
				await seite.mouse.click(60, 760);
				await zeigen(seite, 700);
			}
			// Kontingent und Belegung
			const quota = await seite.evaluate(() => {
				const aus = [];
				document.querySelectorAll('#userlist tbody tr').forEach((z) => {
					if (z.offsetParent === null) { return; }
					const q = z.querySelector('td.quota select.quota-user');
					const u = z.querySelector('td.usage');
					const bar = u ? u.querySelector('.oco-quota-bar') : null;
					const mail = z.querySelector('td.mailAddress');
					aus.push({
						wahl: q ? q.value : null,
						belegt: u ? u.textContent.trim() : null,
						balken: bar ? bar.offsetParent !== null : false,
						mail: mail ? mail.textContent.trim() : null
					});
				});
				return aus;
			});
			console.log('         Kontingent/Belegung je Zeile: ' + JSON.stringify(quota));
		}
	}

	// ------------------------------------------------------------- Startseite
	titel('Start-Ansicht');
	await seite.goto(BASIS + '/index.php/apps/dashboard/', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('.oco-dash-card', { timeout: FRIST }).catch(() => {});
	await zeigen(seite, 1200);
	const start = await seite.evaluate(() => ({
		karten: document.querySelectorAll('.oco-dash-card').length,
		titel: [...document.querySelectorAll('.oco-dash-card h2')].map((h) => h.textContent.trim())
	}));
	pruefe('Start zeigt Karten', start.karten > 0, start);

	// ---------------------------------------------------------------- Ergebnis
	console.log('');
	console.log('='.repeat(66));
	console.log(schritte.length + ' Ansichten durchlaufen.');
	if (skriptfehler.length) {
		befunde.push('Skriptfehler: ' + [...new Set(skriptfehler)].join(' | '));
	}
	if (befunde.length) {
		console.log(befunde.length + ' Abweichung(en):');
		befunde.forEach((b) => console.log('  - ' + b));
	} else {
		console.log('Keine Abweichung.');
	}
	console.log('');
	console.log('Das Fenster bleibt offen - schliessen Sie es, wenn Sie fertig sind.');
	// Bewusst nicht schliessen: der Lauf ist zum Mitschauen da.
	await new Promise(() => {});
})();
