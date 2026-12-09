# Rules and retention

owncloud.online has two kinds of rules that work independently of each other:
the **file firewall** (app `file_firewall`) checks every incoming request and
rejects it before anything happens. The **Workflow app** (`workflow`), on the
other hand, does not interfere with access, but assigns tags automatically on
upload and later deletes, on a schedule, files that carry a tag with a
retention period.

## The two layers compared {#vergleich}

| | File firewall (`file_firewall`) | Workflow (`workflow`) |
| --- | --- | --- |
| Effect | rejects the request (HTTP 403) | assigns tags, deletes tagged files |
| When | synchronously, during the request | auto-tagging on write, deletion in a background job |
| Combination | conditions of a group with AND, groups among each other with OR | conditions of a workflow with AND |
| Management | admin panel, `occ`, OCS API | admin panel |
| Test mode | yes, per rule group | no |
| Hit counter | yes, per rule group | no |

Enable both apps and check the state:

```bash
sudo -u www-data php8.4 occ app:enable file_firewall
sudo -u www-data php8.4 occ app:enable workflow
sudo -u www-data php8.4 occ app:list
```

If one of the apps is missing from the instance, get it from the Market, see
[Apps and Marketplace](apps-market.en.md).

The user interfaces are under **Settings → Admin → Security** (section
*BW-Tech File Firewall*) and **Settings → Admin → Workflows & Tags**.

## File firewall: rejecting access {#dateifirewall}

### Structure of a rule {#aufbau-einer-regel}

A rule is a **rule group** with a name, the switches *Enabled* and *Test mode
(log only)*, and one or more conditions. Within a group, **all** conditions
must match (shown as *AND* between the lines in the panel). If a group
matches, the request is blocked and the evaluation ends; further groups are no
longer checked.

Four things are never blocked:

* Requests from administrators.
* Everything that runs on the command line (`occ`, `cron.php`): the
  evaluation stops immediately with the SAPI `cli`.
* Requests without a logged-in user, unless it is a public link. Public links
  are evaluated.
* Requests for which the evaluation itself throws an error. In this case, the
  firewall lets the request through (*fail open*).

Disabled groups are skipped completely.

### Available conditions and operators {#bedingungen}

| Condition (ID) | Label | Operators | Value |
| --- | --- | --- | --- |
| `user_group` | User Group | `is`, `is_not` | group ID |
| `user_agent` | User Agent | `matches`, `not_matches` | pattern with `*` |
| `device` | User Device | `is`, `is_not` | see device types |
| `ip_range_ipv4` | IP Range (IPv4) | `is`, `is_not` | CIDR or single address |
| `ip_range_ipv6` | IP Range (IPv6) | `is`, `is_not` | CIDR or single address |
| `time` | Request Time | `is`, `is_not` | start/end, optional time zone |
| `request_url` | Request URL | `contains`, `not_contains` | string |
| `request_type` | Request Type | `is`, `is_not` | see request types |
| `upload_size` | File Size Upload | `less`, `greater_equal` | bytes or `10MB`, `2GB`, `1TB` |
| `file_mimetype` | File Mimetype Upload | `is`, `is_not`, `begins_with`, `not_begins_with`, `ends_with`, `not_ends_with` | MIME type |
| `system_tag` | System File Tag | `is`, `is_not` | tag name |
| `regex` | Regular Expression | `is`, `is_not` | pattern plus target field |

In the `user_agent` pattern, `*` only appears at the start and/or the end:
`*BadBot*` looks for the string anywhere, `mirall/*` requires it at the start,
`*Firefox` at the end, and a pattern without `*` requires an exact match. The
comparison is case-insensitive.

For `regex`, a target field is chosen in addition: `user_group`,
`user_agent`, `ip_range_ipv4`, `ip_range_ipv6`, `request_url`, or
`file_mimetype`. If the pattern starts with `/`, `#`, `~`, or `@`, it counts as
already delimited and is used unchanged. Otherwise, the app wraps it itself,
preferably as `#…#i`, with a `#` in the pattern as `~…~i`, otherwise as
`@…@i`.

