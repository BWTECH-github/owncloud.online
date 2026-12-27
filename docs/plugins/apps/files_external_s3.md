# External Storage: S3

!!! note "Öffentlich im Marktplatz"
    Die App ist ohne API-Schlüssel im Marktplatz sichtbar und lässt sich direkt
    über den Markt installieren. Diese Seite beschreibt Version 3.0.7.

Die App bindet einen Bucket aus Amazon S3 oder einem S3-kompatiblen
Objektspeicher als Ordner in die Dateiansicht ein. Die Dateien bleiben im
Bucket. Zugriff, Freigaben und Synchronisation laufen über owncloud.online.
Jeden Einhängepunkt richten Sie in der Oberfläche oder mit `occ` ein,
`config.php` bleibt unverändert.

Soll S3 alle Dateien der Instanz aufnehmen statt nur einzelner Ordner, ist
[S3 Primary Object Storage](files_primary_s3.md) die passende App.

## Voraussetzungen {#voraussetzungen}

| Komponente | Anforderung |
| --- | --- |
| owncloud.online | 11.1 oder neuer |
| PHP | 8.4 oder neuer |
| Kern-App | `files_external`, eingeschaltet |
| Objektspeicher | Amazon S3 oder S3-kompatibel, zum Beispiel MinIO oder Ceph RGW |
| Netz | Der Server erreicht den Endpunkt des Objektspeichers |
| Zugangsdaten | Access Key und Secret Key für den Bucket |

## Installation {#installation}

In der Seitenleiste unter **Menü** den **Markt** öffnen, *External Storage: S3*
suchen und *Installieren* wählen. Auf der Kommandozeile, im Installationsverzeichnis von owncloud.online:

```bash
# Kern-App für externe Speicher einschalten
sudo -u www-data php8.4 occ app:enable files_external

# App aus dem Marktplatz installieren, dabei wird sie eingeschaltet
sudo -u www-data php8.4 occ market:install files_external_s3

# nur nötig, wenn die App schon vorhanden, aber ausgeschaltet ist
sudo -u www-data php8.4 occ app:enable files_external_s3
```

Externe Speicher müssen außerdem eingeschaltet sein. Das ist das Häkchen
*Externen Speicher aktivieren* unter **Einstellungen → Administration →
Speicher** oder dieser Befehl:

```bash
sudo -u www-data php8.4 occ config:app:set core enable_external_storage --value yes
```

## Einrichtung {#einrichtung}

### In der Oberfläche

1. **Einstellungen → Administration → Speicher** öffnen, Abschnitt *Externer
   Speicher*.
2. Unter *Ordnername* den Namen eintragen, unter dem der Bucket in der
   Dateiansicht erscheint.
3. Bei *Speicher hinzufügen* den Eintrag *S3-kompatibler Objektspeicher*
   wählen. Als Authentifizierung steht *Zugriffsschlüssel* fest.
4. Die Felder unter *Konfiguration* ausfüllen, siehe Tabelle.
5. Unter *Verfügbar für* Konten oder Gruppen eintragen. Bleibt das Feld leer,
   gilt der Speicher für alle Konten.

| Feld | Pflicht | Bedeutung | Vorgabe |
| --- | --- | --- | --- |
| *Bucket* | ja | Name des Buckets | – |
| *Hostname* | nein | Hostname des Endpunkts, ohne `https://` und ohne Pfad, zum Beispiel `s3.example.com` | `s3.amazonaws.com` |
| *Port* | nein | Port des Endpunkts | 443 mit SSL, 80 ohne |
| *Region* | nein | Region des Buckets | `eu-west-1` |
| *SSL verwenden* | nein | Verbindung über HTTPS | aus |
| *Path-Style-Adressierung verwenden* | nein | Adressen der Form `host/bucket` statt `bucket.host`. MinIO und Ceph brauchen das meist | aus |
| *Zugriffsschlüssel* | ja | Access Key ID | – |
| *Geheimer Zugriffsschlüssel* | ja | Secret Access Key | – |

*SSL verwenden* ist nicht vorbelegt. Ohne Häkchen spricht der Server den
Objektspeicher unverschlüsselt über HTTP an, ohne Portangabe auf Port 80.
Setzen Sie das Häkchen für Amazon S3 und für jeden Endpunkt, der HTTPS
spricht.

Der Schlüssel braucht diese Rechte:

| Recht | Gilt für |
| --- | --- |
| `s3:ListBucket` | den Bucket |
| `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject`, `s3:AbortMultipartUpload` | die Objekte im Bucket |
| `s3:CreateBucket` | nur nötig, wenn die App den Bucket anlegen soll |

Fehlt der Bucket, legt die App ihn beim ersten Zugriff an. Darf der Schlüssel das
nicht, legen Sie den Bucket vorher beim Anbieter an.

Über das Zahnrad am Ende der Zeile öffnen sich die *Erweiterten
Einstellungen*. Zwei davon sind für S3 wichtig:

| Option | Vorgabe | Hinweis |
| --- | --- | --- |
| *Freigaben einschalten* | aus | Ohne Häkchen können Anwender Dateien aus dem Bucket nicht teilen |
| *Auf Änderungen überprüfen* | *Einmal bei jedem Direktzugriff* | Schreibt nur owncloud.online in den Bucket, spart die Einstellung *Nie* Anfragen an den Speicher |

### Mit occ

Einhängepunkt anlegen. Der Befehl gibt die ID des neuen Speichers aus:

