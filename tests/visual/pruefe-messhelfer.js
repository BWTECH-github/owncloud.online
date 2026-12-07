/**
 * Prueft die Messhilfen selbst.
 *
 * Ein Werkzeug gegen falsches Gruen muss vor allem eines koennen: rot werden,
 * wenn nichts gemessen wurde. Genau das wird hier nachgewiesen - ohne
 * Browser, damit der Nachweis nicht selbst von einer Instanz abhaengt.
 */
'use strict';

const { FEHLT, pruefe, pruefeWahr } = require('./messhelfer');

const faelle = [];
let fehler = 0;

function erwarte(name, bedingung) {
	if (!bedingung) {
		fehler++;
		console.log('FEHL  ' + name);
	} else {
		console.log('OK    ' + name);
	}
	faelle.push(name);
}

console.log('\n--- Die Messhilfen selbst ---');

// 1. Ein fehlendes Element darf nie bestehen, egal was erwartet wird.
let s = [];
pruefe(s, 'Probe', FEHLT, '52px');
erwarte('Fehlendes Element gilt als Fehlschlag', s[0].ok === false);
erwarte('Der Grund steht dabei', s[0].zusatz.indexOf('nicht gemessen') === 0);

// 2. Auch dann nicht, wenn der Sollwert zufaellig die Marke traegt.
s = [];
pruefe(s, 'Probe', FEHLT, FEHLT);
erwarte('Marke gegen Marke besteht nicht', s[0].ok === false);

// 3. null und undefined ebenso - das war die Form, die frueher durchging.
s = [];
pruefe(s, 'Probe', null, null);
erwarte('null gegen null besteht nicht', s[0].ok === false);
s = [];
pruefe(s, 'Probe', undefined, undefined);
erwarte('undefined gegen undefined besteht nicht', s[0].ok === false);

// 4. Echte Messungen bestehen weiterhin.
s = [];
pruefe(s, 'Probe', 52, 52);
erwarte('Gleiche Werte bestehen', s[0].ok === true);
s = [];
pruefe(s, 'Probe', '52px', '52px');
erwarte('Gleiche Zeichenketten bestehen', s[0].ok === true);
s = [];
pruefe(s, 'Probe', 51, 52);
erwarte('Ungleiche Werte bestehen nicht', s[0].ok === false);

// 5. pruefeWahr trennt "falsch" von "nicht gemessen".
s = [];
pruefeWahr(s, 'Probe', false);
erwarte('false ist ein Fehlschlag', s[0].ok === false);
erwarte('false ist aber nicht "nicht gemessen"',
	s[0].zusatz.indexOf('nicht gemessen') !== 0);
s = [];
pruefeWahr(s, 'Probe', null);
erwarte('null ist "nicht gemessen"', s[0].zusatz.indexOf('nicht gemessen') === 0);
s = [];
pruefeWahr(s, 'Probe', true);
erwarte('true besteht', s[0].ok === true);

// 6. Die Zahl 0 ist ein gemessener Wert, kein Ausfall.
s = [];
pruefe(s, 'Probe', 0, 0);
erwarte('Die Zahl 0 gilt als gemessen', s[0].ok === true);

// 7. pruefeWahr verlangt echtes true. Ein leeres Feld ist in JavaScript
// wahrheitswertig - genau die Form, gegen die dieses Modul gebaut ist.
s = [];
pruefeWahr(s, 'Probe', []);
erwarte('Leeres Feld besteht nicht', s[0].ok === false);
erwarte('Der Grund nennt den Wahrheitswert',
	s[0].zusatz.indexOf('kein Wahrheitswert') === 0);
erwarte('Leeres Feld ist nicht "nicht gemessen"',
	s[0].zusatz.indexOf('nicht gemessen') !== 0);
s = [];
pruefeWahr(s, 'Probe', [1, 2]);
erwarte('Gefuelltes Feld besteht ebenso wenig', s[0].ok === false);
s = [];
pruefeWahr(s, 'Probe', 'ja');
erwarte('Zeichenkette besteht nicht', s[0].ok === false);
s = [];
pruefeWahr(s, 'Probe', 1);
erwarte('Die Zahl 1 besteht nicht', s[0].ok === false);

// 8. NaN gegen NaN darf nicht bestehen: ueber String() wurde daraus zweimal
// "NaN". NaN kommt aus parseInt auf einem leeren oder fehlenden Wert.
s = [];
pruefe(s, 'Probe', NaN, NaN);
erwarte('NaN gegen NaN besteht nicht', s[0].ok === false);
erwarte('NaN gilt als nicht gemessen', s[0].zusatz.indexOf('nicht gemessen') === 0);
s = [];
pruefe(s, 'Probe', parseInt('', 10), 0);
erwarte('parseInt auf Leerem besteht nicht gegen 0', s[0].ok === false);

console.log('\n' + (faelle.length - fehler) + '/' + faelle.length + ' bestanden');
process.exit(fehler ? 1 : 0);
