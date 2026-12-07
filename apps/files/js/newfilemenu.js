/*
 * Copyright (c) 2014
 *
 * This file is licensed under the Affero General Public License version 3
 * or later.
 *
 * See the COPYING-README file.
 *
 */

/* global Files */

(function() {

	// role="menu"/"menuitem" gehoeren zusammen mit dem aria-haspopup="menu"
	// des Knopfes (core/js/owncloud-online-screens.js). Der Knopf kuendigte
	// ein Menue an, im Baum stand aber eine gewoehnliche Liste - eine
	// Sprachausgabe sagte "Menue" an und fand danach keins. Die Liste traegt
	// die Rolle jetzt, die Eintraege ihre.
	var TEMPLATE_MENU =
		'<ul role="menu">' +
		'<li role="none">' +
		// Ein <button> statt des frueheren <label for="file_upload_start">: ein
		// Label ist nicht fokussierbar, der Eintrag war also per Tastatur nicht
		// bedienbar. Das Weiterreichen des Klicks an das Dateifeld, das der
		// Browser beim Label uebernommen hat, macht jetzt _onClickAction.
		// [OC-WCAG-270]
		'<button type="button" role="menuitem" class="menuitem" data-action="upload" title="{{uploadMaxHumanFilesize}}"><span class="svg icon icon-upload"></span><span class="displayname">{{uploadLabel}}</span></button>' +
		'</li>' +
		'{{#each items}}' +
		'<li role="none">' +
		'<a href="#" class="menuitem" role="menuitem" data-templatename="{{templateName}}" data-filetype="{{fileType}}" data-action="{{id}}"><span class="icon {{iconClass}} svg"></span><span class="displayname">{{displayName}}</span></a>' +
		'</li>' +
		'{{/each}}' +
		'</ul>';

	var TEMPLATE_FILENAME_FORM =
		'<form class="filenameform" autocapitalize="none">' +
		'<label class="hidden-visually" for="{{cid}}-input-{{fileType}}">{{fileName}}</label>' +
		'<input id="{{cid}}-input-{{fileType}}" type="text" value="{{fileName}}" autocomplete="off">' +
		'<div class="action-menu">' +
		'<button type="button" class="cancel"> {{cancelLabel}} </button>' +
		'<button type="submit" class="create primary"> {{createLabel}} </button>' +
		'</div>' +
		'</form>';

	/**
	 * Construct a new NewFileMenu instance
	 * @constructs NewFileMenu
	 *
	 * @memberof OCA.Files
	 */
	var NewFileMenu = OC.Backbone.View.extend({
		tagName: 'div',
		className: 'newFileMenu popovermenu bubble hidden open menu',

		events: {
			'click .menuitem': '_onClickAction',
			'keydown': '_onKeyDown',
		},

		/**
		 * @type OCA.Files.FileList
		 */
		fileList: null,

		/**
		 * Ereignis-Namensraum dieser Instanz für die Bindung am Upload-Feld.
		 * @type String
		 */
		_uploadEventNamespace: null,

		initialize: function(options) {
			var self = this;
			// Das Dateifeld, an das „Hochladen“ den Klick weiterreicht. Ohne
			// Angabe das der Dateiliste; „Neu“ außerhalb eines Ordners
			// (apps/files/js/neu.js) bringt ein eigenes mit, das in den
			// Stammordner lädt.
			this._uploadElement = (options && options.uploadElement) || '#file_upload_start';
			var $uploadEl = $(this._uploadElement);
			if ($uploadEl.length) {
				// Das Upload-Feld liegt außerhalb des Menüs und überlebt es.
				// Ohne eigenen Namensraum bliebe die Bindung samt Verweis auf das
				// Menü (und darüber auf die Dateiliste) nach remove() bestehen.
				this._uploadEventNamespace = '.newfilemenu-' + this.cid;
				$uploadEl.on('fileuploadstart' + this._uploadEventNamespace, function() {
					self.trigger('actionPerformed', 'upload');
				});
			} else {
				console.warn('Missing upload element "file_upload_start"');
			}

			this.fileList = options && options.fileList;

			this._menuItems = [{
				id: 'folder',
				displayName: t('files', 'Folder'),
				templateName: t('files', 'New folder'),
				iconClass: 'icon-folder',
				fileType: 'folder',
				actionHandler: function(name) {
					self.fileList.createDirectory(name);
				}
		        }];

			OC.Plugins.attach('OCA.Files.NewFileMenu', this);
		},

		/**
		 * Entfernt das Menü und löst alle Bindungen, die es außerhalb seines
		 * eigenen Elements gesetzt hat.
		 */
		remove: function() {
			if (this._uploadEventNamespace) {
				$(this._uploadElement).off(this._uploadEventNamespace);
				this._uploadEventNamespace = null;
			}
			OC.Plugins.detach('OCA.Files.NewFileMenu', this);
			return OC.Backbone.View.prototype.remove.apply(this, arguments);
		},

		template: function(data) {
			if (!OCA.Files.NewFileMenu._TEMPLATE) {
				OCA.Files.NewFileMenu._TEMPLATE = Handlebars.compile(TEMPLATE_MENU);
			}
			return OCA.Files.NewFileMenu._TEMPLATE(data);
		},

		/**
		 * Event handler whenever an action has been clicked within the menu
		 *
		 * @param {Object} event event object
		 */
		_onClickAction: function(event) {
			var $target = $(event.target);

			if($target.hasClass('cancel') || $target.hasClass('create')){
				return;
			}

			if (!$target.hasClass('menuitem')) {
				$target = $target.closest('.menuitem');
			}
			var action = $target.attr('data-action');
			// Der Eintrag war frueher ein <label for="file_upload_start">; den
			// Klick auf das versteckte Dateifeld hat dabei der Browser
			// weitergereicht. Seit er ein <button> ist - damit er per Tastatur
			// ueberhaupt erreichbar ist - muss das hier geschehen. Der Aufruf
			// steht im selben Ereignis wie die Nutzeraktion, die
			// Nutzeraktivierung bleibt also erhalten und der Dateidialog des
			// Betriebssystems oeffnet sich. Die Upload-Logik selbst liegt
			// weiterhin in file-upload.js und filelist.js. [OC-WCAG-270]
			if (action === 'upload') {
				var uploadField = $(this._uploadElement).get(0);
				if (uploadField) {
					uploadField.click();
				}
				OC.hideMenus();
			} else {
				event.preventDefault();
				this.$el.find('.menuitem.active').removeClass('active');
				$target.addClass('active');
				this._promptFileName($target);
			}
		},

		_promptFileName: function($target) {
			var self = this;
			if (!OCA.Files.NewFileMenu._TEMPLATE_FORM) {
				OCA.Files.NewFileMenu._TEMPLATE_FORM = Handlebars.compile(TEMPLATE_FILENAME_FORM);
			}

			if ($target.find('form').length) {
				$target.find('input[type=text]').focus();
				return;
			}

			// discard other forms
			this.$el.find('form').remove();
			this.$el.find('.displayname').removeClass('hidden');

			$target.find('.displayname').addClass('hidden');

			var newName = $target.attr('data-templatename');
			var fileType = $target.attr('data-filetype');
			var $form = $(OCA.Files.NewFileMenu._TEMPLATE_FORM({
				fileName: newName,
				cid: this.cid,
				fileType: fileType,
				cancelLabel: t('files', 'Cancel'),
				createLabel: t('files', 'Create')
			}));

			//this.trigger('actionPerformed', action);
			$target.append($form);

			// here comes the OLD code
			var $input = $form.find('input[type=text]');
			// Fehler am Namen werden angesagt (WCAG 4.1.3): der Kasten unter dem
			// Feld haengt zwar per aria-describedby am Feld, Sprachausgaben lesen
			// ihn aber nur beim Betreten des Feldes - der Fokus bleibt darin.
			var $ansage = $('<span class="hidden-visually" role="status" aria-live="polite"></span>');
			$form.append($ansage);

			var lastPos;
			var checkInput = function () {
				var filename = $input.val().trim();
				try {
					if (!Files.isFileNameValid(filename)) {
						// Files.isFileNameValid(filename) throws an exception itself
					} else if (self.fileList.inList(filename)) {
						throw t('files', '{newname} already exists', {newname: filename});
					} else {
						return true;
					}
				} catch (error) {
					$input.attr('title', error);
					// placement 'bottom' + container 'body' statt 'right':
					// das Menue "+ Neu" sitzt rechtsbuendig in der Kopfzeile,
					// rechts vom Eingabefeld war kein Platz mehr. Der Kasten
					// wurde dort auf Wortbreite gequetscht (gemessen 67 px
					// breit, 109 px hoch, jedes Wort in einer eigenen Zeile)
					// und ragte ueber den rechten Fensterrand hinaus. Unter dem
					// Feld ist Platz; container 'body' nimmt den Kasten
					// ausserdem aus dem Menue heraus, sodass Bootstrap ihn am
					// Sichtfenster ausrichten und nicht abschneiden kann.
					$input.tooltip({placement: 'bottom', container: 'body', trigger: 'manual'});
					$input.tooltip('fixTitle');
					$input.tooltip('show');
					$input.addClass('error').attr('aria-invalid', 'true');
					if ($ansage.text() !== String(error)) {
						$ansage.text(String(error));
					}
				}
				return false;
			};

			var closeForm = function (){
				// destroy statt nichts: mit container 'body' steht der
				// Fehlerkasten im Dokumentrumpf und bliebe nach dem Entfernen
				// des Formulars als Leiche stehen.
				$input.tooltip('destroy');
				$form.remove();
				$target.find('.displayname').removeClass('hidden');
			};


			// verify filename on typing
			//
			// 'input' zusaetzlich zu 'keyup': beim Einfuegen ueber das
			// Kontextmenue oder per Drag&Drop feuert kein keyup - ein so
			// eingesetzter Name (etwa mit "/" oder "\\") blieb bis zum Enter
			// unbeanstandet, obwohl der getippte sofort gemeldet wird.
			$input.on('keyup input', function(e) {
				if (e.type === 'keyup' && e.key === 'Escape') {
					closeForm();
					return;
				}

				if (checkInput()) {
					$input.tooltip('hide');
					$input.removeClass('error').removeAttr('aria-invalid');
					$ansage.text('');
				}
			});

			$input.focus();
			// pre select name up to the extension
			lastPos = newName.lastIndexOf('.');
			if (lastPos === -1) {
				lastPos = newName.length;
			}
			$input.selectRange(0, lastPos);

			$form.find('.cancel').click(closeForm);

			$form.submit(function(event) {
				event.stopPropagation();
				event.preventDefault();

				if (checkInput()) {
					var newname = $input.val().trim();

					/* Find the right actionHandler that should be called.
					 * Actions is retrieved by using `actionSpec.id` */
					action = _.filter(self._menuItems, function(item) {
						return item.id == $target.attr('data-action');
					}).pop();
					action.actionHandler(newname);

					// Denselben Weg nehmen wie beim Abbrechen, damit auch hier
					// kein Fehlerkasten im Dokumentrumpf zurueckbleibt.
					closeForm();
					OC.hideMenus();
				}
			});
		},

		/**
		* Add a new item menu entry in the “New” file menu (in
		* last position). By clicking on the item, the
		* `actionHandler` function is called.
		*
		* @param {Object} actionSpec item’s properties
		*/
		addMenuEntry: function(actionSpec) {
			this._menuItems.push({
				id: actionSpec.id,
				displayName: actionSpec.displayName,
				templateName: actionSpec.templateName,
				iconClass: actionSpec.iconClass,
				fileType: actionSpec.fileType,
				actionHandler: actionSpec.actionHandler,
		        });
		},

		/**
		 * Renders the menu with the currently set items
		 */
		render: function() {
			this.$el.html(this.template({
				uploadMaxHumanFileSize: 'TODO',
				uploadLabel: t('files', 'Upload'),
				items: this._menuItems
			}));
			OC.Util.scaleFixForIE8(this.$('.svg'));
		},

		/**
		 * Displays the menu under the given element
		 *
		 * @param {Object} $target target element
		 */
		showAt: function($target) {
			this.render();
			var targetOffset = $target.offset();
			this.$el.css({
				left: targetOffset.left,
				top: targetOffset.top + $target.height()
			});
			this.$el.removeClass('hidden');

			OC.showMenu(null, this.$el);

			// Das Menue haengt an <body> und steht damit am Dokumentende: ohne
			// Fokusfuehrung erreicht es die Tabulatorkette erst nach dem
			// gesamten uebrigen Inhalt. Der Fokus wandert deshalb beim Oeffnen
			// auf den ersten Eintrag, Escape schliesst und gibt ihn an den
			// Ausloeser zurueck. [OC-WCAG-270, SC 2.4.3]
			this._$menuToggle = $target;
			this.$el.find('.menuitem').first().focus();
		},

		/**
		 * Closes the menu on Escape and returns the focus to the element that
		 * opened it.
		 *
		 * @param {Object} event keydown event
		 */
		_onKeyDown: function(event) {
			if (event.keyCode !== 27) {
				return;
			}
			event.preventDefault();
			OC.hideMenus();
			if (this._$menuToggle && this._$menuToggle.length) {
				this._$menuToggle.focus();
			}
		}
	});

	OCA.Files.NewFileMenu = NewFileMenu;

})();
