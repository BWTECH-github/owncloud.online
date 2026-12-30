/**
 * ownCloud
 *
 * @author Bartek Przybylski, Christopher Schäpers, Thomas Tanghus
 * @copyright Copyright (c) 2012 Bartek Przybylski bartek@alefzero.eu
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

/* global alert */

/**
 * this class to ease the usage of jquery dialogs
 * @lends OC.dialogs
 */
var OCdialogs = {
	// dialog button types
	YES_NO_BUTTONS:		70,
	OK_BUTTONS:		71,
	// used to name each dialog
	dialogsCounter: 0,
	/**
	* displays alert dialog
	* @param text content of dialog
	* @param title dialog title
	* @param callback which will be triggered when user presses OK
	* @param modal make the dialog modal
	*/
	alert:function(text, title, callback, modal) {
		this.message(
			text,
			title,
			'alert',
			OCdialogs.OK_BUTTON,
			callback,
			modal
		);
	},
	/**
	* displays info dialog
	* @param text content of dialog
	* @param title dialog title
	* @param callback which will be triggered when user presses OK
	* @param modal make the dialog modal
	*/
	info:function(text, title, callback, modal) {
		this.message(text, title, 'info', OCdialogs.OK_BUTTON, callback, modal);
	},
	/**
	* displays confirmation dialog
	* @param text content of dialog
	* @param title dialog title
	* @param callback which will be triggered when user presses YES or NO
	*        (true or false would be passed to callback respectively);
	*        schließt der Dialog ohne Antwort (Escape, Kreuz), kommt
	*        callback(false, true)
	* @param modal make the dialog modal
	* @param buttonDeclineText overwrite button decline text
	* @param buttonConfirmText overwrite button confirm text
	*
	* Die beiden letzten Angaben sind neu und bewusst genauso benannt wie in
	* prompt(), das sie seit je kennt.
	*
	* Warum: "Nein"/"Ja" beantwortet eine FRAGE. Die Rueckfragen der
	* Oberflaeche sind aber meist keine - sie kuendigen eine Handlung an
	* ("Link entfernen"). Wer dort "Ja" liest, muss aus dem Titel erraten,
	* wozu er zustimmt; im Bestaetigungsdialog des Link-Entfernens hiess der
	* ausloesende Knopf "Entfernen", der Text sprach von "loeschen" und die
	* Knoepfe hiessen "Nein"/"Ja" - drei Woerter fuer eine Sache. Wo ein
	* Aufrufer die Handlung benennen kann, soll sie auf dem Knopf stehen
	* (WCAG 3.2.4, gleiche Bezeichnung fuer gleiche Funktion).
	*
	* Ohne die beiden Angaben bleibt alles wie bisher - kein Aufrufer muss
	* angefasst werden.
	*/
	confirm:function(text, title, callback, modal, buttonDeclineText, buttonConfirmText) {
		if (buttonDeclineText || buttonConfirmText) {
			// Eigene Knopfliste statt YES_NO_BUTTONS. Das 'this' im Klick ist
			// der Inhaltsknoten des Dialogs (siehe jquery.ocdialog: die
			// Rueckrufe werden auf self.element[0] angewandt) - darueber
			// schliesst sich der Dialog, ohne dass hier eine Kennung
			// mitgefuehrt werden muss.
			return this.message(
				text,
				title,
				'notice',
				[
					{
						text: buttonDeclineText ? buttonDeclineText : t('core', 'No'),
						click: function () {
							if (callback !== undefined) {
								callback(false);
							}
							$(this).ocdialog('close');
						}
					},
					{
						text: buttonConfirmText ? buttonConfirmText : t('core', 'Yes'),
						click: function () {
							if (callback !== undefined) {
								callback(true);
							}
							$(this).ocdialog('close');
						},
						defaultButton: true
					}
				],
				// Die Antworten stecken schon in den Knöpfen; message()
				// ruft ihn nur noch, wenn der Dialog ohne Antwort schließt.
				callback,
				modal
			);
		}
		return this.message(
			text,
			title,
			'notice',
			OCdialogs.YES_NO_BUTTONS,
			callback,
			modal
		);
	},
	/**
	 * displays prompt dialog
	 * @param text content of dialog
	 * @param title dialog title
	 * @param callback which will be triggered when user presses YES or NO
	 *        (true or false would be passed to callback respectively)
	 * @param modal make the dialog modal
	 * @param name name of the input field
	 * @param password whether the input should be a password input
	 * @param buttonDeclineText overwrite button decline text
	 * @param buttonConfirmText overwrite button confirm text
	 */
	prompt: function (text, title, callback, modal, name, password, buttonDeclineText, buttonConfirmText) {
		return $.when(this._getMessageTemplate()).then(function ($tmpl) {
			var dialogName = 'oc-dialog-' + OCdialogs.dialogsCounter + '-content';
			var dialogId = '#' + dialogName;
			var $dlg = $tmpl.octemplate({
				dialog_name: dialogName,
				title      : title,
				message    : text,
				type       : 'notice'
			});
			var input = $('<input/>');
			input.attr('type', password ? 'password' : 'text').attr('id', dialogName + '-input');
			var label = $('<label/>').attr('for', dialogName + '-input').text(name + ': ');
			$dlg.append(label);
			$dlg.append(input);
			if (modal === undefined) {
				modal = false;
			}
			$('body').append($dlg);
			var buttonlist = [{
					text : buttonDeclineText ? buttonDeclineText : t('core', 'No'),
					click: function () {
						if (callback !== undefined) {
							callback(false, input.val());
						}
						$(dialogId).ocdialog('close');
					}
				}, {
					text         : buttonConfirmText ? buttonConfirmText : t('core', 'Yes'),
					click        : function () {
						if (callback !== undefined) {
							callback(true, input.val());
						}
						$(dialogId).ocdialog('close');
					},
					defaultButton: true
				}
			];

			$(dialogId).ocdialog({
				closeOnEscape: true,
				modal        : modal,
				buttons      : buttonlist,
				// Der Dialog wird beim Schliessen auch abgebaut.
				//
				// close() des Widgets versteckt den Rahmen nur ($dialog.hide()),
				// und dieser Knoten hier ist ein Wegwerfstueck: prompt() haengt
				// ihn selbst an <body>. Ohne diesen Rueckruf blieb nach jeder
				// Rueckfrage ein unsichtbarer .oc-dialog mit altem Text und
				// alten Knoepfen liegen; nach drei Runden lagen drei da.
				// document.querySelector('.oc-dialog') traf danach den
				// AELTESTEN, nicht den offenen - eine Falle fuer jede spaetere
				// Automatisierung und fuer Vorleseprogramme, die die Reste
				// mitlesen. Dieselbe Zeile steht seit je im Dateiwaehler und im
				// "Datei existiert bereits"-Dialog.
				close        : function () {
					var $eigen = $(this);
					// Eine Runde spaeter: close() des Widgets arbeitet nach
					// dem Rueckruf noch mit seinem Rahmen weiter (verstecken,
					// Fokus zuruecklegen). Wer hier sofort abbaut, zieht ihm
					// den Boden weg.
					window.setTimeout(function () {
						try {
							$eigen.ocdialog('destroy');
						} catch (e) {}
						$eigen.remove();
					}, 0);
				}
			});
			// Eine Eingabe-Rückfrage fragt nach der Eingabe: der Fokus gehört
			// ins Feld. Der Rahmen setzt ihn auf den vorgemerkten Knopf - und
			// den sperrt mancher Aufrufer, bis etwas eingetragen ist ("Server
			// wechseln" auf der Linkseite, apps/files_sharing/js/public.js).
			// Der Fokus fiel dann auf <body>, wer mit der Tastatur kam, stand
			// außerhalb des Dialogs.
			input.trigger('focus');
			OCdialogs.dialogsCounter++;
		});
	},
	/**
	 * show a file picker to pick a file from
	 * @param title dialog title
	 * @param callback which will be triggered when user presses Choose
	 * @param multiselect whether it should be possible to select multiple files
	 * @param mimetypeFilter mimetype to filter by - directories will always be included
	 * @param modal make the dialog modal
	 * @param {Object} [options] weitere Einstellungen
	 * @param {Array} [options.buttons] Knöpfe der Leiste, je {text, value,
	 * defaultButton}; der Rückruf bekommt den value des gedrückten Knopfs als
	 * zweites Argument: callback(datapath, value). Ohne Angabe gibt es wie
	 * bisher genau einen Knopf "Choose" (value undefined).
	 * @param {String} [options.startDir] Ordner, in dem der Dialog öffnet
	 * ('' oder '/' = Wurzel)
	*/
	filepicker:function(title, callback, multiselect, mimetypeFilter, modal, options) {
		var self = this;
		options = options || {};
		// avoid opening the picker twice
		if (this.filepicker.loading) {
			return;
		}
		this.filepicker.loading = true;
		$.when(this._getFilePickerTemplate()).then(function($tmpl) {
			self.filepicker.loading = false;
			var dialogName = 'oc-dialog-filepicker-content';
			if(self.$filePicker) {
				self.$filePicker.ocdialog('close');
			}
			self.$filePicker = $tmpl.octemplate({
				dialog_name: dialogName,
				title: title
			}).data('path', '').data('multiselect', multiselect).data('mimetype', mimetypeFilter);

			if (modal === undefined) {
				modal = false;
			}
			if (multiselect === undefined) {
				multiselect = false;
			}
			if (mimetypeFilter === undefined) {
				mimetypeFilter = '';
			}

			$('body').append(self.$filePicker);

			// Startordner: intern ohne Schluss-Schrägstrich, die Wurzel ist ''.
			var startDir = String(options.startDir || '').replace(/\/+$/, '');
			if (startDir && startDir.charAt(0) !== '/') {
				startDir = '/' + startDir;
			}

			self.$filePicker.ready(function() {
				self.$filelist = self.$filePicker.find('.filelist');
				self.$dirTree = self.$filePicker.find('.dirtree');
				// Die Baumkrumen sind Knöpfe (_fillSlug), nur die aktuelle Stufe
				// ist ein span - deshalb reicht 'button' als Auswahl.
				self.$dirTree.on('click', 'button', self, self._handleTreeListSelect);
				self.$filelist.on('click', 'li', function(event) {
					self._handlePickerClick(event, $(this));
				});
				// Tastatur: Enter und Leertaste tun auf einem Eintrag oder einer
				// Baumkrume dasselbe wie der Klick (die Einträge tragen
				// tabindex="0"). Enter darf dabei nicht weiter zum Dokument:
				// dort löst der Dialograhmen (jquery.ocdialog.js) auf Enter den
				// vorgemerkten Knopf aus - der Ordnerwechsel würde sofort zum
				// Verschieben (gemessen: Enter auf der Baum-Wurzel schloss den
				// Dialog und verschob).
				var istAuswahlTaste = function(event) {
					return event.key === 'Enter' || event.key === ' ' || event.keyCode === 13 || event.keyCode === 32;
				};
				self.$filelist.on('keydown', 'li', function(event) {
					if (istAuswahlTaste(event)) {
						event.preventDefault();
						event.stopPropagation();
						self._handlePickerClick(event, $(this));
						return;
					}
					// Die Liste ist eine listbox: Pfeiltasten, Pos1 und Ende bewegen den
					// Fokus, Tab verlaesst sie (wandernder tabindex, WCAG 4.1.2).
					// Sprachausgaben schalten dort in den Fokusmodus und erwarten das.
					var $eintraege = self.$filelist.find('li[tabindex]');
					var i = $eintraege.index(this);
					var $ziel = null;
					if (event.key === 'ArrowDown') {
						$ziel = $eintraege.eq(Math.min(i + 1, $eintraege.length - 1));
					} else if (event.key === 'ArrowUp') {
						$ziel = $eintraege.eq(Math.max(i - 1, 0));
					} else if (event.key === 'Home') {
						$ziel = $eintraege.first();
					} else if (event.key === 'End') {
						$ziel = $eintraege.last();
					}
					if ($ziel && $ziel.length) {
						event.preventDefault();
						$ziel.focus();
					}
				});
				// Nur der zuletzt fokussierte Eintrag steht im Tab-Weg
				self.$filelist.on('focus', 'li[tabindex]', function() {
					self.$filelist.find('li[tabindex]').attr('tabindex', '-1');
					$(this).attr('tabindex', '0');
				});
				// Nur Enter: die Leertaste löst auf einem echten Knopf den Klick
				// von selbst aus (beim Loslassen), ein zweiter Handler würde den
				// Ordner doppelt laden.
				self.$dirTree.on('keydown', 'button', self, function(event) {
					if (event.key === 'Enter' || event.keyCode === 13) {
						event.preventDefault();
						event.stopPropagation();
						self._handleTreeListSelect(event);
					}
				});
				self._fillFilePicker(startDir);
			});

			// build buttons
			var functionToCall = function(value) {
				if (callback !== undefined) {
					var datapath;
					if (multiselect === true) {
						datapath = [];
						self.$filelist.find('.filepicker_element_selected .filename').each(function(index, element) {
							datapath.push(self.$filePicker.data('path') + '/' + $(element).text());
						});
					} else {
						datapath = self.$filePicker.data('path');
						datapath += '/' + self.$filelist.find('.filepicker_element_selected .filename').text();
					}
					callback(datapath, value);
					self.$filePicker.ocdialog('close');
				}
			};
			var knoepfe = options.buttons;
			if (!_.isArray(knoepfe) || !knoepfe.length) {
				knoepfe = [{
					text: t('core', 'Choose'),
					value: undefined,
					defaultButton: true
				}];
			}
			var buttonlist = _.map(knoepfe, function(knopf) {
				return {
					text: knopf.text,
					defaultButton: !!knopf.defaultButton,
					click: function() {
						functionToCall(knopf.value);
					}
				};
			});

			self.$filePicker.ocdialog({
				closeOnEscape: true,
				// max-width of 600
				width: Math.min((4/5)*$(document).width(), 600),
				height: 420,
				modal: modal,
				buttons: buttonlist,
				close: function() {
					try {
						$(this).ocdialog('destroy').remove();
					} catch(e) {}
					self.$filePicker = null;
				}
			});

			// Alle Knöpfe der Leiste, nicht nur der vorgemerkte: mit mehreren
			// Knöpfen (Verschieben/Kopieren) gälte die Sperre sonst nur für einen.
			var getOcDialog = self.$filePicker.closest('.oc-dialog');
			var buttonEnableDisable = getOcDialog.find('.oc-dialog-buttonrow button');
			if (self.$filePicker.data('mimetype') === "httpd/unix-directory") {
				buttonEnableDisable.prop("disabled", false);
			} else {
				buttonEnableDisable.prop("disabled", true);
			}

			// Anfangsfokus: der Rahmen legt ihn beim Öffnen auf den vorgemerkten
			// Knopf (jquery.ocdialog.js, _init). Bei einer Dateiwahl sperrt ihn
			// die Zeile oben bis zur ersten Wahl - der Fokus fiel damit auf
			// <body> (gemessen bei „Neues PDF-Formular erstellen“ aus
			// onlyoffice). Escape und die Fokusfalle griffen dann nicht, beide
			// nehmen nur Tasten aus dem Dialog an. Bis die Liste steht, hält der
			// Rahmen selbst den Fokus (tabindex -1); _fillFilePicker legt ihn
			// danach auf den ersten Eintrag.
			if (!$.contains(getOcDialog.get(0), document.activeElement)) {
				getOcDialog.focus();
			}

			if (!OC.Util.hasSVGSupport()) {
				OC.Util.replaceSVG(self.$filePicker.parent());
			}
		})
		.fail(function(status, error) {
			// If the method is called while navigating away
			// from the page, it is probably not needed ;)
			self.filepicker.loading = false;
			if(status !== 0) {
				alert(t('core', 'Error loading file picker template: {error}', {error: error}));
			}
		});
	},
	/**
	 * Displays raw dialog
	 * You better use a wrapper instead ...
	*/
	message:function(content, title, dialogType, buttons, callback, modal, cssClass) {
		return $.when(this._getMessageTemplate()).then(function($tmpl) {
			var dialogName = 'oc-dialog-' + OCdialogs.dialogsCounter + '-content';
			var dialogId = '#' + dialogName;
			var $dlg = $tmpl.octemplate({
				dialog_name: dialogName,
				title: title,
				message: content,
				type: dialogType
			});

			if (modal === undefined) {
				modal = false;
			}

			$('body').append($dlg);
			var buttonlist = [];
			if (_.isArray(buttons)) {
				buttonlist = buttons;
			} else {
				switch (buttons) {
				case OCdialogs.YES_NO_BUTTONS:
					buttonlist = [{
						text: t('core', 'No'),
						click: function(){
							if (callback !== undefined) {
								callback(false);
							}
							$(dialogId).ocdialog('close');
						}
					},
					{
						text: t('core', 'Yes'),
						click: function(){
							if (callback !== undefined) {
								callback(true);
							}
							$(dialogId).ocdialog('close');
						},
						defaultButton: true
					}];
					break;
				case OCdialogs.OK_BUTTON:
					var functionToCall = function() {
						$(dialogId).ocdialog('close');
						if(callback !== undefined) {
							callback();
						}
					};
					buttonlist[0] = {
						text: t('core', 'Ok'),
						click: functionToCall,
						defaultButton: true
					};
					break;
				}
			}

			// Wer einen Knopf drückt, hat geantwortet. Schließt eine Rückfrage
			// OHNE Antwort (Escape, Kreuz), gilt sie als abgelehnt: der Rückruf
			// bekommt false und als zweites Argument true ("ohne Antwort").
			// Vorher kam gar nichts - wer bei "Nein" einen Zustand zurückstellt,
			// blieb inkonsistent stehen (externer Speicher: Schalter aus,
			// Tabelle sichtbar, am Server weiter an). Wer Schließen anders
			// behandeln muss als "Nein", prüft das zweite Argument.
			var beantwortet = false;
			buttonlist = _.map(buttonlist, function (knopf) {
				var klick = knopf.click;
				return _.extend({}, knopf, {
					click: function () {
						beantwortet = true;
						return typeof klick === 'function' ? klick.apply(this, arguments) : undefined;
					}
				});
			});
			var istRueckfrage = buttons === OCdialogs.YES_NO_BUTTONS || _.isArray(buttons);

			$(dialogId).ocdialog({
				closeOnEscape: true,
				modal: modal,
				buttons: buttonlist,
				// Siehe prompt(): der Knoten gehoert diesem Aufruf und wird
				// mit ihm wieder abgeraeumt. Ueber message() laufen alert(),
				// confirm() und confirmDestructive() - also praktisch jede
				// Rueckfrage der Oberflaeche.
				close: function () {
					var $eigen = $(this);
					if (!beantwortet && istRueckfrage && typeof callback === 'function') {
						beantwortet = true;
						callback(false, true);
					}
					window.setTimeout(function () {
						try {
							$eigen.ocdialog('destroy');
						} catch (e) {}
						$eigen.remove();
					}, 0);
				}
			});

			// Die Nachricht beschreibt den Dialog. Ohne das meldeten
			// Sprachausgaben, die Dialogtext nicht selbst vorlesen, nur Titel
			// und fokussierten Knopf ("Ja") - nicht, worauf sich das Ja bezieht.
			// Nur hier, bei message(): die Datei- und Eingabedialoge haben
			// eigenen, langen Inhalt, der keine Beschreibung ist.
			$(dialogId).closest('.oc-dialog').attr('aria-describedby', dialogName);

			if (cssClass != undefined) {
				$(dialogId).addClass(cssClass);
			}

			OCdialogs.dialogsCounter++;
		})
		.fail(function(status, error) {
			// If the method is called while navigating away from
			// the page, we still want to deliver the message.
			if(status === 0) {
				alert(title + ': ' + content);
			} else {
				alert(t('core', 'Error loading message template: {error}', {error: error}));
			}
		});
	},
	_fileexistsshown: false,
	/**
	 * Displays file exists dialog
	 * @param {object} data upload object
	 * @param {object} original file with name, size and mtime
	 * @param {object} replacement file with name, size and mtime
	 * @param {object} controller with onCancel, onSkip, onReplace and onRename methods
	 * @return {Promise} jquery promise that resolves after the dialog template was loaded
	*/
	fileexists:function(data, original, replacement, controller) {
		var self = this;
		var dialogDeferred = new $.Deferred();

		var getCroppedPreview = function(file) {
			var deferred = new $.Deferred();
			// Only process image files.
			var type = file.type && file.type.split('/').shift();
			if (window.FileReader && type === 'image') {
				var reader = new FileReader();
				reader.onload = function (e) {
					var blob = new Blob([e.target.result]);
					window.URL = window.URL || window.webkitURL;
					var originalUrl = window.URL.createObjectURL(blob);
					var image = new Image();
					image.src = originalUrl;
					image.onload = function () {
						var url = crop(image);
						deferred.resolve(url);
					};
				};
				reader.readAsArrayBuffer(file);
			} else {
				deferred.reject();
			}
			return deferred;
		};

		var crop = function(img) {
			var canvas = document.createElement('canvas'),
					targetSize = 96,
					width = img.width,
					height = img.height,
					x, y, size;

			// Calculate the width and height, constraining the proportions
			if (width > height) {
				y = 0;
				x = (width - height) / 2;
			} else {
				y = (height - width) / 2;
				x = 0;
			}
			size = Math.min(width, height);

			// Set canvas size to the cropped area
			canvas.width = size;
			canvas.height = size;
			var ctx = canvas.getContext("2d");
			ctx.drawImage(img, x, y, size, size, 0, 0, size, size);

			// Resize the canvas to match the destination (right size uses 96px)
			resampleHermite(canvas, size, size, targetSize, targetSize);

			return canvas.toDataURL("image/png", 0.7);
		};

		/**
		 * Fast image resize/resample using Hermite filter with JavaScript.
		 *
		 * @author: ViliusL
		 *
		 * @param {*} canvas
		 * @param {number} W
		 * @param {number} H
		 * @param {number} W2
		 * @param {number} H2
		 */
		var resampleHermite = function (canvas, W, H, W2, H2) {
			W2 = Math.round(W2);
			H2 = Math.round(H2);
			var img = canvas.getContext("2d").getImageData(0, 0, W, H);
			var img2 = canvas.getContext("2d").getImageData(0, 0, W2, H2);
			var data = img.data;
			var data2 = img2.data;
			var ratio_w = W / W2;
			var ratio_h = H / H2;
			var ratio_w_half = Math.ceil(ratio_w / 2);
			var ratio_h_half = Math.ceil(ratio_h / 2);

			for (var j = 0; j < H2; j++) {
				for (var i = 0; i < W2; i++) {
					var x2 = (i + j * W2) * 4;
					var weight = 0;
					var weights = 0;
					var weights_alpha = 0;
					var gx_r = 0;
					var gx_g = 0;
					var gx_b = 0;
					var gx_a = 0;
					var center_y = (j + 0.5) * ratio_h;
					for (var yy = Math.floor(j * ratio_h); yy < (j + 1) * ratio_h; yy++) {
						var dy = Math.abs(center_y - (yy + 0.5)) / ratio_h_half;
						var center_x = (i + 0.5) * ratio_w;
						var w0 = dy * dy; //pre-calc part of w
						for (var xx = Math.floor(i * ratio_w); xx < (i + 1) * ratio_w; xx++) {
							var dx = Math.abs(center_x - (xx + 0.5)) / ratio_w_half;
							var w = Math.sqrt(w0 + dx * dx);
							if (w >= -1 && w <= 1) {
								//hermite filter
								weight = 2 * w * w * w - 3 * w * w + 1;
								if (weight > 0) {
									dx = 4 * (xx + yy * W);
									//alpha
									gx_a += weight * data[dx + 3];
									weights_alpha += weight;
									//colors
									if (data[dx + 3] < 255)
										weight = weight * data[dx + 3] / 250;
									gx_r += weight * data[dx];
									gx_g += weight * data[dx + 1];
									gx_b += weight * data[dx + 2];
									weights += weight;
								}
							}
						}
					}
					data2[x2] = gx_r / weights;
					data2[x2 + 1] = gx_g / weights;
					data2[x2 + 2] = gx_b / weights;
					data2[x2 + 3] = gx_a / weights_alpha;
				}
			}
			canvas.getContext("2d").clearRect(0, 0, Math.max(W, W2), Math.max(H, H2));
			canvas.width = W2;
			canvas.height = H2;
			canvas.getContext("2d").putImageData(img2, 0, 0);
		};

		var addConflict = function($conflicts, original, replacement) {

			var $conflict = $conflicts.find('.template').clone().removeClass('template').addClass('conflict');
			var $originalDiv = $conflict.find('.original');
			var $replacementDiv = $conflict.find('.replacement');

			$conflict.data('data',data);

			$conflict.find('.filename').text(original.name);
			$originalDiv.find('.size').text(humanFileSize(original.size));
			$originalDiv.find('.mtime').text(formatDate(original.mtime));
			// ie sucks
			if (replacement.size && replacement.lastModifiedDate) {
				$replacementDiv.find('.size').text(humanFileSize(replacement.size));
				$replacementDiv.find('.mtime').text(formatDate(replacement.lastModifiedDate));
			}
			var path = original.directory + '/' +original.name;

			// Vorschau über die Liste des Uploaders. Das globale FileList taugt
			// dafür nicht: auf Start ist es der FileList-Konstruktor des
			// Browsers, nach einem Ansichtswechsel null - der Dialog brach dann
			// mit "lazyLoadPreview is not a function" ab und erschien nie.
			var liste = controller && controller.fileList;
			if (liste && typeof liste.lazyLoadPreview === 'function') {
				liste.lazyLoadPreview({
					path: path,
					mime: original.mimetype,
					etag: original.etag,
					callback: function(url) {
						$originalDiv.find('.icon').css('background-image', 'url("' + url + '")');
					}
				});
			} else {
				$originalDiv.find('.icon').css('background-image',
					'url("' + OC.MimeType.getIconUrl(original.mimetype) + '")');
			}

			getCroppedPreview(replacement).then(
				function(path){
					$replacementDiv.find('.icon').css('background-image','url(' + path + ')');
				}, function(){
					path = OC.MimeType.getIconUrl(replacement.type);
					$replacementDiv.find('.icon').css('background-image','url(' + path + ')');
				}
			);
			// connect checkboxes with labels
			var checkboxId = $conflicts.find('.conflict').length;
			$originalDiv.find('input:checkbox').attr('id', 'checkbox_original_'+checkboxId);
			$replacementDiv.find('input:checkbox').attr('id', 'checkbox_replacement_'+checkboxId);
			$originalDiv.find('label')
				.attr('for', 'checkbox_original_'+checkboxId)
				.children('.conflict-name')
				.text(t('core', 'Already existing file {name}', {name: original.name}, undefined, {escape: false}));
			$replacementDiv.find('label')
				.attr('for', 'checkbox_replacement_'+checkboxId)
				.children('.conflict-name')
				.text(t('core', 'New file {name}', {name: original.name}, undefined, {escape: false}));

			$conflicts.append($conflict);

			//set more recent mtime bold
			// ie sucks
			if (replacement.lastModifiedDate && replacement.lastModifiedDate.getTime() > original.mtime) {
				$replacementDiv.find('.mtime').css('font-weight', 'bold');
			} else if (replacement.lastModifiedDate && replacement.lastModifiedDate.getTime() < original.mtime) {
				$originalDiv.find('.mtime').css('font-weight', 'bold');
			} else {
				//TODO add to same mtime collection?
			}

			// set bigger size bold
			if (replacement.size && replacement.size > original.size) {
				$replacementDiv.find('.size').css('font-weight', 'bold');
			} else if (replacement.size && replacement.size < original.size) {
				$originalDiv.find('.size').css('font-weight', 'bold');
			} else {
				//TODO add to same size collection?
			}

			//TODO show skip action for files with same size and mtime in bottom row

			// always keep readonly files

			if (original.status === 'readonly') {
				$originalDiv
					.addClass('readonly')
					.find('input[type="checkbox"]')
						.prop('checked', true)
						.prop('disabled', true);
				$originalDiv.find('.message')
					.text(t('core','read-only'))
			}
		};
		//var selection = controller.getSelection(data.originalFiles);
		//if (selection.defaultAction) {
		//	controller[selection.defaultAction](data);
		//} else {
		var dialogName = 'oc-dialog-fileexists-content';
		var dialogId = '#' + dialogName;
		if (this._fileexistsshown) {
			// add conflict

			var $conflicts = $(dialogId+ ' .conflicts');
			addConflict($conflicts, original, replacement);
			// Ab dem zweiten Konflikt bekommen die Spaltenkoepfe ihre
			// Kaestchen (siehe einzelkonfliktAnpassen weiter unten).
			var nachfuehren = $(dialogId).data('oco-nachfuehren');
			if (nachfuehren) {
				nachfuehren();
			}

			var count = $(dialogId+ ' .conflict').length;
			var title = n('core',
							'{count} file conflict',
							'{count} file conflicts',
							count,
							{count:count}
						);
			$(dialogId).parent().children('.oc-dialog-title').text(title);

			//recalculate dimensions
			$(window).trigger('resize');
			dialogDeferred.resolve();
		} else {
			//create dialog
			this._fileexistsshown = true;
			$.when(this._getFileExistsTemplate()).then(function($tmpl) {
				var title = t('core','One file conflict');
				var $dlg = $tmpl.octemplate({
					dialog_name: dialogName,
					title: title,
					type: 'fileexists',

					allnewfiles: t('core','New Files'),
					allexistingfiles: t('core','Already existing files'),

					why: t('core','Which files do you want to keep?'),
					what: t('core','If you select both versions, the copied file will have a number added to its name.')
				});
				$('body').append($dlg);

				if (original && replacement) {
					var $conflicts = $dlg.find('.conflicts');
					addConflict($conflicts, original, replacement);
				}

				// Ein einzelner Konflikt braucht keine Spaltenkaestchen. "Alle
				// auswaehlen" ist erst ab zwei Dateien eine eigene Handlung.
				// Bei einer Datei stand neben dem Kaestchen der Zeile ein
				// zweites im Spaltenkopf, das dasselbe meinte, und nach einem
				// Klick auf das eine erschien "(Alle ausgewaehlt)" - fuer den
				// Tester eine Aussage ueber beide Fassungen der Datei, nicht
				// ueber alle Dateien der Spalte (OP-249, Punkt 7). Die
				// Beschriftungen bleiben als Spaltenkoepfe stehen; das Feld
				// dahinter ist versteckt UND gesperrt, damit ein Klick auf den
				// Kopf nichts Unsichtbares umschaltet. Kommt waehrend der
				// Anzeige ein zweiter Konflikt dazu (_fileexistsshown, oben),
				// erscheinen die Kaestchen wieder.
				//
				// Angepasst wird VOR dem Oeffnen: ocdialog setzt den Anfangsfokus
				// auf das erste bedienbare Element. Das war das Kopfkaestchen,
				// das gleich danach versteckt und gesperrt wurde - der Fokus fiel
				// auf body, und Escape wirkte erst nach einem Tab in den Dialog.
				// So landet er im Kaestchen der neuen Datei.
				var $kopfKaestchen = $(dialogId).find('.allnewfiles, .allexistingfiles');
				var einzelkonfliktAnpassen = function() {
					var einzeln = $(dialogId + ' .conflict').length < 2;
					$(dialogId).toggleClass('oco-einzelkonflikt', einzeln);
					$kopfKaestchen.prop('disabled', einzeln).prop('hidden', einzeln);
				};
				einzelkonfliktAnpassen();

				// Ob ueber einen der beiden Knoepfe entschieden wurde. Schliesst
				// der Dialog ohne Entscheidung (Escape), gilt das als Abbrechen -
				// sonst blieb die Datei im Upload-Feld dauerhaft auf "Wartet".
				var entschieden = false;
				// Mit allen Konfliktzeilen, nicht nur der ersten: jede steht fuer
				// einen Upload, der nie abgeschickt wurde und beendet werden muss.
				var abbrechen = function() {
					if (typeof controller.onCancel !== 'undefined') {
						controller.onCancel(data, $(dialogId + ' .conflict'));
					}
				};
				var buttonlist = [{
						text: t('core', 'Cancel'),
						classes: 'cancel',
						click: function(){
							entschieden = true;
							abbrechen();
							$(dialogId).ocdialog('close');
						}
					},
					{
						text: t('core', 'Continue'),
						classes: 'continue',
						click: function(){
							entschieden = true;
							if ( typeof controller.onContinue !== 'undefined') {
								controller.onContinue($(dialogId + ' .conflict'));
							}
							$(dialogId).ocdialog('close');
						}
					}];

				$(dialogId).ocdialog({
					width: 500,
					closeOnEscape: true,
					modal: true,
					buttons: buttonlist,
					closeButton: null,
					close: function() {
							self._fileexistsshown = false;
							if (!entschieden) {
								abbrechen();
							}
							$(this).ocdialog('destroy').remove();
						}
				});

				$(dialogId).css('height','auto');

				var $primaryButton = $dlg.closest('.oc-dialog').find('button.continue');
				$primaryButton.prop('disabled', true);

				function updatePrimaryButton() {
					var checkedCount = $dlg.find('.conflicts .checkbox:checked').length;
					$primaryButton.prop('disabled', checkedCount === 0);
				}

				// Kaestchen und Zusatz des Spaltenkopfs aus den Zeilen
				// ableiten. "(Alle ausgewaehlt)" bzw. "(n ausgewaehlt)" gibt es
				// nur ab zwei Konflikten - bei einem gibt es kein "alle".
				var kopfNachfuehren = function(spalte, $kopf) {
					var $alle = $(dialogId).find('.conflict .' + spalte + ' input[type="checkbox"]');
					var gesamt = $alle.length;
					var count = $alle.filter(':checked').length;
					var $count = $kopf.next('label').find('.count');
					$kopf.prop('checked', gesamt > 0 && count === gesamt);
					if (gesamt < 2 || count === 0) {
						$count.text('');
					} else if (count === gesamt) {
						$count.text(t('core', '(all selected)'));
					} else {
						$count.text(t('core', '({count} selected)', {count: count}));
					}
				};
				var alleKoepfeNachfuehren = function() {
					kopfNachfuehren('replacement', $(dialogId).find('.allnewfiles'));
					kopfNachfuehren('original', $(dialogId).find('.allexistingfiles'));
					updatePrimaryButton();
				};
				$(dialogId).data('oco-nachfuehren', function() {
					einzelkonfliktAnpassen();
					alleKoepfeNachfuehren();
				});

				//add checkbox toggling actions
				$(dialogId).find('.allnewfiles').on('click', function() {
					var $checkboxes = $(dialogId).find('.conflict .replacement input[type="checkbox"]');
					$checkboxes.prop('checked', $(this).prop('checked'));
				});
				$(dialogId).find('.allexistingfiles').on('click', function() {
					var $checkboxes = $(dialogId).find('.conflict .original:not(.readonly) input[type="checkbox"]');
					$checkboxes.prop('checked', $(this).prop('checked'));
				});
				$(dialogId).find('.conflicts').on('click', '.replacement,.original:not(.readonly)', function(e) {
					if ($(e.target).closest('label,input[type="checkbox"]').length) {
						return;
					}
					var $checkbox = $(this).find('input[type="checkbox"]');
					$checkbox.prop('checked', !$checkbox.prop('checked'));
				});

				//update counters
				$(dialogId).on('click', '.replacement,.original,.allnewfiles,.allexistingfiles', alleKoepfeNachfuehren);

				dialogDeferred.resolve();
			})
			.fail(function() {
				dialogDeferred.reject();
				alert(t('core', 'Error loading file exists template'));
			});
		}
		//}
		return dialogDeferred.promise();
	},
	_getFilePickerTemplate: function() {
		var defer = $.Deferred();
		if(!this.$filePickerTemplate) {
			var self = this;
			$.get(OC.filePath('core', 'templates', 'filepicker.html'), function(tmpl) {
				self.$filePickerTemplate = $(tmpl);
				self.$listTmpl = self.$filePickerTemplate.find('.filelist li:first-child').detach();
				defer.resolve(self.$filePickerTemplate);
			})
			.fail(function(jqXHR, textStatus, errorThrown) {
				defer.reject(jqXHR.status, errorThrown);
			});
		} else {
			defer.resolve(this.$filePickerTemplate);
		}
		return defer.promise();
	},
	_getMessageTemplate: function() {
		var defer = $.Deferred();
		if(!this.$messageTemplate) {
			var self = this;
			$.get(OC.filePath('core', 'templates', 'message.html'), function(tmpl) {
				self.$messageTemplate = $(tmpl);
				defer.resolve(self.$messageTemplate);
			})
			.fail(function(jqXHR, textStatus, errorThrown) {
				defer.reject(jqXHR.status, errorThrown);
			});
		} else {
			defer.resolve(this.$messageTemplate);
		}
		return defer.promise();
	},
	_getFileExistsTemplate: function () {
		var defer = $.Deferred();
		if (!this.$fileexistsTemplate) {
			var self = this;
			$.get(OC.filePath('files', 'templates', 'fileexists.html'), function (tmpl) {
				self.$fileexistsTemplate = $(tmpl);
				defer.resolve(self.$fileexistsTemplate);
			})
			.fail(function () {
				defer.reject();
			});
		} else {
			defer.resolve(this.$fileexistsTemplate);
		}
		return defer.promise();
	},
	_getFileList: function(dir, mimeType) {
		if (typeof(mimeType) === "string") {
			mimeType = [mimeType];
		}

		return $.getJSON(
			OC.filePath('files', 'ajax', 'list.php'),
			{
				dir: dir,
				mimetypes: JSON.stringify(mimeType)
			}
		);
	},

	/**
	 * fills the filepicker with files
	*/
	_fillFilePicker:function(dir) {
		var dirs = [];
		var others = [];
		var self = this;
		// Lag der Fokus auf einem Eintrag oder einer Baumkrume, verliert ihn
		// die Tastatur beim Neuaufbau (beide werden ausgetauscht). Dann wird er
		// nach dem Füllen auf den ersten Eintrag des neuen Ordners gesetzt.
		var fokusWeg = this.$filePicker.length
			&& document.activeElement
			&& $.contains(this.$filePicker.get(0), document.activeElement);
		this.$filelist.empty().addClass('icon-loading');
		this.$filePicker.data('path', dir);
		var gescheitert = function() {
			// Die Pfadleiste zeigt den Ordner trotzdem, von dort geht es zurück.
			self._fillSlug();
			self.$filelist.removeClass('icon-loading')
				.append($('<li class="filepicker-leer" role="alert"></li>').text(t('core', 'Loading failed')));
		};
		$.when(this._getFileList(dir, this.$filePicker.data('mimetype'))).then(function(response) {
			if (!response || !response.data || !response.data.files) {
				gescheitert();
				return;
			}

			$.each(response.data.files, function(index, file) {
				if (file.type === 'dir') {
					dirs.push(file);
				} else {
					others.push(file);
				}
			});

			self._fillSlug();
			var sorted = dirs.concat(others);

			$.each(sorted, function(idx, entry) {
				entry.icon = OC.MimeType.getIconUrl(entry.mimetype);
				var $li = self.$listTmpl.octemplate({
					type: entry.type,
					dir: dir,
					filename: entry.name,
					date: OC.Util.relativeModifiedDate(entry.mtime)
				});
				if (entry.type === 'file') {
					var urlSpec = {
						file: dir + '/' + entry.name,
						x: 32,
						y: 32,
						forceIcon: 0,
						preview: 1,
					};

					var previewURL = OC.linkToRemoteBase('dav') + '/files/' + OC.getCurrentUser().uid + dir + '/' + entry.name + '?' + $.param(urlSpec);
					$li.find('img').attr('src', previewURL);
				}
				else {
					$li.find('img').attr('src', OC.Util.replaceSVGIcon(entry.icon));
				}
				self.$filelist.append($li);
			});
			// Wandernder tabindex: nur der erste Eintrag im Tab-Weg, die
			// uebrigen per Pfeiltaste (keydown oben)
			self.$filelist.find('li[tabindex]').attr('tabindex', '-1').first().attr('tabindex', '0');

			// Ein Ordner ohne Eintraege blieb eine leere weisse Flaeche - wer
			// aus einem Unterordner ohne Unterordner verschieben wollte, sah
			// nicht, dass der Weg ueber die Pfadleiste darueber fuehrt. Der
			// Hinweis ist kein Eintrag: ohne data-type ignoriert ihn
			// _handlePickerClick.
			if (!sorted.length) {
				var nurOrdner = self.$filePicker.data('mimetype') === 'httpd/unix-directory';
				self.$filelist.append($('<li class="filepicker-leer"></li>').text(nurOrdner
					? t('core', 'No subfolders here - pick a folder from the path above.')
					: t('core', 'This folder is empty')));
			}

			self.$filelist.removeClass('icon-loading');
			if (!OC.Util.hasSVGSupport()) {
				OC.Util.replaceSVG(self.$filePicker.find('.dirtree'));
			}
			// Hält der Rahmen den Fokus noch vom Öffnen (filepicker), gehört er
			// jetzt ebenfalls auf den ersten Eintrag.
			var rahmen = self.$filePicker && self.$filePicker.closest('.oc-dialog').get(0);
			var aufRahmen = !!rahmen && document.activeElement === rahmen;
			if ((fokusWeg || aufRahmen) && self.$filePicker
				&& !$.contains(self.$filePicker.get(0), document.activeElement)) {
				// Nur echte Einträge: der Hinweis im leeren Ordner ist keiner
				// und nimmt keinen Fokus an.
				var $weiter = self.$filelist.find('li[tabindex]').first();
				if (!$weiter.length) {
					// Leerer Ordner: zurück auf die letzte anklickbare Baumkrume.
					$weiter = self.$dirTree.find('button').last();
				}
				$weiter.focus();
			}
		}, gescheitert);
	},
	/**
	 * fills the tree list with directories
	 *
	 * Jede Stufe, die man anwählen kann, ist ein Knopf - damit die Tastatur
	 * sie erreicht (gemessen: als span waren die Krumen nur mit der Maus zu
	 * bedienen). Die aktuelle Stufe ist keine Aktion und bleibt ein span.
	*/
	_fillSlug: function() {
		this.$dirTree.empty();
		var self = this;
		var path = this.$filePicker.data('path');
		var $knopf = $('<button type="button" data-dir="{dir}">{name}</button>');
		var $aktuell = $('<span data-dir="{dir}" aria-current="location">{name}</span>');
		if(path) {
			var paths = path.split('/');
			$.each(paths, function(index, dir) {
				dir = paths.pop();
				if(dir === '') {
					return false;
				}
				// Der erste Durchlauf ist die tiefste Stufe = der Ordner, in
				// dem der Dialog gerade steht.
				self.$dirTree.prepend((index === 0 ? $aktuell : $knopf).octemplate({
					dir: paths.join('/') + '/' + dir,
					name: dir
				}));
			});
		}
		// Die Wurzel: Symbol UND Name - dieselben Worte wie die Krume der
		// Kopfleiste. Vorher stand hier nur ein 16-Pixel-Haus bei halber
		// Deckkraft mit fuenf geschuetzten Leerzeichen als Text; aus einem
		// Unterordner ohne Unterordner sah der Dialog damit wie eine
		// Sackgasse aus (Nutzerbefund 08.09.: "keine Moeglichkeit, ins
		// Hauptverzeichnis zurueckzuverschieben").
		(path ? $knopf : $aktuell).octemplate({
			dir: '',
			name: t('core', 'All files')
		}).addClass('home svg').prependTo(this.$dirTree);
	},
	/**
	 * handle selection made in the tree list
	*/
	_handleTreeListSelect:function(event) {
		// Der Handler ist mit event.data = OC.dialogs gebunden; 'this' ist der
		// angeklickte Knopf. Vorher stand hier this.$filePicker - ein TypeError
		// bei jedem Klick auf die Wurzel - und der Vergleich mit dem Tippfehler
		// 'http/unix-directory' traf nie.
		var self = event.data;
		var dir = $(event.currentTarget).data('dir');
		self._fillFilePicker(dir);
		var getOcDialog = self.$filePicker.closest('.oc-dialog');
		var buttonEnableDisable = getOcDialog.find('.oc-dialog-buttonrow button');
		if (self.$filePicker.data('mimetype') === "httpd/unix-directory") {
			buttonEnableDisable.prop("disabled", false);
		} else {
			buttonEnableDisable.prop("disabled", true);
		}
	},
	/**
	 * handle clicks made in the filepicker
	*/
	_handlePickerClick:function(event, $element) {
		var getOcDialog = this.$filePicker.closest('.oc-dialog');
		var buttonEnableDisable = getOcDialog.find('.oc-dialog-buttonrow button');
		if ($element.data('type') === 'file') {
			if (this.$filePicker.data('multiselect') !== true || !event.ctrlKey) {
				this.$filelist.find('.filepicker_element_selected')
					.removeClass('filepicker_element_selected')
					.attr('aria-selected', 'false');
			}
			$element.toggleClass('filepicker_element_selected');
			$element.attr('aria-selected', $element.hasClass('filepicker_element_selected') ? 'true' : 'false');
			buttonEnableDisable.prop("disabled", false);
		} else if ( $element.data('type') === 'dir' ) {
			this._fillFilePicker(this.$filePicker.data('path') + '/' + $element.data('entryname'));
			if (this.$filePicker.data('mimetype') === "httpd/unix-directory") {
				buttonEnableDisable.prop("disabled", false);
			} else {
				buttonEnableDisable.prop("disabled", true);
			}
		}
	}
};
