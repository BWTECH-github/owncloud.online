# occ command line

`occ` is the command line administration tool of owncloud.online. It is the
file `occ` in the root directory of the installation, starts the same
environment as the web interface, and also loads the commands of the enabled
apps. The set of commands is therefore not fixed: it depends on whether the
instance is installed, whether it is in maintenance mode, and which apps are
enabled.

## Calling occ {#aufruf}

```bash
# list all available commands
sudo -u www-data php8.4 /var/www/owncloud.online/occ list

# help for a single command with all options
sudo -u www-data php8.4 /var/www/owncloud.online/occ user:add --help
```

The call works from any working directory as long as the full path is given:
`console.php` changes to the installation directory itself. For brevity, the
examples on this page leave out the path.

The PHP extensions **posix** (hard requirement; without it, `occ` aborts
immediately) and **pcntl** (soft requirement; without it, long-running
commands cannot be interrupted cleanly, and a warning appears) are required.

## Permissions: always as the web server user {#rechte}

Before every run, `occ` checks whether the calling user is the owner of
`config/config.php`. If not, the call aborts:

```text
Console has to be executed with the user that owns the file config/config.php
```

In the standard installation, that is `www-data`. Therefore, without
exception:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ status
```

A call as `root` is wrong even if it runs through: files and directories
created in the process (log file, previews, files in the data directory)
belong to `root` afterwards and can no longer be written by the web server.
The same applies to the cron entry, see [Background jobs](background-jobs.en.md).

## Global options {#globale-optionen}

| Option | Effect |
| --- | --- |
| `--help`, `-h` | help for the command instead of running it |
| `-v`, `-vv`, `-vvv` | more detailed output |
| `--no-warnings` | suppresses global notes and prints only the command output |
| `--output=plain\|json\|json_pretty` | machine-readable output; only for commands based on `OC\Core\Command\Base`, among them `status`, `check`, `app:list`, `user:list`, `group:list`, `config:list` |

```bash
sudo -u www-data php8.4 occ status --output=json_pretty
```

## Maintenance mode {#wartungsmodus}

Maintenance mode is set with `occ` and writes the system value `maintenance`
to `config/config.php`:

```bash
sudo -u www-data php8.4 occ maintenance:mode --on
sudo -u www-data php8.4 occ maintenance:mode --off

# without an option: show the current state
sudo -u www-data php8.4 occ maintenance:mode
```

What matters in practice: **in maintenance mode, `occ` loads no apps.** Their
commands disappear from the list as well. `occ` points this out at startup:

```text
owncloud.online is in maintenance mode - no app have been loaded
```

| Operation | In maintenance mode |
| --- | --- |
| Core commands (`user:*`, `group:*`, `config:*`, `db:*`, `migrations:*`, `maintenance:*`, `upgrade`, `log:*`) | available |
| App commands (`files:*`, `trashbin:*`, `versions:*`, `dav:*`, `files_external:*`, `market:*`) | **not** available; the apps are not loaded |
| `occ system:cron`, and with it `cron.php` on the command line, which only calls `occ system:cron` | aborts with "We are in maintenance mode, skipping cron" |
| Web interface (`index.php`) | HTTP 503 with `Retry-After: 120` and the maintenance page |
| Sync clients (`remote.php`, WebDAV) | HTTP 503 "System in maintenance mode.", without `Retry-After` |

Two other states limit the set of commands in the same way:

* **Not installed:** only `maintenance:install` is available, plus the few
  commands that need no installation (`status`, `check`, `integrity:*`,
  `app:check-code`, `l10n:createjs`).
* **Update pending:** if the instance reports "owncloud.online or one of the
  apps require upgrade", the apps are not loaded. The set of commands is the
  same as in maintenance mode, so the core commands remain available. The way
  out is `occ upgrade`.

Single-user mode (`maintenance:singleuser`, system value `singleuser`) is
different: it keeps the apps loaded. In this mode, `occ system:cron` aborts
with "We are in admin only mode, skipping cron", the web interface answers
accounts outside the group `admin` with HTTP 503, and the WebDAV endpoint
refuses every request with "System in single user mode.", including those of
administrators.

## Maintenance and update {#wartung-und-update}

| Command | Purpose |
| --- | --- |
| `status` | print version, edition, and installation state |
| `check` | check the dependencies of the server environment |
| `upgrade` | run the update routines after installing a new version |
| `maintenance:mode` | turn maintenance mode on or off, or query it |
| `maintenance:singleuser` | turn single-user mode on or off, or query it |
| `maintenance:repair` | run repair steps (`--list`, `--single`, `--include-expensive`) |
| `maintenance:file-locks` | show and clean up transactional file locks |
| `maintenance:data-fingerprint` | renew the data fingerprint after restoring a backup |
| `maintenance:update:htaccess` | rewrite the `.htaccess` |
| `maintenance:mimetype:update-db` | update MIME types in the database and the file cache |
| `maintenance:mimetype:update-js` | regenerate `mimetypelist.js` |
| `maintenance:install` | set up the instance (only available before the installation) |
| `previews:cleanup` | remove previews without a matching file |
| `integrity:check-core` | check the signature of the core code |
| `integrity:check-app` | check the signature of an app |

An update first installs the code and then runs `occ upgrade`:

```bash
sudo -u www-data php8.4 occ maintenance:mode --on
sudo -u www-data php8.4 occ upgrade
sudo -u www-data php8.4 occ maintenance:mode --off
```

On the channel shipped, `integrity:check-core` gives no reliable result; the
details are under [Security and setup warnings](security-hardening.en.md).

This command releases file locks left behind after a crash:

```bash
# safe during operation: expired locks only
sudo -u www-data php8.4 occ maintenance:file-locks --cleanup-expired

