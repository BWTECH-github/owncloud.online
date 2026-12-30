# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](http://keepachangelog.com/en/1.0.0/).

## [1.2.7] - 2026-12-30

### Security

- Der Markt übergeht Katalogeinträge für Apps, die zum Server gehören, zum Beispiel `files`. Bisher galt ein solcher Eintrag mit höherer Version als Update, und `occ upgrade` hätte damit Code des Servers ersetzt, ohne dass jemand klickt (`upgrade.automatic-app-update` ist ab Werk an). Dafür müsste jemand den Katalog kontrollieren; der Marktplatz führt keine dieser Apps, für ihn ändert sich nichts. `encryption` und `configreport` bleiben installierbar: Sie stehen in `core/shipped.json`, sind aber eigene Pakete.

### Fixed

- `occ market:uninstall` und die Adresse zum Entfernen löschen `comments`, `dashboard`, `oco_mcp` und `systemtags` nicht mehr. Sie gehören zum Server, fehlen aber in `core/shipped.json`; ihr Code war danach weg.

## [1.2.6] - 2026-12-26

### Security

- Scheitert eine Anfrage an den Marktplatz, steht der Schlüssel aus dem Support-Vertrag nicht mehr im Stapelabzug. Bisher konnte er damit ins Protokoll des Servers geraten: je nach `zend.exception_ignore_args` und `zend.exception_string_param_max_len` gar nicht, mit den ersten 15 Zeichen oder ganz. Antwortet der Marktplatz nicht, schreibt der Hintergrundauftrag, der nach App-Updates sieht, jetzt eine Warnzeile mit dem Grund statt eines Fehlers mit Stapelabzug.
- Lokaler Katalog: Ein Paket von einer `http://`-Adresse braucht eine Prüfsumme (Feld `checksum` mit `sha256:`), sonst wird es gar nicht erst geladen. Leitet eine `https://`-Adresse auf `http://` weiter, wird das Paket abgelehnt. Ohne Prüfsumme ließ sich ein solches Paket bisher unterwegs austauschen, ohne dass es jemand merkt. Ein abgelehntes oder nur zum Teil geladenes Paket wird sofort gelöscht. Pakete von `https://`-Adressen und Dateien im Katalogverzeichnis gehen weiter auch ohne Prüfsumme; für den Marktplatz ändert sich nichts, dort war sie schon Pflicht.
- `marketplace.ca` kann die Prüfung der TLS-Zertifikate nicht mehr abschalten. Mit `false` prüfte der Markt kein Zertifikat, auch nicht beim Laden von Paketen. Jetzt gilt nur noch der Pfad einer lesbaren Datei oder eines lesbaren Verzeichnisses; jeder andere Wert wird mit einer Warnung im Protokoll übergangen, und es gilt das CA-Bündel des Servers. **Wer den Wert wegen eines selbst signierten Zertifikats auf `false` gesetzt hat, bekommt nach dem Update einen Verbindungsfehler:** das CA-Zertifikat als Datei ablegen und deren Pfad eintragen.
- Die Content-Security-Policy der Marktseite erlaubte noch Bilder von `http://minio:9000`, einem Rest aus der Entwicklung. Der Eintrag ist entfernt.

## [1.2.5] - 2026-12-23

### Security

- axios auf 1.22.0 angehoben. Die bisherige Fassung 1.20.0 hat eine als hoch eingestufte Lücke (GHSA-6746-99mh-37fc, CVE-2026-139876): Beim Aufräumen eines Abbruchsignals folgt axios einer fremden Eigenschaft aus `Object.prototype`. Betroffen ist nur der Abruf über `fetch` mit einem Abbruchsignal. Der Markt nutzt beides nicht (im Browser XMLHttpRequest, ohne Abbruchsignal), die Lücke war hier also nicht ausnutzbar. Mit dem Update melden Sicherheitsprüfungen sie nicht mehr. Am Verhalten des Markts ändert sich nichts.

## [1.2.4] - 2026-12-08

### Security

