/**
 * Prueft das Barrierefreiheitswerkzeug selbst.
 *
 * Ein Durchgang, der ueber neunundzwanzig Seiten "0 Fehler" meldet, ist nur so
 * viel wert wie der Beweis, dass er ueberhaupt etwas finden kann. Genau den
 * liefert dieser Lauf: er baut in eine geladene Seite Verstoesse ein, von denen
 * jeder einzelne bekannt ist, und verlangt, dass sie gemeldet werden.
 *
 * Faellt hier etwas durch, ist nicht die Oberflaeche in Ordnung - dann ist die
 * Pruefung blind.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
'use strict';

const { chromium } = require('playwright');
const { pruefungImBrowser } = require('./barrierefreiheit');
const { IM_BROWSER } = require('./pruefe-tabweg');
const { pruefe, pruefeWahr, bericht } = require('./messhelfer');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-a11y-werkzeug.js');
	process.exit(2);
}

const s = [];

/** Baut die Verstoesse ein und gibt zurueck, was danach gemeldet wird. */
function verstoesseEinbauen() {
	const buehne = document.createElement('div');
	buehne.id = 'oco-a11y-probe';
	buehne.style.cssText = 'position:relative;background:#ffffff;padding:20px;';

	// 1. Kontrast: helles Grau auf Weiss ergibt rund 1,6:1.
	const blass = document.createElement('p');
	blass.style.cssText = 'color:#cccccc;background:#ffffff;font-size:14px;';
	blass.textContent = 'Absichtlich blasser Text fuer die Gegenprobe';
	buehne.appendChild(blass);

	// 2. Bedienelement ohne zugaenglichen Namen.
	const stumm = document.createElement('button');
	stumm.style.cssText = 'width:40px;height:40px;';
	buehne.appendChild(stumm);

	// 3. Bild ohne alt.
	const bild = document.createElement('img');
	bild.src = OC.imagePath('core', 'logo.svg');
	bild.style.cssText = 'width:40px;height:40px;';
	bild.removeAttribute('alt');
	buehne.appendChild(bild);

	// 4. Anker ohne href, ohne role, ohne tabindex - mit der Tastatur nicht
	// erreichbar. Genau so war "Trennen" in der Geraeteliste gebaut.
	const totlink = document.createElement('a');
	totlink.textContent = 'Aktion ohne Tastaturweg';
	buehne.appendChild(totlink);

	// 5. Bedienelement mit einem Rahmen, der sich kaum abhebt (1,28:1) -
	// WCAG 1.4.11 verlangt 3:1 fuer die Begrenzung.
	const blasserRahmen = document.createElement('button');
	blasserRahmen.textContent = 'Rahmen zu blass';
	blasserRahmen.style.cssText = 'border:1px solid #dfe4ea;background:#ffffff;'
		+ 'color:#41567a;height:34px;padding:0 14px;min-height:0;';
	buehne.appendChild(blasserRahmen);

	// 6. Zu kleines Bedienziel (unter 24 x 24).
	const winzig = document.createElement('button');
	winzig.textContent = 'x';
	winzig.style.cssText = 'width:12px;height:12px;padding:0;min-height:0;min-width:0;'
		+ 'font-size:8px;line-height:1;border:0;background:#000000;color:#ffffff;';
	buehne.appendChild(winzig);

	document.body.appendChild(buehne);
}

/**
 * Die Gegenproben zur Tab-Reihenfolge.
 *
 * Am 28.08.2026 sind zwei Messfehler dieser Regel behoben worden. Eine
 * Korrektur, die nur die Meldungen verschwinden lässt, wäre eine Blendung des
 * Prüfers - deshalb steht neben jedem entschärften Fall ein echter, der
 * weiter auffallen MUSS.
 *
 * Vier Bühnen, jede mit `position:relative` und absolut gesetzten
 * Bedienelementen, damit die Lage exakt ist:
 *
 *   1. SPALTENSATZ, richtig gelesen  - Sprung hoch und in die nächste Spalte.
 *      Darf NICHT gemeldet werden (so sieht jede Einstellungsseite aus).
 *   2. SPALTENSATZ, verdreht         - Sprung hoch und nach LINKS, also
 *      zurück in die vorige Spalte. MUSS gemeldet werden.
 *   3. GEROLLTER BEHÄLTER            - ein Bedienelement über einem Behälter,
 *      der nach rechts unten gerollt ist, und das erste darin. Auf dem
 *      Bildschirm liegt es weit oben links, im Dokument dicht daneben. Darf
 *      NICHT gemeldet werden.
 *   4. OHNE SPALTENSATZ, verdreht    - Sprung hoch und quer. MUSS gemeldet
 *      werden; das ist der Fall, für den die Regel da ist.
 *
 * Jedes Ziel trägt eine eigene Kennung, damit sich die Meldungen zuordnen
 * lassen. Die Bühnen hängen direkt am Körper: der Prüfer vergleicht nur
 * innerhalb desselben Bereichs, und `document.body` ist ein eigener.
 */
