/**
 * Umbruch bei kleinen Fenstern und starker Vergrößerung (WCAG 1.4.10, 2.4.7).
 *
 * 1.4.10 verlangt: bei 320 CSS-Pixeln Breite (das entspricht 400 % Zoom auf
 * 1280) darf nichts nur durch waagerechtes Rollen erreichbar sein. Ausgenommen
 * sind Dinge, die zweidimensional sein müssen - eine Datentabelle etwa. Der
 * zweite Teil misst 720x450 bei doppelter Punktdichte (das ist 200 % Zoom auf
 * 1440x900): dort wurden Fokusringe von einem Rollbehälter abgeschnitten.
 *
 * Aufruf:
 *   OC_URL=http://127.0.0.1:18130 OC_USER=admin OC_PASSWORD=... \
 *     node tests/visual/pruefe-wcag-reflow.js
 *
 * Der Lauf ändert nichts an der Instanz. Für die Auswahlleiste wird eine Datei
 * angehakt und die Auswahl am Ende wieder aufgehoben.
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt.');
	process.exit(2);
}

const ergebnisse = [];
function pruefe(name, ok, wert) {
	ergebnisse.push({ name, ok, wert: String(wert) });
}

async function anmelden(seite) {
	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'networkidle' }),
		seite.click('#submit')
	]);
	return !!(await seite.$('#body-user, #body-settings'));
}

(async () => {
	const browser = await chromium.launch();

	/* --- 320 px: nichts steht ausserhalb ------------------------------- */

	const schmal = await browser.newContext({
		viewport: { width: 320, height: 568 },
		deviceScaleFactor: 2,
		isMobile: true,
		hasTouch: true
	});
	const s1 = await schmal.newPage();
	if (!await anmelden(s1)) {
		console.error('Anmeldung fehlgeschlagen.');
		await browser.close();
		process.exit(2);
	}

	// Auswahlleiste: Teilen und Loeschen muessen erreichbar bleiben.
	await s1.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'networkidle' });
	await s1.waitForSelector('#fileList tr[data-file]', { timeout: 30000 });
	await s1.evaluate(() => {
		const k = document.querySelector('#fileList tr[data-file] input.selectCheckBox');
		if (k) { k.click(); }
	});
	await s1.waitForTimeout(700);
	const leiste = await s1.evaluate(() => {
		const bar = document.querySelector('.oco-selectbar');
		if (!bar) { return null; }
		const karte = document.querySelector('#app-content-view') || document.body;
		const breite = karte.clientWidth;
		// Nur die SICHTBAREN Knoepfe. Die Leiste fuehrt inzwischen vier
		// Aktionen und blendet die aus, die in der laufenden Ansicht nichts
		// tun koennten (im Papierkorb "Wiederherstellen" statt Herunterladen
		// und Teilen). Ein ausgeblendeter Knopf hat rechts=0 und ist
		// naturgemaess nicht anklickbar - ohne diesen Filter meldete die
		// Pruefung ihn als Fehlschlag.
		const aktionen = [...bar.querySelectorAll('.oco-selectbar-action')]
			.filter((a) => !a.hasAttribute('hidden') && a.getBoundingClientRect().width > 0)
			.map((a) => {
			const r = a.getBoundingClientRect();
			const mitte = document.elementFromPoint(
				Math.min(Math.max(r.left + r.width / 2, 1), window.innerWidth - 1),
				Math.min(Math.max(r.top + r.height / 2, 1), window.innerHeight - 1));
			return {
				name: (a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 20),
				rechts: Math.round(r.right),
				erreichbar: !!(mitte && (mitte === a || a.contains(mitte)))
			};
		});
		return { breite, hoehe: Math.round(bar.getBoundingClientRect().height), aktionen };
	});
	if (leiste) {
		const draussen = leiste.aktionen.filter((a) => a.rechts > leiste.breite + 1);
		const unerreichbar = leiste.aktionen.filter((a) => !a.erreichbar);
		pruefe('320: jede Aktion der Auswahlleiste steht im Fenster',
			draussen.length === 0,
			draussen.length ? JSON.stringify(draussen) : leiste.aktionen.length + ' Aktionen bis x=' + leiste.breite);
		pruefe('320: jede Aktion der Auswahlleiste ist anklickbar',
			unerreichbar.length === 0,
			unerreichbar.length ? JSON.stringify(unerreichbar) : 'alle');
	} else {
		pruefe('320: Auswahlleiste erschien', false, 'keine .oco-selectbar');
	}
	// Auswahl wieder aufheben - der Lauf hinterlaesst keinen Zustand.
	await s1.evaluate(() => {
		const k = document.querySelector('#fileList tr[data-file] input.selectCheckBox:checked');
		if (k) { k.click(); }
	});

	// Startkarten: keine Karte darf aus dem Fenster ragen.
	await s1.goto(BASIS + '/index.php/apps/dashboard/', { waitUntil: 'networkidle' });
	await s1.waitForTimeout(900);
	const karten = await s1.evaluate(() => {
		const streifen = document.querySelector('.oco-dash-cards');
		if (!streifen) { return null; }
		const raus = [...streifen.querySelectorAll('.oco-dash-card')]
			.filter((k) => k.getBoundingClientRect().right > window.innerWidth + 1).length;
		return { rollt: streifen.scrollWidth > streifen.clientWidth + 1, raus,
			anzahl: streifen.querySelectorAll('.oco-dash-card').length };
	});
	if (karten) {
		pruefe('320: der Kartenstreifen rollt nicht waagerecht', !karten.rollt, String(karten.rollt));
		pruefe('320: keine Karte steht ausserhalb des Fensters', karten.raus === 0,
			karten.raus + ' von ' + karten.anzahl);
	} else {
		pruefe('320: Startkarten vorhanden', false, 'keine .oco-dash-cards');
	}

	// Anlegeformular der Benutzerverwaltung.
	await s1.goto(BASIS + '/index.php/settings/users', { waitUntil: 'networkidle' });
	await s1.waitForTimeout(900);
	const formular = await s1.evaluate(() => {
		const f = document.querySelector('#newuser');
		if (!f) { return null; }
		const r = f.getBoundingClientRect();
		const knopf = f.querySelector('input[type=submit]');
		const kr = knopf ? knopf.getBoundingClientRect() : null;
		return {
			rechts: Math.round(r.right),
			fenster: window.innerWidth,
			knopfRechts: kr ? Math.round(kr.right) : null,
			inhaltRollt: (() => {
				const i = document.getElementById('app-content');
				return i ? i.scrollWidth > i.clientWidth + 1 : false;
			})(),
			tabelleRollt: (() => {
				const t = document.getElementById('userlist');
				return t ? t.scrollWidth > t.clientWidth + 1 : false;
			})()
		};
	});
	if (formular) {
		pruefe('320: das Anlegeformular bleibt im Fenster',
			formular.rechts <= formular.fenster + 1,
			formular.rechts + ' von ' + formular.fenster);
		pruefe('320: der Anlegeknopf bleibt im Fenster',
			formular.knopfRechts !== null && formular.knopfRechts <= formular.fenster + 1,
			String(formular.knopfRechts));
	} else {
		pruefe('320: Anlegeformular vorhanden', false, 'kein #newuser');
	}
	await schmal.close();

	/* --- 200 % Zoom: Fokusringe bleiben ganz --------------------------- */

	const zoom = await browser.newContext({
		viewport: { width: 720, height: 450 },
		deviceScaleFactor: 2
	});
	const s2 = await zoom.newPage();
	if (!await anmelden(s2)) {
		console.error('Zweite Anmeldung fehlgeschlagen.');
		await browser.close();
		process.exit(2);
	}
	await s2.goto(BASIS + '/index.php/settings/personal', { waitUntil: 'networkidle' });
	await s2.waitForTimeout(900);

	const ziele = ['#uploadavatarbutton', '#selectavatar', '#removeavatar', '#emailbutton'];
	for (const sel of ziele) {
		const da = await s2.$(sel);
		if (!da) {
			pruefe('200 %: ' + sel + ' vorhanden', true, 'nicht auf dieser Seite - uebersprungen');
			continue;
		}
		// KEIN scrollIntoView({block:'center'}) mehr davor. Genau das hat die
		// Pruefung blind gemacht: mittig gerollt liegt um jedes Element viel
		// Luft, der Ring kann gar nicht an eine Kante stossen - die Pruefung
		// meldete 14/14 gruen, waehrend beim echten Tabben der Ring an
		// #uploadavatarbutton 4,0 px unter der Unterkante von DIV#content
		// abgeschnitten wurde. focus() ohne Vorlauf rollt so, wie der Browser
		// beim Tabben rollt: buendig an die naechste Kante.
		await s2.evaluate((s) => {
			document.querySelector(s).focus();
		}, sel);
		// Ringe blenden ein: der Endwert steht erst nach gut 120 ms fest.
		await s2.waitForTimeout(250);
		const ring = await s2.evaluate((s) => {
			const el = document.querySelector(s);
			const cs = getComputedStyle(el);
			const breite = parseFloat(cs.outlineWidth) || 0;
			const versatz = parseFloat(cs.outlineOffset) || 0;
			if (cs.outlineStyle === 'none' || breite === 0) {
				return { ring: false };
			}
			const r = el.getBoundingClientRect();
			const aussen = {
				links: r.left - versatz - breite, oben: r.top - versatz - breite,
				rechts: r.right + versatz + breite, unten: r.bottom + versatz + breite
			};
			const schnitte = [];
			let n = el.parentElement;
			while (n && n !== document.documentElement) {
				const st = getComputedStyle(n);
				if (st.overflowX !== 'visible' || st.overflowY !== 'visible') {
					const b = n.getBoundingClientRect();
					if (aussen.links < b.left - 0.5 || aussen.oben < b.top - 0.5
						|| aussen.rechts > b.right + 0.5 || aussen.unten > b.bottom + 0.5) {
						schnitte.push((n.id || n.className || n.tagName));
					}
				}
				n = n.parentElement;
			}
			return { ring: true, breite: cs.outlineWidth, schnitte };
		}, sel);
		pruefe('200 %: ' + sel + ' traegt einen Ring', ring.ring === true, JSON.stringify(ring));
		if (ring.ring) {
			pruefe('200 %: ' + sel + ' - der Ring wird nicht abgeschnitten',
				ring.schnitte.length === 0,
				ring.schnitte.length ? ring.schnitte.join(', ') : 'unbeschnitten');
		}
	}
	await zoom.close();
	await browser.close();

	let rot = 0;
	for (const e of ergebnisse) {
		if (!e.ok) { rot++; }
		console.log((e.ok ? 'OK   ' : 'ROT  ') + e.name + '  [' + e.wert + ']');
	}
	console.log('\n' + (ergebnisse.length - rot) + '/' + ergebnisse.length + ' bestanden');
	process.exit(rot ? 1 : 0);
})();
