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

Afterwards, the page shows "Encryption type: Master Key". Anyone who is logged in
during the change can keep working. This applies from version 3.0.5 of the app. With
older versions, a session from before the change can make files unusable. So
update the app before you turn encryption on.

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

While a file is converted, it exists twice for a moment. There must be enough room
for that on the disk **and** in the quota of the account, otherwise the file stays
as it is. At the end, the command lists all files it left out and ends with an
error. Free up space or raise the quota and start it again; it skips files that are
already encrypted.

!!! danger "Update the app first"
    Up to version 3.0.4, the app cuts off files that do not fit and still reports
    success. Run `encrypt-all` and `recreate-master-key` only with version 3.0.5 or
    later.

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

While it is decrypted, every file exists twice for a moment as well. Files that
cannot be decrypted stay encrypted; at the end, the command lists the accounts and
files concerned and, since 11.1.5, ends with an error. With per-user keys, it
skips accounts whose key it cannot open and lists them as well. Solve the
problem, turn encryption back on with `occ encryption:enable` and start the
command once more; files that are already decrypted are skipped.

Only then disable the app: without the enabled app, any remaining encrypted
files can no longer be read.

## Repair unreadable files {#unlesbare-dateien}

Up to 11.1.4, individual encrypted files could become unreadable: files on external
storages, files in a folder that could not be moved to another storage or into a
share, and copies made by an app or by a program that uses the address
`remote.php/webdav`, including those in the subfolders of a copied folder. 11.1.5
fixes the causes. After the update, files that are already affected can usually be
recovered:

1. Open files on external storages again. If the key is in another place, the
   server now finds it by itself.
2. If the storage was renamed, rename it back and then once more, see
   [External storage](external-storage.en.md#papierkorb-und-versionen).
3. If the log still shows "Bad Signature", repair the account. The command checks
   every file and only changes what cannot be read; `-p <path>` limits it. It only
   works with the master key:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ encryption:fix-encrypted-version <account>
```

With user keys, delete an unreadable copy and create it again. If a recipient
cannot open the files of a folder that was moved into a share up to 11.1.4, the
owner removes the share and creates it again.

Files that were cut off, and files whose key no longer exists, only come back from
the backup. The earlier versions that came with a copy made up to 11.1.4 stay
unreadable. Those of the original are not affected.

## Operating notes {#betriebshinweise}

- **Back up the keys**: they are in the data directory under
  `files_encryption/` and `<user>/files_encryption/`. If the key storage was
  moved with `encryption:change-key-storage-root`, they are there instead;
  `encryption:show-key-storage-root` shows the location.
- **Back up `secret`**: the value `secret` in `config/config.php` is the
  password of the private master key. A backup without the key storage or
  without `secret` is worthless.
- **Disk usage** grows by a good one percent (block structure and a header per
  file).
- **Previews** have to be decrypted on the server. That costs CPU, see
  [Performance](performance.en.md).
- Errors during encryption and decryption are in the log, see
  [Server log and error messages](logging.en.md).

The app's options and commands and typical error messages are described on
the plugin page [Default encryption module](../plugins/apps/encryption.en.md).
