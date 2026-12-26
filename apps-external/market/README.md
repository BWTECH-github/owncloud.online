# Market — BW-Tech / owncloud.online fork

Marketplace / AppStore integration for owncloud.online, modernised for **PHP 8.4** and
shipped with a **fully self-contained local app catalog** (no external
marketplace required) plus a **refreshed UI** with dark-mode support and a
**live search**.

This is a community fork maintained by **BW-Tech GmbH** for
[owncloud.online](https://owncloud.online). Original code by
**ownCloud GmbH** (AGPL-3.0).

---

## Features

- **owncloud.online marketplace** — used by default; set `appstoreurl` in
  `config.php` to use your own HTTPS catalog instead.
- **Local catalog** — with `appstoreurl` = `local`, apps live in
  `marketplace/apps.json` inside the plugin directory; no remote backend
  needed. Add an entry, point `download` to a GitHub release URL, you're done.
- **PHP 8.4** — constructor property promotion, `readonly`, `#[\Override]`,
  typed properties, `match`, native first-class function syntax.
- **Modern UI** — refreshed tile cards, custom CSS variables, automatic
  dark mode via `prefers-color-scheme`, smoother animations.
- **Live search** — type to filter the visible app list across name,
  summary, description and category.
- **Support contract** — apps that come with a support contract are listed
  with a lock; the key from the contract unlocks them, and the Market shows
  whether the contract is valid and why not.
- **App texts in the user's language** — German summaries and descriptions
  from the marketplace for German users, English otherwise.
- **OCC commands** — install, uninstall, list and upgrade apps from the
  command line.
- **Background updates** — daily check for available updates, with
  per-group notifications.

## Requirements

- owncloud.online Server **11.1** or newer within 11.x (redesign line; the `main` branch serves 11.0)
- **PHP 8.4** or newer
- Composer 2.x (only for development / building the dist artifact)
- Node.js 22 (only for building the JS bundle: `npm ci`, then `npx webpack --mode=production`)

## Installation

```bash
cd /var/www/owncloud.online/apps
git clone https://github.com/BWTECH-github/market.git
cd market
composer install --no-dev
sudo chown -R www-data:www-data .
sudo -u www-data php /var/www/owncloud.online/occ app:enable market
```

If you prefer the prebuilt artifact, download the latest release archive from
the [Releases page](https://github.com/BWTECH-github/market/releases)
and extract it into `apps/market/`.

## Configuration

Everything is optional — out of the box the owncloud.online marketplace at
`https://marketplace.owncloud.online` is used.

Add to `config/config.php` to change the source:

```php
<?php
$CONFIG = [
    // (1) owncloud.online marketplace (default)   — `appstoreurl` unset
    // 'appstoreurl' => 'https://marketplace.owncloud.online',
    // 'marketplace.key' => 'key-from-your-support-contract',
    // 'marketplace.ca' => '/etc/ssl/custom-ca.pem',

    // (2) bundled catalog at apps/market/marketplace/
    // 'appstoreurl' => 'local',

    // (3) catalog at a custom file-system path
    // 'appstoreurl' => 'file:///srv/owncloud-catalog',

    // notification recipients
    // 'has_internet_connection' => true,  // disable to suppress remote calls
];
```

| Key                       | Default   | Description                                                       |
| ------------------------- | --------- | ----------------------------------------------------------------- |
| `appstoreurl`             | `https://marketplace.owncloud.online` | `local` for the bundled catalog, `file://` for a local directory, or an HTTPS URL of a remote owncloud.online marketplace. |
| `marketplace.key`         | unset     | Key from the support contract, sent as `Authorization: apikey: …`. Set here, it cannot be changed in the Market; its status can still be checked there. |
| `marketplace.ca`          | unset     | Path to a readable file with CA certificates (PEM), or to a directory of them prepared with `openssl rehash`. The Market then validates every TLS connection against these instead of the CA bundle of the server, downloads from other hosts included. Any other value, `false` included, is ignored with a warning in the log: the check cannot be switched off. |
| `marketplace.send_host`   | `true`    | If `false`, the instance's host name is not sent to the marketplace (see below). |
| `has_internet_connection` | `true`    | If `false`, remote calls are blocked. Local catalog mode ignores this. |

### Data sent to the marketplace

Every request to the marketplace names the version of this app, so the
marketplace knows it can list apps that need a support contract:

| Header                 | Value                                                                 |
| ---------------------- | --------------------------------------------------------------------- |
| `X-Market-Client`      | `market/<version of this app>`                                        |
| `User-Agent`           | `owncloud.online-market/<version of this app>`                        |

When a key is configured, the requests also identify the instance:

| Header                 | Value                                                                 |
| ---------------------- | --------------------------------------------------------------------- |
| `X-Market-Instance`    | `instanceid` from `config.php`                                        |
| `X-Market-Server-Host` | host name from `overwrite.cli.url`, otherwise the first usable entry of `trusted_domains` (host only, no scheme, port or path; `localhost` and `127.x.x.x` are skipped); left out with `marketplace.send_host` = `false` |
| `X-Market-Platform`    | server version, e.g. `11.0.25.0`                                      |

These headers only go to the origin of `appstoreurl` (same scheme, host and
port); the instance headers only together with the key. Nothing of this is
sent in local catalog mode or to download URLs on other hosts. If the
marketplace redirects to another origin, the key and these headers are
dropped before the redirect is followed. Values that do not have the
expected format are left out.

A host name can relate to a person (for example
`cloud.firstname-lastname.de`). Set `marketplace.send_host` to `false` to
leave it out; the instance ID is always sent, because without it the
marketplace cannot tell instances apart.

### Support contract

Some apps on the marketplace come with a support contract. The Market lists
them for everyone, marked with a lock. Without a valid contract the
**Install** button is replaced by **Request a support contract** (an e-mail
to the contact the marketplace names in `/api/v1/support.json`, by default
`support@owncloudonline.com`).

Under **Support contract** in the sidebar the key from the contract is
entered and saved; a key the marketplace does not know is not saved.
**Check status** asks the marketplace (`/api/v1/key/status`) and shows
whether the contract is active, until when it is valid, how many systems
use it and whether this system is allowed. If it does not unlock anything,
the reason is shown there and on the page of a locked app.

When the contract ends, installed apps keep running in their version. They
receive no more updates, and they cannot be installed again or on another
system until the contract is renewed; the key stays the same.

New versions of these apps are released for one release line of
owncloud.online, for example 11.1 with all of its updates (`max-version` in
the app's `appinfo/info.xml`). Updating owncloud.online to the next line needs
a new version of the app. With a running contract the upgrade fetches it from
the marketplace. Without one, `occ upgrade` stops with "Upgrade is not
possible" until the app is disabled (`occ app:disable <id>`); the data of the
app stays. The marketplace explains this to customers on its page "How the
support contract works" (`/support-contract`).

Marketplaces that do not send these fields work as before.

### Adding your own app to the local catalog

Edit `marketplace/apps.json` (see `marketplace/README.md` for the full schema):

```json
[
  {
    "id": "myapp",
    "name": "My App",
    "summary": "One-line summary",
    "categories": ["tools"],
    "publisher": { "name": "Me", "url": "https://example.com", "isPagePublic": true },
    "downloadable": true,
    "screenshots": [{ "url": "https://example.com/myapp.png" }],
    "releases": [
      {
        "version": "1.0.0",
        "platformMin": "10",
        "platformMax": "10.99",
        "license": "AGPL-3.0",
        "download": "https://github.com/me/myapp/releases/download/v1.0.0/myapp-1.0.0.tar.gz",
        "checksum": "sha256:<output of sha256sum myapp-1.0.0.tar.gz>"
      }
    ]
  }
]
```

Then click **Clear cache** in the Market sidebar — the new app appears
immediately. The download URL can be HTTPS, a `file:///` path, or a path
relative to the catalog directory. An `http://` address only works together
with `checksum`, and an HTTPS address must not redirect to `http://`: otherwise
the package could be replaced on its way without anyone noticing.

## OCC commands

| Command                                    | What it does                                                     |
| ------------------------------------------ | ---------------------------------------------------------------- |
| `occ market:list`                          | List all app ids known to the configured catalog; apps that need a support contract are marked `[support contract]` (in German `[Support-Vertrag]`). |
| `occ market:install <id> [<id> …]`         | Install one or more apps by id (latest minor release). For an app that needs a support contract it stops with the contact. |
| `occ market:install --local /path/to.tgz`  | Install an app from a local tar.gz package.                      |
| `occ market:uninstall <id>`                | Uninstall an app.                                                |
| `occ market:upgrade [<id> …]`              | Upgrade selected apps to the latest minor release.               |
| `occ market:upgrade --all`                 | Upgrade every installed app that has an update.                  |
| `occ market:upgrade --major <id>`          | Allow major-version upgrades for `<id>`.                         |
| `occ market:upgrade --list`                | Show available updates without installing anything.              |

| Argument / option | Type     | Description                                       |
| ----------------- | -------- | ------------------------------------------------- |
| `<id> …`          | string[] | One or more app ids; mutually exclusive with `--local`. |
| `--local, -l`     | string[] | Path to one or more local `.tar.gz` packages.     |
| `--major`         | flag     | Allow upgrading across a major version boundary.  |
| `--list`          | flag     | List updates only, do not install.                |
| `--all`           | flag     | Apply to every installed app with an update.      |

## Daily usage

1. Open owncloud.online and go to **Apps → Market**.
2. Use the search box at the top of the sidebar to find apps.
3. Click an app, then **Install**.
4. Updates appear under **Updates** in the sidebar with a counter badge;
   click an entry to read release notes and update.

The UI follows the operating-system colour scheme automatically — there's
nothing to toggle for dark mode.

## Troubleshooting

| Symptom                                                      | Cause                                                              | Fix                                                                                            |
| ------------------------------------------------------------ | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| "Local marketplace catalog file is missing"                  | `appstoreurl` points at a directory without `apps.json`            | Place `apps.json` (and `categories.json`, `bundles.json`) at that path.                        |
| "Local marketplace catalog is invalid JSON"                  | Syntax error in `apps.json`                                        | Validate with `python -m json.tool < apps.json` or `jq . apps.json`.                            |
| "Installing apps is not supported" notice                    | Apps directory is not writable by the web user                     | `chown -R www-data:www-data apps/` or fix the cluster's shared-storage mount.                  |
| App appears in catalog but **Install** fails with 404        | `download` URL is wrong                                            | Open the URL in a browser; if it's a private GitHub release, attach the CDN-style download URL. |
| Categories are empty                                         | `marketplace/categories.json` not loaded yet (cache)               | Click **Clear cache** in the sidebar.                                                          |
| "cURL error 60: SSL certificate problem" with your own marketplace | Its certificate is self-signed or comes from a CA the server does not know | Store the CA certificate (or the self-signed one) as a file the web user can read, and set `marketplace.ca` to its path. If packages come from other hosts, add their CAs to the same file. |
| App stays locked although a key is saved                     | Contract expired or this system not allowed yet                    | **Support contract → Check status** names the reason; send it to the support.                  |
| `occ upgrade` stops with "Upgrade is not possible" and names an app with a support contract | The installed version is not released for the new release line, and the marketplace hands out the new one only with a running contract | Renew the contract and run the upgrade again, or disable the app with `occ app:disable <id>` (its data stays). |
| Dark mode looks broken on light background                   | Browser does not honour `prefers-color-scheme`                     | Force it with `<html data-theme="dark">` via a userstyle / extension.                          |
| `composer install` fails with "requires php >=8.4"           | Older PHP                                                          | Install PHP 8.4 (`apt install php8.4 php8.4-cli php8.4-curl`) or change interpreter.            |
| Update notifications never arrive                            | Background job hasn't run                                          | `occ background:cron` or check that cron / system-cron is configured.                          |

## Development

```bash
make build-dev               # build JS bundle once
npm run dev                  # webpack --watch
make test-php-style          # php-cs-fixer dry-run
make test-php-unit           # phpunit
```

CI runs the same checks on every push and pull request — see
`.github/workflows/`.

## Attribution

This is a fork of [`owncloud/market`](https://github.com/BWTECH-github/market)
(© ownCloud GmbH, AGPL-3.0). Modifications by **BW-Tech GmbH** for
[owncloud.online](https://owncloud.online). The licence remains AGPL-3.0.

## License

AGPL-3.0 — see [`LICENSE`](LICENSE).
