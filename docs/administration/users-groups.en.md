# Users and groups

owncloud.online manages accounts and groups in the web interface under
*Settings → Users* and on the command line with `occ`. Both ways write to the
same tables; there are no separate data sets. This page describes what makes
up an account, how groups and group admins work, how storage quotas are
resolved, and what actually happens when an account is deleted.

## The admin page {#verwaltungsseite}

The menu item *Users* (`/settings/users`) appears for administrators and for
group admins (`lib/private/legacy/app.php`). On the left is the group list with
the entries *Everyone*, *Admins*, the existing groups, and *Add Group*; on the
right, the creation form and the list of accounts.

*Everyone* is not a group, but a filter across all accounts
(`data-gid="_everyone"` in `settings/templates/users/part.grouplist.php`).

Which columns the list of accounts shows is controlled by the checkboxes under
*Settings* at the bottom of the left column. Each of them writes an app
configuration value of the app `core`:

| Checkbox | Key (app `core`) | Default |
| --- | --- | --- |
| Show enabled/disabled option | `umgmt_show_is_enabled` | `false` |
| Show storage location | `umgmt_show_storage_location` | `false` |
| Show creation time | `umgmt_show_creation_time` | `false` |
| Show last log in | `umgmt_show_last_login` | `false` |
| Show user backend | `umgmt_show_backend` | `false` |
| Show email address | `umgmt_show_email` | `false` |
| Set password for new users | `umgmt_set_password` | `false` |
| Show password field | `umgmt_show_password` | `true` |
| Show quota field | `umgmt_show_quota` | `true` |

The values apply to the whole instance, not per administrator. They can also
be set directly:

```bash
sudo -u www-data php8.4 occ config:app:set core umgmt_show_last_login --value true
```

## Login name and display name {#anmeldename-und-anzeigename}

An account has two names that are often confused.

| | Login name (uid) | Display name |
| --- | --- | --- |
| Purpose | identity of the account: login, name of the home directory, owner of files and shares | label in the user interface, share dialog, emails |
| Column in the list | *Username* | *Full Name* |
| Can be changed | no | yes |
| Unique | yes | no |

The login name is checked when the account is created
(`lib/private/User/Manager.php`): allowed are `a-z`, `A-Z`, `0-9`, and
`+_.@-'`, at least 3 and at most 64 characters; leading or trailing spaces are
rejected. Umlauts and other special characters are not allowed. The character
class also lets a space within the name through, although the error message
does not mention it; avoid it anyway.

The names that are located next to the accounts in the data directory are
reserved and therefore blocked as login names (`lib/public/User/Constants.php`):
`avatars`, `meta`, `files_external`, `files_encryption`, `.htaccess`,
`.ocdata`, `htaccesstest.txt`, `owncloud.db`, `owncloud.log`, `index.html`.

There is no way to change the login name later, neither in the user interface
nor with an `occ` command. If you have to rename an account, create a new one
and move the data with `files:transfer-ownership` (see below).

Display names are not unique: two accounts may have the same full name. If
`allow_user_to_change_display_name` is set to `false` in `config/config.php`,
only administrators and group admins may change the display name, ordinary
accounts no longer (`lib/private/User/User.php`, `canChangeDisplayName`).

## Creating accounts {#konten-anlegen}

In the user interface, fill in *Username* and, depending on the setting,
*Password* or *Email*, and optionally choose groups. The password field and the
email field exclude each other: if *Set password for new users* is checked, the
email field is hidden, and vice versa (`settings/js/users/users.js`).

If the password stays empty and an email address is given, the server creates
a random password and sends an invitation with a link for setting the
password (`settings/Controller/UsersController.php`, `create`). Without working
email, this message does not arrive, and the account remains unusable.

On the command line:

```bash
# interactive, asks for the password
sudo -u www-data php8.4 occ user:add jdoe

# non-interactive, password from the environment
OC_PASS='ExamplePassword' sudo -u www-data php8.4 occ user:add jdoe \
  --password-from-env \
  --display-name "Jane Doe" \
  --email jane.doe@example.com \
  --group project-a --group sales
```

`user:add` creates the groups named in `--group` if they do not exist yet.
Without `--password-from-env` and without an interactive session, the command
aborts because it cannot ask for a password.

At the first login, the home directory is filled from the template folder
(`skeletondirectory`, see [Configuration](config-reference.en.md)).

## Changing accounts {#konten-aendern}

Change the display name and email address in the list with the pencil icons
next to *Full Name* and *Email*, or on the command line:

```bash
sudo -u www-data php8.4 occ user:modify jdoe displayname "Jane Doe"
sudo -u www-data php8.4 occ user:modify jdoe email jane.doe@example.com
```

`user:modify` knows exactly these two keys (`displayname`, `email`); an
invalid email address is rejected.