- Ein Update lässt sich nicht mehr auf eine ältere Version lenken. Die Adresse zum Aktualisieren nahm mit `toVersion` auch eine ältere oder die schon installierte Version an und spielte sie ein. So konnte ein Administrator – im SaaS auch der Administrator eines Kunden – behobene Lücken einer App aus dem Markt zurückholen; bei Apps mit `database.xml` baut der Kern das Schema dabei auf den alten Stand zurück und entfernt neuere Spalten samt Daten. Jetzt gilt auch mit Zielversion, was ohne sie schon galt: nur Versionen, die neuer sind als die installierte (Audit vom 05.12.2026). Oberfläche, `occ market:upgrade` und das Update des Servers verlangen ohnehin nur neuere Versionen; für sie ändert sich nichts.

## [1.2.3] - 2026-12-03

### Changed

- Der Markt zeigt Änderungen am Katalog sofort: Vor jedem Abruf fragt er den Marktplatz nach dem Stempel des Katalogs und holt ihn nur dann neu, wenn er sich geändert hat. Bisher erschien eine neue App oder Version erst nach bis zu 30 Minuten oder nach „Aktualisieren“. Die geöffnete Seite prüft alle 30 Sekunden und lädt von selbst nach.
- Administratoren erfahren von einer neuen Version binnen rund 15 Minuten statt nach bis zu einem Tag: Der Hintergrundauftrag sieht alle 15 Minuten nach, ob sich der Katalog geändert hat, und prüft nur dann die installierten Apps (sonst weiter einmal am Tag).
- Braucht einen Marktplatz, der `/api/v1/stamp.json` anbietet. Ohne ihn, ohne Zwischenspeicher und im lokalen Katalogbetrieb bleibt alles wie bisher.

## [1.2.2] - 2026-12-02

### Fixed

- Nach dem Installieren, Aktualisieren oder Entfernen zeigt der Markt den richtigen Zustand, auch auf Systemen mit mehreren Webservern; „bereits installiert“ korrigiert die Anzeige; ohne Antwort fragt der Markt nach; am Knopf steht, was gerade geschieht (aus 0.11.1 übernommen).

## [1.2.1] - 2026-11-26

### Behoben
- Kategorien, Dialogknöpfe und Meldungen erscheinen in der Sprache des
  Kontos statt immer englisch.
- Konten mit Japanisch sehen die japanischen Texte des Markts.

## [1.2.0] - 2026-11-26

### Sicherheit
- Sicherheit verbessert.

## [1.1.5] - 2026-11-25

### Sicherheit
- Sicherheit verbessert.

## [1.1.4] - 2026-11-25

### Behoben
- Beim Laden springt der Markt nicht mehr von der Fenstermitte auf die ganze
  Seite, wenn der Ladekreisel den Inhalten Platz macht.

## [1.1.3] - 2026-11-25

### Behoben
- Die Kategorien „Storage“ und „Productivity“ stehen auf Kacheln und
  Detailseiten mit ihrem Namen statt als Kennung „storage“ bzw. „productivity“.
- Der Markt erscheint erst, wenn Kategorien und Apps geladen sind. Vorher
  rückten Seitenleiste und Kacheln beim Laden noch einmal nach unten.

## [1.1.2] - 2026-11-25

### Behoben
- Die Kategorien stehen wieder in der Seitenleiste. Seit 1.1.1 brach die
  Navigation mit einem Skriptfehler ab, weil ihr die Sprachauszeichnung der
  Kategorienamen fehlte.
- Beim ersten Aufruf des Markts erscheint kein Skriptfehler mehr, und der
  Fenstertitel nennt auch dort die Ansicht.

## [1.1.1] - 2026-11-24

### Behoben
- Nach dem Öffnen einer App, „Zurück“ oder einer Kategorie steht der Fokus auf der
  Überschrift der neuen Ansicht statt am Seitenanfang; der Fenstertitel nennt die
  Ansicht.
- Der Dialog „Support-Vertrag“ ist nach seiner Überschrift benannt und gibt den
  Fokus beim Schließen an „Support-Vertrag“ zurück.
