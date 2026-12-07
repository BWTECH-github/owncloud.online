'use strict';
/**
 * Gegenprüfung, zweiter Teil: geht die Benutzerverwaltung nach dem Umbau
 * der Sichtrunde 4 noch zu bedienen?
 *
 *   A  Spaltenraster: trägt jede sichtbare Kopfzelle eine sichtbare Zelle?
 *   B  Feinmessung des Pluszeichens vor „Gruppe hinzufügen" (Punkt [10]).
 *   C  Wird der Belegungstext gekürzt? (Punkt [14])
 *   D  Öffnen die Multiselects der Tabelle - und wie sieht der Knopf aus,
 *      den multiselect.js im geöffneten Zustand an seine Stelle setzt?
 *   E  Anlegen eines Kontos, Gruppe zuweisen, Gruppe entfernen, Konto löschen.
 *      Die Instanz bleibt dabei so, wie sie vorgefunden wurde.
 *
 * Merke: die Instanz ist zäh. Gewartet wird immer auf einen Selektor oder
 * eine Bedingung, nie auf die Uhr.
 *
 * Aufruf: OC_PASSWORD=… node tests/visual/gegenpruefung-benutzer-funktion.js
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;
const KONTO = process.env.OC_TESTKONTO || 'pruefkonto';
const KONTOPASS = 'Pruefkonto-2026!';
const FRIST = 120000;

if (!PASSWORT) { console.error('OC_PASSWORD fehlt.'); process.exit(2); }

const ergebnisse = [];
function pruefe(name, ist, soll, notiz) {
	const ok = String(ist) === String(soll);
	ergebnisse.push({ ok: ok, name: name, ist: ist, soll: soll });
	console.log((ok ? 'OK   ' : 'FEHL ') + name + '  ist=' + ist + ' soll=' + soll
		+ (notiz ? '  (' + notiz + ')' : ''));
	return ok;
}
function wahr(name, bedingung, notiz) {
	return pruefe(name, bedingung ? 'ja' : 'nein', 'ja', notiz);
}

/** Wartet, bis die Liste echte Zeilen trägt (nicht die verborgene Vorlage). */
async function warteAufListe(seite) {
	await seite.waitForFunction(() => window.__ocoZeilen && window.__ocoZeilen().length > 0,
		{ timeout: 180000 });
	/* Das Überlaufmenü hängt core/js/owncloud-online-screens.js nachträglich
	   an jede Zeile. Vorher gemessen fehlt in der Zeile eine Zelle, die im
	   Kopf schon steht - das sähe wie ein Rasterbruch aus und wäre keiner. */
	await seite.waitForFunction(() => window.__ocoZeilen()
		.every((z) => z.querySelector('.oco-name-mehr')), { timeout: FRIST }).catch(() => {});
}