# all locks; requires maintenance mode
sudo -u www-data php8.4 occ maintenance:file-locks --all
```

With `--dry-run`, the command only shows what it would delete.

## Accounts and groups {#konten-und-gruppen}

| Command | Purpose |
| --- | --- |
| `user:add` | create an account |
| `user:delete` | delete an account |
| `user:modify` | change the details of an account |
| `user:disable` | disable an account |
| `user:enable` | enable a disabled account again |
| `user:list` | list accounts with their attributes |
| `user:list-groups` | list the groups of an account |
| `user:lastseen` | show the last login of an account |
| `user:inactive` | report accounts that have not logged in for N days |
| `user:report` | print the number of accounts with access |
| `user:resetpassword` | reset the password of an account |
| `user:setting` | read and change the settings of an account |
| `user:sync` | take over accounts from a backend into the accounts table |
| `user:move-home` | move the home directory of an account |
| `user:home:list-dirs` | list all root directories used for home directories |
| `user:home:list-users` | list all accounts whose home is below a path |
| `group:add` | create a group |
| `group:delete` | delete a group |
| `group:list` | list groups |
| `group:add-member` | add members to a group |
| `group:remove-member` | remove members from a group |
| `group:list-members` | list the members of a group |
| `twofactorauth:enable` | turn on two-factor authentication for an account |
| `twofactorauth:disable` | turn off two-factor authentication for an account |

`user:sync` is the command for connected directory services. It accepts the
short forms `ldap`, `samba`, and `shibboleth` instead of the full class name,
and `--list` lists the active backends:

```bash
sudo -u www-data php8.4 occ user:sync --list
sudo -u www-data php8.4 occ user:sync ldap --missing-account-action=disable
```

`--missing-account-action` takes `disable` or `remove`. **`remove` deletes the
account together with its data and files.** In regular operation, use
`disable`.

## Files and file system {#dateien}

| Command | Purpose |
| --- | --- |
| `files:scan` | check the file system for changes and update the file cache |
| `files:cleanup` | remove orphaned entries from the file cache |
| `files:check-cache` | check whether a file actually exists in primary storage |
| `files:remove-storage` | remove a storage and its cache entries from the database |
| `files:checksums:verify` | compare stored checksums with newly calculated ones |
| `files:transfer-ownership` | transfer all files and folders of an account to another one, including shares |
| `files:troubleshoot-transfer-ownership` | look for problems left by a previous transfer |
| `trashbin:cleanup` | permanently remove deleted files |
| `trashbin:expire` | let the trash bin expire according to the configured rules |
| `versions:cleanup` | remove file versions |
| `versions:expire` | let file versions expire according to the configured rules |
| `files_external:list` | list configured external storages |
| `files_external:create` | create an external storage |
| `files_external:delete` | delete an external storage |
| `files_external:config` | manage the backend configuration of a storage |
| `files_external:option` | manage the mount options of a storage |
| `files_external:applicable` | manage the applicable accounts and groups of a storage |
| `files_external:backends` | show the available storage and authentication backends |
| `files_external:verify` | check the configuration of a storage against the target |
| `files_external:import` | import storage configurations |
| `files_external:export` | export storage configurations |

`files:scan` is the command you need after every change made directly in the
data directory; otherwise, the file cache does not know the new files:

```bash
# one account
sudo -u www-data php8.4 occ files:scan alice

