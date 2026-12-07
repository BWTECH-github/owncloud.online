<!DOCTYPE html>
<html class="ng-csp" data-placeholder-focus="false" lang="<?php p($_['language']); ?>" data-locale="<?php p($_['locale'] ?? ''); ?>" translate="no">
	<head data-requesttoken="<?php p($_['requesttoken']); ?>">
		<meta charset="utf-8">
		<?php /* Das Grundlayout lud bisher KEIN Schriftblatt: layout.user.php holt
				 fonts-jakarta und fonts-inter, layout.guest.php wenigstens
				 fonts-inter, hier stand nichts. Alles, was --oco-font-ui oder
				 --oco-font-text setzt, fiel damit auf die Systemschrift zurück -
				 die öffentliche Linkseite sah selbst dann nicht nach dem
				 Redesign aus, wenn Farben, Radien und Maße stimmten.

				 Der Preload bleibt ohne Versionsstempel (Begründung in
				 layout.user.php); die Blätter tragen ihn, weil die .htaccess
				 .css ein halbes Jahr als immutable liegen lässt. */ ?>
		<link rel="preload" href="<?php print_unescaped(\OC::$WEBROOT); ?>/core/fonts/jakarta/PlusJakartaSans-600.woff2" as="font" type="font/woff2" crossorigin>
		<link rel="preload" href="<?php print_unescaped(\OC::$WEBROOT); ?>/core/fonts/inter/Inter-400.woff2" as="font" type="font/woff2" crossorigin>
		<link rel="stylesheet" href="<?php print_unescaped(\OC::$WEBROOT); ?>/core/css/fonts-jakarta.css?v=<?php p($_['versionHash'] ?? ''); ?>">
		<link rel="stylesheet" href="<?php print_unescaped(\OC::$WEBROOT); ?>/core/css/fonts-inter.css?v=<?php p($_['versionHash'] ?? ''); ?>">
		<meta name="google" content="notranslate" />
		<title>
		<?php p((!empty($_['pageTitle']) ? $_['pageTitle'] . ' - ' : '') . $theme->getTitle()); ?>
		</title>
		<meta http-equiv="X-UA-Compatible" content="IE=edge">
		<meta name="referrer" content="never">
		<meta name="viewport" content="width=device-width, initial-scale=1">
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
	<body id="body-public" <?php
	if ($theme->getName() !== 'ownCloud') {
		// Der Name ist frei einstellbar (Theme, occ) – im Attribut maskieren.
		print_unescaped('class="theme-' . \OCP\Util::sanitizeHTML(\str_replace(' ', '-', $theme->getName())) . ' has-theme"');
	} ?> >
		<?php include('layout.noscript.warning.php'); ?>
		<?php print_unescaped($_['content']); ?>
	</body>
</html>
