# Audit Log

!!! info "Nur mit API-Schlüssel"
    Diese App gibt es mit einem Support-Vertrag der BW-Tech GmbH; der
    Schlüssel des Vertrags ist der API-Schlüssel für den Marketplace. Der
    Markt zeigt die App mit einem Schloss. Installieren und aktualisieren
    lässt sie sich erst, wenn der Schlüssel eingetragen ist: im **Markt** in
    der Seitenleiste **Support-Vertrag** öffnen, den Schlüssel einfügen und
    **Speichern** klicken. Einzelheiten stehen unter
    [Markt: Support-Vertrag](market.md#api-schluessel). App-ID `audit_log`,
    Version 2.0.13.

Die App `audit_log` schreibt mit, wer wann was getan hat: Anmeldungen,
Dateizugriffe, Freigaben, Änderungen an Konten und Gruppen, Tags, Kommentare,
das Ein- und Ausschalten von Apps und jeden `occ`-Befehl. Sie ist für Instanzen
gedacht, die Zugriffe und Änderungen nachweisen müssen. Jeder Eintrag ist eine
JSON-Zeile, die SIEM-Systeme wie Splunk, ELK oder Graylog direkt einlesen.

## Voraussetzungen

| Bereich | Anforderung |
| --- | --- |
| owncloud.online | 11.1.x. Für eine spätere Linie von owncloud.online braucht es eine neue Version der App. |
| PHP | 8.4; neuere PHP-Versionen lässt das Paket nicht zu |
| Cron | für die tägliche Rotation, siehe [Hintergrund-Jobs (Cron)](../../administration/background-jobs.md) |
| Protokollverzeichnis | für den Webserver-Benutzer beschreibbar |

## Installation

1. Den Schlüssel des Support-Vertrags bei der BW-Tech GmbH anfragen.
2. In der Seitenleiste unter **Menü** den **Markt** öffnen und dort in der
   Seitenleiste des Markts auf **Support-Vertrag** klicken.
3. Den Schlüssel in das Feld **Schlüssel des Support-Vertrags** einfügen und
   **Speichern** klicken. Einen Schlüssel, den der Marketplace nicht kennt,
   speichert der Markt nicht. **Status prüfen** zeigt, ob der Vertrag gilt.
4. Die App „Audit Log“ aufrufen und **Installieren** klicken.

Auf der Kommandozeile, wenn der Schlüssel schon eingetragen ist:

```bash
sudo -u www-data php8.4 occ market:install audit_log
```

`market:install` lädt die App, installiert sie und schaltet sie ein. Ist die App
schon vorhanden und nur abgeschaltet, genügt
`sudo -u www-data php8.4 occ app:enable audit_log`. Wie Sie den Schlüssel auf
der Kommandozeile eintragen, steht unter
[Markt: Support-Vertrag](market.md#api-schluessel).

## Einrichtung

### Eigene Protokolldatei

Richten Sie immer eine eigene Datei ein. Ohne sie schreibt die App über das
Serverprotokoll auf Stufe Info, und bei der Standardstufe 2 (Warnung) verwirft
der Server diese Einträge.

```bash
sudo install -d -o www-data -g www-data -m 0750 /var/log/owncloud.online
sudo -u www-data php8.4 occ config:system:set log.conditions 0 apps 0 --value admin_audit
sudo -u www-data php8.4 occ config:system:set log.conditions 0 logfile --value /var/log/owncloud.online/audit.log
sudo -u www-data php8.4 occ config:system:get log.conditions
```

Gibt es in `log.conditions` schon Einträge, nehmen Sie statt `0` die nächste
freie Nummer. Derselbe Eintrag direkt in `config/config.php`:

```php
'log.conditions' => [
    [
        'apps' => ['admin_audit'],
        'logfile' => '/var/log/owncloud.online/audit.log',
    ],
],
```

Die Einträge tragen die Kennung `admin_audit`. Mit eigener Datei schreibt die
App direkt dorthin; die Protokollstufe des Servers spielt dann keine Rolle.
Fehlt die Datei, legt die App sie mit den Rechten `0640` an. In dieser Datei
schreibt die App `<` und `>` als `\u003C` und `\u003E`. Wer die Zeilen als JSON
einliest, etwa ein SIEM-System, erhält dieselben Werte.

### Optionen

| Wert | Ort | Vorgabe | Wirkung |
| --- | --- | --- | --- |
| `log.conditions` mit `apps` und `logfile` | `config/config.php` | leer | eigene Protokolldatei |
| `logfile` | App-Wert `audit_log` | leer | eigene Protokolldatei, wenn `log.conditions` keine nennt; zeigt der Wert auf eine PHP-Datei, `.htaccess` oder `.user.ini`, nimmt die App ihn nicht und schreibt ins Serverprotokoll |
| `log_rotate_size` | App-Wert `audit_log` | `52428800` (50 MB) | ab dieser Größe rotiert der Hintergrund-Job die eigene Datei |
| `log_rotate_max_files` | App-Wert `audit_log` | `5` | so viele alte Dateien (`.1` bis `.5`) bleiben, die älteste wird gelöscht |
| `ignore_cli_events` | App-Wert `audit_log` | `no` | `yes`: keine Einträge aus `occ` und Cron |
| `admin_audit.groups` | `config/config.php` | leer | Liste von Gruppen; das Feld `auditGroups` nennt dann nur diese |
| `logtimezone`, `logdateformat` | `config/config.php` | `UTC`, `c` | Zeitzone und Format des Felds `time` |

App-Werte setzen Sie so:

```bash
sudo -u www-data php8.4 occ config:app:set audit_log log_rotate_max_files --value 30
```

### Oberfläche

Das Protokoll steht als Karte **Audit-Protokoll** unter **Einstellungen →
Administration → Sicherheit**. Meldungen und Aktionen erscheinen in der Sprache
des Kontos.

| Element | Funktion |
| --- | --- |
| „Benutzer“, „Aktion“, „Von“, „Bis“, **Filter anwenden**, **Zurücksetzen** | Filter nach handelndem Konto (genauer Name), Aktion und Zeitraum |
| Tabelle | die neuesten 100 passenden Einträge mit „Zeit“, „Benutzer“, „Aktion“, „Meldung“, „IP-Adresse“ und „Details“; auf schmalen Fenstern als Karten |
| **Aktualisieren** | Liste neu laden |
| **Audit-Protokoll herunterladen** | alle Audit-Einträge der aktuellen Datei als JSON-Zeilen (`audit_log_<datum>_<uhrzeit>.log`); rotierte Dateien sind nicht enthalten |

### Kommandozeile

| Befehl | Zweck |
| --- | --- |
| `audit:list` | Einträge filtern: `-c <anzahl>` (Vorgabe 50), `-u <konto>`, `-a <aktion>`, `--from <datum>`, `--to <datum>`, `-f json` |
| `audit:tail` | neue Einträge laufend ausgeben: `-n <zeilen>` (Vorgabe 10), `-s <sekunden>`, `--once` |
| `audit:stats` | Datei, Größe, Zahl der Einträge, Verteilung nach Aktion und Konto; `-f json` |
| `audit:rotate` | eigene Datei rotieren, wenn sie `log_rotate_size` erreicht hat; `--force` rotiert sofort |

```bash
sudo -u www-data php8.4 occ audit:list -u anna -a file_read --from 2026-10-01 --to 2026-10-28
sudo -u www-data php8.4 occ audit:tail
```

Ein Datum ohne Uhrzeit gilt für den ganzen Tag, in der Zeitzone aus
`logtimezone`.

## Was protokolliert wird

| Bereich | Aktionen (`action`) |
| --- | --- |
| Anmeldung | `user_login` (erfolgreich und fehlgeschlagen, siehe Feld `success`), `user_logout` |
| Dateien | `file_create`, `file_read`, `file_update`, `file_delete`, `file_rename`, `file_copy`, `file_trash_delete`, `file_trash_restore`, `file_version_restore`, `file_version_delete` |
| Freigaben | `file_shared`, `file_unshared`, `share_permission_update`, `share_password_updated`, `share_expiration_date_updated`, `share_name_updated`, `share_accepted`, `share_declined`, `public_link_removed` |
| Öffentliche Links | `public_link_accessed` (Linkseite und Download, auch erfolglose Aufrufe, siehe Feld `success`; falsche Passwörter auch beim Zugriff über WebDAV), `public_link_accessed_webdav` (Zugriff über WebDAV) |
| Konten und Gruppen | `user_created`, `user_deleted`, `user_password_reset`, `user_state_changed`, `user_feature_changed` (E-Mail-Adresse, Anzeigename, Kontingent), `group_created`, `group_deleted`, `group_member_added`, `group_member_removed` |
| [Benutzerdefinierte Gruppen](customgroups.md) | `custom_group_created`, `custom_group_renamed`, `custom_group_deleted`, `custom_group_member_added`, `custom_group_member_removed`, `custom_group_user_left`, `custom_group_user_role_changed` |
| Persönliche Einstellungen | `user_preference_set`, `remove_user_preference_key`, `remove_preferences_of_user`, `delete_all_user_preference_of_app` |
| Einstellungen | `config_set`, `config_delete` (App-Werte und `config/config.php`) |
| Tags | `tag_created`, `tag_updated`, `tag_deleted`, `tag_assigned`, `tag_unassigned` |
| Kommentare | `comment_created`, `comment_updated`, `comment_deleted` |
| Apps | `app_enabled`, `app_disabled` |
| Kommandozeile | `command_executed` mit der vollständigen Befehlszeile |

Dateiaktionen stehen für alle Ordner eines Kontos im Protokoll, auch für Ordner
mit Namen wie „uploads“ oder „cache“. Ausgelassen werden die internen Ordner
des Datenverzeichnisses, etwa für App-Daten und Chunk-Uploads, und Dateien
während der Übertragung (Endung `.part`). Umbenennen und Kopieren stehen im
Protokoll, sobald Quelle oder Ziel in den Dateien eines Kontos liegt. Ändert
sich das Kontingent eines Kontos, entstehen zwei Einträge: `user_feature_changed`
und `user_preference_set` für die Einstellung `quota` der App `files`.

Ein Eintrag, hier zur besseren Lesbarkeit umbrochen:

```json
{
  "reqId": "4uAiwjMtXOfVyPyn5B7H",
  "level": 1,
  "time": "2026-10-28T13:17:43+00:00",
  "remoteAddr": "203.0.113.24",
  "user": "anna",
  "app": "admin_audit",
  "method": "POST",
  "url": "/index.php/login",
  "message": "User &quot;anna&quot; logged in successfully",
  "action": "user_login",
  "CLI": false,
  "userAgent": "Mozilla/5.0 (…)",
  "success": true,
  "login": "anna",
  "auditUsers": ["anna"],
  "auditGroups": ["vertrieb"]
}
```

| Feld | Inhalt |
| --- | --- |
| `reqId` | Kennung der Anfrage; Einträge aus derselben Anfrage teilen sie |
| `time` | Zeitpunkt nach `logtimezone` und `logdateformat` |
| `remoteAddr` | IP-Adresse des Clients; bei `occ` und Cron `127.0.0.1` |
| `user` | handelndes Konto; `CLI` bei `occ` und Cron auf der Kommandozeile, `--` ohne Anmeldung |
| `action`, `message` | Aktion als Kennung und als Text |
| `auditUsers`, `auditGroups` | beteiligte Konten und deren Gruppen; ohne Anmeldung steht für das handelnde Konto `CLI` (`occ` und Cron auf der Kommandozeile) oder `unknown` (Web, etwa beim Zurücksetzen des Passworts über „Passwort vergessen?“ oder im Webcron), ebenso in `message` |
| weitere Felder | je nach Aktion, etwa `path`, `owner` und `fileId` bei Dateien |

## Rotation

Ein Hintergrund-Job prüft einmal am Tag die eigene Datei. Hat sie
`log_rotate_size` erreicht, benennt er sie in `audit.log.1` um, verschiebt
ältere Dateien eine Nummer weiter und löscht die älteste, die über
`log_rotate_max_files` hinausgeht. Mit den Vorgaben bleiben neben der aktuellen
Datei fünf ältere, jede mindestens 50 MB groß.

Wer stattdessen `logrotate` verwendet, setzt `log_rotate_size` so hoch, dass die
App nie rotiert. Beide zusammen kommen sich in die Quere.

Ohne eigene Datei stehen die Einträge im Serverprotokoll. Dieses rotiert
owncloud.online selbst (`log_rotate_size` in `config/config.php`, Vorgabe
100 MB); die App lässt es dann in Ruhe.

## Nutzung

Anwender sehen von der App nichts.

## Grenzen und Hinweise

- **Datenmenge.** Jedes Lesen einer Datei erzeugt einen Eintrag `file_read`.
  Rechnen Sie auf aktiven Instanzen mit großen Protokolldateien und planen Sie
  Rotation und Aufbewahrung danach.
- **Aufbewahrung.** Mit den Vorgaben löscht die Rotation ältere Einträge. Wer
  Einträge länger aufbewahren muss, erhöht `log_rotate_max_files` oder leitet
  die Datei an ein SIEM-System weiter.
- **Geheimnisse.** `command_executed` enthält die vollständige Befehlszeile.
  Werte von Optionen, deren Name auf ein Kennwort, einen Schlüssel oder ein
  Token hindeutet, ersetzt die App durch `***`, ebenso bei Änderungen an
  Einstellungen, auch in `config/config.php`, etwa `proxyuserpwd`. In
  zusammengesetzten Werten, etwa JSON bei `occ config:system:set --type=json`
  oder Systemwerten wie `objectstore` und `redis`, maskiert sie die einzelnen
  Felder mit solchen Namen. Geheime Parameter der Anfrageadresse
  (Feld `url`), etwa `access_token`, und das Token im Link zum Zurücksetzen
  des Passworts maskiert sie wie das Serverprotokoll. Geben Sie Geheimnisse
  trotzdem nicht als Argument mit, wenn es einen anderen Weg gibt, etwa eine
  Datei.
- **Wechsel in ein fremdes Konto.** Meldet sich ein Administrator mit
  [Als Benutzer anmelden](impersonate.md) als ein anderes Konto an, steht das
  im Protokoll (`impersonated`, `impersonate_logout`). Was danach geschieht,
  steht unter dem fremden Konto.
- **Lücken prüfen.** Nicht jeder Vorgang erscheint als eigene Aktion. Prüfen
  Sie vor dem Einsatz mit einer Probe, ob die für Sie wichtigen Vorgänge im
  Protokoll stehen, etwa die Zwei-Faktor-Anmeldung. Änderungen an Einhängungen
  [externer Speicher](../../administration/external-storage.md) protokolliert
  die App nicht als eigene Aktion: Über `occ files_external:…` stehen sie nur
  als `command_executed` im Protokoll, über die Weboberfläche gar nicht.
- **Personenbezogene Daten.** Das Protokoll enthält Konten, IP-Adressen und
  Dateipfade. Beschränken Sie den Zugriff auf die Datei und stimmen Sie die
  Aufbewahrungsfrist mit Ihrem Datenschutzbeauftragten ab.
- **Panel und Download** lesen nur die aktuelle Datei, keine rotierten.
- **Reverse-Proxy.** Damit `remoteAddr` die Adresse des Clients enthält und nicht
  die des Proxys, muss `trusted_proxies` stimmen, siehe
  [Reverse-Proxy und TLS](../../administration/reverse-proxy.md).

Wie das allgemeine Serverprotokoll funktioniert, steht unter
[Serverprotokoll und Fehlermeldungen](../../administration/logging.md).

## Fehlersuche

| Symptom | Ursache | Abhilfe |
| --- | --- | --- |
| Es erscheinen keine Einträge. | Keine eigene Datei eingerichtet, Protokollstufe 2 | Eigene Datei einrichten (siehe oben) |
| Einträge stehen im Serverprotokoll, nicht in der eigenen Datei | `log.conditions` ist falsch aufgebaut: `apps` muss `admin_audit` enthalten, `logfile` den Pfad. | `occ config:system:get log.conditions` prüfen |
| Die eigene Datei bleibt leer oder fehlt, im PHP-Fehlerprotokoll steht „[audit_log] Failed to write to …“ | Der Webserver-Benutzer darf im Verzeichnis nicht schreiben. | Verzeichnis anlegen und `www-data` als Eigentümer eintragen, siehe oben |
| Die eigene Datei bleibt leer oder fehlt, im Serverprotokoll steht „audit_log: logfile app value ignored …“ | Der App-Wert `logfile` zeigt auf eine PHP-Datei, `.htaccess` oder `.user.ini`; die App nimmt ihn dann nicht. | Einen anderen Dateinamen wählen, etwa `/var/log/owncloud.online/audit.log`, oder die Datei über `log.conditions` einrichten, siehe oben |
| `audit:rotate` meldet „Nothing to rotate: no dedicated audit log file configured …“ | Keine eigene Datei; das Serverprotokoll rotiert owncloud.online selbst. | Eigene Datei einrichten oder nichts tun |
| Keine Einträge aus `occ` und Cron | `ignore_cli_events` steht auf `yes`. | `occ config:app:set audit_log ignore_cli_events --value no` |
