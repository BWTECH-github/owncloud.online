<!DOCTYPE html>
<html class="ng-csp" data-placeholder-focus="false" lang="<?php p($_['language']); ?>" data-locale="<?php p($_['locale'] ?? ''); ?>" translate="no">
	<head data-requesttoken="<?php p($_['requesttoken']); ?>">
		<meta charset="utf-8">
		<!-- Fonts lokal gehostet (CSP-konform); Preload vermeidet FOUT-Verzoegerung (woff2 sonst erst nach CSS-Parse entdeckt) -->
		<?php /* Adresse folgt build-fonts.sh: die Schriften tragen den Schnitt
				 im Namen. Ohne diese Zeile zeigte der Preload nach dem Neubau
				 auf eine geloeschte Datei. Reine Adresskorrektur. */ ?>
		<link rel="preload" href="<?php print_unescaped(\OC::$WEBROOT); ?>/core/fonts/inter/Inter-400.woff2" as="font" type="font/woff2" crossorigin>
		<?php /* Versionsstempel wie in layout.user.php: das Blatt faellt unter
				 die .css-Regel der .htaccess (ein halbes Jahr, immutable).
				 Ohne Stempel behaelt ein wiederkehrender Besucher die alte
				 Fassung, die noch auf die geloeschte Inter.woff2 zeigt -
				 Schrift 404, Systemschrift-Ersatz. Reine
				 Auslieferungskorrektur, kein gestalterischer Eingriff. */ ?>
		<link rel="stylesheet" href="<?php print_unescaped(\OC::$WEBROOT); ?>/core/css/fonts-inter.css?v=<?php p($_['versionHash'] ?? ''); ?>">
		<meta name="google" content="notranslate" />
		<title>
		<?php p((!empty($_['pageTitle']) ? $_['pageTitle'] . ' - ' : '') . $theme->getTitle()); ?>
		</title>
		<meta http-equiv="X-UA-Compatible" content="IE=edge">
		<meta name="referrer" content="never">
		<meta name="viewport" content="width=device-width, initial-scale=1">
		<?php if ($theme->getiTunesAppId() !== '') {
			?>
			<meta name="apple-itunes-app" content="app-id=<?php p($theme->getiTunesAppId()); ?>">
		<?php
		} ?>
		<meta name="theme-color" content="<?php p($theme->getMailHeaderColor()); ?>">
		<?php /* sizes am ICO: sonst nimmt Chrome das ICO statt des SVG. */ ?>
		<link rel="icon" href="<?php print_unescaped(image_path('', 'favicon.ico')); ?>" sizes="32x32">
		<link rel="icon" type="image/svg+xml" href="<?php print_unescaped(image_path('', 'favicon.svg')); ?>">
		<link rel="apple-touch-icon-precomposed" href="<?php print_unescaped(image_path('', 'favicon-touch.png')); ?>">
		<?php /* Die Farbe kommt aus dem Theme, wie beim theme-color-Meta darueber -
				 fest verdrahtet lief sie bei jeder Themeaenderung auseinander. */ ?>
		<link rel="mask-icon" sizes="any" href="<?php print_unescaped(image_path('', 'favicon-mask.svg')); ?>" color="<?php p($theme->getMailHeaderColor()); ?>">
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
	<body id="<?php p($_['bodyid']);?>" <?php
			if ($theme->getName() !== 'ownCloud.online') {
				// Der Name ist frei einstellbar (Theme, occ) – im Attribut maskieren.
				print_unescaped('class="theme-' . \OCP\Util::sanitizeHTML(\str_replace(' ', '-', $theme->getName())) . ' has-theme"');
			} ?> >
		<?php include('layout.noscript.warning.php'); ?>
		<div class="wrapper">
			<div class="v-align">
				<?php if ($_['bodyid'] === 'body-login'): ?>
					<?php /* Die Marke steht mit im weissen Kasten, nicht darueber.
							 Eine h1 je Seite: Bringt der Inhalt seine eigene mit (Fehler-,
							 Wartungsseite), ist die Marke nur Text, sonst die Überschrift
							 (WCAG 1.3.1, 2.4.6). */ ?>
					<header role="banner">
						<div id="header">
							<div class="logo">
								<?php if (\stripos($_['content'], '<h1') === false): ?>
									<h1 class="hidden-visually">
										<?php print_unescaped($theme->getHTMLName()); ?>
									</h1>
								<?php else: ?>
									<p class="hidden-visually">
										<?php print_unescaped($theme->getHTMLName()); ?>
									</p>
								<?php endif; ?>
							</div>
							<div id="logo-claim"><?php print_unescaped($theme->getLogoClaim()); ?></div>
						</div>
					</header>
				<?php endif; ?>
				<?php /* Formular bzw. Meldung als Hauptbereich (Landmarke): vorher lag der
						 Inhalt außerhalb jeder Landmarke, nur Kopf und Fuß waren erreichbar. */ ?>
				<main>
					<?php print_unescaped($_['content']); ?>
				</main>
			</div>
		</div>
		<footer role="contentinfo">
			<p class="info">
				<?php print_unescaped($theme->getLongFooter()); ?>
			</p>
		</footer>
	</body>
</html>
