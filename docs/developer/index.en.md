# Development

owncloud.online is file storage, sharing, and collaboration on your own server,
built for PHP 8.4 and maintained by BW-Tech GmbH.

The source code is at <https://github.com/BWTECH-github/owncloud.online>, the
release packages at
<https://github.com/BWTECH-github/owncloud.online/releases>. The current
version is 11.1.3 (`version.php`).

## Repository layout

| Directory | Contents |
| --- | --- |
| `core/` | Application bootstrap, templates, JavaScript, and CSS of the core. The core's `occ` commands are in `core/Command` |
| `lib/private/` | Implementation, namespace `OC\`. Not a stable API: apps should not rely on it |
| `lib/public/` | The stable API for apps, namespace `OCP\`. Every new method needs an `@since` tag; `build/OCPSinceChecker.php` checks this |
| `lib/private/OCO/` | owncloud.online additions, namespace `OCO\` (registered in `composer.json`) |
| `settings/` | Personal settings and admin pages |
| `apps/` | Bundled apps: `comments`, `dashboard` (the start page), `dav`, `federatedfilesharing`, `federation`, `files`, `files_external`, `files_sharing`, `files_trashbin`, `files_versions`, `oco_mcp`, `provisioning_api`, `systemtags`, `updatenotification`. An app's own `occ` commands live in `apps/<id>/lib/Command` |
| `apps-external/market/` | The Market app, which installs apps from the Marketplace. It has its own repository, [BWTECH-github/market](https://github.com/BWTECH-github/market), and belongs in the release package |
| `ocs/`, `ocs-provider/`, `ocm-provider/` | The OCS API and the endpoints for federated sharing |
| `config/` | `config.sample.php` with every key and its explanation. Your own `config.php` is created during installation and is not versioned |
| `core/l10n/`, `settings/l10n/` | Translations as `.json` and `.js`, maintained directly in the repository. `l10n/` only holds the helper scripts |
| `core/vendor/` | JavaScript libraries of the web interface. Checked in on purpose, so an installation from the Git tree has a working interface without Node tools |
| `lib/composer/` | Composer's target directory (`vendor-dir` in `composer.json`), not versioned |
| `vendor-bin/` | A separate Composer installation per tool: `owncloud-codestyle`, `php_codesniffer`, `phan`, `phpstan`, `behat` |
| `tests/` | PHPUnit in `tests/lib`, `tests/Core`, `tests/Settings`; Karma configuration `tests/karma.config.js`; Behat in `tests/acceptance`; browser tests in `tests/js` |
| `build/` | Build and test scripts, including `build/autotest.sh`, `build/minify-assets.sh`, and the release build `build/baue-release.sh`; `build/package.json` holds the Node dependencies |
| `changelog/` | Changelog entries; new entries go into `changelog/unreleased/` |
| `docs/` | This documentation (MkDocs, configuration in `mkdocs.yml`) |
| `.github/workflows/` | The CI |

## Requirements

| Tool | Version | Used for |
| --- | --- | --- |
| PHP | 8.4 | `composer.json` requires `>=8.4` and pins `platform.php` to 8.4 |
| Composer | v2 | Dependencies and autoloader |
| Node.js | 14.17 or later; the CI uses 20, and 22 for the Market bundle and the check of the JavaScript dependencies | Minifiers, the build stamp, the language file check, and JavaScript tests |
| Yarn | 1.0 or later | Installs the Node dependencies from `build/package.json` |
| Git | Any | Checking out and submitting |

You need the PHP extensions from the `require` block of `composer.json`:
`apcu`, `ctype`, `curl`, `exif`, `fileinfo`, `gd`, `iconv`, `imagick`, `intl`,
`json`, `libxml`, `mbstring`, `memcached`, `pdo`, `posix`, `simplexml`, `zip`.
Add the driver for the database you use; `pdo_sqlite` is enough to get started.

The JavaScript tests also need Firefox: `tests/karma.config.js` starts
`FirefoxHeadless`.

## Getting the dependencies

```bash
git clone https://github.com/BWTECH-github/owncloud.online.git
cd owncloud.online
make install-composer-deps
```

`make install-composer-deps` runs `composer install` including the development
dependencies and puts everything into `lib/composer/`. That is also where
PHPUnit ends up (`lib/composer/phpunit/phpunit/phpunit`), which the test
targets use.

The check tools come from separate installations in `vendor-bin/`:

```bash
make vendor-bin-deps
```

This installs php-cs-fixer, PHP_CodeSniffer, Phan, PHPStan, and Behat. The code
style job (`.github/workflows/lint-and-codestyle.yml`) runs exactly these two
commands.

For JavaScript tests and the minifiers:

```bash
make install-nodejs-deps
```

This runs `yarn install` in the `build/` directory.

`make` without a target fetches the Composer and Node dependencies in one step.
`make help` lists the common targets; `vendor-bin-deps`, `minify-assets`,
`pruefe-l10n`, and `test-js-browser` are not listed there. `make clean` removes
dependencies, test results, and the build directory.

!!! warning "`make clean` deletes `core/vendor`"
    `core/vendor` contains security fixes applied to bundled third-party
    libraries, most importantly the jQuery backport for
    CVE-2020-11022/11023. A subsequent `yarn install` does not bring them
    back; they have to be applied again. For the current state, see the
    "Frontend libraries" section of
    [CVE status and security fixes](../administration/upstream-cve-status.en.md#frontend-libraries).

## A development instance

You can install the checkout directly with `occ`:

```bash
php8.4 occ maintenance:install \
  --database sqlite \
  --admin-user admin \
  --admin-pass 'PleaseChooseYourOwnPassword' \
  --data-dir "$(pwd)/data"
