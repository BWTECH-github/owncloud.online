$(document).ready(function () {
	$('#header #details').prepend(
		'<span id="save">' +
		'<a href="#" class="button" id="save-to-oc-button">' +
		'<span id="save-to-oc-button-text">' +
		// Die Beschriftung war aus zwei Teilen zusammengesetzt: dem Verb
		// "Hinzufuegen" und dem nackten Servernamen. Herausgekommen ist
		// "Hinzufuegen 127.0.0.1" - der Besucher konnte weder erraten, was
		// hinzugefuegt wird, noch wozu. Der Satz steht jetzt als GANZER Satz im
		// Textkatalog; ein Uebersetzer kann die Wortstellung damit selbst
		// waehlen. Das leere, verschachtelte <span> dahinter war ein Rest ohne
		// Inhalt und ohne Regel - es faellt weg.
		t('federatedfilesharing', 'Add to your cloud') +
		'</span>' +
		'<span id="save-to-oc-button-loading" class="hidden">' +
		t('federatedfilesharing', 'Loading...') +
		// Die Marke war nie geschlossen: aus '<img src="..."' und dem
		// folgenden '</span>' baute der Parser EIN img mit den Attributnamen
		// "<" und "span" - im Baum nachgemessen. Der Schliesser fehlte, und
		// das leere alt ebenfalls: der Wirbel steht neben dem Wort "Lade…"
		// und ist reine Zierde, er darf keinen Namen tragen.
		'<img alt="" src="' + OC.imagePath('core', 'loading-small.gif') + '">' +
		'</span>' +
		'</a>' +
		'<div id="save-to-oc-expand-container" class="menutoggle">' +
		// Der Knopf trägt nur ein Dreieck als Bild mit leerem alt — für die
		// Sprachausgabe war er damit namenlos (WCAG 4.1.2). Der Name kommt
		// jetzt als aria-label; sichtbar ändert sich nichts.
		'<a href="#" class="button" id="save-to-oc-button-expand"' +
		' aria-label="' + escapeHTML(t('federatedfilesharing', 'Choose a different server')) + '">' +
		'		<img class="svg" alt="" src="'+ OC.imagePath('core', 'actions/triangle-s') +'">' +
		'</a>' +
		'<div id="expanddiv">' +
		'<ul>' +
		'<li><a id="current-server" href="#"><span class="icon icon-fed-current-server"></span>' + OC.getHostName() + '</a></li>' +
		'<li><a id="change-server" href="#"><span class="icon icon-fed-change-server"></span>' +
		t('federatedfilesharing', 'Change server...') +
		'	</a></li>' +
		'</ul>' +
		'</div>' +
		'</div>' +
		'</span>');
});
