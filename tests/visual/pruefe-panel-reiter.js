'use strict';
/**
 * Die Reiterleiste des Detailpanels (Freigabe / Aktivität / Versionen und das
 * Überlaufmenü).
 *
 * Gemessene Befunde der Sichtung:
 *
 *   - Das Segment war 42 hoch, der anklickbare Anker darin nur 31: die
 *     oberen und unteren fünf Pixel der weißen Pille taten nichts.
 *   - apps.css blendet nicht gewählte Reiter mit opacity .57 ab. Auf dem
 *     hellen Grund der Leiste blieben von --oco-text-secondary rund 2,3:1 -
 *     die Beschriftungen "Aktivität" und "Versionen" waren kaum lesbar
 *     (WCAG 2.1 SC 1.4.3 verlangt 4,5:1).
 *   - Der Überlaufknopf fiel unter die allgemeine Knopfregel des Inhalts
 *     (#app-sidebar liegt in #app-content): er bekam Rahmen, weißen Grund,
 *     15 Pixel Seitenpolster und 36 Mindesthöhe - als geränderter Kreis auf
 *     der Pille, 32 breit und 36 hoch.
 *
 * Aufruf: OC_PASSWORD=… node tests/visual/pruefe-panel-reiter.js
 */
const { chromium } = require('playwright');
const { pruefe, pruefeWahr, bericht } = require('./messhelfer');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;
if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=… node tests/visual/pruefe-panel-reiter.js');
	process.exit(2);
}

const MESSUNG = () => {
	const sb = document.querySelector('#app-sidebar');
	const leiste = sb && sb.querySelector('.tabHeaders');
	if (!leiste) { return null; }
	const kasten = (e) => {
		if (!e) { return null; }
		const b = e.getBoundingClientRect();
		return { links: Math.round(b.left * 10) / 10, oben: Math.round(b.top * 10) / 10,
			breite: Math.round(b.width * 10) / 10, hoehe: Math.round(b.height * 10) / 10 };
	};
	const sichtbar = (e) => !!e && getComputedStyle(e).display !== 'none'
		&& e.getBoundingClientRect().height > 0;

	/**
	 * Natürliche Zeilenhöhe der Schrift eines Elements.
	 *
	 * Für die Frage nach abgeschnittenen Unterlängen genügt die gesetzte
	 * line-height nicht: sie kann kleiner sein als das, was die Schrift
	 * tatsächlich belegt. Gemessen wird deshalb an einer Probe mit
	 * 'line-height: normal' und Buchstaben mit Ober- und Unterlänge.
	 */
	const natuerlicheZeile = (e) => {
		const s = getComputedStyle(e);
		const probe = document.createElement('span');
		probe.textContent = 'Agjpqß';
		probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;line-height:normal;'
			+ 'font-family:' + s.fontFamily + ';font-size:' + s.fontSize + ';font-weight:' + s.fontWeight;
		document.body.appendChild(probe);
		const h = probe.getBoundingClientRect().height;
		probe.remove();
		return Math.ceil(h);
	};

	const reiter = [...(leiste.querySelector('.oco-segment-tabs') || leiste).children]
		.filter((li) => li.classList.contains('tabHeader') && sichtbar(li))
		.map((li) => {
			const a = li.querySelector('a');
			const s = getComputedStyle(li);
			const sa = getComputedStyle(a);
			return {
				text: (li.textContent || '').trim(),
				gewaehlt: li.classList.contains('selected'),
				li: kasten(li), a: kasten(a),
				deckkraftLi: s.opacity, deckkraftA: sa.opacity,
				grund: s.backgroundColor, schatten: s.boxShadow,
				fett: sa.fontWeight, farbe: sa.color,
				polsterOben: parseFloat(sa.paddingTop), polsterUnten: parseFloat(sa.paddingBottom),
				natuerlich: natuerlicheZeile(a),
			};
		});

	const ueberlauf = sb.querySelector('.oco-segment-more');
	const knopf = ueberlauf && ueberlauf.querySelector('.oco-segment-more-button');
	const ks = knopf && getComputedStyle(knopf);
	const eintraege = ueberlauf
		? [...ueberlauf.querySelectorAll('.oco-segment-more-list .tabHeader:not(.hidden) > a')]
			.map((a) => ({ text: a.textContent.trim(), ausrichtung: getComputedStyle(a).justifyContent }))
		: [];

	return {
		leiste: kasten(leiste),
		reiter: reiter,
		ueberlaufDa: !!ueberlauf,
		knopf: kasten(knopf),
		knopfStil: ks ? { rahmen: ks.borderTopWidth, rahmenFarbe: ks.borderTopColor,
			grund: ks.backgroundColor, polster: ks.paddingLeft } : null,
		eintraege: eintraege,
	};
};

