/**
 * Die Verwaltung der Apps als Liste (Screen 8e).
 *
 * Das Handlebars-Gerüst rendert settings/js/admin-apps.js; dieses Skript
 * ergänzt nur, was das Aussehen des Entwurfs braucht und im Gerüst nicht
 * steht: die Initialenkachel, eine Kurzfassung für Apps ohne
 * Kurzbeschreibung und die Filter über der Liste.
 *
 * Gefiltert wird auf der bereits geladenen Liste. Umschalten kostet deshalb
 * keine Anfrage - und die Zähler stimmen auch dann, wenn eine App gerade
 * an- oder abgeschaltet wurde.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */
$(document).ready(function () {
	'use strict';

	var liste = document.getElementById('apps-list');
	if (!liste) {
		return;
	}

	/** Die Initialen eines App-Namens: höchstens zwei Buchstaben. */
	function initialen(name) {
		// Alles, was kein Buchstabe und keine Ziffer ist, wird zum Trenner.
		// Ausgeschrieben ANDERSHERUM als mit \p{L}/\p{N}: die
		// Eigenschafts-Escapes samt u-Flag sind ES2018, und ein Browser, der
		// sie nicht kennt, wirft schon beim EINLESEN dieser Datei einen
		// Syntaxfehler. Deshalb schneidet die Klasse nur die ASCII- und
		// Latin-1-Satzzeichen (inkl. × mal / ÷ geteilt) sowie die
		// allgemeine Unicode-Interpunktion (U+2000-206F) weg - alles darueber
		// bleibt stehen, damit auch griechische, kyrillische, hebraeische,
		// arabische oder CJK-Namen ihre Initiale behalten. Jedes Zeichen
		// ausserhalb von ASCII steht als Escape, nicht als rohes Byte: genau
		// an dieser Klasse hat ein rohes NUL-Byte die Datei schon einmal als
		// "zerstoert" erscheinen lassen.
		var sonderzeichen = /[\x00-/:-@[-`{-\u00BF\u00D7\u00F7\u2000-\u206F]/g;
		var worte = (name || '').replace(sonderzeichen, ' ').trim().split(/\s+/);
		if (!worte.length || worte[0] === '') {
			return '?';
		}
		if (worte.length === 1) {
			return worte[0].substr(0, 2).toUpperCase();
		}
		return (worte[0].charAt(0) + worte[1].charAt(0)).toUpperCase();
	}

	/**
	 * Der erste Satz der Beschreibung - für die Zeile von Apps, die keine
	 * Kurzbeschreibung (summary) haben; die übrigen trägt die Vorlage
	 * settings/templates/panels/admin/apps.php selbst ein.
	 */
	function kurzfassung(zeile) {
		var quelle = zeile.querySelector('.app-description pre');
		if (!quelle) {
			return '';
		}
		var text = (quelle.textContent || '').replace(/\s+/g, ' ').trim();
		if (!text) {
			return '';
		}
		// Der erste Satz genügt als Kurzfassung - er steht vollständig da und
		// bricht um (owncloud-online-screens.css, .oco-app-kurz). Hier stand
		// zusätzlich eine Kürzung auf 117 Zeichen mit „…“; die schnitt
		// lange erste Sätze mitten im Wort ab.
		var punkt = text.indexOf('. ');
		if (punkt > 20) {
			text = text.substr(0, punkt + 1);
		}
		return text;
	}

	function zeileHerrichten(zeile) {
		var kachel = zeile.querySelector('.oco-app-kachel');
		if (kachel && !kachel.textContent) {
			kachel.textContent = initialen(zeile.getAttribute('data-app-name'));
		}
		var kurz = zeile.querySelector('.oco-app-kurz');
		if (kurz && !kurz.textContent) {
			kurz.textContent = kurzfassung(zeile);
		}
	}

	/**
	 * Ob die App an ist.
	 *
	 * Nicht am Attribut des Knopfes ablesbar: settings/js/admin-apps.js
	 * schaltet über jQuery-Daten ($.data) und ändert nur die Beschriftung.
	 * Das Attribut data-active behält den Wert, mit dem die Zeile gerendert
	 * wurde - wer es liest, sieht den Stand von vor dem Umschalten.
	 *
	 * Eingeschaltete Kern-Apps haben keinen Knopf; für sie gilt der Stand,
	 * mit dem die Zeile gerendert wurde - ändern kann ihn hier niemand.
	 */
	function istAn(zeile) {
		var knopf = zeile.querySelector('input.enable');
		if (!knopf) {
			return zeile.getAttribute('data-active') === 'true';
		}
		var wert = $(knopf).data('active');
		return wert === true || wert === 'true';
	}

	/** Chip und Knopf an den tatsächlichen Zustand angleichen. */
	function zustandZeigen(zeile, an) {
		var knopf = zeile.querySelector('input.enable');
		if (knopf) {
			knopf.classList.toggle('oco-app-knopf--an', an);
			// Eine gerade eingeschaltete Kern-App bekommt keinen
			// Abschaltknopf - admin-apps.js hätte den Einschaltknopf sonst
			// nur umbeschriftet.
			if (zeile.hasAttribute('data-kern')) {
				knopf.hidden = an;
			}
		}
		var chip = zeile.querySelector('.oco-app-status');
		if (chip) {
			chip.classList.toggle('oco-chip--an', an);
			chip.classList.toggle('oco-chip--aus', !an);
			var text = an ? t('settings', 'Enabled') : t('settings', 'Disabled');
			if (chip.textContent.trim() !== text) {
				chip.textContent = text;
			}
		}
	}

	var aktiverFilter = 'alle';

	function anwenden() {
		var suchfeld = document.getElementById('oco-apps-suchfeld');
		var suche = suchfeld ? suchfeld.value.trim().toLowerCase() : '';
		var zeilen = liste.querySelectorAll('.oco-app-zeile');
		var zahl = { alle: 0, an: 0, aus: 0 };
		var sichtbar = 0;
		// Wie viele Zeilen die SUCHE allein durchgelassen hätte. Daran
		// hängt, welcher der beiden Gründe genannt wird.
		var nurSuche = 0;

		Array.prototype.forEach.call(zeilen, function (zeile) {
			zeileHerrichten(zeile);
			var an = istAn(zeile);
			zustandZeigen(zeile, an);
			zahl.alle += 1;
			zahl[an ? 'an' : 'aus'] += 1;

			var passtFilter = aktiverFilter === 'alle' || (aktiverFilter === 'an') === an;
			var name = (zeile.getAttribute('data-app-name') || '').toLowerCase();
			var passtSuche = suche === '' || name.indexOf(suche) >= 0;

			// hidden statt display:none: die Zeile bleibt so auch für
			// Vorlesesoftware weg, nicht nur für das Auge.
			zeile.hidden = !(passtFilter && passtSuche);
			if (!zeile.hidden) {
				sichtbar += 1;
			}
			// Getrennt mitgezählt, weil die Meldung sonst die falsche
			// Ursache nennt (siehe unten).
			if (passtSuche) {
				nurSuche += 1;
			}
		});

		Array.prototype.forEach.call(document.querySelectorAll('.oco-apps-chip'), function (chip) {
			var art = chip.getAttribute('data-filter');
			var feld = chip.querySelector('.oco-apps-zahl');
			if (feld) {
				feld.textContent = '· ' + zahl[art];
			}
			var gewaehlt = art === aktiverFilter;
			chip.setAttribute('aria-pressed', gewaehlt ? 'true' : 'false');
			chip.classList.toggle('oco-chip--on', gewaehlt);
		});

		var leer = document.getElementById('apps-list-empty');
		if (leer && zahl.alle > 0) {
			// Der Kern blendet diese Meldung nur ein, wenn der KATALOG leer
			// ist; sein Satz ("Es wurden keine Apps für deine Version
			// gefunden") beantwortet dort auch die richtige Frage. Hier ist
			// der Katalog voll - es haben nur Suche oder Filter alles
			// weggenommen. Derselbe Satz wäre an dieser Stelle eine falsche
			// Auskunft: er behauptet ein Versionsproblem, wo jemand nur
			// getippt hat. Deshalb trägt jeder der beiden Fälle seinen
			// eigenen Satz.
			//
			// Genannt wird der Grund, der WIRKLICH alles weggenommen hat.
			// Sind beide gesetzt, entscheidet nicht das Suchfeld, sondern
			// die Zählung: hat die Suche allein noch Zeilen übrig gelassen,
			// war es der Filter. Sonst hieße es "Keine App passt zu dieser
			// Suche", während das Wort sehr wohl trifft und nur der Chip
			// alles wegnimmt - und der Benutzer löscht sein Suchwort statt
			// den Chip (gemessen: Chip "Deaktiviert" + "files", zwei
			// aktivierte Treffer, gemeldet wurde die Suche).
			var zeigen = sichtbar === 0;
			var titel = leer.querySelector('h2');
			if (zeigen && titel) {
				var suchNimmtWeg = suche !== '' && nurSuche === 0;
				var satz = suchNimmtWeg
					? t('settings', 'No app matches this search')
					: t('settings', 'No app matches this filter');
				if (titel.textContent !== satz) {
					titel.textContent = satz;
				}
			}
			leer.classList.toggle('hidden', !zeigen);
		}
	}

	$(document).on('click', '.oco-apps-chip', function () {
		aktiverFilter = this.getAttribute('data-filter') || 'alle';
		anwenden();
	});

	// Die Liste kommt vollstaendig ("all"), damit die Zaehler stimmen und das
	// Umschalten ohne Anfrage geht. Laedt der Kern doch einmal nur eine
	// Kategorie - etwa nach einem Sprung ueber die Adresszeile -, holt dieses
	// Skript die vollstaendige Liste nach.
	if (OC.Settings && OC.Settings.Apps && OC.Settings.Apps.State
		&& OC.Settings.Apps.State.currentCategory
		&& OC.Settings.Apps.State.currentCategory !== 'all') {
		OC.Settings.Apps.loadCategory('all');
	}

	$(document).on('input', '#oco-apps-suchfeld', function () {
		anwenden();
	});

	// Die Liste kommt asynchron und ändert sich beim An- und Abschalten.
	// Ein Beobachter ist hier verlässlicher als ein Zeitgeber.
	var beobachter = new MutationObserver(function () {
		anwenden();
	});
	beobachter.observe(liste, { childList: true, subtree: true });

	// Das Umschalten selbst ändert kein Attribut und keinen Knoten, auf den
	// ein Beobachter anspringen könnte - nur die Beschriftung des Knopfes,
	// und das erst nach der Antwort des Servers (der Beobachter oben hört
	// nur childList; admin-apps.js schreibt $.data und Klassen). Deshalb
	// wird hier nach dem Klick noch einmal nachgesehen.
	//
	// EIN Takt, aber eine LISTE offener Zeilen: ein Takt je Klick stapelte
	// sich bei Mehrfachklicks, und ein Takt nur für die LETZTE Zeile endete,
	// sobald deren Antwort kam - sprang App 2 vor der Antwort von App 1 um,
	// blieben Chip und Schalter von App 1 falsch stehen, bis jemand filtert
	// (R2). Jetzt endet der Takt erst, wenn JEDE angeklickte Zeile
	// umgesprungen ist oder die Zeit um ist; anwenden() gleicht dabei
	// ohnehin alle Zeilen an.
	var nachschauTakt = null;
	var nachschauVersuche = 0;
	var nachschauOffen = [];

	function nachschauBeenden() {
		if (nachschauTakt !== null) {
			window.clearInterval(nachschauTakt);
			nachschauTakt = null;
		}
		nachschauOffen = [];
	}

	$(document).on('click', '#apps-list input.enable', function () {
		var zeile = $(this).closest('.oco-app-zeile')[0] || null;
		if (zeile) {
			nachschauOffen.push({ zeile: zeile, vorher: istAn(zeile) });
		}
		// Jeder Klick verlaengert die Frist - eine Antwort steht ja neu aus.
		nachschauVersuche = 0;
		if (nachschauTakt !== null) {
			return;
		}
		nachschauTakt = window.setInterval(function () {
			nachschauVersuche += 1;
			anwenden();
			nachschauOffen = nachschauOffen.filter(function (eintrag) {
				return istAn(eintrag.zeile) === eintrag.vorher;
			});
			if (!nachschauOffen.length || nachschauVersuche > 20) {
				nachschauBeenden();
			}
		}, 400);
	});

	anwenden();
});
