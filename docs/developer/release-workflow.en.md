# Building a release

A release of owncloud.online consists of two archives of the server and the
files you need to verify their contents and origin. It is not built by hand: a
Git tag triggers the workflow `.github/workflows/release-owncloud-online.yml`.
It calls the build script `build/baue-release.sh`, which creates the archives
with checksums and a manifest, adds a software bill of materials (SBOM), issues
a build provenance attestation, and publishes everything as a GitHub release.
Finished releases are at
<https://github.com/BWTECH-github/owncloud.online/releases>; the current
version is 11.1.2.

If you do not build anything and only want to verify a downloaded archive, you
only need the section [Verifying authenticity](#echtheit-pruefen).

## Step 1: Set the version

`version.php` in the root directory is the only place where the core version is
defined. Everything else derives from it, including the name of the release
archives.

| Field | Meaning |
| --- | --- |
| `$OC_Version` | Four-part version number, for example `[11, 1, 2, 0]`. According to the comment in the file, the fourth part is **not** part of the public version number; it triggers database updates between pre-releases and the final release |
| `$OC_VersionString` | The human-readable version, for example `11.1.2`. The tag and the input of a manual run must name exactly this value, otherwise the build stops |
| `$OC_VersionCanBeUpgradedFrom` | The oldest versions from which an upgrade is allowed |
| `$OC_Channel` | Release channel, `bwtech` in the repository. The build overwrites it with the value of `RELEASE_CHANNEL` |
| `$OC_Build` | Empty in the repository. The build writes the timestamp and commit here |
| `$vendor` | Publisher of the package |

When you bump the version, change the third part of `$OC_Version` and
`$OC_VersionString` together. If they drift apart, the instance reports a
different version after the update than the one in the archive name.

## Step 2: Write the changelog

Every change gets its own file in the `changelog/unreleased/` directory.
`changelog/TEMPLATE` and `changelog/README.md` describe the format and the
allowed types: a header line with type and title, then a descriptive
paragraph, and finally the related links. The types are `Bugfix`, `Change`,
`Enhancement`, and `Security`.

`CHANGELOG.md` summarizes the entries per version. The file starts with a
table of contents, followed by one section per version, newest first, for
example "Changelog for owncloud.online [11.1.2] (2026-12-09)" with the parts
*Summary* and *Details*. For the release, the preparing commit
(`chore(release): prepare <version>`) moves the entries from
`changelog/unreleased/` into a new section at the top, adds it to the table of
contents, and removes the moved files from `unreleased/`. `changelog/README.md`
also describes folders named `<version>_<yyyy-mm-dd>`; there are no such
folders for the 11.x versions.

`CHANGELOG.md` and `README.md` are **not** included in the release: the build
removes both from the archive and records them in `removed-release-files.txt`.
The release notes on GitHub summarize the changes for operators; the full list
is in `CHANGELOG.md` in the repository.

## Step 3: Check the prerequisites

The release build stops at several gates no matter what. You can check two of
them yourself before tagging.

The first one is the version: the tag, the input of a manual run, and
`$OC_VersionString` must match (see [Step 4](#step-4-set-the-tag)).

The second one is the minified files and the build stamp `core/asset-stamp`.
In production, the server delivers the `.min` version next to the JavaScript
and CSS files from `core/`, `settings/`, and `apps/`. If it differs from the
source, the release would ship old code; an outdated stamp would keep browsers
on the old version. So before tagging, run:

```bash
make minify-assets
git status --porcelain -- '*.min.js' '*.min.css' core/asset-stamp
```

The second command must print nothing. If it lists files, commit them together
with the source change. `bash build/pruefe-minifikate.sh` compares the minified
files by checksum and lists outdated ones; see
[Minified sibling files](index.en.md#minified-sibling-files). The tool versions
matter: the build script and the check use `terser@5.49.1` and
`clean-css-cli@5.6.3`. Other versions produce different bytes and therefore a
difference that trips the gate.

The other checks (commit format, code style, unit and JavaScript tests, the
upgrade test of an existing installation, the documentation build, and the
Market bundle) run neither on pushes to `main` nor in pull requests.
`.github/workflows/ci.yml` starts only on request (*Run workflow*), for a `v*`
tag, and every Monday at 04:17 UTC; `lint-and-codestyle.yml`, `docs.yml`, and
`market-bundle.yml` do the same without the weekly run. So they run alongside
the tag, but in workflow runs of their own next to the release build, not as a
condition for it: a red check run does not stop the release. Start the check
runs by hand before tagging and wait for the result.

## Step 4: Set the tag {#step-4-set-the-tag}

The workflow reacts to every tag that starts with `v`:

```bash
git tag -a v11.1.2 -m "owncloud.online 11.1.2"
git push origin v11.1.2
```

This starts the build. The workflow takes the version from the tag name
without the leading `v`. `build/baue-release.sh` compares it with
`$OC_VersionString` and stops if they differ, for example with
"Soll-Version 11.1.3 passt nicht zu version.php (11.1.2)." (target version does
not match version.php).

You can also start a build by hand (*Run workflow*). It then accepts two
inputs: a version and the option *Create a GitHub Release with the generated
files*. If you leave the version empty, the build uses `$OC_VersionString` from
`version.php`; a version you enter must match that value. With the option, a
release is created under the tag `v<version>`. Without the option, the files
are not published; they stay attached to the workflow run for seven days.

The build runs on Ubuntu with PHP 8.4 and Node.js 20. The workflow installs
`terser@5.49.1` and `clean-css-cli@5.6.3` and then calls
`build/baue-release.sh`. The script works through these steps and stops at the
first error:

1. Version gate: the tag, the input, and `$OC_VersionString` must match.
2. Minify gate: `make minify-assets`; afterwards,
   `git status --porcelain -- '*.min.js' '*.min.css' core/asset-stamp` must
   print nothing.
3. PHP dependencies without development packages: delete `lib/composer`, then
   `composer install --no-dev`. If the call fails, the script tries again, up
   to five times in total, each time with an empty `lib/composer`.
4. `make -o build/node_modules dist-dir RELEASE_CHANNEL=bwtech`.
   `-o build/node_modules` skips `yarn install`: `core/vendor` is checked in
   and is only copied. Apps in `apps-external/` with a `composer.json` get their
   autoloader `vendor/autoload.php`.
5. Remove development and tool files, write `release-manifest.json`, pack both
   archives, and create `SHA256SUMS.txt`.
6. Check the finished archive: it contains only the `owncloud/` directory and
   all required files such as `version.php`, `occ`, `.htaccess`, the
   autoloader, and the Market app, but neither `config/config.php` nor any
   content in `data/`; `version.php` in the archive names the built version,
   and the checksums match.

The workflow then creates the SBOM, adds its checksum to `SHA256SUMS.txt`,
issues the build provenance attestation, and creates the release.

## What is in the archive

Both archives contain a single directory, `owncloud/`, with everything the
installation needs: the core with its PHP dependencies, the bundled core apps
in `apps/`, and the Market app in `apps-external/market/`. No other apps are
included; the manifest says so.

Test and development files are removed in two steps:
`make dist-dir` does not copy `tests/` and `l10n/` and removes folders such as
`test`, `doc`, or `examples` from `apps/`, `apps-external/`, `core/vendor/`,
and `lib/composer/`. `build/baue-release.sh` then removes `node_modules/`,
`.github/`, `vendor-bin/`, editor and tool folders, and individual files such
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
| `removed-release-files.txt` | List of the paths `build/baue-release.sh` removed from the archive after `make dist-dir` |

## Verifying authenticity {#echtheit-pruefen}

Start with the checksums. If all release files are in the same directory, this
is enough:

```bash
sha256sum -c SHA256SUMS.txt
```

If you downloaded only some of the files, `sha256sum` reports "No such file or
directory" for the others. In that case, run:

```bash
sha256sum --ignore-missing -c SHA256SUMS.txt
```

`SHA256SUMS.txt` covers four files: the two archives, `release-manifest.json`,
and the SBOM. Neither `removed-release-files.txt` nor the checksum file itself
is listed. The checksums only prove that the download arrived unaltered, not
who built it.

For the origin, there is the build provenance attestation (Sigstore, keyless
through OIDC), which the workflow issues for the archives and the SBOM. Verify
it with the GitHub CLI:

```bash
gh attestation verify owncloud-online-11.1.2.tar.gz \
  --repo BWTECH-github/owncloud.online
```

It ties the file to the workflow run that created it. For a release, the SBOM
is mandatory: if it is missing, the run stops before publishing ("Kein Release
ohne SBOM.", no release without an SBOM). The attestation, on the other hand,
is allowed to fail; the run only reports a warning. If it exists, the workflow
verifies it itself before publishing. If it is missing from a release, only the
checksums remain, and they do not prove the origin.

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
replace the directory. Otherwise someone may reach an instance whose code is
already new while its database is still old. `occ upgrade` does turn
maintenance mode on by itself, but only when it runs, which is after the
replacement. Maintenance mode that was
already on stays on afterwards (`Maintenance mode is kept active`), and you
have to turn it off by hand at the end:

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

The Marketplace shows some apps only with the key of a support contract. You
get the key from BW-Tech GmbH and enter it in the Market under **Settings** →
**Support contract**, see
[Market: support contract](../plugins/apps/market.en.md#api-schluessel).

When you update an existing installation, `occ upgrade` uses the Market app to
fetch matching versions of the installed apps from the Marketplace, provided
the server can reach the Marketplace and `upgrade.automatic-app-update` is not
set to `false`. Check the apps afterwards: `occ app:list` shows enabled and
disabled apps, `occ market:upgrade --list` the updates still available. See
[Apps and Marketplace](../administration/apps-market.en.md) for details.

## Building locally

The build step itself does not need the CI. A local build calls the same script
as the workflow, from the root of a Git working tree:

```bash
bash build/baue-release.sh
```

Without arguments, the script takes the version from `version.php`; with
`--version <X.Y.Z>` and `--tag v<X.Y.Z>`, it checks the same matches as the
workflow. You need PHP 8.4, Composer v2, `make`, `rsync`, `tar`, `zip`,
Node.js, and the minifiers from step 3. As `root`, the script stops unless
`COMPOSER_ALLOW_SUPERUSER=1` is set: Composer would otherwise run without its
plugins, and the package would differ from the workflow's build.

The script deletes `lib/composer` and installs the PHP dependencies without
development packages. This way, the package contains no development
dependencies from `make install-composer-deps` and no leftovers from earlier
runs. To continue developing afterwards, restore the development dependencies
with `make install-composer-deps`.

The result is in `build/release-artifacts/`: both archives,
`release-manifest.json`, `removed-release-files.txt`, and `SHA256SUMS.txt`. The
unpacked state is in `build/release/owncloud-online/owncloud`. Only the
workflow creates the SBOM and the attestation. A local build is never
byte-identical to the published archive anyway: `$OC_Build` contains the build
time.

If you run `make dist-dir` without the script and without
`RELEASE_CHANNEL=bwtech`, the build writes the default value `git` to
`version.php`.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| The build stops with "Veraltete oder unversionierte .min-Geschwister oder Stempel - 'make minify-assets' ausführen und einchecken." (outdated or unversioned .min siblings or stamp) | A JavaScript or CSS file was changed without regenerating the `.min` version next to it, or `core/asset-stamp` is not committed | Run `make minify-assets` and commit the generated files including `core/asset-stamp`, using `terser@5.49.1` and `clean-css-cli@5.6.3`; other versions produce different bytes |
| The build stops with "Soll-Version … passt nicht zu version.php (…)" | The tag or the input names a different version than `$OC_VersionString` | Update and commit `version.php`, then set the tag again; for a manual run, leave the input empty or correct it |
| The build stops with "version.php liefert keinen $OC_VersionString." | `version.php` contains no readable version | Set `$OC_VersionString` in `version.php` |
| The build stops with "Bau als root ohne COMPOSER_ALLOW_SUPERUSER=1 …" | The script runs as `root` | Build as a regular account, or set `COMPOSER_ALLOW_SUPERUSER=1` |
| The build stops with "Composer-Abhängigkeiten nach fünf Anläufen nicht vollständig" | The dependencies could not be downloaded even after five attempts | Check the network connection and run the build again |
| The run succeeded, but there is no release | The run was started by hand without the option to create a release; the workflow publishes only for a tag or with that option | Set a tag, or run again with the option set; the files of the earlier run stay attached to that run for seven days |
| The run stops before publishing with "Kein Release ohne SBOM." | The SBOM step failed | Run the build again |
| `sha256sum -c` reports "No such file or directory" | Only some of the release files were downloaded | Check with `--ignore-missing` |
| `sha256sum -c` reports "FAILED" | Incomplete or altered download | Download the file again; if the error persists, do not use the file |
| The build attestation is missing from the release | This step is allowed to fail without stopping the build | Use the checksums; to get an attestation, run the build again |
| After the replacement, `occ` reports "owncloud.online or one of the apps require upgrade - only a limited number of commands are available" | The code is new, the database is still old | Run `occ upgrade`; the command is available in this state, see [Backups and updates](../administration/backups-updates.en.md) |
| `occ integrity:check-core` prints nothing | Releases from this workflow are not signed; for the `bwtech` channel, the core therefore does not enforce the check and skips it | Expected behavior, not proof of anything about the archive. Verify authenticity with `SHA256SUMS.txt` and the build attestation |
| Apps are missing after the update | The release ships only the core apps and the Market app | Install the apps from the Marketplace, see above |
| `occ market:install` reports "Installing apps is not supported because the app folder is not writable." | The web server user cannot write to the app directory | Correct the permissions of the app directory |
