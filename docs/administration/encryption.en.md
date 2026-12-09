# Encryption

owncloud.online can store files encrypted on the server side. This protects the
content on the storage, especially on external storage that is not under your
own control. It is **not** end-to-end encryption: the server handles the keys,
and an attacker with access to the running server can read the content.

!!! warning "Read before you enable it"
    Encryption is hard to undo later: the way back decrypts every file once,
    including versions and the trash bin, and needs the complete key storage
    for it (see [Disable](#deaktivieren)). If the keys are lost, the data is
    **permanently** unreadable. Before you enable it, make a full backup of the
    data **and** the database (see [Backups and updates](backups-updates.en.md))
    and test the restore first.

## When it makes sense {#wann-sinnvoll}

| Case | Recommendation |
| --- | --- |
| External storage (S3, SMB, other providers) | useful: the third-party storage only sees encrypted data |
| Your own server, your own disks | usually prefer disk encryption (LUKS): simpler, no key management in the application |
| S3 as primary storage (app `files_primary_s3`) | not possible: encryption cannot be turned on, and `encryption:enable` reports "Storage encryption is not compatible with S3 Object Storage." Use the bucket's server-side encryption instead (`serversideencryption`) |
| Protection against server administrators | not suitable: the server holds the keys |

## Enable {#aktivieren}

The `encryption` app is called "Default encryption module" in the Market app.
It is not part of the server release archive; it comes from the Marketplace
(public, no API key needed). `market:install` downloads, installs, and enables
it:

```bash
# Install and enable the app from the Marketplace
sudo -u www-data php8.4 /var/www/owncloud.online/occ market:install encryption

# Select the master key mode
sudo -u www-data php8.4 /var/www/owncloud.online/occ config:app:set encryption useMasterKey --value 1

# Turn on encryption
sudo -u www-data php8.4 /var/www/owncloud.online/occ encryption:enable

# Check the status
sudo -u www-data php8.4 /var/www/owncloud.online/occ encryption:status
```

At the end, `encryption:enable` reports the default module
(`OC_DEFAULT_MODULE`). If encryption is on and no mode has been selected yet,
the app selects the master key mode itself on the next request to the server.
The `config:app:set` command above sets it explicitly.

In the web interface, the same is under **Settings → Admin → Encryption**:

1. On the **Default encryption module** card, select **Master Key** under
   **Key type** and confirm with **Permanently select this mode**. The page
   reloads.
2. On the **Server-side encryption** card, check **Enable server-side
   encryption**, read the warnings, and confirm with **Enable encryption**.

Anyone who is logged in during the change has to log out and log back in once,
so that the keys are available in the session. Until then, the page shows a
notice that the keys are not initialized. Afterwards, it shows "Encryption
type: Master Key".

Existing files are **not** encrypted automatically, only files written from now
on. To encrypt existing files afterwards:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ encryption:encrypt-all
```

The command asks for confirmation before it starts (`-y` skips the question).
While it runs, it switches on single-user mode itself, in which only members of
the `admin` group can reach the web interface, and it disables the trash bin
temporarily. Do **not** turn on maintenance mode for this: in maintenance mode,
`occ` loads no apps, so the encryption module is missing and the command
aborts.

Depending on the amount of data, the run takes a long time. Start it in a
session that is not interrupted (`screen`, `tmux`, or a systemd unit). If the
run is killed, for example because the connection drops, single-user mode and
the disabled trash bin stay in place. To revert both:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ config:system:set singleuser --value false --type boolean
sudo -u www-data php8.4 /var/www/owncloud.online/occ app:enable files_trashbin
```

## Master key or per-user keys {#master-key-oder-benutzerschluessel}

| | Master key | Per-user keys |
| --- | --- | --- |
| Selection in the user interface | the only mode offered | no longer selectable, considered deprecated |
| A user changes the password | no issue | the private key is re-encrypted with the new password |
| Password forgotten | data stays readable | data is lost without a recovery key |
| Login without a password (OAuth2, OpenID Connect) | works | encrypted files cannot be read in that session |
| Shares, federation | no issue | limited |
| Recommendation | **default for owncloud.online** | only for existing installations |

Per-user keys remain only for installations that already use them. If the app
value `userSpecificKey` is set, the settings page shows "Encryption type: User
Specific Key" and a notice that this mode is deprecated.

With per-user keys, always enable a recovery key; otherwise every forgotten
password leads to data loss. The recovery key is created on the **Default
encryption module** card; each account agrees to recovery itself under
**Settings → Personal → Encryption**.

## Disable {#deaktivieren}

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ encryption:decrypt-all
sudo -u www-data php8.4 /var/www/owncloud.online/occ encryption:disable
```

`encryption:decrypt-all` turns encryption off at the start and decrypts the
files of all accounts, since 11.0.27 including file versions and the trash
bin. Like `encrypt-all`, it works in single-user mode, also without
maintenance mode. `-c yes` skips the confirmation before the start. With
per-user keys, the command needs the account passwords or the recovery key
(`-m password` or `-m recovery`).

The run skips files that an account only reaches through a share; they are
decrypted with their owner. `encryption:disable` stops as long as the file
cache still knows an encrypted file. It then reports "The system still has
encrypted files. Please decrypt them all before disabling encryption." and
lists up to 20 of the affected paths. Decrypt these leftovers for the account
concerned with `occ encryption:decrypt-all <account>`. If the command only
answers "Server side encryption not enabled. Nothing to do.", turn encryption
back on first with `occ encryption:enable`; after a run for a single account,
encryption stays on until `encryption:disable` succeeds.

Only then disable the app: without the enabled app, any remaining encrypted
files can no longer be read.

## Operating notes {#betriebshinweise}

- **Back up the keys**: they are in the data directory under
  `files_encryption/` and `<user>/files_encryption/`. If the key storage was
  moved with `encryption:change-key-storage-root`, they are there instead;
  `encryption:show-key-storage-root` shows the location.
- **Back up `secret`**: the value `secret` in `config/config.php` is the
  password of the private master key. A backup without the key storage or
  without `secret` is worthless.
- **Disk usage** grows slightly (block structure and a header per file).
- **Previews** have to be decrypted on the server. That costs CPU, see
  [Performance](performance.en.md).
- Errors during encryption and decryption are in the log, see
  [Server log and error messages](logging.en.md).

The app's options and commands and typical error messages are described on
the plugin page [Default encryption module](../plugins/apps/encryption.en.md).
