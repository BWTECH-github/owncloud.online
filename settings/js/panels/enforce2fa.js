$(document).ready(function() {

	// Liste und Haken zeigen, was gespeichert ist - nicht, was zuletzt angeklickt
	// wurde. Vorher blieben sie nach einem abgelehnten Speichern (Sitzung
	// abgelaufen, Recht entzogen) so stehen, wie sie angeklickt waren: Die Seite
	// zeigte einen Zwang oder eine Ausnahme, die es nicht gab, und erst ein
	// Neuladen brachte die Wahrheit. Die Meldung selbst kommt vom Kern
	// (OC.AppConfig).
	var enforce2faGroupsList = $('#enforce_2fa_excluded_groups');
	OC.Settings.setupGroupsSelect(enforce2faGroupsList);
	var savedGroups = enforce2faGroupsList.val() ? enforce2faGroupsList.val().split('|') : [];
	enforce2faGroupsList.change(function(ev) {
		var groups = ev.val || [];
		OC.Settings.saveField(enforce2faGroupsList, 'core', 'enforce_2fa_excluded_groups', JSON.stringify(groups), {
			saved: function () {
				savedGroups = groups;
			},
			failed: function () {
				// Eine leere Liste nimmt select2 nur als '' an.
				enforce2faGroupsList.select2('val', savedGroups.length ? savedGroups : '');
			}
		});
	});

	var $enforce = $('#enforce_2fa');
	var savedEnforce = $enforce.prop('checked');
	$enforce.change(function() {
		var wanted = this.checked;
		OC.Settings.saveField($enforce, 'core', $enforce.attr('name'), wanted ? 'yes' : 'no', {
			saved: function () {
				savedEnforce = wanted;
			},
			failed: function () {
				$enforce.prop('checked', savedEnforce);
			}
		});
	});
});
