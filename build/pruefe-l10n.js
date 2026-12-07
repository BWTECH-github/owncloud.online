#!/usr/bin/env node
/**
 * Prüft alle Sprachdateien, bevor sie ausgeliefert werden.
 *
 *   node build/pruefe-l10n.js                  # Arbeitsbaum (was auf der Platte liegt)
 *   node build/pruefe-l10n.js --wurzel <dir>   # anderer Baum, z. B. eine Installation mit apps-external
 *   node build/pruefe-l10n.js --ref <commit>   # einen Git-Stand ohne Checkout, z. B. vor dem Ausrollen
 *   … --hinweise                               # zusätzlich die Hinweise ausgeben
 *
 * Geprüft werden die Kataloge unter core, settings, lib, apps/* und
 * apps-external/* (jeweils <ort>/l10n/<sprache>.js und .json) sowie der
 * vue-gettext-Katalog des Markts (l10n/translations.json).
 *
 * Warum: Am 15.09.2026 (6f3d9547e8) gerieten neue Einträge in den vier
 * deutschen core/l10n/*.js HINTER die Abschlusszeile. Die .json blieben
 * gültig, die .js nicht - OC.L10N.register lief nie, jeder Kerntext im
 * Browser fiel auf Englisch zurück („No“/„Yes“ im Dialog „Endgültig löschen“,
 * Test 08-6). Drei Minuten nach dem Commit lag der Stand auf dem
 * Redesign-Server und blieb dort sieben Tage; kein Schritt hat es bemerkt.
 *
 * Fehler (Rückgabewert 1):
 *  - *.js lässt sich nicht ausführen oder ruft OC.L10N.register nicht genau
 *    einmal für die eigene App auf;
 *  - *.json parst nicht oder hat kein Objekt „translations“ / keine
 *    Zeichenkette „pluralForm“;
 *  - die Pluralregel lässt sich nicht so übersetzen, wie es core/js/l10n.js
 *    tut (dann wirft n() im Browser), oder liefert einen Index außerhalb
 *    von nplurals;
 *  - .js und .json derselben Sprache tragen nicht dieselben Schlüssel, Werte
 *    und Pluralregel;
 *  - de_DE (Sie) fehlt ein Schlüssel aus de (Du): der Rückfall Variante ->
 *    Basissprache (lib/private/L10N/Factory.php) mischte sonst Du-Texte in
 *    eine Sie-Oberfläche.
 * Hinweise (kein Fehler): Lücken anderer Regionalvariante gegenüber ihrer
 * Basissprache (der Rückfall zeigt dort die Basissprache), Übersetzungen
 * ohne einen Platzhalter des Quelltexts.
 */
'use strict';
const fs = require('fs');
const pfad = require('path');
const vm = require('vm');
const { execFileSync, spawnSync } = require('child_process');

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const WURZEL = arg('--wurzel') ? pfad.resolve(arg('--wurzel')) : pfad.join(__dirname, '..');
const REF = arg('--ref');
const MUSTER = /^(core|settings|lib|apps\/[^/]+|apps-external\/[^/]+)\/l10n\/([^/]+)\.(js|json)$/;
// vue-gettext-Katalog des Markts, kein Katalog im Kernformat (eigene Prüfung unten).
const VUE_GETTEXT = /^apps(-external)?\/[^/]+\/l10n\/translations\.json$/;

