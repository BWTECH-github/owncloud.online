/**
 * owncloud.online — Grundgeruest des Redesigns
 *
 * Drei Aufgaben, alle ausserhalb der Apps:
 *  1. Die Unternavigation der laufenden App (#app-navigation) in die
 *     Seitenleiste haengen. Die App rendert sie unveraendert weiter - sie
 *     wandert nur an ihren neuen Platz. An den Apps wird nichts geaendert.
 *  2. Die Speicheranzeige der Seitenleiste fuellen.
 *  3. Die Seitenleiste auf schmalen Fenstern auf- und zuklappen.
 */
(function () {
	'use strict';

	var OCO = {};

	/**
	 * Nimmt eine Adresse nur an, wenn sie auf dieselbe Herkunft zeigt.
	 *
	 * Die Brotkrume uebernimmt Adressen aus dem Markup der laufenden App. Das
	 * ist heute harmlos - die App baut sie selbst. Ein uebernommener Wert
	 * bleibt aber ein uebernommener Wert: kaeme dort je ein "javascript:"
	 * hinein, wuerde es hier ausgefuehrt. Deshalb wird geprueft, statt sich
	 * auf die Quelle zu verlassen.
	 */
	function sichereAdresse(roh) {
		if (!roh) {
			return '#';
		}
		try {
			var ziel = new URL(roh, window.location.href);
			if (ziel.protocol !== 'http:' && ziel.protocol !== 'https:') {
				return '#';
			}
			if (ziel.origin !== window.location.origin) {
				return '#';
			}
			return ziel.pathname + ziel.search + ziel.hash;
		} catch (e) {
			return '#';
		}
	}

	/**
	 * Haengt einen Beobachter genau einmal je Element an.
	 *
	 * Die Funktionen dieses Skripts laufen bei jeder Aenderung am Inhalt
	 * erneut. Ohne diese Sperre kam pro Durchlauf ein weiterer Beobachter
	 * dazu - und jeder von ihnen lief bei jeder weiteren Aenderung mit.
	 */
	function beobachteEinmal(ziel, schluessel, rueckruf, optionen) {
		if (!ziel || typeof MutationObserver === 'undefined' || ziel[schluessel]) {
			return null;
		}
		ziel[schluessel] = true;
		var beobachter = new MutationObserver(rueckruf);
		// Ohne Optionen wirft observe() ("The options object must set at least
		// one of 'attributes', 'characterData', or 'childList' to true"). Die
		// beiden Aufrufe ohne viertes Argument endeten damit als unbehandelter
		// Fehler auf jeder Seite - und der Beobachter lief nie an, weshalb
		// markStatusMessages() nachgereichte Meldungsfelder nie erwischte.
		beobachter.observe(ziel, optionen || { childList: true, subtree: true });
		return beobachter;
	}

	/**
	 * Zuordnung Navigationseintrag -> Symboldatei, genau nach der Tabelle des
	 * Entwurfs. Der Schluessel ist die Kennung, die die App an ihren Eintrag
	 * schreibt (data-id) oder die Klasse nav-*.
	 *
	 * Ein Eintrag ohne Zeile hier steht ohne Symbol da, weil die
	 * Hintergrundgrafik der App abgeschaltet wird - so fehlte es bei
	 * „Externer Speicher“ (files_external, nur sichtbar, wenn externer
	 * Speicher eingeschaltet ist). Dessen Symbol ist dasselbe wie im
	 * bisherigen Kern (apps/files/css/files.css, .nav-icon-extstoragemounts).
	 *
	 * „Tags“ zeigte die drei Punkte von actions/more.svg und sah damit wie ein
	 * „Mehr“-Menü aus. Ein Etikett gab es im Kern nicht (apps/systemtags/img/
	 * tag.svg ist trotz Namens eine Lupe), deshalb actions/tag.svg im Stil der
	 * übrigen Aktionssymbole (16 px, einfarbig).
	 */
	var NAV_SYMBOLE = {
		'dashboard':          'places/home.svg',
		'files':              'filetypes/folder.svg',
		'favorites':          'actions/starred.svg',
		'sharingin':          'actions/share-in.svg',
		'sharingout':         'actions/share-out.svg',
		'sharinglinks':       'places/link.svg',
		'extstoragemounts':   'actions/external.svg',
		'trashbin':           'actions/delete.svg',
		'systemtagsfilter':   'actions/tag.svg',
		'shareoverview':      'actions/share.svg'
	};

	/**
	 * Symbole fuer Eintraege, die eine App per Skript in die Menuegruppe
	 * haengt und OHNE Bild liefert.
	 *
	 * Der KI-Assistent (ai_documents, _registerPromptEntry) bekam sein Symbol
	 * aus einer Regel auf #app-navigation. In der Schale steht der Eintrag in
	 * #oco-apps-liste - die Regel trifft nicht mehr, der Eintrag stand ohne
	 * Symbol und 39 Pixel weiter links als seine Nachbarn.
	 *
	 * Anders als NAV_SYMBOLE liegen diese Bilder BEI DEN APPS, nicht in core:
	 * der Wert ist deshalb [app, datei]. Schluessel ist die Kennung des
	 * Verweises - das eingehaengte <li> traegt keine.
	 */
	var NACHTRAG_SYMBOLE = {
		'ai-assist-nav': ['ai_documents', 'ai_documents-dark.svg']
	};

	/**
	 * Traegt die Symbole aus NACHTRAG_SYMBOLE nach. Mehrfach aufrufbar.
	 *
	 * @param {Element} liste die Menueliste (#oco-apps-liste)
	 */
	OCO.iconifyLateEntries = function (liste) {
		if (!liste) {
			return;
		}
		Object.keys(NACHTRAG_SYMBOLE).forEach(function (kennung) {
			var a = liste.querySelector('#' + kennung);
			if (!a || a.querySelector('.oco-icon')) {
				return;
			}
			// Der Text steht als blosser Knoten im Verweis. Erst in einem
			// <span> bricht und kuerzt er wie bei den uebrigen Eintraegen
			// (text-overflow wirkt nur auf ein eigenes Kaestchen). Der
			// Klick-Handler haengt am <a> selbst und bleibt unberuehrt.
			if (!a.querySelector('span')) {
				var text = document.createElement('span');
				text.textContent = a.textContent;
				a.textContent = '';
				a.appendChild(text);
			}
			var bild = document.createElement('img');
			bild.className = 'oco-icon oco-icon--nav';
			bild.alt = '';
			bild.setAttribute('aria-hidden', 'true');
			bild.src = OC.imagePath(NACHTRAG_SYMBOLE[kennung][0], NACHTRAG_SYMBOLE[kennung][1]);
			a.insertBefore(bild, a.firstChild);
		});
	};

	/**
	 * Setzt die Symbole der Seitenleiste auf echte Bilder mit gedaempfter
	 * Deckkraft - so wie im Entwurf. Die Apps liefern ihre Symbole als
	 * Hintergrundgrafik am Verweis; die laesst sich weder daempfen noch auf
	 * dunklen Flaechen umkehren, ohne den Text mitzunehmen.
	 *
	 * Geaendert wird nichts an den Apps: das Bild kommt zusaetzlich in den
	 * vorhandenen Verweis, die Hintergrundgrafik wird per Klasse abgeschaltet.
	 */
	OCO.iconify = function (wurzel) {
		var eintraege = wurzel.querySelectorAll('li > a');
		for (var i = 0; i < eintraege.length; i++) {
			var a = eintraege[i];
			if (a.querySelector('.oco-icon')) {
				continue;
			}
			var li = a.parentElement;
			var kennung = li.getAttribute('data-id') || '';
			if (!NAV_SYMBOLE[kennung]) {
				// files_trashbin und Co. kennzeichnen ueber die Klasse nav-*.
				var treffer = /(?:^|\s)nav-([a-z]+)/.exec(li.className || '');
				if (treffer && NAV_SYMBOLE[treffer[1]]) {
					kennung = treffer[1];
				}
			}
			var datei = NAV_SYMBOLE[kennung];
			if (!datei) {
				continue;
			}
			// Ein bereits vorhandenes App-Symbol weicht dem Symbol des Entwurfs.
			var alt = a.querySelector('img.app-icon');
			if (alt) {
				alt.parentElement.removeChild(alt);
			}
			var bild = document.createElement('img');
			bild.className = 'oco-icon oco-icon--nav';
			bild.alt = '';
			bild.src = OC.imagePath('core', datei);
			a.insertBefore(bild, a.firstChild);
			a.classList.add('oco-iconified');
		}
	};

	/**
	 * Haengt #app-navigation in die Seitenleiste um.
	 *
	 * Die Files-App baut ihre Navigation erst nach dem Laden zusammen, andere
	 * Apps liefern sie direkt im Markup. Deshalb wird beides bedient: einmal
	 * sofort und danach ueber einen Beobachter, der auf ein spaeter
	 * eingefuegtes #app-navigation wartet.
	 */
	OCO.moveAppNavigation = function () {
		var slot = document.getElementById('oco-appnav-slot');
		if (!slot) {
			return;
		}

		// core/js/js.js macht aus der App-Liste ein Klappmenue und versteckt
		// sie dafuer per Inline-Stil (setupMainMenu). In der Seitenleiste
		// steht sie dauerhaft offen; der Inline-Stil muss weg, weil er jede
		// Regel aus dem Blatt schlaegt.
		var liste = document.getElementById('navigation');
		if (liste) {
			liste.style.display = '';
		}

		// Die App-Liste und die dauerhaften Dateiansichten bekommen ihre
		// Symbole nach der Tabelle des Entwurfs.
		var apps = document.getElementById('apps');
		if (apps) {
			OCO.iconify(apps);
		}
		// Die Gruppe "Apps" und der Markt behalten ihre eigenen Symbole - sie
		// stehen nicht in der Zuordnungstabelle des Entwurfs.
		var ansichten = document.getElementById('oco-fileviews');
		if (ansichten) {
			OCO.iconify(ansichten);
			document.body.classList.add('oco-has-appnav');
		}

		// In den Einstellungen bleibt die Unternavigation, wo sie ist: der
		// Entwurf zeigt sie dort als zweite Spalte (210 breit), nicht in der
		// Seitenleiste.
		//
		// Dasselbe gilt fuer jede fremde Seite, die diese Spalte mitbringt -
		// der Markt tut das. Sie meldet sich ueber die Klasse .oco-subnav im
		// Markup an. Die Pruefung auf die Seitenkennung darf dabei NICHT durch
		// die Klassenpruefung ersetzt werden: die Benutzerverwaltung baut ihr
		// eigenes #app-navigation (die Gruppenliste) ohne diese Klasse, und
		// die wanderte sonst in die Seitenleiste.
		var eigeneSpalte = document.getElementById('app-navigation');
		if (document.body.id === 'body-settings' ||
			(eigeneSpalte && eigeneSpalte.classList.contains('oco-subnav'))) {
			if (eigeneSpalte) {
				eigeneSpalte.classList.add('oco-subnav');
			}
			return;
		}

		var umhaengen = function () {
			var nav = document.getElementById('app-navigation');
			if (!nav || nav.parentElement === slot) {
				return false;
			}
			// Außerhalb der Dateien eine eigene Gruppe mit dem App-Namen als
			// Titel (IA 2.1); der Titel kommt aus layout.user.php.
			var titel = slot.getAttribute('data-titel');
			if (titel) {
				var kopf = document.createElement('h2');
				kopf.className = 'oco-nav-gruppe-titel oco-nav-gruppe-titel--text';
				kopf.textContent = titel;
				slot.appendChild(kopf);
				slot.classList.add('oco-nav-gruppe');
			}
			slot.appendChild(nav);
			OCO.iconify(nav);
			document.body.classList.add('oco-has-appnav');
			// Der Eintrag der laufenden App steht damit doppelt.
			var aktiv = document.querySelector('#apps li > a.active');
			if (aktiv) {
				aktiv.parentElement.classList.add('oco-current-app');
			}
			return true;
		};

		if (umhaengen()) {
			return;
		}

		var wrapper = document.getElementById('content');
		if (!wrapper || typeof MutationObserver === 'undefined') {
			return;
		}
		var beobachter = new MutationObserver(function () {
			if (umhaengen()) {
				beobachter.disconnect();
			}
		});
		beobachter.observe(wrapper, { childList: true, subtree: true });
		// Nicht ewig lauschen: hat die App nach 10 Sekunden keine Navigation
		// geliefert, hat sie keine.
		window.setTimeout(function () {
			beobachter.disconnect();
		}, 10000);
	};

	/**
	 * Brotkrume in die Kopfleiste zeichnen.
	 *
	 * Im Entwurf traegt die Kopfleiste den Pfad: "Alle Dateien / Projekte /
	 * Angebote 2026", die letzte Stufe hervorgehoben. Die Dateien-App baut ihre
	 * eigene Brotkrume mit Pfeilgrafiken, Symbolkrume und einer Breitenlogik,
	 * die auf die alte 45-Pixel-Leiste zugeschnitten ist.
	 *
	 * Statt dieses Markup umzustylen, lesen wir es aus und zeichnen unsere
	 * eigene Fassung. Das Original bleibt unangetastet im Dokument - die App
	 * rechnet und misst daran weiter, es ist nur nicht mehr sichtbar.
	 */
	OCO.mirrorBreadcrumb = function () {
		var slot = document.getElementById('oco-breadcrumb-slot');
		if (!slot) {
			return;
		}

		// Der Name der laufenden Ansicht für die h1 der Kopfleiste. Ohne
		// Brotkrume (Favoriten, Geteilt) ist sie das sichtbare Titelwort;
		// mit Brotkrume (Alle Dateien, Papierkorb) blendet das Blatt sie
		// aus, sie bleibt aber die Überschrift der Seite. In einem
		// Unterordner nennt sie den Ordner (folderName), wie der Fenstertitel -
		// sonst hieß jede Ebene „Alle Dateien“ (WCAG 2.4.6).
		var titelAusAnsicht = function (folderName) {
			var titel = document.querySelector('#header .oco-title');
			if (titel && folderName) {
				if (titel.textContent !== folderName) {
					titel.textContent = folderName;
				}
				return;
			}
			var aktiv = document.querySelector(
				'#oco-appnav-slot #app-navigation li.active > a, '
				+ '#oco-appnav-slot #app-navigation li > a.active'
			);
			if (titel && aktiv) {
				// Ohne den Zaehler: er haengt als Kindelement im selben Anker
				// (owncloud-online-counters.js) und wuerde sonst als Teil des
				// Namens in der Kopfleiste stehen - "Favoriten12".
				var zaehler = aktiv.querySelector(
					'.oco-nav-counter, .app-navigation-entry-utils-counter, .counter');
				var name = (aktiv.textContent || '').trim();
				if (zaehler) {
					var zahl = (zaehler.textContent || '').trim();
					if (zahl !== '') {
						name = (name.slice(-zahl.length) === zahl)
							? name.slice(0, name.length - zahl.length).trim()
							: name.split(zahl).join('').trim();
					}
				}
				// Nur schreiben, wenn sich etwas geaendert hat: jedes Schreiben
				// tauscht den Textknoten aus, und das ist eine Aenderung, die
				// Beobachter weckt.
				if (titel.textContent !== name) {
					titel.textContent = name;
				}
			}
		};

		// Die zuletzt gezeichnete Brotkrume, als Zeichenkette. Siehe zeichnen().
		var zuletztKrume = null;

		var zeichnen = function () {
			// In JEDEM Lauf, nicht nur im krumenlosen Zweig: Ansichten MIT
			// Brotkrume (Alle Dateien, Gelöschte Dateien) behielten sonst die
			// h1 des vorigen Ortes — je nachdem, welcher Beobachterlauf das
			// Rennen gewann (gemessen: Papierkorb → Alle Dateien ließ
			// "Gelöschte Dateien" stehen). Ab der zweiten Stufe ist die letzte
			// der aktuelle Ordner.
			var quelle = document.querySelector('#controls .breadcrumb');
			var stufen = quelle ? quelle.querySelectorAll('.crumb') : [];
			var folderCrumb = stufen.length > 1 ? stufen[stufen.length - 1] : null;
			titelAusAnsicht(folderCrumb ? (folderCrumb.textContent || '').trim() : '');

			/* Nur zeichnen, wenn sich die Quelle geaendert hat.
			 *
			 * Der Beobachter haengt an #content, und dort wird oft
			 * geschrieben (Uploads, Zeilen, Zaehler). Jeder Lauf hat die
			 * Krumen bisher weggeworfen und neu gebaut. Wer mit der Tastatur
			 * auf eine Krume tabbte, verlor den Fokus binnen dreissig
			 * Millisekunden an den Koerper: das Element unter dem Fokus gab es
			 * nicht mehr. Gemessen: in einem Unterordner war die Brotkrume mit
			 * der Tastatur ueberhaupt nicht erreichbar (WCAG 2.4.3, 2.4.7).
			 *
			 * Die Kennzeichnung enthaelt Ort und Beschriftung jeder Stufe -
			 * genau das, was zeichnen() unten verarbeitet. */
			var kennung = [];
			for (var k = 0; k < stufen.length; k++) {
				kennung.push([
					stufen[k].getAttribute('data-dir') || '',
					(stufen[k].textContent || '').trim(),
					stufen[k].classList.contains('crumbmenu') ? 'm' : ''
				]);
			}
			// JSON statt eines eigenen Trennzeichens: ein Ordnername darf jedes
			// Zeichen tragen, ein selbst gewaehlter Trenner waere frueher oder
			// spaeter Teil eines Namens - dann ergaeben zwei verschiedene Wege
			// dieselbe Kennzeichnung und die Krume bliebe stehen.
			var jetzt = JSON.stringify(kennung);
			if (jetzt === zuletztKrume) {
				return document.body.classList.contains('oco-has-breadcrumb');
			}
			zuletztKrume = jetzt;

			if (!stufen.length) {
				slot.textContent = '';
				document.body.classList.remove('oco-has-breadcrumb');
				return false;
			}

			slot.textContent = '';
			for (var i = 0; i < stufen.length; i++) {
				var stufe = stufen[i];
				// Die Kuerzungskrume der App ("...") hat keinen eigenen Ort.
				if (stufe.classList.contains('crumbmenu')) {
					continue;
				}
				var ziel = stufe.getAttribute('data-dir');
				var beschriftung = (stufe.textContent || '').trim();
				// Die Wurzelkrume traegt nur ein Symbol - im Entwurf steht dort
				// der Name der Ansicht.
				if (!beschriftung && ziel === '/') {
					beschriftung = t('core', 'All files');
				}
				if (!beschriftung) {
					continue;
				}

				if (i > 0 && slot.childNodes.length) {
					var trenner = document.createElement('span');
					trenner.className = 'oco-crumb-sep';
					trenner.setAttribute('aria-hidden', 'true');
					trenner.textContent = '/';
					slot.appendChild(trenner);
				}

				var letzte = (i === stufen.length - 1);
				var teil = document.createElement(letzte ? 'span' : 'a');
				teil.className = 'oco-crumb' + (letzte ? ' oco-crumb--current' : '');
				teil.textContent = beschriftung;
				if (letzte) {
					teil.setAttribute('aria-current', 'page');
				} else {
					var verweis = stufe.querySelector('a');
					teil.setAttribute('href', sichereAdresse(verweis && verweis.getAttribute('href')));
					// Das Ziel für abgelegte Dateien: die App liest data('dir')
					// am getroffenen Element (filelist.js, _onDropOnBreadCrumb).
					if (ziel) {
						teil.setAttribute('data-dir', ziel);
					}
					// Der Klick geht an die Krume der App: sie wechselt das
					// Verzeichnis ohne Neuladen.
					teil.addEventListener('click', (function (original) {
						return function (e) {
							if (original) {
								e.preventDefault();
								original.click();
							}
						};
					}(stufe.querySelector('a'))));
				}
				slot.appendChild(teil);
			}

			/* Ablegen auf der Krume. Die Krume der App ist ui-droppable, aber
			 * 0×0 Pixel gross (display: none, shell.css) - jQuery UI prueft die
			 * Ueberschneidung mit Offset und Groesse des Ziels, ein unsichtbares
			 * trifft nie (gemessen: Drag auf die Wurzelkrume, canDrop 0, Datei
			 * blieb liegen). Deshalb werden die sichtbaren Anker hier ueber den
			 * Baustein der App selbst zu Zielen gemacht - nur dort, wo die App
			 * Ziehen anbietet (onDrop gebunden; Favoriten, Geteilt und
			 * Papierkorb haben keins). Da zeichnen() die Anker bei jedem
			 * Ortswechsel neu baut, wird auch neu gebunden; die alten
			 * verschwinden samt Widget mit slot.textContent = ''. */
			var liste = window.OCOScreens && OCOScreens.laufendeListe ? OCOScreens.laufendeListe() : null;
			if (liste && liste.breadcrumb && liste.breadcrumb.onDrop
				&& typeof liste.breadcrumb.makeDroppable === 'function' && window.jQuery) {
				liste.breadcrumb.makeDroppable(jQuery(slot).find('a.oco-crumb[data-dir]'));
			}

			document.body.classList.toggle('oco-has-breadcrumb', slot.childNodes.length > 0);
			krumeAnsEndeRollen(slot);
			return slot.childNodes.length > 0;
		};

		/* Ein langer Pfad rollt in seinem Behälter (shell.css,
		 * .oco-breadcrumb-slot). Gerollt wird so, dass die letzte sichtbare
		 * Krume (der aktuelle Ordner, auf dem Telefon der Elternordner) ganz
		 * dasteht und links eine Krume an der Kante beginnt - kein halbes Wort
		 * am Rand. Die übrigen erreicht man durch Zurückrollen.
		 * Bei Schreibrichtung rechts-nach-links liegt das Ende links; dort
		 * zählt scrollLeft ins Negative, und es wird einfach ans Ende gerollt. */
		var krumeAnsEndeRollen = function (slot) {
			if (slot.scrollWidth <= slot.clientWidth) {
				slot.scrollLeft = 0;
				return;
			}
			var stil = window.getComputedStyle(slot);
			if (stil.direction === 'rtl') {
				slot.scrollLeft = -slot.scrollWidth;
				return;
			}
			// Nur Krumen, die man sieht: der aktuelle Ordner ist auf schmalen
			// Fenstern nur für die Sprachausgabe da (1 Pixel breit).
			var krumen = Array.prototype.filter.call(
				slot.querySelectorAll('.oco-crumb'),
				function (k) { return k.getBoundingClientRect().width > 1; }
			);
			if (!krumen.length) {
				return;
			}
			var polster = parseFloat(stil.paddingLeft) || 0;
			var links = slot.getBoundingClientRect().left;
			var lage = function (k) {
				return k.getBoundingClientRect().left - links + slot.scrollLeft - polster;
			};
			var letzte = krumen[krumen.length - 1];
			var ende = lage(letzte) + letzte.getBoundingClientRect().width;
			var platz = slot.clientWidth - 2 * polster;
			var ziel = lage(letzte);
			for (var i = krumen.length - 2; i >= 0; i--) {
				if (ende - lage(krumen[i]) > platz) {
					break;
				}
				ziel = lage(krumen[i]);
			}
			slot.scrollLeft = Math.max(0, ziel);
		};

		zeichnen();

		// Die App zeichnet ihre Brotkrume bei jedem Verzeichniswechsel neu.
		var inhalt = document.getElementById('content');
		if (!inhalt || typeof MutationObserver === 'undefined') {
			return;
		}
		var laeuft = false;
		beobachteEinmal(inhalt, '__ocoKrumeWatch', function () {
			if (laeuft) {
				return;
			}
			laeuft = true;
			window.setTimeout(function () {
				laeuft = false;
				zeichnen();
			}, 0);
		}, { childList: true, subtree: true });
	};

	/**
	 * Zustand der laufenden Ansicht: darf hier angelegt werden?
	 *
	 * Die Antwort steht im Markup der Ansicht, nicht in der Schale. Die
	 * Dateien-App führt dafür den Behälter #controls .actions.creatable und
	 * nimmt ihm die Klasse "hidden", sobald das Verzeichnis das Recht CREATE
	 * meldet (FileList.setDirectoryPermissions). Ansichten, in denen es nichts
	 * anzulegen gibt - Papierkorb, Freigaben, Tags, Favoriten - bringen diesen
	 * Behälter gar nicht erst mit.
	 *
	 * Daraus die Regel: Anlegen ist möglich, wenn die Ansicht den Behälter
	 * führt UND er nicht "hidden" trägt. Kein Behälter heißt kein Anlegen.
	 *
	 * @param {Element} behaelter Ansichtsbehälter
	 * @return {Element|null} der Behälter .creatable der Ansicht, oder null
	 */
	function anlegeBehaelter(behaelter) {
		return behaelter.querySelector('#controls .actions.creatable');
	}

	/**
	 * Die EINE Antwort auf „darf hier hochgeladen und angelegt werden?“.
	 *
	 * Sie wird an vier Stellen gebraucht – Knopf „Neu“, Zieh-Hinweis in der
	 * Kartenkopfzeile, Ziehfläche mit ihrer Überlagerung und die Knöpfe im
	 * Leerzustand. Vorher beantwortete jede Stelle sie selbst, jede mit einem
	 * anderen Merkmal (Knopf über .creatable, Hinweis über eine CSS-Regel mit
	 * :has(), Überlagerung gar nicht). Drei Antworten auf dieselbe Frage
	 * driften auseinander; gemessen war die Überlagerung im Papierkorb aktiv,
	 * wo nichts abgelegt werden kann.
	 *
	 * @return {boolean} true, wenn die laufende Ansicht das Anlegen anbietet
	 */
	function darfAnlegen() {
		var behaelter = document.getElementById('app-content-view');
		var quelle = behaelter ? anlegeBehaelter(behaelter) : null;
		return !!quelle && !quelle.classList.contains('hidden');
	}

	/* Alle, die vom Anlege-Zustand abhängen. */
	var anlegeHorcher = [];

	/**
	 * Meldet einen Rückruf an, der bei jedem Wechsel des Anlege-Zustands läuft.
	 *
	 * EIN Beobachter für alle Abonnenten: folgeAnsicht() legt pro Aufruf einen
	 * MutationObserver auf #app-content-view an. Riefe jeder Abonnent selbst
	 * auf, lägen mehrere Beobachter auf demselben bleibenden Knoten – dieselbe
	 * Doppelung, die hier gerade abgeschafft wird, nur eine Ebene höher.
	 *
	 * Wer sich später anmeldet, bekommt den aktuellen Stand sofort; die
	 * Anmeldereihenfolge von Schale und Bildschirmen spielt damit keine Rolle.
	 *
	 * @param {Function} rueckruf bekommt true/false
	 */
	function beiAnlegeWechsel(rueckruf) {
		anlegeHorcher.push(rueckruf);
		if (anlegeHorcher.length > 1) {
			rueckruf(darfAnlegen());
			return;
		}
		folgeAnsicht(function () {
			var darf = darfAnlegen();
			anlegeHorcher.forEach(function (fn) {
				fn(darf);
			});
		});
	}

	/**
	 * Hält einen Knopf der Schale am Zustand der laufenden Ansicht.
	 *
	 * Es gibt EINEN Ansichtsbehälter. Sein Inhalt wird bei jedem Wechsel
	 * weggeworfen und neu eingesetzt - mit ihm der Behälter .creatable. Ein
	 * Beobachter, der an .creatable hängt, beobachtet nach dem ersten Wechsel
	 * einen Knoten außerhalb des Dokuments: der Knopf erfährt nichts mehr und
	 * bleibt für den Rest der Sitzung so stehen, wie er zufällig stand.
	 *
	 * Beobachtet wird deshalb, was bleibt: #app-content-view. Der Knoten ist
	 * über alle Wechsel derselbe, nur seine Kinder werden ausgetauscht
	 * (Navigation._ansichtAbbauen leert ihn, der Aufbau setzt das Markup der
	 * neuen Ansicht ein) - genau das meldet childList.
	 *
	 * Zwei Ereignisse, ein Beobachter:
	 *  - der Wechsel selbst (childList am Ansichtsbehälter),
	 *  - das Freischalten innerhalb der Ansicht (class an .creatable, das die
	 *    App erst setzt, wenn die Verzeichnisliste da ist).
	 * Das zweite Ziel wird bei jedem Wechsel neu angemeldet; observe() ersetzt
	 * dabei die Anmeldung für denselben Knoten, und die Anmeldung eines
	 * weggeworfenen Knotens fällt mit ihm weg. Es bleibt bei EINEM Beobachter.
	 *
	 * Bewusst OHNE subtree: eine Dateiliste setzt beim Aufbau Tausende Zeilen,
	 * jede davon wäre ein Änderungssatz. Den ganzen Teilbaum zu beobachten, um
	 * EINE Klasse an EINEM Knoten zu erfahren, zahlt einen Preis je Zeile für
	 * eine Auskunft, die dieser eine Knoten selbst gibt.
	 *
	 * @param {Function} stellen Wird bei jeder Änderung gerufen und bekommt den
	 *                           Behälter .creatable der Ansicht (oder null)
	 * @return {MutationObserver|null}
	 */
	function folgeAnsicht(stellen) {
		var behaelter = document.getElementById('app-content-view');
		if (!behaelter) {
			// Außerhalb der Dateien-App gibt es keine Ansicht, deren Zustand
			// zu spiegeln wäre.
			stellen(null);
			return null;
		}
		if (typeof MutationObserver === 'undefined') {
			// Ohne Beobachter bleibt es beim Stand des Seitenaufbaus - besser
			// als gar keine Auswertung.
			stellen(anlegeBehaelter(behaelter));
			return null;
		}

		// Der zuletzt gesehene Behälter. Gemerkt wird er, damit die zweite
		// Anmeldung nur beim Wechsel geschieht und nicht bei jeder
		// Klassenänderung, die sie selbst auslöst.
		var quelle = null;
		var beobachter = null;

		var pruefen = function () {
			var jetzt = anlegeBehaelter(behaelter);
			if (jetzt !== quelle) {
				quelle = jetzt;
				if (jetzt) {
					beobachter.observe(jetzt, {
						attributes: true,
						attributeFilter: ['class']
					});
				}
			}
			stellen(jetzt);
		};

		beobachter = new MutationObserver(pruefen);
		beobachter.observe(behaelter, { childList: true });
		pruefen();
		return beobachter;
	}

	/**
	 * Suche in der Kopfleiste.
	 *
	 * Die Suche des Servers lebt in der Dateien-App. Auf allen anderen Seiten
	 * gibt es kein Ziel - der Entwurf zeigt das Feld dort trotzdem. Deshalb
	 * wird die Anfrage an die Dateien-App uebergeben; die nimmt sie aus dem
	 * Adressanker auf und sucht.
	 */
	OCO.wireSearch = function () {
		var formular = document.querySelector('#header .searchbox');
		var feld = document.getElementById('searchbox');
		if (!formular || !feld) {
			return;
		}
		var knopf = document.getElementById('oco-search-clear');

		/**
		 * Der Filter, den die laufende App bei OC.Search angemeldet hat.
		 *
		 * Die Benutzerverwaltung tut das (settings/js/users/filter.js:
		 * setFilter('settings', ...)), die Apps-Verwaltung ebenso. Welche App
		 * laeuft, steht als Klasse app-<name> am #content - dieselbe Ableitung
		 * wie in core/search/js/search.js (getCurrentApp).
		 *
		 * @return {Function|null}
		 */
		var laufenderFilter = function () {
			if (!window.OC || !OC.Search || typeof OC.Search.hasFilter !== 'function') {
				return null;
			}
			var inhalt = document.getElementById('content');
			var klassen = inhalt ? (inhalt.className || '').split(/\s+/) : [];
			for (var i = 0; i < klassen.length; i++) {
				if (klassen[i].indexOf('app-') !== 0) {
					continue;
				}
				var app = klassen[i].substr(4);
				if (OC.Search.hasFilter(app)) {
					return OC.Search.getFilter(app);
				}
			}
			return null;
		};

		var suchen = function (begriff) {
			if (window.OC && OC.Search && typeof OC.Search.search === 'function'
				&& document.getElementById('filestable')) {
				OC.Search.search(begriff);
				return;
			}
			// Die Eingabetaste hat die Benutzerverwaltung verlassen und in der
			// Dateien-App weitergesucht - also dort, wo gerade NIEMAND sucht.
			// Filtert die laufende App selbst, bleibt die Suche auf der Seite.
			var filter = laufenderFilter();
			if (filter) {
				filter(begriff);
				return;
			}
			// Die Benutzerliste auch dann nicht verlassen, wenn ihr Filter
			// noch nicht angemeldet ist (settings/js/users/users.js laeuft
			// erst nach dem Aufbau der Liste). Ein Sprung waere hier das
			// groessere Uebel als ein Tastendruck ohne Wirkung.
			if (document.getElementById('userlist')) {
				return;
			}
			window.location.href = OC.generateUrl('/apps/files/')
				+ '#oco-search=' + encodeURIComponent(begriff);
		};

		formular.addEventListener('submit', function (e) {
			e.preventDefault();
			var begriff = (feld.value || '').trim();
			if (begriff) {
				suchen(begriff);
			}
		});

		// Waehrend des Tippens die laufende Liste filtern.
		//
		// Die Dateien-App kann das (FileList.setFilter), bekommt die Eingabe
		// aus der Kopfleiste aber nicht zu sehen: der Weg vom Suchfeld zum
		// Filter fuehrt ueber einen Anbieter, der nur die Treffer in ANDEREN
		// Ordnern meldet. Die Liste blieb deshalb ungefiltert, obwohl der
		// Kasten darunter schon antwortete.
		// Ansage fuer die Sprachausgabe: Das Filtern aendert die Liste, ohne
		// dass sich der Fokus bewegt -- ohne Live-Region merkt niemand, dass
		// von zwanzig Zeilen zwei uebrig sind. Angesagt wird nur die Zahl,
		// nicht jede Zeile, und erst nachdem das Tippen zur Ruhe gekommen ist.
		var ansage = document.getElementById('oco-search-status');
		if (!ansage) {
			ansage = document.createElement('div');
			ansage.id = 'oco-search-status';
			ansage.className = 'hidden-visually';
			ansage.setAttribute('role', 'status');
			ansage.setAttribute('aria-live', 'polite');
			ansage.setAttribute('aria-atomic', 'true');
			formular.appendChild(ansage);
		}

		/**
		 * Zeigt den Knopf zum Leeren, sobald etwas im Feld steht.
		 *
		 * Er hängt am Inhalt und nicht an einzelnen Tasten: einfügen,
		 * ausschneiden, ein Skript, das den Wert setzt - alles läuft über
		 * dieselbe Stelle.
		 */
		var knopfSchalten = function () {
			if (knopf) {
				knopf.hidden = feld.value === '';
			}
		};
		knopfSchalten();

		/**
		 * Die Suche beenden: Feld leeren, Trefferliste schliessen, Fokus
		 * zurück ins Feld.
		 *
		 * Die eigentliche Arbeit macht das input-Ereignis - dort hängen
		 * sowohl der Filter der Dateiliste (weiter unten) als auch das
		 * Schließen der Trefferliste (core/search/js/search.js). Ein von
		 * Hand gesetzter Wert löst kein input aus, deshalb wird es hier
		 * ausgelöst. So gibt es EINEN Weg und keine zweite Abbruchlogik.
		 *
		 * Nicht OC.Search.clear(): das ruft blur() und wirft damit den
		 * Tastaturweg weg - wer den Knopf mit der Leertaste bedient, stände
		 * danach wieder am Anfang der Tab-Reihenfolge.
		 */
		var sucheBeenden = function () {
			feld.value = '';
			feld.dispatchEvent(new Event('input', { bubbles: true }));
			knopfSchalten();
			feld.focus();
		};

		if (knopf) {
			knopf.addEventListener('click', sucheBeenden);
		}

		var warten = null;
		feld.addEventListener('input', function () {
			knopfSchalten();
			if (warten) {
				window.clearTimeout(warten);
			}
			warten = window.setTimeout(function () {
				var liste = window.OCOScreens && OCOScreens.laufendeListe
					? OCOScreens.laufendeListe() : null;
				var begriff = (feld.value || '').trim();
				if (liste && typeof liste.setFilter === 'function') {
					// Dieselben Kriterien (Chips) wie der Suchweg der App, sonst
					// springt die Liste nach 250 ms auf alle Namenstreffer und
					// nach 500 ms zurück.
					liste.setFilter(begriff, (begriff && window.OC && OC.Search
						&& typeof OC.Search.getSearchFilters === 'function')
						? OC.Search.getSearchFilters() : null);

					var sichtbar = document.querySelectorAll(
						'#fileList tr[data-file]:not(.hidden)').length;
					ansage.textContent = begriff === ''
						? ''
						: n('files', '%n file', '%n files', sichtbar);
				}
			}, 250);
		});

		// Uebergabe aus einer anderen Seite entgegennehmen.
		var anker = window.location.hash || '';
		if (anker.indexOf('#oco-search=') === 0) {
			var roh = anker.substr('#oco-search='.length);
			var begriff;
			// Eine unvollständige Prozentfolge (#oco-search=%) lässt
			// decodeURIComponent mit URIError abbrechen. Das wäre hier teuer:
			// jQuery 2.1.4 arbeitet die ready-Liste ohne try/catch ab
			// (core/vendor/jquery/dist/jquery.js), eine Ausnahme reißt deshalb
			// alle danach angemeldeten Rümpfe mit - unter anderem den von
			// owncloud-online-screens.js. Der Rohtext ist als Suchbegriff gut
			// genug.
			try {
				begriff = decodeURIComponent(roh);
			} catch (e) {
				begriff = roh;
			}
			// Die Marke ist eine EINMALIGE Uebergabe und wird nach dem Lesen
			// aus der Adresse genommen. Bliebe sie stehen, wuerde jeder
			// spaetere Neuaufbau der Adresse sie mitschleppen: ein Klick in
			// einen Ordner und ein Neuladen spaeter stuende dieselbe Suche
			// wieder im Feld, ohne dass jemand danach gefragt haette.
			if (window.history && typeof window.history.replaceState === 'function') {
				window.history.replaceState(null, '',
					window.location.pathname + window.location.search);
			}

			// Uebergeben wird NACH dem ersten Verzeichniswechsel, nicht auf
			// Verdacht nach einer festen Frist.
			//
			// Die Dateien-App laeuft beim Aufbau in ihr erstes Verzeichnis und
			// leert dabei das Suchfeld: apps/files/js/search.js haengt an
			// 'changeDirectory' ein search.clear(). Das Feld wurde hier also
			// gefuellt und Sekundenbruchteile spaeter wieder geleert; die
			// alten 800 ms waren ein Wettlauf gegen das Laden der Dateiliste,
			// und gemessen verlor er: der Begriff aus einer anderen App kam
			// nie an, die Liste blieb ungefiltert und das Feld leer.
			var uebergeben = function () {
				feld.value = begriff;
				knopfSchalten();
				// Auf DEM Weg, den auch das Tippen nimmt.
				//
				// Ein von Hand gesetzter Wert loest kein input-Ereignis aus.
				// Genau daran haengt aber der Filter der Dateiliste: weder der
				// Zuhoerer in dieser Datei noch der in core/search/js/search.js
				// erfuhren von der Uebergabe, und die Liste blieb ungefiltert,
				// obwohl der Begriff sichtbar im Feld stand. Dieselbe
				// Ueberlegung steht in search.js bei feldLeeren().
				feld.dispatchEvent(new Event('input', { bubbles: true }));
				suchen(begriff);
			};
			var schonUebergeben = false;
			var einmalUebergeben = function () {
				if (schonUebergeben) {
					return;
				}
				schonUebergeben = true;
				uebergeben();
			};
			$(document).one('changeDirectory', function () {
				// Eine Runde spaeter: clear() laeuft im selben Ereignis.
				window.setTimeout(einmalUebergeben, 50);
			});
			// Bleibt das Ereignis aus - etwa weil auf dieser Seite gar keine
			// Dateiliste laeuft -, wird trotzdem uebergeben.
			window.setTimeout(einmalUebergeben, 1500);
		}
	};

	/**
	 * Kurzzeitgedaechtnis der Speicheranzeige.
	 *
	 * Dieselbe Ueberlegung wie bei den Zaehlern der Seitenleiste
	 * (owncloud-online-counters.js): der Wert aendert sich nur, wenn jemand
	 * etwas hochlaedt oder loescht. Ohne Puffer stellt jeder Seitenaufruf
	 * erneut denselben PROPFIND.
	 *
	 * Verworfen wird der gemerkte Wert bei jedem Vorgang, den diese
	 * Oberflaeche selbst ausloest: abgeschlossener Upload, Loeschen in der
	 * Dateiliste, endgueltiges Loeschen im Papierkorb.
	 *
	 * Nicht erfassen laesst sich, was ausserhalb dieses Reiters passiert -
	 * der Sync-Client, ein zweiter Reiter, ein anderes Geraet. Dafuer ist die
	 * Dauer bewusst kurz gehalten: dreissig Sekunden nehmen die Wiederholung
	 * innerhalb eines Seitenwechsels heraus, ohne dass eine von aussen
	 * geleerte Ablage lange zu voll aussieht.
	 *
	 * Der Speicher gilt nur fuer diesen Reiter.
	 */
	var QUOTA_GEDAECHTNIS = 30000;

	function quotaSchluessel() {
		if (typeof OC === 'undefined' || !OC.getCurrentUser) {
			return null;
		}
		var uid = OC.getCurrentUser().uid;
		return uid ? 'oco-quota-' + uid : null;
	}

	function quotaMerken(belegt, gesamt) {
		var schluessel = quotaSchluessel();
		if (!schluessel) {
			return;
		}
		try {
			window.sessionStorage.setItem(schluessel, JSON.stringify({
				belegt: belegt,
				gesamt: gesamt,
				zeit: Date.now()
			}));
		} catch (e) { /* ohne Speicher eben ohne */ }
	}

	function quotaErinnern() {
		var schluessel = quotaSchluessel();
		if (!schluessel) {
			return null;
		}
		try {
			var roh = window.sessionStorage.getItem(schluessel);
			if (!roh) {
				return null;
			}
			var eintrag = JSON.parse(roh);
			if (!eintrag || typeof eintrag.belegt !== 'number' || typeof eintrag.gesamt !== 'number'
				|| (Date.now() - eintrag.zeit) > QUOTA_GEDAECHTNIS) {
				return null;
			}
			return eintrag;
		} catch (e) {
			return null;
		}
	}

	function quotaVerwerfen() {
		var schluessel = quotaSchluessel();
		if (!schluessel) {
			return;
		}
		try {
			window.sessionStorage.removeItem(schluessel);
		} catch (e) { /* ohne Speicher eben ohne */ }
	}

	/**
	 * Speicheranzeige.
	 *
	 * Die Werte kommen ueber WebDAV (quota-used-bytes, quota-available-bytes).
	 * Der OCS-Weg lieferte auf einer frisch aufgesetzten Instanz ein leeres
	 * Datenfeld; die DAV-Eigenschaften stehen dagegen immer bereit.
	 */
	OCO.fillQuota = function () {
		var kasten = document.getElementById('oco-quota');
		if (!kasten || typeof OC === 'undefined' || !OC.getCurrentUser || !OC.getCurrentUser().uid) {
			return;
		}

		var anzeigen = function (belegt, gesamt) {
			var text = kasten.querySelector('.oco-quota-text');
			var prozent = kasten.querySelector('.oco-quota-percent');
			var balken = kasten.querySelector('.oco-quota-fill');

			// Merken, dass hier schon einmal eine echte Zahl stand - der
			// fail()-Zweig darf einen gefuellten Kasten nicht wieder
			// verbergen.
			kasten.dataset.ocoQuotaGefuellt = '1';

			// Ohne Kontingent gibt es keine Bezugsgroesse - dann nur die belegte
			// Menge, kein Balken bei 0 Prozent.
			if (!gesamt || gesamt <= 0) {
				prozent.textContent = '';
				balken.style.width = '0';
				text.textContent = t('core', 'You are using {used}', { used: OC.Util.humanFileSize(belegt) });
				// Auf niedrigen Fenstern steht nur der Balken (shell.css): der
				// Stand bleibt über den Kasten erreichbar.
				kasten.title = text.textContent;
				kasten.classList.remove('oco-quota--wartet');
				kasten.removeAttribute('hidden');
				return;
			}

			var anteil = Math.max(0, Math.min(100, (belegt / gesamt) * 100));
			prozent.textContent = Math.round(anteil) + ' %';
			balken.style.width = anteil + '%';
			text.textContent = t('core', '{used} of {total} used', {
				used: OC.Util.humanFileSize(belegt),
				total: OC.Util.humanFileSize(gesamt)
			});
			kasten.title = text.textContent;
			// toggle statt add: faellt der Anteil wieder unter 90 Prozent -
			// nach einem Loeschvorgang oder einer erhoehten Zuteilung -, muss
			// die Warnfarbe auch wieder verschwinden.
			kasten.classList.toggle('oco-quota--warn', anteil >= 90);
			kasten.classList.remove('oco-quota--wartet');
			kasten.removeAttribute('hidden');
		};

		// Einmal binden, nicht bei jedem Durchlauf erneut - fillQuota laeuft
		// mehrfach je Seite.
		if (!OCO.quotaHoertUpload && window.jQuery) {
			OCO.quotaHoertUpload = true;

			// Nach einem abgeschlossenen Upload ist der gemerkte Wert
			// veraltet. Sofort nachmessen waere aber ein Wettlauf: der Server
			// hat den letzten Datenstrom womoeglich noch nicht verbucht, und
			// die zu kleine Zahl stuende danach fuer die volle Pufferdauer
			// fest. Deshalb erst verwerfen, dann kurz warten und messen.
			window.jQuery(document).on('fileuploadstop', function () {
				quotaVerwerfen();
				window.setTimeout(function () { OCO.fillQuota(); }, 1500);
			});

			// Loeschen und Wiederherstellen zaehlen genauso - nur gibt es
			// dafuer kein Ereignis. do_delete in apps/files/js/filelist.js
			// meldet nichts, und der Papierkorb ueberschreibt
			// updateStorageStatistics sogar mit einer leeren Fassung.
			//
			// Hier wurde der gemerkte Wert bisher nur VERWORFEN. Das reichte
			// nicht: die Anzeige stand ja bereits auf der Seite und wurde nie
			// neu geschrieben. Wer 2,9 MB aus dem Papierkorb zurueckholte, las
			// darunter weiter "237 B belegt" - bis zum naechsten
			// Seitenaufbau. Der Puffer war also leer, die Anzeige trotzdem
			// falsch. Deshalb wird jetzt verworfen UND nachgemessen.
			var nachmessen = function (verzoegerung) {
				quotaVerwerfen();
				window.setTimeout(function () { OCO.fillQuota(); }, verzoegerung);
			};

			// Der genaue Weg: der Papierkorb arbeitet mit $.post, seine
			// Antworten laufen also durch jQuery. Gemessen wird erst, wenn der
			// Server geantwortet hat - kein Raten, wie lange es dauert.
			//
			// Dasselbe gilt für ein geändertes Kontingent in der
			// Benutzerverwaltung (settings/ajax/setquota.php): Setzte ein Admin
			// sein eigenes Kontingent oder das Standard-Kontingent, stand im
			// Kasten weiter die alte Grenze („18 GB von 20 GB“) - bis zur
			// nächsten Seite nach Ablauf des Puffers.
			window.jQuery(document).on('ajaxComplete', function (e, xhr, opt) {
				var url = (opt && opt.url) || '';
				if (!/files_trashbin\/ajax\/(un)?delete\.php|settings\/ajax\/setquota\.php/.test(url)) {
					return;
				}
				nachmessen(300);
			});

			// Der ungenaue Weg fuer alles andere: die Dateiliste loescht ueber
			// core/js/files/client.js, und der spricht XMLHttpRequest direkt
			// an - jQuery sieht davon nichts. Es bleiben die ausloesenden
			// Schaltflaechen. '.action-delete' ist die Zeilenaktion,
			// '.delete-selected' die Sammelaktion, '.undelete' das
			// Wiederherstellen im Papierkorb und '.oco-trash-empty' der Knopf
			// dieser Schale.
			//
			// Zweimal versetzt, weil der Klick VOR dem Vorgang liegt: die
			// erste Messung faengt den Normalfall, die zweite den langsamen
			// Server. Ohne die zweite stuende ein zu frueh gemessener Wert
			// danach die volle Pufferdauer fest.
			window.jQuery(document).on(
				'click',
				'.action-delete, .delete-selected, .undelete, .oco-trash-empty',
				function () {
					nachmessen(1500);
					window.setTimeout(function () { nachmessen(0); }, 5000);
				}
			);
		}

		var gemerkt = quotaErinnern();
		if (gemerkt) {
			anzeigen(gemerkt.belegt, gemerkt.gesamt);
			return;
		}

		var pfad = OC.linkToRemoteBase('dav') + '/files/' + encodeURIComponent(OC.getCurrentUser().uid) + '/';
		$.ajax({
			url: pfad,
			method: 'PROPFIND',
			headers: { Depth: '0' },
			data: '<?xml version="1.0"?>' +
				'<d:propfind xmlns:d="DAV:"><d:prop>' +
				'<d:quota-used-bytes/><d:quota-available-bytes/>' +
				'</d:prop></d:propfind>',
			contentType: 'application/xml; charset=utf-8'
		}).done(function (xml) {
			var zahl = function (name) {
				var knoten = xml.getElementsByTagNameNS ? xml.getElementsByTagNameNS('DAV:', name) : [];
				return knoten.length ? Number(knoten[0].textContent) : NaN;
			};
			var belegt = zahl('quota-used-bytes');
			var frei = zahl('quota-available-bytes');
			if (!isFinite(belegt)) {
				belegt = 0;
			}
			// Negative Werte stehen fuer "unbegrenzt" (-3) oder "unbekannt".
			var gesamt = (isFinite(frei) && frei >= 0) ? belegt + frei : 0;
			quotaMerken(belegt, gesamt);
			anzeigen(belegt, gesamt);
		}).fail(function () {
			// Ohne Antwort ist jede Zahl geraten - "Sie nutzen 0 B" waere eine
			// Falschaussage ueber fremde Daten. Eine fehlende Anzeige ist
			// ehrlicher, deshalb bleibt der Kasten verborgen.
			//
			// Aber nur, solange nie etwas darin stand. Steht dort bereits ein
			// gemessener Wert, waere Verbergen die schlechtere Auskunft: eine
			// einzelne gescheiterte Nachmessung liesse die Anzeige verschwinden.
			// Dann bleibt der zuletzt bekannte Stand stehen.
			if (kasten.dataset.ocoQuotaGefuellt !== '1') {
				kasten.setAttribute('hidden', 'hidden');
			}
		});
	};

	
	/**
	 * Gemeinsame Sperre (inert) für Schublade und Detailleiste.
	 *
	 * Beide sperren teils dieselben Elemente: die Reiterleiste, die
	 * Seitenleiste, die Hauptspalte. Jede führte ihren eigenen Merker - wer
	 * zuletzt entsperrte, gab das Element frei, auch wenn die andere es noch
	 * brauchte. Beim Drehen eines Tablets (1180 × 820 ↔ 820 × 1180) blieb
	 * so die Reiterleiste unter der Detailleiste bedienbar oder die
	 * Seitenleiste gesperrt. Jetzt hält jede Quelle ihren Anteil; inert geht
	 * erst, wenn keine mehr hält. Ein inert, das schon vor der ersten Quelle
	 * stand (eine App, ein fremder Dialog), bleibt stehen.
	 *
	 * @param {Element} el
	 * @param {string} quelle 'schublade', 'detail' …
	 * @param {boolean} an
	 */
	OCO.inertHalten = function (el, quelle, an) {
		if (!el) {
			return;
		}
		var halter = el.__ocoInert;
		if (an) {
			if (!halter) {
				halter = el.__ocoInert = { fremd: el.hasAttribute('inert'), quellen: {} };
			}
			halter.quellen[quelle] = true;
			el.setAttribute('inert', '');
			return;
		}
		if (!halter || !halter.quellen[quelle]) {
			return;
		}
		delete halter.quellen[quelle];
		if (Object.keys(halter.quellen).length) {
			return;
		}
		el.__ocoInert = null;
		if (!halter.fremd) {
			el.removeAttribute('inert');
		}
	};

	/** Seitenleiste auf schmalen Fenstern */
	OCO.setupSidebarToggle = function () {
		var knopf = document.getElementById('oco-sidebar-toggle');
		if (!knopf) {
			return;
		}
		var leiste = document.getElementById('oco-sidebar');

		var umschalten = function (offen) {
			document.body.classList.toggle('oco-sidebar-open', offen);
			knopf.setAttribute('aria-expanded', offen ? 'true' : 'false');

			if (!leiste) {
				return;
			}

			// Eingeklappt liegt die Seitenleiste zwar noch im Baum, ist aber
			// nicht erreichbar. Ohne 'inert' tabbt man hindurch und die
			// Sprachausgabe zaehlt zwei Navigationsbereiche auf, von denen
			// einer unsichtbar ist. Nur auf schmalen Fenstern - auf breiten
			// steht sie ja sichtbar da.
			var schmal = window.matchMedia('(max-width: 1023px)').matches;

			// Der Sprunglink steht als Geschwister der Marke in der
			// Seitenleiste. Schmal ist die zugeklappt und inert - dort waere er
			// unerreichbar (WCAG 2.4.1). Er wandert deshalb in den Kopf, vor
			// den Burger, und auf breiten Fenstern wieder hinter die Marke.
			var sprung = document.querySelector('.bwt-skip-link');
			if (sprung) {
				var kopf = document.querySelector('.oco-main > header[role="banner"]');
				var marke = document.getElementById('owncloud');
				if (schmal && kopf) {
					if (sprung.parentElement !== kopf) {
						kopf.insertBefore(sprung, kopf.firstChild);
					}
				} else if (!schmal && marke && sprung.previousElementSibling !== marke) {
					marke.insertAdjacentElement('afterend', sprung);
				}
			}

			// „Neu“ steht oben in der Seitenleiste. Ist sie eine Schublade,
			// wäre er zugeklappt und inert - unerreichbar. Er wandert dann in
			// die Hauptspalte, direkt hinter die Kopfleiste (früh in der
			// Tabulatorfolge), und schwebt dort über der Reiterleiste
			// (owncloud-online-shell.css, .oco-main > .oco-neu-platz); breit
			// wieder vor die Navigation.
			var neuPlatz = document.querySelector('.oco-neu-platz');
			var hauptspalteNeu = document.querySelector('.oco-main');
			var navigation = document.getElementById('navigation');
			if (neuPlatz && hauptspalteNeu && navigation) {
				var mitFokus = neuPlatz.contains(document.activeElement);
				var kopfleiste = document.querySelector('.oco-main > header[role="banner"]');
				if (schmal && neuPlatz.parentElement !== hauptspalteNeu) {
					if (kopfleiste) {
						kopfleiste.insertAdjacentElement('afterend', neuPlatz);
					} else {
						hauptspalteNeu.insertBefore(neuPlatz, hauptspalteNeu.firstChild);
					}
				} else if (!schmal && neuPlatz.nextElementSibling !== navigation) {
					navigation.parentNode.insertBefore(neuPlatz, navigation);
				}
				document.body.classList.toggle('oco-neu-schwebt', schmal);
				if (mitFokus && !neuPlatz.contains(document.activeElement)) {
					var neuKnopf = neuPlatz.querySelector('button');
					if (neuKnopf) {
						neuKnopf.focus();
					}
				}
			}

			// Über OCO.inertHalten: die Detailleiste sperrt dieselben Elemente.
			OCO.inertHalten(leiste, 'schublade', schmal && !offen);

			// Reiterleiste und Seitenleiste heissen beide "Hauptnavigation" -
			// zwei gleichnamige Bereiche nebeneinander sind fuer eine
			// Sprachausgabe nicht auseinanderzuhalten. Sie schliessen einander
			// deshalb aus: sichtbar ist immer nur einer von beiden. Das ist
			// zugleich die fehlende Haelfte der Fokusfalle - bei offener
			// Ueberlagerung war die Leiste am unteren Rand bisher noch
			// antabbbar, obwohl sie hinter der Abdunklung liegt.
			var reiter = document.querySelector('.oco-tabbar');
			if (reiter) {
				OCO.inertHalten(reiter, 'schublade', schmal && offen);
			}

			// Aufgeklappt liegt sie ueber dem Inhalt - das ist kein
			// Randbereich mehr, sondern eine Ueberlagerung. Ohne Sperre liest
			// eine Sprachausgabe die verdeckte Seite weiter, als waere nichts
			// geschehen. Gesperrt wird die Hauptspalte mit 'inert', nicht die
			// Leiste mit aria-modal: das ist an einer navigation nicht
			// erlaubt (ARIA 1.2), und inert sperrt die Seite fuer Maus,
			// Tastatur und Sprachausgabe tatsaechlich, statt es nur zu
			// behaupten. Der Burger in der Hauptspalte geht mit, er liegt
			// ohnehin unter der Abdunklung; geschlossen wird mit Escape oder
			// einem Klick auf die Abdunklung.
			var hauptspalte = document.querySelector('.oco-main');
			if (hauptspalte) {
				OCO.inertHalten(hauptspalte, 'schublade', schmal && offen);
			}

			if (offen) {
				// Der Fokus gehoert hinein, sonst tabbt man hinter der
				// Ueberlagerung durch die Liste.
				var erstes = leiste.querySelector('a[href], button');
				if (erstes) {
					window.setTimeout(function () { erstes.focus(); }, 60);
				}
			}
		};

		knopf.addEventListener('click', function (e) {
			e.preventDefault();
			umschalten(!document.body.classList.contains('oco-sidebar-open'));
		});

		// Klick auf die abgedunkelte Flaeche schliesst wieder.
		document.addEventListener('click', function (e) {
			if (!document.body.classList.contains('oco-sidebar-open')) {
				return;
			}
			var leiste = document.getElementById('oco-sidebar');
			if (leiste && !leiste.contains(e.target) && e.target !== knopf && !knopf.contains(e.target)) {
				umschalten(false);
			}
		});

		// Eine Wahl in der aufgeklappten Leiste schließt sie. Viele Einträge
		// laden keine neue Seite, sondern wechseln nur die Ansicht (Filter der
		// Aktivität, Ansichten der Dateien) – die Leiste blieb dann offen und
		// verdeckte genau den Inhalt, den man gerade gewählt hatte.
		// defaultPrevented wird bewusst NICHT geprüft: gerade die Apps mit
		// eigener Navigation rufen preventDefault auf. Offen bleibt sie, wenn
		// die Seite selbst gar nicht wechselt: Verweis in einen neuen Tab
		// (Zusatztaste, target=_blank), Verweise, die nur etwas aufklappen
		// (aria-expanded/aria-haspopup), und die Einstellungen am Fuß der
		// App-Navigation.
		if (leiste) {
			leiste.addEventListener('click', function (e) {
				var verweis = e.target.closest ? e.target.closest('a[href]') : null;
				if (!verweis || !leiste.contains(verweis)
					|| !document.body.classList.contains('oco-sidebar-open')
					|| !window.matchMedia('(max-width: 1023px)').matches) {
					return;
				}
				if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey
					|| verweis.getAttribute('target') === '_blank'
					|| verweis.hasAttribute('aria-expanded') || verweis.hasAttribute('aria-haspopup')
					|| verweis.closest('#app-settings')) {
					return;
				}
				// Geschlossen ist die Leiste inert – ein Fokus darin ginge an
				// body verloren. Er kehrt deshalb zum Burger zurück, wie beim
				// Schließen mit Escape.
				var fokusDarin = leiste.contains(document.activeElement);
				umschalten(false);
				if (fokusDarin) {
					knopf.focus();
				}
			});
		}

		// Escape schließt zuerst, was in der Leiste offen steht (Kontomenü),
		// erst das nächste die Schublade. Vorher schloss ein Druck beides,
		// und der Fokus fiel auf den Burger statt auf die Kontozeile.
		document.addEventListener('keydown', function (e) {
			if (e.key !== 'Escape' || e.defaultPrevented
				|| !document.body.classList.contains('oco-sidebar-open')) {
				return;
			}
			var menue = window.OC && OC._currentMenu && OC._currentMenu.get(0);
			if (menue && menue.isConnected && getComputedStyle(menue).display !== 'none') {
				return;
			}
			umschalten(false);
			knopf.focus();
		});

		/**
		 * Fokusfalle der aufgeklappten Ueberlagerung.
		 *
		 * Die Hauptspalte ist bei offener Leiste inert (umschalten oben) - in
		 * Suche, Neu-Knopf und Dateiliste hinter der Abdunklung kommt der
		 * Tabulator damit nicht mehr. Ohne diese Falle liefe er nach dem
		 * letzten Eintrag aber aus der Seite hinaus in die Adressleiste des
		 * Browsers (WCAG 2.4.3). Sie laesst ihn deshalb im Kreis laufen; der
		 * Ausgang ist die Escape-Taste darueber, gemessen und belegt.
		 */
		document.addEventListener('keydown', function (e) {
			if (e.key !== 'Tab' && e.keyCode !== 9) {
				return;
			}
			if (!document.body.classList.contains('oco-sidebar-open')) {
				return;
			}
			if (!leiste || !window.matchMedia('(max-width: 1023px)').matches) {
				return;
			}
			var alle = leiste.querySelectorAll(
				'a[href], button:not([disabled]), input:not([type=hidden]):not([disabled]), '
				+ 'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
			// Nur was wirklich dasteht: das zugeklappte Kontomenue liegt mit
			// seinen drei Verweisen im Baum, aber auf display:none. Zaehlt man
			// sie mit, ist der "letzte Eintrag" ein unsichtbarer - die Falle
			// greift dann einen Tabulator zu spaet, und der Fokus streift den
			// Bereich hinter der Abdunklung.
			var liste = [];
			for (var f = 0; f < alle.length; f++) {
				if (alle[f].offsetParent !== null || alle[f] === document.activeElement) {
					liste.push(alle[f]);
				}
			}
			if (!liste.length) {
				return;
			}
			var erstes = liste[0];
			var letztes = liste[liste.length - 1];
			var wo = document.activeElement;
			if (!e.shiftKey && (wo === letztes || !leiste.contains(wo))) {
				e.preventDefault();
				erstes.focus();
			} else if (e.shiftKey && (wo === erstes || !leiste.contains(wo))) {
				e.preventDefault();
				letztes.focus();
			}
		});

		// Einmal beim Laden, sonst greift 'inert' erst nach dem ersten Klick -
		// und beim Ziehen des Fensters, sonst bleibt eine breite Ansicht mit
		// der Sperre einer schmalen zurueck.
		umschalten(document.body.classList.contains('oco-sidebar-open'));
		var breite = window.matchMedia('(max-width: 1023px)');
		var beiWechsel = function () {
			umschalten(document.body.classList.contains('oco-sidebar-open'));
		};
		if (typeof breite.addEventListener === 'function') {
			breite.addEventListener('change', beiWechsel);
		} else if (typeof breite.addListener === 'function') {
			breite.addListener(beiWechsel);
		}
	};

	/**
	 * Haelt aria-expanded am Benutzermenue aktuell.
	 *
	 * Der Knopf traegt das Attribut von Anfang an, aber niemand pflegt es:
	 * ownCloud schaltet das Menue ueber eine Klasse am Behaelter. Fuer die
	 * Sprachausgabe blieb es damit dauerhaft "zugeklappt", auch wenn es offen
	 * stand.
	 */
	OCO.watchUserMenu = function () {
		var knopf = document.getElementById('expand');
		var menue = document.getElementById('expanddiv');
		if (!knopf || !menue || typeof MutationObserver === 'undefined') {
			return;
		}
		var pflegen = function () {
			var offen = getComputedStyle(menue).display !== 'none';
			knopf.setAttribute('aria-expanded', offen ? 'true' : 'false');
		};
		pflegen();
		beobachteEinmal(menue, '__ocoMenueWatch', pflegen, {
			attributes: true,
			attributeFilter: ['class', 'style'],
		});
	};

	/**
	 * Die Apps-Gruppe der Seitenleiste, klappbar.
	 *
	 * Sie ersetzt das Drei-Punkte-Menü des alten owncloud.online eins zu
	 * eins: zu als Ausgangszustand, ein Klick auf die Überschrift klappt auf
	 * und wieder zu. Die Wahl wird gemerkt (localStorage), damit sie das
	 * Neuladen übersteht — mit einer Ausnahme: trägt eine App der Gruppe
	 * gerade die aktive Ansicht, rendert das Gerüst die Gruppe offen, und
	 * dieses Skript stellt sie nicht wieder zu. Der aktive Eintrag darf nie
	 * unsichtbar sein.
	 */
	OCO.setupAppsGroup = function () {
		var knopf = document.getElementById('oco-apps-klapp');
		var liste = document.getElementById('oco-apps-liste');
		if (!knopf || !liste) {
			return;
		}
		// Gegen Doppelbindung: die Funktion darf beliebig oft gerufen
		// werden (auch aus Fremdcode), der Listener haengt trotzdem nur
		// einmal - zwei Listener wuerden jeden Klick sofort wieder
		// zuruecknehmen. Genau das war der Fehler nach dem Abgleich.
		if (knopf.__ocoKlappGebunden) {
			return;
		}
		knopf.__ocoKlappGebunden = true;
		var gruppe = knopf.closest('.oco-nav-gruppe');
		var SCHLUESSEL = 'oco-apps-gruppe';

		var stellen = function (offen, merken) {
			knopf.setAttribute('aria-expanded', offen ? 'true' : 'false');
			liste.hidden = !offen;
			if (gruppe) {
				gruppe.classList.toggle('oco-nav-gruppe--zu', !offen);
			}
			if (offen && merken && typeof OCO.eintragZeigen === 'function') {
				// Von Hand aufgeklappt: die Einträge sollen zu sehen sein und
				// nicht unter dem Fuß der Leiste erscheinen.
				var letzter = liste.querySelector('li:last-child > a') || liste;
				OCO.eintragZeigen(letzter);
				OCO.eintragZeigen(knopf);
			}
			if (merken) {
				try {
					window.localStorage.setItem(SCHLUESSEL, offen ? 'offen' : 'zu');
				} catch (e) {
					// Ein voller oder gesperrter Speicher kostet nur das
					// Merken, nicht das Klappen.
				}
			}
		};

		// Gemerkte Wahl anwenden - ausser die Gruppe traegt den aktiven
		// Eintrag, dann bleibt sie offen, egal was gemerkt ist.
		var hatAktive = !!liste.querySelector('a.active');
		if (!hatAktive) {
			var gemerkt = null;
			try {
				gemerkt = window.localStorage.getItem(SCHLUESSEL);
			} catch (e) {
				gemerkt = null;
			}
			if (gemerkt === 'offen') {
				stellen(true, false);
			} else if (gemerkt === 'zu') {
				stellen(false, false);
			}
		}

		knopf.addEventListener('click', function () {
			stellen(liste.hidden, true);
		});
	};

	/**
	 * Der Sprunglink muss den Fokus wirklich mitnehmen.
	 *
	 * Gemessen (Tab-Protokoll Runde 5): "Zum Inhalt springen" ist der erste
	 * Halt; nach dem Betätigen steht die Marke in der Adresse - der Fokus
	 * aber auf dem Körper. Dass der nächste Tab trotzdem im Inhalt landet,
	 * ist eine Eigenheit von Chrome (verschobener Startpunkt der Tabfolge);
	 * Safari und ältere Firefox setzen wieder oben an, und ein
	 * Vorleseprogramm liest weiter vom Seitenanfang. Sichtbar ist in dem
	 * Moment überhaupt nichts - der Körper trägt keinen Rahmen.
	 *
	 * Ein Ziel mit tabindex="-1" nimmt den Fokus beim Sprung von selbst an.
	 * Die Tabfolge ändert sich dadurch nicht: -1 heißt "ansteuerbar, aber
	 * kein eigener Halt". Angefasst wird ein Attribut am Ziel, kein Ablauf.
	 */
	OCO.markSkipTarget = function () {
		var link = document.querySelector('.bwt-skip-link');
		if (!link) {
			return;
		}
		// Das Ziel steht nicht mehr im href (#content-wrapper): gemessen rollt
		// auf jeder Seite ein anderer Behaelter, und wer im falschen landet,
		// bewegt mit Bild-ab und Ende gar nichts. Ausserdem lagen auf
		// Einstellungsseiten die Halte der Subnavigation NACH dem Sprung -
		// genau die, die er ueberspringen soll.
		var ziel = document.querySelector('#app-content.oco-dash-shell > .oco-dash');
		var kandidaten = ['market-app', 'app-content-view', 'app-content', 'content'];
		for (var i = 0; !ziel && i < kandidaten.length; i++) {
			ziel = document.getElementById(kandidaten[i]);
		}
		if (!ziel) {
			ziel = document.getElementById('content-wrapper');
		}
		if (!ziel) {
			return;
		}
		if (!ziel.id) {
			ziel.id = 'oco-skip-ziel';
		}
		link.setAttribute('href', '#' + ziel.id);

		// tabindex -1 heisst "ansteuerbar, aber kein eigener Halt" - der Fokus
		// landet beim Sprung wirklich im Behaelter, die Tabfolge bleibt gleich.
		//
		// Er wird aber NUR fuer die Dauer des Sprungs gesetzt, nicht dauerhaft.
		// Dauerhaft war er eine schwere Regression: auf Einstellungsseiten ist
		// #app-content bis zu 66.000 Pixel hoch und liegt IM Roller #content.
		// Ein Mausklick auf eine Beschriftung oder Ueberschrift findet dann
		// kein fokussierbares Ziel, der Fokus wandert auf den Behaelter selbst,
		// und der Browser rollt diesen Riesen ins Bild - gemessen sprang
		// #content.scrollTop von 0 auf 65365. Weil das zwischen mousedown und
		// mouseup passiert, landete der Klick auf dem Behaelter statt auf der
		// Beschriftung: der erste Klick auf eine Schalterzeile ging verloren.
		//
		// Setzen beim Betaetigen des Sprunglinks, wieder wegnehmen beim
		// Verlassen - dazwischen verhaelt sich die Seite wie vorher.
		if (!link.__ocoSprungBereit) {
			link.__ocoSprungBereit = true;
			link.addEventListener('click', function (e) {
				var jetzt = document.getElementById(
					(link.getAttribute('href') || '#').substr(1));
				if (!jetzt) {
					return;
				}
				// Der Sprung wird SELBST ausgefuehrt, die Adresse bleibt
				// unberuehrt.
				//
				// Vorher lief er ueber den Browser, und der schrieb die Marke
				// in die Adresse. Auf Seiten, die den Adressteil hinter der
				// Raute selbst als Route lesen, war das ein Eingriff in fremde
				// Zustaende: im Markt wurde aus /apps/market/ die Adresse
				// /apps/market/#/market-app, also die Route "/market-app", die
				// es dort nicht gibt. Beim naechsten Neuladen - oder ueber ein
				// Lesezeichen - stand rechts nur eine leere weisse Flaeche.
				//
				// Fokus setzen erledigt beides: der Browser rollt das Ziel von
				// selbst ins Bild, und Vorleseprogramme lesen ab dort weiter.
				// Das href bleibt als Rueckfallweg stehen, falls dieses Skript
				// gar nicht laeuft.
				var eigenerTabindex = false;
				if (!jetzt.hasAttribute('tabindex')) {
					jetzt.setAttribute('tabindex', '-1');
					jetzt.__ocoSprungTabindex = true;
					eigenerTabindex = true;
				}
				if (e && typeof e.preventDefault === 'function') {
					e.preventDefault();
				}
				// Ohne preventScroll rollt der Browser den Behaelter selbst ins
				// Bild - bei einem Ziel, das hoeher ist als der Roller
				// (Einstellungsseiten, #app-content im Roller #content), stand
				// die Ansicht danach am Seitenende und Bild-ab bewegte nichts.
				// Stattdessen den Anfang des Ziels in seinen Roller holen, und
				// nur, wenn er nicht schon zu sehen ist.
				jetzt.focus({ preventScroll: true });
				var roller = jetzt.parentElement;
				while (roller && roller !== document.body) {
					var ueberlauf = window.getComputedStyle(roller).overflowY;
					if ((ueberlauf === 'auto' || ueberlauf === 'scroll')
						&& roller.scrollHeight > roller.clientHeight) {
						break;
					}
					roller = roller.parentElement;
				}
				if (roller && roller !== document.body) {
					var abstand = jetzt.getBoundingClientRect().top - roller.getBoundingClientRect().top;
					if (abstand < 0 || abstand >= roller.clientHeight) {
						roller.scrollTop += abstand;
					}
				} else {
					// Rollt das Dokument selbst (ohne eigenen Roller).
					var oben = jetzt.getBoundingClientRect().top;
					if (oben < 0 || oben >= window.innerHeight) {
						window.scrollBy(0, oben);
					}
				}
				if (!eigenerTabindex) {
					return;
				}
				jetzt.addEventListener('blur', function aufraeumen() {
					jetzt.removeEventListener('blur', aufraeumen);
					if (jetzt.__ocoSprungTabindex) {
						jetzt.__ocoSprungTabindex = false;
						jetzt.removeAttribute('tabindex');
					}
				});
			});
		}
	};

	/**
	 * Rollen mit der Tastatur, bevor irgendetwas angeklickt wurde.
	 *
	 * Gemessen auf /apps/files, /apps/market und /settings/personal: nach dem
	 * blossen Seitenaufbau bewegt Bild-ab NICHTS. Der Grund ist die Bauart der
	 * Oberflaeche - gerollt wird nicht das Dokument, sondern ein Behaelter
	 * darin (#content, #app-content-view, #market-app). Der Fokus liegt nach
	 * dem Laden auf <body>, und Bild-ab rollt dann das Dokument, das gar nicht
	 * ueberlaeuft. Fuer Tastaturnutzer ist die Seite damit unerreichbar
	 * (WCAG 2.1.1), bis sie irgendwo hineinklicken.
	 *
	 * Den Fokus beim Laden in den Behaelter zu setzen waere der naheliegende
	 * Weg - er verschiebt aber den Startpunkt der Tabfolge und nimmt damit den
	 * Sprunglink aus dem Weg. Deshalb ein eigener Tastenhandler, der genau
	 * dann greift, wenn NICHTS fokussiert ist: sobald irgendein Bedienelement
	 * den Fokus hat, macht wieder der Browser die Arbeit.
	 */
	OCO.wireScrollKeys = function () {
		if (document.__ocoRollTasten) {
			return;
		}
		document.__ocoRollTasten = true;

		var roller = function () {
			var kandidaten = ['app-content-view', 'market-app', 'app-content', 'content'];
			for (var i = 0; i < kandidaten.length; i++) {
				var k = document.getElementById(kandidaten[i]);
				if (!k || k.scrollHeight <= k.clientHeight + 1) {
					continue;
				}
				var wie = window.getComputedStyle(k).overflowY;
				if (wie === 'auto' || wie === 'scroll') {
					return k;
				}
			}
			return null;
		};

		document.addEventListener('keydown', function (e) {
			if (e.ctrlKey || e.metaKey || e.altKey) {
				return;
			}
			var wo = document.activeElement;
			// Nur solange nichts fokussiert ist. Steht der Fokus irgendwo,
			// gehoert die Taste dem Browser - er weiss dann selbst, welcher
			// Behaelter rollen muss.
			if (wo && wo !== document.body && wo !== document.documentElement) {
				return;
			}
			// Rollt das Dokument selbst, ist alles in Ordnung.
			var doku = document.scrollingElement || document.documentElement;
			if (doku && doku.scrollHeight > doku.clientHeight + 1) {
				return;
			}
			var ziel = roller();
			if (!ziel) {
				return;
			}
			var seite = Math.max(ziel.clientHeight - 40, 40);
			var weite = null;
			switch (e.key) {
			case 'PageDown': weite = seite; break;
			case 'PageUp': weite = -seite; break;
			case 'ArrowDown': weite = 40; break;
			case 'ArrowUp': weite = -40; break;
			case 'Home': weite = -ziel.scrollHeight; break;
			case 'End': weite = ziel.scrollHeight; break;
			case ' ':
			case 'Spacebar': weite = e.shiftKey ? -seite : seite; break;
			default: return;
			}
			e.preventDefault();
			ziel.scrollTop += weite;
		});
	};

	/**
	 * Tastaturbedienung fuer die Aufklappmenues des Kerns.
	 *
	 * Gemessen am 18130, vier Menues durchgetabbt:
	 *
	 *   Neu-Menue        oeffnet, setzt den Fokus auf den ersten Eintrag,
	 *                    Escape schliesst und gibt ihn zurueck - vorbildlich,
	 *                    es bringt das selbst mit (apps/files/js/newfilemenu.js).
	 *   Zeilenmenues des Entwurfs  ebenso (owncloud-online-screens.js).
	 *   Kontomenue       oeffnete, Escape tat nichts, das Menue blieb offen
	 *                    stehen, waehrend der Fokus weitertabbte.
	 *   Aktionsmenue einer Dateizeile  oeffnete, und der Fokus fiel dabei auf
	 *                    den Koerper: die Zeile ist ziehbar, und jquery.ui.mouse
	 *                    ruft in _mouseDown preventDefault - der Anker bekommt
	 *                    beim Mausklick gar keinen Fokus. Danach war weder ein
	 *                    Eintrag angesteuert noch das Menue zu schliessen:
	 *                    Escape blieb wirkungslos. Die Ursache ist inzwischen in
	 *                    apps/files/js/files.js behoben (cancel: a.action);
	 *                    diese Fokusfuehrung bleibt fuer den Tastaturweg.
	 *
	 * Beide fehlenden Faelle haengen an derselben Verwaltung: OC.registerMenu
	 * und OC.showMenu fuehren OC._currentMenu und OC._currentMenuToggle mit und
	 * loesen "afterShow" aus. Ein Zuhoerer je Aufgabe genuegt deshalb fuer alle
	 * Menues, die diesen Weg gehen - auch fuer kuenftige.
	 *
	 * Angefasst wird nur die Fokusfuehrung. Geschlossen wird ueber denselben
	 * OC.hideMenus, den auch der Klick daneben benutzt; kein Ablauf aendert
	 * sich, kein Menueeintrag wird ausgeloest.
	 */
	OCO.wireMenuKeyboard = function () {
		if (document.__ocoMenueTastatur) {
			return;
		}
		document.__ocoMenueTastatur = true;

		// Wohin der Fokus nach dem Schliessen zurueckgehoert.
		var vorher = null;

		/** Die fokussierbaren Eintraege eines Menues, in Reihenfolge. */
		var eintraege = function (menue) {
			return menue.querySelectorAll(
				'a[href], button:not([disabled]), input:not([type=hidden]):not([disabled]), '
				+ 'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
		};

		/** Der Knopf, der zu einem Menue gehoert - so gut er zu finden ist. */
		var ausloeserVon = function (menue) {
			if (window.OC && OC._currentMenuToggle && OC._currentMenuToggle.length) {
				return OC._currentMenuToggle.get(0);
			}
			if (vorher && vorher.isConnected && vorher !== document.body) {
				return vorher;
			}
			// Die Aufklappmenues rufen OC.showMenu(null, ...) und melden keinen
			// Ausloeser. Er steht aber immer in derselben Zeile beziehungsweise
			// demselben Eintrag wie das Menue.
			var umfeld = (menue.closest && menue.closest('tr, li, .oco-user')) || menue.parentElement;
			return umfeld
				? umfeld.querySelector('[aria-haspopup], .menutoggle, .action-menu')
				: null;
		};

		// Beim Oeffnen: den bisherigen Fokus merken und, falls er dabei
		// verlorengegangen ist, in das Menue setzen. Ein Menue ohne Fokus ist
		// mit der Tastatur nicht bedienbar - und ein Fokus auf dem Koerper ist
		// gar keiner: er ist unsichtbar, und ein Vorleseprogramm liest wieder
		// vom Seitenanfang.
		$(document).on('afterShow', function (e) {
			var menue = e.target;
			if (!menue || !window.OC || !OC._currentMenu || OC._currentMenu.get(0) !== menue) {
				return;
			}
			var wo = document.activeElement;
			vorher = (wo && wo !== document.body && wo !== document.documentElement) ? wo : null;
			// Der Auslöser sagt an, dass er ein Menü öffnet und ob es offen ist.
			var ausloeser = ausloeserVon(menue);
			if (ausloeser && !menue.contains(ausloeser)) {
				if (!ausloeser.hasAttribute('aria-haspopup')) {
					ausloeser.setAttribute('aria-haspopup', 'menu');
				}
				ausloeser.setAttribute('aria-expanded', 'true');
				menue.__ocoAusloeser = ausloeser;
			}
			// Erst im naechsten Zug pruefen: die App baut die Zeile im selben
			// Durchlauf noch um, der Fokus faellt danach.
			window.setTimeout(function () {
				if (!OC._currentMenu || OC._currentMenu.get(0) !== menue) {
					return;
				}
				var jetzt = document.activeElement;
				// Der Fokus auf dem Auslöser zählt wie keiner: wer das Menü
				// mit Enter oder Leertaste öffnet, landet im ersten Eintrag.
				if (jetzt && jetzt !== document.body && jetzt !== document.documentElement
					&& jetzt !== menue.__ocoAusloeser) {
					return;
				}
				var liste = eintraege(menue);
				if (liste.length) {
					liste[0].focus();
				}
			}, 0);
		});

		$(document).on('afterHide', function (e) {
			var ausloeser = e.target && e.target.__ocoAusloeser;
			if (ausloeser) {
				ausloeser.setAttribute('aria-expanded', 'false');
				e.target.__ocoAusloeser = null;
			}
		});

		/**
		 * Schliesst das offene Menue und stellt den Fokus auf seinen Knopf.
		 *
		 * @param {Element} menue das offene Menue
		 * @param {Element|null} ziel der Knopf, so gut er zu finden war
		 */
		var schliessenUndZurueck = function (menue, ziel) {
			// Das Umfeld VOR dem Schliessen merken: das Menue selbst wird beim
			// Schliessen aus dem Dokument genommen, die Zeile bleibt.
			var umfeld = (menue.closest && menue.closest('tr, li, .oco-user')) || menue.parentElement;
			OC.hideMenus();
			// OC.hideMenus blendet aus (slideUp). Waehrend der Blende steht das
			// Menue noch im Bild UND in der Tabulatorkette: gemessen sprang der
			// naechste Tabulator wieder in das gerade geschlossene Kontomenue
			// zurueck. stop(true, true) springt an das Ende der Blende, ohne
			// den Abschlussweg von hideMenus zu ueberspringen.
			$(menue).stop(true, true).hide();
			var setzen = function () {
				var z = ziel;
				// Die Dateien-App baut die Aktionsspalte beim Schliessen neu
				// auf. Der Knopf von eben ist dann ein anderer Knoten - deshalb
				// wird er im Umfeld neu gesucht, statt einen Zeiger zu halten.
				if ((!z || !z.isConnected) && umfeld && umfeld.isConnected) {
					z = umfeld.querySelector('[aria-haspopup], .menutoggle, .action-menu');
				}
				if (z && z.isConnected && typeof z.focus === 'function') {
					z.focus();
				}
			};
			setzen();
			// Und noch einmal, falls die App ihren Umbau erst danach macht -
			// gemessen: ohne diesen zweiten Anlauf landet der Fokus im
			// Aktionsmenue einer Dateizeile auf dem Koerper. NUR dann: liegt
			// der Fokus inzwischen irgendwo anders, hat der Nutzer ihn dorthin
			// gesetzt (ein weiterer Tabulator), und ihn zurueckzuholen waere
			// eine Fokusfalle - genau das war beim ersten Versuch der Fall.
			window.setTimeout(function () {
				var jetzt = document.activeElement;
				if (!jetzt || jetzt === document.body || jetzt === document.documentElement) {
					setzen();
				}
			}, 0);
			vorher = null;
		};

		// Tabulator ueber die Kante hinaus: Menue zu, Fokus zurueck auf den
		// Knopf. Gemessen: das Neu-Menue haengt am Dokumentende (am <body>),
		// ein Tabulator hinter dem letzten Eintrag verliess deshalb die Seite -
		// und das Menue blieb dabei offen stehen. Kontomenue und Zeilenmenue
		// blieben ebenso offen, waehrend der Fokus weiterwanderte.
		document.addEventListener('keydown', function (e) {
			if (e.key !== 'Tab' && e.keyCode !== 9) {
				return;
			}
			if (!window.OC || !OC._currentMenu || !OC._currentMenu.length) {
				return;
			}
			var menue = OC._currentMenu.get(0);
			if (!menue || !menue.isConnected || getComputedStyle(menue).display === 'none') {
				return;
			}
			var wo = document.activeElement;
			if (!menue.contains(wo)) {
				return;
			}
			var liste = eintraege(menue);
			if (!liste.length) {
				return;
			}
			var amRand = e.shiftKey
				? wo === liste[0]
				: wo === liste[liste.length - 1];
			if (!amRand) {
				return;
			}
			e.preventDefault();
			schliessenUndZurueck(menue, ausloeserVon(menue));
		});

		// Pfeiltasten, Pos1 und Ende wandern durch die Einträge - wie in den
		// Menüs auf Start (dashboard.js). Die Menüs tragen role="menu", und
		// diese Rolle verspricht genau das. Ein Textfeld im Menü (Name des
		// neuen Ordners) behält seine Tasten.
		document.addEventListener('keydown', function (e) {
			var weg = { ArrowDown: 1, ArrowUp: -1, Home: 'anfang', End: 'ende' }[e.key];
			if (!weg || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) {
				return;
			}
			if (!window.OC || !OC._currentMenu || !OC._currentMenu.length) {
				return;
			}
			var menue = OC._currentMenu.get(0);
			var wo = document.activeElement;
			if (!menue || !menue.isConnected || !menue.contains(wo)
				|| getComputedStyle(menue).display === 'none') {
				return;
			}
			if (wo.tagName === 'TEXTAREA' || wo.tagName === 'SELECT'
				|| (wo.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|reset)$/i.test(wo.type || ''))) {
				return;
			}
			var liste = Array.prototype.filter.call(eintraege(menue), function (x) {
				return x.getClientRects().length > 0;
			});
			if (!liste.length) {
				return;
			}
			e.preventDefault();
			var i = liste.indexOf(wo);
			var ziel;
			if (weg === 'anfang') {
				ziel = 0;
			} else if (weg === 'ende') {
				ziel = liste.length - 1;
			} else if (i < 0) {
				ziel = weg === 1 ? 0 : liste.length - 1;
			} else {
				ziel = (i + weg + liste.length) % liste.length;
			}
			liste[ziel].focus();
		});

		document.addEventListener('keydown', function (e) {
			if (e.key !== 'Escape' && e.keyCode !== 27) {
				return;
			}
			if (!window.OC || !OC._currentMenu || !OC._currentMenu.length) {
				return;
			}
			var menue = OC._currentMenu.get(0);
			// Steht das Menue wirklich offen? OC._currentMenu bleibt gesetzt,
			// wenn eine App ihr Menue an OC.hideMenus vorbei versteckt. Ohne
			// diese Frage schluckte der Zuhoerer den ersten Escape danach -
			// und damit zum Beispiel das Aufheben der Dateiauswahl.
			if (!menue || !menue.isConnected || getComputedStyle(menue).display === 'none') {
				return;
			}
			var wo = document.activeElement;
			var ziel = ausloeserVon(menue);
			// Nur zustaendig, solange der Fokus im Menue, auf seinem Knopf oder
			// im Nichts steht. Steht er woanders, gehoert Escape jemand anderem -
			// etwa einem Dialog darueber.
			var meins = menue.contains(wo) || wo === ziel
				|| wo === document.body || wo === document.documentElement;
			if (!meins) {
				return;
			}
			schliessenUndZurueck(menue, ziel);
			e.preventDefault();
			// Escape hat hier genau eine Bedeutung: das Menue zu. Ohne diese
			// Zeile hebt der Zuhoerer in owncloud-online-screens.js im selben
			// Tastendruck zusaetzlich die Dateiauswahl auf - zwei Wirkungen auf
			// einen Druck, von denen der Nutzer nur eine wollte.
			e.stopImmediatePropagation();
		});
	};

	/**
	 * Was den Fokus traegt, muss ganz im Bild stehen.
	 *
	 * Gemessen in der Benutzerverwaltung mit eingeschalteter Spalte "Quota":
	 * die Tabelle ist breiter als der Inhaltsbereich, und beim Tabulator auf das
	 * Quota-Feld standen 83 seiner 108 Pixel rechts ausserhalb des Fensters -
	 * mitsamt dem Fokusrahmen. Der Browser rollt beim Fokussieren nur nach, wenn
	 * ein Element GAR NICHT im Bild ist; ein halb sichtbares laesst er stehen.
	 * Fuer WCAG 2.4.7 zaehlt aber der ganze Rahmen, nicht ein Stueck davon.
	 *
	 * Deshalb hier das Mindeste: steht der fokussierte Kasten teilweise
	 * ausserhalb, wird um genau so viel nachgerollt, dass er hineinpasst
	 * ('nearest' rollt nicht weiter als noetig). Wer ohnehin ganz im Bild steht,
	 * wird nicht angefasst - sonst wanderten Listen bei jedem Tabulator.
	 */
	OCO.keepFocusInView = function () {
		if (document.__ocoFokusImBild) {
			return;
		}
		document.__ocoFokusImBild = true;
		document.addEventListener('focusin', function (e) {
			var el = e.target;
			if (!el || el === document.body || el === document.documentElement
				|| typeof el.getBoundingClientRect !== 'function') {
				return;
			}
			var r = el.getBoundingClientRect();
			if (!r.width || !r.height) {
				return;
			}
			// Der Rahmen liegt aussen: sein Platz zaehlt mit.
			var luft = 4;
			var ganzDraussen = r.right <= 0 || r.bottom <= 0
				|| r.left >= window.innerWidth || r.top >= window.innerHeight;
			if (ganzDraussen) {
				// Das erledigt der Browser von selbst.
				return;
			}
			var passt = r.left >= luft && r.top >= luft
				&& r.right <= window.innerWidth - luft
				&& r.bottom <= window.innerHeight - luft;
			if (passt || typeof el.scrollIntoView !== 'function') {
				return;
			}
			try {
				el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
			} catch (fehler) {
				// Aeltere Browser kennen die Feineinstellung nicht; dann lieber
				// gar nicht rollen als an eine falsche Stelle.
				return;
			}
			// 'nearest' legt die Kante des Elements buendig auf die Kante des
			// Rollbereichs - null Luft. Gemessen in der Apps-Verwaltung: der
			// Knopf stand danach mit seiner Unterkante genau auf der
			// Fensterkante, und der Rahmen darunter war weg. Deshalb wird der
			// Rest von Hand nachgeschoben.
			var rest = el.getBoundingClientRect();
			var fehltU = rest.bottom - (window.innerHeight - luft);
			var fehltO = luft - rest.top;
			var fehltR = rest.right - (window.innerWidth - luft);
			var fehltL = luft - rest.left;
			var roller = el.parentElement;
			while (roller && roller !== document.documentElement) {
				var rs = getComputedStyle(roller);
				var rolltY = /auto|scroll/.test(rs.overflowY)
					&& roller.scrollHeight > roller.clientHeight + 1;
				var rolltX = /auto|scroll/.test(rs.overflowX)
					&& roller.scrollWidth > roller.clientWidth + 1;
				if (rolltY && fehltU > 0) {
					roller.scrollTop += fehltU;
					break;
				}
				if (rolltY && fehltO > 0) {
					roller.scrollTop -= fehltO;
					break;
				}
				if (rolltX && fehltR > 0) {
					roller.scrollLeft += fehltR;
					break;
				}
				if (rolltX && fehltL > 0) {
					roller.scrollLeft -= fehltL;
					break;
				}
				roller = roller.parentElement;
			}
		});
	};

	/**
	 * Baendigt die Blasen von Bootstrap-Tooltip 3.4.1.
	 *
	 * Zwei Maengel, beide gemessen: die Blase verschwindet, sobald der Zeiger
	 * das ausloesende Element verlaesst - auch wenn er in die Blase hinein
	 * faehrt (WCAG 1.4.13 "hoverable"); und keine Taste schliesst sie
	 * ("dismissible"). Beides wird hier zentral nachgeruestet, ohne einen
	 * einzigen Aufrufer anzufassen: DEFAULTS wirkt auf alle spaeter erzeugten
	 * Instanzen, auch auf die delegierten der Dateiliste.
	 */
	OCO.tameTooltips = function () {
		if (!$.fn.tooltip || !$.fn.tooltip.Constructor || document.__ocoTooltips) {
			return;
		}
		document.__ocoTooltips = true;
		$.fn.tooltip.Constructor.DEFAULTS.delay = { show: 0, hide: 200 };

		// Die Blase traegt ihre Instanz als data 'bs.tooltip' - darueber laesst
		// sich der Schliess-Zeitgeber anhalten, solange der Zeiger darin steht.
		$(document)
			.on('mouseenter', '.tooltip', function () {
				var inst = $(this).data('bs.tooltip');
				if (inst) {
					clearTimeout(inst.timeout);
					inst.hoverState = 'in';
				}
			})
			.on('mouseleave', '.tooltip', function () {
				var inst = $(this).data('bs.tooltip');
				if (inst) {
					inst.hoverState = 'out';
					inst.leave(inst);
				}
			});

		// Fangphase: der Menue-Escape weiter unten und die Dialoge duerfen den
		// Tastendruck vorher schlucken. Ist keine Blase offen, geschieht nichts.
		document.addEventListener('keydown', function (e) {
			if (e.key !== 'Escape' && e.keyCode !== 27) {
				return;
			}
			$('.tooltip.in').each(function () {
				var inst = $(this).data('bs.tooltip');
				if (inst) {
					inst.inState = { click: false, hover: false, focus: false };
					inst.hide();
				}
			});
		}, true);
	};

	/**
	 * Sagt an, welche Verweise ein neues Fenster oeffnen (WCAG 3.2.2).
	 *
	 * Eine Quelle, eine Uebersetzung - das deckt auch die Verweise, die erst
	 * zur Laufzeit entstehen (Handlebars, Systempruefung, Markt) und die, die
	 * mitten in einem uebersetzten Satz stehen. Ein nacktes Pfeilzeichen im
	 * Text wird dabei zum Schmuck erklaert: vorgelesen ergibt es nichts.
	 */
	OCO.markNewWindowLinks = function (wurzel) {
		var hinweis = t('core', '(opens in a new window)');
		var links = (wurzel || document).querySelectorAll('a[target="_blank"]:not([data-oco-nw])');
		for (var i = 0; i < links.length; i++) {
			var a = links[i];
			a.setAttribute('data-oco-nw', '1');
			for (var k = a.childNodes.length - 1; k >= 0; k--) {
				var kn = a.childNodes[k];
				if (kn.nodeType === 3 && kn.nodeValue.indexOf('↗') !== -1) {
					var schmuck = document.createElement('span');
					schmuck.setAttribute('aria-hidden', 'true');
					schmuck.textContent = ' ↗';
					kn.nodeValue = kn.nodeValue.replace(/\s*↗\s*/g, '');
					a.insertBefore(schmuck, kn.nextSibling);
				}
			}
			var label = a.getAttribute('aria-label');
			if (label) {
				a.setAttribute('aria-label', label + ' ' + hinweis);
			} else {
				var zusatz = document.createElement('span');
				zusatz.className = 'hidden-visually';
				zusatz.textContent = ' ' + hinweis;
				a.appendChild(zusatz);
			}
		}
	};

	/**
	 * Leertaste fuer Anker, die Knoepfe sind (role="button").
	 *
	 * Ein <a href="#"> hoert nur auf die Eingabetaste. Wo der Anker sich als
	 * Knopf ausgibt, erwartet die Tastaturbedienung auch die Leertaste
	 * (WCAG 2.1.1). Ein Handler fuer alle; wer eine eigene Behandlung
	 * mitbringt, traegt data-oco-taste und bleibt unangetastet.
	 *
	 * DER ANGRIFF - genauer: die Bauart, die ihn moeglich macht. Die erste
	 * Fassung suchte mit e.target.closest('a[role="button"]') nach OBEN. Damit
	 * wurde jeder Anker, der irgendein Bedienelement umschliesst, zu einer
	 * verdeckten Ausloeseflaeche: Wer in ein Feld INNERHALB des Ankers tippt,
	 * dessen Leertaste wurde abgefangen und stattdessen der Anker geklickt.
	 * Am laufenden System belegt am Neu-Menue der Dateien
	 * (apps/files/js/newfilemenu.js:27 setzt role="button", :185 haengt das
	 * Namensformular mit $target.append($form) in genau diesen Anker): "mein"
	 * + Leertaste + "ordner" ergab "meinordner" - Ordnernamen mit Leerzeichen
	 * waren nicht mehr anlegbar. Dasselbe traf die beiden Knoepfe desselben
	 * Formulars ("Abbrechen"/"Anlegen"): Leertaste darauf haette das Menue
	 * bedient statt des Knopfes. Sicherheitlich zaehlt der allgemeine Fall:
	 * eine spaeter hinzugefuegte - auch fremde - Erweiterung, die ein Kaestchen
	 * oder einen Knopf in einen solchen Anker legt, loest mit der Leertaste
	 * still die Ankeraktion aus statt der erwarteten.
	 *
	 * DIE GEGENMASSNAHME: nicht mehr nach oben suchen. Ein keydown trifft
	 * immer das Element mit dem Fokus, und den Fokus bekommt der Anker selbst -
	 * fuer den gewollten Fall reicht also der Vergleich mit dem Ziel. Alles,
	 * was eigenen Fokus hat und deshalb hier ankommen kann - Eingabefeld,
	 * Textbereich, Auswahl, Knopf, bearbeitbarer Bereich -, bringt eine eigene
	 * Bedeutung der Leertaste mit und bleibt damit von selbst unangetastet,
	 * ohne dass eine Liste solcher Elemente gepflegt werden muesste. Eine
	 * Liste waere die naechste Luecke: Sie ist genau so lange vollstaendig,
	 * bis jemand ein Element einbaut, das nicht darauf steht.
	 */
	/**
	 * Meldungsfelder als Live-Region ausweisen.
	 *
	 * Die Einstellungsseiten quittieren fast jede Aenderung mit einem
	 * <span class="msg">: "Gespeichert", "Fehlgeschlagen", "9 Nutzer geladen".
	 * Sichtbar erscheint der Text sofort - eine Sprachausgabe erfaehrt davon
	 * nichts, weil das Feld weder role="status" noch aria-live traegt. Gemessen
	 * am 09.09.2026 auf fuenf Seiten (Aktivitaet, Office, OnlyOffice,
	 * Zwei-Faktor, Sicherheit); betroffen sind Kern und Apps gleichermassen.
	 *
	 * Nachgeruestet wird zur Laufzeit und nur, wo nichts gesetzt ist - so
	 * braucht keine der Apps eine eigene Aenderung, und wer es selbst richtig
	 * macht, bleibt unberuehrt. Neue Felder erwischt der Beobachter.
	 */
	OCO.markStatusMessages = function (wurzel) {
		var bereich = wurzel || document;
		var felder = bereich.querySelectorAll('.msg, .oco-status-msg');
		Array.prototype.forEach.call(felder, function (feld) {
			if (feld.getAttribute('role') || feld.getAttribute('aria-live')) {
				return;
			}
			feld.setAttribute('role', 'status');
			feld.setAttribute('aria-live', 'polite');
		});
	};

	OCO.wireButtonAnchors = function () {
		if (document.__ocoAnkerTaste) {
			return;
		}
		document.__ocoAnkerTaste = true;
		document.addEventListener('keydown', function (e) {
			if (e.key !== ' ' && e.key !== 'Spacebar') {
				return;
			}
			var a = e.target;
			if (!a || a.nodeType !== 1 || typeof a.matches !== 'function') {
				return;
			}
			if (!a.matches('a[role="button"], a[role="menuitem"]') || a.hasAttribute('data-oco-taste')) {
				return;
			}
			// Hat das Element die Taste schon selbst behandelt, bleibt es bei
			// einem Klick (announcementcenter öffnete sonst zwei Rückfragen);
			// eine gehaltene Taste klickt nicht fortlaufend.
			if (e.defaultPrevented) {
				return;
			}
			e.preventDefault();
			if (e.repeat) {
				return;
			}
			a.click();
		});
	};

	/**
	 * Führt dieser Verweis auf eine andere Seite derselben Herkunft, und zwar
	 * im selben Fenster und nicht als Download?
	 *
	 * Downloads erkennt man nur an der Adresse: die Antwort entscheidet
	 * erst der Server (Content-Disposition), und dann bleibt die Seite
	 * stehen. Deshalb die bekannten Download-Wege des Kerns - WebDAV
	 * (remote.php, public.php), /download der Linkseite und der Ordner,
	 * ajax/download.php. Was durchrutscht, fängt die Notbremse in
	 * OCO.seitenwechselAnzeigen.
	 *
	 * @param {HTMLAnchorElement} a Verweis
	 * @returns {boolean}
	 */
	OCO.istSeitenwechsel = function (a) {
		var ziel = (a.getAttribute('target') || '').toLowerCase();
		if (ziel !== '' && ziel !== '_self') {
			return false;
		}
		if (a.hasAttribute('download')) {
			return false;
		}
		var url;
		try {
			url = new URL(a.href, window.location.href);
		} catch (e) {
			return false;
		}
		if (url.protocol !== 'http:' && url.protocol !== 'https:') {
			return false;
		}
		if (url.origin !== window.location.origin) {
			return false;
		}
		// Dieselbe Seite (auch nur ein anderer Anker, href="#"): kein Wechsel.
		if (url.pathname === window.location.pathname && url.search === window.location.search) {
			return false;
		}
		if (/\/(remote|public)\.php\//.test(url.pathname)
			|| /\/download(\/|$)/.test(url.pathname)
			|| /\/ajax\/download\.php$/.test(url.pathname)) {
			return false;
		}
		return true;
	};

	/**
	 * Rückmeldung beim Seitenwechsel: ein dünner Balken am oberen Rand
	 * (owncloud-online-shell.css, .oco-seitenwechsel), wenn ein Verweis auf
	 * eine andere Seite länger als 150 ms braucht.
	 *
	 * Gemessen vorher (rdx, 1440 Pixel, Drücken bis zur ersten sichtbaren
	 * Änderung): „Alle Dateien“ von Start rund 310 ms (kalt über eine
	 * Sekunde), Zeilen und Karten auf Start rund 340 ms - die Seite stand so
	 * lange unverändert da. Den
	 * Moment des Drückens zeigen die :active-Regeln der Blätter; dieser
	 * Balken zeigt das Warten danach.
	 *
	 * Nur echte Seitenwechsel: kein Balken mit Strg, Umschalt, Alt oder Meta
	 * (neuer Reiter, neues Fenster, Download), nicht für target="_blank",
	 * download-Verweise, fremde Herkünfte und Downloads (OCO.istSeitenwechsel)
	 * und nicht, wenn die Seite den Klick selbst übernimmt (preventDefault -
	 * Ordner, Brotkrumen und Ansichten der Dateien-App wechseln ohne
	 * Neuladen und zeigen ihr eigenes Laden). Geprüft wird das nach dem
	 * Klick, wenn alle Zuhörer gelaufen sind - auch die, die nach diesem
	 * hier angemeldet wurden.
	 *
	 * Bleibt die Seite trotzdem stehen (Download über eine unbekannte
	 * Adresse, Rückfrage vor dem Verlassen abgelehnt), nimmt die Notbremse
	 * den Balken nach 15 Sekunden weg; beim Zurückkehren über den Verlauf
	 * (bfcache) sofort.
	 */
	OCO.seitenwechselAnzeigen = function () {
		if (document.__ocoSeitenwechsel) {
			return;
		}
		document.__ocoSeitenwechsel = true;
		var balken = null;
		var verzoegerung = null;
		var notbremse = null;

		var aus = function () {
			window.clearTimeout(verzoegerung);
			window.clearTimeout(notbremse);
			verzoegerung = null;
			notbremse = null;
			if (balken) {
				balken.classList.remove('oco-seitenwechsel--an');
			}
		};
		var an = function () {
			if (!balken) {
				balken = document.createElement('div');
				balken.className = 'oco-seitenwechsel';
				balken.setAttribute('aria-hidden', 'true');
				document.body.appendChild(balken);
				// Erst den Ausgangszustand zeichnen lassen, sonst beginnt
				// die Animation nicht bei null.
				void balken.offsetWidth;
			}
			balken.classList.add('oco-seitenwechsel--an');
			notbremse = window.setTimeout(aus, 15000);
		};

		document.addEventListener('click', function (e) {
			if (e.button !== 0 || e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) {
				return;
			}
			var a = e.target && typeof e.target.closest === 'function' ? e.target.closest('a[href]') : null;
			if (!a || !OCO.istSeitenwechsel(a)) {
				return;
			}
			window.setTimeout(function () {
				if (e.defaultPrevented) {
					return;
				}
				aus();
				verzoegerung = window.setTimeout(an, 150);
			}, 0);
		// Einfangphase: auch Klicks, deren Weitergabe ein Zuhörer unterwegs
		// anhält, wechseln die Seite - die Entscheidung fällt ohnehin erst
		// nach dem Klick (defaultPrevented).
		}, true);
		window.addEventListener('pageshow', function (e) {
			if (e.persisted) {
				aus();
			}
		});
		window.addEventListener('popstate', aus);
		window.addEventListener('hashchange', aus);
	};

	/**
	 * Gedrückt auf Touch: sofort beim Aufsetzen des Fingers.
	 *
	 * Mit der Maus zeigt :active den Druck im selben Bild (gemessen 15 bis 20
	 * ms). Beim Tippen setzt der Browser :active erst, wenn er sicher ist,
	 * dass nicht gerollt wird - gemessen erschien die erste Änderung 120 ms
	 * nach dem Aufsetzen, also erst nach dem Loslassen. pointerdown kommt
	 * sofort; die Klasse .oco-gedrueckt trägt in den Blättern dasselbe
	 * Aussehen wie :active. Beginnt ein Rollen, meldet der Browser
	 * pointercancel, und die Klasse geht wieder.
	 *
	 * Ordnerzeilen: nur die Namenszelle, nicht Stern, Kästchen, Aktionen
	 * oder das Umbenennen-Feld (dieselben Ausnahmen wie im Blatt).
	 */
	var GEDRUECKT_ZIELE = '#oco-upload-button, #oco-sidebar #apps li > a, #oco-fileviews li > a, '
		+ '.oco-appnav-slot #app-navigation li > a, .oco-nav-gruppe li > a, .oco-tabbar a, a.oco-crumb, '
		+ '.oco-dash-card, .oco-dash-chip, .oco-card-link, .oco-row-link';
	OCO.gedruecktBeiTouch = function () {
		if (document.__ocoGedrueckt || typeof window.PointerEvent !== 'function') {
			return;
		}
		document.__ocoGedrueckt = true;
		var aktuell = null;
		var loesen = function () {
			if (aktuell) {
				aktuell.classList.remove('oco-gedrueckt');
				aktuell = null;
			}
		};
		document.addEventListener('pointerdown', function (e) {
			if (e.pointerType !== 'touch' && e.pointerType !== 'pen') {
				return;
			}
			loesen();
			var ziel = e.target && typeof e.target.closest === 'function' ? e.target : null;
			if (!ziel) {
				return;
			}
			var element = ziel.closest(GEDRUECKT_ZIELE);
			if (!element) {
				var zelle = ziel.closest('#filestable tbody td.filename');
				var zeile = zelle ? zelle.closest('tr[data-type="dir"]') : null;
				if (zeile && !ziel.closest('label, input, .action, form')
					&& !zelle.querySelector('a.name.disable-click')) {
					element = zeile;
				}
			}
			if (element) {
				element.classList.add('oco-gedrueckt');
				aktuell = element;
			}
		}, { capture: true, passive: true });
		['pointerup', 'pointercancel', 'pointerleave', 'dragstart'].forEach(function (art) {
			document.addEventListener(art, loesen, { capture: true, passive: true });
		});
		window.addEventListener('pagehide', loesen);
		window.addEventListener('scroll', loesen, { capture: true, passive: true });
	};

	/**
	 * Mehrfachklick-Schutz: der zweite Klick eines Doppelklicks löst nichts
	 * Fremdes aus und nichts doppelt.
	 *
	 * Wer vom Explorer kommt, öffnet mit Doppelklick. Hier öffnet schon der
	 * erste Klick; der zweite traf, was inzwischen unter dem Zeiger lag.
	 * Gemessen am 02.12.2026 (1366 Pixel, Maus): Doppelklick auf einen Ordner
	 * öffnete den Ordner und danach die Datei, die in der neuen Liste an
	 * derselben Stelle stand (Editor); Doppelklick neben den Ordnernamen
	 * öffnete zusätzlich die Detailleiste einer fremden Datei; Doppelklick
	 * auf „Neu“ und auf das Benutzermenü öffnete das Menü und schloss es
	 * wieder - für den, der so klickt, sah das aus wie ein nicht
	 * angenommener Klick.
	 *
	 * Der Browser zählt die Klicks einer Folge selbst (event.detail, nach
	 * Doppelklickzeit und -abstand des Systems) - unabhängig davon, was
	 * gerade unter dem Zeiger liegt. Für Folgeklicks gilt:
	 *
	 *   1. Liegt jetzt etwas anderes unter dem Zeiger als beim Klick davor
	 *      (neue Liste, aufgeklapptes Menü, Überlagerung), verfällt der
	 *      Klick. Ausnahmen: ein Textfeld - dort setzt er nur die Marke -
	 *      und ein Bedienelement, das nur neu gezeichnet wurde und dasselbe
	 *      ist wie vorher (der Pfeil „nächster Monat“ im Datumswähler
	 *      entsteht bei jedem Klick neu; zweimal schnell geklickt heißt
	 *      dort zwei Monate weiter).
	 *   2. Auf Umschaltern (aria-expanded, aria-haspopup, aria-pressed,
	 *      Menüknöpfe, Sortierköpfe) verfällt der zweite Klick: zweimal
	 *      umschalten hebt sich auf.
	 *   3. Auf dem Namen einer Datei oder eines Ordners und auf Verweisen,
	 *      die die Seite wechseln, ein Fenster öffnen oder etwas
	 *      herunterladen, verfällt der zweite Klick: sonst liefe dieselbe
	 *      Aktion zweimal.
	 *
	 * Niemand klickt ins Leere: Verglichen wird immer mit dem Klick davor,
	 * auch wenn der verfallen ist - wer nach einem verfallenen Klick noch
	 * einmal auf dasselbe klickt, kommt durch. Regel 2 und 3 treffen nur
	 * den zweiten Klick einer Folge, den des Doppelklicks; ein dritter
	 * schneller Klick ist Absicht.
	 *
	 * Alles andere bleibt, wie es ist: Eingabefelder (Doppelklick markiert
	 * ein Wort), Kästchen und Beschriftungen, Knöpfe zum Blättern oder
	 * Zählen. dblclick-Zuhörer bekommen ihr Ereignis weiterhin, Tastatur und
	 * per Skript ausgelöste Klicks (detail 0) sind nicht betroffen.
	 *
	 * Hängt am Fenster in der Einfangphase: vor allen Zuhörern der Seite,
	 * gleich in welcher Reihenfolge sie angemeldet wurden.
	 */
	var MEHRFACH_UMSCHALTER = '[aria-expanded], [aria-haspopup], [aria-pressed], .menutoggle, #expand, '
		+ '#oco-upload-button, .action-menu, .oco-row-menu, summary, '
		+ '#filestable thead .columntitle, #filestable thead .sort';
	var MEHRFACH_TEXTFELD = 'textarea, select, [contenteditable=""], [contenteditable="true"], .ace_editor, .CodeMirror, '
		+ 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="image"])';
	var MEHRFACH_EIGEN = 'input, textarea, select, option, label, [contenteditable=""], [contenteditable="true"], '
		+ '.ace_editor, .CodeMirror';
	/**
	 * Woran man ein Bedienelement wiedererkennt, auch wenn es neu gezeichnet
	 * wurde: Art, Kennung, Klassen, Name und Text des nächsten Bedienelements
	 * um das Ziel.
	 *
	 * @param {Element} el Ziel eines Klicks
	 * @returns {string}
	 */
	OCO.mehrfachklickKennung = function (el) {
		var b = el.closest('a, button, [role="button"], [role="menuitem"], input, label, li, td, th') || el;
		return [
			b.tagName,
			b.id || '',
			typeof b.className === 'string' ? b.className : '',
			b.getAttribute('title') || b.getAttribute('aria-label') || '',
			(b.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60)
		].join('|');
	};
	/**
	 * @param {Element} ziel Ziel des Folgeklicks
	 * @param {Element|null} vorigesZiel Ziel des Klicks davor
	 * @param {string} vorigeKennung dessen Kennung, bei jenem Klick gelesen
	 * @param {number} zahl wievielter Klick der Folge (event.detail)
	 * @returns {boolean} true, wenn der Folgeklick verfällt
	 */
	OCO.mehrfachklickVerfaellt = function (ziel, vorigesZiel, vorigeKennung, zahl) {
		if (vorigesZiel && (!vorigesZiel.isConnected
			|| !(vorigesZiel === ziel || vorigesZiel.contains(ziel) || ziel.contains(vorigesZiel)))
			&& vorigeKennung !== OCO.mehrfachklickKennung(ziel)) {
			return !ziel.closest(MEHRFACH_TEXTFELD);
		}
		if (zahl !== 2) {
			return false;
		}
		// Das Symbol einer Zeile steckt in der Beschriftung des Kästchens,
		// öffnet aber wie der Name (filelist.js, _onClickThumbnail).
		if (ziel.closest('#fileList td.filename .thumbnail')) {
			return true;
		}
		if (ziel.closest(MEHRFACH_EIGEN)) {
			return false;
		}
		if (ziel.closest(MEHRFACH_UMSCHALTER)) {
			return true;
		}
		if (ziel.closest('#fileList td.filename')) {
			return true;
		}
		var a = ziel.closest('a[href]');
		if (!a) {
			return false;
		}
		var fenster = (a.getAttribute('target') || '').toLowerCase();
		return OCO.istSeitenwechsel(a) || a.hasAttribute('download') || (fenster !== '' && fenster !== '_self')
			|| /\/(remote|public)\.php\/|\/download(\/|$)|\/ajax\/download\.php$/.test(a.pathname || '');
	};
	OCO.mehrfachklickSchutz = function () {
		if (window.__ocoMehrfachklick) {
			return;
		}
		window.__ocoMehrfachklick = true;
		var vorigesZiel = null;
		var vorigeKennung = '';
		window.addEventListener('click', function (e) {
			if (!e.isTrusted || e.button !== 0) {
				return;
			}
			var ziel = e.target && typeof e.target.closest === 'function' ? e.target : null;
			if (!ziel) {
				return;
			}
			// Die Kennung jetzt lesen: nach dem Klick kann das Element schon
			// fort sein. detail 0 ist die Tastatur - sie gehört zu keiner Folge.
			var kennung = OCO.mehrfachklickKennung(ziel);
			var verfaellt = e.detail >= 2 && OCO.mehrfachklickVerfaellt(ziel, vorigesZiel, vorigeKennung, e.detail);
			vorigesZiel = e.detail >= 1 ? ziel : null;
			vorigeKennung = e.detail >= 1 ? kennung : '';
			if (verfaellt) {
				e.preventDefault();
				e.stopImmediatePropagation();
			}
		}, true);
	};
	// Sofort, nicht erst mit der Seite: gilt auch dort, wo die Schale nicht
	// steht (Linkseiten, Anmeldung), und schon während die Seite lädt.
	OCO.mehrfachklickSchutz();

	/**
	 * Holt einen Eintrag der Seitenleiste in ihren sichtbaren Teil.
	 *
	 * Reicht die Höhe nicht (niedriges Fenster, aufgeklapptes „Menü“), rollt
	 * die Leiste, und ihr Fuß (Speicher, Konto) liegt über den letzten
	 * Einträgen. Gemessen am 02.12.2026 bei 1366 × 768: in der Galerie lag
	 * der aktive Eintrag „Galerie“ ganz unter dem Fuß - man sah nicht, wo
	 * man war -, und wer „Menü“ aufklappte, sah danach nichts, weil die
	 * Einträge unter dem Fuß erschienen. scroll-padding-bottom der Leiste
	 * (shell.css) hält dabei den Fuß frei.
	 *
	 * @param {Element} [eintrag] ohne Angabe der aktive Eintrag
	 */
	OCO.eintragZeigen = function (eintrag) {
		var leiste = document.getElementById('oco-sidebar');
		if (!leiste) {
			return;
		}
		eintrag = eintrag || leiste.querySelector('li > a.active, li.active > a');
		if (!eintrag || typeof eintrag.scrollIntoView !== 'function'
			|| leiste.scrollHeight <= leiste.clientHeight + 1) {
			return;
		}
		eintrag.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	};

	/**
	 * Kante über dem Fuß der Seitenleiste (Speicher, Konto), solange unter
	 * ihm noch Einträge liegen.
	 *
	 * Der Fuß klebt am unteren Rand; ist die Leiste höher als das Fenster
	 * (768 bis 1080 Pixel Höhe, aufgeklapptes „Menü“), rollen die letzten
	 * Einträge unter ihm durch - gemessen lag er im Ruhezustand über „Menü“
	 * und den letzten Apps (Befund L4). Die Kante sagt, dass dort noch etwas
	 * kommt; am Ende der Leiste verschwindet sie.
	 */
	OCO.sidebarFussKante = function () {
		var leiste = document.getElementById('oco-sidebar');
		var fuss = leiste ? leiste.querySelector('.oco-sidebar-foot') : null;
		if (!fuss || leiste.__ocoFussKante) {
			return;
		}
		leiste.__ocoFussKante = true;
		var geplant = false;
		var pruefen = function () {
			geplant = false;
			var rest = leiste.scrollHeight - leiste.clientHeight - leiste.scrollTop;
			fuss.classList.toggle('oco-sidebar-foot--darunter', rest > 1);
		};
		var anstossen = function () {
			if (!geplant) {
				geplant = true;
				window.requestAnimationFrame(pruefen);
			}
		};
		leiste.addEventListener('scroll', anstossen, { passive: true });
		window.addEventListener('resize', anstossen);
		if (typeof ResizeObserver === 'function') {
			var beobachter = new ResizeObserver(anstossen);
			Array.prototype.forEach.call(leiste.children, function (kind) {
				beobachter.observe(kind);
			});
		}
		pruefen();
	};

	$(document).ready(function () {
		if (!document.body.classList.contains('oco-shell')) {
			return;
		}
		OCO.seitenwechselAnzeigen();
		OCO.gedruecktBeiTouch();
		// Safari auf iPhone und iPad zeigt :active beim Tippen nur, wenn auf
		// der Seite ein touchstart-Zuhörer hängt. Er tut nichts und blockiert
		// das Rollen nicht (passive).
		document.addEventListener('touchstart', function () {}, { passive: true });
		OCO.markSkipTarget();
		// Der Markt haengt sein #market-app erst nach dem Laden ein - dann ist
		// das Sprungziel ein anderes.
		beobachteEinmal(document.getElementById('content-wrapper'), '__ocoSkipBeobachter', function () {
			OCO.markSkipTarget();
		}, { childList: true });
		OCO.tameTooltips();
		OCO.wireButtonAnchors();
		OCO.markNewWindowLinks();
		var nwLauf = null;
		beobachteEinmal(document.getElementById('content'), '__ocoNeuesFenster', function () {
			window.clearTimeout(nwLauf);
			nwLauf = window.setTimeout(function () { OCO.markNewWindowLinks(); }, 120);
		}, { childList: true, subtree: true });
		// Manche Verweise bekommen ihr target erst nachtraeglich - so der
		// Portal-Eintrag von oco_selfservice in der Seitenleiste, also auch
		// ausserhalb von #content. Den Beobachter oben loest das nicht aus;
		// auf Seiten ohne spaetere Aenderung im Inhalt blieb der Verweis
		// unangesagt (8 Einstellungsseiten).
		beobachteEinmal(document.body, '__ocoNeuesFensterZiel', function () {
			window.clearTimeout(nwLauf);
			nwLauf = window.setTimeout(function () { OCO.markNewWindowLinks(); }, 120);
		}, { attributes: true, attributeFilter: ['target'], subtree: true });
		OCO.moveAppNavigation();
		OCO.setupAppsGroup();
		// Die App haengt ihren Eintrag in IHREM ready-Handler ein - der laeuft
		// nach diesem hier, weil das Kernskript zuerst geladen wird. Deshalb
		// einmal sofort (falls sie schneller war) und danach beobachtend.
		var menueliste = document.getElementById('oco-apps-liste');
		OCO.iconifyLateEntries(menueliste);
		beobachteEinmal(menueliste, '__ocoMenueNachtrag', function () {
			OCO.iconifyLateEntries(menueliste);
		}, { childList: true });
		OCO.watchUserMenu();
		OCO.mirrorBreadcrumb();
		OCO.wireSearch();
		OCO.fillQuota();
		OCO.setupSidebarToggle();
		OCO.eintragZeigen();
		OCO.sidebarFussKante();
		OCO.wireMenuKeyboard();
		OCO.wireScrollKeys();
		OCO.keepFocusInView();
		OCO.markStatusMessages();
		// Die Einstellungsseiten tauschen ihren Inhalt beim Bereichswechsel
		// aus; die Meldungsfelder der neuen Karte brauchen dieselbe Behandlung.
		beobachteEinmal(document.getElementById('app-content'), '__ocoMeldungBeobachter', function () {
			OCO.markStatusMessages();
		});
	});

	/* Der Anlege-Zustand gehört der Schale, wird aber auch von
	   owncloud-online-screens.js gebraucht (Zieh-Hinweis, Ziehfläche,
	   Leerzustand). Beides wird mit ausgereicht, damit es bei EINER Quelle
	   und EINEM Beobachter bleibt. */
	OCO.darfAnlegen = darfAnlegen;
	OCO.beiAnlegeWechsel = beiAnlegeWechsel;

	window.OCO = OCO;
}());
