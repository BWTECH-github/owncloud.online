<?php
/**
 * Textfassung der Testmail; folgt testmail.php Satz fuer Satz.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 */
print_unescaped($l->t('Hello,'));
print_unescaped("\n\n");
print_unescaped($l->t('this is a test email from %s.', [$theme->getName()]));
print_unescaped("\n\n");
print_unescaped($l->t('You are reading it, so the mail server settings of this instance are correct. No reply is needed.'));
print_unescaped("\n\n");
?>
<?php print_unescaped($this->inc('plain.mail.footer'));
