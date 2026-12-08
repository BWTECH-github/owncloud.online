# Security and setup warnings

Yellow setup warnings must not be ignored on production installations. They
point out missing production configuration.

## HTTPS {#https}

Production systems must run over HTTPS.

```bash
certbot --apache -d cloud.example.com
```

Then set:

```bash
sudo -u www-data php8.4 occ config:system:set overwrite.cli.url --value https://cloud.example.com
```

## System cron {#system-cron}

```bash
crontab -u www-data -e
```

Entry:

```cron
*/15 * * * * php8.4 -f /var/www/owncloud.online/cron.php
```

In owncloud.online:

```bash
sudo -u www-data php8.4 occ background:cron
```

## Memory cache {#memory-cache}

APCu:

```bash
apt install -y php8.4-apcu
systemctl reload php8.4-fpm
```

`config/config.php`:

```php
'memcache.local' => '\\OC\\Memcache\\APCu',
```

If `memcache.local` is not set, the cache factory falls back to `NullCache`
(`lib/private/Memcache/Factory.php`). The APCu optimizations of owncloud.online
(L10N cache, app info cache) then have no effect, and every language file and
every `info.xml` is parsed again per request. So that `occ` and `cron.php` do
not run without a cache either, APCu must be enabled in the **CLI** `php.ini`:

```ini
apc.enable_cli=1
```

## Transactional file locking {#file-locking}

Use Redis for production systems:

```bash
apt install -y redis-server php8.4-redis
systemctl enable --now redis-server
systemctl reload php8.4-fpm
```

`config/config.php`:

```php
'memcache.locking' => '\\OC\\Memcache\\Redis',
'redis' => [
    'host' => '127.0.0.1',
    'port' => 6379,
],
```

## Database {#datenbank}

SQLite is only suitable for local tests. Production installations must use
MariaDB or MySQL.

## Integrity check {#integritaetspruefung}

After updates:

```bash
sudo -u www-data php8.4 occ integrity:check-core
sudo -u www-data php8.4 occ integrity:check-app market
```

> **Caution:** the code integrity check is **disabled** for the channel
> `bwtech` (`lib/private/IntegrityCheck/Checker.php`, `$notSignedChannels`).
> `integrity:check-core` therefore **always** reports success: the core build
> is not signed. The same applies to `integrity:check-app`, because the check
> is not enforced for apps on this channel either. On this channel, neither
> command is suitable as a check after an update. Rely on the SHA256SUMS/SBOM
> artifacts of the release instead.

If local branding files were changed deliberately, document the deviation and
take it into account for every update.

## Hiding version information {#version-verbergen}

`status.php` returns the exact version and edition without authentication
(with `Access-Control-Allow-Origin: *`). Together with the detailed CHANGELOG,
this is ideal for fingerprinting unpatched instances. Recommended for
production instances:

```php
'version.hide' => true,
```

After that, `status.php` leaves out `version`, `versionstring`, and `edition`.
Trade-off: monitoring that parses the version from `status.php` no longer sees
it.

## Update check {#update-pruefung}

By default, the update checker queries `updates.owncloud.com` with the channel
`bwtech`, a legacy of where the code came from. The service there knows
neither this channel nor the owncloud.online versions. Operators therefore
**never** get update notices, but send instance metadata to a third-party
server. Either configure an endpoint of your own
(`'updater.server.url' => '…'`) or turn the check off:

```php
'updatechecker' => false,
```

## HSTS (Strict-Transport-Security) {#hsts}

The shipped `.htaccess` sets HSTS **only** if Apache terminates TLS itself
(`env=HTTPS`, set by `mod_ssl`):

```apache
Header always set Strict-Transport-Security "max-age=15552000; includeSubDomains" env=HTTPS
```

**Since 04.09.2026, PHP sets the header itself**, in every response that goes
through `base.php`, and **only** if the request comes in over HTTPS
(`OC_Response::addSecurityHeaders`). Behind a TLS-terminating proxy, this
depends on `trusted_proxies` and `overwriteprotocol`; if they are right, there
is nothing more to do.

**nginx / reverse proxy:** nginx ignores the `.htaccess`. Set the header there
in addition **only** if PHP cannot detect HTTPS. `add_header` appends,
otherwise there would be a duplicate header (static files bypass PHP anyway
and need it):

```nginx
add_header Strict-Transport-Security "max-age=15552000; includeSubDomains" always;
```

Check that it arrives exactly once:

```bash
curl -sD - -o /dev/null https://<host>/index.php/login | grep -ci '^strict-transport-security:'
```

Before setting it, make sure that **all** subdomains can permanently use HTTPS
(HSTS is binding for the duration of `max-age`). Only add `preload` after
testing, if at all.

## Reverse proxy: trusted_proxies {#trusted-proxies}

Behind a reverse proxy, the server sees the proxy as the sender of every
request. The real client address is then in `X-Forwarded-For`, and this header
is **only** evaluated for addresses entered as `trusted_proxies`:

```php
'trusted_proxies' => ['10.0.0.5'],
'overwriteprotocol' => 'https',
```

This is security-relevant because several protection mechanisms use the
client IP as their key, above all the throttling against password guessing at
login, for share passwords, and at the MCP endpoint. It counts failed attempts
per (IP, account).

| Situation | Consequence |
| --- | --- |
| `trusted_proxies` set correctly | counting hits the real client IP; the protection works |
| `trusted_proxies` **not** set | all requests count against the proxy IP; legitimate users throttle each other |
| App server reachable **directly** from the network | an attacker sets `X-Forwarded-For` themselves and gets a new "IP" with every request; the throttling never takes effect |

Therefore, both points belong to putting an instance into operation:

1. Set `trusted_proxies` to the **actual** proxy addresses (no network ranges
   "just in case", no `0.0.0.0/0`).
2. **Never** expose the PHP-FPM/app server directly; it must only be reachable
   through the reverse proxy (firewall or binding to `127.0.0.1`).

Check which address actually arrives: after a failed login, it is in the log
(`remoteAddr`), see [Server log and error messages](logging.en.md). If the
proxy IP appears there instead of the client IP, `trusted_proxies` is wrong.

## Session cookie: Secure, SameSite, use_strict_mode {#sitzungs-cookie}

The application sets the following itself (`lib/private/Session/Internal.php`):

| Attribute | Value | Condition |
| --- | --- | --- |
| `HttpOnly` | on | always |
| `path` | web root | always |
| `SameSite` | `Lax` | always |
| `Secure` | on | **only** if the request comes in over HTTPS |
| `use_strict_mode` | `1` | always |

`Secure` is deliberately tied to HTTPS: the browser discards a `Secure` cookie
sent over HTTP, so a setup that uses plain HTTP only (a test instance, a first
installation before TLS is complete) could no longer log in. Behind a
TLS-terminating proxy, the server only detects HTTPS if `trusted_proxies` and
`overwriteprotocol` are right, see above.

`SameSite=Lax` instead of `Strict`, because `Strict` logs the user out every
time they return from an email or from a link on another site.

If you also want to fix the values in the `php.ini` (belt and braces, and also
effective for everything that bypasses the application):

```ini
; /etc/php/8.4/fpm/php.ini
session.cookie_httponly = 1
session.cookie_samesite = Lax
session.use_strict_mode = 1
; only on a setup that speaks HTTPS exclusively:
session.cookie_secure = 1
```

```bash
sudo systemctl reload php8.4-fpm
# check:
curl -sD - -o /dev/null https://<host>/index.php/login | grep -i '^set-cookie:'
```

**Pitfall:** `session.use_strict_mode = 1` requires a session store that
supports `validateId`. The default store (`files`) and current Redis extensions
do; a custom-built store may not. After switching, log in and out once and
check that the session holds.

## Security headers for static files (nginx) {#schutzkopfzeilen}

PHP sets the security headers for every response that goes through `base.php`
(`OC_Response::addSecurityHeaders`): Content-Security-Policy, `nosniff`,
`X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and HSTS with
HTTPS. nginx, however, serves static files **past PHP**, and none of these
headers apply there. The shipped `.htaccess` covers the Apache case; nginx
needs a block of its own.

The dynamic responses need **nothing** here, because PHP already sets them.
`add_header` appends instead of replacing, so a block for the whole `server`
would create duplicate headers. That is why everything is in the `location`
block:

```nginx
server_tokens off;   # otherwise reveals "nginx/1.18.0 (Ubuntu)"

location ~* \.(css|js|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot|map|json)$ {
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()" always;
    add_header Cache-Control "max-age=15778463, immutable" always;
}

# belongs on the block list too - otherwise the tooling file is served
location = /package.json { deny all; }
```

**Pitfall:** in nginx, an `add_header` in a `location` block replaces **all**
`add_header` directives inherited from the `server` block, and compared with
PHP, it appends instead of replacing. Taken together, this means: security
headers for dynamic responses belong exclusively in PHP, and those for static
files exclusively in this `location` block.

Check:

```bash
curl -sD - -o /dev/null https://<host>/core/css/styles.min.css \
  | grep -iE '^(x-content-type-options|x-frame-options|referrer-policy):'
```

## File permissions of the installation {#dateirechte}

The code tree must be **read-only** for the web server user. Otherwise, every
local user (and every vulnerability that grants write access) can replace
code. A tree with `drwxrwxrwx` is not acceptable for production.

```bash
# <code> = installation directory, <data> = data directory
sudo chown -R root:www-data <code>
sudo find <code> -type d -exec chmod 0750 {} \;
sudo find <code> -type f -exec chmod 0640 {} \;

# directories the server must be able to write to:
sudo chown -R www-data:www-data <code>/apps <code>/config
sudo chmod 0750 <code>/config
sudo chmod 0640 <code>/config/config.php

sudo chown -R www-data:www-data <data>
sudo chmod 0770 <data>

# check:
sudo -u www-data test -w <code>/lib/base.php && echo "WRITABLE - wrong" || echo "read-only - correct"
```

## Keeping the shipped vendor tree in line with the lock file {#vendor-baum}

`composer.lock` and the shipped `lib/composer` must not diverge. This matters,
for example, for `rhukster/dom-sanitizer`, the only filter that cleans SVG
previews (`lib/private/Preview/SVG.php`).

```bash
composer install --no-dev --optimize-autoloader
# compare the lock file with what is shipped:
php -r '
$lock = json_decode(file_get_contents("composer.lock"), true)["packages"];
$inst = json_decode(file_get_contents("lib/composer/composer/installed.json"), true)["packages"];
$a = []; foreach ($lock as $p) { $a[$p["name"]] = $p["version"]; }
foreach ($inst as $p) {
    if (isset($a[$p["name"]]) && $a[$p["name"]] !== $p["version"]) {
        echo $p["name"], ": lock=", $a[$p["name"]], " shipped=", $p["version"], PHP_EOL;
    }
}
echo "Comparison done.", PHP_EOL;'
```

In addition, set the ImageMagick policy on the host. Without it, the second
layer of protection for SVG previews is missing.

```xml
<!-- /etc/ImageMagick-6/policy.xml -->
<policy domain="coder" rights="none" pattern="*"/>
<policy domain="coder" rights="read|write" pattern="{GIF,JPEG,PNG,WEBP}"/>
```
