# Sending email

owncloud.online sends email in several places: share invitations, password
resets, account creation, and calendar invitations. If sending is not set up,
these functions fail, usually without a visible message; the error only ends
up in the server log. This page describes the setup through the user interface
and through `config/config.php`, the test email, and troubleshooting.

## What fails without email {#was-ohne-mailversand-ausfaellt}

| Function | Responsible code | Behavior without email |
| --- | --- | --- |
| Share invitation to internal users | `lib/private/Share/MailNotifications.php` | The share is created anyway; the error is logged as "Can't send mail to inform the user about an internal share" under `sharing` |
| Share invitation to a link address | same | In addition, the app setting `shareapi_allow_public_notification` must be `yes`; otherwise, sending is refused with "Public link mail notification is not allowed" (HTTP 403) |
| Forgotten password | `core/Controller/LostController.php` | The user gets "Couldn't send reset email. Please contact your administrator." |
| Confirmation after a password change | `core/Controller/LostController.php`, `settings/ChangePassword/Controller.php` | The password is changed, but no notification arrives |
| New account: link for setting the password | `settings/Controller/UsersController.php` | The account exists, but the user gets no access |
| Confirming and changing one's own address | `settings/Controller/UsersController.php` | The address change remains unconfirmed |
| Calendar invitations (iMIP) | `apps/dav/lib/CalDAV/Schedule/IMipPlugin.php` | Invitees receive nothing |
| Activity summaries | plugin `activity`, `lib/MailQueueHandler.php` | The queue in the table `activity_mq` is not emptied |

Two limitations that people often expect to work differently:

* The core does not send a separate **warning email before a share
  expires**. The expiration date is put into the invitation email
  (`createMailBody()` in `lib/private/Share/MailNotifications.php`); after
  that, there is no further reminder.
* Activity summaries are only created in the background job of the app
  `activity`. Without a running cron, they are never sent, see
  [Background jobs (cron)](background-jobs.en.md). To catch up by hand:

```bash
sudo -u www-data php8.4 occ activity:send-emails
```

## Setup through the user interface {#einrichtung-oberflaeche}

The **Email server** section is under *Settings → Admin → General*
(`settings/Panels/Admin/Mail.php`, section `general`).

| Field | Key | Note |
| --- | --- | --- |
| Send mode | `mail_smtpmode` | options `php` and `smtp`; `sendmail` only appears if the binary is found, `qmail` only if it is already set |
| Encryption | `mail_smtpsecure` | None / SSL/TLS / STARTTLS, only visible in `smtp` mode |
| From address | `mail_from_address` and `mail_domain` | two fields, separated by the `@` |
| Authentication method | `mail_smtpauthtype` | options None / Login / Plain / NT LAN Manager |
| Authentication required | `mail_smtpauth` | shows the credential fields |
| Server address | `mail_smtphost` and `mail_smtpport` | two fields, separated by the colon |
| Credentials | `mail_smtpname`, `mail_smtppassword` | only saved with the button *Store credentials* |
| Test receiver email | – | not saved, only used for the test email |

The upper form saves **immediately on every change**
(`settings/js/panels/mail.js` sends to `/settings/admin/mailsettings` on
`change`). User name and password take a separate route and are only applied
with the button. If authentication is turned off,
`MailSettingsController::setMailSettings()` deletes user name and password
from the configuration.

If `config_is_read_only` is set to `true`, both forms are omitted. In their
place, the note "The config file is read only. Please adjust your setup by
editing the config file manually." appears, together with a note about
synchronizing in a cluster. Then the only way is `config/config.php`. The
field for the test email and the button *Send test email* remain visible even
then.

## Setup through config.php {#einrichtung-config-php}

A typical SMTP connection with STARTTLS on port 587:

```bash
sudo -u www-data php8.4 occ config:system:set mail_smtpmode --value smtp
sudo -u www-data php8.4 occ config:system:set mail_smtphost --value smtp.example.com
sudo -u www-data php8.4 occ config:system:set mail_smtpport --value 587 --type integer
sudo -u www-data php8.4 occ config:system:set mail_smtpsecure --value tls
sudo -u www-data php8.4 occ config:system:set mail_smtpauth --value true --type boolean
sudo -u www-data php8.4 occ config:system:set mail_smtpauthtype --value LOGIN
sudo -u www-data php8.4 occ config:system:set mail_smtpname --value noreply@example.com
sudo -u www-data php8.4 occ config:system:set mail_smtppassword --value 'CHANGE_ME'
sudo -u www-data php8.4 occ config:system:set mail_from_address --value noreply
sudo -u www-data php8.4 occ config:system:set mail_domain --value example.com
```

`--type` is needed for `mail_smtpport` and `mail_smtpauth`; otherwise, the
values end up in the file as strings. Entering them directly in
`config/config.php` is equivalent:

```php
'mail_smtpmode' => 'smtp',
'mail_smtphost' => 'smtp.example.com',
'mail_smtpport' => 587,
'mail_smtpsecure' => 'tls',
'mail_smtpauth' => true,
'mail_smtpauthtype' => 'LOGIN',
'mail_smtpname' => 'noreply@example.com',
'mail_smtppassword' => 'CHANGE_ME',
'mail_from_address' => 'noreply',
'mail_domain' => 'example.com',
```

To check the values that are set:

```bash
sudo -u www-data php8.4 occ config:system:get mail_smtphost
```

`occ config:list system` hides `mail_smtphost`, `mail_smtpname`,
`mail_smtppassword`, `mail_from_address`, and `mail_domain`; they are marked
as sensitive in `lib/private/SystemConfig.php`. `config:system:get` prints the
plain text.

## All mail_ keys {#mail-schluessel}

| Key | Default in the code | Meaning |
| --- | --- | --- |
| `mail_smtpmode` | `php` | how mail is sent. Only `smtp` speaks SMTP; everything except `smtp` and `qmail` calls `/usr/sbin/sendmail -bs` |
| `mail_smtphost` | `127.0.0.1` | address of the SMTP server, only in `smtp` mode |
| `mail_smtpport` | `25` | port of the SMTP server. The value `465` also turns on implicit TLS |
| `mail_smtpsecure` | empty | not empty means: the connection **must** be encrypted. The values `ssl` and `tls` have the same effect |
| `mail_smtpauth` | `false` | log in to the SMTP server |
| `mail_smtpauthtype` | `LOGIN` | method. The code knows `LOGIN`, `PLAIN`, and `CRAM-MD5` |
| `mail_smtpname` | empty | user name for the SMTP login |
| `mail_smtppassword` | empty | password for the SMTP login |
| `mail_smtpdebug` | `false` | passes the server logger to the transport; the SMTP dialog is logged at debug level |
| `mail_smtptimeout` | `10` | **no effect**: the line that would set the value is commented out in `lib/private/Mail/Mailer.php` |
| `mail_from_address` | not set | local part of the sender address |
| `mail_domain` | not set | domain of the sender address; without a value, the host name of the server |

The send mode in detail (`Mailer::getInstance()` and
`Mailer::getSendMailInstance()`):

* `smtp`: connection to `mail_smtphost:mail_smtpport`. After 100 messages,
  the connection is opened again.
* `qmail`: calls `/var/qmail/bin/sendmail -bs`.
* `php`, `sendmail`, and any other value: calls `/usr/sbin/sendmail -bs`. So
  the `php` mode does **not** use the `mail()` function and **not** the
  `sendmail_path` set in `php.ini`, even though the description in
  `config/config.sample.php` suggests it. Without a locally installed MTA, this
  way fails.

Also part of this topic, without the `mail_` prefix:

| Key | Default | Meaning |
| --- | --- | --- |
| `remove_sender_display_name` | `false` | leaves the display name of the person sharing out of the sender of share emails. Helps against spam filters that rate "Name via owncloud.online" as impersonation |
| `allow_user_to_change_mail_address` | `true` | with `false`, users can no longer change their address themselves |

## Sender address and reply-to address {#absender-und-antwortadresse}

The sender address is built by `\OCP\Util::getDefaultEmailAddress()`. Each
place in the code specifies a default local part, which `mail_from_address`
overrides:

| Type of email | Default local part | Registered in |
| --- | --- | --- |
| Password reset, password change | `lostpassword-noreply` | `core/Application.php` (for `LostController`); `settings/ChangePassword/Controller.php` gets it itself |
| Share invitations | `sharing-noreply` | `lib/private/Share/MailNotifications.php` |
| Account creation, address confirmation, test email | `no-reply` | `settings/Application.php` |
| Activity summaries | `no-reply` | plugin `activity`, `lib/MailQueueHandler.php` |

The domain part comes from `mail_domain`, or else the host name of the server.
If this does not result in a valid address, the code falls back to
`<localpart>@localhost.localdomain`, and most receiving servers reject such
emails. On production systems, therefore always set `mail_from_address` and
`mail_domain` explicitly, to a domain for which your SMTP server is allowed to
send.

The **reply-to address** is only set for share emails
(`MailNotifications::getReplyTo()`): it is the address of the user who shared.
If that user has no address, it falls back to the default sender address with
the local part `sharing-noreply`, which is therefore also overridden by
`mail_from_address` if it is set. Calendar invitations are a special case:
there, `IMipPlugin` sets the sender of the iTIP message (depending on the
method, the organizer or a replying attendee) as both the sender and the
reply-to address; `mail_from_address` does not apply there. All other emails
have no reply-to address of their own.

## Test email {#testversand}

At the bottom of the **Email server** section is the field *Test receiver
email*, prefilled with the address of the logged-in account, and the button
*Send test email*. Result:

