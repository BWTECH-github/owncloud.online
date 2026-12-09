# Ein Release bauen

Ein Release von owncloud.online besteht aus zwei Archiven des Servers und den
Dateien, mit denen sich deren Inhalt und Herkunft nachprüfen lassen. Gebaut
wird es nicht von Hand: Ein Git-Tag stößt den Workflow
`.github/workflows/release-owncloud-online.yml` an. Er ruft das Bauskript
`build/baue-release.sh` auf, das die Archive samt Prüfsummen und Manifest
erzeugt, ergänzt eine Stückliste (SBOM), stellt eine Bau-Bescheinigung aus und
veröffentlicht alles als GitHub-Release. Fertige Releases stehen unter
<https://github.com/BWTECH-github/owncloud.online/releases>; die aktuelle
Version ist 11.1.2.

Wer nichts baut, sondern nur ein heruntergeladenes Archiv prüfen will, braucht
nur den Abschnitt [Echtheit prüfen](#echtheit-pruefen).

## Schritt 1: Version festlegen

`version.php` im Wurzelverzeichnis ist die einzige Stelle, an der die Version
des Kerns steht. Alles andere leitet sich davon ab, auch der Name der
Release-Archive.

| Feld | Bedeutung |
| --- | --- |
| `$OC_Version` | Versionsnummer mit vier Stellen, etwa `[11, 1, 2, 0]`. Die vierte Stelle ist laut Kommentar in der Datei **nicht** Teil der öffentlichen Versionsnummer, sondern löst Datenbank-Aktualisierungen zwischen Vorabversionen und der fertigen Version aus |
| `$OC_VersionString` | Die lesbare Version, etwa `11.1.2`. Tag und Eingabe beim Handstart müssen genau diesen Wert nennen, sonst bricht der Bau ab |
| `$OC_VersionCanBeUpgradedFrom` | Älteste Stände, von denen aus eine Aktualisierung erlaubt ist |
| `$OC_Channel` | Auslieferungskanal, im Repository `bwtech`. Der Bau überschreibt ihn mit dem Wert von `RELEASE_CHANNEL` |
| `$OC_Build` | Im Repository leer. Der Bau trägt hier Zeitstempel und Commit ein |
| `$vendor` | Herausgeber des Pakets |

Ändern Sie beim Erhöhen die dritte Stelle von `$OC_Version` und
`$OC_VersionString` gemeinsam. Laufen sie auseinander, meldet die Instanz nach dem
Einspielen eine andere Version, als das Archiv im Namen trägt.

## Schritt 2: Changelog schreiben

Jede Änderung bekommt eine eigene Datei im Verzeichnis `changelog/unreleased/`.
Aufbau und erlaubte Typen stehen in `changelog/TEMPLATE` und
`changelog/README.md`: eine Kopfzeile aus Typ und Titel, danach ein
beschreibender Absatz, zuletzt die zugehörigen Verweise. Als Typ sind `Bugfix`,
`Change`, `Enhancement` und `Security` vorgesehen.

`CHANGELOG.md` fasst die Einträge je Version zusammen. Die Datei beginnt mit
einem Inhaltsverzeichnis; darunter folgt je Version ein Abschnitt, die neueste
zuerst, etwa „Changelog for owncloud.online [11.1.2] (2026-12-09)“ mit den
Teilen *Summary* und *Details*. Zum Release übernimmt der vorbereitende Commit
(`chore(release): prepare <version>`) die Einträge aus `changelog/unreleased/`
in einen neuen Abschnitt oben, trägt ihn ins Inhaltsverzeichnis ein und
entfernt die übernommenen Dateien aus `unreleased/`. `changelog/README.md`
beschreibt außerdem Ordner nach dem Schema `<version>_<jjjj-mm-tt>`; für die
Versionen 11.x gibt es solche Ordner nicht.

`CHANGELOG.md` und `README.md` liegen dem Release **nicht** bei: Der Bau
entfernt beide aus dem Archiv und vermerkt sie in `removed-release-files.txt`.
Die Release-Notizen auf GitHub fassen die Änderungen für den Betrieb zusammen;
die vollständige Liste steht in `CHANGELOG.md` im Repository.

## Schritt 3: Vorbedingungen prüfen

Der Release-Bau bricht an mehreren Toren in jedem Fall ab. Zwei davon können
Sie vor dem Tag selbst prüfen.

Das erste ist die Version: Tag, Eingabe beim Handstart und `$OC_VersionString`
müssen übereinstimmen (siehe [Schritt 4](#schritt-4-tag-setzen)).

Das zweite sind die minifizierten Dateien und der Build-Stempel
`core/asset-stamp`. Ausgeliefert wird im Betrieb die `.min`-Fassung neben den
JavaScript- und CSS-Dateien aus `core/`, `settings/` und `apps/`. Weicht sie
vom Quelltext ab, würde das Release alten Code ausliefern; ein veralteter
Stempel ließe Browser bei der alten Fassung bleiben. Prüfen Sie deshalb vor dem
Tag:

```bash
make minify-assets
git status --porcelain -- '*.min.js' '*.min.css' core/asset-stamp
```

Der zweite Befehl darf nichts ausgeben. Gibt er Dateien aus, gehören sie in
denselben Commit wie die Änderung am Quelltext. `bash build/pruefe-minifikate.sh`
vergleicht die Minifikate über Prüfsummen und nennt veraltete Dateien; Näheres
unter [Minifizierte Geschwisterdateien](index.md#minifizierte-geschwisterdateien).
Wichtig sind die Werkzeugversionen: Bauskript und Prüflauf verwenden
`terser@5.49.1` und `clean-css-cli@5.6.3`. Andere Versionen erzeugen andere
Bytes und damit einen Unterschied, an dem das Tor anschlägt.

Die übrigen Prüfungen (Commit-Format, Codestil, Unit- und JavaScript-Tests, der
Upgrade-Test einer bestehenden Installation, Doku-Bau und Markt-Bündel) laufen
weder bei Pushes auf `main` noch in Pull Requests. `.github/workflows/ci.yml`
startet nur auf Anforderung (*Run workflow*), bei einem Tag `v*` und jeden
Montag um 04:17 UTC; `lint-and-codestyle.yml`, `docs.yml` und
`market-bundle.yml` ebenso, nur ohne den Wochenlauf. Am Tag laufen sie also mit,
aber in eigenen Workflow-Läufen neben dem Release-Bau, nicht als dessen
Bedingung: Ein roter Prüflauf hält das Release nicht auf. Starten Sie die
Prüfläufe deshalb vor dem Tag von Hand und warten Sie das Ergebnis ab.

## Schritt 4: Tag setzen {#schritt-4-tag-setzen}

Der Workflow reagiert auf jeden Tag, der mit `v` beginnt:

```bash
git tag -a v11.1.2 -m "owncloud.online 11.1.2"
git push origin v11.1.2
```

Damit ist der Bau angestoßen. Die Version ermittelt der Workflow aus dem
Tag-Namen ohne führendes `v`. `build/baue-release.sh` vergleicht sie mit
`$OC_VersionString` und bricht ab, wenn sie nicht übereinstimmen, etwa mit
„Soll-Version 11.1.3 passt nicht zu version.php (11.1.2).“

Ein Bau lässt sich auch von Hand starten (*Run workflow*). Dann sind zwei
Eingaben möglich: eine Version und die Option *Create a GitHub Release with the
generated files*. Bleibt die Version leer, nimmt der Bau `$OC_VersionString`
aus `version.php`; eine eingetragene Version muss mit diesem Wert
übereinstimmen. Mit der Option entsteht ein Release unter dem Tag
`v<version>`. Ohne die Option werden die Dateien nicht veröffentlicht; sie
hängen sieben Tage lang am Workflow-Lauf.

Gebaut wird unter Ubuntu mit PHP 8.4 und Node.js 20. Der Workflow installiert
`terser@5.49.1` und `clean-css-cli@5.6.3` und ruft dann
`build/baue-release.sh` auf. Das Skript arbeitet diese Schritte ab und bricht
beim ersten Fehler ab:

1. Versionstor: Tag, Eingabe und `$OC_VersionString` müssen übereinstimmen.
2. Minify-Tor: `make minify-assets`; danach darf
   `git status --porcelain -- '*.min.js' '*.min.css' core/asset-stamp` nichts
   ausgeben.
3. PHP-Abhängigkeiten ohne Entwicklungspakete: `lib/composer` löschen, dann
   `composer install --no-dev`. Scheitert der Aufruf, versucht es das Skript
   erneut, insgesamt bis zu fünfmal, jedes Mal mit leerem `lib/composer`.
4. `make -o build/node_modules dist-dir RELEASE_CHANNEL=bwtech`.
   `-o build/node_modules` überspringt `yarn install`: `core/vendor` ist
   eingecheckt und wird nur kopiert. Apps unter `apps-external/` mit einer
   `composer.json` bekommen ihren Autoloader `vendor/autoload.php`.
5. Entwicklungs- und Werkzeugdateien entfernen, `release-manifest.json`
   schreiben, beide Archive packen und `SHA256SUMS.txt` anlegen.
6. Das fertige Archiv prüfen: Es enthält nur das Verzeichnis `owncloud/` und
   alle Pflichtdateien wie `version.php`, `occ`, `.htaccess`, den Autoloader
   und die Market-App, aber weder `config/config.php` noch Inhalte unter
   `data/`; `version.php` im Archiv nennt die gebaute Version, und die
   Prüfsummen stimmen.

Danach erzeugt der Workflow die SBOM, ergänzt ihre Prüfsumme in
`SHA256SUMS.txt`, stellt die Bau-Bescheinigung aus und legt das Release an.

## Was im Archiv liegt

Beide Archive enthalten ein einziges Verzeichnis `owncloud/` mit allem, was
die Installation braucht: dem Kern samt PHP-Abhängigkeiten, den mitgelieferten
Kern-Apps unter `apps/` und der Market-App unter `apps-external/market/`.
Weitere Apps sind nicht enthalten; das Manifest vermerkt das.

Test- und Entwicklungsbestandteile fallen in zwei Schritten weg:
`make dist-dir` übernimmt `tests/` und `l10n/` nicht und räumt in
`apps/`, `apps-external/`, `core/vendor/` und `lib/composer/` Ordner wie
`test`, `doc` oder `examples` weg. Danach entfernt `build/baue-release.sh`
`node_modules/`, `.github/`, `vendor-bin/`, Editor- und Werkzeugordner sowie
einzelne Dateien wie `phpunit.xml`, `phpstan.neon`, `phpcs.xml`,
`package-lock.json` oder `yarn.lock`.

Mitgeschrieben wird nur der zweite Schritt: `removed-release-files.txt` listet
ausschließlich dessen Pfade. In 11.1.2 sind das 20 Einträge, angeführt von
`README.md` und `CHANGELOG.md`. Was schon `make dist-dir` weglässt, taucht dort
nicht auf; die Datei beantwortet also nicht jede Frage nach einer fehlenden
Datei.

`version.php` im Archiv weicht an einer Stelle vom Repository ab: `$OC_Build`
trägt Bauzeitpunkt und Commit, im Repository ist das Feld leer. `$OC_Channel`
schreibt der Bau zwar ebenfalls neu, mit `RELEASE_CHANNEL=bwtech` steht dort
aber derselbe Wert wie im Repository.

## Die Artefakte eines Release

| Datei | Inhalt |
| --- | --- |
| `owncloud-online-<version>.tar.gz` | Der Server als tar-Archiv, in 11.1.2 rund 62 MB |
| `owncloud-online-<version>.zip` | Derselbe Stand als ZIP, rund 70 MB, für Umgebungen ohne tar |
| `SHA256SUMS.txt` | SHA256-Summen der beiden Archive und der JSON-Dateien |
| `sbom-owncloud-online-<version>.cdx.json` | Stückliste aller ausgelieferten Bestandteile im Format CycloneDX |
| `release-manifest.json` | Produktname, Version, Commit, PHP-Version des Baus und der Hinweis, dass keine zusätzlichen Apps beiliegen |
| `removed-release-files.txt` | Liste der Pfade, die `build/baue-release.sh` nach `make dist-dir` aus dem Archiv entfernt hat |

## Echtheit prüfen {#echtheit-pruefen}

Prüfen Sie zuerst die Prüfsummen. Liegen alle Release-Dateien im selben
Verzeichnis, genügt dieser Aufruf:

```bash
sha256sum -c SHA256SUMS.txt
```

Haben Sie nur einen Teil der Dateien heruntergeladen, meldet `sha256sum` für
die übrigen „No such file or directory“. Dann prüfen Sie so:

```bash
sha256sum --ignore-missing -c SHA256SUMS.txt
```

`SHA256SUMS.txt` deckt vier Dateien ab: die beiden Archive,
`release-manifest.json` und die SBOM. Weder `removed-release-files.txt` noch
die Prüfsummendatei selbst stehen darin. Die Prüfsummen belegen nur, dass der
Download unverfälscht angekommen ist, nicht, wer ihn gebaut hat.

Für die Herkunft gibt es die Bau-Bescheinigung (Sigstore, schlüssellos über
OIDC), die der Workflow für die Archive und die SBOM ausstellt. Prüfen lässt
sie sich mit der GitHub CLI:

```bash
gh attestation verify owncloud-online-11.1.2.tar.gz \
  --repo BWTECH-github/owncloud.online
```

Sie bindet die Datei an den Workflow-Lauf, der sie erzeugt hat. Für ein Release
ist die SBOM Pflicht: Fehlt sie, bricht der Lauf vor dem Veröffentlichen ab
(„Kein Release ohne SBOM.“). Die Bescheinigung dagegen darf fehlschlagen; der
Lauf meldet das nur als Warnung. Gibt es sie, prüft der Workflow sie vor dem
Veröffentlichen selbst. Fehlt sie in einem Release, bleiben nur die
Prüfsummen, und die belegen die Herkunft nicht.

Welchen Stand ein ausgepacktes Archiv enthält, zeigt:

```bash
grep -E 'OC_VersionString|OC_Build' owncloud/version.php
```

Der Commit aus `$OC_Build` muss zu dem in `release-manifest.json` passen.

## Nach dem Einspielen prüfen

Auf einer neuen Installation:

```bash
sudo -u www-data php8.4 occ status
sudo -u www-data php8.4 occ app:list
```

`occ status` muss dieselbe Version melden, die im Archivnamen steht. Die
Signaturprüfung des Codes (`occ integrity:check-core`) ist hier **kein**
sinnvoller Test: Der Auslieferungskanal `bwtech` gehört zu den Kanälen, für die
`lib/private/IntegrityCheck/Checker.php` die Prüfung nicht erzwingt, und der
Release-Bau legt entsprechend keine Signatur bei. Der Aufruf endet deshalb,
bevor er überhaupt nach Signaturdaten sucht: keine Ausgabe, Rückgabewert 0. Ein
stiller Lauf belegt hier also nichts. Die Prüfung des Downloads leisten die
Prüfsummen im Abschnitt oben.

Schalten Sie beim Aktualisieren einer bestehenden Installation den
Wartungsmodus ein, bevor Sie das Verzeichnis austauschen. Sonst trifft
womöglich jemand auf eine Instanz, deren Code schon neu und deren Datenbank
noch alt ist. `occ upgrade` schaltet den Wartungsmodus zwar selbst ein, aber
erst beim Lauf, also nach dem Austausch. Ein bereits eingeschalteter
Wartungsmodus bleibt danach an (`Maintenance mode is kept active`) und muss am
Ende von Hand ausgeschaltet werden:

```bash
sudo -u www-data php8.4 occ maintenance:mode --on
# jetzt erst das entpackte Verzeichnis einspielen
sudo -u www-data php8.4 occ upgrade
sudo -u www-data php8.4 occ maintenance:repair
sudo -u www-data php8.4 occ maintenance:mode --off
```

Sicherung, Reihenfolge und Rückweg stehen unter
[Backups und Updates](../administration/backups-updates.md).

## Apps kommen nicht aus dem Release

Da das Archiv nur Kern-Apps und die Market-App enthält, spielen Sie alle
übrigen Apps danach ein: in der Weboberfläche in der Seitenleiste unter
**Menü** → **Markt** (der Eintrag erscheint nur für Administratoren) oder auf
der Kommandozeile.

```bash
# verfügbare Apps auflisten
sudo -u www-data php8.4 occ market:list

# App aus dem Marktplatz installieren
sudo -u www-data php8.4 occ market:install <app_id>

# vorliegendes Paket von Hand einspielen
sudo -u www-data php8.4 occ market:install --local /pfad/zur/app.tar.gz

# Aktualisierungen einspielen
sudo -u www-data php8.4 occ market:upgrade --all
```

Manche Apps zeigt der Marktplatz nur mit dem Schlüssel eines Support-Vertrags.
Den Schlüssel erhalten Sie von der BW-Tech GmbH; eingetragen wird er im Markt
unter **Einstellungen** → **Support-Vertrag**, siehe
[Markt: Support-Vertrag](../plugins/apps/market.md#api-schluessel).

Bei einem Update bestehender Installationen holt `occ upgrade` über die
Market-App passende Versionen der installierten Apps aus dem Marktplatz, sofern
der Server den Marktplatz erreicht und `upgrade.automatic-app-update` nicht auf
`false` steht. Prüfen Sie danach die Apps: `occ app:list` zeigt aktivierte und
deaktivierte, `occ market:upgrade --list` die noch verfügbaren
Aktualisierungen. Näheres unter
[Apps und Marketplace](../administration/apps-market.md).

## Lokal nachbauen

Der Bauschritt selbst braucht keine CI. Ein lokaler Bau ruft dasselbe Skript
auf wie der Workflow, aus der Wurzel eines Git-Arbeitsbaums:

```bash
bash build/baue-release.sh
```

Ohne Angaben nimmt das Skript die Version aus `version.php`; mit
`--version <X.Y.Z>` und `--tag v<X.Y.Z>` prüft es dieselben Übereinstimmungen
wie der Workflow. Nötig sind PHP 8.4, Composer v2, `make`, `rsync`, `tar`,
`zip`, Node.js und die Minifizierer aus Schritt 3. Als `root` bricht das Skript
ab, solange `COMPOSER_ALLOW_SUPERUSER=1` nicht gesetzt ist: Composer liefe
sonst ohne seine Plugins, und das Paket wiche vom Bau des Workflows ab.

Das Skript löscht `lib/composer` und installiert die PHP-Abhängigkeiten ohne
Entwicklungspakete. So landen im Paket keine Entwicklungsabhängigkeiten aus
`make install-composer-deps` und keine Reste früherer Läufe. Zum
Weiterentwickeln holen Sie die Entwicklungsabhängigkeiten danach mit
`make install-composer-deps` zurück.

Das Ergebnis liegt in `build/release-artifacts/`: beide Archive,
`release-manifest.json`, `removed-release-files.txt` und `SHA256SUMS.txt`. Der
entpackte Stand steht in `build/release/owncloud-online/owncloud`. SBOM und
Bau-Bescheinigung erzeugt erst der Workflow. Byte-gleich zum veröffentlichten
Archiv wird ein lokaler Bau ohnehin nicht: `$OC_Build` enthält den Zeitpunkt
des Baus.

Wer `make dist-dir` ohne das Skript und ohne `RELEASE_CHANNEL=bwtech` aufruft,
bekommt den Vorgabewert `git` in `version.php`.

## Fehlersuche

| Symptom | Ursache | Abhilfe |
| --- | --- | --- |
| Bau bricht ab mit „Veraltete oder unversionierte .min-Geschwister oder Stempel - 'make minify-assets' ausführen und einchecken.“ | Eine JavaScript- oder CSS-Datei wurde geändert, ohne die `.min`-Fassung daneben neu zu erzeugen, oder `core/asset-stamp` ist nicht eingecheckt | `make minify-assets` ausführen und die erzeugten Dateien samt `core/asset-stamp` committen, mit `terser@5.49.1` und `clean-css-cli@5.6.3`; andere Versionen erzeugen abweichende Bytes |
| Bau bricht ab mit „Soll-Version … passt nicht zu version.php (…)“ | Tag oder Eingabe nennen eine andere Version als `$OC_VersionString` | `version.php` anpassen und committen, dann den Tag neu setzen; beim Handstart die Eingabe leer lassen oder berichtigen |
| Bau bricht ab mit „version.php liefert keinen $OC_VersionString.“ | `version.php` enthält keine lesbare Version | `$OC_VersionString` in `version.php` setzen |
| Bau bricht ab mit „Bau als root ohne COMPOSER_ALLOW_SUPERUSER=1 …“ | Das Skript läuft als `root` | Als normales Konto bauen oder `COMPOSER_ALLOW_SUPERUSER=1` setzen |
| Bau bricht ab mit „Composer-Abhängigkeiten nach fünf Anläufen nicht vollständig“ | Abhängigkeiten ließen sich auch nach fünf Versuchen nicht laden | Netzverbindung prüfen und den Bau erneut anstoßen |
| Lauf war erfolgreich, aber es gibt kein Release | Der Lauf wurde von Hand ohne die Option zum Anlegen eines Releases gestartet; veröffentlicht wird nur bei einem Tag oder mit dieser Option | Tag setzen oder den Lauf mit gesetzter Option wiederholen; die Dateien des alten Laufs hängen sieben Tage lang am Lauf selbst |
| Lauf bricht vor dem Veröffentlichen ab mit „Kein Release ohne SBOM.“ | Der Schritt für die SBOM ist gescheitert | Den Bau erneut anstoßen |
| `sha256sum -c` meldet „No such file or directory“ | Es wurde nur ein Teil der Release-Dateien heruntergeladen | Mit `--ignore-missing` prüfen |
| `sha256sum -c` meldet „FAILED“ | Unvollständiger oder veränderter Download | Datei erneut laden; bleibt es dabei, die Datei nicht verwenden |
| Bau-Bescheinigung fehlt im Release | Der Schritt darf fehlschlagen, ohne den Bau abzubrechen | Prüfsummen verwenden; für eine Bescheinigung den Bau erneut anstoßen |
| Nach dem Austausch meldet `occ`: „owncloud.online or one of the apps require upgrade - only a limited number of commands are available“ | Der Code ist neu, die Datenbank noch alt | `occ upgrade` ausführen; der Befehl steht in dieser Lage zur Verfügung, siehe [Backups und Updates](../administration/backups-updates.md) |
| `occ integrity:check-core` gibt nichts aus | Releases dieses Workflows sind nicht signiert; für den Kanal `bwtech` erzwingt der Kern die Prüfung deshalb nicht und überspringt sie | Erwartetes Verhalten, kein Beleg für das Archiv. Echtheit über `SHA256SUMS.txt` und die Bau-Bescheinigung prüfen |
| Nach dem Update fehlen Apps | Das Release liefert nur Kern-Apps und die Market-App aus | Apps über den Marktplatz nachinstallieren, siehe oben |
| `occ market:install` meldet „Installing apps is not supported because the app folder is not writable.“ | Das App-Verzeichnis ist für den Webserver-Benutzer nicht beschreibbar | Rechte des App-Verzeichnisses korrigieren |
