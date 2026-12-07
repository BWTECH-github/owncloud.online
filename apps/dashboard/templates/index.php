<?php
/**
 * Start-Ansicht - Screen 1 des Entwurfs.
 *
 * Aufbau von oben nach unten: Zuletzt verwendet, Angeheftet, Meine Dateien.
 * Rechts daneben die Aktivitaetsspalte. Die Begruessung steht in der
 * Kopfleiste; sie wird von js/dashboard.js gesetzt, weil die Tageszeit die
 * des Betrachters sein muss, nicht die des Servers.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 * @license AGPL-3.0
 */

use OCA\Dashboard\IconMap;

/** @var array $_ */
/** @var \OCP\IL10N $l */

\OCP\Util::addStyle('dashboard', 'dashboard');
// Hochladen mit dem Uploader der Dateien (Teile, Fortschritt, Abbruch, Konflikte);
// upload.css trägt das Aussehen des Konfliktdialogs.
\OCP\Util::addStyle('files', 'upload');
\OCP\Util::addScript('files', 'files');
\OCP\Util::addScript('files', 'jquery.fileupload');
\OCP\Util::addScript('files', 'file-upload');
// „Neu“ in der Seitenleiste: dasselbe Menü wie in den Dateien
// (apps/files/js/neu.js); die Einträge der Apps kommen aus data-neu-eintraege.
\OCP\Util::addScript('files', 'newfilemenu');
\OCP\Util::addScript('files', 'neu');
\OCP\Util::addScript('dashboard', 'dashboard');

$symbol = static function (string $mime): string {
	return \OCP\Template::image_path('core', IconMap::pathForMime($mime));
};
/**
 * Die Kachel ohne Vorschau: ein Typzeichen auf weißer Plakette.
 *
 * Einfarbige Symbole kommen als CSS-Maske (--oco-glyph), damit sie die
 * Kategoriefarbe tragen können - ein <img> ließe sich nicht einfärben. Die
 * Office-Symbole sind mehrfarbig und bleiben ein <img> (IconMap::isOfficeGlyph).
 * Der Pfad stammt aus image_path (Webroot + core/img, kein Nutzereingang); für
 * url() fallen Anführungszeichen und Klammern weg, der Rest wird als
 * Attributwert entwertet.
 */
$glyph = static function (array $eintrag) use ($symbol): string {
	$pfad = $symbol($eintrag['mime']);
	$klasse = 'oco-dash-card-glyph oco-dash-card-glyph--' . IconMap::categoryForMime($eintrag['mime']);
	if (IconMap::isOfficeGlyph($eintrag['mime'])) {
		return '<span class="' . $klasse . ' oco-dash-card-glyph--img" aria-hidden="true"><img alt="" src="'
			. \htmlspecialchars($pfad, ENT_QUOTES) . '"></span>';
	}
	$url = \htmlspecialchars(\str_replace(['"', "'", '(', ')'], '', $pfad), ENT_QUOTES);
	return '<span class="' . $klasse . '" style="--oco-glyph: url(' . $url . ')" aria-hidden="true"></span>';
};
/**
 * Der Sprung in die Dateiansicht - mit markierter Zeile; ein Ordner wird
 * betreten.
 *
 * Hervorgehoben wird eine Zeile in der Dateiliste über scrollto=<Name>
 * (apps/files/js/app.js reicht den Wert als scrollTo an die Liste, die rollt
 * hin und markiert die Zeile).
 *
 * Die Adresse steht schon in ihrer endgültigen Form da. Früher trug sie
 * fileid: Darauf antwortet die Dateiansicht mit einer Weiterleitung auf genau
 * diese Form (ViewController::showFile) - jeder Klick auf Start kostete eine
 * zweite volle Anfrage (gemessen 03.12.2026: rund 50 ms auf der Testinstanz,
 * 130 bis 180 ms hinter dem Lastverteiler). Die Kennung reist als fid mit:
 * Liegt die Datei nicht mehr dort, sucht die Dateiliste sie darüber
 * (apps/files/js/filelist.js, _sucheUeberKennung).
 */
