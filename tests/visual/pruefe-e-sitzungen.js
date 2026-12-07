/**
 * Paket E, Screen 8 - angemeldete Geräte und "Speicher erweitern".
 *
 * Der Entwurf zeigt in der Sitzungsliste je Zeile einen Statuspunkt (aktiv
 * teal, alt grau) und die Aktion als roten Text. Der Kern zeigt dort ein
 * Papierkorbsymbol, dessen Name nur im Tooltip steht.
 *
 * Der Lauf schaltet für die Prüfung des Knopfes "Speicher erweitern" eine
 * Systemeinstellung ein und nimmt sie danach zurück - in try/finally, damit
 * die Instanz auch nach einem Fehlschlag so bleibt, wie sie war.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
'use strict';

const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const { FEHLT, pruefe, pruefeWahr, bericht } = require('./messhelfer');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;
const WURZEL = process.env.OC_ROOT || '/mnt/c/git/owncloud.online-redesign';
const DISTRO = process.env.OC_WSL || 'Ubuntu-22.04';

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-e-sitzungen.js');
	process.exit(2);
}

const s = [];

/** occ in der WSL-Instanz aufrufen. */
function occ(befehl) {
	return execFileSync('wsl.exe', ['-d', DISTRO, '--', 'bash', '-lc',
		'cd ' + WURZEL + ' && php occ ' + befehl], { encoding: 'utf8' });
}

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 1440, height: 900 } });

	try {
		await seite.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
		await seite.fill('#user', NUTZER);
		await seite.fill('#password', PASSWORT);
		await seite.click('#submit');
		await seite.waitForLoadState('domcontentloaded');

		// --- Sitzungsliste ---------------------------------------------------
		await seite.goto(`${BASIS}/index.php/settings/personal?sectionid=security`,
			{ waitUntil: 'domcontentloaded' });
		await seite.waitForSelector('#sessions tr[data-id]', { timeout: 30000 });
		await seite.waitForTimeout(1200);

		const sitzungen = await seite.evaluate(() => {
			const zeilen = Array.from(document.querySelectorAll('#sessions tr[data-id]'));
			// Die laufende Sitzung ist nicht zwingend die erste - die Liste
			// kommt in der Reihenfolge des Servers. Gesucht wird die, die sich
			// als laufend ausweist.
			const erste = zeilen.filter((tr) => tr.getAttribute('data-current') === '1')[0]
				|| zeilen[0];
			const punkt = erste ? erste.querySelector('.oco-session-dot') : null;
			return {
				zeilen: zeilen.length,
				allePunkte: zeilen.length > 0
					&& zeilen.every((tr) => !!tr.querySelector('.oco-session-dot')),
				punktGroesse: punkt ? Math.round(punkt.getBoundingClientRect().width) : null,
				punktName: punkt ? punkt.getAttribute('aria-label') : null,
				punktAn: punkt ? punkt.classList.contains('oco-session-dot--on') : null,
				punktFarbe: punkt ? getComputedStyle(punkt).backgroundColor : null,
				// Die laufende Sitzung traegt kein "Trennen" - der Server setzt
				// canDelete dafuer auf false. Geprueft wird die erste Zeile, die
				// eines hat.
				trennenText: (function () {
					const a = document.querySelector('#sessions a.icon-delete');
					return a ? a.textContent.trim() : null;
				}()),
				trennenFarbe: (function () {
					const a = document.querySelector('#sessions a.icon-delete');
					return a ? getComputedStyle(a).color : null;
				}()),
				trennenHoehe: (function () {
					const a = document.querySelector('#sessions a.icon-delete');
					return a ? Math.round(a.getBoundingClientRect().height) : null;
				}()),
				// Der Klickhandler haengt an dieser Klasse - sie muss bleiben.
				// Gemessen wird am ersten Anker der Liste: die laufende Sitzung
				// traegt keinen (der Server laesst sie nicht trennen).
				klasseBleibt: (function () {
					const a = document.querySelector('#sessions a.oco-session-logout');
					return a ? a.classList.contains('icon-delete') : null;
				}()),
				rohwerte: erste ? {
					aktivitaet: erste.getAttribute('data-last-activity'),
					laufend: erste.getAttribute('data-current')
				} : null,
				// Gegenprobe: eine alte Sitzung muss grau bleiben. Waeren alle
				// Punkte gruen, saehe der Lauf oben trotzdem gruen aus.
				alteGrau: (function () {
					const alt = zeilen.filter((tr) => {
						const ts = parseInt(tr.getAttribute('data-last-activity'), 10);
						return tr.getAttribute('data-current') !== '1'
							&& !isNaN(ts) && (Math.floor(Date.now() / 1000) - ts) > 300;
					});
					if (alt.length === 0) {
						return null;
					}
					return alt.every((tr) => {
						const p = tr.querySelector('.oco-session-dot');
						return p && !p.classList.contains('oco-session-dot--on');
					});
				}())
			};
		});

		pruefeWahr(s, 'Die Sitzungsliste traegt Zeilen', sitzungen.zeilen > 0,
			sitzungen.zeilen + ' Zeilen');
		pruefeWahr(s, 'Jede Zeile traegt einen Statuspunkt', sitzungen.allePunkte);
		pruefe(s, 'Der Punkt ist acht Pixel breit',
			sitzungen.punktGroesse === null ? FEHLT : sitzungen.punktGroesse, 8);
		pruefeWahr(s, 'Der Punkt traegt einen Namen',
			sitzungen.punktName ? sitzungen.punktName.length > 0 : FEHLT,
			sitzungen.punktName || '');
		pruefeWahr(s, 'Die laufende Sitzung gilt als aktiv',
			sitzungen.punktAn === null ? FEHLT : sitzungen.punktAn,
			sitzungen.punktFarbe || '');
		pruefeWahr(s, 'Ruhende Sitzungen bleiben grau',
			sitzungen.alteGrau === null ? FEHLT : sitzungen.alteGrau,
			sitzungen.alteGrau === null ? 'keine ruhende Sitzung in der Liste' : '');
		pruefeWahr(s, 'Der Zeitstempel steht als Rohwert an der Zeile',
			sitzungen.rohwerte && /^[0-9]+$/.test(String(sitzungen.rohwerte.aktivitaet)),
			sitzungen.rohwerte ? JSON.stringify(sitzungen.rohwerte) : '');

		if (sitzungen.trennenText === null) {
			// Nur eine Sitzung - dann gibt es nichts zu trennen. Das wird
			// gesagt, nicht stillschweigend uebergangen.
			pruefeWahr(s, '"Trennen" steht als Text da', FEHLT,
				'nur die laufende Sitzung vorhanden');
		} else {
			pruefeWahr(s, '"Trennen" steht als Text da',
				sitzungen.trennenText.length > 0, sitzungen.trennenText);
			pruefe(s, 'in der Gefahrenfarbe des Entwurfs',
				sitzungen.trennenFarbe, 'rgb(178, 59, 59)');
			pruefeWahr(s, 'mit einem Bedienziel von 44',
				sitzungen.trennenHoehe >= 44, sitzungen.trennenHoehe + ' px');
			pruefeWahr(s, 'Die Klasse des Klickhandlers bleibt', sitzungen.klasseBleibt);

			// Der Kern baut hier ein <a> ohne href. Ohne Rolle und
			// Fokusreihenfolge war die Aktion nur mit der Maus zu erreichen -
			// schon als Symbol, jetzt erst recht als sichtbarer Text.
			const tastatur = await seite.evaluate(() => {
				const a = document.querySelector('#sessions a.oco-session-logout');
				if (!a) {
					return null;
				}
				a.focus();
				return {
					rolle: a.getAttribute('role'),
					tabindex: a.getAttribute('tabindex'),
					fokussiert: document.activeElement === a
				};
			});
			pruefe(s, '"Trennen" traegt die Rolle eines Knopfes',
				tastatur ? tastatur.rolle : FEHLT, 'button');
			pruefe(s, 'und steht in der Fokusreihenfolge',
				tastatur ? tastatur.tabindex : FEHLT, '0');
			pruefeWahr(s, 'und nimmt den Fokus an',
				tastatur ? tastatur.fokussiert : FEHLT);

			// Die Tastenbedienung selbst: Leertaste auf dem fokussierten
			// Element muss den Klick ausloesen. Geprueft wird ueber einen
			// eigenen Zuhoerer, damit der Lauf keine Sitzung wegwirft.
			const loestAus = await seite.evaluate(() => {
				const a = document.querySelector('#sessions a.oco-session-logout');
				if (!a) {
					return null;
				}
				let gezaehlt = 0;
				const zaehler = function (e) {
					gezaehlt++;
					// Nicht weiterreichen: der Handler der Sitzungsliste wuerde
					// die Sitzung sonst tatsaechlich trennen.
					e.stopImmediatePropagation();
					e.preventDefault();
				};
				a.addEventListener('click', zaehler, true);
				a.focus();
				a.dispatchEvent(new KeyboardEvent('keydown', {
					key: ' ', bubbles: true, cancelable: true
				}));
				a.removeEventListener('click', zaehler, true);
				return gezaehlt;
			});
			pruefe(s, 'Die Leertaste loest die Aktion aus',
				loestAus === null ? FEHLT : loestAus, 1);
		}

		// --- "Speicher erweitern" --------------------------------------------
		let gesetzt = false;
		try {
			occ('config:system:set storage_upgrade_url --value=https://bw.tech/tarife');
			gesetzt = true;

			await seite.goto(`${BASIS}/index.php/settings/personal?sectionid=storage`,
				{ waitUntil: 'domcontentloaded' });
			await seite.waitForSelector('#quota', { timeout: 30000 });
			await seite.waitForTimeout(500);

			const knopf = await seite.evaluate(() => {
				const a = document.querySelector('.oco-quota-upgrade');
				if (!a) {
					return null;
				}
				return {
					text: a.textContent.trim(),
					ziel: a.getAttribute('href'),
					hoehe: Math.round(a.getBoundingClientRect().height),
					farbe: getComputedStyle(a).backgroundColor
				};
			});
			pruefeWahr(s, '"Speicher erweitern" erscheint mit hinterlegter Adresse',
				knopf !== null, knopf ? knopf.text : '');
			pruefe(s, 'und fuehrt dorthin',
				knopf ? knopf.ziel : FEHLT, 'https://bw.tech/tarife');
			pruefeWahr(s, 'Sein Bedienziel ist mindestens 36 hoch',
				knopf ? knopf.hoehe >= 36 : FEHLT, knopf ? knopf.hoehe + ' px' : '');
		} finally {
			if (gesetzt) {
				occ('config:system:delete storage_upgrade_url');
			}
		}

		// Ohne Adresse darf der Knopf nicht dastehen - ein Knopf ins Leere
		// waere schlechter als keiner.
		await seite.goto(`${BASIS}/index.php/settings/personal?sectionid=storage`,
			{ waitUntil: 'domcontentloaded' });
		await seite.waitForSelector('#quota', { timeout: 30000 });
		const ohneAdresse = await seite.evaluate(
			() => !document.querySelector('.oco-quota-upgrade'));
		pruefeWahr(s, 'Ohne hinterlegte Adresse bleibt der Knopf weg', ohneAdresse);
	} finally {
		await browser.close();
	}

	const fehler = bericht(s, 'Screen 8 - Geraeteliste und Speicherknopf');
	process.exit(fehler ? 1 : 0);
})();
