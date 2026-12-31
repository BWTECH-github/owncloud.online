# Security and setup warnings

The setup warnings under **Settings → Admin → General** ("Security & setup
warnings") point to missing production configuration. On a production system,
do not ignore any of them.

## HTTPS

Production systems must run over HTTPS.

```bash
certbot --apache -d cloud.example.com
```

Then set:

```bash
sudo -u www-data php8.4 occ config:system:set overwrite.cli.url --value https://cloud.example.com
```

If the instance runs behind a reverse proxy, also follow
[Reverse proxy and TLS](reverse-proxy.en.md).

## System cron

```bash
crontab -u www-data -e
```

Entry:

```cron
*/15 * * * * /usr/bin/php8.4 /var/www/owncloud.online/occ system:cron
```

Switch owncloud.online to cron:

```bash
sudo -u www-data php8.4 occ background:cron
```

In the web interface, this is the "Cron" option under **Settings → Admin →
General**. Its description mentions `cron.php`. `occ system:cron` runs the same
jobs but does not print a notice on every run, which cron would send as an
email. Details are in [Background jobs (cron)](background-jobs.en.md).

## Memory cache (APCu)

```bash
apt install -y php8.4-apcu
systemctl reload php8.4-fpm
```

`config/config.php`:

```php
'memcache.local' => '\\OC\\Memcache\\APCu',
```

Without `memcache.local`, the cache factory falls back to `NullCache`
(`lib/private/Memcache/Factory.php`). The caches for translations and app
information then have no effect either: every language file and every
`info.xml` is parsed again on every request. For `occ` and `cron.php` to use
the cache as well, APCu must be enabled in the **CLI** `php.ini`:

```ini
apc.enable_cli=1
```

## File locking with Redis

On production systems, Redis handles transactional file locking:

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
    'timeout' => 1.5,
],
```

`timeout` limits the connection attempt to 1.5 seconds. Without it, every
request waits for the operating system's TCP timeout when Redis is
unreachable, see [Troubleshooting](troubleshooting.en.md).

## Database

SQLite is only suitable for local tests. Production systems use MariaDB or
MySQL, see [Database](database.en.md).

## Integrity check {#integritaetspruefung}

owncloud.online ships on the `bwtech` channel (`version.php`). For this
channel, the core does not enforce the code integrity check
(`$notSignedChannels` in `lib/private/IntegrityCheck/Checker.php`), and the
release package contains no signature files. Both check commands therefore
**always** report success without checking a single file:

```bash
sudo -u www-data php8.4 occ integrity:check-core
sudo -u www-data php8.4 occ integrity:check-app market
```

They are useless as a check after an update. Verify the release package
before you unpack it instead:

- `SHA256SUMS.txt` in the release contains the SHA-256 checksums of the
  archives. The check with `sha256sum --ignore-missing -c SHA256SUMS.txt` must
  print `OK`, see
  [Installation: download and verify](../installation/linux-server.en.md#herunterladen).
- The release archives come with a signed build provenance attestation. It
  proves that the archive was built from the public repository. You can check
  it with the GitHub command line tool `gh`:

    ```bash
    gh attestation verify owncloud-online-11.1.4.tar.gz \
      --repo BWTECH-github/owncloud.online
    ```

The Market app only installs apps from the Marketplace if the downloaded
package matches the SHA-256 checksum from the catalog and belongs to the
selected app and version. If the catalog names no checksum, it installs
nothing; only your own catalog in the file system can do without a checksum.

Your own changes to core files, for example for branding, are not reported by
the check. Keep a written record of such changes: an update replaces the
program directory and with it the changed files.

## Hiding version information

`status.php` returns the exact version and edition without a login, with
`Access-Control-Allow-Origin: *`. Together with the detailed CHANGELOG, this
makes instances without current security fixes easy to find. Recommended for
production instances:

```php
'version.hide' => true,
```

After that, `status.php` returns the fields `version`, `versionstring`,
`edition`, `productname`, and `product` empty. The trade-off: monitoring that
reads the version from `status.php` no longer sees it.

The web server also reports its version in every response by default. In
nginx, `server_tokens off;` turns this off; in Apache, `ServerTokens Prod`
together with `ServerSignature Off`.

## Update check

New versions are published at
<https://github.com/BWTECH-github/owncloud.online/releases>. The server only looks
for them itself if an update server is set:

```php
'updater.server.url' => 'https://updates.example.com/server/',
```

Without this entry, the server sends no request since 11.1.5, and the "Version"
card in the admin settings says that the check is switched off. The configured
server receives the version, installation and update time, channel, edition, and
build. With `'updatechecker' => false`, the check stays off even if a server is
set.

Up to 11.1.4, the server asked the update server of the upstream project when no
entry was set. That service knows neither the channel `bwtech` nor the
owncloud.online versions, so administrators never got a notice. If this address is
still in your `config.php`, remove the entry.

## PHP security updates

The security and setup warnings report a PHP version that lacks the fixes for
CVE-2026-109618 and CVE-2026-109619. These vulnerabilities in the
PHP interpreter let attackers run code on the server without logging in. For
PHP 8.4, they are fixed in 8.4.27 and later. The warning starts with "This
server runs PHP …".

For a PHP build without a suffix in the version number, the message is an
error. For distribution packages (a version number with a suffix, for example
from Debian or Ubuntu), it is only a warning, because distributions often ship
such fixes under the old version number. Once the fix is installed that way,
this entry hides the message:

```php
'php_security_check' => false,
```

## HSTS (Strict-Transport-Security) {#hsts}

owncloud.online sets HSTS itself, and only over encrypted connections:

- PHP sets the header in every response that goes through `base.php` as soon
  as the request arrives over HTTPS (`OC_Response::addSecurityHeaders`). Behind
  a proxy that terminates TLS, PHP recognizes this from `overwriteprotocol` or
  from the `X-Forwarded-Proto` header.
- The shipped `.htaccess` sets it when Apache terminates TLS itself
  (`env=HTTPS`, set by `mod_ssl`). It replaces the header from PHP. Without
  `env=HTTPS`, it removes the header, so an Apache behind a proxy does not send
  it.

```apache
Header      unset Strict-Transport-Security
Header always set Strict-Transport-Security "max-age=15552000" env=HTTPS
```

**Reverse proxy:** The proxy that terminates TLS sets the header for all
responses. So that it appears only once, the proxy first removes the header
from the response of the instance. In nginx:

```nginx
proxy_hide_header Strict-Transport-Security;
add_header Strict-Transport-Security "max-age=15552000" always;
```

Complete examples for nginx and Apache are in
[Reverse proxy and TLS](reverse-proxy.en.md).

**nginx with PHP-FPM:** nginx ignores `.htaccess`. If the nginx configuration
sets the header in the `server` block, remove it from the PHP response in the
PHP block, or it is sent twice there:

```nginx
location ~ \.php(?:$|/) {
    # … other lines unchanged
    fastcgi_hide_header Strict-Transport-Security;
}
```

Check that it arrives exactly once (expected: `1`):

```bash
curl -sD - -o /dev/null https://cloud.example.com/index.php/login | grep -ci '^strict-transport-security:'
```

The instance sends the header without `includeSubDomains`: it applies to its
own name only, and browsers enforce it for the duration of `max-age` (180
days). With `includeSubDomains` it would apply to all subdomains; an instance
on the main domain (`example.com`) would lock every subdomain without TLS
(`intranet.example.com`) for that time. Add the extension by hand at the web
server or proxy only, and only if **all** subdomains are reachable over HTTPS
permanently. Add `preload` only after testing.

## Reverse proxy: trusted_proxies

Behind a reverse proxy, the server sees the proxy as the sender of every
request. The real client address is then in `X-Forwarded-For`. The server
evaluates this header **only** for addresses listed in `trusted_proxies`:

```php
'trusted_proxies' => ['10.0.0.5'],
'overwriteprotocol' => 'https',
```

This matters for security because several protection mechanisms use the
client address as a key, above all brute-force protection for logins, public
link passwords, and the MCP endpoint. It counts failed attempts per
(IP, account).

| Setup | Result |
| --- | --- |
| `trusted_proxies` set correctly | The real client address is counted, protection works |
| `trusted_proxies` **not** set | All requests count against the proxy address, legitimate users slow each other down. The setup warnings point this out |
| Several proxies in a row, but not all of them listed | All requests count against the address of the first proxy that is missing, with the same result |
| The proxy passes `X-Forwarded-For` on unchanged instead of setting or appending the address of its peer | The header comes from the client. An attacker gets a new "address" with every request, and the throttle never applies. Up to 11.1.4, appending is not enough either, the proxy has to set the header |
| App server reachable **directly** from the network | Requests bypass the proxy. The server evaluates `X-Forwarded-Proto` and `X-Forwarded-Host` without checking `trusted_proxies`, so the protocol and host name of generated links can be influenced from outside |

Two steps therefore belong in every setup:

1. Set `trusted_proxies` to the **actual** proxy addresses (no network ranges
   "just in case", no `0.0.0.0/0`). With several proxies in a row, each of them
   belongs in the list, see
   [Several proxies in a row](reverse-proxy.en.md#mehrere-proxys).
2. **Never** expose the PHP-FPM or app server directly. It must only be
   reachable through the reverse proxy (firewall or binding to `127.0.0.1`).

The log shows which address actually arrives: after a failed login, it is in
the `remoteAddr` field, see [Server log and error messages](logging.en.md). If
the log shows the proxy address instead of the client address,
`trusted_proxies` is wrong. All details are in
[Reverse proxy and TLS](reverse-proxy.en.md).

## Session cookie: Secure, SameSite, use_strict_mode {#sitzungs-cookie}

owncloud.online sets the properties of the session cookie itself
(`lib/private/Session/Internal.php`):

| Property | Value | Condition |
| --- | --- | --- |
| `HttpOnly` | on | always |
| `path` | web root | always |
| `SameSite` | `Lax` | always |
| `Secure` | on | **only** if the request arrives over HTTPS |
| `use_strict_mode` | `1` | always |

`Secure` is tied to HTTPS on purpose: the browser discards a `Secure` cookie
sent over HTTP, so a plain HTTP setup (test instance, first installation before
the TLS certificate) could no longer log in. Behind a proxy that terminates
TLS, the server recognizes HTTPS from `overwriteprotocol` or from the
`X-Forwarded-Proto` header, see [Reverse proxy and TLS](reverse-proxy.en.md).

`SameSite=Lax` instead of `Strict`, because with `Strict` every return from an
email or from a link on another site would arrive without a session.
`use_strict_mode` prevents PHP from accepting a session ID that it did not
issue itself.

If you also set the same values in `php.ini`, they protect PHP scripts that do
not run through owncloud.online as well:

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
# Check:
curl -sD - -o /dev/null https://cloud.example.com/index.php/login | grep -i '^set-cookie:'
```

