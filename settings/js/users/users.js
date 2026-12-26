/**
 * Copyright (c) 2014, Arthur Schiwon <blizzz@owncloud.com>
 * Copyright (c) 2014, Raghu Nayyar <beingminimal@gmail.com>
 * Copyright (c) 2011, Robin Appelman <icewind1991@gmail.com>
 * This file is licensed under the Affero General Public License version 3 or later.
 * See the COPYING-README file.
 */

var $userList;
var $userListBody;

var UserDeleteHandler;
var UserList = {
	availableGroups: {},
	offset: 0,
	usersToLoad: 200,
	initialUsersToLoad: 200, // initial number of users to load
	perPageUsersToLoad: 100, // users to load when user scrolls down
	currentUser: '',
	currentGid: '',
	filter: '',

	/**
	 * Erkennt die Escape-Taste in allen Schreibweisen.
	 *
	 * Aeltere Browser melden 'Esc' statt 'Escape'; wo event.key ganz fehlt,
	 * bleibt der Tastencode 27. Alle drei Wege stehen an EINER Stelle, damit
	 * die drei Inline-Editoren sich nicht auseinanderentwickeln.
	 *
	 * @param {Object} event Tastenereignis
	 * @returns {boolean}
	 */
	istEscape: function (event) {
		return event.key === 'Escape' || event.key === 'Esc' || event.keyCode === 27;
	},

	/**
	 * Holt den Fokus zurueck, wenn er beim Schliessen eines Inline-Feldes ins
	 * Leere gefallen ist.
	 *
	 * Wird das Eingabefeld durch den Text ersetzt, verschwindet das Element
	 * unter dem Fokus: er faellt auf <body>, die Tabulatorreihenfolge beginnt
	 * wieder am Seitenanfang. Der Stift der Zelle ist die Stelle, an der die
	 * Bearbeitung begonnen hat - dorthin gehoert er zurueck.
	 *
	 * @param {jQuery} $td Zelle, in der bearbeitet wurde
	 */
	fokusZurueck: function ($td) {
		var aktiv = document.activeElement;
		if (aktiv && aktiv !== document.body && $.contains(document, aktiv)) {
			return;
		}
		$td.find('button.action').first().focus();
	},

	/**
	 * Liest die Fehlermeldung aus einer abgelehnten Antwort.
	 *
	 * Der Server antwortet auf eine ungueltige Eingabe mit HTTP 422 und einem
	 * FLACHEN Koerper {"message": "..."}, waehrend die uebrigen Fehlerwege die
	 * gewohnte Huelle {"status":"error","data":{"message":"..."}} liefern.
	 * Die Fehlerzweige lasen fest result.responseJSON.data.message. Bei 422
	 * gibt es kein data-Feld - der Zugriff warf einen TypeError und riss den
	 * ganzen Zweig mit: Ladekringel drehte weiter, das Feld blieb gesperrt,
	 * der Stift versteckt, die Zelle war bis zum Neuladen der Seite tot.
	 *
	 * Hier werden beide Formen gelesen; faellt beides aus, kommt ein
	 * verstaendlicher Ersatztext. Damit kann kein Fehlerzweig mehr an der
	 * Meldung selbst scheitern.
	 *
	 * @param {Object} antwort jqXHR bzw. Ergebnisobjekt eines Fehlschlags
	 * @param {string} ersatz  Text, wenn die Antwort keinen mitbringt
	 * @returns {string}
	 */
	fehlerText: function (antwort, ersatz) {
		var koerper = (antwort && antwort.responseJSON) ? antwort.responseJSON : antwort;
		if (koerper && koerper.data && koerper.data.message) {
			return koerper.data.message;
		}
		if (koerper && koerper.message) {
			return koerper.message;
		}
		return ersatz || t('settings', 'An error occurred. Please try again later.');
	},

	/**
	 * Initializes the user list
	 * @param $el user list table element
	 */
	initialize: function($el) {
		this.$el = $el;

		UserList.currentUser = OC.getCurrentUser().uid;

		// initially the list might already contain user entries (not fully ajaxified yet)
		// initialize these entries
		this.$el.find('.isEnabled').on('change', this.onEnabledChange);
		UserList.initQuotaSelect(this.$el.find('.quota-user')).on('change', this.onQuotaSelect);
	},

	/**
	 * Add a user row from user object
	 *
	 * @param user object containing following keys:
	 * 			{
	 * 				'name': 			'username',
	 * 				'displayname': 		'Users display name',
	 * 				'groups': 			['group1', 'group2'],
	 * 				'subadmin': 		['group4', 'group5'],
	 *				'enabled'			'true'
	 *				'quota': 			'10 GB',
	 *				'storageLocation':	'/srv/www/owncloud/data/username',
         *                              'creationTime':         '1418632333',
	 *				'lastLogin':		'1418632333'
	 *				'backend':			'LDAP',
	 *				'email':			'username@example.org'
	 *				'isRestoreDisabled':false
	 * 			}
	 * @returns table row created for this user
	 */
	add: function (user) {
		if (this.currentGid && this.currentGid !== '_everyone' && user.groups[this.currentGid] === undefined) {
			return;
		}

		var $tr = $userListBody.find('tr:first-child').clone();
		// this removes just the `display:none` of the template row
		$tr.removeAttr('style');

		/**
		 * Avatar or placeholder
		 */
		if ($tr.find('div.avatardiv').length) {
			if (user.isAvatarAvailable === true) {
				$('div.avatardiv', $tr).avatar(user.name, 32, undefined, undefined, undefined, user.displayname);
			} else {
				$('div.avatardiv', $tr).imageplaceholder(user.displayname, undefined, 32);
			}
		}

		/**
		 * add username and displayname to row (in data and visible markup)
		 */
		$tr.data('uid', user.name);
		$tr.data('displayname', user.displayname);
		$tr.data('mailAddress', user.email);
		$tr.data('restoreDisabled', user.isRestoreDisabled);
		// Der Name steht in einem eigenen Kasten neben Bild und „Mehr“. Die
		// Zelle darf wegen des Menüs nicht abschneiden: Ohne Kasten lief ein
		// langer Name unter Chip und Knopf hindurch in die Nachbarspalte - bei
		// Gästen immer, ihr Name ist die Mailadresse. Umbrochen wird möglichst
		// hinter dem @. Den Namen liest zeilenKonto
		// (core/js/owncloud-online-screens.js) aus .oco-kontoname.
		var $konto = $('<span class="oco-konto"><span class="oco-kontoname"></span></span>');
		var $kontoname = $konto.children().text(user.name);
		$kontoname.html($kontoname.html().replace(/@/g, '@<wbr>'));
		// Gastkonten (guests-App) sichtbar kennzeichnen: der Chip steht unter
		// dem Anmeldenamen. Bisher war ein Gast nur an der Gruppe guest_app zu
		// erkennen - und die steht in einer Nebenspalte, die auch abgeschaltet
		// sein kann. Das Kennzeichen liefert der Server je Zeile (isGuest).
		if (user.isGuest === true) {
			$('<span class="oco-chip oco-chip--gast"></span>')
				.text(t('core', 'Guest'))
				.appendTo($konto);
		}
		$tr.find('.name').empty().append($konto);
		$tr.find('td.displayName > span').text(user.displayname);
		$tr.find('td.mailAddress > span').text(user.email);
		// Der Hinweis gehoert an den Inhaltsbereich, nicht in die Zelle:
		// settings/css/settings.css schneidet jede Zelle ab (overflow: hidden,
		// damit lange Werte mit Auslassungszeichen enden), und ueber der Zelle
		// liegt die Kopfzeile. Ohne container haengt Bootstrap den Kasten in
		// die Zelle - gemessen ragte er 49 Pixel ueber deren Oberkante hinaus
		// und war dort weggeschnitten, sichtbar blieb nur "setzen". Dieselbe
		// Vorsorge treffen weiter unten "Letzter Login" und "Erstellzeit".
		$tr.find('td.displayName > .action').tooltip({placement: 'top', container: '#app-content'});
		$tr.find('td.mailAddress > .action').tooltip({placement: 'top', container: '#app-content'});
		$tr.find('td.password > .action').tooltip({placement: 'top', container: '#app-content'});


		/**
		 * groups and subadmins
		 */
		var $tdGroups = $tr.find('td.groups');
		this._updateGroupListLabel($tdGroups, user.groups);
		$tdGroups.find('.action').tooltip({placement: 'top', container: '#app-content'});

		var $tdSubadmins = $tr.find('td.subadmins');
		this._updateGroupListLabel($tdSubadmins, user.subadmin);
		$tdSubadmins.find('.action').tooltip({placement: 'top', container: '#app-content'});

		/**
		 * enabled
		 */
		var $tdEnabled = $tr.find('.isEnabled');
		if(user.name !== UserList.currentUser) {
			$tdEnabled.attr("checked", user.isEnabled);
			// Ohne Namen meldet die Sprachausgabe in jeder Zeile dasselbe
			// "Kontrollkaestchen" - in einer Tabelle mit fuenfzig Konten ist
			// das wertlos. Der Name nennt deshalb den Benutzer.
			$tdEnabled.attr('aria-label', t('settings', 'Enabled') + ': ' + user.name);
			$tdEnabled.on('change', UserList.onEnabledChange);
		} else {
			// Das eigene Konto laesst sich nicht abschalten - der Server
			// lehnt das mit 403 ab (settings/Controller/UsersController.php).
			// Bisher blieb die Zelle deshalb leer, und genau die Zeile, die
			// ein Admin zuerst ansieht, sah kaputt aus. Statt der Leere steht
			// dort jetzt der Grund.
			$tdEnabled.replaceWith(
				$('<span class="oco-eigenes-konto"></span>').text(t('settings', 'Own account'))
			);
		}

		/**
		 * resend invitation email action
		 */
		if (user.lastLogin === 0 && user.isGuest !== true) {
			// alt="" - das Symbol ist Schmuck, den Namen traegt der Link
			// darum (title). Ohne alt meldet die Sprachausgabe den Dateinamen
			// der Grafik (WCAG 1.1.1); gemessen waren es drei solche Bilder
			// auf der Benutzerseite.
			var resendImage = $('<img class="action" alt="">').attr({
				src: OC.imagePath('core', 'actions/mail')
			});
			// Anker ohne Ziel ist ein Knopf: Rolle und Name gehoeren an den Anker,
			// die Leertaste liefert der zentrale Handler der Schale.
			var resendLink = $('<a class="action resendInvitationEmail">')
				.attr({
					href: '#',
					role: 'button',
					'aria-label': t('settings', 'Resend invitation email') + ': ' + user.name,
					'title': t('settings', 'Resend invitation email')
				})
				.append(resendImage);
			$tr.find('td.resendInvitationEmail').append(resendLink);
		}

		/**
		 * remove action
		 */
		if ($tr.find('td.remove img').length === 0 && OC.currentUser !== user.name) {
			// Dasselbe wie beim Einladungssymbol: Schmuck, Name am Link.
			var deleteImage = $('<img class="action" alt="">').attr({
				src: OC.imagePath('core', 'actions/delete')
			});
			var deleteLink = $('<a class="action delete">')
				.attr({
					href: '#',
					role: 'button',
					'aria-label': t('settings', 'Delete') + ': ' + user.name,
					'title': t('settings', 'Delete')
				})
				.append(deleteImage);
			$tr.find('td.remove').append(deleteLink);
		} else if (OC.currentUser === user.name) {
			$tr.find('td.remove a').remove();
		}

		/**
		 * quota
		 */
		var $quotaSelect = $tr.find('.quota-user');
		// Auch hier: ein Auswahlfeld ohne Namen ist in einer langen Tabelle
		// nicht zuzuordnen.
		$quotaSelect.attr('aria-label', t('settings', 'Quota') + ': ' + user.name);
		if (user.quota === 'default') {
			$quotaSelect
				.data('previous', 'default')
				.find('option').attr('selected', null)
				.first().attr('selected', 'selected');
		} else {
			var $options = $quotaSelect.find('option');
			var $foundOption = $options.filterAttr('value', user.quota);
			if ($foundOption.length > 0) {
				$foundOption.attr('selected', 'selected');
			} else {
				// append before "Other" entry
				$options.last().before('<option value="' + escapeHTML(user.quota) + '" selected="selected">' + escapeHTML(user.quota) + '</option>');
			}
		}

		/**
		 * Belegung als Balken. Ohne bekannte Belegung bleibt er verborgen --
		 * ein leerer Balken waere eine Aussage, die wir nicht treffen koennen.
		 */
		UserList._renderQuotaBar($tr, user);

		/**
		 * storage location
		 */
		$tr.find('td.storageLocation').text(user.storageLocation);

		/**
		 * user backend
		 */
		$tr.find('td.userBackend').text(user.backend);

		/**
		 * last login
		 */
		var lastLoginRel = t('settings', 'never');
		var lastLoginAbs = lastLoginRel;
		if(user.lastLogin !== 0) {
			lastLoginRel = OC.Util.relativeModifiedDate(user.lastLogin);
			lastLoginAbs = OC.Util.formatDate(user.lastLogin);
		}
		var $tdLastLogin = $tr.find('td.lastLogin');
		$tdLastLogin.text(lastLoginRel);
		$tdLastLogin.attr('title', lastLoginAbs);
		// setup tooltip with #app-content as container to prevent the td to resize on hover
		$tdLastLogin.tooltip({placement: 'top', container: '#app-content'});

                /**
                 * creation time
                 */
                var creationTimeRel = t('settings', 'unknown');
                var creationTimeAbs = creationTimeRel;
                if(user.creationTime !== 0) {
                        creationTimeRel = OC.Util.relativeModifiedDate(user.creationTime);
                        creationTimeAbs = OC.Util.formatDate(user.creationTime);
                }
                var $tdCreationTime = $tr.find('td.creationTime');
                $tdCreationTime.text(creationTimeRel);
                $tdCreationTime.attr('title', creationTimeAbs);
                // setup tooltip with #app-content as container to prevent the td to resize on hover
                $tdCreationTime.tooltip({placement: 'top', container: '#app-content'});

		/**
		 * append generated row to user list
		 */
		$tr.appendTo($userList);
		if(UserList.isEmpty === true) {
			$tr.show();
			UserList.isEmpty = false;
			UserList.checkUsersToLoad();
		}

		$quotaSelect.on('change', UserList.onQuotaSelect);

		// defer init so the user first sees the list appear more quickly
		window.setTimeout(function(){
			UserList.initQuotaSelect($quotaSelect);
		}, 0);
		return $tr;
	},
	// From http://my.opera.com/GreyWyvern/blog/show.dml/1671288
	alphanum: function(a, b) {
		function chunkify(t) {
			var tz = [], x = 0, y = -1, n = 0, i, j;

			while (i = (j = t.charAt(x++)).charCodeAt(0)) {
				var m = (i === 46 || (i >=48 && i <= 57));
				if (m !== n) {
					tz[++y] = "";
					n = m;
				}
				tz[y] += j;
			}
			return tz;
		}

		var aa = chunkify(a.toLowerCase());
		var bb = chunkify(b.toLowerCase());

		for (var x = 0; aa[x] && bb[x]; x++) {
			if (aa[x] !== bb[x]) {
				var c = Number(aa[x]), d = Number(bb[x]);
				if (c === aa[x] && d === bb[x]) {
					return c - d;
				} else {
					return (aa[x] > bb[x]) ? 1 : -1;
				}
			}
		}
		return aa.length - bb.length;
	},
	preSortSearchString: function(a, b) {
		var pattern = this.filter;
		if(typeof pattern === 'undefined') {
			return undefined;
		}
		pattern = pattern.toLowerCase();
		var aMatches = false;
		var bMatches = false;
		if(typeof a === 'string' && a.toLowerCase().indexOf(pattern) === 0) {
			aMatches = true;
		}
		if(typeof b === 'string' && b.toLowerCase().indexOf(pattern) === 0) {
			bMatches = true;
		}

		if((aMatches && bMatches) || (!aMatches && !bMatches)) {
			return undefined;
		}

		if(aMatches) {
			return -1;
		} else {
			return 1;
		}
	},
	checkUsersToLoad: function() {
		if(UserList.isEmpty === false) {
			UserList.usersToLoad = UserList.perPageUsersToLoad;
		} else {
			UserList.usersToLoad = UserList.initialUsersToLoad;
		}
	},
	empty: function() {
		//one row needs to be kept, because it is cloned to add new rows
		$userListBody.find('tr:not(:first)').remove();
		// Waehrend nachgeladen wird, steht noch nicht fest, ob die Liste leer
		// bleibt - der Kasten verschwindet und kommt erst mit dem Ergebnis
		// zurueck. Sonst blitzte er bei jeder Suche kurz auf.
		$('#userlist-empty').addClass('hidden');
		var $tr = $userListBody.find('tr:first');
		$tr.hide();
		//on an update a user may be missing when the username matches with that
		//of the hidden row. So change this to a random string.
		$tr.data('uid', Math.random().toString(36).substring(2));
		UserList.isEmpty = true;
		UserList.offset = 0;
		UserList.checkUsersToLoad();
	},
	hide: function(uid) {
		UserList.getRow(uid).hide();
	},
	show: function(uid) {
		UserList.getRow(uid).show();
	},
	markRemove: function(uid) {
		var $tr = UserList.getRow(uid);
		var groups = $tr.find('.groups').data('groups');
		for(var i in groups) {
			var gid = groups[i]['gid'];
			var $li = GroupList.getGroupLI(gid);
			var userCount = GroupList.getUserCount($li);
			GroupList.setUserCount($li, userCount - 1);
		}
		GroupList.decEveryoneCount();
		UserList.hide(uid);
	},
	remove: function(uid) {
		UserList.getRow(uid).remove();
		// War das die letzte Zeile, ist die Liste jetzt leer - der
		// Leerzustand muss auch ohne neuen Serveraufruf erscheinen.
		UserList._leerzustand();
	},
	undoRemove: function(uid) {
		var $tr = UserList.getRow(uid);
		var groups = $tr.find('.groups').data('groups');
		for(var i in groups) {
			var gid = groups[i]['gid'];
			var $li = GroupList.getGroupLI(gid);
			var userCount = GroupList.getUserCount($li);
			GroupList.setUserCount($li, userCount + 1);
		}
		GroupList.incEveryoneCount();
		UserList.getRow(uid).show();
	},
	has: function(uid) {
		return UserList.getRow(uid).length > 0;
	},
	getRow: function(uid) {
		return $userListBody.find('tr').filter(function(){
			return UserList.getUID(this) === uid;
		});
	},
	getUID: function(element) {
		return ($(element).closest('tr').data('uid') || '').toString();
	},
	getDisplayName: function(element) {
		return ($(element).closest('tr').data('displayname') || '').toString();
	},
	getMailAddress: function(element) {
		return ($(element).closest('tr').data('mailAddress') || '').toString();
	},
	getRestoreDisabled: function(element) {
		return ($(element).closest('tr').data('restoreDisabled') || '');
	},
	initDeleteHandling: function() {
		//set up handler
		UserDeleteHandler = new DeleteHandler('/settings/users/users', 'username',
											UserList.markRemove, UserList.remove, UserList.undoRemove);

		//when to mark user for delete
		$userListBody.on('click', '.delete', function () {
			// Call function for handling delete/undo
			var uid = UserList.getUID(this);
			OC.dialogs.confirm(
				t('settings', 'You are about to delete a user. This action can\'t be undone and is permanent. All user data, files and shares will be deleted. Are you sure that you want to permanently delete {userName}?', {userName: uid}),
				t('settings', 'Delete user'),
				function (confirmation) {
					if (confirmation) {
						UserDeleteHandler.mark(uid);
						UserDeleteHandler.deleteEntry();
					}
				}
			);
		});
	},
	initResendInvitationEmailHandling: function () {
		$userListBody.on('click', '.action.resendInvitationEmail', function () {
			var uid = UserList.getUID(this);
			$.post(
				OC.generateUrl('/resend/invitation/{id}', {id: uid}),
				{}
			).done(function () {
				OC.Notification.showTemporary(t('settings', 'The invitation email for this user has been resent'));
			}).error(function () {
				OC.Notification.showTemporary(t('settings', 'The invitation email for this user could not be resent'));
			});
		});
	},
	update: function (gid, limit) {
		if (UserList.updating) {
			return;
		}
		if(!limit) {
			limit = UserList.usersToLoad;
		}
		$userList.siblings('.loading').css('visibility', 'visible');
		UserList.updating = true;
		if(gid === undefined) {
			gid = '';
		}
		UserList.currentGid = gid;
		var pattern = this.filter;
		$.get(
			OC.generateUrl('/settings/users/users'),
			{ offset: UserList.offset, limit: limit, gid: gid, pattern: pattern },
			function (result) {
				var trs = [];
				//The offset does not mirror the amount of users available,
				//because it is backend-dependent. For correct retrieval,
				//always the limit(requested amount of users) needs to be added.
				$.each(result, function (index, user) {
					if(UserList.has(user.name)) {
						return true;
					}
					var $tr = UserList.add(user);
					trs.push($tr);
				});
				if (result.length > 0) {
					$userList.siblings('.loading').css('visibility', 'hidden');
					// reset state on load
					UserList.noMoreEntries = false;
				}
				else {
					UserList.noMoreEntries = true;
					$userList.siblings('.loading').remove();
				}
				UserList.offset += limit;
				UserList._leerzustand();
			}).always(function() {
				UserList.updating = false;
			});
	},

	applyGroupSelect: function (element, user, checked) {
		var $element = $(element);

		var checkHandler = null;
		if(user) { // Only if in a user row, and not the #newusergroups select
			checkHandler = function (group) {
				if (user === OC.currentUser && group === 'admin') {
					return false;
				}
				if (!oc_isadmin && checked.length === 1 && checked[0] === group) {
					return false;
				}
				$.post(
					OC.filePath('settings', 'ajax', 'togglegroups.php'),
					{
						username: user,
						group: group
					},
					function (response) {
						if (response.status === 'success') {
							GroupList.update();
							var groupGID = response.data.group.gid;
							var groupName = response.data.group.name;
							if (UserList.availableGroups[groupGID] === undefined &&
								response.data.action === 'add'
							) {
								UserList.availableGroups[groupGID] = {
									'gid': groupGID,
									'name': groupName
								};
							}

							if (response.data.action === 'add') {
								GroupList.incGroupCount(groupGID);
							} else {
								GroupList.decGroupCount(groupGID);
							}
						}
						if (response.data.message) {
							OC.Notification.show(response.data.message);
						}
					}
				);
			};
		}

		$element.multiSelect({
			selectedFirst: true,
			checked: checked,
			oncheck: checkHandler,
			onuncheck: checkHandler,
			minWidth: 100
		});
	},

	applySubadminSelect: function (element, user, checked) {
		var $element = $(element);
		var checkHandler = function (group) {
			if (group === 'admin') {
				return false;
			}
			$.post(
				OC.filePath('settings', 'ajax', 'togglesubadmins.php'),
				{
					username: user,
					group: group
				},
				function () {
				}
			);
		};

		$element.multiSelect({
			createText: null,
			checked: checked,
			oncheck: checkHandler,
			onuncheck: checkHandler,
			minWidth: 100
		});
	},

	_onScroll: function() {
		if (!!UserList.noMoreEntries) {
			return;
		}
		if (UserList.scrollArea.scrollTop() + UserList.scrollArea.height() > UserList.scrollArea.get(0).scrollHeight - 500) {
			UserList.update(UserList.currentGid);
		}
	},

	/**
	 * Zeichnet den Belegungsbalken einer Zeile.
	 *
	 * Sichtbar wird er nur, wenn die Belegung bekannt ist. Ist kein Kontingent
	 * gesetzt (unbegrenzt oder Vorgabe ohne Wert), steht dort nur die belegte
	 * Menge -- ohne Balken, denn zu wieviel Prozent von unbegrenzt etwas belegt
	 * ist, laesst sich nicht sagen.
	 *
	 * @param {jQuery} $tr Zeile
	 * @param {object} user Datensatz aus der Liste
	 */
	_renderQuotaBar: function($tr, user) {
		var $bar = $tr.find('.oco-quota-bar');
		if (!$bar.length) { return; }

		var belegt = (typeof user.used === 'number' && user.used >= 0) ? user.used : null;
		// Für das Neuzeichnen nach einer Änderung des Kontingents (onQuotaSelect)
		$tr.data('ocoBelegt', belegt);
		if (belegt === null) {
			$bar.addClass('hidden').removeAttr('role').removeAttr('aria-label');
			return;
		}

		var grenze = null;
		if (user.quota && user.quota !== 'default' && user.quota !== 'none') {
			var gerechnet = OC.Util.computerFileSize(user.quota);
			if (gerechnet !== null && gerechnet > 0) { grenze = gerechnet; }
		} else if (user.quota === 'default') {
			var vorgabe = $('#default_quota').val();
			if (vorgabe && vorgabe !== 'none' && vorgabe !== 'default') {
				var gerechneteVorgabe = OC.Util.computerFileSize(vorgabe);
				if (gerechneteVorgabe !== null && gerechneteVorgabe > 0) {
					grenze = gerechneteVorgabe;
				}
			}
		}

		var text = OC.Util.humanFileSize(belegt);
		var langtext = null;
		var $track = $bar.find('.oco-bar');
		var $fill = $track.find('span');

		if (grenze === null) {
			$track.addClass('hidden');
			$fill.css('width', '0%');
			$tr.find('td.usage').removeClass('oco-full');
			$bar.removeAttr('role').removeAttr('aria-valuenow')
				.removeAttr('aria-valuemin').removeAttr('aria-valuemax');
		} else {
			var anteil = Math.min(100, Math.round((belegt / grenze) * 100));
			$track.removeClass('hidden');
			$fill.css('width', anteil + '%');
			$tr.find('td.usage').toggleClass('oco-full', anteil >= 90);
			// In der Spalte steht die kurze Form „3.6 MB / 1 GB": sie braucht
			// 70 statt 120 Pixel, und den Anteil zeigt die Spur daneben
			// ohnehin. Der ausgeschriebene Satz geht nicht verloren - er
			// steht als Kurzinfo am Balken und als Beschriftung fuer
			// Vorlesewerkzeuge (weiter unten). Die kurze Form ist reine
			// Zahl und Schraegstrich und braucht deshalb keine Uebersetzung.
			langtext = t('core', '{used} of {total} used', {
				used: text,
				total: OC.Util.humanFileSize(grenze)
			});
			text = text + ' / ' + OC.Util.humanFileSize(grenze);
			$bar.attr({
				role: 'progressbar',
				'aria-valuenow': anteil,
				'aria-valuemin': 0,
				'aria-valuemax': 100
			});
		}

		// Kurzinfo und Vorlese-Beschriftung tragen den ausgeschriebenen Satz,
		// die Spalte selbst die kurze Form. Ohne bekanntes Kontingent gibt es
		// keine lange Form - dann sind beide gleich.
		$bar.find('.oco-bar-text').text(text).attr('title', langtext || text);
		$bar.attr('aria-label', t('settings', 'Quota') + ': ' + (langtext || text))
			.removeClass('hidden');
	},

	/**
	 * Prueft eine Kontingent-Eingabe - mit den Regeln des SERVERS, nicht mit
	 * den grosszuegigeren der Oberflaeche.
	 *
	 * Der Unterschied war teuer: OC.Util.computerFileSize trimmt,
	 * OC_Helper::computerFileSize nicht. "1 GB " mit einem Leerzeichen am
	 * Ende kam durch die Oberflaeche und wurde auf dem Server zu " B" - also
	 * null Byte. Der Admin sah "gespeichert", das Konto konnte nichts mehr
	 * hochladen. Gemessen wurde ausserdem: "abc", "<b>x</b>" und eine leere
	 * Eingabe ergaben ebenfalls " B", "-5" ergab "?", "0" ergab "0 B" - alles
	 * ohne einen einzigen Hinweis. ("0" bleibt zulaessig - null Byte ist ein
	 * gewolltes Kontingent und wird als "0 B" angezeigt.)
	 *
	 * Deshalb wird hier VOR dem Absenden getrimmt und geprueft, und der
	 * Server lehnt dasselbe noch einmal ab (settings/ajax/setquota.php,
	 * lib/private/User/User.php).
	 *
	 * @param {string} wert Eingabe des Nutzers
	 * @returns {string|null} Meldung, oder null wenn der Wert taugt
	 */
	pruefeKontingent: function(wert) {
		var eingabe = $.trim(String(wert === null || wert === undefined ? '' : wert));
		if (eingabe === '' || ['default', 'none'].indexOf(eingabe) !== -1) {
			return null;
		}
		var bytes = OC.Util.computerFileSize(eingabe);
		if (bytes === null || bytes === false || isNaN(bytes)) {
			return t('settings', 'Invalid quota value "{val}"', {val: wert});
		}
		if (bytes < 0) {
			return t('settings', 'The quota must not be negative');
		}
		return null;
	},

	/**
	 * Baut ein Kontingent-Auswahlfeld auf und haengt die Pruefung an den
	 * Zweig "Andere ..." - an EINER Stelle, damit die drei Aufrufer nicht
	 * auseinanderlaufen koennen.
	 *
	 * @param {jQuery} $select Auswahlfeld
	 * @returns {jQuery} dasselbe Feld
	 */
	initQuotaSelect: function($select) {
		return $select
			.data('singleselect-validate', UserList.pruefeKontingent)
			.singleSelect();
	},

	/**
	 * Event handler for when a quota has been changed through a single select.
	 * This will save the value.
	 */
	onQuotaSelect: function(ev) {
		var $select = $(ev.target);
		var uid = UserList.getUID($select);
		var quota = $select.val();
		if (quota === 'other') {
			return;
		}
		var fehler = UserList.pruefeKontingent(quota);
		if (['default', 'none'].indexOf(quota) === -1 && fehler) {
			// the select component has added the bogus value, delete it again
			$select.find('option[selected]').remove();
			OC.Notification.showTemporary(fehler);
			return;
		}
		UserList._updateQuota(uid, quota, function(returnedQuota){
			if (quota !== returnedQuota) {
				$select.find(':selected').text(returnedQuota);
			}
			// Balken, Anteil und „Voll“ gelten jetzt für das neue Kontingent.
			// Vorher blieben sie bis zum Neuladen beim alten stehen: nach dem
			// Erhöhen stand die Zeile weiter auf „Voll“.
			var $tr = $select.closest('tr');
			if ($tr.length) {
				UserList._renderQuotaBar($tr, {used: $tr.data('ocoBelegt'), quota: returnedQuota});
			} else {
				// Das Standard-Kontingent (ohne Zeile): Alle Konten auf
				// „Standard“ rechnen ab jetzt mit dem neuen Wert. Ihre Balken
				// standen bisher bis zum Neuladen beim alten.
				$userListBody.find('tr').each(function () {
					var $zeile = $(this);
					if ($zeile.find('.quota-user').val() === 'default') {
						UserList._renderQuotaBar($zeile, {used: $zeile.data('ocoBelegt'), quota: 'default'});
					}
				});
			}
			// Bestätigung wie beim Aktivieren und Deaktivieren; bisher blieb
			// das Setzen stumm. Angezeigt wird der Eintrag der Auswahl
			// („Standard“, „Unbegrenzt“, „5 GB“), nicht der Rohwert.
			var anzeige = $.trim($select.find(':selected').text());
			OC.Notification.showTemporary(uid
				? t('settings', 'Quota of {uid} set to {quota}', {uid: uid, quota: anzeige}, undefined, {escape: false})
				: t('settings', 'Saved'));
		});
	},

	/**
	 * Saves the quota for the given user
	 * @param {String} [uid] optional user id, sets default quota if empty
	 * @param {String} quota quota value
	 * @param {Function} ready callback after save
	 */
	_updateQuota: function(uid, quota, ready) {
		$.post(
			OC.filePath('settings', 'ajax', 'setquota.php'),
			{username: uid, quota: quota},
			function (result) {
				// Abgelehnt (ungültiger Wert, fehlendes Recht): Bisher lief der
				// Rückruf trotzdem weiter und schrieb undefined ins Feld.
				if (!result || result.status !== 'success') {
					OC.Notification.showTemporary(UserList.fehlerText(result,
						t('core', 'An error occurred. Please try again')));
					return;
				}
				if (ready) {
					ready(result.data.quota);
				}
			}
		);
	},

	/**
         * Event handler for when a enabled value has been changed.
         * This will save the value.
         */
        onEnabledChange: function() {
                var $select = $(this);
                var uid = UserList.getUID($select);
                var enabled = $select.prop('checked') ? 'true' : 'false';

                UserList._updateEnabled(uid, enabled,
                        function(returnedEnabled){
                                if (enabled !== returnedEnabled) {
                                          $select.prop('checked', user.isEnabled);
                                }
                        });
        },


        /**
         * Saves the enabled value for the given user
         * @param {String} [uid] optional user id, sets default quota if empty
         * @param {String} enabled value
         * @param {Function} ready callback after save
         */
        _updateEnabled: function(uid, enabled, ready) {
               $.post(
                        OC.generateUrl('/settings/users/{id}/enabled', {id: uid}),
                        {username: uid, enabled: enabled},
                        function (result) {
                               	if(result.status == 'success') {
                                        OC.Notification.showTemporary(t('settings', 'User {uid} has been {state}!',
                                                                        {uid: uid,
                                                                        state: result.data.enabled === 'true' ?
                                                                        t('settings', 'enabled') :
                                                                        t('settings', 'disabled')}
                                                                     ));
				} else {
                                        OC.Notification.showTemporary(t('settings', result.data.message));
				}
                        }
               );
        },


	/**
	 * Liest die Gruppen aus der OFFENEN Auswahlliste - also aus den Kaestchen,
	 * die der Nutzer gerade sieht.
	 *
	 * jquery.multiselect fuehrt seine eigene Liste (settings.checked) im
	 * Inneren des Plugins; von aussen ist sie nicht zu erreichen. Die
	 * Kaestchen selbst sind es. Ihre Kennung traegt den Gruppennamen hinter
	 * dem Praefix "ms<nummer>-option-"; die Nummer steht als data-msid am
	 * verborgenen <select>.
	 *
	 * @param {jQuery} $td       Zelle bzw. Feld mit der Auswahl
	 * @param {Object} [bekannt] Nachschlagewerk gid -> {gid, name}
	 * @returns {Object|null}    gid -> {gid, name}, oder null ohne offene Liste
	 */
	_gewaehlteGruppen: function($td, bekannt) {
		var $select = $td.find('select.multiselect');
		var $liste = $td.find('ul.multiselectoptions');
		if (!$select.length || !$liste.length) {
			return null;
		}
		var praefix = 'ms' + $select.attr('data-msid') + '-option-';
		var groups = {};
		$liste.find('input:checked').each(function() {
			var kennung = String($(this).attr('id') || '');
			if (kennung.indexOf(praefix) !== 0) {
				return;
			}
			var gid = kennung.substring(praefix.length);
			var info = (bekannt && bekannt[gid]) ? bekannt[gid] : null;
			groups[gid] = {
				'gid': gid,
				// Faellt das Nachschlagewerk aus, steht der Name in der
				// Beschriftung neben dem Kaestchen.
				'name': info ? info['name'] : $(this).next('label').text().trim()
			};
		});
		return groups;
	},

	/**
	 * Legt die offene Gruppenliste an ihren Auslöser: mit vier Pixeln
	 * Abstand darunter - oder darüber, wenn unten der Platz fehlt (letzte
	 * Zeilen, kurzes Fenster, Reiterleiste auf dem Handy).
	 *
	 * core/js/multiselect.js wählt die Richtung an der Höhe des DOKUMENTS.
	 * In der Schale rollt aber nicht das Dokument, sondern #app-content; die
	 * Wahl traf deshalb nichts, und das Blatt setzte die Liste ohnehin immer
	 * nach unten. In den letzten Zeilen hing sie so bis zu 114 Pixel unter
	 * dem Rand des Rollbereichs (gemessen auf 18130, 1440 x 900).
	 *
	 * Gemessen wird deshalb der Bereich, der wirklich zu sehen ist
	 * (_visibleArea). Die Werte gehen als Eigenschaften (--oco-list-*) an die
	 * Liste; das Blatt setzt sie mit !important durch, weil multiselect.js
	 * top, left, width und max-height inline schreibt und beim Anhaken
	 * nachanimiert.
	 *
	 * @param {jQuery} $field Zelle bzw. Feld mit Auslöser und offener Liste
	 * @param {boolean} [isRetry] interner Zweitversuch
	 */
	_placeGroupList: function($field, isRetry) {
		var trigger = $field.find('.groupsListContainer').get(0);
		var list = $field.find('ul.oco-group-select-list').get(0);
		if (!trigger || !list) {
			return;
		}
		// multiselect.js blendet die Liste mit slideDown ein. jQuery zeigt
		// sie dabei sofort an; sollte sie doch erst im nächsten Bild
		// erscheinen, wird einmal nachgemessen.
		if (!list.offsetParent) {
			if (!isRetry) {
				window.requestAnimationFrame(function () {
					UserList._placeGroupList($field, true);
				});
			}
			return;
		}
		var GAP = 4; // Luft zwischen Feld und Liste
		var EDGE = 8; // Mindestabstand zum Rand des sichtbaren Bereichs
		var MIN_HEIGHT = 120; // so viel Liste bleibt auch im engsten Fenster

		var area = UserList._visibleArea(list, trigger);
		var triggerBox = trigger.getBoundingClientRect();
		// Erst mit der Obergrenze des Blatts messen, dann entscheiden.
		list.style.removeProperty('--oco-list-space');
		list.style.setProperty('--oco-list-min-width', triggerBox.width + 'px');
		var height = list.offsetHeight;
		var spaceBelow = area.bottom - EDGE - (triggerBox.bottom + GAP);
		var spaceAbove = (triggerBox.top - GAP) - (area.top + EDGE);
		var openUpwards = spaceBelow < height && spaceAbove > spaceBelow;
		var space = Math.max(openUpwards ? spaceAbove : spaceBelow, Math.min(MIN_HEIGHT, height));
		list.style.setProperty('--oco-list-space', Math.floor(space) + 'px');

		// Die Liste ist mindestens so breit wie das Feld und darf breiter
		// werden, damit lange Gruppennamen lesbar bleiben (Obergrenze im
		// Blatt). Fehlt rechts der Platz, schließt sie rechts bündig ab.
		var width = list.offsetWidth;
		var left = triggerBox.left;
		if (left + width > area.right - EDGE) {
			left = Math.max(area.left + EDGE, triggerBox.right - width);
		}

		// Umrechnen in den Bezugskasten der absoluten Lage (die Zelle).
		var containingBlock = list.offsetParent;
		var blockBox = containingBlock.getBoundingClientRect();
		var originX = blockBox.left + containingBlock.clientLeft - containingBlock.scrollLeft;
		var originY = blockBox.top + containingBlock.clientTop - containingBlock.scrollTop;
		list.style.setProperty('--oco-list-left', (left - originX) + 'px');
		if (openUpwards) {
			// An der Unterkante verankert: so bleibt die Liste am Feld, auch
			// wenn ihre Höhe sich noch ändert.
			list.style.setProperty('--oco-list-bottom', (originY + containingBlock.clientHeight - (triggerBox.top - GAP)) + 'px');
			list.style.removeProperty('--oco-list-top');
		} else {
			list.style.setProperty('--oco-list-top', (triggerBox.bottom + GAP - originY) + 'px');
			list.style.removeProperty('--oco-list-bottom');
		}
	},

	/**
	 * Der Bereich, in dem die Liste wirklich zu sehen ist: das Fenster,
	 * geschnitten mit jedem Vorfahren, der seinen Inhalt abschneidet
	 * (#app-content rollt, #content-wrapper schneidet ab), oben begrenzt vom
	 * klebenden Tabellenkopf, unten von der Reiterleiste (Handy), die fest
	 * über dem Inhalt liegt.
	 *
	 * @param {Element} list offene Liste
	 * @param {Element} trigger ihr Auslöser
	 * @returns {{top: number, bottom: number, left: number, right: number}}
	 */
	_visibleArea: function(list, trigger) {
		var area = { top: 0, bottom: window.innerHeight, left: 0, right: window.innerWidth };
		for (var el = list.parentElement; el && el !== document.body; el = el.parentElement) {
			var style = window.getComputedStyle(el);
			if (style.overflowX === 'visible' && style.overflowY === 'visible') {
				continue;
			}
			var box = el.getBoundingClientRect();
			area.top = Math.max(area.top, box.top + el.clientTop);
			area.bottom = Math.min(area.bottom, box.top + el.clientTop + el.clientHeight);
			area.left = Math.max(area.left, box.left + el.clientLeft);
			area.right = Math.min(area.right, box.left + el.clientLeft + el.clientWidth);
		}
		var head = $(trigger).closest('table').children('thead').get(0);
		if (head) {
			area.top = Math.max(area.top, head.getBoundingClientRect().bottom);
		}
		var tabBar = document.querySelector('.oco-tabbar');
		if (tabBar && tabBar.getClientRects().length) {
			area.bottom = Math.min(area.bottom, tabBar.getBoundingClientRect().top);
		}
		return area;
	},

	/**
	 * Setzt den Fokus auf eine Gruppe der offenen Liste und rollt den ganzen
	 * Eintrag in deren sichtbaren Teil.
	 *
	 * Das Kästchen selbst ist unsichtbar und 1 x 1 Pixel groß
	 * (core/css/inputs.css: left -10000px); wie weit der Browser beim
	 * Fokussieren rollen würde, richtete sich nach ihm, nicht nach dem
	 * Eintrag. Deshalb rollt der Browser hier nicht (preventScroll), sondern
	 * diese Funktion die Liste - am Anfang und am Ende samt Innenabstand.
	 *
	 * @param {jQuery} $list offene Liste
	 * @param {string} target 'first', 'last', 'next' oder 'previous'
	 * @param {Element} [current] Kästchen, auf dem der Fokus gerade steht
	 * @returns {boolean} ob es ein Ziel gab
	 */
	_focusGroupOption: function($list, target, current) {
		var $boxes = $list.find('input[type="checkbox"]:not(:disabled)');
		if (!$boxes.length) {
			return false;
		}
		var last = $boxes.length - 1;
		var currentIndex = current ? $boxes.index(current) : -1;
		var index = 0;
		if (target === 'last') {
			index = last;
		} else if (target === 'next') {
			index = Math.min(currentIndex + 1, last);
		} else if (target === 'previous') {
			index = Math.max(currentIndex - 1, 0);
		}
		var box = $boxes.get(index);
		box.focus({ preventScroll: true });
		var item = $(box).closest('li').get(0);
		var list = $list.get(0);
		if (item && list) {
			var top = index === 0 ? 0 : item.offsetTop;
			var bottom = index === last ? list.scrollHeight : item.offsetTop + item.offsetHeight;
			if (top < list.scrollTop) {
				list.scrollTop = top;
			} else if (bottom > list.scrollTop + list.clientHeight) {
				list.scrollTop = bottom - list.clientHeight;
			}
		}
		return true;
	},

	/**
	 * Creates a temporary jquery.multiselect selector on the given group field
	 *
	 * Der Auslöser (.groupsListContainer) bleibt dabei sichtbar und behält
	 * den Fokus. Früher wurde er versteckt und durch den Knopf ersetzt, den
	 * core/js/multiselect.js selbst baut - mit anderem Radius, anderem
	 * Polster und einem um drei Pixel versetzten Dreieck; die Liste hing ohne
	 * Oberkante an dessen runden unteren Ecken (Nutzerbefund 01.10.2026:
	 * „Button wird kleiner beim anklicken … oben irgendwie abgeschnitten“).
	 * Der Knopf aus multiselect.js bleibt nur noch als unsichtbarer Anker
	 * (.oco-group-select-anchor), an dem das Plugin Öffnen und Schließen
	 * festmacht.
	 *
	 * @param {jQuery} $td Zelle bzw. Feld mit der Auswahl
	 * @param {boolean} [isSubadminSelect] Spalte „Gruppenadministrator für“
	 * @param {string} [focusTarget] 'first' oder 'last': per Tastatur geöffnet,
	 *        der Fokus springt auf diese Gruppe der Liste
	 */
	_triggerGroupEdit: function($td, isSubadminSelect, focusTarget) {
		var $groupsListContainer = $td.find('.groupsListContainer');

		// Steht die Liste schon offen, schließt ein weiterer Klick (oder
		// Enter/Leertaste) auf den Auslöser sie wieder - über denselben Weg
		// wie ein Klick daneben ('shut' an der Liste, siehe multiselect.js).
		var $openList = $td.find('ul.multiselectoptions');
		if ($openList.length) {
			$openList.first().triggerHandler('shut');
			return;
		}
		// Die Gruppen kommen per Ajax. Ein zweiter Klick, bevor die Antwort da
		// ist, hätte ein zweites Auswahlfeld samt Liste in dieselbe Zelle
		// gehängt - der Auslöser ist jetzt ja während des Ladens sichtbar.
		if ($groupsListContainer.data('ocoLoading')) {
			return;
		}
		$groupsListContainer.data('ocoLoading', true);

		var placeholder = $groupsListContainer.attr('data-placeholder') || t('settings', 'no group');
		var user = UserList.getUID($td);
		var checked = _.keys($td.data('groups')) || [];
		var extraGroups = [].concat(checked);
		var assignableGroups = new Set();
		var removableGroups = new Set();
		var checkedSet = new Set();
		$.each(checked, function(pos, groupGID) {
			checkedSet.add(groupGID);
		});

		$td.find('.multiselectoptions').remove();

		// jquery.multiselect can only work with select+options in DOM ? We'll give jquery.multiselect what it wants...
		var $groupsSelect;
		if (isSubadminSelect) {
			$groupsSelect = $('<select multiple="multiple" class="groupsselect multiselect button" title="' + placeholder + '"></select>');
		} else {
			$groupsSelect = $('<select multiple="multiple" class="subadminsselect multiselect button" title="' + placeholder + '"></select>')
		}

		function createGroupItem(gid, group) {
			if (isSubadminSelect) {
				// this is solely for the dropdown menu "Group Admin for"
				if (gid === 'admin') {
					// can't become subadmin of "admin" group
					return;
				}

				$groupsSelect.append($('<option value="' + escapeHTML(gid) + '">' + escapeHTML(group['name']) + '</option>'));
				// return as we need to bypass the following group restrictions here
				return;
			}

			var groupIsChecked = checkedSet.has(gid);
			var groupIsAssignable = assignableGroups.has(gid);
			var groupIsRemovable = removableGroups.has(gid);
			if (!groupIsChecked && !groupIsAssignable) {
				$groupsSelect.append($('<option value="' + escapeHTML(gid) + '" disabled="disabled">' + escapeHTML(group['name']) + '</option>'));
				return;
			}
			if (groupIsChecked && !groupIsRemovable) {
				$groupsSelect.append($('<option value="' + escapeHTML(gid) + '" disabled="disabled">' + escapeHTML(group['name']) + '</option>'));
				return;
			}
			$groupsSelect.append($('<option value="' + escapeHTML(gid) + '">' + escapeHTML(group['name']) + '</option>'));
		}

		$.ajax({
			type: 'GET',
			url: OC.generateUrl('/settings/groups/available'),
		}).fail(function () {
			$groupsListContainer.removeData('ocoLoading');
		}).then(function (result) {
			var that = this;
			$groupsListContainer.removeData('ocoLoading');

			if (result.data) {
				this.availableGroups = {};
				$.each(result.data.assignableGroups, function(gid, group) {
					assignableGroups.add(gid);
					that.availableGroups[gid] = {
						'gid': gid,
						'name': group['name']
					};
				});
				$.each(result.data.removableGroups, function(gid, group) {
					removableGroups.add(gid);
				});
			}

			$.each(this.availableGroups, function (gid, group) {
				// some new groups might be selected but not in the available groups list yet
				var extraIndex = extraGroups.indexOf(gid);
				if (extraIndex >= 0) {
					// remove extra group as it was found
					extraGroups.splice(extraIndex, 1);
				}
				createGroupItem(gid, group);
			});
			$.each(extraGroups, function (pos, groupGID) {
				createGroupItem(groupGID, $td.data('groups')[groupGID]);
			});

			$td.append($groupsSelect);

			if (isSubadminSelect) {
				UserList.applySubadminSelect($groupsSelect, user, checked);
			} else {
				UserList.applyGroupSelect($groupsSelect, user, checked);
			}

			// Der Knopf, den multiselect.js eben gebaut hat, wird zum Anker:
			// das Blatt blendet ihn aus, sichtbar und fokussiert bleibt der
			// Auslöser (siehe Kopfkommentar).
			var $anchor = $td.find('div.multiselect.button:not(.groupsListContainer)').first();
			$anchor.addClass('oco-group-select-anchor');
			$groupsListContainer.attr('aria-expanded', 'true');
			$anchor.click();

			var $list = $td.find('ul.multiselectoptions').first();
			var msid = $groupsSelect.attr('data-msid');
			$list.addClass('oco-group-select-list').attr('id', 'ms' + msid + '-list');
			$groupsListContainer.attr('aria-controls', 'ms' + msid + '-list');

			// Bleibt die Liste leer, stünde hier ein leerer weißer Kasten
			// ohne Aussage - im Gruppenadministrator-Feld einer frischen
			// Instanz gibt es außer "admin" nichts zu wählen, und "admin"
			// ist dort ausgeschlossen. Der Kasten sagt stattdessen, warum
			// er leer ist. Reine Anzeige: der Satz verschwindet mit der
			// Liste, die beim Schließen ohnehin entfernt wird.
			if (!$groupsSelect.children('option').length) {
				$list.append(
					$('<li class="oco-leere-wahl"></li>')
						.text(t('settings', 'No other groups available'))
				);
			}

			UserList._placeGroupList($td);
			// Ändert sich das Fenster, solange die Liste offen ist (Handy
			// gedreht, Fenster verkleinert), wird neu gemessen. Der Name trägt
			// die Nummer des Feldes: wechselt man direkt zu einem anderen Feld,
			// schließt das alte erst, nachdem das neue geöffnet hat - ein
			// gemeinsamer Name hätte dessen Handler gleich mit abgemeldet.
			var resizeEvent = 'resize.ocoGroupSelect' + msid;
			$(window).on(resizeEvent, function () {
				// Ist die Zelle inzwischen ersetzt (Liste neu geladen, Filter
				// gewechselt), feuert 'dropdownclosed' nie - der Handler meldet
				// sich dann selbst ab.
				if (!$.contains(document.documentElement, $td[0])) {
					$(window).off(resizeEvent);
					return;
				}
				UserList._placeGroupList($td);
			});

			// Per Tastatur geöffnet (Enter, Leertaste, Pfeile am Auslöser):
			// der Fokus geht gleich auf eine Gruppe. Mit der Maus geöffnet
			// bleibt er am Auslöser.
			if (focusTarget) {
				UserList._focusGroupOption($list, focusTarget);
			}

			// Der Haken muss sofort ankommen, nicht erst beim Schliessen.
			//
			// Bisher hoerte allein 'dropdownclosed' zu - und das feuert nur,
			// wenn die Liste geschlossen wird (Klick nach aussen, Zweitklick
			// auf den Ausloeser, Escape). Wer mit der Tastatur anhakt und
			// danach absendet, schliesst nie: die Wahl landete nicht in
			// data('groups'), und das Konto entstand OHNE Gruppe. Am Server
			// nachgewiesen (occ user:list-groups meldete keine Gruppe).
			//
			// jquery.multiselect ruft am Ende jedes Kaestchen-Handlers
			// self.change() auf dem verborgenen <select> - hier ist der
			// frueheste sichere Zeitpunkt. Der Mausweg bleibt unberuehrt:
			// 'dropdownclosed' schreibt danach denselben Stand noch einmal,
			// und nur dort haengt das Zurueckstellen der Anzeige und der
			// Fokusruecksprung.
			$groupsSelect.on('change', function() {
				// Namen koennen aus zwei Quellen kommen: den verfuegbaren
				// Gruppen und den bereits gesetzten (darunter welche, die
				// nicht mehr in der Liste stehen).
				var bekannt = $.extend({}, $td.data('groups') || {},
					that.availableGroups || {});
				var groups = UserList._gewaehlteGruppen($td, bekannt);
				if (groups) {
					UserList._updateGroupListLabel($td, groups);
					// Die neue Beschriftung kann die Spalte verbreitern - die
					// Liste zieht mit.
					UserList._placeGroupList($td);
				}
			});

			$groupsSelect.on('dropdownclosed', function(e) {
				// Fokus zurück an den Auslöser - sonst fängt die
				// Tabulatorreihenfolge nach dem Schließen wieder vorn an. Aber
				// nur, wenn er im Feld lag (am Auslöser oder auf einem
				// Kästchen der Liste, die gleich verschwindet) oder schon ins
				// Leere gefallen ist: hat der Klick, der die Liste schloss,
				// ein anderes Feld angesteuert - etwa den Stift am Namen -,
				// bleibt er dort, statt ihm wieder entrissen zu werden.
				var active = document.activeElement;
				var returnFocus = !active || active === document.body || $.contains($td[0], active);
				$(window).off(resizeEvent);
				$groupsSelect.remove();
				$td.find('.oco-group-select-anchor').parent().remove();
				$td.find('.multiselectoptions').remove();
				$groupsListContainer.attr('aria-expanded', 'false').removeAttr('aria-controls');
				if (returnFocus) {
					$groupsListContainer.focus();
				}
				var groups = {};
				for (var i in e.checked) {
					var gid = e.checked[i];
					var groupInfo = $td.data('groups')[gid] ? $td.data('groups')[gid] : that.availableGroups[gid];
					groups[gid] = {
						'gid': gid,
						'name': groupInfo['name']
					};
				}
				UserList._updateGroupListLabel($td, groups);
			});
		}.bind(this));
	},

	/**
	 * Blendet den Leerzustand der Benutzerliste ein oder aus.
	 *
	 * Lieferte die Abfrage keine Zeile - Suchbegriff ohne Treffer, Gruppe ohne
	 * Mitglieder -, blieb unter der Kopfzeile eine leere weisse Flaeche stehen.
	 * Die Liste sagte weder, dass sie leer ist, noch warum; das sah aus wie
	 * eine kaputte Seite. Der Grund ist hier bekannt und wird ausgesprochen.
	 *
	 * Gezaehlt werden Zeilen mit einem Namen in der Zeilenueberschrift: die
	 * Vorlagenzeile, aus der die Liste klont, bleibt immer im Baum stehen und
	 * ist leer.
	 */
	_leerzustand: function () {
		var $kasten = $('#userlist-empty');
		if (!$kasten.length) {
			return;
		}
		var zeilen = $userListBody.find('tr').filter(function () {
			return $(this).find('.name').text().trim() !== '';
		}).length;
		if (zeilen > 0) {
			$kasten.addClass('hidden');
			return;
		}

		var titel;
		var hinweis;
		if ($.trim(UserList.filter) !== '') {
			titel = t('settings', 'No users match this search.');
			hinweis = t('settings', 'Try another term or clear the search field.');
		} else if (UserList.currentGid && UserList.currentGid !== '_everyone') {
			titel = t('settings', 'This group has no members yet.');
			hinweis = t('settings', 'Assign the group in the "Groups" column of a user row.');
		} else {
			titel = t('settings', 'No users found.');
			hinweis = t('settings', 'Create the first account with the form above the list.');
		}
		$kasten.find('.oco-leer-titel').text(titel);
		$kasten.find('.oco-leer-hinweis').text(hinweis);
		$kasten.removeClass('hidden');
	},

	/**
	 * Setzt die Gruppenwahl des Anlege-Formulars zurueck.
	 *
	 * $('#newuser').get(0).reset() kennt nur echte Formularelemente. Die
	 * Gruppenwahl ist aber ein <div> mit eigenem Zustand: die Auswahl steht in
	 * $feld.data('groups') und - solange die Liste offen ist - zusaetzlich in
	 * den Kaestchen und im Innenleben von jquery.multiselect. Nach dem Anlegen
	 * blieb die zuletzt gewaehlte Gruppe deshalb stehen; das naechste Konto
	 * landete ungewollt in derselben Gruppe, ohne dass jemand etwas ausgewaehlt
	 * hatte.
	 *
	 * Die Kaestchen werden ueber ihr change-Ereignis abgeraeumt und nicht nur
	 * per prop() umgeschaltet: nur so raeumt das Auswahl-Plugin seine eigene
	 * Liste (settings.checked/labels) mit ab. Ein blosses prop('checked',false)
	 * haette die Gruppen beim Schliessen der Liste wieder eingetragen.
	 */
	_gruppenwahlZuruecksetzen: function () {
		var $feld = $('#newuser .groups');
		if (!$feld.length) {
			return;
		}
		$feld.find('ul.multiselectoptions input:checked')
			.prop('checked', false)
			.trigger('change');
		UserList._updateGroupListLabel($feld, {});
	},

	/**
	 * Updates the groups list td with the given groups selection
	 */
	_updateGroupListLabel: function($td, groups) {
		var $container = $td.find('.groupsListContainer');
		var placeholder = $container.attr('data-placeholder');
		var $groupsEl = $td.find('.groupsList');
		var shown = _.pluck(groups, 'name').join(', ') || placeholder || t('settings', 'no group');
		$groupsEl.text(shown);
		// Der Knopf bleibt einzeilig und kürzt mit „…“ (settings.css); die
		// volle Liste steht im Hinweis.
		$container.attr('title', shown);
		// Der Name trägt, was sichtbar dasteht (WCAG 2.5.3): „Gruppen: Technik,
		// Vertrieb“ statt nur „Gruppen“. Steht nur der Platzhalter da, ist er der Name.
		var name = $container.attr('data-name');
		if (name) {
			$container.attr('aria-label', shown === placeholder ? shown : name + ': ' + shown);
		}
		$td.data('groups', groups);
	}
};

