# Markt

Mit dem Markt installieren, aktualisieren und entfernen Administratoren Apps in
der Weboberfläche. Die Apps kommen aus dem Marktplatz unter
`https://marketplace.owncloud.online`. Für Server ohne Internetzugang lässt sich
stattdessen ein Katalog im Dateisystem einrichten. Die App bringt außerdem die
`occ`-Befehle `market:*` mit.

!!! note "Verfügbarkeit"
    Im Kern enthalten. Das Serverarchiv bringt die App mit und schaltet sie bei
    der Installation ein. App-ID `market`, Version 1.2.7 in owncloud.online
    11.1.5. Der Marktplatz führt sie zusätzlich als öffentliche App.

## Voraussetzungen

| Bereich | Anforderung |
| --- | --- |
| owncloud.online | 11.1 oder neuer |
| PHP | 8.4 oder neuer |
| Netzwerk | ausgehende HTTPS-Verbindungen vom Server zu `marketplace.owncloud.online`. Ohne Internetzugang siehe [Ohne Internetzugang](#ohne-internetzugang). |
| App-Verzeichnis | für den Benutzer des Webservers beschreibbar, `operation.mode` steht auf `single-instance` |
| Cron | für die Suche nach Updates |

## Installation

Nichts zu tun: Die App gehört zum Server. Wurde sie abgeschaltet:

```bash
sudo -u www-data php8.4 occ app:enable market
```

Solange die App aus ist, fehlen der Eintrag **Markt** in der Seitenleiste und
alle Befehle `occ market:*`.

## Apps installieren und aktualisieren

![Markt, Ansicht Entdecken mit App-Karten, links Installierte Apps, App-Bundles, Updates, die Kategorien und die Einstellungen](../../assets/screenshots/de/market.png)

Den Markt öffnen Administratoren in der Seitenleiste unter **Menü** → **Markt**.
Andere Konten sehen den Eintrag nicht.

| Eintrag in der Seitenleiste | Inhalt |
| --- | --- |
| **Apps suchen …** | filtert die angezeigte Liste |
| **Entdecken** | alle Apps des Katalogs |
| **Installierte Apps** | alle Apps dieser Instanz mit Version, Status und Kompatibilität |
| **App-Bundles** | Pakete aus mehreren Apps |
| **Updates** | Apps, für die der Katalog eine neuere Version hat |
| **Kategorien** | der Katalog nach Kategorien |
| **Einstellungen** | **Support-Vertrag** und **Cache leeren** |

So installieren Sie eine App:

1. Die App unter **Entdecken** oder über die Suche finden und **Details**
   öffnen.
2. **Installieren** klicken.

Der Markt lädt das Paket, entpackt es in das beschreibbare App-Verzeichnis und
schaltet die App ein. Pakete aus dem Marktplatz installiert er nur, wenn ihre
SHA-256-Prüfsumme zum Katalog passt und das Paket zur gewählten App und Version
gehört. Scheitert das Einschalten, löscht er das entpackte Verzeichnis wieder.

Apps mit Support-Vertrag tragen ein Schloss. Ohne gültigen Vertrag steht auf
ihrer Detailseite **Support-Vertrag anfragen** statt **Installieren**, siehe
[Support-Vertrag](#api-schluessel).

Neue Versionen stehen unter **Updates**. **Aktualisieren** spielt sie ein.

Dieselben Schritte auf der Kommandozeile:

| Befehl | Wirkung |
| --- | --- |
| `occ market:list` | App-IDs aller Apps im Katalog |
| `occ market:install <app-id>` | installiert die App und schaltet sie ein. Ist sie schon da, spielt der Befehl ein Update innerhalb der Hauptversion ein. |
| `occ market:install --local <paket.tar.gz>` | installiert ein Paket aus dem Dateisystem, schaltet die App aber nicht ein. Danach `occ app:enable <app-id>` ausführen. |
| `occ market:upgrade --list` | zeigt verfügbare Updates |
| `occ market:upgrade <app-id>` oder `--all` | aktualisiert eine oder alle Apps |
| `occ market:upgrade --major <app-id>` | lässt den Wechsel der Hauptversion zu |
| `occ market:uninstall <app-id>` | schaltet die App ab und löscht ihr Verzeichnis |

Alle Befehle laufen als Benutzer des Webservers, zum Beispiel
`sudo -u www-data php8.4 occ market:list`. Was beim Entfernen mit den Daten
einer App geschieht, steht unter
[Apps verwalten](../../administration/apps-market.md).

## Support-Vertrag {#api-schluessel}

![Markt, Dialog Support-Vertrag mit dem Feld für den Schlüssel, dem Zustand Kein Schlüssel hinterlegt und den Knöpfen Status prüfen und Speichern](../../assets/screenshots/de/market-support.png)

Manche Apps gibt es mit einem Support-Vertrag der BW-Tech GmbH. Ihre Seiten in
dieser Dokumentation beginnen mit dem Kasten „Nur mit API-Schlüssel“: Der
Schlüssel des Vertrags ist der API-Schlüssel für den Marktplatz. Der Markt
zeigt diese Apps mit einem Schloss. Installieren und aktualisieren lassen sie
sich erst mit einem gültigen Vertrag.

1. Den Vertrag und seinen Schlüssel bei der BW-Tech GmbH anfragen.
2. Im **Markt** in der Seitenleiste unter **Einstellungen** auf
   **Support-Vertrag** klicken.
3. Den Schlüssel in das Feld **Schlüssel des Support-Vertrags** einfügen und
   **Speichern** klicken.

Einen Schlüssel, den der Marktplatz nicht kennt, speichert der Markt nicht.
**Status prüfen** fragt beim Marktplatz nach und zeigt, ob der Vertrag aktiv
ist, bis wann er gilt, wie viele Systeme ihn nutzen und ob dieses System
freigeschaltet ist. Schaltet der Vertrag eine App nicht frei, steht der Grund
dort und auf der Detailseite der App.

Auf der Kommandozeile:

```bash
sudo -u www-data php8.4 occ config:app:set market key --value '<SCHLÜSSEL>'
```

Der Schlüssel steht danach in der Shell-Historie. Wählen Sie anschließend im
Markt **Cache leeren**, damit Oberfläche und `occ market:install` den Katalog
mit dem neuen Schlüssel laden.

Steht der Schlüssel als `'marketplace.key' => '<SCHLÜSSEL>',` in
`config/config.php`, hat dieser Eintrag Vorrang. Der Dialog **Support-Vertrag**
zeigt dann „Der Schlüssel steht in der config.php.“ Ändern lässt sich der
Schlüssel nur noch dort; **Status prüfen** funktioniert weiter.

### Was der Markt dabei übermittelt

Jede Anfrage an den Marktplatz nennt die Version der Markt-App. Ist ein
Schlüssel eingetragen, schickt der Markt außerdem die `instanceid` aus
`config/config.php`, den Hostnamen der Instanz und die Serverversion mit. Daran
unterscheidet der Marktplatz die Systeme eines Vertrags. Den Hostnamen lassen
Sie mit `'marketplace.send_host' => false,` weg. Schlüssel und diese Angaben
gehen nur an die Adresse aus `appstoreurl`, nur über HTTPS und nicht an andere
Server, auch nicht bei einer Weiterleitung.

### Wenn der Vertrag endet

Installierte Apps laufen in ihrer Version weiter. Sie bekommen keine Updates
mehr und lassen sich erst nach einer Verlängerung wieder oder auf einem anderen
System installieren; der Schlüssel bleibt derselbe.

Neue Versionen dieser Apps erscheinen jeweils für eine Linie von
owncloud.online, etwa 11.1 mit allen ihren Updates (`max-version` in der
`appinfo/info.xml` der App). Für die nächste Linie braucht es eine neue Version
der App. Mit laufendem Vertrag holt das Update von owncloud.online sie aus dem
Marktplatz. Ohne Vertrag bricht `occ upgrade` mit „Upgrade is not possible“ ab,
bis die App mit `occ app:disable <app-id>` abgeschaltet ist; ihre Daten bleiben
erhalten.

## Einstellungen in config.php

| Schlüssel | Vorgabe | Wirkung |
| --- | --- | --- |
| `appstoreurl` | `https://marketplace.owncloud.online` | Adresse des Marktplatzes. `file:///pfad` schaltet auf einen eigenen Katalog im Dateisystem um, `local` auf den Beispielkatalog in der App. |
| `marketplace.key` | nicht gesetzt | Schlüssel des Support-Vertrags (API-Schlüssel). Hat Vorrang vor dem Schlüssel aus der Oberfläche. |
| `marketplace.send_host` | `true` | `false` lässt den Hostnamen der Instanz in den Anfragen an den Marktplatz weg. |
| `marketplace.ca` | nicht gesetzt | Pfad zu einer CA-Datei oder einem Verzeichnis mit CA-Zertifikaten, mit denen der Markt das TLS-Zertifikat des Marktplatzes prüft, etwa hinter einem Proxy mit eigener CA. Jeden anderen Wert übergeht der Markt seit 1.2.6 mit einer Warnung im Protokoll. Mit `false` schalten Sie die Prüfung also nicht mehr ab. |
| `has_internet_connection` | `true` | `false` sperrt Katalog und Downloads vom Marktplatz. Ein Katalog im Dateisystem funktioniert weiter. Der Markt erkennt nur den Wahrheitswert `true`; mit `occ config:system:set` deshalb immer `--type boolean` angeben. |

Geht der Server über einen Proxy ins Internet, nutzt der Markt die Einträge
`proxy` und `proxyuserpwd` aus derselben Datei.

## Benachrichtigung über Updates

Ein Hintergrund-Job sieht alle 15 Minuten nach, ob sich der Katalog des
Marktplatz geändert hat, und prüft dann die installierten Apps auf neuere
Versionen. Hat sich nichts geändert, prüft er sie einmal am Tag. Gemeldet werden nur Versionen, die zur laufenden
Serverversion passen. Jedes Mitglied der Gruppe `admin` bekommt dazu eine
Benachrichtigung: „Ein Update für … auf Version … ist verfügbar.“
Voraussetzung sind laufende Hintergrund-Jobs (siehe
[Hintergrund-Jobs](../../administration/background-jobs.md)) und die
eingeschaltete App [Benachrichtigungen](notifications.md).

Andere oder zusätzliche Gruppen legen Sie als JSON-Liste fest:

```bash
sudo -u www-data php8.4 occ config:app:set market notify_groups --value '["admin","it-betrieb"]'
```

## Ohne Internetzugang {#ohne-internetzugang}

Einzelne Pakete spielen Sie direkt aus dem Dateisystem ein und schalten die App
danach ein:

```bash
sudo -u www-data php8.4 occ market:install --local /srv/pakete/configreport-1.0.2.tar.gz
sudo -u www-data php8.4 occ app:enable configreport
```

Für einen eigenen Katalog legen Sie ein Verzeichnis mit den Dateien
`apps.json`, `categories.json` und `bundles.json` an, kopieren die Pakete
hinein und tragen das Verzeichnis ein:

```bash
sudo -u www-data php8.4 occ config:system:set appstoreurl --value 'file:///srv/app-katalog'
```

Ein Eintrag in `apps.json`:

```json
[
  {
    "id": "configreport",
    "name": "Admin Config Report",
    "categories": ["tools"],
    "downloadable": true,
    "releases": [
      {
        "version": "1.0.2",
        "platformMin": "11.1",
        "platformMax": "11.99",
        "license": "AGPL-3.0",
        "download": "configreport-1.0.2.tar.gz",
        "checksum": "sha256:<Prüfsumme>"
      }
    ]
  }
]
```

- Jede Kategorie aus `categories` muss in `categories.json` stehen, zum
  Beispiel `[{"id": "tools", "translations": {"en": {"name": "Tools"}, "de": {"name": "Werkzeuge"}}}]`.
- `bundles.json` enthält `[]`, wenn Sie keine Bundles brauchen.
- `download` ist ein Pfad relativ zum Katalogverzeichnis oder eine
  HTTPS-Adresse. Pfade außerhalb des Katalogverzeichnisses lehnt der Markt ab
  („Local app archive … is not inside the catalog directory.“).
- Mit `checksum` prüft der Markt jedes Paket nach dem Laden. Den Wert liefert
  `sha256sum <paket>`; übernehmen Sie nur die 64 Zeichen vor dem Dateinamen.
- Eine `http://`-Adresse nimmt der Markt seit 1.2.6 nur mit `checksum` an. Leitet
  eine HTTPS-Adresse auf `http://` weiter, lehnt er das Paket ab.
- Verzeichnis und Pakete müssen für den Benutzer des Webservers lesbar sein.
- Der Markt liest die drei Dateien bei jedem Aufruf neu.

Das vollständige Format beschreibt die Datei `marketplace/README.md` im
Verzeichnis der App. Mit dem Wert `local` für `appstoreurl` zeigt der Markt den
Katalog aus diesem Verzeichnis. Er enthält nur einen Beispieleintrag und dient
als Vorlage.

## Grenzen und Hinweise

- Den Markt sehen nur Administratoren.
- Die App kann sich nicht selbst entfernen („Market app can not uninstall
  itself.“). Mitgelieferte Apps lassen sich nur abschalten.
- Apps, die zum Server gehören, zum Beispiel „Dateien“, kommen nur mit dem
  Server. Seit 1.2.7 übergeht der Markt sie auch dann, wenn sie in einem Katalog
  stehen. Verschlüsselung (`encryption`) und Konfigurationsbericht
  (`configreport`) sind eigene Pakete und davon ausgenommen.
- Vor jedem Abruf fragt der Markt beim Marktplatz nach, ob sich der Katalog
  geändert hat, und holt ihn nur dann neu. Neue Apps und Versionen erscheinen
  deshalb sofort; die geöffnete Seite prüft alle 30 Sekunden. Bei einem
  Katalog-Server, der diese Abfrage nicht anbietet, gilt weiter ein
  Zwischenspeicher von bis zu 30 Minuten. **Cache leeren** lädt den Katalog
  sofort neu.
- Ältere Versionen spielt der Markt nicht ein. Er bietet nur Versionen an, die
  höher als die installierte sind und zur Serverversion passen.
- Ist das App-Verzeichnis nicht beschreibbar oder steht `operation.mode` auf
  `clustered-instance`, installiert der Markt nichts. Den Weg über ein Paket von
  Hand beschreibt [Apps verwalten](../../administration/apps-market.md).
- Ein App-Verzeichnis mit `.git` löscht `occ market:uninstall` nie.

## Fehlersuche

| Meldung | Ursache | Abhilfe |
| --- | --- | --- |
| „Unbekannte App (…)“ | Die App-ID steht nicht im Katalog: Tippfehler, falscher Katalog in `appstoreurl` oder der Katalog liegt noch im Zwischenspeicher | `occ market:list` prüfen, `appstoreurl` prüfen, **Cache leeren** |
| Auf der Detailseite steht **Support-Vertrag anfragen** statt **Installieren** | Die App gibt es mit einem Support-Vertrag, und für dieses System ist kein gültiger Vertrag eingetragen | [Support-Vertrag](#api-schluessel) eintragen, **Status prüfen** nennt den Grund |
| „Ungültigen API-Key für den Marktplatz eingegeben“ | Der Marktplatz lehnt den hinterlegten Schlüssel ab | Schlüssel prüfen, **Status prüfen** im Dialog **Support-Vertrag** aufrufen oder bei der BW-Tech GmbH nachfragen |
| „No marketplace connection: …“ (nur englisch) | Der Server erreicht den Marktplatz nicht: DNS, Firewall, Proxy oder TLS-Prüfung | Verbindung vom Server aus testen, siehe unten. Bei eigener CA oder selbst signiertem Zertifikat das CA-Zertifikat als Datei ablegen und deren Pfad in `marketplace.ca` eintragen; `false` wirkt nicht mehr. |
| „Die Internetverbindung ist deaktiviert.“ | `has_internet_connection` steht auf `false` oder wurde ohne `--type boolean` gesetzt | `occ config:system:set has_internet_connection --value true --type boolean` oder einen eigenen Katalog nutzen |
| „Downloaded package for … failed the sha256 checksum verification.“ (nur englisch) | Das geladene Paket passt nicht zur Prüfsumme im Katalog | Erneut versuchen. Bleibt der Fehler, der BW-Tech GmbH melden. |
| „Keine kompatible Version für … gefunden“ | Keine Version der App passt zur laufenden Serverversion | Serverversion mit `occ status` prüfen |

Verbindung vom Server aus testen:

```bash
curl -sS -o /dev/null -w '%{http_code}\n' https://marketplace.owncloud.online/api/v1/categories.json
```

Gibt der Befehl `200` aus, stimmen Namensauflösung, Firewall und Zertifikat.
Hinter einem Proxy ergänzen Sie `-x http://<proxy>:<port>`.