Device types are `android`, `ios`, `desktop`, and `other`. If custom client
IDs are stored under the system key `firewall.branded_clients`, the collective
values `all_branded` and `all_non_branded` are added, as well as
`android_branded`, `ios_branded`, or `desktop_branded` per platform, but only
for the platforms for which an ID is actually entered there.

### Request types {#anfragetypen}

| Value | Label | Detected by |
| --- | --- | --- |
| `upload` | File Upload (PUT/MKCOL/MOVE/COPY) | WebDAV with PUT, MKCOL, MOVE, COPY, PATCH, and POST to `/remote.php/dav/bulk` |
| `download` | File Download (GET) | GET via WebDAV |
| `webdav` | WebDAV Browse (PROPFIND) | other WebDAV methods, such as PROPFIND and OPTIONS |
| `public` | Public Link Share | `/public.php`, `/s/…`, `/remote.php/dav/public-files/` |
| `api` | API Request | paths with `/ocs/` or `/api/` |
| `other` | Other | everything else, including DELETE via WebDAV |

The `public` assignment takes precedence: an upload through a public link
counts as `public`, not as `upload`.

### Where requests are checked {#wo-geprueft-wird}

The firewall hooks into the flow in three places:

1. A Sabre DAV plugin runs after authentication for every WebDAV method and
   answers matches with a clean HTTP 403.
2. A storage wrapper intercepts access that does not go through WebDAV. It
   only applies to **write** operations (`mkdir`, `rmdir`, `fopen` in write
   mode, `file_put_contents`, `unlink`, `rename`, `copy`, `touch`) and to the
   permission queries. For WebDAV requests, it stays out, because there it
   would run too early and turn an intended block into a 503.
3. For public links, event listeners are added: `share.linkaccess` for the
   pages of `files_sharing`, and the `dav.public.*.before` events for WebDAV
   through `public.php`.

### Rules on the command line {#kommandozeile}

```bash
# Show all rule groups with log level and hit counters
sudo -u www-data php8.4 occ firewall:list

# Machine-readable
sudo -u www-data php8.4 occ firewall:list --output=json
sudo -u www-data php8.4 occ firewall:list --output=json_pretty
```

Create a group. Conditions are passed as `type:operator:value`; given several
times, they are combined with AND:

```bash
sudo -u www-data php8.4 occ firewall:add-rule "Block external networks" \
  -c "ip_range_ipv4:is_not:10.0.0.0/8" \
  -c "request_type:is:upload"
```

The group can be created disabled or in test mode right away:

```bash
sudo -u www-data php8.4 occ firewall:add-rule "Watch only" \
  -c "user_agent:matches:*BadBot*" --test-mode

sudo -u www-data php8.4 occ firewall:add-rule "Not live yet" \
  -c "user_group:is:external" --disabled
```

Time windows need a JSON value with `start` and `end`, optionally with
`timezone`:

```bash
sudo -u www-data php8.4 occ firewall:add-rule "Outside office hours" \
  -c 'time:is:{"start":"18:00","end":"06:00","timezone":"Europe/Berlin"}'
```

With `regex`, a `|` separates the pattern from the target field:

```bash
sudo -u www-data php8.4 occ firewall:add-rule "Bot identifiers" \
  -c "regex:is:/bot/i|user_agent"
```

Delete, back up, and import:

```bash
# The index is 0-based: the first group has index 0
sudo -u www-data php8.4 occ firewall:delete-rule 0

# Backup (without a file argument, to stdout)
sudo -u www-data php8.4 occ firewall:export /var/backups/firewall.json

# Append or replace completely
sudo -u www-data php8.4 occ firewall:import /var/backups/firewall.json
sudo -u www-data php8.4 occ firewall:import /var/backups/firewall.json --replace
sudo -u www-data php8.4 occ firewall:import - --replace < /var/backups/firewall.json
```

