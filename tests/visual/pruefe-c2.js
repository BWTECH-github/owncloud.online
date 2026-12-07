/**
 * C2 - Wirksamkeit des jQuery-UI-Backports gegen CVE-2016-7103.
 *
 * Geprueft wird das, was zaehlt: laesst sich ueber die Option closeText
 * Markup in die Seite bringen? Einmal beim Aufbau des Dialogs, einmal beim
 * nachtraeglichen Setzen der Option.
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt.');
	process.exit(2);
}

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 1440, height: 900 } });

	await seite.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');

	await seite.goto(`${BASIS}/index.php/apps/files/`, { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(2500);

	const ergebnis = await seite.evaluate(() => {
		const gift = '<img src=x onerror="window.__ocoXss=true">';
		const raus = { patchGreift: false, beimAufbau: null, beimSetzen: null, fehler: null };

		// Greift der Patch ueberhaupt am richtigen Objekt?
		raus.patchGreift = !!(window.jQuery && jQuery.ui && jQuery.ui.dialog
			&& jQuery.ui.dialog.prototype
			&& /ocoNurText|ocoSetOption/.test(String(jQuery.ui.dialog.prototype._setOption)));

		try {
			const $a = jQuery('<div>Inhalt A</div>').appendTo('body');
			$a.dialog({ closeText: gift });
			const knopf = document.querySelector('.ui-dialog-titlebar-close');
			raus.beimAufbau = knopf ? knopf.querySelectorAll('img').length : -1;
			$a.dialog('destroy').remove();

			const $b = jQuery('<div>Inhalt B</div>').appendTo('body');
			$b.dialog({});
			$b.dialog('option', 'closeText', gift);
			const knopf2 = document.querySelector('.ui-dialog-titlebar-close');
			raus.beimSetzen = knopf2 ? knopf2.querySelectorAll('img').length : -1;
			$b.dialog('destroy').remove();
		} catch (e) {
			raus.fehler = String(e).slice(0, 200);
		}

		raus.xssAusgeloest = !!window.__ocoXss;
		raus.bilderGesamt = document.querySelectorAll('img[src="x"]').length;
		return raus;
	});

	console.log('\n--- C2: closeText als Angriffsweg ---');
	console.log(`Patch sitzt am Prototyp:        ${ergebnis.patchGreift ? 'ja' : 'NEIN'}`);
	console.log(`Markup beim Aufbau eingefuegt:  ${ergebnis.beimAufbau} (0 = entschaerft)`);
	console.log(`Markup beim Setzen eingefuegt:  ${ergebnis.beimSetzen} (0 = entschaerft)`);
	console.log(`Schadcode ausgefuehrt:          ${ergebnis.xssAusgeloest ? 'JA' : 'nein'}`);
	console.log(`Fremde Bilder im Dokument:      ${ergebnis.bilderGesamt}`);
	if (ergebnis.fehler) {
		console.log(`Fehler: ${ergebnis.fehler}`);
	}

	await browser.close();
	const ok = ergebnis.patchGreift && ergebnis.beimAufbau === 0
		&& ergebnis.beimSetzen === 0 && !ergebnis.xssAusgeloest && !ergebnis.fehler;
	console.log(`\n${ok ? 'BESTANDEN' : 'FEHLGESCHLAGEN'}`);
	process.exit(ok ? 0 : 1);
})();
