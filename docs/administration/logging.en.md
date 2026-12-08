# Server log and error messages

When the user interface reports "Internal Server Error", the actual reason is
always in the server log. This page explains where it is, how to find the
entry that matches an error message, and what belongs in an error report.

## Where the log is {#wo-liegt-das-protokoll}

By default, in the data directory:

```
<datadirectory>/owncloud.log
```

The data directory is set in `config/config.php` under `datadirectory`
(typically `/var/www/owncloud/data`). A different location can be set with
`logfile`:

```php
'logfile' => '/var/log/owncloud/owncloud.log',
```

Each line is a JSON object with these fields, among others:

| Field | Meaning |
| --- | --- |
| `reqId` | **request ID**, the same one the error screen shows |
| `level` | 0 = debug, 1 = info, 2 = warning, 3 = error, 4 = fatal |
| `time` | timestamp |
| `user` | affected account (or `--`) |
| `method` / `url` | endpoint that was called |
| `message` | error message, for exceptions with class and stack trace |

## Finding the entry for an error message {#eintrag-finden}

Under "Technical details", the error screen shows a **request ID** (for
example `ZXXTJzcZ10tDSMNjmlAf`). With it, you can find the exact request in
the log, even on an instance with a lot of traffic:

```bash
grep 'ZXXTJzcZ10tDSMNjmlAf' data/owncloud.log
```

Formatted for reading (with `jq`):

```bash
grep 'ZXXTJzcZ10tDSMNjmlAf' data/owncloud.log | jq '{time, level, app, method, url, message}'
```

To look at only the latest errors, regardless of an ID:

```bash
tail -n 200 data/owncloud.log | jq 'select(.level >= 3) | {time, app, message}'
```

## Configuring logging {#protokollierung-einstellen}

```bash
# level of detail: 0 = debug ... 4 = fatal (default: 2)
occ log:manage --level 1

# show the current settings
occ log:manage

# log rotation: the default is 104857600 bytes (100 MB), here 500 MB
occ config:system:set log_rotate_size --value 524288000 --type integer

# turn rotation off if the system's logrotate handles the file
occ config:system:set log_rotate_size --value 0 --type integer
```

Rotation happens during the cron run: `owncloud.log` becomes
`owncloud.log.1`, and an older `owncloud.log.1` is overwritten in the process.
Together, the logs therefore take up at most twice the configured size.

Only turn on `--level 0` (debug) temporarily for troubleshooting: it creates a
great many entries and can contain details that should not be stored
permanently. Set it back to `2` afterwards.

## What belongs in an error report {#fehlerbericht}

So that a problem can be handled without further questions:

1. **Request ID** from the error screen.
2. **Log lines** for this ID (see above), with the complete stack trace.
3. **Versions**: `occ status` (server) and the client version, if affected.
4. **What exactly was done**, step by step, and whether it can be reproduced.
5. **When it last worked** (in particular: before or after an update).

Before sending, black out credentials, tokens, and paths that reveal personal
data.

## Common causes {#haeufige-ursachen}

### Internal server error right after an update {#fehler-nach-update}

Almost always, the database migrations have not run yet, so the code expects
columns that do not exist in the database yet. Typical symptoms: the login or
individual areas fail with error 500, and the log contains an
`InvalidFieldNameException` or "no column named …".

```bash
sudo -u www-data php occ upgrade
```

If `occ upgrade` reports that the system is up to date although migrations are
missing, they can be run one by one:

```bash
sudo -u www-data php occ migrations:status core
sudo -u www-data php occ migrations:execute core <version>
```

`occ upgrade` is a fixed part of every update, see
[Backups and updates](backups-updates.en.md).

### Maintenance mode stays on {#wartungsmodus}

```bash
occ maintenance:mode --off
```

### Other symptoms {#weitere-symptome}

Login loops, JavaScript errors, missing plugin dependencies, and client login
problems are described under [Troubleshooting](troubleshooting.en.md).