Besides the rules, the export also contains the log level; on import, it is set
as well.

### Test mode without effect {#testbetrieb}

Each rule group has its own *Test mode (log only)* switch. If a group in test
mode matches, three things happen:

* The request is **not** blocked.
* The match is counted as a test hit.
* The match is logged, **regardless of the configured log level**, because
  that is the purpose of test mode. The message reads `BW-Tech File Firewall
  TEST MODE would have blocked request: …` and names the user, IP, method,
  URL, rule name, and the evaluated conditions.

The evaluation then continues, so that several test groups can trigger in one
pass. Test mode is therefore the right way to check a new rule against real
traffic before it goes live.

### Hit counters {#trefferzaehlung}

For each rule group, the number of real hits, the number of test hits, and the
time of the last hit are recorded. The timestamp is written and also shown in
**UTC** (format `Y-m-d H:i:s UTC`), regardless of the time zone the server or
the rule uses.

Per request, a group counts at most once, even if the DAV plugin, the storage
wrapper, and the middleware trigger the evaluation several times. The counters
are shown in the admin panel and in `occ firewall:list`; the button *Reset
statistics* resets them.

The counters are tied to the internal ID of the rule group. When saving,
counter values for which no group exists anymore are discarded.

### Logging {#protokollierung}

The log level applies to the whole app and has three values:

| Value | Label | Effect |
| --- | --- | --- |
| `0` | Off | no messages of its own (except test hits) |
| `1` | Blocked Requests Only | every block as a warning |
| `2` | All Requests | in addition, every allowed request as info |

Change it in the panel or directly:

```bash
sudo -u www-data php8.4 occ config:app:set file_firewall log_level --value=1
sudo -u www-data php8.4 occ config:app:get file_firewall log_level
```

Level `2` writes one line per request and is only meant for troubleshooting.
Where the messages end up is described under
[Server log and error messages](logging.en.md).

### Time zones {#zeitzonen}

The *Request Time* condition has its own time zone selection. If it stays on
*Server time*, the rule uses the time zone of the PHP process. If an IANA ID
such as `Europe/Berlin` is chosen, the window is evaluated in that zone;
daylight saving time is then taken into account automatically. An unknown ID
is discarded when saving, and the evaluation falls back to the server time.

If the end is before the start, or both are the same, the window spans
midnight: `22:00`–`06:00` matches in the evening **and** in the morning.

## Workflow: assigning tags automatically {#workflow}

A workflow consists of a name, any number of conditions, and an action. All
conditions must match. The available action is *Add tags*: the listed tags are
assigned to the file as soon as it is created or written. The tags must
already exist; otherwise, the app rejects the workflow when it is saved.

If more than one workflow matches, all of them are executed; there is no
"first match wins" as with the firewall.

### Available conditions and operators {#workflow-bedingungen}

| ID | Label | Operators |
| --- | --- | --- |
| `cidr` | Client IP Subnet (IPv4) | `equals`, `not_equals` |
| `cidr6` | Client IP Subnet (IPv6) | `equals`, `not_equals` |
| `subnet` | Server IP Subnet (IPv4) | `equals`, `not_equals` |
| `subnet6` | Server IP Subnet (IPv6) | `equals`, `not_equals` |
| `devicetype` | Device type | `equals`, `not_equals` |
| `filesize` | File size | `less`, `less_or_equal`, `greater`, `greater_or_equal` |
| `filetype` | File mimetype | `equals`, `not_equals`, `begins_with`, `not_begins_with`, `contains`, `not_contains`, `ends_with`, `not_ends_with` |
| `requesturl` | Request URL | same as `filetype` |
| `useragent` | User agent | same as `filetype` |
| `request` | Request type | `equals`, `not_equals` |
| `systemtag` | System file tag | `equals`, `not_equals` |
| `time` | Request time | `equals`, `not_equals` |
| `usergroup` | User group | `equals`, `not_equals` |

