# External storage

owncloud.online can mount third-party storage targets (SMB shares, SFTP and
WebDAV servers, S3 buckets) as folders in the file tree. The files stay on the
source system; owncloud.online only keeps the metadata and passes access
through. The app `files_external` is responsible for this; more backends come
from the apps `files_external_s3` and `wnd`.

## Turning the feature on {#funktion-einschalten}

The app `files_external` is part of the release and enabled by default. The
feature itself is not: it depends on the app value `enable_external_storage`
of the app `core`, whose default is `no`
(`apps/files_external/lib/Panels/Admin.php`).

In the user interface: **Settings → Admin → Storage**, section *External
Storage*, checkbox *Enable external storage*.

On the command line:

```bash
sudo -u www-data php8.4 occ config:app:set core enable_external_storage --value yes
```

Only then does the navigation entry *External storage* appear in the files
view (`apps/files_external/appinfo/app.php`). If the feature is turned off
again, all mounted storages disappear from all accounts; the configuration
remains in the database.

## Storage backends {#backends}

A backend is the driver for a protocol. The identifier in the second column is
the value that `occ files_external:create` expects. It is looked up exactly,
case-sensitively (`StoragesBackendService::getBackend()`).

| Display name | Identifier | Provided by | Matching authentication schemes |
| --- | --- | --- | --- |
| WebDAV | `dav` | `files_external` | `password` |
| owncloud.online | `owncloud` | `files_external` | `password` |
| SFTP | `sftp` | `files_external` | `password`, `publickey` |
| Google Drive | `googledrive` | `files_external` | `oauth2` |
| SFTP with secret key login | `\OC\Files\Storage\SFTP_Key` | `files_external` | `publickey` |
| SMB Personal (unique file IDs) | `smb` | `files_external` | `password` |
| SMB Collaborative (shared file IDs) | `smb-coll` | `files_external` | `password::sessioncredentials` |
| SMB / CIFS using OC login | `\OC\Files\Storage\SMB_OC` | `files_external` | `password` |
| Local | `local` | `files_external` | `null` |
| Amazon S3 compatible (SDK v3) | `files_external_s3` | `files_external_s3` | `amazons3_accesskey` |
| Windows Network Drive | `wnd_custom` | `wnd` | `password`, `wnd_userprovided_db`, `wnd_logincredentials_db`, `wnd_kerberos` |
| Windows Network Drive (Collaborative) | `wnd_custom_collaborative` | `wnd` | `password`, `password::sessioncredentials`, `wnd_userprovided_db`, `wnd_logincredentials_db`, `wnd_kerberos` |

Notes stored in the code:

* *SFTP with secret key login* and *SMB / CIFS using OC login* are marked as
  deprecated (`deprecateTo`) and point to `sftp` and `smb`. New mounts belong
  on the successors.
* *Local* is limited to administrators and is additionally turned off as long
  as `config/config.php` does not contain
  `'files_external_allow_create_new_local' => true`
  (`StoragesBackendChecker::isAllowedAdminBackend()`). For accounts, this
  backend is blocked regardless of any setting.
* *SMB Collaborative* and *Windows Network Drive (Collaborative)* are limited
  to administrators as well.
* Not every entry in the last column is a scheme. `smb-coll` lists only
  `password::sessioncredentials`, and `wnd_custom_collaborative` lists it in
  addition. That is the *identifier* of the mechanism *Log-in credentials,
  save in session*, whose scheme is `password`. The user interface matches
  backend and mechanism by scheme **or** identifier
  (`apps/files_external/js/settings.js`), which is why exactly this one
  mechanism is offered for *SMB Collaborative*.
* `wnd_userprovided_db` and `wnd_logincredentials_db`, on the other hand, lead
  nowhere: the mechanisms of the app `wnd` with the same names have the scheme
  `password`, and no mechanism has these two values as its scheme or
  identifier. They change nothing in the options offered.

## Authentication mechanisms {#authentifizierung}

Every mechanism belongs to exactly one scheme. For a backend, the user
interface offers the mechanisms whose scheme **or** identifier is in the
column above. `occ files_external:create`, on the other hand, only compares
the schemes (`StoragesBackendService::getAuthMechanismsByScheme()`), which is
why `smb-coll` cannot be created on the command line: the command aborts with
"Authentication backend … not valid for storage backend …".