function tabProbenEinbauen() {
	const knopf = (id, links, oben, text) => {
		const k = document.createElement('button');
		k.id = id;
		k.textContent = text || id;
		k.style.cssText = 'position:absolute;left:' + links + 'px;top:' + oben + 'px;'
			+ 'width:120px;height:32px;border:1px solid #000000;background:#ffffff;'
			+ 'color:#000000;font-size:12px;';
		return k;
	};
	const buehne = (id, hoehe, zusatz) => {
		const d = document.createElement('div');
		d.id = id;
		d.style.cssText = 'position:relative;width:1000px;height:' + hoehe + 'px;'
			+ 'background:#ffffff;margin:40px 0;' + (zusatz || '');
		return d;
	};

	const halter = document.createElement('div');
	halter.id = 'oco-tabprobe';

	// 1. Spaltensatz, richtig gelesen: unten links -> oben rechts.
	const b1 = buehne('probe-satz-gut', 600, 'columns:2;column-gap:20px;');
	b1.appendChild(knopf('satz-gut-1', 0, 500, 'Spalte 1 unten'));
	b1.appendChild(knopf('satz-gut-2', 600, 20, 'Spalte 2 oben'));
	halter.appendChild(b1);

	// 2. Spaltensatz, verdreht: unten RECHTS -> oben LINKS.
	const b2 = buehne('probe-satz-schlecht', 600, 'columns:2;column-gap:20px;');
	b2.appendChild(knopf('satz-schlecht-1', 600, 500, 'Spalte 2 unten'));
	b2.appendChild(knopf('satz-schlecht-2', 0, 20, 'Spalte 1 oben'));
	halter.appendChild(b2);

	// 3. Gerollter Behälter: davor ein Knopf, darin einer - im Dokument dicht
	//    beieinander, auf dem Bildschirm weit oben links.
	const b3 = buehne('probe-rollen', 400);
	b3.appendChild(knopf('rollen-davor', 0, 0, 'vor der Tabelle'));
	const rollbar = document.createElement('div');
	rollbar.id = 'probe-rollbehaelter';
	rollbar.style.cssText = 'position:absolute;left:0;top:60px;width:400px;height:300px;'
		+ 'overflow:auto;border:1px solid #000000;';
	const innen = document.createElement('div');
	innen.style.cssText = 'position:relative;width:1600px;height:1400px;';
	innen.appendChild(knopf('rollen-darin', 0, 0, 'erste Zelle'));
	rollbar.appendChild(innen);
	b3.appendChild(rollbar);
	halter.appendChild(b3);

	// 4. Ohne Spaltensatz, verdreht: unten links -> oben rechts. Genau der
	//    Fall, den die Regel finden soll.
	const b4 = buehne('probe-quer', 600);
	b4.appendChild(knopf('quer-1', 0, 500, 'unten links'));
	b4.appendChild(knopf('quer-2', 700, 20, 'oben rechts'));
	halter.appendChild(b4);

	document.body.appendChild(halter);

	// Erst nach dem Einhängen rollen, sonst hat der Behälter keinen Rollweg.
	rollbar.scrollLeft = 900;
	rollbar.scrollTop = 900;
	return { rollLinks: rollbar.scrollLeft, rollOben: rollbar.scrollTop };
}

