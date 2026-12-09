# Plugins

owncloud.online consists of a core and apps. Some of these apps are part of the
server and ship with it: files, sharing, trash bin, versions, DAV. Everything
else is a plugin: an app that is maintained and versioned on its own and that
you can install, update, and remove again without replacing the server.

This page describes where the plugins come from, how they are versioned, how to
install and update one, what happens to them during a server update, and where
to report a problem. Every app has its own page, see [Overview](#uebersicht).
The [plugin matrix](plugin-matrix.en.md) lists which version of each app belongs
to owncloud.online 11.1.

!!! info "Apps with a support contract"
    Some apps come with a support contract from BW-Tech GmbH. The Market shows
    them with a lock; you can install and update them only after the key of
    the contract has been entered. How to do that is described under
    [Market: support contract](apps/market.en.md#api-schluessel). In the
    overview, these apps are marked "Support contract".

## Overview {#uebersicht}

Every app has its own page with requirements, installation, and setup. Apps
that do not have a page of their own yet are listed in the
[plugin matrix](plugin-matrix.en.md).

### Security and login

| App | What it does | Availability |
| --- | --- | --- |
| [2-Factor Authentication](apps/twofactor_totp.en.md) | With this app, owncloud.online asks for a six-digit code after the password when someone logs in through the browser. | Marketplace |
| [Password Policy](apps/password_policy.en.md) | The app defines what passwords must look like: for user accounts and for passwords on public links. | Marketplace |
| [Brute-Force Protection](apps/brute_force_protection.en.md) | The app temporarily blocks logins when too many failed attempts for one account come from the same IP address. | Marketplace |
| [OAuth2](apps/oauth2.en.md) | The app turns owncloud.online into an OAuth 2.0 authorization server. | Marketplace |
| [OpenID Connect](apps/openidconnect.en.md) | The app logs people in through an external identity provider that speaks OpenID Connect, for example Keycloak, AD FS, or Microsoft Entra ID. The provider then manages passwords, multi-factor rules, and account locks; owncloud.online only checks its tokens. | Marketplace |
| [SAML/SSO Integration](apps/user_shibboleth.en.md) | With this app, people log in with single sign-on through a SAML 2.0 identity provider (IdP), for example a university's or a company's. | Support contract |
| [LDAP Integration](apps/user_ldap.en.md) | The app connects owncloud.online to an LDAP directory or Active Directory. | Marketplace |
| [Impersonate](apps/impersonate.en.md) | With this app, administrators, and optionally group admins, temporarily log in as another account. | Marketplace |

### Data protection

| App | What it does | Availability |
| --- | --- | --- |
| [Default encryption module](apps/encryption.en.md) | The `encryption` app encrypts the content of every file before owncloud.online writes it to storage, and decrypts it on read. | Marketplace |
| [Anti-Virus](apps/files_antivirus.en.md) | The `files_antivirus` app has a virus scanner check every uploaded file before owncloud.online stores it. | Marketplace |
| [BW-Tech File Firewall](apps/file_firewall.en.md) | The `file_firewall` app blocks file access according to rules you define: by IP range, group, device, time of day, file size, file type, tag, or type of request. | Support contract |
| [Audit Log](apps/audit_log.en.md) | The `audit_log` app records who did what and when: logins, file access, shares, changes to accounts and groups, tags, comments, enabling and disabling apps, and every `occ` command. | Support contract |

### Files and storage

| App | What it does | Availability |
| --- | --- | --- |
| [Windows Network Drive](apps/wnd.en.md) | The app mounts shares from Windows and Samba file servers as external storage in owncloud.online. | Support contract |
| [External Storage: S3](apps/files_external_s3.en.md) | The app mounts a bucket in Amazon S3 or an S3-compatible object store as a folder in the Files app. | Marketplace |
| [S3 Primary Object Storage](apps/files_primary_s3.en.md) | With this app, owncloud.online stores the content of every file in an S3 bucket instead of the data directory. | Marketplace |
| [Auto Expire](apps/oco_expire.en.md) | Auto Expire cleans up old files automatically. | Marketplace |
| [Workflow](apps/workflow.en.md) | Workflow assigns tags automatically on upload, based on rules, and deletes files with a certain tag after a set period. | Support contract |
| [Text Editor](apps/files_texteditor.en.md) | The Text Editor opens text files right in the browser and saves changes back to the file. | Marketplace |
| [PDF Viewer](apps/files_pdfviewer.en.md) | The PDF Viewer shows PDF files in the browser instead of downloading them. | Marketplace |
| [Media Viewer](apps/files_mediaviewer.en.md) | The Media Viewer shows pictures and videos in the browser, full screen, with paging, rotating, zooming, and video controls. | Marketplace |
| [Gallery](apps/gallery.en.md) | Gallery shows the pictures in a folder as an album in a grid. | Marketplace |

### Collaboration and office

| App | What it does | Availability |
| --- | --- | --- |
| [Office (Collabora Online)](apps/oco_office.en.md) | Office (Collabora Online) connects owncloud.online to a Collabora Online server. | Support contract |
| [ONLYOFFICE](apps/onlyoffice.en.md) | With ONLYOFFICE, users create and edit documents, spreadsheets, presentations, and PDF forms in the browser, alone or together with others at the same time. | Marketplace |
| [Collabora Online](apps/richdocuments.en.md) | With this app, users edit text documents, spreadsheets, and presentations in the browser. | Marketplace |
| [Calendar](apps/calendar.en.md) | Calendar is the web interface for the CalDAV server built into owncloud.online. | Support contract |
| [Guests](apps/guests.en.md) | With Guests, users share files and folders with people outside the organization without anyone creating an account first. | Marketplace |
| [Custom Groups](apps/customgroups.en.md) | With this app, users create their own groups, for example for a project or a team, and share files with all members at once. | Marketplace |

### Administration and tools

| App | What it does | Availability |
| --- | --- | --- |
| [Market](apps/market.en.md) | With the Market app, admins install, update, and remove apps in the web interface. | Included in core |
| [Admin Config Report](apps/configreport.en.md) | The app collects the configuration of an instance in one JSON file: version, apps, database, PHP, external storage, and the contents of `config.php`. | Marketplace |
| [owncloud.online Theme](apps/theme-owncloudonline.en.md) | The theme defines the look of owncloud.online: colors, corner style, logo, login page, and email header. | Support contract |
| [First run wizard](apps/firstrunwizard.en.md) | The app shows every account a welcome window on the start page after the first login. | Marketplace |
| [Announcement Center](apps/announcementcenter.en.md) | With this app, admins send messages to all accounts, for example about a maintenance window or a changed procedure. | Marketplace |
| [Activity](apps/activity.en.md) | The app records what happens to files and folders: new, changed, deleted, and restored files, shares, comments, tags, and downloads through public links. | Marketplace |
| [Notifications](apps/notifications.en.md) | The app receives messages from other apps, shows them under the bell in the top right corner, and passes them on to the desktop and mobile clients. | Marketplace |
| [AI Documents](apps/ai_documents.en.md) | AI Documents analyzes documents with an AI service that you choose. | Marketplace |
| [MCP Connector](apps/oco_mcp.en.md) | The MCP Connector turns an owncloud.online instance into a server for the Model Context Protocol (MCP); details under [MCP Connector (AI integration)](mcp-connector.en.md). | Included in core |

## What a plugin is

A plugin is a directory with the file `appinfo/info.xml`. It contains the app
ID (`<id>`), the version (`<version>`), and the requirements
(`<dependencies>`). Without this file, the server does not recognize the
directory as an app; when installing a package, it stops with "App does not
provide an info.xml file".

The server knows two app directories:

| Directory | Content |
| --- | --- |
| `apps/` | The core apps that ship with the server |
| `apps-external/` | All plugins installed later |

The `apps_paths` key in `config/config.php` decides which of the two directories
the server writes to: the first entry with `'writable' => true` counts. The
template in `config/config.sample.php` sets `apps/` to `false` and
`apps-external/` to `true`; every new installation then ends up in
`apps-external/` and stays untouched when the core is replaced. If `apps_paths`
is missing entirely, the server uses `apps/` and writes there as well.

The server archive at
<https://github.com/BWTECH-github/owncloud.online/releases> contains the core and
the Market app, and no other plugin. A release consists of these files:

| File | Content |
| --- | --- |
| `owncloud-online-<version>.tar.gz` | server archive |
| `owncloud-online-<version>.zip` | the same as a ZIP file |
| `SHA256SUMS.txt` | checksums of both archives, the bill of materials, and `release-manifest.json` |
| `sbom-owncloud-online-<version>.cdx.json` | bill of materials in CycloneDX format |
| `release-manifest.json` | version, commit, and PHP version of the build |
| `removed-release-files.txt` | development files removed during the build |

So all plugins are added after the installation, through the Market or by hand.

## Where the plugins live

Every plugin we maintain has its own repository under
<https://github.com/BWTECH-github>. The purpose, settings, and special features
of each app are described on its page in this documentation, see
[Overview](#uebersicht). This page describes the common way of installing and
updating.

You do not have to guess the exact address of a plugin: it is in the
`<repository>` and `<bugs>` fields of its `appinfo/info.xml`. For plugins that
are maintained in the server repository itself, both fields point to
`https://github.com/BWTECH-github/owncloud.online`.

The plugins are not distributed through the repositories but through a
Marketplace of their own. The `appstoreurl` key decides which one; without an
entry, it is `https://marketplace.owncloud.online`.

## Versions and compatibility

Plugins carry a three-part version number in `appinfo/info.xml` and declare
there which server versions they work with:

```xml
<version>2.8.1</version>
<dependencies>
    <owncloud min-version="11.1" max-version="11.99" />
    <php min-version="8.4" />
</dependencies>
```

Your own server version, currently **11.1.2**, is shown by:

```bash
sudo -u www-data php8.4 occ status
```

From `min-version` and `max-version`, the server decides whether an app fits the
running version. In the Market, the result appears in the *Compatibility*
column; during a server update, it decides whether an app may keep running (see
[below](#plugins-beim-serverupdate)).

The Market also distinguishes **minor** and **major** updates by the first digit
of the version number. A step from `2.8.1` to `2.9.0` counts as minor and is
offered without asking; the step to `3.0.0` counts as major and must be allowed
explicitly. Only versions that fit the running server version are offered,
which is why a repository may already have a newer version while the Market
reports none.

## Installing through the web interface

Admins open the Market in the sidebar under **Menu** → **Market**; other
accounts do not see the entry. The Market's sidebar leads through:

| Entry | Purpose |
| --- | --- |
| *Discover* | all apps of the Marketplace |
| *Installed apps* | what is present in this instance, with version and status |
| *App bundles* | groups of apps put together |
| *Updates* | apps for which a newer version is available |
| *Categories* | Automation, Collaboration, Files, Integration, Multimedia, Office, Security, Tools, User Authentication |
| *Settings* | *Support contract* and *Clear cache* |

To install an app, open it and choose *Install*. The server downloads the
package, extracts it into the writable app directory, and enables the app right
afterwards. If enabling fails, the extracted directory is removed again so that
no half-installed state remains.

## Installing on the command line

The `market:` commands come with the Market app; they are only available while
it is enabled. `app:list` and the other `app:` commands belong to the core.
Run `occ` in the server's installation directory and always as the web server
user.

```bash
# What does the Marketplace offer?
sudo -u www-data php8.4 occ market:list

# install an app (it is enabled at the same time)
sudo -u www-data php8.4 occ market:install activity

# check the result
sudo -u www-data php8.4 occ app:list
```

`market:install` accepts several IDs in a row. If the app is already present,
the command installs the next minor update instead.

Install a package that is already on the server with `--local`:

```bash
sudo -u www-data php8.4 occ market:install --local /path/activity-2.8.1.tar.gz
```

The server accepts ZIP, gzip, and bzip2 archives; it rejects anything else with
"Archives of type … are not supported". The archive must contain the file
`appinfo/info.xml`, either directly or in exactly one subdirectory.

It also works without the Market: put the extracted directory, named after the
app ID, into the writable app directory, hand it over to the web server user,
and enable the app:

```bash
sudo chown -R www-data:www-data /var/www/owncloud.online/apps-external/activity
sudo -u www-data php8.4 occ app:enable activity

# Where is the app now?
sudo -u www-data php8.4 occ app:getpath activity
```

If an app should only be available to certain groups:

```bash
sudo -u www-data php8.4 occ app:enable activity --groups editors
```

## Updating

```bash
# Which apps have an update? (minor and major listed separately)
sudo -u www-data php8.4 occ market:upgrade --list

# update one app
sudo -u www-data php8.4 occ market:upgrade activity

# all apps with an available update
sudo -u www-data php8.4 occ market:upgrade --all

# allow major updates as well
sudo -u www-data php8.4 occ market:upgrade --all --major

# from a package on the server
sudo -u www-data php8.4 occ market:upgrade --local /path/activity-2.8.1.tar.gz
```

Without `--major`, the command stays within the same first digit of the version
number. If only a major update exists and `--major` is set, it is used; if there
is no major update, the command falls back to the minor one.

Going back to an older version is not possible: unless a target version is
requested explicitly, the Market only accepts versions higher than the
installed one and otherwise reports "No newer version available for …".

A background job of the Market checks every 15 minutes whether the catalog has
changed, then checks the installed apps and notifies the administrators about
new versions. Without cron, these notifications do not arrive, see
[Background jobs (cron)](../administration/background-jobs.en.md).

## Removing

Two different steps that are often confused:

```bash
# disable the app - code and data stay, you can go back at any time
sudo -u www-data php8.4 occ app:disable activity

# remove the app completely - the app directory is deleted
sudo -u www-data php8.4 occ market:uninstall activity
```

Apps that ship with the server cannot be removed; the attempt ends with
"Shipped apps cannot be uninstalled". For them, `app:disable` is the only way.
The Market app also cannot remove itself and answers with the message "Market
app can not uninstall itself."

## Plugins during a server update {#plugins-beim-serverupdate}

During a server update, the risk is not the core but the plugins: an app that
no longer fits the new server version stops the update. That is why
`occ upgrade` first runs the step *Upgrade app code from the marketplace*. It
sorts all installed apps into three groups (compatible, incompatible, missing:
directory gone, database entry still there) and then tries to bring them to a
matching version through the Marketplace, in the order incompatible, missing,
compatible.

What happens next depends on the result:

* If an **incompatible or missing** app is left over, the update stops
  ("Upgrade is not possible"). Before that, the output lists every affected app
  with the matching `occ app:disable` command. Work through the list and run
  `occ upgrade` again.
* If a **compatible** app could not be updated, the update continues; the
  output says "App was not updated: …".

On a minor server update, the server does not move apps to a new major version
on its own. If you want that:

```bash
sudo -u www-data php8.4 occ upgrade --major
```

Two things that are easy to miss during an update:

* `apps-external/` is part of the code tree, not of the data directory. A backup
  of the data directory therefore does **not** contain the plugins you
  installed, see [Moving to another server](../administration/migration.en.md).
* If the directory of an app that is already loaded is replaced with a newer
  version while the server is running, `occ` itself can no longer start. Turn
  on maintenance mode **before** you swap the directory, see
  [Backups and updates](../administration/backups-updates.en.md).

## Settings in config.php

| Key | Default | Meaning |
| --- | --- | --- |
| `appstoreurl` | `https://marketplace.owncloud.online` | Address of the Marketplace. The value `local` or a `file://` address switches to a catalog that works without internet access |
| `apps_paths` | not set | List of app directories. The first entry with `'writable' => true` receives all new installations. Without the key, this is `apps/` |
| `has_internet_connection` | `true` | With `false`, the Market refuses all access ("The Internet connection is disabled."), and a server update disables the Market app |
| `upgrade.automatic-app-update` | `true` | With `false`, `occ upgrade` does not contact the Marketplace. Apps stay as they are; you install updates by hand afterwards |
| `operation.mode` | `single-instance` | Any other value prevents installing apps through the web interface and through `occ` |
| `appstoreenabled` | not set | Only has an effect when updating from a version up to and including 10.0.0: if the key is `false` there, the Market app is disabled. For updates within 11.x it has no effect; `upgrade.automatic-app-update` is responsible for that |
| `marketplace.key` | not set | Support contract key (API key). If it is set here, it can no longer be changed in the Market |

Set and check them like any other system key:

```bash
sudo -u www-data php8.4 occ config:system:set appstoreurl \
  --value https://market.example.com
sudo -u www-data php8.4 occ config:system:get appstoreurl
```

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| The Market shows "Installing and updating Apps is not supported!" with the addition "This is a clustered setup or the web server has no permissions to write to the apps folder." | No app directory is writable, or `operation.mode` is not `single-instance` | Add an entry with `'writable' => true` to `apps_paths`; give the directory to the web server user; check `operation.mode` |
| `occ market:install` stops with "Installing apps is not supported because the app folder is not writable." | Same cause | Same fix |
| "Unknown app (%s)" | The ID is not in the catalog of the configured Marketplace | Check the ID with `occ market:list`, check `appstoreurl` |
| "No compatible version for %s" | No version of the app fits the running server version | Check the server version with `occ status`. Installing the package by hand does not help: the app would stop the next `occ upgrade` |
| The Market reports an update, `market:upgrade` does nothing | It is a major update; without `--major` it is skipped | `occ market:upgrade <app_id> --major` |
| A new version does not show up in the Market | The catalog server offers no check for changes; the catalog then stays cached for up to 30 minutes | In the Market, choose *Settings → Clear cache* and reload the page |
| The details page of an app shows *Request a support contract* instead of *Install* | The app comes with a support contract, and no valid contract is entered for this system | Enter the key, see [Market: support contract](apps/market.en.md#api-schluessel) |
| "The Internet connection is disabled." | `has_internet_connection` is `false` | Change the key, or switch to a local catalog with `appstoreurl` and install packages with `--local` |
| "Shipped apps cannot be uninstalled" | The app ships with the server | `occ app:disable <app_id>` instead of `market:uninstall` |
| "Market app can not uninstall itself." | The Market app is supposed to remove itself | Not possible; only `occ app:disable market` |
| `occ upgrade` stops with "Upgrade is not possible" | Incompatible or missing apps that the Marketplace could not fix | Run the `occ app:disable` commands from the output, then run `occ upgrade` again |
| During the update: "Market app is unavailable for updating of apps." | The Market app is disabled | `occ app:enable market`, then `occ market:upgrade --all` |
| After the update, an app is missing from the list | It was disabled as incompatible | `occ app:list --disabled` shows it with its version; enable it again after updating the app |
| No notification about new app versions | The check runs as a background job | Check cron, see [Background jobs (cron)](../administration/background-jobs.en.md) |
| Every `occ` call fails with `OC\NeedsUpdateException` after an app directory was replaced | The app is loaded at the start of every call | Turn on maintenance mode, see [Backups and updates](../administration/backups-updates.en.md) |

If the cause is still unclear, check the server log, see
[Server log and error messages](../administration/logging.en.md).

## Reporting a problem

Report problems with the server itself or with the Market app at
<https://github.com/BWTECH-github/owncloud.online/issues>. For all other
plugins, especially apps with a support contract, contact BW-Tech GmbH support
(<https://bw.tech>). If the repository of a plugin is public, the `<bugs>` field
of its `appinfo/info.xml` also names the address for bug reports.

A useful report contains:

```bash
# server version
sudo -u www-data php8.4 occ status

# version and state of the affected app
sudo -u www-data php8.4 occ app:list

# system configuration; sensitive values are replaced with a placeholder
# (only --private would show them in plain text)
sudo -u www-data php8.4 occ config:list system
```

Add the server log entries from the time of the error
([Server log and error messages](../administration/logging.en.md)) and the
steps that reproduce the problem.

If you suspect a bug in the code of an app, the server's code check also gives
hints; it reports the use of internal or deprecated interfaces:

```bash
sudo -u www-data php8.4 occ app:check-code activity
```
