/**
 * Barrierefreiheit und Abstände — gemessen, nicht geschätzt.
 *
 * Prüft an der laufenden Instanz die Punkte, die sich automatisch prüfen
 * lassen. Was ein Mensch beurteilen muss (sinnvolle Reihenfolge, verständliche
 * Texte), steht nicht drin — der Rest schon:
 *
 *   Kontrast      WCAG 2.1 AA: 4.5:1 für Text, 3:1 für große Schrift
 *   Begrenzung    Rahmen eines Bedienelements 3:1 zur Umgebung (1.4.11)
 *   Beschriftung  jedes Bedienelement hat einen zugänglichen Namen
 *   Bilder        alt vorhanden (leer ist erlaubt und richtig für Schmuck)
 *   Tastaturweg   kein a ohne href, role und tabindex mit sichtbarem Text
 *   Fokus         Fokusring liegt nicht außerhalb des Bildes; positive
 *                 tabindex-Werte und Sprünge in der Reihenfolge
 *   Trefferfläche mindestens 24 × 24 (WCAG 2.2 AA), Ziel 44 × 44
 *   Landmarken    genau ein main, Navigation benannt
 *   Überschriften keine übersprungene Ebene
 *   Sprache       lang am html-Element
 *   Abstände      keine zwei sichtbaren Nachbarn kleben aneinander
 *
 * Was der Lauf NICHT kann und was deshalb ein Mensch prüfen muss: ob eine
 * Bedienung per Tastatur tatsächlich zum Ziel führt, ob der Fokus nach einer
 * Aktion erhalten bleibt, ob Texte verständlich sind, ob die Reihenfolge
 * sinnvoll ist. „Keine Befunde" heißt hier: keiner der oben genannten Punkte —
 * nicht „barrierefrei". Es ist kein axe-core, sondern rund ein Dutzend
 * Regeln, die dieses Projekt aus eigenen Fehlern gezogen hat.
 *
 * Aufruf: node tests/visual/barrierefreiheit.js [pfad ...]
 * Umgebung: OC_URL, OC_USER, OC_PASSWORD
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

// Kein Vorgabewert: ein Passwort, das im Repository steht, ist eines, das
// jeder kennt - und die Testinstanzen laufen mit denselben Zugaengen wie
// die Vorfuehrsysteme. Ohne gesetzte Variable bricht das Skript ab.
if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/barrierefreiheit.js');
	process.exit(2);
}

/**
 * Welche Seiten geprüft werden.
 *
 * Ohne Argumente sucht das Skript sie selbst zusammen: jede Ansicht der
 * Seitenleiste, jede App, jeder Bereich der Einstellungen und der
 * Administration. So bleibt keine Seite ungeprüft, wenn eine App dazukommt.
 */
const VORGEGEBEN = process.argv.slice(2);

async function seitenFinden(seite, basis) {
	const gefunden = new Set(['/index.php/apps/dashboard/']);

	// Die Seitenleiste: Ansichten der Dateien und die Gruppe "Apps".
	// Der Markt steht nicht mehr in der Leiste, sondern in der
	// Einstellungs-Navigation - er kommt über den zweiten Sammelschritt
	// mit. Die Gruppe heißt #oco-apps-liste (layout.user.php); der frühere
	// Name #oco-apps-list hat nie ein Element getroffen, die Apps blieben
	// deshalb stillschweigend ungeprüft.
	await seite.goto(basis + '/index.php/apps/files/', { waitUntil: 'domcontentloaded', timeout: 90000 });
	await seite.waitForTimeout(2500);
	const ausLeiste = await seite.evaluate(() => {
		const raus = [];
		document.querySelectorAll(
			'#oco-sidebar #apps li > a, #oco-fileviews li > a, #oco-appnav-slot #app-navigation li > a, '
			+ '#oco-apps-liste li > a'
		).forEach((a) => {
			const h = a.getAttribute('href') || '';
			if (h && h !== '#') { raus.push(h); }
		});
		// Die Ansichten der Dateien-App tragen href="#" und schalten per Skript.
		document.querySelectorAll('#oco-appnav-slot #app-navigation li[data-id]').forEach((li) => {
			raus.push(OC.generateUrl('/apps/files/') + '?view=' + encodeURIComponent(li.getAttribute('data-id')));
		});
		return raus;
	});
	ausLeiste.forEach((h) => gefunden.add(h));

	// Die Einstellungen: jeder Bereich links.
	for (const start of ['/index.php/settings/personal', '/index.php/settings/admin']) {
		await seite.goto(basis + start, { waitUntil: 'domcontentloaded', timeout: 90000 });
		await seite.waitForTimeout(2000);
		const bereiche = await seite.evaluate(() =>
			[...document.querySelectorAll('#app-navigation li > a')]
				.map((a) => a.getAttribute('href'))
				.filter((h) => h && h !== '#'));
		bereiche.forEach((h) => gefunden.add(h));
		gefunden.add(start);
	}

	// Absolute Adressen auf Pfade zurückführen, Dubletten raus.
	return [...gefunden]
		.map((h) => {
			try { return new URL(h, basis).pathname + new URL(h, basis).search; } catch (e) { return null; }
		})
		.filter(Boolean)
		.filter((p, i, alle) => alle.indexOf(p) === i)
		.sort();
}

