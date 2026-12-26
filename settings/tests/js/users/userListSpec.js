/**
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 *
 * This code is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License, version 3,
 * as published by the Free Software Foundation.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License, version 3,
 * along with this program.  If not, see <http://www.gnu.org/licenses/>
 *
 */

describe('OC.Settings.UserList rows', function() {
	var clock;

	// Der Startteil von users.js bedient die ganze Seite der Benutzerverwaltung
	// (Suche, Gruppenliste, Schalter). Geprüft wird hier nur die Zeile, deshalb
	// bleibt er beim Laden aus.
	beforeAll(function(done) {
		var readyStub = sinon.stub($.fn, 'ready');
		var script = document.createElement('script');
		script.src = '/base/settings/js/users/users.js';
		script.onload = function() {
			readyStub.restore();
			done();
		};
		script.onerror = function() {
			readyStub.restore();
			done.fail('settings/js/users/users.js was not served');
		};
		document.head.appendChild(script);
	});

	function user(name, extra) {
		return $.extend({
			name: name,
			displayname: 'Display Name',
			groups: {},
			subadmin: {},
			quota: 'default',
			used: 0,
			isEnabled: true,
			isGuest: false,
			isAvatarAvailable: false,
			isRestoreDisabled: false,
			storageLocation: '/data/' + name,
			backend: 'Database',
			email: '',
			lastLogin: 1,
			creationTime: 1
		}, extra);
	}

	beforeEach(function() {
		$('#testArea').append(
			'<table id="userlist"><tbody>' +
			'<tr style="display: none">' +
			'<th class="name" scope="row"></th>' +
			'<td class="displayName"><span></span></td>' +
			'</tr>' +
			'</tbody></table>'
		);
		window.$userListBody = $('#userlist tbody');
		// Die Auswahl des Kontingents wird verzögert aufgebaut und gehört nicht
		// zum Testaufbau; mit angehaltener Uhr kommt sie nicht dran.
		clock = sinon.useFakeTimers();
	});

	afterEach(function() {
		clock.restore();
	});

	it('keeps the account name in an element of its own', function() {
		var $name = window.UserList.add(user('max.mustermann@example.org')).find('.name');

		expect($name.children('.oco-konto').length).toEqual(1);
		expect($name.find('.oco-kontoname').text()).toEqual('max.mustermann@example.org');
		expect($name.find('.oco-chip--gast').length).toEqual(0);
	});

	it('shows the guest chip next to the name, not as a part of it', function() {
		var $name = window.UserList.add(user('guest@example.org', {isGuest: true})).find('.name');

		expect($name.find('.oco-konto > .oco-chip--gast').length).toEqual(1);
		expect($name.find('.oco-kontoname').text()).toEqual('guest@example.org');
	});

	it('allows a line break behind the @', function() {
		var $name = window.UserList.add(user('guest@example.org')).find('.oco-kontoname');

		expect($name.html()).toEqual('guest@<wbr>example.org');
	});

	it('does not interpret markup in a name', function() {
		var $name = window.UserList.add(user('<b>a</b>@example.org')).find('.oco-kontoname');

		expect($name.find('b').length).toEqual(0);
		expect($name.text()).toEqual('<b>a</b>@example.org');
	});
});
