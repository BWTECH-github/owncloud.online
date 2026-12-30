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

describe('OC.Upload tests', function() {
	var $dummyUploader;
	var testFile;
	var uploader;
	var failStub;
	var currentUserStub;
	var getFolderContentsStub;

	beforeEach(function() {
		oc_appconfig = oc_appconfig || {};
		oc_appconfig.files = oc_appconfig.files || {};
		oc_appconfig.files.hide_upload_estimation = false;

		testFile = {
			name: 'test.txt',
			size: 5000, // 5 KB
			type: 'text/plain',
			lastModifiedDate: new Date()
		};
		// need a dummy button because file-upload checks on it
		$('#testArea').append(
			'<input type="file" id="file_upload_start" name="files[]" multiple="multiple">' +
			'<input type="hidden" id="free_space" name="free_space" value="50000000">' + // 50 MB
			// TODO: handlebars!
			'<div id="uploadprogressbar"></div>' +
			'<div id="new">' +
			'<a>New</a>' +
			'<ul>' +
			'<li data-type="file" data-newname="New text file.txt"><p>Text file</p></li>' +
			'</ul>' +
			'</div>'
		);
		$dummyUploader = $('#file_upload_start');
		uploader = new OC.Uploader($dummyUploader);
		failStub = sinon.stub();
		uploader.on('fail', failStub);

		currentUserStub = sinon.stub(OC, 'getCurrentUser').returns({uid: 'current@user'});
		getFolderContentsStub = sinon.stub(OC.Files.Client.prototype, 'getFolderContents');
	});
	afterEach(function() {
		$dummyUploader = undefined;
		failStub = undefined;
		currentUserStub.restore();
		getFolderContentsStub.restore();
		uploader.clear();
		uploader = null;
	});

	/**
	 * Add file for upload
	 * @param {Array.<File>} files array of file data to simulate upload
	 * @return {Array.<Object>} array of uploadinfo or null if add() returned false
	 */
	function addFiles(uploader, files) {
		return _.map(files, function(file) {
			var jqXHR = {status: 200};
			var uploadInfo = {
				originalFiles: files,
				files: [file],
				jqXHR: jqXHR,
				response: sinon.stub().returns(jqXHR),
				submit: sinon.stub(),
				abort: sinon.stub()
			};
			if (uploader.fileUploadParam.add.call(
					$dummyUploader[0],
					{},
					uploadInfo
				)) {
				return uploadInfo;
			}
			return null;
		});
	}

	describe('Adding files for upload', function() {
		it('adds file when size is below limits', function() {
			var result = addFiles(uploader, [testFile]);
			expect(result[0]).not.toEqual(null);
			expect(result[0].submit.calledOnce).toEqual(true);
		});
		it('adds file when free space is unknown', function() {
			var result;
			$('#free_space').val(-2);

			result = addFiles(uploader, [testFile]);

			expect(result[0]).not.toEqual(null);
			expect(result[0].submit.calledOnce).toEqual(true);
			expect(failStub.notCalled).toEqual(true);
		});
		it('does not add file if it exceeds free space', function() {
			var result;
			$('#free_space').val(1000);

			result = addFiles(uploader, [testFile]);

			expect(result[0]).toEqual(null);
			expect(failStub.calledOnce).toEqual(true);
			expect(failStub.getCall(0).args[1].textStatus).toEqual('notenoughspace');
			expect(failStub.getCall(0).args[1].errorThrown).toEqual(
				'Not enough free space, you are uploading 5 KB but only 1000 B is left'
			);
		});
		it('checks the free space although the selection contains an empty folder', function() {
			$('#free_space').val(1000);

			var result = addFiles(uploader, [{name: 'empty', fullPath: '/folder/empty', isDirectory: true}, testFile]);

			expect(result[1]).toEqual(null);
			expect(failStub.getCall(0).args[1].textStatus).toEqual('notenoughspace');
		});
		it('triggers event before adding', function() {
			var handler = sinon.stub();
			uploader.on('beforeadd', handler);
			addFiles(uploader, [testFile]);

			expect(handler.calledOnce).toEqual(true);
			var upload = handler.getCall(0).args[0];
			expect(upload).toBeDefined();
			expect(upload.getFileName()).toEqual('test.txt');
		});
		it('clear leaves pending uploads', function() {
			uploader._uploads = {
				'abc': {name: 'a job well done.txt', isDone: true},
				'def': {name: 'whatevs.txt'},
				'ghi': {name: 'aborted.txt', aborted: true}
			};

			uploader.clear();

			//This does verify that aborted upload(s) will not be available in the _uploads
			expect(uploader._uploads).toEqual({'def': {name: 'whatevs.txt'}});
		});
	});
	describe('Files the browser cannot read', function() {
		var showStub;
		var addStub;
		var readable;

		beforeEach(function() {
			showStub = sinon.stub(OC.Notification, 'show');
			addStub = sinon.stub();
			$dummyUploader.on('fileuploadadd.unreadable', addStub);
			readable = new window.File(['abc'], 'readable.txt', {type: 'text/plain'});
		});
		afterEach(function() {
			$dummyUploader.off('.unreadable');
			showStub.restore();
		});

		/**
		 * Entries of the drag and drop API: a file is given as File, or as null
		 * when the browser cannot read it, a folder as array of entries
		 */
		function entry(path, content) {
			var isDirectory = _.isArray(content);
			return {
				name: path.split('/').pop(),
				fullPath: path,
				isFile: !isDirectory,
				isDirectory: isDirectory,
				file: function(success, error) {
					if (content) {
						success(content);
					} else {
						error({name: 'NotFoundError', message: 'A requested file could not be found.'});
					}
				},
				createReader: function() {
					var left = content;
					return {
						readEntries: function(success) {
							// der Aufrufer fragt schon im Rückruf nach dem nächsten Teil
							var part = left;
							left = [];
							success(part);
						}
					};
				}
			};
		}

		function drop(dropped) {
			var event = $.Event('drop', {originalEvent: {dataTransfer: {
				files: [readable],
				items: [{
					webkitGetAsEntry: function() {
						return dropped;
					},
					getAsFile: function() {
						return null;
					}
				}]
			}}});
			($dummyUploader.data('blueimp-fileupload') || $dummyUploader.data('fileupload'))._onDrop(event);
		}

		it('uploads the rest of a folder and names what is missing', function() {
			drop(entry('/Folder', [
				entry('/Folder/readable.txt', readable),
				entry('/Folder/Deep/locked.txt', null)
			]));

			expect(addStub.calledOnce).toEqual(true);
			expect(addStub.getCall(0).args[1].files).toEqual([readable]);
			// an dieser Zahl erkennt der Uploader, dass die Auswahl vollständig ist
			expect(addStub.getCall(0).args[1].originalFiles.length).toEqual(1);
			expect(showStub.calledOnce).toEqual(true);
			expect(showStub.getCall(0).args[0]).toContain('1 item was not uploaded');
			expect(showStub.getCall(0).args[0]).toContain('"Folder/Deep/locked.txt"');
			expect(showStub.getCall(0).args[0]).not.toContain('NotFoundError');
		});
		it('does not say anything when everything is readable', function() {
			drop(entry('/Folder', [entry('/Folder/readable.txt', readable)]));

			expect(addStub.calledOnce).toEqual(true);
			expect(showStub.notCalled).toEqual(true);
		});
		it('shortens long paths and long lists', function() {
			var names = _.map(_.range(1, 8), function(i) {
				return '/Folder/' + new Array(300).join('x') + '/file ' + i + '.txt';
			});
			drop(entry('/Folder', _.map(names, function(name) {
				return entry(name, null);
			})));

			expect(addStub.notCalled).toEqual(true);
			var message = showStub.getCall(0).args[0];
			expect(message).toContain('7 items were not uploaded');
			expect(message).toContain('/file 5.txt", …');
			expect(message).not.toContain('file 6.txt');
			expect(message.length).toBeLessThan(800);
		});
		it('also checks files chosen in the dialog', function() {
			var data = {files: [readable, {name: 'NotFoundError', entry: {fullPath: '/chosen.txt'}}]};

			uploader.fileUploadParam.change.call($dummyUploader[0], $.Event('fileuploadchange'), data);

			expect(data.files).toEqual([readable]);
			expect(showStub.getCall(0).args[0]).toContain('"chosen.txt"');
		});
		it('uploads nothing and stays silent when the file list refused the target', function() {
			$dummyUploader.on('fileuploaddrop.unreadable', function(e) {
				e.preventDefault();
			});

			drop(entry('/Folder', [entry('/Folder/readable.txt', readable), entry('/Folder/locked.txt', null)]));

			expect(addStub.notCalled).toEqual(true);
			expect(showStub.notCalled).toEqual(true);
		});

		it('names the file and the status once when a proxy answers instead of the server', function() {
			var result = addFiles(uploader, [testFile]);
			result[0].jqXHR.status = 502;
			result[0].response = sinon.stub().returns({
				jqXHR: {status: 502, statusText: 'Bad Gateway'}, textStatus: 'error', errorThrown: 'Bad Gateway'
			});

			uploader.fileUploadParam.fail.call($dummyUploader[0], {}, result[0]);

			expect(showStub.calledOnce).toEqual(true);
			expect(showStub.getCall(0).args[0]).toEqual('Failed to upload the file "test.txt": HTTP 502 Bad Gateway');
		});

		describe('without an answer from the server', function() {
			function failWith(isReadable) {
				var result = addFiles(uploader, [testFile]);
				var upload = uploader.getUpload(result[0]);
				sinon.stub(upload, 'isReadable').returns($.Deferred().resolve(isReadable).promise());
				result[0].jqXHR.status = 0;
				result[0].response = sinon.stub().returns({
					jqXHR: {status: 0, statusText: 'error'}, textStatus: 'error', errorThrown: ''
				});
				uploader.fileUploadParam.fail.call($dummyUploader[0], {}, result[0]);
				expect(showStub.calledOnce).toEqual(true);
				return showStub.getCall(0).args[0];
			}

			it('blames the connection when the file is readable', function() {
				expect(failWith(true)).toEqual('Failed to upload the file "test.txt": no connection to the server');
			});
			it('blames the file when it is not', function() {
				expect(failWith(false)).toContain('Failed to upload the file "test.txt": The browser cannot read it.');
			});
			it('finds out whether a file is readable', function(done) {
				var upload = new OC.FileUpload(uploader, {files: [readable]});
				var broken = new OC.FileUpload(uploader, {files: [readable]});
				var readStub;
				upload.isReadable().done(function(result) {
					expect(result).toEqual(true);
					readStub = sinon.stub(window.FileReader.prototype, 'readAsArrayBuffer').callsFake(function() {
						this.onerror();
					});
					broken.isReadable().done(function(result) {
						readStub.restore();
						expect(result).toEqual(false);
						done();
					});
				});
			});
		});
	});
	describe('Leaving the view during an upload', function() {
		var fileList;
		var data;

		beforeEach(function() {
			data = addFiles(uploader, [testFile])[0];
			fileList = {getUploadUrl: sinon.stub().returns('https://testhost/upload')};
			uploader.fileList = fileList;
		});
		afterEach(function() {
			if (uploader.$uploadEl) {
				uploader.$uploadEl.closest('[aria-hidden]').remove();
			}
		});

		it('finishes what is still running', function() {
			data.state = sinon.stub().returns('pending');
			uploader.destroy();
			$('#testArea').empty();

			expect(data.abort.notCalled).toEqual(true);
			expect($.contains(document.body, uploader.$uploadEl[0])).toEqual(true);
			// die nächste Ansicht bringt ihre eigenen Elemente mit diesen ids mit
			expect($('#file_upload_start, #uploadprogressbar').length).toEqual(0);
			expect(uploader.url('a.txt', '/dir')).toEqual('https://testhost/upload');
			expect(fileList.getUploadUrl.calledWith('a.txt', '/dir')).toEqual(true);

			uploader.cancelUploads();
			expect(data.abort.calledOnce).toEqual(true);
		});
		it('is gone when nothing is running', function() {
			data.state = sinon.stub().returns('resolved');
			uploader.destroy();

			expect(uploader.$uploadEl).toEqual(null);
			expect($dummyUploader.data('blueimp-fileupload') || $dummyUploader.data('fileupload')).not.toBeDefined();
		});
		it('shows the file in the file list opened since', function() {
			var addStub = sinon.stub();
			var app = OCA.Files.App;
			data.state = sinon.stub().returns('pending');
			uploader.destroy();

			OCA.Files.App = {fileList: {addAndFetchFileInfo: addStub}};
			uploader.trigger('done', {}, uploader.getUpload(data));
			OCA.Files.App = app;

			expect(addStub.calledOnce).toEqual(true);
			expect(addStub.getCall(0).args[0]).toEqual('test.txt');
		});
	});
	describe('Creating the target folder', function() {
		var folder;
		var data;
		var upload;

		beforeEach(function() {
			folder = $.Deferred();
			sinon.stub(uploader, 'ensureFolderExists').returns(folder.promise());
			testFile.relativePath = 'Folder/';
			data = addFiles(uploader, [testFile])[0];
			upload = uploader.getUpload(data);
		});

		it('sends the file as soon as the folder is there', function() {
			expect(data.submit.notCalled).toEqual(true);
			folder.resolve();
			expect(data.submit.calledOnce).toEqual(true);
		});
		it('counts as running and can be cancelled meanwhile', function() {
			expect(uploader.isProcessing()).toEqual(true);
			upload.abort();
			folder.resolve();

			expect(data.submit.notCalled).toEqual(true);
			expect(data.abort.calledOnce).toEqual(true);
		});
		it('does not blame the connection for every file when the folder could not be created', function() {
			// ensureFolderExists() hat das schon einmal für alle gemeldet
			folder.reject();

			expect(data.submit.notCalled).toEqual(true);
			expect(data.abort.calledOnce).toEqual(true);
			expect(data.textStatus).toEqual('abort');
			expect(data.skipped).toEqual(true);
		});
	});
	describe('Upload conflicts', function() {
		var conflictDialogStub;
		var fileList;

		beforeEach(function() {
			$('#testArea').append(
				'<div id="tableContainer">' +
				'<table id="filestable">' +
				'<thead><tr>' +
				'<th id="headerName" class="hidden column-name">' +
				'<input type="checkbox" id="select_all_files" class="select-all">' +
				'<a class="name columntitle" data-sort="name"><span>Name</span><span class="sort-indicator"></span></a>' +
				'<span id="selectedActionsList" class="selectedActions hidden">' +
				'<a href class="download"><img/>Download</a>' +
				'<a href class="delete-selected">Delete</a></span>' +
				'</th>' +
				'<th class="hidden column-size"><a class="columntitle" data-sort="size"><span class="sort-indicator"></span></a></th>' +
				'<th class="hidden column-mtime"><a class="columntitle" data-sort="mtime"><span class="sort-indicator"></span></a></th>' +
				'</tr></thead>' +
				'<tbody id="fileList"></tbody>' +
				'<tfoot></tfoot>' +
				'</table>' +
				'</div>'
			);
			fileList = new OCA.Files.FileList($('#tableContainer'));

			fileList.add({name: 'conflict.txt', mimetype: 'text/plain'});
			fileList.add({name: 'conflict2.txt', mimetype: 'text/plain'});

			conflictDialogStub = sinon.stub(OC.dialogs, 'fileexists');

			uploader = new OC.Uploader($dummyUploader, {
				fileList: fileList
			});

			var deferred = $.Deferred();
			conflictDialogStub.returns(deferred.promise());
			deferred.resolve();
		});
		afterEach(function() {
			conflictDialogStub.restore();

			fileList.destroy();
		});
		it('does not show conflict dialog when no client side conflict', function() {
			var result = addFiles(uploader, [{name: 'noconflict.txt'}, {name: 'noconflict2.txt'}]);

			expect(conflictDialogStub.notCalled).toEqual(true);
			expect(result[0].submit.calledOnce).toEqual(true);
			expect(result[1].submit.calledOnce).toEqual(true);
		});
		it('shows conflict dialog when no client side conflict', function() {
			var result = addFiles(uploader, [
				{name: 'conflict.txt'},
				{name: 'conflict2.txt'},
				{name: 'noconflict.txt'}
			]);

			expect(conflictDialogStub.callCount).toEqual(3);
			expect(conflictDialogStub.getCall(1).args[0].getFileName())
				.toEqual('conflict.txt');
			expect(conflictDialogStub.getCall(1).args[1])
				.toEqual({ name: 'conflict.txt', mimetype: 'text/plain', directory: '/' });
			expect(conflictDialogStub.getCall(1).args[2]).toEqual({ name: 'conflict.txt' });

			// yes, the dialog must be called several times...
			expect(conflictDialogStub.getCall(2).args[0].getFileName()).toEqual('conflict2.txt');
			expect(conflictDialogStub.getCall(2).args[1])
				.toEqual({ name: 'conflict2.txt', mimetype: 'text/plain', directory: '/' });
			expect(conflictDialogStub.getCall(2).args[2]).toEqual({ name: 'conflict2.txt' });

			expect(result[0].submit.calledOnce).toEqual(false);
			expect(result[1].submit.calledOnce).toEqual(false);
			expect(result[2].submit.calledOnce).toEqual(true);
		});
		it('does not ask about an empty folder', function() {
			var createStub = sinon.stub(OC.Files.Client.prototype, 'createDirectory')
				.returns($.Deferred().resolve(201).promise());

			addFiles(uploader, [{name: 'conflict.txt', fullPath: '/folder/conflict.txt', isDirectory: true}]);

			expect(conflictDialogStub.notCalled).toEqual(true);
			expect(createStub.getCall(1).args[0]).toEqual('/folder/conflict.txt');
			createStub.restore();
		});
		it('cancels upload when skipping file in conflict mode', function() {
			var fileData = {name: 'conflict.txt'};
			var uploadData = addFiles(uploader, [
				fileData
			]);

			var upload = new OC.FileUpload(uploader, uploadData[0]);
			var deleteStub = sinon.stub(upload, 'deleteUpload');

			uploader.onSkip(upload);
			expect(deleteStub.calledOnce).toEqual(true);
		});
		it('overwrites file when choosing replace in conflict mode', function() {
			var fileData = {name: 'conflict.txt'};
			var uploadData = addFiles(uploader, [
				fileData
			]);

			expect(uploadData[0].submit.notCalled).toEqual(true);

			var upload = new OC.FileUpload(uploader, uploadData[0]);

			uploader.onReplace(upload);
			expect(upload.getConflictMode()).toEqual(OC.FileUpload.CONFLICT_MODE_OVERWRITE);
			expect(uploadData[0].submit.calledOnce).toEqual(true);
		});
		it('autorenames file when choosing replace in conflict mode', function() {
			// needed for _.defer call
			var clock = sinon.useFakeTimers();
			var fileData = {name: 'conflict.txt'};
			var uploadData = addFiles(uploader, [
				fileData
			]);

			expect(uploadData[0].submit.notCalled).toEqual(true);

			var upload = new OC.FileUpload(uploader, uploadData[0]);
			var getResponseStatusStub = sinon.stub(upload, 'getResponseStatus');

			uploader.onAutorename(upload);
			expect(upload.getConflictMode()).toEqual(OC.FileUpload.CONFLICT_MODE_AUTORENAME);
			expect(upload.getFileName()).toEqual('conflict (2).txt');
			expect(uploadData[0].submit.calledOnce).toEqual(true);

			// in case of server-side conflict, tries to rename again
			getResponseStatusStub.returns(412);
			uploader.fileUploadParam.fail.call($dummyUploader[0], {}, uploadData[0]);
			clock.tick(500);
			expect(upload.getFileName()).toEqual('conflict (3).txt');
			expect(uploadData[0].submit.calledTwice).toEqual(true);

			clock.restore();
		});
		it('server-side autorename mode sets OC-Autorename header', function() {
			var fileData = {name: 'conflict.txt'};
			var uploadData = addFiles(uploader, [
				fileData
			]);

			expect(uploadData[0].submit.notCalled).toEqual(true);

			var upload = new OC.FileUpload(uploader, uploadData[0]);
			upload.setConflictMode(OC.FileUpload.CONFLICT_MODE_AUTORENAME_SERVER);
			upload.submit();

			expect(upload.data.headers['OC-Autorename']).toEqual('1');
		});
	});
	describe('submitting uploads', function() {
		describe('headers', function () {
			function testHeaders (fileData) {
				var uploadData = addFiles(uploader, [
					fileData
				]);

				return uploadData[0].headers;
			}

			it('sets request token', function () {
				var oldToken = OC.requestToken;
				OC.requestToken = 'abcd';
				var headers = testHeaders({
					name: 'headerstest.txt'
				});

				expect(headers['requesttoken']).toEqual('abcd');
				OC.requestToken = oldToken;
			});
			it('sets the mtime header when lastModifiedDate is set', function () {
				var headers = testHeaders({
					name: 'mtimetest.txt',
					lastModifiedDate: new Date(Date.UTC(2018, 7, 26, 14, 55, 22, 500))
				});

				expect(headers['X-OC-Mtime']).toEqual('1535295322.5');
			});
			it('sets the mtime header when lastModified is set', function () {
				var headers = testHeaders({
					name: 'mtimetest.txt',
					lastModified: 1535295322500
				});

				expect(headers['X-OC-Mtime']).toEqual('1535295322.5');
			});
		});
	});
	describe('Chunked upload', function() {
		it('rewires data url when uploading chunks', function() {
			var result = addFiles(uploader, [testFile]);
			var upload = uploader.getUpload(result[0]);
			expect(result[0]).not.toEqual(null);
			expect(result[0].submit.calledOnce).toEqual(true);

			result[0].contentRange = 'bytes 100-250/150';
			result[0].headers['Content-Range'] = 'bytes 100-250/150';
			result[0].retries = 3;

			$dummyUploader.trigger('fileuploadchunksend', result[0]);

			expect(result[0].contentRange).not.toBeDefined();
			expect(result[0].headers['Content-Range']).not.toBeDefined();
			expect(result[0].url)
				.toEqual(OC.getRootPath() + '/remote.php/dav/uploads/current%40user/' + upload.getId() + '/100');
			// erst ein angekommener Block setzt die Versuche zurück
			expect(result[0].retries).toEqual(3);
		});

		it('retries stalled chunk on failure', function() {
			var clock = sinon.useFakeTimers();

			uploader = new OC.Uploader($dummyUploader, {
				maxChunkSize: 150
			});
			uploader.on('fail', failStub);

			var result = addFiles(uploader, [testFile]);
			var upload = uploader.getUpload(result[0]);

			// chunk upload doesn't call "submit" initially
			expect(result[0].submit.notCalled).toEqual(true);

			upload.data.stalled = true;

			result[0].headers['If-None-Match'] = '*';

			result[0].uploadedBytes = 300; // less than expected

			uploader.fileUploadParam.fail.call($dummyUploader[0], {}, result[0]);

			expect(upload.data.retries).toEqual(1);
			expect(failStub.notCalled).toEqual(true);

			expect(getFolderContentsStub.notCalled).toEqual(true);

			var deferred = $.Deferred();
			getFolderContentsStub.returns(deferred.promise());

			// trigger retry
			clock.tick(10000);

			expect(getFolderContentsStub.calledOnce).toEqual(true);
			expect(getFolderContentsStub.getCall(0).args[0]).toEqual('uploads/current@user/' + upload.getId());

			deferred.resolve(207, [
				{
					name: '0',
					size: 150
				},
				{
					name: '150',
					size: 150
				},
				// this chunk is smaller and needs to be retried
				{
					name: '300',
					size: 100
				},
				// ignored
				{
					name: '.file',
					size: 10000
				}
			]);

			// uploaded bytes was set to the sum of all chunk sizes
			expect(result[0].uploadedBytes).toEqual(300);
			expect(result[0].data).toBeFalsy();
			expect(upload.data.stalled).toEqual(false);

			// header was cleared for overwriting
			expect(result[0].headers['If-None-Match']).not.toBeDefined();

			expect(result[0].submit.calledOnce).toEqual(true);

			clock.restore();
		});

		it('resumes a chunked upload after a transient server error', function() {
			var clock = sinon.useFakeTimers();

			uploader = new OC.Uploader($dummyUploader, {
				maxChunkSize: 150
			});
			uploader.on('fail', failStub);

			var result = addFiles(uploader, [testFile]);
			var upload = uploader.getUpload(result[0]);

			// Proxy bricht einen Chunk mit 502 ab (HTTP/2: Statustext nur "error")
			result[0].jqXHR.status = 502;
			result[0].response = sinon.stub().returns({jqXHR: result[0].jqXHR, textStatus: 'error', errorThrown: ''});
			result[0].jqXHR.statusText = 'error';
			result[0].uploadedBytes = 300;

			uploader.fileUploadParam.fail.call($dummyUploader[0], {}, result[0]);

			expect(upload.data.stalled).toEqual(true);
			expect(upload.data.retries).toEqual(1);
			expect(failStub.notCalled).toEqual(true);

			var deferred = $.Deferred();
			getFolderContentsStub.returns(deferred.promise());

			// Serverfehler: erste Pause 5 s, nicht 0,5 s
			clock.tick(4000);
			expect(getFolderContentsStub.notCalled).toEqual(true);
			clock.tick(2000);
			expect(getFolderContentsStub.calledOnce).toEqual(true);
			expect(getFolderContentsStub.getCall(0).args[0]).toEqual('uploads/current@user/' + upload.getId());

			deferred.resolve(207, [{name: '0', size: 150}, {name: '150', size: 150}]);
			expect(result[0].uploadedBytes).toEqual(300);
			expect(result[0].submit.calledOnce).toEqual(true);

			clock.restore();
		});

		it('gives a long upload its retries back after progress', function() {
			var clock = sinon.useFakeTimers();

			uploader = new OC.Uploader($dummyUploader, {
				maxChunkSize: 150,
				uploadStallRetries: 1
			});
			uploader.on('fail', failStub);

			var showStub = sinon.stub(OC.Notification, 'show');
			var result = addFiles(uploader, [testFile]);
			var upload = uploader.getUpload(result[0]);
			getFolderContentsStub.returns($.Deferred().promise());
			result[0].jqXHR.status = 503;
			result[0].response = sinon.stub().returns({jqXHR: result[0].jqXHR, textStatus: 'error', errorThrown: ''});

			result[0].uploadedBytes = 300;
			uploader.fileUploadParam.fail.call($dummyUploader[0], {}, result[0]);
			expect(upload.data.retries).toEqual(1);
			upload.data.stalled = false;

			// weitergekommen: der nächste Aussetzer darf wieder fortsetzen
			result[0].uploadedBytes = 3000;
			uploader.fileUploadParam.fail.call($dummyUploader[0], {}, result[0]);
			expect(upload.data.retries).toEqual(1);
			expect(showStub.notCalled).toEqual(true);

			// ohne Fortschritt ist nach dem einen Versuch Schluss: Hinweis mit Status
			upload.data.stalled = false;
			uploader.fileUploadParam.fail.call($dummyUploader[0], {}, result[0]);
			expect(showStub.calledOnce).toEqual(true);
			expect(showStub.getCall(0).args[0]).toContain('HTTP 503');

			showStub.restore();
			clock.restore();
		});

		describe('pause before the next try', function() {
			var clock;
			var showStub;
			var result;
			var upload;

			beforeEach(function() {
				clock = sinon.useFakeTimers();
				showStub = sinon.stub(OC.Notification, 'show');
				uploader = new OC.Uploader($dummyUploader, {maxChunkSize: 150, uploadStallRetries: 100});
				uploader.on('fail', failStub);
				result = addFiles(uploader, [testFile]);
				upload = uploader.getUpload(result[0]);
				result[0].state = function() {
					return 'rejected';
				};
				result[0].response = function() {
					return {jqXHR: result[0].jqXHR, textStatus: 'error', errorThrown: ''};
				};
				getFolderContentsStub.returns($.Deferred().resolve(207, [{name: '0', size: 150}]).promise());
			});
			afterEach(function() {
				showStub.restore();
				clock.restore();
			});

			function failWith(status, uploadedBytes) {
				result[0].jqXHR = {status: status};
				result[0].uploadedBytes = uploadedBytes;
				uploader.fileUploadParam.fail.call($dummyUploader[0], {}, result[0]);
			}

			it('counts as a running upload and is not reported as failed', function() {
				failWith(503, 150);

				expect(upload.isWaitingForRetry).toEqual(true);
				expect(uploader.isProcessing()).toEqual(true);
				expect(_.last(OC._uploadInProgressChecks)()).toEqual(true);
				expect(failStub.notCalled).toEqual(true);

				clock.tick(5000);

				expect(upload.isWaitingForRetry).toEqual(false);
				expect(result[0].submit.calledOnce).toEqual(true);
			});
			it('can be cancelled', function() {
				failWith(503, 150);

				uploader.cancelUploads();

				expect(upload.isWaitingForRetry).toEqual(false);
				expect(result[0].abort.calledOnce).toEqual(true);
				// ohne jqXHR meldet blueimp das Ende selbst
				expect(result[0].jqXHR).not.toBeDefined();
				expect(result[0].textStatus).toEqual('abort');
				clock.tick(60000);
				expect(getFolderContentsStub.notCalled).toEqual(true);
				expect(result[0].submit.notCalled).toEqual(true);
			});
			it('ends if the server keeps rejecting the same chunk', function() {
				for (var i = 1; i <= 5; i++) {
					failWith(503, 150);
					clock.tick(i * 5000);
					expect(result[0].submit.callCount).toEqual(i);
					expect(failStub.notCalled).toEqual(true);
				}

				failWith(503, 150);

				expect(upload.isWaitingForRetry).toEqual(false);
				expect(failStub.calledOnce).toEqual(true);
				expect(showStub.calledOnce).toEqual(true);
				expect(showStub.getCall(0).args[0]).toContain('HTTP 503');
			});
			it('stays patient while the server cannot be reached', function() {
				getFolderContentsStub.returns($.Deferred().reject(0).promise());
				$dummyUploader.data('blueimp-fileupload')._trigger = function(type, e, data) {
					uploader.fileUploadParam.fail.call($dummyUploader[0], e, data);
				};

				failWith(0, 150);
				clock.tick(5 * 60000);

				expect(getFolderContentsStub.callCount).toBeGreaterThan(20);
				expect(upload.isWaitingForRetry).toEqual(true);
				expect(failStub.notCalled).toEqual(true);
				expect(showStub.notCalled).toEqual(true);
			});
			it('is skipped if the browser cannot read the file from the start', function() {
				sinon.stub(upload, 'isReadable').returns($.Deferred().resolve(false).promise());
				$dummyUploader.data('blueimp-fileupload')._trigger = function(type, e, data) {
					uploader.fileUploadParam.fail.call($dummyUploader[0], e, data);
				};

				failWith(0, 0);

				expect(upload.isWaitingForRetry).toEqual(false);
				expect(failStub.calledOnce).toEqual(true);
				expect(showStub.calledOnce).toEqual(true);
				expect(showStub.getCall(0).args[0]).toContain('The browser cannot read it.');
				clock.tick(60000);
				expect(result[0].submit.notCalled).toEqual(true);
			});
		});

		it('does not resume after an insufficient storage error', function() {
			var showStub = sinon.stub(OC.Notification, 'show');
			uploader = new OC.Uploader($dummyUploader, {
				maxChunkSize: 150
			});
			uploader.on('fail', failStub);

			var result = addFiles(uploader, [testFile]);
			var upload = uploader.getUpload(result[0]);
			result[0].jqXHR.status = 507;
			result[0].response = sinon.stub().returns({jqXHR: result[0].jqXHR, textStatus: 'error', errorThrown: ''});
			result[0].uploadedBytes = 300;

			uploader.fileUploadParam.fail.call($dummyUploader[0], {}, result[0]);

			expect(upload.data.retries).toBeFalsy();
			expect(upload.data.stalled).toBeFalsy();
			expect(showStub.calledOnce).toEqual(true);
			expect(showStub.getCall(0).args[0]).toEqual(t('files', 'Not enough free space'));
			showStub.restore();
		});

		it('names the HTTP status and does not escape twice', function() {
			var result = addFiles(uploader, [{name: 'Archive "neu".zip', size: 50, type: 'application/zip'}]);
			var upload = uploader.getUpload(result[0]);
			result[0].response = sinon.stub().returns({
				jqXHR: {status: 504, statusText: 'error'}
			});

			var message = upload.getResponse().message;

			expect(message).toContain('HTTP 504');
			expect(message).toContain('Archive "neu".zip');
			expect(message).not.toContain('&quot;');
		});

		it('keeps the page from reloading while the server assembles the file', function() {
			var result = addFiles(uploader, [testFile]);
			var upload = uploader.getUpload(result[0]);
			var check = _.last(OC._uploadInProgressChecks);
			var assembly = $.Deferred();
			var doneStub = sinon.stub(upload, 'done').returns(assembly.promise());

			// alle Chunks sind oben, der MOVE läuft noch
			$dummyUploader.trigger('fileuploaddone', result[0]);
			expect(doneStub.calledOnce).toEqual(true);
			expect(uploader.isProcessing()).toEqual(false);
			expect(check()).toEqual(true);

			assembly.resolve(201, {});
			expect(check()).toEqual(false);

			doneStub.restore();
		});

		describe('assembly without an answer from the server', function() {
			_.each([0, 502, 504], function(status) {
				it('does not claim that it failed (' + status + ')', function() {
					var failed = sinon.stub();
					var upload = uploader.getUpload(addFiles(uploader, [testFile])[0]);
					upload.data.isChunked = true;
					var moveStub = sinon.stub(uploader.davClient, 'move').returns($.Deferred().reject(status, {}).promise());
					upload.done().fail(failed);
					moveStub.restore();

					expect(failed.getCall(0).args[0]).toEqual(status);
					expect(failed.getCall(0).args[1].message).toContain('did not report whether "test.txt" was assembled');
				});
			});
		});

		describe('assembly job status', function() {
			var clock;
			var showStub;
			var hideStub;
			var ajaxStub;
			var moveStub;
			var upload;
			var jobStatus;

			beforeEach(function() {
				var result = addFiles(uploader, [testFile]);
				upload = uploader.getUpload(result[0]);
				upload.data.isChunked = true;
				upload.data.isLegacyChunk = false;
				uploader._assemblyStallTimeout = 3000;
				uploader._assemblyGiveUpTimeout = 20000;

				clock = sinon.useFakeTimers();
				showStub = sinon.stub(OC.Notification, 'show').returns($('<div></div>'));
				hideStub = sinon.stub(OC.Notification, 'hide');
				jobStatus = {status: 'started', heartbeat: 1, progress: 0, total: 10};
				ajaxStub = sinon.stub($, 'ajax').callsFake(function() {
					return $.Deferred().resolve(jobStatus).promise();
				});
				moveStub = sinon.stub(uploader.davClient, 'move').returns($.Deferred().resolve(202, {
					xhr: {getResponseHeader: sinon.stub().returns('/remote.php/dav/job-status/current@user/1')}
				}).promise());
			});
			afterEach(function() {
				moveStub.restore();
				ajaxStub.restore();
				hideStub.restore();
				showStub.restore();
				clock.restore();
			});

			it('warns when the server stops reporting, keeps checking and clears the warning', function() {
				var done = sinon.stub();
				var failed = sinon.stub();
				upload.done().then(done, failed);

				clock.tick(2500);
				expect(showStub.notCalled).toEqual(true);

				// länger als 3 s dieselbe Meldung: möglicher Abbruch
				clock.tick(1500);
				expect(showStub.calledOnce).toEqual(true);
				expect(showStub.getCall(0).args[0]).toContain('test.txt');
				var calls = ajaxStub.callCount;
				clock.tick(10000);
				expect(ajaxStub.callCount).toBeGreaterThan(calls);

				// der Server meldet sich wieder: Hinweis weg, Fortschritt übernommen
				jobStatus = {status: 'started', heartbeat: 2, progress: 5, total: 10};
				clock.tick(10000);
				expect(hideStub.calledOnce).toEqual(true);
				expect(uploader._assemblyPercent).toEqual(50);

				jobStatus = {status: 'finished'};
				clock.tick(2000);
				expect(done.calledOnce).toEqual(true);
				expect(failed.notCalled).toEqual(true);
				expect(showStub.calledOnce).toEqual(true);
			});

			it('passes the error code and message of the server on once', function() {
				var failed = sinon.stub();
				jobStatus = {status: 'error', errorCode: 507, errorMessage: 'Kein Platz mehr'};
				upload.done().fail(failed);
				clock.tick(1000);

				expect(failed.calledOnce).toEqual(true);
				expect(failed.getCall(0).args[0]).toEqual(507);
				expect(failed.getCall(0).args[1].message).toContain('Kein Platz mehr');
				expect(failed.getCall(0).args[1].message).toContain('test.txt');
				expect(showStub.notCalled).toEqual(true);
			});

			it('gives up when the server stays silent for too long', function() {
				var failed = sinon.stub();
				upload.done().fail(failed);
				clock.tick(40000);

				expect(failed.calledOnce).toEqual(true);
				expect(failed.getCall(0).args[1].message).toContain('did not report');
				expect(showStub.calledOnce).toEqual(true);
				expect(hideStub.calledOnce).toEqual(true);
			});
		});

		it('stalled progress will set stalled flag after a while', function() {
			var clock = sinon.useFakeTimers();

			uploader = new OC.Uploader($dummyUploader, {
				uploadStallTimeout: 10
			});

			var result = addFiles(uploader, [testFile]);
			var upload = uploader.getUpload(result[0]);

			$dummyUploader.trigger('fileuploadstart', result[0]);

			result[0].uploadedBytes = 300;

			expect(upload.data.stalled).toBeFalsy();

			$dummyUploader.trigger('fileuploadprogressall', {loaded: 300, total: 5000});
			clock.tick(5000);

			expect(upload.data.stalled).toBeFalsy();

			result[0].uploadedBytes = 400; // some progress, no stall

			$dummyUploader.trigger('fileuploadprogressall', {loaded: 400, total: 5000});
			clock.tick(10000);

			expect(upload.data.stalled).toBeFalsy();

			expect(result[0].abort.notCalled).toEqual(true);

			// no progress, stalled
			$dummyUploader.trigger('fileuploadprogressall', {loaded: 400, total: 5000});

			clock.tick(10000);

			expect(upload.data.stalled).toEqual(true);

			expect(result[0].abort.calledOnce).toEqual(true);

			clock.restore();
		});
	});
});