- Die Suche sagt die Zahl der Treffer an. Kategorienamen ohne Übersetzung sind als
  englisch ausgezeichnet.
- Bei „Bewegung reduzieren“ erscheinen Kacheln und Dialog ohne Gleiten.

## [1.1.0] - 2026-11-24

Übernimmt market 0.11.0 (main) in die Redesign-Linie.

### Geändert
- Apps mit Support-Vertrag tragen ein Schloss. Ohne gültigen Vertrag steht auf
  der Detailseite „Support-Vertrag anfragen“ statt „Installieren“.
- „Support-Vertrag“ in der Seitenleiste des Markts: Schlüssel eintragen und den
  Stand des Vertrags prüfen. Ohne Schlüssel zeigt der Dialog gleich „Kein
  Schlüssel hinterlegt“ und „Support-Vertrag anfragen“.
- App-Texte auf Deutsch, wenn der Marktplatz sie liefert.

### Fixed
- Seitenleiste nach dem Installieren oder Entfernen einer App: Die Gruppe „Menü“
  wird wie im Kern gebaut – ohne „Dateien“ und „Markt“, mit `data-id` und
  `aria-current`.
- Bündel `js/market.bundle.js` aus den zusammengeführten Quellen neu gebaut.

## [1.0.6] - 2026-11-04

### Geändert
- Versionsangabe für owncloud.online 11.1 vereinheitlicht.

## [1.0.5] - 2026-10-29

### Changed

- Sicherheit verbessert.

## [1.0.4] - 2026-10-08

Führt die Sprachrunde (1.0.2, 1.0.3) und den Überlauf-Fix zusammen; der
Überlauf-Fix stand auf seinem Zweig ebenfalls als 1.0.3.

### Fixed

- Kacheln: die Kurzbeschreibung wurde doppelt gekürzt – im Programm nach
  127 Zeichen mit „...“ und zusätzlich per Zeilenbegrenzung auf zwei Zeilen
  (bei 320–1440 px je nach Kachelbreite 1 bis 26 Kacheln). Jetzt steht sie
  ohne Zeilenbegrenzung da; die Kachel wird höher. Ist sie länger als 160
  Zeichen (manche Apps tragen die ganze Beschreibung als summary ein,
  encryption 2586 Zeichen), stehen so viele ganze Sätze da, wie in diesen
  Richtwert passen, mindestens der erste – mitten im Satz wird nie gekürzt.
  Den Volltext zeigt weiter die Detailseite.
- Bündel `js/market.bundle.js` aus den zusammengeführten Quellen neu gebaut.

## [1.0.3] - 2026-10-08

### Fixed

- API-Schlüssel: Ein ungültiger Schlüssel galt in deutscher Oberfläche als gültig. Die Oberfläche erkannte ihn am englischen Wortlaut der Servermeldung („The api key is not valid.“), der Server übersetzt diese Meldung aber. Der Server liefert jetzt zusätzlich `valid: false`, die Oberfläche prüft dieses Feld.
- Sprache: Die acht Rückfallmeldungen der Oberfläche („Could not load apps from the market.“ usw.), die erscheinen, wenn der Server keinen Text mitschickt, waren fest englisch. Sie laufen jetzt über den Vue-Katalog (de, de_DE, de_CH).
- Anrede: drei Texte im Sie-Katalog de_DE standen in Du-Form („Dein persönlicher API-Key“ u. a.).
- Kataloge: `l10n/de*.js` enthalten wieder dieselben Einträge wie `l10n/de*.json` (35 fehlten).
- Bündel `js/market.bundle.js` aus den geänderten Quellen neu gebaut.

## [1.0.2] - 2026-10-07

### Fixed

