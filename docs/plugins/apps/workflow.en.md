# Workflow

!!! info "API key required"
    This app comes with a support contract from BW-Tech GmbH; the key of
    the contract is the API key for the Marketplace. The Market shows the
    app with a lock. You can install and update it only after the key has
    been entered: in the **Market** sidebar, open **Support contract**,
    paste the key, and click **Save**. For details, see
    [Market: support contract](market.en.md#api-schluessel). App ID `workflow`,
    version 2.0.7.

Workflow assigns tags automatically on upload, based on rules, and deletes
files with a certain tag after a set period. Admins define the rules. Users
only see the result: tags on their files and files that disappear when the
period ends.

## Requirements {#voraussetzungen}

| Component | Requirement |
| --- | --- |
| owncloud.online | 11.1.x. A later release line of owncloud.online needs a new version of the app. |
| PHP | 8.4 or later |
| Core app | `systemtags` for the tags, enabled |
| Background jobs | Cron is running, otherwise retention deletes nothing, see [Background jobs (cron)](../../administration/background-jobs.en.md) |

## Installation {#installation}

1. Enter the support contract key in the Market app as described in the box
   above.
2. Install the app, under **Menu** → **Market** in the sidebar or on the command
   line. `market:install` also enables it:

    ```bash
    sudo -u www-data php8.4 occ market:install workflow

    # only needed if the app is present but disabled
    sudo -u www-data php8.4 occ app:enable workflow
    ```

Other ways to enter the key are described under
[Market: support contract](market.en.md#api-schluessel).

## Setup {#einrichtung}

Both parts of the app are under **Settings → Admin → Workflows & Tags**, on the
cards *Automatic tagging* and *Retention periods*. Deleting asks for
confirmation on both cards.

### Assign tags automatically

1. On the *Automatic tagging* card, click *+ Add new workflow*.
2. Enter a name.
3. Under *Conditions:*, add one or more conditions with *Select a condition*.
   All of them must match.
4. Under *Add tags:*, pick the tags. If you type a tag that does not exist yet,
   the selection creates it.
5. Click *Add workflow* to save. The workflow takes effect right away. The page
   reports conditions without a value before saving.

If several workflows match, all of them run.

The selection offers these conditions: *File size*, *File mimetype*, *User
group*, *Device type*, *Request type*, *Request URL*, *User agent*, *Request
time*, *System file tag*, *Client IP Subnet (IPv4)* and *(IPv6)*, and *Server
IP Subnet (IPv4)* and *(IPv6)*. Operators and values are described under
[Rules and retention](../../administration/workflow-retention.en.md).

For the *Request URL*, write names as you read them, for example
`/Management Board/`. For large files that arrive in parts, the folder they end
up in counts (both since 2.0.6).

The desktop client sends new files up to 1 MiB together in one request. All
conditions apply to them as well (since 2.0.7). The app does not add tags to
files that were uploaded before.

### Retention periods

1. On the *Retention periods* card, click *+ Add new rule*.
2. Pick a tag, enter a number, and choose the unit: *Days*, *Weeks*, *Months*,
   or *Years*.
3. Click *Add rule* to save.

Each tag can have only one period, and a period can be up to 100 years long.
A background job deletes files and folders that are older than the period and
carry the tag themselves or on a parent folder. The file's modification time counts. Deleted
files go to the trash bin as long as the app `files_trashbin` is enabled. When
a tag is deleted, the app removes its period as well.

### Options in config.php

| Key | Values | Effect |
| --- | --- | --- |
| `workflow.retention_engine` | `tagbased` (default), `userbased` | `tagbased` works per tag with a period, `userbased` walks through the files of each account. Only `userbased` offers *Delete empty folders that have not been modified for … days* in the panel |
| `workflow.tag-based-retention.use-upload-time` | `false` (default), `true` | The period counts from the upload instead of the last change |
| `workflow.branded_clients` | User agent patterns and device types | Your own clients for the *Device type* condition |

```bash
sudo -u www-data php8.4 occ config:system:set workflow.retention_engine --value=tagbased
sudo -u www-data php8.4 occ config:system:set \
  workflow.tag-based-retention.use-upload-time --value=true --type=boolean
```

With `use-upload-time`, retention deletes only files that have a recorded
upload time. The app records it for new files only after you turn this on:

```bash
sudo -u www-data php8.4 occ config:app:set workflow record_upload_time --value yes
```

Files without an upload time are kept, and the server log shows
`No upload time stored for file id …`.

Only the server writes the upload time. It cannot be set or removed over
WebDAV, so nobody can shorten or extend the period of a file that way.

Add your own clients for the *Device type* condition like this:

```php
'workflow.branded_clients' => [
    'MyBrandedClient/*' => 'desktop_branded',
],
```

## Usage {#nutzung}

Users do not set anything. Tags assigned automatically appear in the file's
sidebar, as long as the tag is visible. When a period ends, the file
disappears and goes to the trash bin under *Deleted files*.

## Limits and notes {#grenzen}

- The app assigns tags only when a file is created. Later changes to the file
  do not trigger the workflows.
- If a *System file tag* condition names a tag that no longer exists, the
  condition counts as not met. The server log has a warning about it.
- There is no dry run and no test mode. Try a new period on a separate tag with
  a few files first.
- The app has no `occ` commands of its own. You manage workflows and periods in
  the web interface only.
- A new period takes effect at the next run at the earliest. With `tagbased`,
  a management job checks every hour, and the deletion run per tag happens
  every 24 hours.
- Retention never deletes a mount point itself, so neither a received share nor
  the folder of an external storage. It does not descend into received shares.
  It deletes tagged files at the owner's side, so they disappear for the
  recipients as well.
- You cannot set different periods per account, group, or folder. The only
  thing you control is where the tag is attached.
- For an age limit on all files, without tags, use the
  [Auto Expire](oco_expire.en.md) app.

All conditions with their operators, both retention engines in detail, and a
troubleshooting table are under
[Rules and retention](../../administration/workflow-retention.en.md).
