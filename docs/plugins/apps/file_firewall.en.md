# BW-Tech File Firewall

!!! info "API key required"
    This app comes with a support contract from BW-Tech GmbH; the key of
    the contract is the API key for the Marketplace. The Market shows the
    app with a lock. You can install and update it only after the key has
    been entered: in the **Market** sidebar, open **Support contract**,
    paste the key, and click **Save**. For details, see
    [Market: support contract](market.en.md#api-schluessel). App ID `file_firewall`,
    version 3.0.22.

The `file_firewall` app blocks file access according to rules you define: by
IP range, group, device, time of day, file size, file type, tag, or type of
request. A request is blocked if it meets all conditions of a rule group. The
app is meant for admins who have to restrict file access to, for example, the
company network, office hours, or certain devices.

## Requirements

| Area | Requirement |
| --- | --- |
| owncloud.online | 11.1.x. A later release line of owncloud.online needs a new version of the app. |
| PHP | 8.4 |
| Reverse proxy | `trusted_proxies` set correctly, otherwise IP rules only see the proxy's address, see [Reverse proxy and TLS](../../administration/reverse-proxy.en.md) |

## Installation

1. Request the support contract key from BW-Tech GmbH.
2. Open **Market** under **Menu** in the sidebar, then click
   **Support contract** in the sidebar of the Market.
3. Paste the key into the **Support contract key** field and click
   **Save**. The Market does not save a key that the Marketplace does not
   know. **Check status** shows whether the contract is valid.
4. Go to the "BW-Tech File Firewall" app and click **Install**.

On the command line:

```bash
sudo -u www-data php8.4 occ config:app:set market key --value '<KEY>'
sudo -u www-data php8.4 occ market:install file_firewall
```

`market:install` downloads, installs, and enables the app. If the app is
already present but disabled, run
`sudo -u www-data php8.4 occ app:enable file_firewall`. What to keep in mind
when you enter the key on the command line is described under
[Market: support contract](market.en.md#api-schluessel).

During installation and after updates that change at least the second digit
of the version, the app takes over the rules of an earlier firewall
installation, including its logging setting, if there
are any: from `firewall.rules` in `config/config.php` and from the app values
of the app ID `firewall`. If `file_firewall` already has rule groups of its
own, it takes over nothing and reports how many groups it skipped. Compare
them by hand with `occ firewall:list`.

## Configuration

The rules are under **Settings → Admin → Security**, in the "BW-Tech File
Firewall" section. Every field of a rule has its label above it. When you save,
the page marks invalid values at the field and saves nothing.

1. **Add Group** creates a "New Rule Group". Give it a name. Blocked users see
   this name in the error message.
2. Choose the condition type, operator, and value. **Add Condition** adds more
   conditions. A request is blocked only if all of them apply.
3. For a new rule, check "Test mode (log only)". Matching requests then only go
   to the log and to the "Test hits" counter.
4. Click **Save Rules**. Changes take effect only then, including deleted
   groups and conditions.

Each rule group has the "Enabled" switch, test mode, and the "Hits" counter.
"Test hits" appears once there are any; "Last hit" (time in UTC) shows when
you hover over the counter. **Reset statistics** asks for confirmation and
then sets all counters to zero right away, without **Save Rules**.

"Logging" controls what the app writes to the server log:

| Option | Effect |
| --- | --- |
| Off | nothing except matches in test mode (default) |
| Blocked Requests Only | every blocked request as a warning with account, IP address, URL, and rule group |
| All Requests | also every allowed request, at the info level; visible only if the log level is 1 or lower |

The app always logs matches in test mode, whatever this option says.

### Conditions

| Condition | Type | Operators | Value |
| --- | --- | --- | --- |
| User Group | `user_group` | is, is not | a group |
| User Agent | `user_agent` | matches, does not match | pattern with `*` at the start or end, for example `*curl*`; without `*`, the whole user agent must match |
| User Device | `device` | is, is not | "Android Client", "iOS Client", "Desktop Client", "Others (Browsers, etc.)" |
| IP Range (IPv4) | `ip_range_ipv4` | is, is not | CIDR, for example `192.168.0.0/16` |
| IP Range (IPv6) | `ip_range_ipv6` | is, is not | CIDR |
| Request Time | `time` | is, is not | start time, end time, time zone |
| Request URL | `request_url` | contains, does not contain | part of the URL, with names as you read them (`/Management Board`) |
| Request Type | `request_type` | is, is not | see the next table |
| File Size Upload | `upload_size` | less than, greater or equal | size in bytes |
| File Mimetype Upload | `file_mimetype` | is, is not, begins with, doesn't begin with, ends with, doesn't end with | MIME type, for example `application/x-msdownload` |
| System File Tag | `system_tag` | is, is not | a tag on the file or on a parent folder |
| Regular Expression | `regex` | is, is not | expression and target field (group, user agent, client IP, URL, or MIME type) |

About the request time: the default "Server time" is UTC in owncloud.online.
For office hours, pick a time zone such as `Europe/Berlin`. A time window may
cross midnight, for example 18:00 to 06:00.

Write regular expressions with delimiters (`/secret/i`) or without
(`secret\.txt$`, then matched case-insensitively).

"Contains" and regular expressions on the request URL compare the address as it
arrives and as owncloud.online reads it: with decoded umlauts and spaces, in
every spelling of the same path. When copying, moving, and uploading large files
in parts, the folder is only named in the target, so the target counts as well
(since 3.0.20). "Does not contain" only looks at the address as it arrives.

!!! tip "Protecting a folder"
    A rule on the address only sees the address. A file can also be requested by
    its number, for example as a preview or in an editor, or in the archive of a
    folder above it. Give the folder a tag and base the rule on the system file
    tag: it checks the file itself.

Whether a request reads does not depend on its method: POST or PUT to the
address of a download counts like GET. Since 3.0.21, choosing an image as
profile picture counts as reading as well, and so do the preview of a public
link through `remote.php/dav/public-files` and fetching the changes that
ONLYOFFICE keeps for the version history.

Tag rules that block reading also apply to copying and moving: if a blocked
file would be readable at the target afterwards, for example because a copy
carries no tags, the app refuses the operation; WebDAV answers with HTTP 403.
This also applies to older versions of a file and to public links with write
permission. If the source cannot be determined, it counts as blocked as long
as a tag rule could block it. Copying and moving within the blocked area and
restoring a version remain allowed.

Tag rules for write access, for example on `upload` or `public_link`, are
checked on the file and on the target the way the core resolves them: paths
written differently, for example folder names in ISO-8859-1 or ".." in the
target of a copy or move, lead to the same decision. If the target of a write
access cannot be determined, it counts as blocked as long as a tag rule could
apply to the user (since 3.0.19).

| Request type | Value | Covers |
| --- | --- | --- |
| File Upload (PUT/MKCOL/MOVE/COPY) | `upload` | WebDAV requests that write |
| File Upload incl. Public Links and Bulk Upload (file content only) | `file_upload` | uploading file content, including through public links and bulk upload |
| File Download (GET) | `download` | every read of file content: downloads, also as ZIP, previews, versions, trash bin, text editor, gallery |
| WebDAV Browse (PROPFIND) | `webdav` | folder listings (PROPFIND) and other WebDAV requests without file content, such as OPTIONS; not DELETE |
| WebDAV, any method (remote.php) | `webdav_any` | every file access through `remote.php` |
| Public Link Share | `public` | access through public links, including previews and WebDAV; a user who is logged in in the same browser counts as a visitor of the link |
| API Request | `api` | file access during an OCS or API call |
| Other | `other` | everything else, for example DELETE and saving in the text editor, ONLYOFFICE, and Collabora Online |

Assign your own branded clients to a device type in `config/config.php`. The
app compares the pattern with the user agent, ignoring case. A `*` at the start
means "ends with", a `*` at the end means "starts with", and a `*` at both ends
means "contains"; without `*`, the whole user agent must match. The client name
usually sits in the middle of the user agent, so `*name*` is normally the right
choice. You find the exact user agent in the web server's access log.

```php
'firewall.branded_clients' => [
    '*mycompany-android*' => 'android_branded',
    '*mycompany-ios*' => 'ios_branded',
    '*mycompany-desktop*' => 'desktop_branded',
],
```

The "User Device" condition then also offers "… (Branded)", "All branded
clients", and "All non-branded clients".

### Command line

```bash
# show the rules (logging, groups, conditions, counters)
sudo -u www-data php8.4 occ firewall:list
sudo -u www-data php8.4 occ firewall:list --output=json

# block access from outside the company network
sudo -u www-data php8.4 occ firewall:add-rule "Company network only" \
  -c "ip_range_ipv4:is_not:10.0.0.0/8"

# block uploads of the group external after hours, in test mode first
sudo -u www-data php8.4 occ firewall:add-rule "External after hours" \
  -c "user_group:is:external" \
  -c "request_type:is:upload" \
  -c "time:is:18:00-06:00@Europe/Berlin" \
  --test-mode

# delete the first rule group in the list (index 0)
sudo -u www-data php8.4 occ firewall:delete-rule 0

# back up the rules and import them again
sudo -u www-data php8.4 occ firewall:export /tmp/firewall-rules.json
sudo -u www-data php8.4 occ firewall:import /tmp/firewall-rules.json
sudo -u www-data php8.4 occ firewall:import --replace /tmp/firewall-rules.json
```

Write a condition as `type:operator:value`. On the command line the operators
are `is`, `is_not`, `matches`, `not_matches`, `contains`, `not_contains`,
`less`, `greater_equal`, `begins_with`, `not_begins_with`, `ends_with`, and
`not_ends_with`. `--disabled` creates a group that is switched off.

Write a time window as `HH:MM-HH:MM`, optionally followed by `@<timezone>`. The
app silently drops an unknown time zone, and UTC applies. For `regex`, append
the target field after a `|`, for example `-c 'regex:is:secret|request_url'`;
a `|` inside the expression itself therefore works only in the web interface.
The target fields are `user_group`, `user_agent`, `ip_range_ipv4`,
`ip_range_ipv6`, `request_url`, and `file_mimetype`.

`firewall:list` numbers the groups from 1 ("Rule Group 1"),
`firewall:delete-rule` counts from 0. To delete the first group in the list,
run `firewall:delete-rule 0`. The command does not ask for confirmation.

`firewall:import` appends the groups from the file; `--replace` replaces all
existing ones. If the file contains a `logLevel`, the import also sets the
logging option. The web server user must be able to read the file. Do not keep
exports in the installation directory.

### REST API

For scripts, there is an OCS interface under
`/ocs/v2.php/apps/file_firewall/api/v1`. It requires an admin account with
Basic Auth and the `OCS-APIREQUEST: true` header. If the account uses
two-factor authentication, log in with an app password.

| Method and path | Purpose |
| --- | --- |
| `GET /rules` | read all rule groups |
| `POST /rules` | replace all rule groups (parameter `rules` as JSON, optionally `logLevel` 0 to 2) |
| `DELETE /rules/<index>` | delete one rule group; the index counts from 0 |
| `GET /groups`, `GET /systemtags` | groups and system tags for conditions |
| `POST /stats/reset` | reset the counters |

```bash
curl -u admin -H "OCS-APIREQUEST: true" \
  "https://cloud.example.com/ocs/v2.php/apps/file_firewall/api/v1/rules?format=json"
```

`POST /rules` replaces the complete list. To add a group, read the rules
first and send them back together with the new group.

## Usage

Blocked access over WebDAV, that is from the desktop client, the mobile apps,
or a mapped drive, ends with HTTP 403 and the message
"Access denied by BW-Tech File Firewall: <rule group name>", in the language of
the account or the browser. The web interface shows the same message when an
upload is blocked, and so does the error page of a blocked public link. A
blocked read outside WebDAV, for example a preview or the text editor, ends with
an error of the app concerned.

## Limits and notes

- **Admins** are never blocked. Test rules with a regular account.
- **Command line and cron** are exempt.
- **Login.** The app blocks file access, not the login. It checks requests
  without a login only for public links.
- **OCS calls** themselves are not blocked. A rule of type `api` applies only
  to file access during such a call. Creating a share over OCS, for example,
  still works.
- **Errors during evaluation.** If evaluating a rule fails with an error, the
  app lets the request through. Test new rules in test mode and read the log.
- **System tags.** A tag rule stays bound to its tag, even when the tag is
  renamed. If the tag is deleted or its name is used more than once, the admin
  page and `occ firewall:list` mark the rule. Before relying on tag rules, test
  them in test mode on the paths that matter to you, for example ZIP downloads
  of several files and public links. Known limit: if a file is restored from
  the trash bin to a different place, a tag that it only inherited from its
  former folder no longer applies there. If the file carries the tag itself or
  returns to its former place, it stays blocked.
- **IP rules behind a reverse proxy** need `trusted_proxies`; otherwise every
  request appears to come from the proxy's address.
- **IP rules and document servers.** ONLYOFFICE and Collabora fetch documents
  from the server themselves. The rules of the user they read for apply, but a
  condition on the IP address sees the address of the document server. Allow its
  network in such rules, otherwise documents no longer open. With encryption
  switched on, the app only checks reading since 3.0.21 and saving since 3.0.22.
- **Saving in an editor** does not count as a file upload. If a rule should also
  block saving in the text editor, ONLYOFFICE, and Collabora Online, leave out
  the request type.
- **Programs on the server.** The virus scanner, the search index, and AI
  Documents read files on the server themselves. Rules do not apply there.
- **Rule group names** are visible to blocked users in the error message.
  Choose names that can be shown to users.
- **Storage.** Rules, the logging option, and the counters are stored as app
  values in the database. A database backup contains them;
  `occ firewall:export` also writes them to a JSON file.
