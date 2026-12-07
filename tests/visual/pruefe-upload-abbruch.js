'use strict';
/**
 * Ein abgebrochener Upload bleibt abgebrochen (OF-06).
 *
 * Nach einem Stillstand plant der Uploader einen Wiederholversuch
 * (setTimeout(retry, pause)): Er listet die schon hochgeladenen Blöcke und
 * setzt den Upload fort. Bricht jemand in dieser Pause ab, darf der geplante
 * Versuch nicht mehr laufen - sonst lädt er weiter, und die Datei erscheint
 * trotz Abbruch.
 *
 * Geprüft mit einem echten Block-Upload: Stillstand per upload.retry() (so
 * ruft ihn der Stillstandswächter), sofort danach Abbruch wie über das Kreuz
 * der Uploadzeile. Danach darf keine Anfrage mehr an den Uploadordner gehen.
 *
 * Aufruf: OC_URL=http://127.0.0.1:18254 OC_PASSWORD=… node tests/visual/pruefe-upload-abbruch.js
 */
const { chromium } = require('playwright');
const { pruefe, bericht } = require('./messhelfer');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;
if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=… node tests/visual/pruefe-upload-abbruch.js');
	process.exit(2);
}
const NAME = 'upload-abbruch-probe.bin';

(async () => {
	const browser = await chromium.launch();
	const seite = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
	seite.setDefaultTimeout(120000);
	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([seite.waitForNavigation({ waitUntil: 'domcontentloaded' }), seite.click('#submit')]);
	if (await seite.$('#body-login')) {
		console.error('Anmeldung fehlgeschlagen.');
		await browser.close();
		process.exit(2);
	}
	const auth = { Authorization: 'Basic ' + Buffer.from(BENUTZER + ':' + PASSWORT).toString('base64') };
	await seite.request.delete(BASIS + '/remote.php/webdav/' + NAME, { headers: auth }).catch(() => {});
	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector("#app-content > div[id^='app-content-']:not(.hidden) tbody tr[data-file]");

	const anfragen = [];
	let abgebrochen = false;
	seite.on('request', (r) => {
		// Die Fortsetzung listet den Uploadordner, schickt Blöcke dorthin und
		// baut mit MOVE zusammen. Ein Neuladen der Dateiliste zählt nicht.
		if (abgebrochen && (/\/remote\.php\/dav\/uploads\//.test(r.url()) || r.method() === 'MOVE')) {
			anfragen.push(r.method() + ' ' + r.url().replace(BASIS, ''));
		}
	});

	// Upload anstoßen und auf den ersten Block warten. Das Upload-Objekt wird
	// beim Absenden abgegriffen: Der Uploader hinter dem Feld ist nicht
	// zwingend der der sichtbaren Liste.
	const ersterBlock = seite.waitForRequest((r) => r.method() === 'PUT'
		&& /\/remote\.php\/dav\/uploads\//.test(r.url()), { timeout: 60000 });
	const start = await seite.evaluate((name) => {
		const el = $('#file_upload_start');
		const fu = el.data('blueimp-fileupload') || el.data('fileupload');
		const block = fu && fu.options.maxChunkSize;
		if (!block) {
			return { fehler: 'kein Block-Upload eingerichtet' };
		}
		const absenden = OC.FileUpload.prototype.submit;
		OC.FileUpload.prototype.submit = function () {
			if (this.getFileName() === name) {
				window.__ocoProbeUpload = this;
			}
			return absenden.apply(this, arguments);
		};
		// Drei Blöcke: genug, damit der Abbruch mitten im Upload liegt.
		el.fileupload('add', { files: [new File([new Uint8Array(block * 3)], name)] });
		return { block: block };
	}, NAME);
	if (!start.fehler) {
		await ersterBlock.catch(() => { start.fehler = 'erster Block nicht angekommen'; });
	}
	if (!start.fehler && !(await seite.evaluate(() => !!window.__ocoProbeUpload))) {
		start.fehler = 'Upload-Objekt nicht gefunden';
	}
	if (start.fehler) {
		console.error(start.fehler);
		await browser.close();
		process.exit(1);
	}

	// Stillstand wie durch den Wächter, dann Abbruch in der Wartepause.
	await seite.evaluate(() => {
		const u = window.__ocoProbeUpload;
		u.retry();
		u.abort();
		u.aborted = true;
		u.uploader.clear();
	});
	abgebrochen = true;
	// Die erste Pause sind 500 ms; großzügig warten, damit auch eine zweite
	// Runde auffiele.
	await seite.waitForTimeout(4000);

	const s = [];
	// Erlaubt bleiben die Abräumanfragen des Abbruchs selbst (DELETE des
	// Uploadordners). Kein Auflisten, kein Block, kein Zusammenbau.
	const weiter = anfragen.filter((a) => !/^DELETE /.test(a));
	pruefe(s, 'nach dem Abbruch keine Fortsetzung (PROPFIND/PUT/MOVE)', weiter.join(' | ') || 'keine', 'keine');
	const kopf = await seite.request.head(BASIS + '/remote.php/webdav/' + NAME, { headers: auth });
	pruefe(s, 'keine Datei nach dem Abbruch', kopf.status(), 404);
	await seite.request.delete(BASIS + '/remote.php/webdav/' + NAME, { headers: auth }).catch(() => {});

	const fehler = bericht(s, 'Upload-Abbruch in der Wartepause');
	await browser.close();
	process.exit(fehler === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