/** Im Browser ausgeführt. Gibt eine Liste von Befunden zurück. */
function pruefungImBrowser() {
	const befunde = [];
	const melde = (art, regel, text, el) => {
		let wo = '';
		if (el) {
			wo = el.tagName.toLowerCase()
				+ (el.id ? '#' + el.id : '')
				+ (typeof el.className === 'string' && el.className
					? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
		}
		befunde.push({ art, regel, text, wo });
	};

	/** Text, der nur für Screenreader da ist - Kontrast spielt dort keine Rolle. */
	const nurFuerVorlesen = (el) => {
		let n = el;
		while (n && n !== document.body) {
			if (n.classList && (n.classList.contains('hidden-visually')
				|| n.classList.contains('sr-only')
				|| n.classList.contains('bwt-visually-hidden'))) {
				return true;
			}
			const s = getComputedStyle(n);
			// Die uebliche Technik: auf einen Punkt beschnitten.
			if (s.clip === 'rect(0px, 0px, 0px, 0px)' || s.clipPath === 'inset(50%)') {
				return true;
			}
			n = n.parentElement;
		}
		return false;
	};

	/**
	 * Was aria-hidden trägt -- selbst oder über einen Vorfahren -- steht nicht
	 * im Zugänglichkeitsbaum. Solche Elemente brauchen weder Namen noch
	 * Alternativtext; sie zu melden wäre falscher Alarm.
	 */
	const ausgeblendetFuerHilfsmittel = (el) => {
		let n = el;
		while (n && n.nodeType === 1) {
			if (n.getAttribute('aria-hidden') === 'true') { return true; }
			n = n.parentElement;
		}
		return false;
	};

	const sichtbar = (el) => {
		const s = getComputedStyle(el);
		if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) {
			return false;
		}
		const r = el.getBoundingClientRect();
		return r.width > 0 && r.height > 0;
	};

	/* ---- Farbe und Kontrast ------------------------------------------- */

	const zuRgb = (farbe) => {
		const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(farbe || '');
		if (!m) { return null; }
		return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
	};

	const ueber = (vorne, hinten) => {
		// Halbdurchsichtige Farbe auf den Untergrund rechnen.
		const a = vorne.a;
		return {
			r: vorne.r * a + hinten.r * (1 - a),
			g: vorne.g * a + hinten.g * (1 - a),
			b: vorne.b * a + hinten.b * (1 - a),
			a: 1,
		};
	};

	const leuchtdichte = (c) => {
		const f = (v) => {
			v /= 255;
			return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
		};
		return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
	};

	const verhaeltnis = (a, b) => {
		const la = leuchtdichte(a), lb = leuchtdichte(b);
		return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
	};

	/** Der erste undurchsichtige Hintergrund über der Elternkette. */
	const grundFarbe = (el) => {
		let n = el;
		while (n && n !== document.documentElement) {
			const c = zuRgb(getComputedStyle(n).backgroundColor);
			if (c && c.a === 1) { return c; }
			if (c && c.a > 0) {
				const eltern = grundFarbe(n.parentElement || document.body);
				return ueber(c, eltern);
			}
			n = n.parentElement;
		}
		return { r: 255, g: 255, b: 255, a: 1 };
	};

	/**
	 * Liegt zwischen dem Text und seinem ersten undurchsichtigen Grund ein
	 * Verlauf (Albumtitel der Galerie über dem Foto)? Die Farbe darunter
	 * kennt dieses Skript nicht - dann ist es ein Hinweis, kein Fehler.
	 */
	const ueberVerlauf = (el) => {
		for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
			const st = getComputedStyle(n);
			if (/gradient\(/.test(st.backgroundImage || '')) { return true; }
			const c = zuRgb(st.backgroundColor);
			if (c && c.a === 1) { return false; }
		}
		return false;
	};

	const textKnoten = [...document.querySelectorAll('body *')].filter((el) => {
		if (!sichtbar(el) || nurFuerVorlesen(el)) { return false; }
		// Nur Elemente mit eigenem Text, nicht ganze Behälter.
		return [...el.childNodes].some((k) => k.nodeType === 3 && k.textContent.trim().length > 1);
	});

	textKnoten.forEach((el) => {
		const s = getComputedStyle(el);
		const vorne = zuRgb(s.color);
		if (!vorne) { return; }
		const hinten = grundFarbe(el);
		const wert = verhaeltnis(ueber(vorne, hinten), hinten);
		const groesse = parseFloat(s.fontSize);
		const fett = Number(s.fontWeight) >= 700;
		const gross = groesse >= 24 || (groesse >= 18.66 && fett);
		const soll = gross ? 3 : 4.5;
		if (wert < soll) {
			const verlauf = ueberVerlauf(el);
			melde(verlauf ? 'warnung' : 'fehler', 'Kontrast',
				'Verhältnis ' + wert.toFixed(2) + ':1, nötig ' + soll + ':1 ("'
				+ (el.textContent || '').trim().slice(0, 40) + '")'
				+ (verlauf ? ' - über einem Verlauf, von Hand messen' : ''), el);
		}
	});

	/* ---- Zugänglicher Name ------------------------------------------- */

	const nameVon = (el) => {
		const aria = el.getAttribute('aria-label');
		if (aria && aria.trim()) { return aria.trim(); }
		const von = el.getAttribute('aria-labelledby');
		if (von) {
			const ziel = document.getElementById(von);
			if (ziel && ziel.textContent.trim()) { return ziel.textContent.trim(); }
		}
		if (el.id) {
			const lab = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
			if (lab && lab.textContent.trim()) { return lab.textContent.trim(); }
		}
		const eltern = el.closest('label');
		if (eltern && eltern.textContent.trim()) { return eltern.textContent.trim(); }
		if (el.title && el.title.trim()) { return el.title.trim(); }
		// <input type=submit|button|reset> traegt seinen Namen im value.
		if (el.tagName === 'INPUT' && /^(submit|button|reset)$/i.test(el.type || '')
			&& (el.value || '').trim()) {
			return el.value.trim();
		}
		// Ein Verweis, der nur ein Bild enthaelt, nimmt dessen Alternativtext.
		const bild = el.querySelector('img[alt]');
		if (bild && (bild.getAttribute('alt') || '').trim()) {
			return bild.getAttribute('alt').trim();
		}
		// Ebenso ein Kind mit eigener Bildrolle.
		const rolle = el.querySelector('[role=img][aria-label]');
		if (rolle && (rolle.getAttribute('aria-label') || '').trim()) {
			return rolle.getAttribute('aria-label').trim();
		}
		if (el.tagName === 'INPUT' && el.getAttribute('placeholder')) {
			// Platzhalter ist kein Name - bleibt ein Befund.
			return null;
		}
		return (el.textContent || '').trim() || null;
	};

	const bedienbar = [...document.querySelectorAll(
		'a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=tab], [tabindex]:not([tabindex="-1"])'
	)].filter(sichtbar);

	bedienbar.forEach((el) => {
		if (ausgeblendetFuerHilfsmittel(el)) { return; }
		if (!nameVon(el)) {
			melde('fehler', 'Name', 'Bedienelement ohne zugänglichen Namen', el);
		}
	});

	/* ---- Anker ohne href ----------------------------------------------
	 *
	 * Ein <a> ohne href ist kein Bedienelement: es steht nicht in der
	 * Tab-Reihenfolge, nimmt keinen Fokus an und meldet Hilfsmitteln keine
	 * Rolle. Trägt es trotzdem Text und sieht aus wie eine Aktion, ist es
	 * genau das, was ein Mensch anklickt und eine Tastatur nie erreicht.
	 *
	 * Diese Regel fehlte: „Trennen" in der Geräteliste war so gebaut und
	 * fiel durch jeden Durchgang, weil der Selektor oben nur a[href] sammelt. */
	[...document.querySelectorAll('a:not([href])')].filter(sichtbar).forEach((el) => {
		if (ausgeblendetFuerHilfsmittel(el)) { return; }
		if (el.getAttribute('role') || el.getAttribute('tabindex') !== null) { return; }
		if (!el.textContent.trim()) { return; }
		// Ein Anker ohne href, der fokussierbare Kinder traegt, ist selbst
		// kein Bedienelement, sondern nur der Rahmen um welche: so baut die
		// Dateiliste die Zeilen des Papierkorbs (apps/files/js/filelist.js,
		// Begruendung dort im Quelltext - mit role="button" wuerden die
		// Aktionen darin als "presentational children" aus dem Baum fallen).
		// Solange die Aktionen einzeln erreichbar sind, ist das kein Mangel.
		if (el.querySelector('a[href], button, [role=button], [tabindex]:not([tabindex="-1"])')) { return; }
		// Der Dateiname einer Zeile, die nirgends hinführt (Papierkorb:
		// gelöschte Dateien lädt man nicht herunter), ist bewusst kein
		// Bedienelement: kein href, kein Tabhalt, die Aktionen der Zeile sind
		// einzeln erreichbar (apps/files/js/filelist.js, Erzeugung von a.name).
		if (el.matches('tr[data-file] a.name:not([href])')) { return; }
		// Ein Anker ohne sichtbare Ausdehnung ist kein Bedienelement, sondern
		// ein Aufhaenger fuer ein Menue - so haengt die Galerie ihr
		// Freigabe-Menue an ein leeres <a class="share"> (0 Pixel breit).
		// Niemand kann darauf klicken; gemeldet gehoert er nicht.
		if (el.getBoundingClientRect().width < 2 || el.getBoundingClientRect().height < 2) { return; }

		melde('fehler', 'Tastaturweg',
			'a ohne href, ohne role und ohne tabindex: mit der Tastatur nicht erreichbar', el);
	});

	/* ---- Kontrast von Bedienelement-Grenzen (WCAG 1.4.11) --------------
	 *
	 * Trägt ein Bedienelement einen sichtbaren Rahmen, muss der sich um
	 * mindestens 3:1 von seiner Umgebung abheben - sonst ist die Grenze
	 * dekorativ und das Element als solches nicht zu erkennen. Geprüft wird
	 * nur, was einen Rahmen HAT: eine Fläche ohne Rahmen ist erlaubt, wenn
	 * der Text die Erkennbarkeit trägt. */
	bedienbar.forEach((el) => {
		if (ausgeblendetFuerHilfsmittel(el)) { return; }
		const s = getComputedStyle(el);
		if (s.borderTopStyle === 'none' || parseFloat(s.borderTopWidth) < 1) { return; }
		const rahmen = zuRgb(s.borderTopColor);
		if (!rahmen || rahmen.a === 0) { return; }
		const umgebung = grundFarbe(el.parentElement || document.body);
		const wert = verhaeltnis(ueber(rahmen, umgebung), umgebung);
		if (wert >= 3) { return; }
		// Ein Ring als box-shadow (Ausdehnung ohne Unschärfe) zieht die Grenze
		// sichtbar nach, so trägt etwa der Cursor des Farbwählers seinen
		// dunklen Ring. Hebt er sich um 3:1 ab, ist die Grenze erkennbar.
		const ring = /(rgba?\([^)]*\))\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px\s+([\d.]+)px/
			.exec(s.boxShadow || '');
		if (ring && parseFloat(ring[4]) === 0 && parseFloat(ring[5]) >= 1) {
			const ringFarbe = zuRgb(ring[1]);
			if (ringFarbe && ringFarbe.a > 0
				&& verhaeltnis(ueber(ringFarbe, umgebung), umgebung) >= 3) { return; }
		}
		// Trägt das Element sichtbaren Text, ist es auch ohne kontrastreichen
		// Rahmen als Bedienelement zu erkennen - 1.4.11 verlangt Kontrast nur
		// für das, was zur Erkennung NÖTIG ist. Das bleibt ein Hinweis, keine
		// Behauptung. Ein reiner Symbolknopf wird über sein Symbol erkannt;
		// dessen Kontrast misst dieses Skript nicht (Pixel), deshalb ebenfalls
		// nur ein Hinweis. Ohne Text und ohne Symbol trägt allein der Rahmen,
		// und dann ist es ein Fehler.
		const traegtText = !!el.textContent.trim();
		const traegtSymbol = !traegtText && (!!el.querySelector('img, svg')
			|| (s.backgroundImage && s.backgroundImage !== 'none'));
		melde(traegtText || traegtSymbol ? 'warnung' : 'fehler', 'Kontrast der Begrenzung',
			'Rahmen ' + s.borderTopColor + ' auf der Umgebung: '
			+ wert.toFixed(2) + ':1, nötig 3:1'
			+ (traegtText ? ' (Text trägt die Erkennbarkeit mit)' : '')
			+ (traegtSymbol ? ' (Symbol trägt die Erkennbarkeit, Kontrast des Symbols von Hand prüfen)' : ''), el);
	});

	/* ---- Bilder ------------------------------------------------------- */

	[...document.querySelectorAll('img')].filter(sichtbar).forEach((el) => {
		if (ausgeblendetFuerHilfsmittel(el)) { return; }
		if (el.getAttribute('alt') === null) {
			melde('fehler', 'Alternativtext', 'img ohne alt-Attribut', el);
		}
	});

	/* ---- Trefferflächen ----------------------------------------------- */

	bedienbar.forEach((el) => {
		// Wer aus der Tabfolge genommen und fuer Hilfsmittel ausgeblendet ist,
		// ist kein Bedienelement mehr: er wird ausschliesslich von anderer
		// Stelle aus per Skript ausgeloest (etwa das versteckte Dateifeld
		// hinter "Dateien hochladen"). Eine Trefferflaeche braucht er nicht.
		if (el.getAttribute('tabindex') === '-1' && ausgeblendetFuerHilfsmittel(el)) {
			return;
		}
		// Ausnahmen nach WCAG 2.2, 2.5.8:
		// - Verweise im Fliesstext (die Zeile bestimmt die Groesse),
		// - Bedienelemente, deren sichtbare Beschriftung die Flaeche stellt
		//   (Kaestchen und Schalter liegen unsichtbar darunter).
		if (el.tagName === 'A'
			&& el.closest('p, li, td, em, small, .oco-notice, .settings-hint, .section, .clientsbox')
			&& !el.closest('nav, #oco-sidebar, .oco-selectbar, .fileactions')) {
			return;
		}
		if (el.id) {
			const lab = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
			if (lab && sichtbar(lab)) {
				const lr = lab.getBoundingClientRect();
				if (Math.min(lr.width, lr.height) >= 24) {
					return;
				}
			}
		}
		const r = el.getBoundingClientRect();
		const klein = Math.min(r.width, r.height);
		if (klein > 0 && klein < 24) {
			melde('warnung', 'Trefferfläche',
				Math.round(r.width) + ' × ' + Math.round(r.height) + ', nötig mindestens 24 × 24', el);
		}
	});

	/* ---- Landmarken und Überschriften --------------------------------- */

	const mains = document.querySelectorAll('main, [role=main]');
	if (mains.length !== 1) {
		melde('fehler', 'Landmarke', mains.length + ' Elemente mit der Rolle main, genau eines erwartet', null);
	}
	[...document.querySelectorAll('nav, [role=navigation]')].filter(sichtbar).forEach((el) => {
		if (!el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby')) {
			melde('warnung', 'Landmarke', 'Navigation ohne Namen', el);
		}
	});

	let letzte = 0;
	[...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(sichtbar).forEach((el) => {
		const stufe = Number(el.tagName[1]);
		if (letzte && stufe > letzte + 1) {
			melde('warnung', 'Überschriften',
				'Sprung von h' + letzte + ' auf h' + stufe + ' ("' + el.textContent.trim().slice(0, 30) + '")', el);
		}
		letzte = stufe;
	});

	if (!document.documentElement.getAttribute('lang')) {
		melde('fehler', 'Sprache', 'html ohne lang-Attribut', null);
	}

	/* ---- Fokus ausserhalb des Bildes (WCAG 2.4.7) ---------------------- */

	// Ein Bedienelement, das weit ausserhalb des Bildes liegt, nimmt trotzdem
	// den Fokus - und der Ring ist dann nicht zu sehen. Ausgenommen ist der
	// Sprunglink: der gehoert dorthin und kommt beim Fokus hervor.
	//
	// Ebenfalls ausgenommen: Elemente mit tabindex="-1". Sie sind kein
	// Tabhalt, die Tastatur erreicht sie nie - 2.4.7 verlangt den sichtbaren
	// Ring fuer die Tastaturbedienung. Der Fall dahinter ist das Kopierfeld
	// der Linkliste (.minify input.linkText): bewusst aus dem Bild geschoben,
	// weil ein zusammengefalteter Kasten execCommand('copy') leer laufen
	// laesst (Kommentar in apps/files_sharing/css/sharetabview.css), fuer die
	// Sprachausgabe benannt, nur per Skript fokussiert. Ohne diese Ausnahme
	// meldete die Suite es viermal als Fehler, sobald ein Link existierte.
	bedienbar.concat([...document.querySelectorAll('input:not([type=hidden])')])
		.forEach((el) => {
			if (el.classList.contains('bwt-skip-link') || el.closest('.bwt-skip-link')) {
				return;
			}
			if (el.getAttribute('tabindex') === '-1') {
				return;
			}
			const s = getComputedStyle(el);
			if (s.display === 'none' || s.visibility === 'hidden') {
				return;
			}
			const r = el.getBoundingClientRect();
			if (r.left < -100 || r.top < -100) {
				melde('fehler', 'Fokus ausserhalb des Bildes',
					'liegt bei x' + Math.round(r.left) + ' y' + Math.round(r.top)
					+ ' - der Fokusring waere nicht zu sehen', el);
			}
		});

	/* ---- Tab-Reihenfolge (WCAG 2.4.3) ---------------------------------- */

	// Ein positiver tabindex reisst ein Element aus der Reihenfolge des
	// Dokuments und stellt es vor alles andere. Sobald zwei Stellen das tun,
	// springt der Fokus quer ueber die Seite. Es gibt fast nie einen guten
	// Grund dafuer.
	const positiv = [...document.querySelectorAll('[tabindex]')]
		.filter((el) => Number(el.getAttribute('tabindex')) > 0 && sichtbar(el));
	positiv.forEach((el) => {
		melde('fehler', 'Tab-Reihenfolge',
			'positiver tabindex=' + el.getAttribute('tabindex')
			+ ' - reisst das Element aus der Reihenfolge des Dokuments', el);
	});

	// Innerhalb eines Bereichs muss die Reihenfolge der Leserichtung folgen.
	//
	// Über Bereichsgrenzen hinweg gilt das nicht: von der letzten Zeile der
	// Seitenleiste in die Kopfleiste zu springen heißt zwangsläufig, wieder
	// nach oben zu gehen - und ist genau richtig. Verglichen wird deshalb nur
	// innerhalb desselben Bereichs.
	const bereichVon = (el) => {
		const b = el.closest('#oco-sidebar, header, #header, main, [role=main], #app-sidebar, aside, #app-navigation');
		return b || document.body;
	};
	// Ein CSS-Spaltensatz (`columns: 2`) ist die Ausnahme, in der "wieder nach
	// oben" genau richtig ist: dort läuft die Dokumentordnung erst die linke
	// Spalte hinunter und beginnt die rechte oben wieder. Der Schritt über die
	// Spaltengrenze geht deshalb zwangsläufig hoch UND nach rechts, und die
	// Leserichtung stimmt trotzdem - WCAG 2.4.3 ist erfüllt.
	//
	// Gemessen am 28.08.2026: alle vier Hinweise, die dieser Prüfer je über
	// die Einstellungen gemeldet hat, waren genau das - `div#app-content`
	// trägt dort `columns: 2` (core/css/owncloud-online-screens.css ab
	// "oco-bereich-*"), und in allen vier Fällen war das Ziel des vermeintlichen
	// Rücksprungs die nächste Spalte rechts (x499 -> x1063, x499 -> x1159,
	// x499 -> x978). Kein einziger war ein Mangel; gemeldet wurden sie, weil
	// diese Regel einspaltiges Lesen unterstellte.
	//
	// Ausgenommen wird deshalb NUR der Schritt in eine SPÄTERE Spalte - nicht
	// jeder Schritt nach rechts. Die Spaltennummer wird aus der Geometrie des
	// Satzes gerechnet; dadurch bleibt eine Verdrehung INNERHALB einer Spalte
	// meldbar, und hoch UND nach links sowieso.
	/**
	 * Der Satz, in dem BEIDE Elemente stehen. Zwei Sorten zaehlen:
	 *
	 *   - der klassische Spaltensatz (`columns: 2`),
	 *   - der Rastersatz (`display: grid` mit mehr als einer Spur). Genau den
	 *     tragen die Einstellungen seit dem Umbau der Karten:
	 *     core/css/owncloud-online-screens.css ab 6746 setzt
	 *     `grid-template-columns: repeat(2, minmax(0, 1fr))`. Dort stehen
	 *     `columnCount` und `columnWidth` beide auf `auto` - der fruehere Test
	 *     hat den Rastersatz deshalb nie erkannt, und die Ausnahme unten war
	 *     seit dem Umbau wirkungslos. Das am 28.08.2026 abgestellte Artefakt
	 *     ist damit still zurueckgekommen und hat am 10.09.2026 fuenf
	 *     Meldungen erzeugt, die alle keine waren.
	 *
	 * Gesucht wird der naechste GEMEINSAME Satz, nicht der naechste des
	 * ersten Elements: `#emailbutton` steckt in `.section.oco-account`, die
	 * selbst ein Zweispalter ist (owncloud-online-screens.css ab 3690),
	 * `#oco-cloudid` in einer anderen Karte. Erst ueber dem gemeinsamen Satz
	 * `#app-content` ist "welche Spalte" eine sinnvolle Frage.
	 */
	const spurenVon = (st) => {
		if (!st.gridTemplateColumns || st.gridTemplateColumns === 'none') { return null; }
		// Der berechnete Wert nennt die aufgeloesten Spurbreiten: "459px 459px".
		const s = st.gridTemplateColumns.trim().split(/\s+/).map(parseFloat);
		return (s.length > 1 && s.every((w) => !isNaN(w))) ? s : null;
	};
	const istRaster = (st) =>
		(st.display === 'grid' || st.display === 'inline-grid') && !!spurenVon(st);
	const spaltensatzVon = (a, b) => {
		let n = a;
		while (n && n !== document.documentElement) {
			const st = getComputedStyle(n);
			if (((st.columnCount !== 'auto' || st.columnWidth !== 'auto') || istRaster(st))
				&& n.contains(b)) {
				return n;
			}
			n = n.parentElement;
		}
		return null;
	};
	/** Nummer der Spur an der Bildschirmstelle x (0 = links). */
	const spurNummer = (st, sr, x) => {
		const spuren = spurenVon(st);
		const luecke = parseFloat(st.columnGap);
		const g = isNaN(luecke) ? 0 : luecke;
		// Die Spuren beginnen hinter Rahmen und Innenabstand des Satzes.
		let v = x - sr.left - parseFloat(st.borderLeftWidth) - parseFloat(st.paddingLeft);
		for (let i = 0; i < spuren.length; i++) {
			if (v < spuren[i] + g / 2) { return i; }
			v -= spuren[i] + g;
		}
		return spuren.length - 1;
	};
	/** Nummer der Spalte, in der das Element im Satz steht (0 = links). */
	const spaltenNummer = (satz, el) => {
		const sr = satz.getBoundingClientRect();
		const st = getComputedStyle(satz);
		if (istRaster(st)) { return spurNummer(st, sr, el.getBoundingClientRect().left); }
		const luecke = parseFloat(st.columnGap);
		const g = isNaN(luecke) ? 0 : luecke;
		const anzahl = parseInt(st.columnCount, 10);
		const breite = parseFloat(st.columnWidth);
		// Bei columnCount teilt sich die Breite auf, bei columnWidth gibt die
		// Spaltenbreite den Schritt vor.
		const schritt = !isNaN(anzahl) && anzahl > 0
			? (sr.width + g) / anzahl
			: (isNaN(breite) ? 0 : breite + g);
		if (schritt <= 0) { return 0; }
		return Math.floor((el.getBoundingClientRect().left - sr.left + g / 2) / schritt);
	};
	/**
	 * Das Rasterelement des Satzes, in dem das Element steckt. Die
	 * Panel-Huellen der Einstellungen tragen `display: contents`
	 * (owncloud-online-screens.css 6767) und haben gar keinen Kasten - sie
	 * werden uebersprungen, Rasterelement ist die Karte darunter.
	 */
	const zelleVon = (satz, el) => {
		let n = el;
		while (n && n !== satz) {
			const p = n.parentElement;
			if (!p) { return null; }
			if (p === satz || getComputedStyle(p).display === 'contents') { return n; }
			n = p;
		}
		return null;
	};
	/**
	 * Riegel gegen zu viel Nachsicht: geht die Karte ueber MEHR als eine Spur
	 * (`grid-column: 1 / -1` - so die Warnkarte der Administration und
	 * `.oco-account-part`, owncloud-online-screens.css 3711), dann sagt die
	 * x-Lage eines Bedienelements darin nichts ueber eine Spalte aus. Ohne
	 * diesen Riegel verschluckte die Ausnahme echte Verdrehungen INNERHALB
	 * einer Karte - gemessen etwa #emailbutton (x501 y516) -> #selectavatar
	 * (x735 y152) und #mail_smtphost (x978 y862) -> #mail_domain (x1200 y670).
	 */
	const ueberspanntSpuren = (satz, el) => {
		const st = getComputedStyle(satz);
		if (!istRaster(st)) { return false; }
		const z = zelleVon(satz, el);
		if (!z) { return false; }
		const zr = z.getBoundingClientRect();
		if (zr.width <= 0) { return false; }
		const sr = satz.getBoundingClientRect();
		return spurNummer(st, sr, zr.left) !== spurNummer(st, sr, zr.right - 1);
	};

	// Zweite Quelle falscher Meldungen, dieselbe Klasse Fehler: getBoundingClientRect
	// liefert BILDSCHIRMkoordinaten. Der Lauf der Seite selbst kürzt sich
	// heraus - alle Rechtecke werden in einer Schleife gelesen, er verschiebt
	// also beide Seiten jedes Vergleichs gleich. Ein Behälter, der FÜR SICH
	// rollt, tut das nicht: er verschiebt nur seine eigenen Kinder. Ein
	// Bedienelement über einer gerollten Tabelle und das erste Element IN der
	// Tabelle stehen im Dokument dicht beieinander; auf dem Bildschirm liegt
	// das zweite um den Rollstand weiter oben und weiter links - beide
	// Bedingungen des Rücksprungs, ohne dass die Reihenfolge etwas dafür kann.
	//
	// Gerechnet wird deshalb in Dokumentkoordinaten: die Rollstände aller
	// Vorfahren werden wieder aufaddiert. Das verschweigt nichts - anders als
	// ein Überspringen solcher Paare bleibt jede echte Verdrehung meldbar.
	const lage = (el) => {
		const r = el.getBoundingClientRect();
		let links = r.left;
		let oben = r.top;
		let n = el.parentElement;
		while (n && n !== document.body && n !== document.documentElement) {
			if (n.scrollLeft) { links += n.scrollLeft; }
			if (n.scrollTop) { oben += n.scrollTop; }
			n = n.parentElement;
		}
		return { left: links, top: oben };
	};

	const reihenfolge = bedienbar.filter((el) => {
		const r = el.getBoundingClientRect();
		return r.width > 0 && r.height > 0 && el.getAttribute('tabindex') !== '-1';
	});
	let rueckspruenge = 0;
	for (let i = 1; i < reihenfolge.length; i++) {
		if (bereichVon(reihenfolge[i]) !== bereichVon(reihenfolge[i - 1])) {
			continue;
		}
		const a = lage(reihenfolge[i - 1]);
		const b = lage(reihenfolge[i]);
		// Der Wechsel in eine spätere Spalte desselben Satzes ist kein
		// Rücksprung, sondern die Leserichtung selbst.
		const satz = spaltensatzVon(reihenfolge[i - 1], reihenfolge[i]);
		if (satz
			&& !ueberspanntSpuren(satz, reihenfolge[i - 1])
			&& !ueberspanntSpuren(satz, reihenfolge[i])
			&& spaltenNummer(satz, reihenfolge[i]) > spaltenNummer(satz, reihenfolge[i - 1])) {
			continue;
		}
		// Ein Rücksprung ist: deutlich weiter oben UND in einer anderen Spalte.
		if (b.top < a.top - 80 && Math.abs(b.left - a.left) > 200) {
			rueckspruenge++;
			if (rueckspruenge <= 3) {
				melde('warnung', 'Tab-Reihenfolge',
					'Sprung zurueck nach oben (' + Math.round(a.top) + ' -> ' + Math.round(b.top) + ')',
					reihenfolge[i]);
			}
			continue;
		}
		// In einer Zeile muss der Fokus nach rechts wandern. Ein Sprung nach
		// links ist meist "order" im Blatt: das verschiebt das Bild, nicht die
		// Reihenfolge.
		//
		// Verweise im Fliesstext sind ausgenommen: dort entsteht der Sprung
		// durch den Zeilenumbruch, nicht durch die Reihenfolge.
		const imText = reihenfolge[i].tagName === 'A'
			&& reihenfolge[i].closest('p, li, em, small, .section');
		if (!imText && Math.abs(b.top - a.top) < 12 && b.left < a.left - 150) {
			rueckspruenge++;
			if (rueckspruenge <= 3) {
				melde('warnung', 'Tab-Reihenfolge',
					'Sprung nach links in derselben Zeile (x' + Math.round(a.left)
					+ ' -> x' + Math.round(b.left) + ') - meist "order" im Blatt',
					reihenfolge[i]);
			}
		}
	}

	/* ---- Abstände: nichts darf kleben ---------------------------------- */

	const abstandPruefen = (behaelter, mindest) => {
		const kinder = [...behaelter.children].filter(sichtbar);
		for (let i = 1; i < kinder.length; i++) {
			const a = kinder[i - 1].getBoundingClientRect();
			const b = kinder[i].getBoundingClientRect();
			// Nur untereinander oder nebeneinander, nicht überlappend.
			const untereinander = b.top >= a.bottom - 1;
			const nebeneinander = b.left >= a.right - 1;
			const luft = untereinander ? b.top - a.bottom : (nebeneinander ? b.left - a.right : null);
			if (luft !== null && luft < mindest) {
				melde('warnung', 'Abstand',
					Math.round(luft) + ' Pixel zwischen zwei Nachbarn, mindestens ' + mindest + ' erwartet',
					kinder[i]);
			}
		}
	};

	['#oco-sidebar', '.oco-sidebar-foot', '.oco-dash', '#oco-header-actions', '.oco-selectbar-actions']
		.forEach((s) => {
			const el = document.querySelector(s);
			if (el && sichtbar(el)) { abstandPruefen(el, 2); }
		});

	/* ---- Doppelte Kennungen (WCAG 4.1.1) ------------------------------- */

	const zaehler = {};
	document.querySelectorAll('[id]').forEach((el) => {
		zaehler[el.id] = (zaehler[el.id] || 0) + 1;
	});
	Object.keys(zaehler).forEach((kennung) => {
		if (zaehler[kennung] > 1) {
			melde('fehler', 'Doppelte Kennung',
				'id "' + kennung + '" ' + zaehler[kennung] + '-mal vergeben', null);
		}
	});

	/* ---- Statusmeldungen (WCAG 4.1.3) ---------------------------------- */

	// Eine Live-Region muss im Baum stehen, BEVOR der Text hineingeschrieben
	// wird - sonst ueberhoert die Sprachausgabe die erste Meldung.
	const meldeleiste = document.getElementById('notification');
	if (meldeleiste && meldeleiste.getAttribute('aria-live') !== 'polite') {
		melde('fehler', 'Statusmeldung',
			'#notification ohne aria-live="polite"', meldeleiste);
	}
	document.querySelectorAll('span.msg, .msg').forEach((el) => {
		if (!el.getAttribute('aria-live') && !el.getAttribute('role')) {
			melde('fehler', 'Statusmeldung',
				'Meldungsfeld ohne Live-Region (aria-live/role)', el);
		}
	});

	/* ---- Neues Fenster ankuendigen (WCAG 3.2.2) ------------------------ */

	document.querySelectorAll('a[target="_blank"]').forEach((el) => {
		if (ausgeblendetFuerHilfsmittel(el)) { return; }
		const name = (el.getAttribute('aria-label') || el.textContent || '');
		if (name.indexOf('neuem Fenster') === -1 && name.indexOf('new window') === -1) {
			melde('fehler', 'Neues Fenster',
				'Verweis oeffnet ein neues Fenster, sagt es aber nicht an', el);
		}
		// Ein nacktes Pfeilzeichen im Namen wird mitgelesen ("Pfeil nach
		// rechts oben") - es gehoert in ein aria-hidden-Element.
		[...el.childNodes].forEach((kn) => {
			if (kn.nodeType === 3 && kn.nodeValue.indexOf('↗') !== -1) {
				melde('warnung', 'Neues Fenster',
					'Pfeilzeichen steht als Text im Namen', el);
			}
		});
	});

	/* ---- Tabellen: Kopfzellen mit scope (WCAG 1.3.1) ------------------- */

	document.querySelectorAll('table').forEach((tab) => {
		if (!sichtbar(tab)) { return; }
		const koepfe = tab.querySelectorAll('th');
		if (!koepfe.length) {
			melde('warnung', 'Tabelle', 'Tabelle ohne Kopfzellen (th)', tab);
			return;
		}
		koepfe.forEach((th) => {
			if (!th.getAttribute('scope')) {
				melde('warnung', 'Tabelle', 'Kopfzelle ohne scope', th);
			}
		});
	});

	/* ---- legend gehoert in ein fieldset (WCAG 1.3.1) ------------------- */

	document.querySelectorAll('legend').forEach((el) => {
		if (!el.parentElement || el.parentElement.tagName !== 'FIELDSET') {
			melde('fehler', 'Struktur',
				'legend ohne umgebendes fieldset - die Ueberschrift gehoert zu nichts', el);
		}
	});

	/* ---- Beschriftung zeigt ins Leere (WCAG 3.3.2) --------------------- */

	document.querySelectorAll('label[for]').forEach((el) => {
		const ziel = document.getElementById(el.getAttribute('for'));
		if (!ziel) {
			melde('fehler', 'Beschriftung',
				'label for="' + el.getAttribute('for') + '" - dieses Element gibt es nicht', el);
		}
	});

	/* ---- Anker ohne Ziel sind Knoepfe (Hausregel, WCAG 2.1.1) ---------- */

	document.querySelectorAll('a[href="#"], a:not([href])').forEach((el) => {
		if (!sichtbar(el) || ausgeblendetFuerHilfsmittel(el)) { return; }
		if (el.getAttribute('role')) { return; }
		if (el.classList.contains('bwt-skip-link')) { return; }
		// Ein Anker ohne href, der fokussierbare Kinder traegt, ist selbst
		// kein Bedienelement, sondern nur der Rahmen um welche: so baut die
		// Dateiliste die Zeilen des Papierkorbs (apps/files/js/filelist.js,
		// Begruendung dort im Quelltext - mit role="button" wuerden die
		// Aktionen darin als "presentational children" aus dem Baum fallen).
		// Solange die Aktionen einzeln erreichbar sind, ist das kein Mangel.
		if (el.querySelector('a[href], button, [role=button], [tabindex]:not([tabindex="-1"])')) { return; }
		// Der Dateiname einer Zeile, die nirgends hinführt (Papierkorb:
		// gelöschte Dateien lädt man nicht herunter), ist bewusst kein
		// Bedienelement: kein href, kein Tabhalt, die Aktionen der Zeile sind
		// einzeln erreichbar (apps/files/js/filelist.js, Erzeugung von a.name).
		if (el.matches('tr[data-file] a.name:not([href])')) { return; }
		// Ein Anker ohne sichtbare Ausdehnung ist kein Bedienelement, sondern
		// ein Aufhaenger fuer ein Menue - so haengt die Galerie ihr
		// Freigabe-Menue an ein leeres <a class="share"> (0 Pixel breit).
		// Niemand kann darauf klicken; gemeldet gehoert er nicht.
		if (el.getBoundingClientRect().width < 2 || el.getBoundingClientRect().height < 2) { return; }

		// 'fehler', nicht 'warnung': die Hausregel ist verbindlich, und als
		// blosser Hinweis ging der Rest von J20 (Schliesskreuz und Vorschau
		// der Detailleiste) unter - die Leertaste schloss die Leiste nicht.
		melde('fehler', 'Anker als Knopf',
			'Anker ohne Ziel und ohne role="button"', el);
	});

	// Wie viel tatsaechlich gemessen wurde. Ohne diese Zahlen liesse sich
	// "nichts gefunden" nicht von "nichts geprueft" unterscheiden - und genau
	// das ist die Fehlerform, an der dieses Projekt schon viermal vorbeigelaufen
	// ist (siehe tests/visual/messhelfer.js).
	return {
		befunde,
		gemessen: {
			texte: textKnoten.length,
			bedienelemente: bedienbar.length,
			bilder: document.querySelectorAll('img').length,
			ueberschriften: document.querySelectorAll('h1,h2,h3,h4,h5,h6').length
		}
	};
}

