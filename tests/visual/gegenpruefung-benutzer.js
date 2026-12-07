'use strict';
/**
 * Gegenprüfung der Sichtrunde 4 an der Benutzerverwaltung (Befunde [8]–[14]).
 *
 * Misst die acht zugesagten Punkte einzeln in Zahlen — erst im jetzigen
 * Zustand („nachher"), danach noch einmal, nachdem die neuen Regeln per
 * CSSOM wieder aus dem geladenen Blatt entfernt wurden („vorher"). Der
 * Rückbau geschieht nur im Browserfenster; keine Datei wird angefasst.
 *
 * Aufruf: OC_PASSWORD=… node tests/visual/gegenpruefung-benutzer.js
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;
const BREITE = parseInt(process.env.OC_VIEWPORT || '1440', 10);

if (!PASSWORT) { console.error('OC_PASSWORD fehlt.'); process.exit(2); }

/* Wird im Browser ausgeführt: alle acht Punkte in einem Durchgang. */
function messen() {
	const rund = (z) => Math.round(z * 10) / 10;
	const kasten = (el) => {
		if (!el) { return null; }
		const b = el.getBoundingClientRect();
		return { x: rund(b.x), y: rund(b.y), b: rund(b.width), h: rund(b.height),
			unten: rund(b.bottom), rechts: rund(b.right) };
	};
	const s = (el, eig) => {
		if (!el) { return null; }
		const c = getComputedStyle(el);
		const aus = {};
		eig.forEach((e) => { aus[e] = c.getPropertyValue(e); });
		return aus;
	};
	/* Die Zeile eines echten Kontos — nicht die verborgene Vorlage. */
	const zeile = Array.from(document.querySelectorAll('#userlist tbody tr'))
		.find((z) => z.style.display !== 'none' && z.querySelector('th.name'));

	/* --- [8] grundloses Rollen ------------------------------------------- */
	const nav = document.getElementById('app-navigation');
	const liste = document.getElementById('usergrouplist');
	const p8 = {
		navUeberhang: nav ? nav.scrollHeight - nav.clientHeight : null,
		navScroll: nav ? nav.scrollHeight : null,
		navClient: nav ? nav.clientHeight : null,
		listeHoehe: liste ? Math.round(liste.getBoundingClientRect().height) : null,
		listeEintraege: liste ? liste.querySelectorAll('li').length : null,
		inhaltHoehe: liste ? Math.round(Array.from(liste.children)
			.reduce((a, li) => a + li.getBoundingClientRect().height, 0)) : null,
		listeStil: s(liste, ['height', 'flex-grow', 'flex-basis']),
		navStil: s(nav, ['display', 'flex-direction'])
	};

	/* --- [9] Einstellungs-Knopf im Stil der Gruppeneinträge --------------- */
	const knopf = document.querySelector('#app-navigation #app-settings .settings-button');
	const grupp = document.querySelector('#usergrouplist li > a');
	const eig9 = ['height', 'padding-left', 'padding-right', 'border-radius',
		'font-size', 'font-weight', 'font-family', 'text-align', 'color',
		'background-color', 'border-top-width', 'display', 'align-items'];
	const p9 = {
		knopf: kasten(knopf), knopfStil: s(knopf, eig9),
		gruppe: kasten(grupp), gruppeStil: s(grupp, eig9),
		unten: (knopf && nav)
			? Math.round(nav.getBoundingClientRect().bottom - knopf.getBoundingClientRect().bottom) : null,
		bereichGrund: s(document.getElementById('app-settings'), ['background-color'])
	};

	/* --- [10] „+ Gruppe hinzufügen" bündig -------------------------------- */
	const anker = document.querySelector('#newgroup-init a');
	const span = anker ? anker.querySelector('span') : null;
	let textKasten = null;
	if (span) {
		const tn = Array.from(span.childNodes).find((n) => n.nodeType === 3 && n.textContent.trim());
		if (tn) {
			const r = document.createRange();
			r.selectNodeContents(tn);
			const b = r.getBoundingClientRect();
			textKasten = { x: rund(b.x), y: rund(b.y), b: rund(b.width), h: rund(b.height),
				mitte: rund(b.top + b.height / 2) };
		}
	}
	const vor = span ? getComputedStyle(span, '::before') : null;
	const spanK = kasten(span);
	const p10 = {
		anker: kasten(anker), span: spanK, text: textKasten,
		spanStil: s(span, ['display', 'align-items', 'gap', 'margin-left']),
		vorStil: vor ? { position: vor.position, top: vor.top, left: vor.left,
			fontSize: vor.fontSize, lineHeight: vor.lineHeight, content: vor.content } : null,
		/* Abstand zwischen Textmitte und Mitte des span: bei absolut
		   gesetztem Plus lag das Zeichen daneben statt auf der Linie. */
		mittenVersatz: (textKasten && spanK)
			? rund(Math.abs(textKasten.mitte - (spanK.y + spanK.h / 2))) : null,
		/* Der Platz links vom Text im span gehört dem Plus (Flexteil + gap). */
		platzLinks: (textKasten && spanK) ? rund(textKasten.x - spanK.x) : null,
		form: kasten(document.getElementById('newgroup-form')),
		formStil: s(document.getElementById('newgroup-form'), ['height']),
		feld: kasten(document.getElementById('newgroupname')),
		/* Luft zwischen Unterkante span und Unterkante Anker. Negativ =
		   der Anker schneidet seinen eigenen Inhalt ab. */
		spanImAnker: (spanK && anker)
			? rund(anker.getBoundingClientRect().bottom - spanK.unten) : null
	};

	/* --- [11] Anlege-Zeile: Felder 40, Knopf als Pille -------------------- */
	const nName = document.getElementById('newusername');
	const nMail = document.getElementById('newemail');
	const nGrp = document.querySelector('#newuser .groupsListContainer');
	const nKnopf = document.querySelector('#newuser input[type=submit]');
	const eigFeld = ['height', 'border-radius', 'border-top-width', 'background-color', 'font-size'];
	const p11 = {
		name: kasten(nName), nameStil: s(nName, eigFeld),
		mail: kasten(nMail), mailStil: s(nMail, eigFeld),
		gruppen: kasten(nGrp), gruppenStil: s(nGrp, eigFeld.concat(['display', 'align-items'])),
		knopf: kasten(nKnopf),
		knopfStil: s(nKnopf, ['height', 'border-radius', 'background-color', 'color',
			'font-weight', 'border-top-width', 'padding-left', 'padding-right']),
		formStil: s(document.getElementById('newuser'), ['display', 'align-items', 'gap']),
		/* Fluchten die vier Teile auf einer Mittellinie? */
		mitten: [nName, nMail, nGrp, nKnopf].map((e) => e
			? rund(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2) : null),
		dreieck: kasten(nGrp ? nGrp.querySelector('.icon-triangle-s') : null)
	};

	/* --- [12] Bearbeiten-Stift als runde 24er-Fläche ---------------------- */
	const stifte = zeile ? {
		name: zeile.querySelector('td.displayName button.action'),
		passwort: zeile.querySelector('td.password button.action'),
		mail: zeile.querySelector('td.mailAddress button.action')
	} : {};
	const eig12 = ['width', 'height', 'min-width', 'min-height', 'border-radius',
		'border-top-width', 'padding-left', 'background-color', 'display',
		'align-items', 'justify-content', 'opacity', 'visibility'];
	const p12 = {};
	Object.keys(stifte).forEach((k) => {
		const b = stifte[k] ? stifte[k].querySelector('img') : null;
		p12[k] = { kasten: kasten(stifte[k]), stil: s(stifte[k], eig12),
			bild: kasten(b), bildStil: s(b, ['width', 'height']) };
	});

	/* --- [13] Multiselects Gruppen / Gruppenadministrator ----------------- */
	const msG = zeile ? zeile.querySelector('td.groups .groupsListContainer') : null;
	const msS = zeile ? zeile.querySelector('td.subadmins .groupsListContainer') : null;
	const eig13 = ['height', 'border-radius', 'background-color', 'border-top-width',
		'border-top-color', 'display', 'align-items', 'min-width', 'overflow-x'];
	const p13 = {
		gruppen: kasten(msG), gruppenStil: s(msG, eig13),
		gruppenText: msG && msG.querySelector('.groupsList')
			? msG.querySelector('.groupsList').textContent : null,
		gruppenTextStil: s(msG ? msG.querySelector('.groupsList') : null,
			['float', 'width', 'margin-right', 'text-overflow', 'overflow-x']),
		sub: kasten(msS), subStil: s(msS, eig13),
		/* Das Dreieck muss senkrecht in der Mitte des Feldes stehen. */
		dreieckG: kasten(msG ? msG.querySelector('.icon-triangle-s') : null),
		zelleG: kasten(zeile ? zeile.querySelector('td.groups') : null)
	};

	/* --- [14] belegter Speicher je Konto ---------------------------------- */
	const zeilen = Array.from(document.querySelectorAll('#userlist tbody tr'))
		.filter((z) => z.style.display !== 'none' && z.querySelector('th.name'));
	const p14 = zeilen.map((z) => {
		const zelle = z.querySelector('td.quota');
		const balken = z.querySelector('.oco-quota-bar');
		const text = z.querySelector('.oco-bar-text');
		const wahl = z.querySelector('select.quota-user');
		const tk = kasten(text);
		const zk = kasten(zelle);
		return {
			konto: z.querySelector('th.name') ? z.querySelector('th.name').textContent : null,
			kontingent: wahl ? wahl.value : null,
			verborgen: balken ? balken.classList.contains('hidden') : null,
			text: text ? text.textContent : null,
			titel: text ? text.getAttribute('title') : null,
			ariaLabel: balken ? balken.getAttribute('aria-label') : null,
			ariaWert: balken ? balken.getAttribute('aria-valuenow') : null,
			textKasten: tk, zelle: zk,
			/* Steht der Text noch in seiner Zelle? Negativ = abgeschnitten. */
			luft: (tk && zk) ? rund(zk.unten - tk.unten) : null,
			balkenStil: s(balken, ['height', 'background-color', 'margin-top']),
			textStil: s(text, ['font-size', 'margin-top', 'text-overflow']),
			wahlStil: s(wahl, ['height', 'margin-top', 'margin-bottom'])
		};
	});

	/* --- Bündigkeit der Benutzertabelle (Kopf gegen erste Zeile) ---------- */
	const tab = document.getElementById('userlist');
	const koepfe = Array.from(tab.querySelectorAll('thead th')).filter((t) => t.offsetParent !== null);
	const zellen = zeile ? Array.from(zeile.children).filter((t) => t.offsetParent !== null) : [];
	const flucht = [];
	for (let i = 0; i < Math.min(koepfe.length, zellen.length); i++) {
		const k = koepfe[i].getBoundingClientRect();
		const z = zellen[i].getBoundingClientRect();
		flucht.push({
			spalte: (koepfe[i].textContent || '').replace(/\s+/g, ' ').trim().slice(0, 18) || ('#' + i),
			kopfLinks: rund(k.left), zelleLinks: rund(z.left),
			versatz: rund(Math.abs(k.left - z.left))
		});
	}
	const inhalt = document.getElementById('app-content');

	return {
		fenster: { b: window.innerWidth, h: window.innerHeight },
		p8: p8, p9: p9, p10: p10, p11: p11, p12: p12, p13: p13, p14: p14,
		flucht: { spalten: flucht, kopfZahl: koepfe.length, zellZahl: zellen.length },
		karte: {
			ueberlauf: inhalt.scrollWidth - inhalt.clientWidth,
			grund: getComputedStyle(inhalt).backgroundColor,
			radius: getComputedStyle(inhalt).borderTopLeftRadius,
			tabelleUeberlauf: tab.scrollWidth - Math.round(tab.getBoundingClientRect().width),
			seiteQuer: document.documentElement.scrollWidth - document.documentElement.clientWidth
		},
		konsole: null
	};
}