$(document).ready(function () {
	OC.Plugins.attach('OC.Settings.UserList', UserList);
	$userList = $('#userlist');
	$userListBody = $userList.find('tbody');

	UserList.initDeleteHandling();
	UserList.initResendInvitationEmailHandling();

	// Implements User Search
	OCA.Search.users= new UserManagementFilter(UserList, GroupList);

	UserList.scrollArea = $('#app-content');

	UserList.availableGroups = $userList.data('groups');

	UserList.scrollArea.scroll(function(e) {UserList._onScroll(e);});

	$userList.after($('<div class="loading" style="height: 200px; visibility: hidden;"></div>'));

	// TODO: move other init calls inside of initialize
	UserList.initialize($('#userlist'));

	// Passwort oder E-Mail beim Anlegen: gezeigt wird je das ganze Feldpaar,
	// sonst bliebe die Beschriftung des versteckten Feldes stehen
	// (settings/templates/users/part.createuser.php).
	var anlegenPasswortZeigen = function (zeigen) {
		$('#newuserpassword').closest('.oco-feldpaar').toggleClass('hidden', !zeigen);
		$('#newemail').closest('.oco-feldpaar').toggleClass('hidden', zeigen);
	};
	anlegenPasswortZeigen($('#CheckBoxPasswordOnUserCreate').prop('checked'));

	$userListBody.on('click', '.password', function (event) {
		event.stopPropagation();

		var $td = $(this).closest('td');
		var $tr = $(this).closest('tr');
		var uid = UserList.getUID($td);
		// Das Feld ersetzt eine Zelle ohne sichtbare Beschriftung -- Name per aria-label.
		var $input = $('<input type="password" autocomplete="new-password" autocorrect="off">')
			.attr('aria-label', t('settings', 'Password'));
		var isRestoreDisabled = UserList.getRestoreDisabled($td) === true;
		if(isRestoreDisabled) {
			$tr.addClass('row-warning');
			// add tooltip if the password change could cause data loss - no recovery enabled
			var title = t('settings', 'Changing the password will result in data loss, because data recovery is not available for this user');
			// Gleiche Vorsorge wie oben: die Zelle schneidet ab, ein Hinweis
			// unterhalb des Feldes laege ausserhalb und waere weg.
			$input.tooltip({placement: 'bottom', title: title, container: '#app-content'});
		}
		$td.find('img, button.action').hide();
		$td.children('span').replaceWith($input);
		$input
			.focus()
			.keydown(function (event) {
				// Escape erzeugt am Eingabefeld nur keydown und keyup, nie
				// keypress - der Zweig darunter sah die Taste deshalb nie.
				// Eine begonnene Eingabe liess sich mit der Tastatur allein
				// gar nicht verwerfen, nur ein Mausklick daneben half.
				if (!UserList.istEscape(event)) {
					return;
				}
				event.preventDefault();
				event.stopPropagation();
				$input.triggerHandler('blur');
				UserList.fokusZurueck($td);
			})
			.keypress(function (event) {
				if (event.keyCode === 13) {
					if ($(this).val().length > 0) {
						var recoveryPasswordVal = $('input:password[id="recoveryPassword"]').val();
						$.post(
							OC.generateUrl('/settings/users/changepassword'),
							{username: uid, password: $(this).val(), recoveryPassword: recoveryPasswordVal},
							function (result) {
								if(result && result.status === 'success') {
									// Der Server haengt dem Erfolg einen
									// Hinweis an, wenn zwar das Passwort
									// gesetzt, die Benachrichtigungsmail aber
									// nicht zugestellt werden konnte. Ohne
									// diesen Zweig ginge er verloren.
									var hinweis = (result.data && result.data.message)
										? result.data.message
										: t('settings', 'Password successfully changed');
									OC.Notification.showTemporary(hinweis);
								} else {
									// Frueher stand hier t('settings',
									// result.data.message): das ist ein Text,
									// der zur Uebersetzungszeit unbekannt ist,
									// und ein fehlendes data-Feld riss den
									// Zweig mit einem TypeError ab. Der Server
									// liefert die Meldung bereits uebersetzt.
									OC.Notification.showTemporary(UserList.fehlerText(
										result,
										t('settings', 'Unable to change password')
									));
								}
							}
						);
						$input.blur();
					} else {
						$input.blur();
					}
				}
			})
			.blur(function () {
				$(this).replaceWith($('<span>●●●●●●●</span>'));
				$td.find('img, button.action').show();
				// remove highlight class from users without recovery ability
				$tr.removeClass('row-warning');
			});
	});
	$('input:password[id="recoveryPassword"]').keyup(function() {
		OC.Notification.hide();
	});

	$userListBody.on('click', '.displayName', function (event) {
		event.stopPropagation();
		var $td = $(this).closest('td');
		var $tr = $td.closest('tr');
		var uid = UserList.getUID($td);
		var displayName = escapeHTML(UserList.getDisplayName($td));
		var $input = $('<input type="text" value="' + displayName + '">')
			.attr('aria-label', t('settings', 'Full name'));
		$td.find('img, button.action').hide();
		$td.children('span').replaceWith($input);
		$input
			.focus()
			.keydown(function (event) {
				// Wie beim Passwortfeld: Escape kommt nie als keypress an.
				if (!UserList.istEscape(event)) {
					return;
				}
				event.preventDefault();
				event.stopPropagation();
				$input.triggerHandler('blur');
				UserList.fokusZurueck($td);
			})
			.keypress(function (event) {
				if (event.keyCode === 13) {
					if ($(this).val().length > 0) {
						var $div = $tr.find('div.avatardiv');
						var neuerName = $input.val();
						// Frueher wurde die Zeile SOFORT auf den neuen Namen
						// gesetzt und die Antwort gar nicht ausgewertet: kein
						// .fail, kein Blick auf result.status. Lehnte der
						// Server ab (HTTP 422 bei zu langem Namen), stand der
						// abgelehnte Name trotzdem in der Zeile - ohne jede
						// Meldung, bis zum Neuladen. Geschrieben wird der Wert
						// jetzt erst, wenn er wirklich gespeichert ist.
						$input.attr('disabled', 'disabled');
						$.post(
							OC.generateUrl('/settings/users/{id}/displayName', {id: uid}),
							{username: uid, displayName: neuerName}
						).done(function (result) {
							// Eine Ablehnung kann auch als HTTP 200 mit
							// status:'error' kommen - fuer jQuery ist das kein
							// Fehlschlag und lief bisher als Erfolg durch.
							if (!result || result.status !== 'success') {
								OC.Notification.showTemporary(UserList.fehlerText(
									result,
									t('settings', 'Unable to change full name')
								));
								return;
							}
							$tr.data('displayname', neuerName);
							if ($div.length) {
								$div.imageplaceholder(uid, neuerName);
								$div.avatar(result.data.username, 32);
							}
						}).fail(function (result) {
							OC.Notification.showTemporary(UserList.fehlerText(
								result,
								t('settings', 'Unable to change full name')
							));
						}).always(function () {
							$input.removeAttr('disabled').triggerHandler('blur');
							UserList.fokusZurueck($td);
						});
					} else {
						$input.blur();
					}
				}
			})
			.blur(function () {
				var displayName = $tr.data('displayname');
				$input.replaceWith('<span>' + escapeHTML(displayName) + '</span>');
				$td.find('img, button.action').show();
			});
	});

	$userListBody.on('click', '.mailAddress', function (event) {
		event.stopPropagation();
		var $td = $(this).closest('td');
		var $tr = $td.closest('tr');
		var uid = UserList.getUID($td);
		// Kein escapeHTML mehr: der Wert geht durch .val() in das Feld, also
		// nicht durch den HTML-Parser. Die Maskierung landete dadurch woertlich
		// im Feld - aus "a&b@example.org" wurde "a&amp;b@example.org", und wer
		// mit Enter bestaetigte, speicherte diese kaputte Adresse.
		var mailAddress = UserList.getMailAddress($td);
		var $input = $('<input type="text">').val(mailAddress)
			.attr('aria-label', t('settings', 'Email'));
		$td.children('span').replaceWith($input);
		$td.find('img, button.action').hide();
		$input
			.focus()
			.keydown(function (event) {
				// Wie bei den anderen beiden Feldern: Escape kommt nur als
				// keydown an und verwarf deshalb bisher gar nichts.
				if (!UserList.istEscape(event)) {
					return;
				}
				event.preventDefault();
				event.stopPropagation();
				$input.triggerHandler('blur');
				UserList.fokusZurueck($td);
			})
			.keypress(function (event) {
				if (event.keyCode === 13) {
					// enter key

					var mailAddress = $input.val();
					$td.find('.loading-small').css('display', 'inline-block');
					$input.css('padding-right', '26px');
					$input.attr('disabled', 'disabled');
					$.ajax({
						type: 'PUT',
						url: OC.generateUrl('/settings/admin/{id}/mailAddress', {id: uid}),
						data: {
							mailAddress: $(this).val()
						}
					}).success(function () {
						// set data attribute to new value
						// will in blur() be used to show the text instead of the input field
						$tr.data('mailAddress', mailAddress);
						$td.find('.loading-small').css('display', '');
						$input.removeAttr('disabled')
							.triggerHandler('blur'); // needed instead of $input.blur() for Firefox
						UserList.fokusZurueck($td);
					}).fail(function (result) {
						// Die Meldung wird jetzt ueber fehlerText gelesen: der
						// 422 der Adresspruefung bringt sie flach als
						// {"message": ...}, der alte feste Zugriff auf
						// .data.message warf hier einen TypeError und liess
						// Feld, Ladekringel und Stift in ihrem Zwischenzustand
						// stehen - die Zelle war bis zum Neuladen tot.
						OC.Notification.showTemporary(UserList.fehlerText(
							result,
							t('settings', 'Unable to change mail address')
						));
						$td.find('.loading-small').css('display', '');
						// Der alte Zweig gab das Feld zwar frei, holte es aber
						// nie aus dem Bearbeitungszustand zurueck: der Stift
						// blieb versteckt, bis die Seite neu geladen wurde.
						// blur() stellt die Zelle wieder her - $tr.data(
						// 'mailAddress') traegt weiterhin die alte, gueltige
						// Adresse, die abgelehnte Eingabe wird also verworfen.
						$input.removeAttr('disabled')
							.css('padding-right', '6px')
							.triggerHandler('blur');
						UserList.fokusZurueck($td);
					});
				}
			})
			.blur(function () {
				if($td.find('.loading-small').css('display') === 'inline-block') {
					// in Chrome the blur event is fired too early by the browser - even if the request is still running
					return;
				}
				var $span = $('<span>').text($tr.data('mailAddress'));
				$input.replaceWith($span);
				$td.find('img, button.action').show();
			});
	});

	// focusTarget: nur gesetzt, wenn die Tastatur den Klick ausgelöst hat
	// (siehe unten) - dann springt der Fokus nach dem Öffnen auf eine Gruppe.
	$('#newuser .groupsListContainer').on('click', function (event, focusTarget) {
		event.stopPropagation();
		var $div = $(this).closest('.groups');
		UserList._triggerGroupEdit($div, false, focusTarget);
	});
	$userListBody.on('click', '.groups .groupsListContainer, .subadmins .groupsListContainer', function (event, focusTarget) {
		event.stopPropagation();
		var $td = $(this).closest('td');
		var isSubadminSelect = $td.hasClass('subadmins');
		UserList._triggerGroupEdit($td, isSubadminSelect, focusTarget);
	});

	// Die Gruppenwahl hing allein am Klick. Mit der Tastatur liess sich damit
	// ein Konto anlegen, ihm aber keine Gruppe zuweisen - und die
	// Zugehoerigkeit eines bestehenden Kontos gar nicht aendern. Enter und
	// Leertaste loesen jetzt denselben Weg aus (bei offener Liste: schließen).
	// Die Leertaste braucht zusaetzlich preventDefault, sonst blaettert die
	// Seite. Pfeil runter/hoch öffnet wie bei einem Menüknopf und setzt den
	// Fokus auf die erste bzw. letzte Gruppe; steht die Liste schon offen,
	// springt er dorthin.
	$(document).on('keydown', '.groupsListContainer[role="button"]', function (event) {
		var arrowTarget = { ArrowDown: 'first', Down: 'first', ArrowUp: 'last', Up: 'last' }[event.key] || null;
		if (!arrowTarget && event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		var $list = $(this).parent().find('ul.oco-group-select-list');
		if (arrowTarget && $list.length) {
			UserList._focusGroupOption($list, arrowTarget);
			return;
		}
		$(this).trigger('click', [arrowTarget || 'first']);
	});

	// In der offenen Liste: Pfeile wandern von Gruppe zu Gruppe, Pos1 und
	// Ende springen an den Anfang und das Ende. Gesperrte Gruppen werden
	// übersprungen. Angehakt wird weiter mit der Leertaste (Browser), Enter
	// und Escape schließen (Handler darunter bzw. core/js/multiselect.js).
	$(document).on('keydown', 'ul.oco-group-select-list input[type="checkbox"]', function (event) {
		var target = {
			ArrowDown: 'next', Down: 'next',
			ArrowUp: 'previous', Up: 'previous',
			Home: 'first', End: 'last'
		}[event.key];
		if (!target) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		UserList._focusGroupOption($(this).closest('ul'), target, this);
	});

	// Enter auf einem Kaestchen der Gruppenliste sendete das Formular ab.
	//
	// Die Liste haengt IN <form id="newuser"> - ein Enter auf einem
	// Formularelement darin ist damit implizites Absenden. Der Nutzer wollte
	// die Gruppe anhaken und hatte das Konto schon angelegt, bevor die Wahl
	// fertig war. Enter bedeutet hier stattdessen "fertig": es schliesst die
	// Liste und gibt den Fokus an den Ausloeser zurueck. Angehakt wird mit
	// der Leertaste, abgesendet ueber den Knopf "Erstellen".
	//
	// Geschlossen wird ueber denselben Weg wie bei Escape (der Handler in
	// core/js/multiselect.js): er blendet die Liste aus, loest
	// 'dropdownclosed' aus und setzt den Fokus zurueck, sobald der Ausloeser
	// wieder sichtbar ist. Ein zweiter Ausstieg waere ein zweiter Ort, an dem
	// dasselbe schiefgehen kann.
	$(document).on('keydown',
		'ul.multiselectoptions input[type="checkbox"], ul.multiselectoptions input[type="radio"]',
		function(event) {
			if (event.key !== 'Enter') {
				return;
			}
			event.preventDefault();
			event.stopPropagation();
			$(document).trigger($.Event('keydown', { key: 'Escape', keyCode: 27 }));
		});

	// init the quota field select box after it is shown the first time
	$('#app-settings').one('show', function() {
		UserList.initQuotaSelect($(this).find('#default_quota')).on('change', UserList.onQuotaSelect);
	});

	// Fokus nicht unter der klebenden Namensspalte (WCAG 2.4.11). scroll-padding-left
	// haelt die Spalte nur frei, wenn der Browser beim Tabben ueberhaupt rollt - das
	// tut er nicht, solange noch ein Rest des Feldes zu sehen ist. Rueckwaerts lagen
	// so bei 720x450 rund 80 % von "Gruppenadministrator fuer" unter der Spalte.
	// scrollIntoView beachtet scroll-padding und rollt nur so weit wie noetig.
	$('#userlist').on('focusin', function (event) {
		var ziel = event.target;
		if (!ziel.getBoundingClientRect || $(ziel).closest('th.name, thead').length) {
			return;
		}
		var namensZelle = $(ziel).closest('tr').children('th.name').get(0);
		if (namensZelle && ziel.getBoundingClientRect().left < namensZelle.getBoundingClientRect().right) {
			ziel.scrollIntoView({block: 'nearest', inline: 'nearest'});
		}
	});

	UserList._updateGroupListLabel($('#newuser .groups'), []);
	// Fehler beim Anlegen stehen in der Anlegezeile, nicht als Meldung oben auf
	// der Seite: die lag bei 1024 und 1440 Pixeln über den Beschriftungen
	// „Benutzername“, „E-Mail“ und „Gruppen (optional)“, bis man sie schloss.
	// - Mit Feldbezug (WCAG 3.3.1): der Text steht unter dem Feld, das Feld
	//   gilt als ungültig, der Text beschreibt es, der Fokus geht hinein.
	// - Ohne Feldbezug (Einladung nicht zugestellt, unbekannter Fehler): eine
	//   eigene Zeile unter den Feldern, role=alert.
	// Der Fehler bleibt, bis das Feld geändert wird oder das Anlegen gelingt
	// (kein Zeitlimit, WCAG 2.2.1); ein neuer Fehler ersetzt den alten.
	var anlegenFehlerWeg = function () {
		$('#newuser-error').remove();
		$('#newuser input').removeAttr('aria-invalid aria-describedby');
	};
	var anlegenFehler = function (meldung, $field) {
		anlegenFehlerWeg();
		var $text = $('<p class="oco-feldfehler" id="newuser-error"/>').text(meldung);
		if ($field && $field.length) {
			// Steht der Fokus schon im Feld (Eingabetaste), meldet kein
			// Fokuswechsel den neuen Fehler - dann sagt ihn die Zeile selbst.
			if (document.activeElement === $field.get(0)) {
				$text.attr('role', 'alert');
			}
			$field.after($text);
			$field.attr({'aria-invalid': 'true', 'aria-describedby': 'newuser-error'}).focus();
			return;
		}
		$text.addClass('oco-feldfehler--zeile').attr('role', 'alert');
		$('#newuser').append($text);
	};
	// Wer das beanstandete Feld ändert, hat den Fehler gelesen: Text und
	// Markierung gehen mit.
	$('#newusername, #newuserpassword, #newemail').on('input', function () {
		if ($(this).attr('aria-describedby') === 'newuser-error') {
			$('#newuser-error').remove();
		}
		$(this).removeAttr('aria-invalid aria-describedby');
	});
	// Das Feld, das der Server nennt (UsersController::create, „field“) -
	// nur, wenn es gerade zu sehen ist: Passwort und E-Mail wechseln sich ab.
	var fieldFromResponse = function (response) {
		var field = response && response.responseJSON && response.responseJSON.field;
		var ids = {username: '#newusername', password: '#newuserpassword', email: '#newemail'};
		return _.has(ids, field) ? $(ids[field]).filter(':visible') : null;
	};
	$('#newuser').submit(function (event) {
		event.preventDefault();
		var username = $('#newusername').val();
		var password = $('#newuserpassword').val();
		var email = $('#newemail').val();
		var setPassword = $('#CheckBoxPasswordOnUserCreate').is(':checked');

		// Fehlende Angaben: der Text steht unter dem Feld - dort ist klar,
		// worum es geht, ein „Fehler beim Anlegen des Benutzers:“ davor wäre
		// doppelt.
		var feldFehler = function ($feld, meldung) {
			anlegenFehler(meldung, $feld);
			return false;
		};
		if ($.trim(username) === '') {
			return feldFehler($('#newusername'), t('settings', 'A valid username must be provided'));
		}
		if (setPassword === true) {
			if ($.trim(password) === '') {
				return feldFehler($('#newuserpassword'), t('settings', 'A valid password must be provided'));
			}
		} else {
			if ($.trim(email) === '') {
				return feldFehler($('#newemail'), t('settings', 'A valid email must be provided'));
			}
		}

		// Steht die Auswahlliste beim Absenden noch offen, sind die Kaestchen
		// die Wahrheit - data('groups') koennte aelter sein. Das ist die
		// zweite Sicherung neben der change-Bindung in _triggerGroupEdit.
		var $feld = $('#newuser .groups');
		var live = UserList._gewaehlteGruppen($feld, UserList.availableGroups);
		var groups = _.keys(live || $feld.data('groups')) || [];

		var data = {
			username: username,
			groups: groups,
		};

		if (setPassword === true) {
			data.password = password;
			data.email = '';
		} else {
			data.password = '';
			data.email = email;
		}

		$.post(
			OC.generateUrl('/settings/users/users'),
			data,
			function (result) {
				if (result.groups) {
					for (var i in result.groups) {
						// Der Server liefert die Gruppen als
						// {"name":{"id":"name","name":"Anzeigename"}} - also
						// unter 'id', nicht unter 'gid'. Die alte Zeile las
						// deshalb undefined, getGroupLI(undefined) fand kein
						// Element und der Zaehler der Gruppe blieb stehen, bis
						// die Seite neu geladen wurde. Der Rueckfall auf den
						// Schluessel deckt aeltere Antwortformen mit ab.
						var gid = result.groups[i]['id'] || result.groups[i]['gid'] || i;
						var displayname = result.groups[i]['name'];
						if (UserList.availableGroups[gid] === undefined) {
							UserList.availableGroups[gid] = {
								'gid': gid,
								'name': displayname
							};
						}
						$li = GroupList.getGroupLI(gid);
						userCount = GroupList.getUserCount($li);
						GroupList.setUserCount($li, userCount + 1);
					}
				}
				if (!UserList.has(username)) {
					UserList.add(result);
					// Der Leerzustand muss weg, sobald die erste Zeile steht.
					UserList._leerzustand();
				}
				// Konnte die Einladung nicht zugestellt werden, ist das Konto
				// zwar angelegt, aber mit einem Zufallspasswort, das niemand
				// kennt - unbenutzbar. Der Server sagt das jetzt in der
				// Antwort; frueher stand es nur im Serverprotokoll und der
				// Administrator erfuhr davon nichts.
				if (result && result.invitationEmailSent === false) {
					anlegenFehler(result.invitationEmailMessage
						|| t('settings', 'The account was created, but the invitation email could not be sent.'));
				} else {
					anlegenFehlerWeg();
				}
				$('#newusername').focus();
				GroupList.incEveryoneCount();
			}).fail(function (result) {
			var text = UserList.fehlerText(result, t('settings', 'Unable to create user.'));
			var $feld = fieldFromResponse(result);
			// Am Feld genügt der Text des Servers („Ein Benutzer mit diesem
			// Namen existiert bereits.“), ohne Feld braucht er den Bezug.
			anlegenFehler($feld && $feld.length ? text : t('settings', 'Error creating user: {message}', {
				message: text
			}, undefined, {escape: false}), $feld);
		}).success(function () {
			$('#newuser').get(0).reset();
			UserList._gruppenwahlZuruecksetzen();
		});
	});

	// Die Anzeige-Schalter der Liste sind eine Einstellung der Instanz und werden
	// nur für Admins gespeichert. Gruppenadministratoren sehen dieselben
	// Schalter; bei ihnen gilt die Wahl für die offene Seite. Vorher schickten
	// auch sie die Einstellung los, der Server wies sie ab (403), und jeder
	// Klick endete mit einer Fehlermeldung.
	function saveListOption(key, value) {
		if (OC.isUserAdmin()) {
			OC.AppConfig.setValue('core', key, value);
		}
	}

	// Beim Aufbau fehlte hier der else-Zweig: war der Haken NICHT gesetzt,
	// wurde weder show() noch hide() gerufen. Sichtbar blieb die Spalte
	// trotzdem weg (das Blatt versteckt sie ohnehin), aber das
	// Ueberlaufmenue der Zeile erkennt eine abgeschaltete Spalte am
	// Inline-Stil der Kopfzelle - und der stand ohne hide() nirgends. Nach
	// dem Neuladen tauchten Speicherort, Benutzer-Backend und
	// Erstellungszeitpunkt deshalb wieder im Menue auf, obwohl der Haken aus
	// war. hide() setzt den Stil und stellt denselben Zustand her wie ein
	// Klick auf das Kaestchen.
	if ($('#CheckboxIsEnabled').is(':checked')) {
		$("#userlist .enabled").show();
	} else {
		$("#userlist .enabled").hide();
	}
	// Option to display/hide the "Enabled" column
	$('#CheckboxIsEnabled').click(function () {
		if ($('#CheckboxIsEnabled').is(':checked')) {
			$("#userlist .enabled").show();
			saveListOption('umgmt_show_is_enabled', 'true');
		} else {
			$("#userlist .enabled").hide();
			saveListOption('umgmt_show_is_enabled', 'false');
		}
	});

	if ($('#CheckboxStorageLocation').is(':checked')) {
		$("#userlist .storageLocation").show();
	} else {
		$("#userlist .storageLocation").hide();
	}
	// Option to display/hide the "Storage location" column
	$('#CheckboxStorageLocation').click(function() {
		if ($('#CheckboxStorageLocation').is(':checked')) {
			$("#userlist .storageLocation").show();
			saveListOption('umgmt_show_storage_location', 'true');
		} else {
			$("#userlist .storageLocation").hide();
			saveListOption('umgmt_show_storage_location', 'false');
		}
	});

	if ($('#CheckboxCreationTime').is(':checked')) {
		$("#userlist .creationTime").show();
	} else {
		$("#userlist .creationTime").hide();
	}
        // Option to display/hide the "Creation Time" column
        $('#CheckboxCreationTime').click(function() {
                if ($('#CheckboxCreationTime').is(':checked')) {
                        $("#userlist .creationTime").show();
                        saveListOption('umgmt_show_creation_time', 'true');
                } else {
                        $("#userlist .creationTime").hide();
                        saveListOption('umgmt_show_creation_time', 'false');
                }
        });

	if ($('#CheckboxLastLogin').is(':checked')) {
		$("#userlist .lastLogin").show();
	} else {
		$("#userlist .lastLogin").hide();
	}
	// Option to display/hide the "Last Login" column
	$('#CheckboxLastLogin').click(function() {
		if ($('#CheckboxLastLogin').is(':checked')) {
			$("#userlist .lastLogin").show();
			saveListOption('umgmt_show_last_login', 'true');
		} else {
			$("#userlist .lastLogin").hide();
			saveListOption('umgmt_show_last_login', 'false');
		}
	});

	if ($('#CheckboxEmailAddress').is(':checked')) {
		$("#userlist .mailAddress").show();
	} else {
		$("#userlist .mailAddress").hide();
	}
	// Option to display/hide the "Mail Address" column
	$('#CheckboxEmailAddress').click(function() {
		if ($('#CheckboxEmailAddress').is(':checked')) {
			$("#userlist .mailAddress").show();
			saveListOption('umgmt_show_email', 'true');
		} else {
			$("#userlist .mailAddress").hide();
			saveListOption('umgmt_show_email', 'false');
		}
	});

	if ($('#CheckboxUserBackend').is(':checked')) {
		$("#userlist .userBackend").show();
	} else {
		$("#userlist .userBackend").hide();
	}
	// Option to display/hide the "User Backend" column
	$('#CheckboxUserBackend').click(function() {
		if ($('#CheckboxUserBackend').is(':checked')) {
			$("#userlist .userBackend").show();
			saveListOption('umgmt_show_backend', 'true');
		} else {
			$("#userlist .userBackend").hide();
			saveListOption('umgmt_show_backend', 'false');
		}
	});

	// Option to display/hide the "E-Mail" input field
	$('#CheckBoxPasswordOnUserCreate').click(function () {
		var setPassword = $('#CheckBoxPasswordOnUserCreate').is(':checked');
		saveListOption('umgmt_set_password', setPassword ? 'true' : 'false');
		anlegenPasswortZeigen(setPassword);
	});

	if ($('#CheckboxQuota').is(':checked')) {
		$("#userlist .quota").show();
	} else {
		$("#userlist .quota").hide();
	}
	// Option to display/hide the "User Backend" column
	$('#CheckboxQuota').click(function() {
		if ($('#CheckboxQuota').is(':checked')) {
			$("#userlist .quota").show();
			saveListOption('umgmt_show_quota', 'true');
		} else {
			$("#userlist .quota").hide();
			saveListOption('umgmt_show_quota', 'false');
		}
	});

	if ($('#CheckboxPassword').is(':checked')) {
		$("#userlist .password").show();
	} else {
		$("#userlist .password").hide();
	}
	// Option to display/hide the "User Backend" column
	$('#CheckboxPassword').click(function() {
		if ($('#CheckboxPassword').is(':checked')) {
			$("#userlist .password").show();
			saveListOption('umgmt_show_password', 'true');
		} else {
			$("#userlist .password").hide();
			saveListOption('umgmt_show_password', 'false');
		}
	});

	// calculate initial limit of users to load
	var initialUserCountLimit = UserList.initialUsersToLoad,
		containerHeight = $('#app-content').height();
	if(containerHeight > 40) {
		initialUserCountLimit = Math.floor(containerHeight/40);
		if (initialUserCountLimit < UserList.initialUsersToLoad) {
			initialUserCountLimit = UserList.initialUsersToLoad;
		}
	}
	//realign initialUserCountLimit with usersToLoad as a safeguard
	while((initialUserCountLimit % UserList.usersToLoad) !== 0) {
		// must be a multiple of this, otherwise LDAP freaks out.
		// FIXME: solve this in LDAP backend in  8.1
		initialUserCountLimit = initialUserCountLimit + 1;
	}

	// trigger loading of users on startup
	UserList.update(UserList.currentGid, initialUserCountLimit);

	_.defer(function() {
		$('#app-content').trigger($.Event('apprendered'));
	});

});
