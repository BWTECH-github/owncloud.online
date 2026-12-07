/*
 * Copyright (c) 2026 BW-Tech GmbH
 *
 * This file is licensed under the Affero General Public License version 3
 * or later.
 *
 * See the COPYING-README file.
 */

/**
 * Laufzeitkorrektur für CVE-2016-10744 in Select2 3.5.4.
 * =======================================================
 *
 * WARUM ES DIESE DATEI GIBT
 *
 * Select2 3.5.4 (core/vendor/select2/select2.js) setzt das Ergebnis der
 * Formatierer ROH in die Auswahlliste. Die drei echten Einfügestellen sind:
 *
 *   select2.js:1123  formatted = opts.formatResult(result, label, query, escapeMarkup);
 *   select2.js:1125  label.html(formatted);                       <-- Sink
 *
 *   select2.js:2650  formatted = this.opts.formatSelection(data, container, escapeMarkup);
 *   select2.js:2653  container.append(formatted);                 <-- Sink (Einfachauswahl)
 *
 *   select2.js:3254  formatted = this.opts.formatSelection(data, choice.find("div"), escapeMarkup);
 *   select2.js:3256  choice.find("div").replaceWith($("<div></div>").html(formatted));
 *                                                                 <-- Sink (Mehrfachauswahl)
 *
 * Entscheidend ist: `escapeMarkup` wird an den Formatierer nur ÜBERGEBEN.
 * Ob er es benutzt, entscheidet allein der Formatierer. `escapeMarkup` ist
 * deshalb das falsche Sieb - es wirkt nur dort, wo die Bibliothek selbst
 * formatiert (markMatch in den eingebauten Formatierern, formatLoadMore,
 * der Platzhalter). Sobald eine Aufrufstelle einen eigenen Formatierer
 * mitbringt, hängt alles an dessen Rückgabewert.
 *
 * Die Entscheidung, das zur Laufzeit zu schließen statt auf Select2 4.x zu
 * heben, steht in
 *   docs/administration/entscheidung-select2-cve-2016-10744.md  ("Weg B").
 *
 * WAS DER WÄCHTER TUT
 *
 * Er legt sich um $.fn.select2, kopiert das mitgegebene Optionsobjekt und
 * umhüllt darin jeden Formatierer. Zusätzlich legt er sich um
 * AbstractSelect2.prototype.prepareOpts (select2.js:921), damit auch eine
 * Instanz geschützt ist, die jemand an der jQuery-Zuordnung vorbei direkt
 * baut. Für die beiden Markup-Formatierer gilt dann:
 *
 *   undefined / null      -> unverändert durchreichen. select2 prüft an
 *                            :1124 und :3255 ausdrücklich darauf und lässt
 *                            den Eintrag dann ganz weg. Genau das nutzt
 *                            core/js/systemtags/systemtagsinputfield.js:336
 *                            für statische Schlagworte.
 *   DOM-Knoten / jQuery   -> durchreichen. Wer einen Baum baut, hat die
 *                            Fremddaten beim Bauen schon entschärft.
 *   OC.SafeMarkup         -> durchreichen (als Zeichenkette). Siehe unten.
 *   alles andere          -> als TEXT behandeln, also escapen.
 *
 * Zeichenketten sind damit grundsätzlich Text. Das ist die Umkehr der
 * bisherigen Lage und der eigentliche Schutz: eine künftige Aufrufstelle
 * oder eine Erweiterung Dritter kann keine Schwachstelle mehr aufreißen,
 * ohne das ausdrücklich zu tun.
 *
 * DIE tagName-FALLE - WARUM HIER KEIN ELEMENTNAME VERGLICHEN WIRD
 *
 * Ein früherer Entwurf hat den Rückgabewert anhand von `tagName`
 * kleingeschrieben gegen eine Liste geprüft. Damit rutschte
 *   <svg><script>...</script></svg>
 * durch: `tagName` ist nur bei HTML-Elementen großgeschrieben. Im
 * SVG- und im MathML-Namensraum ist er namenserhaltend - dort heißt es
 * "script", "foreignObject", "clipPath". Außerdem wechseln <svg>, <math>
 * und <foreignObject> den Parser-Kontext, sodass Markup, das im HTML-Zweig
 * harmlos aussieht, im Fremdnamensraum ausgeführt wird.
 *
 * Konsequenz: dieser Wächter vergleicht NIE einen Elementnamen. Er
 * entscheidet ausschließlich nach TYP (instanceof Node bzw. eine Sammlung,
 * deren sämtliche Einträge Node sind). Ein SVG-Element ist ein Node wie
 * jedes andere, und ein per DOM gebauter Baum ist unabhängig vom
 * Namensraum sicher, weil nichts geparst wird. Wer diese Datei ändert:
 * fang bitte nicht wieder mit Namen an.
 *
 * WAS SONST NOCH ZUGEMACHT WIRD
 *
 * - Sechs weitere format*-Optionen landen über Zeichenkettenverkettung in
 *   results.html(...) (select2.js:1898) bzw. results.append(...), ohne jedes
 *   Sieb: formatSelectionTooBig (:1908), formatInputTooShort (:1915),
 *   formatInputTooLong (:1925), formatSearching (:1933),
 *   formatAjaxError (:1970), formatNoMatches (:1990 und :3361). Drei davon
 *   bekommen die SUCHEINGABE hereingereicht. Dort ist Markup nie legitim,
 *   also wird ihr Ergebnis immer escapt.
 * - `escapeMarkup` wird auf den strengen Standard zurückgesetzt. Sechs
 *   Aufrufstellen im Bestand setzen `escapeMarkup: function(m){return m;}`
 *   ("prevent double markup escape"). Das ist Aberglaube: das Ergebnis der
 *   eigenen Formatierer läuft nie durch escapeMarkup. Wirkung hatte es nur
 *   auf die Pfade, die die Bibliothek selbst formatiert - und die macht es
 *   unsicher: den Platzhalter (:2564, gelesen aus dem data-placeholder-
 *   Attribut) und die eingebauten Formatierer, wenn eine Aufrufstelle keinen
 *   eigenen mitbringt (apps-external/workflow/js/admin-condition.js:389).
 * - Nicht angefasst, weil ungefährlich: `formatMatches` (geht nach
 *   liveRegion.text(), :1143), `formatLoadMore` (läuft als einzige Option
 *   durch escapeMarkup, :2001) sowie formatResultCssClass /
 *   formatSelectionCssClass (landen in addClass, kein HTML-Sink).
 *
 * WAS DER WÄCHTER NICHT TUT
 *
 * Er saniert keine DOM-Knoten. Wer in seinem Formatierer selbst
 * $('<div>').html(fremdDaten) schreibt und das Ergebnis zurückgibt, hat die
 * Lücke bereits im eigenen Code - da ist der Sink nicht mehr select2. Der
 * Wächter verspricht nur: aus einer ZEICHENKETTE wird nie Markup.
 *
 * LADESTELLE
 *
 * lib/private/legacy/template.php, unmittelbar VOR der Zeile, die
 * select2/select2.min registriert. addExternalResource() setzt bei
 * $prepend === true per array_unshift ein - der spätere Aufruf steht also
 * früher in der Ausgabe. Ergebnis: select2.min.js, dann diese Datei.
 * core/js/js.js (mit escapeHTML und dem globalen OC) wird noch später
 * registriert und steht deshalb noch weiter vorn - beides ist hier da.
 *
 * NACH DEM EINBAU PRÜFEN, im laufenden Browser, nicht im Diff:
 *     $.fn.select2.ocGuarded === true
 * und, weil build/minify-assets.sh für core/js einen .min-Zwilling baut und
 * TemplateLayout::preferMinified() den ausliefert: nach jeder Änderung an
 * dieser Datei build/minify-assets.sh laufen lassen (schreibt auch
 * core/asset-stamp, sonst hält der Browser wegen "immutable" an der alten
 * Fassung fest).
 */