- Sprache: Der Markt las die Sprache aus `OC.getLocale()`, also aus `<html lang>`. Der Redesign-Kern schreibt dort „de-DE“, „de-AT“, „de-CH“ mit Bindestrich; vue-gettext fand dazu keinen Katalog und fällt nur am Unterstrich auf die Grundsprache zurück – der Markt war für alle außer „de“ englisch. Die Kennung wird jetzt auf „de_DE“ usw. umgesetzt (de_AT fällt so auf de zurück).
- Sprache: „No installed apps match …“, „Showing results for …“, „No apps match …“ und die Sprachausgabe der Seitenleiste („Market navigation“, war fest eingetragen) ergänzt; 16 Meldungen des Servers (Katalog, Verbindung, Prüfsumme, lokale Paketquelle) in de, de_DE und de_CH übersetzt.
- de_CH: Der Vue-Katalog hatte 35 von 110 Texten; die übrigen aus de übernommen (ohne ß).
- Anrede: „Prüfen Sie die Server-Logs“ im Du-Katalog → „Prüfe die Server-Logs“.
- Bündel `js/market.bundle.js` aus den geänderten Quellen neu gebaut (webpack 5.105.2, Abhängigkeiten aus package-lock.json).

## [1.0.1] - 2026-09-23

### Fixed

- **Sicherheit:** `downloadApp()` nahm einen lokalen Pfad aus dem Katalog an,
  ohne ihn einzugrenzen. Die Adresse eines App-Pakets steht in der
  Katalogantwort, stammt also von der Gegenstelle:

  - `file://...` wurde in **jedem** Betrieb angenommen, auch beim entfernten
    Marktplatz. Ein Katalogeintrag mit
    `file:///var/www/owncloud/config/config.php` liess damit eine beliebige
    lokale Datei in den App-Installer laufen, statt ein Paket zu liefern.
  - Im lokalen Katalogbetrieb wurde ein relativer Pfad ungeprueft an das
    Katalogverzeichnis gehaengt (`../../..` fuehrte heraus), ein absoluter
    Pfad sogar unveraendert uebernommen.

  Ein lokaler Pfad wird jetzt nur noch im lokalen Katalogbetrieb angenommen
  und muss nach dem Aufloesen **innerhalb** des Katalogverzeichnisses liegen;
  sonst wird abgewiesen. Ausserhalb dieses Betriebs sind nur `http://` und
  `https://` zulaessig - geprueft auf das vollstaendige Schema, nicht auf das
  Praefix `http` (das trifft auch `httpfoo://`).

## [1.0.0] - 2026-09-22

Redesign-Linie (owncloud.online 11.1). Für 11.0 gilt weiter der Zweig `main`.

### Fixed

- Nach Installieren, Aktualisieren oder Entfernen einer App baute der Markt die
  Seitenleiste neu auf und zerlegte dabei die des Redesigns: jede App stand
  doppelt, „Dateien“ erschien neben „Alle Dateien“, Start und Dateien verloren
  ihre Symbole. Jetzt wird nur die Gruppe „Menü“ nachgeführt; Start und
  Dateien bleiben unberührt, Theming bleibt hinten stehen.
- Meldungen des Marktes (auch „Installation fehlgeschlagen“) lagen auf
  schmalen Fenstern unter der Reiterleiste, Dialoge, Aufklapper und
  Hinweisblasen unter ihr und der Seitenleiste. Stapelhöhen an die Schale
  angepasst, Meldungen unten stehen über der Reiterleiste.
- App-Bundles: Ohne Bundles blieb die Seite völlig leer – der Leerhinweis hing
  an einer Bedingung, die für eine leere Liste nie zutraf. Jetzt mit Kopf und
  „Keine Bundles“.

### Changed

- Bildquellen des fremden Marktplatzes (marketplace-storage.owncloud.com,
  .owncloud.services) aus der Content-Security-Policy entfernt; Verweise auf
  fremde Repositories im Changelog als Text. Echte Umlaute in Kommentaren.
- Voraussetzung owncloud.online 11.1.

### Added

- `tests/visual/pruefe-market.js` (23 Prüfungen in 1440 und 400 px).

## [0.10.8] - 2026-08-13

### Changed

- README als Betriebsdokumentation neu geschrieben: Installation, Einstellungen,
  Kommandozeile und Fehlersuche; tote und fremde Verweise entfernt.

