$(document).ready(function() {
	// Versteckte Dateien: gespeichert wird über die Schnittstelle der Dateien-App.
	$('#showhiddenfilesToggle').on('change', function() {
		$.post(OC.generateUrl('/apps/files/api/v1/showhidden'), {
			show: this.checked
		});
	});

	// Die Adresse lässt sich mit einem Klick vollständig markieren.
	$('#webdavurl').on('click', function() {
		this.focus();
		this.setSelectionRange(0, this.value.length);
	});

	// Das Feld ist so hoch wie die umbrochene Adresse - eine Zeile, wo sie
	// passt. Browser mit field-sizing (settings/css/settings.css) brauchen
	// das nicht, die übrigen schon.
	var adresse = document.getElementById('webdavurl');
	if (adresse && !(window.CSS && CSS.supports('field-sizing', 'content'))) {
		var anpassen = function() {
			adresse.style.height = 'auto';
			adresse.style.height = adresse.scrollHeight + (adresse.offsetHeight - adresse.clientHeight) + 'px';
		};
		anpassen();
		$(window).on('resize', _.debounce(anpassen, 100));
	}
});
