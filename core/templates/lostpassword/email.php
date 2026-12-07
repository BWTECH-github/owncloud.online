<?php
/**
 * @author Christopher Schäpers <kondou@ts.unde.re>
 *
 * @copyright Copyright (c) 2018, ownCloud GmbH
 *
 * Modified by BW-Tech GmbH for owncloud.online (Rahmen aus
 * html.mail.header.php / html.mail.end.php, Verweis als Schaltflaeche).
 *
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
 */
print_unescaped($this->inc('html.mail.header'));
?>
<p style="margin:0 0 16px;"><?php p($l->t('Hello,')); ?></p>

<p style="margin:0 0 20px;">
	<?php p($l->t('someone asked to reset the password of your account at %s.', [$theme->getName()])); ?>
</p>
<?php
print_unescaped($this->inc('html.mail.button', [
	'url' => $_['link'],
	'label' => $l->t('Reset password'),
	'hint' => $l->t('If the button does not work, open this address:'),
]));
?>
<p style="margin:0;font-size:12px;color:#5b6675;">
	<?php p($l->t('If it was not you, no action is needed: without this link the password stays as it is.')); ?>
</p>
<?php
print_unescaped($this->inc('html.mail.end'));
