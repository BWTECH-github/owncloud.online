/**
 * Baut die Sprachdateien der Start-Ansicht.
 *
 * Die meisten Texte gibt es im Produkt längst -- "Name", "Größe", "Aktivität",
 * "Alle Dateien". Sie werden aus den vorhandenen Katalogen übernommen, statt
 * sie neu zu übersetzen: so heißt dasselbe überall gleich. Nur was nirgends
 * steht (Begrüßungen, Leerzustände), kommt aus der Tabelle unten.
 *
 * Aufruf: node apps/dashboard/build/l10n-bauen.js
 */
'use strict';

const fs = require('fs');
const pfad = require('path');

const WURZEL = pfad.join(__dirname, '..', '..', '..');
const ZIEL = pfad.join(__dirname, '..', 'l10n');

// Reihenfolge = Vorrang. Der erste Katalog, der den Text kennt, gewinnt.
// Vorne die nächstliegenden, danach alles Übrige, was das Produkt mitbringt.
const QUELLEN = (() => {
	const fest = [
		'apps/files/l10n',
		'core/l10n',
		'settings/l10n',
		'apps/files_sharing/l10n',
		'apps/files_trashbin/l10n',
	];
	const weitere = [];
	for (const wo of ['apps', 'apps-external']) {
		const basis = pfad.join(WURZEL, wo);
		if (!fs.existsSync(basis)) { continue; }
		for (const app of fs.readdirSync(basis)) {
			const ordner = wo + '/' + app + '/l10n';
			if (app === 'dashboard' || fest.includes(ordner)) { continue; }
			if (fs.existsSync(pfad.join(WURZEL, ordner))) { weitere.push(ordner); }
		}
	}
	return fest.concat(weitere.sort());
})();

const TEXTE = [
	'Start', 'Good morning', 'Hello', 'Good evening', 'Recently used', 'Pinned',
	'Activity', 'My files', 'All files', 'Name', 'Shared with', 'Size', 'Modified', 'Link',
	'Drag files here to upload', '_%n entry_::_%n entries_',
	'Loading...', 'No activity yet',
	'You changed %1$s', 'You shared %1$s with %2$s', 'You shared %1$s via link',
	// Zeilenaktionen und Mehrfachauswahl. Alle fünf stehen im Produkt längst
	// übersetzt (files, core) -- deshalb heißen sie hier genauso wie in der
	// Dateiliste, statt neu erfunden zu werden.
	'Download', 'Share', 'Actions', 'Select all', '{selection} selected',
];

// Eigene Übersetzungen für das, was in keinem Katalog steht.
const EIGEN = require('./eigene-texte.json');

/** Alle Sprachen, die das Produkt führt. */
const sprachen = fs.readdirSync(pfad.join(WURZEL, 'core', 'l10n'))
	.filter((n) => n.endsWith('.json'))
	.map((n) => n.replace(/\.json$/, ''));

/** Übersetzungskataloge einer Sprache, in der Reihenfolge des Vorrangs. */
function katalogeVon(sprache) {
	const raus = [];
	for (const ordner of QUELLEN) {
		const p = pfad.join(WURZEL, ordner, sprache + '.json');
		if (!fs.existsSync(p)) { continue; }
		try {
			raus.push(JSON.parse(fs.readFileSync(p, 'utf8')).translations || {});
		} catch (e) { /* kaputter Katalog: überspringen */ }
	}
	return raus;
}

/** Prüft, dass eine Übersetzung dieselben Platzhalter trägt wie das Original. */
function platzhalterPassen(original, wert) {
	const muster = /%\d+\$[sd]|%[sdn]|\{[a-zA-Z_][a-zA-Z0-9_]*\}/g;
	const a = (original.match(muster) || []).sort();
	const werte = Array.isArray(wert) ? wert : [wert];
	return werte.every((w) => {
		const b = (String(w).match(muster) || []).sort();
		return a.every((x) => b.includes(x));
	});
}

