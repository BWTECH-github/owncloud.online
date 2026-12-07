/**
 * Gemeinsame Messhilfen für die Prüfskripte.
 *
 * Der Grund für diese Datei ist ein Fehlermuster, das dieses Projekt viermal
 * getroffen hat: ein Testlauf meldet grün, obwohl er nichts gemessen hat.
 *
 *   12 von 12 bei einer Gruppenzuweisung, die per Tastatur unmöglich war
 *   29 von 29 bei leerer Dateiliste
 *    5 von  5 bei einer Zusicherung, die immer wahr war
 *   „Screen 8 steht" bei drei zerstörten Bedienpfaden
 *
 * Die Ursache ist jedes Mal dieselbe Form: `element && messung`. Fehlt das
 * Element, kommt `null` zurück, und je nach Vergleich gilt das als bestanden.
 *
 * Deshalb hier zwei Werkzeuge:
 *
 *   FEHLT       eine Marke, die `null` ersetzt. Sie ist niemals gleich einem
 *               erwarteten Wert, und `pruefe()` erkennt sie und schreibt eine
 *               Meldung, die den Selektor nennt statt „null".
 *
 *   messwerte() ein Baustein für `page.evaluate`, der Selektoren misst und
 *               fehlende Elemente mit der Marke belegt.
 *
 * Wer eine neue Prüfdatei schreibt, erbt die Schärfe damit automatisch, statt
 * sie jedes Mal neu zu bedenken.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
'use strict';

/**
 * Steht für „das Element war nicht da".
 *
 * Bewusst eine Zeichenkette und kein null/undefined: Zeichenkettenvergleiche
 * (String(ist) === String(soll)) laufen damit sicher ins Rote, und in der
 * Ausgabe steht etwas Lesbares statt „null".
 */
const FEHLT = '‹fehlt›';

/**
 * Prüft einen Messwert gegen einen Sollwert.
 *
 * Trägt der Wert die Marke, ist der Schritt rot - unabhängig davon, was
 * erwartet wurde. Das ist der Kern: eine ausgefallene Messung darf nie als
 * Erfolg gelten.
 *
 * @param {Array} sammlung  Liste, in die das Ergebnis geschrieben wird
 * @param {string} name     Name des Prüfschritts
 * @param {*} ist           gemessener Wert
 * @param {*} soll          erwarteter Wert
 * @param {string} [zusatz] zusätzliche Angabe für die Ausgabe
 */
function pruefe(sammlung, name, ist, soll, zusatz) {
	const ausgefallen = ist === FEHLT || ist === null || ist === undefined
		// NaN entsteht aus parseInt auf einem leeren oder fehlenden Wert - das
		// ist eine ausgefallene Messung, kein Messwert. Ueber String() waere
		// "NaN" gegen "NaN" sonst gleich und der Schritt bestuende.
		|| (typeof ist === 'number' && Number.isNaN(ist));
	const ok = !ausgefallen && String(ist) === String(soll);
	sammlung.push({
		name,
		ist,
		soll,
		ok,
		zusatz: ausgefallen
			? 'nicht gemessen: Element fehlt' + (zusatz ? ' (' + zusatz + ')' : '')
			: (zusatz || '')
	});
	return ok;
}

/**
 * Prüft eine Bedingung, die wahr sein muss.
 *
 * Für Fälle ohne Sollwert („die Liste trägt Zeilen"). Eine Bedingung, die
 * `null` oder `undefined` liefert, gilt als nicht gemessen und damit als rot -
 * nicht als falsch, denn das ist ein Unterschied, der in der Ausgabe stehen
 * sollte.
 *
 * Verlangt wird **echtes `true`**, nicht bloß Wahrheitswertigkeit. Der
 * Unterschied ist keine Pedanterie: `[]` ist in JavaScript wahr, und
 * `pruefeWahr(s, 'Ziele gemessen', ziele)` statt `ziele.length > 0` liegt
 * sprachlich nahe. Das wäre genau die Fehlerform, gegen die dieses Modul
 * gebaut ist - eine leere Menge, die wie ein Erfolg aussieht -, nur durch die
 * Vordertür des neuen Werkzeugs.
 */
