# Installing on a Linux server

This page takes you from an empty Linux server to a running owncloud.online
instance: check the requirements, download the release and verify it against
the checksum, unpack it, set permissions, create the database, install with
`occ maintenance:install`, and then set up the web server, `trusted_domains`,
cron, caching, and HTTPS. At the end there is a list of things to check after
the installation.

All examples use the host name `cloud.example.com`, the installation directory
`/var/www/owncloud.online`, the data directory `/var/oco-data`, and the web
server user `www-data`. Adjust these values to your environment.

## Requirements {#voraussetzungen}

### Operating system

A current 64-bit Linux distribution with a package manager, systemd, and the
system cron. The examples use `apt` and the usual Debian paths
(`/etc/apache2`, `/run/php`). On other distributions, only the package names
and paths change, not the procedure.

### PHP 8.4

owncloud.online requires **PHP 8.4** (`composer.json`: `"php": ">=8.4"`).
Older versions are not supported. If your distribution does not include
PHP 8.4 in its standard package sources, it has to come from an additional
package source.

The recommended way to run PHP is **PHP-FPM**, not mod_php.

The server checks these extensions itself on every start
(`OC_Util::checkServer()` in `lib/private/legacy/util.php`) and refuses to
work without them:

| Checked | Extension |
| --- | --- |
| `ZipArchive` | zip |
| `DOMDocument` | dom |
| `XMLWriter`, `XMLReader` | xml |
| `Collator` | intl |
| `xml_parser_create` | libxml |
| `mb_strcut` | mbstring |
| `ctype_digit` | ctype |
| `json_encode` | json |
| `gd_info` | gd |
| `gzencode` | zlib |
| `iconv` | iconv |
| `simplexml_load_string` | simplexml |
| `hash` | hash |
| `curl_init` | curl |
| `PDO::ATTR_DRIVER_NAME` | pdo (plus a driver, for example pdo_mysql) |

In addition, `composer.json` requires `apcu`, `exif`, `fileinfo`, `imagick`,
`memcached`, and `posix`. `posix` is not optional: `console.php` aborts without
the extension, and `occ` cannot be used. The release build also loads
`openssl` and the PDO drivers `pdo_mysql` and `pdo_sqlite`
(`.github/workflows/release-owncloud-online.yml`).

The INI setting `default_charset` is checked as well. It must be `UTF-8`.

On Debian and Ubuntu, the following selection covers all of this:

```bash
sudo apt install -y php8.4-fpm php8.4-cli php8.4-common php8.4-mysql \
  php8.4-curl php8.4-gd php8.4-intl php8.4-mbstring php8.4-xml \
  php8.4-zip php8.4-bcmath php8.4-imagick php8.4-apcu php8.4-redis \
  php8.4-opcache
```

Recommended PHP values (in the `php.ini` of FPM **and** CLI):

```ini
memory_limit = 512M
upload_max_filesize = 513M
post_max_size = 513M
max_execution_time = 3600
max_input_time = 3600
default_charset = UTF-8
output_buffering = 0
```

The installation directory contains a `.user.ini` that sets
`upload_max_filesize`, `post_max_size`, `memory_limit`, `default_charset`, and
`output_buffering` to the same values. The two time limits are not in it.
PHP-FPM reads this file, the CLI does not: `occ` and `cron.php` only follow the
CLI `php.ini`. The `php_value` lines of the bundled `.htaccess` are inside
`<IfModule mod_php5.c>` and `<IfModule mod_php7.c>` and never take effect with
PHP-FPM.

For sizing OPcache, see [Performance](../administration/performance.en.md).
The default `opcache.max_accelerated_files=10000` is not enough for
owncloud.online.

### Web server

