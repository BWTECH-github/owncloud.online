/*
 * Copyright (c) 2014 Vincent Petry <pvince81@owncloud.com>
 *
 * This file is licensed under the Affero General Public License version 3
 * or later.
 *
 * See the COPYING-README file.
 *
 */

/* global Handlebars */

(function(OCA) {

	_.extend(OC.Files.Client, {
		PROPERTY_TAGS:	'{' + OC.Files.Client.NS_OWNCLOUD + '}tags',
		PROPERTY_FAVORITE:	'{' + OC.Files.Client.NS_OWNCLOUD + '}favorite'
	});

	// Der Stern schaltet einen Zustand um und navigiert nicht: role="button"
	// mit aria-pressed. Im Redesign bleibt er ein Anker mit Ziel (Gestaltung
	// haengt an a.action, die Leertaste liefert OCO.wireButtonAnchors). Die Beschriftung bleibt in beiden Zustaenden "Favorite" -
	// den Zustand meldet aria-pressed, ein wechselnder Name dazu wuerde ihn
	// doppelt und widerspruechlich ansagen ("Favorited, pressed"). Der
	// Icon-Span ist explizit geschlossen: "<span ... />" ist kein Void-Element,
	// das Label landete sonst als Kind im Icon-Span. [OC-WCAG-287]
	var TEMPLATE_FAVORITE_ACTION =
		'<a href="#" role="button" ' +
		'class="action action-favorite {{#isFavorite}}permanent{{/isFavorite}}" ' +
		'aria-pressed="{{pressed}}">' +
		'<span class="icon {{iconClass}}"></span>' +
		'<span class="hidden-visually">{{altText}}</span>' +
		'</a>';

	/**
	 * Returns the icon class for the matching state
	 *
	 * @param {boolean} state true if starred, false otherwise
	 * @return {string} icon class for star image
	 */
	function getStarIconClass(state) {
		return state ? 'icon-starred' : 'icon-star';
	}

	/**
	 * Render the star icon with the given state
	 *
	 * @param {boolean} state true if starred, false otherwise
	 * @return {Object} jQuery object
	 */
	function renderStar(state) {
		if (!this._template) {
			this._template = Handlebars.compile(TEMPLATE_FAVORITE_ACTION);
		}
		return this._template({
			isFavorite: state,
			pressed: state ? 'true' : 'false',
			altText: t('files', 'Favorite'),
			iconClass: getStarIconClass(state)
		});
	}

	/**
	 * Toggle star icon on action element
	 *
	 * @param {Object} action element
	 * @param {boolean} state true if starred, false otherwise
	 */
	function toggleStar($actionEl, state) {
		// Die Symbolklasse gehoert an den Icon-Span, nicht an das Bedienelement.
		// Frueher landete sie am Element selbst und haeufte sich dort an; sichtbar
		// wurde der Wechsel nur, weil die Zeile nach der Serverantwort neu entsteht.
		$actionEl.find('.icon').removeClass('icon-star icon-starred').addClass(getStarIconClass(state));
		$actionEl.toggleClass('permanent', state);
		$actionEl.attr('aria-pressed', state ? 'true' : 'false');
	}

	OCA.Files = OCA.Files || {};

	/**
	 * @namespace OCA.Files.TagsPlugin
	 *
	 * Extends the file actions and file list to include a favorite action icon
	 * and addition "data-tags" and "data-favorite" attributes.
	 */
	OCA.Files.TagsPlugin = {
		name: 'Tags',

		allowedLists: [
			'files',
			'favorites',
			'systemtags',
			'shares.self',
			'shares.others',
			'shares.link'
		],

		_extendFileActions: function(fileActions) {
			var self = this;
			// register "star" action
			fileActions.registerAction({
				name: 'Favorite',
				displayName: t('files', 'Favorite'),
				mime: 'all',
				permissions: OC.PERMISSION_READ,
				type: OCA.Files.FileActions.TYPE_INLINE,
				render: function(actionSpec, isDefault, context) {
					var $file = context.$file;
					var isFavorite = $file.data('favorite') === true;
					var $icon = $(renderStar(isFavorite));
					$file.find('td:first>.favorite').replaceWith($icon);
					return $icon;
				},
				actionHandler: function(fileName, context) {
					var $actionEl = context.$file.find('.action-favorite');
					var $file = context.$file;
					var fileInfo = context.fileList.files[$file.index()];
					var dir = context.dir || context.fileList.getCurrentDirectory();
					var tags = $file.attr('data-tags');
					if (_.isUndefined(tags)) {
						tags = '';
					}
					tags = tags.split('|');
					tags = _.without(tags, '');
					var isFavorite = tags.indexOf(OC.TAG_FAVORITE) >= 0;
					if (isFavorite) {
						// remove tag from list
						tags = _.without(tags, OC.TAG_FAVORITE);
					} else {
						tags.push(OC.TAG_FAVORITE);
					}

					// Vor dem Umschalten festhalten: Waehrend der Anfrage blendet
					// `.busy .action` (files.css) den Stern aus, und der Browser nimmt
					// ihm dabei den Fokus - bei Eintreffen der Antwort steht er
					// schon auf <body>.
					var starHadFocus = document.activeElement === $actionEl[0];

					// pre-toggle the star
					toggleStar($actionEl, !isFavorite);

					context.fileInfoModel.trigger('busy', context.fileInfoModel, true);

					self.applyFileTags(
						dir + '/' + fileName,
						tags,
						$actionEl,
						isFavorite
					).then(function(result) {
						// Das Modell-Update baut die Zeile neu auf (getModelForFile ->
						// updateRow). Der Stern, auf dem der Fokus lag, verlaesst dabei
						// das Dokument, und der Fokus faellt auf <body> zurueck - wer per
						// Tastatur umschaltet, stuende danach am Seitenanfang. Nur
						// zurueckholen, wenn er beim Eintreffen der Antwort noch dort ist
						// oder nur durch das Ausblenden verloren ging (dann <body>) - nicht,
						// wenn der Nutzer inzwischen woanders steht.
						var hadFocus = starHadFocus && (document.activeElement === $actionEl[0]
							|| !document.activeElement || document.activeElement === document.body);
						context.fileInfoModel.trigger('busy', context.fileInfoModel, false);
						// response from server should contain updated tags
						var newTags = result.tags;
						if (_.isUndefined(newTags)) {
							newTags = tags;
						}
						context.fileInfoModel.set({
							'tags': newTags,
							'favorite': !isFavorite
						});

						// In der Favoritenliste gehoert ein Eintrag ohne Stern
						// nicht mehr hin. Ohne diese Zeile blieb die Zeile bis
						// zum naechsten Seitenaufbau stehen: der Stern war
						// grau, die Karte meldete weiter "1 Eintrag" und die
						// Fusszeile "1 Datei" - waehrend der Zaehler in der
						// Seitenleiste schon auf 0 stand. Liste, Karte und
						// Fusszeile widersprachen sich.
						if (isFavorite && context.fileList
							&& context.fileList.id === 'favorites') {
							context.fileList.remove(fileName, {updateSummary: true});
						} else if (hadFocus) {
							context.fileList.findFileEl(fileName).find('.action-favorite').focus();
						}
					}, function() {
						// die Meldung zeigt applyFileTags
						context.fileInfoModel.trigger('busy', context.fileInfoModel, false);
					});
				}
			});
		},

		_extendFileList: function(fileList) {
			// Die Klasse gehört an die TABELLE, nicht an fileList.$el.
			//
			// Früher war das dasselbe: jede Ansicht hatte ihren eigenen Behälter
			// (#app-content-files, #app-content-favorites ...), und der ging mit
			// ihr. Seit dem Umbau auf EINEN Behälter ist $el das geteilte
			// #app-content-view - es überlebt jeden Ansichtswechsel. Eine dort
			// gesetzte Klasse müsste jemand von Hand wieder abnehmen und wanderte
			// bis dahin in jede Ansicht mit, auch in den Papierkorb, der gar keine
			// Sterne kennt.
			//
			// Die Tabelle dagegen kommt mit dem Markup der Ansicht und geht mit
			// ihm. Die Klasse hat damit von selbst genau die Lebensdauer der
			// Liste, für die sie gesetzt wurde - nichts ist zurückzusetzen.
			fileList.$table.addClass('has-favorites');
			// extend row prototype
			var oldCreateRow = fileList._createRow;
			fileList._createRow = function(fileData) {
				var $tr = oldCreateRow.apply(this, arguments);
				if (fileData.tags) {
					$tr.attr('data-tags', fileData.tags.join('|'));
					if (fileData.tags.indexOf(OC.TAG_FAVORITE) >= 0) {
						$tr.attr('data-favorite', true);
					}
				}
				$tr.find('td:first').prepend('<div class="favorite"></div>');
				return $tr;
			};
			var oldElementToFile = fileList.elementToFile;
			fileList.elementToFile = function($el) {
				var fileInfo = oldElementToFile.apply(this, arguments);
				var tags = $el.attr('data-tags');
				if (_.isUndefined(tags)) {
					tags = '';
				}
				tags = tags.split('|');
				tags = _.without(tags, '');
				fileInfo.tags = tags;
				return fileInfo;
			};

			var oldGetWebdavProperties = fileList._getWebdavProperties;
			fileList._getWebdavProperties = function() {
				var props = oldGetWebdavProperties.apply(this, arguments);
				props.push(OC.Files.Client.PROPERTY_TAGS);
				props.push(OC.Files.Client.PROPERTY_FAVORITE);
				return props;
			};

			fileList.filesClient.addFileInfoParser(function(response) {
				var data = {};
				var props = response.propStat[0].properties;
				var tags = props[OC.Files.Client.PROPERTY_TAGS];
				var favorite = props[OC.Files.Client.PROPERTY_FAVORITE];
				if (tags && tags.length) {
					tags = _.chain(tags).filter(function(xmlvalue) {
						return (xmlvalue.namespaceURI === OC.Files.Client.NS_OWNCLOUD && xmlvalue.nodeName.split(':')[1] === 'tag');
					}).map(function(xmlvalue) {
						return xmlvalue.textContent || xmlvalue.text;
					}).value();
				}
				if (tags) {
					data.tags = tags;
				}
				if (favorite && parseInt(favorite, 10) !== 0) {
					data.tags = data.tags || [];
					data.tags.push(OC.TAG_FAVORITE);
				}
				return data;
			});
		},

		attach: function(fileList) {
			if (this.allowedLists.indexOf(fileList.id) < 0) {
				return;
			}
			this._extendFileActions(fileList.fileActions);
			this._extendFileList(fileList);
		},

		/**
		 * Replaces the given files' tags with the specified ones.
		 *
		 * @param {String} fileName path to the file or folder to tag
		 * @param {Array.<String>} tagNames array of tag names
		 * @param {Object} $actionEl element
		 * @param {boolean} isFavorite Was the item favorited before
		 */
		applyFileTags: function(fileName, tagNames, $actionEl, isFavorite) {
			var encodedPath = OC.encodePath(fileName);
			while (encodedPath[0] === '/') {
				encodedPath = encodedPath.substr(1);
			}
			return $.ajax({
				url: OC.generateUrl('/apps/files/api/v1/files/') + encodedPath,
				contentType: 'application/json',
				data: JSON.stringify({
					tags: tagNames || []
				}),
				dataType: 'json',
				type: 'POST'
			}).fail(function(response) {
				// show message if it is available
				// Die Servermeldung als Platzhalter: an den Schlüssel gehängt,
				// fand t() keinen Eintrag mehr und der Satz blieb englisch.
				// show() maskiert selbst - darum hier escape: false.
				var message = response.responseJSON && response.responseJSON.message;
				OC.Notification.show(message
					? t('files', 'An error occurred while trying to update the tags: {message}', {message: message}, undefined, {escape: false})
					: t('files', 'An error occurred while trying to update the tags'), {type: 'error'});
				toggleStar($actionEl, isFavorite);
			});
		}
	};
})(OCA);

OC.Plugins.register('OCA.Files.FileList', OCA.Files.TagsPlugin);
