/**
 * ownCloud
 *
 * @author John Molakvoæ
 * @copyright Copyright (c) 2016 John Molakvoæ <fremulon@protonmail.com>
 * @author Morris Jobke
 * @copyright Copyright (c) 2013 Morris Jobke <morris.jobke@gmail.com>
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

/*
 * Adds a background color to the element called on and adds the first character
 * of the passed in string. This string is also the seed for the generation of
 * the background color.
 *
 * You have following HTML:
 *
 * <div id="albumart"></div>
 *
 * And call this from Javascript:
 *
 * $('#albumart').imageplaceholder('The Album Title');
 *
 * Which will result in:
 *
 * <div id="albumart" style="background-color: hsl(123, 90%, 65%); ... ">T</div>
 *
 * You may also call it like this, to have a different background, than the seed:
 *
 * $('#albumart').imageplaceholder('The Album Title', 'Album Title');
 *
 * Resulting in:
 *
 * <div id="albumart" style="background-color: hsl(123, 90%, 65%); ... ">A</div>
 *
 */
 
 /*
 * Alternatively, you can use the prototype function to convert your string to hsl colors:
 *
 * "a6741a86aded5611a8e46ce16f2ad646".toHsl()
 *
 * Will return the hsl parameters within an array:
 *
 * [290, 60, 76]
 *
 */

