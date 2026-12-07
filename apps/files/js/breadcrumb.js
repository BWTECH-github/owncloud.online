/**
* ownCloud
*
* @author Vincent Petry
* @copyright Copyright (c) 2014 Vincent Petry <pvince81@owncloud.com>
*
* This library is free software; you can redistribute it and/or
* modify it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE
* License as published by the Free Software Foundation; either
* version 3 of the License, or any later version.
*
* This library is distributed in the hope that it will be useful,
* but WITHOUT ANY WARRANTY; without even the implied warranty of
* MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
* GNU AFFERO GENERAL PUBLIC LICENSE for more details.
*
* You should have received a copy of the GNU Affero General Public
* License along with this library.  If not, see <http://www.gnu.org/licenses/>.
*
*/

(function() {
	/**
	 * @class BreadCrumb
	 * @memberof OCA.Files
	 * @classdesc Breadcrumbs that represent the current path.
	 *
	 * @param {Object} [options] options
	 * @param {Function} [options.onClick] click event handler
	 * @param {Function} [options.onDrop] drop event handler
	 * @param {Function} [options.getCrumbUrl] callback that returns
	 * the URL of a given breadcrumb
	 */
	var BreadCrumb = function(options){
		this.$el = $('<div class="breadcrumb"></div>');
		options = options || {};
		if (options.onClick) {
			this.onClick = options.onClick;
		}
		if (options.onDrop) {
			this.onDrop = options.onDrop;
			this.onOver = options.onOver;
			this.onOut = options.onOut;
		}
		if (options.getCrumbUrl) {
			this.getCrumbUrl = options.getCrumbUrl;
		}
		this.rootName = options.rootName;
		this.rootIconClass = options.rootIconClass;
	};
	/**
	 * @memberof OCA.Files
	 */
	BreadCrumb.prototype = {
		$el: null,
		dir: null,

		/**
		 * Total width of all breadcrumbs
		 * @type int
		 * @private
		 */
		totalWidth: 0,
		breadcrumbs: [],
		onClick: null,
		onDrop: null,
		onOver: null,
		onOut: null,
		rootName: null,
		rootIconClass: null,

		/**
		 * Sets the directory to be displayed as breadcrumb.
		 * This will re-render the breadcrumb.
		 * @param dir path to be displayed as breadcrumb
		 */
		setDirectory: function(dir) {
			dir = dir.replace(/\\/g, '/');
			dir = dir || '/';
			if (dir !== this.dir) {
				this.dir = dir;
				this.render();
			}
		},

		/**
		 * Returns the full URL to the given directory
		 *
		 * @param {Object.<String, String>} part crumb data as map
		 * @param {int} index crumb index
		 * @return full URL
		 */
		getCrumbUrl: function(part, index) {
			return '#';
		},

		/**
		 * Renders the breadcrumb elements
		 */
		render: function() {
			var parts = this._makeCrumbs(this.dir || '/');
			var $crumb;
			this.$el.empty();
			this.breadcrumbs = [];

			for (var i = 0; i < parts.length; i++) {
				var part = parts[i];
				var $link = $('<a></a>').attr('href', this.getCrumbUrl(part, i));
				var $linkDiv = $('<div></div>').text(part.name);
				$link.append($linkDiv);
				$crumb = $('<div class="crumb svg"></div>');
				$crumb.append($link);
				$crumb.attr('data-dir', part.dir);

				if (part.isRoot) {
					$linkDiv.attr('class', this.rootIconClass + ' img');
				}
				this.breadcrumbs.push($crumb);
				this.$el.append($crumb);
				if (this.onClick) {
					$crumb.on('click', this.onClick);
				}
			}
			$crumb.addClass('last');

			// in case svg is not supported by the browser we need to execute the fallback mechanism
			if (!OC.Util.hasSVGSupport()) {
				OC.Util.replaceSVG(this.$el);
			}

			// setup drag and drop
			if (this.onDrop) {
				this.makeDroppable(this.$el.find('.crumb:not(.last)'));
			}

			this._updateTotalWidth();
		},

		/**
		 * Macht die gegebenen Krumen zu Ablagezielen für gezogene Dateien.
		 *
		 * Auch für Krumen außerhalb dieser Leiste: die Kopfzeile der Schale
		 * (core/js/owncloud-online-shell.js) zeichnet ihre eigene Fassung und
		 * bindet sie hierüber an - der Ablage-Handler (_onDropOnBreadCrumb)
		 * liest das Ziel aus data-dir des getroffenen Elements.
		 *
		 * @param {jQuery} $ziele Elemente mit data-dir
		 */
		makeDroppable: function($ziele) {
			if (!this.onDrop || !$ziele || !$ziele.length || !$ziele.droppable) {
				return;
			}
			$ziele.droppable({
				drop: this.onDrop,
				over: this.onOver,
				out: this.onOut,
				tolerance: 'pointer',
				hoverClass: 'canDrop'
			});
		},

		/**
		 * Makes a breadcrumb structure based on the given path
		 *
		 * @param {String} dir path to split into a breadcrumb structure
		 * @return {Object.<String, String>} map of {dir: path, name: displayName}
		 */
		_makeCrumbs: function(dir) {
			var crumbs = [];
			var pathToHere = '';
			// trim leading and trailing slashes
			dir = dir.replace(/^\/+|\/+$/g, '');
			var parts = dir.split('/');
			if (dir === '') {
				parts = [];
			}
			// root part
			crumbs.push({
				dir: '/',
				name: this.rootName,
				isRoot: true,
			});
			for (var i = 0; i < parts.length; i++) {
				var part = parts[i];
				pathToHere = pathToHere + '/' + part;
				crumbs.push({
					dir: pathToHere,
					name: part
				});
			}
			return crumbs;
		},

		/**
		 * Calculate the total breadcrumb width when
		 * all crumbs are expanded
		 */
		_updateTotalWidth: function () {
			this.totalWidth = 0;
			for (var i = 0; i < this.breadcrumbs.length; i++ ) {
				var $crumb = $(this.breadcrumbs[i]);
				$crumb.data('real-width', $crumb.width());
				this.totalWidth += $crumb.width();
			}
			this._resize();
		},

		/**
		 * Show/hide breadcrumbs to fit the given width
		 * 
		 * @param {int} availableWidth available width
		 */
		setMaxWidth: function (availableWidth) {
			if (this.availableWidth !== availableWidth) {
				this.availableWidth = availableWidth;
				this._resize();
			}
		},

		_resize: function() {
			var i, $crumb, $ellipsisCrumb;

			// Ersatzmass, solange niemand setMaxWidth() gerufen hat.
			//
			// Frueher stand hier die EIGENE Breite der Brotkrume - und die
			// taugt als Mass nicht: im Flex-Layout schrumpft der Kasten auf
			// seine Inhaltsbreite (auf der Wurzel gemessene 130 px), damit galt
			// jede weitere Krume als Ueberlauf. Schlimmer noch, der Wert wurde
			// in this.availableWidth festgeschrieben und blieb auch dann
			// stehen, wenn spaeter richtig gemessen wurde. Auf der
			// oeffentlichen Ordnerseite, wo _onResize der Dateiliste initial
			// nie feuert, war das der Dauerzustand: der aktuelle Ordner wurde
			// ausgeblendet und durch einen "..."-Kruemel ersetzt.
			//
			// Der Elternbehaelter (#controls) hat dagegen die Breite, die
			// wirklich zur Verfuegung steht. Und geschrieben wird nichts: ein
			// spaeteres setMaxWidth() gilt weiterhin.
			var availableWidth = this.availableWidth;
			if (!availableWidth) {
				availableWidth = this.$el.parent().width() || this.$el.width();
			}

			if (this.breadcrumbs.length <= 1) {
				return;
			}

			// reset crumbs
			this.$el.find('.crumb.ellipsized').remove();

			// unhide all
			this.$el.find('.crumb.hidden').removeClass('hidden');

			if (this.totalWidth <= availableWidth) {
				// no need to compute breadcrumbs, there is enough space
				return;
			}

			// running width, considering the hidden crumbs
			var currentTotalWidth = $(this.breadcrumbs[0]).data('real-width');
			var firstHidden = true;

			// insert ellipsis after root part (root part is always visible)
			$ellipsisCrumb = $('<div class="crumb ellipsized svg"><span class="ellipsis">...</span></div>');
			$(this.breadcrumbs[0]).after($ellipsisCrumb);
			currentTotalWidth += $ellipsisCrumb.width();

			// Der aktuelle Ordner - die letzte Krume - bleibt IMMER sichtbar.
			// Vorher lief die Schleife bei ihm los und konnte auch ihn
			// ausblenden; uebrig blieb dann "Wurzel > ...", und der Nutzer sah
			// nicht mehr, wo er ist. Ihre Breite ist gesetzt, sie zaehlt also
			// mit, und die Suche nach dem Ueberlauf beginnt eine Krume davor.
			var letzterIndex = this.breadcrumbs.length - 1;
			currentTotalWidth += $(this.breadcrumbs[letzterIndex]).data('real-width');
			i = letzterIndex - 1;

			// find the first section that would cause the overflow
			// then hide everything in front of that
			//
			// this ensures that the last crumb section stays visible
			// for most of the cases and is always the last one to be
			// hidden when the screen becomes very narrow
			while (i > 0) {
				$crumb = $(this.breadcrumbs[i]);
				// if the current breadcrumb would cause overflow
				if (!firstHidden || currentTotalWidth + $crumb.data('real-width') > availableWidth) {
					// hide it
					$crumb.addClass('hidden');
					if (firstHidden) {
						// set the path of this one as title for the ellipsis
						this.$el.find('.crumb.ellipsized')
							.tooltip({title: $crumb.attr('data-dir'), placement: 'bottom'});
						// Das Ziel ist der Verweis DIESER Krume, nicht eine
						// fest verdrahtete Route der angemeldeten Dateien-App:
						// auf der oeffentlichen Linkseite fuehrte
						// "apps/files/?dir=..." den anonymen Besucher auf die
						// Anmeldeseite. getCrumbUrl() hat die Adresse beim
						// Rendern schon richtig gesetzt - fuer jede Ansicht.
						var ziel = $crumb.children('a').attr('href') || '#';
						this.$el.find('.ellipsis')
							.wrap($('<a class="ellipsislink"></a>').attr('href', ziel));
					}
					// and all the previous ones (going backwards)
					firstHidden = false;
				} else {
					// add to total width
					currentTotalWidth += $crumb.data('real-width');
				}
				i--;
			}

			if (firstHidden) {
				// Nichts musste weichen - dann steht die Auslassung fuer nichts
				// und wird wieder entfernt. Vorher blieb sie stehen, sobald die
				// Messung Ueberlauf meldete, aber nur die (jetzt geschuetzte)
				// letzte Krume betroffen gewesen waere: bei zwei Ebenen zeigte
				// die Leiste dann "Wurzel > ... > Ordner" ohne jeden Grund.
				$ellipsisCrumb.remove();
			}

			if (!OC.Util.hasSVGSupport()) {
				OC.Util.replaceSVG(this.$el);
			}
		}
	};

	OCA.Files.BreadCrumb = BreadCrumb;
})();

