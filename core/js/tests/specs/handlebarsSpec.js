/**
 * Copyright (c) 2026 BW-Tech GmbH
 *
 * This file is licensed under the Affero General Public License version 3
 * or later.
 *
 * See the COPYING-README file.
 *
 * Prüft die ausgelieferte Handlebars-Kopie (core/vendor/handlebars) auf die
 * Korrekturen aus 4.7.10: Daten aus dem Kontext dürfen nie als Vorlage
 * übersetzt oder als „sicheres“ Markup ausgegeben werden.
 */
describe('Handlebars (core/vendor)', function() {
	it('is at least version 4.7.10', function() {
		var parts = Handlebars.VERSION.split('.').map(Number);
		var atLeast = parts[0] > 4 ||
			(parts[0] === 4 && (parts[1] > 7 || (parts[1] === 7 && parts[2] >= 10)));
		expect(atLeast).toBe(true);
	});

	it('does not compile an object from the context as dynamic partial', function() {
		// Ein Objekt mit "call" galt in 4.7.9 als fertige Teilvorlage; weil es
		// nichts lieferte, übersetzte Handlebars es als AST zu Code.
		var template = Handlebars.compile('{{> (lookup . "p")}}');
		var context = {
			p: {
				call: true,
				type: 'Program',
				body: [{type: 'ContentStatement', original: 'AUS-DEN-DATEN', value: 'AUS-DEN-DATEN'}],
				strip: {}
			}
		};
		var output;
		expect(function() {
			output = template(context);
		}).toThrow();
		expect(output).toBeUndefined();
	});

	it('escapes context values whose toHTML is not a function', function() {
		var template = Handlebars.compile('<p>{{value}}</p>');
		var output = template({value: {toHTML: '<img src=x onerror=alert(1)>'}});
		expect(output).toEqual('<p>[object Object]</p>');
	});

	it('keeps SafeString output and escapes plain strings', function() {
		var template = Handlebars.compile('{{safe}}|{{plain}}');
		var output = template({
			safe: new Handlebars.SafeString('<b>fett</b>'),
			plain: '<b>fett</b>'
		});
		expect(output).toEqual('<b>fett</b>|&lt;b&gt;fett&lt;/b&gt;');
	});
});
