/**
 * ownCloud - core
 *
 * This file is licensed under the Affero General Public License version 3 or
 * later. See the COPYING file.
 *
 * @author Jörn Friedrich Dreyer <jfd@owncloud.com>
 * @copyright Jörn Friedrich Dreyer 2014
 */

(function () {
	/**
	 * @class OCA.Search
	 * @classdesc
	 *
	 * The Search class manages a search queries and their results
	 *
	 * @param $searchBox container element with existing markup for the #searchbox form
	 * @param $searchResults container element for results und status message
	 */
	var Search = function($searchBox, $searchResults) {
		this.initialize($searchBox, $searchResults);
	};
	/**
	 * @memberof OC
	 */
	Search.prototype = {

		/**
		 * Initialize the search box
		 *
		 * @param $searchBox container element with existing markup for the #searchbox form
		 * @param $searchResults container element for results und status message
		 * @private
		 */
		initialize: function($searchBox, $searchResults) {

			var self = this;

			/**
			 * contains closures that are called to filter the current content
			 */
			var filters = {};
			this.setFilter = function(type, filter) {
				filters[type] = filter;
			};
			this.hasFilter = function(type) {
				return typeof filters[type] !== 'undefined';
			};
			this.getFilter = function(type) {
				return filters[type];
			};

			/**
			 * contains closures that are called to render search results
			 */
			var renderers = {};
			this.setRenderer = function(type, renderer) {
				renderers[type] = renderer;
			};
			this.hasRenderer = function(type) {
				return typeof renderers[type] !== 'undefined';
			};
			this.getRenderer = function(type) {
				return renderers[type];
			};

			/**
			 * contains closures that are called when a search result has been clicked
			 */
			var handlers = {};
			this.setHandler = function(type, handler) {
				handlers[type] = handler;
			};
			this.hasHandler = function(type) {
				return typeof handlers[type] !== 'undefined';
			};
			this.getHandler = function(type) {
				return handlers[type];
			};

			var currentResult = -1;
			var lastQuery = '';
			/**
			 * Der Begriff, mit dem der Filter der laufenden App zuletzt
			 * bedient wurde - ein EIGENER Merker neben lastQuery.
			 *
			 * lastQuery taugt dafuer nicht: search() steigt ohne
			 * Trefferbehaelter sofort wieder aus (siehe dort) und setzt den
			 * Merker dann nie. Auf Seiten ohne #searchresults - allen voran
			 * der Benutzerverwaltung - blieb lastQuery deshalb dauerhaft ''.
			 * Nach dem Tippen war die Liste gefiltert, nach dem LEEREN des
			 * Feldes verglich der keyup-Zweig unten '' mit '' und rief den
			 * Filter gar nicht mehr auf: die Liste blieb gefiltert stehen.
			 */
			var lastFilterQuery = '';
			/** Die gerade laufende Suchanfrage, damit sie abgebrochen werden kann. */
			var laufendeSuche = null;
			/**
			 * Ob gerade eine Folgeseite (page > 1) nachgeladen wird.
			 *
			 * Folgeseiten werden nicht abgebrochen (sonst gingen ihre Treffer
			 * still verloren). Damit koennten zwei Nachladeanfragen gleichzeitig
			 * laufen, und addResults haengt sie in der Reihenfolge des
			 * Eintreffens an - Seite 3 stuende dann womoeglich vor Seite 2.
			 * Solange dieser Merker steht, stoesst onScroll keine weitere
			 * Folgeseite an.
			 */
			var laeuftNachladen = false;
			// Wie oft das Nachladen derselben Seite hintereinander scheitern
			// darf. Ohne diese Grenze fordert bei einem dauerhaft
			// scheiternden Server jedes weitere Scrollen dieselbe Seite
			// erneut an.
			var nachladeFehler = 0;
			var NACHLADE_VERSUCHE = 3;
			// Gesetzt, wenn dieselbe Folgeseite dreimal nicht kam. Wird von
			// jeder neuen Suche wieder aufgehoben.
			var nachladenGesperrt = false;
			/**
			 * Die Filterchips (Screen 4): Art, Zeitraum, Person, nur Freigaben.
			 *
			 * Sie gehen als Parameter an den Server, nicht in einen Filter über
			 * der geladenen Liste - der Server schneidet die Treffer auf eine
			 * Seite, und wer erst danach filtert, filtert auf einem Ausschnitt.
			 */
			var extraFilters = {};
			var lastFilterKey = '';
			/** Ob die erweiterte Antwortform angefordert wird (Trefferzahl, Dauer). */
			var metadataWanted = false;
			var lastInApps = [];
			var lastPage = 0;
			var lastSize = 30;
			var lastResults = [];
			var timeoutID = null;
			/* For delaying search*/
			var timeout = null;                                    

			this.getLastQuery = function() {
				return lastQuery;
			};

			/**
			 * Do a search query and display the results
			 * @param {string} query the search query
			 * @param inApps
			 * @param page
			 * @param size
			 */
			this.search = function(query, inApps, page, size, immediately) {
				// Ohne Trefferbehaelter gibt es nichts anzuzeigen. Den bringt
				// allein die Dateien-App mit (apps/files/templates/index.php).
				// Auf allen anderen Seiten steht das Suchfeld des Entwurfs
				// zwar in der Kopfleiste, reicht den Begriff aber an die
				// Dateien-App weiter (core/js/owncloud-online-shell.js) - eine
				// Anfrage von hier aus koennte ihre Antwort nirgends
				// hinschreiben und waere reine Last.
				if ($searchResults.length === 0) {
					return;
				}
				if (query) {
					OC.addStyle('core/search','results');
					// Nicht nur auf 'keine Zahl' pruefen: core/js/js.js ruft
					// OC.Search.search(query, null, 0, 30) mit page = 0 auf.
					// Eine Null ist eine Zahl, kaeme also unveraendert durch
					// und gaelte weiter unten nicht als ersetzende Suche -
					// die Vorgaengeranfrage liefe dann weiter.
					if (typeof page !== 'number' || page < 1) {
						page = 1;
					}
					if (typeof size !== 'number') {
						size = 30;
					}
					if (typeof inApps !== 'object') {
						var currentApp = getCurrentApp();
						if(currentApp) {
							inApps = [currentApp];
						} else {
							inApps = [];
						}
					}
					// prevent double pages
					//
					// Der Filterzustand gehört in diese Prüfung: sonst würde ein
					// Klick auf einen Chip bei unverändertem Suchbegriff als
					// Wiederholung gelten und die Liste bliebe stehen.
					if ($searchResults && query === lastQuery && page === lastPage
						&& size === lastSize && filterKey() === lastFilterKey) {
						return;
					}
					window.clearTimeout(timeoutID);
					if (immediately) {
						// Ein Chipklick ist eine Entscheidung, kein Tippen - die
						// halbe Sekunde Entprellung wäre hier nur Trägheit.
						doSearch(query, inApps, page, size);
					} else {
						timeoutID = window.setTimeout(function() {
							doSearch(query, inApps, page, size);
						}, 500);
					}
				}
			};

			/**
			 * Den Filter der laufenden App zuruecksetzen.
			 *
			 * Vier Stellen taten das bisher mit demselben Dreizeiler und
			 * vergassen dabei den Merker - danach hielt der keyup-Zweig den
			 * naechsten gleichlautenden Begriff fuer eine Wiederholung.
			 */
			function filterLeeren() {
				lastFilterQuery = '';
				if (self.hasFilter(getCurrentApp())) {
					self.getFilter(getCurrentApp())('');
				}
			}

			/**
			 * Der Filterzustand als Zeichenkette, für den Vergleich.
			 */
			function filterKey() {
				return [
					extraFilters.kind || '',
					extraFilters.days || '',
					extraFilters.person || '',
					extraFilters.sharedOnly ? '1' : ''
				].join('|');
			}

			function doSearch(query, inApps, page, size) {
				lastQuery = query;
				lastInApps = inApps;
				lastPage = page;
				lastSize = size;
				lastFilterKey = filterKey();
				if (page > 1) {
					// Vor dem Absenden setzen, damit der Merker auch dann in
					// der richtigen Reihenfolge steht, wenn die Antwort
					// ausnahmsweise sofort da ist.
					laeuftNachladen = true;
				} else {
					// Eine ersetzende Suche macht ein laufendes Nachladen
					// gegenstandslos: seine Treffer gehoeren zur alten Anfrage
					// und duerfen nicht mehr in die neue Liste rutschen.
					// Der Abbruch oben trifft nur die zuletzt gemerkte
					// Anfrage; der Merker wird hier freigegeben, damit ein
					// Scroll nach der neuen Suche wieder nachladen darf.
					laeuftNachladen = false;
					nachladeFehler = 0;
					nachladenGesperrt = false;
				}

				//show spinner
				$searchResults.removeClass('hidden');
				$status.addClass('status');
				$status.html(t('core', 'Searching other places')+'<img class="spinner" alt="" src="'+OC.webroot+'/core/img/loading.gif" />');

				var parameter = {query:query, inApps:inApps, page:page, size:size};
				if (metadataWanted) {
					parameter.meta = 1;
					parameter.kind = extraFilters.kind || '';
					parameter.days = extraFilters.days || 0;
					parameter.person = extraFilters.person || '';
					parameter.sharedOnly = extraFilters.sharedOnly ? 1 : 0;
				}

				// do the actual search query
				//
				// Laufende Anfrage abbrechen, bevor die naechste startet.
				// Ohne das koennen sich zwei Antworten ueberholen: die
				// langsamere kommt zuletzt an und ueberschreibt die
				// Trefferliste mit dem Ergebnis eines aelteren Suchbegriffs.
				// Die Entprellung oben verhindert das nicht - sie verzoegert
				// nur den Start.
				//
				// Abgebrochen wird aber nur, wenn die neue Anfrage die alte
				// ERSETZT - das ist bei Seite 1 der Fall (neuer Begriff, neuer
				// Filter). Beim Nachladen per Scroll (page > 1) haengt die
				// Vorgaengerseite noch in der Leitung: wer sie abbricht,
				// verliert deren Treffer still, denn ihr Ergebnis wird nie
				// gezeichnet.
				if (page === 1 && laufendeSuche && typeof laufendeSuche.abort === 'function') {
					laufendeSuche.abort();
				}
				var anfrage = $.getJSON(OC.generateUrl('core/search'), parameter, function(antwort) {
					// Zwei Antwortformen: das flache Feld wie bisher, und mit
					// 'meta' ein Objekt mit Trefferzahl, Dauer und Personen.
					var results = antwort;
					var meta = null;
					if (antwort && !$.isArray(antwort) && $.isArray(antwort.results)) {
						results = antwort.results;
						meta = antwort;
					}
					lastResults = results;
					if (page === 1) {
						showResults(results);
					} else {
						// Eine angekommene Folgeseite setzt den Zähler zurück.
						// Ohne das summieren sich verstreute Einzelaussetzer
						// verschiedener Seiten derselben Suche zur Sperre auf —
						// der Zähler zählte dann nicht mehr „dreimal dieselbe
						// Seite", wie der Kommentar weiter unten es beschreibt,
						// sondern „drei Aussetzer irgendwann".
						nachladeFehler = 0;
						addResults(results);
					}
					if (meta) {
						// Nach dem Zeichnen: addResults schreibt selbst in die
						// Statuszeile, das Ereignis soll das letzte Wort haben.
						$searchResults.trigger('oco:suchmeta', [meta]);
					}
				});
				anfrage.fail(function (jqXHR) {
					// Der eigene Abbruch ist kein Fehlschlag: die ersetzende
					// Anfrage laeuft schon und schreibt gleich selbst.
					if (jqXHR && jqXHR.statusText === 'abort') {
						return;
					}
					// Ohne diesen Zweig bliebe der Spinner nach einem
					// Serverfehler stehen, und die Duplikatspruefung in
					// search() haette dieselbe Suche dauerhaft gesperrt - ein
					// zweiter Versuch waere unmoeglich gewesen.
					//
					// Die Statuszeile steht neben der Trefferliste, nicht in
					// ihr: sie zu ueberschreiben loescht keine gezeichnete
					// Zeile.
					$status.removeClass('emptycontent').addClass('status');
					$status.text(t('core', 'An error occurred. Please try again'));
					if (page === 1) {
						// Erste Seite: es steht nichts auf dem Schirm, die
						// Merker gehen auf denselben Stand wie nach
						// hideResults(): 'noch nichts gesucht'.
						lastQuery = false;
						lastPage = 0;
						lastFilterKey = '';
					} else {
						// Folgeseite: die bereits gezeichneten Treffer bleiben
						// gueltig. lastQuery darf hier NICHT auf false gehen -
						// onScroll prueft darauf, das Nachladen waere sonst
						// dauerhaft tot. lastPage geht auf die letzte
						// erfolgreich geladene Seite zurueck, damit der
						// naechste Scroll genau diese Seite noch einmal
						// versucht und keine Luecke entsteht. Freigegeben wird
						// das Nachladen in always().
						nachladeFehler += 1;
						if (nachladeFehler < NACHLADE_VERSUCHE) {
							// Denselben Anlauf noch einmal versuchen.
							lastPage = page - 1;
						} else {
							// Nach drei vergeblichen Anlaeufen wird das
							// Nachladen STILLGELEGT. lastPage einfach stehen
							// zu lassen genuegt nicht: der naechste Scroll
							// forderte dann lastPage + 1 an und uebersprunge
							// damit genau die Seite, die nie ankam - eine
							// Luecke mitten in der Trefferliste, die niemand
							// bemerkt. Lieber hoert die Liste auf zu wachsen.
							nachladenGesperrt = true;
						}
					}
				});
				anfrage.always(function () {
					// Nur zuruecksetzen, wenn dies noch die aktuelle Anfrage
					// ist: seit dem Wegfall des pauschalen Abbruchs koennen
					// eine Vorgaengerseite und eine neue Anfrage gleichzeitig
					// laufen, und die aeltere darf die neuere nicht vergessen.
					if (laufendeSuche === anfrage) {
						laufendeSuche = null;
					}
					if (page > 1) {
						// Nachladen wieder freigeben - auch nach Fehlschlag
						// und nach einem Abbruch durch eine neue Suche.
						laeuftNachladen = false;
					}
				});
				laufendeSuche = anfrage;
			}

			/**
			 * Fordert die erweiterte Antwortform an (Trefferzahl, Dauer, Personen).
			 *
			 * Getrennt vom Setzen der Filter, weil die Zahl auch ohne aktiven
			 * Chip gebraucht wird.
			 */
			this.enableMetadata = function() {
				metadataWanted = true;
			};

			/**
			 * Setzt die Filterchips und sucht sofort neu.
			 *
			 * @param {Object} filters kind, days, person, sharedOnly
			 */
			this.setSearchFilters = function(filters) {
				extraFilters = filters || {};
				metadataWanted = true;
				var query = $searchBox.val();
				if (query) {
					self.search(query, lastInApps, 1, lastSize, true);
				}
			};

			this.getSearchFilters = function() {
				return extraFilters;
			};

			//TODO should be a core method, see https://github.com/owncloud/core/issues/12557
			function getCurrentApp() {
				var content = document.getElementById('content');
				if (content) {
					var classList = document.getElementById('content').className.split(/\s+/);
					for (var i = 0; i < classList.length; i++) {
						if (classList[i].indexOf('app-') === 0) {
							return classList[i].substr(4);
						}
					}
				}
				return false;
			}

			var $status = $searchResults.find('#status');
			// Hier stand die feste Statuszeile: isStatusOffScreen() und
			// placeStatus() klebten #status mit position: fixed an den unteren
			// Fensterrand, sobald die Trefferliste weit genug unten stand.
			// Das gehörte zur alten Bauart, in der die Trefferliste als
			// Überlagerung über der Seite lag. Jetzt ist sie eine Karte im
			// Raster der Dateiansicht und steht unter der Dateiliste - dort
			// wäre die Bedingung ständig erfüllt, und die Statuszeile wäre
			// als Vollbreiten-Balken aus ihrer Karte an den Fensterrand
			// gesprungen. Ohne Ersatz entfernt: die Karte bringt ihre eigene
			// Kopfzeile mit und rollt in sich.
			function showResults(results) {
				lastResults = results;
				$searchResults.find('tr.result').remove();
				$searchResults.removeClass('hidden');
				addResults(results);
			}
			function addResults(results) {
				var $template = $searchResults.find('tr.template');
				jQuery.each(results, function (i, result) {
					var $row = $template.clone();
					$row.removeClass('template');
					$row.addClass('result');

					$row.data('result', result);

					// generic results only have four attributes
					$row.find('td.info div.name').text(result.name);
					$row.find('td.info a').attr('href', result.link);

					/**
					 * Give plugins the ability to customize the search results. see result.js for examples
					 */
					if (self.hasRenderer(result.type)) {
						$row = self.getRenderer(result.type)($row, result);
					} else {
						// for backward compatibility add text div
						$row.find('td.info div.name').addClass('result');
						$row.find('td.result div.name').after('<div class="text"></div>');
						$row.find('td.result div.text').text(result.name);
						if (OC.search.customResults && OC.search.customResults[result.type]) {
							OC.search.customResults[result.type]($row, result);
						}
					}
					if ($row) {
						$searchResults.find('tbody').append($row);
					}
				});
				var count = $searchResults.find('tr.result').length;
				$status.data('count', count);
				if (count === 0) {
					$status.addClass('emptycontent').removeClass('status');
					$status.html('');
					$status.append('<div class="icon-search"></div>');
					$status.append('<h2>' + t('core', 'No search results in other folders') + '</h2>');
				} else {
					$status.removeClass('emptycontent').addClass('status');
					$status.text(n('core', '{count} search result in another folder', '{count} search results in other folders', count, {count:count}));
				}
			}
			function renderCurrent() {
				var result = $searchResults.find('tr.result')[currentResult];
				if (result) {
					var $result = $(result);
					var currentOffset = $('#app-content').scrollTop();
					$('#app-content').animate({
						// Scrolling to the top of the new result
						scrollTop: currentOffset + $result.offset().top - $result.height() * 2
					}, {
						duration: 100
					});
					$searchResults.find('tr.result.current').removeClass('current');
					$result.addClass('current');
				}
			}
			/**
			 * Das Feld leeren - auf DEM Weg, den auch das Tippen nimmt.
			 *
			 * Ein von Hand gesetzter Wert löst kein input-Ereignis aus. Ohne
			 * das eigene Auslösen erführen die Zuhörer nichts davon: weder
			 * der unten, der die Trefferliste schließt, noch der in
			 * core/js/owncloud-online-shell.js, der die Dateiliste entfiltert
			 * und den Knopf zum Leeren wegblendet. jQuery.trigger('input')
			 * taugt dafür nicht - das erreicht nur die per jQuery
			 * angemeldeten Zuhörer, nicht die per addEventListener.
			 */
			function feldLeeren() {
				$searchBox.val('');
				if ($searchBox[0]) {
					$searchBox[0].dispatchEvent(new Event('input', { bubbles: true }));
				}
			}

			this.hideResults = function() {
				// Wer die Trefferliste schließt, muss auch zurücknehmen, was
				// schon unterwegs ist: eine geplante und eine laufende
				// Anfrage. Sonst öffnet sich die Liste von selbst wieder -
				// doSearch nimmt in seinem Rumpf die Klasse 'hidden' ab.
				// Gemessen (Zeitspur auf der Testinstanz): hideResults bei
				// 5657 ms, 271 ms später stand die Liste wieder da, angestoßen
				// von einem search(page=2), das ein Rollen der wachsenden
				// Dateiliste 240 ms VOR dem Schließen ausgelöst hatte.
				window.clearTimeout(timeoutID);
				timeoutID = null;
				window.clearTimeout(timeout);
				timeout = null;
				if (laufendeSuche && typeof laufendeSuche.abort === 'function') {
					laufendeSuche.abort();
				}
				laufendeSuche = null;
				laeuftNachladen = false;
				lastPage = 0;
				lastFilterKey = '';
				$searchResults.addClass('hidden');
				$searchResults.find('tr.result').remove();
				lastQuery = false;
			};
			this.clear = function() {
				self.hideResults();
				filterLeeren();
				feldLeeren();
				$searchBox.blur();
			};

			/**
			 * Nächste Trefferseite holen, wenn in der Karte bis ans Ende
			 * gerollt wurde.
			 *
			 * Gerollt wird IN der Trefferkarte: sie ist auf 40vh gedeckelt
			 * (core/css/owncloud-online-screens.css), damit sie die Dateiliste
			 * über ihr nicht zusammendrängt. Der Zuhörer hing früher an
			 * #app-content und verglich die Unterkante der Karte mit der ihres
			 * Behälters. Beides passt nicht mehr: #app-content rollt gar
			 * nicht (overflow: hidden), warf aber weiter Rollereignisse, wenn
			 * der Browser ein Element in den Blick holte - und die gedeckelte
			 * Karte erfüllte den Größenvergleich immer, sodass jedes dieser
			 * Ereignisse eine weitere Seite anforderte. Genau diese ungefragt
			 * gestarteten Anfragen waren es, die eine geschlossene
			 * Trefferliste wieder aufgehen ließen.
			 */
			function onScroll() {
				var karte = $searchResults[0];
				if (!karte || lastQuery === false || lastResults.length === 0) {
					return;
				}
				var rest = karte.scrollHeight - karte.scrollTop - karte.clientHeight;
				// Nur eine Folgeseite zur Zeit: läuft schon eine, würde
				// eine zweite die Treffer in der Reihenfolge des
				// Eintreffens vermischen.
				if (rest < 200 && !laeuftNachladen && !nachladenGesperrt) {
					self.search(lastQuery, lastInApps, lastPage + 1);
				}
			}

			$searchResults.on('scroll', onScroll);

			$('form.searchbox').submit(function(event) {
				event.preventDefault();
			});

			// Am Inhalt des Feldes, nicht an einzelnen Tasten: 'input' kommt
			// bei jeder Änderung - Rücktaste, Entfernen, Strg+A und
			// löschen, Ausschneiden, Einfügen eines leeren Wertes, dem
			// Kreuz im Feld und dem Knopf aus der Kopfleiste. Hier stand
			// vorher ein Zuhörer auf 'search'; der kannte nur das Kreuz des
			// Browsers und die Eingabetaste, und die Tastenwege liefen
			// stattdessen über den keyup-Zweig weiter unten - mit einer
			// halben Sekunde Verzögerung und damit im Wettlauf mit dem
			// Nachladen. 'input' deckt alles ab, was 'search' abdeckte.
			$searchBox.on('input', function () {
				if ($searchBox.val() === '') {
					filterLeeren();
					self.hideResults();
				}
			});
			$searchBox.keyup(function(event) {
				if (event.keyCode === 13) { //enter
					if(currentResult > -1) {
						var result = $searchResults.find('tr.result a')[currentResult];
						window.location = $(result).attr('href');
					}
				} else if(event.keyCode === 38) { //up
					if(currentResult > 0) {
						currentResult--;
						renderCurrent();
					}
				} else if(event.keyCode === 40) { //down
					if(lastResults.length > currentResult + 1){
						currentResult++;
						renderCurrent();
					}
				} else {
					/**
			 		* Search begins 500 milliseconds after the user stops typing
			 		*/
					clearTimeout(timeout);
					timeout = setTimeout(function () {
						var query = $searchBox.val();
						if (lastQuery !== query) {
							currentResult = -1;
							var hasChineseOrJapaneseCharactor = query.match(/[\u3400-\u9FBF]/)
							var minimumInputCount = hasChineseOrJapaneseCharactor ? 2 : 3
							if (query.length >= minimumInputCount) {
								// Sofort suchen statt ein zweites Mal warten:
								// die halbe Sekunde ist mit diesem Zeitgeber
								// bereits abgelaufen, und search() haengt sonst
								// noch einmal 500 ms an - zusammen eine volle
								// Sekunde nach dem letzten Tastendruck.
								//
								// Der Zeitgeber hier bleibt, weil er nicht nur
								// die Suche entprellt, sondern auch den Filter
								// der laufenden App weiter unten - der laeuft
								// sonst bei jedem Tastendruck ueber die ganze
								// Liste.
								self.search(query, undefined, undefined, undefined, true);
							} else {
								self.hideResults();
							}
						}
						// Der Filter der laufenden App haengt an seinem eigenen
						// Merker und steht ausserhalb des Vergleichs oben:
						// sonst bliebe die Liste nach dem Leeren des Feldes
						// gefiltert (siehe lastFilterQuery).
						if (lastFilterQuery !== query) {
							lastFilterQuery = query;
							if (self.hasFilter(getCurrentApp())) {
								self.getFilter(getCurrentApp())(query);
							}
						}
    					}, 500);
				}
			});
			$(document).keyup(function(event) {
				if(event.keyCode === 27) { //esc
					// Über feldLeeren, damit auch die Kopfleiste mitbekommt,
					// dass das Feld leer ist (Knopf zum Leeren, Filter der
					// Dateiliste).
					feldLeeren();
					filterLeeren();
					self.hideResults();
					// Dieser Handler haengt am document und fing Escape bisher ab,
					// ohne die Kopfbereich-Menues zu beruehren: stand der Fokus
					// ausserhalb eines offenen Menues, blieb es offen. Ist keines
					// offen, ist der Aufruf wirkungslos. [OC-WCAG-283, SC 2.4.3]
					OC.hideMenus();
				}
			});

			$(document).keydown(function(event) {
				if ((event.ctrlKey || event.metaKey) && // Ctrl or Command (OSX)
					!event.shiftKey &&
					event.keyCode === 70 && // F
					self.hasFilter(getCurrentApp()) && // Search is enabled
					!$searchBox.is(':focus') // if searchbox is already focused do nothing (fallback to browser default)
				) {
					$searchBox.focus();
					event.preventDefault();
				}
			});

			$searchResults.on('click', 'tr.result', function (event) {
				var $row = $(this);
				var item = $row.data('result');
				if(self.hasHandler(item.type)){
					var result = self.getHandler(item.type)($row, item, event);
					$searchBox.val('');
					filterLeeren();
					self.hideResults();
					return result;
				}
			});
			// Hier stand ein Klickfänger auf der Statuszeile, der die Seite
			// zur Trefferliste rollte - der Gegenpart der festen Statuszeile
			// von oben. Er rollte #app-content, und das rollt nicht mehr.

			OC.Plugins.attach('OCA.Search', this);

			// Hier stand: das Suchfeld ausblenden, wenn die laufende App
			// keinen Suchanbieter meldet. Der Entwurf zeigt die Suche auf
			// jeder Seite - sie fuehrt von ueberall in die Dateien-App
			// (core/js/owncloud-online-shell.js). Das Feld darf deshalb
			// nirgends mehr verschwinden. Dass ohne Trefferbehaelter keine
			// Anfrage rausgeht, entscheidet search() oben.
		}
	};
	OCA.Search = Search;
})();

$(document).ready(function() {
	var $searchResults = $('#searchresults');
	if ($searchResults.length > 0) {
		$searchResults.addClass('hidden');
		$('#app-content')
			.find('.viewcontainer').css('min-height', 'initial');
		$searchResults.load(OC.webroot + '/core/search/templates/part.results.html', function () {
			// Die Kopfzellen stehen leer in der HTML-Vorlage, weil eine reine
			// HTML-Datei nicht uebersetzen kann -- die Texte kommen von hier.
			var koepfe = $searchResults.find('thead th');
			koepfe.eq(0).text(t('core', 'Type'));
			koepfe.eq(1).text(t('files', 'Name'));
			OC.Search = new OCA.Search($('#searchbox'), $('#searchresults'));
		});
	} else {
		_.defer(function() {
			OC.Search = new OCA.Search($('#searchbox'), $('#searchresults'));
		});
	}
});

/**
 * @deprecated use get/setRenderer() instead
 */
OC.search.customResults = {};
/**
 * @deprecated use get/setRenderer() instead
 */
OC.search.resultTypes = {};
