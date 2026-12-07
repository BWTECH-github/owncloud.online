<?php
/**
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-06-23.
 * Changes:
 *   - remove trailing whitespace in share template comment
 *   - PHP 8.4 compatibility and owncloud.online design integration
 */
/** @var $l \OCP\IL10N */
/** @var $theme OC_Defaults */
/** @var $_ array */

OCP\Util::addScript('files', 'file-upload');
OCP\Util::addStyle('files_sharing', 'public');
OCP\Util::addStyle('files_sharing', 'mobile');
OCP\Util::addScript('files_sharing', 'public');
/* Die Anzeige der Linkseite: Name der Freigabe in der Brotkrume, Beschriftung
   des Neu-Knopfs, Kartenkopf, Ziehflaeche. Das Blatt dazu liegt in core
   (owncloud-online-public.css), weil TemplateLayout::designLayerLast() nur
   core-Namen ans Ende sortiert; das Skript hat diesen Zwang nicht und liegt
   deshalb bei der Seite, die es bedient - kein Filter, kein Kernumbau, und es
   laedt nur dort, wo es etwas tut. */
OCP\Util::addScript('files_sharing', 'public-design');
OCP\Util::addScript('files', 'fileactions');
OCP\Util::addScript('files', 'fileactionsmenu');
OCP\Util::addScript('files', 'jquery.fileupload');

// JS required for folders
OCP\Util::addStyle('files', 'files');
OCP\Util::addStyle('files', 'upload');
OCP\Util::addScript('files', 'filesummary');
OCP\Util::addScript('files', 'breadcrumb');
OCP\Util::addScript('files', 'fileinfomodel');
OCP\Util::addScript('files', 'newfilemenu');
OCP\Util::addScript('files', 'files');
OCP\Util::addScript('files', 'filelist');
OCP\Util::addScript('files', 'keyboardshortcuts');
OCP\Util::addScript('files', 'fileactionsapplicationselectmenu');

// OpenGraph Support: http://ogp.me/
OCP\Util::addHeader('meta', ['property' => "og:title", 'content' => $theme->getName() . ' - ' . $theme->getSlogan()]);
OCP\Util::addHeader('meta', ['property' => "og:description", 'content' => $l->t('%s is publicly shared', [$_['filename']])]);
OCP\Util::addHeader('meta', ['property' => "og:site_name", 'content' => $theme->getName()]);
OCP\Util::addHeader('meta', ['property' => "og:url", 'content' => $_['shareUrl']]);
OCP\Util::addHeader('meta', ['property' => "og:type", 'content' => "object"]);
OCP\Util::addHeader('meta', ['property' => "og:image", 'content' => $_['previewImage']]);
// Fenstertitel nennt die Freigabe: „<Datei- oder Ordnername> - owncloud.online“
// (WCAG 2.4.2). In Unterordnern setzt ihn die Dateiliste (js/public.js).
$this->assign('pageTitle', $_['filename']);
?>

<?php if ($_['previewSupported']): /* This enables preview images for links (e.g. on Facebook, Google+, ...)*/?>
	<link rel="image_src" href="<?php p($_['previewImage']); ?>" />
<?php endif; ?>

<div id="notification-container">
	<?php /* Live-Region statisch (siehe layout.user.php): muss vor der ersten Meldung im DOM stehen. */ ?>
	<div id="notification" aria-live="polite" aria-atomic="false" style="display: none;"></div>
</div>

<input type="hidden" id="filesApp" name="filesApp" value="1">
<input type="hidden" id="isPublic" name="isPublic" value="1">
<?php /* id publicDir statt dir: das Listenfeld (apps/files/templates/list.php) trägt id=dir, zwei gleiche IDs verstoßen gegen 4.1.1 (public.js liest #publicDir). */ ?>
<input type="hidden" name="dir" value="<?php p($_['dir']) ?>" id="publicDir">
<input type="hidden" name="downloadURL" value="<?php p($_['downloadURL']) ?>" id="downloadURL">
<input type="hidden" name="sharingToken" value="<?php p($_['sharingToken']) ?>" id="sharingToken">
<input type="hidden" name="filename" value="<?php p($_['filename']) ?>" id="filename">
<input type="hidden" name="mimetype" value="<?php p($_['mimetype']) ?>" id="mimetype">
<input type="hidden" name="previewSupported" value="<?php p($_['previewSupported'] ? 'true' : 'false'); ?>" id="previewSupported">
<input type="hidden" name="previewEnabled" value="<?php p($_['previewEnabled'] ? 'true' : 'false'); ?>" id="previewEnabled">
<input type="hidden" name="mimetypeIcon" value="<?php p(\OC::$server->getMimeTypeDetector()->mimeTypeIcon($_['mimetype'])); ?>" id="mimetypeIcon">
<input type="hidden" name="filesize" value="<?php p($_['nonHumanFileSize']); ?>" id="filesize">
<input type="hidden" name="maxSizeAnimateGif" value="<?php p($_['maxSizeAnimateGif']); ?>" id="maxSizeAnimateGif">
<input type="hidden" name="sharePermission" value="<?php p($_['sharePermission']); ?>" id="sharePermission">

