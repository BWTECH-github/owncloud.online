# Sharing policies

owncloud.online groups all sharing rules in one admin section. The switches
there write app configuration values, so practically every setting can just as
well be set with `occ config:app:set`. That is the way for first
installations, scripts, and reproducible configurations. The only exception on
this page is the list of trusted federation servers: it is stored in a
database table of its own, not in the app configuration.

For each switch, this page lists the matching key and describes what the
server actually enforces with it.

## Where the settings are {#wo-die-einstellungen-liegen}

Menu path: **Settings → Admin → Sharing**.

The section is assembled from several panels. Which of them appear depends on
which apps are enabled:

| Section | Origin | Appears |
| --- | --- | --- |
| **Sharing** | core (`settings/templates/panels/admin/filesharing.php`) | always |
| **Group Sharing Blacklist** | app `files_sharing` | always (the app is enabled by default) |
| **Federated Cloud Sharing** | app `federatedfilesharing` | only if the app is enabled |
| **Federation** | app `federation` | only if the app is enabled |
| **Guests** | app `guests` | only if the app is enabled |

Almost all keys of the main section belong to the app `core`, not to
`files_sharing`. The federation and group list keys, on the other hand, belong
to `files_sharing`. When setting them with `occ`, pay close attention to the
app name.

The yes/no switches of the main section **Sharing** store the strings `yes`
and `no`, not `1` and `0` (`settings/js/admin.js`). This does not apply to the
panels of the apps `guests` and `federation`; see the respective sections
further down.

## Allowing sharing at all {#freigabe-erlauben}

The top switch **Allow apps to use the Share API** is the main switch. If it
is `no`, the user interface hides all other sharing options, and the server
rejects access to public links
(`apps/files_sharing/lib/Middleware/SharingCheckMiddleware.php`).

| Key | App | Default |
| --- | --- | --- |
| `shareapi_enabled` | `core` | `yes` |

```bash
sudo -u www-data php8.4 occ config:app:set core shareapi_enabled --value no
```

The subordinate values are kept; they are merely no longer evaluated. When the
main switch is set back to `yes`, the previously stored configuration applies
again immediately.

## Public links {#oeffentliche-links}

**Allow users to share via link** decides whether link shares may be created
at all. If the value is `no`, the server refuses to create them
(`lib/private/Share20/Manager.php`, `linkCreateChecks`), and access to existing
links is blocked.

| Label | Key (app `core`) | Default |
| --- | --- | --- |
| Allow users to share via link | `shareapi_allow_links` | `yes` |
| Allow public uploads | `shareapi_allow_public_upload` | `yes` |
| Allow users to send mail notification for shared files | `shareapi_allow_public_notification` | `no` |
| Language used for public mail notifications for shared files | `shareapi_public_notification_lang` | `owner` |
| Allow users to share file via social media | `shareapi_allow_social_share` | `yes` |

`shareapi_allow_public_upload` set to `no` only allows read-only links: the
server rejects every link share that contains one of the permissions create,
change, or delete. The language key takes either a language code or the
special value `owner`, in which case the language of the share owner is used
(label *Owner language*).

```bash
sudo -u www-data php8.4 occ config:app:set core shareapi_allow_links --value yes
sudo -u www-data php8.4 occ config:app:set core shareapi_allow_public_upload --value no
```

## Enforcing passwords for links {#passwortzwang}

Passwords are not enforced across the board, but per link role. The server
compares the permissions of the share with precisely defined combinations
(`lib/private/Share20/Manager.php`, `passwordMustBeEnforced`):

| Label | Key (app `core`) | Default | Applies to |
| --- | --- | --- | --- |
| Enforce password protection for read-only links | `shareapi_enforce_links_password_read_only` | `no` | read |
| Enforce password protection for read + write links | `shareapi_enforce_links_password_read_write` | `no` | folder: read + create |
| Enforce password protection for read + write + delete links | `shareapi_enforce_links_password_read_write_delete` | `no` | folder: read + change + create + delete, and file: read + change |
| Enforce password protection for upload-only (File Drop) links | `shareapi_enforce_links_password_write_only` | `no` | create only |

The check applies when a link share is created and when it is changed. If you
want to protect all public links, you have to set all four keys; a single one
only covers its own role:

```bash
sudo -u www-data php8.4 occ config:app:set core shareapi_enforce_links_password_read_only --value yes
sudo -u www-data php8.4 occ config:app:set core shareapi_enforce_links_password_read_write --value yes
sudo -u www-data php8.4 occ config:app:set core shareapi_enforce_links_password_read_write_delete --value yes
sudo -u www-data php8.4 occ config:app:set core shareapi_enforce_links_password_write_only --value yes
```

The four switches only enforce that a password is set at all. How strong this
password has to be is governed by the password policy, see below.

## Expiration date {#ablaufdatum}

There are four independent sets of expiration settings: for links, for user
shares, for group shares, and for federated shares. Each set consists of three
keys: turn on, number of days, enforce.

| Share type | Set default expiration date | Expire after … days | Enforce as maximum expiration date |
| --- | --- | --- | --- |
| Public links | `shareapi_default_expire_date` | `shareapi_expire_after_n_days` | `shareapi_enforce_expire_date` |
| User shares | `shareapi_default_expire_date_user_share` | `shareapi_expire_after_n_days_user_share` | `shareapi_enforce_expire_date_user_share` |
| Group shares | `shareapi_default_expire_date_group_share` | `shareapi_expire_after_n_days_group_share` | `shareapi_enforce_expire_date_group_share` |
| Federated shares | `shareapi_default_expire_date_remote_share` | `shareapi_expire_after_n_days_remote_share` | `shareapi_enforce_expire_date_remote_share` |

All keys belong to the app `core`. The switches are `no` by default, the day
values `7`.

The order matters: the enforce switch is only evaluated if the matching
default expiration is turned on. In the code, the condition is explicitly an
AND (`shareApiLinkDefaultExpireDateEnforced` and the corresponding methods for
user, group, and federated shares in `lib/private/Share20/Manager.php`).

```bash
sudo -u www-data php8.4 occ config:app:set core shareapi_default_expire_date --value yes
sudo -u www-data php8.4 occ config:app:set core shareapi_expire_after_n_days --value 14
sudo -u www-data php8.4 occ config:app:set core shareapi_enforce_expire_date --value yes
```

Expired shares do not disappear immediately, but are removed by a background
job that runs once a day (`apps/files_sharing/lib/ExpireSharesJob.php`).
Without a working cron, they remain, see
[Background jobs (cron)](background-jobs.en.md).

## Resharing {#weiterteilen}

**Allow resharing** controls whether recipients of a share may pass it on in
turn.

| Key | App | Default |
| --- | --- | --- |
| `shareapi_allow_resharing` | `core` | `yes` |

```bash
sudo -u www-data php8.4 occ config:app:set core shareapi_allow_resharing --value no
```

Independently of this, link shares can never carry resharing permissions: the
server explicitly rejects a link share with the share permission.

## Sharing with groups and the circle of recipients {#gruppen-und-empfaengerkreis}

| Label | Key | App | Default |
| --- | --- | --- | --- |
| Allow sharing with groups | `shareapi_allow_group_sharing` | `core` | `yes` |
| Restrict users to only share with users in their groups | `shareapi_only_share_with_group_members` | `core` | `no` |
| Restrict users to only share with groups they are member of | `shareapi_only_share_with_membership_groups` | `core` | `no` |
| Exclude groups from sharing | `shareapi_exclude_groups` | `core` | `no` |
| Groups excluded from sharing | `shareapi_exclude_groups_list` | `core` | empty |
| Exclude groups from receiving shares | `blacklisted_receiver_groups` | `files_sharing` | `[]` |
| Only certain groups are allowed to create public links | `public_share_sharers_groups_allowlist_enabled` | `files_sharing` | `no` |
| Groups allowed to create public links | `public_share_sharers_groups_allowlist` | `files_sharing` | `[]` |

The distinction is important:

- `shareapi_exclude_groups_list` takes away the members' right to **create**
  shares. They can still receive them.
- `blacklisted_receiver_groups` removes groups from the selection of
  **recipients**. The members may still share themselves and receive personal
  shares.
- `public_share_sharers_groups_allowlist` restricts who may create public links
  at all. If the list is empty but the switch is on, nobody counts as excluded
  (`apps/files_sharing/lib/SharingAllowlist.php`).

All three group lists are stored as a JSON array:

```bash
sudo -u www-data php8.4 occ config:app:set core shareapi_exclude_groups --value yes
sudo -u www-data php8.4 occ config:app:set core shareapi_exclude_groups_list --value '["external","interns"]'
sudo -u www-data php8.4 occ config:app:set files_sharing blacklisted_receiver_groups --value '["archive"]'
```

For `shareapi_exclude_groups_list`, the server also tolerates an old,
comma-separated notation: it converts it to JSON itself the first time it is
read and writes the result back (`lib/private/Share20/Manager.php`,
`sharingDisabledForUser`). You should not rely on this.

## Autocompletion of recipients {#autovervollstaendigung}

| Label | Key (app `core`) | Default |
| --- | --- | --- |
| Allow username autocompletion in share dialog | `shareapi_allow_share_dialog_user_enumeration` | `yes` |
| Restrict enumeration to group members | `shareapi_share_dialog_user_enumeration_group_members` | `no` |
| Extra field to display in autocomplete results | `user_additional_info_field` | empty |

If enumeration is set to `no`, the search no longer returns a list of matches;
only an exact entry of the user name, display name, or email address leads to
a result (`apps/files_sharing/lib/Controller/ShareesController.php`). This is
the most effective measure against harvesting the user directory through the
share dialog.

Exactly three values are intended for `user_additional_info_field`: empty
(label *None*), `id` (*User ID*), and `email` (*Email address*). The field
helps with identical display names.

```bash
sudo -u www-data php8.4 occ config:app:set core shareapi_allow_share_dialog_user_enumeration --value no
sudo -u www-data php8.4 occ config:app:set core user_additional_info_field --value email
```

Individual users can also take themselves out of the autocompletion. This is a
user setting of the app `files_sharing`, not an app config value, and it is
only visible while the global enumeration is on
(`apps/files_sharing/lib/Panels/Personal/PersonalPanel.php`):

```bash
sudo -u www-data php8.4 occ user:setting maxine files_sharing allow_share_dialog_user_enumeration --value no
```

## Default permissions and automatic acceptance {#standardberechtigungen}

| Label | Key (app `core`) | Default |
| --- | --- | --- |
| Default user and group share permissions | `shareapi_default_permissions` | `31` |
| Automatically accept new incoming local user shares | `shareapi_auto_accept_share` | `yes` |
| Allow users to send mail notification for shared files to other users | `shareapi_allow_mail_notification` | `no` |

`shareapi_default_permissions` is a bit mask of the constants in
`lib/public/Constants.php`:

| Permission | Label | Value |
| --- | --- | --- |
| Read | – (always set) | 1 |
| Change | Change | 2 |
| Create | Create | 4 |
| Delete | Delete | 8 |
| Share | Share | 16 |

The user interface always adds the read permission, regardless of the
selection. The value is only used if no permissions are passed when a user or
group share is created; link shares do not use it
(`apps/files_sharing/lib/Controller/Share20OcsController.php`).

```bash
# read + change + create + delete, but no resharing (1+2+4+8)
sudo -u www-data php8.4 occ config:app:set core shareapi_default_permissions --value 15
```

Automatic acceptance can be turned off globally and also overridden per user.
The user setting is only evaluated if the global one is on:

```bash
sudo -u www-data php8.4 occ config:app:set core shareapi_auto_accept_share --value no
sudo -u www-data php8.4 occ user:setting maxine files_sharing auto_accept_share --value no
```

`shareapi_allow_mail_notification` concerns the notification to internal
recipients and is independent of `shareapi_allow_public_notification`, which
applies to public links. Both require working email.

### Notice in the notifications {#hinweis-benachrichtigungen}

Whoever receives a shared file or folder sees this in the notifications (the
bell in the header): "… shared … with you", with a link to the file. This
requires the app `notifications`. The entry disappears when the share ends, the
owner deletes the file, the recipient removes the share on their side, or
dismisses the entry. There is only an email for it if the recipient has chosen
emails for all notifications in their settings.

If automatic acceptance is turned off (globally or for the recipient), the
request with "Accept" and "Decline" appears in the same place as before.

With a group share, every member gets an entry, which costs about 2 ms per
member when sharing. Groups with more than 500 members therefore get none. The
limit can be configured; `0` turns the notice off for group shares:

```bash
sudo -u www-data php8.4 occ config:app:set files_sharing share_notification_group_limit --value 1000
```

## Federated sharing {#verbund}

