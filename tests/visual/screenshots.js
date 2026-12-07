/**
 * Erzeugt die Bilder für die Oberflächen-Dokumentation.
 *
 * Jedes Bild zeigt einen Screen des Entwurfs im tatsächlichen Zustand der
 * laufenden Instanz — keine Montage, kein Prototyp. Wer die Doku liest, sieht
 * damit das, was ein Benutzer sieht.
 *
 * Aufruf:  OC_PASSWORD=… node tests/visual/screenshots.js
 * Ziel:    docs/img/redesign/*.png
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
'use strict';

const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=… node tests/visual/screenshots.js');
	process.exit(2);
}

const ZIEL = path.join(__dirname, '..', '..', 'docs', 'img', 'redesign');
fs.mkdirSync(ZIEL, { recursive: true });

/** Schreibt ein Bild und meldet, was tatsächlich darauf zu sehen war. */
async function bild(seite, name, hinweis) {
	const datei = path.join(ZIEL, name + '.png');
	await seite.screenshot({ path: datei });
	const groesse = Math.round(fs.statSync(datei).size / 1024);
	console.log('  ' + name.padEnd(28) + groesse + ' KB' + (hinweis ? '   ' + hinweis : ''));
}

/** Wartet, bis die Dateiliste steht. */
async function listeBereit(seite) {
	await seite.waitForSelector('#fileList tr', { timeout: 30000 }).catch(() => {});
	await seite.waitForTimeout(1200);
}

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({
		viewport: { width: 1440, height: 900 },
		// Einfache Dichte: doppelte Auflösung wog allein für die Anmeldeseite
		// 2,1 MB - für eine Dokumentation ist das Ballast.
		deviceScaleFactor: 1,
	});
	const seite = await kontext.newPage();

	console.log('\nBilder für die Oberflächen-Dokumentation\n');

	// --- Anmeldung ------------------------------------------------------
	await seite.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(1500);
	await bild(seite, '00-anmeldung', 'vor der Anmeldung');

	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');
	await seite.waitForTimeout(2500);

	// --- 1 · Start ------------------------------------------------------
	await seite.goto(`${BASIS}/index.php/apps/dashboard/`, { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(2500);
	await bild(seite, '01-start', 'Dashboard');

	// --- 2 · Dateien ----------------------------------------------------
	await seite.goto(`${BASIS}/index.php/apps/files/`, { waitUntil: 'domcontentloaded' });
	await listeBereit(seite);
	await bild(seite, '02-dateien');

	// Auswahl: die dunkle Aktionsleiste erscheint.
	const ersteZeile = await seite.$('#fileList tr[data-file] .selectCheckBox + label');
	if (ersteZeile) {
		await ersteZeile.click();
		await seite.waitForTimeout(1200);
		await bild(seite, '02b-dateien-auswahl', 'mit Aktionsleiste');
		await seite.keyboard.press('Escape');
		await seite.waitForTimeout(600);
	}

	// Detailpanel einer Datei.
	const name = await seite.$('#fileList tr[data-file] .name');
	if (name) {
		await seite.evaluate(() => {
			const a = document.querySelector('#fileList tr[data-file] .action-menu');
			if (a) { a.click(); }
		});
		await seite.waitForTimeout(900);
		await bild(seite, '02c-zeilenmenue', 'Menü einer Zeile');
		await seite.keyboard.press('Escape');
		await seite.waitForTimeout(500);
	}

	// --- 7 · Upload läuft ------------------------------------------------
	//
	// Das Panel zeigt sich nur während einer Übertragung. Eine Datei, die
	// groß genug ist, um den Fortschritt zu sehen, wird dafür eigens erzeugt
	// und danach wieder entfernt.
	{
		const os = require('os');
		const grossePfad = path.join(os.tmpdir(), 'oco-doku-upload.bin');
		fs.writeFileSync(grossePfad, Buffer.alloc(24 * 1024 * 1024, 7));
		const [wahl] = await Promise.all([
			seite.waitForEvent('filechooser', { timeout: 15000 }),
			seite.click('#oco-upload-button'),
		]);
		await wahl.setFiles(grossePfad);

		// Auf einen Moment warten, in dem der Balken sichtbar gewachsen ist.
		for (let i = 0; i < 40; i++) {
			const stand = await seite.evaluate(() => {
				const p = document.querySelector('.oco-uploads');
				if (!p || p.hasAttribute('hidden')) { return 0; }
				const f = p.querySelector('.oco-uploads-total-fill');
				return f ? (parseFloat(f.style.width) || 0) : 0;
			});
			if (stand > 15 && stand < 95) { break; }
			await seite.waitForTimeout(200);
		}
		await bild(seite, '07-upload', 'Panel während der Übertragung');
		await seite.waitForTimeout(6000);
		fs.unlinkSync(grossePfad);
		await seite.evaluate(async () => {
			await fetch(OC.linkToRemoteBase('dav') + '/files/' + OC.getCurrentUser().uid + '/oco-doku-upload.bin',
				{ method: 'DELETE', headers: { requesttoken: OC.requestToken }, credentials: 'same-origin' });
		}).catch(() => {});
	}

	// --- Detailpanel und Freigabe ----------------------------------------
	await seite.goto(`${BASIS}/index.php/apps/files/`, { waitUntil: 'domcontentloaded' });
	await listeBereit(seite);
	await seite.evaluate(() => {
		const z = document.querySelector('#fileList tr[data-file] a.name');
		if (z) { z.click(); }
	});
	await seite.waitForTimeout(2500);
	await bild(seite, '02d-detailpanel', 'Reiter des Detailpanels');

	// Freigabe-Reiter mit dem Feld für Benutzer und Gruppen.
	await seite.evaluate(() => {
		const r = [...document.querySelectorAll('#app-sidebar .tabHeader')]
			.find((t) => /Freigabe|Sharing/i.test(t.textContent));
		if (r) { r.click(); }
	});
	await seite.waitForTimeout(2000);
	await bild(seite, '02e-freigabe', 'Freigabe einer Datei');

	// --- Rückfrage vor dem Löschen ---------------------------------------
	await seite.keyboard.press('Escape');
	await seite.waitForTimeout(800);
	const kaestchen = await seite.$('#fileList tr[data-file] .selectCheckBox + label');
	if (kaestchen) {
		await kaestchen.click();
		await seite.waitForSelector('.oco-selectbar:not([hidden]) [data-action="delete"]', { timeout: 15000 }).catch(() => {});
		await seite.click('.oco-selectbar [data-action="delete"]').catch(() => {});
		await seite.waitForSelector('.oc-dialog', { timeout: 15000 }).catch(() => {});
		await seite.waitForTimeout(800);
		await bild(seite, '02f-rueckfrage-loeschen', 'fragt nach und nennt den Papierkorb');
		await seite.evaluate(() => {
			const k = [...document.querySelectorAll('.oc-dialog-buttonrow button')];
			const nein = k.find((b) => !b.classList.contains('primary'));
			if (nein) { nein.click(); }
		});
		await seite.waitForTimeout(600);
		await seite.keyboard.press('Escape');
	}

	// --- 3 · Geteilt ----------------------------------------------------
	await seite.goto(`${BASIS}/index.php/apps/files/?view=sharingout`, { waitUntil: 'domcontentloaded' });
	await listeBereit(seite);
	await bild(seite, '03-geteilt', 'von mir geteilt');

	// --- 4 · Suche ------------------------------------------------------
	await seite.goto(`${BASIS}/index.php/apps/files?dir=/probe-ordner-eins`, { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#searchbox', { timeout: 30000 });
	await seite.click('#searchbox');
	await seite.type('#searchbox', 'probe', { delay: 60 });
	await seite.waitForSelector('#searchresults tr.result', { timeout: 90000 }).catch(() => {});
	await seite.waitForTimeout(2500);
	await bild(seite, '04-suche', 'mit Filterchips');

	// Ein gesetzter Filter: der Chip ist gedrückt, "Zurücksetzen" erscheint.
	await seite.click('.oco-search-filters .oco-chip-group:nth-of-type(1) .oco-chip:nth-child(4)')
		.catch(() => {});
	await seite.waitForTimeout(7000);
	await bild(seite, '04b-suche-gefiltert', 'nach Bildern gefiltert');

	// --- 5 · Papierkorb -------------------------------------------------
	await seite.goto(`${BASIS}/index.php/apps/files/?view=trashbin`, { waitUntil: 'domcontentloaded' });
	await listeBereit(seite);
	await bild(seite, '05-papierkorb');

	// --- 6 · Leerer Ordner ----------------------------------------------
	await seite.goto(`${BASIS}/index.php/apps/files?dir=/probe-ordner-zwei`, { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(2500);
	await bild(seite, '06-leerer-ordner', 'Dropzone und Einstiegskarten');

	// --- 8 · Einstellungen ----------------------------------------------
	await seite.goto(`${BASIS}/index.php/settings/personal`, { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(2000);
	await bild(seite, '08-einstellungen', 'Profil');

	await seite.goto(`${BASIS}/index.php/settings/personal?sectionid=storage`, { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(1500);
	await bild(seite, '08b-speicher', 'Speicherkarte');

	await seite.goto(`${BASIS}/index.php/settings/personal?sectionid=security`, { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(2000);
	await bild(seite, '08c-sicherheit', 'Geräte und Sitzungen');

	await seite.goto(`${BASIS}/index.php/settings/personal?sectionid=locale`, { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(1500);
	await bild(seite, '08d-sprache', 'Sprache und Region');

	// --- 9 · Administration ---------------------------------------------
	await seite.goto(`${BASIS}/index.php/settings/users`, { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(3000);
	await bild(seite, '09-administration', 'Benutzer und Gruppen');

	// Die Spaltenauswahl am Fuß der linken Spalte.
	await seite.evaluate(() => {
		const k = document.getElementById('app-settings-header');
		if (k) { k.click(); }
	});
	await seite.waitForTimeout(1200);
	await bild(seite, '09c-spaltenauswahl', 'Spalten ein- und ausblenden');

	// Das Formular für einen neuen Benutzer.
	await seite.evaluate(() => {
		const k = document.querySelector('#new-user-button, #createuser, .oco-btn-primary');
		if (k) { k.click(); }
	});
	await seite.waitForTimeout(1200);
	await bild(seite, '09d-benutzer-anlegen', 'neuen Benutzer anlegen');
	await seite.keyboard.press('Escape');

	await seite.goto(`${BASIS}/index.php/apps/market/`, { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(4000);
	await bild(seite, '09b-markt', 'Market-App');

	await kontext.close();

	// --- 10 · Mobil ------------------------------------------------------
	const mobil = await browser.newContext({
		viewport: { width: 390, height: 844 },
		deviceScaleFactor: 2,
		isMobile: true,
		hasTouch: true,
	});
	const klein = await mobil.newPage();
	await klein.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
	await klein.fill('#user', NUTZER);
	await klein.fill('#password', PASSWORT);
	await klein.click('#submit');
	await klein.waitForLoadState('domcontentloaded');
	await klein.waitForTimeout(2500);

	await klein.goto(`${BASIS}/index.php/apps/dashboard/`, { waitUntil: 'domcontentloaded' });
	await klein.waitForTimeout(2500);
	await bild(klein, '10-mobil-start', '390 × 844');

	await klein.goto(`${BASIS}/index.php/apps/files/`, { waitUntil: 'domcontentloaded' });
	await klein.waitForTimeout(2500);
	await bild(klein, '10b-mobil-dateien');

	await klein.goto(`${BASIS}/index.php/apps/files/?view=sharingin`, { waitUntil: 'domcontentloaded' });
	await klein.waitForTimeout(2500);
	await bild(klein, '10c-mobil-geteilt', 'Geteilt auf dem Telefon');

	await klein.goto(`${BASIS}/index.php/apps/files/?view=trashbin`, { waitUntil: 'domcontentloaded' });
	await klein.waitForTimeout(2500);
	await bild(klein, '10d-mobil-papierkorb', 'Papierkorb auf dem Telefon');

	await klein.goto(`${BASIS}/index.php/settings/personal`, { waitUntil: 'domcontentloaded' });
	await klein.waitForTimeout(2500);
	await bild(klein, '10e-mobil-einstellungen', 'Einstellungen auf dem Telefon');

	await mobil.close();
	await browser.close();

	console.log('\nFertig. Die Bilder liegen in docs/img/redesign/.\n');
})();
