# Managing apps

Part of what owncloud.online can do comes from apps: the trash bin, versions,
external storage, and sharing are apps just like extensions installed later.
This page describes the three ways to get an app into an instance, how to
enable and disable apps, how to check version and compatibility, and what
happens to an app's data when you remove it.

There are two kinds of apps:

* **Bundled apps** are listed in `core/shipped.json` and come with the server.
  They can be disabled, but not removed. Three of them, `files`, `dav`, and
  `federatedfilesharing`, cannot even be disabled; `occ app:disable` aborts
  with "can't be disabled" for them.
* **Apps installed later** live in the same directory tree, but are not part
  of the server. Only they can be deleted again.

## What is installed? {#was-ist-vorhanden}

```bash
sudo -u www-data php8.4 occ app:list
```

The output is split into *enabled* and *disabled* and names the directory of
each app. The version is shown for enabled apps, for disabled ones only with
`--disabled`. Useful filters:

```bash
# enabled apps only
sudo -u www-data php8.4 occ app:list --enabled

# short list, name and version only
sudo -u www-data php8.4 occ app:list --minimal

# apps installed later only (bundled apps: --shipped true)
sudo -u www-data php8.4 occ app:list --shipped false

# directory of a single app
sudo -u www-data php8.4 occ app:getpath files_external
```

In the web interface, *Settings → Admin → Apps* shows the same list under the
heading **Apps Management**.

## Path 1: through the Market in the web interface {#weg-1-ueber-den-markt}

The Market is an app itself (`market`). If it is enabled, administrators see
the entry **Market** in the sidebar under **Menu**.

The left column leads through the catalog:

| Entry | Contents |
| --- | --- |
| *Discover* | start page of the catalog |
| *Installed Apps* | all apps available in this instance, with version, author, status, and compatibility |
| *App Bundles* | packages that combine several apps |
| *Updates* | apps that have a newer version in the catalog |
| *Categories* | catalog by category |
| *Clear cache* | discards the cached catalog response |

