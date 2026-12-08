# Troubleshooting

With "Internal Server Error" or an unclear symptom, read the log first:
[Server log and error messages](logging.en.md) explains where it is, how to
find the matching entry with the **request ID** from the error screen, and
what belongs in an error report.

## Login keeps redirecting back to the login page {#login-schleife}

Check:

```bash
sudo -u www-data php8.4 occ config:system:get trusted_domains
sudo -u www-data php8.4 occ config:system:get overwrite.cli.url
```

Common causes:

- wrong domain in `trusted_domains`
- HTTP/HTTPS mix behind a reverse proxy
- the browser does not accept the session cookie
- `overwriteprotocol` is missing in a proxy setup
- the PHP session path is not writable

Proxy example:

```php
'overwrite.cli.url' => 'https://cloud.example.com',
'overwriteprotocol' => 'https',
'trusted_proxies' => ['127.0.0.1'],
```

## JavaScript error: jQuery is not defined {#jquery}

The cause is usually an incomplete build. With the release package, unpack
the complete archive again. If you build owncloud.online from source, Composer
and `make` must run as part of the build:

```bash
cd /var/www/owncloud.online
composer install --no-dev --optimize-autoloader
make
```

## A plugin has no vendor folder {#plugin-vendor}

Package the plugin again. Plugins with a `composer.json` need their Composer
dependencies in the package, so run Composer in the plugin directory before
packaging:

```bash
composer install --no-dev --optimize-autoloader
```

## Integrity warning after branding {#branding}

Branding changes modify core files. Decide whether the integrity check is
adjusted or the changed files are signed. Document every change to core files;
an update replaces them.

## Desktop client OAuth fails {#desktop-oauth}

Check:

- The OAuth2 app is enabled.
- The desktop client is registered as an OAuth2 client.
- The redirect URL matches `http://localhost:*`.
- The server delivers a valid OIDC discovery document under
  `/.well-known/openid-configuration`, or the client uses a compatible
  fallback.
