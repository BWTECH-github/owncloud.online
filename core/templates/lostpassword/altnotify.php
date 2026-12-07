<?php
/**
 * Textfassung der Bestaetigung nach einer Passwortaenderung; folgt notify.php.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 */
print_unescaped($l->t('Hello,'));
print_unescaped("\n\n");
print_unescaped($l->t('the password of your account at %s has been changed.', [$theme->getName()]));
print_unescaped("\n\n");
print_unescaped($l->t('If it was not you, please contact your administrator right away.'));
print_unescaped("\n\n");
print_unescaped($this->inc('plain.mail.footer'));
