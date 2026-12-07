<?php
/**
 * Testmail aus Einstellungen -> Administration -> E-Mail-Server.
 *
 * Sie ging vorher als eine Zeile unuebersetzten Klartexts hinaus ("If you
 * received this email, the settings seem to be correct.") und war damit die
 * einzige Mail der Instanz ohne Absenderbild, ohne Signatur und ohne
 * Uebersetzung - ausgerechnet die, die ein Administrator als erste zu Gesicht
 * bekommt.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 */
print_unescaped($this->inc('html.mail.header'));
?>
<p style="margin:0 0 16px;"><?php p($l->t('Hello,')); ?></p>

<p style="margin:0 0 16px;">
	<?php p($l->t('this is a test email from %s.', [$theme->getName()])); ?>
</p>

<p style="margin:0 0 16px;">
	<?php p($l->t('You are reading it, so the mail server settings of this instance are correct. No reply is needed.')); ?>
</p>
<?php
print_unescaped($this->inc('html.mail.end'));