(function ($) {

	String.prototype.toHsl = function() {

		var hash = this.toLowerCase().replace(/[^0-9a-f]+/g, '');

		// Already a md5 hash?
		if( !hash.match(/^[0-9a-f]{32}$/g) ) {
			hash = md5(hash);
		}

		function rgbToHsl(r, g, b) {
			r /= 255, g /= 255, b /= 255;
			var max = Math.max(r, g, b), min = Math.min(r, g, b);
			var h, s, l = (max + min) / 2;
			if(max === min) {
				h = s = 0; // achromatic
			} else {
				var d = max - min;
				s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
				switch(max) {
				case r: h = (g - b) / d + (g < b ? 6 : 0); break;
				case g: h = (b - r) / d + 2; break;
				case b: h = (r - g) / d + 4; break;
				}
				h /= 6;
			}
			return [h, s, l];
		}

		// Init vars
		var result = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
		var rgb = [0, 0, 0];
		var sat = 70;
		// Helligkeit des Kreises. Der Kern zeichnete 68 % und schrieb Weiss
		// hinein - Weiss erreicht darauf ueber den Farbkreis hoechstens 3,88:1
		// (WCAG 1.4.3 verlangt 4,5:1). Der Entwurf setzt stattdessen pastellene
		// Kreise mit dunkler Schrift (--oco-avatar-1..4): bei 76 % traegt
		// --oco-navy (#041e42) ueber ALLE 360 Farbtoene und beide
		// Saettigungen mindestens 6,27:1 (Minimum bei Blau, 240/70).
		// imageplaceholder() prueft das unten trotzdem rechnerisch nach und
		// hellt auf, falls eine andere Schriftfarbe im Spiel ist.
		var lum = 76;
		var modulo = 16;

		// Splitting evenly the string
		for(var i in hash) {
			result[i%modulo] = result[i%modulo] + parseInt(hash.charAt(i), 16).toString();
		}

		// Converting our data into a usable rgb format
		// Start at 1 because 16%3=1 but 15%3=0 and makes the repartition even
		for(var count=1;count<modulo;count++) {
			rgb[count%3] += parseInt(result[count]);
		}

		// Reduce values bigger than rgb requirements
		rgb[0] = rgb[0]%255;
		rgb[1] = rgb[1]%255;
		rgb[2] = rgb[2]%255;

		var hsl = rgbToHsl(rgb[0], rgb[1], rgb[2]);

		// Classic formula to check the brightness for our eye
		// If too bright, lower the sat
		var bright = Math.sqrt( 0.299 * Math.pow(rgb[0], 2) + 0.587 * Math.pow(rgb[1], 2) + 0.114 * Math.pow(rgb[2], 2) );
		if (bright >= 200) {
			sat = 60;
		}
		return [parseInt(hsl[0] * 360), sat, lum];
	};

	/**
	 * Liest eine CSS-Farbe (#rgb, #rrggbb, rgb(), rgba()) als [r, g, b].
	 *
	 * @param {string} value
	 * @return {number[]|null}
	 */
	function parseColor(value) {
		var s = String(value || '').trim();
		var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
		if (m) {
			var hex = m[1].length === 3
				? m[1].split('').map(function (c) { return c + c; }).join('')
				: m[1];
			return [parseInt(hex.substr(0, 2), 16), parseInt(hex.substr(2, 2), 16), parseInt(hex.substr(4, 2), 16)];
		}
		m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(s);
		if (m) {
			return [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)];
		}
		return null;
	}

	/** hsl (Grad, %, %) nach [r, g, b] - dieselbe Rechnung wie im Browser. */
	function hslToRgb(h, s, l) {
		s /= 100;
		l /= 100;
		var c = (1 - Math.abs(2 * l - 1)) * s;
		var x = c * (1 - Math.abs((h / 60) % 2 - 1));
		var m = l - c / 2;
		var r, g, b;
		if (h < 60) { r = c; g = x; b = 0; } else if (h < 120) { r = x; g = c; b = 0; } else if (h < 180) { r = 0; g = c; b = x; } else if (h < 240) { r = 0; g = x; b = c; } else if (h < 300) { r = x; g = 0; b = c; } else { r = c; g = 0; b = x; }
		return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
	}

	/** Relative Leuchtdichte nach WCAG 2.x. */
	function luminance(rgb) {
		var k = rgb.map(function (v) {
			var x = v / 255;
			return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
		});
		return 0.2126 * k[0] + 0.7152 * k[1] + 0.0722 * k[2];
	}

	/** Kontrastverhaeltnis zweier Farben (WCAG 1.4.3). */
	function contrast(a, b) {
		var l1 = luminance(a), l2 = luminance(b);
		return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
	}

	/**
	 * Schriftfarbe des Platzhalters.
	 *
	 * Der Entwurf schreibt in --oco-navy (owncloud-tokens.css). Das Token wird
	 * an der Wurzel gelesen und aufgeloest eingetragen - so haengt die Farbe am
	 * Blatt des Entwurfs und nicht an einem zweiten Wert hier im Skript. Fehlt
	 * das Blatt (Seite ohne Entwurf), bleibt es beim Weiss des Kerns; der
	 * Kreis wird dann unten so weit abgedunkelt, bis auch Weiss 4,5:1 erreicht.
	 *
	 * @return {{css: string, rgb: number[]}}
	 */
	function inkColor() {
		var token = '';
		try {
			token = getComputedStyle(document.documentElement).getPropertyValue('--oco-navy');
		} catch (e) {
			token = '';
		}
		var rgb = parseColor(token);
		if (rgb) {
			return { css: String(token).trim(), rgb: rgb };
		}
		return { css: '#fff', rgb: [255, 255, 255] };
	}

	$.fn.imageplaceholder = function(seed, text, size) {
		text = text || seed;

		// Compute the hash
		var hsl = seed.toHsl();
		var ink = inkColor();

		// Die Helligkeit des Kreises wird so lange in 1-%-Schritten von der
		// Schrift weg bewegt (dunkle Schrift: heller, helle Schrift: dunkler),
		// bis der Buchstabe 4,5:1 erreicht - mit 4,6 als Reserve gegen die
		// Rundung des Browsers beim Umrechnen von hsl nach rgb. Fuer --oco-navy
		// greift die Schleife nie (Minimum 6,27:1 bei 76 %), sie ist die
		// Zusicherung, nicht die Regel.
		var lum = hsl[2];
		var step = luminance(ink.rgb) < 0.18 ? 1 : -1;
		while (contrast(ink.rgb, hslToRgb(hsl[0], hsl[1], lum)) < 4.6 && lum + step >= 0 && lum + step <= 100) {
			lum += step;
		}
		this.css('background-color', 'hsl('+hsl[0]+', '+hsl[1]+'%, '+lum+'%)');

		// Placeholders are square
		var height = this.height() || size || 32;
		this.height(height);
		this.width(height);

		// CSS rules
		this.css('color', ink.css);
		this.css('font-weight', 'normal');
		this.css('text-align', 'center');

		// calculate the height
		this.css('line-height', height + 'px');
		this.css('font-size', (height * 0.55) + 'px');

		if(seed !== null && seed.length) {
			this.html(text[0].toUpperCase());
		}
	};
}(jQuery));
