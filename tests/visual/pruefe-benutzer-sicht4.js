/**
 * Sichtrunde 4, Benutzerverwaltung: misst die Befunde [8]–[14] vom 21.08.
 *
 *   [8]  senkrechtes Rollen ohne Inhalt (wer erzeugt die Überhöhe?)
 *   [9]  Bereich „Einstellungen" unten in der Gruppenleiste
 *   [10] Plus und Text von „Gruppe hinzufügen" auf einer Linie
 *   [11] Anlege-Zeile (Benutzername/E-Mail/Gruppen/Anlegen)
 *   [12] Bearbeiten-Stift als runde Trefferfläche
 *   [13] Multiselect-Knöpfe (Gruppen / Gruppenadministrator für)
 *   [14] Belegungsbalken unter der Kontingent-Spalte
 *
 * Aufruf: OC_PASSWORD=... node tests/visual/pruefe-benutzer-sicht4.js [bildname]
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;
const BILD = process.argv[2] || null;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-benutzer-sicht4.js');
	process.exit(2);
}

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const seite = await kontext.newPage();
	seite.setDefaultTimeout(180000);

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded', timeout: 120000 });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 120000 }),
		seite.click('#submit'),
	]);
	if (await seite.$('#body-login')) {
		console.error('Anmeldung fehlgeschlagen.');
		await browser.close();
		process.exit(2);
	}

	await seite.goto(BASIS + '/index.php/settings/users', { waitUntil: 'domcontentloaded', timeout: 120000 });
	// Auf eine echte Zeile warten, nicht auf die verborgene Vorlage.
	await seite.waitForFunction(() => {
		const zeilen = document.querySelectorAll('#userlist tbody tr');
		return Array.from(zeilen).some((z) => z.style.display !== 'none' && z.querySelector('.name'));
	}, { timeout: 120000 });

	const befund = await seite.evaluate(() => {
		const r = (el) => {
			if (!el) { return null; }
			const b = el.getBoundingClientRect();
			return { x: Math.round(b.x), y: Math.round(b.y), b: Math.round(b.width), h: Math.round(b.height) };
		};
		const stil = (el, eig) => {
			if (!el) { return null; }
			const s = getComputedStyle(el);
			const aus = {};
			eig.forEach((e) => { aus[e] = s[e] || s.getPropertyValue(e); });
			return aus;
		};

		// ---- [8] Rollzustand -------------------------------------------------
		const rollKandidaten = [];
		[document.documentElement, document.body,
			document.getElementById('content'),
			document.getElementById('app-content'),
			document.getElementById('app-navigation')]
			.forEach((el) => {
				if (!el) { return; }
				if (el.scrollHeight > el.clientHeight + 1) {
					rollKandidaten.push({
						wer: el.id || el.tagName,
						scrollHeight: el.scrollHeight,
						clientHeight: el.clientHeight,
						ueberhang: el.scrollHeight - el.clientHeight
					});
				}
			});
		// Wer steht unterhalb der Fensterkante? Kinder von body/content absuchen.
		const unten = [];
		const grenze = window.innerHeight;
		document.querySelectorAll('#content > *, body > *').forEach((el) => {
			const b = el.getBoundingClientRect();
			if (b.bottom > grenze + 1 && b.height > 0) {
				unten.push({ wer: el.id || el.className || el.tagName, bottom: Math.round(b.bottom), h: Math.round(b.height) });
			}
		});

		// ---- [9] Einstellungen-Bereich --------------------------------------
		const einstKnopf = document.querySelector('#app-settings .settings-button');
		const gruppenEintrag = document.querySelector('#usergrouplist li.isgroup a');

		// ---- [10] Gruppe hinzufügen -----------------------------------------
		const plusAnker = document.querySelector('#newgroup-init a');
		const plusSpan = document.querySelector('#newgroup-init a span');
		let plusVersatz = null;
		if (plusSpan) {
			const vor = getComputedStyle(plusSpan, '::before');
			plusVersatz = { position: vor.position, top: vor.top, left: vor.left, fontSize: vor.fontSize };
		}

		// ---- [11] Anlege-Zeile ----------------------------------------------
		const neuName = document.getElementById('newusername');
		const neuMail = document.getElementById('newemail');
		const neuKnopf = document.querySelector('#newuser input[type=submit]');
		const neuGruppen = document.querySelector('#newuser .groupsListContainer');
		const controls = document.getElementById('controls');

		// ---- [12] Stift -----------------------------------------------------
		const zeile = Array.from(document.querySelectorAll('#userlist tbody tr'))
			.find((z) => z.style.display !== 'none' && z.querySelector('.name'));
		const stift = zeile ? zeile.querySelector('td.displayName button.action') : null;

		// ---- [13] Multiselect in der Tabelle --------------------------------
		const msGruppen = zeile ? zeile.querySelector('td.groups .groupsListContainer') : null;
		const msSub = zeile ? zeile.querySelector('td.subadmins .groupsListContainer') : null;

		// ---- [14] Belegungsbalken -------------------------------------------
		const balken = zeile ? zeile.querySelector('.oco-quota-bar') : null;
		const balkenText = zeile ? zeile.querySelector('.oco-bar-text') : null;

		return {
			fenster: { b: window.innerWidth, h: window.innerHeight },
			p8: { rollKandidaten, unten },
			p9: {
				knopf: r(einstKnopf),
				knopfStil: stil(einstKnopf, ['font', 'color', 'background-color', 'border', 'padding', 'textAlign', 'borderRadius']),
				gruppeStil: stil(gruppenEintrag, ['font', 'color', 'padding', 'borderRadius']),
				gruppe: r(gruppenEintrag)
			},
			p10: {
				anker: r(plusAnker),
				span: r(plusSpan),
				vorher: plusVersatz
			},
			p11: {
				controls: r(controls),
				name: r(neuName), nameStil: stil(neuName, ['height', 'border', 'borderRadius', 'font', 'padding', 'backgroundColor']),
				mail: r(neuMail),
				knopf: r(neuKnopf), knopfStil: stil(neuKnopf, ['height', 'border', 'borderRadius', 'font', 'backgroundColor', 'color']),
				gruppen: r(neuGruppen), gruppenStil: stil(neuGruppen, ['height', 'border', 'borderRadius', 'font', 'backgroundColor'])
			},
			p12: {
				stift: r(stift),
				stil: stil(stift, ['width', 'height', 'borderRadius', 'border', 'backgroundColor', 'padding', 'minHeight', 'display'])
			},
			p13: {
				gruppen: r(msGruppen),
				gruppenStil: stil(msGruppen, ['height', 'border', 'borderRadius', 'backgroundColor', 'font', 'color']),
				sub: r(msSub),
				subStil: stil(msSub, ['height', 'border', 'borderRadius', 'backgroundColor'])
			},
			p14: {
				balken: r(balken),
				sichtbar: balken ? getComputedStyle(balken).display !== 'none' && !balken.classList.contains('hidden') : null,
				text: balkenText ? balkenText.textContent : null
			}
		};
	});

	console.log(JSON.stringify(befund, null, 2));

	if (BILD) {
		await seite.screenshot({ path: BILD, fullPage: false });
		console.log('Bild: ' + BILD);
	}

	await browser.close();
})().catch((e) => { console.error(e); process.exit(2); });