* Success: "Email sent".
* Error: "A problem occurred while sending the email. Please revise your
  settings. (Error: …)". The parentheses contain the transport's message, see
  [Troubleshooting](#fehlersuche).
* If the field is empty, which is the case when your own account has no
  address, `settings/js/panels/mail.js` already aborts and shows the
  hard-coded, untranslated message "Please provide an test receiver email".
  Nothing is sent at all in that case.

The test email goes out with the default local part `no-reply` (that is,
`no-reply@<mail_domain>`, unless `mail_from_address` is set) and the subject
"test email settings". It therefore only tests the way from the server to the
mail server, not whether share and password emails will be delivered later.

To set or add users' addresses:

```bash
# set the address of an existing account
sudo -u www-data php8.4 occ user:modify username email person@example.com

# create an account with an address
sudo -u www-data php8.4 occ user:add --email person@example.com username
```

Users maintain their own address under *Settings → Personal → General* in the
*Email* section.

## Logging the SMTP dialog {#smtp-dialog}

For troubleshooting, the complete SMTP dialog can be recorded. This also logs
the user name, so only turn it on briefly:

```bash
sudo -u www-data php8.4 occ config:system:set mail_smtpdebug --value true --type boolean
sudo -u www-data php8.4 occ config:system:set loglevel --value 0 --type integer
```

`loglevel 0` is needed because the transport writes at debug level. Afterwards,
set both back (`loglevel` to `2`, `mail_smtpdebug` to `false`). For reading
the log, see [Server log and error messages](logging.en.md).

## Troubleshooting {#fehlersuche}

| Symptom | Cause | Fix |
| --- | --- | --- |
| "Unknown authenticator type" when sending | `mail_smtpauth` is on, but `mail_smtpauthtype` is set to a value the code does not know. In the user interface, this applies to the option **NT LAN Manager**, and also to an entry set to an empty value by hand in `config/config.php`. The option **None** is harmless: `MailSettingsController::setMailSettings()` deletes empty values from the configuration, and then the code default `LOGIN` applies | set `mail_smtpauthtype` to `LOGIN`, `PLAIN`, or `CRAM-MD5`; if no login is needed, set `mail_smtpauth` to `false` |
| "TLS required but neither TLS or STARTTLS are in use." | `mail_smtpsecure` is set, but the server does not offer STARTTLS (or OpenSSL is missing in PHP) | check the port (plain-text port instead of the submission port); otherwise, install the `openssl` extension |
| "Unable to connect with STARTTLS." | STARTTLS is offered, but the TLS handshake fails, usually because of a certificate that is not trusted or issued for a different name | check the certificate chain of the mail server; set `mail_smtphost` to exactly the name in the certificate |
| No connection on port 465 | implicit TLS is only turned on through port `465`; the option *SSL/TLS* in the user interface only enforces encryption, it does not turn on implicit TLS | for SMTPS, set `mail_smtpport` to `465`; for submission with STARTTLS, to `587` |
| Encryption is supposedly off, but the connection uses TLS anyway | if `mail_smtpsecure` is empty, STARTTLS is still used as soon as the server offers it; the empty value merely does not enforce it | nothing to do; TLS can be enforced with `mail_smtpsecure` |
| "Connection could not be established with host …" | wrong host or port, or a firewall blocks outgoing SMTP | check reachability from the server; do **not** write host and port together in `mail_smtphost`: the code always appends `mail_smtpport` and otherwise produces `host:24:25` |
| Sending hangs for a long time before it fails | `mail_smtptimeout` has no effect; `default_socket_timeout` from `php.ini` applies (default 60 seconds) | adjust `default_socket_timeout` in the `php.ini` of FPM **and** CLI |
| Only sending through the user interface works; activity and notification emails do not arrive | sending depends on the background job | check cron, see [Background jobs (cron)](background-jobs.en.md) |
| Password reset not possible | the account has no address. The log says "Could not send reset email because there is no email address for this username." | add an address with `occ user:modify … email …` |
| A second reset email does not arrive | within five minutes, no further email is sent ("The email is not sent because a password reset email was sent recently.") | wait, do not request it several times |
| Users cannot send links by email | the app setting `shareapi_allow_public_notification` is `no` | *Settings → Admin → Sharing*, check "Allow users to send mail notification for shared files" |
| Emails end up in spam or are rejected | the sender address does not match the sending domain, or the display name in the sender confuses the filter | set `mail_from_address` and `mail_domain` to your own domain, maintain SPF/DKIM there, and if necessary set `remove_sender_display_name` to `true` |
| Changes in the user interface are not applied | `config_is_read_only` is set | maintain the values directly in `config/config.php`, in a cluster on all nodes |

If the cause remains unclear, record the SMTP dialog as described above. It
contains the mail server's answer in plain text.
