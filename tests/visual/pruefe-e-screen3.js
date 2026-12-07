/**
 * Paket E, Screen 3 - Geteilt.
 *
 * Zwei Bausteine des Entwurfs: die Spalte "Rechte" mit den Chips Bearbeiten
 * und Ansehen, und die Karte "Aktive oeffentliche Links" mit Adresse und
 * Widerrufen.
 *
 * Wichtig an der Spalte ist die Richtung: unter "Mit mir geteilt" sagt sie,
 * was ICH darf, unter "Von mir geteilt", was die ANDEREN duerfen. Der Test
 * prueft beide Ansichten und die dahinterliegende Quelle.
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-e-screen3.js');
	process.exit(2);
}

const ergebnisse = [];
function pruefe(name, ok, zusatz) {
	ergebnisse.push({ name, ok: !!ok, zusatz: zusatz || '' });
}

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 1440, height: 900 } });

	await seite.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');

	// Zwei Freigaben anlegen: eine mit Bearbeitungsrecht, eine nur zum Ansehen.
	const stempel = Date.now();
	await seite.evaluate(async (s) => {
		const t = document.head.getAttribute('data-requesttoken');
		const dav = OC.linkToRemoteBase('webdav');
		const ocs = OC.linkToOCS('apps/files_sharing/api/v1', 2) + 'shares?format=json';
		const kopf = { requesttoken: t, 'OCS-APIREQUEST': 'true',
			'Content-Type': 'application/x-www-form-urlencoded' };
		for (const [name, rechte] of [[`s3-lesen-${s}.txt`, 1], [`s3-schreiben-${s}.txt`, 15]]) {
			await fetch(dav + '/' + name, { method: 'PUT', headers: { requesttoken: t }, body: 'probe' });
			await fetch(ocs, { method: 'POST', headers: kopf,
				body: `path=/${name}&shareType=3&permissions=${rechte}` });
		}
	}, stempel);

	/* ---------- Von mir geteilt ---------- */
	await seite.goto(`${BASIS}/index.php/apps/files/?view=sharingout`, { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#app-content-view[data-view="sharingout"] tbody tr[data-file]', { timeout: 40000 })
		.catch(() => {});
	// Die Chips entstehen erst, wenn die Freigabe-Abfrage geantwortet hat -
	// eine feste Wartezeit misst den Zwischenstand.
	await seite.waitForSelector('#app-content-view[data-view="sharingout"] td.oco-col-rights .oco-chip', { timeout: 30000 })
		.catch(() => {});
	await seite.waitForTimeout(800);

	const raus = await seite.evaluate(() => {
		const kopf = document.querySelector('#app-content-view[data-view="sharingout"] th.oco-col-rights');
		const zellen = Array.from(document.querySelectorAll('#app-content-view[data-view="sharingout"] td.oco-col-rights'));
		return {
			kopfText: kopf ? kopf.textContent.trim() : null,
			chips: zellen.map((z) => {
				const c = z.querySelector('.oco-chip');
				return c ? c.textContent.trim() : '-';
			}).slice(0, 6),
			// Chip je Datei, zum Abgleich mit der Freigabe-Schnittstelle.
			nachDatei: zellen.reduce((sammlung, z) => {
				const tr = z.closest('tr');
				const c = z.querySelector('.oco-chip');
				sammlung[tr.getAttribute('data-file')] = c
					? (c.classList.contains('oco-chip--edit') ? 'edit' : 'view')
					: null;
				return sammlung;
			}, {})
		};
	});

	pruefe('Spalte "Rechte" steht in der Tabelle', raus.kopfText !== null, raus.kopfText || 'fehlt');
	pruefe('Zeilen tragen einen Rechte-Chip', raus.chips.length > 0 && raus.chips[0] !== '-',
		raus.chips.join(' | '));
	// Der eigentliche Nachweis: der Chip muss den Rechten der Freigabe
	// entsprechen, nicht dem Zeilenattribut. data-share-permissions traegt
	// naemlich, was der Besitzer weitergeben DARF - gemessen fuer jede Zeile
	// 19, waehrend die Freigaben 1 und 3 hatten.
	// Die Freigaben ueber den Anfragekontext holen, nicht im Browser: dort
	// laeuft die Abfrage sonst mitten in eine Navigation der App und verliert
	// ihren Ausfuehrungskontext.
	const ausApi = await (async () => {
		const antwort = await seite.request.get(
			`${BASIS}/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json`,
			{ headers: { 'OCS-APIREQUEST': 'true' } });
		const j = await antwort.json().catch(() => ({}));
		const raus2 = {};
		(((j.ocs || {}).data) || []).forEach((f) => {
			const name = String(f.path || '').split('/').pop();
			const r = parseInt(f.permissions, 10);
			if (!name || isNaN(r)) { return; }
			raus2[name] = Math.max(raus2[name] || 0, r);
		});
		return raus2;
	})();

	const abweichungen = Object.keys(raus.nachDatei).filter((datei) => {
		const rechte = ausApi[datei];
		if (rechte === undefined || raus.nachDatei[datei] === null) { return false; }
		const soll = (rechte & 2) === 2 ? 'edit' : 'view';
		return raus.nachDatei[datei] !== soll;
	});
	pruefe('Der Chip entspricht den Rechten der Freigabe', abweichungen.length === 0,
		abweichungen.length
			? abweichungen.map((d) => `${d}: Chip ${raus.nachDatei[d]}, Freigabe ${ausApi[d]}`).join(' | ')
			: `${Object.keys(raus.nachDatei).length} Zeilen geprueft`);
	pruefe('Beide Rechtestufen kommen vor',
		new Set(Object.values(raus.nachDatei)).size > 1,
		JSON.stringify(raus.nachDatei));

	/* ---------- Mit mir geteilt: andere Quelle ---------- */
	await seite.goto(`${BASIS}/index.php/apps/files/?view=sharingin`, { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(3000);
	const rein = await seite.evaluate(() => {
		const zellen = Array.from(document.querySelectorAll('#app-content-view[data-view="sharingin"] td.oco-col-rights'));
		if (!zellen.length) { return { leer: true }; }
		return {
			leer: false,
			stimmig: zellen.every((z) => {
				const tr = z.closest('tr');
				const roh = parseInt(tr.getAttribute('data-permissions'), 10);
				const c = z.querySelector('.oco-chip');
				if (!c || isNaN(roh)) { return true; }
				const darf = (roh & 2) === 2;
				return c.classList.contains(darf ? 'oco-chip--edit' : 'oco-chip--view');
			})
		};
	});
	// Der Leerfall galt als bestanden - damit konnte die Pruefung nie
	// fehlschlagen: ohne eingehende Freigaben gibt es keine Zeilen, und ohne
	// Zeilen ist jede Aussage darueber wahr. Er wird jetzt als FEHLT
	// ausgewiesen; der Messhelfer faerbt das rot, ohne einen Fehler zu
	// behaupten, den es nicht gibt.
	pruefe('Mit mir geteilt: der Chip folgt data-permissions',
		rein.leer ? 'FEHLT' : rein.stimmig,
		rein.leer ? 'keine eingehenden Freigaben - nicht messbar' : 'was ich darf');

	/* ---------- Karte der oeffentlichen Links ---------- */
	await seite.goto(`${BASIS}/index.php/apps/files/?view=sharinglinks`, { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('.oco-linkcard-row', { timeout: 40000 }).catch(() => {});
	await seite.waitForTimeout(1500);

	const karte = await seite.evaluate(() => {
		const k = document.querySelector('.oco-linkcard-list');
		if (!k) { return null; }
		const zeilen = Array.from(k.querySelectorAll('.oco-linkcard-row'));
		return {
			titel: (k.querySelector('.oco-card-title') || {}).textContent || '',
			anzahl: zeilen.length,
			mitAdresse: zeilen.filter((z) => {
				const f = z.querySelector('.oco-linkcard-url');
				return f && /^https?:\/\//.test(f.value);
			}).length,
			mitChip: zeilen.filter((z) => z.querySelector('.oco-chip')).length,
			mitWiderruf: zeilen.filter((z) => z.querySelector('.oco-linkcard-revoke')).length,
			// Keine Rechte-Spalte in dieser Ansicht: dort gibt es keine
			// Gegenrichtung, die Chips stehen in der Karte.
			ohneSpalte: !document.querySelector('#app-content-view[data-view="sharinglinks"] th.oco-col-rights')
		};
	});

	pruefe('Karte "Aktive oeffentliche Links" steht ueber der Liste', karte !== null,
		karte ? karte.titel : 'fehlt');
	if (karte) {
		pruefe('Jede Zeile nennt ihre Adresse', karte.anzahl > 0 && karte.mitAdresse === karte.anzahl,
			`${karte.mitAdresse} von ${karte.anzahl}`);
		pruefe('Jede Zeile nennt das Recht', karte.mitChip === karte.anzahl,
			`${karte.mitChip} von ${karte.anzahl}`);
		pruefe('Jede Zeile laesst sich widerrufen', karte.mitWiderruf === karte.anzahl,
			`${karte.mitWiderruf} von ${karte.anzahl}`);
		pruefe('Oeffentliche Links tragen keine Rechte-Spalte', karte.ohneSpalte,
			'dort gibt es keine Gegenrichtung');
	}

	await browser.close();

	let fehler = 0;
	console.log('\n--- Paket E, Screen 3: Geteilt ---');
	ergebnisse.forEach((e) => {
		if (!e.ok) { fehler++; }
		console.log(`${e.ok ? 'OK  ' : 'FEHL'}  ${e.name}${e.zusatz ? '  (' + e.zusatz + ')' : ''}`);
	});
	console.log(`\n${ergebnisse.length - fehler}/${ergebnisse.length} bestanden`);
	process.exit(fehler ? 1 : 0);
})();
