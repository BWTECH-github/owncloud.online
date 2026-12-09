# Building a release

A release of owncloud.online consists of two archives of the server core and
the files you need to verify their contents and origin. It is not built by
hand: a Git tag triggers the workflow
`.github/workflows/release-owncloud-online.yml`. It creates the archives, adds
checksums, a software bill of materials (SBOM), and a manifest, and publishes
everything as a GitHub release. Finished releases are at
<https://github.com/BWTECH-github/owncloud.online/releases>; the current
version is 11.1.2.

This page describes the way from the version in the repository to the verified
archive on the server. If you do not build anything and only want to verify a
downloaded archive, you only need the section
[Verifying authenticity](#echtheit-pruefen).

## Step 1: Set the version

`version.php` in the root directory is the only place where the core version is
defined. Everything else derives from it, including the name of the release
archives when the build is started without a tag.

| Field | Meaning |
| --- | --- |
| `$OC_Version` | Four-part version number, for example `[11, 1, 1, 0]`. According to the comment in the file, the fourth part is explicitly **not** part of the public version number; it triggers database updates between pre-releases |
| `$OC_VersionString` | The human-readable version, for example `11.1.2`. The release workflow reads this value when it is not given a version |
| `$OC_VersionCanBeUpgradedFrom` | The oldest versions from which an upgrade is allowed |
| `$OC_Channel` | Release channel, `bwtech` in the repository. The build overwrites it with the value of `RELEASE_CHANNEL` |
| `$OC_Build` | Empty in the repository. The build writes the timestamp and commit here |
| `$vendor` | Publisher of the package |

When you bump the version, change the third part of `$OC_Version` and
`$OC_VersionString` together. They must not drift apart; otherwise the
instance reports a different version after the update than the one in the
archive name.

## Step 2: Write the changelog

Every change gets its own file in the `changelog/unreleased/` directory.
`changelog/TEMPLATE` and `changelog/README.md` describe the format and the
allowed types: a header line with type and title, then a descriptive
paragraph, and finally the related links. The types are `Bugfix`, `Change`,
`Enhancement`, and `Security`.

`CHANGELOG.md` summarizes these entries per version. The top section is
`[Unreleased]` and collects what goes into the next version; with the release,
it becomes a section with the version number and date. For the entries
themselves, `changelog/README.md` describes moving them from `unreleased/` into
a folder named `<version>_<yyyy-mm-dd>`.

`CHANGELOG.md` and `README.md` are **not** included in the release: the build
removes both from the archive and records them in `removed-release-files.txt`.
The list of changes is in the release notes on GitHub instead.

## Step 3: Check the prerequisites

The release build has one gate where it always stops: the minified files. In
production, the server delivers the `.min` version next to the JavaScript and
CSS files from `core/`, `settings/`, and `apps/`. If it differs from the
source, the release would ship old code. So before tagging, run:

```bash
make minify-assets
git status --porcelain -- '*.min.js' '*.min.css'
```

The second command must print nothing. If it reports anything, the generated
files belong in the same commit. The tool versions matter: the workflow and the
check use `terser@5.49.1` and `clean-css-cli@5.6.3`. Other versions produce
different bytes and therefore a difference that trips the gate.

The other checks (commit conventions, PHP unit tests, and the upgrade test of
an existing installation) run **neither** on pushes to `main` **nor** in pull
requests: `.github/workflows/ci.yml` only reacts to a manual start (*Run
workflow*), to a `v*` tag, and once a week to its built-in schedule (Mondays at
04:17 UTC). The same applies to the code style check, the documentation build,
and the Market bundle, just without the weekly run.

So on the tag, the checks do run, but in their own workflow runs next to the
release build, not as its precondition. A red check run does not stop the
release. To be on the safe side, start the CI by hand before tagging and wait
for the result.

## Step 4: Set the tag

The workflow reacts to every tag that starts with `v`:

```bash
git tag -a v11.1.2 -m "owncloud.online 11.1.2"
git push origin v11.1.2
```

This starts the build. The workflow takes the version from the tag name
without the leading `v`. If no tag is involved or the name is `main` or
`master`, it reads `$OC_VersionString` from `version.php`. If neither yields a
version, the build stops with an error.

You can also start a build by hand (*workflow_dispatch*). It then accepts two
inputs: a different version, and the option to also create a GitHub release
from the result. Without this option, the files stay attached to the workflow
run and are not published.

The build runs on Ubuntu with PHP 8.4 and Node.js 20. The actual build is a
call to `make dist-dir RELEASE_CHANNEL=bwtech`; the workflow then removes
development and tool files from the result and packs it.

## What is in the archive

Both archives contain a single directory, `owncloud/`, which is ready to use
once unpacked: the core with its PHP dependencies, the bundled core apps in
`apps/`, and the Market app in `apps-external/market/`. No other apps are
included; the manifest states this explicitly.

Test and development files are not included. They are removed in two steps:
`make dist-dir` does not copy `tests/` and `l10n/` in the first place and
removes folders such as `test`, `doc`, or `examples` from `apps/`,
`core/vendor/`, and `lib/composer/`. The workflow then removes
`node_modules/`, `.github/`, editor and tool folders, and individual files such
as `phpunit.xml`, `phpstan.neon`, `phpcs.xml`, `package-lock.json`, or
`yarn.lock`.

Only the second step is recorded: `removed-release-files.txt` lists only its
paths. In 11.1.2 that is 20 entries, starting with `README.md` and
`CHANGELOG.md`. Anything that `make dist-dir` already leaves out does not
appear there, so the file does not answer every question about a missing file.

`version.php` in the archive differs from the repository in one place:
`$OC_Build` contains the build time and commit, while the field is empty in the
repository. The build also rewrites `$OC_Channel`, but with
`RELEASE_CHANNEL=bwtech` it contains the same value as in the repository.

## Release artifacts

| File | Contents |
| --- | --- |
| `owncloud-online-<version>.tar.gz` | The server as a tar archive, about 62 MB in 11.1.2 |
| `owncloud-online-<version>.zip` | The same content as a ZIP file, about 70 MB, for environments without tar |
| `SHA256SUMS.txt` | SHA256 checksums of the two archives and the JSON files |
| `sbom-owncloud-online-<version>.cdx.json` | Bill of materials of all shipped components in CycloneDX format |
| `release-manifest.json` | Product name, version, commit, PHP version of the build, and the note that no additional apps are included |
| `removed-release-files.txt` | List of the paths the workflow removed from the archive after `make dist-dir` |

## Verifying authenticity {#echtheit-pruefen}

Start with the checksums. With all files in the same directory, run:

```bash
sha256sum -c SHA256SUMS.txt
```

If you downloaded only one file, the other lines report "No such file or
directory". In that case, run:

```bash
sha256sum --ignore-missing -c SHA256SUMS.txt
```

`SHA256SUMS.txt` covers four files: the two archives, `release-manifest.json`,
and the SBOM. Neither `removed-release-files.txt` nor the checksum file itself
is listed. And the checksums only prove that the download arrived unaltered,
not who built it.

For the origin, there is the build provenance attestation (Sigstore, keyless
through OIDC), which the workflow issues for the archives and the SBOM:

```bash
gh attestation verify owncloud-online-11.1.2.tar.gz \
  --repo BWTECH-github/owncloud.online
```

It ties the file to the workflow run that created it. Note: both the SBOM and
the attestation are marked as "allowed to fail" in the workflow. If one of them
is missing from a release, that is not a sign of tampering but of a failed
step; the checksums remain.

To see which state an unpacked archive contains, run:

```bash
grep -E 'OC_VersionString|OC_Build' owncloud/version.php
```

The commit in `$OC_Build` must match the one in `release-manifest.json`.

## Checks after installing

On a new installation:

```bash
sudo -u www-data php8.4 occ status
sudo -u www-data php8.4 occ app:list
```

`occ status` must report the same version as the archive name. The code
signature check (`occ integrity:check-core`) is **not** a useful test here: the
release channel `bwtech` is one of the channels for which
`lib/private/IntegrityCheck/Checker.php` does not enforce the check, and the
release build accordingly ships no signature. The command therefore exits
before it even looks for signature data: no output, exit code 0. A silent run
proves nothing here. The checksums in the section above verify the download.

When you update an existing installation, turn on maintenance mode before you
replace the directory, so that nobody reaches an instance whose code is already
new while its database is still old. `occ upgrade` does turn maintenance mode
on by itself, but only when it runs, which is after the replacement.
Maintenance mode that was already on stays on afterwards (`Maintenance mode is
kept active`), and you have to turn it off by hand at the end:

```bash
sudo -u www-data php8.4 occ maintenance:mode --on
# only now copy in the unpacked directory
sudo -u www-data php8.4 occ upgrade
sudo -u www-data php8.4 occ maintenance:repair
sudo -u www-data php8.4 occ maintenance:mode --off
```

Backups, the order of the steps, and rolling back are covered in
[Backups and updates](../administration/backups-updates.en.md).

## Apps are not part of the release

Since the archive contains only the core apps and the Market app, install all
other apps afterwards: in the web interface in the sidebar under **Menu** →
**Market** (only administrators see this entry), or on the command line.

```bash
# list available apps
sudo -u www-data php8.4 occ market:list

# install an app from the Marketplace
sudo -u www-data php8.4 occ market:install <app_id>

# install a package you already have
sudo -u www-data php8.4 occ market:install --local /path/to/app.tar.gz

# install updates
sudo -u www-data php8.4 occ market:upgrade --all
```

After a server update, it is worth checking the apps: `occ app:list` shows
enabled and disabled apps, `occ market:upgrade --list` the available updates.
See [Apps and Marketplace](../administration/apps-market.en.md) for details.

## Building locally

The build step itself does not need the CI. You need `composer`, `node`, and
`yarn` (see the top of the `Makefile`) as well as PHP 8.4:

```bash
make minify-assets
make dist-dir RELEASE_CHANNEL=bwtech
```

The result is in `build/dist/owncloud`. It matches the state before the second
cleanup step and before packing; only the workflow creates the removal list
and the archives. A local build is never byte-identical to the published
archive anyway: `$OC_Build` contains the build time.

Without `RELEASE_CHANNEL=bwtech`, the build writes the default value `git` to
`version.php`.

## What stays internal

Publishing the app packages to the Marketplace is an internal step and cannot
be traced from outside.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| The build stops with "Stale or uncommitted .min siblings detected" | A JavaScript or CSS file was changed without regenerating the `.min` version next to it | Run `make minify-assets` and commit the generated files, using `terser@5.49.1` and `clean-css-cli@5.6.3`; other versions produce different bytes |
| The build stops because it cannot determine a version | Neither the tag nor the input provides a version, and `version.php` does not yield one | Enter a version when starting the run, or set `$OC_VersionString` in `version.php` |
| The run succeeded, but there is no release | The run was started by hand without the option to create a release; the workflow publishes only for a tag or with that option | Set a tag, or run again with the option set; the files of the earlier run stay attached to that run |
| The archive name shows a different version than `version.php` | The tag takes precedence; `version.php` is only the fallback | Update `version.php` before tagging, then set the tag again |
| `sha256sum -c` reports "No such file or directory" | Only some of the release files were downloaded | Check with `--ignore-missing` |
| `sha256sum -c` reports "FAILED" | Incomplete or altered download | Download the file again; if the error persists, do not use the file |
| The SBOM or the build attestation is missing from the release | Both steps are allowed to fail without stopping the build | Use the checksums; to get the missing files, run the build again |
| After the replacement, `occ` reports "require upgrade - only a limited number of commands are available" | The code is new, the database is still old | Run `occ upgrade`; the command is available in this state, see [Backups and updates](../administration/backups-updates.en.md) |
| `occ integrity:check-core` prints nothing | Releases from this workflow are not signed; for the `bwtech` channel, the core therefore does not enforce the check and skips it | Expected behavior, not proof of anything about the archive. Verify authenticity with `SHA256SUMS.txt` and the build attestation |
| Apps are missing after the update | The release ships only the core apps and the Market app | Install the apps from the Marketplace, see above |
| `occ market:install` reports that installing apps is not supported | The web server user cannot write to the app directory | Correct the permissions of the app directory |
