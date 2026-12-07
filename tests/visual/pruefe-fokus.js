/**
 * Prüft den Fokusindikator (WCAG 2.1 SC 1.4.11) an der laufenden Instanz.
 *
 * Zwei Dinge, die getrennt schiefgehen können:
 *   1. Der Ring ist zu blass -- gemessen wird der Kontrast der Ringfarbe
 *      gegen die Fläche dahinter; gefordert sind 3:1.
 *   2. Der Ring ist da, aber ein Vorfahre mit `overflow: hidden` schneidet
 *      ihn ab. Dafür wird geprüft, ob das fokussierte Element mitsamt Ring
 *      innerhalb der Grenzen jedes klippenden Vorfahren liegt.
 *
 * Aufruf: node tests/visual/pruefe-fokus.js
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
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-fokus.js');
	process.exit(2);
}

/** Seiten und jeweils die Bereiche, durch die getabbt wird. */
const SEITEN = [
	['Dateien', '/index.php/apps/files/'],
	['Start', '/index.php/apps/dashboard/'],
	['Einstellungen', '/index.php/settings/personal'],
	['Papierkorb', '/index.php/apps/files/?view=trashbin'],
];

let fehler = 0;
const melde = (ok, was, zusatz) => {
	console.log((ok ? '  ok   ' : '  FEHL ') + was + (zusatz ? '   ' + zusatz : ''));
	if (!ok) { fehler++; }
};

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const seite = await kontext.newPage();

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'domcontentloaded' }),
		seite.click('#submit'),
	]);
	if (await seite.$('#body-login')) {
		console.error('Anmeldung fehlgeschlagen.');
		await browser.close();
		process.exit(2);
	}

	for (const [name, pfad] of SEITEN) {
		console.log('\n== ' + name + ' ==');
		await seite.goto(BASIS + pfad, { waitUntil: 'domcontentloaded' });
		await seite.waitForTimeout(2500);

		const befund = await seite.evaluate(async () => {
			/* --- Farbrechnung nach WCAG 2.1 --------------------------------- */
			const zuRgb = (f) => {
				const m = /rgba?\(([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\)/.exec(f || '');
				if (!m) { return null; }
				return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
			};
			const ueber = (v, h) => ({
				r: v.r * v.a + h.r * (1 - v.a),
				g: v.g * v.a + h.g * (1 - v.a),
				b: v.b * v.a + h.b * (1 - v.a),
				a: 1,
			});
			const lum = (c) => {
				const f = (v) => {
					v /= 255;
					return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
				};
				return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
			};
			const kontrast = (a, b) => {
				const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
				return (x + 0.05) / (y + 0.05);
			};
			const grundFarbe = (el) => {
				let n = el.parentElement;
				while (n) {
					const c = zuRgb(getComputedStyle(n).backgroundColor);
					if (c && c.a > 0) { return c; }
					n = n.parentElement;
				}
				return { r: 255, g: 255, b: 255, a: 1 };
			};

			/* --- Klippende Vorfahren ---------------------------------------- */
			const abgeschnitten = (el, ring) => {
				const r = el.getBoundingClientRect();
				let n = el.parentElement;
				while (n && n !== document.body) {
					const s = getComputedStyle(n);
					if (s.overflow === 'hidden' || s.overflowX === 'hidden'
						|| s.overflowY === 'hidden') {
						const g = n.getBoundingClientRect();
						if (r.left - ring < g.left - 0.5 || r.top - ring < g.top - 0.5
							|| r.right + ring > g.right + 0.5
							|| r.bottom + ring > g.bottom + 0.5) {
							return (n.id || n.className || n.tagName).toString().slice(0, 34);
						}
					}
					n = n.parentElement;
				}
				return null;
			};

			/* --- Durchlauf über die fokussierbaren Elemente ------------------- */
			const kandidaten = [...document.querySelectorAll(
				'a[href], button, input:not([type=hidden]), select, textarea, [tabindex="0"]'
			)].filter((el) => {
				const s = getComputedStyle(el);
				const r = el.getBoundingClientRect();
				return s.display !== 'none' && s.visibility !== 'hidden'
					&& Number(s.opacity) > 0 && r.width > 0 && r.height > 0;
			});

			const ohneRing = [];
			const zuBlass = [];
			const geklippt = [];
			let geprueft = 0;

			for (const el of kandidaten.slice(0, 60)) {
				el.focus();
				// Mehrere Elemente überblenden ihren Fokuszustand
				// (transition: all .1s). Wer sofort misst, misst den
				// Startwert -- einen durchsichtigen Ring der Breite 0.
				await new Promise((f) => setTimeout(f, 180));
				const s = getComputedStyle(el);
				const name = (el.id || el.className || el.tagName).toString().slice(0, 34);
				geprueft++;

				const outline = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0;
				const schatten = s.boxShadow && s.boxShadow !== 'none';
				if (!outline && !schatten) { ohneRing.push(name); continue; }

				// Farbe des Indikators bestimmen
				let farbe = null;
				let breite = 2;
				if (outline) {
					farbe = zuRgb(s.outlineColor);
					// Ein negativer Versatz zieht den Ring nach innen: dann
					// ragt nichts über die Kante, und ein klippender Vorfahre
					// kann ihm nichts anhaben.
					const versatz = parseFloat(s.outlineOffset) || 0;
					breite = Math.max(0, parseFloat(s.outlineWidth) + versatz);
				} else {
					const m = /(rgba?\([^)]+\))/.exec(s.boxShadow);
					farbe = m ? zuRgb(m[1]) : null;
					const b = /(\d+(?:\.\d+)?)px/g;
					const zahlen = [...s.boxShadow.matchAll(b)].map((x) => parseFloat(x[1]));
					breite = zahlen.length ? Math.max(...zahlen) : 3;
				}
				if (farbe) {
					const hinten = grundFarbe(el);
					const k = kontrast(ueber(farbe, hinten), hinten);
					if (k < 3) { zuBlass.push(name + ' (' + k.toFixed(2) + ':1)'); }
				}

				const wo = abgeschnitten(el, Math.ceil(breite));
				if (wo) { geklippt.push(name + ' in ' + wo); }
			}

			return {
				geprueft,
				ohneRing: [...new Set(ohneRing)].slice(0, 6),
				zuBlass: [...new Set(zuBlass)].slice(0, 6),
				geklippt: [...new Set(geklippt)].slice(0, 6),
			};
		});

		// Die Zahl stand bisher nur im Namen des Schritts. Gemessen wurde sie
		// nicht: hat die Seite kein einziges fokussierbares Element geliefert,
		// waren alle drei Listen leer und alle drei Schritte gruen - ohne dass
		// irgendetwas geprueft worden waere.
		melde(befund.geprueft > 0, 'Fokussierbare Elemente ueberhaupt gefunden',
			String(befund.geprueft));
		melde(befund.geprueft > 0 && befund.ohneRing.length === 0,
			befund.geprueft + ' Elemente: jedes zeigt einen Indikator',
			befund.ohneRing.join(', '));
		melde(befund.geprueft > 0 && befund.zuBlass.length === 0,
			'Indikator erreicht 3:1', befund.zuBlass.join(', '));
		melde(befund.geprueft > 0 && befund.geklippt.length === 0,
			'Indikator nirgends abgeschnitten', befund.geklippt.join(', '));
	}

	console.log(fehler === 0 ? '\nFokus in Ordnung.' : '\n' + fehler + ' Abweichung(en).');
	await browser.close();
	process.exit(fehler === 0 ? 0 : 1);
})();