$dateiLink = static function (array $eintrag): string {
	$ansicht = \OC::$server->getURLGenerator()->linkToRoute('files.view.index');
	if (!empty($eintrag['folder'])) {
		return $ansicht . '?dir=' . \rawurlencode(\rtrim($eintrag['dir'], '/') . '/' . $eintrag['name']);
	}
	return $ansicht
		. '?dir=' . \rawurlencode($eintrag['dir'])
		. '&scrollto=' . \rawurlencode($eintrag['name'])
		. '&fid=' . (int)$eintrag['id'];
};

/**
 * Die Datei wirklich oeffnen, nicht nur zu ihr springen.
 *
 * Derselbe Weg wie oben, dazu openfile=<Name>: die Dateiliste fuehrt danach
 * die Standardaktion aus (FileList#openFileByName). Welcher Betrachter das
 * ist - Medienbetrachter, Texteditor, Galerie, Office - entscheidet damit
 * weiterhin die Dateiliste und nicht die Startseite.
 */
$oeffnenLink = static function (array $eintrag) use ($dateiLink): string {
	if (!empty($eintrag['folder'])) {
		// Ein Ordner wird betreten; dafuer reicht der Sprung.
		return $dateiLink($eintrag);
	}
	// back=dashboard: nach dem Schliessen des Betrachters geht es zurueck auf die
	// Startseite, statt in "Alle Dateien" stehen zu bleiben. Der Wert ist kein
	// freier Verweis, sondern ein Name aus einer festen Liste - eine offene
	// Weiterleitung kann daraus nicht werden.
	return $dateiLink($eintrag) . '&openfile=' . \rawurlencode($eintrag['name']) . '&back=dashboard';
};

/**
 * Herunterladen - genau die Wege, die die Dateiliste selbst nimmt.
 *
 * Einzelne Datei über WebDAV (der Server schickt sie als Anhang), Ordner als
 * ZIP über apps/files/ajax/download.php. Beides sind bestehende Endpunkte;
 * für die Start-Ansicht kommt kein einziger neuer dazu.
 */
$downloadLink = static function (array $eintrag): string {
	$erzeuger = \OC::$server->getURLGenerator();
	if (!empty($eintrag['folder'])) {
		return $erzeuger->linkTo('files', 'ajax/download.php', [
			'dir'   => $eintrag['dir'],
			'files' => $eintrag['name'],
		]);
	}
	// Wie OCA.Files.Files.getDownloadUrl: jeder Pfadteil einzeln kodiert,
	// damit der Schrägstrich Trenner bleibt und nicht im Namen landet.
	$teile = \array_filter(
		\explode('/', \trim($eintrag['dir'] . '/' . $eintrag['name'], '/')),
		static fn (string $t): bool => $t !== ''
	);
	return $erzeuger->linkTo('', 'remote.php') . '/webdav/'
		. \implode('/', \array_map('rawurlencode', $teile));
};

/**
 * Teilen - die vorhandene Freigabe-Oberfläche der Dateiansicht.
 *
 * Die Dateien-App wertet 'scrollto' und 'details' aus (apps/files/js/app.js
 * reicht sie als scrollTo/detailTabId an die Liste weiter): sie springt zur
 * Datei und öffnet das Seitenpanel auf dem Freigabe-Reiter. Damit braucht die
 * Start-Ansicht keine eigene Freigabemaske und keinen eigenen Endpunkt.
 */
$teilenLink = static function (array $eintrag): string {
	return \OC::$server->getURLGenerator()->linkToRoute('files.view.index')
		. '?dir=' . \rawurlencode($eintrag['dir'])
		. '&scrollto=' . \rawurlencode($eintrag['name'])
		. '&details=shareTabView';
};

/**
 * „Neu mit dir geteilt“ (IA 1.5): die jüngsten eingehenden Freigaben.
 *
 * Als Abschnitt gebaut, weil er bei Gästen vor „Zuletzt verwendet“ steht,
 * sonst danach (IA 1.11). Ohne Freigaben entfällt er. Ausstehende tragen
 * „Freigabe annehmen“ (dashboard.js, POST …/shares/pending/{id}); ihr Name
 * ist noch kein Verweis, weil die Datei erst nach dem Annehmen im eigenen
 * Ordner liegt.
 */
