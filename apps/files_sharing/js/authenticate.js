$(document).ready(function(){
	var $passwort = $('#password');
	var $absenden = $('#password-submit');

	// Der Zustand des Knopfes wurde bisher NUR bei einer Eingabe nachgezogen.
	// Beim Laden stand das Feld leer, der Knopf aber aktiv: ein Klick schickte
	// das leere Formular ab, und der Server antwortete mit "Das Passwort ist
	// falsch. Bitte versuche es erneut." - obwohl gar keines eingegeben wurde.
	// Der Anfangszustand wird jetzt genauso gesetzt wie jeder spaetere.
	var zustandSetzen = function() {
		$absenden.prop('disabled', $passwort.val().length === 0);
	};

	$passwort.on('keyup input change', zustandSetzen);
	zustandSetzen();

	$('form').on('submit', function() {
		// Der Ladezustand hing an '#submit' - dieses Element gibt es auf der
		// Seite nicht (der Knopf heisst 'password-submit'). Die Klasse landete
		// also nirgends und der Knopf blieb beim Absenden unveraendert.
		$absenden.addClass('icon-loading-small');
	});
});