`session.use_strict_mode = 1` requires a session store that can check IDs
(`validateId`). The default store `files` and current Redis extensions can do
this; a self-built store may not. After the change, log in and out once and
check that the session holds.

## Brute-force protection

The core slows down repeated failed attempts at login (web interface as well
as WebDAV and OCS with HTTP basic auth), for public link passwords, for the
codes of the second factor, and at the MCP endpoint. It counts the failed
attempts of the last 12 hours in three dimensions and applies the strictest:

| Counted per | Without delay | After that |
| --- | --- | --- |
| Address and identifier (account name or share token) | 3 failed attempts | 5 seconds, doubling with every further failed attempt, at most 120 seconds |
| Address, across all identifiers | 20 failed attempts | at most 10 seconds |
| Subnet (`/24` for IPv4, `/64` for IPv6) | 20 failed attempts | at most 10 seconds |

For the codes of the second factor, the core also counts per account across
all addresses; there, 10 failed attempts cause no delay, see
[Two-factor authentication](two-factor.en.md).

Many users often share one address, for example in an office or a school. If
someone tries out passwords there, the attacked account waits up to two minutes,
everyone else behind the same address at most 10 seconds.

There is no permanent lockout; every delay expires on its own. Meanwhile, the
login page shows "Login paused for a moment" and the remaining time. During a
delay, the server rejects further attempts right away instead of making the
request wait; over WebDAV, on the password page of public links, and at the MCP
endpoint, it answers with HTTP 429 and a `Retry-After` header. Throttled
requests therefore do not tie up a PHP process.