## [0.10.7] - 2026-08-13

### Fixed

- Beschriftung der Knöpfe bricht in der schmalen Aktionsspalte der App-Liste
  nicht mehr mitten im Wort um.

## [0.10.6] - 2026-08-13

### Changed

- Produktname, Beschreibung und übersetzte Zeichenketten nennen owncloud.online;
  Verweise auf Fehlerbereich, Repository und Dokumentation zeigen auf das eigene
  Repository. Screenshots aus fremden Repositories entfernt.

## [Unreleased]

### Added

- BW-Tech / owncloud.online fork.
- **Local-first marketplace catalog** at `marketplace/` (`apps.json`,
  `categories.json`, `bundles.json`); no remote backend required by default.
  See `marketplace/README.md` for the schema.
- Support for `file://` and catalog-relative download URLs in `HttpService`.
- Dark-mode UI via `prefers-color-scheme` and `[data-theme="dark"]` toggle.
- Refreshed tile design with custom CSS variables and smoother animations.
- **Live search** in the sidebar that filters apps by name, summary,
  description and category.
- Self-contained CI workflows that clone owncloud.online as core for
  integration smoke-checks (no longer depends on
  `owncloud/reusable-workflows`).
- Comprehensive `README.md` with installation, configuration, OCC reference,
  and troubleshooting matrix.

### Changed

- Minimum PHP version raised to **8.4**.
- Composer package renamed to `bwtech/market`.
- PHP code modernised: constructor property promotion, `readonly` properties,
  `#[\Override]` on interface / parent methods, typed properties,
  `match` instead of multi-`elseif`, `??` short-circuits, arrow functions
  where they improve readability.
- `info.xml` rebranded for owncloud.online (website, bugs, repository,
  author, description); `<php min-version>` bumped to `8.4`.
- Default `appstoreurl` is now `local` (bundled catalog) instead of
  `https://marketplace.owncloud.com`.
- Content-security policy in `PageController` now permits images from
  `owncloud.online`, `*.bw.tech`, `raw.githubusercontent.com`, and
  `github.com` to support the local-catalog use case.

### Removed

- Dependency on the `owncloud/reusable-workflows` GitHub Actions repository.

## [0.9.0] - 2024-06-04

- Upstream #1292 - fix: use webpack 5
- 23 security reports fixed
- Dependencies updated


## [0.8.0] - 2023-08-11

### Changed

- Upstream #1233 - Always return an int from Symfony Command execute method
- Upstream #1230 - Update suggested use for major update
- Minimum core version 10.11, minimum php version 7.4
- Dependencies updated

## [0.7.0] - 2022-07-05

### Changed

- Upstream-Kern #39387 - Update guzzle major version to 7
- This version requires ownCloud 10.11.0 or above

## [0.6.3] - 2022-02-16

### Fixed

- replace marketplace storage urls in csp - Upstream #913


## [0.6.2] - 2021-12-29

### Fixed

- Fix issues when the market API key is an empty string - Upstream #870

### Changed

- Change way adding nav entry to allow l10n - Upstream #864
- drop PHP 7.2 support - Upstream #773

## [0.6.1] - 2021-06-18

### Fixed

- Use relative url instead of absoulute url - Upstream #650

## [0.6.0] - 2020-07-10

### Removed

- Drop login button - Upstream #573
- Drop start trial functionality - Upstream #572

### Changed

- Set owncloud min-version to 10.5
- Only enable enterprise_key for versions < 10.5.0
- Bump libraries

### Security

- [Snyk] Security upgrade easygettext from 2.7.0 to 2.8.0 - Upstream #533
- [Security] Bump lodash from 4.17.11 to 4.17.15 - Upstream #518
- [Security] Bump https-proxy-agent from 2.2.1 to 2.2.4 - Upstream #505
- [Security] Bump mixin-deep from 1.3.1 to 1.3.2 - Upstream #497
- [Security] Bump jquery from 3.4.1 to 3.5.0 - Upstream #556
- [Synk] Security upgrade snyk from 1.269.0 to 1.290.1 - Upstream #527
- [Synk] Security upgrade node-sass from 4.12.0 to 4.13.1 - Upstream #523
- [Synk] Security upgrade sass-loader from 6.0.6 to 6.0.7 - Upstream #524

