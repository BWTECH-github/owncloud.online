/**
 * „Neu“ in der Seitenleiste (apps/files/js/neu.js): der Stammordner als Ziel,
 * das Menü am Knopf und der Auftrag von Start an „Alle Dateien“.
 */
describe('OCA.Files.Neu tests', function() {
	var client;
	var mkcol;
	var put;
	var liste;
	var notificationStub;
	var getClientStub;

	beforeEach(function() {
		mkcol = $.Deferred();
		put = $.Deferred();
		liste = $.Deferred();
		client = {
			createDirectory: sinon.stub().returns(mkcol.promise()),
			putFileContents: sinon.stub().returns(put.promise()),
			getFolderContents: sinon.stub().returns(liste.promise()),
			// für den Uploader des eigenen Hochladefelds (OC.Uploader)
			getHost: function() {
				return 'localhost';
			},
			getUserName: function() {
				return null;
			},
			getPassword: function() {
				return null;
			}
		};
		getClientStub = sinon.stub(OC.Files, 'getClient').returns(client);
		notificationStub = sinon.stub(OC.Notification, 'show');
	});
	afterEach(function() {
		getClientStub.restore();
		notificationStub.restore();
	});

	describe('WurzelListe', function() {
		it('poses as the main list in the root folder, so apps attach their entries', function() {
			var wurzel = new OCA.Files.WurzelListe();
			expect(wurzel.id).toEqual('files');
			expect(wurzel.getCurrentDirectory()).toEqual('/');
			expect((wurzel.getDirectoryPermissions() & OC.PERMISSION_CREATE) !== 0).toEqual(true);
		});
		it('knows the names in the root folder once loaded', function() {
			var wurzel = new OCA.Files.WurzelListe();
			expect(wurzel.inList('Archiv')).toEqual(false);
			wurzel.laden();
			expect(client.getFolderContents.calledWith('/')).toEqual(true);
			liste.resolve(207, [{name: 'Archiv'}, {name: 'Notiz.txt'}]);
			expect(wurzel.inList('Archiv')).toEqual(true);
			expect(wurzel.inList('Notiz.txt')).toEqual(true);
			expect(wurzel.inList('Neu')).toEqual(false);
		});
		it('creates a folder in the root folder and reports it', function() {
			var angelegt = sinon.stub();
			var fertig = sinon.stub();
			var wurzel = new OCA.Files.WurzelListe({angelegt: angelegt});
			wurzel.createDirectory('Projekte').then(fertig);
			expect(client.createDirectory.calledWith('/Projekte')).toEqual(true);
			mkcol.resolve(201);
			expect(angelegt.calledOnce).toEqual(true);
			expect(angelegt.calledWith('Projekte', true)).toEqual(true);
			expect(fertig.calledOnce).toEqual(true);
			expect(wurzel.inList('Projekte')).toEqual(false);
		});
		it('reports an existing folder instead of pretending to create it', function() {
			var angelegt = sinon.stub();
			var wurzel = new OCA.Files.WurzelListe({angelegt: angelegt});
			wurzel.createDirectory('Archiv');
			mkcol.reject(405);
			expect(angelegt.notCalled).toEqual(true);
			expect(notificationStub.calledOnce).toEqual(true);
			expect(notificationStub.getCall(0).args[0]).toContain('already exists');
			expect(notificationStub.getCall(0).args[1].type).toEqual('error');
		});
		it('creates an empty file without overwriting an existing one', function() {
			var angelegt = sinon.stub();
			var wurzel = new OCA.Files.WurzelListe({angelegt: angelegt});
			wurzel.createFile('Notiz.txt');
			var argumente = client.putFileContents.getCall(0).args;
			expect(argumente[0]).toEqual('/Notiz.txt');
			expect(argumente[1]).toEqual('');
			expect(argumente[2].overwrite).toEqual(false);
			put.reject(412);
			expect(angelegt.notCalled).toEqual(true);
			expect(notificationStub.getCall(0).args[0]).toContain('already exists');
		});
		it('takes what an app adds itself (ONLYOFFICE calls add)', function() {
			var angelegt = sinon.stub();
			var wurzel = new OCA.Files.WurzelListe({angelegt: angelegt});
			wurzel.add({name: 'Bericht.docx', mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
			expect(angelegt.calledWith('Bericht.docx', false)).toEqual(true);
		});
		it('refuses invalid names like the list does', function() {
			var wurzel = new OCA.Files.WurzelListe();
			expect(function() {
				wurzel.createDirectory('a/b');
			}).toThrow();
			expect(client.createDirectory.notCalled).toEqual(true);
		});
	});

	describe('button and menu', function() {
		var $knopf;
		var eintraege = [{
			id: 'file',
			displayName: 'Text file',
			templateName: 'New text file.txt',
			iconClass: 'icon-filetype-text',
			fileType: 'file'
		}];

		beforeEach(function() {
			$knopf = $('<button id="oco-upload-button" type="button" class="menutoggle" '
				+ 'aria-haspopup="menu" aria-expanded="false" data-wurzel="1">New</button>');
			$('#testArea').append($knopf);
		});
		afterEach(function() {
			OC.hideMenus();
			$('.newFileMenu').remove();
			try {
				window.sessionStorage.removeItem('oco.neuAuftrag');
			} catch (e) {
				// ohne Speicher nichts zu räumen
			}
		});

		it('opens the menu of the root folder on Start, with the entries of the apps after upload and folder', function() {
			OCA.Files.Neu.einrichten({seite: 'start', eintraege: eintraege});
			$knopf.click();
			var $menue = $('.newFileMenu');
			expect($menue.length).toEqual(1);
			expect($menue.is(':visible')).toEqual(true);
			var aktionen = $menue.find('.menuitem').map(function() {
				return $(this).attr('data-action');
			}).get();
			expect(aktionen).toEqual(['upload', 'folder', 'file']);
			expect($knopf.attr('aria-controls')).toEqual($menue.attr('id'));
			// Start nennt kein Ziel - dort ist der Stammordner das Gegenüber.
			expect($menue.find('.oco-neu-ziel').length).toEqual(0);
		});
		it('closes the menu on a second click instead of opening it again', function() {
			OCA.Files.Neu.einrichten({seite: 'start'});
			$knopf.click();
			expect($('.newFileMenu').is(':visible')).toEqual(true);
			var hideStub = sinon.spy(OC, 'hideMenus');
			$knopf.click();
			expect(hideStub.calledOnce).toEqual(true);
			hideStub.restore();
		});
		it('names the root folder as target in the files app when the view creates nothing itself', function() {
			OCA.Files.Neu.einrichten({seite: 'dateien'});
			$knopf.click();
			var $menue = $('.newFileMenu');
			expect($menue.find('.oco-neu-ziel').text()).toEqual('All files');
			expect($menue.find('ul').attr('aria-label')).toEqual('All files');
		});
		it('creates a folder on Start through the name field of the menu', function() {
			var angelegt = sinon.stub();
			OCA.Files.Neu.einrichten({seite: 'start', angelegt: angelegt});
			OCA.Files.Neu.oeffnen('folder');
			var $form = $('.newFileMenu form.filenameform');
			expect($form.length).toEqual(1);
			$form.find('input').val('Projekte');
			$form.submit();
			expect(client.createDirectory.calledWith('/Projekte')).toEqual(true);
			mkcol.resolve(201);
			expect(angelegt.calledWith('Projekte', true)).toEqual(true);
		});
		it('hands an app entry on Start over to "All files" instead of running it there', function() {
			var redirectStub = sinon.stub(OC, 'redirect');
			OCA.Files.Neu.einrichten({seite: 'start', eintraege: eintraege});
			OCA.Files.Neu.oeffnen('file');
			var $form = $('.newFileMenu form.filenameform');
			$form.find('input').val('Notiz.txt');
			$form.submit();
			expect(redirectStub.calledOnce).toEqual(true);
			expect(redirectStub.getCall(0).args[0]).toContain('/apps/files/');
			var auftrag = JSON.parse(window.sessionStorage.getItem('oco.neuAuftrag'));
			expect(auftrag.id).toEqual('file');
			expect(auftrag.name).toEqual('Notiz.txt');
			expect(client.putFileContents.notCalled).toEqual(true);
			redirectStub.restore();
		});
	});

	describe('hand-over from Start', function() {
		var $knopf;
		var handler;
		var altesApp;

		beforeEach(function() {
			$knopf = $('<button id="oco-upload-button" type="button" data-wurzel="1">New</button>');
			$('#testArea').append($knopf);
			handler = sinon.stub();
			altesApp = OCA.Files.App;
			OCA.Files.App = {
				fileList: {
					dirInfo: {id: 1},
					getCurrentDirectory: function() {
						return '/';
					},
					inList: function(name) {
						return name === 'Archiv';
					},
					_newFileMenu: {
						_menuItems: [{id: 'file', actionHandler: handler}]
					}
				}
			};
		});
		afterEach(function() {
			OCA.Files.App = altesApp;
			try {
				window.sessionStorage.removeItem('oco.neuAuftrag');
			} catch (e) {
				// ohne Speicher nichts zu räumen
			}
		});

		function auftrag(name, alter) {
			window.sessionStorage.setItem('oco.neuAuftrag', JSON.stringify({
				id: 'file', name: name, zeit: Date.now() - (alter || 0)
			}));
		}

		it('runs the entry once the root folder is shown, exactly once', function() {
			auftrag('Notiz.txt');
			OCA.Files.Neu.einrichten({seite: 'dateien'});
			expect(handler.calledOnce).toEqual(true);
			expect(handler.calledWith('Notiz.txt')).toEqual(true);
			expect(window.sessionStorage.getItem('oco.neuAuftrag')).toEqual(null);
		});
		it('drops a stale hand-over', function() {
			auftrag('Notiz.txt', 120000);
			OCA.Files.Neu.einrichten({seite: 'dateien'});
			expect(handler.notCalled).toEqual(true);
			expect(window.sessionStorage.getItem('oco.neuAuftrag')).toEqual(null);
		});
		it('does not create a name that already exists', function() {
			auftrag('Archiv');
			OCA.Files.Neu.einrichten({seite: 'dateien'});
			expect(handler.notCalled).toEqual(true);
			expect(notificationStub.calledOnce).toEqual(true);
			expect(notificationStub.getCall(0).args[1].type).toEqual('error');
		});
	});
});
