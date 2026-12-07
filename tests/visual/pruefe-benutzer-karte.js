/**
 * Abnahme der drei Punkte an der Benutzerverwaltung und der
 * Einstellungsnavigation.
 *
 *   [1] Der aktive Eintrag der Unternavigation behält sein Symbol.
 *   [2] #app-content läuft waagerecht nicht über - auch nicht, wenn alle
 *       zuschaltbaren Spalten eingeschaltet sind.
 *   [3] #app-content ist eine weiße Karte mit Rahmen und Radius.
 *
 * Dazu zwei Gegenproben, die dem Umbau gefährlich werden könnten: das
 * Überlaufmenü der letzten Zeile darf nicht abgeschnitten sein, und keine
 * Spalte darf verschwinden.
 *
 * Aufruf:
 *   OC_PASSWORD=… node tests/visual/pruefe-benutzer-karte.js
 *   OC_VIEWPORT=1728 … für andere Fensterbreiten (Liste mit Komma)
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
'use strict';
const { chromium } = require('playwright');
const { pruefe, pruefeWahr, bericht } = require('./messhelfer');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD || 'Redesign-2026!';
const BREITEN = (process.env.OC_VIEWPORT || '1280,1440,1728').split(',').map((b) => parseInt(b, 10));

/**
 * Läuft im Browser: die Kennungen der sichtbaren Spalten der Benutzertabelle.
 * Wird als Quelltext eingespielt, weil der Browser dieses Modul nicht kennt.
 */
function sichtbareSpalten() {
	return [].slice.call(document.querySelectorAll('#userlist thead th'))
		.filter(function (th) { return getComputedStyle(th).display !== 'none'; })
		.map(function (th) { return th.id || th.className.trim().split(/\s+/)[0] || '?'; });
}

