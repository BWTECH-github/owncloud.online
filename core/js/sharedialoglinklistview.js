/*
 * Copyright (c) 2015
 *
 * This file is licensed under the Affero General Public License version 3
 * or later.
 *
 * See the COPYING-README file.
 *
 */

(function () {
	if (!OC.Share) {
		OC.Share = {};
	}

	var TEMPLATE =
		'<span class="icon-loading-small hidden"></span>' +
		'<ul class="link-shares">' +
		'{{#each shares}}' +
		'<li class="link-entry" data-id="{{id}}">' +
			'<span class="link-entry--icon icon-public-white"></span>' +
			// title tragt den VOLLEN Namen. Die Zelle ist im Detailbereich
			// nur rund 100 px breit (bei 375 px sogar 75 px) und schneidet mit
			// Ellipse ab: aus "jt-link-passwort" wurde "jt-link-passw...",
			// aus vier aehnlich benannten Links vier ununterscheidbare
			// Eintraege. Ein title-Attribut gab es nicht, also auch keinen
			// Tooltip - der Name war schlicht nicht mehr zu erfahren. Die
			// Tooltip-Bindung unten (find('[title]')) greift ihn automatisch
			// auf.
			'<span class="link-entry--title" title="{{linkTitle}}">{{linkTitle}}</span>' +
			// Merkmale des Links: Passwort und Ablaufdatum.
			//
			// Ohne sie sahen alle Eintraege gleich aus - ob ein Link ein
			// Passwort hat oder wann er ablaeuft, erfuhr man erst, wenn man ihn
			// einzeln ueber das Zahnrad oeffnete. Die Daten lagen laengst im
			// Modell (encryptedPassword, expireDate), sie wurden nur nirgends
			// gezeigt.
			//
			// Bewusst als <img> mit width/height statt als Symbolklasse: die
			// .icon-*-Klassen liefern nur ein Hintergrundbild, ihre Groesse
			// kaeme aus einer Regel, die es fuer diese Stelle nicht gibt - ein
			// leerer <span> waere 0x0 gross und unsichtbar geblieben.
			'{{#if hasPassword}}' +
			'<img class="link-entry--flag" style="flex:0 0 auto;margin-right:6px" width="16" height="16" src="{{../passwordIcon}}" alt="{{../passwordLabel}}" title="{{../passwordLabel}}" />' +
			'{{/if}}' +
			'{{#if expireLabel}}' +
			'<img class="link-entry--flag" style="flex:0 0 auto;margin-right:6px" width="16" height="16" src="{{../expireIcon}}" alt="{{expireLabel}}" title="{{expireLabel}}" />' +
			'{{/if}}' +
			// Das Feld traegt die Freigabe-Adresse. Es steht ausserhalb des
			// Bildes (.minify in apps/files_sharing/css/sharetabview.css) und
			// ist die Vorlage fuer den Kopieren-Knopf. Frueher stand hier
			// aria-hidden="true" - damit war die Adresse fuer eine
			// Sprachausgabe NIRGENDS zu lesen: der Kopieren-Knopf legt sie in
			// die Zwischenablage, zu sehen ist sie nicht. Jetzt hat sie einen
			// Namen ({{urlLabel}} = "Link"; der wurde ohnehin schon in die
			// Vorlage gereicht und blieb ungenutzt) und ist im Lesemodus
			// erreichbar. tabindex="-1" bleibt: ein Halt ausserhalb des Bildes
			// waere ein Fokus, den niemand sieht.
			'<div class="minify"><input id="linkText-{{../cid}}-{{id}}" class="linkText" type="text" readonly="readonly" tabindex="-1" aria-label="{{../urlLabel}}" value="{{link}}" /></div>' +
			// OC-WCAG-276: die vier Aktionen sind <button type="button">, nicht <div> -
			// sonst sind sie per Tastatur gar nicht erreichbar (SC 2.1.1). Der Name
			// steht als aria-label: das title-Attribut wird vom Tooltip-Plugin zur
			// Laufzeit nach data-original-title verschoben und ist dann leer, der
			// span.hidden ist display:none - beide liefern keinen barrierefreien
			// Namen (SC 4.1.2). title bleibt fuer den sichtbaren Maus-Tooltip.
			'<button type="button" class="link-entry--icon-button clipboardButton" data-clipboard-target="#linkText-{{../cid}}-{{id}}" aria-label="{{../copyToClipboardText}}" title="{{../copyToClipboardText}}">' +
			'	<span class="icon icon-clippy-dark"></span>' +
			'	<span class="hidden">{{../copyToClipboardText}}</span>' +
			'</button>' +
			'<button type="button" class="link-entry--icon-button editLink" aria-label="{{../editLinkText}}" title="{{../editLinkText}}">' +
			'	<span class="icon icon-settings-dark"></span>' +
			'	<span class="hidden">{{../editLinkText}}</span>' +
			'</button>' +
			'{{#if ../socialShareEnabled}}' +
			'<button type="button" class="link-entry--icon-button shareLink" aria-label="{{../shareText}}" title="{{../shareText}}">' +
			'	<span class="icon icon-shared"></span>' +
			'	<span class="hidden">{{../shareText}}</span>' +
			'</button>' +
			'{{/if}}' +
			'<button type="button" class="link-entry--icon-button removeLink" aria-label="{{../removeLinkText}}" title="{{../removeLinkText}}">' +
			'	<span class="icon icon-delete"></span>' +
			'	<span class="hidden">{{../removeLinkText}}</span>' +
			'</button>' +
			'{{#if ../socialShareEnabled}}' +
			'<div class="socialShareContainer hidden"></div>' +
			'{{/if}}' +
		'</li>' +
		'{{/each}}' +
		'</ul>' +
		'{{#if noShares}}' +
		'<div class="empty-message">{{noSharesMessage}}</div>' +
		'{{/if}}' +
		'<div class="clear-both">' +
		'	<button class="addLink">{{addLinkText}}</button>' +
		'</div>' +
		'<div class="privacyWarningMessage">{{privacyWarningMessage}}</div>';

	/**
	 * @class OCA.Share.ShareDialogLinkListView
	 * @member {OC.Share.ShareItemModel} model
	 * @member {jQuery} $el
	 * @memberof OCA.Sharing
	 * @classdesc
	 *
	 * Represents the GUI of the share dialogue
	 *
	 */
	var ShareDialogLinkListView = OC.Backbone.View.extend({
		/** @type {string} **/
		id: 'shareDialogLinkList',

		className: 'shareDialogLinkList',

		/** @type {OCA.Files.FileInfoModel} **/
		fileInfoModel: undefined,

		/** @type {OC.Share.ShareConfigModel} **/
		configModel: undefined,

		/** @type {OC.Share.ShareItemModel} **/
		itemModel: undefined,

		/** @type {Function} **/
		_template: undefined,

		events: {
			'click .addLink': 'onAddButtonClick',
			'click .editLink': 'onEditButtonClick',
			'click .removeLink': 'onRemoveButtonClick',
			'click .shareLink': 'onShareButtonClick'
		},

		initialize: function (options) {
			var view = this;

			// if any item in the list changes, render the whole thing
			this.collection.on('change update delete', function() {
				view.render();
			});

			if (!_.isUndefined(options.itemModel)) {
				this.itemModel = options.itemModel;
				this.fileInfoModel = this.itemModel.getFileInfo();
				this.configModel = this.itemModel.configModel;
			} else {
				throw 'missing OC.Share.ShareItemModel';
			}
		},

		onRemoveButtonClick: function (ev) {
			var $target = $(ev.target);
			var linkId = $target.closest('.link-entry').attr('data-id');

			var linkModel = this.collection.get(linkId);
			var linkTitle = (linkModel.attributes.name) ? linkModel.attributes.name : linkModel.attributes.token;

			if (!linkModel) {
				return;
			}

			// Die Rueckfrage sprach drei Sprachen fuer eine Handlung: der
			// ausloesende Knopf hiess "Entfernen", der Rumpf sagte
			// "<Name> loeschen" (Katalogschluessel "Delete {link}") und die
			// Knoepfe hiessen "Nein"/"Ja". Wer "Ja" liest, muss aus dem Titel
			// erraten, wozu er zustimmt - und "loeschen" klingt endgueltiger
			// als das, was hier geschieht (der Link geht weg, die Datei
			// bleibt).
			//
			// Jetzt steht die Handlung im Titel UND auf dem Knopf, mit
			// demselben Wort wie am ausloesenden Knopf (WCAG 3.2.4). Der
			// Rumpf nennt nur noch, WORUM es geht - genau wie die Rueckfrage
			// vor dem Verschieben in den Papierkorb, die die Dateinamen
			// auffuehrt und die Handlung im Titel traegt.
			OCdialogs.confirm(
				linkTitle,
				t('core', 'Remove link'),
				function(cb) {
					if (cb) {
						linkModel.destroy();
					}
				},
				true,
				t('core', 'Cancel'),
				t('core', 'Remove')
			);

		},

		_generateName: function() {
			var index = 1;
			var baseName = OC.getCapabilities()['files_sharing']["public"]["defaultPublicLinkShareName"];
			var name = baseName;

			while (this.collection.findWhere({name: name})) {
				index++;
				name = baseName + ' (' + index + ')';
			}

			return name;
		},

		onAddButtonClick: function () {
			var newShare = new OC.Share.ShareModel({
				name: this._generateName(),
				password: '',
				permissions: OC.PERMISSION_READ,
				expireDate: this.configModel.getDefaultExpirationDateString(),
				shareType: OC.Share.SHARE_TYPE_LINK,
				itemType: this.itemModel.get('itemType'),
				itemSource: this.itemModel.get('itemSource')
			});
			this._showPopupForShare(newShare);
		},

		onEditButtonClick: function (ev) {
			var $target = $(ev.target);
			var linkId = $target.closest('.link-entry').attr('data-id');

			var linkModel = this.collection.get(linkId);
			if (!linkModel) {
				return;
			}

			this._showPopupForShare(linkModel);
		},

		onShareButtonClick: function (ev) {
			var $target = $(ev.target);
			var $li = $target.closest('.link-entry');
			var linkId = $li.attr('data-id');
			var $container = $li.find('.socialShareContainer');

			var linkModel = this.collection.get(linkId);
			if (!linkModel) {
				return;
			}

			if ($container.is(':empty')) {
				if (this.configModel.isSocialShareEnabled()) {
					var socialView = new OC.Share.ShareDialogLinkSocialView({
						model: linkModel,
						configModel: this.configModel
					});
					socialView.render();
					$container.append(socialView.$el);
					$container.removeClass('hidden');
				}
			} else {
				$container.toggleClass('hidden', !$container.hasClass('hidden'));
			}
		},

		_showPopupForShare: function(model) {
			var self = this;
			var popupView = new OC.Share.ShareDialogLinkShareView({
				model: model,
				configModel: this.configModel,
				// pass in legacy stuff...
				itemModel: this.itemModel
			});

			popupView.once('saved', function() {
				// add/update in collection on success
				self.collection.add(model);
			});
			popupView.show();
		},

		_formatItem: function(model) {
			// Ablaufdatum in der Sprache des Nutzers. Gespeichert wird es als
			// 'YYYY-MM-DD' (siehe sharemodel.js, parse) - so, wie es die
			// Ablaufansicht bereits liest.
			var ablauf = model.get('expireDate');
			var ablaufText = '';
			if (ablauf) {
				var m = moment(ablauf, 'YYYY-MM-DD');
				ablaufText = t('core', 'Expiration') + ': '
					+ (m.isValid() ? m.format('L') : String(ablauf));
			}
			return _.extend(model.toJSON(), {
				linkTitle: model.get('name') || model.get('token'),
				link: this._makeLink(model),
				hasPassword: !!model.get('encryptedPassword'),
				expireLabel: ablaufText
			});
		},

		_makeLink: function(model) {
			var link = '';
			if (!model.get('token')) {
				var preTokenLink = OC.getProtocol() + '://' + OC.getHost();
				var fullPath = this.fileInfoModel.get('path') + '/' +
					this.fileInfoModel.get('name');
				var location = '/' + OC.currentUser + '/files' + fullPath;
				var type = this.fileInfoModel.isDirectory() ? 'folder' : 'file';
				link = preTokenLink + OC.linkTo('', 'public.php') + '?service=files&' +
					type + '=' + encodeURIComponent(location);
			} else {
				link = model.getLink();
			}
			return link;
		},

		render: function () {
			// Fokus ueber das Neuzeichnen retten; ohne Treffer (Link entfernt)
			// auf "Link erstellen"
			var restoreFocus = OC.Util.holdFocus(this.$el, '.link-entry .clipboardButton, .addLink');
			this.$el.attr('data-focus-fallback', '.addLink');
			this.$el.html(this.template({
				cid: this.cid,
				urlLabel: t('core', 'Link'),
				passwordIcon: OC.imagePath('core', 'actions/password'),
				passwordLabel: t('core', 'Password'),
				expireIcon: OC.imagePath('core', 'actions/time'),
				addLinkText: t('core', 'Create public link'),
				editLinkText: t('core', 'Edit'),
				removeLinkText: t('core', 'Remove'),
				copyToClipboardText: t('core', 'Copy to clipboard'),
				shareText: t('core', 'Social share'),
				socialShareEnabled: this.configModel.isSocialShareEnabled(),
				noShares: !this.collection.length,
				noSharesMessage: t('core', 'There are currently no link shares, you can create one'),
				privacyWarningMessage: t('core', 'Anyone with the link has access to the file/folder'),
				shares: this.collection.map(_.bind(this._formatItem, this))
			}));

			this.$el.find('[title]').tooltip();

			var clipboard = new ClipboardJS('#' + this.id + ' .clipboardButton');
			clipboard.on('success', function (e) {
				var $input = $(e.trigger);
				$input.tooltip({
					placement: 'bottom',
					trigger: 'manual',
					title: t('core', 'Copied!')
				});
				$input.tooltip('show');
				_.delay(function () {
					$input.tooltip('hide');
				}, 3000);
				// clipboard.js markiert zum Kopieren den Text im Zielfeld und
				// verschiebt damit den Fokus dorthin. Das Feld traegt seit
				// OC-WCAG-275 tabindex="-1" und aria-hidden="true" und ist optisch
				// auf 1px zusammengefaltet: der Fokusring verschwaende, ein
				// Screenreader haette nichts anzusagen, und die naechste
				// Tabulatortaste startete eine Position zu frueh. clearSelection
				// gibt den Fokus an den Knopf zurueck, den der Nutzer betaetigt hat.
				// Nur im Erfolgszweig - im Fehlerzweig ("Strg-C zum Kopieren")
				// wird die Auswahl im Feld gebraucht.
				e.clearSelection();
			});
			clipboard.on('error', function (e) {
				var $input = $(e.trigger);
				var actionMsg = '';
				if (bowser.ios) {
					actionMsg = t('core', 'Not supported!');
				} else if (bowser.mac) {
					actionMsg = t('core', 'Press ⌘-C to copy.');
				} else {
					actionMsg = t('core', 'Press Ctrl-C to copy.');
				}

				$input.tooltip({
					placement: 'bottom',
					trigger: 'manual',
					title: actionMsg
				});
				$input.tooltip('show');
				_.delay(function () {
					$input.tooltip('hide');
				}, 3000);
			});

			this.delegateEvents();
			restoreFocus();

			return this;
		},

		/**
		 * @returns {Function} from Handlebars
		 * @private
		 */
		template: function (data) {
			if (!this._template) {
				this._template = Handlebars.compile(TEMPLATE);
			}
			return this._template(data);
		}

	});

	OC.Share.ShareDialogLinkListView = ShareDialogLinkListView;

})();