/* Baut die Regeln der Sichtrunde 4 aus dem geladenen Blatt zurück. Läuft im
   Browser; die Datei auf der Platte bleibt unberührt. */
function rueckbau(paare) {
	let weg = 0;
	const gefunden = [];
	const durch = (regeln, behaelter) => {
		for (let i = regeln.length - 1; i >= 0; i--) {
			const r = regeln[i];
			if (r.cssRules && !r.selectorText) { durch(r.cssRules, r); continue; }
			if (!r.selectorText) { continue; }
			const treffer = paare.some((p) => r.selectorText.indexOf(p[0]) >= 0
				&& (!p[1] || r.cssText.indexOf(p[1]) >= 0));
			if (treffer) {
				gefunden.push(r.selectorText.slice(0, 90));
				behaelter.deleteRule(i);
				weg++;
			}
		}
	};
	for (const blatt of Array.from(document.styleSheets)) {
		let regeln = null;
		try { regeln = blatt.cssRules; } catch (e) { continue; }
		if (!regeln) { continue; }
		durch(regeln, blatt);
	}
	return { weg: weg, regeln: gefunden };
}

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: BREITE, height: 950 } });
	seite.setDefaultTimeout(180000);
	seite.setDefaultNavigationTimeout(180000);
	const fehlerKonsole = [];
	seite.on('console', (m) => { if (m.type() === 'error') { fehlerKonsole.push(m.text().slice(0, 200)); } });
	seite.on('pageerror', (e) => fehlerKonsole.push('pageerror: ' + String(e).slice(0, 200)));

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');
	if (/\/login/.test(seite.url())) { console.error('Anmeldung fehlgeschlagen'); process.exit(2); }

	await seite.goto(BASIS + '/index.php/settings/users', { waitUntil: 'domcontentloaded' });
	await seite.waitForFunction(() => Array.from(document.querySelectorAll('#userlist tbody tr'))
		.some((z) => z.style.display !== 'none' && z.querySelector('th.name')), { timeout: 180000 });
	/* Der Balken wird erst nach der Belegungsabfrage gefüllt. */
	await seite.waitForFunction(() => {
		const z = Array.from(document.querySelectorAll('#userlist tbody tr'))
			.find((x) => x.style.display !== 'none' && x.querySelector('th.name'));
		if (!z) { return false; }
		const b = z.querySelector('.oco-quota-bar');
		return b && (!b.classList.contains('hidden'));
	}, { timeout: 60000 }).catch(() => {});

	const nachher = await seite.evaluate(messen);
	nachher.konsole = fehlerKonsole.slice();
	await seite.screenshot({ path: 'tests/visual/bilder/gegenpruefung-nachher.png' });

	/* --- Rückbau auf den Stand vor der Sichtrunde 4 ----------------------- */
	const entfernt = await seite.evaluate(rueckbau, [
		['app-navigation:has(#usergrouplist)', 'flex-direction'],
		['#app-navigation #usergrouplist', 'flex'],
		['#app-navigation #app-settings', 'flex'],
		['#app-navigation .settings-button', ''],
		['#app-navigation #app-settings', 'background'],
		['#app-navigation #app-settings-content', 'padding'],
		['#controls #newuser', ''],
		['button.action', ''],
		['td.remove>a', 'border-radius'],
		['td.remove > a', 'border-radius'],
		['.groupsListContainer', 'height'],
		['.groupsListContainer', 'flex'],
		['oco-quota-bar', 'height'],
		['oco-bar-text', 'font'],
		['quota-user', 'margin'],
		['icon-triangle-s', 'translateY']
	]);
	/* [10] wurde nicht ergänzt, sondern umgeschrieben — die alte Fassung
	   wird deshalb von Hand wieder aufgelegt. */
	await seite.addStyleTag({ content:
		'#newgroup-init a span{display:inline!important;align-items:normal!important;'
		+ 'gap:normal!important;margin-left:20px!important}'
		+ '#newgroup-init a span:before{position:absolute!important;left:12px!important;'
		+ 'top:-2px!important;font-size:150%!important;font-weight:bold!important}'
		+ '#newgroup-form{height:44px!important}' });
	await seite.waitForTimeout(500);
	const vorher = await seite.evaluate(messen);
	await seite.screenshot({ path: 'tests/visual/bilder/gegenpruefung-vorher.png' });

	console.log(JSON.stringify({ entfernt: entfernt, nachher: nachher, vorher: vorher }, null, 1));
	await browser.close();
})().catch((e) => { console.error(e); process.exit(2); });
