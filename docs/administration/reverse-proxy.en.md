# Reverse proxy and TLS

Most production installations of owncloud.online run behind a reverse proxy
that terminates TLS. The application server then no longer sees the client,
but the proxy: the client address, protocol, and host name are only available
in HTTP headers, which the server must first be told explicitly to trust. This
page describes which keys have to be set for this, what a matching nginx and
Apache configuration looks like, and how to recognize typical
misconfigurations.

## How the client address is determined {#client-adresse}

`OC\AppFramework\Http\Request::getRemoteAddress()` in
`lib/private/AppFramework/Http/Request.php` decides. The procedure is short:

1. The starting value is `$_SERVER['REMOTE_ADDR']`, the address of the peer,
   which behind a proxy is the proxy's address.
2. If this address is in `trusted_proxies`, the server variables named in
   `forwarded_for_headers` are read.
3. These variables are checked in order; the first syntactically valid IP
   address that turns up is used. If none of them contains a valid address,
   `REMOTE_ADDR` is kept.

Three peculiarities of this evaluation decide success or failure:

- The comparison with `trusted_proxies` is an **exact comparison** of the
  string (`in_array`). CIDR notation such as `10.0.0.0/24` is not resolved and
  never matches. Enter each proxy address individually, IPv6 exactly in the
  notation in which it arrives in `REMOTE_ADDR`.
- `forwarded_for_headers` contains names of `$_SERVER` variables, not header
  names: `X-Forwarded-For` becomes `HTTP_X_FORWARDED_FOR`. If the key is not
  set, only `HTTP_X_FORWARDED_FOR` is used by default.
- Within the header, the **leftmost** entry wins. If the proxy only appends its
  peer address to a value sent by the client, the client's value stays on the
  left and is used. The proxy must therefore **set** the header, not append to
  it (see the examples further down).

## Why trusted_proxies is security-relevant {#sicherheit}

The address determined is not just a value for the log. It is the key by
which several protection mechanisms count:

| Use | Location |
| --- | --- |
| Throttling against password guessing at login, counted per (IP, account name) | `lib/private/User/Manager.php` → `Throttler::sleepDelay('login', …)` |
| Throttling for passwords of public links, counted per (IP, share token) | `lib/private/Share20/Manager.php` → `'share_password'` |
| Throttling at the MCP endpoint | `apps/oco_mcp/lib/Controller/McpController.php` → `'oco_mcp'` |
| Field `remoteAddr` in every log line | `lib/private/Log/Owncloud.php`, `lib/private/Log/Syslog.php` |
| Warning "Trusted domain error" when accessed through an unknown host name | `lib/base.php` |

The throttling in `lib/private/OCO/Security/Bruteforce/Throttler.php` counts in
three dimensions and applies the strictest one: per (address, identifier), per
address across all identifiers, and per subnet bucket (`/24` for IPv4, `/64`
for IPv6) to detect password spraying across many addresses. A wrong address
source therefore does not have an isolated effect, but affects all three
dimensions.

| Situation | Consequence |
| --- | --- |
| `trusted_proxies` set correctly | the real client address is counted; the protection works, and the log shows a usable address |
| `trusted_proxies` not set | all requests count against the proxy address. Users throttle each other, and every log line names the same address |
| The proxy only appends to `X-Forwarded-For` instead of setting it | the value sent by the client is on the left and is used; an attacker gets a new "address" with every request, and the throttling has no effect |
| `trusted_proxies` contains an address that is not used exclusively by the proxy | whoever sends requests from there determines their own address through the header, with the same consequence |
| The application server can be reached directly from the network | requests bypass the proxy. The client address stays genuine, because `REMOTE_ADDR` is then not in `trusted_proxies`, but `X-Forwarded-Proto` and `X-Forwarded-Host` are evaluated without this check, so the protocol and host name of generated links can be set from outside |

This results in two obligations when putting an instance into operation:

1. Set `trusted_proxies` to the **actual** addresses of the proxies: no ranges
   "just in case", no `0.0.0.0/0` (which would not be evaluated anyway). Every
   address entered there may claim any client address.