| Display name | Identifier | Scheme | Provided by |
| --- | --- | --- | --- |
| None | `null::null` | `null` | core |
| Builtin | `builtin::builtin` | `builtin` | core |
| Username and password | `password::password` | `password` | core |
| Log-in credentials, save in session | `password::sessioncredentials` | `password` | core |
| OAuth1 | `oauth1::oauth1` | `oauth1` | `files_external` |
| OAuth2 | `oauth2::oauth2` | `oauth2` | `files_external` |
| RSA public key | `publickey::rsa` | `publickey` | `files_external` |
| OpenStack | `openstack::openstack` | `openstack` | `files_external` |
| Rackspace | `openstack::rackspace` | `openstack` | `files_external` |
| Access key | `amazons3::accesskey` | `amazons3_accesskey` | `files_external_s3` |
| Global credentials | `wnd::global_credentials` | `password` | `wnd` |
| User entered, stored in database | `wnd::userprovided` | `password` | `wnd` |
| Log-in credentials, saved in database | `wnd::logincredentials_db` | `password` | `wnd` |
| Credentials hardcoded in config file | `wnd::hardcoded_config` | `password` | `wnd` |
| Kerberos | `wnd::kerberos` | `wnd_kerberos` | `wnd` |

What this means in practice:

* The four password mechanisms of the app `wnd` have the scheme `password` and
  are therefore available for every backend with the password scheme, not
  only for the two Windows network drives. Only *Kerberos* has a scheme of its
  own and appears only there. *Credentials hardcoded in config file* is also
  limited to the admin view with `setVisibility` and is missing from the
  personal settings.
* For `oauth1` and `openstack`, this release ships no backend. The three
  matching mechanisms are registered, but cannot be selected for any backend.
* *Log-in credentials, save in session* stores the user name and password
  encrypted in the session as soon as the account logs in. Without a login
  with a password (for example, WebDAV access with an app password, single
  sign-on, or the cron run), the credentials are not available, and the
  storage is mounted as unavailable.

## Mounting in the user interface {#einbinden-oberflaeche}

**Settings → Admin → Storage**, section *External Storage*. Each row of the
table has the columns *Folder name*, *External storage*, *Authentication*,
*Configuration*, and *Available for*. The last column exists only in the admin
view.

1. Under *External storage*, choose the backend from *Add storage*.
2. Enter the *Folder name*. This is the mount point in the file tree.
3. Under *Authentication*, choose one of the mechanisms that match the backend
   and fill in the fields under *Configuration*.
4. Under *Available for*, enter accounts or groups. If you leave the field
   empty, the storage applies to everyone.

The gear icon of a row opens the *Advanced settings* with the mount options.
They correspond to these keys, which `occ files_external:option` sets as well:

| Label | Key | Default |
| --- | --- | --- |
| Enable encryption | `encrypt` | `true` |
| Set read-only | `read_only` | `false` |
| Enable previews | `previews` | `true` |
| Enable sharing | `enable_sharing` | `false` |
| Check for changes | `filesystem_check_changes` | `1` |
| Compatibility with Mac NFD encoding (slow) | `encoding_compatibility` | `false` |

*Enable encryption* only appears if encryption is active on the instance.
*Enable sharing* always appears in the admin view; in the personal settings,
it only appears while `allow_user_mount_sharing` is `yes`.

## Mounting with occ {#einbinden-occ}

All subcommands come from `apps/files_external/lib/Command/`. They are only
available while the app `files_external` is enabled.

First look at the available identifiers. The command lists backends,
mechanisms, and their parameters:

```bash
sudo -u www-data php8.4 occ files_external:backends
sudo -u www-data php8.4 occ files_external:backends storage smb
sudo -u www-data php8.4 occ files_external:backends authentication
```

Then create the mount. Without `--user`, a storage for the whole system is
created; with `--user`, a personal one:

```bash
sudo -u www-data php8.4 occ files_external:create \
  /Projects smb password::password \
  -c host=fileserver.example.com -c share=projects -c domain=EXAMPLE \
  -c user=svc_owncloud -c password=secret
```

`--dry` creates nothing and only shows what would be created. On success, the
command prints the storage ID; all following commands work with this ID.

Set the applicable accounts and groups (only possible for system storages):

```bash
sudo -u www-data php8.4 occ files_external:applicable 3 --add-group projectteam
sudo -u www-data php8.4 occ files_external:applicable 3 --remove-user testaccount
sudo -u www-data php8.4 occ files_external:applicable 3 --remove-all
```

Read and change the backend configuration and the mount options. Without a
value, the existing one is printed:

```bash
sudo -u www-data php8.4 occ files_external:config 3 host
sudo -u www-data php8.4 occ files_external:config 3 root /department/projects
sudo -u www-data php8.4 occ files_external:option 3 read_only true
```

