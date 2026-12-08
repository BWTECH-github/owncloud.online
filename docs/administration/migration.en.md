# Moving to another server

A move transfers an existing instance to new hardware or another hosting
provider. Three things belong together inseparably and must come from the
**same point in time**: the data directory, the database, and
`config/config.php`. If they do not match, metadata points to files that do
not exist, or the other way round.

## Requirements on the target server {#voraussetzungen}

| Item | Requirement |
| --- | --- |
| Code version | identical to the source (`occ status`); otherwise, also plan for `occ upgrade` |
| PHP | 8.4 with the same extensions |
| Database | the same type as in `dbtype`, see [special case](#sonderfall-wechsel-des-datenbanktyps) |
| Services | everything referenced in `config.php`: `memcache.local` (APCu), `memcache.locking` with a `redis` block |
| Paths | easiest with the same paths as before; then the home moves in step 6 are not needed at all |

The old `config/config.php` is carried over, not created anew. It contains
`instanceid`, `passwordsalt`, and `secret`. `secret` is the key with which
`OC\Security\Crypto` encrypts and decrypts stored credentials (table
`credentials`, for example for external storage) and login tokens (table
`authtoken`). A newly created `config.php` means that all these values become
unusable.

## 1. Maintenance mode on the old server {#schritt-wartungsmodus}

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ maintenance:mode --on
```

The command sets `maintenance` to `true`; every web request is then answered
with HTTP 503 and the maintenance page. It does not force a logout, and
existing sessions are not discarded. `occ` also advises stopping the web
server; for a consistent backup, that is the safe way:

```bash
systemctl stop apache2
systemctl stop php8.4-fpm
```

Also disable the cron entry of the old server so that no background job writes
anything during the transfer (see
[Background jobs (cron)](background-jobs.en.md)).

## 2. Back up the data directory, database, and config.php {#schritt-sicherung}

```bash
tar -czf /root/oco-data-$(date +%F).tar.gz /var/owncloud-online-data
mysqldump --single-transaction -u root -p owncloud_online \
  > /root/oco-db-$(date +%F).sql
cp /var/www/owncloud.online/config/config.php /root/oco-config-$(date +%F).php
```

The data directory contains not only the user files, but also hidden files
that are needed for it to work: the marker file `.ocdata`, the `.htaccess` and
the `index.html` from the setup protection, and, depending on the
configuration, `owncloud.log` and, with encryption enabled, the key
directories `files_encryption/`. With `dbtype` `sqlite`, the database file
itself is there as well.

!!! warning "Hidden files"
    `cp /old/* /new/` does not transfer files whose names start with a dot. If
    `.ocdata` is missing afterwards, the instance starts with "Your Data
    directory is invalid". Always use `tar` or `rsync -a` on the
    **directory**, not on its contents.

## 3. Transfer {#schritt-uebertragung}

```bash
# user data (keeps permissions and ACLs)
rsync -aAX /var/owncloud-online-data/ new.example.com:/var/owncloud-online-data/

# database dump and the old config.php
scp /root/oco-db-*.sql new.example.com:/root/
scp /root/oco-config-*.php new.example.com:/root/
```

Import on the target server:

```bash
mysql -u root -p owncloud_online < /root/oco-db-2026-08-13.sql
cp /root/oco-config-2026-08-13.php /var/www/owncloud.online/config/config.php
chown www-data:www-data /var/www/owncloud.online/config/config.php
```

!!! warning "Owner of config.php"
    `occ` aborts if it does not run as the user who owns `config/config.php`:
    "Console has to be executed with the user that owns the file
    config/config.php". If the copied file stays with `root`, the very first
    `sudo -u www-data` call in step 4 fails. That is why the `chown` follows
    directly after copying.

The application code is not copied, but installed regularly on the target
server (see [Empty Linux server](../installation/linux-server.en.md)). The
database and `config.php` freshly created in the process are then replaced by
the dump and the file you brought along. One exception is the directory
`apps-external`: all apps installed later through the Market end up there
(`apps_paths`, entry with `"writable" => true`). It is inside the code tree and
is therefore not included in any data backup.

## 4. Adjust the configuration {#schritt-konfiguration}

Two values belong in the file **before** the first `occ` call: the database
access and the data directory. Without valid database access, every command
aborts at its first access. A wrong `datadirectory`, on the other hand, does
not stop `occ` (the directory check does not run on the console), but every
command that touches files then works in the wrong place. Enter both directly
in `config/config.php`:

```php
'datadirectory' => '/var/owncloud-online-data',
'dbhost' => '127.0.0.1',
'dbname' => 'owncloud_online',
'dbuser' => 'owncloud_user',
'dbpassword' => 'CHANGE_ME',
```

After that, the other values can be set with `occ`:

```bash
# new host name (index 0 replaces the first entry,
# any other index adds to the list)
sudo -u www-data php8.4 /var/www/owncloud.online/occ \
  config:system:set trusted_domains 0 --value=cloud.example.com

# base URL for cron, occ, and all links they generate
sudo -u www-data php8.4 /var/www/owncloud.online/occ \
  config:system:set overwrite.cli.url --value=https://cloud.example.com

# check
sudo -u www-data php8.4 /var/www/owncloud.online/occ config:list system
```

| Key | Why it has to be touched during a move |
| --- | --- |
| `trusted_domains` | if the new host name is not listed, the server answers every request with HTTP 400 and "You are accessing the server through an untrusted domain.". The check only applies on the web, not in `occ`. |
| `datadirectory` | absolute path to the data directory on the **new** server |
| `dbhost`, `dbname`, `dbuser`, `dbpassword` | access to the new database; leave `dbtableprefix` unchanged |
| `overwrite.cli.url` | otherwise, links from cron emails and notifications keep pointing to the old server |

If the subpath (web root) changes as well, a run for the `.htaccess` is needed
afterwards. It contains the `ErrorDocument` paths, which in CLI mode are
derived from `overwrite.cli.url`:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ maintenance:update:htaccess
```

If the instance runs behind a reverse proxy, also check `trusted_proxies`,
`overwriteprotocol`, and, if applicable, `overwritehost`, see
[Security and setup warnings](security-hardening.en.md).

## 5. Set permissions {#schritt-rechte}

The web server user must be able to write to the data directory; the directory
itself must not be readable for other users. The server checks this at
startup and otherwise reports "Your Data directory is readable by other
users".

```bash
chown -R www-data:www-data /var/owncloud-online-data
chown -R www-data:www-data /var/www/owncloud.online
chmod 0770 /var/owncloud-online-data
chmod 0640 /var/www/owncloud.online/config/config.php
```

## 6. Rescan the files {#schritt-home-pfade}

The home directory of every account is stored as an absolute path in the table
`accounts` (column `home`). The value is only written when the account is
created; a later `user:sync` does not correct it. If the path of the data
directory has changed, these entries therefore still point to the old
location. First check which root directories are actually stored:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ user:home:list-dirs
sudo -u www-data php8.4 /var/www/owncloud.online/occ user:home:list-users /old/path
```

If the path is wrong, `user:move-home` moves the home. The argument is the
**parent** directory; the command disables the account, copies with `rsync`,
enters the new path, and enables the account again:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ \
  user:move-home alice /var/owncloud-online-data
```

Two conditions of the command determine the order of the move: the current
home must **still exist** on disk, otherwise it aborts with "Current user home
… does not exist. Not mounted? Non local storage?"; and there must not yet be
a **non-empty** folder of the account below the target directory, otherwise it
reports "New user folder … is either not readable or not empty". If the files
are already at the new path, the command therefore no longer helps.

This means: if the path of the data directory really is to change, first
restore the data directory under the **old** path, then move the accounts one
by one to the new path with `user:move-home`, and only then adjust
`datadirectory`. The command only copies; the old home stays in place and has
to be deleted by hand. On S3 primary storage, it refuses to work. Keeping the
path unchanged is still the least effort.

Then scan the files so that the file cache matches the file system again:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ files:scan --all
```

If individual files are still missing from the user interface afterwards,
`occ files:scan --all --repair` helps. This run repairs detached cache entries
and takes considerably longer.

Then run the repair steps. They **only** work in maintenance mode; without it,
the command aborts with "Turn on maintenance mode to use this command.":

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ maintenance:repair
```

If the database dump comes from a running system, it can contain lock entries
from interrupted transfers. This only affects instances without
`memcache.locking`: if Redis is configured there, the locks are in the cache
and do not move along in the first place.

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ maintenance:file-locks --cleanup-expired
```

## 7. Turn off maintenance mode {#schritt-wartungsmodus-aus}

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ maintenance:mode --off
systemctl start php8.4-fpm
systemctl start apache2
```

## What the move does not include {#nicht-enthalten}

The data directory, database, and `config.php` cover the instance, but not its
environment. These items have to be set up separately on the target server:

| Not included | Consequence if it is forgotten |
| --- | --- |
| Web server and TLS configuration | instance not reachable, or only unencrypted |
| Cron entry for `cron.php` | trash bin, versions, and shares never expire; no emails |
| PHP extensions and services (APCu, Redis) | `config.php` refers to caches that do not exist |
| `apps-external` (apps installed through the Market) | apps are missing or disabled |
| Log file outside the data directory (`logfile`) | target path does not exist, logging goes nowhere |
| System packages, firewall, backup jobs | operation is not secured |

What must not be taken along in changed form, on the other hand, are
`instanceid`, `passwordsalt`, and `secret`. They are part of the carried-over
`config.php` and stay unchanged.

## What to check afterwards {#pruefen}

```bash
# version, installation state
sudo -u www-data php8.4 /var/www/owncloud.online/occ status

# environment dependencies (empty output = OK)
sudo -u www-data php8.4 /var/www/owncloud.online/occ check

# apps complete and enabled
sudo -u www-data php8.4 /var/www/owncloud.online/occ app:list

# job list with "Last Run" per job (ISO timestamp)
sudo -u www-data php8.4 /var/www/owncloud.online/occ background:queue:status

# time of the last cron run (Unix time, should be recent)
sudo -u www-data php8.4 /var/www/owncloud.online/occ config:app:get core lastcron

# home paths point to the new data directory
sudo -u www-data php8.4 /var/www/owncloud.online/occ user:home:list-dirs
```

Plus the checks that only become visible in operation:

1. Log in through the new host name.
2. Upload a file and download it again.
3. Open an existing public link.
4. Open external storage, if set up. This shows whether `secret` was carried
   over correctly.
5. Connect a sync client and check a change in both directions.
6. Go through the setup warnings under **Settings → Admin → General**.

`occ maintenance:data-fingerprint` is **not** part of a normal move. The
command signals to all clients that a backup has been restored, and it
triggers conflict dialogs there. It is only right if you have gone back to an
older state of the data.

## Special case: changing the database type {#sonderfall-wechsel-des-datenbanktyps}

A move is not a good occasion to change the database type at the same time.
The former command `db:convert-type` has been **removed** in this version
(changelog: "This experimental command is untested and unsupported and
therefore removed."). So there is no supported in-place conversion.

In practice, two ways remain:

**Keep the type.** The move works as above; only `dbhost`, `dbname`, `dbuser`,
and `dbpassword` change. With `dbtype` `sqlite`, the database is in the data
directory and moves along automatically with the `rsync` from step 3. SQLite is
unsuitable for production, see [Database](database.en.md).

**Set up anew.** Create a fresh installation with the target type …

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ maintenance:install \
  --database mysql --database-name owncloud_online \
  --database-host 127.0.0.1 --database-user owncloud_user \
  --admin-user admin --data-dir /var/owncloud-online-data
```

The command asks interactively for the passwords of the database and the
administrator account if `--database-pass` and `--admin-pass` are missing.
Then put the user files into the home directories and scan them with
`occ files:scan --all`. The price is high and must be known beforehand:
everything that exists only in the database is lost afterwards: shares (table
`share`), comments, tags, accounts of the internal backend, the configuration
of external storage, and all app settings. `instanceid`, `passwordsalt`, and
`secret` are created anew as well, which makes stored credentials and login
tokens invalid. Plan this way separately from the server move and not in the
same maintenance window.

## Troubleshooting {#fehlersuche}

| Symptom | Cause | Fix |
| --- | --- | --- |
| "You are accessing the server through an untrusted domain.", HTTP 400 | the new host name is missing from `trusted_domains` | `occ config:system:set trusted_domains 0 --value=cloud.example.com`; the check does not apply in `occ`, so the command runs anyway |
| "Your Data directory is invalid" | `.ocdata` is missing; hidden files were left out when copying | transfer the data directory again with `tar` or `rsync -a` |
| "Your Data directory must be an absolute path" | `datadirectory` entered as a relative path | set an absolute path in `config/config.php` |
| "Your Data directory is readable by other users" | permissions too open after copying | `chmod 0770` on the data directory |
| `occ` aborts with a database error | `dbhost`/`dbname`/`dbuser` still point to the old server | correct the values in `config/config.php`, then call it again |
| Accounts exist, but files are empty | stored home paths point to the old data directory | check `occ user:home:list-dirs`; use `occ user:move-home` only while the files are still at the old path, then `occ files:scan --all` |
| Files are on disk, but missing from the user interface | the file cache does not know them | `occ files:scan --all`; add `--repair` for detached entries |
| External storage reports login errors | `secret` differs because `config.php` was created anew | restore the original `config.php`; otherwise, enter the credentials again |
| Links in emails point to the old server | `overwrite.cli.url` not adjusted | set the value; the links are generated anew at the next cron run |
| Trash bin grows, no notifications | the cron entry was not carried over | set up cron on the new server, check `occ config:app:get core lastcron` |
| "Turn on maintenance mode to use this command." | `maintenance:repair` called without maintenance mode | `occ maintenance:mode --on`, repeat the command |
| The user interface permanently shows maintenance mode | `maintenance` is still `true` | `occ maintenance:mode --off` |
| Uploads fail with lock errors | lock entries from the interrupted session in the dump (only without `memcache.locking`) | `occ maintenance:file-locks --cleanup-expired` |
| `occ upgrade` aborts with "Upgrade is not possible" and names apps that do not exist on the new server | the database comes from an older instance with apps whose code is missing on the target (enterprise apps such as `systemtags_management`, apps of the old platform such as `account`) | from 11.0.19 on, the repair step disables such apps and names them in the output; the upgrade runs through. Before that: `occ app:disable <app>` for each app (the command is also available in the upgrade state), then `occ upgrade` again |

### Moving from an older version (for example version 10.x) {#versionswechsel}

If you change the version during the move, you bring along a database in which
apps are recorded as enabled that do not exist on the target. On a version 10.x
instance with enterprise apps, that can easily be a dozen. The repair step
"Upgrade app code from the marketplace" first tries to get them from the
Market. Up to 11.0.18, whatever the Market did not know was a reason to abort:
"Upgrade is not possible", the instance stayed in maintenance mode, and an
`occ app:disable` by hand was due for each app.

Since 11.0.19: **an app without code cannot do anything.** The "enabled" entry
is all that is left of it, and it only blocks. The repair step sets it to
"off", names every app handled this way in the output, and continues:

```
Repair warning: The following apps were enabled but have no code on this
server and could not be fetched from the marketplace. They have been
disabled so the upgrade can continue; install them from the marketplace if
you still need them: account, systemtags_management
```

If you still need one of these apps, install it from the Market after the
upgrade and enable it. That would have been necessary after the abort as well.
Apps that are present **with** code but do not match the version remain a
reason to abort: there is something to repair there, and silently disabling
them would hide it.

Only what is **really** missing is disabled: the repair step first checks that
every path from `apps_paths` is readable and that the app has no folder in any
of them. If a path is not readable (mount missing, permissions) or there is a
folder without a readable `appinfo/info.xml`, nothing is disabled and the
upgrade aborts as before. In that case, the code is only temporarily
unreachable, and silently disabling the app would hide the actual error. Every
disabled app is also recorded with its previous `enabled` value in the server
log (`owncloud.log`, app `core`), even if `occ upgrade --no-warnings`
suppresses the console warning.

The exact reason is always in the server log, see
[Server log and error messages](logging.en.md). The complete procedure for
backup and the way back is described under
[Backups and updates](backups-updates.en.md).
