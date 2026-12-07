/**
 * Trägt einen Textbaustein in alle Sprachdateien einer App ein.
 *
 *   node build/l10n-eintragen.js <app-pfad> <tabelle.json>
 *   node build/l10n-eintragen.js core build/texte/more.json
 *
 * Die Tabelle ist `{ "<Quelltext>": { "<sprache>": "<Übersetzung>", … } }`.
 *
 * Zwei Dinge macht das Skript anders als ein naives Einfügen:
 * die Dateien behalten ihre Reihenfolge (Transifex-Reihenfolge, nicht
 * alphabetisch), darum wird textuell vor dem Ende des Übersetzungsblocks
 * angehängt -- und der Block endet vor `},"pluralForm"`, nicht am Dateiende.
 * Wer dort die äußere Klammer trifft, schreibt gültiges JSON mit dem Eintrag
 * auf der falschen Ebene: still wirkungslos.
 */
'use strict';

const fs = require('fs');
const pfad = require('path');
const vm = require('vm');

const WURZEL = pfad.join(__dirname, '..');
const [appPfad, tabellePfad] = process.argv.slice(2);

if (!appPfad || !tabellePfad) {
	console.error('Aufruf: node build/l10n-eintragen.js <app-pfad> <tabelle.json>');
	process.exit(2);
}

const ORDNER = pfad.join(WURZEL, appPfad, 'l10n');
const TABELLE = JSON.parse(fs.readFileSync(pfad.join(WURZEL, tabellePfad), 'utf8'));

/** Hängt eine Zeile ans Ende des Übersetzungsblocks an -- nicht ans Dateiende. */
function anhaengen(roh, zeile) {
	const treffer = /\n\}\s*,\s*(?:"pluralForm"|"nplurals)/.exec(roh);
	if (!treffer) { return null; }
	return roh.slice(0, treffer.index) + ',\n' + zeile + roh.slice(treffer.index);
}

/** Prüft, dass die Übersetzung dieselben Platzhalter trägt wie das Original. */
function platzhalterPassen(original, wert) {
	const muster = /%\d+\$[sd]|%[sdn]|\{[a-zA-Z_][a-zA-Z0-9_]*\}/g;
	const a = (original.match(muster) || []).sort();
	const b = (String(wert).match(muster) || []).sort();
	return a.every((x) => b.includes(x));
}

let geschrieben = 0;
const fehlend = [];
const kaputt = [];

for (const datei of fs.readdirSync(ORDNER).filter((n) => n.endsWith('.json'))) {
	const sprache = datei.replace(/\.json$/, '');
	let etwasGetan = false;

	const vorhanden = JSON.parse(
		fs.readFileSync(pfad.join(ORDNER, datei), 'utf8')).translations || {};

	for (const [schluessel, uebersetzungen] of Object.entries(TABELLE)) {
		const wert = uebersetzungen[sprache];
		if (wert === undefined) {
			// Steht der Text dort schon, ist die Tabelle nur nicht zuständig --
			// das ist keine Lücke, sondern der Normalfall beim Nachtragen
			// einzelner Sprachen.
			if (vorhanden[schluessel] === undefined) {
				fehlend.push(sprache + ': ' + schluessel);
			}
			continue;
		}
		if (!platzhalterPassen(schluessel, wert)) {
			kaputt.push(sprache + ': Platzhalter fehlt in ' + schluessel);
			continue;
		}

		const zeile = '    ' + JSON.stringify(schluessel) + ' : ' + JSON.stringify(wert);
		for (const name of [datei, sprache + '.js']) {
			const p = pfad.join(ORDNER, name);
			if (!fs.existsSync(p)) { continue; }
			const roh = fs.readFileSync(p, 'utf8');
			if (roh.indexOf(JSON.stringify(schluessel) + ' :') >= 0) { continue; }
			const neu = anhaengen(roh, zeile);
			if (neu === null) { kaputt.push(name + ': Block nicht gefunden'); continue; }
			fs.writeFileSync(p, neu, 'utf8');
			etwasGetan = true;
		}
	}

	// Gegenprobe: die Datei muss gültig bleiben und den Eintrag tragen.
	const geprueft = JSON.parse(fs.readFileSync(pfad.join(ORDNER, datei), 'utf8'));
	for (const schluessel of Object.keys(TABELLE)) {
		if (TABELLE[schluessel][sprache] !== undefined
			&& geprueft.translations[schluessel] === undefined) {
			kaputt.push(datei + ': ' + schluessel + ' fehlt nach dem Schreiben');
		}
	}
	// Dieselbe Gegenprobe für den .js-Zwilling - die Prüfung oben las nur die
	// .json. Am 15.09.2026 (6f3d9547e8) blieben die .json gültig, die vier
	// deutschen core/l10n/*.js aber nicht: OC.L10N.register lief nie, der
	// Dialog „Endgültig löschen“ zeigte „No“/„Yes“ (Test 08-6).
	const jsPfad = pfad.join(ORDNER, sprache + '.js');
	if (fs.existsSync(jsPfad)) {
		let registriert = null;
		let fehler = null;
		try {
			vm.runInNewContext(fs.readFileSync(jsPfad, 'utf8'),
				{ OC: { L10N: { register: (app, buendel) => { registriert = buendel; } } } },
				{ filename: jsPfad, timeout: 1000 });
		} catch (e) {
			fehler = String(e.message).split('\n')[0];
		}
		if (fehler !== null || registriert === null) {
			kaputt.push(sprache + '.js: ' + (fehler || 'registriert kein Bündel'));
		} else {
			for (const schluessel of Object.keys(TABELLE)) {
				if (TABELLE[schluessel][sprache] !== undefined && registriert[schluessel] === undefined) {
					kaputt.push(sprache + '.js: ' + schluessel + ' fehlt nach dem Schreiben');
				}
			}
		}
	}
	if (etwasGetan) { geschrieben++; }
}

console.log(geschrieben + ' Sprachdateien ergaenzt.');
if (fehlend.length) {
	console.log('OHNE UEBERSETZUNG (' + fehlend.length + '): '
		+ fehlend.slice(0, 10).join(', ') + (fehlend.length > 10 ? ' …' : ''));
}
if (kaputt.length) { console.log('FEHLERHAFT: ' + kaputt.join(', ')); }
if (fehlend.length || kaputt.length) { process.exitCode = 1; }

// Neuer Build-Stempel: sonst bliebe ?v= gleich, und Browser behielten die
// alten Sprachdateien ein halbes Jahr ("immutable"). Nur bei fehlerfreiem
// Lauf - ein Stempel gibt die Dateien für alle Browser frei.
if (geschrieben && !kaputt.length) {
	const { stempel } = require('./asset-stempel.js').schreibe(WURZEL);
	console.log('Build-Stempel ' + stempel + ' nach core/asset-stamp (bitte mit einchecken).');
}
