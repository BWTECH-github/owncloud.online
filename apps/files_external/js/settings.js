/*
 * Copyright (c) 2014
 *
 * This file is licensed under the Affero General Public License version 3
 * or later.
 *
 * See the COPYING-README file.
 *
 */

(function(){

// TODO: move to a separate file
var MOUNT_OPTIONS_DROPDOWN_TEMPLATE =
	'<div class="drop dropdown mountOptionsDropdown">' +
	// FIXME: options are hard-coded for now
	'	<div class="optionRow">' +
	'		<input id="mountOptionsEncrypt" name="encrypt" type="checkbox" value="true" checked="checked"/>' +
	'		<label for="mountOptionsEncrypt">{{t "files_external" "Enable encryption"}}</label>' +
	'	</div>' +
	'	<div class="optionRow">' +
	'		<input id="mountOptionsReadonly" name="read_only" type="checkbox" value="true"/>' +
	'		<label for="mountOptionsReadonly">{{t "files_external" "Set read-only"}}</label>' +
	'	</div>' +
	'	<div class="optionRow">' +
	'		<input id="mountOptionsPreviews" name="previews" type="checkbox" value="true" checked="checked"/>' +
	'		<label for="mountOptionsPreviews">{{t "files_external" "Enable previews"}}</label>' +
	'	</div>' +
	'	<div class="optionRow" title="{{mountOptionsSharingTitle}}">' +
	'		<input id="mountOptionsSharing" name="enable_sharing" type="checkbox" value="true" {{#if sharingDisabled}}disabled{{/if}}/>' +
	'		<label for="mountOptionsSharing">{{t "files_external" "Enable sharing"}}</label>' +
	'	</div>' +
	'	<div class="optionRow">' +
	'		<label for="mountOptionsFilesystemCheck">{{t "files_external" "Check for changes"}}</label>' +
	'		<select id="mountOptionsFilesystemCheck" name="filesystem_check_changes" data-type="int">' +
	'			<option value="0">{{t "files_external" "Never"}}</option>' +
	'			<option value="1" selected="selected">{{t "files_external" "Once every direct access"}}</option>' +
	'		</select>' +
	'	</div>' +
	'	<div class="optionRow">' +
	'		<input id="mountOptionsEncoding" name="encoding_compatibility" type="checkbox" value="true"/>' +
	'		<label for="mountOptionsEncoding">{{mountOptionsEncodingLabel}}</label>' +
	'	</div>' +
	'</div>';

/**
 * Returns the selection of applicable users in the given configuration row
 *
 * @param $row configuration row
 * @return array array of user names
 */
function getSelection($row) {
	var values = $row.find('.applicableUsers').select2('val');
	// Nur eine Liste aus Zeichenketten weitergeben: Ist die Zeile schon entfernt
	// (z. B. eine neue Zeile per Papierkorb gelöscht, während ihr verzögertes
	// Speichern noch ausstand), liefert select2('val') kein Array, und
	// value.startsWith() brach mit einem TypeError ab.
	if (!_.isArray(values)) {
		return [];
	}
	return _.filter(values, _.isString);
}

function highlightBorder($element, highlight) {
	$element.toggleClass('warning-input', highlight);
	return highlight;
}

function isInputValid($input) {
	var optional = $input.hasClass('optional');
	switch ($input.attr('type')) {
		case 'text':
		case 'password':
			if ($input.val() === '' && !optional) {
				return false;
			}
			break;
	}
	return true;
}

function highlightInput($input) {
	switch ($input.attr('type')) {
		case 'text':
		case 'password':
			return highlightBorder($input, !isInputValid($input));
	}
}

/**
 * Initialize select2 plugin on the given elements
 *
 * @param {Array<Object>} array of jQuery elements
 * @param {int} userListLimit page size for result list
 */
function addSelect2 ($elements, userListLimit) {
	if (!$elements.length) {
		return;
	}
	$elements.select2({
		// Kurz, damit er auch bei 320 px ganz im Feld steht (WCAG 1.4.10): der
		// lange Satz („… Benutzer oder Gruppe zur Auswahl eingeben.“) brauchte
		// 377 px und war abgeschnitten. Leer heißt „für alle“; die Beschriftung
		// „Verfügbar für“ steht über dem Feld.
		placeholder: t('files_external', 'All users'),
		allowClear: true,
		multiple: true,
		//minimumInputLength: 1,
		ajax: {
			url: OC.generateUrl('apps/files_external/applicable/search'),
			dataType: 'json',
			quietMillis: 100,
			data: function (term, page) { // page is the one-based page number tracked by Select2
				return {
					pattern: term, //search term
					limit: userListLimit, // page size
					offset: userListLimit*(page-1) // page number starts with 0
				};
			},
			results: function (data) {
				if (data.status === 'success') {

					var results = [];
					var userCount = 0; // users is an object

					// add groups
					$.each(data.groups, function(id, group) {
						results.push({name:'g:'+id, displayname:group, type:'group'});
					});
					// add users
					$.each(data.users, function(id, user) {
						userCount++;
						results.push({name:'u:'+id, displayname:user, type:'user'});
					});


					var more = (userCount >= userListLimit) || (data.groups.length >= userListLimit);
					return {results: results, more: more};
				} else {
					//FIXME add error handling
				}
			}
		},
		initSelection: function(element, callback) {
			var storageConfig = element.closest('tr').data('storageConfig');
			$.when(
				$.ajax(OC.generateUrl('apps/files_external/applicable/users'), {
					type: 'POST',
					contentType: 'application/json',
					data: JSON.stringify({'users' : storageConfig.applicableUsers}),
					dataType: 'json'
				}),
				$.ajax(OC.generateUrl('apps/files_external/applicable/groups'), {
					type: 'POST',
					contentType: 'application/json',
					data: JSON.stringify({'groups' : storageConfig.applicableGroups}),
					dataType: 'json'
				})
			).done(function (d1, d2) {
				var results = [];
				if (d1[0].status === 'success') {
					$.each(d1[0].users, function(user, displayname) {
						results.push({name:'u:'+user, displayname:displayname, type:'user'});
					});
				} else {
					//FIXME add error handling
				}
				if (d2[0].status === 'success') {
					$.each(d2[0].groups, function(group, displayname) {
						results.push({name:'g:'+group, displayname:displayname, type:'group'});
					});
				} else {
					//FIXME add error handling
				}
				callback(results);
			})
		},
		id: function(element) {
			return element.name;
		},
		formatResult: function (element) {
			// <div class="avatardiv"></div> ausgeschrieben: als selbstschliessendes
			// <div class="avatardiv"/> ist es kein leeres Element, sondern ein
			// offenes - der HTML-Parser haengt den nachfolgenden Namens-<span>
			// dann als KIND hinein. Genau den ueberschreibt das $div.html() der
			// Gruppen weiter unten, und bei Benutzern tut es der Avatar-Aufruf im
			// select2-loaded-Handler. Ergebnis war eine Auswahlliste ohne jeden
			// Namen - nur Symbole. Am laufenden System gemessen.
			var $result = $('<span><div class="avatardiv"></div><span>'+escapeHTML(element.displayname)+'</span></span>');
			var $div = $result.find('.avatardiv')
				.attr('data-type', element.type)
				.attr('data-name', element.name)
				.attr('data-displayname', element.displayname);
			if (element.type === 'group') {
				var url = OC.imagePath('core','places/contacts-dark'); // TODO better group icon
				// OC-WCAG-097: Das Symbol ist in der Ergebnisliste das EINZIGE Merkmal, das
				//              eine Gruppe von einem Benutzer unterscheidet - formatResult
				//              haengt anders als formatSelection kein "(group)" an den Namen.
				//              Die Information wandert deshalb als versteckter Text hinter
				//              den Namen, das Bild wird dekorativ gekennzeichnet (SC 1.1.1).
				//              Wortlaut und Reihenfolge bewusst identisch mit formatSelection.
				$div.html('<img width="32" height="32" src="'+url+'" alt="">');
				$result.append('<span class="hidden-visually"> '+escapeHTML(t('files_external', '(group)'))+'</span>');
			}
			// Der Baum selbst statt seines outerHTML: er ist per DOM gebaut und
			// damit durch Konstruktion sicher, der Wächter
			// (core/js/select2-guard.js) reicht ihn unverändert durch. select2
			// setzt ihn mit .html() ein, und jQuery fällt dort für alles, was
			// keine Zeichenkette ist, auf empty().append() zurück.
			return $result;
		},
		formatSelection: function (element) {
			// Hier bleibt es eine Zeichenkette, markiert als geprüft: jede
			// eingesetzte Fremdangabe läuft durch escapeHTML().
			if (element.type === 'group') {
				return OC.safeMarkup('<span title="'+escapeHTML(element.name)+'" class="group">'+escapeHTML(element.displayname+' '+t('files_external', '(group)'))+'</span>');
			} else {
				return OC.safeMarkup('<span title="'+escapeHTML(element.name)+'" class="user">'+escapeHTML(element.displayname)+'</span>');
			}
		}
		// escapeMarkup stand hier mit dem Hinweis, das Markup werde in den
		// Formatierern escapt. Das stimmt, half aber nichts: das Ergebnis
		// eigener Formatierer läuft nie durch escapeMarkup. Unsicher wurden
		// dadurch nur die Pfade, die select2 selbst formatiert; der Wächter
		// setzt den strengen Standard wieder her.
	}).on('select2-loaded', function() {
		$.each($('.avatardiv'), function(i, div) {
			var $div = $(div);
			if ($div.data('type') === 'user') {
				$div.avatar($div.data('name').substring(2),32); // need to remove the 'u:' prefix
			}
		});
	});

	// OC-WCAG: barrierefreier Name fuer die "Verfuegbar fuer"-Auswahl
	// (SC 3.3.2 / 4.1.2). Bedienbar ist nicht das Ursprungselement - select2
	// blendet es aus -, sondern das erst hier erzeugte Suchfeld im Container.
	// Das Muster von label[for=<id>] aus den Sharing-Einstellungen greift nicht:
	// die Auswahl steht einmal pro Speicherzeile, eine feste id waere mehrfach
	// im Dokument. Der String ist derselbe wie die Spaltenueberschrift und in
	// allen Sprachdateien vorhanden.
	$elements.each(function () {
		$(this).select2('container')
			.find('input.select2-input')
			.attr('aria-label', t('files_external', 'Available for'));
	});

	var $selectAll = $elements.closest('tr').find('.select2-drop').
	prepend(
		'<ul class="select2-controls">' +
		'	<li class="selectAllApplicableUsers">' +
		// Ein echter Knopf: als blosses li mit Klick hatte der Eintrag weder
		// Rolle noch Fokus und liess sich nicht per Enter/Leertaste auslösen.
		// Das li bleibt für Gestaltung und Abnahmetests.
		'		<button type="button" class="select2-controls-button">' +
		// OC-WCAG-098: Das Symbol steht unmittelbar neben dem sichtbaren Text "All users"
		//              und traegt keine eigene Information. alt="" nimmt es aus dem
		//              Accessibility-Tree, statt den Dateinamen ansagen zu lassen.
		'			<span class="avatardiv"><img width="32" height="32" src="'+OC.imagePath('core','places/contacts-dark')+'" alt=""></span>' +
		'			<span>'+t('files_external', 'All users')+'</span>' +
		'		</button>' +
		'	</li>' +
		'</ul>');

	// Am Knopf: .prepend() liefert die Aufklappliste selbst, der Rückruf
	// hing bisher an ihr als Ganzes.
	$selectAll.find('.select2-controls-button').on('click', function (){
		$($elements).val(null).trigger('change');
	});
}

/**
 * @class OCA.External.Settings.StorageConfig
 *
 * @classdesc External storage config
 */
var StorageConfig = function(id) {
	this.id = id;
	this.backendOptions = {};
};
// Keep this in sync with \OC_Mount_Config::STATUS_*
StorageConfig.Status = {
	IN_PROGRESS: -1,
	SUCCESS: 0,
	ERROR: 1,
	INDETERMINATE: 2
};
StorageConfig.Visibility = {
	NONE: 0,
	PERSONAL: 1,
	ADMIN: 2,
	DEFAULT: 3
};
/**
 * @memberof OCA.External.Settings
 */
StorageConfig.prototype = {
	_url: null,

	/**
	 * Storage id
	 *
	 * @type int
	 */
	id: null,

	/**
	 * Mount point
	 *
	 * @type string
	 */
	mountPoint: '',

	/**
	 * Backend
	 *
	 * @type string
	 */
	backend: null,

	/**
	 * Authentication mechanism
	 *
	 * @type string
	 */
	authMechanism: null,

	/**
	 * Backend-specific configuration
	 *
	 * @type Object.<string,object>
	 */
	backendOptions: null,

	/**
	 * Mount-specific options
	 *
	 * @type Object.<string,object>
	 */
	mountOptions: null,

	/**
	 * Der Host wurde gerade neu eingegeben. Damit gilt ein geänderter
	 * SSH-Schlüssel des Servers (StoragesController::confirmHostKey).
	 *
	 * @type boolean
	 */
	confirmHostKey: false,

	/**
	 * Creates or saves the storage.
	 *
	 * @param {Function} [options.success] success callback, receives result as argument
	 * @param {Function} [options.error] error callback
	 */
	save: function(options) {
		var self = this;
		var url = OC.generateUrl(this._url);
		var method = 'POST';
		if (_.isNumber(this.id)) {
			method = 'PUT';
			url = OC.generateUrl(this._url + '/{id}', {id: this.id});
		}

		$.ajax({
			type: method,
			url: url,
			contentType: 'application/json',
			data: JSON.stringify(this.getData()),
			success: function(result) {
				self.id = result.id;
				if (_.isFunction(options.success)) {
					options.success(result);
				}
			},
			error: options.error
		});
	},

	/**
	 * Returns the data from this object
	 *
	 * @return {Array} JSON array of the data
	 */
	getData: function() {
		var data = {
			mountPoint: this.mountPoint,
			backend: this.backend,
			authMechanism: this.authMechanism,
			backendOptions: this.backendOptions,
			testOnly: true
		};
		if (this.id) {
			data.id = this.id;
		}
		if (this.mountOptions) {
			data.mountOptions = this.mountOptions;
		}
		if (this.confirmHostKey) {
			data.confirmHostKey = true;
		}
		return data;
	},

	/**
	 * Recheck the storage
	 *
	 * @param {Function} [options.success] success callback, receives result as argument
	 * @param {Function} [options.error] error callback
	 */
	recheck: function(options) {
		if (!_.isNumber(this.id)) {
			if (_.isFunction(options.error)) {
				options.error();
			}
			return;
		}
		$.ajax({
			type: 'GET',
			url: OC.generateUrl(this._url + '/{id}', {id: this.id}),
			data: {'testOnly': true},
			success: options.success,
			error: options.error
		});
	},

	/**
	 * Deletes the storage
	 *
	 * @param {Function} [options.success] success callback
	 * @param {Function} [options.error] error callback
	 */
	destroy: function(options) {
		if (!_.isNumber(this.id)) {
			// the storage hasn't even been created => success
			if (_.isFunction(options.success)) {
				options.success();
			}
			return;
		}
		$.ajax({
			type: 'DELETE',
			url: OC.generateUrl(this._url + '/{id}', {id: this.id}),
			success: options.success,
			error: options.error
		});
	},

	/**
	 * Validate this model
	 *
	 * @return {boolean} false if errors exist, true otherwise
	 */
	validate: function() {
		if (this.mountPoint === '') {
			return false;
		}
		if (!this.backend) {
			return false;
		}
		if (this.errors) {
			return false;
		}
		return true;
	}
};

/**
 * @class OCA.External.Settings.GlobalStorageConfig
 * @augments OCA.External.Settings.StorageConfig
 *
 * @classdesc Global external storage config
 */
var GlobalStorageConfig = function(id) {
	this.id = id;
	this.applicableUsers = [];
	this.applicableGroups = [];
};
/**
 * @memberOf OCA.External.Settings
 */
GlobalStorageConfig.prototype = _.extend({}, StorageConfig.prototype,
	/** @lends OCA.External.Settings.GlobalStorageConfig.prototype */ {
	_url: 'apps/files_external/globalstorages',

	/**
	 * Applicable users
	 *
	 * @type Array.<string>
	 */
	applicableUsers: null,

	/**
	 * Applicable groups
	 *
	 * @type Array.<string>
	 */
	applicableGroups: null,

	/**
	 * Storage priority
	 *
	 * @type int
	 */
	priority: null,

	/**
	 * Returns the data from this object
	 *
	 * @return {Array} JSON array of the data
	 */
	getData: function() {
		var data = StorageConfig.prototype.getData.apply(this, arguments);
		return _.extend(data, {
			applicableUsers: this.applicableUsers,
			applicableGroups: this.applicableGroups,
			priority: this.priority,
		});
	}
});

/**
 * @class OCA.External.Settings.UserStorageConfig
 * @augments OCA.External.Settings.StorageConfig
 *
 * @classdesc User external storage config
 */
var UserStorageConfig = function(id) {
	this.id = id;
};
UserStorageConfig.prototype = _.extend({}, StorageConfig.prototype,
	/** @lends OCA.External.Settings.UserStorageConfig.prototype */ {
	_url: 'apps/files_external/userstorages'
});

/**
 * @class OCA.External.Settings.UserGlobalStorageConfig
 * @augments OCA.External.Settings.StorageConfig
 *
 * @classdesc User external storage config
 */
var UserGlobalStorageConfig = function (id) {
	this.id = id;
};
UserGlobalStorageConfig.prototype = _.extend({}, StorageConfig.prototype,
	/** @lends OCA.External.Settings.UserStorageConfig.prototype */ {

	_url: 'apps/files_external/userglobalstorages'
});

/**
 * @class OCA.External.Settings.MountOptionsDropdown
 *
 * @classdesc Dropdown for mount options
 *
 * @param {Object} $container container DOM object
 */
var MountOptionsDropdown = function() {
};
/**
 * @memberof OCA.External.Settings
 */
MountOptionsDropdown.prototype = {
	/**
	 * Dropdown element
	 *
	 * @var Object
	 */
	$el: null,

	/**
	 * Show dropdown
	 *
	 * @param {Object} $container container
	 * @param {Object} mountOptions mount options
	 * @param {Array} visibleOptions enabled mount options
	 * @param {GlobalStorageConfig} storageConfig
	 */
	show: function($container, mountOptions, visibleOptions, storageConfig) {
		if (MountOptionsDropdown._last) {
			MountOptionsDropdown._last.hide();
		}

		var template = MountOptionsDropdown._template;
		if (!template) {
			template = Handlebars.compile(MOUNT_OPTIONS_DROPDOWN_TEMPLATE);
			MountOptionsDropdown._template = template;
		}

		var sharingDisabled = storageConfig.authMechanism === 'password::sessioncredentials';

		var $el = $(template({
			mountOptionsEncodingLabel: t('files_external', 'Compatibility with Mac NFD encoding (slow)'),
			mountOptionsSharingTitle: sharingDisabled ? t('files_external', 'Sharing cannot be enabled due to the chosen authentication method') : '',
			sharingDisabled: sharingDisabled,
		}));
		this.$el = $el;

		this.setOptions(mountOptions, visibleOptions);

		this.$el.appendTo($container);
		MountOptionsDropdown._last = this;
		// Ganz zu sehen, auch unter der festen Reiterleiste schmaler Fenster:
		// Bei 390 px klappten Beschriftung, Auswahl und das letzte Kästchen
		// verdeckt auf. Den Abstand zur Leiste hält scroll-margin-bottom
		// (css/settings.css).
		if (typeof this.$el[0].scrollIntoView === 'function') {
			this.$el[0].scrollIntoView({block: 'nearest'});
		}

		this.$el.trigger('show');
	},

	hide: function() {
		if (this.$el) {
			this.$el.trigger('hide');
			this.$el.remove();
			this.$el = null;
			MountOptionsDropdown._last = null;
		}
	},

	/**
	 * Returns the mount options from the dropdown controls
	 *
	 * @return {Object} options mount options
	 */
	getOptions: function() {
		var options = {};

		this.$el.find('input, select').each(function() {
			var $this = $(this);
			var key = $this.attr('name');
			var value = null;
			if ($this.attr('type') === 'checkbox') {
				value = $this.prop('checked');
			} else {
				value = $this.val();
			}
			if ($this.attr('data-type') === 'int') {
				value = parseInt(value, 10);
			}
			options[key] = value;
		});
		return options;
	},

	/**
	 * Sets the mount options to the dropdown controls
	 *
	 * @param {Object} options mount options
	 * @param {Array} visibleOptions enabled mount options
	 */
	setOptions: function(options, visibleOptions) {
		var $el = this.$el;
		_.each(options, function(value, key) {
			var $optionEl = $el.find('input, select').filterAttr('name', key);
			if ($optionEl.attr('type') === 'checkbox') {
				if (_.isString(value)) {
					value = (value === 'true');
				}
				$optionEl.prop('checked', !!value);
			} else {
				$optionEl.val(value);
			}
		});
		$el.find('.optionRow').each(function(i, row){
			var $row = $(row);
			var optionId = $row.find('input, select').attr('name');
			if (visibleOptions.indexOf(optionId) === -1) {
				$row.hide();
			} else {
				$row.show();
			}
		});
	}
};

/**
 * @class OCA.External.Settings.MountConfigListView
 *
 * @classdesc Mount configuration list view
 *
 * @param {Object} $el DOM object containing the list
 * @param {Object} [options]
 * @param {int} [options.userListLimit] page size in applicable users dropdown
 */
var MountConfigListView = function($el, options) {
	this.initialize($el, options);
};

MountConfigListView.ParameterFlags = {
	OPTIONAL: 1,
	USER_PROVIDED: 2
};

MountConfigListView.ParameterTypes = {
	TEXT: 0,
	BOOLEAN: 1,
	PASSWORD: 2,
	HIDDEN: 3
};

/**
 * @memberOf OCA.External.Settings
 */
MountConfigListView.prototype = _.extend({

	/**
	 * jQuery element containing the config list
	 *
	 * @type Object
	 */
	$el: null,

	/**
	 * Storage config class
	 *
	 * @type Class
	 */
	_storageConfigClass: null,

	/**
	 * Flag whether the list is about user storage configs (true)
	 * or global storage configs (false)
	 *
	 * @type bool
	 */
	_isPersonal: false,

	/**
	 * Page size in applicable users dropdown
	 *
	 * @type int
	 */
	_userListLimit: 30,

	/**
	 * List of supported backends
	 *
	 * @type Object.<string,Object>
	 */
	_allBackends: null,

	/**
	 * List of all supported authentication mechanisms
	 *
	 * @type Object.<string,Object>
	 */
	_allAuthMechanisms: null,

	_encryptionEnabled: false,

	/**
	 * @param {Object} $el DOM object containing the list
	 * @param {Object} [options]
	 * @param {int} [options.userListLimit] page size in applicable users dropdown
	 */
	initialize: function($el, options) {
		this.$el = $el;
		this._isPersonal = ($el.data('admin') !== true);
		if (this._isPersonal) {
			this._storageConfigClass = OCA.External.Settings.UserStorageConfig;
		} else {
			this._storageConfigClass = OCA.External.Settings.GlobalStorageConfig;
		}

		if (options && !_.isUndefined(options.userListLimit)) {
			this._userListLimit = options.userListLimit;
		}

		this._encryptionEnabled = options.encryptionEnabled;
		this._allowUserMountSharing = options.allowUserMountSharing;

		// read the backend config that was carefully crammed
		// into the data-configurations attribute of the select
		this._allBackends = this.$el.find('.selectBackend').data('configurations');
		this._allAuthMechanisms = this.$el.find('#addMountPoint .authentication').data('mechanisms');
	},

	/**
	 * Custom JS event handlers
	 * Trigger callback for all existing configurations
	 */
	whenSelectBackend: function(callback) {
		this.$el.find('tbody tr:not(#addMountPoint)').each(function(i, tr) {
			var backend = $(tr).find('.backend').data('identifier');
			callback($(tr), backend);
		});
		this.on('selectBackend', callback);
	},
	whenSelectAuthMechanism: function(callback) {
		var self = this;
		this.$el.find('tbody tr:not(#addMountPoint)').each(function(i, tr) {
			var authMechanism = $(tr).find('.selectAuthMechanism').val();
			if (authMechanism !== undefined) {
				var onCompletion = jQuery.Deferred();
				callback($(tr), authMechanism, self._allAuthMechanisms[authMechanism]['scheme'], onCompletion);
				onCompletion.resolve();
			}
		});
		this.on('selectAuthMechanism', callback);
	},

	/**
	 * Initialize DOM event handlers
	 */
	_initEvents: function() {
		var self = this;

		var onChangeHandler = _.bind(this._onChange, this);
		this.$el.on('keyup', 'td input', onChangeHandler);
		// Einsetzen mit der Maus, Ausfüllhilfen und hineingezogener Text. Nicht
		// „paste“: Das kommt, bevor der Wert im Feld steht, und ein gefülltes
		// Pflichtfeld blieb darum als fehlend markiert.
		this.$el.on('input', 'td input', onChangeHandler);
		this.$el.on('change', 'td input:checkbox', onChangeHandler);
		this.$el.on('change', '.applicable', onChangeHandler);

		// Die Neuprüfung ist ein Knopf (newStorage): per Tab erreichbar, Enter
		// und Leertaste lösen aus (WCAG 2.1.1). Vorher hing sie an einem
		// span mit role=img ohne Tabhalt.
		this.$el.on('click', 'td.status>button', function() {
			self.recheckStorageConfig($(this).closest('tr'));
		});

		// Echte Knöpfe statt Bilder: Enter und Leertaste lösen „click“ aus (WCAG 2.1.1)
		this.$el.on('click', 'td.remove>button', function() {
			self.deleteStorageConfig($(this).closest('tr'));
		});

		this.$el.on('click', 'td.mountOptionsToggle>button', function() {
			self._showMountOptionsDropdown($(this).closest('tr'));
		});

		this.$el.on('change', '.selectBackend', _.bind(this._onSelectBackend, this));
		this.$el.on('change', '.selectAuthMechanism', _.bind(this._onSelectAuthMechanism, this));
	},

	_onChange: function(event) {
		var self = this;
		var $target = $(event.target);
		if ($target.closest('.dropdown').length) {
			// ignore dropdown events
			return;
		}
		highlightInput($target);
		var $tr = $target.closest('tr');
		// Nicht „keyup“: Das kommt auch, wenn jemand nur durch das Feld tabbt
		if (event.type === 'input' && $target.data('parameter') === 'host') {
			$tr.data('host-entered', true);
		}
		this.updateStatus($tr, null);

		var timer = $tr.data('save-timer');
		clearTimeout(timer);
		timer = setTimeout(function() {
			self.saveStorageConfig($tr, null, timer);
		}, 2000);
		$tr.data('save-timer', timer);
	},

	_onSelectBackend: function(event) {
		var $target = $(event.target);
		var $tr = $target.closest('tr');

		var storageConfig = new this._storageConfigClass();
		storageConfig.mountPoint = $tr.find('.mountPoint input').val();
		storageConfig.backend = $target.val();
		$tr.find('.mountPoint input').val('');

		var onCompletion = jQuery.Deferred();
		$tr = this.newStorage(storageConfig, onCompletion);
		onCompletion.resolve();

		$tr.find('td.applicable').children().first().select2('open');
		this.saveStorageConfig($tr);
	},

	_onSelectAuthMechanism: function(event) {
		var $target = $(event.target);
		var $tr = $target.closest('tr');
		var authMechanism = $target.val();

		var onCompletion = jQuery.Deferred();
		this.configureAuthMechanism($tr, authMechanism, onCompletion);
		onCompletion.resolve();

		this.saveStorageConfig($tr);
	},

	/**
	 * Execute the target callback when all the deferred objects have been
	 * finished, either resolved or rejected
	 *
	 * @param {Deferred[]} deferreds array with all the deferred objects to check
	 * this will usually be a list of ajax requests, but other deferred
	 * objects can be included
	 * @param {callback} callback the callback to be executed after all the
	 * deferred object have finished
	 */
	_executeCallbackWhenFinished: function(deferreds, callback) {
		var self = this;

		$.when.apply($, deferreds).always(function() {
			var pendingDeferreds = [];

			// some deferred objects can still be pending to be resolved
			// or rejected. Get all of those which are still pending so we can
			// make another call
			if (deferreds.length > 0) {
				for (i = 0 ; i < deferreds.length ; i++) {
					if (deferreds[i].state() === 'pending') {
						pendingDeferreds.push(deferreds[i]);
					}
				}
			}

			if (pendingDeferreds.length > 0) {
				self._executeCallbackWhenFinished(pendingDeferreds, callback);
			} else {
				callback();
			}
		});
	},

	/**
	 * Configure the storage config with a new authentication mechanism
	 *
	 * @param {jQuery} $tr config row
	 * @param {string} authMechanism
	 * @param {jQuery.Deferred} onCompletion
	 */
	configureAuthMechanism: function($tr, authMechanism, onCompletion) {
		var authMechanismConfiguration = this._allAuthMechanisms[authMechanism];
		var $td = $tr.find('td.configuration');
		$td.find('.auth-param').remove();

		$.each(authMechanismConfiguration['configuration'], _.partial(
			this.writeParameterInput, $td, _, _, ['auth-param']
		).bind(this));

		this.trigger('selectAuthMechanism',
			$tr, authMechanism, authMechanismConfiguration['scheme'], onCompletion
		);
	},

	/**
	 * Create a config row for a new storage
	 *
	 * @param {StorageConfig} storageConfig storage config to pull values from
	 * @param {jQuery.Deferred} onCompletion
	 * @return {jQuery} created row
	 */
	newStorage: function(storageConfig, onCompletion) {
		var mountPoint = storageConfig.mountPoint;
		var backend = this._allBackends[storageConfig.backend];
		var isInvalidAuth = false;

		if (!backend) {
			backend = {
				// .text() und das Statusattribut maskieren selbst
				name: t('files_external', 'Unknown backend: {backend}', {backend: storageConfig.backend}, undefined, {escape: false}),
				invalid: true
			};
		}
		if (backend && storageConfig.authMechanism && !this._allAuthMechanisms[storageConfig.authMechanism]) {
			// mark invalid to prevent editing
			backend.invalid = true;
			isInvalidAuth = true;
		}

		// FIXME: Replace with a proper Handlebar template
		var $tr = this.$el.find('tr#addMountPoint');
		var $trCloned = $tr.clone();
		$trCloned.find('td.mountPoint input').removeAttr('disabled');
		this.$el.find('tbody').append($trCloned);

		$tr.data('storageConfig', storageConfig);
		$tr.show();
		$tr.find('td').last().attr('class', 'remove');
		$tr.find('td.mountOptionsToggle').removeClass('hidden');
		$tr.find('td').last().removeAttr('style');
		$tr.removeAttr('id');
		// Der Statuspunkt einer angelegten Zeile ist der Knopf der Neuprüfung
		// (Name in updateStatus). Die Zeile zum Hinzufügen hat nichts zu
		// prüfen und deshalb keinen Knopf.
		$tr.find('td.status').empty().append(
			$('<button type="button"></button>').append('<span></span>')
		);
		this.updateStatus($tr, null);
		addSelect2($tr.find('.applicableUsers'), this._userListLimit);

		if (storageConfig.id) {
			$tr.data('id', storageConfig.id);
		}

		$tr.find('.backend').text(backend.name);
		if (mountPoint === '') {
			mountPoint = this._suggestMountPoint(backend.name);
		}
		$tr.find('.mountPoint input').val(mountPoint);
		$tr.addClass(backend.identifier);
		$tr.find('.backend').data('identifier', backend.identifier);

		if (backend.invalid || isInvalidAuth) {
			$tr.addClass('invalid');
			$tr.find('[name=mountPoint]').prop('disabled', true);
			$tr.find('.applicable,.mountOptionsToggle').empty();
			// Unbekanntes Backend: der Name trägt die Meldung schon (oben).
			// Vorher stand hier "Unknown backend: Unknown backend: …" bzw. bei
			// fehlender Anmeldeart "Unknown backend: <gültiges Backend>".
			this.updateStatus($tr, false, isInvalidAuth
				? t('files_external', 'Unknown auth backend "{b}"', {b: storageConfig.authMechanism}, undefined, {escape: false})
				: backend.name);
			if (isInvalidAuth) {
				$tr.find('td.authentication').append('<span class="error-invalid">' +
					t('files_external', 'Unknown auth backend "{b}"', {b: storageConfig.authMechanism}) +
					'</span>'
				);
			}

			$tr.find('td.configuration').append('<span class="error-invalid">' +
				t('files_external', 'Please make sure that the app that provides this backend is installed and enabled') +
				'</span>'
			);

			return $tr;
		}

		// OC-WCAG: das Auswahlfeld entsteht erst zur Laufzeit und haette sonst keinen
		// barrierefreien Namen (SC 3.3.2 / 4.1.2). Hier ist aria-label richtig statt
		// eines <label>: es gibt pro Speicherzeile eine eigene Instanz, eine feste id
		// waere also mehrfach im Dokument. Der String ist derselbe wie die
		// Spaltenueberschrift und in allen Sprachdateien vorhanden.
		var selectAuthMechanism = $('<select class="selectAuthMechanism"></select>');
		selectAuthMechanism.attr('aria-label', t('files_external', 'Authentication'));
		var neededVisibility = (this._isPersonal) ? StorageConfig.Visibility.PERSONAL : StorageConfig.Visibility.ADMIN;
		$.each(this._allAuthMechanisms, function(authIdentifier, authMechanism) {
			if ((backend.authSchemes[authMechanism.scheme] || backend.authSchemes[authMechanism.identifier]) && (authMechanism.visibility & neededVisibility)) {
				selectAuthMechanism.append(
					$('<option value="'+authMechanism.identifier+'" data-scheme="'+authMechanism.scheme+'">'+authMechanism.name+'</option>')
				);
			}
		});
		if (storageConfig.authMechanism) {
			selectAuthMechanism.val(storageConfig.authMechanism);
		} else {
			storageConfig.authMechanism = selectAuthMechanism.val();
		}
		$tr.find('td.authentication').append(selectAuthMechanism);

		var $td = $tr.find('td.configuration');
		$.each(backend.configuration, _.partial(this.writeParameterInput, $td).bind(this));

		this.trigger('selectBackend', $tr, backend.identifier, onCompletion);
		this.configureAuthMechanism($tr, storageConfig.authMechanism, onCompletion);

		if (storageConfig.backendOptions) {
			$td.find('input, select').each(function() {
				var input = $(this);
				var val = storageConfig.backendOptions[input.data('parameter')];
				if (val !== undefined) {
					if(input.is('input:checkbox')) {
						input.prop('checked', val);
					}
					input.val(storageConfig.backendOptions[input.data('parameter')]);
					highlightInput(input);
				}
			});
		}

		var applicable = [];
		if (storageConfig.applicableUsers) {
			applicable = applicable.concat(
				_.map(storageConfig.applicableUsers, function(user) {
					return 'u:'+user;
				})
			);
		}
		if (storageConfig.applicableGroups) {
			applicable = applicable.concat(
				_.map(storageConfig.applicableGroups, function(group) {
					return 'g:'+group;
				})
			);
		}
		$tr.find('.applicableUsers').val(applicable).trigger('change');

		var priorityEl = $('<input type="hidden" class="priority" value="' + backend.priority + '" />');
		$tr.append(priorityEl);

		if (storageConfig.mountOptions) {
			$tr.find('input.mountOptions').val(JSON.stringify(storageConfig.mountOptions));
		} else {
			// FIXME default backend mount options
			$tr.find('input.mountOptions').val(JSON.stringify({
				'encrypt': true,
				'read_only': false,
				'previews': true,
				'enable_sharing': false,
				'filesystem_check_changes': 1,
				'encoding_compatibility': false
			}));
		}

		return $tr;
	},

	/**
	 * Load storages into config rows
	 */
	loadStorages: function() {
		var self = this;
		var ajaxRequests = [];

		if (this._isPersonal) {
			// load userglobal storages
			var fixedStoragesRequest = $.ajax({
				type: 'GET',
				url: OC.generateUrl('apps/files_external/userglobalstorages'),
				data: {'testOnly' : true},
				contentType: 'application/json',
				success: function(result) {
					self._removePlaceholders('userglobal');
					var onCompletion = jQuery.Deferred();
					$.each(result, function(i, storageParams) {
						var storageConfig;
						var isUserGlobal = storageParams.type === 'system' && self._isPersonal;
						storageParams.mountPoint = storageParams.mountPoint.substr(1); // trim leading slash
						if (isUserGlobal) {
							storageConfig = new UserGlobalStorageConfig();
						} else {
							storageConfig = new self._storageConfigClass();
						}
						_.extend(storageConfig, storageParams);
						var $tr = self.newStorage(storageConfig, onCompletion);

						// userglobal storages must be at the top of the list
						$tr.detach();
						self.$el.prepend($tr);

						var $authentication = $tr.find('.authentication');
						$authentication.text($authentication.find('select option:selected').text());

						// disable any other inputs
						$tr.find('.mountOptionsToggle, .remove').empty();
						$tr.find('input:not(.user_provided), select:not(.user_provided)').attr('disabled', 'disabled');

						if (isUserGlobal) {
							// Je Feld nur das Ganze: ein Feldpaar oder Kästchen mit einem
							// Feld des Benutzers bleibt samt Beschriftung stehen
							$tr.find('.configuration').children().not('.user_provided, :has(.user_provided)').remove();
						} else {
							// userglobal storages do not expose configuration data
							$tr.find('.configuration').text(t('files_external', 'Admin defined'));
						}
					});
					onCompletion.resolve();
				},
				complete: function() {
					self._removePlaceholders('userglobal');
				}
			});
			ajaxRequests.push(fixedStoragesRequest);
		}

		var url = this._storageConfigClass.prototype._url;

		var changeableStoragesRequest = $.ajax({
			type: 'GET',
			url: OC.generateUrl(url),
			contentType: 'application/json',
			success: function(result) {
				self._removePlaceholders('changeable');
				var onCompletion = jQuery.Deferred();
				$.each(result, function(i, storageParams) {
					storageParams.mountPoint = storageParams.mountPoint.substr(1); // trim leading slash
					var storageConfig = new self._storageConfigClass();
					_.extend(storageConfig, storageParams);
					var $tr = self.newStorage(storageConfig, onCompletion);
					self.recheckStorageConfig($tr);
				});
				onCompletion.resolve();
			},
			complete: function() {
				self._removePlaceholders('changeable');
			}
		});
		ajaxRequests.push(changeableStoragesRequest);

		this._executeCallbackWhenFinished(ajaxRequests, function() {
			$('#body-settings').trigger('mountConfigLoaded');
		});
	},

	/**
	 * Entfernt die Platzhalterzeilen einer Anfrage (templates/settings.php).
	 *
	 * Im Erfolgsfall unmittelbar vor dem Anlegen der echten Zeilen, im selben
	 * Schritt: Der Browser zeichnet dazwischen nicht, die Seite darunter
	 * bleibt, wo sie war. Nach einem Fehler (complete) fallen sie weg.
	 *
	 * @param {string} source 'changeable' oder 'userglobal'
	 */
	_removePlaceholders: function(source) {
		var $platzhalter = this.$el.find('tr.oco-speicher-platzhalter[data-source="' + source + '"]');
		if (!$platzhalter.length) {
			return;
		}
		$platzhalter.remove();
		// newStorage macht aus der Zeile zum Hinzufügen die erste neue
		// Speicherzeile. Sie stand unter den Platzhaltern, also weit unten;
		// der Browser sah sie deshalb vom Tabellenende nach oben springen
		// (Layout-Verschiebung 0,28 bei 1440 px). Neu eingesetzt zählt sie
		// als neue Zeile. detach() behält Daten und Ereignisse.
		var $add = this.$el.find('tr#addMountPoint');
		$add.parent().append($add.detach());
	},

	/**
	 * @param {jQuery} $td
	 * @param {string} parameter
	 * @param {string} placeholder
	 * @param {Array} classes
	 * @return {jQuery} newly created input
	 */
	writeParameterInput: function($td, parameter, placeholder, classes) {
		var hasFlag = function(flag) {
			return (placeholder.flags & flag) === flag;
		};
		// Eine Kopie je Feld: configureAuthMechanism reicht allen Feldern der
		// Anmeldeart dasselbe Feld ['auth-param'] (_.partial). Ohne Kopie
		// sammelten sich die Klassen von Feld zu Feld an („auth-param added
		// added optional …“), und ein Pflichtfeld nach einem freiwilligen galt
		// als freiwillig (.optional, isInputValid).
		classes = $.isArray(classes) ? classes.slice() : [];
		classes.push('added');
		if (hasFlag(MountConfigListView.ParameterFlags.OPTIONAL)) {
			classes.push('optional');
		}

		if (hasFlag(MountConfigListView.ParameterFlags.USER_PROVIDED)) {
			if (this._isPersonal) {
				classes.push('user_provided');
			} else {
				return;
			}
		}

		var newElement;
		var $cellElement;
		var fieldId;
		var labelText;

		var trimmedPlaceholder = placeholder.value;
		if (placeholder.type === MountConfigListView.ParameterTypes.PASSWORD) {
			newElement = $('<input type="password" class="'+classes.join(' ')+'" data-parameter="'+parameter+'" autocomplete="off" />');
		} else if (placeholder.type === MountConfigListView.ParameterTypes.BOOLEAN) {
			var checkboxId = _.uniqueId('checkbox_');
			newElement = $('<div><label><input type="checkbox" id="'+checkboxId+'" class="'+classes.join(' ')+'" data-parameter="'+parameter+'" />'+ trimmedPlaceholder+'</label></div>');
		} else if (placeholder.type === MountConfigListView.ParameterTypes.HIDDEN) {
			newElement = $('<input type="hidden" class="'+classes.join(' ')+'" data-parameter="'+parameter+'" />');
		} else {
			newElement = $('<input type="text" class="'+classes.join(' ')+'" data-parameter="'+parameter+'" />');
		}
		$cellElement = newElement;
		// Die Konfigurationsfelder (Host, Benutzername, Passwort, …) trugen nur
		// einen Platzhalter: er verschwand beim Tippen und war keine Beschriftung
		// (WCAG 3.3.2). Jetzt Feldpaar mit sichtbarer Beschriftung darüber
		// (MASSSTAB 3.2), die id je Feld eindeutig - jede Speicherzeile hat ihren
		// eigenen Satz Felder. Freiwillige Felder tragen „(optional)“, Pflichtfelder
		// aria-required - wie im ganzen Kern sind unmarkierte Felder Pflicht.
		// Kästchen (eigenes umschließendes Label) und verstecktes Feld brauchen das
		// nicht. Am Elementtyp entlang wie highlightInput(): der else-Zweig oben
		// erzeugt auch für unbekannte Typen ein Textfeld.
		switch (newElement.attr('type')) {
			case 'text':
			case 'password':
				fieldId = _.uniqueId('oco-storage-field-');
				labelText = hasFlag(MountConfigListView.ParameterFlags.OPTIONAL)
					? trimmedPlaceholder + ' ' + t('core', '(optional)')
					: trimmedPlaceholder;
				if (!hasFlag(MountConfigListView.ParameterFlags.OPTIONAL)) {
					newElement.attr('aria-required', 'true');
				}
				newElement.attr('id', fieldId);
				$cellElement = $('<div class="oco-feldpaar"></div>')
					.append($('<label></label>').attr('for', fieldId).text(labelText))
					.append(newElement);
				// Die Spalten der Konfiguration (css/settings.css) sind mindestens
				// 240 px breit, das trägt rund 36 Zeichen der Beschriftung (500 12).
				// Längere, etwa „Berechtigungsmanager (nullPermissionManager oder
				// ocLdapPermissionManager)“ der Windows-Netzlaufwerke, bekämen drei
				// Zeilen; das Feldpaar nimmt dann die ganze Zeile.
				if (String(labelText || '').length > 36) {
					$cellElement.addClass('oco-field-wide');
				}
				break;
		}
		highlightInput(newElement);
		$td.append($cellElement);
		return newElement;
	},

	/**
	 * Gets the storage model from the given row
	 *
	 * @param $tr row element
	 * @return {OCA.External.StorageConfig} storage model instance
	 */
	getStorageConfig: function($tr) {
		var storageId = $tr.data('id');
		if (!storageId) {
			// new entry
			storageId = null;
		}

		var storage = $tr.data('storageConfig');
		if (!storage) {
			storage = new this._storageConfigClass(storageId);
		}
		storage.errors = null;
		storage.mountPoint = $tr.find('.mountPoint input').val();
		storage.backend = $tr.find('.backend').data('identifier');
		storage.authMechanism = $tr.find('.selectAuthMechanism').val();

		var classOptions = {};
		var configuration = $tr.find('.configuration input');
		var missingOptions = [];
		$.each(configuration, function(index, input) {
			var $input = $(input);
			var parameter = $input.data('parameter');
			if ($input.attr('type') === 'button') {
				return;
			}
			if (!isInputValid($input) && !$input.hasClass('optional')) {
				missingOptions.push(parameter);
				return;
			}
			if ($(input).is(':checkbox')) {
				if ($(input).is(':checked')) {
					classOptions[parameter] = true;
				} else {
					classOptions[parameter] = false;
				}
			} else {
				classOptions[parameter] = $(input).val();
			}
		});

		storage.backendOptions = classOptions;
		if (missingOptions.length) {
			storage.errors = {
				backendOptions: missingOptions
			};
		}

		// gather selected users and groups
		if (!this._isPersonal) {
			var groups = [];
			var users = [];
			var multiselect = getSelection($tr);
			$.each(multiselect, function(index, value) {
				if (value.startsWith('g:')) {
					groups.push(value.substring(2));
				} else {
					// only option left is that value.startsWith('u:'), so no need to check
					users.push(value.substring(2));
				}
			});
			// FIXME: this should be done in the multiselect change event instead
			$tr.find('.applicable')
				.data('applicable-groups', groups)
				.data('applicable-users', users);

			storage.applicableUsers = users;
			storage.applicableGroups = groups;

			storage.priority = parseInt($tr.find('input.priority').val() || '100', 10);
		}

		var mountOptions = $tr.find('input.mountOptions').val();
		if (mountOptions) {
			storage.mountOptions = JSON.parse(mountOptions);
		}

		return storage;
	},

	/**
	 * Deletes the storage from the given tr
	 *
	 * @param $tr storage row
	 * @param Function callback callback to call after save
	 */
	deleteStorageConfig: function($tr) {
		var self = this;
		var configId = $tr.data('id');
		if (!_.isNumber(configId)) {
			// deleting unsaved storage
			$tr.remove();
			return;
		}
		var storage = new this._storageConfigClass(configId);
		this.updateStatus($tr, StorageConfig.Status.IN_PROGRESS);

		storage.destroy({
			success: function() {
				$tr.remove();
			},
			error: function() {
				self.updateStatus($tr, StorageConfig.Status.ERROR);
			}
		});
	},

	/**
	 * Saves the storage from the given tr
	 *
	 * @param $tr storage row
	 * @param Function callback callback to call after save
	 * @param concurrentTimer only update if the timer matches this
	 */
	saveStorageConfig:function($tr, callback, concurrentTimer) {
		var self = this;
		var storage = this.getStorageConfig($tr);
		if (!storage || !storage.validate()) {
			return false;
		}
		storage.confirmHostKey = $tr.data('host-entered') === true;
		$tr.removeData('host-entered');

		this.updateStatus($tr, StorageConfig.Status.IN_PROGRESS);
		storage.save({
			success: function(result) {
				if (concurrentTimer === undefined
					|| $tr.data('save-timer') === concurrentTimer
				) {
					self.updateStatus($tr, result.status, result.statusMessage);
					$tr.data('id', result.id);

					if (_.isFunction(callback)) {
						callback(storage);
					}

					if (result.status === StorageConfig.Status.ERROR) {
						OC.Notification.show(t('files_external', 'An error occurred while adding the external storage, please check the logs or contact the administrator'),
							{ type: "error", timeout: 7 });
					}

					if (result.status === StorageConfig.Status.SUCCESS) {
						OC.Notification.show(t('files_external', 'External storage has been added successfully'),
							{ timeout: 7 });
					}
				}
			},
			error: function(xhr) {
				if (concurrentTimer === undefined
					|| $tr.data('save-timer') === concurrentTimer
				) {
					// Weist der Server die Angaben ab, nennt er den Grund; im
					// Protokoll stünde dazu nichts.
					var message = xhr && xhr.responseJSON && xhr.responseJSON.message;
					OC.Notification.show(message || t('files_external', 'An error occurred while adding the external storage please check the logs'),
					{ type: "error", timeout: 7 });
					self.updateStatus($tr, StorageConfig.Status.ERROR, message);
				}
			}
		});
	},

	/**
	 * Recheck storage availability
	 *
	 * @param {jQuery} $tr storage row
	 * @return {boolean} success
	 */
	recheckStorageConfig: function($tr) {
		var self = this;
		// Läuft schon eine Prüfung, keine zweite: bei Netzlaufwerken ist jede
		// Prüfung eine Anmeldung und zählt bei einer Ablehnung mit.
		if ($tr.find('td.status > button').attr('aria-disabled') === 'true') {
			return false;
		}
		var storage = this.getStorageConfig($tr);

		if (!storage.validate()) {
			return false;
		}

		this.updateStatus($tr, StorageConfig.Status.IN_PROGRESS);
		storage.recheck({
			success: function(result) {
				self.updateStatus($tr, result.status, result.statusMessage);
				self.onRecheckStorageConfig($tr, result.status, result.statusMessage);
			},
			error: function() {
				self.updateStatus($tr, StorageConfig.Status.ERROR);
				self.onRecheckStorageConfig($tr, StorageConfig.Status.ERROR);
			}
		});
	},

	/**
	 * On recheck storage config handler
	 *
	 * @param {jQuery} $tr storage row
	 * @param {number} status storage status
	 * @param {string} [message] fester Text des Servers zum Grund
	 */
	onRecheckStorageConfig: function($tr, status, message){
		if(status !== StorageConfig.Status.ERROR){
			return;
		}

		var $mountPointName = $tr.find('input[name="mountPoint"]').val();
		var text = t('files_external', 'An error occurred while loading external mount point: {name}',
			{name: $mountPointName});

		OC.Notification.show(
			// Was zu tun ist, stand sonst nur in der Kurzinfo am Statuspunkt
			message ? text + '. ' + message : text,
			{
				type: 'error',
				timeout: 10,
			}
		);
	},

	/**
	 * Update status display
	 *
	 * @param {jQuery} $tr
	 * @param {int} status
	 * @param {string} message
	 */
	updateStatus: function($tr, status, message) {
		var $button = $tr.find('td.status > button');
		var $statusSpan = $button.children('span');
		$statusSpan.removeClass('loading-small success indeterminate error');
		// Der Server schickt je Status einen festen Text
		// (StoragesController::statusMessage), nie Netzdetails.
		var meldung = (typeof message === 'string') ? message.trim() : '';
		// Der Punkt trug den Zustand nur über Farbe und Zeichen (WCAG 1.4.1,
		// 1.1.1). Jetzt nennt der Knopf den Zustand und was er tut; der Text
		// steht auch als Kurzinfo da. Ohne Meldung des Servers (z. B. WebDAV
		// 404) gilt der allgemeine Satz.
		var text = '';
		switch (status) {
			case null:
				// remove status
				break;
			case StorageConfig.Status.IN_PROGRESS:
				$statusSpan.addClass('loading-small');
				text = t('files_external', 'Checking connection …');
				break;
			case StorageConfig.Status.SUCCESS:
				$statusSpan.addClass('success');
				text = t('files_external', 'Connected');
				break;
			case StorageConfig.Status.INDETERMINATE:
				$statusSpan.addClass('indeterminate');
				// Der Server meldet hier selbst „Unzureichende Daten“; davor
				// noch einmal derselbe Satz ergab „Unzureichende Daten:
				// Unzureichende Daten“.
				text = meldung || t('files_external', 'Insufficient data');
				break;
			default:
				$statusSpan.addClass('error');
				text = meldung
					? t('core', 'Error') + ': ' + meldung
					: t('files_external', 'Storage connection error. See server log for details.');
		}
		if (status === StorageConfig.Status.IN_PROGRESS) {
			// Läuft: der Knopf bleibt fokussierbar (disabled nähme ihm den
			// Fokus), löst aber nichts aus (recheckStorageConfig).
			$button.attr({'aria-label': text, title: text, 'aria-disabled': 'true'});
		} else if (text) {
			// Endet die Meldung mit einem Satzzeichen („… nicht erreichbar.“),
			// kommt es vor dem Komma weg: sonst liest der Name „erreichbar.,
			// erneut prüfen“.
			var kurz = text.replace(/[\s.!?]+$/, '');
			$button.attr({
				'aria-label': t('files_external', '{status}, check again', {status: kurz}, undefined, {escape: false}),
				title: text
			}).removeAttr('aria-disabled');
		} else {
			$button.attr('aria-label', t('files_external', 'Check connection'))
				.removeAttr('title aria-disabled');
		}
	},

	/**
	 * Suggest mount point name that doesn't conflict with the existing names in the list
	 *
	 * @param {string} defaultMountPoint default name
	 */
	_suggestMountPoint: function(defaultMountPoint) {
		var $el = this.$el;
		var pos = defaultMountPoint.indexOf('/');
		if (pos !== -1) {
			defaultMountPoint = defaultMountPoint.substring(0, pos);
		}
		defaultMountPoint = defaultMountPoint.replace(/\s+/g, '');
		var i = 1;
		var append = '';
		var match = true;
		while (match && i < 20) {
			match = false;
			$el.find('tbody td.mountPoint input').each(function(index, mountPoint) {
				if ($(mountPoint).val() === defaultMountPoint+append) {
					match = true;
					return false;
				}
			});
			if (match) {
				append = i;
				i++;
			} else {
				break;
			}
		}
		return defaultMountPoint + append;
	},

	/**
	 * Toggles the mount options dropdown
	 *
	 * @param {Object} $tr configuration row
	 */
	_showMountOptionsDropdown: function($tr) {
		if (this._preventNextDropdown) {
			// prevented because the click was on the toggle
			this._preventNextDropdown = false;
			return;
		}
		var self = this;
		var storage = this.getStorageConfig($tr);
		var $toggle = $tr.find('.mountOptionsToggle');
		var $button = $toggle.children('button');
		if (MountOptionsDropdown._last && $toggle.find('.mountOptionsDropdown').length) {
			// Per Tastatur (Enter/Leertaste) kommt kein mouseup vorweg: der zweite
			// Druck auf den Knopf schließt die offene Liste wieder.
			MountOptionsDropdown._last.hide();
			return;
		}
		var dropDown = new MountOptionsDropdown();
		var visibleOptions = [
			'read_only',
			'previews',
			'filesystem_check_changes',
			'encoding_compatibility'
		];
		if (this._encryptionEnabled) {
			visibleOptions.push('encrypt');
		}
		if (!this._isPersonal || this._allowUserMountSharing) {
			visibleOptions.push('enable_sharing');
		}

		dropDown.show($toggle, storage.mountOptions || [], visibleOptions, storage);
		$('body').on('mouseup.mountOptionsDropdown', function(event) {
			var $target = $(event.target);
			if ($toggle.has($target).length) {
				// why is it always so hard to make dropdowns behave ?
				// this prevents the click on the toggle to cause
				// the dropdown to reopen itself
				// (preventDefault doesn't work here because the click
				// event is already in the queue and cannot be cancelled)
				self._preventNextDropdown = true;
			}
			if ($target.closest('.dropdown').length) {
				return;
			}
			dropDown.hide();
		});

		dropDown.$el.on('hide', function() {
			var mountOptions = dropDown.getOptions();
			$('body').off('mouseup.mountOptionsDropdown');
			$toggle.off('focusout.mountOptionsDropdown');
			$button.attr('aria-expanded', 'false');
			$tr.find('input.mountOptions').val(JSON.stringify(mountOptions));
			self.saveStorageConfig($tr);
		});

		// Tastatur: Fokus in die Liste, Escape schließt und gibt den Fokus an den
		// Knopf zurück, Tab aus der Liste hinaus schließt sie ebenfalls.
		$button.attr('aria-expanded', 'true');
		dropDown.$el.on('keydown', function(event) {
			if (event.key === 'Escape' || event.keyCode === 27) {
				event.preventDefault();
				event.stopPropagation();
				dropDown.hide();
				$button.trigger('focus');
			}
		});
		$toggle.on('focusout.mountOptionsDropdown', function(event) {
			var next = event.relatedTarget;
			// Ohne Ziel (Klick auf eine Fläche ohne Fokus) entscheidet der mouseup-Weg
			if (!next || $toggle[0].contains(next)) {
				return;
			}
			dropDown.hide();
		});
		dropDown.$el.find('input:visible, select:visible').first().trigger('focus');
	}
}, OC.Backbone.Events);

$(document).ready(function() {
	var enabled = $('#files_external').attr('data-encryption-enabled');
	var encryptionEnabled = (enabled ==='true')? true: false;
	var mountConfigListView = new MountConfigListView($('#externalStorage'), {
		encryptionEnabled: encryptionEnabled,
		allowUserMountSharing: (parseInt($('#allowUserMountSharing').val(), 10) === 1)
	});

	// init the mountConfigListView events after the storages are loaded
	$('#body-settings').on('mountConfigLoaded', function() {
		mountConfigListView._initEvents();
	});
	mountConfigListView.loadStorages();

	// Die Zeile neben einem Schalter meldet, was der Server geantwortet hat, und
	// die Schalter zeigen danach den gespeicherten Stand. Vorher stand dort
	// „Gespeichert“, sobald die Anfrage abgeschickt war - auch wenn der Server
	// sie ablehnte (Sitzung abgelaufen, Recht entzogen); die Zeile widersprach
	// dann der Fehlermeldung des Kerns, und die Haken blieben, wie sie
	// angeklickt waren.
	//
	// Schreiben mehrere Anfragen in dieselbe Zeile (der Schalter löst auch das
	// Speichern der Backends aus), wartet sie auf alle. Scheitert eine, zeigt
	// die Zeile den Fehler, und restore() stellt die Schalter auf das, was der
	// Server bestätigt hat - confirmed() hält das für jede geglückte Anfrage
	// fest.
	var saveReports = {};
	var reportSaved = function (selector, request, confirmed, restore) {
		var report = saveReports[selector] = saveReports[selector] || {pending: 0, failed: false};
		report.pending++;
		request.done(confirmed).fail(function () {
			report.failed = true;
		}).always(function () {
			report.pending--;
			if (report.pending > 0) {
				return;
			}
			if (report.failed) {
				restore();
				OC.msg.finishedError(selector, t('core', 'An error occurred. Please try again'));
			} else {
				OC.msg.finishedSuccess(selector, t('files_external', 'Saved'));
			}
			report.failed = false;
		});
	};

	// TODO: move this into its own View class
	var $allowUserMounting = $('#allowUserMounting');
	var $userMountingBackends = $('input[name="allowUserMountingBackends\\[\\]"]');
	var checkedBackends = function () {
		return $userMountingBackends.filter(':checked').map(function(){
			return $(this).val();
		}).get();
	};
	// Stand, den der Server zuletzt bestätigt hat
	var savedMounting = {allowed: $allowUserMounting.prop('checked'), backends: checkedBackends()};
	var showSavedMounting = function () {
		$allowUserMounting.prop('checked', savedMounting.allowed);
		$('#userMountingBackends').toggleClass('hidden', !savedMounting.allowed);
		// nur die Kästchen: unter demselben Namen stehen auch versteckte Felder für Alt-Backends
		$userMountingBackends.filter(':checkbox').each(function () {
			$(this).prop('checked', $.inArray($(this).val(), savedMounting.backends) !== -1);
		});
	};

	$allowUserMounting.bind('change', function() {
		OC.msg.startSaving('#userMountingMsg');
		var allowed = this.checked;
		reportSaved('#userMountingMsg', OC.AppConfig.setValue('files_external', 'allow_user_mounting', allowed ? 'yes' : 'no'), function () {
			savedMounting.allowed = allowed;
		}, showSavedMounting);
		if (allowed) {
			$('input[name="allowUserMountingBackends\\[\\]"]').prop('checked', true);
			$('#userMountingBackends').removeClass('hidden');
			$('input[name="allowUserMountingBackends\\[\\]"]').eq(0).trigger('change');
		} else {
			$('#userMountingBackends').addClass('hidden');
		}
	});

	var $allowUserMountSharing = $('#allowUserMountSharing');
	var savedMountSharing = $allowUserMountSharing.prop('checked');
	$allowUserMountSharing.bind('change', function() {
		OC.msg.startSaving('#userMountSharingMsg');
		var allowed = this.checked;
		reportSaved('#userMountSharingMsg', OC.AppConfig.setValue('core', 'allow_user_mount_sharing', allowed ? 'yes' : 'no'), function () {
			savedMountSharing = allowed;
		}, function () {
			$allowUserMountSharing.prop('checked', savedMountSharing);
		});
	});

	$('input[name="allowUserMountingBackends\\[\\]"]').bind('change', function() {
		OC.msg.startSaving('#userMountingMsg');

		var userMountingBackends = $('input[name="allowUserMountingBackends\\[\\]"]:checked').map(function(){
			return $(this).val();
		}).get();
		// nur die angehakten Kästchen, ohne die unten mitgeschriebenen Alt-Backends
		var chosen = userMountingBackends;
		var deprecatedBackends = $('input[name="allowUserMountingBackends\\[\\]"][data-deprecate-to]').map(function(){
			if ($.inArray($(this).data('deprecate-to'), userMountingBackends) !== -1) {
				return $(this).val();
			}
			return null;
		}).get();
		userMountingBackends = userMountingBackends.concat(deprecatedBackends);

		reportSaved('#userMountingMsg', OC.AppConfig.setValue('files_external', 'user_mounting_backends', userMountingBackends.join()), function () {
			savedMounting.backends = chosen;
		}, showSavedMounting);

		// disable allowUserMounting
		if(userMountingBackends.length === 0) {
			$allowUserMounting.prop('checked', false);
			$allowUserMounting.trigger('change');

		}
	});

	var savedExternalStorage = $('#files_external input[name=enableExternalStorage]').is(':checked');
	$('#files_external input[name=enableExternalStorage]').on('change', function(event) {
		var $target = $(event.target);
		var checked = $target.is(':checked');

		var saveSetting = function(checked) {
			var value = checked ? 'yes' : 'no';
			// Lehnt der Server ab, zeigen Haken und Einstellungen wieder den
			// Stand, den er zuletzt bestätigt hat; die Meldung kommt vom Kern
			// (OC.AppConfig).
			OC.AppConfig.setValue('core', 'enable_external_storage', value).done(function () {
				savedExternalStorage = checked;
			}).fail(function () {
				$target.prop('checked', savedExternalStorage);
				$('#files_external_settings').toggleClass('hidden', !savedExternalStorage);
			});
			$('#files_external_settings').toggleClass('hidden', !checked);
		};

		if (checked === false) {
			OC.dialogs.confirm(
				t('files_external', 'Disabling external storage will unmount all storages for all users, are you sure ?'),
				t('files_external', 'Disable external storage'),
				function(confirmation) {
					if (confirmation) {
						saveSetting(false);
					} else {
						$target.prop('checked', true);
					}
				},
				true
			);
		} else {
			saveSetting(true);
		}
	});

	// global instance
	OCA.External.Settings.mountConfig = mountConfigListView;

	/**
	 * Legacy
	 *
	 * @namespace
	 * @deprecated use OCA.External.Settings.mountConfig instead
	 */
	OC.MountConfig = {
		saveStorage: _.bind(mountConfigListView.saveStorageConfig, mountConfigListView)
	};
});

// export

OCA.External = OCA.External || {};
/**
 * @namespace
 */
OCA.External.Settings = OCA.External.Settings || {};

OCA.External.Settings.GlobalStorageConfig = GlobalStorageConfig;
OCA.External.Settings.UserStorageConfig = UserStorageConfig;
OCA.External.Settings.MountConfigListView = MountConfigListView;

/**
 * @namespace OAuth2 namespace which is used to verify a storage adapter
 *            using AuthMechanism as oauth2::oauth2
 */
OCA.External.Settings.OAuth2 = OCA.External.Settings.OAuth2 || {};

/**
 * This function sends a request to the given backendUrl and gets the OAuth2 URL
 * for any given backend storage, executes the callback if any, set the data-* parameters
 * of the storage and REDIRECTS the client to Authentication page
 *
 * @param  {String}   backendUrl The backend URL to which request will be sent
 * @param  {Object}   data       Keys -> (backend_id, client_id, client_secret, redirect, tr)
 */
OCA.External.Settings.OAuth2.getAuthUrl = function (backendUrl, data) {
	var $tr = data['tr'];
	var configured = $tr.find('[data-parameter="configured"]');
	var token = $tr.find('.configuration [data-parameter="token"]');

	$.post(backendUrl, {
			step: 1,
			client_id: data['client_id'],
			client_secret: data['client_secret'],
			redirect: data['redirect'],
		}, function (result) {
			if (result && result.status == 'success') {
				$(configured).val('false');
				$(token).val('false');

				OCA.External.Settings.mountConfig.saveStorageConfig($tr, function(status) {
					if (!result.data.url) {
						// Text und Titel übersetzt; vorher stand der Titel fest
						// englisch im Textfeld und die angehängte Kennung verhinderte
						// jede Übersetzung der Meldung.
						OC.dialogs.alert(
							t('files_external', 'No URL provided by backend {backend}', {backend: data['backend_id']}, undefined, {escape: false}),
							t('files_external', 'Auth URL not set')
						);
						$tr.trigger('oauth_step1_finished', [{
							success: false,
							tr: $tr,
							data: data
						}]);
					} else {
						$tr.trigger('oauth_step1_finished', [{
							success: true,
							tr: $tr,
							data: data
						}]);
						window.location = result.data.url;
					}
				});
			} else {
				OC.dialogs.alert(result.data.message,
					t('files_external', 'Error getting OAuth2 URL for {backend}', {backend: data['backend_id']}, undefined, {escape: false})
				);
				$tr.trigger('oauth_step1_finished', [{
					success: false,
					tr: $tr,
					data: data
				}]);
			}
		}
	);
}

/**
 * This function verifies the OAuth2 code returned to the client after verification
 * by sending request to the backend with the given CODE and if the code is verified
 * it sets the data-* params to configured and disables the authorize buttons
 *
 * @param  {String}   backendUrl The backend URL to which request will be sent
 * @param  {Object}   data       Keys -> (backend_id, client_id, client_secret, redirect, tr, code)
 * @return {Promise} jQuery Deferred Promise object
 */
OCA.External.Settings.OAuth2.verifyCode = function (backendUrl, data) {
	var $tr = data['tr'];
	var configured = $tr.find('[data-parameter="configured"]');
	var token = $tr.find('.configuration [data-parameter="token"]');
	var statusSpan = $tr.find('.status span');
	statusSpan.removeClass().addClass('waiting');

	var deferredObject = $.Deferred();
	$.post(backendUrl, {
			step: 2,
			client_id: data['client_id'],
			client_secret: data['client_secret'],
			redirect: data['redirect'],
			code: data['code'],
		}, function (result) {
			if (result && result.status == 'success') {
				$(token).val(result.data.token);
				$(configured).val('true');

				OCA.External.Settings.mountConfig.saveStorageConfig($tr, function(status) {
					if (status) {
						$tr.find('.configuration input.auth-param')
							.attr('disabled', 'disabled')
							.addClass('disabled-success')
					}
					deferredObject.resolve(status);
				});
			} else {
				deferredObject.reject(result.data.message);
			}
		}
	);
	return deferredObject.promise();
}

})();