Resetting a password:

```bash
# set a new password directly
OC_PASS='NewPassword' sudo -u www-data php8.4 occ user:resetpassword jdoe \
  --password-from-env

# instead, create and show a reset link
sudo -u www-data php8.4 occ user:resetpassword jdoe --output-link

# send a reset link to the stored address (and print it)
sudo -u www-data php8.4 occ user:resetpassword jdoe --send-email
```

If the app `encryption` is enabled, the interactive mode explicitly warns:
resetting the password then leads to data loss, unless a recovery key applies.
See [Encryption](encryption.en.md).

Reading and writing individual account settings:

```bash
# all settings of an account
sudo -u www-data php8.4 occ user:setting jdoe

# only those of one app
sudo -u www-data php8.4 occ user:setting jdoe core

# read, set, delete a single value
sudo -u www-data php8.4 occ user:setting jdoe core lang
sudo -u www-data php8.4 occ user:setting jdoe core lang --value de
sudo -u www-data php8.4 occ user:setting jdoe core lang --delete
```

`--update-only` only writes if the key already exists; `--error-if-not-exists`
makes `--delete` fail if there was nothing to delete; `--default-value` returns
a substitute value when reading instead of an error.

## Disabling accounts {#konten-deaktivieren}

A disabled account can no longer log in, neither through the web interface
nor through the authentication modules for WebDAV and clients
(`lib/private/User/Session.php`). Files, shares, and group memberships remain
unchanged. This is the right step for people leaving, for suspicious cases,
and for anything that should remain reversible.

```bash
sudo -u www-data php8.4 occ user:disable jdoe
sudo -u www-data php8.4 occ user:enable jdoe
```

In the user interface, this is done in the column *Enabled*, which first has
to be shown with *Show enabled/disabled option*. Your own account can be
neither disabled nor deleted there.

Finding candidates:

```bash
# accounts that have not logged in for 180 days
sudo -u www-data php8.4 occ user:inactive 180

# last login of a single account
sudo -u www-data php8.4 occ user:lastseen jdoe
```

## Deleting accounts {#konten-loeschen}

