/**
 * Prüft die Symbole der Einstellungsnavigation und die Benutzerverwaltung.
 *
 * Drei Punkte:
 *   [1] Der aktive Eintrag der Unternavigation behält sein Symbol.
 *   [2] #app-content der Benutzerverwaltung läuft nicht waagerecht über.
 *   [3] #app-content der Benutzerverwaltung ist eine weiße Karte.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
'use strict';
const { chromium } = require('playwright');
const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const PASSWORT = process.env.OC_PASSWORD || 'Redesign-2026!';
const BREITE = parseInt(process.env.OC_VIEWPORT || '1440', 10);

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: BREITE, height: 1000 } });
	seite.setDefaultTimeout(180000);
	seite.setDefaultNavigationTimeout(180000);

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', 'admin');
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');
	if (/\/login/.test(seite.url())) {
		console.log('NICHT ANGEMELDET: ' + seite.url());
		await browser.close();
		process.exit(2);
	}

	// --- [1] Symbole der Unternavigation ---------------------------------
	for (const bereich of ['personal', 'admin']) {
	await seite.goto(BASIS + '/index.php/settings/' + bereich, { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#app-navigation li > a', { timeout: 180000 });
	await seite.waitForTimeout(1200);

	const nav = await seite.evaluate(() => {
		const bodyId = document.body.id;
		const eintraege = [...document.querySelectorAll('#app-navigation li > a')].map((a) => {
			const li = a.parentElement;
			const s = getComputedStyle(a);
			const vor = getComputedStyle(a, '::before');
			const bild = a.querySelector('img');
			return {
				text: a.textContent.trim().slice(0, 24),
				aktiv: a.classList.contains('active') || li.classList.contains('active'),
				klassen: a.className.trim(),
				inlineStil: a.getAttribute('style') || '',
				bgImage: s.backgroundImage,
				bgColor: s.backgroundColor,
				bgSize: s.backgroundSize,
				paddingLeft: s.paddingLeft,
				vorBild: vor.backgroundImage,
				vorInhalt: vor.content,
				imgSrc: bild ? bild.getAttribute('src') : null
			};
		});
		return { bodyId, eintraege, navKlassen: document.getElementById('app-navigation').className };
	});
	console.log('=== [1] Einstellungsnavigation (' + bereich + ') ===');
	console.log('body.id = ' + nav.bodyId + ' | #app-navigation.class = "' + nav.navKlassen + '"');
	nav.eintraege.forEach((e) => {
		const hatSymbol = (e.bgImage && e.bgImage !== 'none') || (e.vorBild && e.vorBild !== 'none') || !!e.imgSrc;
		console.log((e.aktiv ? 'AKTIV  ' : '       ') + e.text.padEnd(24)
			+ (hatSymbol ? 'SYMBOL ja ' : 'SYMBOL NEIN')
			+ ' | bg-image=' + String(e.bgImage).slice(0, 46)
			+ ' | ::before bg=' + String(e.vorBild).slice(0, 30)
			+ ' | img=' + (e.imgSrc || '-')
			+ ' | bgColor=' + e.bgColor
			+ ' | padL=' + e.paddingLeft);
	});
	const aktive = nav.eintraege.filter((e) => e.aktiv);
	const aktivMitSymbol = aktive.filter((e) => (e.bgImage && e.bgImage !== 'none') || (e.vorBild && e.vorBild !== 'none') || !!e.imgSrc);
	const inaktive = nav.eintraege.filter((e) => !e.aktiv && !e.klassen.includes('divider'));
	const inaktivMitSymbol = inaktive.filter((e) => (e.bgImage && e.bgImage !== 'none') || (e.vorBild && e.vorBild !== 'none') || !!e.imgSrc);
	console.log('-> aktive Einträge: ' + aktive.length + ', davon mit Symbol: ' + aktivMitSymbol.length);
	console.log('-> inaktive Einträge: ' + inaktive.length + ', davon mit Symbol: ' + inaktivMitSymbol.length);

	// Ein Verweis auf eine fehlende Datei sieht am Bildschirm genauso aus wie
	// gar kein Symbol - deshalb wird jede Symboladresse auch abgerufen.
	for (const e of nav.eintraege) {
		const treffer = /url\("([^"]+)"\)/.exec(e.bgImage || '');
		if (!treffer) { continue; }
		const antwort = await seite.request.get(treffer[1]);
		if (antwort.status() !== 200) {
			console.log('   SYMBOL NICHT LADBAR (' + antwort.status() + '): ' + e.text + ' -> ' + treffer[1]);
		}
	}

	// Der Zeigerzustand: eine hover-Regel mit der Kurzform background wuerde
	// hier das Symbol loeschen.
	const aktiverAnker = await seite.$('#app-navigation li.active > a, #app-navigation li > a.active');
	if (aktiverAnker) {
		await aktiverAnker.hover();
		await seite.waitForTimeout(400);
		const beiZeiger = await aktiverAnker.evaluate((a) => {
			const s2 = getComputedStyle(a);
			return { bg: s2.backgroundImage, farbe: s2.backgroundColor };
		});
		console.log('-> aktiv unter dem Zeiger: bg-image=' + String(beiZeiger.bg).slice(0, 46)
			+ ' | bgColor=' + beiZeiger.farbe);
	}
	}

	// --- [2]/[3] Benutzerverwaltung --------------------------------------
	await seite.goto(BASIS + '/index.php/settings/users', { waitUntil: 'domcontentloaded' });
	// Die erste Zeile der Tabelle ist die verborgene Vorlage - gewartet wird
	// deshalb auf die zweite, also auf eine echte Benutzerzeile.
	await seite.waitForSelector('#userlist tbody tr:nth-child(2)', { timeout: 180000 });
	await seite.waitForTimeout(1500);

	const nutzer = await seite.evaluate(() => {
		const c = document.getElementById('app-content');
		const s = getComputedStyle(c);
		const tab = document.getElementById('userlist');
		const kopf = tab ? [...tab.querySelectorAll('thead th')].map((th) => {
			const cs = getComputedStyle(th);
			return {
				id: th.id || th.className.trim().slice(0, 20) || '(ohne)',
				breite: Math.round(th.getBoundingClientRect().width),
				cssBreite: cs.width,
				minBreite: cs.minWidth,
				sichtbar: cs.display !== 'none'
			};
		}) : [];
		// Was ist im Inhalt breiter als der Inhalt selbst?
		const taeter = [...c.querySelectorAll('*')].filter((e) => {
			const r = e.getBoundingClientRect();
			return r.width > c.clientWidth + 2 && e.offsetParent !== null;
		}).slice(0, 12).map((e) => (e.tagName + '#' + (e.id || '') + '.' + String(e.className).trim().split(/\s+/)[0])
			+ ' b=' + Math.round(e.getBoundingClientRect().width)
			+ ' sw=' + e.scrollWidth);
		return {
			scrollWidth: c.scrollWidth,
			clientWidth: c.clientWidth,
			ueberlauf: c.scrollWidth - c.clientWidth,
			bg: s.backgroundColor,
			radius: s.borderRadius,
			border: s.borderTopWidth + ' ' + s.borderTopStyle + ' ' + s.borderTopColor,
			padding: s.padding,
			tabBreite: tab ? Math.round(tab.getBoundingClientRect().width) : null,
			tabScroll: tab ? tab.scrollWidth : null,
			tabLayout: tab ? getComputedStyle(tab).tableLayout : null,
			tabMinWidth: tab ? getComputedStyle(tab).minWidth : null,
			spalten: kopf,
			zeilen: document.querySelectorAll('#userlist tbody tr').length - 1,
			seiteUeber: document.documentElement.scrollWidth - document.documentElement.clientWidth,
			taeter
		};
	});
	console.log('\n=== [2]/[3] Benutzerverwaltung ===');
	console.log('#app-content  scrollWidth=' + nutzer.scrollWidth + ' clientWidth=' + nutzer.clientWidth
		+ '  ÜBERLAUF=' + nutzer.ueberlauf + 'px');
	console.log('#app-content  background=' + nutzer.bg + '  radius=' + nutzer.radius
		+ '  border=' + nutzer.border + '  padding=' + nutzer.padding);
	console.log('#userlist     breite=' + nutzer.tabBreite + ' scrollWidth=' + nutzer.tabScroll
		+ ' table-layout=' + nutzer.tabLayout + ' min-width=' + nutzer.tabMinWidth
		+ ' | Zeilen=' + nutzer.zeilen);
	console.log('Spalten (' + nutzer.spalten.length + '):');
	nutzer.spalten.forEach((sp) => console.log('   ' + sp.id.padEnd(22) + 'ist=' + String(sp.breite).padStart(5)
		+ '  css-width=' + String(sp.cssBreite).padEnd(9) + ' min-width=' + String(sp.minBreite).padEnd(9)
		+ (sp.sichtbar ? '' : ' [ausgeblendet]')));
	console.log('breiter als der Inhalt: ' + (nutzer.taeter.length ? nutzer.taeter.join('\n                        ') : '(nichts)'));
	console.log('Seite waagerecht über: ' + nutzer.seiteUeber + 'px');

	await seite.screenshot({ path: 'tests/visual/bilder/einst-nav-benutzer.png', fullPage: false });
	await browser.close();
})();