$geteiltBlock = static function () use ($_, $l, $symbol): void {
	if (empty($_['sharedWithMe'])) {
		return;
	}
	$ansicht = \OC::$server->getURLGenerator()->linkToRoute('files.view.index');
	?>
		<section class="oco-dash-block" aria-labelledby="oco-dash-shared-title">
			<div class="oco-dash-head">
				<h2 class="oco-dash-title oco-dash-title--icon" id="oco-dash-shared-title">
					<img class="oco-icon oco-icon--nav" alt=""
						 src="<?php print_unescaped(image_path('core', 'actions/share-in.svg')); ?>">
					<?php p($l->t('Newly shared with you')); ?>
				</h2>
				<a class="oco-card-link" href="<?php p($ansicht . '?view=sharingin'); ?>">
					<?php p($l->t('Shared with you')); ?>
				</a>
			</div>
			<ul class="oco-dash-shares">
				<?php foreach ($_['sharedWithMe'] as $freigabe):
					$ziel = $freigabe['folder']
						? $ansicht . '?dir=' . \rawurlencode(\rtrim($freigabe['dir'], '/') . '/' . $freigabe['name'])
						: $ansicht . '?dir=' . \rawurlencode($freigabe['dir']) . '&scrollto=' . \rawurlencode($freigabe['name']);
					?>
					<li class="oco-dash-share">
						<img class="oco-icon oco-dash-share-icon" alt=""
							 src="<?php print_unescaped($symbol($freigabe['mime'])); ?>">
						<div class="oco-dash-share-body">
							<?php if ($freigabe['pending']): ?>
								<span class="oco-dash-share-name"><?php p($freigabe['name']); ?></span>
							<?php else: ?>
								<a class="oco-dash-share-name" href="<?php p($ziel); ?>"><?php p($freigabe['name']); ?></a>
							<?php endif; ?>
							<span class="oco-dash-share-meta">
								<?php p($l->t('Shared by %s', [$freigabe['from']])); ?> ·
								<?php p(\relative_modified_date($freigabe['stime'])); ?>
							</span>
						</div>
						<?php if ($freigabe['pending']): ?>
							<button type="button" class="oco-dash-share-accept"
									data-share-id="<?php p($freigabe['id']); ?>">
								<?php p($l->t('Accept Share')); ?>
							</button>
						<?php endif; ?>
					</li>
				<?php endforeach; ?>
			</ul>
		</section>
	<?php
};
?>
<div id="app-content" class="oco-dash-shell"
	 data-firstname="<?php p($_['firstName']); ?>"
	 data-has-activity="<?php p($_['hasActivity'] ? '1' : '0'); ?>"
	 data-neu-eintraege="<?php p(\json_encode($_['neuEintraege'] ?? [])); ?>">

	<?php /* Ablageflaeche fuers Ziehen. Sie liegt ueber der Seite und wird nur
	         sichtbar, waehrend wirklich Dateien ueber dem Fenster haengen -
	         deshalb hidden im Markup und kein Dauer-Rahmen im Bild. */ ?>
	<?php if ($_['canCreate']): ?>
	<div class="oco-dash-drop" id="oco-dash-drop" hidden aria-hidden="true">
		<div class="oco-dash-drop-inner">
			<img class="oco-dash-drop-icon" alt=""
				 src="<?php print_unescaped(image_path('core', 'actions/upload.svg')); ?>">
			<p class="oco-dash-drop-text"><?php p($l->t('Drop files here to upload them')); ?></p>
		</div>
	</div>
	<?php endif; ?>

	<div class="oco-dash">

		<?php /* --- Speicher fast voll (IA 1.6) ------------------------------
		         Nur ab 90 % eines festen Kontingents. Der Balken unten in der
		         Seitenleiste zeigt es sonst nur über seine Farbe. */ ?>
		<?php if (!empty($_['storage'])): ?>
		<p class="warning oco-dash-speicher">
			<?php p($l->t('%1$s of %2$s used', [$_['storage']['used'], $_['storage']['total']])); ?>
			<?php if ($_['hasTrash']): ?>
				· <a href="<?php p(\OC::$server->getURLGenerator()->linkToRoute('files.view.index') . '?view=trashbin'); ?>"><?php p($l->t('Deleted files')); ?></a>
			<?php endif; ?>
		</p>
		<?php endif; ?>

		<?php /* --- Neueste Ankündigung (IA 1.7) -----------------------------
		         Vom Server (PageController::neuesteAnkuendigung), nur wenn
		         eine jünger als 14 Tage ist. Höchstens eine Tipp-Karte je Seite. */ ?>
		<?php if ($_['announcement'] !== null): ?>
		<section class="oco-dash-tipp" id="oco-dash-ankuendigung" aria-labelledby="oco-dash-tipp-title">
			<div class="oco-dash-head">
				<h2 class="oco-dash-title" id="oco-dash-tipp-title"><?php p($_['announcement']['subject']); ?></h2>
				<a class="oco-card-link"
				   href="<?php p(\OC::$server->getURLGenerator()->linkToRoute('announcementcenter.page.index')); ?>">
					<?php p($l->t('All announcements')); ?>
				</a>
			</div>
			<p class="oco-dash-tipp-text"><?php p($_['announcement']['message']); ?></p>
			<p class="oco-dash-tipp-meta"><?php p($_['announcement']['meta']); ?></p>
		</section>
		<?php endif; ?>

		<?php
		if ($_['isGuest']) {
			$geteiltBlock();
		}
		?>

		<?php /* --- Zuletzt verwendet -------------------------------------
		         Leer entfällt der Block (IA 1.10): ein neues Konto sieht einen
		         Leerzustand in „Meine Dateien“ statt drei Hinweissätzen. */ ?>
		<?php if (!empty($_['recent']) || !empty($_['recentChanged'])): ?>
		<?php
		/* Die Kachel öffnet die Datei (openfile), sie springt nicht nur hin:
		   hier will man weiterarbeiten. Die Zeit unter dem Namen ist die, nach
		   der die Liste sortiert: zuletzt verwendet (Öffnen oder Ändern) bzw.
		   zuletzt geändert. */
		$kachel = static function (array $eintrag, int $zeit) use ($oeffnenLink, $glyph): void { ?>
					<a class="oco-dash-card" href="<?php p($oeffnenLink($eintrag)); ?>"
					   data-preview="<?php p('/' . $eintrag['path']); ?>"
					   data-mime="<?php p($eintrag['mime']); ?>"
					   data-mtime="<?php p((int)$eintrag['mtime']); ?>">
						<span class="oco-dash-card-preview">
							<?php print_unescaped($glyph($eintrag)); ?>
						</span>
						<?php /* title: Der Name endet nach zwei Zeilen (dashboard.css), hier steht er ganz. */ ?>
						<span class="oco-dash-card-name" title="<?php p($eintrag['name']); ?>"><?php p($eintrag['name']); ?></span>
						<span class="oco-dash-card-meta">
							<?php p(\OC_Helper::humanFileSizeForDisplay($eintrag['size'])); ?> ·
							<?php p(\relative_modified_date($zeit)); ?>
						</span>
					</a>
		<?php }; ?>
		<section class="oco-dash-block oco-dash-recent" aria-labelledby="oco-dash-recent-title">
			<?php /* Der Titel ist die Auswahl: „Zuletzt verwendet“ (Öffnen zählt
			         mit) oder „Zuletzt geändert“ (nur Änderungen) - zwei
			         verschiedene Fragen (Nutzerwunsch 02.12.2026). */ ?>
			<h2 class="oco-dash-title" id="oco-dash-recent-title">
				<select class="oco-dash-title-select" id="oco-dash-recent-mode"
						aria-label="<?php p($l->t('Show recently used or recently changed files')); ?>">
					<option value="used"<?php if ($_['recentMode'] === 'used') { print_unescaped(' selected'); } ?>><?php p($l->t('Recently used')); ?></option>
					<option value="changed"<?php if ($_['recentMode'] === 'changed') { print_unescaped(' selected'); } ?>><?php p($l->t('Recently changed')); ?></option>
				</select>
			</h2>
			<?php foreach (['used' => $_['recent'], 'changed' => $_['recentChanged']] as $art => $liste): ?>
			<div class="oco-dash-cards" data-recent-list="<?php p($art); ?>"<?php if ($art !== $_['recentMode']) { print_unescaped(' hidden'); } ?>>
				<?php foreach ($liste as $eintrag): ?>
					<?php $kachel($eintrag, $art === 'used' ? (int)($eintrag['used'] ?? $eintrag['mtime']) : (int)$eintrag['mtime']); ?>
				<?php endforeach; ?>
			</div>
			<?php endforeach; ?>
		</section>
		<?php endif; ?>

		<?php
		if (!$_['isGuest']) {
			$geteiltBlock();
		}
		?>

		<?php /* --- Angeheftet (leer: entfällt, IA 1.10) ---------------------- */ ?>
		<?php if (!empty($_['pinned'])): ?>
		<section class="oco-dash-block" aria-labelledby="oco-dash-pinned-title">
			<h2 class="oco-dash-title oco-dash-title--icon" id="oco-dash-pinned-title">
				<img class="oco-icon oco-icon--star-active" alt=""
					 src="<?php print_unescaped(image_path('core', 'actions/starred.svg')); ?>">
				<?php p($l->t('Pinned')); ?>
			</h2>
			<div class="oco-dash-chips">
				<?php foreach ($_['pinned'] as $eintrag): ?>
					<a class="oco-dash-chip" href="<?php p($dateiLink($eintrag)); ?>">
						<img class="oco-icon" alt="" src="<?php print_unescaped($symbol($eintrag['mime'])); ?>">
						<?php p($eintrag['name']); ?>
					</a>
				<?php endforeach; ?>
			</div>
		</section>
		<?php endif; ?>

		<?php /* --- Meine Dateien --------------------------------------------
		         Die Karte hieß "Alle Dateien" und zeigte doch nur einen
		         Ausschnitt: die oberste Ebene des Benutzerverzeichnisses,
		         Ordner zuerst, höchstens acht Zeilen (FeedService::
		         getRootListing). "Alle Dateien" heißt im Produkt aber die
		         Ansicht der Dateien-App, die wirklich den ganzen Baum zeigt -
		         an dieser Karte war der Name schlicht falsch. Jetzt steht dort
		         "Meine Dateien", die Gesamtzahl daneben, und der Verweis am
		         rechten Rand führt in die Ansicht, die "Alle Dateien" zu
		         Recht heißt. */ ?>
		<section class="oco-dash-block oco-dash-block--grow" aria-labelledby="oco-dash-files-title">
			<div class="oco-card oco-dash-table-card">
				<div class="oco-card-head">
					<?php /* Als Überschrift ausgewiesen, aber weiterhin ein span:
				         die beiden anderen Blöcke tragen <h2 class="oco-dash-title">,
				         und ohne Rolle fehlte dieser Karte der Eintrag in der
				         Überschriftenliste der Sprachausgabe. Ein echtes <h2>
				         brächte eigene Ränder in den Kartenkopf - die Rolle
				         kostet nichts am Bild. */ ?>
				<span class="oco-card-title" id="oco-dash-files-title"
					  role="heading" aria-level="2"><?php p($l->t('My files')); ?></span>
					<?php if ((int)$_['entryCount'] > 0): ?>
					<span class="oco-card-count">·
						<?php p($l->n('%n entry', '%n entries', (int)$_['entryCount'])); ?>
					</span>
					<?php endif; ?>
					<?php /* Ohne Anlegerecht im Stammordner (Gäste) gibt es weder
					         Feld noch „Neu“ in der Seitenleiste
					         (TemplateLayout::neuZustand). */ ?>
					<?php if ($_['canCreate']): ?>
					<?php /* Hochladen: der Knopf oeffnet die Dateiauswahl, das
					         Ziehen auf die Seite legt die Dateien im Wurzelordner ab
					         (dashboard.js, Abschnitt "Hochladen"). Beides geht ueber
					         den Uploader der Dateiliste (apps/files/js/file-upload.js). */ ?>
					<?php /* Das Feld wird nur vom Menue aus angeklickt („Hochladen“ im
					         Menü „Neu“, apps/files/js/neu.js): es traegt
					         deshalb tabindex="-1" und aria-hidden. Ohne beides stand
					         es als namenloses Bedienelement in der Tabfolge, und der
					         Fokusring landete bei x = -9756 - also ausserhalb des
					         Bildes (gemessen mit tests/visual/barrierefreiheit.js). */ ?>
					<input type="file" id="file_upload_start" class="hidden-visually" multiple
						   tabindex="-1" aria-hidden="true">
					<?php endif; ?>
					<a class="oco-card-link"
					   href="<?php p(\OC::$server->getURLGenerator()->linkToRoute('files.view.index')); ?>">
						<?php p($l->t('All files')); ?>
					</a>
				</div>

				<?php /* Die Auswahlleiste des Entwurfs - dieselbe, die die
				         Dateiliste zeigt (core/js/owncloud-online-screens.js
				         baut sie dort). Sie steht schon hier im Markup, damit
				         ihre Texte durch die Übersetzungsschicht laufen;
				         sichtbar wird sie erst, wenn etwas ausgewählt ist.

				         "Teilen" trägt hidden: eine Sammelfreigabe kennt der
				         Server nicht, der Knopf erscheint nur bei genau einer
				         Zeile - genauso hält es die Dateiliste. */ ?>
				<div class="oco-selectbar oco-dash-selectbar" role="toolbar" hidden
					 aria-label="<?php p($l->t('Actions for the selected files')); ?>">
					<span class="oco-selectbar-count"></span>
					<div class="oco-selectbar-actions">
						<button type="button" class="oco-selectbar-action" data-action="download">
							<img class="oco-icon oco-icon--on-dark" alt=""
								 src="<?php print_unescaped(image_path('core', 'actions/download.svg')); ?>">
							<span><?php p($l->t('Download')); ?></span>
						</button>
						<button type="button" class="oco-selectbar-action" data-action="share" hidden>
							<img class="oco-icon oco-icon--on-dark" alt=""
								 src="<?php print_unescaped(image_path('core', 'actions/share.svg')); ?>">
							<span><?php p($l->t('Share')); ?></span>
						</button>
					</div>
				</div>

				<?php /* Keine nachgebaute ARIA-Tabelle mehr: role="row" auf dem
				         <a> ueberschrieb dessen Verweisrolle - die Sprachausgabe
				         meldete "Zeile", und dass sich der Eintrag oeffnen
				         laesst, erfuhr niemand. Was hier steht, ist eine Liste
				         anklickbarer Eintraege; die Spaltenkoepfe sind dabei
				         reine Optik.

				         Das aria-hidden saß früher am ganzen Kopf. Seit dort
				         das Kästchen "Alle auswählen" steht, geht das nicht
				         mehr: ein Bedienelement in einem versteckten Zweig ist
				         für die Sprachausgabe unsichtbar und trotzdem mit der
				         Tastatur erreichbar. Versteckt sind jetzt nur noch die
				         Spaltentitel - genau das, was gemeint war. */ ?>
				<?php if (empty($_['entries'])): ?>
				<?php /* Ein Leerzustand für das neue Konto (IA 1.10, MASSSTAB 3.7)
				         statt Spaltenköpfen über „Keine Dateien“. Die gestrichelte
				         Fläche steht nur, wo abgelegt werden kann. */ ?>
				<div class="emptyfilelist emptycontent oco-dash-leer<?php if (!$_['canCreate']) {
					p(' oco-dash-leer--fest');
				} ?>">
					<div class="icon-folder"></div>
					<h2><?php p($l->t('No files yet')); ?></h2>
					<?php if ($_['canCreate']): ?>
					<div class="oco-dash-leer-knoepfe">
						<button type="button" class="primary" data-action="upload"><?php p($l->t('Upload files')); ?></button>
						<button type="button" data-action="ordner"><?php p($l->t('New folder')); ?></button>
					</div>
					<?php endif; ?>
				</div>
				<?php else: ?>
				<div class="oco-table">
					<div class="oco-table-head">
						<span class="oco-col oco-col--pick">
							<input type="checkbox" class="checkbox oco-dash-pick-all" id="oco-dash-pick-all">
							<label for="oco-dash-pick-all">
								<span class="hidden-visually"><?php p($l->t('Select all')); ?></span>
							</label>
						</span>
						<span class="oco-col oco-col--icon" aria-hidden="true"></span>
						<span class="oco-col oco-col--name" aria-hidden="true"><?php p($l->t('Name')); ?></span>
						<span class="oco-col oco-col--shared" aria-hidden="true"><?php p($l->t('Shared with')); ?></span>
						<span class="oco-col oco-col--size" aria-hidden="true"><?php p($l->t('Size')); ?></span>
						<span class="oco-col oco-col--mtime" aria-hidden="true"><?php p($l->t('Modified')); ?></span>
						<span class="oco-col oco-col--actions" aria-hidden="true"></span>
					</div>
					<?php foreach ($_['entries'] as $eintrag): ?>
						<?php $kennung = (int)$eintrag['id']; ?>
						<?php /* data-mime traegt der Zeile den Typ nach: das JS holt fuer
						         Bilder dieselbe Miniatur, die auch die Dateiliste zeigt,
						         und tauscht sie gegen das Typsymbol. Ohne den Wert stand
						         auf der Startseite ein graues Bildsymbol, waehrend
						         dieselbe Datei unter "Alle Dateien" ihre Vorschau hatte. */ ?>
						<div class="oco-table-row<?php if (!empty($eintrag['neu'])) {
							p(' oco-is-neu');
						} ?>"
							 data-name="<?php p($eintrag['name']); ?>"
							 data-dir="<?php p($eintrag['dir']); ?>"
							 data-mime="<?php p($eintrag['mime']); ?>"
							 data-mtime="<?php p((int)$eintrag['mtime']); ?>"
							 data-folder="<?php p(!empty($eintrag['folder']) ? '1' : '0'); ?>">
							<span class="oco-col oco-col--pick">
								<input type="checkbox" class="checkbox oco-dash-pick"
									   id="oco-dash-pick-<?php p($kennung); ?>">
								<?php /* Der Name steht in einem span im Label, nicht
								         als Klasse am Label selbst: hidden-visually am
								         Label würde dessen ::before mitnehmen - und
								         genau das ist die sichtbare Box. */ ?>
								<label for="oco-dash-pick-<?php p($kennung); ?>">
									<span class="hidden-visually"><?php p($eintrag['name']); ?></span>
								</label>
							</span>
							<?php /* Die Zeile öffnet die Datei wie die Kachel darüber
							         (früher sprang sie nur in die Dateiliste, geöffnet
							         wurde erst mit einem zweiten Klick dort); ein Ordner
							         wird betreten. */ ?>
							<a class="oco-row-link" href="<?php p($oeffnenLink($eintrag)); ?>">
								<span class="oco-col oco-col--icon">
									<img class="oco-file-icon" alt="" src="<?php print_unescaped($symbol($eintrag['mime'])); ?>">
								</span>
								<span class="oco-col oco-col--name"><?php p($eintrag['name']); ?></span>
								<span class="oco-col oco-col--shared">
									<?php
									$namen = [];
									foreach ($eintrag['sharedWith'] as $s) {
										$namen[] = $s['type'] === 'link' ? $l->t('Link') : $s['label'];
									}
			p(\implode(', ', $namen));
			?>
								</span>
								<span class="oco-col oco-col--size">
									<?php p($eintrag['folder'] ? '' : \OC_Helper::humanFileSizeForDisplay($eintrag['size'])); ?>
								</span>
								<span class="oco-col oco-col--mtime">
									<?php p(\relative_modified_date($eintrag['mtime'])); ?>
								</span>
							</a>
							<span class="oco-col oco-col--actions">
								<?php /* Der Dateiname steht im Knopf, nicht bloß
								         "Aktionen": acht gleichnamige Knöpfe
								         untereinander sagen der Sprachausgabe nichts
								         darüber, welche Zeile sie bedienen. */ ?>
								<button type="button" class="oco-row-menu"
										aria-haspopup="true" aria-expanded="false"
										aria-controls="oco-dash-menu-<?php p($kennung); ?>">
									<img class="oco-icon oco-icon--action" alt=""
										 src="<?php print_unescaped(image_path('core', 'actions/more.svg')); ?>">
									<span class="hidden-visually"><?php p($l->t('Actions')); ?> · <?php p($eintrag['name']); ?></span>
								</button>
								<?php /* Echte Verweise, keine leeren Anker: beide Ziele
								         stehen fertig im Markup, lassen sich in einem
								         neuen Tab öffnen und brauchen kein Skript, um
								         zu wissen, wohin sie zeigen. */ ?>
								<div class="oco-row-actions" id="oco-dash-menu-<?php p($kennung); ?>" role="menu" hidden
									 aria-label="<?php p($l->t('Actions')); ?> · <?php p($eintrag['name']); ?>">
									<a class="oco-row-action" role="menuitem" data-action="open"
									   href="<?php p($oeffnenLink($eintrag)); ?>">
										<img class="oco-icon oco-icon--action" alt=""
											 src="<?php print_unescaped(image_path('core', 'actions/toggle.svg')); ?>">
										<?php p($eintrag['folder'] ? $l->t('Open folder') : $l->t('Open')); ?>
									</a>
									<a class="oco-row-action" role="menuitem" data-action="download"
									   href="<?php p($downloadLink($eintrag)); ?>">
										<img class="oco-icon oco-icon--action" alt=""
											 src="<?php print_unescaped(image_path('core', 'actions/download.svg')); ?>">
										<?php p($l->t('Download')); ?>
									</a>
									<a class="oco-row-action" role="menuitem" data-action="share"
									   href="<?php p($teilenLink($eintrag)); ?>">
										<img class="oco-icon oco-icon--action" alt=""
											 src="<?php print_unescaped(image_path('core', 'actions/share.svg')); ?>">
										<?php p($l->t('Share')); ?>
									</a>
								</div>
							</span>
						</div>
					<?php endforeach; ?>
				</div>
				<?php endif; ?>
			</div>
		</section>
	</div>

	<?php /* Platz fuer Bloecke anderer Apps. Sie haengen sich ueber das
	         Ereignis 'OCA\Dashboard::loadAdditionalScripts' ein und schieben
	         ihren Block hier hinein. */ ?>
	<div id="oco-dash-plugins" class="oco-dash-plugins"></div>

	<?php /* --- Aktivitaet ----------------------------------------------------
	         Mit Ausgang (IA 1.8): „Alle Aktivitäten“ führt in die Activity-App,
	         die Einträge verweisen auf ihre Datei (dashboard.js). */ ?>
	<aside class="oco-activity" aria-labelledby="oco-activity-title">
		<div class="oco-dash-head">
			<h2 class="oco-dash-title oco-dash-title--icon" id="oco-activity-title">
				<img class="oco-icon oco-icon--nav" alt=""
					 src="<?php print_unescaped(image_path('core', 'actions/history.svg')); ?>">
				<?php p($l->t('Activity')); ?>
			</h2>
			<?php if ($_['hasActivity']): ?>
			<a class="oco-card-link"
			   href="<?php p(\OC::$server->getURLGenerator()->linkToRoute('activity.Activities.showList')); ?>">
				<?php p($l->t('All activities')); ?>
			</a>
			<?php endif; ?>
		</div>
		<div class="oco-activity-list" data-loading="<?php p($l->t('Loading...')); ?>">
			<p class="oco-dash-empty"><?php p($l->t('Loading...')); ?></p>
		</div>
	</aside>
</div>
