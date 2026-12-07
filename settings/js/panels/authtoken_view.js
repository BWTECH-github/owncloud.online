/* global Handlebars, moment */

/**
 * @author Christoph Wurst <christoph@owncloud.com>
 *
 * @copyright Copyright (c) 2018, ownCloud GmbH
 * @license AGPL-3.0
 *
 * This code is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License, version 3,
 * as published by the Free Software Foundation.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License, version 3,
 * along with this program.  If not, see <http://www.gnu.org/licenses/>
 *
 */

(function(OC, _, $, Handlebars, moment) {
	'use strict';

	OC.Settings = OC.Settings || {};

	// Die beiden Datenattribute tragen die Rohwerte: den Zeitstempel der
	// letzten Aktivitaet und die Angabe, ob es die gerade laufende Sitzung ist
	// (der Server setzt canDelete genau dafuer auf false). Die Zellen zeigen
	// davon nur die aufbereitete Form ("vor 3 Minuten"), und die ist uebersetzt
	// - wer daraus wieder eine Zahl lesen wollte, muesste Sprache raten. Das
	// Redesign zeichnet daraus den Statuspunkt der Geraeteliste.
	var TEMPLATE_TOKEN =
		'<tr data-id="{{id}}" data-last-activity="{{lastActivityRaw}}"'
		+ ' data-current="{{#unless canDelete}}1{{/unless}}">'
		+ '<td class="has-tooltip" title="{{name}}"><span class="token-name">{{name}}</span></td>'
		+ '<td><span class="last-activity has-tooltip" title="{{lastActivityTime}}">{{lastActivity}}</span></td>'
		+ '{{#if canDelete}}'
		// Der Kern baut hier ein <a> ohne href: weder fokussierbar noch als
		// Bedienelement erkennbar - das Trennen war nur mit der Maus moeglich.
		// Rolle und Fokusreihenfolge stehen deshalb schon in der Vorlage, damit
		// die Zeile auch ohne die Schale bedienbar ist; die Tastenbehandlung
		// haengt weiter unten am Behaelter.
		+ '<td><a class="icon-delete has-tooltip" role="button" tabindex="0"'
		+ ' title="' + t('settings', 'Disconnect') + '"'
		+ ' aria-label="' + t('settings', 'Disconnect') + ': {{name}}"></a></td>'
		+ '{{else}}'
		+ '<td></td>'
		+ '{{/if}}'
		// Hier stand '<tr>' statt '</tr>': die Zeile wurde nie geschlossen,
		// der Parser schloss sie selbst und oeffnete sofort eine zweite,
		// leere Zeile. Dadurch trug die Tabelle doppelt so viele <tr> wie
		// Sitzungen. Das schliessende Tag beendet die Zeile sauber.
		+ '</tr>';

	// Wie viele Eintraege zuerst gezeigt werden.
	//
	// Die Sitzungsliste waechst mit jeder Anmeldung und hatte kein Ende: auf
	// der Pruefinstanz war die Karte ueber 26 000 Pixel hoch, alles darunter
	// lag praktisch ausserhalb der Seite. Gezeigt wird jetzt der juengste
	// Teil; der Rest kommt auf Anforderung. Die Zahl ist bewusst klein genug,
	// dass die Karte in ein Fenster passt, und gross genug, dass die eigene
	// Sitzung und die typischen Geraete ohne Klick sichtbar sind.
	var ERSTE_EINTRAEGE = 10;

	var SubView = OC.Backbone.View.extend({
		collection: null,

		/** Ob der Nutzer die vollstaendige Liste angefordert hat. */
		_alleZeigen: false,

		/**
		 * token type
		 * - 0: browser
		 * - 1: device
		 *
		 * @see OC\Authentication\Token\IToken
		 */
		type: 0,

		_template: undefined,

		template: function(data) {
			if (_.isUndefined(this._template)) {
				this._template = Handlebars.compile(TEMPLATE_TOKEN);
			}

			return this._template(data);
		},

		initialize: function(options) {
			this.type = options.type;
			this.collection = options.collection;

			this.on(this.collection, 'change', this.render);
		},

		render: function() {
			var _this = this;

			var list = this.$('.token-list');
			var tokens = this.collection.filter(function(token) {
				return parseInt(token.get('type'), 10) === _this.type;
			});

			// Juengste zuerst. Die Liste kam bisher in der Reihenfolge des
			// Servers - wer viele Sitzungen hat, suchte die eigene irgendwo
			// in der Mitte. Die laufende Sitzung (canDelete === false) steht
			// immer ganz oben: sie ist der Bezugspunkt beim Aufraeumen.
			tokens.sort(function(a, b) {
				var aLaeuft = a.get('canDelete') === false;
				var bLaeuft = b.get('canDelete') === false;
				if (aLaeuft !== bLaeuft) {
					return aLaeuft ? -1 : 1;
				}
				return (parseInt(b.get('lastActivity'), 10) || 0)
					- (parseInt(a.get('lastActivity'), 10) || 0);
			});

			list.html('');

			// Show header only if there are tokens to show
			this._toggleHeader(tokens.length > 0);

			var grenze = this._alleZeigen
				? tokens.length
				: Math.min(tokens.length, ERSTE_EINTRAEGE);

			tokens.slice(0, grenze).forEach(function(token) {
				var viewData = token.toJSON();
				var ts = viewData.lastActivity * 1000;
				// Der Rohwert wird gesichert, bevor er ueberschrieben wird.
				viewData.lastActivityRaw = viewData.lastActivity;
				viewData.lastActivity = OC.Util.relativeModifiedDate(ts);
				viewData.lastActivityTime = OC.Util.formatDate(ts, 'LLL');
				var html = _this.template(viewData);
				var $html = $(html);
				$html.find('.has-tooltip').tooltip({container: 'body'});
				list.append($html);
			});

			this._zeigeUmschalter(list, tokens.length, grenze);
		},

		/**
		 * Haengt die Zeile "Alle anzeigen" bzw. "Weniger anzeigen" an.
		 *
		 * Sie traegt bewusst KEIN data-id: die Schale (core/js/
		 * owncloud-online-screens.js) verziert nur Zeilen mit dieser Kennung
		 * und laesst diese hier damit unangetastet.
		 */
		_zeigeUmschalter: function(list, gesamt, gezeigt) {
			if (gesamt <= ERSTE_EINTRAEGE) {
				return;
			}
			var _this = this;
			var text = this._alleZeigen
				? t('settings', 'Show fewer entries')
				: t('settings', 'Show all {count} entries', {count: gesamt});
			var $knopf = $('<button type="button" class="oco-token-mehr"></button>')
				.text(text)
				.attr('aria-expanded', this._alleZeigen ? 'true' : 'false');
			$knopf.on('click', function() {
				_this._alleZeigen = !_this._alleZeigen;
				_this.render();
				// Nach dem Neuaufbau ist der ausloesende Knopf weg - der Fokus
				// gehoert auf seinen Nachfolger, sonst faellt er auf <body>.
				_this.$('.oco-token-mehr').focus();
			});
			var $zelle = $('<td colspan="3"></td>').append($knopf);
			list.append($('<tr class="oco-token-mehr-zeile"></tr>').append($zelle));
			// Sonst bliebe unklar, dass unten noch etwas fehlt.
			if (!this._alleZeigen) {
				$zelle.append($('<span class="oco-token-mehr-hinweis"></span>').text(
					t('settings', '{shown} of {total} shown', {shown: gezeigt, total: gesamt})
				));
			}
		},

		toggleLoading: function(state) {
			this.$('.token-list').toggleClass('icon-loading', state);
		},

		_toggleHeader: function(show) {
			this.$('.hidden-when-empty').toggleClass('hidden', !show);
		}
	});

	var AuthTokenView = OC.Backbone.View.extend({
		collection: null,

		_views: [],

		_form: undefined,

		_tokenName: undefined,

		_addAppPasswordBtn: undefined,

		_result: undefined,

		_newAppLoginName: undefined,

		_newAppPassword: undefined,

		_hideAppPasswordBtn: undefined,

		_addingToken: false,

		initialize: function(options) {
			this.collection = options.collection;

			var tokenTypes = [0, 1];
			var _this = this;
			_.each(tokenTypes, function(type) {
				var el = type === 0 ? '#sessions' : '#apppasswords';
				_this._views.push(new SubView({
					el: el,
					type: type,
					collection: _this.collection
				}));

				var $el = $(el);
				$el.on('click', 'a.icon-delete', _.bind(_this._onDeleteToken, _this));
				// Tastenbedienung fuer den Trennen-Anker.
				//
				// Ein <a> ohne href loest bei Enter nichts aus, die Leertaste
				// rollt nur die Seite - die Aktion war mit der Tastatur allein
				// nicht erreichbar. Die Schale bringt fuer diese Anker eine
				// eigene Behandlung mit und markiert sie dann mit
				// data-oco-taste; wo die Marke steht, haelt sich dieser Zweig
				// heraus, sonst wuerde zweimal getrennt.
				$el.on('keydown', 'a.icon-delete', function(event) {
					if (event.key !== 'Enter' && event.key !== ' '
						&& event.key !== 'Spacebar') {
						return;
					}
					if (this.hasAttribute('data-oco-taste')) {
						return;
					}
					event.preventDefault();
					$(this).trigger('click');
				});
			});

			this._form = $('#app-password-form');
			this._tokenName = $('#app-password-name');
			this._addAppPasswordBtn = $('#add-app-password');
			this._addAppPasswordBtn.click(_.bind(this._addAppPassword, this));

			this._result = $('#app-password-result');
			this._newAppLoginName = $('#new-app-login-name');
			this._newAppLoginName.on('focus', _.bind(this._onNewTokenLoginNameFocus, this));
			this._newAppPassword = $('#new-app-password');
			this._newAppPassword.on('focus', _.bind(this._onNewTokenFocus, this));
			this._hideAppPasswordBtn = $('#app-password-hide');
			this._hideAppPasswordBtn.click(_.bind(this._hideToken, this));
		},

		render: function() {
			_.each(this._views, function(view) {
				view.render();
				view.toggleLoading(false);
			});
		},

		reload: function() {
			var _this = this;

			_.each(this._views, function(view) {
				view.toggleLoading(true);
			});

			var loadingTokens = this.collection.fetch();

			$.when(loadingTokens).done(function() {
				_this.render();
			});
			$.when(loadingTokens).fail(function() {
				OC.Notification.showTemporary(t('settings', 'Error while loading browser sessions and device tokens'));
			});
		},

		_addAppPassword: function() {
			var _this = this;

			var deviceName = this._tokenName.val();
			if (!deviceName) {
				OC.Notification.showTemporary(t('settings', 'Empty app name is not allowed.'));
				return;
			}

			this._toggleAddingToken(true);
			var creatingToken = $.ajax(OC.generateUrl('/settings/personal/authtokens'), {
				method: 'POST',
				data: {
					name: deviceName
				}
			});

			$.when(creatingToken).done(function(resp) {
				_this.collection.add(resp.deviceToken);
				_this.render();
				_this._newAppLoginName.val(resp.loginName);
				_this._newAppPassword.val(resp.token);
				_this._toggleFormResult(false);
				_this._newAppPassword.select();
				_this._tokenName.val('');
			});
			$.when(creatingToken).fail(function() {
				OC.Notification.showTemporary(t('settings', 'Error while creating device token'));
			});
			$.when(creatingToken).always(function() {
				_this._toggleAddingToken(false);
			});
		},

		_onNewTokenLoginNameFocus: function() {
			this._newAppLoginName.select();
		},

		_onNewTokenFocus: function() {
			this._newAppPassword.select();
		},

		_hideToken: function() {
			this._toggleFormResult(true);
		},

		_toggleAddingToken: function(state) {
			this._addingToken = state;
			this._addAppPasswordBtn.toggleClass('icon-loading-small', state);
		},

		_onDeleteToken: function(event) {
			var $target = $(event.target);
			var $row = $target.closest('tr');
			var id = $row.data('id');

			var token = this.collection.get(id);
			if (_.isUndefined(token)) {
				// Ignore event
				return;
			}

			var destroyingToken = token.destroy();

			$row.find('.icon-delete').tooltip('hide');

			var _this = this;
			$.when(destroyingToken).fail(function() {
				OC.Notification.showTemporary(t('settings', 'Error while deleting the token'));
			});
			$.when(destroyingToken).always(function() {
				_this.render();
			});
		},

		_toggleFormResult: function(showForm) {
			this._form.toggleClass('hidden', !showForm);
			this._result.toggleClass('hidden', showForm);
		}
	});

	OC.Settings.AuthTokenView = AuthTokenView;

})(OC, _, $, Handlebars, moment);