To set the values for logins and link passwords yourself, install the
[Brute-Force Protection](../plugins/apps/brute_force_protection.en.md) app
(`brute_force_protection`) from the Marketplace. The core then leaves the
rules for these two paths to the app; all others, including the codes of the
second factor, are still throttled by the core. The settings are under
**Settings → Admin → Security** in the "Brute Force Protection" section:

| Field | Meaning | Default |
| --- | --- | --- |
| "Count failed attempts over how many seconds?" | Time window in seconds in which failed attempts count | 60 |
| "Ban after how many failed attempts?" | Number of failed attempts before the ban | 3 |
| "Ban for how many seconds?" | Duration of the ban in seconds | 300 |

## Password policy

The [Password Policy](../plugins/apps/password_policy.en.md) app
(`password_policy`) from the Marketplace sets minimum requirements for
passwords:

```bash
sudo -u www-data php8.4 occ market:install password_policy
```

The settings are under **Settings → Admin → Security** in the "Password and
public link expiration policies" section. Each rule takes effect only when the
checkbox in front of it is selected:

- Minimum length, lowercase and uppercase letters, numbers, and special
  characters, optionally restricted to specific special characters. This
  applies to accounts and to public link passwords.
- For user accounts: blocking recently used passwords, expiration after a
  number of days, a reminder before expiration, and a forced password change at
  first login.