The section **Federated Cloud Sharing** comes from the app
`federatedfilesharing`, but most of its keys belong to the app
`files_sharing`.

| Label | Key | App | Default |
| --- | --- | --- | --- |
| Allow users on this server to send shares to other servers | `outgoing_server2server_share_enabled` | `files_sharing` | `yes` |
| Allow users on this server to receive shares from other servers | `incoming_server2server_share_enabled` | `files_sharing` | `yes` |
| Periodically synchronize outdated federated shares for active users | `cronjob_scan_external_enabled` | `files_sharing` | `no` |
| Automatically accept federated shares from trusted servers | `auto_accept_trusted` | `federatedfilesharing` | `no` |

```bash
sudo -u www-data php8.4 occ config:app:set files_sharing outgoing_server2server_share_enabled --value no
sudo -u www-data php8.4 occ config:app:set files_sharing incoming_server2server_share_enabled --value no
```

The list of trusted servers itself is maintained by the app `federation` in
the section **Trusted Servers**. It has a key of its own that, unlike the
others, stores `0` and `1` (`apps/federation/lib/TrustedServers.php`):

| Label | Key | App | Default |
| --- | --- | --- | --- |
| Add server automatically once a federated share was created successfully | `autoAddServers` | `federation` | `0` |

Orphaned storages left by removed federated shares can be removed with a
command of their own:

```bash
sudo -u www-data php8.4 occ sharing:cleanup-remote-storages
```

## Interaction with the password policy {#passwortrichtlinie}

The app `password_policy` hooks into the core's password check. When a link
password is set, the core triggers the event `OCP\Share::validatePassword`
(`lib/private/Share20/Manager.php`, `verifyPassword`); the app checks the
password and rejects it with a message if necessary.

This results in a clear division of labor:

- The `shareapi_enforce_links_password_*` switches decide **whether** a
  password is required.
- The policy decides **what** this password must look like.

If the app `password_policy` is not installed, there is no strength check; the
core itself has none.

According to the section *Minimum password requirements for user accounts and
public links*, the minimum requirements apply to account passwords and link
passwords alike. All keys belong to the app `password_policy` and follow the
pattern `<name>_checked` and `<name>_value`. When a box is checked, the user
interface stores `on`; an unchecked box is stored as an empty value. When
setting values with `occ`, therefore use only `on`: the expiration rules
compare strictly against `on` (`lib/HooksHandler.php`), while the password
check treats any non-empty value as on (`lib/Engine.php`, `yes`). To turn a
rule off, delete the key.

| Label | Key pair | Default value |
| --- | --- | --- |
| minimum characters | `spv_min_chars_checked` / `spv_min_chars_value` | 8 |
| lowercase letters | `spv_lowercase_checked` / `spv_lowercase_value` | 1 |
| uppercase letters | `spv_uppercase_checked` / `spv_uppercase_value` | 1 |
| numbers | `spv_numbers_checked` / `spv_numbers_value` | 1 |
| special characters | `spv_special_chars_checked` / `spv_special_chars_value` | 1 |
| Restrict to these special characters: | `spv_def_special_chars_checked` / `spv_def_special_chars_value` | `#!` |

In addition, the app brings its own expiration rules for public links that
depend on the password:

| Label | Key pair | Default value |
| --- | --- | --- |
| days maximum until link expires if password is set | `spv_expiration_password_checked` / `spv_expiration_password_value` | 7 |
| days maximum until link expires if password is not set | `spv_expiration_nopassword_checked` / `spv_expiration_nopassword_value` | 7 |

If one of these rules is active, the app strictly requires an expiration date
for link shares and rejects any date beyond the configured number of days
(`lib/HooksHandler.php`, `updateLinkExpiry`). This is a second, independent
mechanism next to `shareapi_enforce_expire_date`; the stricter of the two rules
wins. In the user interface, these panels are not under *Sharing* but under
**Settings → Admin → Security**.

```bash
sudo -u www-data php8.4 occ config:app:set password_policy spv_min_chars_checked --value on
sudo -u www-data php8.4 occ config:app:set password_policy spv_min_chars_value --value 12
```

## Interaction with guests {#gaeste}

If the app `guests` is enabled, the *Sharing* section also shows the panel
**Guests**. Guests are user accounts of their own that are marked with the user
setting `isGuest` and grouped in a virtual group; they are invited through the
share dialog by email address.

