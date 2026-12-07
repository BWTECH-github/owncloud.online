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
	
	// Das Symbol haengt in einem eigenen span, nicht am Knopf: die Schale gibt
	// jedem Inhaltsknopf einen Hintergrund als Kurzform - der loeschte das
	// background-image mit, und es blieben vier weisse Pillen. Dieselbe Bauart
	// wie die uebrigen Symbolknoepfe der Linkkarte
	// (.link-entry--icon-button, sharedialoglinklistview.js).
	// Der Name steht als aria-label da: title allein benennt nichts, das
	// Tooltip-Plugin raeumt ihn nach data-original-title weg.
	var TEMPLATE =
			'<button type="button" class="link-entry--icon-button pop-up hasTooltip"' +
			'	aria-label="{{shareToolTipTwitter}}" title="{{shareToolTipTwitter}}"' +
			'	data-url="https://twitter.com/intent/tweet?url={{reference}}">' +
			'	<span class="icon icon-social-twitter"></span>' +
			'</button>' +
			'<button type="button" class="link-entry--icon-button pop-up hasTooltip"' +
			'	aria-label="{{shareToolTipFacebook}}" title="{{shareToolTipFacebook}}"' +
			'	data-url="https://www.facebook.com/sharer/sharer.php?u={{reference}}">' +
			'	<span class="icon icon-social-facebook"></span>' +
			'</button>' +
			'<button type="button" class="link-entry--icon-button pop-up hasTooltip"' +
			'	aria-label="{{shareToolTipDiaspora}}" title="{{shareToolTipDiaspora}}"' +
			'	data-url="https://sharetodiaspora.github.io/?url={{reference}}">' +
			'	<span class="icon icon-social-diaspora"></span>' +
			'</button>' +
			'<button type="button" class="link-entry--icon-button pop-up hasTooltip"' +
			'	aria-label="{{shareToolTipMail}}" title="{{shareToolTipMail}}"' +
			'	data-url="mailto:?body={{reference}}">' +
			'	<span class="icon icon-mail-grey"></span>' +
			'</button>'
		;
	
	/**
	 * @class OCA.Share.ShareDialogLinkSocialView
	 * @member {OC.Share.ShareModel} model
	 * @member {jQuery} $el
	 * @memberof OCA.Sharing
	 * @classdesc
	 *
	 * Represents the GUI of the share dialogue
	 *
	 */
	var ShareDialogLinkSocialView = OC.Backbone.View.extend({
		/** @type {string} **/
		id: 'shareDialogLinkSocialView',

		/** @type {OC.Share.ShareConfigModel} **/
		configModel: undefined,

		/** @type {Function} **/
		_template: undefined,

		events: {
			"click .pop-up": 'onPopUpClick'
		},

		initialize: function(options) {
			var view = this;

			if(!_.isUndefined(options.configModel)) {
				this.configModel = options.configModel;
			} else {
				throw 'missing OC.Share.ShareConfigModel';
			}
		},

		onPopUpClick: function(event) {
			// currentTarget, nicht target: geklickt wird jetzt meist das
			// Symbol-span im Knopf.
			var $knopf = $(event.currentTarget);
			var url = $knopf.data('url');
			$knopf.tooltip('hide');
			if (url) {
				var width = 600;
				var height = 400;
				var left = (screen.width/2)-(width/2);
				var top = (screen.height/2)-(height/2);

				window.open(url, 'name', 'width=' + width + ', height=' + height + ', top=' + top + ', left=' + left);
			}
		},

		render: function() {
			this.$el.html(this.template({
				cid: this.cid,
				reference: this.model.getLink(),
				shareToolTipTwitter: t('core', 'Share to Twitter. Opens in a new window.'),
				shareToolTipFacebook: t('core', 'Share to Facebook. Opens in a new window.'),
				shareToolTipDiaspora: t('core', 'Share to Diaspora. Opens in a new window.'),
				shareToolTipMail: t('core', 'Share via email. Opens your mail client.')
			}));

			// Ohne Angabe gilt 'hover focus' - die Blase erscheint damit auch
			// bei Tastaturfokus (WCAG 1.4.13 zusammen mit OCO.tameTooltips).
			this.$el.find('.hasTooltip').tooltip();

			this.delegateEvents();

			return this;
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

	OC.Share.ShareDialogLinkSocialView = ShareDialogLinkSocialView;

})();