## [0.5.1] - 2020-07-28

### Added

- Notification about new trial - Upstream #586

## [0.5.0] - 2019-06-24

### Changed
- Provided information on how/where to retrieve API keys for the market app Upstream #468
- Library updates Upstream #465 Upstream #466 Upstream #467 Upstream #474 Upstream #476 Upstream #478 Upstream #482

## [0.4.0] - 2019-03-14

### Added

- Login directly from market-app to auto-install api-key - Upstream #443

### Changed

- Bump npm-watch from 0.1.9 to 0.5.0 - Upstream #429
- Bump vue-router from 2.7.0 to 3.0.2 - Upstream #431
- Bump vue-gettext from 2.0.23 to 2.1.2 - Upstream #440
- Bump vue and vue-template-compiler - Upstream #428
- Bump uikit from 3.0.0-beta.34 to 3.0.0-rc.26 - Upstream #441
- Bump uglify-js from 3.1.3 to 3.4.9 - Upstream #394
- Library updates to resolve vulnerabilities - Upstream #377 Upstream #445

### Fixed

- Hide api key in xhr-responses if key is configured in config.php - Upstream #454
- Hide 'Edit/Add API Key' button if not changeable - Upstream #185
- Fix "Logged In" is shown despite being logged out - Upstream #450
- Fix typo "Logged In" - Upstream #448
- Prevent uninstalling market app from within market app - Upstream #145

## [0.3.0] - 2018-12-20

### Changed

- Set max version to 10.1 because core platform is switching to Semver
- Admins can now choose between minor or major update of an app - Upstream #391
- Bugfix/update dependencies breaking - Upstream #407 Upstream #408
- Bump jakub-onderka/php-console-highlighter from 0.3.2 to 0.4 - Upstream #392
- Bump constantinople from 3.0.2 to 3.1.2 - Upstream #412

### Fixed

- Fix "--all" switch for occ command - Upstream #388
- Set max node version - Upstream #381

## [0.2.5] - 2018-07-25

### Fixed

- Rebuild top-left navigation if app was (de)installed - Upstream #359
- Check license of latest marketplace release - Upstream #362

## [0.2.4] - 2018-04-17

### Fixed
- Automatic cache invalidation when starting a enterprise trail Upstream #282
- Prevent update notifications for uninstalled apps Upstream #285

## [0.2.3] - 2017-11-14
### Fixed

- Show more detailed update information - Upstream #159
- Darken card box-shadow - Upstream #136
- Handle cluster setups better - Upstream #125 Upstream #184

## [0.2.2] - 2017-09-15
### Added

- Added market:uninstall command - Upstream #125
- Added background job to notify admins about app updates - Upstream #108

### Changed

- `occ market:list` will return a alphabetical sorted list - Upstream #122
- `occ market` commands will return non-zero exit codes on failure - Upstream #143
- Provide more detailed information when marketplace could not be reached - Upstream #141


### Fixed

- Better handling for cluster setups - Upstream #125
- Only show enterprise trail button when no license key is set - Upstream #142
- Top right menu will no longer be condensed - Upstream #149
- Only show links to publisher pages that are active - Upstream #157

## [0.2.1] - 2017-07-06

## Added

- Ability to start an enterprise trail from within owncloud - Upstream #107

## [0.2.0] - 2017-06-30

### Added

- Checking if internet connection is disabled for owncloud - Upstream #91
- Ability to download bundles - Upstream #89

### Changed

- If apps are not downloadable, a link to marketplace is provided - Upstream #93

### Fixed

- Translations have been updated - Upstream #75
- Erroneous sorting of releases - Upstream #90

## [0.1.0] - 2017-06-23

### Fixed

- Skip migrations when reinstalling missing code - Upstream #76
- Reset overwritten core css styles - Upstream #73