2. Never expose the application server (PHP-FPM or the backend HTTP)
   directly: bind it to `127.0.0.1` or use a firewall rule that only lets the
   proxy through.

If the app `brute_force_protection` is installed and enabled, the built-in
throttling leaves the policy for login and link passwords to it; the other
paths remain protected by the built-in throttling. This does not change the
importance of the client address.

## Setting the values {#werte-setzen}

```bash
sudo -u www-data php8.4 occ config:system:set trusted_proxies 0 --value 10.0.0.5
sudo -u www-data php8.4 occ config:system:set overwriteprotocol --value https
sudo -u www-data php8.4 occ config:system:set overwrite.cli.url \
  --value https://cloud.example.com
```

The second positional parameter (`0`) is the index in the array:
`config:system:set` accepts several name parts and builds nested values from
them. A second proxy accordingly gets index `1`.

The equivalent directly in `config/config.php`:

```php
'trusted_proxies' => ['10.0.0.5'],
'forwarded_for_headers' => ['HTTP_X_FORWARDED_FOR'],
'overwriteprotocol' => 'https',
'overwrite.cli.url' => 'https://cloud.example.com',
```

## The overwrite keys {#overwrite}

| Key | Effect | Example |
| --- | --- | --- |
| `overwriteprotocol` | replaces the detected protocol when URLs are generated. Only `http` and `https` are valid | `'https'` |
| `overwritehost` | replaces the host name, with a port if needed. The code explicitly treats it as trusted and does not check it against `trusted_domains` | `'cloud.example.com:8443'` |
| `overwritewebroot` | subpath under which the instance is reachable from outside | `'/cloud'` |
| `overwritecondaddr` | regular expression on `REMOTE_ADDR`; in the shipped code, it only limits `overwriteprotocol` | `'^10\.0\.0\.5$'` |
| `overwrite.cli.url` | base URL for calls without a request, that is, cron and `occ` | `'https://cloud.example.com'` |

About the protocol: if `overwriteprotocol` is empty, `getServerProtocol()`
evaluates `X-Forwarded-Proto`, and it does so **without** checking against
`trusted_proxies`. The same applies to `X-Forwarded-Host` in
`getInsecureServerHost()`. The proxy must therefore set both headers itself and
overwrite any value sent by the client.

About the host: without `overwritehost`, the name from `X-Forwarded-Host` or
`Host` is checked against `trusted_domains`. If it does not match, the server
uses the first entry from `trusted_domains`, and links then point to a
different host name than the one the user called.

Three points about `overwritecondaddr` that cost time in practice:

- It checks `REMOTE_ADDR`, that is, the address of the **proxy**, not the
  client's. The proxy address belongs there.
- The expression is placed between two slashes without escaping. Escape dots,
  use anchors, and use no slashes in the pattern.
- `config/config.sample.php` states that the condition applies to
  `overwritewebroot`, `overwriteprotocol`, and `overwritehost`. In the code,
  this is only true for `overwriteprotocol`: `isOverwriteCondition()` is called
  without a type for host, web root, and request URI, and the last condition
  `$type !== 'protocol'` then makes the result always true, regardless of the
  expression. If you want to limit `overwritehost` by address, this key does
  not do it.

## nginx as TLS terminator {#nginx}

Here the headers are set with `proxy_set_header` and thereby overwrite
anything the client sent. `X-Forwarded-For` is deliberately set to
`$remote_addr` instead of `$proxy_add_x_forwarded_for`: the latter appends to a
value set by the client, and the leftmost entry is evaluated.

```nginx
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;
    server_name cloud.example.com;

    ssl_certificate     /etc/letsencrypt/live/cloud.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/cloud.example.com/privkey.pem;

    # nginx does not read the .htaccess; HSTS belongs here
    add_header Strict-Transport-Security "max-age=15552000; includeSubDomains" always;

    # WebDAV redirects, see the ".well-known" section
    location ^~ /.well-known/carddav { return 301 /remote.php/dav/; }
    location ^~ /.well-known/caldav  { return 301 /remote.php/dav/; }

    # Limits for large uploads
    client_max_body_size 0;
    client_body_timeout  300s;

    location / {
        proxy_pass http://127.0.0.1:8080;

        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-Host  $host;

        proxy_http_version 1.1;
        proxy_request_buffering off;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
```

