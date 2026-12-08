# Configuration (config.php)

The central configuration is in `/var/www/owncloud.online/config/config.php`.
The file is a PHP array and belongs to `www-data` (permissions `0640`). It
contains the database credentials and the instance secret.

All available keys are documented in `config/config.sample.php`. This page
describes the ones that are actually needed in operation.

## Reading and setting values {#werte-lesen-und-setzen}

Never edit the configuration by hand while the instance is running if `occ`
can do it. `occ` validates types and writes the file atomically:

```bash
# show all values (passwords are hidden)
sudo -u www-data php8.4 /var/www/owncloud.online/occ config:list system

# set a single value
sudo -u www-data php8.4 /var/www/owncloud.online/occ config:system:set loglevel --value 2 --type integer

# delete a value
sudo -u www-data php8.4 /var/www/owncloud.online/occ config:system:delete maintenance
```

Do not forget `--type` (`integer`, `boolean`, `json`). Otherwise, the value is
stored as a string and evaluated incorrectly.

## Basic settings {#grundeinstellungen}

| Key | Meaning |
| --- | --- |
| `instanceid` | instance ID. **Never change it** |
| `passwordsalt`, `secret` | cryptographic values. **Never change them**, always include them in backups |
| `datadirectory` | location of the user data |
| `dbtype`, `dbhost`, `dbname`, `dbuser`, `dbpassword` | database access, see [Database](database.en.md) |
| `trusted_domains` | allowed host names. If the name is missing, access is denied |
| `overwrite.cli.url` | base URL for cron and CLI calls |
| `maintenance` | maintenance mode (better use `occ maintenance:mode`) |

## Running behind a reverse proxy {#reverse-proxy}

```php
'trusted_proxies' => ['10.0.0.5'],
'overwriteprotocol' => 'https',
```

`trusted_proxies` is **security-relevant**: the server only evaluates
`X-Forwarded-For` for these addresses. If the value is wrong, or the PHP-FPM
server can be reached directly from the network, an attacker can choose their
client IP freely and thereby defeat IP-based protection mechanisms, such as
the login throttling against password guessing. See
[Security and setup warnings](security-hardening.en.md).

## Logging {#protokollierung}

| Key | Recommendation |
| --- | --- |
| `loglevel` | `2` (warnings) in operation, `0` only briefly for troubleshooting |
| `logfile` | a different path, otherwise `<datadirectory>/owncloud.log` |
| `log_rotate_size` | rotation size in bytes, default `104857600` (100 MB); `0` turns rotation off |

Details under [Server log and error messages](logging.en.md).

## Performance {#leistung}

| Key | Recommendation |
| --- | --- |
| `memcache.local` | `\OC\Memcache\APCu` |
| `memcache.locking` | `\OC\Memcache\Redis` (with a `redis` block) |
| `filelocking.enabled` | `true` |
| `enable_previews` | `true`; `preview_max_x`/`preview_max_y` limit the size |

See [Performance](performance.en.md).

## Maintenance and updates {#wartung-und-updates}

| Key | Meaning |
| --- | --- |
| `updatechecker` | update check; set it to `false` if updates are managed centrally |
| `upgrade.disable-web` | only allow upgrades through `occ` (recommended) |
| `skeletondirectory` | template folder for new accounts; leave it empty for no template |
| `user.home_base_dirs` | additional allowed base directories for user homes from the backend (for example LDAP) |

## After every change {#nach-jeder-aenderung}

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ status
sudo -u www-data php8.4 /var/www/owncloud.online/occ config:list system
```

A syntax error in `config.php` brings the whole instance down. Make a copy
before editing, and check the file with `php8.4 -l config/config.php`
afterwards.