```bash
sudo -u www-data php8.4 occ files_external:create /Archiv files_external_s3 amazons3::accesskey \
  -c bucket=archiv-2026 \
  -c hostname=s3.example.com \
  -c region=eu-central-1 \
  -c use_ssl=true \
  -c use_path_style=true \
  -c key=<ACCESS_KEY> \
  -c secret=<SECRET_KEY>
```

Der Secret Key landet so in der Shell-Historie. Wer das vermeiden will, trägt
ihn in der Oberfläche ein.

Werte ändern und die Verbindung prüfen. `3` steht hier für die ID aus
`files_external:list`:

```bash
sudo -u www-data php8.4 occ files_external:list
sudo -u www-data php8.4 occ files_external:config 3 port 9000
sudo -u www-data php8.4 occ files_external:config 3 use_path_style true
sudo -u www-data php8.4 occ files_external:verify 3
```

Konten, Gruppen und Einhängeoptionen setzen Sie wie bei jedem externen
Speicher mit `files_external:applicable` und `files_external:option`. Alle
Befehle stehen unter [Externe Speicher](../../administration/external-storage.md).

### Speicher durch Anwender einbinden lassen

Setzen Sie unter **Einstellungen → Administration → Speicher** das Häkchen
*Benutzern erlauben, externen Speicher einzubinden* und haken Sie darunter
*Amazon S3 compatible (SDK v3)* an. Anwender finden dasselbe Formular dann
unter **Einstellungen → Persönlich → Speicher**.

## Nutzung {#nutzung}

Der Bucket erscheint als Ordner in der Dateiansicht und unter *Externer
Speicher* in der linken Leiste. Anwender laden Dateien hoch und herunter,
verschieben, löschen und synchronisieren sie wie in jedem anderen Ordner.
Teilen geht nur, wenn der Administrator *Freigaben einschalten* gesetzt hat.

## Grenzen und Hinweise {#grenzen}

- Ordner gibt es in S3 nicht. Die App legt dafür leere Objekte an, deren Name
  auf `/` endet. Löscht jemand einen Ordner, entfernt die App alle Objekte
  unter diesem Präfix, in Stapeln. Bei Ordnern mit vielen Objekten dauert das
  entsprechend.
- Gleichnamige Buckets auf verschiedenen Servern bekommen je eine eigene
  Speicher-ID und damit eine eigene Dateiliste, ebenso persönliche externe
  Speicher eines Kontos. Beim Update auf die Linie 3.0 stellt die App
  vorhandene Speicher-IDs um. Teilten sich bisher mehrere Einbindungen eine
  ID, lesen die übrigen ihren Inhalt neu ein.
- Antwortet der Endpunkt nicht, legt owncloud.online den Speicher für bis zu zehn
  Minuten still. Dateien, Freigaben und Links bleiben erhalten. Sofort weiter geht
  es mit `occ files_external:verify <id>`.
- Nimmt S3 eine Datei nicht an, etwa weil ein Recht fehlt oder der Speicher voll
  ist, scheitert der Upload mit einem Fehler, und die vorhandene Datei bleibt.
- Dateien über 5 GB überträgt die App in Teilen, mehr nimmt S3 je Anfrage nicht an.
- Für Vorschaubilder lädt der Server die Datei aus dem Bucket. Bei vielen
  großen Bildern kann es sinnvoll sein, *Vorschau aktivieren* in den
  erweiterten Einstellungen abzuschalten.
- Die Angaben `test` und `timeout` in der Konfiguration einer Einhängung,
  etwa mit `files_external:config` gesetzt, haben keine Wirkung.

## Fehlersuche {#fehlersuche}

| Symptom | Ursache | Abhilfe |
| --- | --- | --- |
| *S3-kompatibler Objektspeicher* fehlt bei *Speicher hinzufügen* | `files_external` oder `files_external_s3` ausgeschaltet | `occ app:enable files_external`, dann `occ app:enable files_external_s3` |
| Rotes Statussymbol am Anfang der Zeile | Schlüssel, Bucket oder Endpunkt falsch, oder der Server erreicht den Endpunkt nicht | Mauszeiger auf das Symbol halten, der Tooltip nennt den Fehler. Ein Klick auf das Symbol prüft erneut. Außerdem `occ files_external:verify <id>` und die Verbindung vom Server zum Endpunkt prüfen |
| `Bucket … not available` im Serverprotokoll | Die App fragt den Bucket beim Verbinden ab und versucht ihn anzulegen, wenn es ihn nicht gibt. Häufige Gründe: Access Key oder Secret Key falsch, dem Schlüssel fehlt das Recht `s3:ListBucket` für den Bucket, oder der Bucket fehlt wirklich und der Schlüssel darf keine Buckets anlegen | Schlüssel und Rechte prüfen. Fehlt der Bucket, ihn beim Anbieter anlegen |
| Ordner bleibt leer | Bei MinIO oder Ceph fehlt *Path-Style-Adressierung verwenden*, oder *Hostname* und *Port* passen nicht zum Endpunkt | *Path-Style-Adressierung verwenden* setzen, Hostname und Port prüfen |
| Der Ordner meldet „Speicher ist vorübergehend nicht verfügbar“ | Zugangsdaten falsch oder Speicher nicht erreichbar; owncloud.online fragt ihn bis zu zehn Minuten lang nicht mehr | Schlüssel, Endpunkt und Verbindung vom Server prüfen, danach `occ files_external:verify <id>` |
| TLS-Fehler | Endpunkt spricht nur HTTP, oder sein Zertifikat ist ungültig | *SSL verwenden* abschalten und den Port anpassen, oder das Zertifikat des Endpunkts reparieren |

Verbindungsfehler stehen mit Ursache im Serverprotokoll, siehe
[Serverprotokoll und Fehlermeldungen](../../administration/logging.md).
