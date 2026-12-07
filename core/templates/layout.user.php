<?php
// Modified by BW-Tech GmbH for the owncloud.online redesign branch.
//
// Grundgeruest des Redesigns: linke Seitenleiste 244 statt der 45 Pixel hohen
// Kopfleiste, daneben eine weisse Kopfleiste 64. Alle bisherigen Kennungen
// bleiben erhalten (#header, #navigation, #apps, #settings, #expand,
// #expanddiv, .searchbox, #content-wrapper, #content) - Kernskripte und Apps
// haengen daran, und geaendert werden darf an den Apps nichts.
?>
<!DOCTYPE html>
<html class="ng-csp" data-placeholder-focus="false" lang="<?php p($_['language']); ?>" data-locale="<?php p($_['locale'] ?? ''); ?>" translate="no">
	<head data-user="<?php p($_['user_uid']); ?>" data-user-displayname="<?php p($_['user_displayname']); ?>" data-requesttoken="<?php p($_['requesttoken']); ?>">
		<meta charset="utf-8">
		<?php /* Der Versionsstempel muss auch hier dran: die .htaccess laesst
		         Blaetter ein halbes Jahr als 'immutable' liegen, und diese
		         beiden umgehen den Weg, auf dem TemplateLayout ihn sonst an
		         jedes Asset haengt. Ohne ihn erreicht eine ausgetauschte
		         Schrift keinen wiederkehrenden Nutzer. */ ?>
		<?php $ocoV = '?v=' . ($_['versionHash'] ?? ''); ?>
		<?php /* Die Schriftdateien selbst tragen bewusst KEINEN Stempel: der
		         Preload muss zeichengleich zu der Adresse sein, die das Blatt
		         spaeter anfordert, sonst laedt der Browser die Datei zweimal.
		         Sie fallen ohnehin unter die Wochenregel der .htaccess, nicht
		         unter 'immutable' - und eine ausgetauschte Schrift bekommt
		         einen neuen Dateinamen. */ ?>
		<!-- Fonts lokal gehostet (CSP-konform); Preload vermeidet FOUT-Verzoegerung (woff2 sonst erst nach CSS-Parse entdeckt) -->
		<link rel="preload" href="<?php print_unescaped(\OC::$WEBROOT); ?>/core/fonts/jakarta/PlusJakartaSans-600.woff2" as="font" type="font/woff2" crossorigin>
		<link rel="preload" href="<?php print_unescaped(\OC::$WEBROOT); ?>/core/fonts/inter/Inter-400.woff2" as="font" type="font/woff2" crossorigin>
		<link rel="stylesheet" href="<?php print_unescaped(\OC::$WEBROOT); ?>/core/css/fonts-jakarta.css<?php p($ocoV); ?>">
		<?php /* Inter traegt im Redesign Fliesstext, Metadaten und Spaltenkoepfe.
		         Bisher lud nur die Gastseite sie - in der Produktoberflaeche fiel
		         jeder Inter-Text auf die Systemschrift zurueck.

		         Bewusst als Verweis, nicht eingesetzt: beide Blaetter zusammen
		         sind rund 1,3 KB, fallen aber unter die immutable-Regel der
		         .htaccess (max-age=15778463) und tragen den Versionsstempel.
		         Ein wiederkehrender Besucher fordert sie damit gar nicht mehr
		         an, waehrend eingesetztes CSS in JEDER HTML-Antwort erneut
		         uebertragen wuerde - dazu zwei Dateizugriffe je Seitenaufruf. */ ?>
		<link rel="stylesheet" href="<?php print_unescaped(\OC::$WEBROOT); ?>/core/css/fonts-inter.css<?php p($ocoV); ?>">
		<meta name="google" content="notranslate" />
		<title>
			<?php
				/** @var OC_Theme $theme */
				p(!empty($_['pageTitle']) ? $_['pageTitle'] . ' - ' : '');
				p(!empty($_['application'])?$_['application'].' - ':'');
				p(!empty($_['ocoTitelGruppe']) ? $_['ocoTitelGruppe'] . ' - ' : '');
				p($theme->getTitle());