Apache 2.4 or nginx, each with PHP-FPM. Example configurations follow further
down under [Set up the web server](#webserver-einrichten).

### Database

MariaDB or MySQL is the variant tested for production. According to
`OC\Setup::getSupportedDatabases()`, PostgreSQL (`pgsql`) and SQLite
(`sqlite`) are supported as well. SQLite is only suitable for local tests and
breaks down under several simultaneous accesses. More under
[Database](../administration/database.en.md).

### Other services

| Service | Purpose | Required |
| --- | --- | --- |
| System cron | background jobs | yes, see [Background jobs](../administration/background-jobs.en.md) |
| APCu | local cache | strongly recommended |
| Redis | transactional file locking | recommended for multi-user operation |
| TLS certificate | HTTPS | required for production |
| SMTP access | sending email | see [Sending email](../administration/email.en.md) |

## 1. Download the release and verify the checksum {#herunterladen}

The releases are at
<https://github.com/BWTECH-github/owncloud.online/releases>. The tag of a
release is `v<version>`, currently **11.1.1**.

A release contains:

| File | Contents |
| --- | --- |
| `owncloud-online-<version>.tar.gz` | complete instance |
| `owncloud-online-<version>.zip` | the same contents as a ZIP file |
| `SHA256SUMS.txt` | SHA-256 checksums of both archives, the manifest, and the bill of materials |
| `sbom-owncloud-online-<version>.cdx.json` | bill of materials in CycloneDX format |
| `release-manifest.json` | version, commit, PHP version of the build |
| `removed-release-files.txt` | development files removed during the build |

Download the archive and the checksum file:

```bash
cd /tmp
curl -fLO https://github.com/BWTECH-github/owncloud.online/releases/download/v11.1.1/owncloud-online-11.1.1.tar.gz
curl -fLO https://github.com/BWTECH-github/owncloud.online/releases/download/v11.1.1/SHA256SUMS.txt
```

Verify the checksum. The command must print `OK`:

```bash
sha256sum --ignore-missing -c SHA256SUMS.txt
```

`--ignore-missing` skips the entries of the files you did not download.
Without this option, `sha256sum` reports an error for each missing file. If
the verification fails, the download is incomplete or has been modified. Do
not continue in that case; download it again.

## 2. Unpack and set permissions {#auspacken}

The archive contains a single directory `owncloud/`. Unpacking creates it
below the target path, and it is renamed afterwards:

```bash
sudo mkdir -p /var/www
sudo tar -xzf /tmp/owncloud-online-11.1.1.tar.gz -C /var/www
sudo mv /var/www/owncloud /var/www/owncloud.online
```

The data directory belongs **outside** the web root. Otherwise, its protection
depends on the `.htaccess` file alone, which nginx does not read at all:

```bash
sudo mkdir -p /var/oco-data
```

Owner and permissions:

```bash
sudo chown -R www-data:www-data /var/www/owncloud.online /var/oco-data
sudo find /var/www/owncloud.online -type d -exec chmod 750 {} \;
sudo find /var/www/owncloud.online -type f -exec chmod 640 {} \;
sudo chmod 750 /var/oco-data
```

Three directories must remain writable for `www-data`:

| Directory | Reason |
| --- | --- |
| `config/` | the installation writes `config/config.php` |
| `apps-external/` | location for apps from the Market (`OC\Setup::install()` creates it and checks that it is writable) |
| `/var/oco-data` | user files, log, previews |

`occ` must always run as the user who owns `config/config.php`. Otherwise,
`console.php` aborts with "Console has to be executed with the user that owns
the file config/config.php". That is why this guide always uses
`sudo -u www-data php8.4 occ …`.

All of the following `occ` calls expect the installation directory as the
working directory:

```bash
cd /var/www/owncloud.online
```

## 3. Create the database {#datenbank}

The database must use `utf8mb4`. Otherwise, file names with emoji or rare
characters fail:

```sql
CREATE DATABASE owncloud_online
  CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
CREATE USER 'owncloud'@'localhost' IDENTIFIED BY 'YOUR_STRONG_PASSWORD';
GRANT ALL PRIVILEGES ON owncloud_online.* TO 'owncloud'@'localhost';
FLUSH PRIVILEGES;
```

The installation detects on its own whether the server supports 4-byte
characters and, if so, sets `mysql.utf8mb4` to `true`
(`lib/private/Setup/MySQL.php`). If it creates the database itself, which it
does with `CREATE DATABASE IF NOT EXISTS`, it uses the collation
`utf8mb4_bin`. A database created by hand as above keeps its own collation.

## 4. Install with occ maintenance:install {#installieren}

```bash
sudo -u www-data php8.4 occ maintenance:install \
  --database mysql \
  --database-name owncloud_online \
  --database-host localhost \
  --database-user owncloud \
  --database-pass 'YOUR_STRONG_PASSWORD' \
  --admin-user admin \
  --admin-pass 'YOUR_STRONG_ADMIN_PASSWORD' \
  --data-dir /var/oco-data
```

If it succeeds, the command prints `owncloud.online was successfully
installed`. All options come from `core/Command/Maintenance/Install.php`:

| Option | Default | Note |
| --- | --- | --- |
| `--database` | `sqlite` | `mysql`, `pgsql`, `sqlite`; `oci` only with the `oci8` extension loaded |
| `--database-name` | – | required for everything except `sqlite` |
| `--database-host` | `localhost` | |
| `--database-user` | – | required for everything except `sqlite` |
| `--database-pass` | – | if the option is missing, the command asks for it hidden |
| `--database-table-prefix` | `oc_` | |
| `--admin-user` | `admin` | |
| `--admin-pass` | – | if the option is missing, the command asks for it hidden |
| `--data-dir` | `<installation path>/data` | always set it |

If you leave out `--database-pass` and `--admin-pass`, the command asks for
both without showing what you type. That is the cleaner way, because the
passwords then end up neither in the shell history nor in the process list.

Before the installation, the command checks the environment and aborts with a
list of errors if an extension is missing or a directory is not writable.

What the installation does (`OC\Setup::install()`):

- writes `config/config.php`, including the database access and
  `datadirectory`
- creates the tables and installs the bundled apps; apps with
  `<default_enable/>` in their `info.xml` are enabled, which includes the
  Market app shipped with the release
- creates `apps_paths`: `apps/` as not writable, `apps-external/` as writable
- sets `logtimezone` to the time zone of the system
- creates the marker file `.ocdata` in the data directory and writes a
  `.htaccess` there that denies access through Apache

One point that is easy to miss when installing on the command line:
`Setup::updateHtaccess()` returns immediately in CLI mode as long as
`overwrite.cli.url` is empty. The `.htaccess` then lacks the `ErrorDocument`
lines and the front controller block below the line
`#### DO NOT CHANGE ANYTHING ABOVE THIS LINE ####`. The next section makes up
for this.

## 5. Basic configuration {#grundkonfiguration}

### trusted_domains

`trusted_domains` defines the host names under which the instance may be
accessed. The installation enters the name it detected when it was called. On
the command line, that is not your future host name. Therefore, set the first
entry:

```bash
sudo -u www-data php8.4 occ config:system:set trusted_domains 0 \
  --value cloud.example.com
```

The number after the key name is the index in the array. `config:system:set`
accepts several name parts and builds nested values from them. A second name
accordingly gets the index `1`. If the name in the address matches no entry,
the message "You are accessing the server through an untrusted domain."
appears instead of the user interface.

### Base URL for cron and occ

Without an HTTP request, the server does not know its own name. Emails and
links from background jobs therefore use `overwrite.cli.url`:

```bash
sudo -u www-data php8.4 occ config:system:set overwrite.cli.url \
  --value https://cloud.example.com
```

### Short URLs without index.php

If `htaccess.RewriteBase` is set, `occ maintenance:update:htaccess` writes the
rewrite block to the `.htaccess` file and sets
`SetEnv front_controller_active true` in it. Only this environment variable
makes `OC\URLGenerator` and `OC\Route\Router` create URLs without `index.php`.

```bash
sudo -u www-data php8.4 occ config:system:set htaccess.RewriteBase --value /
sudo -u www-data php8.4 occ maintenance:update:htaccess
```

The command prints `.htaccess has been updated`. It only has an effect with
Apache and `AllowOverride All`. With nginx, `fastcgi_param
front_controller_active true;` has the same effect (see the example below);
`htaccess.RewriteBase` has no meaning there.

## 6. Set up the web server {#webserver-einrichten}

### Apache

Required modules:

```bash
sudo a2enmod rewrite headers env dir mime setenvif ssl proxy_fcgi
sudo systemctl restart apache2
```

Virtual host:

```apache
<VirtualHost *:80>
    ServerName cloud.example.com
    Redirect permanent / https://cloud.example.com/
</VirtualHost>

<VirtualHost *:443>
    ServerName cloud.example.com
    DocumentRoot /var/www/owncloud.online

    SSLEngine on
    SSLCertificateFile    /etc/letsencrypt/live/cloud.example.com/fullchain.pem
    SSLCertificateKeyFile /etc/letsencrypt/live/cloud.example.com/privkey.pem

    <Directory /var/www/owncloud.online>
        Require all granted
        AllowOverride All
        Options FollowSymLinks
    </Directory>

    <FilesMatch \.php$>
        SetHandler "proxy:unix:/run/php/php8.4-fpm.sock|fcgi://localhost"
    </FilesMatch>

    # The final MOVE of a chunked upload runs for a long time without traffic
    TimeOut 3600
    LimitRequestBody 0

    ErrorLog  ${APACHE_LOG_DIR}/owncloud-online-error.log
    CustomLog ${APACHE_LOG_DIR}/owncloud-online-access.log combined
</VirtualHost>
```

`AllowOverride All` is mandatory. Without this line, the bundled `.htaccess`
has no effect: the security headers, the 404 blocks for `config/`, `lib/`, and
`templates/`, the `.well-known` redirects, and the short URLs are all missing.

If Apache handles TLS itself, `mod_ssl` sets the environment variable `HTTPS`,
and the `.htaccess` sends the HSTS header on its own
(`Header always set Strict-Transport-Security … env=HTTPS`). In that case, do
not set it in the virtual host as well.

### nginx

nginx does not read `.htaccess` files. Everything that is in there (security
headers, blocks, redirects, short URLs) must be stated explicitly here.

```nginx
upstream php-handler {
    server unix:/run/php/php8.4-fpm.sock;
}

server {
    listen 80;
    listen [::]:80;
    server_name cloud.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;
    server_name cloud.example.com;

    ssl_certificate     /etc/letsencrypt/live/cloud.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/cloud.example.com/privkey.pem;

    root  /var/www/owncloud.online;
    index index.php index.html;

    # Replaces the headers of the .htaccess
    add_header Strict-Transport-Security "max-age=15552000; includeSubDomains" always;
    add_header X-Content-Type-Options             "nosniff"  always;
    add_header X-Frame-Options                    "SAMEORIGIN" always;
    add_header X-Robots-Tag                       "none"     always;
    add_header X-Download-Options                 "noopen"   always;
    add_header X-Permitted-Cross-Domain-Policies  "none"     always;

    # Large uploads: no size limit, generous time limits
    client_max_body_size 0;
    client_body_timeout  300s;

    # Replaces the .well-known RewriteRules of the .htaccess
    location = /.well-known/host-meta      { rewrite ^ /public.php?service=host-meta      last; }
    location = /.well-known/host-meta.json { rewrite ^ /public.php?service=host-meta-json last; }
    location ^~ /.well-known/carddav { return 301 /remote.php/dav/; }
    location ^~ /.well-known/caldav  { return 301 /remote.php/dav/; }
    location ^~ /.well-known/acme-challenge/ { }
    location ^~ /.well-known/pki-validation/ { }

    # Replaces the 404 blocks of the .htaccess
    location ~ ^/(?:build|tests|config|lib|3rdparty|templates|changelog)/ { return 404; }
    location ~ ^/(?:\.|autotest|occ|issue|indie|db_|console)  { return 404; }
    location = /core/signature.json { return 404; }
    location ^~ /core/skeleton/     { return 404; }
    location ^~ /data/             { return 404; }

    # Apps ship their dependencies and tests; none of that belongs on the
    # web. The blocks above only apply at the top level, not in
    # apps/<name>/. Only a few apps bring their own .htaccess files, and
    # nginx does not read them anyway - that is why the rule is here.
    #
    # apps-external/ must be included: the apps from the Market live there
    # (including the bundled Market app itself), and they bring vendor/
    # and composer.lock along. The address of this directory is
    # /apps-external in apps_paths.
    location ~ ^/apps(?:-external)?/[^/]+/(?:vendor|tests)/ { return 404; }
    location ~ ^/apps(?:-external)?/[^/]+/composer[.](json|lock)$ { return 404; }

    location / {
        rewrite ^/remote/(.*) /remote.php last;
        try_files $uri $uri/ /index.php$request_uri;
    }

    location ~ \.php(?:$|/) {
        fastcgi_split_path_info ^(.+?\.php)(/.*)$;
        try_files $fastcgi_script_name =404;
        include fastcgi_params;
        fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
        fastcgi_param PATH_INFO       $fastcgi_path_info;
        fastcgi_param HTTPS on;
        # Without this line, every Basic Auth login of WebDAV clients fails
        fastcgi_param HTTP_AUTHORIZATION $http_authorization;
        # Equivalent to SetEnv front_controller_active true in the .htaccess
        fastcgi_param front_controller_active true;
        fastcgi_param modHeadersAvailable    true;
        fastcgi_pass php-handler;
        fastcgi_read_timeout 3600s;
        fastcgi_request_buffering off;
    }

    location ~ \.(?:css|js|woff2?|svg|gif|png|jpg|jpeg|ico|map)$ {
        try_files $uri /index.php$request_uri;
        access_log off;
        expires 7d;
    }
}
```

Two notes on this example:

- `HTTP_AUTHORIZATION` must be passed on. `lib/base.php` rebuilds
  `PHP_AUTH_USER` and `PHP_AUTH_PW` from this variable. If it is missing,
  WebDAV and desktop clients get 401 despite correct credentials.
- The block `location ~ ^/(?:\.|…)` would also match `/.well-known/…`. The
  four `location ^~` blocks before it take precedence over regular expressions
  and keep the redirects and certificate issuance working.

If owncloud.online runs behind a separate reverse proxy, `trusted_proxies`,
`overwriteprotocol`, and the header rules described there apply as well, see
[Reverse proxy and TLS](../administration/reverse-proxy.en.md).

## 7. Set up cron {#hintergrund-jobs}

Without cron, the cleanup of the trash bin and old versions, expiring shares,
notifications, and activity emails never run. At first, the instance seems
normal, but it grows without limit.

```bash
sudo crontab -u www-data -e
```

Entry:

```
*/15  *  *  *  * /usr/bin/php8.4 -f /var/www/owncloud.online/cron.php
```

Then switch the mode:

```bash
sudo -u www-data php8.4 occ background:cron
```

The cron job must run as `www-data`. If it runs as `root`, newly created files
belong to `root` afterwards, and the web server can no longer write them.
Details under [Background jobs (cron)](../administration/background-jobs.en.md).

## 8. Caching and file locking {#zwischenspeicher}

If `memcache.local` is not set, the cache factory falls back to `NullCache`
(`lib/private/Memcache/Factory.php`): every language file and every
`info.xml` is then parsed again on every request.

```bash
sudo -u www-data php8.4 occ config:system:set memcache.local \
  --value '\OC\Memcache\APCu'
```

So that `occ` and `cron.php` do not run without a cache either, APCu must be
enabled in the CLI `php.ini`:

```ini
apc.enable_cli=1
```

Redis is the recommended store for transactional file locking. Other backends
can discard values without warning, which can mean data loss here:

```bash
sudo apt install -y redis-server php8.4-redis
sudo systemctl enable --now redis-server

sudo -u www-data php8.4 occ config:system:set memcache.locking \
  --value '\OC\Memcache\Redis'
sudo -u www-data php8.4 occ config:system:set redis host --value 127.0.0.1
sudo -u www-data php8.4 occ config:system:set redis port --value 6379 \
  --type integer
sudo systemctl reload php8.4-fpm
```

`filelocking.enabled` is `true` by default and does not need to be set.

## 9. HTTPS {#https}

Production instances run over HTTPS. With Let's Encrypt and Apache:

```bash
sudo apt install -y certbot python3-certbot-apache
sudo certbot --apache -d cloud.example.com
```

With nginx, use `python3-certbot-nginx` and `certbot --nginx` accordingly.

Then set the base URL to `https://`, if you have not done so yet:

```bash
sudo -u www-data php8.4 occ config:system:set overwrite.cli.url \
  --value https://cloud.example.com
```

Issuing a certificate over HTTP needs the path `/.well-known/acme-challenge/`.
The bundled `.htaccess` answers paths that start with a dot with 404, with
`/.well-known/acme-challenge/` and `/.well-known/pki-validation/` explicitly
excepted. In the nginx example above, the two `location ^~` blocks take care
of this.

## 10. Apps from the Market {#apps}

The Market app is included in the release (`apps-external/market`) and is
enabled during the installation. Administrators see it in the sidebar under
**Menu** as **Market**.

The same functions are available on the command line:

```bash
sudo -u www-data php8.4 occ market:list
sudo -u www-data php8.4 occ market:install <app_id>
sudo -u www-data php8.4 occ market:upgrade <app_id>
sudo -u www-data php8.4 occ market:uninstall <app_id>
```

You can also add an app by hand. Unpack the package to `apps-external/`, the
app path registered as writable, and then enable it:

```bash
sudo -u www-data tar -xzf /tmp/<app_id>-<version>.tar.gz \
  -C /var/www/owncloud.online/apps-external
sudo -u www-data php8.4 occ app:enable <app_id>
sudo -u www-data php8.4 occ app:list
```

The address of the catalog is in `appstoreurl`. More under
[Apps and Marketplace](../administration/apps-market.en.md).

## 11. Check after the installation {#pruefen}

Open `https://cloud.example.com` in the browser. The login page appears, and
you log in with the administrator account created during the installation.

![Login](../assets/screenshots/owncloud-online-login.png)

Run these checks every time you put an instance into operation:

```bash
cd /var/www/owncloud.online

# 1. Environment: lists missing extensions, otherwise prints nothing
sudo -u www-data php8.4 occ check

# 2. State of the instance (installed, version, versionstring, edition)
sudo -u www-data php8.4 occ status

# 3. Enabled and disabled apps
sudo -u www-data php8.4 occ app:list

# 4. Cron: mode must be cron, lastcron must not be old
sudo -u www-data php8.4 occ config:app:get core backgroundjobs_mode
sudo -u www-data php8.4 occ config:app:get core lastcron
sudo -u www-data php8.4 occ background:queue:status

# 5. Basic values
sudo -u www-data php8.4 occ config:system:get trusted_domains
sudo -u www-data php8.4 occ config:system:get overwrite.cli.url
sudo -u www-data php8.4 occ config:system:get datadirectory
sudo -u www-data php8.4 occ config:system:get memcache.local
sudo -u www-data php8.4 occ config:system:get memcache.locking
```

From the outside:

```bash
# Status endpoint: installed=true, maintenance=false, productname owncloud.online
curl -s https://cloud.example.com/status.php

# .well-known redirect: expects 301 to /remote.php/dav/
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' \
  https://cloud.example.com/.well-known/caldav/

# The data directory must not be reachable: expects 403 or 404
curl -s -o /dev/null -w '%{http_code}\n' https://cloud.example.com/data/.ocdata
```

Also check:

- **Setup warnings** under *Settings → Admin → General*. They point out missing
  production configuration and must not be left standing, see
  [Security and setup warnings](../administration/security-hardening.en.md).
- Set up and test **sending email**. Without SMTP, password resets, share
  invitations, and account creation fail silently, see
  [Sending email](../administration/email.en.md).
- **Log rotation**: `log_rotate_size` is `104857600` (100 MB) by default. So
  `owncloud.log` is already rotated as soon as the cron job is set up.
  Together with `owncloud.log.1`, the logs then take up at most 200 MB. A
  different size:

```bash
sudo -u www-data php8.4 occ config:system:set log_rotate_size \
  --value 524288000 --type integer
```

  If you prefer to handle the files with the system's `logrotate`, turn off
  the built-in rotation with `--value 0 --type integer`. See
  [Server log and error messages](../administration/logging.en.md).

- Set up **backups** before the instance goes into production. Back up the
  data directory and the database at the same point in time, see
  [Backups and updates](../administration/backups-updates.en.md).

## Troubleshooting {#fehlersuche}

| Symptom | Cause | Fix |
| --- | --- | --- |
| `maintenance:install` aborts with "PHP module … not installed" | one of the extensions checked by `OC_Util::checkServer()` is missing | install the package, `systemctl reload php8.4-fpm`, then `occ check` |
| "Console has to be executed with the user that owns the file config/config.php" | `occ` runs as the wrong user | repeat the call with `sudo -u www-data php8.4 occ …` |
| "The posix extensions are required" | the `posix` extension is missing | install `posix`; without it, `occ` cannot be used |
| "Can't create or write into the data directory …" | the data directory does not belong to `www-data` or is not writable | `chown -R www-data:www-data` on the data directory |
| "Can't create or write into the apps-external directory …" | `apps-external/` is missing or not writable | create the directory and make `www-data` the owner |
| "You are accessing the server through an untrusted domain." | the host name in the address is not in `trusted_domains` | `occ config:system:set trusted_domains 0 --value cloud.example.com` |
| The user interface loads, but all URLs contain `index.php` | `htaccess.RewriteBase` not set or `front_controller_active` missing | with Apache, set the key and run `occ maintenance:update:htaccess`; with nginx, `fastcgi_param front_controller_active true;` |
| `occ maintenance:update:htaccess` changes nothing | on the command line, `updateHtaccess()` returns as long as `overwrite.cli.url` is empty | set `overwrite.cli.url` first, then run the command again |
| Security headers and blocks are missing with Apache | `AllowOverride All` is missing, the `.htaccess` is not read | add it to the `<Directory>` block and reload Apache |
| Security headers and `.well-known` redirects are missing with nginx | nginx does not read `.htaccess` files | copy the `add_header` and `location` blocks from the example |
| WebDAV or desktop client gets 401 despite correct credentials | the `Authorization` header does not reach PHP | with nginx, set `fastcgi_param HTTP_AUTHORIZATION $http_authorization;` |
| The data directory can be reached through the browser | it is inside the web root, and the protecting `.htaccess` has no effect | move the data directory outside the web root and adjust `datadirectory` |
| "Last cron job execution: … Something seems wrong." | cron entry missing or running as the wrong user | create the entry as `www-data`, then `occ background:cron` |
| File names with emoji fail | database not on `utf8mb4` | check the character set, see [Database](../administration/database.en.md) |
| A large upload stops shortly before the end | the final `MOVE` assembles the chunks and exceeds a time limit | raise `TimeOut` or `fastcgi_read_timeout` and `request_terminate_timeout` |
| Uploads stop at a fixed size | a limit in PHP; the `php_value` lines of the `.htaccess` only apply with mod_php, and the `.user.ini` does not apply to the CLI | set `upload_max_filesize` and `post_max_size` in the `php.ini` of FPM and CLI |
| No password reset or share emails | sending email is not set up | set up SMTP, see [Sending email](../administration/email.en.md) |

If the cause remains unclear, it is usually in the log at
`/var/oco-data/owncloud.log`, see
[Server log and error messages](../administration/logging.en.md).