<header>
	<div id="header" class="<?php p((isset($_['folder']) ? 'share-folder' : 'share-file')) ?>" data-protected="<?php p($_['protected']) ?>"
		 data-owner-display-name="<?php p($_['displayName']) ?>" data-owner="<?php p($_['owner']) ?>" data-name="<?php p($_['filename']) ?>">
		<a href="<?php print_unescaped(link_to('', 'index.php')); ?>" title="" id="owncloud-public">
			<?php /* Die Ueberschrift war leer: das Logo kommt als Hintergrund
					 aus dem Blatt, im Element selbst stand nichts. Eine leere
					 h1 ist fuer eine Sprachausgabe eine Ueberschrift ohne
					 Inhalt (WCAG 1.3.1) - und die Seite hat sonst keine.
					 Sichtbar aendert sich nichts, der Name steht abseits. */ ?>
			<h1 class="logo-icon">
				<span class="hidden-visually"><?php print_unescaped($theme->getHTMLName()); ?></span>
			</h1>
		</a>

		<div id="logo-claim" style="display:none;"><?php print_unescaped($theme->getLogoClaim()); ?></div>
		<?php
			if ($_['canDownload']) {
				?>
		<div class="header-right">
			<?php /* Der Behaelter samt span#details wird ausgegeben, sobald
					 heruntergeladen werden darf - AUCH wenn kein Knopf darin
					 steht. apps/federatedfilesharing/js/public.js haengt sich
					 an '#header #details' und scheitert sonst STILL: der
					 Knopf "Hinzufuegen <Host>" verschwaende ersatzlos, ohne
					 Fehlermeldung und ohne Konsolenausgabe. Die Bedingung
					 steht deshalb am Anker, nicht am Behaelter. */ ?>
			<span id="details">
				<?php if (isset($_['folder'])): ?>
					<?php /* Nur beim Ordner-Link: dort ist das der einzige
							 Weg, alles auf einmal zu holen (public.js biegt den
							 Klick auf FileList.getDownloadUrl um). Bei einem
							 DATEI-Link war er der Zwilling des Knopfes in der
							 Karte - zwei Anker auf dieselbe Adresse, und der
							 hier stiess ausserdem an den Fensterrand.
							 Geloescht, nicht versteckt. */ ?>
					<a href="<?php p($_['downloadURL']); ?>" id="download" class="button">
						<img class="svg" alt="" src="<?php print_unescaped(image_path("core", "actions/download.svg")); ?>"/>
						<span id="download-text"><?php p($l->t('Download'))?></span>
					</a>
				<?php endif; ?>
			</span>
		</div>
		<?php
			} ?>
	</div>
</header>
<div id="content-wrapper">
	<?php /* Hauptbereich (Landmarke) der Linkseite; Kopf und Fuß stehen daneben */ ?>
	<div id="content" role="main">
		<div id="preview">
			<?php if (isset($_['folder'])): ?>
				<?php print_unescaped($_['folder']); ?>
			<?php else: ?>
				<?php if ($_['previewEnabled'] && \substr($_['mimetype'], 0, \strpos($_['mimetype'], '/')) == 'video'): ?>
					<div id="imgframe">
						<video tabindex="0" controls="" preload="none" style="max-width: <?php p($_['previewMaxX']); ?>px; max-height: <?php p($_['previewMaxY']); ?>px">
							<source src="<?php p($_['downloadURL']); ?>" type="<?php p($_['mimetype']); ?>" />
						</video>
					</div>
				<?php else: ?>
					<!-- Preview frame is filled via JS to support SVG images for modern browsers -->
					<div id="imgframe"></div>
				<?php endif; ?>
				<?php /* Name und Groesse stehen jetzt als eigene Zeilen ueber dem
						 Knopf. Bisher standen sie NIRGENDS sichtbar, sondern nur
						 eingebacken im Knopftext "Download <Name> (Groesse)" -
						 der deutsche Katalog hat fuer 'Download %s' keine
						 Fassung, auf Deutsch stand dort also englischer Text,
						 und der Name wurde von einem Ellipsis-Notnagel in
						 public.css abgeschnitten.
						 Die Seite behaelt genau eine h1 (die visuell versteckte
						 Marke oben) und bekommt darunter diese h2 - die
						 Ueberschriftenordnung stimmt (WCAG 1.3.1). */ ?>
				<h2 class="oco-public-title"><?php p($_['filename']); ?></h2>
				<p class="oco-public-meta"><?php p($_['fileSize']); ?></p>
				<div class="directDownload">
					<a href="<?php p($_['downloadURL']); ?>" id="downloadFile" class="button">
						<img class="svg" alt="" src="<?php print_unescaped(image_path("core", "actions/download.svg")); ?>"/>
						<?php p($l->t('Download'))?>
					</a>
				</div>
				<div class="directLink">
					<label for="directLink"><?php p($l->t('Direct link')) ?></label>
					<?php /* Mehrzeilig und schreibgeschützt: die Adresse bricht um,
							 statt im einzeiligen Feld rechts abgeschnitten zu werden
							 (bis 140 Pixel bei 320 bis 390). Ein Klick wählt sie
							 weiter ganz aus (js/public.js). */ ?>
					<textarea id="directLink" readonly rows="2" spellcheck="false"><?php p($_['downloadURL']); ?></textarea>
				</div>
			<?php endif; ?>
		</div>
	</div>
	<footer>
		<p class="info">
			<?php print_unescaped($theme->getLongFooter()); ?>
		</p>
	</footer>
</div>
