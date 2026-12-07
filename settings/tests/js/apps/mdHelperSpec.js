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
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License, version 3,
 * along with this program.  If not, see <http://www.gnu.org/licenses/>
 *
 */

describe('md helper for app descriptions', function() {
	/**
	 * Ausgabe des Helfers, in einem Dokument ohne Browsing-Kontext zerlegt:
	 * dort lädt kein Bild und läuft kein Skript, falls der Helfer versagt.
	 */
	function render(text) {
		var doc = document.implementation.createHTMLDocument('');
		doc.body.innerHTML = String(Handlebars.helpers.md(text));
		return doc.body;
	}

	function count(body, selector) {
		return body.querySelectorAll(selector).length;
	}

	it('returns nothing for a missing description', function() {
		expect(String(Handlebars.helpers.md(''))).toEqual('');
		expect(String(Handlebars.helpers.md(null))).toEqual('');
		expect(String(Handlebars.helpers.md(undefined))).toEqual('');
	});

	it('ends without a line break, which the pre element of the template would show', function() {
		expect(String(Handlebars.helpers.md('Just text'))).toEqual('<p>Just text</p>');
		expect(String(Handlebars.helpers.md('One\n\nTwo\n'))).toEqual('<p>One</p>\n<p>Two</p>');
	});

	it('renders headings, emphasis, lists, links and code', function() {
		var body = render([
			'# Title',
			'',
			'Text with **bold** and *emphasis*.',
			'A list right after the paragraph:',
			'- one',
			'- two',
			'',
			'1. first',
			'2. second',
			'',
			'See [the docs](https://example.org/a?b=1&c=2 "Docs") and `occ upgrade`.',
			'',
			'```',
			'a < b && c > d',
			'```'
		].join('\n'));

		expect(body.querySelector('h1').textContent).toEqual('Title');
		expect(body.querySelector('strong').textContent).toEqual('bold');
		expect(body.querySelector('em').textContent).toEqual('emphasis');
		expect(count(body, 'ul > li')).toEqual(2);
		expect(count(body, 'ol > li')).toEqual(2);
		expect(body.querySelector('a').getAttribute('href')).toEqual('https://example.org/a?b=1&c=2');
		expect(body.querySelector('a').getAttribute('title')).toEqual('Docs');
		expect(body.querySelector('p code').textContent).toEqual('occ upgrade');
		expect(body.querySelector('pre code').textContent).toEqual('a < b && c > d\n');
	});

	it('renders tables with column alignment and strikethrough', function() {
		var body = render('| App | Version |\n|:----|--------:|\n| market | 1.2.0 |\n\n~~gone~~');

		expect(count(body, 'table thead th')).toEqual(2);
		expect(count(body, 'table tbody td')).toEqual(2);
		expect(body.querySelector('tbody td:last-child').getAttribute('style')).toEqual('text-align:right');
		expect(body.querySelector('s').textContent).toEqual('gone');
	});

	it('shows raw HTML as text instead of creating elements', function() {
		var body = render([
			'Before <img src=x onerror=alert(1)> after',
			'',
			'<form action="https://evil.example/"><input name="password"></form>',
			'',
			'<script>alert(1)</script>',
			'',
			'<h2 id="oc_appswebroots" onclick="alert(1)">raw</h2>'
		].join('\n'));

		expect(count(body, 'img, form, input, script, h2')).toEqual(0);
		expect(count(body, '[id], [onclick], [onerror]')).toEqual(0);
		expect(body.textContent).toContain('<img src=x onerror=alert(1)>');
		expect(body.textContent).toContain('<form action="https://evil.example/">');
		expect(body.textContent).toContain('<script>alert(1)</script>');
	});

	it('does not give headings an id', function() {
		var body = render('# oc_current_user\n\n## Second heading');

		expect(body.querySelector('h1').textContent).toEqual('oc_current_user');
		expect(count(body, '[id]')).toEqual(0);
	});

	it('keeps only http, https, mailto and relative link targets', function() {
		var body = render([
			'[a](javascript:alert(1))',
			'[b](JaVaScRiPt:alert(1))',
			'[c](vbscript:msgbox(1))',
			'[d](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)',
			'[e](ftp://example.org/file)',
			'[f](https://example.org/)',
			'[g](http://example.org/)',
			'[h](mailto:support@example.org)',
			'[i](/index.php/settings/admin)'
		].join('\n\n'));
		var targets = Array.prototype.map.call(body.querySelectorAll('a[href]'), function(link) {
			return link.getAttribute('href');
		});

		expect(targets).toEqual([
			'https://example.org/',
			'http://example.org/',
			'mailto:support@example.org',
			'/index.php/settings/admin'
		]);
		// ftp: lässt der Wandler durch, die Positivliste nimmt das Ziel weg -
		// der Text des Verweises bleibt.
		expect(count(body, 'a:not([href])')).toEqual(1);
		expect(body.querySelector('a:not([href])').textContent).toEqual('e');
	});

	it('removes image sources that are not http, https or relative', function() {
		var body = render('![ok](https://example.org/a.png "Title")\n\n![inline](data:image/png;base64,iVBORw0KGgo=)');
		var images = body.querySelectorAll('img');

		expect(images.length).toEqual(2);
		expect(images[0].getAttribute('src')).toEqual('https://example.org/a.png');
		expect(images[0].getAttribute('alt')).toEqual('ok');
		expect(images[0].getAttribute('title')).toEqual('Title');
		expect(images[1].hasAttribute('src')).toEqual(false);
	});

	it('keeps the language class of a code block only if it is a plain name', function() {
		var plain = render('```php\n<?php echo 1;\n```');
		var crafted = render('```x"onmouseover="alert(1)\ncode\n```');

		expect(plain.querySelector('pre code').getAttribute('class')).toEqual('language-php');
		expect(plain.querySelector('pre code').textContent).toEqual('<?php echo 1;\n');
		expect(crafted.querySelector('pre code').hasAttribute('class')).toEqual(false);
		expect(count(crafted, '[onmouseover]')).toEqual(0);
	});
});
