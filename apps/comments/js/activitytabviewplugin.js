/*
 * @author Joas Schilling <nickvergessen@owncloud.com>
 * Copyright (c) 2016
 *
 * This file is licensed under the Affero General Public License version 3
 * or later.
 *
 * See the COPYING-README file.
 */

(function() {
	OCA.Comments.ActivityTabViewPlugin = {

		/**
		 * Prepare activity for display
		 *
		 * @param {OCA.Activity.ActivityModel} model for this activity
		 * @param {jQuery} $el jQuery handle for this activity
		 * @param {string} view The view that displays this activity
		 */
		prepareModelForDisplay: function (model, $el, view) {
			if (model.get('app') !== 'comments' || model.get('type') !== 'comments') {
				return;
			}

			// Lange Kommentare werden nicht mehr eingeklappt: der eingeklappte
			// Text war unten abgeschnitten und nur per Klick ohne sichtbaren
			// Hinweis aufzuklappen. Der Kommentar steht jetzt vollständig da.
			if (view === 'ActivityTabView') {
				$el.addClass('comment');
			}
		}
	};


})();

OC.Plugins.register('OCA.Activity.RenderingPlugins', OCA.Comments.ActivityTabViewPlugin);