Deleting is final. In the user interface, a dialog asks first
(`settings/js/users/users.js`: "All user data, files and shares will be
deleted"); `occ user:delete` deletes without asking.
`lib/private/User/User.php` (`delete`) and the hooks attached to it remove:

| What | Effect |
| --- | --- |
| Group memberships | the account is removed from all groups |
| Group admin rights | entries in `group_admin` are dropped (`lib/private/SubAdmin.php`) |
| Account settings | all values of the account in `preferences` |
| External storage | personal mounts are deleted; the account is removed from global mounts, and if it was the only applicable account, the mount is dropped completely (`lib/private/Files/External/Service/GlobalStoragesService.php`) |
| Home directory | is removed completely, including the trash bin and file versions |
| Comments | posts and read markers of the account |
| User and account record | last, so that an interrupted run can be repeated |

For shares, `OC\Share20\Hooks::post_deleteUser` applies
(`lib/private/Share20/Hooks.php`). Deleted are:

- user shares that belong to the account **or** went to the account,
- group shares that belong to the account, as well as its personal
  derivations of group shares,
- public links that the account owns or created,
- shares to remote instances
  (`apps/federatedfilesharing/lib/FederatedShareProvider.php`) and the mounts
  received from there (`apps/files_sharing/lib/Hooks.php`, `deleteUser`).

A recipient therefore immediately loses access to everything the deleted
account had shared. If data is to be kept, transfer it **before** deleting:

```bash
sudo -u www-data php8.4 occ files:transfer-ownership jdoe jsmith
sudo -u www-data php8.4 occ user:delete jdoe
```

`files:transfer-ownership` moves files and folders and takes the shares
along; `--path` limits it to a subfolder.

If orphaned data remains after a failed run,

```bash
sudo -u www-data php8.4 occ user:delete jdoe --force
```

cleans it up even if the account itself can no longer be found.

## Groups {#gruppen}

Groups are used for assigning permissions and for sharing. They are maintained
in the left column of the admin page or on the command line:

```bash
sudo -u www-data php8.4 occ group:add project-a
sudo -u www-data php8.4 occ group:add-member project-a -m jdoe -m jsmith
sudo -u www-data php8.4 occ group:list-members project-a
sudo -u www-data php8.4 occ group:remove-member project-a -m jsmith
sudo -u www-data php8.4 occ group:delete project-a
```

Two peculiarities are important:

- The group `admin` is protected and cannot be deleted
  (`lib/private/Group/Group.php`). Whoever is a member of it is an
  administrator of the instance.
- Groups cannot be renamed. The group name is also the ID; there is neither an
  `occ` command nor a button for it.

When a group is deleted, the server removes all shares to this group together
with the members' personal shares derived from them
(`lib/private/Share20/DefaultShareProvider.php`, `groupDeleted`). If only one
member is removed from the group, the group share remains; only this one
account loses access.

## Group admins {#gruppen-administratoren}

A group admin manages the accounts of their groups without being an
administrator of the instance. You can only assign this role in the user
interface, in the column *Group Admin for*; the column only appears for real
administrators.

The scope results from `lib/private/SubAdmin.php` and
`settings/Controller/UsersController.php`:

| May | May not |
| --- | --- |
| create, change, disable, and delete accounts in their own groups | touch accounts outside their own groups |
| set storage quotas for these accounts | edit administrators |
| change the display names of these accounts, even if `allow_user_to_change_display_name` is `false` | appoint group admins at all; the endpoint `settings/ajax/togglesubadmins.php` requires administrator rights |

If a group admin creates an account without specifying a group, it is
automatically placed in their own groups.

The whole mechanism can be turned off. With

```php
'allow_subadmins' => false,
```

in `config/config.php`, nobody counts as a group admin anymore; only real
administrators keep access to the admin page.

To check who is a member where:

```bash
sudo -u www-data php8.4 occ user:list-groups jdoe
```

## Storage quota {#speicherkontingent}

The quota belongs to the **account**, not to the group. There is no quota per
group in owncloud.online; if you want to grade by department, set the value per
account or work with the default value.

It is resolved in this order (`lib/private/legacy/util.php`,
`getUserQuota`):

1. the value on the account, unless it is `default`,
2. otherwise `default_quota` of the app `files`,
3. if that is `none` as well, there is no limit.

Two app configuration values control the selection lists:

| Key | App | Default | Meaning |
| --- | --- | --- | --- |
| `default_quota` | `files` | `none` | default for all accounts set to *Default* |
| `quota_preset` | `files` | `1 GB, 5 GB, 10 GB` | values offered in the selection field |

```bash
sudo -u www-data php8.4 occ config:app:set files default_quota --value "10 GB"
sudo -u www-data php8.4 occ config:app:set files quota_preset --value "1 GB, 5 GB, 10 GB, 100 GB"
```

Set the quota of a single account in the column *Quota*: besides *Default* and
*Unlimited*, it offers the preset values and *Other* for a free entry such as
`512 MB` or `12 GB`. Check stored values with:

```bash
sudo -u www-data php8.4 occ user:list --attributes uid --attributes quota
```

## Custom groups {#benutzerdefinierte-gruppen}

The app `customgroups` adds groups that accounts create themselves to the
centrally maintained groups; they are meant for sharing, not for assigning
permissions. They are under *Settings → Personal → Sharing* on the "Custom
Groups" card; in the share dialog, they appear like ordinary groups. Usage and
details are described on the page of the app
[Custom Groups](../plugins/apps/customgroups.en.md).

Within such a group, there are two roles: a *Group owner* may add and remove
members, rename, delete, and assign roles; a *Member* may share with the
group, see the member list, and leave the group. Administrators see and change
all custom groups as long as `customgroups.disallow-admin-access-all` is not
set.

Two switches under *Settings → Admin → Sharing* (in the SaaS bundle, this
admin panel is hidden, and only the `occ` way works there):

| Checkbox | Key (app `customgroups`) | Default |
| --- | --- | --- |
| Only group admins are allowed to create custom groups | `only_subadmin_can_create` | `false` |
| Allow creating multiple groups with the same name | `allow_duplicate_names` | `false` |

```bash
sudo -u www-data php8.4 occ config:app:set customgroups only_subadmin_can_create --value true
```

If `allow_duplicate_names` is off, a new or renamed group must not have the
same name as another group, including one from user management or LDAP. The
comparison ignores upper and lower case, the kind and number of spaces,
invisible characters, and Unicode variants such as full width; look-alike
letters from other scripts, for example a Cyrillic "а", are not detected.
Regardless of the switch, a group name is 2 to 64 characters long, does not
start or end with whitespace or an invisible character, and contains no control
characters and no characters that switch the reading direction. Over WebDAV,
the server rejects a name that is not allowed with status 422.

Two more keys are in `config/config.php`:

| Key | Effect |
| --- | --- |
| `customgroups.disallowed-groups` | Members of these groups do not see the card and cannot create groups, not even over WebDAV |
| `customgroups.disallow-admin-access-all` | With `true`, administrators only see groups they are members of and only change groups in which they are group owner |

Guests cannot create custom groups. When the account of the last member is
deleted, the group disappears together with all shares with it.

If `shareapi_only_share_with_group_members` of the app `core` is active, a
member can only add accounts with which it shares at least one group
(`lib/Service/MembershipHelper.php` of the app).

Important for troubleshooting: the group backend of the app only declares
itself responsible for the "sharing" scope (`isVisibleForScope`). Custom groups
therefore do **not** appear in `occ group:list` and **not** in
`occ user:list-groups`, although they are real groups with the ID prefix
`customgroup_`.

The repository of the app: <https://github.com/BWTECH-github/customgroups>.

## occ commands at a glance {#occ-befehle}

| Command | Arguments and options |
| --- | --- |
| `user:add` | `uid`; `--password-from-env`, `--display-name`, `--email`, `-g/--group` (repeatable) |
| `user:delete` | `uid`; `-f/--force` |
| `user:disable` / `user:enable` | `uid` |
| `user:modify` | `uid key value`; keys: `displayname`, `email` |
| `user:resetpassword` | `user`; `--password-from-env`, `--send-email`, `--output-link` |
| `user:setting` | `uid [app] [key]`; `--value`, `--update-only`, `--delete`, `--error-if-not-exists`, `--default-value`, `--ignore-missing-user` |
| `user:list` | `[search pattern]`; `-a/--attributes` (repeatable), `-s/--show-all-attributes`, `--output` |
| `user:list-groups` | `uid`; `--output` |
| `user:lastseen` | `uid` |
| `user:inactive` | `days`; `--output` |
| `user:report` | none |
| `user:sync` | `[backend-class]`; `-l/--list`, `-u/--uid`, `-s/--seenOnly`, `-c/--showCount`, `-m/--missing-account-action` (`disable`, `remove`), `-r/--re-enable` |
| `user:home:list-dirs` | `--output` |
| `user:home:list-users` | `[path]`; `--all`, `--output` |
| `user:move-home` | `user_id new_location` |
| `group:add` | `group` |
| `group:delete` | `group` |
| `group:add-member` | `group`; `-m/--member` (repeatable) |
| `group:remove-member` | `group`; `-m/--member` (repeatable) |
| `group:list` | `[search pattern]`; `--output` |
| `group:list-members` | `group`; `--output` |

`--output` understands `plain` (default), `json`, and `json_pretty`. For
`user:list`, the possible attributes are `uid`, `displayName`, `email`,
`quota`, `enabled`, `lastLogin`, `creationTime`, `home`, `backend`, `cloudId`,
and `searchTerms`; without a selection, `displayName` is printed.

An overview of the accounts:

```bash
sudo -u www-data php8.4 occ user:report
sudo -u www-data php8.4 occ user:list --show-all-attributes --output json_pretty
```

`user:sync` compares the accounts of a backend with the `accounts` table;
`--list` shows the backend classes that come into question. Caution:
`--missing-account-action remove` deletes accounts together with their data as
soon as they are missing from the backend. If in doubt, choose `disable` and
check the list first.

## Troubleshooting {#fehlersuche}

| Symptom | Cause | Fix |
| --- | --- | --- |
| `occ user:add` aborts with "Interactive input or --password-from-env is needed" | called without a terminal, for example from a script | set `OC_PASS` and pass `--password-from-env` |
| A login name with an umlaut or another special character is rejected | character check in `lib/private/User/Manager.php` | only use `a-z`, `A-Z`, `0-9`, `+_.@-'`, 3 to 64 characters |
| A new account gets no invitation email | with *Set password for new users* checked, the email field is hidden, or email is not set up | uncheck the box; check SMTP, see [Linux server](../installation/linux-server.en.md) |
| Account deleted, files and shares are gone | `user:delete` removes the home directory, trash bin, versions, and all shares | run `files:transfer-ownership` first; restoring is only possible from a backup |
| A custom group is missing from `occ group:list` and `occ user:list-groups` | the backend is only visible for the "sharing" scope | check under *Settings → Personal → Sharing* on the "Custom Groups" card |
| A group is to be renamed | the group name is the ID; there is no renaming | create a new group, move members and shares, delete the old one |
| `occ group:delete admin` fails | the group `admin` is permanently protected | remove members one by one |
| The column *Group Admin for* is missing | the column is only rendered for real administrators (`settings/users.php`, `part.userlist.php`) | log in as an administrator |
| An account cannot change its display name | `allow_user_to_change_display_name` is `false` | remove the value, or have an administrator make the change |
| `occ user:setting <uid> files quota --value "5 GB"` has no effect | the value on the account in the `accounts` table is what counts; the setting is only evaluated when the account is synced | set the quota in the column *Quota* and check with `occ user:list -a uid -a quota` |
| Password reset, files can no longer be read | the app `encryption` was enabled | use the recovery key, see [Encryption](encryption.en.md) |
| A disabled account still takes up storage | disabling deletes nothing, it only blocks the login | transfer the data and delete the account |
