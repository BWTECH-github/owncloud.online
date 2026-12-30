/*
 * Copyright (c) 2015
 *
 * This file is licensed under the Affero General Public License version 3
 * or later.
 *
 * See the COPYING-README file.
 *
 * Modified by BW-Tech GmbH on 2026-12-30.
 * Changes:
 *   - list local sharees before federated ones in the share autocomplete
 *   - do not claim that sharing is not allowed when the shares could not be loaded
 *
 */

(function() {
	if(!OC.Share) {
		OC.Share = {};
	}

	// Personen und oeffentlicher Link stehen untereinander in einem Bereich.
	// Frueher lagen sie in zwei Unterreitern; wer eine Datei teilte, musste
	// erst raten, in welchem der beiden das gesuchte steht. Die Ueberschrift
	// ueber der Linkkarte trennt die beiden Haelften jetzt sichtbar.
	var TEMPLATE_BASE =
		'<div class="resharerInfoView subView"></div>' +
		'{{#if isSharingAllowed}}' +
		'<div class="tabsContainer">' +
		// TODO: this really should be a separate view class
		'    <div class="localShareView tab">' +
		// Der Hinweis, mit wem geteilt werden kann, steht als sichtbare
		// Beschriftung über dem Feld, nicht als Platzhalter darin: ein
		// Platzhalter kann nicht umbrechen, und „Freigabe für Benutzer,
		// Gruppen oder Verbundbenutzer…“ war in der Detailleiste auf fast jeder
		// Fensterbreite abgeschnitten. Zugleich ist er damit der Name des Felds.
		'        <label for="shareWith-{{cid}}" class="shareWithLabel">{{shareLabel}}</label>' +
		'        <div class="oneline">' +
		'            <input id="shareWith-{{cid}}" class="shareWithField" type="text" />' +
		'            <span class="shareWithLoading icon-loading-small hidden"></span>'+
		'            {{{remoteShareInfo}}}' +
		'        </div>' +
		'        <div class="shareeListView subView"></div>' +
		'        <div class="shareeTreeUserGroupListView subView"></div>' +
		'    </div>' +
		'{{#if isLinkSharingAllowed}}' +
		'    <div class="linkShareView tab">' +
		'        <h4 class="oco-share-heading">{{publicSharesLabel}}</h4>' +
		'        <div class="linkListView"></div>' +
		'        <div class="shareeTreeLinkListView subView"></div>' +
		'    </div>' +
		'{{/if}}' +
		'</div>' +
		'{{else}}' +
		'<div class="noSharingPlaceholder">{{noSharingPlaceholder}}</div>' +
		'{{/if}}' +
		'<div class="loading hidden" style="height: 50px"></div>';

	// Der Verweis hat keinen Text, sein Name kam allein aus title - und das
	// Tooltip-Plugin schiebt title zur Laufzeit nach data-original-title.
	// Gemessen stand danach title="", der Verweis war namenlos (WCAG 2.1
	// SC 4.1.2/2.4.4). aria-label ueberlebt das; title bleibt fuer den
	// sichtbaren Maus-Tooltip stehen. Dasselbe Muster wie in
	// sharedialoglinklistview.js (OC-WCAG-276).
	var TEMPLATE_REMOTE_SHARE_INFO =
		'<a target="_blank" class="icon icon-info shareWithRemoteInfo hasTooltip" href="{{docLink}}" ' +
		'aria-label="{{tooltip}}" title="{{tooltip}}"></a>';

	var TEMPLATE_AUTOCOMPLETE_ITEM =
		'<li class="{{shareTypeClass}}">' +
			'<a>' +
				'<div class="share-autocomplete-item">' +
					'{{#if showAvatar}}' +
					'<div class="avatardiv"></div>' +
					'{{/if}}' +
					'<div class="autocomplete-item-text">' +
						'<span class="autocomplete-item-displayname">{{displayName}}</span>' +
						'{{#if additionalInfo}}' +
						'<br/><span class="autocomplete-item-additional-info">({{additionalInfo}})</span>' +
						'{{/if}}' +
						'<br/><span class="autocomplete-item-typeInfo">{{typeInfo}}</span>' +
					'</div>' +
					'{{#if showIcon}}' +
						'<span class="icon {{iconClass}}"></span>' +
					'{{/if}}' +
				'</div>' +
			'</a>' +
		'</li>';

	/**
	 * @class OCA.Share.ShareDialogView
	 * @member {OC.Share.ShareItemModel} model
	 * @member {jQuery} $el
	 * @memberof OCA.Sharing
	 * @classdesc
	 *
	 * Represents the GUI of the share dialogue
	 *
	 */
	var ShareDialogView = OC.Backbone.View.extend({
		/** @type {Object} **/
		_templates: {},

		/** @type {string} **/
		tagName: 'div',

		/** @type {OC.Share.ShareConfigModel} **/
		configModel: undefined,

		/** @type {object} **/
		resharerInfoView: undefined,

		/** @type {object} **/
		linkShareView: undefined,

		/** @type {object} **/
		shareeListView: undefined,

		/** @type {string} **/
		batchActionSeparator: ',',

		events: {
			'input .shareWithField': 'onShareWithFieldChanged',
			// Verlaesst der Fokus das Feld, ist die Blase erledigt - siehe
			// _displayError.
			'blur .shareWithField': 'onShareWithFieldBlur'
		},

		initialize: function(options) {
			var view = this;

			this.model.on('fetchError', function() {
				var hinweis = t('core', 'Share details could not be loaded for this item.');
				// Ohne Antwort fehlen die Rechte, und der Reiter behauptete
				// „Teilen ist nicht erlaubt“.
				view.$el.find('.noSharingPlaceholder').text(hinweis);
				OC.Notification.showTemporary(hinweis, {type: 'error'});
			});

			if(!_.isUndefined(options.configModel)) {
				this.configModel = options.configModel;
			} else {
				throw 'missing OC.Share.ShareConfigModel';
			}

			this.configModel.on('change:isRemoteShareAllowed', function() {
				view.render();
			});
			this.model.on('change:permissions', function() {
				view.render();
			});

			this.model.on('request', this._onRequest, this);
			this.model.on('sync', this._onEndRequest, this);

			var subViewOptions = {
				model: this.model,
				configModel: this.configModel
			};

			var subViews = {
				resharerInfoView: 'ShareDialogResharerInfoView',
				shareeListView: 'ShareDialogShareeListView'
			};

			for(var name in subViews) {
				var className = subViews[name];
				this[name] = _.isUndefined(options[name])
					? new OC.Share[className](subViewOptions)
					: options[name];
			}

			this.linkShareView = null;

			_.bindAll(this,
				'autocompleteHandler',
				'_onSelectRecipient',
				'onShareWithFieldChanged'
			);

			OC.Plugins.attach('OC.Share.ShareDialogView', this);
		},

		/**
		 * Baut die Liste der oeffentlichen Links auf.
		 *
		 * Frueher geschah das erst beim Klick auf den Unterreiter. Da beide
		 * Haelften jetzt zusammen stehen, muss sie beim Rendern entstehen -
		 * sonst bliebe der untere Teil des Panels leer.
		 */
		_renderLinkShares: function() {
			var $linkListView = this.$('.linkListView');
			if (!$linkListView.length) {
				return;
			}
			if (!this.linkShareView) {
				this.linkShareView = new OC.Share.ShareDialogLinkListView({
					collection: this.model.getLinkSharesCollection(),
					// pass in the legacy stuff...
					itemModel: this.model
				});
			}
			this.linkShareView.render();
			$linkListView.html(this.linkShareView.$el);
		},

		onShareWithFieldChanged: function() {
			var $el = this.$el.find('.shareWithField');
			if ($el.val().length < 2) {
				this._hideError();
			}
		},

		/**
		 * Blase weg, sobald der Fokus das Feld verlaesst.
		 *
		 * Ohne das blieb sie stehen, bis der Feldinhalt wieder unter zwei
		 * Zeichen fiel - also praktisch fuer immer: wer nach dem
		 * fehlgeschlagenen Suchen den Link-Dialog oeffnete, hatte die schwarze
		 * Blase weiter ueber der Ansicht liegen, mitten im neuen Dialog.
		 */
		onShareWithFieldBlur: function() {
			this._hideError();
		},

		/**
		 * Nimmt die Fehlerblase samt Zeitgeber und Feldmarkierung zurueck.
		 * @private
		 */
		_hideError: function() {
			if (this._fehlerZeitgeber) {
				window.clearTimeout(this._fehlerZeitgeber);
				this._fehlerZeitgeber = null;
			}
			// Dieselbe Auswahl wie in _displayError: dort wird global
			// gesucht, weil das Feld beim Aufruf noch nicht zwingend im
			// $el der Ansicht haengt. Beides muss denselben Knoten treffen,
			// sonst zeigt der eine Weg an, was der andere nie zurueckholt.
			var $el = this.$el.find('.shareWithField');
			if (!$el.length) {
				$el = $('.shareWithField');
			}
			if ($el.length) {
				$el.removeClass('error');
				// tooltip('hide') wirft, wenn nie eines gebunden war.
				try { $el.tooltip('hide'); } catch (e) { /* ohne Tooltip */ }
			}
		},

		autocompleteHandler: function (search, response) {
			var view = this;
			var $loading = this.$el.find('.shareWithLoading');
			var trimmedSearch = search.term.trim();
			// Vorschlaege schon beim Fokus: ein leerer Begriff liefert die
			// Personen und Gruppen, die der Server aufzaehlen darf. Kuerzer
			// als die Mindestlaenge der Suche fragt der Server nur genaue
			// Treffer ab - dann wird diese Liste im Browser gefiltert. Sie
			// wird je Dialog nur einmal geholt (bei LDAP ist sie teuer).
			var mindestens = OC.getCapabilities().files_sharing.search_min_length || 0;
			var kurz = trimmedSearch.length < mindestens;
			var anfrage = kurz ? view._alleEmpfaenger : null;
			if (!anfrage) {
				anfrage = $.getJSON(OC.linkToOCS('apps/files_sharing/api/v1') + 'sharees', {
					format: 'json',
					search: kurz ? '' : trimmedSearch,
					perPage: 200,
					itemType: view.model.get('itemType')
				});
				if (kurz) {
					view._alleEmpfaenger = anfrage;
				}
			}
			$loading.removeClass('hidden');
			$loading.addClass('inlineblock');
			anfrage.done(
				function (result) {
					$loading.addClass('hidden');
					$loading.removeClass('inlineblock');
					if (result.ocs.meta.statuscode == 100) {
						var users   = result.ocs.data.exact.users.concat(result.ocs.data.users);
						var groups  = result.ocs.data.exact.groups.concat(result.ocs.data.groups);
						var remotes = result.ocs.data.exact.remotes.concat(result.ocs.data.remotes);

						var usersLength;
						var groupsLength;
						var remotesLength;

						var i, j;

						//Filter out the current user
						usersLength = users.length;
						for (i = 0 ; i < usersLength; i++) {
							if (users[i].value.shareWith === OC.currentUser) {
								users.splice(i, 1);
								break;
							}
						}

						// Filter out the owner of the share
						if (view.model.hasReshare()) {
							usersLength = users.length;
							for (i = 0 ; i < usersLength; i++) {
								if (users[i].value.shareWith === view.model.getReshareOwner()) {
									users.splice(i, 1);
									break;
								}
							}
						}

						var shares = view.model.get('shares');
						var sharesLength = shares.length;

						// Now filter out all sharees that are already shared with
						for (i = 0; i < sharesLength; i++) {
							var share = shares[i];

							if (share.share_type === OC.Share.SHARE_TYPE_USER) {
								usersLength = users.length;
								for (j = 0; j < usersLength; j++) {
									if (users[j].value.shareWith === share.share_with) {
										users.splice(j, 1);
										break;
									}
								}
							} else if (share.share_type === OC.Share.SHARE_TYPE_GROUP) {
								groupsLength = groups.length;
								for (j = 0; j < groupsLength; j++) {
									if (groups[j].value.shareWith === share.share_with) {
										groups.splice(j, 1);
										break;
									}
								}
							} else if (share.share_type === OC.Share.SHARE_TYPE_REMOTE) {
								remotesLength = remotes.length;
								for (j = 0; j < remotesLength; j++) {
									if (remotes[j].value.shareWith === share.share_with) {
										remotes.splice(j, 1);
										break;
									}
								}
							}
						}

						if (kurz) {
							var passt = function (eintrag) {
								return (eintrag.label + ' ' + eintrag.value.shareWith).toLowerCase()
									.indexOf(trimmedSearch.toLowerCase()) !== -1;
							};
							users = users.filter(passt);
							groups = groups.filter(passt);
							remotes = [];
						}

						var isBatch = trimmedSearch.indexOf(view.batchActionSeparator) !== -1;
						var suggestions = users.concat(groups);
						if (!isBatch) {
							suggestions = suggestions.concat(remotes);
						}

						if (isBatch) {
							return view._getUsersForBatchAction(trimmedSearch).then(function (res) {
								if (res.found.length) {
									//Filter out the current user
									for (i = 0; i < res.found.length; i++) {
										if (res.found[i].shareWith === OC.currentUser) {
											res.found.splice(i, 1);
											continue;
										}
									}
								}
								if (res.found.length) {
									// Build the label for the list of users to be batch-added
									var labelArray = [];
									for (i = 0; i < res.found.length; i++) {
										labelArray.push(res.found[i].shareWith)
									}

									suggestions.push({
										batch: res.found,
										failedBatch: res.notFound,
										label: labelArray.join(', '),
										value: {}
									});
								}

								$loading.addClass('hidden');
								$loading.removeClass('inlineblock');
								if (suggestions.length) {
									$('.shareWithField').removeClass('error')
										.tooltip('hide')
										.autocomplete("option", "autoFocus", true);
									return response(suggestions, result);
								}

								view._displayError(t('core', 'No users or groups found'));
								return response(undefined, result);
							})
						}

						if (suggestions.length > 0) {
							var compareLabels = function (a, b) {
								return OC.Util.naturalSortCompare(a.label, b.label);
							};
							// Lokale Treffer (Nutzer und Gruppen) stehen immer vor den
							// föderierten. Der erste Eintrag ist vorausgewählt (autoFocus);
							// stünde eine geratene Cloud-ID wie „anna.schmidt@“ vor dem
							// lokalen Konto „Schmidt, Anna“, legte Enter eine föderierte
							// Freigabe an eine unvollständige Adresse an.
							suggestions = users.concat(groups).sort(compareLabels)
								.concat(remotes.sort(compareLabels));
							$('.shareWithField').removeClass('error')
								.tooltip('hide')
								.autocomplete("option", "autoFocus", true);
							response(suggestions, result);
						} else if (!trimmedSearch) {
							// Beim blossen Fokus ist eine leere Liste kein Fehler.
							response(undefined, result);
						} else {
							var title = t('core', 'No users or groups found for {search}', {search: $('.shareWithField').val()});
							if (!view.configModel.get('allowGroupSharing')) {
								title = t('core', 'No users found for {search}', {search: $('.shareWithField').val()});
							}
							var suggestStarts = OC.getCapabilities().files_sharing.search_min_length;
							if (suggestStarts > $('.shareWithField').val().length) {
								title = title + '. ' + n(
									'core',
									'Please enter at least {chars} character for suggestions',
									'Please enter at least {chars} characters for suggestions',
									suggestStarts,
									{chars: suggestStarts}
								);
							}
							view._displayError(title);
							response(undefined, result);
						}
					} else {
						response(undefined, result);
					}
				}
			).fail(function() {
				if (kurz) {
					view._alleEmpfaenger = null;
				}
				$loading.addClass('hidden');
				$loading.removeClass('inlineblock');
				// Liste schliessen, sonst blieb die alte offen stehen
				response(undefined);
				OC.Notification.show(t('core', 'An error occurred. Please try again'), {type: 'error'});
			});
		},

		autocompleteRenderItem: function(ul, item) {
			var text = item.label;
			var showIcon = false;
			var iconClass = "";
			var typeInfo = t('core', 'User');

			if (item.batch) {
				typeInfo = this._getBatchActionLabel();
			}
			if (item.value.shareType === OC.Share.SHARE_TYPE_GROUP) {
				typeInfo = t('core', 'Group');
			}
			if (item.value.shareType === OC.Share.SHARE_TYPE_REMOTE_GROUP) {
				typeInfo = t('core', 'Federated Group');
				showIcon = true
				iconClass = "icon-contacts-dark"
			}
			if (item.value.shareType === OC.Share.SHARE_TYPE_GUEST) {
				typeInfo = t('core', 'Guest');
			}
			if (item.value.shareType === OC.Share.SHARE_TYPE_REMOTE) {
				if (item.value.server) {
					typeInfo = t('core', 'At {server}', {
						server: item.value.server
					});
				} else {
					typeInfo = t('core', 'Federated');
				}
			}
			if (item.value.userType === OC.User.USER_TYPE_GUEST) {
				typeInfo = t('core', 'Guest');
			}

			var template = this._getAutocompleteItemTemplate();
			var $el = $(template({
				showAvatar: this.configModel.areAvatarsEnabled(),
				displayName: text,
				showIcon: showIcon,
				iconClass: iconClass,
				typeInfo: typeInfo,
				additionalInfo: item.value.shareWithAdditionalInfo,
				shareTypeClass: (item.value.shareType === OC.Share.SHARE_TYPE_GROUP) ? 'group' : 'user'
			}));

			if (this.configModel.areAvatarsEnabled()) {
				var $avatar = $el.find('.avatardiv');
				if (item.value.shareType === OC.Share.SHARE_TYPE_USER) {
					$avatar.avatar(item.value.shareWith, 32, undefined, undefined, undefined, item.label);
				} else {
					$avatar.imageplaceholder(text, undefined, 32);
				}
			}

			return $el.appendTo(ul);
		},

		_onSelectRecipient: function(e, s) {
			e.preventDefault();
			// Nicht sperren (disabled): ein gesperrtes Feld verliert den Fokus
			$(e.target).attr({'readonly': 'readonly', 'aria-busy': 'true'})
				.val(s.item.label);
			var $loading = this.$el.find('.shareWithLoading');
			$loading.removeClass('hidden')
				.addClass('inlineblock');

			if (s.item.failedBatch && s.item.failedBatch.length) {
				this._showFailedBatchSharees(s.item.failedBatch);
			}

			var shares = s.item.batch || [s.item.value];
			for (var i = 0; i < shares.length; i++) {
				this.model.addShare(shares[i], {
					success: function () {
						$(e.target).val('').removeAttr('readonly aria-busy').focus();
						$loading.addClass('hidden').removeClass('inlineblock');
					}, error: function (obj, msg) {
						OC.Notification.showTemporary(msg);
						$(e.target).removeAttr('readonly aria-busy').focus();
						$(e.target).autocomplete('close');
						$loading.addClass('hidden').removeClass('inlineblock');
					}
				});
			}
		},

		_toggleLoading: function(state) {
			this._loading = state;
			this.$el.find('.localShareView, .linkShareView, .noSharingPlaceholder')
				.toggleClass('hidden', state);
			this.$el.find('.loading').toggleClass('hidden', !state);
		},

		_onRequest: function() {
			// only show the loading spinner for the first request (for now)
			if (!this._loadingOnce) {
				this._toggleLoading(true);
			}
		},

		_onEndRequest: function() {
			var self = this;
			this._toggleLoading(false);
			if (!this._loadingOnce) {
				this._loadingOnce = true;
			}
			// Den Fokus nur, wenn jemand teilen will (Klick auf „Teilen“,
			// apps/files_sharing/js/share.js). Beim bloßen Öffnen der
			// Detailleiste nahm das Feld ihn der Dateiliste weg: Tasten landeten
			// im Freigabefeld, der Tabulator in der Leiste.
			if (OC.Share && OC.Share.fokusAufFreigabefeld) {
				OC.Share.fokusAufFreigabefeld = false;
				if (!bowser.msie) {
					_.defer(function () {
						self.$('.shareWithField').focus();
					});
				}
			}
		},

		render: function() {
			var baseTemplate = this._getTemplate('base', TEMPLATE_BASE);
			// Das ganze Markup wird ersetzt: Fokus danach wieder setzen
			var restoreFocus = OC.Util.holdFocus(this.$el, '.shareWithField');

			this.$el.html(baseTemplate({
				cid: this.cid,
				shareLabel: this._renderShareLabelPart(),
				remoteShareInfo: this._renderRemoteShareInfoPart(),
				isSharingAllowed: this.model.sharePermissionPossible(),
				isLinkSharingAllowed: this.configModel.isShareWithLinkAllowed(),
				localSharesLabel: t('core', 'User and Groups'),
				publicSharesLabel: t('core', 'Public Links'),
				noSharingPlaceholder: t('core', 'Sharing is not allowed')
			}));

			var $shareField = this.$el.find('.shareWithField');
			if ($shareField.length) {
				$shareField.autocomplete({
					minLength: 0,
					delay: 300,
					focus: function(event) {
						event.preventDefault();
					},
					// jQuery UI sagt die Trefferzahl in einer Live-Region an -
					// bis hierher auf Englisch, mitten in einer deutschen Seite.
					messages: {
						noResults: t('core', 'No search results.'),
						results: function(anzahl) {
							return n('core',
								'%n result is available, use up and down arrow keys to navigate.',
								'%n results are available, use up and down arrow keys to navigate.',
								anzahl);
						}
					},
					// Welcher Vorschlag gerade angesteuert ist, muss am Feld
					// stehen: der Fokus bleibt im Feld, die Liste ist nur
					// verbunden (aria-activedescendant-Muster).
					open: function() {
						$shareField.attr('aria-expanded', 'true');
					},
					close: function() {
						$shareField.attr('aria-expanded', 'false').removeAttr('aria-activedescendant');
					},
					source: this.autocompleteHandler,
					select: this._onSelectRecipient,
					appendTo: '#shareTabView'
				}).data('ui-autocomplete')._renderItem = _.bind(this.autocompleteRenderItem, this);

				// Das Feld ist ein Eingabefeld mit Vorschlagsliste; ohne diese
				// Angaben ist beides fuer eine Sprachausgabe unverbunden.
				var $menue = $shareField.autocomplete('widget');
				if (!$menue.attr('id')) {
					$menue.attr('id', 'oco-share-listbox');
				}
				// Die Autovervollstaendigung legt ihr Menue mit 'role: null' an;
				// dann vergibt jQuery UI 1.10 in menu.refresh() keine
				// Eintragsrollen (die li bekommen role=presentation, die Anker
				// nichts), und die listbox stand ohne option-Kinder da. Kennt das
				// Menue die Rolle listbox, tragen die Anker role=option.
				$menue.menu('option', 'role', 'listbox').attr('role', 'listbox');
				$shareField.attr({
					role: 'combobox',
					'aria-autocomplete': 'list',
					'aria-expanded': 'false',
					'aria-controls': $menue.attr('id')
				});
				// Verwiesen wird auf den Anker mit role=option (jQuery UI gibt
				// ihm eine eindeutige id und markiert ihn mit .ui-state-focus),
				// nicht auf die Listenzeile darum. Neben den Tasten zaehlen die
				// Fokuswechsel des Menues (autoFocus waehlt ohne Tastendruck vor)
				// und jedes Oeffnen: die verzoegerte Antwort baut die Liste neu
				// auf, ein alter Verweis zeigte sonst auf einen entfernten Anker.
				var aktivMelden = function() {
					var $akt = $menue.find('.ui-state-focus');
					if (!$akt.length || !$akt.attr('id')) {
						$shareField.removeAttr('aria-activedescendant');
						return;
					}
					$shareField.attr('aria-activedescendant', $akt.attr('id'));
				};
				$shareField.on('keyup keydown autocompleteopen', aktivMelden);
				$menue.on('menufocus menublur', aktivMelden);

				// Vorschlaege ohne zu tippen: beim Klick ins Feld und beim
				// Hineintabben (das keyup der Tab-Taste landet schon im Feld),
				// mit der Pfeiltaste nach unten ohnehin. Nicht beim Fokus, den
				// das Skript selbst setzt (Oeffnen des Reiters, nach dem
				// Hinzufuegen) - sonst laege die Liste dort jedes Mal ueber den
				// Freigaben.
				var vorschlagen = function() {
					if (!$shareField.val() && !$menue.is(':visible') && !$shareField.prop('readonly')) {
						$shareField.autocomplete('search', '');
					}
				};
				$shareField.on('click', vorschlagen);
				$shareField.on('keyup', function(ereignis) {
					if (ereignis.key === 'Tab') {
						vorschlagen();
					}
				});
				// Wer nur durch das Feld tabbt, gibt nichts frei. jQuery UI 1.10
				// übernimmt beim Tabulator den markierten Vorschlag, und
				// autoFocus markiert den ersten. Seit die Liste schon beim
				// Hineintabben und beim Klick aufgeht, legte der nächste
				// Tabulator eine Freigabe an das erste vorgeschlagene Konto an,
				// mit allen Rechten (gemessen auf testoo, 09.12.2026). Bei leerem
				// Feld schließt der Tabulator deshalb nur die Liste. Getippt wird
				// wie bisher: Enter oder Tabulator übernehmen den Vorschlag.
				// Einfangphase, damit das vor dem keydown der Autovervollständigung
				// läuft.
				$shareField[0].addEventListener('keydown', function(ereignis) {
					if (ereignis.key === 'Tab' && !$.trim($shareField.val()) && $menue.is(':visible')) {
						$shareField.autocomplete('close');
					}
				}, true);
				// An den Listenenden bleibt die Markierung stehen: jQuery UI
				// hob sie dort auf, und Enter tat danach nichts mehr.
				var autocomplete = $shareField.data('ui-autocomplete');
				var bewegen = autocomplete._move;
				autocomplete._move = function(richtung, ereignis) {
					if (this.menu.element.is(':visible') && this.menu.active
						&& ((/^next/.test(richtung) && this.menu.isLastItem())
							|| (/^previous/.test(richtung) && this.menu.isFirstItem()))) {
						return;
					}
					return bewegen.apply(this, arguments);
				};
			}

			this.resharerInfoView.$el = this.$el.find('.resharerInfoView');
			this.resharerInfoView.render();

			var resharingAllowed = this.model.sharePermissionPossible();
			if (!resharingAllowed || !this.configModel.isShareWithLinkAllowed()) {
				this.$('.linkShareView').remove();
			} else {
				this._renderLinkShares();
			}

			this.shareeListView.$el = this.$el.find('.shareeListView');
			this.shareeListView.render();

			this.$el.find('.hasTooltip').tooltip();
			restoreFocus();

			return this;
		},

		_renderRemoteShareInfoPart: function() {
			var remoteShareInfo = '';
			if(this.configModel.get('isRemoteShareAllowed')) {
				var infoTemplate = this._getRemoteShareInfoTemplate();
				remoteShareInfo = infoTemplate({
					docLink: this.configModel.getFederatedShareDocLink(),
					tooltip: t('core', 'Share with people on other servers using the syntax username@example.com/owncloud')
				});
			}

			return remoteShareInfo;
		},

		_renderShareLabelPart: function () {
			var shareLabel = t('core', 'Share with users…');

			if (this.configModel.get('allowGroupSharing')) {
				if (this.configModel.get('isRemoteShareAllowed')) {
					shareLabel = t('core', 'Share with users, groups or federated users…');
				} else {
					shareLabel = t('core', 'Share with users or groups…');
				}
			} else if (this.configModel.get('isRemoteShareAllowed')) {
				shareLabel = t('core', 'Share with users or federated users…');
			}

			// Die Texte stammen aus der Zeit als Platzhalter und enden auf
			// Auslassungspunkte („…“ oder „...“ je nach Übersetzung). Als
			// Beschriftung läsen sie sich wie gekürzt.
			return shareLabel.replace(/\s*(…|\.\.\.)\s*$/, '');
		},

		/**
		 *
		 * @param {string} key - an identifier for the template
		 * @param {string} template - the HTML to be compiled by Handlebars
		 * @returns {Function} from Handlebars
		 * @private
		 */
		_getTemplate: function (key, template) {
			if (!this._templates[key]) {
				this._templates[key] = Handlebars.compile(template);
			}
			return this._templates[key];
		},

		/**
		 * returns the info template for remote sharing
		 *
		 * @returns {Function}
		 * @private
		 */
		_getRemoteShareInfoTemplate: function() {
			return this._getTemplate('remoteShareInfo', TEMPLATE_REMOTE_SHARE_INFO);
		},

		/**
		 * Returns the autocomplete item template
		 *
		 * @returns {Function}
		 * @private
		 */
		_getAutocompleteItemTemplate: function() {
			return this._getTemplate('autocompleteItem', TEMPLATE_AUTOCOMPLETE_ITEM);
		},

		/**
		 * Shows all users with whom the batch share action failed.
		 *
		 * @param {Array.<String>} users
		 * @private
		 */
		_showFailedBatchSharees: function(users) {
			var failedUsersStr = users.join(', ');
			OC.Notification.show(
				t('core', 'Could not be shared with the following users: {users}', {users: failedUsersStr}),
				{type: 'error'}
			);
		},

		/**
		 * Returns the label for the batch action
		 *
		 * @returns {string}
		 * @private
		 */
		_getBatchActionLabel: function() {
			return t('core', 'Add multiple users');
		},

		/**
		 * Displays an error, e.g. when the autocomplete doesn't have results.
		 *
		 * @param {string} title - title of the error
		 * @private
		 */
		_displayError: function(title) {
			$('.shareWithField').addClass('error')
				.attr('data-original-title', title)
				.tooltip('hide')
				.tooltip({
					placement: 'bottom',
					trigger: 'manual'
				})
				.tooltip('fixTitle')
				.tooltip('show');

			// Die Blase wird von Hand geoeffnet (trigger: 'manual') - also
			// schliesst sie auch niemand von selbst. Bisher gab es genau einen
			// Weg zurueck: den Feldinhalt unter zwei Zeichen bringen. Wer das
			// nicht tat, behielt sie fuer den Rest der Sitzung; sie liegt in
			// einem eigenen, an <body> gehaengten Kasten und stand deshalb
			// spaeter sogar ueber dem geoeffneten Link-Dialog.
			//
			// Acht Sekunden: lang genug zum Lesen eines Satzes mit
			// Suchbegriff, kurz genug, dass sie beim Weiterarbeiten nicht mehr
			// im Weg ist. Der vorherige Zeitgeber wird ersetzt, sonst
			// schliesst der aeltere die gerade erst gezeigte Meldung.
			var view = this;
			if (this._fehlerZeitgeber) {
				window.clearTimeout(this._fehlerZeitgeber);
			}
			this._fehlerZeitgeber = window.setTimeout(function () {
				view._fehlerZeitgeber = null;
				view._hideError();
			}, 8000);
		},

		/**
		 * Returns a promise which includes all fetched users for batch actions once resolved.
		 *
		 * @param {string} search - trimmed search term
		 * @returns {Promise}
		 * @private
		 */
		_getUsersForBatchAction: function(search) {
			var view = this;
			var foundUsers = [];
			var notFound = [];
			var promises = [];
			var users = Array.from(new Set(search.replace(new RegExp(this.batchActionSeparator + '\\s+', 'g'), this.batchActionSeparator).split(this.batchActionSeparator)));

			for (var i = 0; i < users.length; i++) {
				if (!users[i] || users[i] === OC.currentUser) {
					continue;
				}
				var user = users[i].trim();
				promises.push(
					$.ajax({
						url: OC.linkToOCS('apps/files_sharing/api/v1') + 'sharees',
						contentType: 'application/json',
						dataType: 'json',
						data: {
							format: 'json',
							search: user,
							perPage: 200,
							itemType: view.model.get('itemType')
						},
						context: { user: user }
					})
					.done(function (result) {
						if (result.ocs.data.exact.users.length) {
							var addShare = true;
							var shares = view.model.get('shares');
							if (!shares.length) {
								foundUsers.push(result.ocs.data.exact.users[0].value);
								return;
							}

							// filter out all sharees that are already shared with
							for (j= 0; j < shares.length; j++) {
								if (shares[j].share_type === OC.Share.SHARE_TYPE_USER
									&& result.ocs.data.exact.users[0].value.shareWith === shares[j].share_with) {
									addShare = false;
									break;
								}
							}

							if (addShare) {
								foundUsers.push(result.ocs.data.exact.users[0].value);
							}
						} else {
							notFound.push(this.user);
						}
					})
				);
			}

			return Promise.all(promises).then(function() {
				return {found: foundUsers, notFound: notFound};
			});
		}
	});

	OC.Share.ShareDialogView = ShareDialogView;

})();
