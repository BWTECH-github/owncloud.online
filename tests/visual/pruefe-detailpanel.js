/**
 * Prüft das Detail- und Freigabepanel gegen Entwurf 2:
 * drei Segmente in einer Pille, alles Weitere im Überlauf, Personen und
 * öffentlicher Link untereinander in einem Bereich.
 *
 * Aufruf: node tests/visual/pruefe-detailpanel.js
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const BENUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

// Kein Vorgabewert: ein Passwort, das im Repository steht, ist eines, das
// jeder kennt - und die Testinstanzen laufen mit denselben Zugaengen wie
// die Vorfuehrsysteme. Ohne gesetzte Variable bricht das Skript ab.
if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-detailpanel.js');
	process.exit(2);
}

(async () => {
	const browser = await chromium.launch();
	const kontext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const seite = await kontext.newPage();

	const jsFehler = [];
	seite.on('pageerror', (e) => jsFehler.push(String(e).slice(0, 160)));

	await seite.goto(BASIS + '/index.php/login', { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', BENUTZER);
	await seite.fill('#password', PASSWORT);
	await Promise.all([
		seite.waitForNavigation({ waitUntil: 'domcontentloaded' }),
		seite.click('#submit'),
	]);
	if (await seite.$('#body-login')) {
		console.error('Anmeldung fehlgeschlagen.');
		await browser.close();
		process.exit(2);
	}

	await seite.goto(BASIS + '/index.php/apps/files/', { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#fileList tr[data-file]', { timeout: 30000 });
	await seite.waitForTimeout(1200);

	// Panel über die Auswahlleiste öffnen -- derselbe Weg wie im Funktionstest.
	await seite.evaluate(() => {
		const c = document.querySelector('#fileList tr[data-file] input.selectCheckBox');
		if (c) { c.click(); }
	});
	await seite.waitForTimeout(1000);
	await seite.evaluate(() => {
		const t = document.querySelector('.oco-selectbar [data-action="share"]');
		if (t) { t.click(); }
	});
	await seite.waitForSelector('#app-sidebar .linkListView', { timeout: 30000 });
	await seite.waitForTimeout(1500);

	let fehler = 0;
	const pruefe = (bedingung, was, zusatz) => {
		console.log((bedingung ? '  ok   ' : '  FEHL ') + was + (zusatz ? '   ' + zusatz : ''));
		if (!bedingung) { fehler++; }
	};

	const mass = await seite.evaluate(() => {
		const sb = document.querySelector('#app-sidebar');
		const kopf = sb.querySelector('.tabHeaders');
		const sicht = (el) => !!el && getComputedStyle(el).display !== 'none';
		const inLeiste = [...(kopf.querySelector('.oco-segment-tabs') || kopf).children]
			.filter((li) => li.classList.contains('tabHeader') && sicht(li));
		const ueberlauf = sb.querySelector('.oco-segment-more');
		// "Sperre" meldet die App als versteckt an, solange nichts gesperrt
		// ist -- diese Logik gilt im Überlauf unverändert weiter.
		const imUeberlauf = ueberlauf
			? [...ueberlauf.querySelectorAll('.tabHeader:not(.hidden)')] : [];
		const lokal = sb.querySelector('.localShareView');
		const link = sb.querySelector('.linkShareView');
		return {
			segmente: inLeiste.map((li) => li.textContent.trim()),
			ueberlaufDa: !!ueberlauf,
			ueberlaufTitel: imUeberlauf.map((li) => li.textContent.trim()),
			knopfName: ueberlauf
				? (ueberlauf.querySelector('.oco-segment-more-button') || {})
					.getAttribute('aria-label') : null,
			listeZu: ueberlauf
				? ueberlauf.querySelector('.oco-segment-more-list').hidden : null,
			unterreiter: sb.querySelectorAll('.subTabHeader').length,
			personenSichtbar: sicht(lokal),
			linkSichtbar: sicht(link),
			gleichzeitig: sicht(lokal) && sicht(link),
			abstand: (lokal && link)
				? Math.round(link.getBoundingClientRect().top - lokal.getBoundingClientRect().bottom)
				: null,
			leisteHoehe: Math.round(kopf.getBoundingClientRect().height),
			ueberlauefe: sb.querySelectorAll('.oco-segment-more').length,
		};
	});

	console.log(JSON.stringify(mass, null, 2));

	// Der Entwurf zeigt drei Felder. Sichtbar sind nur die, die zur Datei
	// etwas zu sagen haben -- "Versionen" meldet die App selbst als verborgen,
	// solange es keine gibt. Geprüft wird deshalb: höchstens drei, und jedes
	// davon stammt aus der Liste des Entwurfs.
	const ERLAUBT = ['Freigabe', 'Sharing', 'Aktivität', 'Activity',
		'Versionen', 'Versions'];
	pruefe(mass.segmente.length >= 2 && mass.segmente.length <= 3,
		'höchstens drei Segmente in der Leiste', mass.segmente.join(' · '));
	pruefe(mass.segmente.every((t) => ERLAUBT.indexOf(t) >= 0),
		'nur Segmente des Entwurfs in der Leiste', mass.segmente.join(' · '));
	pruefe(mass.unterreiter === 0, 'keine Unterreiter im Freigabepanel');
	pruefe(mass.personenSichtbar, 'Personen sichtbar');
	pruefe(mass.linkSichtbar, 'öffentlicher Link sichtbar');
	pruefe(mass.gleichzeitig, 'beide gleichzeitig, ohne Umschalten');
	pruefe(mass.abstand !== null && mass.abstand >= 12,
		'Abstand zwischen den Hälften', mass.abstand + 'px');
	pruefe(mass.ueberlaufDa, 'Überlauf vorhanden');
	pruefe(mass.ueberlauefe === 1, 'genau ein Überlauf', String(mass.ueberlauefe));
	pruefe(!!mass.knopfName, 'Überlaufknopf hat einen Namen', mass.knopfName || '');
	pruefe(mass.listeZu === true, 'Überlauf startet geschlossen');

	// Der Überlauf muss die Reiter wirklich schalten, nicht nur zeigen.
	if (mass.ueberlaufDa && mass.ueberlaufTitel.length) {
		await seite.click('#app-sidebar .oco-segment-more-button');
		await seite.waitForTimeout(400);
		const offen = await seite.evaluate(() =>
			!document.querySelector('#app-sidebar .oco-segment-more-list').hidden);
		pruefe(offen, 'Überlauf öffnet sich');

		const gewuenscht = await seite.evaluate(() => {
			const a = document.querySelector('#app-sidebar .oco-segment-more-list .tabHeader:not(.hidden) a');
			return a ? a.textContent.trim() : null;
		});
		await seite.click('#app-sidebar .oco-segment-more-list .tabHeader:not(.hidden) a');
		await seite.waitForTimeout(1200);
		const nachher = await seite.evaluate(() => {
			const sb = document.querySelector('#app-sidebar');
			const gewaehlt = sb.querySelector('.tabHeader.selected');
			return {
				gewaehlt: gewaehlt ? gewaehlt.textContent.trim() : null,
				inLeiste: !!sb.querySelector('.oco-segment-tabs .tabHeader.selected'),
				zu: sb.querySelector('.oco-segment-more-list').hidden,
				inhalt: !!sb.querySelector('.tab:not(.hidden)'),
			};
		});
		// Der gewählte Reiter tauscht den Platz mit dem letzten der Leiste
		// (core/js/owncloud-online-screens.js) - im Überlauf wäre er
		// unsichtbar, und der Fokus fiele nach der Wahl auf den Körper.
		pruefe(nachher.gewaehlt === gewuenscht, 'Wahl aus dem Überlauf wird übernommen',
			(nachher.gewaehlt || '') + ' / gewählt: ' + (gewuenscht || ''));
		pruefe(nachher.inLeiste, 'gewählter Reiter steht danach in der Leiste');
		pruefe(nachher.zu === true, 'Überlauf schließt nach der Wahl');
		pruefe(nachher.inhalt, 'der gewählte Reiter zeigt Inhalt');
	}

	pruefe(jsFehler.length === 0, 'keine JavaScript-Fehler', jsFehler.join(' | '));

	console.log(fehler === 0 ? '\nDetailpanel in Ordnung.' : '\n' + fehler + ' Abweichung(en).');
	await browser.close();
	process.exit(fehler === 0 ? 0 : 1);
})();