Check the connection to the target. `-c` supplies values that are missing in
the stored configuration. For mechanisms that take the credentials from the
session, this is mandatory, because `occ` has no session:

```bash
sudo -u www-data php8.4 occ files_external:verify 3
sudo -u www-data php8.4 occ files_external:verify 3 -c user=svc -c password=secret
```

List, back up, restore, and delete:

```bash
# system storages
sudo -u www-data php8.4 occ files_external:list
# personal storages of an account
sudo -u www-data php8.4 occ files_external:list jdoe
# all, including passwords
sudo -u www-data php8.4 occ files_external:list --all --show-password

sudo -u www-data php8.4 occ files_external:export > storages.json
sudo -u www-data php8.4 occ files_external:import storages.json
sudo -u www-data php8.4 occ files_external:delete 3 --yes
```

`files_external:export` is `files_external:list` with fixed options
(`--show-password`, `--full`, `--importable-format`, JSON) and therefore
contains credentials in plain text. Handle the file accordingly.
`files_external:import` reads either from a file or from `-` for standard
input; the old `mount.json` format is rejected.

## Mounted by the administrator or personal {#administrativ-oder-persoenlich}

Both kinds use the same backends, but behave differently.

| | Mounted by the administrator | Personal |
| --- | --- | --- |
| Created through | admin settings, `files_external:create` without `--user` | personal settings, `files_external:create --user <uid>` |
| Applies to | all accounts, or the accounts and groups set under *Available for* | only the account that created it |
| Can be moved in the file tree | no | yes |
| Can be removed by the account | no | yes |
| `files_external:applicable` | yes | no, the command aborts with a message |

Personal mounts are mounted as `PersonalMount`, and this class implements
`MoveableMount`. That is the reason for the difference when moving and
removing.

For accounts to be allowed to mount storage themselves at all, two app values
are needed. The switch *Allow users to mount external storage* writes
`allow_user_mounting` in the app `files_external`; the backends checked below
it are stored as a list of their identifiers in `user_mounting_backends`. If
the list is empty, mounting remains blocked, even if the switch is set to
`yes` (`StoragesBackendChecker::isUserMountingAllowed()`).

| App | Key | Default | Effect |
| --- | --- | --- | --- |
| `core` | `enable_external_storage` | `no` | enables the feature as a whole |
| `files_external` | `allow_user_mounting` | `no` | allows accounts to create their own mounts |
| `files_external` | `user_mounting_backends` | empty | identifiers of the backends allowed for this, comma-separated |
| `core` | `allow_user_mount_sharing` | `yes` | sharing on storages that users mounted themselves |

```bash
sudo -u www-data php8.4 occ config:app:set files_external allow_user_mounting --value yes
sudo -u www-data php8.4 occ config:app:set files_external user_mounting_backends --value smb,sftp,dav
sudo -u www-data php8.4 occ config:app:get core allow_user_mount_sharing
```

If `allow_user_mount_sharing` is `no`, owncloud.online sets `enable_sharing`
to `false` when mounting every personal storage, regardless of what the mount
options say (`ConfigAdapter::getMountsForUser()`).

The occ commands do not check these permissions. `files_external:create
--user` creates a personal mount even if `allow_user_mounting` is `no`.

## External storage or primary object storage {#externer-oder-primaerer-speicher}

Both are storage outside the local file system, but the two have nothing to
do with each other.

| | External storage | Primary object storage |
| --- | --- | --- |
| App | `files_external` (+ `files_external_s3`, `wnd`) | `files_primary_s3` |
| Affects | individual folders that are mounted in addition | all files of all accounts |
| Set up through | user interface or `occ files_external:*` | `'objectstore'` in `config/config.php` |
| Can be changed in operation | yes, at any time | no, a decision to make before going into operation |
| Switching later | not necessary | existing files are not moved automatically |

The primary object storage replaces the root file system of the instance. If
`objectstore` or `objectstore_multibucket` is set, the object storage is set up
instead of the local root storage when the file system is built
(`lib/private/legacy/util.php`), and every account gets its home directory from
the `ObjectHomeMountProvider`.

With `files_external_s3`, an S3 bucket can also be mounted as ordinary external
storage. That is the difference between "S3 is a folder" and "S3 is the data
storage of the instance". An object storage explicitly cannot be configured as
external storage through the user interface or the storages API; the request
is rejected with *Objectstore forbidden* (`StoragesController`).

`files_primary_s3` ships two commands:

