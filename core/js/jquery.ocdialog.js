(function($) {
	$.widget('oc.ocdialog', {
		options: {
			closeButton: true,
			closeOnEscape: true,
			modal: false
		},
		_create: function() {
			var self = this;

			this.originalTitle = this.element.attr('title');
			this.options.title = this.options.title || this.originalTitle;

			// Eine eindeutige Kennung fuer den Titel: aria-labelledby braucht
			// eine, und es koennen mehrere Dialoge im Baum stehen.
			$.oc.ocdialog._ocoZaehler = ($.oc.ocdialog._ocoZaehler || 0) + 1;
			this.ocoTitelId = 'oc-dialog-title-' + $.oc.ocdialog._ocoZaehler;

			this.$dialog = $('<div class="oc-dialog" />')
				.attr({
					// Setting tabIndex makes the div focusable
					tabIndex: -1,
					role: 'dialog',
					// Ohne Namen meldet die Sprachausgabe nur "Dialog".
					'aria-labelledby': this.ocoTitelId
				})
				.insertBefore(this.element);
			// aria-modal nur bei einem wirklich modalen Dialog - und die
			// Voreinstellung ist "nicht modal". Sonst meldet die Sprachausgabe
			// den Rest der Seite als gesperrt, obwohl er weiter bedienbar ist.
			// Dieselbe Bedingung wie in _createOverlay/_destroyOverlay.
			if (this.options.modal) {
				this.$dialog.attr('aria-modal', 'true');
			}
			this.$dialog.append(this.element.detach());
			this.element.removeAttr('title').addClass('oc-dialog-content').appendTo(this.$dialog);

			// Der Tastenhorcher haengt am DOKUMENT, nicht am Dialog - anders
			// bekaeme er die Escape- und Eingabetaste nicht, wenn der Fokus
			// ausserhalb des Rahmens steht.
			//
			// Er wurde nur nie wieder abgemeldet. Jeder geoeffnete Dialog
			// liess einen weiteren zurueck, und weil die Funktion ueber 'self'
			// den ganzen Dialogbaum festhaelt, konnte auch der entfernte
			// Knoten nie eingesammelt werden: nach dreimaligem Oeffnen des
			// Link-Dialogs hingen drei tote Horcher am Dokument, die bei JEDEM
			// Tastendruck der Seite mitliefen und drei Dialogleichen am Leben
			// hielten. Deshalb wird er unter einem Namen gemerkt und in
			// destroy() wieder abgemeldet.
			this.ocoDokumentTasten = function(event) {
				if (
					event.target !== self.$dialog.get(0) &&
					self.$dialog.find($(event.target)).length === 0
				) {
					return;
				}
				// Escape
				if (
					event.keyCode === 27 &&
					event.type === 'keydown' &&
					self.options.closeOnEscape
				) {
					event.stopImmediatePropagation();
					self.close();
					return false;
				}
				// Enter
				if (event.keyCode === 13) {
					// In einem mehrzeiligen Feld ist Enter der Zeilenumbruch.
					// Vorher löste er die Hauptaktion aus: die persönliche
					// Nachricht zu einem Link ging nach der ersten Zeile raus.
					if ($(event.target).is('textarea')) {
						return;
					}
					event.stopImmediatePropagation();
					// Gehaltene Taste und schließender Dialog: nichts auslösen.
					// Die Tastenwiederholung einer Eingabetaste, die schon den
					// Auslöser betätigt hat, träfe sonst den vorgewählten Knopf -
					// die Rückfrage wäre bestätigt, ohne dass jemand sie gelesen
					// hat. Und bis der Dialog 200 ms nach close() verschwindet,
					// führte jede weitere Eingabe die Handlung erneut aus.
					if (
						event.type === 'keyup' ||
						self.ocoSchliesst ||
						(event.originalEvent && event.originalEvent.repeat)
					) {
						event.preventDefault();
						return false;
					}
					var $ziel = $(event.target);
					if (self.$buttonrow && self.$buttonrow.find($ziel).length) {
						$ziel.trigger('click');
						return false;
					}
					// Ein Knopf im Dialog (das Schließen-Kreuz, ein Knopf im
					// Inhalt) tut, wofür er steht. Vorher galt er als "kein
					// Knopf gewählt" und Enter löste die Hauptaktion aus: Wer
					// auf dem Kreuz abbrechen wollte, hat bestätigt.
					if ($ziel.is('button, [role="button"]')) {
						$ziel.trigger('click');
						return false;
					}
					// Ein echter Verweis folgt seinem Ziel.
					if ($ziel.is('a[href]')) {
						return;
					}
					// Sonst (etwa in einem Eingabefeld) die Hauptaktion.
					if (self.$buttonrow) {
						self.$buttonrow.find('button.primary').trigger('click');
					}
					return false;
				}
			};
			$(document).on('keydown keyup', this.ocoDokumentTasten);
			this._setOptions(this.options);
			this._createOverlay();
		},
		_init: function() {
			var self = this;
			this.ocoSchliesst = false;

			// Merken, wohin der Fokus nach dem Schliessen zurueckgehoert.
			this.ocoVorherFokus = document.activeElement;
			// Ersatzspur: Wird der Ausloeser nach einer Aktion neu gezeichnet
			// (Linkliste, Freigabeliste), gibt es ihn beim Schliessen nicht mehr.
			this.ocoVorherSpur = OC.Util.focusTrace(this.ocoVorherFokus);
			// Steht er in einem offenen Menue, auch dessen Ausloeser: Das Menue
			// geht zu, und der Eintrag ist beim Schliessen nicht mehr sichtbar.
			// OC.showMenu merkt sich Menue und Oeffner (core/js/js.js).
			this.ocoVorherAusloeser = null;
			if (window.OC && OC._ocoMenuZuletzt && OC._ocoMenuOeffner
				&& $.contains(OC._ocoMenuZuletzt, this.ocoVorherFokus)) {
				this.ocoVorherAusloeser = OC._ocoMenuOeffner;
			}

			// Fokus auf das erste sinnvolle Element statt auf den Rahmen:
			// bei einer Rueckfrage ist das der vorgemerkte Knopf.
			var $ziel = this.$dialog.find('button.primary').first();
			if (!$ziel.length) {
				$ziel = this.ocoFokussierbare().first();
			}
			if ($ziel.length) {
				$ziel.focus();
			} else {
				this.$dialog.focus();
			}

			// Fokusfalle: Tab am Ende springt an den Anfang und umgekehrt.
			// Ohne sie wandert der Fokus hinter den Dialog in die Seite, die
			// fuer die Sprachausgabe gar nicht mehr da ist (aria-modal).
			//
			// Nur beim modalen Dialog: ein nicht-modaler laesst die Seite
			// ausdruecklich bedienbar, da waere die Falle ein Gefaengnis.
			if (this.options.modal) {
				this.ocoTabFalle = function (e) {
					if (e.key !== 'Tab' && e.keyCode !== 9) {
						return;
					}
					var $liste = self.ocoFokussierbare();
					if (!$liste.length) {
						return;
					}
					var erstes = $liste.get(0);
					var letztes = $liste.get($liste.length - 1);
					if (!e.shiftKey && document.activeElement === letztes) {
						e.preventDefault();
						erstes.focus();
					} else if (e.shiftKey && (document.activeElement === erstes
						|| document.activeElement === self.$dialog.get(0))) {
						e.preventDefault();
						letztes.focus();
					}
				};
				this.$dialog.on('keydown', this.ocoTabFalle);
			}

			this._trigger('open');
		},

		/** Die fokussierbaren Elemente des Dialogs, in Reihenfolge. */
		ocoFokussierbare: function () {
			return this.$dialog
				.find('a[href], button:not([disabled]), input:not([type=hidden]):not([disabled]), '
					+ 'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
				.filter(':visible');
		},
		_setOption: function(key, value) {
			var self = this;
			switch (key) {
				case 'title':
					if (this.$title) {
						this.$title.text(value);
					} else {
						var $title = $('<h3 class="oc-dialog-title">' +
							escapeHTML(value) +
							'</h3>');
						// Traegt den Namen des Dialogs (aria-labelledby oben).
						$title.attr('id', this.ocoTitelId);
						this.$title = $title.prependTo(this.$dialog);
					}
					break;
				case 'buttons':
					if (this.$buttonrow) {
						this.$buttonrow.empty();
					} else {
						var $buttonrow = $('<div class="oc-dialog-buttonrow" />');
						this.$buttonrow = $buttonrow.appendTo(this.$dialog);
					}
					if (value.length === 1) {
						this.$buttonrow.addClass('onebutton');
					} else if (value.length === 2) {
						this.$buttonrow.addClass('twobuttons');
					} else if (value.length === 3) {
						this.$buttonrow.addClass('threebuttons');
					}
					$.each(value, function(idx, val) {
						var $button = $('<button>').text(val.text);
						if (val.classes) {
							$button.addClass(val.classes);
						}
						if (val.defaultButton) {
							$button.addClass('primary');
							self.$defaultButton = $button;
						}
						self.$buttonrow.append($button);
						$button.click(function() {
							// Ein zweiter Klick, während der Dialog schon schließt
							// (Doppelklick auf „Ja“), riefe die Handlung erneut.
							if (self.ocoSchliesst) {
								return;
							}
							val.click.apply(self.element[0], arguments);
						});
					});
					// Kein Wandern von .primary mit dem Fokus mehr: Nach Tab sah
					// „Abbrechen“ wie die Hauptaktion aus, ein Gefahrknopf verlor
					// seine Hervorhebung, und Enter in einem Feld löste danach den
					// zuletzt fokussierten Knopf aus statt der Hauptaktion. Den Fokus
					// zeigt der zentrale Fokusrahmen; Enter auf einem Knopf löst
					// weiterhin genau diesen Knopf aus (ocoDokumentTasten).
					break;
				case 'closeButton':
					if (value) {
						// War ein <a> ohne href: nicht fokussierbar, ohne Rolle
						// und ohne Namen. Als <button> ist es beides von
						// Haus aus und mit Enter wie Leertaste ausloesbar.
						var $closeButton = $('<button type="button" class="oc-dialog-close"></button>')
							.attr('aria-label', t('core', 'Close'));
						this.$dialog.prepend($closeButton);
						$closeButton.on('click', function() {
							self.close();
						});
					} else {
						this.$dialog.find('.oc-dialog-close').remove();
					}
					break;
				case 'close':
					this.closeCB = value;
					break;
			}
			//this._super(key, value);
			$.Widget.prototype._setOption.apply(this, arguments);
		},
		_setOptions: function(options) {
			//this._super(options);
			$.Widget.prototype._setOptions.apply(this, arguments);
		},
		_createOverlay: function() {
			if (!this.options.modal) {
				return;
			}

			var self = this;
			this.overlay = $('<div>')
				.addClass('oc-dialog-dim')
				.appendTo($('#content'));
			this.overlay.on('click keydown keyup', function(event) {
				if (event.target !== self.$dialog.get(0) && self.$dialog.find($(event.target)).length === 0) {
					event.preventDefault();
					event.stopPropagation();
					return;
				}
			});
		},
		_destroyOverlay: function() {
			if (!this.options.modal) {
				return;
			}

			if (this.overlay) {
				this.overlay.off('click keydown keyup');
				this.overlay.remove();
				this.overlay = null;
			}
		},
		widget: function() {
			return this.$dialog;
		},
		close: function() {
			// Schon im Schließen: ein zweiter Aufruf liefe sonst ein zweites Mal
			// durch den Schließen-Rückruf (der bei Rückfragen die Antwort meldet).
			if (this.ocoSchliesst) {
				return;
			}
			this.ocoSchliesst = true;
			this._destroyOverlay();
			var self = this;

			// Die Fokusfalle abmelden und den Fokus dorthin zuruecklegen, wo
			// er vor dem Oeffnen war. Ohne das landet er am Seitenanfang, und
			// wer mit der Tastatur arbeitet, sucht seine Stelle neu.
			if (this.ocoTabFalle) {
				this.$dialog.off('keydown', this.ocoTabFalle);
				this.ocoTabFalle = null;
			}
			var zurueck = this.ocoVorherFokus;

			// Ugly hack to catch remaining keyup events.
			setTimeout(function() {
				self._trigger('close', self);
				self.$dialog.hide();
				// Zurueckgelegt wird nur, wenn den Fokus in diesen 200 ms
				// niemand anders uebernommen hat. Oeffnet der Schliessen-
				// Rueckruf einen Folgedialog - beim Loeschen mit Rueckfrage
				// der uebliche Fall -, wuerde ihm der Fokus sonst verspaetet
				// wieder entrissen. Nach dem hide() oben liegt der Fokus des
				// eigenen Dialogs beim Body, deshalb zaehlt auch der als frei.
				var jetzt = document.activeElement;
				var rahmen = self.$dialog.get(0);
				var frei = !jetzt || jetzt === document.body
					|| jetzt === rahmen
					|| (rahmen && $.contains(rahmen, jetzt));
				// Kam der Dialog aus einem Menü, ist der Eintrag inzwischen
				// verborgen und nimmt keinen Fokus an - dann zum Auslöser des
				// Menüs, sonst fiele der Fokus auf <body>.
				var sichtbar = function (el) {
					return !!el && document.body.contains(el) && el.getClientRects().length > 0;
				};
				if (!sichtbar(zurueck) && sichtbar(self.ocoVorherAusloeser)) {
					zurueck = self.ocoVorherAusloeser;
				}
				if (frei && zurueck && !document.body.contains(zurueck)) {
					zurueck = OC.Util.focusFind(self.ocoVorherSpur, document.body);
				}
				if (frei && zurueck && document.body.contains(zurueck)
					&& typeof zurueck.focus === 'function') {
					zurueck.focus();
				}
			}, 200);
		},
		destroy: function() {
			// Zuerst den Horcher am Dokument abmelden (siehe _create). Ohne
			// das bliebe er auch nach dem Abbau der Dialogleiche liegen.
			if (this.ocoDokumentTasten) {
				$(document).off('keydown keyup', this.ocoDokumentTasten);
				this.ocoDokumentTasten = null;
			}
			// Die Fokusfalle wird beim Schliessen abgemeldet - wer destroy()
			// ohne close() ruft, laesst sie sonst am Rahmen haengen.
			if (this.ocoTabFalle) {
				this.$dialog.off('keydown', this.ocoTabFalle);
				this.ocoTabFalle = null;
			}
			if (this.$title) {
				this.$title.remove();
			}
			if (this.$buttonrow) {
				this.$buttonrow.remove();
			}

			if (this.originalTitle) {
				this.element.attr('title', this.originalTitle);
			}
			this.element.removeClass('oc-dialog-content').detach().insertBefore(this.$dialog);
			this.$dialog.remove();
		}
	});
}(jQuery));