/* ==========================================================================
 * Gegenproben zum FOKUSRAHMEN (pruefe-tabweg.js, Regel "jeder Halt trägt
 * einen Rahmen")
 *
 * Am 31.08.2026 hat die Regel gelernt, dass der Rahmen auch auf einem
 * NACHKOMMEN des fokussierten Elements liegen darf. Anlass: die Sortierköpfe
 * der Dateiliste stehen auf width:100%, ein Ring an ihrer Kante lief quer
 * über die ganze Spalte; er sitzt jetzt an der Beschriftung IM Knopf.
 *
 * Am 01.09.2026 ist eine zweite Lockerung dazugekommen: der Rahmen darf auch
 * auf einem VORFAHREN liegen, wenn dieser das umschließende Bedienelement ist.
 * Anlass: das Aufklappfeld (select2). Fokussierbar ist dort das Mini-Suchfeld
 * IM Kasten, das mit jeder Auswahl schrumpft - ein Ring darum säße mitten im
 * Feld. Gerahmt wird deshalb der Container.
 *
 * Eine Lockerung, die nur Meldungen verschwinden lässt, wäre eine Blendung
 * des Prüfers. Deshalb stehen hier zwölf Fälle nebeneinander: vier, die
 * NICHT gemeldet werden dürfen, und acht, die weiter auffallen MÜSSEN.
 *
 * Für die Vorfahren-Regel steht jeder ihrer drei Riegel einzeln auf der
 * Bühne - jeweils als Fall, der ohne den Riegel durchkäme:
 *   9  dauerhafter Rahmen am Vorfahren   (Riegel a: durch DIESEN Fokus)
 *  11  Ring läuft durch das Element      (Riegel b: umschließt sichtbar)
 *  10  zwei Halte im selben Kasten       (Riegel c: eindeutig)
 *  12  Vorfahr trägt nur einen Schatten  (am Vorfahren zählt nur outline)
 *
 * Die Bühne bringt ihr eigenes CSS mit und läuft auf einer leeren Seite -
 * geprüft wird das WERKZEUG, nicht die Produktoberfläche. Sonst hänge das
 * Ergebnis an der zentralen Fokusregel der Schale, die alles mit !important
 * überschreibt.
 * ====================================================================== */
