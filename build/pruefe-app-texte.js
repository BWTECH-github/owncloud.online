#!/usr/bin/env node
/**
 * Prüft die Kataloge der App-Texte (resources/app-texts/<sprache>.json):
 * Name, Kurz- und Langbeschreibung der Apps für Verwaltung → Apps, gelesen
 * von lib/private/App/AppTextCatalog.php.
 *
 *   node build/pruefe-app-texte.js
 *
 * Fehler (Rückgabewert 1):
 *  - Datei parst nicht, "language" passt nicht zum Dateinamen, Felder fehlen
 *    oder haben den falschen Typ;
 *  - ein Text ist leer, hat Leerraum am Rand oder einen einzelnen
 *    Zeilenumbruch (Absätze trennt eine Leerzeile; Name und Kurzbeschreibung
 *    sind einzeilig);
 *  - „ownCloud“ oder „lizensiert“ steht in einem Text;
 *  - die Beschreibung trägt andere `Code`-Stellen oder eine andere Zahl von
 *    Absätzen als die deutsche (Befehle und Pfade dürfen sich beim Übersetzen
 *    nicht ändern);
 *  - eine Wendung der Autorzeile fehlt, oder ein Muster (modifiedBy, basedOn)
 *    hat nicht genau einmal %1$s und %2$s;
 *  - ein Lizenzkürzel unter "licenses" ist nicht klein geschrieben oder hat
 *    keinen Namen;
 *  - de, de_DE oder eine Stufe-A-Sprache zeigt für eine App des deutschen
 *    Katalogs ein Feld nicht in ihrer Sprache (Sprache, dann Basissprache,
 *    ohne en). de_DE (Sie) muss jede App von de (Du) selbst tragen, sonst
 *    mischte der Rückfall Du-Texte in eine Sie-Oberfläche.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const DIRECTORY = path.join(__dirname, '..', 'resources', 'app-texts');
const FIELDS = ['name', 'summary', 'description'];
// Nutzerentscheid 07.10./04.11.2026: diese Sprachen vollständig. Die
// maschinellen Übersetzungen tragen "machineTranslated": true, bis ein
// Muttersprachler sie geprüft hat.
const TIER_A = ['de_AT', 'de_CH', 'en_GB', 'fr', 'es', 'it', 'nl', 'pt_BR', 'pt_PT', 'pl', 'ru', 'uk', 'tr',
	'cs_CZ', 'sv', 'da', 'nb_NO', 'fi_FI', 'ja', 'zh_CN', 'zh_TW', 'ko', 'ar', 'he'];
// Englisch (auch britisch) zeigt, was der en-Katalog nicht ersetzt, aus der info.xml.
const ENGLISH = ['en', 'en_GB'];

const errors = [];
const catalogs = {};

for (const file of fs.readdirSync(DIRECTORY).filter((n) => n.endsWith('.json')).sort()) {
	const language = file.slice(0, -5);
	const where = 'resources/app-texts/' + file;
	let catalog;
	try {
		catalog = JSON.parse(fs.readFileSync(path.join(DIRECTORY, file), 'utf8'));
	} catch (e) {
		errors.push(`${where}: ${String(e.message).split('\n')[0]}`);
		continue;
	}
	if (!catalog || typeof catalog !== 'object' || Array.isArray(catalog)) {
		errors.push(`${where}: kein Objekt`);
		continue;
	}
	if (catalog.language !== language) {
		errors.push(`${where}: "language" ist ${JSON.stringify(catalog.language)} statt "${language}"`);
	}
	if (typeof catalog.machineTranslated !== 'boolean') {
		errors.push(`${where}: "machineTranslated" fehlt oder ist kein Wahrheitswert`);
	}
	if (!catalog.apps || typeof catalog.apps !== 'object' || Array.isArray(catalog.apps)) {
		errors.push(`${where}: kein Objekt "apps"`);
		continue;
	}
	if (catalog.author !== undefined) {
		const author = catalog.author;
		const phrases = ['originalAuthors', 'modifiedBy', 'basedOn'];
		if (!author || typeof author !== 'object' || phrases.some((p) => typeof author[p] !== 'string')) {
			errors.push(`${where}: "author" braucht die Zeichenketten ${phrases.join(', ')}`);
		} else {
			for (const pattern of ['modifiedBy', 'basedOn']) {
				for (const placeholder of ['%1$s', '%2$s']) {
					if (author[pattern].split(placeholder).length !== 2) {
						errors.push(`${where}: author.${pattern} muss ${placeholder} genau einmal enthalten`);
					}
				}
			}
			if (/ownCloud/.test(phrases.map((p) => author[p]).join(' '))) {
				errors.push(`${where}: „ownCloud“ in author`);
			}
		}
	}
	// Lizenzkürzel → üblicher Name; gesucht wird klein geschrieben.
	if (catalog.licenses !== undefined) {
		const licenses = catalog.licenses;
		if (!licenses || typeof licenses !== 'object' || Array.isArray(licenses)) {
			errors.push(`${where}: "licenses" ist kein Objekt`);
		} else {
			for (const [code, name] of Object.entries(licenses)) {
				if (code === '' || code !== code.trim().toLowerCase()) {
					errors.push(`${where}: licenses.${code}: Kürzel klein und ohne Leerraum schreiben`);
				}
				if (typeof name !== 'string' || name.trim() === '' || name !== name.trim()) {
					errors.push(`${where}: licenses.${code}: leer oder Leerraum am Rand`);
				}
			}
		}
	}
	for (const [appId, texts] of Object.entries(catalog.apps)) {
		if (!texts || typeof texts !== 'object' || Array.isArray(texts)) {
			errors.push(`${where}: ${appId} ist kein Objekt`);
			continue;
		}
		for (const [field, text] of Object.entries(texts)) {
			const at = `${where}: ${appId}.${field}`;
			if (!FIELDS.includes(field)) { errors.push(`${at}: unbekanntes Feld`); continue; }
			if (typeof text !== 'string' || text.trim() === '') { errors.push(`${at}: leer oder keine Zeichenkette`); continue; }
			if (text !== text.trim()) { errors.push(`${at}: Leerraum am Anfang oder Ende`); }
			const badBreak = field === 'description' ? /(^|[^\n])\n(?!\n)|\n\n\n/ : /\n/;
			if (badBreak.test(text)) {
				errors.push(`${at}: Zeilenumbruch (${field === 'description' ? 'Absätze trennt genau eine Leerzeile' : 'einzeilig'})`);
			}
			if (/ownCloud|owncloud\/|lizensiert/.test(text)) { errors.push(`${at}: „ownCloud“ oder „lizensiert“`); }
		}
	}
	catalogs[language] = catalog;
}

const reference = catalogs.de && catalogs.de.apps;
if (!reference) {
	errors.push('resources/app-texts/de.json fehlt – der deutsche Katalog ist die Referenz');
} else {
	const codeSpans = (t) => (String(t).match(/`[^`]+`/g) || []).sort().join(' ');
	const paragraphs = (t) => String(t).split('\n\n').length;
	for (const [language, catalog] of Object.entries(catalogs)) {
		for (const [appId, texts] of Object.entries(catalog.apps)) {
			const expected = reference[appId];
			if (!expected) {
				errors.push(`resources/app-texts/${language}.json: ${appId} fehlt im deutschen Katalog`);
				continue;
			}
			if (typeof texts.description !== 'string') { continue; }
			if (codeSpans(texts.description) !== codeSpans(expected.description)) {
				errors.push(`resources/app-texts/${language}.json: ${appId}.description hat andere \`Code\`-Stellen als de `
					+ `(${codeSpans(texts.description) || '–'} statt ${codeSpans(expected.description) || '–'})`);
			}
			if (!ENGLISH.includes(language) && paragraphs(texts.description) !== paragraphs(expected.description)) {
				errors.push(`resources/app-texts/${language}.json: ${appId}.description hat ${paragraphs(texts.description)} `
					+ `statt ${paragraphs(expected.description)} Absätze`);
			}
		}
	}

	// Vollständigkeit: jedes Feld jeder App in der Sprache selbst oder ihrer Basissprache.
	const chain = (l) => [l, l.replace(/[_@].*$/, '')].filter((x, i, a) => a.indexOf(x) === i);
	for (const language of ['de', 'de_DE', ...TIER_A]) {
		if (ENGLISH.includes(language)) { continue; }
		const gaps = [];
		for (const appId of Object.keys(reference)) {
			for (const field of FIELDS) {
				const found = (language === 'de_DE' ? ['de_DE'] : chain(language))
					.some((l) => typeof catalogs[l]?.apps[appId]?.[field] === 'string');
				if (!found) { gaps.push(`${appId}.${field}`); }
			}
		}
		if (gaps.length) {
			errors.push(`${language}: ${gaps.length} Text(e) fehlen, z. B. ${gaps.slice(0, 3).join(', ')}`);
		}
	}
}

const count = Object.keys(catalogs).length;
if (errors.length) {
	console.error(`App-Texte: ${errors.length} Fehler in ${count} Katalogen`);
	for (const error of errors) { console.error('  ' + error); }
	process.exit(1);
}
const machine = Object.keys(catalogs).filter((l) => catalogs[l].machineTranslated).sort();
console.log(`App-Texte: ${count} Kataloge, ${Object.keys(reference).length} Apps, in Ordnung`
	+ (machine.length ? `; maschinell übersetzt (Prüfung durch Muttersprachler offen): ${machine.join(', ')}` : ''));
