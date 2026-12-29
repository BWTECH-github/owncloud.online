# Workflow

!!! info "Nur mit API-Schlüssel"
    Diese App gibt es mit einem Support-Vertrag der BW-Tech GmbH; der
    Schlüssel des Vertrags ist der API-Schlüssel für den Marktplatz. Der
    Markt zeigt die App mit einem Schloss. Installieren und aktualisieren
    lässt sie sich erst, wenn der Schlüssel eingetragen ist: im **Markt** in
    der Seitenleiste **Support-Vertrag** öffnen, den Schlüssel einfügen und
    **Speichern** klicken. Einzelheiten stehen unter
    [Markt: Support-Vertrag](market.md#api-schluessel). App-ID `workflow`,
    Version 2.0.7.

Workflow vergibt beim Hochladen nach Regeln automatisch Tags und löscht
Dateien mit einem bestimmten Tag nach einer Frist. Die Regeln legen
Administratoren fest. Anwender sehen nur das Ergebnis: Tags an ihren Dateien
und das Löschen nach Ablauf der Frist.

## Voraussetzungen {#voraussetzungen}

| Komponente | Anforderung |
| --- | --- |
| owncloud.online | 11.1.x. Für eine spätere Linie von owncloud.online braucht es eine neue Version der App. |
| PHP | 8.4 oder neuer |
| Kern-App | `systemtags` für die Tags, eingeschaltet |
| Hintergrund-Jobs | Cron läuft, sonst löscht die Aufbewahrung nichts, siehe [Hintergrund-Jobs (Cron)](../../administration/background-jobs.md) |

## Installation {#installation}

1. Schlüssel des Support-Vertrags im Markt eintragen, wie im Kasten oben
   beschrieben.
2. App installieren, in der Seitenleiste unter **Menü** → **Markt** oder auf der
   Kommandozeile. `market:install` schaltet sie dabei ein:

    ```bash
    sudo -u www-data php8.4 occ market:install workflow

    # nur nötig, wenn die App schon vorhanden, aber ausgeschaltet ist
    sudo -u www-data php8.4 occ app:enable workflow
    ```

Weitere Wege, den Schlüssel einzutragen, stehen unter
[Markt: Support-Vertrag](market.md#api-schluessel).

## Einrichtung {#einrichtung}

Beide Teile der App liegen unter **Einstellungen → Administration →
Arbeitsabläufe & Tags**, auf den Karten *Automatische Tags* und
*Aufbewahrungsfristen*. Löschen fragt auf beiden Karten vorher nach.

### Tags automatisch vergeben

1. Auf der Karte *Automatische Tags* auf *+ Neuen Workflow hinzufügen* klicken.
2. Einen Namen eintragen.
3. Unter *Bedingungen:* über *Bedingung auswählen* eine oder mehrere
   Bedingungen hinzufügen. Alle müssen zutreffen.
4. Unter *Tags hinzufügen:* die Tags wählen. Einen Tag, den es noch nicht gibt,
   legt die Auswahl beim Eintippen an.
5. Mit *Workflow hinzufügen* speichern. Der Workflow wirkt sofort. Bedingungen
   ohne Wert meldet die Seite vor dem Speichern.

Treffen mehrere Workflows zu, laufen alle.

Diese Bedingungen bietet die Auswahl an: *Dateigröße*, *Datei-MIME-Typ*,
*Benutzergruppe*, *Gerätetyp*, *Anfragetyp*, *Anfrage-URL*, *User-Agent*,
*Anfragezeit*, *Systemtag der Datei*, *Client-IP-Subnetz (IPv4)* und *(IPv6)*
sowie *Server-IP-Subnetz (IPv4)* und *(IPv6)*. Operatoren und Werte stehen
unter [Regeln und Aufbewahrung](../../administration/workflow-retention.md).

Für die *Anfrage-URL* schreiben Sie Namen so, wie man sie liest, etwa
`/Geschäftsführung/`. Bei großen Dateien, die in Teilen ankommen, zählt der
Ordner, in den sie kommen (beides seit 2.0.6).

Neue Dateien bis 1 MiB schickt der Desktop-Client gesammelt in einer Anfrage.
Auch dafür gelten alle Bedingungen (seit 2.0.7). Für Dateien, die schon vorher
hochgeladen waren, vergibt die App nachträglich keine Tags.

### Aufbewahrungsfristen

1. Auf der Karte *Aufbewahrungsfristen* auf *+ Neue Regel hinzufügen* klicken.
2. Tag wählen, Zahl eintragen und die Einheit wählen: *Tage*, *Wochen*,
   *Monate* oder *Jahre*.
3. Mit *Regel hinzufügen* speichern.

Jeder Tag hat höchstens eine Frist, und eine Frist darf bis zu 100 Jahre lang
sein. Ein Hintergrund-Job löscht Dateien und Ordner, die älter als die Frist
sind und den Tag selbst oder an einem übergeordneten Ordner tragen. Maßgeblich ist die
Änderungszeit der Datei. Gelöschte Dateien landen im Papierkorb, solange die
App `files_trashbin` eingeschaltet ist. Wird ein Tag gelöscht, entfernt die App
auch seine Frist.

### Optionen in config.php

| Schlüssel | Werte | Wirkung |
| --- | --- | --- |
| `workflow.retention_engine` | `tagbased` (Vorgabe), `userbased` | `tagbased` arbeitet je Tag mit Frist, `userbased` geht die Dateien jedes Kontos durch. Nur `userbased` bietet im Panel *Leere Ordner löschen, die seit … Tagen nicht geändert wurden* |
| `workflow.tag-based-retention.use-upload-time` | `false` (Vorgabe), `true` | Die Frist zählt ab dem Hochladen statt ab der letzten Änderung |
| `workflow.branded_clients` | User-Agent-Muster und Gerätetyp | eigene Clients für die Bedingung *Gerätetyp* |

```bash
sudo -u www-data php8.4 occ config:system:set workflow.retention_engine --value=tagbased
sudo -u www-data php8.4 occ config:system:set \
  workflow.tag-based-retention.use-upload-time --value=true --type=boolean
```

Mit `use-upload-time` löscht die Aufbewahrung nur Dateien, für die ein
Hochladezeitpunkt gespeichert ist. Diesen Zeitpunkt schreibt die App für neue
Dateien erst, wenn Sie es einschalten:

```bash
sudo -u www-data php8.4 occ config:app:set workflow record_upload_time --value yes
```

Fehlt der Zeitpunkt, bleibt die Datei liegen, und im Serverprotokoll steht
`No upload time stored for file id …`.

Den Hochladezeitpunkt schreibt nur der Server. Per WebDAV lässt er sich weder
setzen noch löschen; die Frist einer Datei lässt sich darüber also nicht
verkürzen oder verlängern.

Eigene Clients für die Bedingung *Gerätetyp* tragen Sie so ein:

```php
'workflow.branded_clients' => [
    'MyBrandedClient/*' => 'desktop_branded',
],
```

## Nutzung {#nutzung}

Anwender stellen nichts ein. Automatisch vergebene Tags erscheinen in der
Seitenleiste der Datei, sofern der Tag sichtbar ist. Läuft eine Frist ab,
verschwindet die Datei und liegt danach im Papierkorb unter *Gelöschte
Dateien*.

## Grenzen und Hinweise {#grenzen}

- Tags vergibt die App nur, wenn eine Datei neu angelegt wird. Spätere
  Änderungen an der Datei werten die Workflows nicht aus.
- Nennt eine Bedingung *Systemtag der Datei* einen Tag, den es nicht mehr gibt,
  gilt sie als nicht erfüllt. Im Serverprotokoll steht dazu eine Warnung.
- Es gibt keinen Probelauf und keinen Testmodus. Probieren Sie eine neue Frist
  zuerst an einem eigens angelegten Tag mit wenigen Dateien aus.
- Die App bringt keine eigenen `occ`-Befehle mit. Workflows und Fristen
  pflegen Sie nur in der Oberfläche.
- Eine neue Frist greift frühestens beim nächsten Lauf. Mit `tagbased` prüft
  ein Verwaltungs-Job stündlich, der Löschlauf je Tag läuft alle 24 Stunden.
- Die Aufbewahrung löscht nie einen Einhängepunkt selbst, also weder eine
  empfangene Freigabe noch den Ordner eines externen Speichers. In empfangene
  Freigaben steigt sie nicht hinab. Getaggte Dateien löscht sie beim
  Besitzer, damit verschwinden sie auch bei den Empfängern.
- Fristen lassen sich nicht nach Konto, Gruppe oder Ordner staffeln. Die
  einzige Stellschraube ist, wo der Tag hängt.
- Eine Altersgrenze für alle Dateien, ganz ohne Tags, bietet die App
  [Auto Expire](oco_expire.md).

Alle Bedingungen mit Operatoren, beide Arten der Aufbewahrung im Detail und
eine Tabelle zur Fehlersuche stehen unter
[Regeln und Aufbewahrung](../../administration/workflow-retention.md).
