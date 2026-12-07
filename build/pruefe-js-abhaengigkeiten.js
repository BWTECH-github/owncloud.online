#!/usr/bin/env node
/*
 * Prüft die ausgelieferten und die gelockten JS-Abhängigkeiten gegen die
 * OSV-Datenbank (enthält die GitHub-Advisories).
 *
 * Quellen:
 *  - core/vendor/*: die eingecheckten Bower-Kopien mit ihrer echten Version
 *    (package.json der Kopie, sonst der Tag aus build/package.json). Sie gehen
 *    unverändert ins Paket, kein anderes Werkzeug sieht sie.
 *  - apps-external/market/package-lock.json: Laufzeit (steckt im Bündel) und
 *    Entwicklung (webpack, babel …) getrennt.
 *  - build/yarn.lock: Test- und Bauwerkzeug (karma, terser …). Was eine
 *    Bower-Kopie als Abhängigkeit nennt, läuft im Browser mit und zählt zur
 *    Laufzeit: gebündelt in ihrer Datei (markdown-it: entities, linkify-it,
 *    mdurl …; clipboard: delegate, select …) oder daneben geladen (backbone:
 *    underscore). Die Fassung im Lockfile steht für die gebündelte.
 *
 * Ein Fund in der Laufzeit lässt den Lauf scheitern, außer er steht mit Grund
 * in build/js-advisories-ausnahmen.json. Funde in Entwicklungswerkzeugen
 * erscheinen als Warnung, ohne den Lauf scheitern zu lassen; sie kommen nicht
 * ins Paket.
 *
 * Aufruf: node build/pruefe-js-abhaengigkeiten.js (aus der Wurzel des Repos)
 * Rückgabe: 0 ohne offene Laufzeitfunde, 1 mit offenen Funden, 2 bei Fehlern.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OSV = 'https://api.osv.dev/v1';
const IN_CI = !!process.env.GITHUB_ACTIONS;

// Ordnername in core/vendor -> Paketname bei npm (nur wo er abweicht).
const VENDOR_NPM_NAME = {
	jsTimezoneDetect: 'jstimezonedetect',
	jcrop: 'jcrop',
	snapjs: 'snapjs',
	'davclient.js': 'davclient.js'
};

function readJson(rel) {
	return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
}

function vendorPackages() {
	const deps = readJson('build/package.json').dependencies || {};
	const result = [];
	for (const [key, spec] of Object.entries(deps)) {
		if (!key.startsWith('@bower_components/')) {
			continue;
		}
		const dir = key.slice('@bower_components/'.length);
		if (!fs.existsSync(path.join(ROOT, 'core/vendor', dir))) {
			continue;
		}
		// Tag hinter '#', z. B. components/handlebars.js#v4.7.10
		let version = (spec.split('#')[1] || '').replace(/^v/, '');
		const pkgFile = path.join('core/vendor', dir, 'package.json');
		if (fs.existsSync(path.join(ROOT, pkgFile))) {
			const pkg = readJson(pkgFile);
			if (pkg.version) {
				version = pkg.version;
			}
		}
		const name = VENDOR_NPM_NAME[dir] || dir.toLowerCase();
		result.push({ name, version, quelle: `core/vendor/${dir}`, laufzeit: true });
	}
	return result;
}

function marketPackages() {
	const lock = readJson('apps-external/market/package-lock.json');
	const result = [];
	for (const [p, info] of Object.entries(lock.packages || {})) {
		if (!p || !info.version || info.link) {
			continue;
		}
		const name = info.name || p.slice(p.lastIndexOf('node_modules/') + 'node_modules/'.length);
		result.push({
			name,
			version: info.version,
			quelle: 'apps-external/market/package-lock.json',
			laufzeit: !info.dev && !info.devOptional
		});
	}
	return result;
}

function buildToolPackages() {
	const text = fs.readFileSync(path.join(ROOT, 'build/yarn.lock'), 'utf8');
	const entries = [];
	for (const block of text.split(/\n\s*\n/)) {
		const lines = block.trim().split('\n');
		const head = lines[0];
		if (!head || head.startsWith('#')) {
			continue;
		}
		const version = (block.match(/\n\s+version "([^"]+)"/) || [])[1];
		const specs = head.replace(/:$/, '').split(', ').map((spec) => spec.replace(/^"|"$/g, ''));
		const name = specs[0].slice(0, specs[0].lastIndexOf('@'));
		// Abhängigkeiten als "name@bereich", wie sie im Kopf des Eintrags
		// stehen, der sie auflöst.
		const deps = [];
		let inDeps = false;
		for (const line of lines.slice(1)) {
			if (/^ {2}\S/.test(line)) {
				inDeps = line === '  dependencies:';
			} else if (inDeps) {
				const dep = line.match(/^ {4}"?([^"\s]+)"? "([^"]+)"$/);
				if (dep) {
					deps.push(`${dep[1]}@${dep[2]}`);
				}
			}
		}
		entries.push({ name, version, specs, deps });
	}

	// Was eine Bower-Kopie verlangt (auch mittelbar), läuft im Browser mit.
	const bySpec = new Map();
	for (const entry of entries) {
		for (const spec of entry.specs) {
			bySpec.set(spec, entry);
		}
	}
	const bundled = new Map();
	const queue = entries
		.filter((entry) => entry.name.startsWith('@bower_components/'))
		// Ordner der Kopie; bei einem npm-Alias steht hinter dem Namen noch "@npm:paket".
		.map((entry) => ({ entry, dir: entry.name.slice('@bower_components/'.length).split('@')[0] }));
	while (queue.length) {
		const { entry, dir } = queue.shift();
		for (const spec of entry.deps) {
			const dep = bySpec.get(spec);
			if (dep && !bundled.has(dep)) {
				bundled.set(dep, dir);
				queue.push({ entry: dep, dir });
			}
		}
	}

	const result = [];
	for (const entry of entries) {
		// Die Bower-Kopien prüft vendorPackages() mit ihrer echten Version.
		if (!entry.version || entry.name.startsWith('@bower_components/')) {
			continue;
		}
		const dir = bundled.get(entry);
		result.push({
			name: entry.name,
			version: entry.version,
			quelle: dir ? `build/yarn.lock (Laufzeit von core/vendor/${dir})` : 'build/yarn.lock',
			laufzeit: !!dir
		});
	}
	return result;
}

async function post(url, body) {
	let lastError;
	for (let attempt = 1; attempt <= 4; attempt++) {
		try {
			const res = await fetch(url, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			});
			if (!res.ok) {
				throw new Error(`HTTP ${res.status}`);
			}
			return await res.json();
		} catch (e) {
			lastError = e;
			await new Promise((r) => setTimeout(r, attempt * 3000));
		}
	}
	throw new Error(`OSV nicht erreichbar (${url}): ${lastError.message}`);
}

async function get(url) {
	let lastError;
	for (let attempt = 1; attempt <= 4; attempt++) {
		try {
			const res = await fetch(url);
			if (!res.ok) {
				throw new Error(`HTTP ${res.status}`);
			}
			return await res.json();
		} catch (e) {
			lastError = e;
			await new Promise((r) => setTimeout(r, attempt * 3000));
		}
	}
	throw new Error(`OSV nicht erreichbar (${url}): ${lastError.message}`);
}

function severityOf(vuln) {
	const s = (vuln.database_specific || {}).severity;
	return s ? s.toLowerCase() : 'unbekannt';
}

function fixedVersions(vuln, name) {
	const fixed = new Set();
	for (const affected of vuln.affected || []) {
		if (!affected.package || affected.package.name !== name) {
			continue;
		}
		for (const range of affected.ranges || []) {
			for (const ev of range.events || []) {
				if (ev.fixed) {
					fixed.add(ev.fixed);
				}
			}
		}
	}
	return [...fixed].join(', ') || 'keine';
}

async function main() {
	const ausnahmen = readJson('build/js-advisories-ausnahmen.json').ausnahmen || {};
	const all = [...vendorPackages(), ...marketPackages(), ...buildToolPackages()];

	// Gleiche Paare nur einmal abfragen.
	const unique = new Map();
	for (const p of all) {
		const key = `${p.name}@${p.version}`;
		if (!unique.has(key)) {
			unique.set(key, []);
		}
		unique.get(key).push(p);
	}
	const keys = [...unique.keys()];
	const hits = new Map();
	for (let i = 0; i < keys.length; i += 500) {
		const chunk = keys.slice(i, i + 500);
		const queries = chunk.map((k) => {
			const p = unique.get(k)[0];
			return { package: { name: p.name, ecosystem: 'npm' }, version: p.version };
		});
		const res = await post(`${OSV}/querybatch`, { queries });
		(res.results || []).forEach((r, idx) => {
			if (r.vulns && r.vulns.length) {
				hits.set(chunk[idx], r.vulns.map((v) => v.id));
			}
		});
	}

	const details = new Map();
	for (const ids of hits.values()) {
		for (const id of ids) {
			if (!details.has(id)) {
				details.set(id, await get(`${OSV}/vulns/${encodeURIComponent(id)}`));
			}
		}
	}

	let offen = 0;
	const genutzteAusnahmen = new Set();
	const zeilen = [];
	for (const [key, ids] of hits) {
		const packages = unique.get(key);
		for (const id of ids) {
			const vuln = details.get(id);
			if (vuln.withdrawn) {
				continue;
			}
			const aliases = [id, ...(vuln.aliases || [])];
			const ausnahme = aliases.find((a) => ausnahmen[a]);
			for (const p of packages) {
				const text = `${p.quelle}: ${p.name} ${p.version} – ${id} (${severityOf(vuln)}, behoben in ${fixedVersions(vuln, p.name)}) ${vuln.summary || ''}`.trim();
				if (ausnahme && p.laufzeit) {
					genutzteAusnahmen.add(ausnahme);
					zeilen.push(`bewertet  ${text} – ${ausnahmen[ausnahme].grund}`);
				} else if (p.laufzeit) {
					offen++;
					zeilen.push(`OFFEN     ${text}`);
					if (IN_CI) {
						console.log(`::error title=JS-Advisory (Laufzeit)::${text}`);
					}
				} else {
					zeilen.push(`werkzeug  ${text}`);
					if (IN_CI) {
						console.log(`::warning title=JS-Advisory (nur Entwicklung)::${text}`);
					}
				}
			}
		}
	}

	zeilen.sort();
	console.log(zeilen.join('\n') || 'Keine bekannten Advisories.');
	for (const id of Object.keys(ausnahmen)) {
		if (!genutzteAusnahmen.has(id)) {
			// Veraltete Ausnahmen fallen auf, damit die Liste nicht wächst.
			console.log(`Hinweis: Ausnahme ${id} trifft nichts mehr und kann weg.`);
		}
	}
	console.log(`\n${all.length} Einträge, ${unique.size} Paare geprüft; offene Laufzeitfunde: ${offen}.`);
	return offen ? 1 : 0;
}

main().then((code) => process.exit(code), (err) => {
	console.error(err.message);
	process.exit(2);
});
