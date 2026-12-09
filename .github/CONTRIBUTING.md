# Contributing to owncloud.online

Thank you for taking a look. This file explains how to report bugs and how to
propose changes.

## Reporting bugs

Report bugs in the
[issues](https://github.com/BWTECH-github/owncloud.online/issues) of this
repository. If a plugin is affected, use that plugin's own repository under
[BWTECH-github](https://github.com/BWTECH-github), where the report reaches the
people who maintain the code. Please check first whether the bug has already
been reported.

A helpful report contains:

* **What you did:** the steps that reproduce the behavior, in order.
* **What you expected** and **what happened instead**.
* **Versions** of owncloud.online and PHP, the database, and the operating
  system.
* **A log excerpt** from `owncloud.log` in the data directory around that
  time. Remove user names, paths, and tokens first.

For problems in the web interface, the messages from the browser console and a
screenshot help as well.

## Security issues

Do **not** open an issue. Report security issues privately as described in
[SECURITY.md](SECURITY.md), so that they can be fixed before they become
public.

## Proposing changes

1. Branch off `main`.
2. Keep the change small: one topic per pull request.
3. Add or update tests where behavior changes.
4. Add a changelog entry to `changelog/unreleased/`, structured like
   `changelog/TEMPLATE`.
5. Write commit messages in English and in the
   [Conventional Commits](https://www.conventionalcommits.org/) format. The
   accepted types are listed in the [README](../README.md#commit-nachrichten).
6. Open the pull request and explain **why** the change is needed. The diff
   shows what changed.

### Checks

Pull requests do not start any workflow. Run the checks that apply to your
change locally, for example `make test-php-unit`, `make test-js`, and
`make test-php-style`.

The `CI` workflow (`.github/workflows/ci.yml`) runs when a maintainer starts
it, for every release tag (`v*`), and once a week. It covers:

* commit messages (Conventional Commits),
* PHP unit tests with PHP 8.4 on SQLite, MySQL 8.0, MariaDB 10.6 and 10.11, and
  PostgreSQL 16,
* an upgrade from each of the last two releases,
* `composer audit` of the locked dependencies, known advisories of the
  JavaScript dependencies, and the `oco_mcp` tests,
* the JavaScript unit tests (Karma with headless Firefox).

Code style and static analysis (`lint-and-codestyle.yml`) and the strict
documentation build (`docs.yml`) run only on demand and for release tags.

If you change a JavaScript or CSS file that has a `.min` sibling, run
`make minify-assets` and commit the result, including `core/asset-stamp`,
because the server prefers the `.min` file. Nothing checks this in a pull
request; the release build stops on stale `.min` files.

## Translations

Translations are maintained in this repository as `.js` and `.json` files in
the `l10n/` folders of `core`, `lib`, `settings`, and the apps. The plural rule
of a language is the `pluralForm` in its file. `node build/pruefe-l10n.js`
checks the files; the `l10n` workflow runs it when a push to this repository
changes them.