/** Nummer der Zeile eines Kontos (1-basiert, für :nth-child). */
async function zeilenNummer(seite, konto) {
	return seite.evaluate((k) => {
		const alle = Array.from(document.querySelectorAll('#userlist tbody tr'));
		const i = alle.findIndex((z) => window.__ocoName(z) === k);
		return i < 0 ? 0 : i + 1;
	}, konto);
}

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 1440, height: 950 } });
	seite.setDefaultTimeout(180000);
	seite.setDefaultNavigationTimeout(180000);
	/* Die Namenszelle traegt seit dem Umbau das Profilbild in sich - dessen
	   Ersatzbuchstabe faellt in textContent mit hinein ("Ppruefkonto"). Der
	   Name wird deshalb ueber einen Helfer gelesen, der das Bild abzieht.
	   addInitScript setzt ihn vor jeder Navigation neu. */
	await seite.addInitScript(() => {
		window.__ocoName = (tr) => {
			const th = tr.querySelector('th.name, td.name');
			if (!th) { return ''; }
			const av = th.querySelector('.avatardiv');
			let t = th.textContent || '';
			if (av && av.textContent) { t = t.replace(av.textContent, ''); }
			return t.trim();
		};
		window.__ocoZeilen = () => Array.from(document.querySelectorAll('#userlist tbody tr'))
			.filter((z) => z.style.display !== 'none' && window.__ocoName(z));
	});
	const konsole = [];
	seite.on('console', (m) => { if (m.type() === 'error') { konsole.push(m.text().slice(0, 200)); } });
	seite.on('pageerror', (e) => konsole.push('pageerror: ' + String(e).slice(0, 200)));

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');
	if (/\/login/.test(seite.url())) { console.error('Anmeldung fehlgeschlagen'); process.exit(2); }

	await seite.goto(BASIS + '/index.php/settings/users', { waitUntil: 'domcontentloaded' });
	await warteAufListe(seite);

	/* ================= A  Spaltenraster ================================== */
	const raster = await seite.evaluate(() => {
		const sicht = (el) => el.offsetParent !== null && getComputedStyle(el).display !== 'none';
		const kopf = Array.from(document.querySelectorAll('#userlist thead th')).map((t, i) => ({
			i: i, kennung: t.id || t.className || '(ohne)', sichtbar: sicht(t),
			links: Math.round(t.getBoundingClientRect().left),
			breite: Math.round(t.getBoundingClientRect().width)
		}));
		return {
			kopf: kopf,
			zeilen: window.__ocoZeilen().map((z) => ({
				konto: window.__ocoName(z),
				zellen: Array.from(z.children).map((c) => ({
					kennung: c.className || c.tagName, sichtbar: sicht(c),
					links: Math.round(c.getBoundingClientRect().left)
				}))
			}))
		};
	});
	const kopfSichtbar = raster.kopf.filter((k) => k.sichtbar);
	console.log('\n--- A  Spaltenraster ---');
	console.log('sichtbare Kopfzellen (' + kopfSichtbar.length + '): '
		+ kopfSichtbar.map((k) => k.kennung + '@' + k.links).join(', '));
	raster.zeilen.forEach((z) => {
		const s = z.zellen.filter((c) => c.sichtbar);
		console.log('   ' + z.konto.padEnd(14) + '(' + s.length + '): '
			+ s.map((c) => c.kennung.split(' ')[0] + '@' + c.links).join(', '));
		pruefe('A Zellenzahl = Kopfzahl (' + z.konto + ')', s.length, kopfSichtbar.length);
		const versatz = [];
		for (let i = 0; i < Math.min(s.length, kopfSichtbar.length); i++) {
			versatz.push(Math.abs(s[i].links - kopfSichtbar[i].links));
		}
		pruefe('A max. Versatz Kopf/Zelle (' + z.konto + ')',
			Math.max.apply(null, versatz.concat([0])), 0);
	});

	/* ================= B  Pluszeichen vor „Gruppe hinzufügen" ============ */
	const plus = await seite.evaluate(() => {
		const anker = document.querySelector('#newgroup-init a');
		const span = anker ? anker.querySelector('span') : null;
		if (!span) { return null; }
		const vor = getComputedStyle(span, '::before');
		const tn = Array.from(span.childNodes).find((n) => n.nodeType === 3 && n.textContent.trim());
		const r = document.createRange();
		r.selectNodeContents(tn);
		const t = r.getBoundingClientRect();
		const sp = span.getBoundingClientRect();
		const an = anker.getBoundingClientRect();
		return {
			vorStil: { position: vor.position, top: vor.top, left: vor.left,
				width: vor.width, height: vor.height, fontSize: vor.fontSize,
				lineHeight: vor.lineHeight },
			ankerPosition: getComputedStyle(anker).position,
			ankerMitte: Math.round((an.top + an.bottom) / 2 * 10) / 10,
			spanMitte: Math.round((sp.top + sp.bottom) / 2 * 10) / 10,
			textMitte: Math.round((t.top + t.bottom) / 2 * 10) / 10,
			/* Wo hätte die alte Regel das Plus zentriert? top:-2px am Anker,
			   150% Schriftgröße, also 19.5px Zeile. */
			altMitte: Math.round((an.top - 2 + 19.5 / 2) * 10) / 10
		};
	});
	console.log('\n--- B  Pluszeichen ---');
	console.log('   ' + JSON.stringify(plus));
	if (plus) {
		pruefe('B ::before steht im Fluss', plus.vorStil.position, 'static');
		pruefe('B ::before Schriftgröße', plus.vorStil.fontSize, '16px');
		wahr('B Plus- und Textmitte auf einer Linie (±1px)',
			Math.abs(plus.spanMitte - plus.textMitte) <= 1,
			'span ' + plus.spanMitte + ' / Text ' + plus.textMitte);
		console.log('   Vergleich: die alte absolute Lage zentrierte das Plus bei '
			+ plus.altMitte + ', der Text steht bei ' + plus.textMitte + ' -> Versatz '
			+ Math.round(Math.abs(plus.altMitte - plus.textMitte) * 10) / 10 + 'px');
	}
	/* Öffnet der Anker sein Formular noch? */
	await seite.click('#newgroup-init a');
	const formOffen = await seite.waitForFunction(
		() => { const f = document.getElementById('newgroup-form');
			return f && f.getBoundingClientRect().height > 0; }, { timeout: FRIST })
		.then(() => true).catch(() => false);
	wahr('B „Gruppe hinzufügen" öffnet sein Formular', formOffen);
	const formMass = await seite.evaluate(() => {
		const f = document.getElementById('newgroup-form');
		const e = document.getElementById('newgroupname');
		const k = f ? f.querySelector('input[type=submit], button') : null;
		const r = (x) => x ? { b: Math.round(x.getBoundingClientRect().width),
			h: Math.round(x.getBoundingClientRect().height),
			oben: Math.round(x.getBoundingClientRect().top),
			unten: Math.round(x.getBoundingClientRect().bottom) } : null;
		return { form: r(f), feld: r(e), knopf: r(k),
			formHoehe: f ? getComputedStyle(f).height : null,
			ueberlauf: (f && e) ? Math.round(e.getBoundingClientRect().bottom
				- f.getBoundingClientRect().bottom) : null };
	});
	console.log('   Formular: ' + JSON.stringify(formMass));
	wahr('B Feld wird vom Formular nicht unten angeschnitten',
		formMass.ueberlauf !== null && formMass.ueberlauf <= 0,
		'Überstand ' + formMass.ueberlauf + 'px');
	await seite.keyboard.press('Escape').catch(() => {});

	/* ================= C  Belegungstext ================================== */
	const speicher = await seite.evaluate(() => window.__ocoZeilen().map((z) => {
			const t = z.querySelector('.oco-bar-text');
			const zelle = z.querySelector('td.quota');
			return {
				konto: window.__ocoName(z),
				text: t ? t.textContent : null,
				titel: t ? t.getAttribute('title') : null,
				gekuerzt: t ? (t.scrollWidth > t.clientWidth + 1) : null,
				scroll: t ? t.scrollWidth : null, sicht: t ? t.clientWidth : null,
				luft: (t && zelle) ? Math.round((zelle.getBoundingClientRect().bottom
					- t.getBoundingClientRect().bottom) * 10) / 10 : null
			};
		}));
	console.log('\n--- C  Belegungstext ---');
	speicher.forEach((s) => console.log('   ' + JSON.stringify(s)));
	speicher.filter((s) => s.text).forEach((s) => {
		wahr('C Text ungekürzt lesbar (' + s.konto + ')', s.gekuerzt === false,
			s.scroll + ' Pixel Text auf ' + s.sicht + ' Pixel Platz');
		wahr('C Text steht in seiner Zelle (' + s.konto + ')', s.luft >= 0, 'Luft ' + s.luft + 'px');
	});

	/* ================= D  Multiselect der Tabelle ======================== */
	console.log('\n--- D  Multiselects ---');
	for (const spalte of ['groups', 'subadmins']) {
		const w = '#userlist tbody tr:nth-child(2) td.' + spalte;
		await seite.click(w + ' .groupsListContainer');
		const offen = await seite.waitForFunction((sel) => {
			const l = document.querySelector(sel + ' .multiselectoptions');
			return !!l && l.getBoundingClientRect().height > 0;
		}, w, { timeout: FRIST }).then(() => true).catch(() => false);
		wahr('D Multiselect "' + spalte + '" öffnet', offen);
		if (offen) {
			const m = await seite.evaluate((sel) => {
				const zelle = document.querySelector(sel);
				const liste = zelle.querySelector('.multiselectoptions');
				const knopf = zelle.querySelector('.groupsListContainer');
				const r = liste.getBoundingClientRect();
				const karte = document.getElementById('app-content');
				const kr = karte.getBoundingClientRect();
				const ks = knopf ? getComputedStyle(knopf) : null;
				return {
					h: Math.round(r.height), b: Math.round(r.width),
					eintraege: liste.querySelectorAll('li').length,
					untenAusKarte: Math.round(r.bottom - kr.bottom),
					rechtsAusKarte: Math.round(r.right - kr.right),
					/* Der Auslöser im offenen Zustand. Bis 01.10.2026 setzte
					   multiselect.js hier einen eigenen Knopf an seine Stelle;
					   seitdem bleibt das gestaltete Feld stehen. */
					knopfMass: knopf ? { b: Math.round(knopf.getBoundingClientRect().width),
						h: Math.round(knopf.getBoundingClientRect().height) } : null,
					knopfStil: ks ? { hoehe: ks.height, radius: ks.borderRadius,
						grund: ks.backgroundColor, rahmen: ks.borderTopColor,
						minBreite: ks.minWidth } : null,
					triggerVisible: knopf ? knopf.offsetParent !== null : false
				};
			}, w);
			console.log('   ' + spalte + ': ' + JSON.stringify(m));
			/* Die Zahl der Einträge hängt am Datenbestand, nicht am Umbau:
			   die Unterverwalter-Auswahl kennt die Gruppe "admin" nicht
			   (settings/templates/users/main.php nimmt sie heraus). Geprüft
			   wird deshalb nur, dass die Liste entsteht - bei "groups" muss
			   sie zusätzlich gefüllt sein. */
			if (spalte === 'groups') {
				wahr('D Multiselect "groups" hat Einträge', m.eintraege > 0, m.eintraege + ' Einträge');
			}
			/* Das Feld muss offen genauso aussehen wie in Ruhe (40 hoch,
			   Radius 9) - gemessen, damit ein Sprung nicht unbemerkt bleibt. */
			console.log('   ' + spalte + ': Feld in Ruhe 40px/Radius 9 gegen Feld im '
				+ 'geöffneten Zustand ' + JSON.stringify(m.knopfStil));
			wahr('D Feld "' + spalte + '" bleibt beim Öffnen stehen',
				m.triggerVisible && !!m.knopfStil && m.knopfStil.hoehe === '40px'
					&& m.knopfStil.radius === '9px', JSON.stringify(m.knopfStil));
			wahr('D Liste "' + spalte + '" ragt nicht rechts aus der Karte',
				m.rechtsAusKarte <= 0, m.rechtsAusKarte + 'px');
		}
		await seite.keyboard.press('Escape');
		await seite.waitForFunction((sel) => !document.querySelector(sel + ' .multiselectoptions'),
			w, { timeout: FRIST }).catch(() => {});
	}

	/* ================= E  Anlegen / Gruppe / Löschen ===================== */
	console.log('\n--- E  Anlegen, Gruppe, Löschen ---');
	await seite.goto(BASIS + '/index.php/settings/users', { waitUntil: 'domcontentloaded' });
	await warteAufListe(seite);

	/* Das Anlegen braucht entweder ein Passwort oder eine E-Mail. Ohne
	   Mailserver ist der Passwortweg der belastbare - der Schalter dafür
	   liegt im Einstellungsbereich und wird am Ende zurückgestellt. */
	await seite.click('#app-settings-header .settings-button');
	await seite.waitForFunction(() => {
		const e = document.getElementById('CheckBoxPasswordOnUserCreate');
		return e && e.offsetParent !== null;
	}, { timeout: FRIST });
	const schalterWar = await seite.$eval('#CheckBoxPasswordOnUserCreate', (e) => e.checked);
	if (!schalterWar) {
		await seite.click('label[for="CheckBoxPasswordOnUserCreate"]');
		// Versteckt wird das ganze Feldpaar, nicht das Feld (part.createuser.php)
		await seite.waitForFunction(() => {
			const e = document.getElementById('newuserpassword');
			return e && e.getClientRects().length > 0;
		}, { timeout: FRIST });
	}
	wahr('E Passwortfeld erscheint in der Anlege-Zeile',
		await seite.$eval('#newuserpassword', (e) => e.getClientRects().length > 0));
	const zeileJetzt = await seite.evaluate(() => {
		// Die Bedienelemente der Zeile; ihre Beschriftungen stehen darüber
		// (Feldpaar), gemeinsam ist die Unterkante.
		const teile = Array.from(document.querySelectorAll('#newuser input:not([type=hidden]), #newuser .groupsListContainer'))
			.filter((e) => e.getClientRects().length > 0);
		return { was: teile.map((e) => e.id || e.className || e.tagName),
			unten: teile.map((e) => Math.round(e.getBoundingClientRect().bottom)),
			hoehen: teile.map((e) => Math.round(e.getBoundingClientRect().height)) };
	});
	console.log('   Anlege-Zeile: ' + JSON.stringify(zeileJetzt));
	pruefe('E Anlege-Zeile auf einer Unterkante',
		new Set(zeileJetzt.unten).size, 1, JSON.stringify(zeileJetzt.unten));

	await seite.fill('#newusername', KONTO);
	await seite.fill('#newuserpassword', KONTOPASS);
	await seite.click('#newuser input[type=submit]');
	const angelegt = await seite.waitForFunction((k) => window.__ocoZeilen()
		.some((z) => window.__ocoName(z) === k), KONTO, { timeout: FRIST })
		.then(() => true).catch(() => false);
	wahr('E Konto angelegt und in der Liste', angelegt);
	if (!angelegt) {
		console.log('   Meldung: ' + await seite.textContent('#notification').catch(() => '?'));
	}
	const feldLeer = await seite.$eval('#newusername', (e) => e.value === '');
	wahr('E Anlege-Zeile nach dem Absenden geleert', feldLeer);

	if (angelegt) {
		let nr = await zeilenNummer(seite, KONTO);
		wahr('E Zeile des neuen Kontos gefunden', nr > 0, 'Zeile ' + nr);
		let w = '#userlist tbody tr:nth-child(' + nr + ') td.groups';

		/* --- Gruppe zuweisen -------------------------------------------- */
		await seite.click(w + ' .groupsListContainer');
		await seite.waitForFunction((sel) => {
			const l = document.querySelector(sel + ' .multiselectoptions');
			return !!l && l.querySelectorAll('li input[type=checkbox]').length > 0;
		}, w, { timeout: FRIST });
		const ziel = await seite.evaluate((sel) => {
			const li = Array.from(document.querySelectorAll(sel + ' .multiselectoptions li'))
				.filter((e) => e.querySelector('input[type=checkbox]'));
			const namen = li.map((e) => (e.querySelector('label') || {}).textContent || '');
			const i = namen.indexOf('admin');
			return { name: namen[i >= 0 ? i : 0], nr: (i >= 0 ? i : 0) + 1, alle: namen };
		}, w);
		console.log('   wählbare Gruppen: ' + JSON.stringify(ziel.alle) + ' -> nehme "' + ziel.name + '"');
		await seite.click(w + ' .multiselectoptions li:nth-child(' + ziel.nr + ') label');
		await seite.keyboard.press('Escape');
		await seite.waitForFunction((sel) => !document.querySelector(sel + ' .multiselectoptions'),
			w, { timeout: FRIST }).catch(() => {});

		/* Neu laden: nur was der Server behalten hat, zählt. */
		await seite.goto(BASIS + '/index.php/settings/users', { waitUntil: 'domcontentloaded' });
		await warteAufListe(seite);
		const labelNach = await seite.evaluate((k) => {
			const z = window.__ocoZeilen().find((x) => window.__ocoName(x) === k);
			return z ? z.querySelector('td.groups .groupsList').textContent.trim() : null;
		}, KONTO);
		pruefe('E Gruppe zugewiesen (nach Neuladen)', labelNach, ziel.name);

		/* --- Gruppe wieder entfernen ------------------------------------ */
		nr = await zeilenNummer(seite, KONTO);
		w = '#userlist tbody tr:nth-child(' + nr + ') td.groups';
		await seite.click(w + ' .groupsListContainer');
		await seite.waitForFunction((sel) => {
			const l = document.querySelector(sel + ' .multiselectoptions');
			return !!l && l.querySelectorAll('li input[type=checkbox]').length > 0;
		}, w, { timeout: FRIST });
		const abwahl = await seite.evaluate((sel) => {
			const li = Array.from(document.querySelectorAll(sel + ' .multiselectoptions li'))
				.filter((e) => e.querySelector('input[type=checkbox]'));
			const i = li.findIndex((e) => e.querySelector('input').checked);
			return { nr: i + 1, name: i >= 0 ? li[i].querySelector('label').textContent : null };
		}, w);
		console.log('   abzuwählen: ' + JSON.stringify(abwahl));
		wahr('E gewählte Gruppe ist im Menü angehakt', abwahl.nr > 0);
		if (abwahl.nr > 0) {
			await seite.click(w + ' .multiselectoptions li:nth-child(' + abwahl.nr + ') label');
		}
		await seite.keyboard.press('Escape');
		await seite.waitForFunction((sel) => !document.querySelector(sel + ' .multiselectoptions'),
			w, { timeout: FRIST }).catch(() => {});
		await seite.goto(BASIS + '/index.php/settings/users', { waitUntil: 'domcontentloaded' });
		await warteAufListe(seite);
		const labelWeg = await seite.evaluate((k) => {
			const z = window.__ocoZeilen().find((x) => window.__ocoName(x) === k);
			return z ? z.querySelector('td.groups .groupsList').textContent.trim() : null;
		}, KONTO);
		wahr('E Gruppe wieder entfernt (nach Neuladen)', labelWeg !== ziel.name,
			'Beschriftung jetzt: "' + labelWeg + '"');

		/* --- Konto löschen ---------------------------------------------- */
		nr = await zeilenNummer(seite, KONTO);
		const wz = '#userlist tbody tr:nth-child(' + nr + ')';
		const anker = await seite.evaluate((sel) => {
			const a = document.querySelector(sel + ' td.remove a');
			if (!a) { return null; }
			const r = a.getBoundingClientRect();
			const s = getComputedStyle(a);
			const bild = a.querySelector('img');
			return { b: Math.round(r.width), h: Math.round(r.height), radius: s.borderRadius,
				display: s.display, float: s.cssFloat, deckkraft: s.opacity,
				bild: bild ? Math.round(bild.getBoundingClientRect().width) : null };
		}, wz);
		console.log('   Löschanker: ' + JSON.stringify(anker));
		wahr('E Löschanker in der Zeile vorhanden', !!anker);
		if (anker) {
			pruefe('E Löschanker 24x24 und rund', anker.b + 'x' + anker.h + '/' + anker.radius, '24x24/50%');
			await seite.click(wz + ' td.remove a');
			await seite.waitForSelector('.oc-dialog .oc-dialog-buttonrow button', { timeout: FRIST });
			await seite.click('.oc-dialog .oc-dialog-buttonrow button:last-child');
			const weg = await seite.waitForFunction((k) => !window.__ocoZeilen()
				.some((z) => window.__ocoName(z) === k), KONTO, { timeout: FRIST })
				.then(() => true).catch(() => false);
			wahr('E Konto aus der Liste verschwunden', weg);
			/* Und wirklich fort, nicht nur ausgeblendet: neu laden. */
			await seite.goto(BASIS + '/index.php/settings/users', { waitUntil: 'domcontentloaded' });
			await warteAufListe(seite);
			const dochNoch = await seite.evaluate((k) => window.__ocoZeilen()
				.some((z) => window.__ocoName(z) === k), KONTO);
			wahr('E Konto auch nach Neuladen fort', !dochNoch);
		}
	}

	/* Schalter zurückstellen. */
	await seite.click('#app-settings-header .settings-button');
	await seite.waitForFunction(() => {
		const e = document.getElementById('CheckBoxPasswordOnUserCreate');
		return e && e.offsetParent !== null;
	}, { timeout: FRIST });
	const jetzt = await seite.$eval('#CheckBoxPasswordOnUserCreate', (e) => e.checked);
	if (jetzt !== schalterWar) {
		await seite.click('label[for="CheckBoxPasswordOnUserCreate"]');
		await seite.waitForFunction((soll) => document
			.getElementById('CheckBoxPasswordOnUserCreate').checked === soll,
		schalterWar, { timeout: FRIST }).catch(() => {});
	}
	pruefe('E Schalter „Passwort setzen" zurückgestellt',
		await seite.$eval('#CheckBoxPasswordOnUserCreate', (e) => e.checked), schalterWar);

	await seite.screenshot({ path: 'tests/visual/bilder/gegenpruefung-funktion.png' });
	console.log('\nKonsolenfehler: ' + (konsole.length ? JSON.stringify(konsole) : 'keine'));
	const fehl = ergebnisse.filter((e) => !e.ok);
	console.log('\n' + ergebnisse.length + ' Prüfungen, ' + fehl.length + ' durchgefallen');
	fehl.forEach((f) => console.log('  FEHL ' + f.name + ': ist=' + f.ist + ' soll=' + f.soll));
	await browser.close();
	process.exit(fehl.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
