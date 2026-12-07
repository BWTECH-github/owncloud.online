/**
 * Der Select2-Wächter im laufenden Produkt (CVE-2016-10744).
 *
 * core/js/select2-guard.js entschärft jede Zeichenkette, die ein Formatierer
 * zurückgibt und die nicht ausdrücklich als geprüft markiert ist. Das hat zwei
 * Seiten, und beide müssen belegt werden:
 *
 *   1. Er greift. Ein Formatierer, der Markup zurückgibt, bringt nichts mehr
 *      ins Dokument - auch aus dem Fremdnamensraum nicht (svg/math).
 *   2. Er bricht nichts. Die Auswahllisten des Bestands zeigen weiterhin ihre
 *      Zeilen, und zwar als Elemente, nicht als sichtbaren Quelltext.
 *
 * Der zweite Punkt ist der wichtigere: ein zu scharfer Wächter fällt in einem
 * Diff nicht auf, sondern erst beim Nutzer, der plötzlich <span class=...> in
 * seiner Schlagwortliste liest.
 *
 * Aufruf: OC_PASSWORD=... node tests/visual/pruefe-select2-waechter.js
 */
'use strict';

const { chromium } = require('playwright');

const BASIS = process.env.OC_URL || 'http://127.0.0.1:18130';
const NUTZER = process.env.OC_USER || 'admin';
const PASSWORT = process.env.OC_PASSWORD;

if (!PASSWORT) {
	console.error('OC_PASSWORD fehlt. Aufruf: OC_PASSWORD=... node tests/visual/pruefe-select2-waechter.js');
	process.exit(2);
}

const ergebnisse = [];
function pruefe(name, ok, zusatz) {
	ergebnisse.push({ name, ok: !!ok, zusatz: zusatz === undefined ? '' : String(zusatz) });
}