/* global Select2 */
(function (window) {
	'use strict';

	var $ = window.jQuery;

	// Ohne jQuery oder ohne select2 gibt es nichts zu umhüllen. Das ist der
	// Normalfall im Karma-Lauf: tests/karma.config.js lädt nur die Einträge
	// aus core/js/core.json, und select2 steht dort nicht drin. Zusätzlich
	// ersetzt core/js/tests/specHelper.js $.fn.select2 in jedem beforeEach
	// durch eine Attrappe. Der Wächter ist im Test also weder geladen noch
	// wirksam - die Spezifikationen sehen weiterhin die rohen Optionen.
	if (!$ || !$.fn || typeof $.fn.select2 !== 'function') {
		return;
	}
	if ($.fn.select2.ocGuarded === true) {
		return;
	}

	var original = $.fn.select2;
	var NodeCtor = window.Node;
	var hasOwn = Object.prototype.hasOwnProperty;

	// Die Marke. Ein Objektliteral, das nur in diesem Gültigkeitsbereich
	// existiert und nirgends hinausgereicht wird. Ein Wert kann sich nur
	// dann als "geprüft" ausgeben, wenn er GENAU dieses Objekt trägt
	// (===, keine Namensgleichheit). Deshalb ist die Marke fälschungssicher,
	// während ein Präfix in der Zeichenkette es nicht wäre: ein Angreifer
	// darf sich einen Schlagwortnamen ausdenken, aber er kann kein Objekt
	// erzeugen, das mit diesem hier identisch ist - schon gar nicht über
	// JSON.parse, das ausschließlich frische Objekte liefert.
	var BRAND = {};

	/**
	 * Definiert eine Eigenschaft möglichst nicht-aufzählbar.
	 * Nicht-aufzählbar, damit die Marke weder in $.extend noch in
	 * JSON.stringify noch in einer for-in-Schleife auftaucht.
	 */
	function define(target, name, value, enumerable) {
		try {
			Object.defineProperty(target, name, {
				value: value,
				enumerable: enumerable === true,
				writable: true,
				configurable: true
			});
		} catch (e) {
			target[name] = value;
		}
	}

	/**
	 * OC.SafeMarkup - der Träger-Typ für geprüftes Markup.
	 *
	 * Nur wer diesen Konstruktor aufruft, kann eine Zeichenkette am Wächter
	 * vorbei roh in die Auswahlliste bringen. Verwendung:
	 *
	 *     formatResult: function (data) {
	 *         return new OC.SafeMarkup(meineVorlage(data));
	 *     }
	 *
	 * Die Zusage, die der Aufrufer damit gibt: in dieser Zeichenkette steckt
	 * kein ungeprüftes Fremdmaterial. Wer das nicht zusagen kann, gibt eine
	 * schlichte Zeichenkette zurück - die wird escapt - oder baut das
	 * Ergebnis per DOM.
	 *
	 * ARRAY-ÄHNLICHKEIT: Eine SafeMarkup-Instanz lässt sich direkt an
	 * $(...) übergeben und ergibt dieselbe jQuery-Menge wie $(zeichenkette).
	 * Das ist kein Schmuck, sondern Pflicht: die Karma-Spezifikationen rufen
	 * opts.formatResult / opts.formatSelection DIREKT auf und schicken das
	 * Ergebnis durch $(...), zum Beispiel
	 *   core/js/tests/specs/systemtags/systemtagsinputfieldSpec.js:59, :250,
	 *   :320, :325, :478.
	 * Damit dabei genau dieselbe Menge herauskommt wie früher, wird
	 * $(getrimmte Zeichenkette) benutzt - jQuery 2.1.4 wirft in seinem
	 * Schnellpfad ohnehin führenden Leerraum weg, ein direktes
	 * $.parseHTML() täte das nicht und lieferte einen zusätzlichen
	 * Textknoten.
	 * Aufgelöst wird erst beim ersten Zugriff auf .length. Im Betrieb
	 * passiert das nie: der Wächter reicht die Zeichenkette weiter, und
	 * select2 parst sie selbst am Sink - genau wie vorher.
	 */
	function SafeMarkup(html) {
		if (!(this instanceof SafeMarkup)) {
			return new SafeMarkup(html);
		}
		var value = String(html);
		define(this, 'html', value, false);
		define(this, '__ocSafeMarkup', BRAND, false);
		defineLazyNodes(this, value);
	}

	SafeMarkup.prototype.toString = function () {
		return this.html;
	};

	/**
	 * Gibt das Markup als jQuery-Menge. Für Tests und für Aufrufer, die
	 * doch einen Baum brauchen.
	 */
	SafeMarkup.prototype.toJQuery = function () {
		var trimmed = $.trim(this.html);
		return trimmed.charAt(0) === '<'
			? $(trimmed)
			: $(window.document.createTextNode(this.html));
	};

	function defineLazyNodes(safe, html) {
		var count = -1;

		function materialize() {
			if (count >= 0) {
				return count;
			}
			var trimmed = $.trim(html);
			var nodes = trimmed.charAt(0) === '<'
				? $.makeArray($(trimmed))
				: [window.document.createTextNode(html)];
			count = nodes.length;
			for (var i = 0; i < count; i++) {
				define(safe, String(i), nodes[i], true);
			}
			return count;
		}

		try {
			Object.defineProperty(safe, 'length', {
				enumerable: false,
				configurable: true,
				// Kein Rückgriff auf safe.length hier drin - das wäre eine
				// Endlosschleife, falls das spätere Überschreiben scheitert.
				get: function () {
					return materialize();
				}
			});
		} catch (e) {
			safe.length = materialize();
		}
	}

	function isSafeMarkup(value) {
		return !!value && typeof value === 'object' && value.__ocSafeMarkup === BRAND;
	}

	// --- Entschärfen ------------------------------------------------------

	var escaper = null;

	function fallbackEscape(value) {
		return String(value).replace(/[&<>"'\/\\]/g, function (match) {
			return {
				'&': '&amp;',
				'<': '&lt;',
				'>': '&gt;',
				'"': '&quot;',
				"'": '&#39;',
				'/': '&#47;',
				'\\': '&#92;'
			}[match];
		});
	}

	/**
	 * Bevorzugt Select2.util.escapeMarkup (select2.js:371-384). Das ist
	 * dieselbe Funktion, die die Bibliothek selbst als Standard einsetzt,
	 * und sie ist strenger als das globale escapeHTML aus core/js/js.js:
	 * sie erfasst zusätzlich "/" und "\".
	 */
	function escapeText(value) {
		if (escaper === null) {
			if (window.Select2 && window.Select2.util
				&& typeof window.Select2.util.escapeMarkup === 'function') {
				escaper = window.Select2.util.escapeMarkup;
			} else if (typeof window.escapeHTML === 'function') {
				escaper = window.escapeHTML;
			} else {
				escaper = fallbackEscape;
			}
		}
		return escaper(String(value));
	}

	function safeEscapeMarkup(markup) {
		return escapeText(markup);
	}

	// --- Typprüfung (NIE nach Elementnamen, siehe Kopfkommentar) ----------

	function isNode(value) {
		if (!value || typeof value !== 'object') {
			return false;
		}
		if (NodeCtor && value instanceof NodeCtor) {
			return true;
		}
		// Rückfall für Knoten aus einem anderen Dokument (iframe): dort gilt
		// ein eigener Node-Konstruktor, instanceof scheitert. Geprüfte
		// Merkmale sind Methoden - die kann ein aus JSON entstandenes Objekt
		// nicht mitbringen.
		return typeof value.nodeType === 'number'
			&& typeof value.nodeName === 'string'
			&& typeof value.cloneNode === 'function'
			&& typeof value.appendChild === 'function';
	}

	/**
	 * jQuery-Menge, NodeList, HTMLCollection oder schlichtes Array von Knoten.
	 *
	 * Bewusst KEINE Ententypisierung auf value.jquery: ein Objekt aus
	 * JSON.parse dürfte sich sonst als {jquery:"2.1.4", length:1,
	 * 0:"<img src=x onerror=...>"} ausgeben, und jQuerys append() würde den
	 * Eintrag als Markup parsen. Geprüft wird deshalb jeder einzelne
	 * Eintrag.
	 */
	function isNodeCollection(value) {
		if (!value || typeof value !== 'object') {
			return false;
		}
		var length = value.length;
		if (typeof length !== 'number' || length < 0 || length % 1 !== 0) {
			return false;
		}
		for (var i = 0; i < length; i++) {
			if (!isNode(value[i])) {
				return false;
			}
		}
		return true;
	}

	// --- Die Hüllen -------------------------------------------------------

	function sanitizeMarkupResult(value) {
		// undefined und null müssen unverändert durch: select2 prüft an
		// :1124 (formatted !== undefined) und :3255 (formatted != undefined)
		// darauf und lässt den Eintrag dann ganz weg. Wer hier ersatzweise
		// eine leere Zeichenkette liefert, blendet statische Schlagworte als
		// leere Zeilen ein.
		if (value === undefined || value === null) {
			return value;
		}
		if (isSafeMarkup(value)) {
			return value.toString();
		}
		if (isNode(value) || isNodeCollection(value)) {
			return value;
		}
		return escapeText(value);
	}

	function sanitizeTextResult(value) {
		if (value === undefined || value === null) {
			return value;
		}
		if (isSafeMarkup(value)) {
			return value.toString();
		}
		return escapeText(value);
	}

	function markGuarded(fn) {
		define(fn, '__ocSelect2Guard', BRAND, false);
		return fn;
	}

	function isGuarded(fn) {
		return !!fn && fn.__ocSelect2Guard === BRAND;
	}

	/**
	 * @param {Function} formatter der mitgegebene oder der eingebaute Formatierer
	 * @param {boolean} builtIn true, wenn es der eingebaute aus
	 *        $.fn.select2.defaults ist
	 */
	function guardMarkupFormatter(formatter, builtIn) {
		if (isGuarded(formatter)) {
			return formatter;
		}
		// Die Hülle am Sink in select2.js (guardFormatter in prepareOpts,
		// CVE-2016-10744) liegt schon um den Formatierer, wenn eine Instanz
		// am jQuery-Weg vorbei gebaut wird - harden() läuft erst nach dem
		// ursprünglichen prepareOpts. Sie escapt jede Zeichenkette, auch
		// OC.SafeMarkup. Deshalb hier den ursprünglichen Formatierer
		// auspacken: entschärft wird genau einmal, und zwar von hier.
		if (formatter && formatter.select2Guarded === true
			&& typeof formatter.select2Original === 'function') {
			formatter = formatter.select2Original;
		}
		return markGuarded(function () {
			var result = formatter.apply(this, arguments);
			// Der eingebaute Formatierer (select2.js:3622 bzw. :3630) baut sein
			// Markup selbst und escapt die Fremddaten mit dem escapeMarkup, das
			// ihm übergeben wird. Da wir opts.escapeMarkup weiter unten auf den
			// strengen Standard zurückgesetzt haben, ist sein Ergebnis sicher
			// und darf roh bleiben - sonst sähe man die Trefferhervorhebung
			// (<span class="select2-match">) als Text.
			return builtIn ? result : sanitizeMarkupResult(result);
		});
	}

	function guardTextFormatter(formatter) {
		// checkFormatter (select2.js:563) lässt auch Zeichenketten zu. Dann
		// gibt evaluate() sie unverändert zurück - also hier einmal escapen
		// und Zeichenkette bleiben lassen.
		if (typeof formatter === 'string') {
			return escapeText(formatter);
		}
		if (typeof formatter !== 'function' || isGuarded(formatter)) {
			return formatter;
		}
		return markGuarded(function () {
			return sanitizeTextResult(formatter.apply(this, arguments));
		});
	}

	// formatResult und formatSelection landen roh in einem HTML-Sink.
	var MARKUP_SLOTS = ['formatResult', 'formatSelection'];

	// Diese sechs werden per Zeichenkettenverkettung in results.html()
	// gehängt, ohne jedes Sieb. Markup ist dort nie legitim.
	var TEXT_SLOTS = [
		'formatSelectionTooBig',
		'formatInputTooShort',
		'formatInputTooLong',
		'formatSearching',
		'formatAjaxError',
		'formatNoMatches'
	];

	/**
	 * Umhüllt die Formatierer AN ORT UND STELLE und gibt dasselbe Objekt
	 * zurück.
	 *
	 * An Ort und Stelle, weil der zweite Einhängepunkt (prepareOpts, siehe
	 * unten) auf ein Objekt trifft, das select2 sich selbst gebaut hat und
	 * auf das die Ergebnisliste über eine Abschlussvariable zugreift
	 * (select2.js:1088 baut `opts`, :1096 und :1123 lesen genau diese
	 * Variable). Eine Kopie würde dort nie ankommen.
	 *
	 * Wer harden() auf ein Objekt anwendet, das jemand anderem gehört, muss
	 * deshalb VORHER kopieren. Genau das tut die Hülle um $.fn.select2 - und
	 * sie muss es: apps-external/workflow/js/autotaggingplugin.js:92 hält
	 * das Optionsobjekt als Literal am Prototyp und reicht bei jedem
	 * Formularfeld DASSELBE Objekt herein (:83). Ohne Kopie umhüllte der
	 * zweite Aufruf die Hülle des ersten - Ergebnis wäre doppelt und
	 * dreifach entschärftes Markup, sichtbar als &lt;span&gt; in der Liste.
	 * Zusätzlich trägt jede Hülle die Marke, sodass ein erneutes Umhüllen
	 * auch dann ausbleibt, wenn eine Hülle doch ein zweites Mal vorbeikommt
	 * (beide Einhängepunkte greifen bei einem gewöhnlichen Aufruf
	 * nacheinander).
	 */
	function harden(opts) {
		var defaults = $.fn.select2.defaults || {};
		var i, name, formatter, builtIn;

		for (i = 0; i < MARKUP_SLOTS.length; i++) {
			name = MARKUP_SLOTS[i];
			formatter = opts[name];
			// Der Vergleich ist eine IDENTITÄTSPRÜFUNG, kein Typtest: an
			// prepareOpts hat select2 die Vorgaben bereits eingemischt, dort ist
			// der eingebaute Formatierer schon eine Funktion. Wer ihn hier für
			// einen fremden hält, escapt sein Ergebnis - und die
			// Trefferhervorhebung <span class="select2-match"> stünde als Text
			// in der Liste.
			builtIn = (formatter === defaults[name]);
			if (typeof formatter !== 'function') {
				// Auch dann umhüllen, wenn die Aufrufstelle gar keinen
				// Formatierer mitbringt. Sonst bliebe der Fall offen, in dem
				// nur escapeMarkup neutralisiert wurde - siehe
				// apps-external/workflow/js/admin-condition.js:389.
				formatter = defaults[name];
				builtIn = true;
			}
			if (typeof formatter === 'function') {
				opts[name] = guardMarkupFormatter(formatter, builtIn);
			}
		}

		for (i = 0; i < TEXT_SLOTS.length; i++) {
			name = TEXT_SLOTS[i];
			if (hasOwn.call(opts, name)) {
				// Ein ausdrückliches falsy heißt bei select2 "gar nicht
				// formatieren" (checkFormatter, :563). Das bleibt so.
				if (opts[name]) {
					opts[name] = guardTextFormatter(opts[name]);
				}
			} else if (defaults[name]) {
				// Zur Aufrufzeit aus den Vorgaben holen, nicht beim Laden:
				// eine später nachgeladene Sprachdatei ersetzt
				// $.fn.select2.defaults, und die soll ebenfalls umhüllt sein.
				opts[name] = guardTextFormatter(defaults[name]);
			}
		}

		// Zurück auf den strengen Standard. Das Ergebnis der eigenen
		// Formatierer läuft ohnehin nie hier durch; wirksam ist es nur für
		// die Pfade, die die Bibliothek selbst formatiert - und die sollen
		// sicher sein. Siehe Kopfkommentar.
		opts.escapeMarkup = safeEscapeMarkup;

		return opts;
	}

	var guarded = function () {
		var args = Array.prototype.slice.call(arguments, 0);

		// Dieselbe Fallunterscheidung wie der Verteiler in select2.js:3565.
		// typeof null === 'object' gehört absichtlich dazu: select2 macht
		// daraus $.extend({}, null) und initialisiert. Alles andere - vor
		// allem die Methodenaufrufe .select2('val'), .select2('data'),
		// .select2('destroy') und so fort - geht unverändert durch, samt
		// Rückgabewert.
		if (args.length === 0 || typeof args[0] === 'object') {
			// Kopieren, bevor gehärtet wird - das Objekt gehört dem Aufrufer.
			args[0] = harden($.extend({}, args.length === 0 ? {} : args[0]));
		}

		return original.apply(this, args);
	};

	// $.fn.select2 trägt eigene Eigenschaften, die die Bibliothek selbst
	// zur Laufzeit liest: defaults (:939, :1148), locales, ajaxDefaults
	// (:415, :423). Ohne diese Übernahme wäre select2 sofort kaputt.
	// $.extend kopiert flach - defaults bleibt also dasselbe Objekt, sodass
	// ein späteres $.extend($.fn.select2.defaults, ...) weiterhin wirkt.
	$.extend(guarded, original);
	guarded.ocGuarded = true;
	guarded.ocOriginal = original;

	$.fn.select2 = guarded;

	// Zweiter Riegel: AbstractSelect2.prototype.prepareOpts (select2.js:921).
	// Die Hülle um $.fn.select2 deckt den jQuery-Weg ab - also alles, was der
	// Bestand tut. Sie deckt NICHT ab, wenn jemand an der Zuordnung vorbei
	// direkt eine Instanz baut:
	//     new Select2['class'].multi().init(opts)
	// window.Select2 (select2.js:3712) macht das möglich, und
	// core/js/select2-toggleselect.js zeigt, dass an diesen Prototypen im Haus
	// tatsächlich gearbeitet wird. prepareOpts ist die Engstelle, durch die
	// jede Instanz muss - dort wird ein zweites Mal gehärtet, an Ort und
	// Stelle auf dem Objekt, das select2 sich gerade selbst gebaut hat
	// (:1088/:1148). Die Marke an den Hüllen sorgt dafür, dass der
	// gewöhnliche Weg trotzdem nur einmal entschärft.
	// Die beiden Unterklassen (:2508 einfach, :2793 mehrfach) rufen diese
	// Fassung über this.parent.prepareOpts auf und fassen danach nur noch
	// initSelection an - die Formatierer bleiben also, wie wir sie hinterlegen.
	var abstractClass = window.Select2 && window.Select2['class']
		&& window.Select2['class']['abstract'];
	if (abstractClass && typeof abstractClass.prototype.prepareOpts === 'function'
		&& !isGuarded(abstractClass.prototype.prepareOpts)) {
		var originalPrepareOpts = abstractClass.prototype.prepareOpts;
		abstractClass.prototype.prepareOpts = markGuarded(function () {
			return harden(originalPrepareOpts.apply(this, arguments));
		});
	}

	// Kein Teil des CVE-Riegels, steht aber hier, weil diese Datei die einzige
	// Stelle ist, an der der Kern select2 umhüllt: die Rollen der
	// Ergebnisliste (WCAG 1.3.1/4.1.2; Schlagworte in der Detailleiste und im
	// Filter, axe aria-required-parent, list, listitem).
	//
	// - Die Mehrfachauswahl baut ihre Liste als <ul class="select2-results">
	//   OHNE role="listbox" (select2.js:2847), die Einfachauswahl (:2214)
	//   trägt sie. Darin stehen li[role=presentation] > div[role=option]:
	//   Optionen ohne Liste und eine Liste, deren Kinder keine Einträge sind.
	// - Meldungen ("Keine Treffer", "Suche …", "Weitere laden …") setzt
	//   select2 als nacktes li in dieselbe Liste (:1969-2062) - ein
	//   Listeneintrag in einer listbox. Sie werden zu reinem Text
	//   (role=presentation); vorgelesen werden sie trotzdem, select2 schreibt
	//   sie zusätzlich in seine Live-Region (:1951).
	//
	// Beides geschieht am Behälter, also für jede Instanz, auch die direkt
	// gebaute. Die Meldungen kommen nach dem Bau und oft erst im Rückruf einer
	// Abfrage - deshalb ein Beobachter auf genau dieser einen Liste. Den Namen
	// der Liste trägt owncloud-online-screens.js nach (nameForeignControls).
	var meldungenAlsText = function (liste) {
		for (var i = 0; i < liste.children.length; i++) {
			if (!liste.children[i].hasAttribute('role')) {
				liste.children[i].setAttribute('role', 'presentation');
			}
		}
	};
	var listeAuszeichnen = function ($behaelter) {
		var liste = $behaelter.find('ul.select2-results').attr('role', 'listbox').get(0);
		if (liste && typeof window.MutationObserver === 'function') {
			new window.MutationObserver(function () {
				meldungenAlsText(liste);
			}).observe(liste, { childList: true });
		}
	};
	// Das Suchfeld der Mehrfachauswahl steuert die Liste, sagt es aber nicht:
	// Die Einfachauswahl trägt am Suchfeld role=combobox und aria-owns
	// (select2.js:2211/2339), die Mehrfachauswahl nichts davon. Ohne den
	// Bezug ist die rollbare Ergebnisliste für Prüfwerkzeuge ein Bereich, den
	// die Tastatur nicht erreicht (axe scrollable-region-focusable, gemessen
	// bei „Verfügbar für“ der externen Speicher). Bedient wird sie aber vom
	// Feld aus mit den Pfeiltasten - das sagt die Kombinationsfeld-Rolle.
	var listenZaehler = 0;
	var suchfeldAuszeichnen = function (instanz, $behaelter) {
		var $suche = $behaelter.find('input.select2-input').first();
		var $liste = $behaelter.find('ul.select2-results').first();
		if (!$suche.length || !$liste.length || $suche.attr('role')) {
			return;
		}
		if (!$liste.attr('id')) {
			listenZaehler++;
			$liste.attr('id', 'oco-select2-results-' + listenZaehler);
		}
		$suche.attr({
			role: 'combobox',
			'aria-autocomplete': 'list',
			'aria-haspopup': 'listbox',
			'aria-controls': $liste.attr('id'),
			'aria-expanded': 'false'
		});
		var element = instanz.opts && instanz.opts.element;
		if (element && typeof element.on === 'function') {
			// .off zuerst: wird select2 am selben Feld neu gebaut, hinge sonst
			// der Horcher des alten Suchfelds weiter daran.
			element.off('.ocAria').on('select2-open.ocAria', function () {
				$suche.attr('aria-expanded', 'true');
			}).on('select2-close.ocAria', function () {
				$suche.attr('aria-expanded', 'false');
			});
		}
	};
	var klassen = (window.Select2 && window.Select2['class']) || {};
	['single', 'multi'].forEach(function (art) {
		var klasse = klassen[art];
		if (!klasse || typeof klasse.prototype.createContainer !== 'function'
			|| klasse.prototype.createContainer.ocListbox) {
			return;
		}
		var originalCreateContainer = klasse.prototype.createContainer;
		klasse.prototype.createContainer = function () {
			var $behaelter = originalCreateContainer.apply(this, arguments);
			listeAuszeichnen($behaelter);
			if (art === 'multi') {
				suchfeldAuszeichnen(this, $behaelter);
			}
			return $behaelter;
		};
		klasse.prototype.createContainer.ocListbox = true;
	});

	// OC stammt aus core/js/js.js, das laut Ladestelle (siehe Kopfkommentar)
	// vor dieser Datei ausgeliefert wird. Der Rückfall ist nur eine Bremse
	// gegen einen künftigen Umbau der Reihenfolge, kein Ersatz dafür.
	window.OC = window.OC || {};
	window.OC.SafeMarkup = SafeMarkup;

	// js.js definiert OC.safeMarkup als Durchreiche - für Umgebungen ohne
	// diesen Wächter, in denen es auch nichts zu entschärfen gibt. Hier steht
	// die Fassung, die wirklich markiert. Die Aufrufstellen rufen deshalb nur
	// OC.safeMarkup(...) auf und brauchen keine Existenzprüfung; sie laufen
	// mit und ohne Wächter, jeweils richtig.
	window.OC.safeMarkup = function (markup) {
		return new SafeMarkup(markup);
	};

}(window));