(async () => {
	const browser = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const seite = await kontext.newPage();
	seite.setDefaultTimeout(180000);
	seite.setDefaultNavigationTimeout(180000);
	const jsFehler = [];
	seite.on('pageerror', (e) => jsFehler.push(String(e).slice(0, 160)));

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 180000 }),
		seite.click('#submit'),
	]);
	if (await seite.$('#body-login')) {
		console.error('Anmeldung fehlgeschlagen.');
		await browser.close();
		process.exit(2);
	}

	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector(
		"#app-content > div[id^='app-content-']:not(.hidden) tbody tr[data-file]", { timeout: 120000 });
	await seite.evaluate(() => {
		const liste = OCA.Files.App.fileList;
		const datei = liste.files.find((f) => f.type !== 'dir') || liste.files[0];
		liste.showDetailsView(datei.name, 'shareTabView');
	});
	await seite.waitForSelector('#app-sidebar .tabHeader.selected', { timeout: 120000 });
	await seite.waitForFunction(() => {
		const jetzt = document.querySelectorAll('#app-sidebar .tabHeader').length;
		const gleich = window.__ocoRuhe === jetzt;
		window.__ocoRuhe = jetzt;
		return gleich;
	}, null, { timeout: 60000, polling: 400 });

	const sammlung = [];
	const m = await seite.evaluate(MESSUNG);
	if (!m) {
		pruefeWahr(sammlung, 'Reiterleiste gefunden', false, 'kein .tabHeaders im Panel');
		bericht(sammlung, 'Reiter des Detailpanels');
		await browser.close();
		process.exit(1);
	}

	pruefeWahr(sammlung, 'mindestens zwei Segmente sichtbar', m.reiter.length >= 2,
		m.reiter.map((r) => r.text).join(' · '));

	// 1. Gleiche Zeilenhöhe über alle Segmente.
	const hoehen = m.reiter.map((r) => r.li.hoehe);
	pruefeWahr(sammlung, 'alle Segmente gleich hoch',
		hoehen.every((h) => h === hoehen[0]), hoehen.join(' / '));

	// 2. Trefferfläche deckt sich mit dem Segment - der Anker füllt es aus.
	//    Bis auf den 1-px-Rahmen des Segments oben und unten (gewollt,
	//    core/css/owncloud-online-screens.css: durchsichtiger Rahmen im
	//    Ruhezustand), also höchstens 2 px Unterschied.
	m.reiter.forEach((r) => {
		pruefeWahr(sammlung, r.text + ': Anker füllt das Segment',
			Math.abs(r.li.hoehe - r.a.hoehe) <= 2,
			'Segment ' + r.li.hoehe + ', Anker ' + r.a.hoehe);
		pruefeWahr(sammlung, r.text + ': Trefferfläche mindestens 24',
			r.a.hoehe >= 24 && r.a.breite >= 24,
			Math.round(r.a.breite) + ' x ' + Math.round(r.a.hoehe));
		// 3. Keine Blasstufe auf nicht gewählten Reitern.
		pruefe(sammlung, r.text + ': volle Deckkraft', r.deckkraftLi, '1');
		// 4. Unterlängen: was die Schrift natürlich belegt, muss in den
		//    Anker passen - er schneidet ab (overflow: hidden).
		pruefeWahr(sammlung, r.text + ': Unterlängen passen in den Anker',
			r.a.hoehe >= r.natuerlich,
			'Anker ' + r.a.hoehe + ', Schrift braucht ' + r.natuerlich);
	});

	// 5. Der aktive Reiter ist klar erkennbar: eigener Grund UND eigene
	//    Strichstärke gegenüber den anderen.
	const aktiv = m.reiter.find((r) => r.gewaehlt);
	const passiv = m.reiter.find((r) => !r.gewaehlt);
	pruefeWahr(sammlung, 'ein Reiter ist als aktiv ausgezeichnet', !!aktiv,
		aktiv ? aktiv.text : '');
	if (aktiv && passiv) {
		pruefeWahr(sammlung, 'aktiver Reiter mit eigenem Grund',
			aktiv.grund !== passiv.grund, aktiv.grund + ' gegen ' + passiv.grund);
		pruefeWahr(sammlung, 'aktiver Reiter mit eigener Strichstärke',
			aktiv.fett !== passiv.fett, aktiv.fett + ' gegen ' + passiv.fett);
		pruefeWahr(sammlung, 'aktiver Reiter mit eigener Schriftfarbe',
			aktiv.farbe !== passiv.farbe, aktiv.farbe + ' gegen ' + passiv.farbe);
	}

	// 6. Der Überlaufknopf trägt nicht das Kleid der Inhaltsknöpfe.
	pruefeWahr(sammlung, 'Überlauf vorhanden', m.ueberlaufDa);
	if (m.knopf) {
		pruefeWahr(sammlung, 'Überlaufknopf quadratisch',
			Math.abs(m.knopf.breite - m.knopf.hoehe) <= 1,
			m.knopf.breite + ' x ' + m.knopf.hoehe);
		pruefeWahr(sammlung, 'Überlaufknopf mindestens 24',
			m.knopf.breite >= 24 && m.knopf.hoehe >= 24,
			m.knopf.breite + ' x ' + m.knopf.hoehe);
		// Der Rahmen steht durchsichtig schon im Ruhezustand, damit der
		// Rahmen des Schwebe- und Aktivzustands den Knopf nicht verschiebt.
		pruefe(sammlung, 'Überlaufknopf ohne sichtbaren Rahmen', m.knopfStil.rahmenFarbe, 'rgba(0, 0, 0, 0)');
		pruefe(sammlung, 'Überlaufknopf ohne eigenen Grund', m.knopfStil.grund, 'rgba(0, 0, 0, 0)');
		pruefe(sammlung, 'Überlaufknopf ohne Seitenpolster', m.knopfStil.polster, '0px');
		pruefeWahr(sammlung, 'Überlaufknopf steht in der Leiste',
			m.knopf.oben >= m.leiste.oben && (m.knopf.oben + m.knopf.hoehe) <= (m.leiste.oben + m.leiste.hoehe),
			'Knopf ' + m.knopf.oben + '..' + (m.knopf.oben + m.knopf.hoehe)
			+ ', Leiste ' + m.leiste.oben + '..' + (m.leiste.oben + m.leiste.hoehe));
	}

	// 7. Im Überlauf steht eine Liste - linksbündig, nicht mittig.
	pruefeWahr(sammlung, 'Einträge im Überlauf linksbündig',
		m.eintraege.length > 0 && m.eintraege.every((e) => e.ausrichtung === 'flex-start'),
		m.eintraege.map((e) => e.text + '=' + e.ausrichtung).join(' / '));

	pruefe(sammlung, 'keine JavaScript-Fehler', jsFehler.length, 0, jsFehler.join(' | '));
	const fehler = bericht(sammlung, 'Reiter des Detailpanels');
	await browser.close();
	process.exit(fehler === 0 ? 0 : 1);
})();
