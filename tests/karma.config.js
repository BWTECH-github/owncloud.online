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

/**
 * This node module is run by the karma executable to specify its configuration.
 *
 * The list of files from all needed JavaScript files including the ones from the
 * apps to test, and the test specs will be passed as configuration object.
 *
 * Note that it is possible to test a single app by setting the KARMA_TESTSUITE
 * environment variable to the apps name, for example "core" or "files_encryption".
 * Multiple apps can be specified by separating them with space.
 *
 * Setting the environment variable NOCOVERAGE to 1 will disable the coverage
 * preprocessor, which is needed to be able to debug tests properly in a browser.
 */

/* jshint node: true */
module.exports = function(config) {

	function findApps() {
		/*
		var fs = require('fs');
		var apps = fs.readdirSync('apps');
		return apps;
		*/
		// other apps tests don't run yet... needs further research / clean up
		return [
			{
				name: 'files',
				srcFiles: ['apps/files/js/*.js'],
				testFiles: ['apps/files/tests/js/*.js']
			},
			{
				name: 'files_trashbin',
				srcFiles: ['apps/files_trashbin/js/*.js'],
				testFiles: ['apps/files_trashbin/tests/js/*.js']
			},
			{
				name: 'files_sharing',
				srcFiles: [
					// only test these files, others are not ready and mess
					// up with the global namespace/classes/state
					'apps/files_sharing/js/app.js',
					'apps/files_sharing/js/sharedfilelist.js',
					'apps/files_sharing/js/share.js',
					'apps/files_sharing/js/external.js',
					'apps/files_sharing/js/public.js',
					'apps/files_sharing/js/sharetabview.js',
					'apps/files_sharing/js/PublicUploadView.js',
					'apps/files_sharing/js/sharedialogview.js'
				],
				testFiles: ['apps/files_sharing/tests/js/*.js']
			},
			{
				name: 'files_external',
				srcFiles: [
					// only test these files, others are not ready and mess
					// up with the global namespace/classes/state
					'apps/files_external/js/app.js',
					'apps/files_external/js/mountsfilelist.js',
					'apps/files_external/js/settings.js',
					'apps/files_external/js/statusmanager.js'
				],
				testFiles: ['apps/files_external/tests/js/*.js']
			},
			{
				name: 'files_versions',
				srcFiles: [
					// need to enforce loading order...
					'apps/files_versions/js/versionmodel.js',
					'apps/files_versions/js/versionsrootmodel.js',
					'apps/files_versions/js/versioncollection.js',
					'apps/files_versions/js/versionstabview.js'
				],
				testFiles: ['apps/files_versions/tests/js/**/*.js']
			},
			{
				name: 'comments',
				srcFiles: [
					// need to enforce loading order...
					'apps/comments/js/app.js',
					'apps/comments/js/commentmodel.js',
					'apps/comments/js/commentcollection.js',
					'apps/comments/js/commentsummarymodel.js',
					'apps/comments/js/commentstabview.js',
					'apps/comments/js/filesplugin.js'
				],
				testFiles: ['apps/comments/tests/js/**/*.js']
			},
			{
				name: 'systemtags',
				srcFiles: [
					// need to enforce loading order...
					'apps/systemtags/js/app.js',
					'apps/systemtags/js/systemtagsinfoview.js',
					'apps/systemtags/js/systemtagstabview.js',
					'apps/systemtags/js/systemtagsfilelist.js',
					'apps/systemtags/js/filesplugin.js'
				],
				testFiles: ['apps/systemtags/tests/js/**/*.js']
			},
			{
				name: 'settings',
				// Wandler des md-Helfers aus admin-apps.js; die App-Verwaltung
				// lädt ihn per vendor_script.
				vendorFiles: ['core/vendor/markdown-it/dist/browser/markdown-it.umd.min.js'],
				srcFiles: [
					'settings/js/settings.js',
					'settings/js/users/groups.js',
					'settings/js/users/deleteHandler.js',
					'settings/js/admin-apps.js',
					'settings/js/setpassword.js',
					'settings/js/panels/mail.js',
					'settings/js/panels/logviewer.js'
				],
				testFiles: [
					'settings/tests/js/settingsSpec.js',
					'settings/tests/js/users/groupsSpec.js',
					'settings/tests/js/users/deleteHandlerSpec.js',
					'settings/tests/js/users/userListSpec.js',
					'settings/tests/js/apps/appSettingsSpec.js',
					'settings/tests/js/apps/mdHelperSpec.js',
					'settings/tests/js/setpasswordSpec.js',
					'settings/tests/js/panels/storedStateSpec.js',
					'settings/tests/js/panels/mailSpec.js',
					'settings/tests/js/panels/logviewerSpec.js'
				]
			}
		];
	}

	// respect NOCOVERAGE env variable
	// it is useful to disable coverage for debugging
	// because the coverage preprocessor will wrap the JS files somehow
	var enableCoverage = !parseInt(process.env.NOCOVERAGE, 10);
	console.log('Coverage preprocessor: ', enableCoverage?'enabled':'disabled');

	// default apps to test when none is specified (TODO: read from filesystem ?)
	var appsToTest = process.env.KARMA_TESTSUITE;
    if (appsToTest) {
		appsToTest = appsToTest.split(' ');
	}
	else {
		appsToTest = ['core'].concat(findApps());
	}

	console.log('Apps to test: ', appsToTest);

	// read core files from core.json,
	// these are required by all apps so always need to be loaded
	// note that the loading order is important that's why they
	// are specified in a separate file
	var corePath = 'core/js/';
	var vendorPath = 'core/vendor/';
	var coreModule = require('../' + corePath + 'core.json');
	var testCore = false;
	var files = [];
	var index;
	var preprocessors = {};

	// find out what apps to test from appsToTest
	index = appsToTest.indexOf('core');
	if (index > -1) {
		appsToTest.splice(index, 1);
		testCore = true;
	}

	// core mocks
	files.push(corePath + 'tests/specHelper.js');

	var srcFile, i;
	// add vendor library files
	for ( i = 0; i < coreModule.vendor.length; i++ ) {
		srcFile = vendorPath + coreModule.vendor[i];
		files.push(srcFile);
	}

	// add core library files
	for ( i = 0; i < coreModule.libraries.length; i++ ) {
		srcFile = corePath + coreModule.libraries[i];
		files.push(srcFile);
	}

	// add core modules files
	for ( i = 0; i < coreModule.modules.length; i++ ) {
		srcFile = corePath + coreModule.modules[i];
		files.push(srcFile);
		if (enableCoverage) {
			preprocessors[srcFile] = 'coverage';
		}
	}

	// TODO: settings pages

	// need to test the core app as well ?
	if (testCore) {
		// Skripte der Gastseiten (Anmeldung, Update) stehen nicht in core.json,
		// weil sie nur auf ihrer eigenen Seite laden - ihre Specs brauchen sie trotzdem.
		['lostpassword.js', 'update.js'].forEach(function(guestFile) {
			files.push(corePath + guestFile);
			if (enableCoverage) {
				preprocessors[corePath + guestFile] = 'coverage';
			}
		});
		// Die Teilen-Specs des Kerns bauen auf OCA.Files.FileInfoModel und
		// OCA.Files.FileList auf. Läuft der Kern allein (KARMA_TESTSUITE=core),
		// fehlte die Dateien-App, und rund 130 Specs scheiterten schon im
		// beforeEach. Ihre Quellen kommen dann mit, ihre Specs nicht.
		var filesAppDabei = appsToTest.some(function(app) {
			return app === 'files' || (app && app.name === 'files');
		});
		if (!filesAppDabei) {
			files.push('apps/files/js/*.js');
		}
		// core tests
		files.push(corePath + 'tests/specs/**/*.js');
	}

	function addApp(app) {
		// if only a string was specified, expand to structure
		if (typeof(app) === 'string') {
			app = {
				srcFiles: 'apps/' + app + '/js/**/*.js',
				testFiles: 'apps/' + app + '/tests/js/**/*.js'
			};
		}

		// Fremdbibliotheken der App: geladen, aber ohne Abdeckungsmessung
		files = files.concat(app.vendorFiles || []);
		// add source files/patterns
		files = files.concat(app.srcFiles || []);
		// add test files/patterns
		files = files.concat(app.testFiles || []);
		if (enableCoverage) {
			// add coverage entry for each file/pattern
			for (var i = 0; i < app.srcFiles.length; i++) {
				preprocessors[app.srcFiles[i]] = 'coverage';
			}
		}
	}

	// add source files for apps to test
	for ( i = 0; i < appsToTest.length; i++ ) {
		addApp(appsToTest[i]);
	}

	// Skripte der Einstellungskarten: Ihre Specs laden sie selbst, nachdem die
	// Felder der Vorlage im Testbereich stehen (settings/tests/js/panels/storedStateSpec.js).
	files.push({pattern: 'settings/js/panels/persistentlocking.js', watched: true, included: false, served: true});
	files.push({pattern: 'settings/js/panels/enforce2fa.js', watched: true, included: false, served: true});
	// lädt settings/tests/js/users/userListSpec.js selbst, ohne den Startteil der Seite
	files.push({pattern: 'settings/js/users/users.js', watched: true, included: false, served: true});
	// lädt core/js/tests/specs/backgroundjobsSpec.js je Seitenart neu
	files.push({pattern: 'core/js/backgroundjobs.js', watched: true, included: false, served: true});

	// serve images to avoid warnings
	files.push({pattern: 'core/img/**/*', watched: false, included: false, served: true});
	
	// include core CSS
	files.push({pattern: 'core/css/*.css', watched: true, included: true, served: true});

	config.set({

		// base path, that will be used to resolve files and exclude
		basePath: '..',

		// frameworks to use
		frameworks: ['jasmine', 'jasmine-sinon'],

		// list of files / patterns to load in the browser
		files: files,

		// list of files to exclude
		exclude: [
			// Die App-Muster oben lauten 'apps/<app>/js/*.js' und ziehen damit
			// auch die minifizierten Zwillinge ein - jede Datei kam zweimal in
			// den Browser. Bei jquery.fileupload.js ist das nicht bloss
			// Ballast: der zweite Durchlauf ruft $.widget('blueimp.fileupload')
			// erneut auf, und jQuery UI 1.10 vergibt den Ereignis-Prefix dabei
			// als "existingConstructor ? basePrototype.widgetEventPrefix : name"
			// (core/vendor/jquery-ui/ui/minified/jquery-ui.custom.min.js). Beim
			// zweiten Mal ist existingConstructor gesetzt und die Basis wieder
			// $.Widget, dessen Prefix leer ist - aus 'fileuploadfail' wird
			// schlicht 'fail'. Keiner der Zuhoerer in apps/files/js/file-upload.js
			// sieht das Ereignis dann noch. Genau daran starb
			// "does not add file if it exceeds free space" (OP-212).
			//
			// core/vendor bleibt bewusst ausgenommen: dort sind die .min-Dateien
			// die einzige Fassung (jquery-ui, underscore), core.json nennt sie
			// namentlich.
			'apps/*/js/**/*.min.js'
		],

		proxies: {
			// prevent warnings for images
			'/owncloud/core/img/': 'http://localhost:9876/base/core/img/',
			'/owncloud/core/css/': 'http://localhost:9876/base/core/css/',
			'/owncloud/core/fonts/': 'http://localhost:9876/base/core/fonts/'
		},

		// test results reporter to use
		// possible values: 'dots', 'progress', 'junit', 'growl', 'coverage'
		reporters: ['dots', 'junit', 'coverage'],

		junitReporter: {
			outputDir: 'tests',
			outputFile: 'autotest-results-js.xml',
			useBrowserName: false
		},

		// web server port
		port: 9876,

		preprocessors: preprocessors,

		coverageReporter: {
			dir: 'tests/output/coverage',
			subdir: '.',
			reporters: [
				{ type: 'html' },
				{ type: 'cobertura' },
				{ type: 'lcov' },
			]
		},

		// enable / disable colors in the output (reporters and logs)
		colors: true,


		// level of logging
		// possible values: config.LOG_DISABLE || config.LOG_ERROR || config.LOG_WARN || config.LOG_INFO || config.LOG_DEBUG
		logLevel: config.LOG_INFO,

		// enable / disable watching file and executing tests whenever any file changes
		autoWatch: true,

		// Start these browsers, currently available:
		// - Chrome
		// - ChromeCanary
		// - Firefox
		// - Opera (has to be installed with `npm install karma-opera-launcher`)
		// - Safari (only Mac; has to be installed with `npm install karma-safari-launcher`)
		// - PhantomJS
		// - IE (only Windows; has to be installed with `npm install karma-ie-launcher`)
		browsers: ['FirefoxHeadless'],

		// If browser does not capture in given timeout [ms], kill it
		browserNoActivityTimeout: 60000,
		browserDisconnectTimeout: 30000,
		captureTimeout: 60000,

		// Continuous Integration mode
		// if true, it capture browsers, run tests and exit
		singleRun: false
  });
};
