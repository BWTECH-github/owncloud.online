# Virus scanning

Virus scanning is not a core feature but the app `files_antivirus` (origin:
ownCloud GmbH, continued for owncloud.online on PHP 8.4 at
<https://github.com/BWTECH-github/files_antivirus>). It hooks into the write
path as a storage wrapper and passes every upload to an external scanner:
ClamAV directly or an ICAP-capable product. In addition, a background job
scans files that are already stored.

## Enable the app {#app-aktivieren}

```bash
sudo -u www-data php8.4 occ app:enable files_antivirus
```

During the installation, the app tries the modes `daemon` and `socket` one
after the other and takes the first one with which a test scan succeeds. If
both fail, `executable` stays set (`appinfo/install.php`,
`Application::autoProbe()`). The app remembers in the key `autoprobe` that
this check has already run.

The user interface is under **Settings → Admin → Security**, section
*Antivirus Configuration* (`AdminPanel::getSectionID()` returns `security`).
In the owncloud.online bundle, this panel is deliberately not registered: the
bundled `appinfo/info.xml` contains no `<settings><admin>` entry. There, the
configuration is done exclusively through `occ` and `config/config.php`. The
storage wrapper, DAV plugin, and cron job work unchanged.

## Modes {#betriebsarten}

The mode is stored in the key `av_mode`. Which class it selects is decided by
`ScannerFactory::getScannerClass()`. An unknown value leads to the error
message "Please check the settings at the admin page. Invalid mode".

| Value | Label in the user interface | How it works | Required keys |
| --- | --- | --- | --- |
| `executable` | ClamAV Executable | starts `clamscan` for each file through `proc_open`, feeds the data to its STDIN, and evaluates the exit code | `files_antivirus.av_path`, optionally `files_antivirus.av_cmd_options` |
| `daemon` | ClamAV Daemon (TCP Socket) | connects to `av_host:av_port`, first checks `PING` (expects `PONG`) and `VERSION` (the answer must start with `ClamAV`), then sends `nINSTREAM` | `av_host`, `av_port` |
| `socket` | ClamAV Daemon (Unix Socket) | like `daemon`, but through the Unix socket | `av_socket` |
| `icap` | ClamAV & Kaspersky (ICAP) | ICAP **REQMOD** to `av_host:av_port` | `av_host`, `av_port`, `av_request_service`, `av_response_header` |
| `fortinet` | Fortinet (ICAP) | ICAP **RESPMOD** with Fortinet-specific headers | same as `icap` |
| `mawgw` | McAfee Webgateway / Skyhigh Secure Web Gateway (ICAP) | ICAP **RESPMOD** with McAfee-specific headers | same as `icap` |

The three ICAP modes require a license: `AppConfig::validateValue()` asks the
license manager (`ILicenseManager::checkLicenseFor`). Without a valid license,
after the 24-hour grace period has expired, the app logs "No valid license
found for icap scanner, resetting mode to executable" and returns `executable`
when the mode is read. The license key goes into `config/config.php` under
`'license-key'`.

## Settings and their keys {#einstellungen}

All values in the following table are app configuration of the app
`files_antivirus` (`AppConfig::$defaults`).

| Key | Label | Default | Meaning |
| --- | --- | --- | --- |
| `av_mode` | Mode | `executable` | mode, see above |
| `av_socket` | Socket | `/var/run/clamav/clamd.ctl` | path to the clamd Unix socket |
| `av_host` | Host | `localhost` | target for `daemon` and the ICAP modes |
| `av_port` | Port | `3310` | matching port |
| `av_stream_max_length` | Stream Length | `26214400` | after this many bytes, the app reconnects to the scanner; must match `StreamMaxLength` in the clamd configuration |
| `av_max_file_size` | File size limit, -1 means no limit | `-1` | limit in bytes, see the section below |
| `av_infected_action` | When infected files were found during a background scan | `only_log` | `only_log` = only log, `delete` = delete the file |
| `av_scan_background` | Background scanning | `true` | turns the cron job on or off |
| `av_request_service` | "ICAP request service. Possible values: …" (in the Fortinet and McAfee modes: "ICAP request service. …") | `avscan` | `avscan` for ClamAV, `req` for Kaspersky ScanEngine, `respmod` for Fortinet and McAfee Webgateway |
| `av_response_header` | "ICAP response header holding the virus information. …" (in the Fortinet and McAfee modes: "ICAP response header. …") | `X-Infection-Found` | alternatives named in the user interface: `X-Virus-ID` (Fortinet), `X-Virus-Name` (McAfee Webgateway) |

On the command line:

```bash
sudo -u www-data php8.4 occ config:app:set files_antivirus av_mode --value daemon
sudo -u www-data php8.4 occ config:app:get files_antivirus av_mode
```

Two values do **not** work through the user interface or `config:app:set`:
`AppConfig::getAppValue()` reads them from the system configuration, and
`AppConfig::setAppValue()` silently drops them. An app value written with
`config:app:set` does end up in the database, but the app never reads it. They
belong in `config/config.php`:

```php
'files_antivirus.av_path' => '/usr/bin/clamscan',
'files_antivirus.av_cmd_options' => '',
```

`av_cmd_options` is a comma-separated list; each entry is escaped separately
(`escapeshellarg`) and appended to the command.

## What happens when a virus is found {#fund}

What happens depends on how the file arrives.

| Path | Reaction |
| --- | --- |
| Upload by a logged-in account | log entry (warning) "Infected file deleted." with the finding, account, and path; activity entry `virus_detected`; the written file is deleted; the upload stops with "Virus %s is detected in the file. Upload cannot be completed." |
| Upload through a public link | log entry (warning) "Infected file deleted after uploading to the public folder."; the request is rejected with the same message |
| Background scan, `av_infected_action = delete` | activity entry; the file is deleted; log entry "Infected file deleted." |
| Background scan, `av_infected_action = only_log` | activity entry; log entry "File is infected."; the file stays |

In the user interface, the activity entry reads "**Infected file** has been
**found**" or "File %s is infected with %s". It is only visible if the app
`activity` is installed.

The third possible outcome is important: the scan does not produce a clear
result (status *unchecked*). That happens when the scanner fails or restarts
in the middle of a scan, when the data stream breaks off, or when the answer
matches no rule. Since version 1.3.6, the app rejects such an upload instead
of storing the file unscanned. The log shows "File could not be checked,
upload refused." at error level, and the client gets "The file could not be
checked for viruses. Upload cannot be completed, please try again." The upload
can be repeated. The background scan logs unscanned files as "Not Checked."
and leaves them in place.

If, on the other hand, the scanner cannot be reached, the upload is
**rejected**: opening the connection already fails, an `InitException` is
thrown, and the upload ends with "Either the antivirus app is misconfigured or
the external antivirus service is not accessible. Please reach out to your
system administrator!". In ICAP mode, the same applies to an answer the app
cannot interpret. So a scanner outage blocks uploads.

## File size limit and larger files {#groessengrenze}

`av_max_file_size` is a value in bytes; `-1` (default) means no limit. The
limit works differently in three places:

- **On upload**, `AvirWrapper::isScannableSize()` compares the upload size with
  the limit. If the file is larger, the scan is **skipped completely** and the
  file is stored unscanned (debug log: "Scanning is skipped."). So the app does
  not scan the beginning of the file instead.
- **In the background run**, the selection query only picks files that are
  smaller than the limit. Files with a size of 0 are never scanned.
- **When reading the data stream** (background run, upload through a public
  link), the scanner cuts off after `av_max_file_size` bytes and only rates
  this beginning.

If the upload size cannot be determined, the file is not scanned either (debug
log: "No upload in progress or chunk is being uploaded."). This mainly affects
chunked uploads: individual chunks below `uploads/` are skipped, and only the
assembled file is scanned at the final `MOVE`. The app determines its size on
the server from the sum of the stored chunks, not from a header sent by the
client, which could otherwise be used to get around the limit.

If you set a limit, you therefore need an answer to the question of what
should happen with the larger files: they remain unscanned in
owncloud.online.

## Background scan via cron {#hintergrundpruefung}

The app registers the job `OCA\Files_Antivirus\Cron\Task`. It only runs if the
app is enabled and `av_scan_background` is `true`.

| Property | Value |
| --- | --- |
| Interval | 15 minutes (`setInterval(60 * 15)`) |
| Files per run | 10 successfully scanned (`BATCH_SIZE`) |
| Selection | files below `files/`, no directories, size not 0, never scanned **or** with a changed ETag |
| Bookkeeping | table `oc_files_antivirus` with `fileid`, `check_time`, `etag` |

This results in an upper limit of about 960 files per day and instance. A
large existing stock of files cannot be scanned completely within days; the
background scan is follow-up work, not a replacement for scanning on upload.
Changed files are queued again automatically through the ETag comparison.

The job only runs if background jobs run at all, see
[Background jobs (cron)](background-jobs.en.md). To turn it off:

```bash
sudo -u www-data php8.4 occ config:app:set files_antivirus av_scan_background --value false
```

## Effect on upload speed {#uploadgeschwindigkeit}

The scan runs synchronously in the write path: the upload only counts as
complete once the scanner has answered. Every file goes through the scanner in
addition to the normal write, and the upload time increases accordingly. The
modes differ considerably:

- `executable` starts a separate `clamscan` process for **every** file, which
  loads the signature database again. This is by far the most expensive
  option and unsuitable for production systems. Use `daemon` or `socket`
  there, because the service keeps the signatures in memory once.
- With `daemon` and `socket`, the connection is closed and opened again after
  every `av_stream_max_length` bytes. A value that is too small causes many
  reconnects per file.
- The ICAP modes collect the file **completely in memory** and only send it at
  the end. With `av_max_file_size = -1`, the largest uploaded file therefore
  determines the PHP memory needed by the request. On instances with large
  files, a limit is mandatory here, with the side effect described above that
  nothing above it is scanned.
- If the scanner runs on the same machine, it competes with PHP-FPM for CPU
  and memory. A separate scan host takes load off the application server, but
  costs network latency per file.

In addition, the background scan reads from the stored data. On storage
systems that bill by access, it is a cost item of its own.

## Check the connection {#verbindung-pruefen}

Where the admin panel is registered, saving triggers a real test scan with the
EICAR test file (`ScannerFactory::testConnection()`). If the scanner does not
detect it as infected, "Test scan was unsuccessful. Please recheck antivirus
settings." appears. The test therefore tells you more than a plain
reachability check: it also fails when the rules or the signature database do
not work. Without the panel, that is, in the owncloud.online bundle, this
self-test does not exist; there, only a test upload and the log remain.

For troubleshooting, set the log level to `debug`. At this level, the app
writes file sizes, the reasons for skipped scans, and the scanner's answers:

```bash
sudo -u www-data php8.4 occ log:manage --level debug
```

Set it back afterwards (`--level warning`), see
[Server log and error messages](logging.en.md).

## Troubleshooting {#fehlersuche}

| Symptom | Cause | Fix |
| --- | --- | --- |
| After saving: "Test scan was unsuccessful. Please recheck antivirus settings." | The EICAR test scan did not go through: scanner not reachable, wrong mode, or the rules do not work | Read the log; for connection and configuration errors, the cause is there as a warning (message of the `InitException`); for rules that match but are wrong, the test only reports the failure |
| Log: "Unexpected response to ping" or "Unexpected response to version" | No clamd answers on `av_host:av_port` or at the socket | Correct the target; the app only accepts a `VERSION` answer that starts with `ClamAV` |
| Log: "Could not connect to host … on port …" / "Could not connect to socket …" | The service is not running, the path is wrong, or the web server user may not open the socket | Start the service, check `av_socket`, check the permissions on the socket |
| Log: "The antivirus executable could not be found at path …" | `av_path` points nowhere | Set `'files_antivirus.av_path'` in `config/config.php`; the user interface deliberately cannot do this |
| Uploads fail with "Either the antivirus app is misconfigured or the external antivirus service is not accessible. …" | The scanner could not be initialized; in that case, the upload is rejected | Fix the scanner or disable the app temporarily with `occ app:disable files_antivirus` |
| Log: "Failed to write a chunk. Check if Stream Length matches StreamMaxLength in ClamAV daemon settings" | `av_stream_max_length` is larger than `StreamMaxLength` in clamd | Make both values match |
| Log: "No matching rules. Please check antivirus rules." or "No matching rule for exit code …" | The rule table is empty or misconfigured; the file then counts as unchecked | In the user interface, under *Advanced* → *Reset to defaults*; not available in the bundle without the admin panel |
| The mode falls back to "executable" on its own, log: "No valid license found for icap scanner" | The ICAP modes require a license, and the grace period has expired | Add a license in `config/config.php` under `'license-key'` or use a ClamAV mode |
| Files are not scanned, debug log: "Scanning is skipped." | The file is larger than `av_max_file_size` | Raise the limit or set it to `-1` |
| Files are not scanned, debug log: "No upload in progress or chunk is being uploaded." | The upload size cannot be determined at this point (typical for single chunks) | Normal for chunked uploads: the assembled file is scanned at the `MOVE`; if it stays this way, keep the background scan enabled |
| In ICAP mode, the log fills with "ICAP request:" and "ICAP resp:" at *error* level | The app logs all ICAP communication at error level, although these are not errors | Not an error state; take it into account when sizing log rotation and storage |
| Log: "ICAP response unusable" and the upload is rejected | The ICAP server answers with a status the app cannot interpret | Check `av_request_service` and `av_response_header` against the scanner's documentation |
