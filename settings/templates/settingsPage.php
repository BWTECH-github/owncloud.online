<?php
/**
 * Copyright (c) 2011, Robin Appelman <icewind1991@gmail.com>
 * This file is licensed under the Affero General Public License version 3 or later.
 * See the COPYING-README file.
 *
 * Modified by BW-Tech GmbH for the owncloud.online redesign branch.
 */

/** @var $_ mixed[]|\OCP\IURLGenerator[] */
/** @var \OC_Defaults $theme */

script('settings', 'settings');
script('settings', $_['type']);
script('files', 'jquery.fileupload');
/* Select2 NICHT hier anmelden. Die Bibliothek und ihr Waechter stehen
   seit jeher in OC_Template::initTemplateEngine() und liegen damit auf
   JEDER angemeldeten Seite. Die Zeile hier meldete dieselbe Datei ein
   zweites Mal an - unter einem anderen Namen ('select2/select2' statt
   'select2/select2.min'), weshalb weder OC_Util::addExternalResource()
   noch der Ressourcen-Sucher sie als Doublette erkannten. Erst
   TemplateLayout::preferMinified() machte am Ende aus beiden dieselbe
   Adresse: core/vendor/select2/select2.min.js.

   Gemessen an /index.php/settings/personal: 62 Skript-Verweise, darunter
   select2.min.js an Position 28 UND an Position 61. 70 KB, die der
   Browser auf jeder Einstellungsseite ein zweites Mal holt und parst.

   Nachgeprueft und ausdruecklich NICHT der Fall: dass der zweite Lauf den
   Waechter fuer CVE-2016-10744 aufhebt. Select2 3.5.4 schuetzt sich
   selbst - select2.js:45 steigt mit `if (window.Select2 !== undefined)
   return;` sofort wieder aus. Am laufenden Produkt belegt:
   $.fn.select2.ocGuarded war auf beiden Einstellungsseiten auch mit zwei
   Verweisen true. Das hier ist eine Frage der Last, nicht der Sicherheit.

   Eine Bibliothek ohne diesen Selbstschutz waere schlechter dran: sie
   setzte ihre Schnittstelle neu und verlaere alles, was sich zwischen
   beiden Laeufen an sie gehaengt hat. Dagegen steht jetzt die
   Doublettenpruefung in TemplateLayout::appendAsset(). */
script('core', 'multiselect');
style('settings', 'settings');


/* Die Unternavigation steht in einer eigenen Teilvorlage. Sie wird von zwei
   Seiten eingebunden - hier und von der Marktseite -, damit die Spalte auch
   dort stehen bleibt, ohne dass die Liste zweimal im Code gebaut wird. */
print_unescaped($this->inc('settingsNavigation'));

// Der Bereich steht als Klasse am Inhalt: "oco-bereich-general",
// "oco-bereich-sharing" und so fort. Daran haengt im Blatt, ob die Karten
// nebeneinander stehen. Die Kennung kommt aus dem Controller und ist auf
// bekannte Zeichen beschraenkt - sie stammt aus der Adresszeile.
$bereich = \preg_replace('/[^a-z0-9_-]/i', '', (string)($_['sectionid'] ?? ''));
?>
<div id="app-content"<?php if ($bereich !== '') {
	print_unescaped(' class="oco-bereich-' . $bereich . '"');
} ?>>
	<?php foreach ($_['panels'] as $panel) {
		?>
        <div id="<?php print($panel['id']); ?>">
            <?php print_unescaped($panel['content']); ?>
        </div>
	<?php
	}
	// Panels ohne Inhalt filtert der Controller seit C6 heraus - der fruehere
	// Sonderfall "genau ein leeres Legacy-Panel" ist damit unerreichbar (R9),
	// er faellt jetzt unter numPanels === 0.
	if (\count($_['panels']) === 0) {
	?>
		<?php /* Der Leerzustand trug seinen Satz als <h2>. Im
		         Ueberschriftenbaum war das die Seitenueberschrift - fuer einen
		         blossen Hinweistext falsch (WCAG 1.3.1); wer die Seite nach
		         Ueberschriften abfaehrt, bekam sie als Titel angesagt. Er ist
		         jetzt Text und traegt dieselbe Bauform wie der Leerzustand der
		         App-Suche: Symbol, Satz, Erklaerung. */ ?>
		<div class="section">
			<div class="emptycontent emptycontent-search">
				<div class="icon-settings-dark"></div>
				<p class="oco-leer-titel"><?php p($l->t('Currently no settings are available in this category')); ?></p>
				<p><?php p($l->t('The administrators can enable additional apps which add settings sections here.')); ?></p>
			</div>
		</div>
	<?php
	} ?>
</div>
