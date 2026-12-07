<?php
/**
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-03-16.
 * Changes:
 *   - PHP 8.4 compatibility and owncloud.online design integration
 *   - php8.3 (#41449)
 */
script('settings', 'panels/mail');
$mail_smtpauthtype = [
	''	=> $l->t('None'),
	'LOGIN'	=> $l->t('Login'),
	'PLAIN'	=> $l->t('Plain'),
	'NTLM'	=> $l->t('NT LAN Manager'),
];
$mail_smtpsecure = [
	''		=> $l->t('None'),
	'ssl'	=> $l->t('SSL/TLS'),
	'tls'	=> $l->t('STARTTLS'),
];
// Die Auswahl zeigte bisher die Rohwerte 'php'/'smtp'/'sendmail'/'qmail'.
// Das sind Konfigurationsschluessel, keine Beschriftungen - im Feld stand
// deshalb kleingeschrieben "php". Die Namen stehen jetzt daneben; der
// Wert des <option> bleibt unveraendert, damit sich am Gespeicherten
// nichts aendert.
$mail_smtpmode = [
	'php',
	'smtp',
];
$mail_smtpmode_namen = [
	'php'      => $l->t('PHP mail'),
	'smtp'     => 'SMTP',
	'sendmail' => 'Sendmail',
	'qmail'    => 'qmail',
];
if ($_['sendmail_is_available']) {
	$mail_smtpmode[] = 'sendmail';
}
if ($_['mail_smtpmode'] == 'qmail') {
	$mail_smtpmode[] = 'qmail';
}
?><div class="section oco-karte oco-mail">
	<h2 class="app-name has-documentation"><?php p($l->t('Email server'));?></h2>
	<a target="_blank" rel="noreferrer" class="icon-info"
	   title="<?php p($l->t('Open documentation'));?>"
	   aria-label="<?php p($l->t('Open documentation'));?>"
	   href="<?php p(link_to_docs(\OCP\Constants::DOCS_ADMIN_EMAIL)); ?>"></a>
	<?php if ($_['read-only']) : ?>
		<p>
			<?php p($l->t('The config file is read only. Please adjust your setup by editing the config file manually.')); ?>
			<br>
			<?php p($l->t('In a clustered setup please make sure to sync the config.php file across all nodes.')); ?>
		</p>
	<?php else :?>
		<?php /* Screen 8f: je Angabe ein Block - Beschriftung ueber dem Feld,
				 nicht rechtsbuendig daneben. Die Kennungen bleiben samt und
				 sonders erhalten: settings/js/panels/mail.js spricht ausschliesslich
				 ueber Kennungen an, und die drei Umschalter (#setting_smtpauth,
				 #setting_smtphost, #mail_credentials) umschliessen weiterhin alle
				 Felder, die sie ein- und ausblenden. Aus <p> wird <div>, damit die
				 Bloecke ineinander stehen duerfen - das Skript verwendet keine
				 Elementwaehler.

				 Zwei Felder bekommen zum ersten Mal eine Beschriftung: Port und
				 SMTP-Passwort hatten nur einen Platzhalter, und ein Platzhalter
				 ist kein Name - er verschwindet beim Tippen. */ ?>
		<form id="mail_general_settings_form" class="mail_settings">

			<p class="oco-karte-text"><?php p($l->t('This is used for sending out notifications.')); ?> <span id="mail_settings_msg" class="msg" role="status" aria-live="polite"></span></p>

			<div class="oco-feldpaar">
				<label for="mail_smtpmode"><?php p($l->t('Send mode')); ?></label>
				<select name='mail_smtpmode' id='mail_smtpmode'>
					<?php foreach ($mail_smtpmode as $smtpmode):
						$selected = '';
						if ($smtpmode == $_['mail_smtpmode']):
							$selected = 'selected="selected"';
						endif; ?>
						<option value='<?php p($smtpmode)?>' <?php p($selected) ?>><?php p($mail_smtpmode_namen[$smtpmode] ?? $smtpmode) ?></option>
					<?php endforeach;?>
				</select>
			</div>

			<div class="oco-feldpaar">
				<label id="mail_smtpsecure_label" for="mail_smtpsecure"
					   <?php if ($_['mail_smtpmode'] != 'smtp') {
					   	print_unescaped(' class="hidden"');
					   } ?>>
					<?php p($l->t('Encryption')); ?>
				</label>
				<select name="mail_smtpsecure" id="mail_smtpsecure"
						<?php if ($_['mail_smtpmode'] != 'smtp') {
							print_unescaped(' class="hidden"');
						} ?>>
					<?php foreach ($mail_smtpsecure as $secure => $name):
						$selected = '';
						if ($secure == $_['mail_smtpsecure']):
							$selected = 'selected="selected"';
						endif; ?>
						<option value='<?php p($secure)?>' <?php p($selected) ?>><?php p($name) ?></option>
					<?php endforeach;?>
				</select>
			</div>

			<?php /* Absenderadresse und Mail-Domain in einer Reihe, getrennt durch
					 das @, jedes Feld mit sichtbarer Beschriftung darüber. Die
					 Domain trug vorher nur den Platzhalter „example.com“; der ist
					 keine Beschriftung und verschwindet beim Tippen (WCAG 3.3.2). */ ?>
			<div class="oco-feldpaar">
				<div class="oco-feldreihe">
					<div class="oco-feldreihe-feld">
						<label for="mail_from_address"><?php p($l->t('From address')); ?></label>
						<input type="text" name='mail_from_address' id="mail_from_address" placeholder="<?php p($l->t('mail'))?>"
							   value='<?php p($_['mail_from_address']) ?>' />
					</div>
					<span class="oco-feldreihe-trenner" aria-hidden="true">@</span>
					<div class="oco-feldreihe-feld">
						<label for="mail_domain"><?php p($l->t('Mail domain')); ?></label>
						<input type="text" name='mail_domain' id="mail_domain" placeholder="example.com"
							   value='<?php p($_['mail_domain']) ?>' />
					</div>
				</div>
			</div>

			<div id="setting_smtpauth" <?php if ($_['mail_smtpmode'] != 'smtp') {
				print_unescaped(' class="hidden"');
			} ?>>
				<div class="oco-feldpaar">
					<label for="mail_smtpauthtype"><?php p($l->t('Authentication method')); ?></label>
					<select name='mail_smtpauthtype' id='mail_smtpauthtype'>
						<?php foreach ($mail_smtpauthtype as $authtype => $name):
							$selected = '';
							if ($authtype == $_['mail_smtpauthtype']):
								$selected = 'selected="selected"';
							endif; ?>
							<option value='<?php p($authtype)?>' <?php p($selected) ?>><?php p($name) ?></option>
						<?php endforeach;?>
					</select>
				</div>

				<p class="oco-schalter-zeile">
					<input type="checkbox" name="mail_smtpauth" id="mail_smtpauth" class="checkbox" value="1"
						   <?php if ($_['mail_smtpauth']) {
						   	print_unescaped('checked="checked"');
						   } ?> />
					<label for="mail_smtpauth"><?php p($l->t('Authentication required')); ?></label>
				</p>
			</div>

			<div id="setting_smtphost" <?php if ($_['mail_smtpmode'] != 'smtp') {
				print_unescaped(' class="hidden"');
			} ?>>
				<div class="oco-feldpaar">
					<label for="mail_smtphost"><?php p($l->t('Server address')); ?></label>
					<input type="text" name='mail_smtphost' id="mail_smtphost" placeholder="smtp.example.com"
						   value='<?php p($_['mail_smtphost']) ?>' />
				</div>

				<div class="oco-feldpaar oco-feldpaar--schmal">
					<label for="mail_smtpport"><?php p($l->t('Port')); ?></label>
					<input type="text" name='mail_smtpport' id="mail_smtpport" placeholder="<?php p($l->t('Port'))?>"
						   value='<?php p($_['mail_smtpport']) ?>' />
				</div>
			</div>
		</form>
		<form class="mail_settings" id="mail_credentials_settings">
			<div id="mail_credentials" <?php if (!$_['mail_smtpauth'] || $_['mail_smtpmode'] != 'smtp') {
				print_unescaped(' class="hidden"');
			} ?>>
				<div class="oco-feldpaar">
					<label for="mail_smtpname"><?php p($l->t('Credentials')); ?></label>
					<input type="text" name='mail_smtpname' id="mail_smtpname" placeholder="<?php p($l->t('SMTP Username'))?>"
						   value='<?php p($_['mail_smtpname']) ?>' />
				</div>

				<div class="oco-feldpaar">
					<label for="mail_smtppassword"><?php p($l->t('SMTP Password')); ?></label>
					<input type="password" name='mail_smtppassword' id="mail_smtppassword" autocomplete="off"
						   placeholder="<?php p($l->t('SMTP Password'))?>"/>
				</div>

				<input id="mail_credentials_settings_submit" type="button" class="oco-btn-outline" value="<?php p($l->t('Store credentials')) ?>">
			</div>
		</form>
	<?php endif; ?>
	<form class="mail_settings oco-mail-test">
		<div class="oco-feldpaar">
			<label for="mail_to_address"><?php p($l->t('Test receiver email')); ?></label>
			<input type="text" name='mail_to_address' id="mail_to_address" placeholder="mail@example.com"
				   value='<?php p($_['mail_user_email']) ?>' />
		</div>
	</form>
	<?php /* Der Knopf steht ausserhalb der Formulare - das war schon so, und das
			 Skript haengt an seiner Kennung. */ ?>
	<input type="submit" name="sendtestmail" id="sendtestmail" class="oco-btn-outline" value="<?php p($l->t('Send test email')); ?>"/>
	<span id="sendtestmail_msg" class="msg" role="status" aria-live="polite"></span>
</div>
