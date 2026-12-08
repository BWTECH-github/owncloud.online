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
| `/var/www/owncloud.online` | application code |
| `/var/owncloud-online-data` | user data |
| `/var/log/apache2` | Apache logs |
| `/var/log/php8.4-fpm.log` | PHP-FPM log |
| `config/config.php` | system configuration |

## The admin interface {#verwaltungsoberflaeche}

Open it with *Settings* in the account menu at the bottom of the sidebar (your
name with the gear icon). The left column
separates personal settings from the admin settings. Everything under *Admin*
applies to the whole instance.

## Apps and the Market {#apps-und-markt}

Under *Installed Apps*, the Market lists everything installed on this
instance, with version, author, status, and whether the app is compatible with
the server version. *Updates* lists the apps that have a newer version in the
catalog.

If it says there that installing and updating is not supported, the web
server lacks write permission on the `apps` directory. In that case, `occ` or
the app package is the right way.
