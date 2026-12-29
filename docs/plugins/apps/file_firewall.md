# BW-Tech File Firewall

!!! info "Nur mit API-Schlüssel"
    Diese App gibt es mit einem Support-Vertrag der BW-Tech GmbH; der
    Schlüssel des Vertrags ist der API-Schlüssel für den Marktplatz. Der
    Markt zeigt die App mit einem Schloss. Installieren und aktualisieren
    lässt sie sich erst, wenn der Schlüssel eingetragen ist: im **Markt** in
    der Seitenleiste **Support-Vertrag** öffnen, den Schlüssel einfügen und
    **Speichern** klicken. Einzelheiten stehen unter
    [Markt: Support-Vertrag](market.md#api-schluessel). App-ID `file_firewall`,
    Version 3.0.22.

Die App `file_firewall` sperrt Dateizugriffe nach Regeln, die Sie festlegen:
nach IP-Bereich, Gruppe, Gerät, Uhrzeit, Dateigröße, Dateityp, Tag oder Art der
Anfrage. Eine Anfrage wird gesperrt, wenn sie alle Bedingungen einer
Regelgruppe erfüllt. Die App richtet sich an Administratoren, die Dateizugriffe
etwa auf das Firmennetz, auf Bürozeiten oder auf bestimmte Geräte beschränken
müssen.

## Voraussetzungen

| Bereich | Anforderung |
| --- | --- |
| owncloud.online | 11.1.x. Für eine spätere Linie von owncloud.online braucht es eine neue Version der App. |
| PHP | 8.4 |
| Reverse-Proxy | `trusted_proxies` richtig gesetzt, sonst sehen IP-Regeln nur die Adresse des Proxys, siehe [Reverse-Proxy und TLS](../../administration/reverse-proxy.md) |

## Installation

1. Den Schlüssel des Support-Vertrags bei der BW-Tech GmbH anfragen.
2. In der Seitenleiste unter **Menü** den **Markt** öffnen und dort in der
   Seitenleiste des Markts auf **Support-Vertrag** klicken.
3. Den Schlüssel in das Feld **Schlüssel des Support-Vertrags** einfügen und
   **Speichern** klicken. Einen Schlüssel, den der Marktplatz nicht kennt,
   speichert der Markt nicht. **Status prüfen** zeigt, ob der Vertrag gilt.
4. Die App „BW-Tech File Firewall“ aufrufen und **Installieren** klicken.

Auf der Kommandozeile:

```bash
sudo -u www-data php8.4 occ config:app:set market key --value '<SCHLÜSSEL>'
sudo -u www-data php8.4 occ market:install file_firewall
```

`market:install` lädt die App, installiert sie und schaltet sie ein. Ist die App
schon vorhanden und nur abgeschaltet, genügt
`sudo -u www-data php8.4 occ app:enable file_firewall`. Was beim Eintragen des
Schlüssels auf der Kommandozeile zu beachten ist, steht unter
[Markt: Support-Vertrag](market.md#api-schluessel).

Bei der Installation und nach Updates, die mindestens die zweite Stelle der
Version ändern, übernimmt die App Regeln einer früheren Firewall-Installation samt Protokollierung, sofern vorhanden: aus
`firewall.rules` in `config/config.php` und aus den App-Werten der App-ID
`firewall`. Hat `file_firewall` schon eigene Regelgruppen, übernimmt sie nichts
und meldet die Zahl der nicht übernommenen Gruppen. Vergleichen Sie dann von
Hand mit `occ firewall:list`.

## Einrichtung

Die Regeln stehen unter **Einstellungen → Administration → Sicherheit**,
Abschnitt „BW-Tech File Firewall“. Jedes Feld einer Regel trägt seine
Beschriftung über sich. Ungültige Werte markiert die Seite beim Speichern am
Feld und speichert dann nichts.

1. **Gruppe hinzufügen** legt eine „Neue Regelgruppe“ an. Geben Sie ihr einen
   Namen. Gesperrte Anwender sehen diesen Namen in der Fehlermeldung.
2. Bedingungstyp, Operator und Wert wählen. **Bedingung hinzufügen** hängt
   weitere Bedingungen an. Gesperrt wird nur, wenn alle zutreffen.
3. Für eine neue Regel „Testmodus (nur protokollieren)“ anhaken. Passende
   Anfragen landen dann nur im Protokoll und im Zähler „Testtreffer“.
4. **Regeln speichern** klicken. Erst dann wirken Änderungen, auch gelöschte
   Gruppen und Bedingungen.

Je Regelgruppe gibt es den Schalter „Aktiv“, den Testmodus und den Zähler
„Treffer“. „Testtreffer“ erscheint, sobald es welche gibt; „Letzter Treffer“
(Zeit in UTC) zeigt der Zähler, wenn Sie mit der Maus darauf zeigen.
**Statistik zurücksetzen** setzt nach einer Rückfrage alle Zähler auf null; das
wirkt sofort, ohne **Regeln speichern**.

„Protokollierung“ steuert, was die App ins Serverprotokoll schreibt:

| Auswahl | Wirkung |
| --- | --- |
| Aus | nichts außer Treffern im Testmodus (Vorgabe) |
| Nur blockierte Anfragen | jede gesperrte Anfrage als Warnung mit Konto, IP-Adresse, URL und Regelgruppe |
| Alle Anfragen | zusätzlich jede durchgelassene Anfrage, auf Stufe Info; sichtbar nur, wenn die Protokollstufe 1 oder niedriger ist |

Treffer im Testmodus schreibt die App immer, unabhängig von dieser Auswahl.

### Bedingungen

| Bedingung | Typ | Operatoren | Wert |
| --- | --- | --- | --- |
| Benutzergruppe | `user_group` | ist, ist nicht | eine Gruppe |
| User-Agent | `user_agent` | entspricht, entspricht nicht | Muster mit `*` am Anfang oder Ende, etwa `*curl*`; ohne `*` muss der ganze User-Agent passen |
| Benutzergerät | `device` | ist, ist nicht | „Android-Client“, „iOS-Client“, „Desktop-Client“, „Andere (Browser usw.)“ |
| IP-Bereich (IPv4) | `ip_range_ipv4` | ist, ist nicht | CIDR, z. B. `192.168.0.0/16` |
| IP-Bereich (IPv6) | `ip_range_ipv6` | ist, ist nicht | CIDR |
| Anfragezeit | `time` | ist, ist nicht | Startzeit, Endzeit, Zeitzone |
| Anfrage-URL | `request_url` | enthält, enthält nicht | Teil der URL, Namen so, wie man sie liest (`/Geschäftsführung`) |
| Anfragetyp | `request_type` | ist, ist nicht | siehe nächste Tabelle |
| Dateigröße (Upload) | `upload_size` | kleiner als, größer oder gleich | Größe in Bytes |
| Datei-MIME-Typ (Upload) | `file_mimetype` | ist, ist nicht, beginnt mit, beginnt nicht mit, endet mit, endet nicht mit | MIME-Typ, z. B. `application/x-msdownload` |
| Systemtag der Datei | `system_tag` | ist, ist nicht | ein Tag an der Datei oder an einem übergeordneten Ordner |
| Regulärer Ausdruck | `regex` | ist, ist nicht | Ausdruck und Zielfeld (Gruppe, User-Agent, Client-IP, URL oder MIME-Typ) |

Zur Anfragezeit: Die Vorgabe „Serverzeit“ ist in owncloud.online UTC. Für
Bürozeiten wählen Sie eine Zeitzone, etwa `Europe/Berlin`. Ein Zeitfenster darf
über Mitternacht reichen, etwa 18:00 bis 06:00.

Reguläre Ausdrücke schreiben Sie mit Begrenzern (`/geheim/i`) oder ohne
(`geheim\.txt$`, dann ohne Unterscheidung von Groß- und Kleinschreibung).

„Enthält“ und reguläre Ausdrücke auf die Anfrage-URL vergleichen die Adresse
so, wie sie ankommt, und so, wie owncloud.online sie liest: mit dekodierten
Umlauten und Leerzeichen, in jeder Schreibweise desselben Pfads. Beim Kopieren,
Verschieben und Hochladen großer Dateien in Teilen steht der Ordner nur im
Ziel, deshalb zählt auch das Ziel (seit 3.0.20). „Enthält nicht“ sieht nur die
Adresse, wie sie ankommt.

!!! tip "Einen Ordner schützen"
    Eine Regel auf die Adresse sieht nur die Adresse. Eine Datei lässt sich
    auch über ihre Nummer abrufen, etwa als Vorschau oder in einem Editor, oder
    im Archiv eines übergeordneten Ordners. Geben Sie dem Ordner einen Tag und
    legen Sie die Regel auf den Systemtag: Sie prüft die Datei selbst.

Ob eine Anfrage liest, entscheidet nicht ihre Methode: POST oder PUT an die
Adresse eines Downloads zählt wie GET. Als Lesen zählt seit 3.0.21 auch, ein
Bild als Profilbild auszuwählen, ebenso die Vorschau eines öffentlichen Links
über `remote.php/dav/public-files` und der Abruf der Änderungen, die ONLYOFFICE
für den Versionsverlauf aufhebt.

Tag-Regeln, die das Lesen sperren, gelten auch für Kopieren und Verschieben:
Wäre eine gesperrte Datei danach am Ziel lesbar, etwa weil eine Kopie keine
Tags trägt, lehnt die App den Vorgang ab; WebDAV antwortet mit HTTP 403. Das
gilt auch für ältere Versionen einer Datei und für öffentliche Links mit
Schreibrecht. Lässt sich die Quelle nicht bestimmen, gilt sie als gesperrt,
sofern eine Tag-Regel sie sperren könnte. Kopieren und Verschieben innerhalb
des gesperrten Bereichs und das Wiederherstellen einer Version bleiben erlaubt.

Tag-Regeln für Schreibzugriffe, etwa auf `upload` oder `public_link`, prüft
die App an der Datei und am Ziel, so wie der Kern sie auflöst: Anders
geschriebene Pfade, etwa Ordnernamen in ISO-8859-1 oder „..“ im Ziel von
Kopieren und Verschieben, führen zur selben Entscheidung. Lässt sich das Ziel
eines Schreibzugriffs nicht bestimmen, gilt es als gesperrt, sofern eine
Tag-Regel den Benutzer treffen könnte (seit 3.0.19).

| Anfragetyp | Wert | Erfasst |
| --- | --- | --- |
| Datei-Upload (PUT/MKCOL/MOVE/COPY) | `upload` | schreibende WebDAV-Anfragen |
| Datei-Upload inkl. öffentlicher Links und Bulk-Upload (nur Dateiinhalt) | `file_upload` | das Hochladen von Dateiinhalt, auch über öffentliche Links und Bulk-Upload |
| Datei-Download (GET) | `download` | jedes Lesen von Dateiinhalt: Downloads, auch als ZIP, Vorschaubilder, Versionen, Papierkorb, Texteditor, Galerie |
| WebDAV-Durchsuchen (PROPFIND) | `webdav` | Verzeichnislisten (PROPFIND) und andere WebDAV-Anfragen ohne Dateiinhalt, etwa OPTIONS; nicht DELETE |
| WebDAV, jede Methode (remote.php) | `webdav_any` | jeden Dateizugriff über `remote.php` |
| Öffentliche Linkfreigabe | `public` | Zugriffe über öffentliche Links, auch Vorschau und WebDAV; wer im selben Browser angemeldet ist, gilt dabei als Besucher des Links |
| API-Anfrage | `api` | Dateizugriffe während eines OCS- oder API-Aufrufs |
| Andere | `other` | alles Übrige, etwa DELETE und das Speichern im Texteditor, in ONLYOFFICE und in Collabora Online |

Eigene Clients mit Branding ordnen Sie in `config/config.php` einem Gerätetyp zu.
Die App vergleicht das Muster mit dem User-Agent, ohne Groß- und
Kleinschreibung zu unterscheiden. `*` am Anfang heißt „endet mit“, `*` am Ende
„beginnt mit“, `*` an beiden Enden „enthält“; ohne `*` muss der ganze
User-Agent übereinstimmen. Der Name des Clients steht meist mitten im
User-Agent, nehmen Sie deshalb in der Regel `*name*`. Den genauen User-Agent
finden Sie im Zugriffsprotokoll des Webservers.

```php
'firewall.branded_clients' => [
    '*meinefirma-android*' => 'android_branded',
    '*meinefirma-ios*' => 'ios_branded',
    '*meinefirma-desktop*' => 'desktop_branded',
],
```

Danach bietet die Bedingung „Benutzergerät“ zusätzlich die Einträge „… (mit
Branding)“, „Alle Clients mit Branding“ und „Alle Clients ohne Branding“.

### Kommandozeile

```bash
# Regeln anzeigen (Protokollierung, Gruppen, Bedingungen, Zähler)
sudo -u www-data php8.4 occ firewall:list
sudo -u www-data php8.4 occ firewall:list --output=json

# Zugriffe außerhalb des Firmennetzes sperren
sudo -u www-data php8.4 occ firewall:add-rule "Nur Firmennetz" \
  -c "ip_range_ipv4:is_not:10.0.0.0/8"

# Uploads der Gruppe Extern nach Feierabend sperren, erst im Testmodus
sudo -u www-data php8.4 occ firewall:add-rule "Extern nach Feierabend" \
  -c "user_group:is:extern" \
  -c "request_type:is:upload" \
  -c "time:is:18:00-06:00@Europe/Berlin" \
  --test-mode

# erste Regelgruppe der Liste löschen (Index 0)
sudo -u www-data php8.4 occ firewall:delete-rule 0

# Regeln sichern und wieder einspielen
sudo -u www-data php8.4 occ firewall:export /tmp/firewall-regeln.json
sudo -u www-data php8.4 occ firewall:import /tmp/firewall-regeln.json
sudo -u www-data php8.4 occ firewall:import --replace /tmp/firewall-regeln.json
```

Eine Bedingung schreiben Sie als `typ:operator:wert`. Die Operatoren heißen auf
der Kommandozeile `is`, `is_not`, `matches`, `not_matches`, `contains`,
`not_contains`, `less`, `greater_equal`, `begins_with`, `not_begins_with`,
`ends_with` und `not_ends_with`. `--disabled` legt eine Gruppe abgeschaltet an.

Ein Zeitfenster schreiben Sie als `HH:MM-HH:MM`, wahlweise mit `@<zeitzone>`.
Eine unbekannte Zeitzone verwirft die App ohne Meldung, dann gilt UTC. Bei
`regex` hängen Sie das Zielfeld mit `|` an, etwa
`-c 'regex:is:geheim|request_url'`; ein `|` im Ausdruck selbst geht deshalb nur
über die Oberfläche. Zielfelder sind `user_group`, `user_agent`,
`ip_range_ipv4`, `ip_range_ipv6`, `request_url` und `file_mimetype`.

`firewall:list` nummeriert die Gruppen ab 1 („Rule Group 1“),
`firewall:delete-rule` zählt ab 0. Die erste Gruppe der Liste löschen Sie also
mit `firewall:delete-rule 0`. Der Befehl fragt nicht nach.

`firewall:import` hängt die Gruppen der Datei an; `--replace` ersetzt alle
vorhandenen. Steht in der Datei ein `logLevel`, übernimmt der Import auch die
Protokollierung. Die Datei muss für den Webserver-Benutzer lesbar sein. Legen
Sie Exporte nicht im Installationsverzeichnis ab.

### REST-API

Für Skripte gibt es eine OCS-Schnittstelle unter
`/ocs/v2.php/apps/file_firewall/api/v1`. Sie verlangt die Anmeldung eines
Administratorkontos per Basic Auth und die Kopfzeile `OCS-APIREQUEST: true`.
Hat das Konto die Zwei-Faktor-Anmeldung eingeschaltet, melden Sie sich mit
einem App-Passwort an.

| Methode und Pfad | Zweck |
| --- | --- |
| `GET /rules` | alle Regelgruppen lesen |
| `POST /rules` | alle Regelgruppen ersetzen (Parameter `rules` als JSON, wahlweise `logLevel` 0 bis 2) |
| `DELETE /rules/<index>` | eine Regelgruppe löschen; der Index zählt ab 0 |
| `GET /groups`, `GET /systemtags` | Gruppen und Systemtags für Bedingungen |
| `POST /stats/reset` | Zähler zurücksetzen |

```bash
curl -u admin -H "OCS-APIREQUEST: true" \
  "https://cloud.example.com/ocs/v2.php/apps/file_firewall/api/v1/rules?format=json"
```

`POST /rules` ersetzt die komplette Liste. Um eine Gruppe hinzuzufügen, lesen Sie
die Regeln zuerst und schicken sie mit der neuen Gruppe zurück.

## Nutzung

Gesperrte Zugriffe über WebDAV, also aus Desktop-Client, mobilen Apps oder einem
verbundenen Laufwerk, enden mit HTTP 403 und der Meldung „Zugriff durch die
BW-Tech File Firewall verweigert: <Name der Regelgruppe>“, in der Sprache des
Kontos beziehungsweise des Browsers. Dieselbe Meldung zeigt die Weboberfläche bei
einem gesperrten Upload, ebenso die Fehlerseite eines gesperrten öffentlichen
Links. Gesperrtes Lesen außerhalb von WebDAV, etwa ein Vorschaubild oder der
Texteditor, endet mit einem Fehler der jeweiligen App.

## Grenzen und Hinweise

- **Administratoren** sperrt die App nie. Prüfen Sie Regeln mit einem normalen
  Konto.
- **Kommandozeile und Cron** sind ausgenommen.
- **Anmeldung.** Die App sperrt Dateizugriffe, nicht die Anmeldung. Anfragen
  ohne Anmeldung prüft sie nur bei öffentlichen Links.
- **OCS-Aufrufe** selbst sperrt die App nicht. Eine Regel vom Typ `api` greift
  nur bei Dateizugriffen während eines solchen Aufrufs. Das Anlegen einer
  Freigabe über OCS bleibt zum Beispiel möglich.
- **Fehler in der Auswertung.** Scheitert die Auswertung einer Regel mit einem
  Fehler, lässt die App die Anfrage durch. Testen Sie neue Regeln im Testmodus
  und lesen Sie das Protokoll.
- **Systemtags.** Eine Tag-Regel bleibt an ihren Tag gebunden, auch wenn er
  umbenannt wird. Ist der Tag gelöscht oder sein Name mehrfach vergeben,
  markieren die Verwaltung und `occ firewall:list` die Regel. Prüfen Sie
  Tag-Regeln vor dem Einsatz im Testmodus auf den Wegen, die für Sie zählen,
  etwa ZIP-Downloads mehrerer Dateien und öffentliche Links. Bekannte Grenze:
  Wird eine Datei aus dem Papierkorb an einem anderen Ort wiederhergestellt,
  gilt dort ein Tag nicht mehr, den sie nur von ihrem früheren Ordner geerbt
  hat. Trägt sie den Tag selbst oder kommt sie an ihren früheren Ort zurück,
  bleibt sie gesperrt.
- **IP-Regeln hinter einem Reverse-Proxy** brauchen `trusted_proxies`, sonst
  zählt für alle Anfragen die Adresse des Proxys.
- **IP-Regeln und Dokumentenserver.** ONLYOFFICE und Collabora holen Dokumente
  selbst vom Server. Es gelten die Regeln des Benutzers, für den sie lesen, aber
  eine Bedingung auf die IP-Adresse sieht die Adresse des Dokumentenservers.
  Lassen Sie sein Netz in solchen Regeln zu, sonst öffnen sich Dokumente nicht
  mehr. Mit eingeschalteter Verschlüsselung prüft die App das Lesen erst seit
  3.0.21, das Speichern seit 3.0.22.
- **Speichern in einem Editor** zählt nicht als Datei-Upload. Soll eine Regel
  auch das Speichern im Texteditor, in ONLYOFFICE und in Collabora Online
  sperren, lassen Sie den Anfragetyp weg.
- **Programme auf dem Server.** Virenscanner, Suchindex und AI Documents lesen
  Dateien selbst auf dem Server. Regeln gelten dort nicht.
- **Namen der Regelgruppen** sehen gesperrte Anwender in der Fehlermeldung.
  Wählen Sie Namen, die nach außen passen.
- **Gespeichert** werden Regeln, Protokollierung und Zähler als App-Werte in der
  Datenbank. Eine Datenbanksicherung enthält sie; `occ firewall:export` liefert
  sie zusätzlich als JSON-Datei.
