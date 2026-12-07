'use strict';
/**
 * Glocke (notifications 1.0.0) im Redesign-Kopf.
 *
 * Ersetzt pruefe-glocke-leer.js: den Leertext, den Kern-Rahmen und die Umhänge-
 * Logik bringt die App seit 1.0.0 selbst mit, die Kern-Workarounds sind gelöscht.
 * Diese Probe misst deshalb die App, wie sie im Kopf steht:
 *
 *   - Platz rechts in #oco-header-actions, Schalter mit Anzahl im Namen, Zähler
 *   - sichtbarer Tastaturfokus (vorher schnitt die Kern-Maske ihn weg)
 *   - aria-expanded folgt dem Zustand (blieb vorher nach dem ersten Öffnen "true")
 *   - Liste rollt (vorher bei 260 px abgeschnitten), neueste zuerst
 *   - Ausblenden immer sichtbar, 32 px, Name mit Betreff; Fokus wandert weiter
 *   - Ansage über die Live-Region, auch für Meldungen aus dem Hintergrundabruf
 *   - fokussierte Überschrift verdeckt keinen Fokus (scroll-padding)
 *   - Hintergrundabruf entfernt Meldungen, ohne den Fokus von <body> zu holen
 *     und ohne ihn auf einen fremden Ausblenden-Knopf zu setzen
 *   - veraltete Antwort holt eine eben ausgeblendete Meldung nicht zurück
 *   - Erfolgsprüfung von OCS-Antworten und Link-Filter (Logik im Browser)
 *   - Gastvorlage (Fehlerseite) ohne Glocke
 *   - Hover der Aktionsknöpfe auf den Einstellungsseiten mit lesbarem Kontrast,
 *     Liste über dem Upload-Panel des Kerns
 *   - Einstellungskarte speichert auch nach gescheitertem Laden (PATCH)
 *   - Leerzustand, Fehlerzustand mit "Erneut versuchen" (Klick und Zeitgeber),
 *     Innenring der Überschrift, 401 an den Kern
 *   - Browser-Benachrichtigungen nur für unsichtbare Tabs, gesammelt
 *   - schmales Fenster (44 px), keine Konsolenfehler
 *
 * Aufruf: OC_PASSWORD=… node tests/visual/pruefe-glocke.js
 * Testdaten legt glocke-testdaten.sh per occ an (über wsl.exe); ohne OC_URL
 * Instanz /opt/oco-schnell (18130), sonst OC_ZIEL mit dem Instanzpfad angeben.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const path = require('path');
const { pruefe, pruefeWahr, bericht } = require('./messhelfer');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const PASSWORT = process.env.OC_PASSWORD;
const HELFER = '/mnt/c/git/owncloud.online-redesign/tests/visual/glocke-testdaten.sh';
const BILDER = path.join(__dirname, 'bilder');

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt.');
	process.exit(2);
}

// Testdaten entstehen per occ in der Instanz unter diesem WSL-Pfad. Ohne
// Angabe nur für 18130 (/opt/oco-schnell): sonst leerte "vorbereiten" die
// falsche Instanz, und die Probe liefe gegen eine leere Glocke.
// Git Bash (MSYS) schreibt Pfad-Variablen beim Start von node um:
// /opt/oco-core wird zu C:/Program Files/Git/opt/oco-core. Das Präfix fällt
// hier wieder weg, sonst ließe sich OC_ZIEL aus Git Bash nicht setzen.
const ZIEL_ROH = (process.env.OC_ZIEL || '').replace(/^[A-Za-z]:\/Program Files\/Git(?=\/)/, '');
const ZIEL = ZIEL_ROH || (BASIS === 'http://127.0.0.1:18130' ? '/opt/oco-schnell' : '');
if (!ZIEL) {
	console.error('OC_URL zeigt nicht auf 18130: OC_ZIEL mit dem Instanzpfad in WSL angeben (z. B. /opt/oco-core; occ läuft dort als www-data).');
	process.exit(2);
}
if (!/^\/[A-Za-z0-9._\/-]+$/.test(ZIEL)) {
	console.error('OC_ZIEL ist kein einfacher Pfad: ' + ZIEL);
	process.exit(2);
}

function helfer(args) {
	// wsl.exe reicht Windows-Umgebungsvariablen nicht durch - ausdrücklich per env.
	return execSync('wsl.exe -e env OC_ZIEL=' + ZIEL + ' bash ' + HELFER + ' ' + args, { encoding: 'utf8' }).trim();
}

/** Kontrast nach WCAG 2.x aus zwei "rgb(a)"-Angaben (Alpha wird ignoriert). */
function kontrast(a, b) {
	const lum = (farbe) => {
		const w = (farbe.match(/[\d.]+/g) || []).slice(0, 3).map((x) => {
			const c = parseFloat(x) / 255;
			return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
		});
		return 0.2126 * w[0] + 0.7152 * w[1] + 0.0722 * w[2];
	};
	const [h, d] = [lum(a), lum(b)].sort((x, y) => y - x);
	return Math.round(((h + 0.05) / (d + 0.05)) * 100) / 100;
}

async function glockeZustand(seite) {
	return seite.evaluate(() => {
		const glocke = document.querySelector('#header .notifications');
		if (!glocke) {
			return null;
		}
		const knopf = glocke.querySelector('.notifications-button');
		const liste = glocke.querySelector('.notification-container');
		const zaehler = glocke.querySelector('.notifications-badge');
		const sichtbar = (el) => !!el && getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0;
		return {
			elternId: glocke.parentElement ? glocke.parentElement.id : null,
			istLetztes: glocke.parentElement ? glocke.parentElement.lastElementChild === glocke : null,
			knopfId: knopf ? knopf.id : null,
			label: knopf ? knopf.getAttribute('aria-label') : null,
			expanded: knopf ? knopf.getAttribute('aria-expanded') : null,
			controls: knopf ? knopf.getAttribute('aria-controls') : null,
			svg: knopf ? knopf.querySelectorAll('svg').length : null,
			img: knopf ? knopf.querySelectorAll('img').length : null,
			zaehlerSichtbar: sichtbar(zaehler),
			zaehlerText: zaehler ? zaehler.textContent : null,
			listeSichtbar: sichtbar(liste),
			anzahl: glocke.querySelectorAll('.notification').length,
			status: (glocke.querySelector('.notifications-status') || {}).textContent,
		};
	});
}