/** Liefert [{pfad, inhalt}] aus einem Git-Stand oder von der Platte. */
function dateien() {
	if (REF) {
		const liste = execFileSync('git', ['-C', WURZEL, 'ls-tree', '-r', REF, '--', 'core/l10n', 'settings/l10n', 'lib/l10n', 'apps', 'apps-external'],
			{ encoding: 'utf8', maxBuffer: 256 << 20 })
			.split('\n').filter(Boolean)
			.map((z) => { const [meta, p] = z.split('\t'); return { oid: meta.split(' ')[2], pfad: p }; })
			.filter((e) => MUSTER.test(e.pfad) || VUE_GETTEXT.test(e.pfad));
		const roh = spawnSync('git', ['-C', WURZEL, 'cat-file', '--batch'],
			{ input: liste.map((e) => e.oid).join('\n') + '\n', maxBuffer: 1 << 30 }).stdout;
		let pos = 0;
		return liste.map((e) => {
			const kopfEnde = roh.indexOf(10, pos);
			const groesse = parseInt(roh.slice(pos, kopfEnde).toString().split(' ')[2], 10);
			const inhalt = roh.slice(kopfEnde + 1, kopfEnde + 1 + groesse).toString('utf8');
			pos = kopfEnde + 1 + groesse + 1;
			return { pfad: e.pfad, inhalt };
		});
	}
	// Von der Platte: die Kataloge liegen immer direkt in <ort>/l10n, ein
	// Lauf durch die ganzen Bäume (core/vendor, node_modules) ist unnötig.
	const orte = ['core', 'settings', 'lib'];
	for (const oben of ['apps', 'apps-external']) {
		const basis = pfad.join(WURZEL, oben);
		if (!fs.existsSync(basis)) { continue; }
		for (const app of fs.readdirSync(basis).sort()) { orte.push(oben + '/' + app); }
	}
	const raus = [];
	for (const ort of orte) {
		const ordner = pfad.join(WURZEL, ort, 'l10n');
		if (!fs.existsSync(ordner) || !fs.statSync(ordner).isDirectory()) { continue; }
		for (const name of fs.readdirSync(ordner).sort()) {
			const p = ort + '/l10n/' + name;
			if (MUSTER.test(p) || VUE_GETTEXT.test(p)) {
				raus.push({ pfad: p, inhalt: fs.readFileSync(pfad.join(ordner, name), 'utf8') });
			}
		}
	}
	return raus;
}

/**
 * Übersetzt die Pluralregel genau wie core/js/l10n.js (_generatePluralFunction)
 * und wertet sie für einige Zahlen aus. Wirft, wenn der Browser an ihr
 * scheitern würde.
 */
function pruefePluralregel(regel) {
	const muster = new RegExp('^(\\s*nplurals\\s*=\\s*[0-9]+\\s*;\\s*plural\\s*=\\s*(?:\\s|[-\\?\\|&=!<>+*/%:;a-zA-Z0-9_\\(\\)])+)', 'm');
	if (!muster.test(regel)) { throw new Error(`Pluralregel unlesbar: "${regel}"`); }
	let pf = regel;
	if (!/;\s*$/.test(pf)) { pf += ';'; }
	let f;
	try {
		// eslint-disable-next-line no-new-func
		f = new Function('n', 'var plural; var nplurals; ' + pf + ' return { "nplural" : nplurals, "plural" : (plural === true ? 1 : plural ? plural : 0) };');
	} catch (e) {
		throw new Error(`Pluralregel kaputt (${String(e.message).split('\n')[0]}): "${regel}"`);
	}
	for (const n of [0, 1, 2, 5, 11, 21, 101, 1000]) {
		const r = f(n);
		if (!(r.nplural >= 1) || !(r.plural >= 0 && r.plural < r.nplural)) {
			throw new Error(`Pluralregel liefert für n=${n} Form ${r.plural} von ${r.nplural}: "${regel}"`);
		}
	}
}

const fehler = [];
const hinweise = [];
const kataloge = {};
let anzahlDateien = 0;
for (const { pfad: p, inhalt } of dateien()) {
	anzahlDateien++;
	if (VUE_GETTEXT.test(p)) {
		try {
			const j = JSON.parse(inhalt);
			if (!j || typeof j !== 'object' || Object.values(j).some((x) => !x || typeof x !== 'object')) {
				throw new Error('kein Objekt <sprache> -> {msgid: übersetzung}');
			}
		} catch (e) {
			fehler.push(`${p}: ${String(e.message).split('\n')[0]}`);
		}
		continue;
	}
	const [, ort, sprache, art] = p.match(MUSTER);
	const app = ort.includes('/') ? ort.split('/')[1] : ort;
	const schluessel = ort + '|' + sprache;
	try {
		if (art === 'json') {
			const j = JSON.parse(inhalt);
			if (!j || typeof j.translations !== 'object' || j.translations === null || Array.isArray(j.translations)) {
				throw new Error('kein Objekt "translations"');
			}
			if (typeof j.pluralForm !== 'string') { throw new Error('kein "pluralForm"'); }
			pruefePluralregel(j.pluralForm);
			Object.assign(kataloge[schluessel] = kataloge[schluessel] || {}, { json: j.translations, jsonPlural: j.pluralForm });
		} else {
			const aufrufe = [];
			vm.runInNewContext(inhalt, { OC: { L10N: { register: (a, b, f) => aufrufe.push([a, b, f]) } } },
				{ filename: p, timeout: 1000 });
			if (aufrufe.length !== 1) { throw new Error(`OC.L10N.register ${aufrufe.length}× statt 1×`); }
			const [a, b, f] = aufrufe[0];
			if (a !== app) { throw new Error(`registriert "${a}" statt "${app}"`); }
			if (!b || typeof b !== 'object' || Array.isArray(b)) { throw new Error('Bündel ist kein Objekt'); }
			if (typeof f === 'string') { pruefePluralregel(f); }
			Object.assign(kataloge[schluessel] = kataloge[schluessel] || {}, { js: b, jsPlural: f });
		}
	} catch (e) {
		fehler.push(`${p}: ${String(e.message).split('\n')[0]}`);
	}
}