# only one subpath
sudo -u www-data php8.4 occ files:scan --path="/alice/files/Music"

# all accounts
sudo -u www-data php8.4 occ files:scan --all
```

There are also `--group`, `--unscanned` (only files that were not scanned
completely), and `--repair` for detached cache entries. `--repair` is
considerably slower and belongs in a maintenance window.

## Shares {#freigaben}

| Command | Purpose |
| --- | --- |
| `sharing:cleanup-remote-storages` | remove `shared::` storages for which no entry exists in `shares_external` anymore |
| `incoming-shares:poll` | poll incoming federated shares for changes by hand |
| `federation:trusted-servers:add` | add a trusted server |
| `federation:trusted-servers:list` | list trusted servers |
| `federation:trusted-servers:remove` | remove a trusted server |

When an account is transferred, its shares move along. `files:transfer-ownership`
is responsible for that, see the previous section.

## Configuration {#konfiguration}

| Command | Purpose |
| --- | --- |
| `config:list` | print all values (`system`, an app name, or `all`) |
| `config:system:get` | read a value from `config.php` |
| `config:system:set` | set a value in `config.php` |
| `config:system:delete` | remove a value from `config.php` |
| `config:app:get` | read an app value from the database |
| `config:app:set` | set an app value in the database |
| `config:app:delete` | remove an app value from the database |
| `config:import` | import a list of values |

```bash
sudo -u www-data php8.4 occ config:list system
sudo -u www-data php8.4 occ config:system:set loglevel --value 2 --type integer
```

`config:list` replaces a fixed set of confidential **system values** with
`***REMOVED SENSITIVE VALUE***`, among them `dbpassword`, `passwordsalt`,
`secret`, `mail_smtppassword`, `ldap_agent_password`, `license-key`, and the
credentials under `redis` and `objectstore`. Only `--private` prints them in
plain text. **The command does not filter the app values from the
database**: with `config:list all` and `config:list <app>`, they appear
unchanged in the output even without `--private`. The output therefore never
belongs in a ticket or a repository unchecked. The individual keys are
described in [Configuration (config.php)](config-reference.en.md).

## Background jobs {#hintergrundauftraege}

| Command | Purpose |
| --- | --- |
| `background:cron` | set the execution mode to system cron |
| `background:ajax` | set the execution mode to AJAX |
| `background:webcron` | set the execution mode to Webcron |
| `background:queue:status` | show the state of the queue |
| `background:queue:execute` | run a single job from the queue |
| `background:queue:delete` | delete a job from the queue |
| `system:cron` | process the background jobs once, like a cron run |

The three `background:` commands write the same app value `core` /
`backgroundjobs_mode`; you can query it with
`config:app:get core backgroundjobs_mode`. `cron` is recommended; setup and
checks are under [Background jobs](background-jobs.en.md).

`system:cron` aborts if an update is pending, if maintenance mode or
single-user mode is active, or if the execution mode is `none`. With
`--progress`, it shows a progress bar; this option explicitly does not belong
in a crontab entry.

## Database {#datenbank}

| Command | Purpose |
| --- | --- |
| `db:convert-mysql-charset` | switch the character set of a MySQL/MariaDB database to `utf8mb4` |
| `db:restore-default-row-format` | restore the default row format of the MySQL/MariaDB tables |
| `migrations:status` | show the state of the migrations |
| `migrations:migrate` | run migrations up to a version or up to the latest one |
| `migrations:execute` | run a single migration specifically |

Before each of these operations, create a database backup, see
[Backups and updates](backups-updates.en.md). In regular operation, you do not
call `migrations:*` directly; `occ upgrade` takes care of that.

## Log {#protokoll}

| Command | Purpose |
| --- | --- |
| `log:manage` | set and show the backend, level, and time zone of logging |
| `log:owncloud` | turn on the file-based backend, set path and rotation size |

```bash
# level warnings, output to a file
sudo -u www-data php8.4 occ log:manage --level warning
sudo -u www-data php8.4 occ log:owncloud --enable --rotate-size 100M
```

`log:manage` writes the system values `log_type` (`owncloud`, `syslog`, or
`errorlog`), `loglevel` (`debug`, `info`, `warning`, `error`, `fatal`), and
`logtimezone`. `log:owncloud` writes `logfile` and `log_rotate_size` (default
`104857600`; `0` turns rotation off). For reading and analyzing the log, see
[Server log and error messages](logging.en.md).

## Apps {#apps}

| Command | Purpose |
| --- | --- |
| `app:list` | list all available apps with their state |
| `app:enable` | enable an app |
| `app:disable` | disable an app |
| `app:getpath` | print the absolute path to the directory of an app |
| `app:check-code` | check the code of an app for compliance with the rules |
| `market:list` | list the apps available in the catalog |
| `market:install` | install an app from the catalog, updating an existing one if needed |
| `market:upgrade` | install new app versions from the catalog |
| `market:uninstall` | remove an app |

The four `market:` commands come from the Market app and are only available
if it is enabled. The catalog and its configuration are described in
[Apps and Marketplace](apps-market.en.md).

This applies in general: an app only provides its commands while it is
enabled. After `app:disable files_external`, all `files_external:*` commands
disappear from `occ list`.

## Other registered command groups {#weitere-befehle}

| Command | Purpose |
| --- | --- |
| `encryption:status` | show the state of server-side encryption |
| `encryption:enable` | turn on encryption |
| `encryption:disable` | turn off encryption |
| `encryption:list-modules` | list the available encryption modules |
| `encryption:set-default-module` | set the default module |
| `encryption:encrypt-all` | encrypt all files of all accounts |
| `encryption:decrypt-all` | turn off encryption and decrypt all files |
| `encryption:show-key-storage-root` | show the current root directory of the key storage |
| `encryption:change-key-storage-root` | change the root directory of the key storage |
| `security:certificates` | list trusted certificates |
| `security:certificates:import` | import a trusted certificate |
| `security:certificates:remove` | remove a trusted certificate |
| `security:routes` | list the routes in use |
| `security:sign-key:create` | create or renew an account's signing key for signed URLs |
| `dav:cleanup-chunks` | remove leftover upload chunks |
| `dav:cleanup-orphaned-properties` | remove properties of deleted calendars, address books, events, and contacts (`--dry-run` only counts) |
| `dav:create-addressbook` | create an address book |
| `dav:create-calendar` | create a calendar |
| `dav:sync-birthday-calendar` | sync the birthday calendar |
| `dav:sync-system-addressbook` | take over accounts into the system address book |
| `federation:sync-addressbooks` | sync the address books of all federated instances |
| `integrity:sign-core` | sign the core with a private key |
| `integrity:sign-app` | sign an app with a private key |
| `l10n:createjs` | create the JavaScript translation files of an app |
| `migrations:generate` | create the skeleton for a new migration (development) |

The details on encryption are under [Encryption](encryption.en.md).

## Troubleshooting {#fehlersuche}

| Symptom | Cause | Fix |
| --- | --- | --- |
| "Console has to be executed with the user that owns the file config/config.php" | called as the wrong user, usually as `root` or as the logged-in administrator | repeat the call with `sudo -u www-data` |
| "The posix extensions are required" | the PHP extension `posix` is missing from the CLI configuration | provide `posix` in the CLI `php.ini` |
| Note about missing PCNTL | the PHP extension `pcntl` is missing | add the extension, or suppress the note with `--no-warnings` |
| App commands such as `files:scan` are missing from `occ list` | maintenance mode is on, or the app is disabled | check `occ maintenance:mode`, otherwise `occ app:list` |
| "owncloud.online or one of the apps require upgrade" | the code is newer than the database state | run `occ upgrade` |
| "owncloud.online is not installed" | there is no installation yet | use `occ maintenance:install` |
| "Environment not properly prepared." | `occ` found environment errors at startup and aborts | call `occ check`; this command bypasses the abort check and names the errors one by one |
| "Refusing to delete all file locks while maintenance mode is disabled." | `maintenance:file-locks --all` without maintenance mode | first `occ maintenance:mode --on`, or use `--cleanup-expired` instead |
| "We are in maintenance mode, skipping cron" | `system:cron` with maintenance mode on | end maintenance mode |
| "We are in admin only mode, skipping cron" | single-user mode is on | `occ maintenance:singleuser --off` |
| "Background Jobs are disabled!" | `backgroundjobs_mode` is `none` | set `occ background:cron` |
| After `occ`, new files belong to `root` | an earlier call ran as `root` | reset the owner (`chown -R www-data:www-data`) and use `sudo -u www-data` from now on |
| New files in the data directory do not appear in the web interface | the file cache does not know them | `occ files:scan` for the affected account or path |