```

SQLite is enough for daily work. For MySQL, MariaDB, or PostgreSQL, add
`--database-host`, `--database-name`, `--database-user`, and
`--database-pass`; the CI sets it up the same way
(`.github/workflows/php-unit.yml`).

!!! note "Why there is no `sudo -u www-data` here"
    In the other chapters, `occ` calls usually start with `sudo -u www-data`
    because a web server runs the instance there. A development checkout
    belongs to your own account: a call as `www-data` would create files with
    a different owner in your working tree. If you run the instance through
    Apache or nginx, use the `sudo -u www-data` form again.

The start page (`dashboard`) is enabled after the installation. Enable the
other bundled apps one by one. The CI uses the same selection:

```bash
php8.4 occ app:enable files_sharing
php8.4 occ app:enable files_trashbin
php8.4 occ app:enable files_versions
php8.4 occ app:enable provisioning_api
php8.4 occ app:enable federation
php8.4 occ app:enable federatedfilesharing
```

PHP's built-in server is enough to try things in the browser:

```bash
php8.4 -S localhost:8080 -t .
```

This is a development server only. The CI's upgrade job checks an instance
the same way (`.github/workflows/upgrade-test.yml`): `status.php` and
`/index.php/login` must answer with 200, and the PHP server's output must not
contain a fatal PHP error (`PHP Fatal`, `Uncaught`).

Two keys in `config/config.php` help during development:

```php
'debug' => true,
'loglevel' => 0,
```

`debug` shows exceptions with their stack trace in the web interface.
`config.sample.php` warns against setting this on a production system: a stack
trace can contain passwords in plain text. `loglevel` 0 also writes debug
messages to the log, see
[Server log and error messages](../administration/logging.en.md).

Check the state:

```bash
php8.4 occ status
php8.4 occ app:list
```

## Adding apps from the Marketplace

Everything that is not in the repository comes from the Marketplace
(marketplace.owncloud.online): in the web interface in the sidebar under
**Menu** → **Market** (administrators only), or on the command line.

```bash
php8.4 occ market:install <app_id>
```

If you have a package as a `.tar.gz` file, such as a plugin you built
yourself, install it without going through the Marketplace:

```bash
php8.4 occ market:install --local /path/to/app.tar.gz
```

On a server installation, the same call is:

```bash
sudo -u www-data php8.4 occ market:install <app_id>
```

The Marketplace shows some apps only with the key of a support contract (API
key). You get the key from BW-Tech GmbH;
[Market: support contract](../plugins/apps/market.en.md#api-schluessel)
explains where to enter it. [Managing apps](../administration/apps-market.en.md)
covers app management in general.

## Tests {#tests}

| Command | What it runs | In the CI |
| --- | --- | --- |
| `make test-php-unit` | PHPUnit over `tests/`, driven by `build/autotest.sh`; database through `TEST_DATABASE` (default `sqlite`) | yes, job *PHP Unit* |
| `make test-php-style` | php-cs-fixer as a dry run, PHP_CodeSniffer for `tests/acceptance` and `tests/TestHelpers`, plus `build/OCPSinceChecker.php` | yes, job *PHP Code Style* |
| `make test-php-phpstan` | PHPStan over `apps core settings lib/private lib/public ocs ocs-provider` | yes, job *PHP Code Style* |
| `make test-php-phan` | Phan with `.phan/config.php` | yes, job *PHP Code Style* |
| `make test-js` | Karma and Jasmine according to `tests/karma.config.js` | yes, job *JS Unit* |
| `make pruefe-l10n` | Checks all language files (`build/pruefe-l10n.js`) and the build stamp (`build/asset-stempel.js --pruefen`) | yes, job *Sprachdateien und Build-Stempel prüfen* |
| `make minify-assets` | Regenerates the `.min` sibling files and the build stamp, see below | no; the release build compares |
| `make test-js-browser` | Checks in a real Chromium that the fixes for select2 (CVE-2016-10744), jQuery UI (CVE-2021-41182 to -41184), and jQuery 2.1.4 (CVE-2015-9251, CVE-2019-11358) work; needs Playwright (`PLAYWRIGHT_MODULE` or `node_modules/playwright`) | no |
| `make test-acceptance-api`, `-cli`, `-webui` | Behat through `tests/acceptance/run.sh` | no |

A single test file, in the form given by `make help`:

```bash
make test-php-unit TEST_DATABASE=mysql TEST_PHP_SUITE=path/to/testfile.php
```

The CI runs the unit tests against SQLite, MySQL 8.0, MariaDB 10.6 and 10.11,
and PostgreSQL 16. The runs other than SQLite are limited to the `DB` group;
the SQLite run covers everything else.

!!! warning "`make test-php-unit` touches your configuration"
    `build/autotest.sh` moves an existing `config/config.php` to
    `config/config-autotest-backup.php` and restores it on exit. If the run
    is killed, your configuration stays under that name and you have to rename
    it back by hand.

The Behat targets need a running instance with the `testing` app, which this
repository does not include. No CI job runs them. Without `TEST_SERVER_URL`,
`tests/acceptance/run.sh` starts its own PHP development server.

Besides the test targets, the CI runs checks that are easy to miss. They live
in the building block `.github/workflows/security-net.yml`, which `ci.yml` and
`lint-and-codestyle.yml` call (job *Security Net*):

* `composer audit --locked` for the repository itself and for
  `apps/oco_mcp` and `apps-external/market`. A new or upgraded dependency with
  a known security advisory fails the CI.
* `node build/pruefe-js-abhaengigkeiten.js` checks the shipped JavaScript
  libraries in `core/vendor`, the Market app's bundle, and `build/yarn.lock`
  against the OSV database. A finding in a shipped library fails the run unless
  it is listed with a reason in `build/js-advisories-ausnahmen.json`; findings
  in development tools only show up as warnings.
* The standalone tests of the `oco_mcp` app (`apps/oco_mcp/tests/`:
  `basic_auth_test.php`, `security_test.php`, `write_access_test.php`, and
  `safety_test.php`). They run without an instance, and you can run them
  locally the same way.

If you work on `apps-external/market/`: `.github/workflows/market-bundle.yml`
rebuilds `js/market.bundle.js` from `src/` and fails the job if the checked-in
bundle differs.

## Code style

The reference is php-cs-fixer with the rule set from
`vendor-bin/owncloud-codestyle`, configured in `.php-cs-fixer.dist.php`. It
checks the core and the bundled apps except `dashboard` and `oco_mcp`;
`apps-external`, `build`, `data`, and `lib/composer` are excluded.

```bash
make test-php-style      # checks, changes nothing
make test-php-style-fix  # fixes what can be fixed automatically
```

Both targets pass `--allow-risky yes`. If you run php-cs-fixer by hand without
this option, your result differs from the CI's.

Two rules the formatter does not enforce:

* New methods in `lib/public/` need an `@since` tag.
  `build/OCPSinceChecker.php` runs in `make test-php-style` and also at the
  start of every `build/autotest.sh` run.
* Code and identifiers in English; for PHP 8.4, the points in
  [PHP 8.4 compatibility](php84-compat.en.md) apply.

## Minified sibling files {#minified-sibling-files}

`TemplateLayout::preferMinified()` serves `foo.min.js` as soon as it sits next
to `foo.js`, limited to paths below the server directory (`OC::$SERVERROOT`).
If you change a `.js` or `.css` file and leave the `.min` file next to it as it
is, nothing changes in what the server delivers.

On top of that comes the build stamp `core/asset-stamp`.
`lib/private/TemplateLayout.php` mixes it into the `?v=` parameter of every
script and stylesheet address. Browsers keep these files in their cache for
half a year; only a new stamp brings a change with the same version number to
them. The stamp is a checksum over the `.min` files and the language files and
contains no time: the same sources give the same stamp.

So the rule is: **after every change to JavaScript or CSS**, run

```bash
make minify-assets
```

and commit the result, including `core/asset-stamp`. The target calls
`build/minify-assets.sh`. It generates the sibling files for `core/js`,
`core/search/js`, `settings/js`, `apps/*/js`, the matching CSS directories, and
a few individually listed files from `core/vendor`; `tests/`, finished bundles
(`*.bundle.js`), and `apps-external` are skipped. It then checks the language
files with `build/pruefe-l10n.js` and writes the stamp with
`build/asset-stempel.js`. Without Node.js, or with a broken language file, it
stops without setting the stamp.

If you only changed language files, the stamp is enough:

```bash
node build/asset-stempel.js
```

Two ways to check that everything matches:

* `bash build/pruefe-minifikate.sh` regenerates the minified files in one run
  and compares checksums instead of the Git status. Exit code 0: everything
  matches. 1: the script lists the outdated files under "Veraltete Minifikate
  (neu erzeugt, bitte einchecken)" (outdated minified files, regenerated,
  please commit); the new versions are already in your working tree. 2: the
  minifier itself failed, so the result means nothing. Comparing checksums
  does not report files that Git only considers changed because of different
  line endings.
* `node build/asset-stempel.js --pruefen` compares the checked-in stamp with
  the tree and exits with 1 if it does not match.

The CI checks the stamp in the workflow `.github/workflows/l10n.yml`, job
*Sprachdateien und Build-Stempel prüfen*. It runs on every push that changes
language files, `.min` files, or the stamp. The release build compares the
minified files themselves: `build/baue-release.sh` runs `make minify-assets`
and stops as soon as

```bash
git status --porcelain -- '*.min.js' '*.min.css' core/asset-stamp
```

prints anything afterwards.

Use the same minifiers as the CI, otherwise you get different bytes:

```bash
npm install -g terser@5.49.1 clean-css-cli@5.6.3
```

`make install-nodejs-deps` installs both in the same versions
(`build/package.json`). The script prefers the installation in
`build/node_modules` and only then falls back to global installations. If it
finds no minifier at all, it copies the original file to the `.min` name. The
checkout keeps working, but the result differs from the release build, and the
release build stops.

## Documentation

The pages in `docs/` are the source of the published documentation at
<https://docs.owncloud.online>. The navigation is in the `nav` block of
`mkdocs.yml`; a new page without an entry there does not appear in the
navigation. This also applies to the plugin pages in `docs/plugins/apps/`,
which are listed in the *Plugins* section.

| What | Where and how |
| --- | --- |
| German page | `docs/<section>/<page>.md`, the default language |
| English version | `<page>.en.md` next to the German page. Links in it point to the `.en.md` counterparts |
| English navigation titles | `mkdocs.yml`, block `extra.i18n.nav_en` (German title → English title). MkDocs ignores `extra` |
| Fixed anchors | Sections that are linked to get an anchor that is the same in both languages: `## Datei hochladen {#datei-hochladen}` in the German version, `## Upload a file {#datei-hochladen}` in the English version |
| Screenshots | `docs/assets/screenshots/de/<name>.png` and `docs/assets/screenshots/en/<name>.png`, same name, interface in the respective language |
| Plugin pages | `docs/plugins/apps/<app-id>.md` and `.en.md`. Apps that the Marketplace shows only with an API key start with `!!! info "Nur mit API-Schlüssel"` or `!!! info "API key required"` |

Build and check:

```bash
python3 -m pip install -r requirements-docs.txt
python3 -m mkdocs build --strict
```

The job *mkdocs build (strict)* in `.github/workflows/docs.yml` runs exactly
this. With `--strict`, a single warning fails the build, for example a link to
a page or an image that does not exist.

## Submitting a contribution

The full text is in `.github/CONTRIBUTING.md`. The essentials:

1. Branch off `main`, one topic per pull request.
2. Add tests where behavior changes.
3. For changes to `.js` or `.css`: run `make minify-assets` and commit the
   result, including `core/asset-stamp`.
4. Add a changelog entry to `changelog/unreleased/`, structured like
   `changelog/TEMPLATE`. The first line starts with one of the types
   `Bugfix`, `Change`, `Enhancement`, or `Security`.
5. Write commit messages in the Conventional Commits format. A dedicated CI
   job checks this. Valid types: `feat`, `fix`, `docs`, `style`, `refactor`,
   `test`, `build`, `perf`, `ci`, `chore`, `revert`; the check rejects any
   other type.
6. Open the pull request and explain **why** the change is needed. The
   template `.github/PULL_REQUEST_TEMPLATE.md` asks for your environment and
   the cases you actually tried; "should work" is not a test.

To report a bug you do not fix yourself, use the repository's
[issues](https://github.com/BWTECH-github/owncloud.online/issues).
**Security vulnerabilities do not belong in an issue**; follow the confidential
process described in `.github/SECURITY.md`.

The large check runs do not start on every push, and they do not start by
themselves for pull requests. `ci.yml`, `lint-and-codestyle.yml`, `docs.yml`,
and `market-bundle.yml` run on request (*Run workflow*) and for every `v*` tag;
`ci.yml` also runs every Monday at 04:17 UTC. The only workflow that starts by
itself on a push is `l10n.yml`, and only when language files, `.min` files, or
the build stamp are affected. So check your change beforehand with the targets
from the [Tests](#tests) section.

A full check run consists of these jobs:

| Job | Workflow | Checks |
| --- | --- | --- |
| *Commits* | `ci.yml` | The commit format |
| *PHP Unit* | `ci.yml` through `php-unit.yml` | The unit tests on all four database systems |
| *Upgrade* | `ci.yml` through `upgrade-test.yml` | Upgrading an existing installation of each of the last two releases to the new state |
| *Security Net* | `ci.yml` and `lint-and-codestyle.yml` through `security-net.yml` | Composer audit, JavaScript dependencies, and the `oco_mcp` tests |
| *JS Unit* | `ci.yml` | The JavaScript tests |
| *PHP Code Style* | `lint-and-codestyle.yml` | PHP code style, PHPStan, and Phan |
| *mkdocs build (strict)* | `docs.yml` | The build of this documentation |
| *js/market.bundle.js reproducible from src/* | `market-bundle.yml` | The Market app's JavaScript bundle |
| *Sprachdateien und Build-Stempel prüfen* | `l10n.yml` | Language files, app texts, and the build stamp |

## What a release contains

A tag of the form `v<version>` triggers
`.github/workflows/release-owncloud-online.yml`. The build itself is done by
`build/baue-release.sh`. It stops if the tag and `$OC_VersionString` in
`version.php` do not name the same version, or if the `.min` sibling files and
the build stamp are not up to date. It then produces these files, available at
<https://github.com/BWTECH-github/owncloud.online/releases>:

| File | Contents |
| --- | --- |
| `owncloud-online-<version>.tar.gz` | The distribution, about 62 MB in 11.1.3 |
| `owncloud-online-<version>.zip` | The same distribution as a ZIP file, about 70 MB |
| `SHA256SUMS.txt` | Checksums of the archives, the manifest, and the SBOM |
| `sbom-owncloud-online-<version>.cdx.json` | Software bill of materials in CycloneDX format |
| `release-manifest.json` | Version, commit, and the PHP version used for the build |
| `removed-release-files.txt` | List of the development files removed during the build |

[Building a release](release-workflow.en.md) describes the build step by step.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `make` stops with "Could not open input file: install" | The Makefile looks for Composer with `command -v composer`. If it is not in your `PATH`, the variable stays empty and the call becomes `php install` | Install Composer v2 and add it to your `PATH` |
| "yarn is not available on your system, please install yarn" | The rule for the Node dependencies checks first whether Yarn is installed | Install Yarn (`npm install -g yarn`), or use only `make install-composer-deps` as long as you do not need JavaScript tests |
| `make test-php-unit` cannot find PHPUnit | PHPUnit comes from the development dependencies in `lib/composer/phpunit/phpunit/phpunit` | Run `make install-composer-deps` |
| `config/config.php` is missing after an aborted test run | `build/autotest.sh` moved it to `config/config-autotest-backup.php` and could not move it back | Rename the file back by hand |
| After switching branches, every page returns 500 and `occ` reports missing classes | `lib/composer/` is not versioned; the old class map points to deleted classes | Run `composer dump-autoload`. `make install-composer-deps` only runs Composer when `composer.json` or `composer.lock` has changed |
| Changes to JavaScript or CSS have no effect in the browser | The server prefers the `.min` sibling file, which still has the old content, or the build stamp stayed the same and the browser keeps the old version | `make minify-assets`, commit the result including `core/asset-stamp` |
| `make minify-assets` ends with "node fehlt; Sprachdateien ungeprueft, Build-Stempel nicht gesetzt" (node missing) | Without Node.js, the language files and the stamp cannot be checked and written | Install Node.js |
| `make minify-assets` ends with "Sprachdateien kaputt (siehe oben); Build-Stempel nicht gesetzt" (language files broken) | `build/pruefe-l10n.js` found an error in a `.js` or `.json` language file | Fix the reported file and run the command again |
| CI job *Sprachdateien und Build-Stempel prüfen* is red, step *Build-Stempel prüfen* | `core/asset-stamp` does not match the checked-in `.min` and language files | Run `make minify-assets` or `node build/asset-stempel.js`, commit `core/asset-stamp` |
| `bash build/pruefe-minifikate.sh` reports "Veraltete Minifikate (neu erzeugt, bitte einchecken)" | A source file was changed, but not its `.min` counterpart | Commit the listed files and `core/asset-stamp` |
| `.min` files differ from those of the release build | A different minifier version, or none at all; then the script copies the original | Use terser 5.49.1 and clean-css-cli 5.6.3 |
| CI job *Commits* is red | The commit message does not follow Conventional Commits or uses an unknown type | Fix the message and use only the types listed above |
| `make test-js` does not start a browser | `tests/karma.config.js` starts `FirefoxHeadless` | Install Firefox |
| `make test-js-browser` reports "Playwright nicht gefunden" (Playwright not found) | The browser tests need Playwright with Chromium | Set `PLAYWRIGHT_MODULE` to a Playwright installation, or run `npm install playwright` in the repository |
| Behat targets stop immediately | `vendor-bin/behat/vendor` is missing, or the `testing` app is not present on the instance | `make vendor-bin-deps`; the `testing` app is not part of this repository |
| `mkdocs build --strict` fails without a visible error in the changed file | `--strict` treats every warning as an error, including a link to a page that does not exist | Search the output for `WARNING` and fix the link |

More pages for developers: [PHP 8.4 compatibility](php84-compat.en.md) and
[Building a release](release-workflow.en.md).