?>
		</title>
		<meta http-equiv="X-UA-Compatible" content="IE=edge">
		<meta name="referrer" content="never">
		<meta name="viewport" content="width=device-width, initial-scale=1">
		<?php if ($theme->getiTunesAppId() !== '') {
			?>
			<meta name="apple-itunes-app" content="app-id=<?php p($theme->getiTunesAppId()); ?>">
		<?php
		} ?>
		<meta name="apple-mobile-web-app-capable" content="yes">
		<meta name="apple-mobile-web-app-status-bar-style" content="black">
		<meta name="apple-mobile-web-app-title" content="<?php p((!empty($_['application']) && $_['appid']!='files')? $_['application']:$theme->getName()); ?>">
		<meta name="mobile-web-app-capable" content="yes">
		<meta name="theme-color" content="<?php p($theme->getMailHeaderColor()); ?>">
		<?php /* sizes am ICO: sonst nimmt Chrome das ICO statt des SVG. */ ?>
		<link rel="icon" href="<?php print_unescaped(image_path($_['appid'], 'favicon.ico')); ?>" sizes="32x32">
		<link rel="icon" type="image/svg+xml" href="<?php print_unescaped(image_path($_['appid'], 'favicon.svg')); ?>">
		<link rel="apple-touch-icon-precomposed" href="<?php print_unescaped(image_path($_['appid'], 'favicon-touch.png')); ?>">
		<?php /* Die Farbe kommt aus dem Theme - dieselbe Quelle wie beim
		         theme-color-Meta drei Zeilen darueber (#041e42). Fest
		         verdrahtet stand hier #370051, das Lila der Filonyx-Runde;
		         Safari faerbte damit das angeheftete Reitersymbol in einem
		         Ton, den es in dieser Oberflaeche nirgends mehr gibt. */ ?>
		<link rel="mask-icon" sizes="any" href="<?php print_unescaped(image_path($_['appid'], 'favicon-mask.svg')); ?>" color="<?php p($theme->getMailHeaderColor()); ?>">
		<link rel="manifest" href="<?php print_unescaped(image_path($_['appid'], 'manifest.json')); ?>">
		<?php foreach ($_['cssfiles'] as $cssfile): ?>
			<link rel="stylesheet" href="<?php print_unescaped($cssfile); ?>">
		<?php endforeach; ?>
		<?php foreach ($_['printcssfiles'] as $cssfile): ?>
			<link rel="stylesheet" href="<?php print_unescaped($cssfile); ?>" media="print">
		<?php endforeach; ?>
		<?php foreach ($_['jsfiles'] as $jsfile): ?>
			<script src="<?php print_unescaped($jsfile); ?>"></script>
		<?php endforeach; ?>
		<?php print_unescaped($_['headers']); ?>
	</head>
	<body id="<?php p($_['bodyid']);?>" class="oco-shell<?php
		if ($theme->getName() !== 'ownCloud.online') {
			// Der Name ist frei einstellbar (Theme, occ) – im Attribut maskieren.
			print_unescaped(' theme-' . \OCP\Util::sanitizeHTML(\str_replace(' ', '-', $theme->getName())) . ' has-theme');
		} ?>" >
		<?php include('layout.noscript.warning.php'); ?>
		<div id="notification-container">
			<?php /* Live-Region statisch: Sprachausgaben registrieren aria-live beim
			         Einfügen - die Region muss VOR der ersten Meldung existieren.
			         Kein role am Behälter (status impliziert aria-atomic=true und
			         würde bei zwei Zeilen alles wiederholen); role=status/alert
			         trägt jede Zeile selbst (js.js showHtml). */ ?>
			<div id="notification" aria-live="polite" aria-atomic="false"></div>
		</div>

		<?php /* Das Geruest steht in einem eigenen Behaelter, nicht direkt im
		         Koerper: sonst werden auch fremde Ueberlagerungen (etwa das
		         Chatfenster der KI-App) zu Rasterfeldern und legen sich ueber
		         die Seite. */ ?>
		<div class="oco-layout">

		<?php /* --- Seitenleiste ------------------------------------------------
			Traegt Marke, Primaeraktion, Navigation, Speicheranzeige und
			Benutzerzeile. Die Kennung #navigation bleibt, weil core/js/apps.js
			und mehrere Apps sie ansprechen. */ ?>
		<nav id="oco-sidebar" role="navigation" aria-label="<?php p($l->t('Main navigation')); ?>">
			<?php /* Der Name sagt, wohin der Verweis fuehrt - nicht, was das Bild
			         zeigt. Das Bild traegt deshalb einen leeren Alternativtext:
			         es wiederholt nur, was danebensteht. */ ?>
			<a href="<?php print_unescaped(link_to('', 'index.php')); ?>" id="owncloud" class="oco-brand"
			   aria-label="<?php p($l->t('%s – go to the start page', [$theme->getName()])); ?>">
				<span class="logo-icon">
					<img src="<?php print_unescaped(image_path('core', 'logo.svg')); ?>" alt="">
				</span>
			</a>

			<?php /* Der Sprunglink steht HINTER der Marke, nicht davor.
			         Vorher war er der allererste Halt: wer die Seite oeffnet
			         und einmal Tabulator drueckt, landete auf "Zum Inhalt
			         springen" statt auf dem Weg zur Startseite. Jetzt ist die
			         Marke der erste Halt und der Sprunglink der zweite - der
			         Weg an der Navigation vorbei (WCAG 2.4.1, Technik G1)
			         bleibt damit vollstaendig erhalten, er kostet nur einen
			         Tabulator mehr. Weiter nach hinten darf er nicht: dann
			         laegen die zwoelf Navigationshalte, die er ueberspringen
			         soll, schon vor ihm.
			         Er steht bewusst IN der Seitenleiste (Geschwister der
			         Marke): die Tabulatorfolge kommt aus der Dokumentordnung,
			         positive tabindex sind im ganzen Baum nirgends gesetzt und
			         wuerden die Kette zerreissen. Auf schmalen Fenstern ist die
			         Leiste geschlossen und inert - dort haengt
			         core/js/owncloud-online-shell.js (setupSidebarToggle) den
			         Link in die Kopfzeile um, statt ihn wegzunehmen: eine
			         Seite ohne Sprunglink verfehlt WCAG 2.4.1. Die frueher
			         hier beschriebene display:none-Medienabfrage ist mit C15
			         entfallen.
			         Das href zeigt auf #content-wrapper - der Rueckfall. Auf
			         welchen Behaelter der Sprung tatsaechlich geht, entscheidet
			         OCO.markSkipTarget beim Aufbau: es ist immer der, der auf
			         dieser Seite auch rollt. */ ?>
			<a class="bwt-skip-link" href="#content-wrapper"><?php p($l->t('Skip to content')); ?></a>

			<?php /* Der EINE Einstieg zum Anlegen: „Neu“ oben in der Seitenleiste,
			         auf Start und in jeder Ansicht der Dateien an derselben Stelle
			         (apps/files/js/neu.js). Das Menü ist das der Dateien-App
			         (newfilemenu.js) samt allen Einträgen der Apps; legt die laufende
			         Ansicht nichts an (Favoriten, Geteilt, Papierkorb, Tags, ein
			         Ordner ohne Schreibrecht) oder steht man auf Start, geht alles in
			         den Stammordner „Alle Dateien“.

			         ocoNeu (TemplateLayout::neuZustand): 'an' - im Stammordner darf
			         angelegt werden; 'wartet' - nur in der Dateien-App, wenn der
			         Stammordner gesperrt ist (Gäste): der Knopf erscheint dann nur
			         in Ordnern, die das Anlegen erlauben. Auf schmalen Fenstern
			         (Leiste als Schublade) hängt owncloud-online-shell.js den Platz
			         als schwebenden Knopf in die Hauptspalte (setupSidebarToggle).

			         Die Kennung bleibt #oco-upload-button: an ihr hängen die
			         Bildschirme (Leerzustand „Ordner erstellen“, Fokus nach dem
			         Upload-Panel) und die Prüfskripte. menutoggle hält den Klick
			         aus dem Schließen der Menüs heraus (core/js/js.js), damit ein
			         zweiter Klick das Menü schließt statt es neu zu öffnen. */ ?>
			<?php if (!empty($_['ocoNeu'])): ?>
			<div class="oco-neu-platz">
				<button type="button" id="oco-upload-button" class="oco-neu-knopf menutoggle"
						aria-haspopup="menu" aria-expanded="false"
						data-wurzel="<?php p($_['ocoNeu'] === 'an' ? '1' : '0'); ?>"<?php if ($_['ocoNeu'] === 'wartet'): ?> hidden<?php endif; ?>>
					<img class="oco-neu-plus" alt="" src="<?php print_unescaped(image_path('', 'actions/add.svg')); ?>">
					<span class="oco-btn-label"><?php p($l->t('New')); ?></span>
				</button>
			</div>
			<?php endif; ?>

			<?php /* Oben nur der Einstieg. Die Kennung #navigation und #apps
			         bleibt, weil core/js/apps.js und mehrere Apps daran
			         haengen - die uebrigen Apps stehen weiter unten. */ ?>
			<div id="navigation" class="oco-nav">
				<div id="apps">
					<ul>
					<?php foreach ($_['navgroups']['primary'] as $entry): ?>
						<li data-id="<?php p($entry['id']); ?>">
							<a href="<?php print_unescaped($entry['href']); ?>"
								<?php if ($entry['active']): ?> class="active" aria-current="page"<?php endif; ?>>
								<img class="app-icon" alt="" src="<?php print_unescaped($entry['icon']); ?>">
								<div class="icon-loading-dark" style="display:none;"></div>
								<span>
									<?php p($entry['name']); ?>
								</span>
							</a>
						</li>
					<?php endforeach; ?>
					</ul>
				</div>
			</div>

			<?php /* Die Seitenleiste ist im Entwurf eine Konstante: die Ansichten
			         der Dateien-App stehen auf jeder Seite. Innerhalb der App
			         liefert sie ihre eigene Navigation - dann bleibt diese Liste
			         leer (TemplateLayout::getFileViews). */ ?>
			<?php if (!empty($_['fileviews'])): ?>
			<div id="oco-fileviews" class="oco-fileviews">
				<ul>
				<?php foreach ($_['fileviews'] as $ansicht): ?>
					<li data-id="<?php p($ansicht['id']); ?>">
						<a href="<?php print_unescaped($ansicht['href']); ?>">
							<span><?php p($ansicht['name']); ?></span>
						</a>
					</li>
				<?php endforeach; ?>
				</ul>
			</div>
			<?php endif; ?>

			<?php /* Hier haengt core/js/owncloud-online-shell.js die Unternavigation
			         der laufenden App ein (Favoriten, Geteilt, Papierkorb …). Die
			         App selbst bleibt unangetastet - sie rendert weiter ihr
			         #app-navigation, es wandert nur an diese Stelle.
			         Außerhalb der Dateien steht sie als eigene Gruppe mit dem
			         Namen der App als Titel (IA 2.1) - sonst mischten sich etwa
			         die Filter der Aktivität unter die Dateiansichten. */ ?>
			<div id="oco-appnav-slot" class="oco-appnav-slot"<?php if (!empty($_['fileviews']) && $_['application'] !== ''): ?>
				 data-titel="<?php p($_['application']); ?>"<?php endif; ?>></div>

			<?php /* --- Apps: oeffnen links, verwalten in der Administration --
			     Der Entwurf zeigt links vor allem die Ansichten der Dateien.
			     Aktivierte Apps mit Navigationseintrag (Kalender, Aktivitaeten,
			     Galerie ...) brauchen trotzdem einen Weg, sie zu OEFFNEN - und
			     zwar fuer jedes Konto: Die Seite unter
			     /index.php/settings/admin?sectionid=apps ist erstens nur fuer
			     Administratoren erreichbar und zweitens die VERWALTUNG
			     (an/aus), ihre Eintraege verlinken die Apps nicht. Deshalb
			     steht die Gruppe hier fuer alle; eine Doppelung ist das nicht:
			     links wird geoeffnet, in der Administration geschaltet. */ ?>
			<?php if (!empty($_['navgroups']['apps'])): ?>
				<?php /* Die Gruppe ersetzt das Drei-Punkte-Menü des alten
				         owncloud.online eins zu eins: zu als Ausgangszustand,
				         ein Klick auf die Überschrift klappt sie auf. Die
				         Überschrift ist deshalb eine echte Schaltfläche.
				         Trägt eine App der Gruppe die aktive Ansicht, rendert
				         die Gruppe OFFEN; danach hat die gemerkte Wahl das
				         Wort (owncloud-online-shell.js, setupAppsGroup). */
				$appsGruppeOffen = false;
				foreach ($_['navgroups']['apps'] as $eintrag) {
					if (!empty($eintrag['active'])) {
						$appsGruppeOffen = true;
						break;
					}
				}
				?>
				<div class="oco-nav-gruppe oco-nav-gruppe--apps<?php if (!$appsGruppeOffen) {
					p(' oco-nav-gruppe--zu');
				} ?>">
					<h2 class="oco-nav-gruppe-titel">
						<button type="button" id="oco-apps-klapp"
								aria-expanded="<?php p($appsGruppeOffen ? 'true' : 'false'); ?>"
								aria-controls="oco-apps-liste">
							<?php /* „Menü", nicht „Apps": die Gruppe ist der Nachfolger des
							         Drei-Punkte-Menüs und trägt außer Apps auch Ziele ohne
							         eigene App-Seite (Theming). Die Kennungen bleiben
							         oco-apps-*, daran hängen Prüfskripte und fremde Apps. */ ?>
							<span><?php p($l->t('Menu')); ?></span>
							<span class="oco-nav-gruppe-pfeil" aria-hidden="true"></span>
						</button>
					</h2>
					<ul id="oco-apps-liste" <?php if (!$appsGruppeOffen) {
						print_unescaped('hidden');
					} ?>>
						<?php foreach ($_['navgroups']['apps'] as $eintrag): ?>
							<?php /* data-id wie in #navigation: die App guests blendet für
							         Gäste alles aus, was nicht auf ihrer Erlaubnisliste steht,
							         und erkennt die Einträge an dieser Kennung. */ ?>
							<li data-id="<?php p((string)($eintrag['id'] ?? '')); ?>">
								<a href="<?php print_unescaped($eintrag['href']); ?>"
								   <?php if (!empty($eintrag['active'])): ?> class="active" aria-current="page"<?php endif; ?>>
									<img src="<?php print_unescaped($eintrag['icon']); ?>" alt="" aria-hidden="true">
									<span><?php p($eintrag['name']); ?></span>
								</a>
							</li>
						<?php endforeach; ?>
					</ul>
				</div>
			<?php endif; ?>

			<div class="oco-sidebar-foot">
				<?php /* Unsichtbar statt verborgen: Der Platz steht ab dem ersten Bild,
				         die Zahlen kommen per WebDAV nach. Sonst rückte die Kontozeile
				         beim Füllen um rund 100 px nach unten (Layout-Verschiebung). */ ?>
				<div id="oco-quota" class="oco-quota oco-quota--wartet">
					<div class="oco-quota-head">
						<span class="oco-quota-title"><?php p($l->t('Storage')); ?></span>
						<span class="oco-quota-percent"></span>
					</div>
					<div class="oco-quota-bar"><div class="oco-quota-fill"></div></div>
					<div class="oco-quota-text">&nbsp;</div>
				</div>

				<?php /* Aktiv, wenn die laufende Seite ein Ziel des Kontomenüs ist
				         (Einstellungen, Benutzer): dann zeigt die Kontozeile, wo
				         man steht - der Eintrag selbst liegt im zugeklappten Menü. */
				$ocoKontoAktiv = false;
				foreach ($_['settingsnavigation'] as $ocoEintrag) {
					if (!empty($ocoEintrag['active'])) {
						$ocoKontoAktiv = true;
						break;
					}
				}
				?>
				<div id="settings" class="oco-user<?php if ($ocoKontoAktiv) {
					p(' oco-user--aktiv');
				} ?>">
					<?php /* Ein <div role="button"> meldet sich als Schaltflaeche, ohne
					         eine zu sein: kein Tastendruck loest es aus. Als echtes
					         <button> bringt es Enter und Leertaste mit. Die Kennung
					         und die Klassen bleiben - core/js/apps.js haengt daran. */ ?>
					<button type="button" id="expand" aria-haspopup="true" aria-expanded="false" class="menutoggle">
						<?php /* <span>, nicht <div>: in einem <button> ist nur
						         Textinhalt zulaessig. Browser verzeihen es,
						         gueltig ist es nicht. Klassen und Darstellung
						         bleiben - display kommt aus dem Blatt. */ ?>
						<?php if ($_['enableAvatars']): ?>
						<span class="avatardiv avatardiv-shown<?php if (empty($_['userAvatarSet'])) {
							print_unescaped(' bwt-default-avatar');
						} ?>">
							<?php if (!empty($_['userAvatarSet'])): ?>
							<img alt="" width="32" height="32"
							src="<?php p(\OC::$server->getURLGenerator()->linkToRoute('core.avatar.getAvatar', ['userId' => $_['user_uid'], 'size' => 32]));?>"
							srcset="<?php p(\OC::$server->getURLGenerator()->linkToRoute('core.avatar.getAvatar', ['userId' => $_['user_uid'], 'size' => 64]));?> 2x, <?php p(\OC::$server->getURLGenerator()->linkToRoute('core.avatar.getAvatar', ['userId' => $_['user_uid'], 'size' => 128]));?> 4x"
							>
							<?php endif; ?>
						</span>
						<?php endif; ?>
						<span class="oco-user-text">
							<span id="expandDisplayName"><?php p(\trim($_['user_displayname']) != '' ? $_['user_displayname'] : $_['user_uid']) ?></span>
							<span class="oco-user-role"><?php p($_['user_uid']); ?></span>
						</span>
						<img class="oco-user-gear" alt="" src="<?php print_unescaped(image_path('', 'actions/settings.svg')); ?>">
					</button>
					<div id="expanddiv">
					<?php /* Ein Menü im Sinne von MASSSTAB 3.5: Rollen menu/menuitem,
					         Pfeiltasten aus owncloud-online-shell.js (wireMenuKeyboard). */ ?>
					<ul role="menu" aria-labelledby="expand">
					<?php foreach ($_['settingsnavigation'] as $entry):?>
						<li role="none">
							<a href="<?php print_unescaped($entry['href']); ?>" role="menuitem"
								<?php if ($entry["active"]): ?> class="active" aria-current="page"<?php endif; ?>>
								<img alt="" src="<?php print_unescaped($entry['icon']); ?>">
								<?php p($entry['name']) ?>
							</a>
						</li>
					<?php endforeach; ?>
						<li role="none">
							<a id="logout" role="menuitem" <?php print_unescaped(OC_User::getLogoutAttribute()); ?>>
								<img alt="" src="<?php print_unescaped(image_path('', 'actions/logout.svg')); ?>">
								<?php p($l->t('Log out'));?>
							</a>
						</li>
					</ul>
					</div>
				</div>
			</div>
		</nav>

		<?php /* --- Hauptspalte: Kopfleiste und Inhalt ------------------------ */ ?>
		<div class="oco-main">
			<header role="banner">
				<div id="header">
					<?php /* Nur auf schmalen Fenstern sichtbar: klappt die Seitenleiste auf. */ ?>
					<button type="button" id="oco-sidebar-toggle" class="oco-burger" aria-controls="oco-sidebar" aria-expanded="false">
						<span class="hidden-visually"><?php p($l->t('Menu')); ?></span>
					</button>

					<?php /* Der Titel weicht der Brotkrume, sobald die App eine liefert -
					         owncloud-online-shell.js haengt sie in den Platzhalter. */ ?>
					<h1 class="header-appname oco-title">
						<?php p(!empty($_['application']) ? $_['application'] : $l->t('Apps')); ?>
					</h1>
					<div id="oco-breadcrumb-slot" class="oco-breadcrumb-slot"></div>

					<?php
						/* Name und Platzhalter des Suchfeldes sind ZWEI verschiedene
						   Texte, und beide waren falsch.

						   Der Name stand fest auf "Dateien, Ordner und Inhalte
						   durchsuchen" - auch auf der Benutzerseite, wo dasselbe Feld
						   von settings/js/users/filter.js uebernommen wird und die
						   Benutzerliste filtert. Er nennt jetzt, was das Feld an
						   DIESER Stelle wirklich tut; die aktive Einstellungsseite
						   steht in $_['settingsnavigation'] (Kennung 'core_users',
						   lib/private/legacy/app.php:497).

						   Der Platzhalter trug denselben langen Text und wurde bei
						   320 Pixeln mitten im Wort abgeschnitten ("Dateien, O").
						   Er ist jetzt kurz. Das Lange geht dabei nicht verloren: es
						   steht im Namen, den die Sprachausgabe vorliest, und dort
						   stoert keine Feldbreite. */
						$ocoSuchAbschnitt = '';
						foreach ($_['settingsnavigation'] as $ocoEintrag) {
							if (!empty($ocoEintrag['active'])) {
								$ocoSuchAbschnitt = $ocoEintrag['id'];
								break;
							}
						}
						if ($ocoSuchAbschnitt === 'core_users') {
							$ocoSuchName = $l->t('Search users');
						} elseif ($_['appid'] === 'files') {
							$ocoSuchName = $l->t('Search files, folders and contents');
						} else {
							$ocoSuchName = $l->t('Search');
						}
					?>
					<form class="searchbox" action="#" method="post" role="search" novalidate>
						<label for="searchbox" class="hidden-visually">
							<?php p($ocoSuchName);?>
						</label>
						<input id="searchbox" type="search" name="query"
							value="" required
							autocomplete="off"
							placeholder="<?php p($l->t('Search')); ?>"
							aria-label="<?php p($ocoSuchName); ?>">
						<?php /* Der Knopf zum Leeren steht IM Feld, rechts. Ein echtes
						         button: damit stimmen Rolle, Fokus, Eingabe- und
						         Leertaste von selbst. Sein Name steht am Element, das
						         Kreuz ist Hintergrundbild und damit reiner Schmuck.
						         Sichtbar wird er erst, wenn etwas im Feld steht -
						         core/js/owncloud-online-shell.js schaltet ihn. */ ?>
						<button type="button" id="oco-search-clear" class="oco-search-clear"
							hidden
							aria-label="<?php p($l->t('Clear search')); ?>"
							title="<?php p($l->t('Clear search')); ?>"></button>
					</form>

					<?php /* Rechts in der Kopfleiste: Glocke der Benachrichtigungs-App
					         (haengt sich selbst an #header) und das Bild des
					         angemeldeten Kontos. „Neu“ steht seit 01.12. oben in der
					         Seitenleiste (siehe dort) - auf jeder Seite gleich, die
					         Kopfleiste hat damit überall dieselbe Belegung. */ ?>
					<div id="oco-header-actions">
					</div>
				</div>
			</header>

			<?php /* Die Klasse sagt dem Blatt, dass hier ZWEI Spalten stehen.
			         Ohne sie muesste es das ueber :has() erraten - und auf dem
			         Telefon greifen genau hier die Regeln, die die
			         Unternavigation untereinander statt uebereinander stellen. */
			$ocoHatSubnav = ($_['subnav'] ?? '') !== ''; ?>
			<div id="content-wrapper"<?php if ($ocoHatSubnav) {
				print_unescaped(' class="oco-hat-subnav"');
			} ?>>
				<?php /* Die Unternavigation der Einstellungen, wenn die
				         laufende App sie mitbringt (heute nur der Markt).
				         Sie steht bewusst VOR und AUSSERHALB von #content:
				         die Markt-Anwendung ersetzt #content beim Montieren.
				         Auf der Einstellungsseite ist der Wert leer - dort
				         bindet die Seite dieselbe Teilvorlage selbst ein. */
					print_unescaped($_['subnav'] ?? ''); ?>
				<div id="content" class="app-<?php p($_['appid']) ?>" role="main">
					<?php print_unescaped($_['content']); ?>
				</div>
			</div>

			<?php /* --- Untere Reiterleiste (Entwurf 10, Mobil) -------------------
			     Auf schmalen Fenstern taugt die Seitenleiste nicht als
			     Hauptnavigation: sie verdeckt den Inhalt. Der Entwurf setzt
			     stattdessen eine Leiste unten mit den wichtigsten Zielen.
			     Auf breiten Fenstern ist sie per CSS entfernt - damit auch aus
			     dem Zugaenglichkeitsbaum, sonst laege dieselbe Navigation
			     doppelt vor. */ ?>
			<?php if (!empty($_['tabbar'])): ?>
			<nav class="oco-tabbar" aria-label="<?php p($l->t('Main navigation')); ?>">
				<ul>
				<?php foreach ($_['tabbar'] as $reiter): ?>
					<li>
						<a href="<?php print_unescaped($reiter['href']); ?>"
						   <?php if ($reiter['active']): ?> class="active" aria-current="page"<?php endif; ?>>
							<img class="oco-icon" alt="" src="<?php print_unescaped($reiter['icon']); ?>">
							<span><?php p($reiter['name']); ?></span>
						</a>
					</li>
				<?php endforeach; ?>
				</ul>
			</nav>
			<?php endif; ?>
		</div>

		</div><?php /* .oco-layout */ ?>
	</body>
</html>
