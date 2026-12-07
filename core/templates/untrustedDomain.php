<?php /** @var $_ array */
// Fenstertitel und h1 nennen den Fehler (WCAG 2.4.2, 1.3.1), siehe error.part.php
$this->assign('pageTitle', \rtrim((string)$l->t('You are accessing the server through an untrusted domain.'), '. '));
?>

<div class="oco-fehlerseite">
	<h1 class="oco-fehlerseite-titel"><?php p($l->t('You are accessing the server through an untrusted domain.')); ?></h1>
	<p class="oco-fehlerseite-text">
		<?php p($l->t('Please contact your administrator. If you are an administrator of this instance, configure the "trusted_domains" setting in config/config.php. ')) ?>
		<?php /* Hinweis auf das neue Fenster an den Linktext, ohne den Uebersetzungsschluessel
				 zu aendern (Gastseite ohne shell.js, siehe exception.php). */ ?>
		<?php print_unescaped(\str_replace(
			'</a>',
			'<span class="hidden-visually"> ' . $l->t('(opens in a new window)') . '</span></a>',
			$l->t('An example configuration is provided in config/config.sample.php or at the <a target="_blank" rel="noreferrer" href="%s">documentation</a>.', [link_to_docs(\OCP\Constants::DOCS_ADMIN_UNTRUSTED_DOMAIN)])
		)); ?>
	</p>
</div>