If nginx serves the instance itself through PHP-FPM, the same points apply to
the FastCGI block. There it is also important that the `Authorization` header
reaches PHP: `lib/base.php` rebuilds `PHP_AUTH_USER`/`PHP_AUTH_PW` from
`HTTP_AUTHORIZATION` or `REDIRECT_HTTP_AUTHORIZATION`. Without this header,
every Basic Auth login of WebDAV clients fails.

```nginx
location ~ \.php(?:$|/) {
    fastcgi_pass unix:/run/php/php8.4-fpm.sock;
    include fastcgi_params;
    fastcgi_param HTTP_AUTHORIZATION $http_authorization;
    fastcgi_read_timeout 3600s;
}
```

## Apache as TLS terminator {#apache}

`RequestHeader unset X-Forwarded-For` first removes a value sent by the
client; mod_proxy then enters the actual peer address as the only entry.

```apache
<VirtualHost *:443>
    ServerName cloud.example.com

    SSLEngine on
    SSLCertificateFile    /etc/letsencrypt/live/cloud.example.com/fullchain.pem
    SSLCertificateKeyFile /etc/letsencrypt/live/cloud.example.com/privkey.pem

    Header always set Strict-Transport-Security "max-age=15552000; includeSubDomains"

    RequestHeader unset X-Forwarded-For
    RequestHeader set   X-Forwarded-Proto "https"
    RequestHeader set   X-Forwarded-Host  "cloud.example.com"
    ProxyPreserveHost On

    RedirectMatch 301 ^/\.well-known/carddav /remote.php/dav/
    RedirectMatch 301 ^/\.well-known/caldav  /remote.php/dav/

    TimeOut      3600
    ProxyTimeout 3600
    LimitRequestBody 0

    ProxyPass        / http://127.0.0.1:8080/
    ProxyPassReverse / http://127.0.0.1:8080/
</VirtualHost>
```

If Apache terminates TLS and runs owncloud.online in the same instance, no
reverse proxy is involved: `mod_ssl` then sets the environment variable
`HTTPS`, and the bundled `.htaccess` sets the HSTS header itself
(`env=HTTPS`). In that case, do not set HSTS in the virtual host as well;
otherwise, the header is sent twice. `AllowOverride All` for the directory is
still required; otherwise, neither the redirects nor the security headers from
the `.htaccess` take effect.

## Time limits for large uploads {#zeitgrenzen}

The clients upload large files in chunks to `/remote.php/dav/uploads/…` and
complete the process with a `MOVE`. Only this `MOVE` assembles the chunks on
the server (`apps/dav/lib/Upload/AssemblyStream.php`) and writes the file to
its target location. The completion is therefore a single, long-running
request without traffic, exactly the pattern that proxies cut off after their
default time limit. The client then reports an error, although all chunks
have already been transferred.

| Layer | Setting |
| --- | --- |
| nginx (proxy) | `client_max_body_size`, `client_body_timeout`, `proxy_read_timeout`, `proxy_send_timeout`, `proxy_request_buffering off` |
| nginx (FastCGI) | `fastcgi_read_timeout` |
| Apache | `TimeOut`, `ProxyTimeout`, `LimitRequestBody` |
| PHP-FPM | `request_terminate_timeout` in the pool |
| PHP | `upload_max_filesize`, `post_max_size`, `memory_limit`, `max_execution_time`, `max_input_time` |

A pitfall: the bundled `.htaccess` does contain
`php_value upload_max_filesize 513M` and `php_value post_max_size 513M`, but
only inside `<IfModule mod_php5.c>` and `<IfModule mod_php7.c>`. Under PHP-FPM,
the recommended way of running owncloud.online, this block is never executed.
The values belong in `php.ini` or the pool configuration there.

## .well-known redirects {#well-known}

Calendar and contacts clients look for the DAV endpoint through
`/.well-known/caldav` and `/.well-known/carddav`. The bundled `.htaccess`
permanently redirects both to the DAV endpoint:

```apache
RewriteRule ^\.well-known/carddav /remote.php/dav/ [R=301,L]
RewriteRule ^\.well-known/caldav  /remote.php/dav/ [R=301,L]
```

