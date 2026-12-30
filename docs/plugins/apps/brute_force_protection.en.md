# Brute-Force Protection

The app temporarily blocks logins when too many failed attempts for one account
come from the same IP address. An attack that tries one password after another
gets nowhere after a few attempts. The same applies to passwords on public
links.

!!! note "Availability"
    Public in the Marketplace, no API key required. App ID
    `brute_force_protection`, version 2.0.1. Name in the Market:
    "Brute-Force Protection".

## Requirements

| Area | Requirement |
| --- | --- |
| owncloud.online | 11.1 or later |
| PHP | 8.4 |
| Cron | A daily background job removes old entries. Without cron, the table of failed attempts keeps growing. |
| Reverse proxy | If the instance runs behind a proxy, `trusted_proxies` in `config/config.php` must be correct, see [Reverse proxy and TLS](../../administration/reverse-proxy.en.md). |

## Installation

In the web interface: open **Market** under **Menu** in the sidebar, search for
"Brute-Force Protection", and click **Install**.

On the command line:

```bash
sudo -u www-data php8.4 occ market:install brute_force_protection
```

`market:install` downloads, installs, and enables the app. If the app is already
present but disabled, this is enough:

```bash
sudo -u www-data php8.4 occ app:enable brute_force_protection
```

For servers without internet access, see [Managing apps](../../administration/apps-market.en.md).

## How the block works

The app counts failed logins per combination of login name and IP address. Upper
and lower case in the login name do not matter. Once the number of failed
attempts within the time window reaches the configured value, owncloud.online
rejects further logins for this combination. The login page reports the block
and shows the remaining waiting time. Over WebDAV, the server answers with HTTP
429 and the `Retry-After` header since owncloud.online 11.1.5.

- The block ends after the ban period, counted from the last failed attempt.
  Attempts during the block are not counted and do not extend it.
- A successful login resets the counter for that combination.
- Other accounts and other IP addresses are not affected.
- For public links, the app counts wrong link passwords per link and IP
  address, with the same three values.

While the app is enabled, it takes over brute-force protection for logins and
link passwords completely. The protection built into the core no longer counts
on these two paths. If you disable the app, the core takes over again.

## Configuration

**Settings → Admin → Security**, section **Brute Force Protection**. All three
values must be whole numbers greater than 0. **Save settings** or the Enter key
applies them. The page marks invalid input at the field. If the database holds
an invalid value (0, negative, or not a number), the default applies.

| Label | Key | Default | Meaning |
| --- | --- | --- | --- |
| "Count failed attempts over how many seconds?" | `brute_force_protection_time_threshold` | 60 | Time window in seconds in which failed attempts are counted |
| "Ban after how many failed attempts?" | `brute_force_protection_fail_tolerance` | 3 | Number of failed attempts within the window that triggers the block |
| "Ban for how many seconds?" | `brute_force_protection_ban_period` | 300 | Duration of the block in seconds |

The same values on the command line, here 5 failed attempts within 120 seconds
and a 15-minute block:

```bash
sudo -u www-data php8.4 occ config:app:set brute_force_protection brute_force_protection_fail_tolerance --value=5
sudo -u www-data php8.4 occ config:app:set brute_force_protection brute_force_protection_time_threshold --value=120
sudo -u www-data php8.4 occ config:app:set brute_force_protection brute_force_protection_ban_period --value=900
```

The app has no `occ` commands of its own.

The card also names the address from which the server sees your request. If it is
not your own, a proxy or a firewall replaces it. The next section says what to
do then.

## Limitations and notes

- **Behind a reverse proxy** without a correct `trusted_proxies` setting,
  owncloud.online sees every request with the proxy's address. A block then
  affects everyone who uses the same account or link: three wrong passwords from
  a stranger also lock out the owner of the account. This is the most common
  misconfiguration.
- **Behind a firewall that replaces source addresses** (source NAT), the same
  happens, and `trusted_proxies` does not help: the real address never arrives.
  This can only be fixed in the firewall, see
  [Reverse proxy and TLS](../../administration/reverse-proxy.en.md).
- **Login with the email address:** Up to owncloud.online 11.1.4, it counts as a
  failed attempt even if the password is correct. A program that logs in with
  every request locks itself out this way. Until you update to 11.1.5, use the
  user name.
- **Counting is per account and address only:** An attacker who tries a few
  passwords each against many accounts from one address stays below the limit.
  The protection built into the core also counts per address across all
  accounts and per subnet. For logins and link passwords, it steps back while
  the app is enabled, see
  [Security and setup warnings](../../administration/security-hardening.en.md).
- **No early release:** There is no command that lifts a block. It ends after
  the configured ban period.
- **Link visitors:** A small number of allowed failed attempts also affects
  visitors of public links who mistype the link password.
- **Moving from an older instance:** If the database still contains the values
  of the predecessor app `security`, the app takes them over when it is enabled
  for the first time. It never overwrites its own values. The import is recorded
  in the server log.
- The app does not replace strong passwords. It complements the
  [Password Policy](password_policy.en.md) and
  [two-factor authentication](twofactor_totp.en.md). It does not count wrong
  two-factor codes.
- The app cannot be enabled for specific groups only; it always applies to the
  whole instance.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| An account or link is also blocked for people who did not mistype | All requests arrive with the same address; the card in the settings shows it. | Set `trusted_proxies` to the proxy's address; for a firewall, see above |
| An account is blocked again and again | A device or program still logs in with the old password. | Change the password there; the server log names time and address |
| An account is blocked although the password is correct | Login with the email address up to owncloud.online 11.1.4 | Log in with the user name or update to 11.1.5 |
| An attack is not blocked, and the address changes with every attempt | The proxy passes on an `X-Forwarded-For` header sent by the client unchanged. Up to owncloud.online 11.1.4, it is enough that the proxy only appends its address. | Make the proxy set the header (nginx: `$remote_addr` instead of `$proxy_add_x_forwarded_for`), see [Reverse proxy and TLS](../../administration/reverse-proxy.en.md) |
| Tables `oc_bfp_failed_logins` and `oc_bfp_link_accesses` keep growing | The daily cleanup job is not running. | Check cron, see [Background jobs (cron)](../../administration/background-jobs.en.md) |
| Saving reports "Inputs must be positive integers" | A field is empty or does not contain a number greater than 0. | Enter whole numbers greater than 0 |
