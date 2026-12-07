/**
 * Kontraste und Zustände der Bedienelemente (WCAG 1.4.3, 1.4.11).
 *
 * Was hier geprüft wird, ist mit dem Auge nicht zu entscheiden: ob Weiß auf
 * Türkis 4,5:1 erreicht (es tut es nicht), ob ein deaktivierter Knopf sich
 * vom aktiven unterscheidet, ob die Meldungsleiste nach dem Einblenden
 * wirklich bei Deckkraft 1 steht. Gemessen wird am gerenderten Blatt, nicht
 * an der Quelle: die Redesign-Regeln sind id-gewichtet und schlagen
 * inputs.css/styles.css - eine Änderung dort kann wirkungslos bleiben.
 *
 * Aufruf:
 *   OC_URL=http://127.0.0.1:18130 OC_USER=admin OC_PASSWORD=... \
 *     node tests/visual/pruefe-wcag-kontraste.js
 *
 * Der Lauf ändert nichts an der Instanz: er speichert keine Einstellung und
 * legt keine Datei an. Wo ein Zustand gebraucht wird, den es auf der Seite
 * gerade nicht gibt (alternative Anmeldeknöpfe, Erfolgsmeldung), wird das
 * Markup dafür in die geladene Seite gehängt und danach wieder entfernt -
 * das steht an der jeweiligen Prüfung dabei.
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt.');
	process.exit(2);
}

const ergebnisse = [];
function pruefe(name, ok, wert) {
	ergebnisse.push({ name, ok, wert: String(wert) });
}

/** Relative Leuchtdichte nach WCAG 2.1. */
function leuchte(rgb) {
	const k = rgb.map((v) => {
		const x = v / 255;
		return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
	});
	return 0.2126 * k[0] + 0.7152 * k[1] + 0.0722 * k[2];
}

function zerlege(farbe) {
	const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(farbe || '');
	if (!m) { return null; }
	return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
}

/** Kontrast zweier gemessener Farben; halbdurchsichtiges Vorn wird gemischt. */
function kontrast(vorn, hinten) {
	const a = zerlege(vorn);
	const b = zerlege(hinten);
	if (!a || !b) { return null; }
	const g = [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3]));
	const l1 = leuchte(g);
	const l2 = leuchte(b.slice(0, 3));
	const hell = Math.max(l1, l2);
	const dunkel = Math.min(l1, l2);
	return Math.round(((hell + 0.05) / (dunkel + 0.05)) * 100) / 100;
}

/* Im Browser: der sichtbare Untergrund eines Elements - das erste Vorfahr,
   der nicht durchsichtig ist. Ohne das rechnet man gegen 'rgba(0,0,0,0)'. */
const GRUND = function (el) {
	let n = el;
	while (n && n !== document.documentElement) {
		const f = getComputedStyle(n).backgroundColor;
		const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(f || '');
		if (m && (m[4] === undefined || +m[4] > 0.95)) { return f; }
		n = n.parentElement;
	}
	return getComputedStyle(document.documentElement).backgroundColor || 'rgb(255, 255, 255)';
};

