/**
 *
 * @copyright Copyright (c) 2020, ownCloud GmbH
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
 */

/**
 * This gets only loaded if there is a grace period active
 *
 * Dialog nach MASSSTAB 3.6: Absätze, Feldpaar „Lizenzschlüssel“, Knopfreihe
 * mit „Abbrechen“ links und „Lizenzschlüssel speichern“ als Hauptknopf; Enter
 * im Feld speichert. Ein Verweis auf eine Demo-Seite erscheint nur, wenn die
 * Installation einen eingetragen hat (grace_period.demo_key.link) – keine
 * fremde Adresse als Vorgabe.
 */
OC.License = {
	NOTIFICATION_TEMPLATE:
		'<div id="license_notification" title="{{title}}">' +
		'  {{#each msgs}}' +
		'  <p>{{this}}</p>' +
		'  {{/each}}' +
		'  {{#if clickable_link}}' +
		'  <p><a href="{{clickable_link}}" target="_blank" rel="noopener noreferrer">{{clickable_link_text}}</a></p>' +
		'  {{/if}}' +
		'  <p>{{time_remaining_msg}}</p>' +
		'  <div class="oco-feldpaar">' +
		'    <label for="license">{{label}}</label>' +
		'    <input id="license" type="text" autocomplete="off" spellcheck="false"/>' +
		'  </div>' +
		'</div>',

	showNotification: function() {
		if (!this._template) {
			this._template = Handlebars.compile(this.NOTIFICATION_TEMPLATE);
		}

		var tmpl = this._template;
		var self = this;

		$.get(OC.generateUrl('/license/graceperiod'))
			.done(function(data) {
				if (!data || data.apps < 1) {
					return;
				}

				var link = data.demoKeyLink || '';

				// adjust moment's time thresholds for better accuracy:
				// it will show "24 hours" instead of "a day" and "89 minutes" instead of "2 hours"
				// we'll have to restore the defaults afterwards.
				var thresholdH = moment.relativeTimeThreshold('h');
				var thresholdM = moment.relativeTimeThreshold('m');
				moment.relativeTimeThreshold('h', 25);
				moment.relativeTimeThreshold('m', 90);
				var relativeTime = moment(data.end * 1000).fromNow(true);
				moment.relativeTimeThreshold('h', thresholdH);
				moment.relativeTimeThreshold('m', thresholdM);

				var paragraphs = [
					t('core', 'You have enabled one or more Enterprise apps but your installation does not have a valid license yet.'),
					t('core', 'A grace period of 24 hours has started to allow you to get going right away. Once the grace period ends, all Enterprise apps will become disabled unless you supply a valid license key.')
				];
				if (link) {
					paragraphs.push(t('core', 'To try the Enterprise apps, just start a 30-day demo and enter the provided license key below.'));
				}

				var dialog = $(tmpl({
					title: t('core', 'Upgrade to Enterprise'),
					msgs: paragraphs,
					time_remaining_msg: t('core', 'Remaining time: {rtime}', {
						rtime: relativeTime
					}),
					clickable_link: link,
					clickable_link_text: t('core', 'Get your demo key'),
					label: t('core', 'License key')
				}));
				dialog.appendTo('body').ocdialog({
					modal: true,
					closeOnEscape: true,
					buttons: [{
						text: t('core', 'Cancel'),
						click: function() {
							dialog.ocdialog('close');
						}
					}, {
						text: t('core', 'Save license key'),
						defaultButton: true,
						click: function() {
							self._speichern(dialog);
						}
					}],
					close: function() {
						dialog.ocdialog('destroy').remove();
					}
				});
			});
	},

	_speichern: function(dialog) {
		var feld = dialog.find('#license');
		$.post(OC.generateUrl('/license/license'), {
			licenseString: feld.val()
		}).done(function() {
			dialog.ocdialog('close');
		}).fail(function() {
			// Vorher geschah bei einem Fehlschlag nichts.
			feld.attr('aria-invalid', 'true');
			OC.Notification.show(t('core', 'An error occurred. Please try again'), {type: 'error'});
		});
	}
};

$(document).ready(function(){
	OC.License.showNotification();
});
