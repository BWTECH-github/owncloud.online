<?php
/**
 * Bestaetigung nach einer Passwortaenderung.
 *
 * Rahmen, Schrift und Farben stehen in html.mail.header.php und
 * html.mail.end.php - hier steht nur der Text.
 *
 * Die Mail bestand aus einem einzigen Satz ohne Anrede. Sie meldet eine
 * sicherheitsrelevante Aenderung; wer sie nicht selbst ausgeloest hat, muss
 * aus ihr erfahren, was zu tun ist.
 */
print_unescaped($this->inc('html.mail.header'));
?>
<p style="margin:0 0 16px;"><?php p($l->t('Hello,')); ?></p>

<p style="margin:0 0 16px;">
	<?php p($l->t('the password of your account at %s has been changed.', [$theme->getName()])); ?>
</p>

<p style="margin:0;font-size:12px;color:#5b6675;">
	<?php p($l->t('If it was not you, please contact your administrator right away.')); ?>
</p>
<?php
print_unescaped($this->inc('html.mail.end'));