async function anmelden(seite) {
	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'networkidle' }),
		seite.click('#submit')
	]);
	return !!(await seite.$('#body-user, #body-settings'));
}

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const seite = await kontext.newPage();
	await seite.addInitScript(`window.__grund = ${GRUND.toString()};`);

	/* --- Anmeldeseite: Knopf im Ruhezustand und unter dem Zeiger -------- */

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'networkidle' });
	const ruhe = await seite.evaluate(() => {
		const k = document.querySelector('#submit');
		const s = getComputedStyle(k);
		return { farbe: s.color, grund: window.__grund(k) };
	});
	pruefe('Anmeldeknopf: Beschriftung >= 4,5:1',
		kontrast(ruhe.farbe, ruhe.grund) >= 4.5,
		kontrast(ruhe.farbe, ruhe.grund) + ':1 (' + ruhe.farbe + ' auf ' + ruhe.grund + ')');

	// Echtes Überfahren statt CDP-Pseudozustand: die Übergangsdauer der
	// Anmeldeseite (.18s) ist abzuwarten, sonst misst man die alte Farbe.
	await seite.hover('#submit');
	await seite.waitForTimeout(400);
	const ueber = await seite.evaluate(() => {
		const k = document.querySelector('#submit');
		const s = getComputedStyle(k);
		return { farbe: s.color, grund: window.__grund(k) };
	});
	pruefe('Anmeldeknopf unter dem Zeiger: Beschriftung >= 4,5:1',
		kontrast(ueber.farbe, ueber.grund) >= 4.5,
		kontrast(ueber.farbe, ueber.grund) + ':1 (' + ueber.farbe + ' auf ' + ueber.grund + ')');

	// Alternative Anmeldeknöpfe gibt es nur mit OIDC-Plugin. Das Markup kommt
	// aus core/templates/login.php; es wird eingehängt, gemessen und wieder
	// entfernt - die Seite wird danach ohnehin verlassen.
	const alt = await seite.evaluate(() => {
		const form = document.createElement('form');
		form.id = 'alternative-logins';
		form.innerHTML = '<fieldset><legend>Alternative</legend><ul>'
			+ '<li><a class="button" href="#">Probe</a></li></ul></fieldset>';
		document.querySelector('#body-login .wrapper, #body-login').appendChild(form);
		const a = form.querySelector('a.button');
		const s = getComputedStyle(a);
		const f = getComputedStyle(form.querySelector('fieldset'));
		const werte = { farbe: s.color, grund: window.__grund(a), rahmen: f.borderTopWidth };
		form.remove();
		return werte;
	});
	pruefe('Alternativer Anmeldeknopf: Beschriftung >= 4,5:1',
		kontrast(alt.farbe, alt.grund) >= 4.5,
		kontrast(alt.farbe, alt.grund) + ':1 (' + alt.farbe + ' auf ' + alt.grund + ')');
	pruefe('fieldset der Alternativen ohne Browser-Rahmen',
		alt.rahmen === '0px', alt.rahmen);

	if (!await anmelden(seite)) {
		console.error('Anmeldung fehlgeschlagen.');
		await browser.close();
		process.exit(2);
	}

	/* --- Meldungsleiste (C01/C22/J03/J04) ------------------------------ */

	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'networkidle' });
	await seite.waitForTimeout(800);
	const meldung = await seite.evaluate(async () => {
		OC.Notification.showHtml('Fehlerprobe', { type: 'error' });
		await new Promise((r) => setTimeout(r, 1500));
		const leiste = document.getElementById('notification');
		const zeile = leiste.querySelector('.row');
		const knopf = leiste.querySelector('button.close');
		const s = getComputedStyle(zeile);
		const werte = {
			deckkraft: getComputedStyle(leiste).opacity,
			farbe: s.color,
			grund: window.__grund(zeile),
			rolle: zeile.getAttribute('role'),
			region: leiste.getAttribute('aria-live'),
			knopfTag: knopf ? knopf.tagName : null,
			knopfName: knopf ? knopf.getAttribute('aria-label') : null,
			knopfRahmen: knopf ? getComputedStyle(knopf).borderTopWidth : null,
			knopfFlaeche: knopf ? [Math.round(knopf.getBoundingClientRect().width),
				Math.round(knopf.getBoundingClientRect().height)] : null
		};
		OC.Notification.hide();
		return werte;
	});
	pruefe('Meldungsleiste: volle Deckkraft', meldung.deckkraft === '1', meldung.deckkraft);
	pruefe('Meldungsleiste: Text >= 4,5:1',
		kontrast(meldung.farbe, meldung.grund) >= 4.5,
		kontrast(meldung.farbe, meldung.grund) + ':1 (' + meldung.farbe + ' auf ' + meldung.grund + ')');
	pruefe('Meldungsleiste: Fehlerzeile wird angesagt',
		meldung.region === 'polite' && meldung.rolle === 'alert',
		meldung.region + ' / ' + meldung.rolle);
	pruefe('Meldungsleiste: Schliessen ist ein Knopf mit Namen',
		meldung.knopfTag === 'BUTTON' && !!meldung.knopfName,
		meldung.knopfTag + ' "' + meldung.knopfName + '"');
	pruefe('Meldungsleiste: Schliessknopf ohne Formularrahmen',
		meldung.knopfRahmen === '0px', String(meldung.knopfRahmen));
	pruefe('Meldungsleiste: Trefferflaeche >= 24x24',
		!!meldung.knopfFlaeche && meldung.knopfFlaeche[0] >= 24 && meldung.knopfFlaeche[1] >= 24,
		meldung.knopfFlaeche ? meldung.knopfFlaeche.join('x') : 'kein Knopf');

	/* --- Dialogknopf: gedrückt und deaktiviert (C04) -------------------- */

	const dialog = await seite.evaluate(async () => {
		OC.dialogs.confirm('Probe', 'Probe', function () {}, true);
		await new Promise((r) => setTimeout(r, 900));
		const k = document.querySelector('.oc-dialog button.primary');
		if (!k) { return null; }
		const ruhe = getComputedStyle(k);
		const werte = { ruheFarbe: ruhe.color, ruheGrund: ruhe.backgroundColor };
		k.disabled = true;
		const aus = getComputedStyle(k);
		werte.ausFarbe = aus.color;
		werte.ausGrund = aus.backgroundColor;
		werte.ausZeiger = aus.cursor;
		k.disabled = false;
		const zu = document.querySelector('.oc-dialog .oc-dialog-close');
		if (zu) { zu.click(); }
		document.querySelectorAll('.oc-dialog').forEach((d) => d.remove());
		return werte;
	});
	if (dialog) {
		pruefe('Dialogknopf: Beschriftung >= 4,5:1',
			kontrast(dialog.ruheFarbe, dialog.ruheGrund) >= 4.5,
			kontrast(dialog.ruheFarbe, dialog.ruheGrund) + ':1');
		pruefe('Dialogknopf deaktiviert: unterscheidet sich vom aktiven',
			dialog.ausGrund !== dialog.ruheGrund, dialog.ruheGrund + ' -> ' + dialog.ausGrund);
		pruefe('Dialogknopf deaktiviert: Beschriftung >= 4,5:1',
			kontrast(dialog.ausFarbe, dialog.ausGrund) >= 4.5,
			kontrast(dialog.ausFarbe, dialog.ausGrund) + ':1');
		pruefe('Dialogknopf deaktiviert: Zeiger sagt "nicht bedienbar"',
			dialog.ausZeiger === 'not-allowed', dialog.ausZeiger);
	} else {
		pruefe('Dialogknopf: Dialog erschien', false, 'kein .oc-dialog');
	}

	/* --- Primärknopf der Benutzerverwaltung, deaktiviert (C08) ---------- */

	await seite.goto(BASIS + '/index.php/settings/users', { waitUntil: 'networkidle' });
	await seite.waitForTimeout(800);
	const neuerNutzer = await seite.evaluate(() => {
		const k = document.querySelector('#newuser input[type=submit]');
		if (!k) { return null; }
		const an = getComputedStyle(k);
		const werte = { anGrund: an.backgroundColor, anFarbe: an.color };
		k.disabled = true;
		const aus = getComputedStyle(k);
		werte.ausGrund = aus.backgroundColor;
		werte.ausFarbe = aus.color;
		werte.ausZeiger = aus.cursor;
		k.disabled = false;
		return werte;
	});
	if (neuerNutzer) {
		pruefe('Anlegeknopf deaktiviert: unterscheidet sich vom aktiven',
			neuerNutzer.ausGrund !== neuerNutzer.anGrund,
			neuerNutzer.anGrund + ' -> ' + neuerNutzer.ausGrund);
		pruefe('Anlegeknopf deaktiviert: Beschriftung >= 4,5:1',
			kontrast(neuerNutzer.ausFarbe, neuerNutzer.ausGrund) >= 4.5,
			kontrast(neuerNutzer.ausFarbe, neuerNutzer.ausGrund) + ':1');
		pruefe('Anlegeknopf deaktiviert: Zeiger sagt "nicht bedienbar"',
			neuerNutzer.ausZeiger === 'not-allowed', neuerNutzer.ausZeiger);
	} else {
		pruefe('Anlegeknopf: Formular vorhanden', false, 'kein #newuser');
	}

	/* --- Erfolgsmeldung (C25) ------------------------------------------ */

	// Nichts wird gespeichert: die Regel haengt an der Klasse, deshalb wird
	// eine Meldung eingehaengt, gemessen und wieder entfernt.
	await seite.goto(BASIS + '/index.php/settings/personal', { waitUntil: 'networkidle' });
	await seite.waitForTimeout(600);
	const erfolg = await seite.evaluate(() => {
		const ziel = document.querySelector('#app-content .section') || document.body;
		const span = document.createElement('span');
		span.className = 'msg success';
		span.textContent = 'Gespeichert';
		ziel.appendChild(span);
		const s = getComputedStyle(span);
		const werte = { farbe: s.color, grund: window.__grund(span) };
		span.remove();
		return werte;
	});
	pruefe('Erfolgsmeldung: Text >= 4,5:1 mit Puffer',
		kontrast(erfolg.farbe, erfolg.grund) >= 4.8,
		kontrast(erfolg.farbe, erfolg.grund) + ':1 (' + erfolg.farbe + ' auf ' + erfolg.grund + ')');

	/* --- Ladeanzeige bei reduzierter Bewegung (C21) --------------------- */

	const ruhig = await kontext.newPage();
	await ruhig.emulateMedia({ reducedMotion: 'reduce' });
	await ruhig.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'networkidle' });
	const bewegung = await ruhig.evaluate(() => {
		const d = document.createElement('div');
		d.className = 'icon-loading';
		document.body.appendChild(d);
		const dauer = getComputedStyle(d, '::after').animationDuration;
		d.remove();
		return dauer;
	});
	await ruhig.close();
	pruefe('Ladeanzeige laeuft bei reduzierter Bewegung langsamer',
		parseFloat(bewegung) >= 2, bewegung);

	await browser.close();

	/* --- Ausgabe ------------------------------------------------------- */
	let rot = 0;
	for (const e of ergebnisse) {
		if (!e.ok) { rot++; }
		console.log((e.ok ? 'OK   ' : 'ROT  ') + e.name + '  [' + e.wert + ']');
	}
	console.log('\n' + (ergebnisse.length - rot) + '/' + ergebnisse.length + ' bestanden');
	process.exit(rot ? 1 : 0);
})();
