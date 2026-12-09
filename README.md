# owncloud.online

**File storage, sharing and collaboration on your own server.**
owncloud.online is a file sync and share server with PHP 8.4 support, its own
design and actively maintained security.

![](.github/design-preview.png)

*Deutsch: siehe [unten](#deutsch).*

## Documentation

The complete documentation is at **<https://docs.owncloud.online/en/>** –
installation, operation, administration, plugins and development, in English
and German. The pages come from the [`docs/`](docs/) folder of this repository;
a change there appears on the documentation site after the next build.

## Features

* **Store data** – files, contacts and calendars on a server of your choice.
* **Sync data** – between desktop, phone and web, also for large files:
  uploads are chunked and can be resumed.
* **Share data** – internally with groups or externally with links, with
  password, expiry date and permissions down to file level.
* **Extensible** – maintained apps from the owncloud.online Marketplace:
  full-text search, virus scanning, encryption, ONLYOFFICE, S3 storage, LDAP,
  two-factor authentication and more.
* **Encryption** – HTTPS in transit, optional server-side encryption of the
  storage.
* **Accessibility** – checked and improved against WCAG 2.1 AA.

## Installation

See [Installation](https://docs.owncloud.online/en/installation/) in the
documentation. There are guides for a Linux server, web hosting and local test
instances.

## Releases

Every release is published on the
[releases page](https://github.com/BWTECH-github/owncloud.online/releases) with
release notes in English and German, the packages, checksums and a software
bill of materials. The documentation is updated with every release.

## Development

A local build needs **PHP 8.4**, **Composer v2**, **Node.js** (14.17 or later;
the CI uses 20) and **Yarn**. Details are on the
[developer page](https://docs.owncloud.online/en/developer/).

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/):
at least a `type` and a `description`. Valid types: `feat:`, `fix:`, `docs:`,
`style:`, `refactor:`, `test:`, `build:`, `perf:`, `ci:`, `chore:`, `revert:`.
`l10n:` is not a type; use `chore(l10n):`.

## Support

Questions and bug reports: [issues](https://github.com/BWTECH-github/owncloud.online/issues)
or directly to [BW.Tech](https://bw.tech).

## Origin and license

owncloud.online is maintained independently by BW-Tech GmbH. It builds on an
open-source file sync and share server; the original copyright notices are
kept in the source files. The license terms of the original project (AGPLv3)
continue to apply, see [COPYING](COPYING).

---

## Deutsch

**Dateiablage, Freigaben und Zusammenarbeit auf dem eigenen Server.**
owncloud.online ist ein Server für Dateiablage und Freigaben mit
PHP-8.4-Unterstützung, eigenem Design und gepflegter Sicherheitslage.

**Dokumentation:** <https://docs.owncloud.online> – Installation, Betrieb,
Administration, Plugins und Entwicklung, auf Deutsch und Englisch. Die Inhalte
stammen aus dem Ordner [`docs/`](docs/) dieses Repositorys.

**Funktionen:** Dateien, Kontakte und Kalender auf dem eigenen Server;
Abgleich zwischen Arbeitsplatz, Telefon und Web, auch für große Dateien;
Freigaben per Gruppe oder Link mit Passwort, Ablaufdatum und Berechtigungen;
gepflegte Apps aus dem owncloud.online-Marktplatz; HTTPS und optionale
serverseitige Verschlüsselung; Barrierefreiheit nach WCAG 2.1 AA.

**Installation:** siehe [Installation](https://docs.owncloud.online/installation/)
– für Linux-Server, Webhosting und lokale Testinstanzen.

**Releases:** Jedes Release erscheint auf der
[Release-Seite](https://github.com/BWTECH-github/owncloud.online/releases) mit
Release-Notizen auf Englisch und Deutsch, den Paketen, Prüfsummen und einer
Stückliste der Komponenten.

**Entwicklung:** PHP 8.4, Composer v2, Node.js (ab 14.17, die CI nutzt 20) und
Yarn; Commit-Nachrichten nach Conventional Commits. Einzelheiten auf der
[Entwicklerseite](https://docs.owncloud.online/developer/).

**Unterstützung:** [Issues](https://github.com/BWTECH-github/owncloud.online/issues)
oder direkt an [BW.Tech](https://bw.tech).

**Herkunft und Lizenz:** owncloud.online wird unabhängig von der BW-Tech GmbH
gepflegt und baut auf einem quelloffenen Server für Dateiablage und Freigaben
auf; die ursprünglichen Urheberrechtsvermerke bleiben in den Quelldateien
erhalten. Es gelten die Lizenzbedingungen des Ursprungsprojekts (AGPLv3), siehe
[COPYING](COPYING).

---
Maintained by [BW.Tech](https://bw.tech)
