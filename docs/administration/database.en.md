# Database

owncloud.online runs with MariaDB/MySQL, PostgreSQL, or SQLite. For
production, **MariaDB** is the tested default. SQLite is only suitable for
local tests and breaks down under several simultaneous accesses.

## Recommended settings (MariaDB/MySQL) {#empfohlene-einstellungen}

The database must use `utf8mb4`. Otherwise, file names with emoji or rare
characters fail:

```sql
CREATE DATABASE owncloud_online
  CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
```

The matching entries in `config.php`:

```php
'dbtype' => 'mysql',
'mysql.utf8mb4' => true,
```

To check whether an existing instance has already been converted (expected
output: `true`):

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ config:system:get mysql.utf8mb4
```

`db:convert-mysql-charset` does the conversion: it checks whether the database
server supports `utf8mb4`, sets `mysql.utf8mb4` in `config.php`, and converts
all tables. Create a backup first and turn on maintenance mode:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ maintenance:mode --on
sudo -u www-data php8.4 /var/www/owncloud.online/occ db:convert-mysql-charset
sudo -u www-data php8.4 /var/www/owncloud.online/occ maintenance:mode --off
```

## Switching from SQLite to MariaDB {#sqlite-zu-mariadb}

This version has no in-place conversion. The former command
`db:convert-type` has been removed (changelog: "This experimental command is
untested and unsupported and therefore removed."). Plan for MariaDB when you
install.

For an existing SQLite instance, the only way is a fresh installation with
MariaDB and a new scan of the files. Everything that exists only in the
database is lost in the process, such as shares, comments, tags, and app
settings.
[Moving to another server](migration.en.md#sonderfall-wechsel-des-datenbanktyps)
describes the procedure and the full list.

## Maintenance {#wartung}

The server creates indices and columns through migrations; there is no
separate command for adding missing indices.

```bash
# view the migration status
sudo -u www-data php8.4 /var/www/owncloud.online/occ migrations:status core

# run pending migrations
sudo -u www-data php8.4 /var/www/owncloud.online/occ migrations:migrate core

# run a single migration
sudo -u www-data php8.4 /var/www/owncloud.online/occ migrations:execute core <version>
```

!!! warning "Migrations after every update"
    After a code update, `occ upgrade` must run. If the migrations are
    missing, the code expects columns that do not exist in the database yet,
    and the instance answers with error 500 in some places. See
    [Server log and error messages](logging.en.md).

## Backup and restore {#backup-und-wiederherstellung}

```bash
# backup
mysqldump --single-transaction -u root -p owncloud_online > /root/oco-db-$(date +%F).sql

# restore (put the instance into maintenance mode first)
mysql -u root -p owncloud_online < /root/oco-db-2026-08-06.sql
```

The database backup and the data backup must always come from the same point
in time. Otherwise, metadata points to files that do not exist (anymore). The
complete procedure is under [Backups and updates](backups-updates.en.md).

## Common problems {#haeufige-probleme}

| Symptom | Cause and fix |
| --- | --- |
| "Error 500" after an update | migrations are missing → `occ upgrade` |
| File names with emoji fail | database not on `utf8mb4` → `db:convert-mysql-charset` |
| Very slow file lists | indices are missing because migrations did not run → `occ migrations:status core`, then `occ migrations:migrate core` |
| "Database is locked" | SQLite in multi-user operation → reinstall with MariaDB, see above |
| Connection drops under load | match the database's `max_connections` and the PHP-FPM pool size, see [Performance](performance.en.md) |