let geschrieben = 0;
const luecken = new Map();

for (const sprache of sprachen) {
	const kataloge = katalogeVon(sprache);
	const eigen = EIGEN[sprache] || {};
	const uebersetzt = {};
	let pluralForm = null;

	// Pluralform aus dem ersten Katalog, der eine hat.
	for (const ordner of QUELLEN) {
		const p = pfad.join(WURZEL, ordner, sprache + '.json');
		if (!fs.existsSync(p)) { continue; }
		try {
			const inhalt = JSON.parse(fs.readFileSync(p, 'utf8'));
			if (inhalt.pluralForm) { pluralForm = inhalt.pluralForm; break; }
		} catch (e) { /* weiter */ }
	}
	if (!pluralForm) { pluralForm = 'nplurals=2; plural=(n != 1);'; }

	// Wieviele Pluralformen die Sprache kennt. Steht in der Angabe des
	// Katalogs; fehlt sie, gelten zwei wie im Englischen.
	const formen = Math.max(1, Number((/nplurals\s*=\s*(\d+)/.exec(pluralForm) || [])[1] || 2));

	for (const text of TEXTE) {
		let wert = eigen[text];

		// Zähltexte: die Formenzahl muss zur Sprache passen, sonst zeigt die
		// Seite gar nichts an. Singular steht vorn, die übrigen Formen tragen
		// den Plural -- grammatisch vereinfacht, aber nie kaputt.
		if (wert !== undefined && Array.isArray(wert) && wert.length !== formen) {
			const gefuellt = [];
			for (let i = 0; i < formen; i++) {
				gefuellt.push(i === 0 ? wert[0] : (wert[1] !== undefined ? wert[1] : wert[0]));
			}
			wert = gefuellt;
		}

		if (wert === undefined) {
			for (const katalog of kataloge) {
				if (katalog[text] !== undefined && katalog[text] !== '') {
					wert = katalog[text];
					break;
				}
			}
		}
		if (wert === undefined) {
			if (!luecken.has(text)) { luecken.set(text, []); }
			luecken.get(text).push(sprache);
			continue;
		}
		if (!platzhalterPassen(text, wert)) {
			console.log('PLATZHALTER ' + sprache + ': ' + text);
			continue;
		}
		uebersetzt[text] = wert;
	}

	if (Object.keys(uebersetzt).length === 0) { continue; }

	const zeilen = TEXTE.filter((t) => uebersetzt[t] !== undefined)
		.map((t) => '    ' + JSON.stringify(t) + ' : ' + JSON.stringify(uebersetzt[t]));

	fs.writeFileSync(
		pfad.join(ZIEL, sprache + '.json'),
		'{ "translations": {\n' + zeilen.join(',\n') + '\n},"pluralForm" :"' + pluralForm + '"\n}\n',
		'utf8'
	);
	fs.writeFileSync(
		pfad.join(ZIEL, sprache + '.js'),
		'OC.L10N.register(\n    "dashboard",\n    {\n' + zeilen.join(',\n')
			+ '\n},\n"' + pluralForm + '");\n',
		'utf8'
	);
	geschrieben++;
}

console.log(geschrieben + ' Sprachdateien geschrieben.');
const offen = [...luecken.entries()].filter(([, l]) => l.length > 0);
if (offen.length) {
	console.log('\nOhne Übersetzung (Text -> Anzahl Sprachen):');
	offen.forEach(([text, l]) => console.log('  ' + l.length + '\t' + text));
}

// Neuer Build-Stempel, damit ?v= sich ändert und Browser die neuen
// Sprachdateien laden (Formel in build/asset-stempel.js).
const { stempel } = require(pfad.join(WURZEL, 'build', 'asset-stempel.js')).schreibe(WURZEL);
console.log('Build-Stempel ' + stempel + ' nach core/asset-stamp (bitte mit einchecken).');