```bash
sudo -u www-data php8.4 occ s3:list
sudo -u www-data php8.4 occ s3:list my-bucket
sudo -u www-data php8.4 occ s3:create-bucket my-bucket
```

## SMB in particular {#smb}

The following also applies to SMB and to the Windows network drives of the
app `wnd`:

* Either the PHP extension `smbclient` is needed (the check looks for
  `smbclient_state_new`) or the command line program `smbclient` in the
  `PATH`. If both are missing, the storage page reports that `smbclient` is
  not installed, and the backend disappears from the list.
* If the *Domain* field is filled in, the user name is combined into
  `DOMAIN\user` before the connection is made
  (`Lib\Backend\SMB::manipulateStorageConfig()`).
* `'smb.logging.enable' => true` in `config/config.php` turns on debug output
  for SMB access.

About upper and lower case: SMB servers usually treat file names without
distinguishing upper and lower case, but owncloud.online distinguishes them.
Two places are affected.

First, the identifiers. `files_external:create` looks up backend and
mechanism as exact strings. `smb` works, `SMB` does not: the command aborts
with "Storage backend with identifier … not found". The same applies to the
list in `user_mounting_backends`.

Second, the file names. If the server returns no match for a single query,
owncloud.online reads the parent directory instead and compares the names
with `===`, that is, case-sensitively (`Lib\Storage\SMB::getFileInfo()`). If
the spelling queried differs from the one on the share, this fallback does not
find the file. This branch does not depend on whether the PHP extension or the
program `smbclient` is used: the condition in the code checks for `IShare`, and
both access methods satisfy it.

Besides its operating commands (`wnd:listen`, `wnd:notifications`,
`wnd:process-queue`), the app `wnd` ships a command that tests a share
independently of any mount:

```bash
sudo -u www-data php8.4 occ wnd:test fileserver.example.com projects svc_owncloud --domain EXAMPLE --list
```

If the password is left out, the command asks for it without showing what you
type.

## Troubleshooting {#fehlersuche}

| Symptom | Cause | Fix |
| --- | --- | --- |
| No *External Storage* section in the settings, no `files_external:*` in `occ list` | the app `files_external` is disabled | `occ app:enable files_external` |
| The section is there, but there is no entry in the files view | `enable_external_storage` is `no` | `occ config:app:set core enable_external_storage --value yes` |
| "Note: "smbclient" is not installed. Mounting of … is not possible." | neither the PHP extension `smbclient` nor the program of the same name is available | install the extension, reload PHP-FPM, reload the storage page |
| A backend is missing from the list although the app is enabled | missing dependency: `getAvailableBackends()` hides backends with unmet dependencies | install the dependency; read the message above the table |
| *Local* is not offered | `files_external_allow_create_new_local` is not set | set the key to `true` in `config/config.php`, or choose another backend |
| Red row, dialog *Credentials required* | the mechanism expects credentials per account and has none for this account yet | enter the credentials in the dialog; it only appears for mechanisms that take input per account, otherwise "Storage with id "…" is not user editable" appears |
| "Couldn't access. Please logout and login to activate this mount point" | mechanism `password::sessioncredentials`, and the session holds no credentials | log out and log in again; for access without a password login, choose a mechanism with stored credentials |
| `files_external:verify` reports missing data, but the user interface shows the storage as green | `occ` has no session from which a session-based mechanism could read | supply the values with `-c user=… -c password=…` |
| `Storage backend with identifier "…" not found` | identifier misspelled; it is case-sensitive | copy the spelling from `occ files_external:backends storage` |
| `Authentication backend "…" not valid for storage backend "…"` | the scheme of the mechanism does not match the backend | `occ files_external:backends storage <identifier>` lists the allowed values under `supported_authentication_backends` |
| Accounts do not see the section for mounting their own storage | `allow_user_mounting` is `no`, or `user_mounting_backends` is empty | set both values |
| A storage an account mounted itself cannot be shared | `allow_user_mount_sharing` is `no` and overrides `enable_sharing` | set the app value to `yes` |
| `files_external:applicable` aborts with "Can't change applicables on personal mounts" | the ID belongs to a personal storage | a personal storage always has exactly one applicable account; use system storages |
| Files stay local although `objectstore` is set | the primary object storage was set up afterwards | owncloud.online does not move existing data by itself |

Connection errors and their causes are in the log, see
[Server log and error messages](logging.en.md). An overview of all `occ`
commands is in the [occ reference](occ-reference.en.md), notes on installing
the additional apps under [Apps and Marketplace](apps-market.en.md).
