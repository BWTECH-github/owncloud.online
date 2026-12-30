# Market

With the Market app, admins install, update, and remove apps in the web
interface. The apps come from the Marketplace at
`https://marketplace.owncloud.online`. For servers without internet access, you
can set up a catalog in the file system instead. The app also provides the
`occ` commands `market:*`.

!!! note "Availability"
    Included in the core. The server archive ships the app and enables it during
    installation. App ID `market`, version 1.2.7 in owncloud.online 11.1.5.
    The Marketplace also lists it as a public app.

## Requirements

| Area | Requirement |
| --- | --- |
| owncloud.online | 11.1 or later |
| PHP | 8.4 or later |
| Network | outgoing HTTPS connections from the server to `marketplace.owncloud.online`. Without internet access, see [Without internet access](#ohne-internetzugang). |
| App directory | writable by the web server user, `operation.mode` set to `single-instance` |
| Cron | for the update check |

## Installation

Nothing to do: the app is part of the server. If it was disabled:

```bash
sudo -u www-data php8.4 occ app:enable market
```

While the app is disabled, the **Market** entry in the sidebar and all
`occ market:*` commands are missing.

## Install and update apps

![Market, Discover view with app cards, with Installed Apps, App Bundles, Updates, the categories, and the settings on the left](../../assets/screenshots/en/market.png)

Admins open the **Market** in the sidebar under **Menu** → **Market**. Other
accounts do not see the entry.

| Sidebar entry | Content |
| --- | --- |
| **Search apps...** | filters the list shown |
| **Discover** | all apps in the catalog |
| **Installed Apps** | all apps on this instance with version, state, and compatibility |
| **App Bundles** | packages of several apps |
| **Updates** | apps with a newer version in the catalog |
| **Categories** | the catalog by category |
| **Settings** | **Support contract** and **Clear cache** |

To install an app:

1. Find the app under **Discover** or through the search, and open **Details**.
2. Click **Install**.

The Market downloads the package, extracts it into the writable app directory,
and enables the app. It installs packages from the Marketplace only if their
SHA-256 checksum matches the catalog and the package belongs to the selected app
and version. If enabling fails, it deletes the extracted directory again.

Apps with a support contract carry a lock. Without a valid contract, their
details page shows **Request a support contract** instead of **Install**, see
[Support contract](#api-schluessel).

New versions are listed under **Updates**. **Update** installs them.

The same steps on the command line:

| Command | Effect |
| --- | --- |
| `occ market:list` | app IDs of all apps in the catalog |
| `occ market:install <app-id>` | installs and enables the app. If it is already installed, the command installs an update within the same major version. |
| `occ market:install --local <package.tar.gz>` | installs a package from the file system but does not enable the app. Run `occ app:enable <app-id>` afterwards. |
| `occ market:upgrade --list` | lists available updates |
| `occ market:upgrade <app-id>` or `--all` | updates one or all apps |
| `occ market:upgrade --major <app-id>` | allows a change of the major version |
| `occ market:uninstall <app-id>` | disables the app and deletes its directory |

All commands run as the web server user, for example
`sudo -u www-data php8.4 occ market:list`. What happens to the data of a removed
app is described in [Managing apps](../../administration/apps-market.en.md).

## Support contract {#api-schluessel}

![Market, Support contract dialog with the key field, the state No key saved, and the Check status and Save buttons](../../assets/screenshots/en/market-support.png)

Some apps come with a support contract from BW-Tech GmbH. Their pages in this
documentation start with the box "API key required": the key of the contract is
the API key for the Marketplace. The Market shows these apps with a lock. You
can install and update them only with a valid contract.

1. Request the contract and its key from BW-Tech GmbH.
2. In the **Market** sidebar, click **Support contract** under **Settings**.
3. Paste the key into the **Support contract key** field and click **Save**.

The Market does not save a key that the Marketplace does not know.
**Check status** asks the Marketplace and shows whether the contract is active,
until when it is valid, how many systems use it, and whether this system is
allowed. If the contract does not unlock an app, the reason is shown there and
on the app's details page.

On the command line:

```bash
sudo -u www-data php8.4 occ config:app:set market key --value '<KEY>'
```

The key then appears in the shell history. Afterwards, choose **Clear cache** in
the Market so that the web interface and `occ market:install` load the catalog
with the new key.

If the key is set as `'marketplace.key' => '<KEY>',` in `config/config.php`, this
entry takes precedence. The **Support contract** dialog then shows "The key is
set in config.php." The key can only be changed there; **Check status** still
works.

### What the Market sends

Every request to the Marketplace names the version of the Market app. When a
key is set, the Market also sends the `instanceid` from `config/config.php`, the
host name of the instance, and the server version. The Marketplace uses them to
tell the systems of a contract apart. Leave out the host name with
`'marketplace.send_host' => false,`. The key and these details go only to the
address in `appstoreurl`, only over HTTPS, and not to other servers, not even
after a redirect.

### When the contract ends

Installed apps keep running in their version. They receive no more updates, and
they cannot be installed again or on another system until the contract is
renewed; the key stays the same.

New versions of these apps are released for one release line of
owncloud.online, for example 11.1 with all of its updates (`max-version` in the
app's `appinfo/info.xml`). The next line needs a new version of the app. With a
running contract, the update of owncloud.online fetches it from the
Marketplace. Without one, `occ upgrade` stops with "Upgrade is not possible"
until the app is disabled with `occ app:disable <app-id>`; the app's data stays.

## Settings in config.php

| Key | Default | Effect |
| --- | --- | --- |
| `appstoreurl` | `https://marketplace.owncloud.online` | Address of the Marketplace. `file:///path` switches to your own catalog in the file system, `local` to the sample catalog inside the app. |
| `marketplace.key` | not set | Support contract key (API key). Takes precedence over the key entered in the web interface. |
| `marketplace.send_host` | `true` | `false` leaves the host name of the instance out of the requests to the Marketplace. |
| `marketplace.ca` | not set | Path to a CA file or a directory with CA certificates the Market uses to verify the TLS certificate of the Marketplace, for example behind a proxy with its own CA. Since 1.2.6, the Market ignores any other value and logs a warning, so `false` no longer turns the verification off. |
| `has_internet_connection` | `true` | `false` blocks the catalog and downloads from the Marketplace. A catalog in the file system keeps working. The Market only accepts the boolean `true`, so always add `--type boolean` when you use `occ config:system:set`. |

If the server reaches the internet through a proxy, the Market uses the
`proxy` and `proxyuserpwd` entries from the same file.

## Update notifications

A background job checks every 15 minutes whether the Marketplace catalog has
changed and then checks the installed apps for newer versions. If nothing has
changed, it checks them once a day.
It only reports versions that match the running server version. Each member of
the `admin` group then gets a notification: "Update for … to version … is
available." For this, background jobs must run (see
[Background jobs](../../administration/background-jobs.en.md)) and the
[Notifications](notifications.en.md) app must be enabled.

To notify other or additional groups, set a JSON list:

```bash
sudo -u www-data php8.4 occ config:app:set market notify_groups --value '["admin","it-ops"]'
```

## Without internet access {#ohne-internetzugang}

Install single packages directly from the file system, then enable the app:

```bash
sudo -u www-data php8.4 occ market:install --local /srv/packages/configreport-1.0.2.tar.gz
sudo -u www-data php8.4 occ app:enable configreport
```

For your own catalog, create a directory with the files `apps.json`,
`categories.json`, and `bundles.json`, copy the packages into it, and point
`appstoreurl` to the directory:

```bash
sudo -u www-data php8.4 occ config:system:set appstoreurl --value 'file:///srv/app-catalog'
```

An entry in `apps.json`:

```json
[
  {
    "id": "configreport",
    "name": "Admin Config Report",
    "categories": ["tools"],
    "downloadable": true,
    "releases": [
      {
        "version": "1.0.2",
        "platformMin": "11.1",
        "platformMax": "11.99",
        "license": "AGPL-3.0",
        "download": "configreport-1.0.2.tar.gz",
        "checksum": "sha256:<checksum>"
      }
    ]
  }
]
```

- Every category in `categories` must exist in `categories.json`, for example
  `[{"id": "tools", "translations": {"en": {"name": "Tools"}, "de": {"name": "Werkzeuge"}}}]`.
- `bundles.json` contains `[]` if you do not need bundles.
- `download` is a path relative to the catalog directory or an HTTPS address.
  The Market rejects paths outside the catalog directory ("Local app archive …
  is not inside the catalog directory.").
- With `checksum`, the Market verifies each package after the download. Get the
  value with `sha256sum <package>` and copy only the 64 characters before the
  file name.
- Since 1.2.6, the Market only accepts an `http://` address together with a
  `checksum`. If an HTTPS address redirects to `http://`, it refuses the package.
- The directory and the packages must be readable by the web server user.
- The Market reads the three files again on every request.

The file `marketplace/README.md` in the app directory describes the full
format. With `appstoreurl` set to `local`, the Market shows the catalog from
that directory. It contains a single sample entry and serves as a template.

## Limits and notes

- Only admins see the Market.
- The app cannot remove itself ("Market app can not uninstall itself.").
  Shipped apps can only be disabled.
- Apps that are part of the server, for example "Files", only come with the
  server. Since 1.2.7, the Market ignores them even if a catalog lists them.
  Encryption (`encryption`) and the configuration report (`configreport`) are
  packages of their own and not affected.
- Before every request, the Market asks the Marketplace whether the catalog has
  changed and fetches it only then. New apps and versions therefore appear right
  away; the open page checks every 30 seconds. With a catalog server that does
  not offer this check, the catalog stays cached for up to 30 minutes.
  **Clear cache** reloads the catalog right away.
- The Market never installs older versions. It only offers versions that are
  newer than the installed one and match the server version.
- If the app directory is not writable or `operation.mode` is set to
  `clustered-instance`, the Market installs nothing. Installing a package by
  hand is described in [Managing apps](../../administration/apps-market.en.md).
- `occ market:uninstall` never deletes an app directory that contains `.git`.

## Troubleshooting

| Message | Cause | Solution |
| --- | --- | --- |
| "Unknown app (…)" | The app ID is not in the catalog: a typo, a wrong catalog in `appstoreurl`, or a catalog still in the cache | Check `occ market:list`, check `appstoreurl`, **Clear cache** |
| The details page shows **Request a support contract** instead of **Install** | The app comes with a support contract, and no valid contract is entered for this system | Enter the [support contract](#api-schluessel); **Check status** names the reason |
| "Invalid marketplace API key provided" | The Marketplace rejects the stored key | Check the key, run **Check status** in the **Support contract** dialog, or ask BW-Tech GmbH |
| "No marketplace connection: …" | The server cannot reach the Marketplace: DNS, firewall, proxy, or TLS verification | Test the connection from the server, see below. With your own CA or a self-signed certificate, store the CA certificate as a file and enter its path in `marketplace.ca`; `false` no longer works. |
| "The Internet connection is disabled." | `has_internet_connection` is set to `false` or was set without `--type boolean` | Run `occ config:system:set has_internet_connection --value true --type boolean` or use your own catalog |
| "Downloaded package for … failed the sha256 checksum verification." | The downloaded package does not match the checksum in the catalog | Try again. If the error persists, report it to BW-Tech GmbH. |
| "No compatible version for …" | No version of the app matches the running server version | Check the server version with `occ status` |

Test the connection from the server:

```bash
curl -sS -o /dev/null -w '%{http_code}\n' https://marketplace.owncloud.online/api/v1/categories.json
```

If the command prints `200`, name resolution, firewall, and certificate are
fine. Behind a proxy, add `-x http://<proxy>:<port>`.
