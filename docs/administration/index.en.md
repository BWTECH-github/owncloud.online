# Administration

Administration covers system health, apps, cron, caching, the database,
security, backups, and updates.

## Daily checks {#taegliche-checks}

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ status
sudo -u www-data php8.4 /var/www/owncloud.online/occ app:list
sudo -u www-data php8.4 /var/www/owncloud.online/occ background:queue:status
```

## Important paths {#pfade}

| Path | Purpose |
| --- | --- |
| `/var/www/owncloud.online` | Application code |
| `/var/oco-data` | Data directory with the user data |
| `/var/log/apache2` | Apache web server logs |
| `/var/log/php8.4-fpm.log` | PHP-FPM log |
| `config/config.php` | System configuration |

These paths are examples and match the
[installation guide](../installation/linux-server.en.md). The data directory
of your instance is set in `config/config.php` under `datadirectory`:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ config:system:get datadirectory
```

## The admin interface {#verwaltungsoberflaeche}

![Settings, Admin → General: the sections under Personal and Admin on the left, the Version and Email server cards on the right](../assets/screenshots/en/admin-general.png)

Open it with *Settings* in the account menu at the bottom of the sidebar (your
name with the gear icon). The left column separates personal settings
(*Personal*) from the admin settings (*Admin*). Everything under *Admin*
applies to the whole instance. Each section shows its settings as cards. The
column leaves out sections that have nothing to set for your account.

The admin settings start with *Users*, *Apps*, and *Market*. *Users* opens the
user management, which is also in the account menu. Group administrators see
only this entry under *Admin*.

Under *Admin → Apps* you enable and disable installed apps. Some apps can be
limited to specific groups with *Enable only for specific groups*.

## Apps and the Market {#apps-und-markt}

![Market, Discover view with app cards, with Installed Apps, App Bundles, Updates, and the categories on the left](../assets/screenshots/en/market.png)

Administrators open the Market in the sidebar under *Menu* → *Market* or in
the settings under *Admin → Market*. Under *Installed Apps*, it lists
everything installed on this instance, with version, author, status, and
whether the app is compatible with the server version. *Updates* lists the
apps that have a newer version in the catalog.

If the Market shows "Installing and updating Apps is not supported!", the
server cannot install apps on its own. Either the web server cannot write to the
directory marked `writable` in `apps_paths` (usually `apps-external`), or
`operation.mode` is set to `clustered-instance`. `occ market:install` fails in
that case as well. Copy the app package to the server by hand instead and
enable it with `occ app:enable`, see
[Managing apps](apps-market.en.md#schreibrechte-auf-das-app-verzeichnis).
