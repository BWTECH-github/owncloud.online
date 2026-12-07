<?php
/** @var $l \OCP\IL10N */
/** @var $_ array */
/* @var $error boolean */
$error = $_['error'];
/* @var $error_message string */
$error_message = $_['error_message'];
/* @var $provider OCP\Authentication\TwoFactorAuth\IProvider */
$provider = $_['provider'];
/* @var $template string */
$template = $_['template'];
// Fenstertitel „Bestätigung in zwei Schritten - owncloud.online“ (WCAG 2.4.2)
$this->assign('pageTitle', $l->t('Two-step verification'));
?>

<fieldset class="warning">
		<legend><strong><?php p($provider->getDisplayName()); ?></strong></legend>
		<p id="twoFactorAuthMessage"><?php p($l->t('Please authenticate using the selected factor.')) ?></p>
</fieldset>
<?php if ($error): ?>
	<?php /* two-factor-error: Ein falscher Code ist ein Fehler und steht rot
			 wie der Anmeldefehler – nicht im neutralen Kasten des Hinweises
			 darüber (beide tragen .warning). Das Codefeld des Anbieters verweist
			 per aria-describedby auf die Meldung; sie sagt, was zu tun ist
			 (WCAG 3.3.3), statt nur einen Fehler zu melden. */ ?>
	<?php if ($error_message) {
		?>
		<span id="two-factor-error" class="warning two-factor-error" role="alert"><?php p($l->t($error_message)); ?></span>
	<?php
	} else {
		?>
		<span id="two-factor-error" class="warning two-factor-error" role="alert"><?php p($l->t('The code is wrong or has expired. Enter the current code.')); ?></span>
	<?php
	}; ?>
<?php endif; ?>
<?php print_unescaped($template); ?>
<a class="two-factor-cancel" <?php print_unescaped($_['logout_attribute']); ?>><?php p($l->t('Cancel login')) ?></a>
