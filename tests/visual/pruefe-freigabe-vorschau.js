'use strict';
/**
 * Vorschauen in den Listenklassen neben „Alle Dateien“.
 *
 * Der Vorschauwächter (S.previewGuard) erreichte nur OCA.Files.FileList: Die
 * Freigabeansichten, Favoriten, Papierkorb und Schlagworte sind eigene Klassen,
 * in die _.extend lazyLoadPreview beim Laden kopiert hat. Sie luden Vorschauen,
 * die das Redesign gar nicht zeigt, und wo keine entstehen kann, stand eine 404
 * in der Konsole. Eine ausstehende Freigabe ist zudem nicht eingehängt: An ihrem
 * Pfad liegt keine Datei, auch bei Bildern nicht.
 *
 * Die Gegenprobe zeigt, dass die Messung greift: Bilder angenommener Freigaben
 * fordern ihre Vorschau weiterhin an.
 *
 * Aufruf (Git Bash):
 *   NODE_PATH=C:/git/owncloud.online-redesign/node_modules OC_URL=http://127.0.0.1:18254 \
 *   OC_PASSWORD=… node tests/visual/pruefe-freigabe-vorschau.js
 * Rückgabe: 0 alles bestanden, 1 Befunde, 2 Anmeldung gescheitert.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
const pw = require('playwright');
const { pruefe, pruefeWahr, bericht } = require('./messhelfer');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;
const BROWSER = process.env.BROWSER || 'chromium';

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt.');
	process.exit(2);
}

(async () => {
	const browser = await pw[BROWSER].launch();
	const seite = await browser.newPage({ viewport: { width: 1440, height: 900 } });
	seite.setDefaultTimeout(15000);
	let anfragen = [];
	seite.on('request', (r) => {
		if (/[?&]preview=1/.test(r.url())) {
			anfragen.push(decodeURIComponent(r.url().replace(BASIS, '').split('?')[0]));
		}
	});
	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit, button[type=submit], input[type=submit]');
	if (!await seite.waitForURL((u) => !/\/login(\?|$)/.test(String(u)), { timeout: 30000 }).then(() => true, () => false)) {
		console.error('Anmeldung gescheitert (' + seite.url() + ')');
		process.exit(2);
	}

	const ansicht = async (name) => {
		anfragen = [];
		await seite.goto(BASIS + '/index.php/apps/files/?view=' + name, { waitUntil: 'domcontentloaded' });
		await seite.locator('#fileList tr[data-file]').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
		await seite.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
		await seite.waitForTimeout(500);
		return seite.$$eval('#fileList tr[data-file]', (zeilen) => zeilen.map((z) => z.getAttribute('data-mime') || ''));
	};
	const nichtBilder = (mimes) => mimes.filter((m) => m && m !== 'httpd/unix-directory' && m.indexOf('image/') !== 0).length;
	const e = [];

	for (const name of ['sharingin', 'sharingout', 'sharinglinks']) {
		const mimes = await ansicht(name);
		pruefeWahr(e, name + ': Liste enthält Dateien, die keine Bilder sind', nichtBilder(mimes) > 0 ? true : null,
			'ohne solche Zeilen sagt die Probe nichts');
		const fremd = anfragen.filter((a) => !/\.(jpe?g|png|gif|webp|svg|heic)$/i.test(a));
		pruefe(e, name + ': keine Vorschau für Nicht-Bilder', fremd.length, 0, fremd.slice(0, 3).join(', '));
	}

	await ansicht('sharingin');
	const klassen = await seite.evaluate(() => [
		OCA.Files.FileList, OCA.Files.FavoritesFileList, OCA.Sharing.FileList, OCA.Trashbin.FileList, OCA.SystemTags.FileList,
	].map((k) => !!(k && k.prototype.__ocoPreviewGuard)));
	pruefe(e, 'Wächter an allen Listenklassen', klassen.join(), 'true,true,true,true,true');

	// Zeile mit Bild, einmal ausstehend, einmal angenommen. Der Dateiname ist frei
	// gewählt, die Gegenprobe endet deshalb mit 404 – das ist hier ihr Sinn.
	const zeile = async (name, zustand) => seite.evaluate(({ name, zustand }) => {
		OCA.Sharing.App._inFileList.add({
			id: 900000 + name.length,
			name,
			path: '/',
			type: 'file',
			mimetype: 'image/jpeg',
			size: 1000,
			etag: 'probe',
			permissions: OC.PERMISSION_READ,
			mtime: Date.now(),
			shareOwner: 'Probe',
			shareState: OC.Share[zustand],
			shares: [],
		}, { animate: true, updateSummary: false });
	}, { name, zustand });

	anfragen = [];
	await zeile('probe-ausstehend.jpg', 'STATE_PENDING');
	await zeile('probe-abgelehnt.jpg', 'STATE_REJECTED');
	await seite.waitForTimeout(600);
	pruefe(e, 'ausstehende und abgelehnte Freigabe: keine Vorschauanfrage', anfragen.length, 0, anfragen.join(', '));

	anfragen = [];
	await zeile('probe-angenommen.jpg', 'STATE_ACCEPTED');
	await seite.waitForTimeout(600);
	pruefe(e, 'Gegenprobe: angenommenes Bild fordert seine Vorschau an', anfragen.length, 1);

	const fehler = bericht(e, 'Vorschauen der Freigabeansichten (' + BROWSER + ')');
	await browser.close();
	process.exit(fehler ? 1 : 0);
})().catch((fehler) => {
	console.error(fehler.message);
	process.exit(2);
});
