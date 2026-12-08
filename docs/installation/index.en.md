# Installation

owncloud.online can be installed in three ways:

| Option | Audience | Package |
| --- | --- | --- |
| [Fresh Linux server](linux-server.en.md) | VPS, VM, root server | server bundle `.tar.gz` |
| [Web hosting](webhosting.en.md) | users without root, SSH, or Composer | web hosting ZIP |
| [Local development](local-wsl.en.md) | Windows with WSL2 | Git checkout or local release build |

## Recommended option for production {#produktion}

For production installations, an empty Linux server with Ubuntu 24.04 LTS or
Debian 12 is the best foundation. There, PHP 8.4, MariaDB, Apache/nginx, cron,
Redis/APCu, and HTTPS can be set up properly.

## Minimum requirements {#voraussetzungen}

| Component | Recommendation |
| --- | --- |
| PHP | 8.4 |
| Database | MariaDB or MySQL |
| Web server | Apache with PHP-FPM or nginx with PHP-FPM |
| Storage | SSD, data directory outside the web root |
| Cron | system cron |
| HTTPS | required for production use |
| Cache | APCu locally, Redis for file locking |

## Check after every installation {#funktionstest}

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ status
sudo -u www-data php8.4 /var/www/owncloud.online/occ app:list
sudo -u www-data php8.4 /var/www/owncloud.online/occ maintenance:repair
```

In the browser, `/status.php` must report owncloud.online:

```json
{
  "installed": true,
  "maintenance": false,
  "version": "11.1.1",
  "versionstring": "11.1.1",
  "productname": "owncloud.online",
  "product": "owncloud.online"
}
```