The selection list of the admin panel is built from exactly this list. The
app's rule registration also knows a `regex` condition with the target fields
`cidr`, `subnet`, `requesturl`, `useragent`, and `usergroup`, but there is no
entry for it in the user interface, so it can only be reached
programmatically.

The request type offers only *Public Share Link*, *WebDAV*, and *Other*.
Device types are `android`, `ios`, `desktop`, and `other`, supplemented by the
branded values if the system key `workflow.branded_clients` is filled.

The `systemtag` condition checks the file **and its parent folders**. If the
named tag no longer exists, the condition counts as met; in this case, the app
deliberately decides in favor of the rule, not against it.

### Time zone of the workflow condition {#workflow-zeitzone}

Unlike the file firewall, there is **no** time zone selection here. The
*Request time* condition always uses **UTC**; the user interface converts the
input to the local time of the browser. Here, too, a window whose end is
before the start counts as a window that spans midnight.

### Limits of auto-tagging {#grenzen-auto-tagging}

* The only bundled action is setting tags. Other types can only be added by an
  extension of your own through the app's event interface.
* Shared storages (`OC\Files\Storage\Shared`) are deliberately not included.
  An upload into a share does not trigger a workflow for the recipient.
* There is neither a test mode nor a hit counter. A workflow takes effect
  immediately after it is saved.
* With the *File size* condition, the check fails if the size of the running
  transfer cannot be determined; the workflow then does not match.

## Retention {#aufbewahrung}

### How a retention period is created {#frist-anlegen}

Under **Settings → Admin → Workflows & Tags**, the *Retention periods* section
shows the text "Delete files tagged with the following tags after the given
time:". A retention period consists of exactly three values: a tag, a number,
and a unit (*Days*, *Weeks*, *Months*, *Years*).

Each tag can have exactly one retention period; a second entry for the same
tag is rejected. When a tag is deleted, the app automatically removes the
corresponding retention period and background job as well.

### How the retention period is enforced {#frist-durchsetzen}

Retention runs exclusively in background jobs. Without a working cron, nothing
happens, see [Background jobs (cron)](background-jobs.en.md).

1. A management job of the app checks hourly by default whether a worker job
   is registered for each retention period, and adds missing ones.
2. For each tag with a retention period, a worker job of its own runs at an
   interval of 24 hours.
3. The worker job calculates the cutoff date (now minus the retention period)
   and fetches the tagged objects in batches of ten entries. A tagged folder
   is walked downwards from there: if the folder itself is not yet due, its
   children are checked.
4. By default, the **modification time** of the file is what counts.

Optionally, the upload time can be used instead of the modification time:

```bash
sudo -u www-data php8.4 occ config:system:set \
  workflow.tag-based-retention.use-upload-time --value=true --type=boolean
```

This switch only works for files for which an upload time is stored at all.
If it is missing, the file is not deleted, and the log shows a warning
`No upload time stored for file id …`.

Only the server writes the upload time. It cannot be set or removed over
WebDAV, not even through the older `remote.php/webdav`, so nobody can shorten or
extend the period of a file that way.

### The two engines {#motoren}

A system key controls which engine carries out the retention:

```bash
sudo -u www-data php8.4 occ config:system:get workflow.retention_engine
sudo -u www-data php8.4 occ config:system:set workflow.retention_engine \
  --value=tagbased
```

| Value | Approach | Schedule of the management job |
| --- | --- | --- |
| `tagbased` (default) | one worker job per tag with a retention period, starting from the tagged objects | hourly |
| `userbased` | one worker job per user that walks the user's file tree | daily |

With an unknown value, nothing is processed; in that case, the app writes a
critical message to the log that names the allowed values.

Only with the `userbased` engine does the panel also show the option "Delete
empty folders that have not been modified for … days". It is stored in the app
configuration:

```bash
sudo -u www-data php8.4 occ config:app:get workflow folder_retention
sudo -u www-data php8.4 occ config:app:get workflow folder_retention_period
```

