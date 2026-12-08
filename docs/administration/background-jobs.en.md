# Background jobs (cron)

owncloud.online does cleanup and maintenance work in background jobs: it
empties the trash bin and old file versions, lets shares expire, generates
previews, sends notifications and activity emails, and updates folders with
external storage. If their execution is not set up correctly, these tasks
never run. At first, the instance seems normal, but it grows without limit and
sends no email.

## Execution modes {#ausfuehrungsarten}

| Mode | Trigger | Assessment |
| --- | --- | --- |
| **Cron** | the system cron calls `cron.php` | **recommended**, the only reliable option |
| AJAX | every page view of a logged-in user | jobs are left undone as long as nobody is logged in |
| Webcron | an external service calls `cron.php` over HTTP | only if no system cron is possible |

## Setting up the system cron {#system-cron}

```bash
sudo crontab -u www-data -e
```

Entry (every 15 minutes; shorter intervals bring no benefit, longer ones leave
tasks undone):

```
*/15  *  *  *  * /usr/bin/php8.4 -f /var/www/owncloud.online/cron.php
```

Then switch the mode in owncloud.online to Cron:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ background:cron
```

Switching to the other modes works the same way with `background:ajax` or
`background:webcron`.

## Checking that the jobs run {#pruefen}

```bash
# state of the queue
sudo -u www-data php8.4 /var/www/owncloud.online/occ background:queue:status

# configured mode (expected: cron)
sudo -u www-data php8.4 /var/www/owncloud.online/occ config:app:get core backgroundjobs_mode

# time of the last run (Unix time)
sudo -u www-data php8.4 /var/www/owncloud.online/occ config:app:get core lastcron
```

`lastcron` should never be older than about 15 minutes. In the web interface,
**Settings → Admin → General** shows the same time and warns if it is too long
ago.

To start a run by hand for testing:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/cron.php
```

## Common errors {#typische-fehler}

| Symptom | Cause |
| --- | --- |
| "Last cron job execution: … Something seems wrong." | the cron entry is missing, or it runs as the wrong user |
| Jobs only run while users are active | the mode is still set to AJAX |
| Trash bin and versions grow without limit | cron is not running; check `lastcron` |
| No notification emails | cron is not running, or SMTP is not configured (see [Linux server](../installation/linux-server.en.md)) |
| Errors only in the cron run | cron must run as **www-data**, not as root; otherwise, new files belong to root |

Stuck or failed runs are recorded in the log, see
[Server log and error messages](logging.en.md).