You install an app from its detail page. After the installation, it is in the
writable app directory (see
[Write permissions](#schreibrechte-auf-das-app-verzeichnis)) and enabled.

The catalog that the Market queries is set in `appstoreurl`. Without an entry,
that is `https://marketplace.owncloud.online`. Two other values are possible:

```bash
# catalog built into the Market app, without network access
sudo -u www-data php8.4 occ config:system:set appstoreurl --value local

# your own catalog in the file system
sudo -u www-data php8.4 occ config:system:set \
    appstoreurl --value file:///srv/catalog
```

A `file://` path or the keyword `local` switch the Market to a local catalog.
Any other value is treated as the address of a catalog server.

## Path 2: package by hand into `apps-external/` {#weg-2-paket-von-hand-nach-apps}

This way needs neither network access nor the Market app, and it is the only
one that also works in an instance with a read-only app directory: the files
are not stored by the web server, but by you.

An app package is a `.tar.gz` that contains a single directory with the file
`appinfo/info.xml`. **The directory name must match the `<id>` from this
file.** The server only looks for an app in a directory named after its ID.

```bash
cd /var/www/owncloud.online/apps-external
sudo tar -xzf /path/to/package.tar.gz
sudo chown -R www-data:www-data /var/www/owncloud.online/apps-external/<app_id>
sudo -u www-data php8.4 /var/www/owncloud.online/occ app:enable <app_id>
```

Enabling also takes care of the setup: the app's database migrations,
`appinfo/install.php`, the registration of its background jobs, and the
install repair steps all run. Before that, the server checks the dependencies
and aborts if one is not met.

If an existing app is replaced by a newer version, `app:enable` is not
enough. The migrations of the new version only run with:

```bash
sudo -u www-data php8.4 occ upgrade
```

The version from `appinfo/info.xml` is compared with the `installed_version`
recorded in the database. If only the last digits of the version number
differ, the record is updated silently without running migrations.

### Keeping apps outside `apps/` {#apps-ausserhalb}

A server update replaces the code tree and with it everything under `apps/`.
So that apps installed later survive this, the configuration provides for a
second directory. In `config/config.php`:

```php
'apps_paths' => [
	[
		'path' => OC::$SERVERROOT.'/apps',
		'url' => '/apps',
		'writable' => false,
	],
	[
		'path' => OC::$SERVERROOT.'/apps-external',
		'url' => '/apps-external',
		'writable' => true,
	],
],
```

Every entry needs all three keys: `path` as an absolute path in the file
system, `url` as a path relative to the web root with a leading slash, and
`writable`. New apps only go into the directory whose `writable` is `true`. If
there are several, the first one wins. If `apps_paths` is not set at all, the
server uses `apps/` and treats it as writable.

The directory must exist before you add it. Otherwise, the server no longer
starts and reports "App directory … not found!".

## Path 3: with `occ` {#weg-3-ueber-occ}

The four `market:` commands come with the Market app. They are only available
as long as this app is enabled.

```bash
# IDs of all apps in the catalog
sudo -u www-data php8.4 occ market:list

# install an app from the catalog
sudo -u www-data php8.4 occ market:install <app_id>

# several at once
sudo -u www-data php8.4 occ market:install <app_id> <app_id>

# install a package that is already in the file system
sudo -u www-data php8.4 occ market:install --local /path/to/package.tar.gz
```

`market:install` on an app that is already installed applies an available
minor update. If the catalog only has a new major version, nothing happens;
instead, the note "Major update is available, use market:upgrade --major"
appears.

Updates:

```bash
# only show which updates are available
sudo -u www-data php8.4 occ market:upgrade --list

# update a specific app
sudo -u www-data php8.4 occ market:upgrade <app_id>

# all apps with an available update
sudo -u www-data php8.4 occ market:upgrade --all

# explicitly allow a major version change
sudo -u www-data php8.4 occ market:upgrade --major <app_id>

# update from a local package
sudo -u www-data php8.4 occ market:upgrade --local /path/to/package.tar.gz
```

Without `--major`, the command refuses a change of the major version. That is
intentional: such a change can modify the settings and the database schema of
the app and belongs at a point in time when a backup exists.

`market:install`, `market:upgrade`, and `market:uninstall` first check whether
the app directory is writable. Otherwise, `market:install` and
`market:upgrade` abort with "Installing apps is not supported because the app
folder is not writable.", and `market:uninstall` with "Un-Installing apps is
not supported because the app folder is not writable.".

The bundled apps come with the server. They are part of the release archive
`owncloud-online-<version>.tar.gz` or `.zip` at
[github.com/BWTECH-github/owncloud.online/releases](https://github.com/BWTECH-github/owncloud.online/releases)
and are not installed one by one, but updated together with the server. Every
release also includes `SHA256SUMS.txt` for verifying the archives,
`sbom-owncloud-online-<version>.cdx.json`, `release-manifest.json`, and
`removed-release-files.txt`. The current version is 11.1.1.

## Enabling and disabling {#aktivieren-und-abschalten}

```bash
sudo -u www-data php8.4 occ app:enable <app_id>
sudo -u www-data php8.4 occ app:disable <app_id>
```

An app can also be limited to certain groups. It is then only available to
members of these groups:

```bash
sudo -u www-data php8.4 occ app:enable <app_id> --groups accounting -g sales
```

In the web interface, *Settings → Admin → Apps* shows the buttons *Enable* or
*Disable* for every app, and the option *Enable only for specific groups*.

Two points that regularly cause surprises:

* An app only provides its `occ` commands while it is enabled. After
  `app:disable files_external`, all `files_external:*` commands disappear from
  `occ list`; after `app:disable market`, all `market:*` commands.
* The uninstall repair steps of an app only run when it is disabled through
  the web interface. `occ app:disable` sets the state directly and skips them.
  The app's data is kept in both cases, see
  [below](#eine-app-wieder-loswerden).

Apps of the type `filesystem`, `prelogin`, `authentication`, `logging`,
`prevent_group_restriction`, or `theme` cannot be limited to groups;
`app:enable --groups` aborts for them with "can't be enabled for groups.". Of
the theme apps, only one can be enabled at a time: enabling a second one fails
with "… can't be enabled until … is disabled."

## Checking version and compatibility {#version-und-vertraeglichkeit}

Every app declares in `appinfo/info.xml` which server and PHP versions it works
with. This is checked before the app is enabled. If the check fails, the
message names the condition that is not met:

| Message | Meaning |
| --- | --- |
| "Server version %s or higher is required." | The app requires a newer server version |
| "Server version %s or lower is required." | The app is not released for this server version |
| "PHP %s or higher is required." | The server's PHP version is too old |
| "PHP with a version lower than %s is required." | The app does not work with this PHP version |
| "The library %s is not available." | A PHP extension is missing |
| "The command line tool %s could not be found" | A required program is missing on the server |
| "Following databases are supported: %s" | The app does not support the database system in use |

In the Market, the result is shown under *Installed Apps* in the column
*Compatibility*: either *OK* or *Missing dependencies*, with a list of what is
missing. Under *Settings → Admin → Apps*, the *Enable* button is grayed out in
this case, and above it it says "This app cannot be installed because the
following dependencies are not fulfilled:".

Two more notes appear there without preventing the installation: if the
minimum or the maximum server version is missing in the `info.xml`, the user
interface says so explicitly. Such apps have not been tested against this
server version.

Two tools on the command line:

```bash
# check the code of an app against the rules of the server API,
# plus mandatory fields in info.xml
sudo -u www-data php8.4 occ app:check-code <app_id>

# check the signature of an app, if it is signed
sudo -u www-data php8.4 occ integrity:check-app <app_id>
```

If a package includes an `appinfo/signature.json`, the server checks the
signature during the installation and rejects the package if anything
differs. Unsigned packages are installed without this check. On the `bwtech`
channel of owncloud.online, however, signature checks are not enforced, so
neither this check nor `integrity:check-app` verifies anything there, see
[Security and setup warnings](security-hardening.en.md#integritaetspruefung).

## Write permissions on the app directory {#schreibrechte-auf-das-app-verzeichnis}

If the Market shows the box **"Installing and updating Apps is not
supported!"** at the top, with the addition "This is a clustered setup or the
web server has no permissions to write to the apps folder.", one of two
conditions is not met:

1. `operation.mode` is `single-instance`. With the value `clustered-instance`,
   installing from the catalog is never done, because it would have to happen
   on each node separately anyway.
2. The directory whose `writable` is `true` in `apps_paths` is readable
   **and** writable for the web server user. If no directory is marked as
   writable, the log records "No application directories are marked as
   writable."

The note does not mean that the instance cannot get any apps. It only means
that the web server may not store them itself.
[Path 2](#weg-2-paket-von-hand-nach-apps) remains open: there, your own account
writes the files, not the web server.

Check both conditions:

```bash
sudo -u www-data php8.4 occ config:system:get operation.mode
sudo -u www-data test -w /var/www/owncloud.online/apps && echo writable
```

## Getting rid of an app {#eine-app-wieder-loswerden}

There are two levels, and they do different things.

**Disabling** leaves code and data in place and only hides the app:

```bash
sudo -u www-data php8.4 occ app:disable <app_id>
```

**Removing** also deletes the app's directory:

```bash
sudo -u www-data php8.4 occ market:uninstall <app_id>
```

In the web interface, this corresponds to the button *Uninstall App* under
*Settings → Admin → Apps*. It only appears for apps that are not bundled and
are currently not enabled.

What happens to the data:

| Part | When disabling | When removing |
| --- | --- | --- |
| Directory of the app | stays | is deleted |
| Uninstall repair steps of the app | only run when disabling through the web interface | do not run (`market:uninstall` only disables the app and deletes the directory) |
| Database tables of the app | stay | stay |
| Settings in `oc_appconfig` | stay | stay |
| Settings of individual users | stay | stay |
| Users' files | stay | stay |

So removing only clears away the code. The server explicitly deletes no
tables, no settings, and no user preferences. If the same app is installed
again later, it finds its old state. That is usually what you want. If you
really want to clean up, you have to remove the leftovers by hand:

```bash
# view the app's existing settings
sudo -u www-data php8.4 occ config:list <app_id>

# delete a single value
sudo -u www-data php8.4 occ config:app:delete <app_id> <key>
```

Database tables of a removed app remain and, if you want, have to be deleted
directly in the database, after a backup, see [Database](database.en.md).

Three cases in which removing is refused:

* Bundled apps: "Shipped apps cannot be uninstalled". For them, there is only
  `app:disable`.
* The Market app itself: "Market app can not uninstall itself."
* Apps whose directory contains a `.git`: "App … is a git clone - it will not
  be deleted." Such a directory is never deleted automatically.

## Troubleshooting {#fehlersuche}

| Symptom | Cause | Fix |
| --- | --- | --- |
| The Market shows "Installing and updating Apps is not supported!" | app directory not writable for the web server, or `operation.mode` is `clustered-instance` | set the permissions; otherwise, unpack the package by hand, see [Path 2](#weg-2-paket-von-hand-nach-apps) |
| No *Market* entry in the sidebar | Market app disabled, or the account is not an administrator | `occ app:enable market`; the entry is reserved for administrators |
| `occ market:…` reports "Command … is not defined" | the Market app is disabled and therefore does not provide its commands | `occ app:enable market` |
| An unpacked app does not appear in `app:list` | the directory name differs from the `<id>` in `appinfo/info.xml`, or `info.xml` is missing | rename the directory to exactly the ID |
| `occ app:enable` answers "&lt;app_id&gt; not found" | the app is in none of the directories from `apps_paths` | check where it is, use `occ app:getpath <app_id>` |
| "App … cannot be installed because the following dependencies are not fulfilled" | the server or PHP version does not match, or a library is missing | read the message, choose a matching app version, or install the missing extension |
| *Enable* is grayed out, or the Market reports *Missing dependencies* | the same cause, only in the user interface instead of on the console | see the previous line |
| "No apps found for your version" | none of the listed apps matches the server version | check the catalog for a version released for this server version |
| The new app files are in place, but the old version keeps running | the `installed_version` recorded in the database is still the old one, the migrations are missing | `sudo -u www-data php8.4 occ upgrade` |
| Apps installed later are missing after a server update | they were under `apps/` and were overwritten by the new code tree | set up a second directory with `apps_paths` and install apps there |
| Error "can't be disabled" | `files`, `dav`, and `federatedfilesharing` are always enabled | these three apps cannot be disabled |
| Error "can't be enabled for groups." | the app is of the type `filesystem`, `prelogin`, `authentication`, `logging`, `prevent_group_restriction`, or `theme` | enable such apps only for the whole instance |
| "Shipped apps cannot be uninstalled" | the app is part of the server | only `app:disable`; it is not removed |
| "App … is a git clone - it will not be deleted." | there is a `.git` in the app directory | remove the directory by hand, deliberately |
| The app does not start, the log reports permission or read errors | after unpacking, the files belong to `root` | `sudo chown -R www-data:www-data` on the app directory |
| The Market shows an outdated catalog list | the catalog response is cached | use *Clear cache* in the Market |

If the cause remains unclear, the server log helps, see
[Server log and error messages](logging.en.md). An overview of all `occ`
commands is under [occ command line](occ-reference.en.md).