// Als Modul geladen (tests/visual/pruefe-a11y-werkzeug.js) wird nur die
// Pruefung gebraucht, nicht der Durchgang ueber alle Seiten.
module.exports = { pruefungImBrowser };

if (require.main !== module) {
	return;
}

(async () => {
	const browser = await chromium.launch();
	// ignoreHTTPSErrors, weil der Server ein selbstsigniertes Zertifikat traegt:
	// ohne diese Zeile bricht der ganze Durchgang schon an der Anmeldeseite ab
	// (ERR_CERT_AUTHORITY_INVALID).
	const kontext = await browser.newContext({
		viewport: { width: 1440, height: 900 },
		ignoreHTTPSErrors: true,
	});
	await kontext.route('**/*', (route) => route.continue({
		headers: Object.assign({}, route.request().headers(), {
			'cache-control': 'no-cache', pragma: 'no-cache',
		}),
	}));
	const seite = await kontext.newPage();

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded', timeout: 90000 });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 90000 }),
		seite.click('#submit'),
	]);

	// Ohne diese Probe läuft der ganze Durchgang gegen die Anmeldeseite und
	// meldet am Ende „nichts gefunden" — der teuerste stille Fehlschlag.
	if (await seite.$('#body-login')) {
		console.error('Anmeldung fehlgeschlagen. Benutzer/Passwort prüfen '
			+ '(OC_USER, OC_PASSWORD).');
		await browser.close();
		process.exit(2);
	}

	let fehler = 0;
	let warnungen = 0;
	let leer = 0;

	const SEITEN = VORGEGEBEN.length ? VORGEGEBEN : await seitenFinden(seite, BASIS);
	console.log('\n' + SEITEN.length + ' Seiten gefunden.');

	for (const pfad of SEITEN) {
		await seite.goto(BASIS + pfad, { waitUntil: 'domcontentloaded', timeout: 90000 });
		await seite.waitForTimeout(1500);
		try {
			await seite.waitForLoadState('networkidle', { timeout: 30000 });
		} catch (e) { /* weiter */ }
		await seite.waitForTimeout(800);

		// Die Detailleiste aufklappen, wo es eine gibt.
		//
		// Sie ist ein eigener Teil der Oberflaeche mit eigenen Vorlagen
		// (apps/files/js/detailsview.js, mainfileinfodetailview.js) und stand
		// bisher in keinem einzigen Durchgang - der Rest von J20 (zwei Anker
		// ohne Rolle) konnte von dieser Suite gar nicht gefunden werden.
		// Geoeffnet wird ueber die vorhandene Aktion der ersten Zeile; es
		// entsteht nichts und es wird nichts gespeichert.
		try {
			const offen = await seite.evaluate(() => {
				const liste = window.OCA && OCA.Files && OCA.Files.App && OCA.Files.App.fileList;
				const zeile = document.querySelector('#fileList tr[data-file]');
				if (!liste || !zeile || typeof liste.showDetailsView !== 'function') {
					return false;
				}
				liste.showDetailsView(zeile.getAttribute('data-file'));
				return true;
			});
			if (offen) { await seite.waitForTimeout(900); }
		} catch (e) { /* keine Dateiliste auf dieser Seite */ }

		// Manche Seiten leiten nach dem Laden noch weiter (die Dateien-App
		// wechselt die Ansicht, die Einstellungen springen auf einen Abschnitt).
		// Trifft das die Auswertung, stirbt sie mit "Execution context was
		// destroyed" und der ganze Durchgang bricht ab - zuletzt nach
		// achtundzwanzig geprüften Seiten. Ein zweiter Versuch nach der
		// Weiterleitung genügt.
		let ergebnis;
		try {
			ergebnis = await seite.evaluate(pruefungImBrowser);
		} catch (e) {
			if (!/Execution context was destroyed|navigation/i.test(String(e.message || e))) {
				throw e;
			}
			console.log('\n== ' + pfad + ' ==');
			console.log('   (Seite hat weitergeleitet, zweiter Versuch)');
			await seite.waitForTimeout(2000);
			ergebnis = await seite.evaluate(pruefungImBrowser);
		}
		const befunde = ergebnis.befunde;
		const g = ergebnis.gemessen;
		console.log('\n== ' + pfad + ' ==');
		console.log('   gemessen: ' + g.texte + ' Textstellen, ' + g.bedienelemente
			+ ' Bedienelemente, ' + g.bilder + ' Bilder, '
			+ g.ueberschriften + ' Ueberschriften');
		// Eine Seite ohne Text und ohne Bedienelement hat nicht geladen. Das
		// ist ein Befund, kein Freispruch.
		if (g.bedienelemente === 0 && g.texte === 0) {
			leer++;
			console.log('   NICHTS GEMESSEN - Seite nicht geladen?');
			continue;
		}
		if (!befunde.length) {
			console.log('   nichts gefunden');
			continue;
		}
		// Gleiche Befunde zusammenfassen, sonst ertrinkt man in Wiederholungen.
		const gebuendelt = new Map();
		befunde.forEach((b) => {
			const k = b.art + '|' + b.regel + '|' + b.text;
			if (!gebuendelt.has(k)) { gebuendelt.set(k, { ...b, anzahl: 0, orte: [] }); }
			const e = gebuendelt.get(k);
			e.anzahl++;
			if (e.orte.length < 3 && b.wo) { e.orte.push(b.wo); }
		});
		[...gebuendelt.values()]
			.sort((a, b) => (a.art === b.art ? b.anzahl - a.anzahl : a.art === 'fehler' ? -1 : 1))
			.forEach((b) => {
				if (b.art === 'fehler') { fehler += b.anzahl; } else { warnungen += b.anzahl; }
				console.log('   ' + (b.art === 'fehler' ? 'FEHLER ' : 'Hinweis')
					+ ' [' + b.regel + '] ' + b.text
					+ (b.anzahl > 1 ? '  (' + b.anzahl + '×)' : '')
					+ (b.orte.length ? '  → ' + b.orte.join(', ') : ''));
			});
	}

	await browser.close();
	console.log('\n  ' + fehler + ' Fehler, ' + warnungen + ' Hinweise'
		+ (leer ? ', ' + leer + ' Seiten ohne Messung' : '') + '.');
	// Eine Seite, auf der nichts gemessen wurde, ist kein Freispruch. Sie
	// zaehlt deshalb wie ein Fehler - sonst koennte der Lauf still weniger
	// pruefen und trotzdem gruen melden.
	console.log('  Geprueft: Kontrast, Namen, Alternativtexte, Zielgroessen, '
		+ 'Anker ohne href, Kontrast von Begrenzungen, Landmarken, '
		+ 'Ueberschriftenebenen, Sprache, Tab-Reihenfolge, Abstaende.');
	console.log('  NICHT geprueft: ob eine Bedienung per Tastatur zum Ziel fuehrt, '
		+ 'ob der Fokus nach einer Aktion erhalten bleibt, ob Texte verstaendlich '
		+ 'sind und ob die Reihenfolge sinnvoll ist.\n');
	process.exit((fehler || leer) ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