`/remote.php/dav` is hard-wired in `remote.php`, and so are `webdav`,
`caldav`, `carddav`, and `files`. The redirects therefore point to an endpoint
that no app registration has to create first.

Two points about this:

- nginx does not read `.htaccess` files. Without the two `location` blocks
  from the nginx example, the redirects are simply missing.
- The `.htaccess` answers paths that start with a dot with 404, with
  `/.well-known/acme-challenge/` and `/.well-known/pki-validation/` explicitly
  excepted. If you handle certificate issuance through a path of your own, you
  have to allow it yourself.

The web interface checks both redirects: **Settings → Admin → General** sends
a `PROPFIND` to `/.well-known/caldav/` and `/.well-known/carddav/` and expects
the status 207. Otherwise, the note "Your web server is not set up properly to
resolve …" appears. If the redirect is deliberately not provided, the check can
be turned off:

```bash
sudo -u www-data php8.4 occ config:system:set \
  check_for_working_wellknown_setup --type boolean --value false
```

## Checking {#pruefen}

```bash
sudo -u www-data php8.4 occ config:system:get trusted_proxies
sudo -u www-data php8.4 occ config:system:get overwriteprotocol
sudo -u www-data php8.4 occ config:list system
sudo -u www-data php8.4 occ status
```

A single call shows whether the redirects work:

```bash
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' \
  https://cloud.example.com/.well-known/caldav/
```

The expected result is `301` with the target `/remote.php/dav/`.

The log reveals which address actually arrives: after a failed login, it is in
the field `remoteAddr`, see
[Server log and error messages](logging.en.md). If the proxy address appears
there instead of the client address, `trusted_proxies` is not right.

## Troubleshooting {#fehlersuche}

| Symptom | Cause | Fix |
| --- | --- | --- |
| All log lines show the same address in `remoteAddr` | `trusted_proxies` is missing or does not contain the address with which the proxy talks to the server | determine the address from `REMOTE_ADDR` and enter it exactly |
| `trusted_proxies` is set, but has no effect | entry in CIDR notation; the comparison is an exact string comparison | enter each proxy address individually |
| Legitimate users throttle each other | the throttling counts against the proxy address instead of the client | correct `trusted_proxies` |
| Generated links and redirects start with `http://`, and the browser blocks content | `overwriteprotocol` is missing, and the proxy does not set `X-Forwarded-Proto` | set `overwriteprotocol` to `https` |
| "You are accessing the server through an untrusted domain." | the proxy does not pass on `Host` or `X-Forwarded-Host`, or the name is missing from `trusted_domains` | set the header and add the name to `trusted_domains` |
| Links point to a different host name than the one called | host not in `trusted_domains`; the server falls back to the first entry | add the host name or set `overwritehost` |
| Parts of the user interface are missing when installed in a subpath | `overwritewebroot` not set | set `overwritewebroot` to the external path |
| `overwritecondaddr` does not limit `overwritehost` | the code only evaluates the condition for `overwriteprotocol` | do without the limitation, or make the distinction in the proxy |
| Setup warning about `/.well-known/caldav/` | nginx does not read the `.htaccess`, the redirects are missing | add the `location` blocks |
| WebDAV or desktop client gets 401 despite correct credentials | the `Authorization` header does not reach PHP | pass the header on; with FastCGI, set `HTTP_AUTHORIZATION` |
| A large upload stops with 504 shortly before the end | the final `MOVE` assembles the chunks and exceeds the proxy's time limit | raise `proxy_read_timeout` or `ProxyTimeout` and `request_terminate_timeout` |
| Uploads stop at a fixed size | limit in the proxy or in PHP; the `php_value` lines of the `.htaccess` only apply with mod_php | check `client_max_body_size`/`LimitRequestBody` and `php.ini` |
| Cron creates links with the wrong host | `overwrite.cli.url` is missing; without a request, there are no headers | set `overwrite.cli.url` to the external base URL |

Further reading: [Security and setup warnings](security-hardening.en.md),
[Configuration (config.php)](config-reference.en.md), and
[Server log and error messages](logging.en.md).