(async () => {
	const ergebnis = [];
	const browser = await chromium.launch();
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'de-DE' });
	const seite = await kontext.newPage();
	const konsole = [];
	seite.on('console', (m) => {
		if (m.type() === 'error') {
			konsole.push(m.text().slice(0, 160));
		}
	});

	console.log(helfer('vorbereiten'));
	for (let i = 1; i <= 8; i++) {
		helfer('erzeugen Glockenprobe-' + i);
	}
	helfer('erzeugen Glockenprobe-Link ' + BASIS + '/index.php/apps/files/');
	helfer('erzeugen Glockenprobe-Lang "" "Eine laengere Nachricht mit mehreren Saetzen, damit der Text in der Liste umbrechen muss und nicht rechts abgeschnitten wird."');

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', 'admin');
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ timeout: 60000 }).catch(() => {}),
		seite.click('#submit, button[type=submit], input[type=submit]'),
	]);
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await seite.waitForFunction(() => document.querySelectorAll('#header .notifications .notification').length >= 10, null, { timeout: 60000 }).catch(() => {});

	// 1. Platz und Schalter
	let z = await glockeZustand(seite);
	pruefe(ergebnis, 'Glocke steht in #oco-header-actions', z && z.elternId, 'oco-header-actions');
	pruefeWahr(ergebnis, 'Glocke ist das letzte Element rechts', z && z.istLetztes);
	pruefe(ergebnis, 'Schalter-Kennung', z && z.knopfId, 'notifications-button');
	pruefe(ergebnis, 'aria-controls zeigt auf die Liste', z && z.controls, 'notifications-panel');
	pruefe(ergebnis, 'aria-expanded zu Beginn', z && z.expanded, 'false');
	pruefe(ergebnis, 'Name nennt die Anzahl', z && z.label, 'Benachrichtigungen (10)');
	pruefeWahr(ergebnis, 'Zähler sichtbar', z && z.zaehlerSichtbar);
	pruefe(ergebnis, 'Zähler zeigt die Anzahl', z && z.zaehlerText, '10');
	pruefe(ergebnis, 'Glocke als SVG, kein Bild', z ? z.svg + '/' + z.img : null, '1/0');

	// 2. Tastatur bis zur Glocke, Fokus sichtbar
	let erreicht = false;
	for (let i = 0; i < 40 && !erreicht; i++) {
		await seite.keyboard.press('Tab');
		erreicht = await seite.evaluate(() => document.activeElement && document.activeElement.id === 'notifications-button');
	}
	pruefeWahr(ergebnis, 'Glocke per Tab erreichbar', erreicht);
	const fokus = await seite.evaluate(() => {
		const k = document.getElementById('notifications-button');
		const s = getComputedStyle(k);
		return {
			ring: (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2) || (s.boxShadow && s.boxShadow !== 'none'),
			maske: s.maskImage || s.webkitMaskImage || 'none',
		};
	});
	pruefeWahr(ergebnis, 'Fokusrahmen an der Glocke sichtbar', fokus.ring === true, 'outline oder box-shadow');
	pruefe(ergebnis, 'keine CSS-Maske am Schalter', fokus.maske, 'none');
	await seite.screenshot({ path: path.join(BILDER, 'glocke-fokus.png'), clip: { x: 1040, y: 0, width: 400, height: 80 } });

	// 3. Öffnen per Enter
	await seite.keyboard.press('Enter');
	await seite.waitForTimeout(600);
	z = await glockeZustand(seite);
	pruefe(ergebnis, 'aria-expanded nach Enter', z && z.expanded, 'true');
	pruefeWahr(ergebnis, 'Liste sichtbar nach Enter', z && z.listeSichtbar);
	const liste = await seite.evaluate(() => {
		const c = document.querySelector('#header .notification-container');
		const ids = Array.from(c.querySelectorAll('.notification')).map((n) => parseInt(n.getAttribute('data-id'), 10));
		const sortiert = ids.slice().sort((a, b) => b - a);
		const knoepfe = Array.from(c.querySelectorAll('.notification-delete'));
		const titel = (n) => n.querySelector('.notification-title').textContent.trim();
		const lang = Array.from(c.querySelectorAll('.notification')).find((n) => titel(n) === 'Glockenprobe-Lang');
		const link = Array.from(c.querySelectorAll('.notification')).find((n) => titel(n) === 'Glockenprobe-Link');
		const ohne = Array.from(c.querySelectorAll('.notification')).find((n) => titel(n) === 'Glockenprobe-1');
		return {
			ueberschrift: (c.querySelector('.notifications-heading') || {}).textContent,
			neuesteZuerst: JSON.stringify(ids) === JSON.stringify(sortiert),
			rollbar: c.scrollHeight > c.clientHeight && getComputedStyle(c).overflowY === 'auto',
			knopfSichtbar: knoepfe.every((k) => getComputedStyle(k).opacity === '1' && k.getBoundingClientRect().width >= 32 && k.getBoundingClientRect().height >= 32),
			knopfNamen: knoepfe.every((k) => {
				const n = k.closest('.notification');
				return k.getAttribute('aria-label') !== 'Ausblenden' && k.getAttribute('aria-label').indexOf(titel(n)) !== -1;
			}),
			knopfNachInhalt: knoepfe.every((k) => k.previousElementSibling && k.previousElementSibling.classList.contains('notification-content')),
			ohneLinkKeinVerweis: ohne ? ohne.querySelectorAll('a').length === 0 : null,
			mitLinkVerweis: link ? /^https?:\/\//.test((link.querySelector('a.notification-link') || {}).href || '') : null,
			langUmbricht: lang ? lang.querySelector('.notification-message').getBoundingClientRect().right <= c.getBoundingClientRect().right : null,
			zeitangaben: c.querySelectorAll('.notification time[datetime]').length,
			// Upload-Panel des Kerns (.oco-uploads) liegt bei 2600.
			ebene: parseInt(getComputedStyle(c).zIndex, 10),
		};
	});
	// notifications 1.0.4: die Liste liegt auch über eingeblendeten Meldungen (3300)
	pruefeWahr(ergebnis, 'Liste liegt über Upload-Panel und Meldungen (z-index > 3300)', liste.ebene > 3300, String(liste.ebene));
	pruefe(ergebnis, 'Überschrift der Liste', liste.ueberschrift, 'Benachrichtigungen');
	pruefeWahr(ergebnis, 'neueste Meldung zuerst', liste.neuesteZuerst);
	pruefeWahr(ergebnis, 'Liste rollt statt abzuschneiden', liste.rollbar);
	pruefeWahr(ergebnis, 'Ausblenden immer sichtbar und mind. 32 px', liste.knopfSichtbar);
	pruefeWahr(ergebnis, 'Ausblenden nennt den Betreff', liste.knopfNamen);
	pruefeWahr(ergebnis, 'Ausblenden steht nach dem Inhalt', liste.knopfNachInhalt);
	pruefeWahr(ergebnis, 'Meldung ohne Link ist kein Verweis', liste.ohneLinkKeinVerweis);
	pruefeWahr(ergebnis, 'Meldung mit Link verweist per http(s)', liste.mitLinkVerweis);
	pruefeWahr(ergebnis, 'langer Text bleibt in der Liste', liste.langUmbricht);
	pruefe(ergebnis, 'jede Meldung trägt eine Zeitangabe', liste.zeitangaben, 10);
	await seite.screenshot({ path: path.join(BILDER, 'glocke-offen.png'), clip: { x: 900, y: 0, width: 540, height: 640 } });

	// 3b. Die Überschrift klebt oben: ein Knopf, der beim Fokussieren
	// hereinrollt, darf nicht unter ihr verschwinden.
	const verdeckt = await seite.evaluate(() => {
		const c = document.querySelector('#header .notification-container');
		c.scrollTop = c.scrollHeight;
		const kopfUnten = c.querySelector('.notifications-heading').getBoundingClientRect().bottom;
		// Der unterste Knopf, der nach dem Rollen ans Ende oberhalb der
		// Überschriftkante liegt - also verdeckt oder weggerollt ist.
		const oben = Array.from(c.querySelectorAll('.notification-delete')).filter((b) => b.getBoundingClientRect().bottom <= kopfUnten);
		const knopf = oben[oben.length - 1];
		if (!knopf) {
			return { messbar: false, rollweg: c.scrollHeight - c.clientHeight };
		}
		knopf.focus();
		const k = knopf.getBoundingClientRect();
		const erg = { messbar: true, knopfOben: Math.round(k.top), kopfUnten: Math.round(kopfUnten), scrollTop: c.scrollTop };
		c.scrollTop = 0;
		return erg;
	});
	pruefeWahr(ergebnis, 'Probe: ein Knopf liegt beim Rollen hinter der Überschrift', verdeckt.messbar, JSON.stringify(verdeckt));
	pruefeWahr(ergebnis, 'fokussierter Knopf liegt nicht unter der Überschrift', verdeckt.messbar ? verdeckt.knopfOben >= verdeckt.kopfUnten : null, JSON.stringify(verdeckt));

	// 4. Ausblenden per Tastatur: Fokus wandert zur nächsten Meldung
	const vorher = await seite.evaluate(() => {
		const erste = document.querySelector('#header .notification');
		const zweite = erste.nextElementSibling;
		erste.querySelector('.notification-delete').focus();
		return { zweiteId: zweite ? zweite.getAttribute('data-id') : null };
	});
	await seite.keyboard.press('Enter');
	await seite.waitForTimeout(1500);
	const nachher = await seite.evaluate(() => {
		const a = document.activeElement;
		const n = a ? a.closest('.notification') : null;
		return {
			fokusId: n ? n.getAttribute('data-id') : (a ? a.tagName : null),
			fokusIstLoeschknopf: !!(a && a.classList.contains('notification-delete')),
			status: document.querySelector('#header .notifications-status').textContent,
		};
	});
	z = await glockeZustand(seite);
	pruefe(ergebnis, 'nach Ausblenden noch 9 Meldungen', z && z.anzahl, 9);
	pruefe(ergebnis, 'Fokus steht auf der nächsten Meldung', nachher.fokusId, vorher.zweiteId);
	pruefeWahr(ergebnis, 'Fokus auf deren Ausblenden-Knopf', nachher.fokusIstLoeschknopf);
	pruefe(ergebnis, 'Ansage nach dem Ausblenden', nachher.status, 'Benachrichtigung ausgeblendet');
	pruefe(ergebnis, 'Zähler folgt', z && z.zaehlerText, '9');

	// 5. Escape schließt, Fokus zurück, aria-expanded folgt
	await seite.keyboard.press('Escape');
	await seite.waitForTimeout(600);
	z = await glockeZustand(seite);
	pruefe(ergebnis, 'aria-expanded nach Escape', z && z.expanded, 'false');
	pruefeWahr(ergebnis, 'Liste nach Escape zu', z && z.listeSichtbar === false);
	pruefe(ergebnis, 'Fokus zurück auf der Glocke', await seite.evaluate(() => document.activeElement && document.activeElement.id), 'notifications-button');

	// Zweimal per Klick auf und zu: aria-expanded darf nicht auf "true" kleben bleiben
	await seite.click('#notifications-button');
	await seite.waitForTimeout(400);
	await seite.click('#notifications-button');
	await seite.waitForTimeout(600);
	z = await glockeZustand(seite);
	pruefe(ergebnis, 'aria-expanded nach Klick auf und zu', z && z.expanded, 'false');

	// 6. Hintergrundabruf: neue Meldung wird eingefügt und angesagt, eine
	// anderswo erledigte Meldung verschwindet. Die Liste ist dabei offen und
	// der Fokus steht auf <body> (Mausklick in Safari/Firefox unter macOS):
	// das Entfernen darf ihn nicht auf einen Ausblenden-Knopf ziehen, sonst
	// löscht die nächste Leertaste ungefragt eine Meldung.
	await seite.click('#notifications-button');
	await seite.waitForTimeout(400);
	const fremd = await seite.evaluate(async () => {
		const ids = Object.keys(OCA.Notifications.notifications).sort((a, b) => b - a);
		const id = ids[0];
		await $.ajax({ url: OC.linkToOCS('apps/notifications/api/v1', 2) + 'notifications/' + id + '?format=json', type: 'DELETE' });
		document.activeElement.blur();
		return { id: id, fokusAufBody: document.activeElement === document.body };
	});
	helfer('erzeugen Glockenprobe-Neu');
	await seite.waitForFunction(() => {
		const s = document.querySelector('#header .notifications-status');
		return s && s.textContent.indexOf('Glockenprobe-Neu') !== -1;
	}, null, { timeout: 75000 }).catch(() => {});
	await seite.waitForTimeout(300);
	z = await glockeZustand(seite);
	const nachAbruf = await seite.evaluate((id) => ({
		fokusAufBody: document.activeElement === document.body,
		fokus: document.activeElement ? document.activeElement.className || document.activeElement.tagName : null,
		entfernt: !document.querySelector('#header .notification[data-id="' + id + '"]'),
	}), fremd.id);
	pruefe(ergebnis, 'Ansage der neuen Meldung', z && z.status, 'Neue Benachrichtigung: Glockenprobe-Neu');
	pruefeWahr(ergebnis, 'anderswo erledigte Meldung verschwindet', nachAbruf.entfernt);
	pruefeWahr(ergebnis, 'Hintergrundabruf lässt den Fokus auf <body>', fremd.fokusAufBody && nachAbruf.fokusAufBody, nachAbruf.fokus);
	pruefe(ergebnis, 'Zähler nach Hintergrundabruf', z && z.zaehlerText, '9');

	// 6b. Der Fokus steht IN der Meldung, die der Hintergrundabruf entfernt:
	// er wandert auf die Überschrift, nicht auf den Ausblenden-Knopf der
	// Nachbarin - der nächste Tastendruck galt der verschwundenen Meldung.
	// Die Liste ist dabei heruntergerollt und darf nicht an den Anfang springen.
	// Gemessen wird an der offenen Liste: Ist sie nach 6a zu, erst öffnen -
	// sonst sind Rollstand und Höhe 0 und die Probe misst nichts.
	if (await seite.evaluate(() => {
		const c = document.querySelector('#header .notification-container');
		return !c || c.getClientRects().length === 0;
	})) {
		await seite.click('#notifications-button');
		await seite.waitForSelector('#header .notification-container', { state: 'visible', timeout: 30000 });
		await seite.waitForTimeout(400);
	}
	const imEntfernten = await seite.evaluate(async () => {
		const N = OCA.Notifications;
		const c = document.querySelector('#header .notification-container');
		const meldung = document.querySelectorAll('#header .notification')[4];
		const id = meldung.getAttribute('data-id');
		meldung.querySelector('.notification-delete').focus();
		c.scrollTop = c.scrollHeight;
		const rolleVorher = c.scrollTop;
		const hoehe = Math.ceil(meldung.getBoundingClientRect().height);
		await $.ajax({ url: OC.linkToOCS('apps/notifications/api/v1', 2) + 'notifications/' + id + '?format=json', type: 'DELETE' });
		N.backgroundFetch();
		for (let i = 0; i < 100 && document.querySelector('#header .notification[data-id="' + id + '"]'); i++) {
			await new Promise((f) => setTimeout(f, 100));
		}
		const a = document.activeElement;
		return {
			entfernt: !document.querySelector('#header .notification[data-id="' + id + '"]'),
			aufUeberschrift: !!(a && a.classList.contains('notifications-heading')),
			fokus: a ? (a.className || a.tagName) : null,
			rolleVorher: rolleVorher,
			rolleNachher: c.scrollTop,
			hoehe: hoehe,
		};
	});
	pruefeWahr(ergebnis, 'Hintergrundabruf entfernt die fokussierte Meldung', imEntfernten.entfernt);
	pruefeWahr(ergebnis, 'Fokus dann auf der Überschrift, nicht auf fremdem Ausblenden', imEntfernten.aufUeberschrift, imEntfernten.fokus);
	// Nach dem Entfernen darf die Liste höchstens um die Höhe der Meldung
	// nachrutschen (Ende des Rollbereichs), nicht an den Anfang springen.
	// Messbar nur, wenn die Liste weiter gerollt war, als eine Meldung hoch ist.
	pruefeWahr(ergebnis, 'Probe: Liste weiter gerollt als eine Meldung hoch', imEntfernten.rolleVorher > imEntfernten.hoehe + 10, imEntfernten.rolleVorher + ' / ' + imEntfernten.hoehe);
	pruefeWahr(ergebnis, 'Liste rollt dabei nicht an den Anfang', imEntfernten.rolleNachher >= imEntfernten.rolleVorher - imEntfernten.hoehe - 2, imEntfernten.rolleVorher + ' -> ' + imEntfernten.rolleNachher + ' (Meldung ' + imEntfernten.hoehe + ' px)');

	// 6c. Veralteter Abruf: GET A geht ab (Serverstand mit Meldung Y), Y wird
	// ausgeblendet, ein zweiter Abruf B kommt schnell zurück, A erst danach.
	// Y darf weder durch A wiederkommen noch als neu angesagt werden.
	const ABRUF_ALT = '**/ocs/v2.php/apps/notifications/api/v1/notifications?format=json';
	let abrufe = 0;
	await seite.route(ABRUF_ALT, async (r) => {
		const erster = abrufe++ === 0;
		const antwortAlt = await r.fetch();
		if (erster) {
			await new Promise((f) => setTimeout(f, 3000));
		}
		await r.fulfill({ response: antwortAlt });
	});
	const yId = await seite.evaluate(() => {
		const c = document.querySelector('#header .notification-container');
		c.scrollTop = 0;
		document.querySelector('#header .notifications-status').textContent = '';
		OCA.Notifications.backgroundFetch();
		return document.querySelector('#header .notification').getAttribute('data-id');
	});
	await seite.waitForTimeout(600);
	// Die Liste kann hier zu sein: Ein Tabulator über die Kante schließt sie
	// gewollt und gibt den Fokus an die Glocke (core/js/js.js). Dann vor dem
	// Klick wieder öffnen, statt einen unsichtbaren Knopf zu suchen.
	const listeZu = await seite.evaluate(() => {
		const c = document.querySelector('#header .notification-container');
		return !c || c.getClientRects().length === 0;
	});
	if (listeZu) {
		await seite.click('#notifications-button');
		await seite.waitForSelector('#header .notification[data-id="' + yId + '"] .notification-delete',
			{ state: 'visible', timeout: 30000 });
	}
	await seite.click('#header .notification[data-id="' + yId + '"] .notification-delete');
	await seite.waitForTimeout(800);
	await seite.evaluate(() => OCA.Notifications.backgroundFetch());
	await seite.waitForTimeout(4000);
	await seite.unroute(ABRUF_ALT);
	const veraltet = await seite.evaluate((id) => ({
		wiederDa: !!document.querySelector('#header .notification[data-id="' + id + '"]'),
		status: document.querySelector('#header .notifications-status').textContent,
	}), yId);
	pruefe(ergebnis, 'veralteter Abruf holt ausgeblendete Meldung nicht zurück (auch nach neuerem Abruf)', veraltet.wiederDa, false);
	pruefeWahr(ergebnis, 'und kündigt sie nicht als neu an', veraltet.status.indexOf('Neue Benachrichtigung') === -1, veraltet.status);
	pruefe(ergebnis, 'Probe: zwei Abrufe überlappten', abrufe >= 2, true);

	// 6d. Eigene Aktion ist langsam, der Hintergrundabruf kommt zuerst zurück
	// (Server hat schon gelöscht): die Meldung bleibt, bis die eigene Antwort
	// sie entfernt, und der Fokus geht dann auf die Nachbarin.
	const zInfo = await seite.evaluate(() => {
		const erste = document.querySelector('#header .notification');
		return { id: erste.getAttribute('data-id'), nachbar: erste.nextElementSibling ? erste.nextElementSibling.getAttribute('data-id') : null };
	});
	const LOESCHEN = '**/ocs/v2.php/apps/notifications/api/v1/notifications/' + zInfo.id + '?format=json';
	await seite.route(LOESCHEN, async (r) => {
		const antwort = await r.fetch();
		await new Promise((f) => setTimeout(f, 2500));
		await r.fulfill({ response: antwort });
	});
	await seite.focus('#header .notification[data-id="' + zInfo.id + '"] .notification-delete');
	await seite.keyboard.press('Enter');
	await seite.waitForTimeout(700);
	const waehrend = await seite.evaluate(async (id) => {
		OCA.Notifications.backgroundFetch();
		await new Promise((f) => setTimeout(f, 1000));
		return { nochDa: !!document.querySelector('#header .notification[data-id="' + id + '"]') };
	}, zInfo.id);
	await seite.waitForTimeout(2500);
	await seite.unroute(LOESCHEN);
	const nachEigener = await seite.evaluate((ids) => {
		const a = document.activeElement;
		const n = a ? a.closest('.notification') : null;
		return {
			entfernt: !document.querySelector('#header .notification[data-id="' + ids.id + '"]'),
			fokusNachbar: !!(n && n.getAttribute('data-id') === ids.nachbar && a.classList.contains('notification-delete')),
			fokus: a ? (a.className || a.tagName) : null,
		};
	}, zInfo);
	pruefeWahr(ergebnis, 'laufende eigene Aktion: Hintergrundabruf lässt die Meldung stehen', waehrend.nochDa);
	pruefeWahr(ergebnis, 'eigene Antwort entfernt sie, Fokus auf der Nachbarin', nachEigener.entfernt && nachEigener.fokusNachbar, nachEigener.fokus);
	z = await glockeZustand(seite);
	pruefe(ergebnis, 'Zähler nach 6b bis 6d', z && z.zaehlerText, '6');

	await seite.keyboard.press('Escape');
	await seite.waitForTimeout(400);

	// 7. Logik im Browser: Erfolg von OCS-Antworten, Link-Filter
	const logik = await seite.evaluate(() => {
		const N = OCA.Notifications;
		return {
			jsonFehler: N._ocsSucceeded({ ocs: { meta: { statuscode: 404 } } }),
			jsonOk: N._ocsSucceeded({ ocs: { meta: { statuscode: 100 } } }),
			xmlFehler: N._ocsSucceeded('<?xml version="1.0"?><ocs><meta><statuscode>404</statuscode></meta></ocs>'),
			xmlOk: N._ocsSucceeded('<ocs><meta><statuscode>100</statuscode></meta></ocs>'),
			ohneUmschlag: N._ocsSucceeded({}),
			js: N._isSafeUrl('javascript:alert(1)'),
			protokollrelativ: N._isSafeUrl('//fremd.example/x'),
			pfad: N._isSafeUrl('/index.php/apps/files/'),
			format: N._withJsonFormat('/ocs/v1.php/apps/files_sharing/api/v1/shares/pending/1?x=1'),
		};
	});
	pruefe(ergebnis, 'OCS-JSON 404 gilt als Fehler', logik.jsonFehler, false);
	pruefe(ergebnis, 'OCS-JSON 100 gilt als Erfolg', logik.jsonOk, true);
	pruefe(ergebnis, 'OCS-XML 404 gilt als Fehler', logik.xmlFehler, false);
	pruefe(ergebnis, 'OCS-XML 100 gilt als Erfolg', logik.xmlOk, true);
	pruefe(ergebnis, 'Antwort ohne OCS-Umschlag gilt als Erfolg', logik.ohneUmschlag, true);
	pruefe(ergebnis, 'javascript:-Link verworfen', logik.js, false);
	pruefe(ergebnis, 'protokollrelativer Link verworfen', logik.protokollrelativ, false);
	pruefe(ergebnis, 'Instanzpfad erlaubt', logik.pfad, true);
	pruefe(ergebnis, 'format=json wird angehängt', logik.format, '/ocs/v1.php/apps/files_sharing/api/v1/shares/pending/1?x=1&format=json');

	// 7b. Einstellungsseite: dort färbt "#body-settings.oco-shell
	// button.primary:hover" Knöpfe hell ein. Aktionsknöpfe der Glocke müssen
	// beim Überfahren lesbar bleiben. notifications:generate kennt keine
	// Aktionen - die Meldung wird deshalb im Browser gebaut.
	await seite.goto(BASIS + '/index.php/settings/personal', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#notifications-button', { timeout: 60000 });
	await seite.waitForFunction(() => OCA.Notifications && OCA.Notifications._loaded, null, { timeout: 30000 }).catch(() => {});
	const einstellungen = await seite.evaluate(() => {
		const N = OCA.Notifications;
		const probe = new N.Notif({
			notification_id: 999999, app: 'probe', user: 'admin', datetime: new Date().toISOString(),
			object_type: 'probe', object_id: '1', subject: 'Glockenprobe-Aktion', message: '', link: '', icon: '',
			actions: [
				{ label: 'Annehmen', link: '/index.php/probe', type: 'POST', primary: true },
				{ label: 'Ablehnen', link: '/index.php/probe', type: 'DELETE', primary: false },
			],
		});
		N.$wrapper.removeClass('hidden').prepend(probe.renderElement());
		return { bodyId: document.body.id, shell: document.body.classList.contains('oco-shell') };
	});
	await seite.click('#notifications-button');
	await seite.waitForTimeout(400);
	const hover = {};
	for (const [name, sel] of [['primär', '.notification[data-id="999999"] .notification-action-button.primary'], ['sekundär', '.notification[data-id="999999"] .notification-action-button:not(.primary)']]) {
		await seite.hover('#header ' + sel);
		await seite.waitForTimeout(150);
		hover[name] = await seite.evaluate((s) => {
			const st = getComputedStyle(document.querySelector('#header ' + s));
			return { vorn: st.color, hinten: st.backgroundColor };
		}, sel);
	}
	pruefe(ergebnis, 'Einstellungsseite trägt #body-settings.oco-shell', einstellungen.bodyId + '/' + einstellungen.shell, 'body-settings/true');
	for (const name of Object.keys(hover)) {
		const k = kontrast(hover[name].vorn, hover[name].hinten);
		pruefeWahr(ergebnis, 'Hover ' + name + ' auf Einstellungsseite mind. 4,5:1', k >= 4.5, k + ' (' + hover[name].vorn + ' auf ' + hover[name].hinten + ')');
	}
	await seite.keyboard.press('Escape');

	// 7c. Gastvorlage (Fehlerseite, angemeldet): app.js wird geladen, die Glocke
	// bleibt aber weg, wie in 0.7.3 - dort gibt es weder Kopfleiste noch Suche.
	// Eine unbekannte App-Adresse taugt nicht: sie leitet auf die Startseite um.
	// /f/<unbekannte Datei-ID> antwortet dagegen mit 404 in der Gastvorlage.
	const konsoleVor404 = konsole.length;
	const antwort = await seite.goto(BASIS + '/index.php/f/999999999', { waitUntil: 'load' });
	await seite.waitForTimeout(1500);
	// Die 404 der Seite selbst ist gewollt und landet als "Failed to load
	// resource" in der Konsole - nur diese eine Meldung fällt heraus.
	for (let i = konsole.length - 1; i >= konsoleVor404; i--) {
		if (/status of 404/.test(konsole[i])) {
			konsole.splice(i, 1);
			break;
		}
	}
	const gast = await seite.evaluate(() => ({
		skript: !!document.querySelector('script[src*="/notifications/js/app"]'),
		aktionen: !!document.getElementById('oco-header-actions'),
		suche: !!document.querySelector('form.searchbox'),
		glocke: !!document.querySelector('.notifications'),
	}));
	pruefeWahr(ergebnis, 'Fehlerseite (404) lädt app.js ohne Kopfleiste', (antwort && antwort.status() === 404) && gast.skript && !gast.aktionen && !gast.suche, 'HTTP ' + (antwort ? antwort.status() : '?') + ' ' + JSON.stringify(gast));
	pruefe(ergebnis, 'Fehlerseite ohne Glocke', gast.glocke, false);

	// 7d. Einstellungskarte: scheitert das Laden der Optionen, speichert die
	// Auswahl trotzdem per PATCH (vorher POST -> 405), und ein gescheitertes
	// Speichern stellt den alten Wert wieder her. Beide Anfragen werden im
	// Browser beantwortet, am Server ändert sich nichts.
	const OPTIONEN = '**/apps/notifications/settings/personal/notifications/options';
	let gespeichertMit = null;
	await seite.route(OPTIONEN, (r) => {
		if (r.request().method() === 'GET') {
			return r.fulfill({ status: 503, contentType: 'text/html', body: 'Wartung' });
		}
		gespeichertMit = r.request().method();
		return r.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
	});
	const konsoleVorOptionen = konsole.length;
	await seite.goto(BASIS + '/index.php/settings/personal?sectionid=notifications', { waitUntil: 'domcontentloaded' });
	// Seit notifications 1.0.1 eine Optionsgruppe (fieldset mit Optionsfeldern
	// name="email_sending_option") statt einer Auswahlliste.
	await seite.waitForFunction(() => {
		return !!document.querySelector('#email_sending_option input[name="email_sending_option"]:not([disabled])');
	}, null, { timeout: 30000 }).catch(() => {});
	const optionVorher = await seite.evaluate(() => {
		const s = document.querySelector('#email_sending_option input[name="email_sending_option"]:checked');
		return s ? s.value : null;
	});
	if (optionVorher !== null) {
		const andere = optionVorher === 'never' ? 'always' : 'never';
		// click statt check: Das Speichern scheitert hier gewollt, und die
		// Karte stellt den alten Wert her. check() prüft danach, ob das Feld
		// gewählt ist, und warf, sobald die Rücknahme schneller war.
		await seite.click('#email_sending_option input[name="email_sending_option"][value="' + andere + '"]');
		await seite.waitForTimeout(1500);
	}
	const optionNachher = await seite.evaluate(() => {
		const s = document.querySelector('#email_sending_option input[name="email_sending_option"]:checked');
		return s ? s.value : null;
	});
	await seite.unroute(OPTIONEN);
	// Die beiden gewollten Fehlantworten stehen als "Failed to load resource" in der Konsole.
	for (let i = konsole.length - 1; i >= konsoleVorOptionen; i--) {
		if (/status of (503|500)/.test(konsole[i])) {
			konsole.splice(i, 1);
		}
	}
	pruefeWahr(ergebnis, 'Einstellungskarte gefunden', optionVorher !== null);
	pruefe(ergebnis, 'Speichern nach gescheitertem Laden per PATCH', gespeichertMit, 'PATCH');
	pruefe(ergebnis, 'gescheitertes Speichern stellt den alten Wert her', optionNachher, optionVorher);

	// 8. Schmales Fenster
	await seite.setViewportSize({ width: 400, height: 860 });
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#notifications-button', { timeout: 60000 });
	await seite.waitForTimeout(2500);
	const mobil = await seite.evaluate(() => {
		const r = document.getElementById('notifications-button').getBoundingClientRect();
		return { breite: Math.round(r.width), hoehe: Math.round(r.height) };
	});
	pruefeWahr(ergebnis, 'Glocke mobil mind. 44 x 44', mobil.breite >= 44 && mobil.hoehe >= 44, mobil.breite + ' x ' + mobil.hoehe);
	await seite.click('#notifications-button');
	await seite.waitForTimeout(700);
	const mobilListe = await seite.evaluate(() => {
		const r = document.querySelector('#header .notification-container').getBoundingClientRect();
		const leiste = document.querySelector('.oco-tabbar');
		const lr = leiste && getComputedStyle(leiste).display !== 'none' ? leiste.getBoundingClientRect() : null;
		return { links: Math.round(r.left), rechts: Math.round(r.right), unten: Math.round(r.bottom), fenster: window.innerWidth, leisteOben: lr ? Math.round(lr.top) : null };
	});
	pruefeWahr(ergebnis, 'Liste mobil innerhalb des Fensters', mobilListe.links >= 0 && mobilListe.rechts <= mobilListe.fenster, JSON.stringify(mobilListe));
	// Die Reiterleiste liegt darüber (z-index 2800): was unter ihr endet, ist nicht erreichbar.
	pruefeWahr(ergebnis, 'Liste mobil endet über der Reiterleiste', mobilListe.leisteOben === null ? null : mobilListe.unten <= mobilListe.leisteOben, JSON.stringify(mobilListe));
	const mobilKnoepfe = await seite.evaluate(() => Array.from(document.querySelectorAll('#header .notification-delete')).map((k) => {
		const r = k.getBoundingClientRect();
		return Math.round(Math.min(r.width, r.height));
	}));
	pruefeWahr(ergebnis, 'Ausblenden mobil mind. 44 x 44', mobilKnoepfe.length > 0 && mobilKnoepfe.every((m) => m >= 44), JSON.stringify(mobilKnoepfe));
	await seite.screenshot({ path: path.join(BILDER, 'glocke-mobil.png') });

	// 9. Leerzustand: alle Meldungen über die Schnittstelle ausblenden
	await seite.setViewportSize({ width: 1440, height: 900 });
	await seite.evaluate(async () => {
		const ids = Object.keys(OCA.Notifications.notifications);
		for (const id of ids) {
			await $.ajax({ url: OC.linkToOCS('apps/notifications/api/v1', 2) + 'notifications/' + id + '?format=json', type: 'DELETE' });
		}
	});
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#notifications-button', { timeout: 60000 });
	await seite.waitForFunction(() => {
		const l = document.querySelector('#header .notifications-loading');
		return l && l.classList.contains('hidden');
	}, null, { timeout: 30000 }).catch(() => {});
	await seite.click('#notifications-button');
	await seite.waitForTimeout(600);
	const leer = await seite.evaluate(() => {
		const g = document.querySelector('#header .notifications');
		const sichtbar = (el) => !!el && getComputedStyle(el).display !== 'none';
		return {
			text: sichtbar(g.querySelector('.notifications-empty')) ? g.querySelector('.notifications-empty').textContent : null,
			zaehler: sichtbar(g.querySelector('.notifications-badge')),
			label: g.querySelector('.notifications-button').getAttribute('aria-label'),
			listeVersteckt: !sichtbar(g.querySelector('.notification-wrapper')),
		};
	});
	pruefe(ergebnis, 'Leertext', leer.text, 'Keine Benachrichtigungen');
	pruefe(ergebnis, 'Zähler im Leerzustand weg', leer.zaehler, false);
	pruefe(ergebnis, 'Name im Leerzustand', leer.label, 'Benachrichtigungen');
	pruefeWahr(ergebnis, 'leere Liste belegt keinen Platz', leer.listeVersteckt);
	await seite.screenshot({ path: path.join(BILDER, 'glocke-leer.png'), clip: { x: 900, y: 0, width: 540, height: 240 } });
	await seite.keyboard.press('Escape');

	// Ab hier werden Fehler absichtlich erzeugt; die Konsole zählt bis hierher.
	const konsoleBisHier = konsole.slice();

	// 10. Fehlerzustand: erster Abruf scheitert, "Erneut versuchen" holt nach.
	// Vorher blieb "Wird geladen" nach dem zweiten Versuch stehen, und der
	// Fokus fiel mit dem verschwindenden Knopf auf <body>.
	const ABRUF = '**/ocs/v2.php/apps/notifications/api/v1/notifications?format=json';
	await seite.route(ABRUF, (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#notifications-button', { timeout: 60000 });
	await seite.waitForFunction(() => {
		const e = document.querySelector('#header .notifications-error');
		return e && !e.classList.contains('hidden');
	}, null, { timeout: 30000 }).catch(() => {});
	await seite.click('#notifications-button');
	await seite.waitForTimeout(400);
	const fehler = await seite.evaluate(() => {
		const g = document.querySelector('#header .notifications');
		const sichtbar = (el) => !!el && getComputedStyle(el).display !== 'none';
		return {
			fehler: sichtbar(g.querySelector('.notifications-error')),
			laden: sichtbar(g.querySelector('.notifications-loading')),
			knopf: sichtbar(g.querySelector('.notifications-retry')),
		};
	});
	pruefeWahr(ergebnis, 'Fehlertext mit Knopf sichtbar, Laden weg', fehler.fehler && fehler.knopf && !fehler.laden, JSON.stringify(fehler));

	// 10a. Automatischer Nachholversuch (Zeitgeber) gelingt, während der Fokus
	// auf "Erneut versuchen" steht: der Knopf verschwindet, der Fokus darf
	// nicht auf <body> fallen, und das Ergebnis wird angesagt.
	await seite.unroute(ABRUF);
	await seite.focus('#header .notifications-retry');
	const automatisch = await seite.evaluate(async () => {
		const status = document.querySelector('#header .notifications-status');
		status.textContent = '';
		OCA.Notifications.backgroundFetch();
		for (let i = 0; i < 100 && status.textContent === ''; i++) {
			await new Promise((f) => setTimeout(f, 100));
		}
		const a = document.activeElement;
		return {
			fokusUeberschrift: !!(a && a.classList.contains('notifications-heading')),
			fokus: a ? (a.className || a.tagName) : null,
			fehler: !document.querySelector('#header .notifications-error').classList.contains('hidden'),
			status: status.textContent,
		};
	});
	pruefeWahr(ergebnis, 'automatischer Nachholversuch: Fokus auf der Überschrift', automatisch.fokusUeberschrift, automatisch.fokus);
	pruefe(ergebnis, 'automatischer Nachholversuch: Fehler weg', automatisch.fehler, false);
	pruefe(ergebnis, 'automatischer Nachholversuch wird angesagt', automatisch.status, 'Keine Benachrichtigungen');

	// 10b. Derselbe Fehler, jetzt per Klick auf "Erneut versuchen".
	await seite.route(ABRUF, (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#notifications-button', { timeout: 60000 });
	await seite.waitForFunction(() => {
		const e = document.querySelector('#header .notifications-error');
		return e && !e.classList.contains('hidden');
	}, null, { timeout: 30000 }).catch(() => {});
	await seite.click('#notifications-button');
	await seite.waitForTimeout(400);
	await seite.unroute(ABRUF);
	await seite.focus('#header .notifications-retry');
	await seite.keyboard.press('Enter');
	await seite.waitForFunction(() => {
		const s = document.querySelector('#header .notifications-status');
		return s && s.textContent !== '';
	}, null, { timeout: 30000 }).catch(() => {});
	const erneut = await seite.evaluate(() => {
		const g = document.querySelector('#header .notifications');
		const sichtbar = (el) => !!el && getComputedStyle(el).display !== 'none';
		const a = document.activeElement;
		return {
			fokusUeberschrift: !!(a && a.classList.contains('notifications-heading')),
			laden: sichtbar(g.querySelector('.notifications-loading')),
			fehler: sichtbar(g.querySelector('.notifications-error')),
			leer: sichtbar(g.querySelector('.notifications-empty')),
			status: g.querySelector('.notifications-status').textContent,
			// Innenring: ein Außenring läge außerhalb des Rollbereichs und würde abgeschnitten.
			ringAbstand: a ? getComputedStyle(a).outlineOffset : null,
			ringBreite: a ? getComputedStyle(a).outlineWidth : null,
		};
	});
	pruefeWahr(ergebnis, 'Fokusring der Überschrift liegt innen', erneut.ringAbstand !== null && parseFloat(erneut.ringAbstand) <= 0 && parseFloat(erneut.ringBreite) >= 2, erneut.ringAbstand + ' / ' + erneut.ringBreite);
	pruefeWahr(ergebnis, 'nach "Erneut versuchen" Fokus auf der Überschrift', erneut.fokusUeberschrift);
	pruefeWahr(ergebnis, 'nach "Erneut versuchen" weder Laden noch Fehler', !erneut.laden && !erneut.fehler && erneut.leer, JSON.stringify(erneut));
	pruefe(ergebnis, 'Ergebnis von "Erneut versuchen" wird angesagt', erneut.status, 'Keine Benachrichtigungen');

	// 11. 401 im Hintergrund: Abruf hört auf und der Kern bekommt den Fehler
	// (Anmeldedialog), statt dass die Glocke still verstummt.
	await seite.route(ABRUF, (r) => r.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
	const abgemeldet = await seite.evaluate(async () => {
		const N = OCA.Notifications;
		let gemeldet = null;
		const original = OC._processAjaxError;
		OC._processAjaxError = function(xhr) {
			gemeldet = xhr ? xhr.status : 'ohne xhr';
		};
		N.backgroundFetch();
		for (let i = 0; i < 50 && gemeldet === null; i++) {
			await new Promise((f) => setTimeout(f, 100));
		}
		OC._processAjaxError = original;
		return { gemeldet: gemeldet, gestoppt: N._timer === null };
	});
	await seite.unroute(ABRUF);
	pruefe(ergebnis, '401 geht an OC._processAjaxError', abgemeldet.gemeldet, 401);
	pruefeWahr(ergebnis, '401 beendet den Abruf', abgemeldet.gestoppt);

	// 12. Browser-Benachrichtigungen: nur für unsichtbare Tabs, mehrere neue als
	// eine Sammelmeldung; ohne Erlaubnis fragt ein unsichtbarer Tab gar nicht ab.
	// Notification und document.hidden sind im Browser ersetzt.
	await seite.evaluate(() => {
		window.__webMeldungen = [];
		const Attrappe = function(titel) {
			window.__webMeldungen.push(titel);
			this.close = function() {};
		};
		Attrappe.permission = 'granted';
		window.Notification = Attrappe;
		Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
		// Dieser Tab war eben noch sichtbar und hat das in den Tab-Speicher
		// geschrieben - wie beim echten Wechsel in den Hintergrund vergessen.
		OCA.Notifications._vergissSichtbar();
		OCA.Notifications._tabSpeicher('gemeldet', '[]');
	});
	helfer('erzeugen Glockenprobe-Web-1');
	helfer('erzeugen Glockenprobe-Web-2');
	const unsichtbar = await seite.evaluate(async () => {
		const N = OCA.Notifications;
		N._lastFetch = 0;
		N.backgroundFetch();
		for (let i = 0; i < 100 && window.__webMeldungen.length === 0; i++) {
			await new Promise((f) => setTimeout(f, 100));
		}
		await new Promise((f) => setTimeout(f, 500));
		return window.__webMeldungen.slice();
	});
	pruefe(ergebnis, 'unsichtbarer Tab: eine Sammelmeldung für zwei neue', JSON.stringify(unsichtbar), JSON.stringify(['Neue Benachrichtigungen: 2']));
	const ohneErlaubnis = await seite.evaluate(async () => {
		const N = OCA.Notifications;
		window.Notification.permission = 'default';
		N._lastFetch = 0;
		N.backgroundFetch();
		await new Promise((f) => setTimeout(f, 800));
		return N._lastFetch;
	});
	pruefe(ergebnis, 'unsichtbarer Tab ohne Erlaubnis fragt nicht ab', ohneErlaubnis, 0);

	// Ein anderer unsichtbarer Tab hat Web-1 schon gemeldet: dieser Tab sieht
	// Web-1 als neu (hier aus seiner Liste genommen) und meldet sie nicht erneut.
	const schonGemeldet = await seite.evaluate(async () => {
		const N = OCA.Notifications;
		window.Notification.permission = 'granted';
		const id = Object.keys(N.notifications).find((k) => N.notifications[k].getSubject() === 'Glockenprobe-Web-1');
		delete N.notifications[id];
		N._findElement(id).remove();
		N._lastFetch = 0;
		N.backgroundFetch();
		for (let i = 0; i < 100 && !N.notifications[id]; i++) {
			await new Promise((f) => setTimeout(f, 100));
		}
		await new Promise((f) => setTimeout(f, 300));
		return { wiederInListe: !!N.notifications[id], webMeldungen: window.__webMeldungen.length };
	});
	pruefeWahr(ergebnis, 'schon gemeldete Meldung wird nicht erneut als Browser-Benachrichtigung gezeigt', schonGemeldet.wiederInListe && schonGemeldet.webMeldungen === 1, JSON.stringify(schonGemeldet));

	// Ein anderer Tab ist sichtbar (frischer Eintrag im Tab-Speicher): der
	// unsichtbare Tab zeigt keine Browser-Benachrichtigung.
	helfer('erzeugen Glockenprobe-Web-X');
	const andererSichtbar = await seite.evaluate(async () => {
		const N = OCA.Notifications;
		N._tabSpeicher('sichtbar', String(Date.now()));
		N._lastFetch = 0;
		N.backgroundFetch();
		const da = () => Object.keys(N.notifications).some((k) => N.notifications[k].getSubject() === 'Glockenprobe-Web-X');
		for (let i = 0; i < 100 && !da(); i++) {
			await new Promise((f) => setTimeout(f, 100));
		}
		await new Promise((f) => setTimeout(f, 300));
		return { neuInListe: da(), webMeldungen: window.__webMeldungen.length };
	});
	pruefeWahr(ergebnis, 'anderer Tab sichtbar: keine Browser-Benachrichtigung', andererSichtbar.neuInListe && andererSichtbar.webMeldungen === 1, JSON.stringify(andererSichtbar));

	helfer('erzeugen Glockenprobe-Web-3');
	const sichtbar = await seite.evaluate(async () => {
		const N = OCA.Notifications;
		delete document.hidden;
		window.Notification.permission = 'granted';
		const status = document.querySelector('#header .notifications-status');
		N.backgroundFetch();
		for (let i = 0; i < 100 && status.textContent.indexOf('Glockenprobe-Web-3') === -1; i++) {
			await new Promise((f) => setTimeout(f, 100));
		}
		return { webMeldungen: window.__webMeldungen.length, status: status.textContent, hidden: document.hidden };
	});
	pruefeWahr(ergebnis, 'sichtbarer Tab: Ansage statt Browser-Benachrichtigung', sichtbar.hidden === false && sichtbar.webMeldungen === 1 && sichtbar.status.indexOf('Glockenprobe-Web-3') !== -1, JSON.stringify(sichtbar));

	// Aufräumen: keine Probe-Meldungen für andere Prüfskripte liegen lassen.
	await seite.evaluate(async () => {
		for (const id of Object.keys(OCA.Notifications.notifications)) {
			await $.ajax({ url: OC.linkToOCS('apps/notifications/api/v1', 2) + 'notifications/' + id + '?format=json', type: 'DELETE' });
		}
	});

	pruefe(ergebnis, 'keine Konsolenfehler', konsoleBisHier.length, 0, konsoleBisHier.join(' | '));

	await browser.close();
	process.exit(bericht(ergebnis, 'Glocke (notifications 1.0.0)') === 0 ? 0 : 1);
})().catch((e) => {
	console.error(e);
	process.exit(1);
});