(async () => {
	const browser = await chromium.launch();
	const seite = await browser.newPage({ viewport: { width: 1440, height: 900 } });
	const fehler = [];
	seite.on('pageerror', (e) => fehler.push(String(e).slice(0, 160)));

	await seite.goto(`${BASIS}/index.php/login`, { waitUntil: 'domcontentloaded' });
	await seite.fill('#user', NUTZER);
	await seite.fill('#password', PASSWORT);
	await seite.click('#submit');
	await seite.waitForLoadState('domcontentloaded');

	/* ---------- 1. Ist der Wächter überhaupt da? ---------- */

	await seite.goto(`${BASIS}/index.php/apps/files/`, { waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(1500);

	const grundlage = await seite.evaluate(() => ({
		select2Da: typeof window.jQuery === 'function' && typeof window.jQuery.fn.select2 === 'function',
		bewacht: !!(window.jQuery && window.jQuery.fn.select2 && window.jQuery.fn.select2.ocGuarded),
		// $.fn.select2 trägt eigene Eigenschaften, die die Bibliothek zur
		// Laufzeit liest. Fehlen sie, ist select2 sofort kaputt.
		vorgabenDa: !!(window.jQuery && window.jQuery.fn.select2 && window.jQuery.fn.select2.defaults),
		sprachenDa: !!(window.jQuery && window.jQuery.fn.select2 && window.jQuery.fn.select2.locales),
		markierungDa: typeof window.OC.safeMarkup === 'function',
		// Mit Wächter liefert OC.safeMarkup eine Instanz, ohne ihn die
		// Zeichenkette selbst.
		markiertWirklich: (function () {
			const p = window.OC.safeMarkup('<b>x</b>');
			return typeof p === 'object' && String(p) === '<b>x</b>';
		}()),
	}));

	pruefe('select2 ist geladen', grundlage.select2Da);
	pruefe('Wächter liegt darum', grundlage.bewacht);
	pruefe('Vorgaben von select2 erhalten', grundlage.vorgabenDa && grundlage.sprachenDa,
		`defaults=${grundlage.vorgabenDa}, locales=${grundlage.sprachenDa}`);
	pruefe('OC.safeMarkup markiert wirklich', grundlage.markierungDa && grundlage.markiertWirklich);

	/* ---------- 2. Ein bösartiger Formatierer kommt nicht durch ---------- */

	const angriff = await seite.evaluate(() => {
		const $ = window.jQuery;
		window.__xss = 0;
		const $feld = $('<input type="hidden" id="oco-probe">').appendTo('body');

		$feld.select2({
			data: [
				{ id: '1', text: 'eins' },
				{ id: '2', text: 'zwei' },
			],
			// Vier Wege, auf denen frühere Entwürfe durchgerutscht sind.
			formatResult: function (d) {
				if (d.id === '1') {
					return '<img src=x onerror="window.__xss=1">Treffer';
				}
				// Fremdnamensraum: tagName ist dort kleingeschrieben, ein
				// Namensvergleich hätte das durchgelassen.
				return '<svg><script>window.__xss=2</script></svg>Treffer';
			},
			formatSelection: function () {
				return '<img src=y onerror="window.__xss=3">';
			},
			formatNoMatches: function () {
				return '<img src=z onerror="window.__xss=4">';
			},
		});
		$feld.select2('open');

		return new Promise((fertig) => {
			window.setTimeout(() => {
				// Immer im AKTIVEN Container messen: select2 legt je Feld einen
				// eigenen ans Dokumentende, und der erste im Dokument gehört
				// womöglich zu einem nie geöffneten Feld.
				const drop = document.querySelector('.select2-drop-active');
				const liste = drop ? drop.querySelector('.select2-results') : null;
				const antwort = {
					ausgefuehrt: window.__xss,
					listeDa: !!liste,
					eintraege: liste ? liste.querySelectorAll('li').length : 0,
					fremdeBilder: document.querySelectorAll('img[src="x"], img[src="y"], img[src="z"]').length,
					fremdeSvg: liste ? liste.querySelectorAll('svg').length : 0,
					// Der Text muss die spitzen Klammern zeigen: genau das ist
					// der Beleg, dass entschärft wurde.
					textZeigtKlammern: liste ? liste.textContent.indexOf('<img') !== -1 : false,
				};
				$feld.select2('destroy');
				$feld.remove();
				fertig(antwort);
			}, 600);
		});
	});

	pruefe('Kein Skript aus einem Formatierer ausgeführt', angriff.ausgefuehrt === 0,
		`__xss=${angriff.ausgefuehrt}`);
	pruefe('Kein fremdes Bild im Dokument', angriff.fremdeBilder === 0);
	pruefe('Kein SVG aus dem Fremdnamensraum', angriff.fremdeSvg === 0);
	pruefe('Der Versuch steht als Text da', angriff.textZeigtKlammern,
		`${angriff.eintraege} Einträge`);

	/* ---------- 3. Markiertes Markup bleibt Markup ---------- */

	const markiert = await seite.evaluate(() => {
		const $ = window.jQuery;
		const $feld = $('<input type="hidden" id="oco-probe2">').appendTo('body');
		$feld.select2({
			data: [{ id: '1', text: 'eins' }],
			formatResult: function () {
				return window.OC.safeMarkup('<span class="oco-marke">gebaut</span>');
			},
		});
		$feld.select2('open');
		return new Promise((fertig) => {
			window.setTimeout(() => {
				const drop = document.querySelector('.select2-drop-active');
				const liste = drop ? drop.querySelector('.select2-results') : null;
				const antwort = {
					alsElement: liste ? liste.querySelectorAll('.oco-marke').length : 0,
					alsText: liste ? liste.textContent : '',
				};
				$feld.select2('destroy');
				$feld.remove();
				fertig(antwort);
			}, 600);
		});
	});

	pruefe('Markiertes Markup wird zu Elementen', markiert.alsElement === 1,
		`${markiert.alsElement} Element(e)`);
	pruefe('Markiertes Markup steht nicht als Text da',
		markiert.alsText.indexOf('<span') === -1);

	/* ---------- 4. Die Schlagwortliste des Bestands ---------- */

	await seite.goto(`${BASIS}/index.php/apps/files/?view=systemtagsfilter`,
		{ waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(2500);

	const feld = seite.locator('.systemtags-select2-container, #app-content-view[data-view="systemtagsfilter"] input.select2-input').first();
	let schlagworte = { offen: false, eintraege: 0, mitElement: 0, quelltext: false, text: '' };
	if (await feld.count()) {
		await feld.click().catch(() => {});
		await seite.waitForFunction(() => {
			const aktiv = document.querySelector('.select2-drop-active');
			const l = aktiv ? aktiv.querySelectorAll('.select2-results li') : [];
			if (!l.length) { return false; }
			return !/Searching|Suche/i.test(l[0].textContent);
		}, { timeout: 15000 }).catch(() => {});
		schlagworte = await seite.evaluate(() => {
			const drop = document.querySelector('.select2-drop-active');
			const liste = drop ? drop.querySelector('.select2-results') : null;
			const text = liste ? liste.textContent : '';
			// Diese Liste kommt aus apps/systemtags/js/systemtagsfilelist.js.
			// Ihr formatResult gibt getDescriptiveTag() zurück, also ein
			// jQuery-Objekt mit einem schlichten <span> ohne eigene Klasse -
			// geprüft wird deshalb auf Element-Kinder, nicht auf einen Namen.
			const eintraege = liste ? Array.from(liste.querySelectorAll('li')) : [];
			return {
				offen: !!liste,
				eintraege: eintraege.length,
				mitElement: eintraege.filter((li) => li.querySelector('span, div')).length,
				quelltext: /<div|<span|&lt;div|&amp;lt;/.test(text),
				text: text.slice(0, 160),
			};
		});
	}

	pruefe('Schlagwort-Filterliste öffnet und hat Einträge',
		schlagworte.offen && schlagworte.eintraege > 0, `${schlagworte.eintraege} Einträge`);
	pruefe('Filterzeilen sind Elemente, kein Quelltext',
		schlagworte.eintraege === 0
			|| (schlagworte.mitElement === schlagworte.eintraege && !schlagworte.quelltext),
		`Elemente=${schlagworte.mitElement}/${schlagworte.eintraege}, Text: ${schlagworte.text.replace(/\s+/g, ' ').slice(0, 70)}`);

	/* ---------- 4b. Das Schlagwortfeld der Seitenleiste ---------- */

	// Hier greift die Änderung an core/js/systemtags/systemtagsinputfield.js:
	// dessen Formatierer geben eine Handlebars-Zeichenkette zurück, die ohne
	// Markierung als Quelltext in der Liste stünde.
	await seite.goto(`${BASIS}/index.php/apps/files/`, { waitUntil: 'domcontentloaded' });
	await seite.waitForSelector('#fileList tr[data-file]', { timeout: 20000 }).catch(() => {});
	await seite.waitForTimeout(800);

	let seitenleiste = { feldDa: false, eintraege: 0, mitVorlage: 0, quelltext: false, text: '' };
	const ersteZeile = seite.locator('#fileList tr[data-file]').first();
	if (await ersteZeile.count()) {
		// Der Weg dorthin: Aktionsmenü der Zeile, dann "Details". Ein Klick auf
		// den Dateinamen öffnet die Datei, nicht die Seitenleiste.
		await ersteZeile.hover();
		await seite.waitForTimeout(300);
		const menue = ersteZeile.locator('.action-menu, .icon-more').first();
		if (await menue.count()) {
			await menue.click().catch(() => {});
			await seite.waitForTimeout(600);
			const details = seite.locator('.fileActionsMenu a:has-text("Details"), .fileActionsMenu a:has-text("Einzelheiten")').first();
			if (await details.count()) {
				await details.click().catch(() => {});
			}
		}
		await seite.waitForSelector('#app-sidebar', { timeout: 10000 }).catch(() => {});
		await seite.waitForTimeout(1200);

		// Das Schlagwortfeld sitzt hinter dem Reiter "Tags", und der steckt im
		// Überlaufmenü der Reiterleiste (.oco-segment-more) - im Entwurf wandern
		// Reiter dorthin, sobald die Leiste zu schmal wird. Erst aufklappen.
		const mehr = seite.locator('#app-sidebar .oco-segment-more > button, #app-sidebar .oco-segment-more > a, #app-sidebar .oco-segment-more').first();
		if (await mehr.count()) {
			await mehr.click().catch(() => {});
			await seite.waitForTimeout(500);
		}
		const reiter = seite.locator('#app-sidebar .tabHeader[data-tabid="systemTagsTabView"]').first();
		if (await reiter.count()) {
			await reiter.click().catch(() => {});
			await seite.waitForTimeout(1500);
		}

		const tagFeld = seite.locator('#app-sidebar .systemTagsInfoView input, #app-sidebar .systemtags-select2-container, #app-sidebar .select2-container').first();
		if (await tagFeld.count()) {
			await tagFeld.click().catch(() => {});
			await seite.waitForTimeout(2500);
			seitenleiste = await seite.evaluate(() => {
				const liste = document.querySelector('.select2-drop-active .select2-results, .select2-results');
				const text = liste ? liste.textContent : '';
				const eintraege = liste ? Array.from(liste.querySelectorAll('li')) : [];
				return {
					feldDa: true,
					eintraege: eintraege.length,
					// Jetzt MUSS die Vorlage aufgegangen sein.
					mitVorlage: liste ? liste.querySelectorAll('.systemtags-item').length : 0,
					quelltext: /&lt;div|&lt;span|<div class="systemtags-item"/.test(
						liste ? liste.innerHTML.replace(/<div class="systemtags-item[^"]*"/g, '') : ''
					) || text.indexOf('<div') !== -1,
					text: text.slice(0, 160),
				};
			});
		}
	}

	pruefe('Schlagwortfeld der Seitenleiste öffnet',
		seitenleiste.feldDa && seitenleiste.eintraege > 0,
		`${seitenleiste.eintraege} Einträge`);
	pruefe('Seitenleisten-Zeilen nutzen die Vorlage statt Quelltext',
		seitenleiste.eintraege === 0
			|| (seitenleiste.mitVorlage > 0 && !seitenleiste.quelltext),
		`.systemtags-item=${seitenleiste.mitVorlage}, Text: ${seitenleiste.text.replace(/\s+/g, ' ').slice(0, 70)}`);

	/* ---------- 5. Die Gruppenauswahl der Einstellungen ----------
	 *
	 * Hier steckt die Gegenprobe zum Wächter: settings/js/settings.js gab den
	 * Gruppennamen früher durch escapeHTML(), weil escapeMarkup abgeschaltet
	 * war. Mit Wächter wäre das ein zweites Entschärfen - aus einer Gruppe
	 * "A&B" würde in der Liste sichtbar "A&amp;B". Der Test braucht deshalb
	 * eine Gruppe mit Sonderzeichen; ohne sie beweist er nichts.
	 */

	await seite.goto(`${BASIS}/index.php/settings/admin?sectionid=sharing`,
		{ waitUntil: 'domcontentloaded' });
	await seite.waitForTimeout(3000);

	const PROBEGRUPPE = process.env.OC_PROBEGRUPPE || 'A&B <script>x</script>';

	/*
	 * ACHTUNG beim Messen: Auf dieser Seite sitzen drei Gruppenfelder, und
	 * select2 legt für jedes einen eigenen Aufklappcontainer ans Dokumentende.
	 * document.querySelector('.select2-results') trifft deshalb den ERSTEN im
	 * Dokument - und der gehört zu einem nie geöffneten Feld und zeigt "No
	 * matches found". Wer so misst, hält ein funktionierendes Feld für kaputt
	 * (am 15.09.2026 genau so passiert). Gemessen wird im aktiven Container:
	 * .select2-drop-active.
	 */
	const gruppen = await seite.evaluate((name) => {
		const $ = window.jQuery;
		$('#excludedGroups').select2('open');
		return new Promise((fertig) => {
			window.setTimeout(() => {
				const drop = document.querySelector('.select2-drop-active');
				const liste = drop ? drop.querySelector('.select2-results') : null;
				const sichtbar = liste ? liste.textContent : '';
				const antwort = {
					felder: document.querySelectorAll('.select2-container').length,
					eintraege: liste ? liste.querySelectorAll('li').length : 0,
					sichtbar: sichtbar.slice(0, 200),
					// Der Name steht als Text da - genau einmal entschärft.
					nameAlsText: sichtbar.indexOf(name) !== -1,
					// Zweimal entschärft hieße: die Entitäten stehen im Text.
					doppelt: sichtbar.indexOf('&amp;') !== -1 || sichtbar.indexOf('&lt;') !== -1,
					// Und er darf kein Element erzeugt haben.
					skriptElement: liste ? liste.querySelectorAll('script').length : 0,
					fremdeBilder: liste ? liste.querySelectorAll('img').length : 0,
				};
				$('#excludedGroups').select2('close');
				fertig(antwort);
			}, 2500);
		});
	}, PROBEGRUPPE);

	pruefe('Gruppenliste öffnet und zeigt Gruppen', gruppen.eintraege > 1,
		`${gruppen.eintraege} Einträge, ${gruppen.felder} Felder`);
	pruefe('Gruppenname mit Sonderzeichen steht als Text da', gruppen.nameAlsText,
		gruppen.sichtbar.replace(/\s+/g, ' ').slice(0, 80));
	pruefe('Kein doppeltes Entschärfen des Gruppennamens', !gruppen.doppelt);
	pruefe('Kein Element aus dem Gruppennamen',
		gruppen.skriptElement === 0 && gruppen.fremdeBilder === 0);

	pruefe('Keine Skriptfehler auf den besuchten Seiten', fehler.length === 0,
		fehler.slice(0, 2).join(' | '));

	await browser.close();

	let schlecht = 0;
	console.log('\n--- Select2-Wächter (CVE-2016-10744) ---');
	ergebnisse.forEach((e) => {
		if (!e.ok) { schlecht++; }
		console.log(`${e.ok ? 'OK  ' : 'FEHL'}  ${e.name}${e.zusatz ? '  (' + e.zusatz + ')' : ''}`);
	});
	console.log(`\n${ergebnisse.length - schlecht}/${ergebnisse.length} bestanden`);
	process.exit(schlecht ? 1 : 0);
})();