function pruefeWahr(sammlung, name, bedingung, zusatz) {
	if (bedingung === null || bedingung === undefined || bedingung === FEHLT) {
		sammlung.push({
			name,
			ist: FEHLT,
			soll: true,
			ok: false,
			zusatz: 'nicht gemessen' + (zusatz ? ' (' + zusatz + ')' : '')
		});
		return false;
	}
	if (bedingung !== true && bedingung !== false) {
		// Kein stiller Umweg über die Wahrheitswertigkeit: der Aufrufer soll
		// sagen, was er meint. Bei einer Menge ist das fast immer
		// "…length > 0".
		sammlung.push({
			name,
			ist: Array.isArray(bedingung) ? 'Feld mit ' + bedingung.length + ' Eintraegen' : bedingung,
			soll: true,
			ok: false,
			zusatz: 'kein Wahrheitswert - erwartet wird true oder false'
				+ (Array.isArray(bedingung) ? ', bei einer Menge etwa ".length > 0"' : '')
				+ (zusatz ? ' (' + zusatz + ')' : '')
		});
		return false;
	}
	sammlung.push({ name, ist: bedingung, soll: true, ok: bedingung, zusatz: zusatz || '' });
	return bedingung;
}

/**
 * Der Baustein für `page.evaluate`.
 *
 * Wird als Zeichenkette eingespielt, weil der Browser die Funktionen dieses
 * Moduls nicht kennt. Aufruf im Testskript:
 *
 *   const werte = await seite.evaluate(messwerte, {
 *       kopfHoehe: ['#header', 'hoehe'],
 *       titelText: ['.oco-title', 'text']
 *   });
 *
 * Fehlt ein Element, steht in der Antwort die Marke statt null.
 */
function messwerte(auftrag) {
	const FEHLT_IM_BROWSER = '‹fehlt›';
	const raus = {};
	Object.keys(auftrag).forEach((schluessel) => {
		const [selektor, was] = auftrag[schluessel];
		const e = document.querySelector(selektor);
		if (!e) {
			raus[schluessel] = FEHLT_IM_BROWSER;
			return;
		}
		const r = e.getBoundingClientRect();
		const s = getComputedStyle(e);
		switch (was) {
			case 'hoehe':    raus[schluessel] = Math.round(r.height); break;
			case 'breite':   raus[schluessel] = Math.round(r.width); break;
			case 'text':     raus[schluessel] = e.textContent.trim(); break;
			case 'wert':     raus[schluessel] = e.value; break;
			case 'sichtbar': raus[schluessel] = r.width > 0 && r.height > 0
				&& s.display !== 'none' && s.visibility !== 'hidden'; break;
			default:         raus[schluessel] = s[was] !== undefined ? s[was] : FEHLT_IM_BROWSER;
		}
	});
	return raus;
}

/**
 * Gibt das Ergebnis aus und liefert die Zahl der Fehlschläge.
 *
 * Fehlgeschlagene Schritte stehen mit ihrem Grund da; „nicht gemessen" wird
 * dabei ausdrücklich von „falscher Wert" unterschieden.
 */
function bericht(sammlung, ueberschrift) {
	let fehler = 0;
	let ungemessen = 0;
	console.log('\n--- ' + ueberschrift + ' ---');
	sammlung.forEach((e) => {
		if (!e.ok) {
			fehler++;
			if (String(e.zusatz).indexOf('nicht gemessen') === 0) {
				ungemessen++;
			}
		}
		const zusatz = e.zusatz ? '  (' + e.zusatz + ')' : '';
		const werte = (e.ok || String(e.zusatz).indexOf('nicht gemessen') === 0)
			? ''
			: '   ist: ' + e.ist + '   soll: ' + e.soll;
		console.log((e.ok ? 'OK  ' : 'FEHL') + '  ' + e.name + werte + zusatz);
	});
	console.log('\n' + (sammlung.length - fehler) + '/' + sammlung.length + ' bestanden'
		+ (ungemessen ? ', davon ' + ungemessen + ' nicht gemessen' : ''));
	return fehler;
}

/**
 * Farbe eines Design-Tokens aus core/css/owncloud-tokens.css, so wie
 * getComputedStyle sie meldet ('rgb(r, g, b)'). Prüfungen lesen das Token
 * statt eines festen Werts: Wird es neu gezogen (--oco-border-control seit
 * 09.09. #78899F statt #7E90A8), bleibt die Erwartung richtig, und der Test
 * prüft weiter, dass das Bauteil das Token trägt.
 *
 * @param {string} name z. B. '--oco-border-control'
 * @returns {string}
 */
function tokenFarbe(name) {
	const quelle = require('fs').readFileSync(
		require('path').join(__dirname, '..', '..', 'core', 'css', 'owncloud-tokens.css'), 'utf8');
	const treffer = new RegExp('^\\s*' + name + ':\\s*#([0-9a-fA-F]{6})\\s*;', 'm').exec(quelle);
	if (!treffer) {
		throw new Error('Token ' + name + ' ohne Hex-Wert in owncloud-tokens.css');
	}
	const n = parseInt(treffer[1], 16);
	return 'rgb(' + (n >> 16) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255) + ')';
}

module.exports = { FEHLT, pruefe, pruefeWahr, messwerte, bericht, tokenFarbe };
