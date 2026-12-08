# Encryption

owncloud.online can store files encrypted on the server side. This protects
the contents on the storage, above all on external storage that is not under
your own control. It is **not** end-to-end encryption: the server handles the
keys, and an attacker with access to the running server can read contents.

!!! warning "Read this before enabling it"
    Encryption can only be undone later with some effort, and if the keys are
    lost, the data becomes **permanently** unreadable. Before enabling it,
    create a complete backup of the data **and** the database (see
    [Backups and updates](backups-updates.en.md)) and test the restore
    beforehand.

## When it makes sense {#wann-sinnvoll}

| Case | Recommendation |
| --- | --- |
| External storage (S3, SMB, other providers) | makes sense: the third-party storage only sees ciphertext |
| Your own server, your own disks | usually prefer disk encryption (LUKS): simpler, no key management in the application |
| Protection against server administrators | unsuitable: the server has the keys |

## Enabling {#aktivieren}

```bash
# enable the app
sudo -u www-data php8.4 /var/www/owncloud.online/occ app:enable encryption

# turn on encryption
sudo -u www-data php8.4 /var/www/owncloud.online/occ encryption:enable

# turn on the master key (default for owncloud.online)
sudo -u www-data php8.4 /var/www/owncloud.online/occ encryption:enable-master-key

# check the status
sudo -u www-data php8.4 /var/www/owncloud.online/occ encryption:status
```

Existing files are **not** encrypted automatically in the process, only newly
written ones. To encrypt the existing files afterwards:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ maintenance:mode --on
sudo -u www-data php8.4 /var/www/owncloud.online/occ encryption:encrypt-all
sudo -u www-data php8.4 /var/www/owncloud.online/occ maintenance:mode --off
```

Depending on the amount of data, this takes a long time and should run in a
session that does not break off (`screen`, `tmux`, or a systemd unit).

## Master key or per-user keys {#master-key-oder-benutzerschluessel}

| | Master key | Per-user keys |
| --- | --- | --- |
| A user changes their password | no problem | the key is re-encrypted |
| Forgotten password | data stays readable | data lost without a recovery key |
| Shares, federation | no problem | more limited |
| Recommendation | **default for owncloud.online** | only with a clear need |

With per-user keys, be sure to enable a recovery key. Otherwise, every
forgotten password leads to data loss.

## Disabling {#deaktivieren}

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ maintenance:mode --on
sudo -u www-data php8.4 /var/www/owncloud.online/occ encryption:decrypt-all
sudo -u www-data php8.4 /var/www/owncloud.online/occ encryption:disable
sudo -u www-data php8.4 /var/www/owncloud.online/occ maintenance:mode --off
```

`encryption:decrypt-all` needs access to all keys, which with per-user keys
means the passwords or the recovery key. Only disable the app after that:
without the app enabled, encrypted leftovers can no longer be read.

## Operating notes {#betriebshinweise}

- **Include the keys in backups**: they are in the data directory under
  `files_encryption/` and `<user>/files_encryption/`. A backup without these
  directories is worthless.
- **Disk space** usage increases slightly (block structure and header per
  file).
- **Previews** have to be decrypted on the server, which costs CPU, see
  [Performance](performance.en.md).
- Errors during encryption and decryption are recorded in the log, see
  [Server log and error messages](logging.en.md).
