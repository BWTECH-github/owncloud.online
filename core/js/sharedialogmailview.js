/*
 * Copyright (c) 2016
 *
 * This file is licensed under the Affero General Public License version 3
 * or later.
 *
 * See the COPYING-README file.
 *
 */

(function() {
	if (!OC.Share) {
		OC.Share = {};
	}

	var TEMPLATE =
		'<form id="emailPrivateLink" class="emailPrivateLinkForm">' +
		'  <span class="emailPrivateLinkForm--sending-indicator hidden">{{sending}}</span>' +
		'  <span class="emailPrivateLinkForm--sent-indicator hidden">{{sent}}</span>' +
		'  <label class="public-link-modal--label" for="emailPrivateLinkField-{{cid}}">{{mailLabel}}</label>' +
		'  <input class="emailPrivateLinkForm--emailField full-width" id="emailPrivateLinkField-{{cid}}" />' +
		'  <div class="emailPrivateLinkForm--elements hidden">' +
		'    {{#if userHasEmail}}' +
		'    <label class="public-link-modal--toSelf">' +
		'      <input class="emailPrivateLinkForm--emailToSelf" type="checkbox"> {{toSelf}}' +
		'    </label>' +
		'    {{/if}}' +
		// Nur sichtbar, wenn im Dialog ein Passwort eingegeben wurde
		// (setPassword). Bewusst nicht vorbelegt: Stehen Link und Passwort
		// in derselben Mail, schützt das Passwort vor niemandem, der sie
		// lesen kann. Wer es trotzdem so will, entscheidet das hier selbst.
		'    <div class="emailPrivateLinkForm--passwordRow hidden">' +
		'      <label class="public-link-modal--toSelf">' +
		'        <input class="emailPrivateLinkForm--withPassword" type="checkbox" aria-describedby="withPasswordHint-{{cid}}"> {{withPassword}}' +
		'      </label>' +
		'      <p class="emailPrivateLinkForm--passwordHint" id="withPasswordHint-{{cid}}">{{withPasswordHint}}</p>' +
		'    </div>' +
		'    <label class="public-link-modal--label" for="emailBodyPrivateLinkField-{{cid}}">{{mailMessageLabel}}</label>' +
		'    <textarea class="public-link-modal--input emailPrivateLinkForm--emailBodyField" id="emailBodyPrivateLinkField-{{cid}}" rows="3" placeholder="{{mailBodyPlaceholder}}"></textarea>' +
		'  </div>' +
		'</form>';

	/**
	 * @class OCA.Share.ShareDialogMailView
	 * @member {OC.Share.ShareItemModel} model
	 * @member {jQuery} $el
	 * @memberof OCA.Sharing
	 * @classdesc
	 *
	 * Represents the GUI of the share dialogue
	 *
	 */
	var ShareDialogMailView = OC.Backbone.View.extend({
		/** @type {string} **/
		id: 'shareDialogMailView',

		events: {
			"keydown .emailPrivateLinkForm--emailBodyField" : "expandMailBody"
		},

		/** @type {array} **/
		_addresses: [],

		/** @type {Function} **/
		_template: undefined,

		initialize: function(options) {
			_.bindAll(this, 'render', '_afterRender');
			var _this = this;
			this.render = _.wrap(this.render, function(render) {
				render();
				_this._afterRender();
				return _this;
			});

			if (!_.isUndefined(options.itemModel)) {
				this.itemModel = options.itemModel;
			} else {
				throw 'missing OC.Share.ShareItemModel';
			}
		},

		toggleMailElements: function() {
			var $emailElements = this.$el.find('.emailPrivateLinkForm--elements');

			if (this._addresses.length > 0 && $emailElements.is(":hidden")) {
				$emailElements.slideDown();
			} else if (this._addresses.length === 0 && $emailElements.is(":visible")) {
				$emailElements.slideUp();
			}
			// Der Linkdialog benennt danach seinen Hauptknopf um.
			this.trigger('addresses', this._addresses.length);
		},

		/**
		 * Steht im Dialog ein Passwort, erscheint das Kaestchen "Passwort in
		 * der E-Mail mitschicken". Der Wert selbst kommt beim Senden vom
		 * Linkdialog (sendEmails) - er ist nur dort bekannt.
		 *
		 * @param {String} password
		 */
		setPassword: function(password) {
			this.$el.find('.emailPrivateLinkForm--passwordRow').toggleClass('hidden', !password);
		},

		expandMailBody: function(event) {
			var $emailBody = this.$el.find('.emailPrivateLinkForm--emailBodyField');
			$emailBody.css('minHeight', $emailBody[0].scrollHeight - 12);

			if (event.keyCode == 13) {
				event.stopPropagation();
			}
		},

		/**
		 * Send the link share information by email
		 *
		 * @param {Object} mail
		 */
		_sendEmailPrivateLink: function(mail) {
			var deferred           = $.Deferred();
			var $formSentIndicator = this.$el.find('.emailPrivateLinkForm--sent-indicator');
			if(mail.toSelf === true) {
				this._addAddress(OC.getCurrentUser().email);
			}
			var params = {
				recipients : this._addresses,
				personalNote : mail.body,
				link : this.model.getLink(),
				format:'json'
			};
			if (mail.password) {
				params.password = mail.password;
			}
			$.post(
				OC.linkToOCS('apps/files_sharing/api/v1') + 'notification/notify-public-link-by-email',
				params,
				function(result) {
					if (result.ocs.meta.statuscode !== 100) {
						deferred.reject({
							message: result.ocs.meta.message
						});
					} else {
						$formSentIndicator.removeClass('hidden');
						setTimeout(function() {
							deferred.resolve();
							$formSentIndicator.addClass('hidden');
						}, 2000);
					}
			}).fail(function(error) {
				return deferred.reject(error);
			});
			return deferred.promise();
		},

		validateEmail: function(email) {
			if (email.length === 0)
				return true

			return OC.validateEmail(email);
		},

		/**
		 * @param {String} [password] das im Dialog eingegebene Passwort; geht
		 *                            nur mit, wenn das Kaestchen dazu an ist
		 */
		sendEmails: function(password) {
			var $formItems         = this.$el.find('.emailPrivateLinkForm input, .emailPrivateLinkForm textarea');
			var $formSendIndicator = this.$el.find('.emailPrivateLinkForm--sending-indicator');
			var mitPasswort        = !!password && this.$el.find('.emailPrivateLinkForm--withPassword').is(':checked');
			var  mail = {
				 to      : this._addresses.join(','),
				 toSelf : this.$el.find('.emailPrivateLinkForm--emailToSelf').is(':checked'),
				 body    : this.$el.find('.emailPrivateLinkForm--emailBodyField').val(),
				 password : mitPasswort ? password : ''
			};

			var deferred = $.Deferred();

			if (mail.to !== '') {
				$formItems.prop('disabled', true);
				$formSendIndicator.removeClass('hidden');
				this._sendEmailPrivateLink(mail).done(function() {
					$formItems.prop('disabled', false);
					$formSendIndicator.addClass('hidden');
					deferred.resolve();
				}).fail(function(error) {
					OC.dialogs.info(error.message, t('core', 'An error occurred while sending email'));
					$formSendIndicator.addClass('hidden');
					$formItems.prop('disabled', false);
					deferred.reject();
				});
			} else {
				deferred.resolve();
			}

			return deferred.promise();
		},

		render: function() {
			// make sure this is empty
			this._addresses = [];

			this.$el.html(this.template({
				cid                 : this.cid,
				userHasEmail        : !!OC.getCurrentUser().email,
				mailPlaceholder     : t('core', 'Email link to person'),
				toSelf             : t('core', 'Send copy to self'),
				mailLabel           : t('core', 'Send link via email'),
				withPassword        : t('core', 'Include the password in the email'),
				withPasswordHint    : t('core', 'It is safer to share the password separately, for example by phone.'),
				mailMessageLabel    : t('core', 'Personal message'),
				mailBodyPlaceholder : t('core', 'Add personal message'),
				sending             : t('core', 'Sending') + ' ...',
				sent                : t('core', 'E-Mail sent') + '!'
			}));

			this.delegateEvents();
			return this;

		},

		_afterRender: function () {
			var _this = this;

			this.$el.find('.emailPrivateLinkForm--emailField').select2({
				containerCssClass: 'emailPrivateLinkForm--dropDown',
				tags: true,
				tokenSeparators:[","],
				// Ohne Eingabe stünde sonst eine leere Zeile in der Liste.
				minimumInputLength: 1,
				xhr: null,
				query: function(query) {
					// directly from search
					var data = [{
						"id": query.term,
						"text" : query.term,
						"disabled" : !_this.validateEmail(query.term)
					}];

					// return query data ASAP
					query.callback({results: data});

					if (query.term.length >= OC.getCapabilities().files_sharing.search_min_length) {
						if (this.xhr != null)
							this.xhr.abort();

						var xhr = $.get(OC.filePath('core', 'ajax', 'share.php'), {
							'fetch' : 'getShareWithEmail',
							'search': query.term
						}).done(function(result) {
							// enrich with share results
							ajaxData  = _.map(result.data, function(item) {
								return {
									'id'   : item.email,
									'text' : item.displayname + ' (' + item.email + ')'
								}
							});

							query.callback({results: data.concat(ajaxData)});
						})
						this.xhr = xhr;
					}
				}
			}).on("change", function(e) {
				if (e.added)
					_this._addAddress(e.added.id);

				if (e.removed)
					_this._removeAddress(e.removed.id);

				_this.toggleMailElements();
			});
		},

		_addAddress: function( email ) {
			this._addresses.push( email.toLowerCase() )
		},

		_removeAddress: function( email ) {
			this._addresses = _.without(this._addresses, email.toLowerCase() )
		},

		/**
		 * @returns {Function} from Handlebars
		 * @private
		 */
		template: function(data) {
			if (!this._template) {
				this._template = Handlebars.compile(TEMPLATE);
			}
			return this._template(data);
		}

	});

	OC.Share.ShareDialogMailView = ShareDialogMailView;

})();
