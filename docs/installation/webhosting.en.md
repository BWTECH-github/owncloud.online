# Installing on web hosting without root access

This page describes how to install owncloud.online in an ordinary web hosting
package: you have a control panel, a file manager or FTP access, and a
database administration tool, but no root access, no SSH session, and no way
to run Composer, npm, or `occ`.

The way there is the finished release archive: download it, verify the
checksum, upload it, unpack it, create the database in the control panel, and
complete the setup in the browser. Nothing needs to be built.

Two things up front that set this option apart from a server of your own:

* Without a command line, `occ` is not available. Some maintenance and repair
  tasks cannot be carried out, see
  [What works differently without SSH](#was-ohne-ssh-anders-lauft).
* You cannot configure PHP yourself. Everything owncloud.online needs in terms
  of PHP settings must be offered by your hosting provider, see
  [PHP settings](#php-einstellungen-die-der-hoster-bereitstellen-muss).

## Is the hosting package good enough? {#voraussetzungen}

Check these points **before** you upload 64 MB. Each line is a condition that
would otherwise make the installation fail later.

| Requirement | Why | How to tell |
| --- | --- | --- |
| PHP **8.4.0** or later | `lib/versioncheck.php` aborts beforehand with "This version of owncloud.online requires at least PHP 8.4.0" | PHP selection in the control panel |
| Linux server | the same check rejects Windows hosting with "owncloud.online does not support Microsoft Windows." | information from the hosting provider |
| MySQL or MariaDB | the setup only offers MySQL/MariaDB if the PDO driver `mysql` is loaded | database administration in the control panel |
| PHP extensions (list below) | if one is missing, the server reports "PHP module %s not installed." and does not start | `phpinfo()` or the hosting provider's PHP overview |
| A writable directory outside the web root | the data directory does not belong in the web root | file manager: is there anything next to `htdocs`/`public_html`? |
| `.htaccess` with `AllowOverride` in effect | protects the data directory and `config/` in case both end up in the web root after all | self-test after the setup, see below |
| ZIP files can be unpacked in the file manager | uploading individual files over FTP takes hours | "Extract" function in the file manager |
| Cron through the control panel | without cron, background jobs never run | "Cron jobs" menu item in the control panel |

The server checks these PHP extensions at startup (`OC_Util::checkServer()`).
If one of them is missing, no page is displayed:

```text
zip, dom, XMLWriter, XMLReader, intl, libxml, mbstring, ctype, JSON,
GD, zlib, iconv, SimpleXML, hash, cURL, PDO
```

### Signs that a package is definitely too small {#grenzen}

| Limit | Source | Consequence |
| --- | --- | --- |
| more than **50 accounts** | `lib/base.php`, `printUpgradePage()` | The update wizard in the browser refuses to work (HTTP 503) and asks for `occ upgrade`. Without a command line, the instance can then no longer be updated |
| app `user_ldap` or `user_shibboleth` installed | same | the same refusal, regardless of the number of accounts |
| no Redis, no APCu | `settings/Panels/Admin/SecurityWarning.php` (file locking), `core/js/setupchecks.js` (message) | File locking runs through the database, and the admin page also reports "No memory cache has been configured." |
| SQLite instead of MySQL | `core/templates/installation.php` | The setup shows a "Performance warning"; it explicitly advises against using it with the desktop client |
| low time limit for PHP | – | Large uploads and the update run in the browser stop halfway |

If one of the first two points applies, or will foreseeably apply, plan for a
server with command line access from the start, see
[Empty Linux server](linux-server.en.md).

## 1. Download the release {#herunterladen}

All versions are at
<https://github.com/BWTECH-github/owncloud.online/releases>. The current
version is **11.1.1**. A release contains:

| File | Contents |
| --- | --- |
| `owncloud-online-11.1.1.zip` | complete installation, about 70 MB. **This is the file you need** |
| `owncloud-online-11.1.1.tar.gz` | the same contents as a tar archive, about 62 MB |
| `SHA256SUMS.txt` | checksums of the archives |
| `sbom-owncloud-online-11.1.1.cdx.json` | bill of materials of the included components (CycloneDX) |
| `release-manifest.json` | version, commit, and PHP version of the build |
| `removed-release-files.txt` | list of the development files removed during the build |

Both archives contain a single directory `owncloud/`. It holds the server, the
bundled apps under `apps/`, the Market app under `apps-external/market`, and
`config/` with the two sample files `config.sample.php` and
`config.apps.sample.php`. A finished `config/config.php` is **not** included.
The setup writes it.

## 2. Verify the checksum {#pruefsumme}

Verify the checksum on your own computer before you upload. On Linux and
macOS:

```bash
sha256sum owncloud-online-11.1.1.zip
grep 'owncloud-online-11.1.1.zip' SHA256SUMS.txt
```

Both lines must show the same value. On Windows,
`certutil -hashfile owncloud-online-11.1.1.zip SHA256` returns the same
checksum.

If the value differs, the download is incomplete or has been modified.
Download it again, and do not upload it.

## 3. Upload and unpack {#hochladen}

1. Upload **the ZIP file** to your web space, not the unpacked files. The
   installation consists of several tens of thousands of individual files.
   Uploading them over FTP takes hours and regularly breaks off.
2. Unpack the archive in your hosting provider's file manager.
3. Move the **contents** of `owncloud/` into the directory that your domain
   serves, or point the domain directly to `owncloud/`.
4. Check that the files whose names start with a dot came along: `.htaccess`
   and `.user.ini` must be in the root directory of the installation. Many file
   managers hide them; there is usually a setting such as "show hidden
   files".

Without `.htaccess`, the protection rules for `config/` and `lib/` and the
error pages are missing. Without `.user.ini`, your hosting provider's PHP
defaults apply instead of the values that owncloud.online brings along.

Delete the ZIP file from your web space after unpacking it.

## 4. Create the database in the control panel {#datenbank}

In the control panel, create an empty database and a database user. Write down
four values. The setup asks for exactly these:

| Value | Note |
| --- | --- |
| Database name | often with a fixed prefix, for example `d0123456_owncloud` |
| Database user | often cannot be chosen freely |
| Database password | assigned by the control panel or set by you |
| Database host | with many hosting providers **not** `localhost`, but a name of its own such as `db1234.hoster.example` |

If the port differs from the default, append it to the host with a colon
(`db1234.hoster.example:3307`). The setup form points this out explicitly.

The database must be empty. A database that already contains tables of another
application leads to errors when the schema is created.

## 5. Choose the data directory {#datenverzeichnis}

The data directory contains all uploaded files and the server log. Create it
**outside** the web root, for example:

```text
/home/customernumber/owncloud-data
```

The path must be absolute. A relative path is rejected with "Your Data
directory must be an absolute path". The file manager or your FTP access shows
you the absolute path.

If a directory outside the web root is not possible, `data/` stays inside the
installation. Its protection then depends on the `.htaccess` file alone: during
the setup and on every update, the server creates a `data/.htaccess` with
`Require all denied`. If `.htaccess` files have no effect with your hosting
provider, your files can be downloaded by anyone. The self-test for this is in
[Check after the setup](#nach-der-einrichtung-prufen). If it fails, the
package is not suitable for owncloud.online.

## 6. Setup in the browser {#einrichtung}

Open your domain. The setup form appears:

| Field | Entry |
| --- | --- |
| **Create an admin account**: username, password | your future administrator account. A password of your own, randomly generated; a password printed in a guide is no password |
| **Storage & database → Data folder** | the absolute path from step 5 |
| **Configure the database** | select `MySQL/MariaDB` |
| Database user, database password, database name, database host | the four values from step 4 |

The *Storage & database* section is collapsed at first. *Finish setup* starts
the process. Depending on the hosting provider, it takes one to two minutes
and must not be interrupted.

During this, the setup writes `config/config.php` and sets, among others:

| Key | Value |
| --- | --- |
| `datadirectory` | your path from step 5 |
| `dbtype`, `dbname`, `dbuser`, `dbpassword`, `dbhost` | your database details |
| `trusted_domains` | the host name under which you opened the form |
| `overwrite.cli.url` | the same address, including protocol and subdirectory |
| `passwordsalt`, `secret` | randomly generated |
| `apps_paths` | `apps/` (not writable) and `apps-external/` (writable) |

For this to work, `config/` must be writable for PHP. Otherwise, the setup
aborts with "Cannot write into "config" directory".

![owncloud.online login page](../assets/screenshots/owncloud-online-login.png)

## Check after the setup {#nach-der-einrichtung-prufen}

Open `https://your-domain.example/status.php`. The answer is a JSON object
that contains these fields, among others:

```json
{
  "installed": true,
  "maintenance": false,
  "needsDbUpgrade": false,
  "version": "11.1.1",
  "versionstring": "11.1.1",
  "productname": "owncloud.online",
  "product": "owncloud.online"
}
```

If `installed` is `false`, the setup did not complete. If `needsDbUpgrade` is
`true`, an update run is still pending.

Then log in and open *Settings → Admin → General*. This page runs several
self-tests when it is opened. If it shows

> Your data directory and your files are probably accessible from the
> Internet. The .htaccess file is not working.

then `.htaccess` has no effect. Move the data directory out of the web root,
or change your hosting provider. This warning must not be left standing. Other
messages on the same page concern a missing internet connection of the
server, a missing memory cache, and a broken WebDAV interface. What is behind
them is explained under
[Security and setup warnings](../administration/security-hardening.en.md).

## Set up cron {#cron}

Without background jobs, the trash bin and old file versions are never
emptied, shares do not expire, and no notification emails go out. Which tasks
these are in detail is listed under
[Background jobs (cron)](../administration/background-jobs.en.md).

The operating mode is under *Settings → Admin → General* in the **Cron**
section. You can choose between AJAX, Webcron, and Cron. Which one you need
depends on what your hosting provider offers.

### Case A: the hosting provider can only call URLs {#fall-a}

This is the most common case. In the hosting provider's cron menu, enter this
address:

```text
https://your-domain.example/cron.php
```

Set the mode in owncloud.online to **Webcron**. This is mandatory: if the mode
is set to *Cron*, a call over HTTP only answers "Background jobs are using
system cron!" and does nothing.

A call over HTTP processes exactly **one** job
(`core/Controller/CronController.php`). Therefore, choose a short interval,
five minutes if your hosting provider allows it. With a 15-minute interval, a
queue that has built up once is worked off only very slowly.

### Case B: the hosting provider can run PHP files {#fall-b}

Some packages offer a cron job that runs a PHP file with the command line PHP,
without you having SSH. Enter the `cron.php` of your installation there, with
an interval of 15 minutes. This way processes as many jobs per run as fit into
14 minutes and is therefore clearly better than calling the URL.

Two peculiarities: on the command line, `cron.php` internally calls `occ`
through the PHP function `system()`. If your hosting provider blocks this
function, nothing happens. And the first successful run switches the mode to
**Cron** on its own. If you later go back to calling the URL, you have to set
the mode back to *Webcron* by hand.

### Whether it runs {#cron-pruefen}

The same **Cron** section shows "Last cron job execution: …". If it says
"Cron was not executed yet!" or the time is more than an hour ago, the display
turns red.

## What works differently without SSH {#was-ohne-ssh-anders-lauft}

The other pages of this documentation write maintenance commands in the form
`sudo -u www-data php8.4 occ …` (see
[occ command line](../administration/occ-reference.en.md)). That requires a
Linux server of your own. On web hosting, there is neither `sudo` nor the user
`www-data`, and as a rule no command line at all. This rules out a number of
tasks:

| Task | Command | Substitute on web hosting |
| --- | --- | --- |
| Query the state of the instance | `sudo -u www-data php8.4 occ status` | `status.php` in the browser |
| Run an update | `sudo -u www-data php8.4 occ upgrade` | update wizard in the browser, up to 50 accounts |
| Switch maintenance mode | `sudo -u www-data php8.4 occ maintenance:mode --on` | `'maintenance' => true` by hand in `config/config.php` |
| Change settings | `sudo -u www-data php8.4 occ config:system:set …` | entry by hand in `config/config.php` |
| Enable apps | `sudo -u www-data php8.4 occ app:enable <app_id>` | *Settings → Admin → Apps* |
| Install apps | `sudo -u www-data php8.4 occ market:install <app_id>` | Market in the web interface |
| Rescan the files | `sudo -u www-data php8.4 occ files:scan --all` | **no substitute** |
| Transfer the files of an account | `sudo -u www-data php8.4 occ files:transfer-ownership …` | **no substitute** |
| Empty the trash bin early | `sudo -u www-data php8.4 occ trashbin:expire` | **no substitute**, the cron run takes care of it |
| Run repair steps | `sudo -u www-data php8.4 occ maintenance:repair` | **no substitute** |

Two more differences:

* **Addresses with `index.php`.** The rules that remove `index.php` from the
  addresses are only created from the key `htaccess.RewriteBase` during the
  setup and during updates. Triggering this afterwards would only be possible
  with `sudo -u www-data php8.4 occ maintenance:update:htaccess`. Therefore,
  leave the key untouched.
* **Sending email.** The default `mail_smtpmode => 'php'` calls a local
  `sendmail`, which usually does not exist on web hosting. Enter your hosting
  provider's SMTP access under *Settings → Admin → General → Email server*,
  see [Sending email](../administration/email.en.md).

What you enter by hand in `config/config.php` instead is described in
[Configuration (config.php)](../administration/config-reference.en.md). Only
edit the file while operation is paused, and make a copy beforehand. A syntax
error in it makes the instance unreachable.

## PHP settings that the hosting provider must provide {#php-einstellungen-die-der-hoster-bereitstellen-muss}

owncloud.online ships a `.user.ini`. If your hosting provider evaluates this
file, which is the rule with PHP as FPM or CGI, the most important values are
already set by it:

```text
upload_max_filesize=513M
post_max_size=513M
memory_limit=512M
default_charset='UTF-8'
output_buffering=0
```

Otherwise, set the same values in the PHP menu of the control panel. The rules
in detail:

| Setting | Value | Why |
| --- | --- | --- |
| `memory_limit` | at least 512M | previews and the update run need the memory |
| `upload_max_filesize` | as high as the largest file | the **smaller** of the two values `upload_max_filesize` and `post_max_size` counts (`OC_Helper::uploadLimit()`) |
| `post_max_size` | the same value | same |
| `max_execution_time` | generous | otherwise, uploads and the update run in the browser are cut off |
| `default_charset` | `UTF-8` | the server reports a different value as "PHP setting "default_charset" is not set to "UTF-8"." and does not start |
| `output_buffering` | `0` | this is what the bundled `.user.ini` sets: the server streams files, and buffering would keep each file completely in memory |
| `mbstring.func_overload` | `0` | any other value is reported as an error |
| OPcache with comments | `opcache.save_comments=1` | if doc blocks are stripped, the server reports "PHP is apparently set up to strip inline doc blocks" and several apps can no longer be reached |
| `open_basedir` | must include the data directory | otherwise "Cannot create "data" directory" |

The `.htaccess` **cannot** set these values on PHP 8.4: its `php_value` lines
are in blocks for `mod_php5` and `mod_php7` and only take effect if PHP runs as
an Apache module of those generations.

## Installing more apps {#apps}

The release contains the server, the bundled apps under `apps/`, and the
Market app under `apps-external/market`. Everything else, such as Activity,
Gallery, Text Editor, guest accounts, or custom groups, comes from the Market.

For administrator accounts, the sidebar shows the entry **Market** under
**Menu**. That is where you search for and install apps. Two requirements:

* The server must be allowed to reach `https://marketplace.owncloud.online`. If
  your hosting provider blocks outgoing connections, the catalog stays empty.
* `apps-external/` must be writable for PHP. If it is not, the installation
  aborts with "Installing apps is not supported because the app folder is not
  writable."

If the Market cannot be used, it also works by hand: get the app package as a
`.tar.gz`, unpack it locally, upload the directory it contains to
`apps-external/`, and enable the app under *Settings → Admin → Apps*. The
directory name must match the `<id>` from `appinfo/info.xml`. Details in
[Managing apps](../administration/apps-market.en.md).

## Updating without SSH {#aktualisieren}

1. Create a backup: export the database through the control panel, download
   `config/` and the data directory.
2. Turn on maintenance mode by adding `'maintenance' => true,` to
   `config/config.php`.
3. Download the new release, verify the checksum, upload it, and unpack it.
4. Replace all directories from the archive (`apps/`, `core/`, `lib/`, `ocs/`,
   `ocs-provider/`, `ocm-provider/`, `resources/`, `settings/`, and
   `apps-external/market`) as well as the files in the root directory with the
   new ones. `config/`, the data directory, and apps you installed yourself in
   `apps-external/` remain untouched.
5. Turn maintenance mode off again.
6. Open your domain in the browser. A message appears saying that
   owncloud.online will be updated to the new version, with the button
   *Start update*.

The wizard refuses to work with more than 50 accounts or with the app
`user_ldap` installed. In that case, only `sudo -u www-data php8.4 occ upgrade`
gets you further, which is ruled out without a command line. For the rest of
the procedure, see [Backups and updates](../administration/backups-updates.en.md).

## Troubleshooting {#fehlersuche}

| Symptom | Cause | Fix |
| --- | --- | --- |
| "This version of owncloud.online requires at least PHP 8.4.0" | the hosting provider's PHP version is too old, or the selection only applies to another folder | select PHP 8.4 for this directory in the control panel |
| "PHP module %s not installed." | an extension is missing | enable the extension in the PHP menu; if that is not possible, the package is not good enough |
| "Cannot write into "config" directory" | `config/` belongs to a different user than the one PHP runs as | set the permissions to your own user in the file manager |
| "Cannot create "data" directory" | wrong path, not writable, or blocked by `open_basedir` | check the absolute path; put the data directory into an area allowed by `open_basedir` |
| "Your Data directory is readable by other users" | the server sets `0770` itself, but the file system does not apply it | set the permissions to `0770` in the file manager |
| "Your Data directory is invalid" | the marker file `.ocdata` is missing, typically after moving the directory by hand | create an empty file `.ocdata` in the data directory |
| "You are accessing the server through an untrusted domain." | access through an address that is not in `trusted_domains`, such as the hosting provider's preview address | add the address to `trusted_domains` in `config/config.php` |
| "Your data directory and your files are probably accessible from the Internet." | `.htaccess` files are not evaluated | move the data directory out of the web root; if that is not possible, the package is not suitable |
| White page, HTTP 500, no message | PHP error without output | read the log at `<datadirectory>/owncloud.log`, see [Server log](../administration/logging.en.md) |
| "Cron was not executed yet!" does not go away | cron entry missing, or the mode does not match the way it is called | when calling the URL, set the mode to **Webcron**; with *Cron*, the HTTP call does nothing |
| The queue does not get shorter | calling the URL only processes one job per call | shorten the interval or switch to case B (PHP cron job) |
| Uploads of large files stop | `upload_max_filesize` or `post_max_size` too small; the smaller value counts | set both values to the same amount and raise `max_execution_time` |
| The Market stays empty | no outgoing connection to the catalog | ask your hosting provider whether outgoing HTTPS is allowed |
| An app cannot be installed: "app folder is not writable" | `apps-external/` is not writable | set the permissions in the file manager, otherwise upload apps by hand |
| The update in the browser ends with HTTP 503 and a reference to `occ upgrade` | more than 50 accounts, or `user_ldap` installed | move to a server with command line access |
| `.htaccess` or `.user.ini` missing after the update | the file manager did not copy the files whose names start with a dot | show hidden files and add both files |

If you cannot find the cause, it is almost always in the log:
`<datadirectory>/owncloud.log`, one line per event. The request ID from the
error screen leads to the matching entry.