const RING_BUEHNE = `<!doctype html><html lang="de"><head><meta charset="utf-8">
<title>Gegenproben Fokusrahmen</title>
<style>
  body { margin: 0; padding: 20px; background: #ffffff;
         font: 14px/1.4 system-ui, sans-serif; color: #1f2733; }
  button, input { display: block; margin: 12px 0; box-sizing: border-box; }
  button { width: 220px; height: 34px; background: #ffffff; color: #1f2733;
           border: 1px solid #1f2733; font: inherit; }

  /* 1. Ring am fokussierten Element selbst - der Normalfall. */
  #p1:focus-visible { outline: 2px solid #00584a; outline-offset: 2px; }

  /* 2. Ring auf einem KIND. Genau die Bauart der Sortierköpfe. */
  #p2:focus-visible { outline: none; }
  #p2:focus-visible > span { outline: 2px solid #00584a; outline-offset: 2px; }

  /* 3. Ring auf dem ::before der BESCHRIFTUNG. So sind die Auswahlkästchen
        der Listen gebaut: das Kästchen selbst ist durchsichtig. */
  #p3 { position: absolute; width: 16px; height: 16px; margin: 0; opacity: 0; }
  #p3lab::before { content: ''; display: inline-block; width: 16px; height: 16px;
                   border: 1px solid #1f2733; vertical-align: middle; }
  #p3:focus-visible + label::before { outline: 2px solid #00584a; outline-offset: 2px; }

  /* 4. GAR KEIN Ring. */
  #p4:focus-visible { outline: none; box-shadow: none; }

  /* 5. Ring mit outline-width 0 - eine Regel, die dasteht und nichts zeichnet. */
  #p5:focus-visible { outline: 0 solid #00584a; box-shadow: none; }

  /* 6. Ring, den der overflow eines Vorfahren abschneidet. */
  #p6huelle { overflow: hidden; width: 220px; height: 34px; margin: 12px 0; }
  #p6 { margin: 0; }
  #p6:focus-visible { outline: 2px solid #00584a; outline-offset: 2px; }

  /* 7. Ein Kind mit einem DAUERHAFTEN Ring. Er steht auch ohne Fokus da und
        ist damit kein Fokusindikator - er darf den fehlenden nicht verdecken. */
  #p7:focus-visible { outline: none; box-shadow: none; }
  #p7 > span { outline: 2px solid #8a8a8a; outline-offset: 2px; }

  /* Die Hüllen der Vorfahren-Proben sehen alle gleich aus - ein Kasten mit
     einem schmalen Feld darin. Nur der Ring unterscheidet sich. */
  .huelle { width: 220px; margin: 12px 0; padding: 4px; box-sizing: border-box;
            border: 1px solid #1f2733; background: #ffffff; }
  .huelle input { display: inline-block; width: 60px; height: 24px; margin: 0;
                  border: 0; background: transparent; font: inherit; }
  .huelle input:focus-visible { outline: none; box-shadow: none; }

  /* 8. Ring auf dem umschließenden Bedienelement. Genau die Bauart des
        Aufklappfeldes: fokussiert ist das schmale Feld, gerahmt der Kasten. */
  #p8huelle:focus-within { outline: 2px solid #00584a; outline-offset: 2px; }

  /* 9. Der Vorfahr trägt seinen Ring DAUERHAFT - auch ohne Fokus. Er ist
        damit kein Fokusindikator und darf den fehlenden nicht verdecken. */
  #p9huelle { outline: 2px solid #8a8a8a; outline-offset: 2px; }

  /* 10. Derselbe Ring am Vorfahren, aber ZWEI Halte darin. Ein Ring, der für
         beide gleich aussieht, sagt nicht, welcher den Fokus hat. */
  #p10huelle:focus-within { outline: 2px solid #00584a; outline-offset: 2px; }

  /* 11. Der Ring des Vorfahren liegt so weit innen, dass er QUER durch das
         fokussierte Feld läuft - er umschließt es nicht. */
  #p11huelle { position: relative; height: 60px; }
  #p11huelle:focus-within { outline: 2px solid #00584a; outline-offset: -25px; }
  #p11 { position: absolute; left: 4px; top: 4px; width: 200px; }

  /* 12. Der Vorfahr trägt nur einen Schatten. Am fokussierten Element selbst
         zählt ein Schatten, am Vorfahren nicht - dort ist die Geometrie des
         Ringes das Beweisstück, und die hat nur eine outline. */
  #p12huelle:focus-within { box-shadow: 0 0 0 3px #00584a; }
</style></head><body>
  <button id="p1">Ring am Element</button>
  <button id="p2"><span>Ring am Kind</span></button>
  <input type="checkbox" id="p3"><label id="p3lab" for="p3">Ring am ::before</label>
  <button id="p4">Kein Ring</button>
  <button id="p5">Ring mit Breite 0</button>
  <div id="p6huelle"><button id="p6">Ring abgeschnitten</button></div>
  <button id="p7"><span>Dauerhafter Ring am Kind</span></button>
  <div class="huelle" id="p8huelle"><input id="p8" type="text"></div>
  <div class="huelle" id="p9huelle"><input id="p9" type="text"></div>
  <div class="huelle" id="p10huelle"><input id="p10a" type="text"><input id="p10b" type="text"></div>
  <div class="huelle" id="p11huelle"><input id="p11" type="text"></div>
  <div class="huelle" id="p12huelle"><input id="p12" type="text"></div>
</body></html>`;

/* Die Regel, WIE SIE VOR dem 31.08.2026 aussah - Wort für Wort aus der alten
   Fassung von halt()/ersatzRahmen(). Sie steht hier, damit belegt ist, dass
   die neue Fassung anders ausgeht: ohne diesen Vergleich prüfte die Bühne
   nur sich selbst. */