const PLATZHALTER = /%\d+\$[sd]|%[sdn]|\{[a-zA-Z_][a-zA-Z0-9_]*\}/g;
for (const [schluessel, k] of Object.entries(kataloge)) {
	const [ort, sprache] = schluessel.split('|');
	if (k.js && k.json) {
		const nurJs = Object.keys(k.js).filter((x) => !(x in k.json));
		const nurJson = Object.keys(k.json).filter((x) => !(x in k.js));
		const anders = Object.keys(k.js).filter((x) => x in k.json && JSON.stringify(k.js[x]) !== JSON.stringify(k.json[x]));
		if (nurJs.length || nurJson.length || anders.length) {
			fehler.push(`${ort}/l10n/${sprache}: .js/.json weichen ab (nur .js ${nurJs.length}, nur .json ${nurJson.length}, anderer Wert ${anders.length})`);
		}
		if (typeof k.jsPlural === 'string' && k.jsPlural !== k.jsonPlural) {
			fehler.push(`${ort}/l10n/${sprache}: Pluralregel in .js und .json verschieden`);
		}
	}
	const t = k.json || k.js || {};
	// Platzhalter: was der Quelltext trägt, muss die Übersetzung auch tragen.
	let ohnePlatzhalter = 0;
	for (const [quelle, ziel] of Object.entries(t)) {
		const soll = (quelle.match(PLATZHALTER) || []);
		const werte = Array.isArray(ziel) ? ziel : [ziel];
		if (soll.length && werte.some((w) => soll.some((x) => x !== '%n' && !String(w).includes(x)))) { ohnePlatzhalter++; }
	}
	if (ohnePlatzhalter) { hinweise.push(`${ort}/l10n/${sprache}: ${ohnePlatzhalter} Übersetzung(en) ohne Platzhalter des Quelltexts`); }
	// Regionalvariante gegen Basissprache.
	const basis = sprache.replace(/[_@].*$/, '');
	if (basis !== sprache && kataloge[ort + '|' + basis]) {
		const b = kataloge[ort + '|' + basis].json || kataloge[ort + '|' + basis].js || {};
		const fehlt = Object.keys(b).filter((x) => !(x in t));
		if (fehlt.length) {
			const zeile = `${ort}/l10n/${sprache}: ${fehlt.length} Schlüssel aus ${basis} fehlen`;
			if (sprache === 'de_DE') {
				fehler.push(zeile + ' (de_DE muss de vollständig abdecken, sonst zeigt der Rückfall Du statt Sie), z. B. ' + JSON.stringify(fehlt[0]));
			} else {
				hinweise.push(zeile + ' (der Rückfall zeigt dort ' + basis + ')');
			}
		}
	}
}

console.log(`pruefe-l10n: ${anzahlDateien} Dateien, ${Object.keys(kataloge).length} Kataloge${REF ? ' in ' + REF : ''}, ${fehler.length} Fehler, ${hinweise.length} Hinweis(e)`);
for (const f of fehler) { console.log('  FEHLER  ' + f); }
if (process.argv.includes('--hinweise')) { for (const h of hinweise) { console.log('  Hinweis ' + h); } }
process.exitCode = fehler.length ? 1 : 0;
