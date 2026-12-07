'use strict';
const { chromium } = require('playwright');
const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
(async () => {
	const b = await chromium.launch();
	const s = await b.newPage({ viewport: { width: 1440, height: 1000 } });
	s.setDefaultTimeout(120000); s.setDefaultNavigationTimeout(120000);
	const fehler = [];
	s.on('pageerror', (e) => fehler.push('JS: ' + e.message));
	// Ob gespeichert wurde, sagt die Antwort des Servers - nicht die Seite
	// nach einem Neuladen. Die Instanz liegt auf /mnt/c; Schreibvorgänge
	// dorthin sind für den nächsten Aufruf nicht sofort sichtbar, und ein
	// Test, der das nicht weiß, meldet Fehler, die keine sind.
	const antworten = [];
	const gesendet = [];
	s.on('request', (r) => {
		if (r.url().indexOf('mailsettings') > 0) { gesendet.push(r.postData() || ''); }
	});
	s.on('response', async (r) => {
		if (r.url().indexOf('mailsettings') > 0) {
			try { antworten.push(r.status() + ' ' + (await r.text()).slice(0, 200)); }
			catch (e) { antworten.push(r.status() + ' (Körper nicht lesbar)'); }
		}
	});
	await s.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await s.fill('#user', 'admin'); await s.fill('#password', process.env.OC_PASSWORD); await s.click('#submit');
	await s.waitForLoadState('domcontentloaded');
	const ziel = BASIS + '/index.php/settings/admin?sectionid=general';
	await s.goto(ziel, { waitUntil: 'domcontentloaded' });
	await s.waitForTimeout(3000);

	// Der Aufrufer setzt vorher: mail_smtpmode=php, Adresse leer.
	const zustand = () => s.evaluate(() => {
		const sichtbar = (id) => { const e = document.getElementById(id); return !!e && e.offsetParent !== null; };
		return {
			modus: document.getElementById('mail_smtpmode').value,
			smtpauthSichtbar: sichtbar('setting_smtpauth'),
			smtphostSichtbar: sichtbar('setting_smtphost'),
			secureSichtbar: sichtbar('mail_smtpsecure'),
			secureLabelSichtbar: sichtbar('mail_smtpsecure_label'),
			portSichtbar: sichtbar('mail_smtpport'),
			absender: document.getElementById('mail_from_address').value,
		};
	});
	console.log('Start: ' + JSON.stringify(await zustand()));

	// Auf SMTP umschalten: die drei Blöcke müssen erscheinen und das
	// Formular gespeichert werden.
	await Promise.all([
		s.waitForResponse((r) => r.request().method() === 'POST' && r.url().indexOf('mailsettings') > 0),
		s.selectOption('#mail_smtpmode', 'smtp'),
	]);
	await s.waitForTimeout(1000);
	const nachSmtp = await zustand();
	console.log('nach SMTP: ' + JSON.stringify(nachSmtp));

	// Absenderadresse setzen und speichern lassen. Beide Teile müssen
	// gefüllt sein: der Kern prüft die zusammengesetzte Adresse und lehnt
	// alles ab, was keine gültige Adresse ergibt (auch das Leeren).
	await s.fill('#mail_from_address', 'pruefung-' + Math.floor(Math.random() * 1000));
	await s.fill('#mail_domain', 'example.com');
	await Promise.all([
		s.waitForResponse((r) => r.request().method() === 'POST' && r.url().indexOf('mailsettings') > 0),
		s.locator('#mail_smtphost').click(),
	]);
	// Jede Feldänderung sendet für sich; die Antwort auf die letzte kommt
	// entsprechend später. Wer sofort auswertet, sieht nur die Ablehnungen
	// der Zwischenstände (Adresse ohne Domain).
	await s.waitForTimeout(6000);
	const gespeichert = antworten.filter((a) => a.indexOf('"status":"success"') > 0).length;
	const abgelehnt = antworten.filter((a) => a.indexOf('"status":"error"') > 0);
	console.log('Antworten: ' + antworten.length + ' davon erfolgreich ' + gespeichert);
	if (abgelehnt.length) { console.log('abgelehnt: ' + abgelehnt.join(' | ')); }
	const letzteAnfrage = gesendet[gesendet.length - 1] || '';
	console.log('letzte Anfrage: ' + letzteAnfrage);

	// Zurückstellen: Modus php. Die Adresse räumt der Aufrufer über occ weg -
	// über die Oberfläche geht das nicht, weil der Kern eine leere Adresse
	// ablehnt.
	await Promise.all([
		s.waitForResponse((r) => r.request().method() === 'POST' && r.url().indexOf('mailsettings') > 0),
		s.selectOption('#mail_smtpmode', 'php'),
	]);
	await s.waitForTimeout(800);
	const zurueck = await zustand();
	console.log('zurückgestellt (Anzeige): ' + JSON.stringify(zurueck));

	if (fehler.length) { console.log('FEHLER: ' + fehler.join(' | ')); }
	// Alle Pflichtfelder müssen im Datensatz stehen: der Controller schreibt
	// fehlende Werte als null in die config.php.
	const pflicht = ['mail_domain', 'mail_from_address', 'mail_smtpmode', 'mail_smtpsecure',
		'mail_smtphost', 'mail_smtpauthtype', 'mail_smtpport'];
	const fehlendeFelder = pflicht.filter((f) => letzteAnfrage.indexOf(f + '=') < 0);
	if (fehlendeFelder.length) { console.log('FEHLENDE FELDER: ' + fehlendeFelder.join(', ')); }

	const ok = nachSmtp.smtpauthSichtbar && nachSmtp.smtphostSichtbar && nachSmtp.secureSichtbar
		&& nachSmtp.portSichtbar
		// Zwischenstände dürfen abgelehnt werden (Adresse ohne Domain ist
		// keine Adresse); entscheidend ist, dass der vollständige Datensatz
		// angenommen wird.
		&& gespeichert > 0 && !fehlendeFelder.length
		&& zurueck.modus === 'php' && !zurueck.secureLabelSichtbar && !zurueck.smtphostSichtbar
		&& !fehler.length;
	console.log(ok ? 'BESTANDEN' : 'DURCHGEFALLEN');
	await b.close();
	process.exit(ok ? 0 : 1);
})();