`folder_retention` is the switch (`0`/`1`), `folder_retention_period` the
number of days; without an entry, `7` applies.

### What retention cannot do today {#grenzen-aufbewahrung}

* **Delete only.** There is no archive stage, no moving to another storage,
  and no intermediate state. A file that is due is deleted.
* **No advance warning.** The app sends no emails; the people affected only
  learn about the deletion through the activity stream, where the process is
  recorded as an automatic action.
* **No dry run.** There is no preview of which files the next run would hit,
  and no test mode as with the file firewall. New retention periods should
  therefore first be tried out on a tag created specifically for this, with
  only a few files.
* **One retention period per tag.** Retention periods cannot be combined or
  graded by user, group, or folder; the only lever is where the tag is
  attached.
* **No immediate effect.** A retention period that has just been entered takes
  effect at the next run of the worker job at the earliest, with the
  `tagbased` engine within 24 hours.
* **No control through `occ`.** Retention periods are maintained exclusively
  in the admin panel; the app brings no `occ` commands of its own.

## Checking the state {#zustand-pruefen}

```bash
# Rules, log level, and hit counters of the firewall
sudo -u www-data php8.4 occ firewall:list

# Are the retention jobs running? The "Job" column shows the class names
sudo -u www-data php8.4 occ background:queue:status

# Run a specific job immediately for checking
sudo -u www-data php8.4 occ background:queue:execute <job ID> --force
```

`background:queue:execute` is a maintenance command and asks before running;
the regular scheduling is not affected by it.

## Troubleshooting {#fehlersuche}

| Symptom | Cause | Fix |
| --- | --- | --- |
| The rule does not match when testing, although it is correct | logged in as an administrator; administrators are never blocked | test with an ordinary account |
| The rule does not match for `occ` or cron calls | the evaluation stops immediately in CLI mode | test over HTTP; the firewall does not protect command line calls |
| A time window set on the command line has no effect | `time:is:18:00-06:00` is stored as a string, but the condition expects `start`/`end` | pass the value as JSON: `time:is:{"start":"18:00","end":"06:00"}` |
| A regular expression set on the command line is cut off | `firewall:add-rule` splits off the target field at the first vertical bar, which cuts an alternation apart | enter the pattern in the admin panel or import it with `firewall:import` |
| `firewall:delete-rule` deletes the wrong group | `firewall:list` numbers from 1, the delete argument is 0-based | check `--output=json_pretty` first and count the position from 0 |
| Hit counters reset after saving | groups saved through the API without a valid ID get a new ID; the old counter values are discarded | when saving through the API, send the existing `id` along |
| The *System File Tag* condition does not match in the browser | the file reference is only resolved from `/remote.php/webdav` and `/remote.php/dav/files/<user>` | choose a different condition for web access |
| A block in the browser appears as a general error instead of a 403 | outside WebDAV, the storage wrapper applies, which only makes the operation fail | expected behavior; with log level `1`, the cause is in the server log |
| Test hits are in the log although logging is set to *Off* | test hits are always logged on purpose | turn off test mode if the messages are a nuisance |
| The time window does not match the local time | without a time zone selection, the firewall uses the server time, and the Workflow app always uses UTC | set the IANA time zone in the firewall; for workflows, factor in the UTC offset |
| Auto-tagging does not happen for uploads into a share | shared storages are not included by the workflow wrapper | there is no workaround |
| Retention deletes nothing | cron is not running, or the worker job is not due again yet | check `background:queue:status`, see [Background jobs (cron)](background-jobs.en.md) |
| Retention deletes nothing, the log reports `No upload time stored for file id` | `workflow.tag-based-retention.use-upload-time` is on, but no upload time is stored for the file | remove the switch so that the modification time applies again |
| The log reports an unknown retention engine | `workflow.retention_engine` contains a value other than `tagbased` or `userbased` | correct the value |
| The option for empty folders is missing from the panel | it only appears with the `userbased` engine | switch `workflow.retention_engine`, or do without the option |
