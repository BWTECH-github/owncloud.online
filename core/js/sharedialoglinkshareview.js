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

	var PASSWORD_PLACEHOLDER_STARS = '**********';
	var PASSWORD_PLACEHOLDER_MESSAGE = t('core', 'Choose a password - password policy may apply');

	// --- Passwort erzeugen ---------------------------------------------------
	// Wie bei einem Passwortverwalter: ein Klick, ein starkes Passwort im
	// Feld, sichtbar und kopierbar. Erzeugt wird im Browser mit
	// crypto.getRandomValues - der Server kennt nur den Hash, ein spaeteres
	// "Anzeigen" ist deshalb nur VOR dem Speichern moeglich.
	var PASSWORD_LENGTH = 20;
	// Sonderzeichen ohne Anfuehrungszeichen, Backslash und Leerzeichen:
	// Diktieren und Einfuegen in Mails bleiben damit gefahrlos.
	var PASSWORD_SPECIAL = '!#$%&()*+,-./:;=?@[]^_{}~';

	// Gleichverteilter Index 0..n-1 per Verwerfungsmethode: ein nacktes
	// `% n` auf 32-Bit-Zufall bevorzugt kleine Indizes.
	function randomIndex(n) {
		var grenze = Math.floor(0x100000000 / n) * n;
		var puffer = new Uint32Array(1);
		do {
			window.crypto.getRandomValues(puffer);
		} while (puffer[0] >= grenze);
		return puffer[0] % n;
	}

	// Zeichensaetze und Mindestzahlen kommen aus den Capabilities der
	// password_policy-App (sonst Standardwerte), damit das erzeugte Passwort
	// die Richtlinie besteht, die der Server gleich prueft. Laenge wie dort
	// Engine::generatePassword: Mindestlaenge + 1, nie unter PASSWORD_LENGTH.
	function generatePassword() {
		var faehigkeiten = (OC.getCapabilities() || {}).password_policy;
		var anforderungen = (faehigkeiten && faehigkeiten.password_requirements) || {};
		var einstellung = anforderungen.configuration || {};
		var gruppe = function (schluessel, vorgabe) {
			var eintrag = einstellung[schluessel] || {};
			var quelle = eintrag.generate_from || {};
			return {
				zeichen: quelle.characters || vorgabe,
				minimum: Math.max(parseInt(eintrag.minimum, 10) || 0, 1)
			};
		};
		var gruppen = [
			gruppe('lower_case', 'abcdefghijklmnopqrstuvwxyz'),
			gruppe('upper_case', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'),
			gruppe('numbers', '0123456789'),
			gruppe('special_characters', PASSWORD_SPECIAL)
		];
		var laenge = Math.max(PASSWORD_LENGTH, (parseInt(anforderungen.minimum_characters, 10) || 0) + 1);
		var alle = '';
		var zeichen = [];
		gruppen.forEach(function (g) {
			alle += g.zeichen;
			for (var i = 0; i < g.minimum; i++) {
				zeichen.push(g.zeichen.charAt(randomIndex(g.zeichen.length)));
			}
		});
		while (zeichen.length < laenge) {
			zeichen.push(alle.charAt(randomIndex(alle.length)));
		}
		// Mischen (Fisher-Yates), sonst staenden die Pflichtzeichen vorn.
		for (var j = zeichen.length - 1; j > 0; j--) {
			var k = randomIndex(j + 1);
			var tausch = zeichen[j];
			zeichen[j] = zeichen[k];
			zeichen[k] = tausch;
		}
		return zeichen.join('');
	}
	var TEMPLATE =
		// role="alert" macht den Kasten zu einem Meldebereich: was hier
		// nachtraeglich hineingeschrieben wird, sagt die Sprachausgabe von
		// sich aus an. Ohne das erschien die rote Box zwar sichtbar, blieb
		// aber vollkommen stumm - wer nicht hinsah, hielt den Dialog fuer
		// hakelig und drueckte erneut auf "Teilen". Der Bereich steht
		// bewusst schon in der Vorlage (nur leer): ein erst im Fehlerfall
		// eingehaengter Bereich wird von vielen Sprachausgaben nicht mehr
		// angesagt.
		'<div class="error-message-global hidden" role="alert"></div>' +
		'<div class="public-link-modal">'+
			'<div class="public-link-modal--item">' +
				'<label class="public-link-modal--label" for="linkName-{{cid}}">{{linkNameLabel}}</label>' +
				'<input class="public-link-modal--input" type="text" id="linkName-{{cid}}" name="linkName" placeholder="{{namePlaceholder}}" value="{{name}}" maxlength="64" />' +
			'</div>' +
			'<div id="allowPublicRead-{{cid}}" class="public-link-modal--item">' +
				'<input type="radio" value="{{publicReadValue}}" name="publicPermissions" id="sharingDialogAllowPublicRead-{{cid}}" class="checkbox publicPermissions" {{#if publicReadSelected}}checked{{/if}} />' +
				'<label class="bold" for="sharingDialogAllowPublicRead-{{cid}}">{{publicReadLabel}}</label>' +
				'<p><em>{{publicReadDescription}}</em></p>' +
			'</div>' +
			'{{#if publicUploadFilePossible}}' +
			'<div id="allowPublicFileReadWrite-{{cid}}" class="public-link-modal--item">' +
				'<input type="radio" value="{{publicFileReadWriteValue}}" name="publicPermissions" id="sharingDialogAllowPublicFileReadWrite-{{cid}}" class="checkbox publicPermissions" {{#if publicFileReadWriteSelected}}checked{{/if}} />' +
				'<label class="bold" for="sharingDialogAllowPublicFileReadWrite-{{cid}}">{{publicFileReadWriteLabel}}</label>' +
				'<p><em>{{publicFileReadWriteDescription}}</em></p>' +
			'</div>' +
			'{{/if}}' +
			'{{#if publicUploadFolderPossible}}' +
			'<div id="allowPublicUploadWrite-{{cid}}" class="public-link-modal--item">' +
				'<input type="radio" value="{{publicUploadWriteValue}}" name="publicPermissions" id="sharingDialogAllowpublicUploadWrite-{{cid}}" class="checkbox publicPermissions" {{#if publicUploadWriteSelected}}checked{{/if}} />' +
				'<label class="bold" for="sharingDialogAllowpublicUploadWrite-{{cid}}">{{publicUploadWriteLabel}}</label>' +
				'<p><em>{{publicUploadWriteDescription}}</em></p>' +
			'</div>' +
			'<div id="allowPublicFolderReadWrite-{{cid}}" class="public-link-modal--item">' +
				'<input type="radio" value="{{publicFolderReadWriteValue}}" name="publicPermissions" id="sharingDialogAllowPublicFolderReadWrite-{{cid}}" class="checkbox publicPermissions" {{#if publicFolderReadWriteSelected}}checked{{/if}} />' +
				'<label class="bold" for="sharingDialogAllowPublicFolderReadWrite-{{cid}}">{{publicFolderReadWriteLabel}}</label>' +
				'<p><em>{{publicFolderReadWriteDescription}}</em></p>' +
			'</div>' +
			'<div id="allowPublicUploadWrapper-{{cid}}" class="public-link-modal--item">' +
				'<input type="radio" value="{{publicUploadValue}}" name="publicPermissions" id="sharingDialogAllowPublicUpload-{{cid}}" class="checkbox publicPermissions" {{#if publicUploadSelected}}checked{{/if}} />' +
				'<label class="bold" for="sharingDialogAllowPublicUpload-{{cid}}">{{publicUploadLabel}}</label>' +
				'<p><em>{{publicUploadDescription}}</em></p>' +
			'</div>' +
			'{{/if}}' +
			'<div id="linkPass-{{cid}}" class="public-link-modal--item linkPass">' +
				'<label class="public-link-modal--label" for="linkPassText-{{cid}}">{{passwordLabel}}</label>' +
				// Feld und drei Knoepfe in einer Zeile: Anzeigen/Verbergen,
				// Kopieren, Erzeugen. Der Vorlesename der Knoepfe steht als
				// aria-label, der Tooltip als title.
				'<div class="linkPass--row">' +
					'<input class="public-link-modal--input linkPassText" id="linkPassText-{{cid}}" type="password" autocomplete="off" spellcheck="false" placeholder="{{passwordPlaceholder}}" />' +
					'<button type="button" class="linkPass--knopf linkPassToggle" aria-controls="linkPassText-{{cid}}" aria-pressed="false" aria-label="{{showPasswordText}}" title="{{showPasswordText}}" data-label-show="{{showPasswordText}}" data-label-hide="{{hidePasswordText}}"><span class="linkPass--symbol icon-toggle"></span></button>' +
					'<button type="button" class="linkPass--knopf linkPassCopy" aria-label="{{copyPasswordText}}" title="{{copyPasswordText}}"><span class="linkPass--symbol icon-clippy-dark"></span></button>' +
					'<button type="button" class="linkPass--knopf linkPassGenerate" aria-label="{{generatePasswordText}}" title="{{generatePasswordText}}"><span class="linkPass--symbol icon-history"></span></button>' +
				'</div>' +
				// Rueckmeldung ("Passwort kopiert"): kurz sichtbar unter der Zeile,
				// als Statuszeile auch fuer Sprachausgaben.
				'<span class="linkPass--status" role="status" aria-live="polite" aria-atomic="true"></span>' +
				'<span class="error-message hidden"></span>' +
			'</div>' +
			'<div class="expirationDateContainer"></div>' +
			'{{#if isMailEnabled}}' +
			'<div class="mailView"></div>' +
			'{{/if}}' +
		'</div>'
	;

	/**
	 * @class OCA.Share.ShareDialogLinkShareView
	 * @member {OC.Share.ShareItemModel} model
	 * @member {jQuery} $el
	 * @memberof OCA.Sharing
	 * @classdesc
	 *
	 * Represents the GUI of the share dialogue
	 *
	 */
	var ShareDialogLinkShareView = OC.Backbone.View.extend({
		/** @type {string} **/
		id: 'shareDialogLinkShare',

		className: 'shareDialogLinkShare',

		events: {
			'click .linkPassToggle': '_onClickTogglePassword',
			'click .linkPassCopy': '_onClickCopyPassword',
			'click .linkPassGenerate': '_onClickGeneratePassword',
			'input .linkPassText': '_onPasswordInput'
		},

		/** @type {OC.Share.ShareConfigModel} **/
		configModel: undefined,

		/** @type {OC.Share.ShareItemModel} **/
		itemModel: undefined,

		/** @type {Function} **/
		_template: undefined,

		initialize: function (options) {
			if (!_.isUndefined(options.itemModel)) {
				this.itemModel = options.itemModel;
				this.configModel = this.itemModel.configModel;
			} else {
				throw 'missing OC.Share.ShareItemModel';
			}

			this.expirationView = new OC.Share.ShareDialogLinkExpirationView({
				model: this.model,
				itemModel: this.itemModel
			});

			OC.Plugins.attach('OCA.Share.ShareDialogLinkShareView', this);
		},

		/**
		 * Returns the selected permissions as read from the checkboxes or
		 * the absence thereof.
		 *
		 * @return {int} permissions
		 */
		_getPermissions: function() {
			var permissions = this.$('input[name="publicPermissions"]:checked').val();

			return (permissions) ? parseInt(permissions, 10) : OC.PERMISSION_READ;
		},

		/**
		 * These are all cases as per OCA.Share.ShareDialogLinkShareView.render,
		 * matching passwordMustBeEnforced from server side
		 * 
		 * @returns {boolean}
		 */
		_shouldRequirePassword: function() {
			var permissions = this._getPermissions();

			// Download / View (file and folder)
			var publicRead = permissions === OC.PERMISSION_READ && this.configModel.get('enforceLinkPasswordReadOnly');

			// Upload only (File Drop folder)
			var publicUploadFolder = permissions === OC.PERMISSION_CREATE && this.configModel.get('enforceLinkPasswordWriteOnly');

			// Download / View / Upload (folder)
			var publicReadUploadFolder = (permissions === (OC.PERMISSION_READ | OC.PERMISSION_CREATE) && this.configModel.get('enforceLinkPasswordReadWrite'));

			// Download / View / Upload / Edit (folder)
			var publicReadWriteFolder = (permissions === (OC.PERMISSION_READ | OC.PERMISSION_UPDATE | OC.PERMISSION_CREATE | OC.PERMISSION_DELETE) && this.configModel.get('enforceLinkPasswordReadWriteDelete'));

			// Download / View / Edit (file)
			var publicReadWriteFile = (permissions === (OC.PERMISSION_READ | OC.PERMISSION_UPDATE) && this.configModel.get('enforceLinkPasswordReadWriteDelete'));

			if (publicRead || publicUploadFolder || publicReadUploadFolder || publicReadWriteFolder || publicReadWriteFile) {
				return true;
			} else {
				return false;
			}
		},

		_save: function () {
			var deferred = $.Deferred();
			var $el = this.$el;

			var $formElements       = $el.find('input, textarea, select, button'),
				$select2Elements    = $el.find('.select2-search-choice-close'),
				$password           = $el.find('.linkPassText'),
				$inputs             = $el.find('.linkPassText, .expirationDate, .permission'), // all input fields combined
				$errorMessageGlobal = $el.find('.error-message-global'),
				$loading            = $el.find('.loading'),

				password            = $password.val(),
				expirationDate      = this.expirationView.getValue();

			$el.find('.error-message').addClass('hidden');

			// prevent tinkering with form while loading
			$formElements.attr('disabled', true);
			$select2Elements.addClass('hidden');

			// remove errors
			$inputs.removeClass('error');
			$errorMessageGlobal.addClass('hidden');

			// explicit attributes to be saved
			var attributes = {
				expireDate: expirationDate,
				permissions: this._getPermissions(),
				name: this.$('[name=linkName]').val(),
				shareType: this.model.get('shareType')
			};

			// Reset password for the time being
			if (this.model.get("resetPassword")) {
				attributes.password = '';
			}

			if (password) {
				// only set password explicitly if changed
				attributes.password = password;
			}

			var validates = true;
			validates &= this.expirationView.validate();

			if (!(password || this.model.get('encryptedPassword')) && this._shouldRequirePassword()) {
				$password.addClass('error');
				// Nicht .next(): das Feld steht in der Zeile mit den Knoepfen,
				// die Meldung darunter.
				$el.find('.linkPass .error-message').removeClass('hidden').text(t('core', 'Password required'));
				validates = false;
			}

			if (!validates) {
				$loading.addClass('hidden');
				$formElements.removeAttr('disabled');
				$select2Elements.removeClass('hidden');
				// Der Fokus geht auf das erste bemaengelte Feld.
				//
				// Bisher blieb er auf dem Knopf "Teilen" stehen. Die
				// Fehlermeldung stand dann irgendwo im Formular, und wer mit
				// der Tastatur oder einer Sprachausgabe arbeitet, musste sie
				// suchen - beim Ablaufdatum war ueberhaupt nichts markiert.
				// Erst nach dem Freigeben der Felder ($formElements), sonst
				// nimmt ein noch gesperrtes Feld den Fokus nicht an.
				var $erstesFehlerfeld = $el.find('.error').filter('input, select, textarea').first();
				if ($erstesFehlerfeld.length) {
					$erstesFehlerfeld.focus();
				}
				return deferred.reject(this.model);
			}

			if (this.model.isNew()) {
				// the API is inconsistent
				attributes.path = this.itemModel.getFileInfo().getFullPath();
			}

			var self = this;

			var done = function() {
				$loading.addClass('hidden');
				deferred.resolve(self.model);
				self.trigger('saved', self.model);
			};

			$loading.removeClass('hidden');

			// save it
			// ***
			this.model.save(attributes, {
				// explicit attributes for patch-like PUT to avoid
				// passing all attributes
				attrs: attributes,
				success: function() {
					if (self.mailView) {
						// Erst die Mail, dann fertig. Das Passwort geht nur
						// mit, wenn es in DIESEM Dialog eingegeben wurde -
						// gespeichert ist nur sein Hash. Auch bei einem
						// Mailfehler wird aufgeraeumt: der Link ist angelegt,
						// die Fehlermeldung zeigt die Mailansicht selbst; ein
						// haengender Dialog mit gesperrten Feldern hilft
						// niemandem.
						self.mailView.sendEmails(attributes.password).then(done, done);
					} else {
						done();
					}
					self.model.unset("resetPassword");
				},
				error: function (model, xhr) {
					// Erst die Oberflaeche zurueckgeben, dann den Text suchen.
					//
					// Vorher stand das Auslesen der Meldung in der ersten
					// Zeile - und es griff blind bis xhr.responseJSON.ocs.meta
					// durch. Bricht die Anfrage ab, bevor eine Antwort da ist
					// (Netz weg, Server nicht erreichbar), gibt es kein
					// responseJSON: die Zeile warf "Cannot read properties of
					// undefined (reading 'ocs')", und alles darunter lief nie.
					// Der Dialog blieb ausgegraut stehen, ohne Meldung und ohne
					// zweiten Versuch - der Link war nicht angelegt, und
					// niemand erfuhr es.
					$loading.addClass('hidden');
					$formElements.removeAttr('disabled');
					$select2Elements.removeClass('hidden');

					var msg = '';
					if (xhr && xhr.responseJSON && xhr.responseJSON.ocs
						&& xhr.responseJSON.ocs.meta) {
						msg = xhr.responseJSON.ocs.meta.message || '';
					}
					if (!msg) {
						// Ohne Antwort des Servers gibt es keinen Grund zu
						// nennen. Der vorhandene Katalogtext sagt wenigstens,
						// dass es schiefging und dass ein zweiter Versuch
						// sinnvoll ist.
						msg = t('core', 'An error occurred. Please try again');
					}
					$errorMessageGlobal.removeClass('hidden').text(msg);
					deferred.reject(self.model);
				}
			});

			return deferred.promise();
		},

		_remove: function () {
			this.model.destroy();
		},

		_isPublicFolderUploadPossible: function() {
			if (this.itemModel.isFolder()) {
				return this.itemModel.createPermissionPossible() && this.configModel.isPublicUploadEnabled();
			}
			return false;
		},

		_isPublicFileUploadPossible: function() {
			if (this.itemModel.isFolder()) {
				return false;
			}
			return this.itemModel.updatePermissionPossible() && this.configModel.isPublicUploadEnabled();
		},

		render: function () {
			var isPasswordSet = !!this.model.get('encryptedPassword');

			// only show email field for new shares and if enabled globally
			var showEmailField = this.configModel.isMailPublicNotificationEnabled();

			this.$el.html(this.template({
				cid: this.cid,
				passwordPlaceholder: isPasswordSet ? PASSWORD_PLACEHOLDER_STARS : PASSWORD_PLACEHOLDER_MESSAGE,
				linkNameLabel: t('core', 'Link name'),
				namePlaceholder: t('core', 'Name'),
				name: this.model.get('name'),
				isPasswordSet: isPasswordSet,

				fileNameLabel              : t('core', 'Filename'),
				passwordLabel              : t('core', 'Password'),
				showPasswordText           : t('core', 'Show password'),
				hidePasswordText           : t('core', 'Hide password'),
				copyPasswordText           : t('core', 'Copy password to clipboard'),
				generatePasswordText       : t('core', 'Generate password'),

				publicUploadFolderPossible : this._isPublicFolderUploadPossible(),
				publicUploadFilePossible   : this._isPublicFileUploadPossible(),

				publicUploadLabel          : t('core', 'Upload only (File Drop)'),
				publicUploadDescription    : t('core', 'Receive files from multiple recipients without revealing the contents of the folder.'),
				publicUploadValue          : OC.PERMISSION_CREATE,
				publicUploadSelected       : this.model.get('permissions') === OC.PERMISSION_CREATE,

				publicReadLabel            : t('core', 'Download / View'),
				publicReadDescription      : t('core', 'Recipients can view or download contents.'),
				publicReadValue            : OC.PERMISSION_READ,
				publicReadSelected         : this.model.get('permissions') === OC.PERMISSION_READ,

				publicUploadWriteLabel       : t('core', 'Download / View / Upload'),
				publicUploadWriteDescription : t('core', 'Recipients can view, download and upload contents.'),
				publicUploadWriteValue       : OC.PERMISSION_READ | OC.PERMISSION_CREATE,
				publicUploadWriteSelected    : this.model.get('permissions') === (OC.PERMISSION_READ | OC.PERMISSION_CREATE),

				publicFolderReadWriteLabel       : t('core', 'Download / View / Upload / Edit'),
				publicFolderReadWriteDescription : t('core', 'Recipients can view, download, edit, delete and upload contents.'),
				publicFolderReadWriteValue       : OC.PERMISSION_READ | OC.PERMISSION_UPDATE | OC.PERMISSION_CREATE | OC.PERMISSION_DELETE,
				publicFolderReadWriteSelected    : this.model.get('permissions') >= (OC.PERMISSION_READ | OC.PERMISSION_UPDATE | OC.PERMISSION_CREATE | OC.PERMISSION_DELETE),

				publicFileReadWriteLabel       : t('core', 'Download / View / Edit'),
				publicFileReadWriteDescription : t('core', 'Recipients can view, download and edit contents.'),
				publicFileReadWriteValue       : OC.PERMISSION_READ | OC.PERMISSION_UPDATE,
				publicFileReadWriteSelected    : this.model.get('permissions') >= (OC.PERMISSION_READ | OC.PERMISSION_UPDATE),

				isMailEnabled: showEmailField
			}));

			this.$('.datepicker').datepicker({dateFormat : 'dd-mm-yy'});

			if (showEmailField) {
				this.mailView = new OC.Share.ShareDialogMailView({
					itemModel: this.itemModel,
					configModel: this.configModel,
					model: this.model
				});
				this.mailView.render();
				this.$('.mailView').append(this.mailView.$el);
				// Sobald Adressen eingetragen sind, sagt der Hauptknopf, dass
				// er auch sendet.
				this.listenTo(this.mailView, 'addresses', this._onAddressesChanged);
			} else {
				this.mailView = null;
			}

			this.expirationView.render();
			this.$('.expirationDateContainer').append(this.expirationView.$el);

			// Ohne Zufallsquelle kein Erzeugen-Knopf - Anzeigen und Kopieren
			// bleiben.
			if (!window.crypto || typeof window.crypto.getRandomValues !== 'function') {
				this.$('.linkPassGenerate').remove();
			}

			this.delegateEvents();

			return this;
		},

		/**
		 * Anzeigen/Verbergen: Typwechsel am Feld, Zustand am Knopf.
		 */
		_onClickTogglePassword: function (e) {
			var $knopf = $(e.currentTarget);
			var $feld = this.$('.linkPassText');
			var zeigen = $feld.attr('type') === 'password';
			$feld.attr('type', zeigen ? 'text' : 'password');
			$knopf.attr('aria-pressed', zeigen ? 'true' : 'false');
			var beschriftung = zeigen ? $knopf.data('label-hide') : $knopf.data('label-show');
			$knopf.attr({ 'aria-label': beschriftung, title: beschriftung });
			$feld.focus();
		},

		/**
		 * Kopieren in die Zwischenablage.
		 *
		 * navigator.clipboard braucht einen sicheren Kontext (https,
		 * localhost); sonst der alte Weg: Feld kurz auf Text stellen,
		 * markieren, execCommand - aus einem Passwortfeld kopiert
		 * execCommand naemlich nichts, meldet aber Erfolg (gemessen).
		 */
		_onClickCopyPassword: function (e) {
			var self = this;
			var knopf = e.currentTarget;
			var $feld = this.$('.linkPassText');
			var wert = $feld.val();
			if (!wert) {
				this._passwortMeldung(t('core', 'Enter or generate a password first'), knopf);
				return;
			}
			var geschafft = function () {
				self._passwortMeldung(t('core', 'Password copied'), knopf);
			};
			var notweg = function () {
				var typ = $feld.attr('type');
				$feld.attr('type', 'text');
				$feld[0].select();
				var ok = false;
				try {
					ok = document.execCommand('copy');
				} catch (fehler) {
					ok = false;
				}
				if (ok) {
					$feld.attr('type', typ);
					if (window.getSelection) {
						window.getSelection().removeAllRanges();
					}
					geschafft();
				} else {
					// Das Feld bleibt sichtbar und markiert - Strg-C geht dann.
					self._passwortMeldung(t('core', 'Press Ctrl-C to copy.'), knopf);
				}
			};
			if (navigator.clipboard && window.isSecureContext) {
				navigator.clipboard.writeText(wert).then(geschafft, notweg);
			} else {
				notweg();
			}
		},

		/**
		 * Ein neues Passwort ins Feld - sichtbar, damit man es abschreiben
		 * oder kopieren kann, bevor es gespeichert wird.
		 */
		_onClickGeneratePassword: function (e) {
			var $feld = this.$('.linkPassText');
			$feld.val(generatePassword()).removeClass('error');
			this.$('.linkPass .error-message').addClass('hidden');
			if ($feld.attr('type') === 'password') {
				this._onClickTogglePassword({ currentTarget: this.$('.linkPassToggle')[0] });
			}
			$feld.trigger('input');
			this._passwortMeldung(t('core', 'Password generated'), e.currentTarget);
			$feld.focus();
		},

		/** Die Mailansicht erfaehrt, ob ein Passwort im Feld steht. */
		_onPasswordInput: function () {
			if (this.mailView) {
				this.mailView.setPassword(this.$('.linkPassText').val());
			}
		},

		/**
		 * Rueckmeldung unter der Passwortzeile: sichtbar fuer zweieinhalb
		 * Sekunden, als Statuszeile auch fuer Sprachausgaben. Kein Tooltip:
		 * bootstrap nimmt fuer den Text das title-Attribut des Knopfes, nicht
		 * die Option - gezeigt wurde "Passwort in die Zwischenablage
		 * kopieren" statt "Passwort kopiert", und zwei Knoepfe nacheinander
		 * ergaben zwei Blasen uebereinander (Sichtbefund 08.09.).
		 * Gleicher Text zweimal wird nicht angesagt - deshalb erst leeren.
		 */
		_passwortMeldung: function (text) {
			var $status = this.$('.linkPass--status');
			window.clearTimeout(this._meldungTimer);
			$status.text('').removeClass('linkPass--status-sichtbar');
			window.setTimeout(function () {
				$status.text(text).addClass('linkPass--status-sichtbar');
			}, 50);
			this._meldungTimer = window.setTimeout(function () {
				$status.removeClass('linkPass--status-sichtbar');
			}, 2500);
		},

		/**
		 * "Teilen" wird zu "Teilen & senden", sobald Adressen eingetragen sind
		 * - der Versand haengt am selben Knopf, das soll man sehen.
		 */
		_onAddressesChanged: function (anzahl) {
			if (!this.$dialog) {
				return;
			}
			var $knopf = this.$dialog.closest('.oc-dialog').find('.oc-dialog-buttonrow button.primary');
			if (!$knopf.length) {
				return;
			}
			var neu = this.model.isNew();
			if (anzahl > 0) {
				$knopf.text(neu ? t('core', 'Share & send') : t('core', 'Save & send'));
			} else {
				$knopf.text(neu ? t('core', 'Share') : t('core', 'Save'));
			}
		},

		_onClickReset: function () {
			if (this._shouldRequirePassword()) {
				this.$el.find('.linkPassText').addClass('error');
				this.$el.find('.linkPass .error-message').removeClass('hidden').text(t('core', 'Can not remove required password'));
				return false;
			}
			var $dialog        = $('.oc-dialog:visible'),
				$inputPassword = $dialog.find('.linkPassText'),
				$buttonReset   = $dialog.find('.removePassword');

			this.model.set("resetPassword", true);

			$inputPassword
				.val('')
				.attr('placeholder', PASSWORD_PLACEHOLDER_MESSAGE);

			$buttonReset.remove();
		},

		_onClickSave: function() {
			var self = this;
			this._save().then(function() {
				self.$dialog.ocdialog('close');
			});
		},

		_onClickCancel: function() {
			this.$dialog.ocdialog('close');
			this.model.unset("resetPassword");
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
		},

		/**
		 * Display this view inside a popup window
		 */
		show: function() {
			var self = this;
			var title = t('core', 'Edit link share: {name}', {name: this.itemModel.getFileInfo().getFullPath()});
			var buttons = [{
				text: t('core', 'Cancel'),
				click: _.bind(this._onClickCancel, this)
			}];

			if (this.model.isNew()) {
				title = t('core', 'Create link share: {name}', {name: this.itemModel.getFileInfo().getFullPath()});
				buttons.push({
					text: t('core', 'Share'),
					click: _.bind(this._onClickSave, this),
					defaultButton: true
				})
			}
			else {
				buttons.push({
					text: t('core', 'Save'),
					click: _.bind(this._onClickSave, this),
					defaultButton: true
				})
			}

			if (this.model.get('encryptedPassword') && !this.linkPasswordRequired()) {
				buttons.push({
					classes: 'removePassword',
					text: t('core', 'Remove password'),
					click: _.bind(this._onClickReset, this),
					defaultButton: false
				});
			}

			// hack the dialogs
			OC.dialogs.message(
				'',
				title,
				'custom',
				buttons,
				null,
				true,
				'public-link-modal'
			).then(function adjustDialog() {
				var $dialogShell = $('.oc-dialog:visible');
				self.render();
				self.$dialog = $dialogShell.find('.oc-dialog-content');
				self.$dialog.html(self.$el);
				self.$el.find('input:first').focus();

				// Beim Schliessen wird auch die Ansicht abgeraeumt.
				//
				// _showPopupForShare baut bei JEDEM Klick eine neue
				// ShareDialogLinkShareView samt Unteransichten. Der Rahmen
				// verschwindet inzwischen (oc-dialogs raeumt ihn ab), die
				// Ansichten aber blieben am Modell haengen: sie horchten
				// weiter auf dessen Aenderungen und schrieben in Knoten, die
				// niemand mehr sieht. Ausserdem tragen sie feste Kennungen
				// (shareDialogLinkShare, shareDialogLinkExpirationView) - so
				// lange zwei davon lebten, war getElementById mehrdeutig und
				// jede label-for-Zuordnung traf den falschen Knoten.
				//
				// 'ocdialogclose' ist das Ereignis, das das Widget beim
				// Schliessen auf seinem Inhaltsknoten ausloest (jQuery-UI
				// setzt den Namen aus Widgetnamen und Ereignis zusammen). Es
				// kommt auf jedem Weg an: Knopf, Kreuz und Escape.
				self.$dialog.one('ocdialogclose', function () {
					if (self.expirationView) {
						self.expirationView.remove();
					}
					if (self.mailView) {
						self.mailView.remove();
					}
					self.remove();
				});
			});
		},

		linkPasswordRequired: function() {
			if (this.model.get('permissions') === OC.PERMISSION_CREATE) {
				return oc_appconfig.core.enforceLinkPasswordWriteOnly;
			}

			if (this.model.get('permissions') === OC.PERMISSION_READ) {
				return oc_appconfig.core.enforceLinkPasswordReadOnly;
			}

			if (this.model.get('permissions') === (OC.PERMISSION_READ | OC.PERMISSION_CREATE)) {
				return oc_appconfig.core.enforceLinkPasswordReadWrite;
			}

			if (this.model.get('permissions') >= (OC.PERMISSION_READ | OC.PERMISSION_UPDATE | OC.PERMISSION_CREATE | OC.PERMISSION_DELETE)) {
				return oc_appconfig.core.enforceLinkPasswordReadWriteDelete;
			}
		}

});

	OC.Share.ShareDialogLinkShareView = ShareDialogLinkShareView;

})();