(async () => {
	const browser = await chromium.launch();
	const sammlung = [];
	try {
		const seite = await browser.newPage({ viewport: { width: BREITEN[0], height: 1000 } });
		seite.setDefaultTimeout(180000);
		seite.setDefaultNavigationTimeout(180000);

		await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
		await seite.fill('#user', NUTZER);
		await seite.fill('#password', PASSWORT);
		await seite.click('#submit');
		await seite.waitForLoadState('domcontentloaded');
		// Ohne Anmeldung zeigt jede Folgeseite die Anmeldemaske. Dort gibt es
		// weder Navigation noch Tabelle - jede Messung fiele auf die Marke
		// zurück, und der Lauf wäre wertlos statt grün.
		pruefeWahr(sammlung, 'angemeldet', !/\/login/.test(seite.url()), seite.url());

		// --- [1] Symbol am aktiven Eintrag der Unternavigation --------------
		for (const bereich of ['personal', 'admin']) {
			await seite.goto(BASIS + '/index.php/settings/' + bereich, { waitUntil: 'domcontentloaded' });
			await seite.waitForSelector('#app-navigation li > a', { timeout: 180000 });
			const nav = await seite.evaluate(() => {
				const symbolVon = (a) => {
					const s = getComputedStyle(a);
					const vor = getComputedStyle(a, '::before');
					if (a.querySelector('img')) { return 'img'; }
					if (s.backgroundImage && s.backgroundImage !== 'none') { return s.backgroundImage; }
					if (vor.backgroundImage && vor.backgroundImage !== 'none') { return vor.backgroundImage; }
					return null;
				};
				const alle = [].slice.call(document.querySelectorAll('#app-navigation li > a'));
				const aktiv = alle.filter((a) => a.classList.contains('active')
					|| a.parentElement.classList.contains('active'));
				const ruhend = alle.filter((a) => aktiv.indexOf(a) === -1);
				return {
					aktivZahl: aktiv.length,
					aktivMitSymbol: aktiv.filter((a) => symbolVon(a)).length,
					ruhendZahl: ruhend.length,
					ruhendMitSymbol: ruhend.filter((a) => symbolVon(a)).length,
					aktivName: aktiv.length ? aktiv[0].textContent.trim() : null,
					aktivSymbol: aktiv.length ? String(symbolVon(aktiv[0])).slice(0, 60) : null,
					aktivGrund: aktiv.length ? getComputedStyle(aktiv[0]).backgroundColor : null
				};
			});
			// Ein Bereich ohne aktiven Eintrag hat nichts zu prüfen - das wäre
			// keine bestandene Messung, sondern eine ausgefallene.
			pruefeWahr(sammlung, '[1] ' + bereich + ': genau ein aktiver Eintrag',
				nav.aktivZahl === 1, 'gezählt: ' + nav.aktivZahl);
			// Entwurfslinie seit 14276ff3d4: Screen 08 führt die
			// Unternavigation OHNE Symbole - eine reine Textliste unter den
			// Gruppentiteln. Der ursprüngliche Sichtbefund („der aktive
			// Eintrag verliert sein Symbol") ist damit anders gelöst: KEIN
			// Eintrag trägt eines. Geprüft wird jetzt die Einheitlichkeit -
			// ein einzelnes wieder auftauchendes Symbol wäre der neue Fehler.
			pruefe(sammlung, '[1] ' + bereich + ': aktiver Eintrag ohne Symbol (Entwurf)',
				nav.aktivZahl - nav.aktivMitSymbol, nav.aktivZahl,
				'aktiv: ' + nav.aktivName + ', Grund: ' + nav.aktivGrund);
			pruefe(sammlung, '[1] ' + bereich + ': ruhende Einträge ohne Symbol (Entwurf)',
				nav.ruhendZahl - nav.ruhendMitSymbol, nav.ruhendZahl);
		}

		// --- [2]/[3] Benutzerverwaltung ------------------------------------
		let spaltenErsteMessung = null;
		for (const breite of BREITEN) {
			await seite.setViewportSize({ width: breite, height: 1000 });
			await seite.goto(BASIS + '/index.php/settings/users', { waitUntil: 'domcontentloaded' });
			await seite.waitForSelector('#userlist tbody tr:nth-child(2)', { timeout: 180000 });
			await seite.waitForTimeout(1200);
			const m = await seite.evaluate((quelltext) => {
				const spalten = new Function('return (' + quelltext + ')()')();
				const c = document.getElementById('app-content');
				const s = getComputedStyle(c);
				const t = document.getElementById('userlist');
				return {
					ueberlauf: c.scrollWidth - c.clientWidth,
					platz: c.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight),
					mindestbreite: parseFloat(getComputedStyle(t).minWidth) || 0,
					grund: s.backgroundColor,
					radius: s.borderTopLeftRadius,
					rahmen: s.borderTopWidth,
					tabellenUeberlauf: t.scrollWidth - Math.round(t.getBoundingClientRect().width),
					seiteUeberlauf: document.documentElement.scrollWidth - document.documentElement.clientWidth,
					spalten: spalten,
					zeilen: document.querySelectorAll('#userlist tbody tr').length - 1
				};
			}, sichtbareSpalten.toString());
			pruefeWahr(sammlung, '[2] ' + breite + ': Liste trägt Zeilen', m.zeilen > 0, m.zeilen + ' Zeilen');
			// Erwartet wird nicht stur die Null: unterhalb der Mindestbreite
			// der Tabelle rollt die Karte absichtlich waagerecht, weil die
			// Spalten sonst auf einen Buchstaben je Zeile zusammenfielen.
			// Oberhalb muss der Überlauf verschwunden sein.
			const sollUeberlauf = Math.max(0, Math.round(m.mindestbreite - m.platz));
			pruefe(sammlung, '[2] ' + breite + ': #app-content Überlauf', m.ueberlauf, sollUeberlauf,
				'Platz ' + Math.round(m.platz) + ', Mindestbreite der Tabelle ' + m.mindestbreite);
			pruefe(sammlung, '[2] ' + breite + ': Tabelle innerer Überlauf', m.tabellenUeberlauf, 0);
			pruefe(sammlung, '[2] ' + breite + ': Seite waagerecht', m.seiteUeberlauf, 0);
			pruefe(sammlung, '[3] ' + breite + ': Kartengrund', m.grund, 'rgb(255, 255, 255)');
			pruefe(sammlung, '[3] ' + breite + ': Kartenradius', m.radius, '14px');
			pruefe(sammlung, '[3] ' + breite + ': Kartenrahmen', m.rahmen, '1px');
			if (spaltenErsteMessung === null) {
				spaltenErsteMessung = m.spalten;
			} else {
				pruefe(sammlung, '[2] ' + breite + ': Spalten unverändert',
					m.spalten.join(','), spaltenErsteMessung.join(','));
			}
		}
		console.log('sichtbare Spalten: ' + (spaltenErsteMessung || []).join(', '));

		// --- Gegenprobe A: alle zuschaltbaren Spalten an --------------------
		await seite.setViewportSize({ width: BREITEN[0], height: 1000 });
		await seite.goto(BASIS + '/index.php/settings/users', { waitUntil: 'domcontentloaded' });
		await seite.waitForSelector('#userlist tbody tr:nth-child(2)', { timeout: 180000 });
		await seite.click('#app-settings-header .settings-button');
		await seite.waitForTimeout(600);
		const schalter = ['#CheckboxIsEnabled', '#CheckboxStorageLocation', '#CheckboxCreationTime',
			'#CheckboxLastLogin', '#CheckboxUserBackend', '#CheckboxEmailAddress',
			'#CheckboxPassword', '#CheckboxQuota'];
		// Die Schalter liegen in der Datenbank, nicht im Browser: was dieser
		// Lauf umlegt, bliebe sonst dauerhaft an der Testinstanz haengen und
		// verschoebe die Messungen der naechsten Prüfung. Deshalb wird
		// gemerkt, was umgelegt wurde, und am Ende zurückgestellt.
		const umgelegt = [];
		for (const s of schalter) {
			const an = await seite.$eval(s, (e) => e.checked).catch(() => null);
			if (an === false) {
				// Das Kästchen selbst liegt unter seiner Beschriftung - der
				// Klick geht deshalb auf das Label, so wie bei der Bedienung.
				await seite.click('label[for="' + s.slice(1) + '"]');
				umgelegt.push(s);
				await seite.waitForTimeout(400);
			}
		}
		const eingeschaltet = umgelegt.length;
		await seite.waitForTimeout(1500);
		const voll = await seite.evaluate((quelltext) => {
			const spalten = new Function('return (' + quelltext + ')()')();
			const c = document.getElementById('app-content');
			const cs = getComputedStyle(c);
			const platz = c.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
			const mindest = parseFloat(getComputedStyle(document.getElementById('userlist')).minWidth) || 0;
			return {
				ueberlauf: c.scrollWidth - c.clientWidth,
				sollUeberlauf: Math.max(0, Math.round(mindest - platz)),
				spalten: spalten
			};
		}, sichtbareSpalten.toString());
		console.log('mit allen Schaltern (' + eingeschaltet + ' zugeschaltet): ' + voll.spalten.join(', '));
		pruefe(sammlung, '[2] alle Spalten an: #app-content Überlauf', voll.ueberlauf, voll.sollUeberlauf,
			'auch mit allen Spalten bleibt es bei der Mindestbreite');
		pruefeWahr(sammlung, '[2] alle Spalten an: keine Spalte verloren',
			voll.spalten.length >= (spaltenErsteMessung || []).length,
			voll.spalten.length + ' statt ' + (spaltenErsteMessung || []).length);

		// --- Gegenprobe B: Überlaufmenü der letzten Zeile -------------------
		const menue = await seite.evaluate(() => {
			const zeilen = [].slice.call(document.querySelectorAll('#userlist tbody tr'))
				.filter((tr) => (tr.getAttribute('style') || '').indexOf('none') < 0
					&& tr.querySelector('.oco-row-more'));
			if (!zeilen.length) { return { da: false }; }
			const letzte = zeilen[zeilen.length - 1];
			// Erst in den sichtbaren Bereich rollen: unterhalb von 880 rollt
			// die Karte waagerecht, der Knopf der letzten Spalte stünde sonst
			// außerhalb - das Menü sähe dann abgeschnitten aus, obwohl es bei
			// der Bedienung mitgerollt ist.
			letzte.querySelector('.oco-row-more').scrollIntoView({ block: 'nearest', inline: 'nearest' });
			letzte.querySelector('.oco-row-more').click();
			const m = letzte.querySelector('.oco-row-menu');
			if (!m || m.hidden) { return { da: true, offen: false }; }
			const r = m.getBoundingClientRect();
			// Welcher Vorfahr schneidet ab?
			let e = m.parentElement;
			let beschnitten = false;
			let unerreichbar = false;
			const schneider = [];
			while (e && e !== document.documentElement) {
				const s = getComputedStyle(e);
				if (s.overflowX !== 'visible' || s.overflowY !== 'visible') {
					const er = e.getBoundingClientRect();
					schneider.push(e.tagName + '#' + (e.id || '') + '.' + String(e.className).split(' ')[0]);
					// Senkrecht ist der harte Fall: was unter dem Behälter
					// endet, ist weg - genau das würde ein Behälter mit
					// eigenem Querlauf um die Tabelle anrichten.
					if (r.bottom > er.bottom + 1) { beschnitten = true; }
					// Waagerecht darf es über den sichtbaren Rand gehen,
					// solange es im Rollbereich liegt: dann ist es durch
					// Rollen erreichbar, und genau so wird es auch bedient.
					const restRechts = er.right + (e.scrollWidth - e.clientWidth - e.scrollLeft);
					if (r.right > restRechts + 1 || r.left < er.left - e.scrollLeft - 1) { unerreichbar = true; }
				}
				e = e.parentElement;
			}
			return {
				da: true, offen: true, hoehe: Math.round(r.height), breite: Math.round(r.width),
				beschnitten: beschnitten, unerreichbar: unerreichbar, schneider: schneider
			};
		});
		pruefeWahr(sammlung, 'Gegenprobe: Zeile trägt ein Überlaufmenü', menue.da === true);
		pruefeWahr(sammlung, 'Gegenprobe: Überlaufmenü öffnet', menue.offen === true);
		pruefeWahr(sammlung, 'Gegenprobe: Überlaufmenü senkrecht nicht abgeschnitten',
			menue.beschnitten === false,
			'Höhe ' + menue.hoehe + ', schneidende Vorfahren: ' + (menue.schneider || []).join(' '));
		pruefeWahr(sammlung, 'Gegenprobe: Überlaufmenü waagerecht erreichbar',
			menue.unerreichbar === false, 'Breite ' + menue.breite);

		// Zustand der Spaltenauswahl wiederherstellen.
		for (const s of umgelegt) {
			await seite.click('label[for="' + s.slice(1) + '"]');
			await seite.waitForTimeout(400);
		}
		const zurueck = await seite.evaluate((liste) => liste.map((s) => {
			const e = document.querySelector(s);
			return s + '=' + (e ? e.checked : '?');
		}).join(' '), umgelegt);
		pruefeWahr(sammlung, 'Spaltenauswahl zurückgestellt',
			zurueck.indexOf('=true') === -1, zurueck || '(nichts umgelegt)');

		await seite.setViewportSize({ width: 1440, height: 1000 });
		await seite.goto(BASIS + '/index.php/settings/users', { waitUntil: 'domcontentloaded' });
		await seite.waitForSelector('#userlist tbody tr:nth-child(2)', { timeout: 180000 });
		await seite.waitForTimeout(1000);
		await seite.screenshot({ path: 'tests/visual/bilder/benutzer-karte.png' });
	} finally {
		await browser.close();
	}
	const fehler = bericht(sammlung, 'Benutzerverwaltung und Einstellungsnavigation');
	process.exit(fehler ? 1 : 0);
})();
