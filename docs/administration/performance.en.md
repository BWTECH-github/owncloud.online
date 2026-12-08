# Performance

Maintained by BW-Tech GmbH.

Performance changes are always compared with identical data, identical
hardware, and the same benchmark parameters. Individual measurements from
SQLite development instances say nothing about production.

## Step-by-step plan {#stufenplan}

1. Record a baseline with API, WebDAV, upload, and download measurements.
2. Validate PHP-FPM, OPcache, MariaDB, Redis locking, APCu, system cron, and
   limited retention on an isolated staging instance.
3. Measure an anonymized production data set with at least one million file
   cache entries. Only then assess additional indices based on `EXPLAIN` and
   the slow query log.
4. Profile desktop sync with an unchanged test data set. Measure server and
   client changes separately.
5. Roll out changes through a canary instance and monitor the error rate,
   database latency, lock wait times, PHP-FPM utilization, and sync duration.

Each step has its own before-and-after comparison and a documented way to roll
back.

## Validated reference measurement {#referenzmessung}

Steps 1 to 3 were tested with PHP 8.4, nginx, PHP-FPM, MariaDB, Redis, and
APCu on an isolated instance. The step 3 data set contained 1,000 folders with
1,000 files each, and therefore more than one million file cache entries.

| Measurement | SQLite/PHP server | MariaDB/Redis/nginx | With 1 million file cache entries |
| --- | ---: | ---: | ---: |
| 100 small uploads | 41.07 s | 7.53 s | 7.45 s |
| Upload 16 MiB | 26.12 MiB/s | 34.95 MiB/s | 33.99 MiB/s |
| Download 16 MiB | 42.83 MiB/s | 54.84 MiB/s | 44.62 MiB/s |
| PROPFIND p95 | 350.43 ms | 338.89 ms | 322.47 ms |

With one million valid entries and 10,000 orphaned entries, `files:cleanup`
previously took 9.33 seconds. The storage-based cleanup reduced the run to
0.81 seconds.

The measurement does not justify additional default indices:

- `(storage, path_hash)` serves exact path resolution.
- `(parent, name)` serves folder listings including sorting by name.
- An index on `parent` alone would be redundant.
- Core sync queries do not sort globally by `mtime`. An additional `mtime`
  index would increase write costs without speeding up the measured sync path.
- Searches with a leading wildcard such as `%term%` cannot use a normal B-tree
  index efficiently. A full-text search would be a separate feature that would
  have to be developed across database systems.

## Recommended production basis {#produktionsbasis}

- PHP 8.4 FPM with OPcache enabled
- MariaDB or MySQL instead of SQLite
- Redis for transactional file locking
- APCu as the local cache
- system cron instead of AJAX or Webcron
- enough RAM for the database and PHP-FPM without swapping
- low latency between web server, database, Redis, and storage

Check that Redis is available:

```bash
redis-cli ping
php8.4 -m | grep -E 'apcu|redis|Zend OPcache'
```

Check the owncloud.online configuration:

```bash
sudo -u www-data php8.4 occ config:system:get dbtype
sudo -u www-data php8.4 occ config:system:get memcache.local
sudo -u www-data php8.4 occ config:system:get memcache.locking
sudo -u www-data php8.4 occ background:queue:status
```

## OPcache sizing {#opcache}

The default `opcache.max_accelerated_files=10000` is not enough for
owncloud.online: including all apps and vendor libraries, the installation
comprises more than 14,000 PHP files. If the limit is exceeded, OPcache evicts
entries and keeps recompiling files under changing load. Check the number of
files and set the limit above it:

```bash
find /path/to/webroot -name '*.php' | wc -l
```

Recommended `php.ini` or FPM pool values:

```ini
opcache.enable=1
opcache.memory_consumption=256      ; MB, 512 with very many apps
opcache.interned_strings_buffer=32
opcache.max_accelerated_files=24000 ; must exceed the number of files
opcache.validate_timestamps=0       ; only with an OPcache reset during deployment
opcache.enable_cli=0                 ; CLI/cron needs no persistent OPcache
```

With `validate_timestamps=0`, code changes only become visible after an FPM
reload or an OPcache reset. The deployment tool must trigger the reset;
otherwise, old classes keep running.

## OPcache preloading (PHP 8.4) {#preloading}

Building on the sizing above, OPcache can compile and link the stable server
code when FPM starts (preloading). Workers then save the class linking per
request and the warm-up phase after every reload. The bundled script
`build/preload.php` loads `lib/private`, `lib/public`, `core/`, and the
Composer vendor tree. App directories are deliberately left out, because apps
are enabled, disabled, and updated at runtime.

