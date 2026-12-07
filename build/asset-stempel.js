#!/usr/bin/env node
/**
 * Build-Stempel core/asset-stamp - der Anteil des ?v=-Hashes, der sich mit
 * jeder ausgelieferten Änderung an Skripten, Stylesheets und Sprachdateien
 * ändert.
 *
 *   node build/asset-stempel.js                  # Stempel berechnen und nach core/asset-stamp schreiben
 *   node build/asset-stempel.js --pruefen        # nur vergleichen: Rückgabe 1, wenn der Stempel nicht zum Baum passt
 *   node build/asset-stempel.js --wurzel <dir>   # anderer Baum
 *
 * lib/private/TemplateLayout.php mischt den Stempel in den ?v=-Hash jeder
 * Skript- und Stylesheet-Adresse. Ohne ihn kennte der Hash nur App- und
 * Kernversion, und die .htaccess lässt *.js/*.css ein halbes Jahr
 * "immutable" im Browser liegen: eine Änderung bei gleicher Version erreichte
 * niemanden, der die Seite schon einmal geladen hatte.
 *
 * FORMEL (an allen Stellen dieselbe - dieses Skript ist die einzige):
 *   Dateien  = alle *.min.js und *.min.css unter core, settings, apps,
 *              apps-external
 *            + alle Sprachdateien <ort>/l10n/*.js und *.json unter core,
 *              settings, lib, apps, apps-external (auch der vue-gettext-
 *              Katalog des Markts, l10n/translations.json)
 *              ohne node_modules; im Git-Baum nur Dateien, die git kennt
 *              oder kennen würde (git ls-files -co --exclude-standard), damit
 *              nicht eingecheckte Abhängigkeiten (lib/composer, vendor) den
 *              Stempel nicht vom eingecheckten Stand abweichen lassen
 *   Stempel  = die ersten 12 Hex-Zeichen von md5(Inhalt aller Dateien,
 *              aneinandergehängt in Pfadreihenfolge, Bytevergleich)
 * Keine Uhrzeit: gleiche Quellen ergeben denselben Stempel (kein Rauschen im
 * Baum, keine Merge-Konflikte), jede geänderte Datei einen neuen.
 *
 * Die Sprachdateien gehören seit 07.10.2026 dazu: vorher änderte eine reine
 * Übersetzungsänderung ?v= nie. Am 15.09.2026 lagen die kaputte und die
 * reparierte core/l10n/de.js unter derselben Adresse - wer die kaputte
 * geladen hatte, behielt den halb englischen Dialog „Endgültig löschen“
 * auch nach der Reparatur und nach einem Browser-Neustart (nachgestellt
 * 07.10.2026, Test 08-6).
 */
'use strict';
const fs = require('fs');
const pfad = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ORTE = ['core', 'settings', 'lib/l10n', 'apps', 'apps-external'];
const MINIFIKAT = /\.min\.(js|css)$/;
const SPRACHDATEI = /(^|\/)l10n\/[^/]+\.(js|json)$/;

function gehoertDazu(p) {
	if (p.split('/').includes('node_modules')) { return false; }
	if (SPRACHDATEI.test(p)) { return true; }
	return MINIFIKAT.test(p) && !p.startsWith('lib/');
}

/** Relative Pfade (mit /) aller Stempeldateien unter $wurzel. */
function dateiliste(wurzel) {
	let imGit = false;
	try {
		const oben = execFileSync('git', ['-C', wurzel, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
		imGit = fs.realpathSync(oben) === fs.realpathSync(wurzel);
	} catch (e) {
		imGit = false;
	}
	let liste;
	if (imGit) {
		liste = execFileSync('git', ['-C', wurzel, '-c', 'core.quotepath=off', 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...ORTE],
			{ encoding: 'utf8', maxBuffer: 256 << 20 })
			.split('\0').filter(Boolean)
			// gelöschte, aber noch eingetragene Dateien zählen nicht
			.filter((p) => fs.existsSync(pfad.join(wurzel, p)));
	} else {
		// Kein eigener Git-Baum (Paket, MINIFY_ROOT): was auf der Platte liegt.
		liste = [];
		const lauf = (rel) => {
			const voll = pfad.join(wurzel, rel);
			if (!fs.existsSync(voll)) { return; }
			for (const e of fs.readdirSync(voll, { withFileTypes: true })) {
				const kind = rel + '/' + e.name;
				if (e.isDirectory()) {
					if (e.name !== 'node_modules' && e.name !== '.git') { lauf(kind); }
				} else {
					liste.push(kind);
				}
			}
		};
		ORTE.forEach(lauf);
	}
	// Eindeutig und in Bytereihenfolge (die Pfade sind ASCII).
	return [...new Set(liste.filter(gehoertDazu))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function berechne(wurzel) {
	const hash = crypto.createHash('md5');
	const liste = dateiliste(wurzel);
	for (const p of liste) { hash.update(fs.readFileSync(pfad.join(wurzel, p))); }
	return { stempel: hash.digest('hex').slice(0, 12), anzahl: liste.length };
}

function schreibe(wurzel) {
	const { stempel, anzahl } = berechne(wurzel);
	fs.writeFileSync(pfad.join(wurzel, 'core', 'asset-stamp'), stempel + '\n');
	return { stempel, anzahl };
}

module.exports = { berechne, schreibe, dateiliste };

if (require.main === module) {
	const i = process.argv.indexOf('--wurzel');
	const wurzel = i > 0 ? pfad.resolve(process.argv[i + 1]) : pfad.join(__dirname, '..');
	if (process.argv.includes('--pruefen')) {
		const { stempel, anzahl } = berechne(wurzel);
		let eingecheckt = '';
		try { eingecheckt = fs.readFileSync(pfad.join(wurzel, 'core', 'asset-stamp'), 'utf8').trim(); } catch (e) { /* fehlt */ }
		if (eingecheckt !== stempel) {
			console.log(`asset-stempel: core/asset-stamp ist "${eingecheckt}", der Baum ergibt "${stempel}" (${anzahl} Dateien).`);
			console.log('  Neu setzen: node build/asset-stempel.js (oder make minify-assets) und core/asset-stamp einchecken.');
			process.exitCode = 1;
		} else {
			console.log(`asset-stempel: ${stempel} passt (${anzahl} Dateien).`);
		}
	} else {
		const { stempel, anzahl } = schreibe(wurzel);
		console.log(`asset-stempel: ${stempel} nach core/asset-stamp (${anzahl} Dateien)`);
	}
}