| Label | Key (app `guests`) | Default |
| --- | --- | --- |
| Group name | `group` | `guest_app` |
| Domain blocklist for guest user invitation | `blockdomains` | empty |
| Limit guest access to an app whitelist | `usewhitelist` | `true` |
| Input field below the whitelist switch (no visible label) | `whitelist` | list in `lib/AppWhitelist.php` |

Unlike the other switches, the whitelist switch stores the strings `true` and
`false`, not `yes` and `no`.

The domain blocklist is a comma-separated list and is evaluated when a guest
is created; the comparison is made against the complete domain after the `@`
and is case-insensitive (`lib/Controller/UsersController.php`,
`isDomainBlocked`).

```bash
sudo -u www-data php8.4 occ config:app:set guests blockdomains --value 'example.com,example.net'
```

Two interactions with the sharing rules need attention:

- The whitelist determines which apps a guest sees at all. It is only applied
  to accounts that are explicitly marked as guests
  (`lib/AppInfo/Application.php`). If `files_trashbin` or `files_versions` is
  missing from the list, guests have neither a trash bin nor versions.
- The restriction **Restrict users to only share with users in their groups**
  is deliberately bypassed for guests: the server allows sharing with a guest
  even if there is no common group (`lib/private/Share20/Manager.php`,
  `userCreateChecks`).

## Checking values {#werte-pruefen}

```bash
# read a single value
sudo -u www-data php8.4 occ config:app:get core shareapi_enabled

# all sharing keys of the core at a glance
sudo -u www-data php8.4 occ config:list core

# reset a value to the built-in default
sudo -u www-data php8.4 occ config:app:delete core shareapi_enforce_expire_date
```

`config:app:delete` is preferable to setting the supposed default value:
afterwards, the default stored in the code applies again, even if it changes in
a later version.

## Troubleshooting {#fehlersuche}

| Symptom | Cause | Fix |
| --- | --- | --- |
| An enforced expiration date has no effect | `shareapi_enforce_expire_date` is only evaluated if `shareapi_default_expire_date` is `yes` | set both keys, not only the enforce switch |
| Some links still get through without a password | passwords are enforced per role; only one of the four `shareapi_enforce_links_password_*` keys was set | set all four keys to `yes` |
| Expired shares remain visible | the cleanup job runs once a day and needs a working cron | check cron, see [Background jobs (cron)](background-jobs.en.md) |
| An excluded group can still share | `shareapi_exclude_groups_list` is not stored as a JSON array, or `shareapi_exclude_groups` is `no` | set the list as `'["group"]'` and turn on the switch |
| A group can still create shares although it is on the recipient blocklist | `blacklisted_receiver_groups` only blocks receiving, not sharing | also use `shareapi_exclude_groups_list` |
| The switch for public links is set, but nobody can create links | `public_share_sharers_groups_allowlist_enabled` is `yes`, and the user's group is missing from `public_share_sharers_groups_allowlist` | add the group to the allowlist or turn off the switch |
| A desktop or mobile client reports a group restriction that the server does not enforce | the capabilities report the default `yes` for `shareapi_only_share_with_group_members` and `shareapi_only_share_with_membership_groups`, while enforcement in the core assumes `no` | set both keys explicitly instead of relying on the default |
| A link password is rejected although it is long enough | the app `password_policy` also checks character classes | read the message in the dialog and adjust the policy under *Admin → Security* |
| A link cannot be saved because an expiration date is missing | an expiration rule of the app `password_policy` is active and strictly requires a date | set an expiration date, or turn off `spv_expiration_password_checked` or `spv_expiration_nopassword_checked` |
| A guest cannot be invited | the domain is listed in `guests`/`blockdomains` | remove the entry or use a different address |
| A guest has no trash bin and no versions | `files_trashbin` or `files_versions` is missing from the guest whitelist | add them to the whitelist or set `guests`/`usewhitelist` to `false` |
| The *Federated Cloud Sharing* panel is missing | the app `federatedfilesharing` is not enabled | enable the app, or set the keys directly with `occ` |

## Further reading {#weiterfuehrend}

- [Security and setup warnings](security-hardening.en.md)
- [Background jobs (cron)](background-jobs.en.md)
- [Files and sharing](../user/files-sharing.en.md)