Enable it in the FPM pool configuration or `php.ini`:

```ini
opcache.preload=/var/www/owncloud.online/build/preload.php
opcache.preload_user=www-data
```

Notes:

- Preloading requires the deployment discipline of `validate_timestamps=0`:
  reload FPM after every deployment, otherwise old code keeps running.
- Messages such as `Can't preload unlinked class` at startup are harmless: the
  classes are cached unlinked and linked on first access.
- The script is fault-tolerant: individual files that cannot be compiled are
  skipped and do not prevent FPM from starting. A line
  `owncloud.online preload: compiled N of M files` is written to the error log.
- Enable it on a staging instance first and check that FPM starts
  (`systemctl restart php8.4-fpm && systemctl status php8.4-fpm`).

## Frontend delivery {#frontend}

The web interface loads JavaScript and CSS as many individual, uncompressed
files. Until they are bundled and minified, the TLS terminator is the most
effective place to reduce the perceived loading time:

- turn on HTTP/2; multiplexing saves the round trips of the many individual
  files
- keepalive to the PHP-FPM upstream
- gzip or brotli for `text/*`, `application/javascript`, and
  `application/json`

## Limits of individual server optimizations {#grenzen}

On an instance with a warm OPcache, the compiled route cache (`route.cache`)
does not change the response time measurably: OPcache already holds the route
files, and the router only builds the routes of apps that are already loaded.
The route cache mainly helps with a cold or disabled OPcache and with freshly
started FPM workers.

The dominant cost of an authenticated request is the repeated password hashing
(bcrypt) and the session and file system setup. A client that keeps its
session cookie across requests is many times faster than a client that
authenticates again with Basic Auth on every request. Sync and API clients
should reuse the session cookie.

For the desktop and mobile clients, the bcrypt problem is already solved: they
authenticate with a device token (`oc_authtoken`, app password), not with the
account password. `OC\User\Session::checkTokenCredentials()` only checks bcrypt
when the token's `last_check` column is older than `last_check_timeout`
(default 5 minutes), not on every request. A hash cache keyed by the plain-text
password must NOT be added: it would store password material and defeat
brute-force throttling, rate limiting, and token revocation. The remaining
per-request bcrypt only affects non-token clients that send the raw account
password without a persistent session (for example, third-party WebDAV
integrations).

## Retention {#retention}

Old activities, trash bin items, and versions increase the database and
storage load in the long run. The following values are a starting point for
installations without different retention obligations:

```bash
sudo -u www-data php8.4 occ config:system:set \
  activity_expire_days --type integer --value 64

sudo -u www-data php8.4 occ config:system:set \
  trashbin_retention_obligation --value 'auto, 30'

sudo -u www-data php8.4 occ config:system:set \
  versions_retention_obligation --value 'auto, 30'
```

Before setting them, check contractual and legal retention rules. The values
do not delete anything immediately while the command runs; the cleanup is done
by background jobs.

Rollback to the default automatic:

```bash
sudo -u www-data php8.4 occ config:system:delete activity_expire_days
sudo -u www-data php8.4 occ config:system:set \
  trashbin_retention_obligation --value auto
sudo -u www-data php8.4 occ config:system:set \
  versions_retention_obligation --value auto
```

## File cache maintenance {#filecache}

Back up the database and the data directory before maintenance commands:

```bash
sudo -u www-data php8.4 occ files:cleanup
```

`files:cleanup` only removes file cache entries whose storage no longer
exists. It does not replace the cleanup of the trash bin or of versions.

Keep an eye on table sizes:

```sql
SELECT COUNT(*) FROM oc_filecache;
SELECT COUNT(*) FROM oc_activity;
SELECT COUNT(*) FROM oc_file_locks;
```

Do not create additional indices blindly. Measure `EXPLAIN`, write load,
memory usage, and real desktop sync before and after. The existing index on
`(parent, name)` can already serve plain `parent` queries.

## Reproducible benchmark {#benchmark}

The bundled benchmark is located at:

```text
tests/performance/benchmark.py
```

Example:

```bash
export OC_BASE_URL=https://staging.example.com
export OC_USERNAME=performance
export OC_PASSWORD='local-test-password'

python3 tests/performance/benchmark.py \
  --latency-requests 50 \
  --small-files 10000 \
  --large-size 536870912 \
  --concurrency 8 \
  --output build/performance/staging.json
```

The test user must not contain any production data. For a before-and-after
comparison, the amount of data, list of apps, network latency, concurrency,
and server configuration must stay unchanged.
