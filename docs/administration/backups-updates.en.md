# Backups and updates

Create a backup before every update of the core or of a plugin.

## Backup {#backup}

```bash
systemctl stop apache2
systemctl stop php8.4-fpm

tar -czf /root/owncloud-online-code-$(date +%F).tar.gz /var/www/owncloud.online
tar -czf /root/owncloud-online-data-$(date +%F).tar.gz /var/owncloud-online-data
mysqldump -u root -p owncloud_online > /root/owncloud-online-db-$(date +%F).sql

systemctl start php8.4-fpm
systemctl start apache2
```

## Update procedure {#update}

Download and verify the new release as described in
[Installing on a Linux server](../installation/linux-server.en.md#herunterladen),
and replace the program directory with it. Keep `config/config.php` and the
apps under `apps-external/`.

Afterwards:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ upgrade
sudo -u www-data php8.4 /var/www/owncloud.online/occ maintenance:repair
sudo -u www-data php8.4 /var/www/owncloud.online/occ app:list
```

### Updating from 11.0 to 11.1: apps from the Marketplace {#update-11-0-auf-11-1}

The apps from the Marketplace have separate versions for each line, for
example activity 2.8 for 11.0 and 3.0 for 11.1. When moving to 11.1,
`occ upgrade` fetches the 11.1 versions along with it if the server can reach
the Marketplace and `upgrade.automatic-app-update` is not set to `false`. This
applies from 11.1.2 onward; 11.1.1 still left the apps at their 11.0 version.
Instances that came from 11.0 with 11.1.1 get the 11.1 versions with the
update to 11.1.2. Afterwards, check whether any app still offers an update:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ market:upgrade --list
```

If anything is still listed there, install the updates:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ market:upgrade --all --major
```

Without access to the Marketplace, install the packages by hand, see
[Managing apps](apps-market.en.md).

### Maintenance mode before replacing theme apps {#theme-apps}

Up to owncloud.online 11.0.11, the core loaded apps of type `theme` (such as
`theme-owncloudonline`), `session`, and `license` at the start of every
request, including the start of `occ` itself. If such an app directory was
replaced with a version that changed the major or minor version (for example
1.2.x to 3.0.0), **every** `occ` call failed with `OC\NeedsUpdateException`,
including the `occ upgrade` that is supposed to fix the situation:

```text
An unhandled exception has been thrown:
OC\NeedsUpdateException in lib/private/legacy/app.php:194
```

Since 11.0.12, the core loads these apps only once no update is pending, and
`occ upgrade` runs through. Patch versions were never affected.

Regardless of the version, for automated rollouts: turn on maintenance mode
**before** you replace an app directory. In maintenance mode,
`OC_App::loadApps()` skips loading apps, so `occ` starts on older versions as
well:

```bash
sudo -u www-data php8.4 occ maintenance:mode --on
# only now copy in the new app directory
sudo -u www-data php8.4 occ upgrade
sudo -u www-data php8.4 occ maintenance:mode --off
```

If `occ` is already blocked because the directory has been replaced, set the
value directly in `config/config.php`:

```php
'maintenance' => true,
```

If an app update stops because the database reports a **newer** version than
the deployed code, a wrong or older package was shipped. The message names
both versions; the version recorded in the database stays unchanged. Deliver
the correct package and update again.

## Rollback {#rollback}

1. Turn on maintenance mode.
2. Restore the code backup.
3. Restore the database dump.
4. Restore the data directory.
5. Run `occ maintenance:repair`.
6. Turn off maintenance mode.

```bash
sudo -u www-data php8.4 occ maintenance:mode --on
sudo -u www-data php8.4 occ maintenance:mode --off
```
