# Server log and error messages

When the interface reports "Internal Server Error", the actual cause is in the
server log. The request ID on the error screen leads you to the matching entry,
even on an instance with heavy traffic.

## Where to find the log {#wo-liegt-das-protokoll}

By default in the data directory:

```text
<datadirectory>/owncloud.log
```

The data directory is set in `config/config.php` under `datadirectory`
(`/var/oco-data` in the [installation guide](../installation/linux-server.en.md)).
`logfile` sets a different location:

```php
'logfile' => '/var/log/owncloud.online/owncloud.log',
```

The directory must be writable by the web server user. If the file cannot be
created there, the server keeps writing to `<datadirectory>/owncloud.log`.

Every line is a JSON object with these fields:

| Field | Meaning |
| --- | --- |
| `reqId` | **Request ID**, the same one the error screen shows |
| `level` | 0 = debug, 1 = info, 2 = warning, 3 = error, 4 = fatal |
| `time` | Timestamp |
| `remoteAddr` | Client address (behind a proxy, see [Reverse proxy and TLS](reverse-proxy.en.md)) |
| `user` | Affected account (or `--`) |
| `app` | App or component that wrote the entry |
| `method` / `url` | Endpoint called |
| `message` | Error message, for exceptions with class and stack trace |

## Finding the entry for an error message {#eintrag-finden}

The error screen shows a **request ID** under "Technical details" (for example
`ZXXTJzcZ10tDSMNjmlAf`). Use it to find the exact request in the log:

```bash
grep 'ZXXTJzcZ10tDSMNjmlAf' /var/oco-data/owncloud.log
```

Formatted for reading (with `jq`):

```bash
grep 'ZXXTJzcZ10tDSMNjmlAf' /var/oco-data/owncloud.log | jq '{time, level, app, method, url, message}'
```

Only the latest errors, regardless of a request ID:

```bash
tail -n 200 /var/oco-data/owncloud.log | jq 'select(.level >= 3) | {time, app, message}'
```

## The log in the web interface {#protokoll-in-der-weboberflaeche}

![Admin settings, General: Log card with the log level and the log entries view, with the Updater and Cron cards above](../assets/screenshots/en/admin-background-jobs.png)

Since 11.0.24, **Settings → Admin → General** shows the latest entries on the
"Log" card, newest first. At the top, you choose the log level under "What to
log" and download the file with "Download logfile (…)". Under "Log entries",
you filter by "Level" and "App" and search the entries with "Search";
"Refresh" reloads the list, and "Load more" fetches older entries. The search
also covers request IDs, user names, addresses, exception classes, and stack
traces, so the request ID from the error screen leads straight to the entry.
Clicking a message expands its details: exception, trace, request ID, and
remote address, and "Caused by" for chained exceptions.

Only administrators can use this card. It appears only if `log_type` is set to
`owncloud` (log written to a file) and the file already exists. With `syslog`
or `errorlog`, the "Log" card is missing, including the log level selection;
set the level with `occ log:manage` instead.

For scripts and monitoring, `GET /index.php/settings/admin/log/entries`
returns the same data as JSON, with the parameters `offset`, `count` (1 to
200), `level`, `app`, and `search`. Authenticate with the browser session or
with HTTP basic auth using an administrator's password or app password. With a
memory cache configured, each administrator can make 60 requests per minute;
after that, the server answers with HTTP 429 and `Retry-After`.

## Configuring logging {#protokollierung-einstellen}

```bash
# Detail level: 0 = debug ... 4 = fatal (default: 2)
sudo -u www-data php8.4 occ log:manage --level 1

# show the current settings
sudo -u www-data php8.4 occ log:manage

# Rotation: the default is 104857600 bytes (100 MB), here 500 MB
sudo -u www-data php8.4 occ config:system:set log_rotate_size --value 524288000 --type integer

# Turn rotation off if the system's logrotate handles the file
sudo -u www-data php8.4 occ config:system:set log_rotate_size --value 0 --type integer
```

`--level` also accepts the names `debug`, `info`, `warning`, `error`, and
`fatal`.

Rotation happens during a background job run: `owncloud.log` becomes
`owncloud.log.1`, and an older `owncloud.log.1` is overwritten. Together, the
logs therefore take up at most twice the configured size. Rotation at 100 MB
has been on by default since 11.0.20. Before that, the file grew without limit
as long as `log_rotate_size` was not set.

Turn on `--level 0` (debug) only temporarily for troubleshooting: it produces a
lot of entries and can contain details that should not be stored permanently.
Set it back to `2` afterwards.

## Passwords in stack traces {#kennwoerter}

For an exception, the server writes the stack trace to the log. PHP lists the
parameters of every method in it, for texts the first 15 characters. For methods
that receive passwords, tokens, or keys, the server replaces the parameters with
`*** sensitive parameters replaced ***`. It recognizes them by the name of the
method; it does not know what an app passes on in methods of its own.

The only reliable way is to keep PHP from recording the parameters at all:

```ini
zend.exception_ignore_args = On
```

The `php.ini-production` of PHP and the packages of Debian and Ubuntu already set
this. Without a `php.ini`, the setting is off. Check both ways of running PHP,
because PHP-FPM and the command line have files of their own:

```bash
php8.4 -i | grep exception_ignore_args
grep -r exception_ignore_args /etc/php/8.4/fpm/
```

## What belongs in an error report {#fehlerbericht}

So that a problem can be handled without follow-up questions:

1. The **request ID** from the error screen.
2. The **log lines** for this ID (see above), with the complete stack trace.
3. **Versions**: `occ status` (server) and the client version, if a client is
   involved.
4. **What exactly was done**, step by step, and whether it can be reproduced.
5. **When it last worked**, especially before or after an update.

Before sending, redact credentials, tokens, and personal paths. In the logged
address, the server replaces the values of secret parameters with `xxx`: every
parameter whose name contains, for example, `password`, `token`, `secret`,
`credential`, `signature`, or `apikey`, including `access_token` and
`requesttoken`. It also masks credentials in the form `//user:password@` and
the token in password reset links. Other places, such as the text of a
message, can still contain such data, and so can logs from older versions.

## Common causes {#haeufige-ursachen}

### Internal server error right after an update {#fehler-nach-update}

Almost always, the database migrations have not run yet. The code then expects
columns that do not exist in the database yet. Typical signs: the login or
individual areas fail with error 500, and the log shows an
`InvalidFieldNameException` or "no column named …".

```bash
sudo -u www-data php8.4 occ upgrade
```

If `occ upgrade` reports that the system is up to date even though migrations
are missing, you can run them one by one:

```bash
sudo -u www-data php8.4 occ migrations:status core
sudo -u www-data php8.4 occ migrations:execute core <version>
```

`occ upgrade` is a fixed part of every update, see
[Backups and updates](backups-updates.en.md).

### Maintenance mode stays on {#wartungsmodus}

```bash
sudo -u www-data php8.4 occ maintenance:mode --off
```

### Other symptoms {#weitere-symptome}

Login loops, JavaScript errors, missing plugin dependencies, and client login
problems are covered in [Troubleshooting](troubleshooting.en.md).