const ALTE_REGEL = function () {
	var el = document.activeElement;
	if (!el || el === document.body) {
		return '';
	}
	var st = getComputedStyle(el);
	var breite = parseFloat(st.outlineWidth) || 0;
	var stil = st.outlineStyle;
	var eigen = (stil !== 'none' && breite > 0) || (st.boxShadow && st.boxShadow !== 'none');
	var deck = 1, k = el;
	while (k && k !== document.documentElement) {
		deck *= parseFloat(getComputedStyle(k).opacity);
		k = k.parentElement;
	}
	var ersatz = '';
	var lab = el.id ? document.querySelector('label[for="' + CSS.escape(el.id) + '"]') : null;
	if (!lab && el.nextElementSibling && el.nextElementSibling.tagName === 'LABEL') {
		lab = el.nextElementSibling;
	}
	var deckLab = 1, kk = lab;
	while (kk && kk !== document.documentElement) {
		deckLab *= parseFloat(getComputedStyle(kk).opacity);
		kk = kk.parentElement;
	}
	if (lab && deckLab >= 0.05) {
		var stellen = ['::before', '::after', null];
		for (var i = 0; i < stellen.length; i++) {
			var sl = getComputedStyle(lab, stellen[i] || undefined);
			if (sl.outlineStyle !== 'none' && parseFloat(sl.outlineWidth) > 0) {
				ersatz = 'Beschriftung' + (stellen[i] || '') + ' ' + sl.outlineWidth;
				break;
			}
			if (sl.boxShadow && sl.boxShadow !== 'none') {
				ersatz = 'Beschriftung' + (stellen[i] || '') + ' Schatten';
				break;
			}
		}
	}
	return (eigen && deck > 0.05)
		? (st.outlineWidth + ' ' + stil + ' ' + st.outlineColor + ' @' + st.outlineOffset)
		: (ersatz || '');
};

