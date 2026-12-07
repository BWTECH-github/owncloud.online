/*
 * Copyright (c) 2015
 *
 * This file is licensed under the Affero General Public License version 3
 * or later.
 *
 * See the COPYING-README file.
 *
 */

(function() {
	var TEMPLATE =
		// <div class="stretcher"/> ist kein Void-Element: der Parser laesst das div
		// offen, das folgende </a> loest die Adoption Agency aus und klont das <a>
		// in den stretcher hinein. Folge: Datei-Icon doppelt, und .find('.stretcher')
		// unten findet nichts mehr. Explizit schliessen.
		// aria-label an der Vorschau: der Anker loest die Standardaktion aus
		// (Datei oeffnen), hat aber keinen Text und kein Bild mit alt - er war
		// damit ein namenloses Bedienelement (WCAG 2.1 SC 4.1.2/2.4.4).
		'<div class="file-details-container">' +
		'<div class="fileName">' +
			'<h3 title="{{name}}" class="ellipsis">{{name}}</h3>' +
			'<a class="permalink" href="{{permalink}}" title="{{permalinkTitle}}">' +
				'<span class="icon icon-public"></span>' +
				'<span class="hidden-visually">{{permalinkTitle}}</span>' +
			'</a>' +
		'</div>' +
		'	<div class="file-details ellipsis">' +
		// Der Name gehoert an den Anker, nicht als title an das span darin:
		// ein title am Kind benennt den Anker nicht, und das Tooltip-Plugin
		// (render() ruft .tooltip()) raeumt ihn ausserdem nach
		// data-original-title weg - gemessen stand danach title="".
		// Umschalter mit Zustand, kein Verweis: in der Liste ist der Stern
		// genau das, und aria-pressed sagt an, ob er gesetzt ist.
		'		<a href="#" class="action action-favorite favorite permanent" role="button" aria-pressed="{{#if isFavorite}}true{{else}}false{{/if}}" aria-label="{{starAltText}}">' +
		'			<span class="icon {{starClass}}" title="{{starAltText}}"></span>' +
		'		</a>' +
		// Das Komma stand hier als eigener Textknoten zwischen den beiden Spans.
		// Die Angabenzeile ist im Entwurf ein Flex-Kasten mit gap: der Knoten
		// wurde damit zu einem eigenen Element und bekam den Abstand auf beiden
		// Seiten ("< 1 KB , vor 8 Tagen"); unter 768 px, wo das Datum
		// ausgeblendet wird, blieb er allein stehen ("< 1 KB ,"). Das Zeichen
		// haengt jetzt als ::after an .size (core/css/owncloud-online-screens.css)
		// und kann beides nicht mehr.
		'		{{#if hasSize}}<span class="size" title="{{altSize}}">{{size}}</span>{{/if}}<span class="date" title="{{altDate}}">{{date}}</span>' +
		'	</div>' +
		'</div>' +
		// Die Vorschau steht HINTER der Angabenzeile: das Blatt klappt den Kopf
		// nicht mehr um (kein column-reverse), Sicht und Dokumentordnung sind
		// jetzt dasselbe - Name, Stern, dann Bild.
		// role="button": der Anker oeffnet die Datei ueber die Standardaktion,
		// er fuehrt nicht auf "#". Ohne Rolle greift der zentrale Handler der
		// Schale nicht und die Leertaste bleibt wirkungslos (WCAG 2.1.1, 4.1.2).
		'<div class="thumbnailContainer"><a href="#" class="thumbnail action-default" role="button" aria-label="{{openLabel}}"><div class="stretcher"></div></a></div>' +
		'<div class="hidden permalink-field">' +
			// Das Feld hat keine sichtbare Beschriftung; der Platzhalter ist keine.
			'<input type="text" value="{{permalink}}" placeholder="{{permalinkTitle}}" aria-label="{{permalinkTitle}}" readonly="readonly"/>' +
		'</div>';

	/**
	 * @class OCA.Files.MainFileInfoDetailView
	 * @classdesc
	 *
	 * Displays main details about a file
	 *
	 */
	var MainFileInfoDetailView = OCA.Files.DetailFileInfoView.extend(
		/** @lends OCA.Files.MainFileInfoDetailView.prototype */ {

		className: 'mainFileInfoView',

		/**
		 * Associated file list instance, for file actions
		 *
		 * @type {OCA.Files.FileList}
		 */
		_fileList: null,

		/**
		 * File actions
		 *
		 * @type {OCA.Files.FileActions}
		 */
		_fileActions: null,

		events: {
			'click a.action-favorite': '_onClickFavorite',
			'click a.action-default': '_onClickDefaultAction',
			'click a.permalink': '_onClickPermalink',
			'focus .permalink-field>input': '_onFocusPermalink'
		},

		template: function(data) {
			if (!this._template) {
				this._template = Handlebars.compile(TEMPLATE);
			}
			return this._template(data);
		},

		initialize: function(options) {
			options = options || {};
			this._fileList = options.fileList;
			this._fileActions = options.fileActions;
			if (!this._fileList) {
				throw 'Missing required parameter "fileList"';
			}
			if (!this._fileActions) {
				throw 'Missing required parameter "fileActions"';
			}
		},

		_onClickPermalink: function() {
			var $row = this.$('.permalink-field');
			$row.toggleClass('hidden');
			if (!$row.hasClass('hidden')) {
				$row.find('>input').focus();
			}
			// cancel click, user must right-click + copy or middle click
			return false;
		},

		_onFocusPermalink: function() {
			this.$('.permalink-field>input').select();
		},

		_onClickFavorite: function(event) {
			event.preventDefault();
			this._fileActions.triggerAction('Favorite', this.model, this._fileList);
		},

		_onClickDefaultAction: function(event) {
			event.preventDefault();
			this._fileActions.triggerAction(null, this.model, this._fileList);
		},

		_onModelChanged: function() {
			// simply re-render
			this.render();
		},

		_makePermalink: function(fileId) {
			var baseUrl = OC.getProtocol() + '://' + OC.getHost();
			return baseUrl + OC.generateUrl('/f/{fileId}', {fileId: fileId});
		},

		setFileInfo: function(fileInfo) {
			if (this.model) {
				this.model.off('change', this._onModelChanged, this);
			}
			this.model = fileInfo;
			if (this.model) {
				this.model.on('change', this._onModelChanged, this);
			}

			if (this.model) {
				var properties = [];
				if( !this.model.has('size') ) {
					properties.push(OC.Files.Client.PROPERTY_SIZE);
					properties.push(OC.Files.Client.PROPERTY_GETCONTENTLENGTH);
				}

				if( properties.length > 0){
					this.model.reloadProperties(properties);
				}
			}

			this.render();
		},

		/**
		 * Renders this details view
		 */
		render: function() {
			if (this.model) {
				var isFavorite = (this.model.get('tags') || []).indexOf(OC.TAG_FAVORITE) >= 0;
				// Jede Modellaenderung zeichnet die Ansicht neu, auch die, die der
				// Stern selbst ausloest. Der fokussierte Stern wird dabei ersetzt;
				// den Fokus auf den neuen uebertragen, sonst faellt er auf <body>.
				var starHadFocus = this.$('.action-favorite').is(document.activeElement);
				this.$el.html(this.template({
					type: this.model.isImage()? 'image': '',
					nameLabel: t('files', 'Name'),
					name: this.model.get('displayName') || this.model.get('name'),
					pathLabel: t('files', 'Path'),
					path: this.model.get('path'),
					hasSize: this.model.has('size'),
					sizeLabel: t('files', 'Size'),
					size: OC.Util.humanFileSize(this.model.get('size'), true),
					altSize: n('files', '%n byte', '%n bytes', this.model.get('size')),
					dateLabel: t('files', 'Modified'),
					altDate: OC.Util.formatDate(this.model.get('mtime')),
					date: OC.Util.relativeModifiedDate(this.model.get('mtime')),
					openLabel: t('files', 'Open {name}', { name: this.model.get('displayName') || this.model.get('name') }),
					isFavorite: isFavorite,
					// Gleichbleibender Name, den Zustand meldet aria-pressed - ein
					// wechselnder Name dazu saehe den Zustand doppelt und
					// widerspruechlich an ("Favorited, pressed"). [OC-WCAG-287]
					starAltText: t('files', 'Favorite'),
					starClass: isFavorite ? 'icon-starred' : 'icon-star',
					permalink: this._makePermalink(this.model.get('id')),
					permalinkTitle: t('files', 'Private link:  Only people who have access to the file/folder can use it. Use it as a permanent link for yourself or to point others to files within shares')
				}));

				// TODO: we really need OC.Previews
				var $iconDiv = this.$el.find('.thumbnail');
				var $container = this.$el.find('.thumbnailContainer');
				if (this.model.isDirectory()) {
					var iconUrl = this.model.get('icon') || OC.MimeType.getIconUrl('dir');
					$iconDiv.css('background-image', 'url("' + iconUrl + '")');
					// Ein Ordner hat keine Vorschau, sondern ein Symbol - und das
					// gehört klein und mittig, nicht formatfüllend. Dieselbe
					// Kennzeichnung wie im Fall "keine Vorschau möglich": daran
					// hängt die Gestaltung, und daran erkennt die Design-Ebene,
					// dass hier kein Bild steht, das die Fläche füllen darf.
					$container.removeClass('image').addClass('oco-ohne-vorschau');
					OC.Util.scaleFixForIE8($iconDiv);
				} else if (!this._vorschauMoeglich()) {
					// Ohne die Medienansicht gibt es keine Vorschau. Frueher lief
					// die Anfrage trotzdem los und blieb im Ladekreis haengen -
					// der Kasten drehte sich endlos. Eine ruhige Aussage ist
					// besser als ein Warten, das nie endet.
					this._vorschauHinweis($iconDiv, $container);
				} else {
					$iconDiv.addClass('icon-loading icon-32');
					this.loadPreview(this.model.getFullPath(), this.model.get('mimetype'), this.model.get('etag'), $iconDiv, $container, this.model.isImage());
				}
				// trigger: 'hover' statt des Standards 'hover focus'.
				//
				// Die Schale setzt beim Aufklappen der Detailleiste den Fokus
				// auf die Ueberschrift (tabindex="-1"). Mit dem
				// Standardausloeser klappte damit sofort der schwarze Kasten
				// mit dem Dateinamen auf - obwohl der Zeiger gar nicht ueber
				// der Ueberschrift stand - und verdeckte die Zeile darunter mit
				// Groesse und Datum. Der Kasten wiederholt ohnehin nur, was
				// daneben schon zu lesen ist; beim Zeigen auf einen
				// abgeschnittenen Namen ist er weiter zu haben.
				this.$el.find('[title]').tooltip({placement: 'bottom', trigger: 'hover'});
				if (starHadFocus) {
					this.$('.action-favorite').focus();
				}
			} else {
				this.$el.empty();
			}
			this.delegateEvents();
		},

		/**
		 * Ist eine Vorschau ueberhaupt zu haben?
		 *
		 * Sie kommt aus der App "files_mediaviewer". OC.appswebroots fuehrt die
		 * aktiven Apps mit ihrem Pfad - fehlt der Eintrag, ist die App nicht
		 * eingeschaltet und jede Vorschauanfrage laeuft ins Leere.
		 *
		 * Der Name ist files_mediaviewer, nicht mediaviewer: unter dem kurzen
		 * Namen findet sich nichts, und die Pruefung waere immer negativ
		 * ausgefallen.
		 *
		 * @return bool
		 */
		_vorschauMoeglich: function() {
			return !!(OC.appswebroots && OC.appswebroots.files_mediaviewer);
		},

		/**
		 * Setzt an die Stelle der Vorschau das Symbol des Dateityps und sagt
		 * darunter, woran es liegt.
		 *
		 * @param jQuery $iconDiv Flaeche der Vorschau
		 * @param jQuery $container Umgebung, die im Bildfall die Klasse "image" traegt
		 */
		_vorschauHinweis: function($iconDiv, $container) {
			$iconDiv.removeClass('icon-loading icon-32');
			$container.removeClass('image').addClass('oco-ohne-vorschau');
			var symbol = this.model.get('icon')
				|| OC.MimeType.getIconUrl(this.model.get('mimetype'));
			$iconDiv.css('background-image', 'url("' + symbol + '")');
			if (!$container.find('.oco-vorschau-hinweis').length) {
				$container.append(
					$('<p class="oco-vorschau-hinweis"></p>').text(
						t('files', 'No preview available - the Media Viewer app is switched off.')
					)
				);
			}
		},

		loadPreview: function(path, mime, etag, $iconDiv, $container, isImage) {
			var maxImageWidth  = $container.parent().width() + 50;  // 50px for negative margins
			var maxImageHeight = maxImageWidth / (16/9);
			var smallPreviewSize = 75;

			var isLandscape = function(img) {
				return img.width > (img.height * 1.2);
			};

			var isSmall = function(img) {
				return (img.width * 1.1) < (maxImageWidth * window.devicePixelRatio);
			};

			var getTargetHeight = function(img) {
				if(isImage) {
					var targetHeight = img.height / window.devicePixelRatio;
					if (targetHeight <= smallPreviewSize) {
						targetHeight = smallPreviewSize;
					}
					return targetHeight;
				}else{
					return smallPreviewSize;
				}
			};

			var getTargetRatio = function(img){
				var ratio = img.width / img.height;
				if (ratio > 16/9) {
					return ratio;
				} else {
					return 16/9;
				}
			};

			this._fileList.lazyLoadPreview({
				path: path,
				mime: mime,
				etag: etag,
				y: isImage ? maxImageHeight : smallPreviewSize,
				x: isImage ? maxImageWidth : smallPreviewSize,
				a: isImage ? 1 : null,
				mode: isImage ? 'cover' : null,
				callback: function (previewUrl, img) {
					$iconDiv.previewImg = previewUrl;

					// as long as we only have the mimetype icon, we only save it in case there is no preview
					//
					// Fehlt für den Typ ein Vorschaudienst (etwa SVG ab Werk),
					// reicht lazyLoadPreview das Typsymbol zusammen mit einem nie
					// geladenen Image (Breite 0) weiter. Das ist ebenfalls keine
					// Vorschau: als solche behandelt, füllte das Bildsymbol mit
					// background-size: cover die ganze Fläche und wurde
					// angeschnitten.
					if (!img || !img.width) {
						// Der Ladekreis MUSS auch hier weg. Vorher stand hier ein
						// nacktes return: kam kein Bild zurueck - bei jedem Dateityp
						// ohne Vorschau, und das sind die meisten -, blieb
						// icon-loading fuer immer stehen und der Kasten drehte sich
						// endlos. Statt dessen das Symbol des Dateityps, wie es der
						// Fehlerzweig weiter unten auch tut.
						$iconDiv.removeClass('icon-loading icon-32');
						if (previewUrl) {
							$iconDiv.css('background-image', 'url("' + previewUrl + '")');
							// Was hier ankommt, ist das Symbol des Dateityps, keine
							// Vorschau. Ohne diese Kennzeichnung hält die
							// Design-Ebene es für eine und bläst es auf.
							$container.removeClass('image').addClass('oco-ohne-vorschau');
						}
						return;
					}
					$iconDiv.removeClass('icon-loading icon-32');
					// Jetzt steht wirklich eine Vorschau da.
					//
					// lazyLoadPreview ruft diesen Rueckruf ZWEIMAL: erst mit
					// dem Typsymbol (img fehlt, Zweig oben) und danach mit dem
					// geladenen Bild. Der erste Durchgang kennzeichnet den
					// Behaelter als "ohne Vorschau" - bleibt die Kennzeichnung
					// stehen, zeichnet die Design-Ebene die fertige Vorschau
					// als 48-Pixel-Symbol und loescht ihr Bild
					// (background-image: none). Gemessen: 48x0 und keine
					// Vorschau, obwohl die Adresse geladen war.
					$container.removeClass('oco-ohne-vorschau');
					var targetHeight = getTargetHeight(img);
					if (this.model.isImage() && targetHeight > smallPreviewSize) {
						$container.addClass((isLandscape(img) && !isSmall(img))? 'landscape': 'portrait');
						$container.addClass('image');
					}

					// only set background when we have an actual preview
					// when we don't have a preview we show the mime icon in the error handler
					$iconDiv.css({
						'background-image': 'url("' + previewUrl + '")',
						height: (targetHeight > smallPreviewSize)? 'auto': targetHeight,
						'max-height': isSmall(img)? targetHeight: null
					});

					var targetRatio = getTargetRatio(img);
					$iconDiv.find('.stretcher').css({
						'padding-bottom': (100 / targetRatio) + '%'
					});
				}.bind(this),
				error: function () {
					$iconDiv.removeClass('icon-loading icon-32');
					// Auch hier steht am Ende ein Typsymbol, keine Vorschau.
					this.$el.find('.thumbnailContainer')
						.removeClass('image')
						.addClass('oco-ohne-vorschau'); //fall back to regular view
					$iconDiv.css({
						'background-image': 'url("' + $iconDiv.previewImg + '")'
					});
					OC.Util.scaleFixForIE8($iconDiv);
				}.bind(this)
			});
		}
	});

	OCA.Files.MainFileInfoDetailView = MainFileInfoDetailView;
})();
