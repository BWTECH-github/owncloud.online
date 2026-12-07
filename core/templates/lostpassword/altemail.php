<?php
/**
 * @author Christopher Schäpers <kondou@ts.unde.re>
 *
 * @copyright Copyright (c) 2018, ownCloud GmbH
 * @license AGPL-3.0
 *
 * This code is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License, version 3,
 * as published by the Free Software Foundation.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License, version 3,
 * along with this program.  If not, see <http://www.gnu.org/licenses/>
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-06-25.
 * Changes:
 *   - unified BW-TECH signature footer, drop casual Cheers sign-off
 *
 * Modified by BW-Tech GmbH on 2026-09-15.
 * Changes:
 *   - follow the HTML mail: same salutation, same order, same closing note
 */
print_unescaped($l->t('Hello,'));
print_unescaped("\n\n");
print_unescaped($l->t('someone asked to reset the password of your account at %s.', [$theme->getName()]));
print_unescaped("\n\n");
print_unescaped($l->t('Reset password:'));
print_unescaped("\n" . $_['link'] . "\n\n");
print_unescaped($l->t('If it was not you, no action is needed: without this link the password stays as it is.'));
print_unescaped("\n\n");
?>
<?php print_unescaped($this->inc('plain.mail.footer'));