- For public links: the maximum number of days until expiration, separately for
  links with and without a password.

## PHP upload progress

PHP can record the progress of a form upload in the session
(`session.upload_progress.enabled`, on by default). owncloud.online does not
use this; the progress display in the browser does its own calculation. As
long as the feature is on, PHP writes data from the sender into the session
store for every upload with the form field `PHP_SESSION_UPLOAD_PROGRESS`, and
it does so without a login and before owncloud.online even sees the request.
This is a known building block for file inclusion attacks and also fills up
the session store.

The shipped `.user.ini` (PHP-FPM, CGI) and `.htaccess` (Apache with
`mod_php`) turn the feature off. Both apply only to the owncloud.online
directory, and PHP-FPM rereads `.user.ini` only after up to five minutes
(`user_ini.cache_ttl`). In `php.ini` or the FPM pool, the setting applies
server-wide and takes effect as soon as you run `systemctl reload php8.4-fpm`:

```ini
; php.ini
session.upload_progress.enabled = Off

; or in the pool, e.g. /etc/php/8.4/fpm/pool.d/www.conf
php_admin_flag[session.upload_progress.enabled] = off
```

The value that counts is the one `phpinfo()` shows as "Local Value" in the
"session" section. The CLI (`php -i`, `occ`) has its own `php.ini` and tells
you nothing about it.

## Federated shares: outgoing connections {#foederierte-freigaben}

With a federated share, the other server determines which address your server
requests. Your server therefore checks every target before it opens a
connection: when the share is added, on every later access, on every redirect
and for every message to the other server, for example when a share is accepted
or declined. It does not even store an incoming share if it may not access the
other server.