/** Führt die Bühne durch und gibt je Probe { neu, alt } zurück. */
async function ringProben(browser) {
	const seite = await browser.newPage({ viewport: { width: 800, height: 700 } });
	try {
		await seite.setContent(RING_BUEHNE, { waitUntil: 'load' });
		await seite.evaluate(IM_BROWSER);
		// Solange nichts den Fokus hat: aufnehmen, welche Rahmen dauerhaft
		// dastehen. Ohne diesen Stand könnte Probe 7 durchrutschen.
		const dauerhaft = await seite.evaluate(() => window.__tabweg.ringeVorher());
		const raus = { dauerhaft };
		// Mit der TASTATUR fokussieren: nach einem Mausklick greift
		// :focus-visible in Chrome nicht.
		// Dreizehn Halte: p1..p7, dann die fünf Vorfahren-Proben, von denen
		// eine (10) zwei Felder hat.
		for (let i = 1; i <= 13; i++) {
			await seite.keyboard.press('Tab');
			await seite.evaluate(() => window.__tabweg.ruhig());
			const id = await seite.evaluate(() => document.activeElement.id);
			raus[id] = {
				neu: await seite.evaluate((n) => window.__tabweg.halt(n), i),
				alt: await seite.evaluate(ALTE_REGEL)
			};
		}
		return raus;
	} finally {
		await seite.close();
	}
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

		await seite.goto(`${BASIS}/index.php/apps/dashboard/`, { waitUntil: 'domcontentloaded' });
		await seite.waitForTimeout(2500);

		// Erst der Ausgangszustand: die Seite selbst muss sauber sein, sonst
		// laesst sich der Zuwachs nicht zuordnen.
		const vorher = await seite.evaluate(pruefungImBrowser);
		// Gezaehlt werden Fehler; Hinweise duerfen stehen (etwa der Rahmen
		// einer Karte, deren Text die Erkennbarkeit traegt).
		const fehlerVorher = vorher.befunde.filter((b) => b.art === 'fehler');
		pruefe(s, 'Die Seite ist vor dem Eingriff ohne Fehler',
			fehlerVorher.length, 0,
			fehlerVorher.slice(0, 3).map((b) => b.regel + ': ' + b.text).join(' | '));
		pruefeWahr(s, 'und es wurde etwas gemessen',
			vorher.gemessen.texte > 0 && vorher.gemessen.bedienelemente > 0,
			JSON.stringify(vorher.gemessen));

		await seite.evaluate(verstoesseEinbauen);
		await seite.waitForTimeout(300);
		const nachher = await seite.evaluate(pruefungImBrowser);

		const regeln = nachher.befunde.map((b) => b.regel);
		const zaehle = (name) => regeln.filter((r) => r === name).length;

		pruefeWahr(s, 'Der blasse Text faellt unter Kontrast auf',
			zaehle('Kontrast') > 0, zaehle('Kontrast') + ' Meldungen');
		pruefeWahr(s, 'Der namenlose Knopf faellt auf',
			zaehle('Name') > 0, zaehle('Name') + ' Meldungen');
		pruefeWahr(s, 'Das Bild ohne alt faellt auf',
			zaehle('Alternativtext') > 0, zaehle('Alternativtext') + ' Meldungen');
		pruefeWahr(s, 'Das zu kleine Bedienziel faellt auf',
			zaehle('Trefferfläche') > 0, zaehle('Trefferfläche') + ' Meldungen');
		pruefeWahr(s, 'Der Anker ohne Tastaturweg faellt auf',
			zaehle('Tastaturweg') > 0, zaehle('Tastaturweg') + ' Meldungen');
		pruefeWahr(s, 'Der zu blasse Rahmen faellt auf',
			zaehle('Kontrast der Begrenzung') > 0,
			zaehle('Kontrast der Begrenzung') + ' Meldungen');

		pruefeWahr(s, 'Insgesamt meldet der Lauf mehr als vorher',
			nachher.befunde.length > vorher.befunde.length,
			vorher.befunde.length + ' vorher, ' + nachher.befunde.length + ' nachher');
		// Der Anker ohne Tastaturweg ist ein Fehler, kein Hinweis - er ist mit
		// der Tastatur schlicht nicht erreichbar.
		pruefeWahr(s, 'Der Tastaturweg zaehlt als Fehler',
			nachher.befunde.some((b) => b.regel === 'Tastaturweg' && b.art === 'fehler'));

		// Welche Regelnamen tatsaechlich vorkamen - fuer den Fall, dass eine
		// Regel anders heisst als hier erwartet.
		if (s.some((e) => !e.ok)) {
			console.log('\nGemeldete Regeln: '
				+ [...new Set(regeln)].join(', '));
		}

		/* ---- Tab-Reihenfolge: entschärft, aber nicht blind --------------
		 * Auf einer FRISCHEN Seite, damit die Bühne oben nicht mitzählt -
		 * die Regel deckelt bei drei Meldungen je Seite. */
		await seite.goto(`${BASIS}/index.php/apps/dashboard/`, { waitUntil: 'domcontentloaded' });
		await seite.waitForFunction(() => document.readyState === 'complete');
		const rollstand = await seite.evaluate(tabProbenEinbauen);
		pruefeWahr(s, 'Der Probebehaelter ist wirklich gerollt',
			rollstand.rollLinks > 0 && rollstand.rollOben > 0, JSON.stringify(rollstand));

		const tab = await seite.evaluate(pruefungImBrowser);
		const tabWo = tab.befunde
			.filter((b) => b.regel === 'Tab-Reihenfolge')
			.map((b) => b.wo);
		const gemeldet = (id) => tabWo.some((w) => w.indexOf('#' + id) >= 0);

		pruefeWahr(s, 'Spaltensatz: der Schritt in die naechste Spalte gilt NICHT als Sprung',
			!gemeldet('satz-gut-2'), tabWo.join(', ') || 'nichts gemeldet');
		pruefeWahr(s, 'Spaltensatz: der Schritt ZURUECK in die vorige Spalte gilt sehr wohl',
			gemeldet('satz-schlecht-2'), tabWo.join(', ') || 'nichts gemeldet');
		pruefeWahr(s, 'Gerollter Behaelter: der Rollstand erzeugt keinen Sprung',
			!gemeldet('rollen-darin'), tabWo.join(', ') || 'nichts gemeldet');
		pruefeWahr(s, 'Ohne Spaltensatz bleibt der echte Quersprung eine Meldung',
			gemeldet('quer-2'), tabWo.join(', ') || 'nichts gemeldet');

		/* ---- Fokusrahmen: entschärft, aber nicht blind ----------------- */
		const rp = await ringProben(browser);
		const hatRing = (id) => !!(rp[id] && rp[id].neu && rp[id].neu.rahmen);
		const wo = (id) => (rp[id] && rp[id].neu ? (rp[id].neu.rahmen || '(kein Rahmen)') : 'Probe fehlt');

		pruefeWahr(s, 'Ring am fokussierten Element selbst: keine Meldung',
			hatRing('p1'), wo('p1'));
		pruefeWahr(s, 'Ring auf einem Kind (span): keine Meldung',
			hatRing('p2'), wo('p2'));
		pruefeWahr(s, 'und das Werkzeug nennt den Träger beim Namen',
			/Nachkomme/.test(wo('p2')), wo('p2'));
		pruefeWahr(s, 'Ring auf dem ::before der Beschriftung: keine Meldung',
			hatRing('p3'), wo('p3'));
		pruefeWahr(s, 'GAR KEIN Ring: wird gemeldet',
			!hatRing('p4'), wo('p4'));
		pruefeWahr(s, 'Ring mit outline-width 0: wird gemeldet',
			!hatRing('p5'), wo('p5'));
		pruefeWahr(s, 'Abgeschnittener Ring: der Rahmen zählt, der Beschnitt wird gemeldet',
			hatRing('p6') && rp.p6.neu.schnitt.length > 0,
			wo('p6') + ' / ' + (rp.p6 ? rp.p6.neu.schnitt.join(' | ') : '-'));
		pruefeWahr(s, 'Ein DAUERHAFTER Ring am Kind zählt nicht als Fokusrahmen',
			!hatRing('p7'), wo('p7'));
		pruefeWahr(s, 'und der Stand vor dem Fokus wurde wirklich aufgenommen',
			rp.dauerhaft > 0, rp.dauerhaft + ' Elemente mit dauerhaftem Rahmen');

		/* ---- Der Ring auf dem umschließenden Bedienelement -------------
		 * Ein Fall, der durchgehen MUSS - und vier, an denen jeder einzelne
		 * Riegel der Regel belegt wird. Ohne diese vier wäre die Lockerung
		 * ein Freibrief für jedes Element in einem gerahmten Kasten. */
		pruefeWahr(s, 'Ring auf dem umschließenden Kasten: keine Meldung',
			hatRing('p8'), wo('p8'));
		pruefeWahr(s, 'und das Werkzeug nennt den Träger beim Namen',
			/Vorfahr/.test(wo('p8')), wo('p8'));
		pruefeWahr(s, 'Riegel a - ein DAUERHAFTER Ring am Vorfahren zählt nicht',
			!hatRing('p9'), wo('p9'));
		pruefeWahr(s, 'Riegel c - zwei Halte im selben Kasten: beide werden gemeldet',
			!hatRing('p10a') && !hatRing('p10b'),
			wo('p10a') + ' / ' + wo('p10b'));
		pruefeWahr(s, 'Riegel b - ein Ring quer durch das Element umschließt es nicht',
			!hatRing('p11'), wo('p11'));
		pruefeWahr(s, 'Am Vorfahren zählt ein bloßer Schatten nicht',
			!hatRing('p12'), wo('p12'));
		// Die Bühne muss auch wirklich gebaut haben, was sie behauptet -
		// sonst bestünden 9 bis 12 aus dem falschen Grund.
		pruefeWahr(s, 'Die Vorfahren-Bühne hat alle sechs Halte geliefert',
			['p8', 'p9', 'p10a', 'p10b', 'p11', 'p12'].every((id) => rp[id]),
			Object.keys(rp).join(', '));

		/* Der Nachweis, dass die Änderung überhaupt etwas bewirkt: mit der
		   ALTEN Regel fällt genau die Probe durch, für die sie gebaut
		   wurde - und die Muss-Meldungen bleiben in beiden Fassungen. */
		pruefeWahr(s, 'Die ALTE Regel hätte den Ring am Kind übersehen',
			rp.p2 && rp.p2.alt === '', '"' + (rp.p2 ? rp.p2.alt : '?') + '"');
		pruefeWahr(s, 'Die ALTE Regel hätte den Ring am umschließenden Kasten übersehen',
			rp.p8 && rp.p8.alt === '', '"' + (rp.p8 ? rp.p8.alt : '?') + '"');
		pruefeWahr(s, 'Die ALTE Regel sah die anderen Fälle genauso',
			rp.p1 && rp.p1.alt !== '' && rp.p3 && rp.p3.alt !== ''
			&& rp.p4.alt === '' && rp.p5.alt === '',
			['p1:' + rp.p1.alt, 'p3:' + rp.p3.alt, 'p4:' + rp.p4.alt, 'p5:' + rp.p5.alt].join(' | '));
	} finally {
		await browser.close();
	}

	const fehler = bericht(s, 'Das Barrierefreiheitswerkzeug selbst');
	process.exit(fehler ? 1 : 0);
})();
