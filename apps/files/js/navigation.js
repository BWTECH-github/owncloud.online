/*
 * Copyright (c) 2014
 *
 * @author Vincent Petry
 * @copyright Copyright (c) 2014 Vincent Petry <pvince81@owncloud.com>
 *
 * This file is licensed under the Affero General Public License version 3
 * or later.
 *
 * See the COPYING-README file.
 *
 */

(function() {

	/**
	 * Grund einer Ablehnung, die „dieser Wechsel wurde überholt" bedeutet.
	 *
	 * Überholt ist weder Erfolg noch Fehlschlag: der Nutzer hat weitergeklickt,
	 * bevor diese Ansicht stand, und sie wird auch nicht mehr gebaut. Die
	 * eigene Marke hält das auseinander von einem Abruf, der wirklich
	 * fehlgeschlagen ist - der bekommt eine Meldung, dieser hier nicht.
	 */
	var UEBERHOLT = {ueberholt: true};

	/**
	 * @class OCA.Files.Navigation
	 * @classdesc Navigation control for the files app sidebar.
	 *
	 * @param $el element containing the navigation
	 */
	var Navigation = function($el) {
		this.initialize($el);
	};

	/**
	 * @memberof OCA.Files
	 */
	Navigation.prototype = {

		/**
		 * Currently selected item in the list
		 */
		_activeItem: null,

		/**
		 * Der EINE Ansichtsbehälter. Er wechselt seinen Inhalt, nie seine
		 * Kennung: das Markup einer Ansicht (Tabelle, Leerzustand, Bedienleiste)
		 * trägt Kennungen wie #filestable, #fileList oder #dir, und die dürfen
		 * im Dokument nur EINMAL vorkommen. Früher legte das Blatt für jede
		 * Ansicht einen eigenen Behälter an - acht Behälter, acht #filestable.
		 * Aus dieser einen Wurzel sind über Wochen mehrere Fehler gewachsen:
		 * der Kartentitel stand in jeder Ansicht auf "Alle Dateien", die
		 * Favoriten wirkten leer, beim Rollen tauchte eine zweite Kopfzeile
		 * mitten in der Liste auf, der Papierkorb hatte gar keinen Kopf.
		 */
		$currentContent: null,

		/**
		 * Der Abruf des Markups je Ansicht, nach Kennung - das Versprechen,
		 * nicht erst sein Ergebnis.
		 *
		 * Das Markup hängt nur an der Ansicht, nicht am Zustand; ein Abruf je
		 * Sitzung genügt. Gemerkt wird schon das laufende Versprechen, damit
		 * ein zweiter Klick auf dieselbe Ansicht sich an den laufenden Abruf
		 * hängt, statt einen zweiten zu starten. Das ist keine Feinheit: die
		 * Sitzung sperrt sich selbst, Anfragen desselben Benutzers laufen also
		 * nacheinander. Sechs Klicks in zwei Sekunden hießen sonst sechs
		 * Anfragen in einer Schlange, und der Wechsel, auf den der Nutzer
		 * wartet, stünde hinten an.
		 */
		_markup: null,

		/**
		 * Die Ansicht, die der Server beim Seitenaufbau schon in den Behälter
		 * gelegt hat. Sie gilt genau einmal: beim ersten setActiveItem() muss
		 * nichts geholt werden.
		 */
		_vorgerendert: null,

		/**
		 * Die Ansicht, deren Markup aufgebaut im Behälter steht - also die,
		 * für die 'show' gefeuert hat und für die noch ein 'hide' aussteht.
		 * Null nur vor dem allerersten Aufbau.
		 *
		 * Das ist NICHT dasselbe wie _activeItem: der angewählte Eintrag steht
		 * schon fest, während das Markup der neuen Ansicht noch unterwegs ist.
		 * Solange es unterwegs ist, steht die alte Ansicht weiter im Behälter -
		 * und _aufgebauteAnsicht nennt sie. Auf- und Abbau richten sich nach
		 * ihr, nie nach der Anwahl.
		 */
		_aufgebauteAnsicht: null,

		/**
		 * Laufende Nummer der Anforderungen. Jeder Aufruf von setActiveItem
		 * zieht eine; nur die zuletzt gezogene darf den Behälter füllen.
		 *
		 * Auf die Kennung der Ansicht lässt sich das nicht abbilden: wer
		 * A -> B -> A klickt, hat zwei Anforderungen für A unterwegs. Dürften
		 * beide aufbauen, legte die zweite ihr Markup über die Dateiliste, die
		 * die erste gerade darauf aufgebaut hat.
		 */
		_anforderung: 0,

		/**
		 * Das Versprechen des LAUFENDEN Aufbaus - null, solange keiner läuft.
		 *
		 * Es wird gemerkt, damit ein Aufruf für die schon angewählte Ansicht
		 * nicht sofort einlöst, während deren Aufbau noch läuft. Wer sich
		 * darauf verlässt - _onPopState schickt danach 'urlChanged' -, würde
		 * sonst an eine Ansicht senden, die es noch gar nicht gibt.
		 *
		 * Sobald der Aufbau abgeschlossen ist, wird es wieder auf null gesetzt.
		 * Ein fertiges Versprechen weiterzureichen hieße, den Ausgang von
		 * damals noch einmal zu melden - nach einem Fehlschlag also eine
		 * Ablehnung für eine Ansicht, die längst steht.
		 */
		_aufbau: null,

		/**
		 * Initializes the navigation from the given container
		 *
		 * @private
		 * @param $el element containing the navigation
		 */
		initialize: function($el) {
			this.$el = $el;
			this.$currentContent = $('#app-content-view');
			this._markup = {};
			this._activeItem = null;
			this._vorgerendert = this.$currentContent.attr('data-view') || null;
			this._aufgebauteAnsicht = null;
			this._anforderung = 0;
			this._aufbau = null;
			this._setupEvents();
		},

		/**
		 * Holt das Markup einer Ansicht.
		 *
		 * Die Startansicht liegt schon im Behälter - der Server hat sie
		 * mitgeliefert. Jede weitere kommt über files.view.viewContent, also
		 * durch dieselbe Vorlage, die auch der Seitenaufbau benutzt.
		 *
		 * @private
		 * @param string itemId
		 * @return jQuery.Promise mit dem Markup, oder null für "liegt schon da"
		 */
		_ansichtHolen: function(itemId) {
			var self = this;
			// Der Vorbau gilt genau einmal - und zwar unabhängig davon, ob
			// die erste angeforderte Ansicht die vorgebaute ist. Sonst hielte
			// der Merkposten später fälschlich fest, im Behälter stehe
			// schon Markup, und die Ansicht bliebe leer.
			var vorgerendert = this._vorgerendert;
			this._vorgerendert = null;
			if (itemId === vorgerendert) {
				return $.Deferred().resolve(null).promise();
			}
			if (!this._markup[itemId]) {
				this._markup[itemId] = $.getJSON(OC.generateUrl('/apps/files/views/{view}', {view: itemId}))
					.then(function(daten) {
						return (daten && daten.markup) || '';
					});
				// Ein Fehlschlag darf nicht hängen bleiben: sonst bekäme die
				// Ansicht bis zum Neuladen der Seite nie wieder eine Chance.
				this._markup[itemId].fail(function() {
					delete self._markup[itemId];
				});
			}
			return this._markup[itemId];
		},

		/**
		 * Setup UI events
		 */
		_setupEvents: function() {
			this.$el.on('click', 'li a', _.bind(this._onClickItem, this));
		},

		/**
		 * Returns the container of the currently active app.
		 *
		 * @return app container
		 */
		getActiveContainer: function() {
			return this.$currentContent;
		},

		/**
		 * Returns the currently active item
		 * 
		 * @return item ID
		 */
		getActiveItem: function() {
			return this._activeItem;
		},

		/**
		 * Hebt EINEN Navigationseintrag als angewählt hervor.
		 *
		 * @private
		 * @param string|null itemId
		 */
		_eintragMarkieren: function(itemId) {
			this.$el.find('li').removeClass('active');
			// aria-current wie Reiterleiste und Unternavigation: der Vorleser
			// sagt, welche Ansicht offen ist (die Klasse allein sieht er nicht).
			this.$el.find('li > a').removeAttr('aria-current');
			if (itemId) {
				this.$el.find('li[data-id=' + itemId + ']').addClass('active')
					.children('a').attr('aria-current', 'page');
			}
		},

		/**
		 * Vermerkt am Behälter, dass ein Wechsel läuft.
		 *
		 * Der Behälter zeigt in dieser Zeit noch die alte Ansicht - ohne
		 * Vermerk sähe es aus, als tue der Klick nichts. Die Gestaltung hängt
		 * an diesem Vermerk (siehe css/files.css) und blendet ihn erst nach
		 * einer kurzen Frist ein: ein Wechsel, der in Millisekunden fertig ist,
		 * soll nicht flackern.
		 *
		 * @private
		 * @param string|null itemId Ansicht, die aufgebaut wird; null beendet
		 */
		_wartemarke: function(itemId) {
			if (itemId) {
				this.$currentContent.attr('data-view-loading', itemId);
				this.$currentContent.attr('aria-busy', 'true');
			} else {
				this.$currentContent.removeAttr('data-view-loading');
				this.$currentContent.removeAttr('aria-busy');
			}
		},

		/**
		 * Setzt die neue Ansicht in den Behälter - Abbau und Aufbau in EINEM
		 * Zug.
		 *
		 * Aufgerufen wird das erst, wenn das neue Markup vorliegt. Das ist der
		 * Kern: früher räumte der Klick den Behälter sofort leer und schob erst
		 * danach einen Netzaufruf hinterher. Zwischen beidem stand der Nutzer
		 * vor einer leeren Karte - bei sechs Klicks in zwei Sekunden liefen
		 * sechs solcher Fenster ineinander, und wurde ein Aufbau als überholt
		 * verworfen, füllte ihn niemand mehr. Wer erst leert, wenn der Ersatz
		 * da ist, hat kein leeres Fenster, und ein verworfener Aufbau lässt den
		 * Behälter schlicht in Ruhe.
		 *
		 * Erst das hide-Ereignis, dann der Austausch: die Apps bauen in ihrem
		 * Handler ihre Dateiliste ab, und die greift dabei noch auf ihr eigenes
		 * Markup zu. Welche Ansicht geht, sagt das Ereignis selbst - der
		 * Behälter taugt dafür nicht als Quelle, seine Kennung ist immer
		 * dieselbe.
		 *
		 * data-view wird VOR dem Markup gesetzt: die Gestaltung der Ansicht
		 * hängt daran (CSS), und das neue Markup soll schon bei seiner ersten
		 * Darstellung richtig aussehen.
		 *
		 * @private
		 * @param string itemId Ansicht, die einzieht
		 * @param string|null markup null = liegt schon im Behälter (vorgebaut)
		 */
		_ansichtEinsetzen: function(itemId, markup) {
			var alte = this._aufgebauteAnsicht;
			if (alte) {
				// Zuerst die Marke löschen: ein Handler, der seinerseits
				// wechselt, darf denselben Abbau nicht ein zweites Mal auslösen.
				this._aufgebauteAnsicht = null;
				this.$currentContent.trigger(new $.Event('hide', {viewId: alte}));
			}
			this.$currentContent.attr('data-view', itemId);
			if (markup !== null) {
				// html() ersetzt in einem Schritt und räumt dabei auf, was am
				// alten Markup hing. Ein eigenes empty() davor wäre nur ein
				// zweiter Zustand, den niemand sehen soll.
				this.$currentContent.html(markup);
			}
			this._aufgebauteAnsicht = itemId;
			this.$currentContent.trigger(new $.Event('show', {viewId: itemId}));
		},

		/**
		 * Switch the currently selected item, mark it as selected and
		 * rebuild the content container.
		 *
		 * Der Wechsel braucht einen Serverweg, wenn die Ansicht zum ersten Mal
		 * gezeigt wird - deshalb ist das Ergebnis ein Versprechen. Es trägt
		 * true, wenn die Ansicht tatsächlich neu aufgebaut wurde.
		 *
		 * @param string itemId id of the navigation item to select
		 * @param array options "silent" unterdrückt die Benachrichtigung
		 *        'itemChanged' - also den Eintrag in der Adresszeile. 'show'
		 *        und 'hide' feuern trotzdem: sie sind der Lebenslauf des
		 *        Behälters, keine Benachrichtigung. Eine Ansicht ohne
		 *        Dateiliste will auch der stille Wechsel nicht.
		 * @return jQuery.Promise eingelöst mit true, wenn die Ansicht neu
		 *         aufgebaut wurde; abgelehnt, wenn ihr Markup nicht kam
		 */
		setActiveItem: function(itemId, options) {
			var self = this;
			var oldItemId = this._activeItem;
			var still = !!(options && options.silent);
			if (itemId === this._activeItem) {
				if (this._aufbau) {
					// Der Aufbau dieser Ansicht läuft noch - im Behälter steht
					// sie also noch nicht. Eine Benachrichtigung jetzt ginge an
					// die Ansicht, die gerade geht, und die schickte daraufhin
					// ihre Dateiliste in ein Verzeichnis, das sie ohnehin
					// verlässt. Sie käme obendrein doppelt: der laufende Aufbau
					// schickt sie selbst, sobald seine Ansicht steht. Also nur
					// sein Versprechen zurückgeben - erst wenn es einlöst,
					// steht das Markup.
					return this._aufbau;
				}
				if (!still) {
					// Klick auf den ohnehin angewählten Eintrag: die
					// Aufforderung, in seine Wurzel zurückzukehren.
					this.$el.trigger(
						new $.Event('itemChanged', {itemId: itemId, previousItemId: oldItemId})
					);
				}
				return $.Deferred().resolve(false).promise();
			}
			// Die Anwahl folgt dem Klick sofort - der Behälter erst, wenn das
			// Markup da ist. Bis dahin steht die alte Ansicht; die Wartemarke
			// sagt, dass sie auf dem Weg hinaus ist.
			this._eintragMarkieren(itemId);
			this._activeItem = itemId;
			this._wartemarke(itemId);

			var anforderung = ++this._anforderung;
			var aufbau = this._ansichtHolen(itemId).then(function(markup) {
				if (self._anforderung !== anforderung) {
					// Inzwischen wurde weitergeklickt - diese Anforderung ist
					// überholt. Sie fasst den Behälter nicht an, und sie räumt
					// auch die Wartemarke nicht weg: die gehört jetzt dem
					// jüngeren Aufbau, der noch läuft.
					//
					// Abgelehnt, nicht eingelöst: wer auf diesen Wechsel wartet,
					// greift danach auf die Dateiliste der Zielansicht zu - so
					// öffnet die Freigabe-Ansicht einen Ordner in "Alle
					// Dateien". Die Liste gibt es hier nicht, es steht ja eine
					// andere Ansicht im Behälter. Ein "fertig" wäre eine Lüge,
					// an der sich der Aufrufer den nächsten Fehler holt.
					return $.Deferred().reject(UEBERHOLT).promise();
				}
				self._aufbau = null;
				self._wartemarke(null);
				// Steht die Ansicht schon aufgebaut im Behälter, bleibt sie
				// stehen: ein früherer Wechsel wurde überholt, bevor er sie
				// abbauen konnte. Sie abzureißen und identisch neu aufzubauen
				// wirft Auswahl und Rollstand der Liste weg - für ein Ergebnis,
				// das schon dasteht. Wer A -> B -> A klickt, sieht durchgehend
				// A und bekommt keinen Wimpernschlag Leere zu sehen.
				var neuAufgebaut = (self._aufgebauteAnsicht !== itemId);
				if (neuAufgebaut) {
					self._ansichtEinsetzen(itemId, markup);
				}
				// Die Benachrichtigung geht in beiden Fällen raus: der Nutzer
				// hat den Eintrag angeklickt, und ein Klick auf einen
				// Navigationseintrag führt in dessen Wurzel - genau wie der
				// Klick auf den ohnehin schon angewählten Eintrag.
				if (!still) {
					self.$el.trigger(
						new $.Event('itemChanged', {itemId: itemId, previousItemId: oldItemId})
					);
				}
				return neuAufgebaut;
			}, function() {
				var abgelehnt = $.Deferred();
				if (self._anforderung === anforderung) {
					self._aufbau = null;
					self._wartemarke(null);
					// Das Markup kam nicht - im Behälter steht unverändert die
					// Ansicht, die schon stand. Dann muss auch die Anwahl
					// wieder auf sie zeigen, sonst behauptet die Navigation
					// eine Ansicht, die der Nutzer gar nicht sieht.
					self._activeItem = self._aufgebauteAnsicht;
					self._eintragMarkieren(self._activeItem);
					OC.Notification.show(
						t('files', 'Could not load the view'),
						{type: 'error'}
					);
				}
				// Abgelehnt, nicht eingelöst: die Aufrufer arbeiten nach dem
				// Wechsel mit der Dateiliste der Zielansicht. Die gibt es hier
				// nicht - ein "erfolgreich" wäre eine Lüge, an der sie sich
				// den nächsten Fehler holen.
				abgelehnt.reject.apply(abgelehnt, arguments);
				return abgelehnt.promise();
			});
			// Liegt das Markup schon vor (vorgebaut oder früher geholt), löst
			// jQuery 2 synchron ein: der Aufbau ist hier schon durchgelaufen
			// und hat _aufbau geleert. Das erledigte Versprechen trotzdem als
			// laufenden Aufbau zu merken, schluckte danach jeden Klick auf den
			// angewählten Eintrag - der Weg zurück in dessen Wurzel blieb aus.
			if (aufbau.state() === 'pending') {
				this._aufbau = aufbau;
			}
			return aufbau;
		},

		/**
		 * Returns whether a given item exists
		 */
		itemExists: function(itemId) {
			return this.$el.find('li[data-id=' + itemId + ']').length;
		},

		/**
		 * Event handler for when clicking on an item.
		 */
		_onClickItem: function(ev) {
			var $target = $(ev.target);
			var itemId = $target.closest('li').attr('data-id');
			this.setActiveItem(itemId);
			ev.preventDefault();
		}
	};

	OCA.Files.Navigation = Navigation;

	/**
	 * Meldet Auf- und Abbau EINER Ansicht an.
	 *
	 * Es gibt nur einen Ansichtsbehälter. Früher band jede App an ihren
	 * eigenen Behälter ($('#app-content-trashbin').on('show', ...)) - das ging
	 * nur, solange alle acht gleichzeitig im Dokument standen. Die Bindung
	 * hängt jetzt am einen Behälter und filtert auf die Ansicht; sie
	 * überlebt damit jeden Neuaufbau des Inhalts.
	 *
	 * Welche Ansicht gemeint ist, steht im Ereignis (ev.viewId) - die
	 * Navigation weiß es, sie muss es nicht im Behälter hinterlegen und von
	 * dort zurückgelesen bekommen. Das hält Auf- und Abbau auch dann
	 * beieinander, wenn ein Aufbau als überholt verworfen wird, und es lässt
	 * fremde 'show'/'hide'-Ereignisse liegen, die aus dem Inhalt der Ansicht
	 * heraufblubbern (Aufklapp-Flächen aus core/js/apps.js feuern genau diese
	 * Namen).
	 *
	 * @param {String} viewId Kennung des Navigationseintrags
	 * @param {Object} handlers {show: fn($el, ev), hide: fn($el, ev)}
	 * @param {String} [namensraum] Ereignis-Namensraum inkl. Punkt, damit die
	 *                             App ihre Bindungen wieder loesen kann
	 */
	OCA.Files.registerView = function(viewId, handlers, namensraum) {
		var $behaelter = $('#app-content-view');
		var ns = namensraum || '';
		var fuerAnsicht = function(fn) {
			return function(ev) {
				if (!ev || ev.viewId !== viewId) {
					return;
				}
				fn.call(this, $(this), ev);
			};
		};
		if (handlers.show) {
			$behaelter.on('show' + ns, fuerAnsicht(handlers.show));
		}
		if (handlers.hide) {
			$behaelter.on('hide' + ns, fuerAnsicht(handlers.hide));
		}
	};

	/**
	 * Loest alle Bindungen eines Namensraums vom Ansichtsbehaelter.
	 *
	 * @param {String} namensraum Ereignis-Namensraum inkl. Punkt
	 */
	OCA.Files.unregisterView = function(namensraum) {
		$('#app-content-view').off(namensraum);
	};

})();