It refuses the loopback range, private networks, link-local addresses and all
other ranges that are not publicly reachable. Only the ports 80 and 443 are
allowed. Otherwise a redirect to another port could use the public address of
your server to reach services that only the firewall blocks from outside. If the
other server runs on a port of its own, such as 8443, this still works, but only
over HTTPS and only for that machine.

Even on the ports 80 and 443, your server refuses redirects from outside that
lead to itself. Some services answer requests from their own machine without
asking, for example the status page of Apache with `Require local`. A second
instance on the same machine stays reachable over HTTPS. Shares with an account
of the same instance work over HTTPS even if its name leads to an internal
address in your own network.

To users, a refused target looks like a server that does not answer. A warning in
the log names the reason ("Federated sharing: access to … was refused").

**If you federate within your own network, switch the check off in
`config.php`.** Up to 11.1.4 this was only needed to add such a share. Since
11.1.5, existing shares whose remote server has an internal address cannot be
reached without this entry either. A server that only sends shares needs the
entry as well:

```php
'sharing.federation.allowLocalRemotes' => true,
```

With `occ`, the value needs its type. Otherwise `occ` stores the text "true" and
the switch stays off:

```bash
sudo -u www-data php8.4 occ config:system:set sharing.federation.allowLocalRemotes --value=true --type=boolean
```

Without the entry, such a share stays in the file list, but its files cannot be
opened (error 503). Nothing is deleted. After you add the entry, it can take up
to ten minutes until the share is reachable again: that is how long the server
remembers that it was not.

The check does not replace a firewall. It covers federated shares, not every
outgoing connection. Behind a proxy (`proxy` in `config.php`), the proxy resolves
the names. For the PHP processes, therefore block outgoing traffic to:

- private networks (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `fc00::/7`),
- link-local addresses (`169.254.0.0/16`, `fe80::/10`), among them the metadata
  service of many cloud providers (`169.254.169.254`),
- the loopback range (`127.0.0.0/8`, `::1`), as far as services answer there
  without a login.

Leave out the services the server needs, for example the database, Redis, the
office server and the mail server. If a proxy is in front, the same block belongs
into the proxy.

## External storages: targets in your own network {#externe-speicher-ziele}

Whoever adds an external storage decides which host the server contacts. By
default every host is allowed, because organizations mount their own file servers
this way. If people who must not reach the network behind the server may add
storages, put this switch into `config.php`. It works from 11.1.5 on; older
versions ignore it:

```php
'files_external_allow_local_hosts' => false,
```

WebDAV storages then check every connection and every redirect, by the same rules
as federated shares, but without a restriction on ports. SFTP, SMB and the
storages of other apps are only checked when they are saved; they still need the
outgoing block from the previous section. What exactly is refused is described
under [External storage](external-storage.en.md#speicher-im-eigenen-netz).

## File permissions of the installation {#dateirechte}

The program code only needs to be readable for the web server user. If that
user can change the code, so can every vulnerability that grants write
access. A directory tree with `drwxrwxrwx` is not acceptable in operation. The
permissions can be set more strictly than in the basic installation:

```bash
# <code> = installation directory, <data> = data directory
sudo chown -R root:www-data <code>
sudo find <code> -type d -exec chmod 0750 {} \;
sudo find <code> -type f -exec chmod 0640 {} \;

# What the server must write itself:
sudo chown -R www-data:www-data <code>/apps-external <code>/config

sudo chown -R www-data:www-data <data>
sudo chmod 0750 <data>

# Check:
sudo -u www-data test -w <code>/lib/base.php && echo "WRITABLE - wrong" || echo "read-only - correct"
```

The server must write to `apps-external`, where the Market installs and
updates apps, and to `config` for `config.php`. If you use short URLs
(`htaccess.RewriteBase`), it also writes `.htaccess`:
`occ maintenance:update:htaccess` and `occ upgrade` add the rules for them
there. Only in that case must `.htaccess` belong to the `www-data` user as
well. An update replaces the program directory; set the permissions again
afterwards.
