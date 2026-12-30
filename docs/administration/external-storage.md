# Externe Speicher

owncloud.online kann fremde Speicherziele wie SMB-Freigaben, SFTP- und
WebDAV-Server oder S3-Buckets als Ordner in den Dateibaum einhängen. Die Dateien
bleiben dabei auf dem Quellsystem, owncloud.online hält nur die Metadaten und
reicht Zugriffe durch. Zuständig ist die App `files_external`; weitere Backends
kommen aus den Apps `files_external_s3` und `wnd`. Installation und Einstellungen
dieser beiden Apps stehen auf ihren Plugin-Seiten
[External Storage: S3](../plugins/apps/files_external_s3.md) und
[Windows-Netzlaufwerk](../plugins/apps/wnd.md).

!!! info "Nur mit API-Schlüssel"
    Die App `wnd` (Windows-Netzlaufwerk) gibt es mit einem Support-Vertrag der
    BW-Tech GmbH; der Schlüssel des Vertrags ist der API-Schlüssel für den
    Marktplatz. Der Markt zeigt die App mit einem Schloss. Installieren lässt
    sie sich erst, wenn der Schlüssel eingetragen ist: im **Markt** in der
    Seitenleiste **Support-Vertrag** öffnen, den Schlüssel einfügen und
    **Speichern** klicken. `files_external_s3` steht ohne Schlüssel im
    Marktplatz. Einzelheiten stehen unter
    [Markt: Support-Vertrag](../plugins/apps/market.md#api-schluessel).

## Funktion einschalten

Die App `files_external` gehört zur Auslieferung und ist standardmäßig aktiv.
Die Funktion selbst ist es nicht: Sie hängt am App-Wert
`enable_external_storage` der App `core`, dessen Vorgabe `no` lautet.

Über die Oberfläche: **Einstellungen → Administration → Speicher**, Karte
*Externer Speicher*, Kästchen *Externen Speicher aktivieren*.

Über die Kommandozeile:

```bash
sudo -u www-data php8.4 occ config:app:set core enable_external_storage --value yes
```

Erst danach erscheint in der Seitenleiste bei den Dateiansichten der Eintrag
*Externer Speicher*. Wird die Funktion wieder abgeschaltet, verschwinden alle
eingebundenen Speicher aus allen Konten; die Konfiguration bleibt in der
Datenbank erhalten.

## Speicher-Backends

Ein Backend ist der Treiber für ein Protokoll. Der Bezeichner in der zweiten
Spalte ist der Wert, den `occ files_external:create` erwartet. Er muss exakt
passen, auch in der Groß- und Kleinschreibung.

| Anzeigename | Bezeichner | Geliefert von | Passende Authentifizierungsschemata |
| --- | --- | --- | --- |
| WebDAV | `dav` | `files_external` | `password` |
| owncloud.online | `owncloud` | `files_external` | `password` |
| SFTP | `sftp` | `files_external` | `password`, `publickey` |
| Google Drive | `googledrive` | `files_external` | `oauth2` |
| SFTP mit dem Login über einen geheimen Schlüssel | `\OC\Files\Storage\SFTP_Key` | `files_external` | `publickey` |
| SMB Persönlich (einzelne Datei-IDs) | `smb` | `files_external` | `password` |
| SMB Kollaborative (freigegebene Datei-IDs) | `smb-coll` | `files_external` | `password::sessioncredentials` |
| SMB / CIFS mit OC-Login | `\OC\Files\Storage\SMB_OC` | `files_external` | `password` |
| Lokal | `local` | `files_external` | `null` |
| Amazon S3 compatible (SDK v3) | `files_external_s3` | `files_external_s3` | `amazons3_accesskey` |
| Windows-Netzlaufwerk | `wnd_custom` | `wnd` | `password`, `wnd_userprovided_db`, `wnd_logincredentials_db`, `wnd_kerberos` |
| Windows-Netzlaufwerk (Kollaborativ) | `wnd_custom_collaborative` | `wnd` | `password`, `password::sessioncredentials`, `wnd_userprovided_db`, `wnd_logincredentials_db`, `wnd_kerberos` |

Zu einzelnen Backends:

* *SFTP mit dem Login über einen geheimen Schlüssel* und *SMB / CIFS mit
  OC-Login* sind als veraltet markiert und verweisen auf `sftp` beziehungsweise
  `smb`. Unter *Speicher hinzufügen* bietet die Oberfläche sie nicht mehr an;
  neue Einbindungen gehören auf die Nachfolger.
* *Lokal* ist auf die Administration beschränkt und zusätzlich abgeschaltet,
  solange in `config/config.php` nicht
  `'files_external_allow_create_new_local' => true` steht. Für Konten ist
  dieses Backend unabhängig von jeder Einstellung gesperrt.
* *SMB Kollaborative* und *Windows-Netzlaufwerk (Kollaborativ)* sind ebenfalls
  auf die Administration beschränkt.
* Ordner auf einem anderen owncloud.online-Server oder einer Nextcloud binden Sie
  mit *owncloud.online* oder *WebDAV* ein. *owncloud.online* findet den Pfad auf
  dem Server selbst, bei *WebDAV* gehört `remote.php/dav/files/<Konto>` dazu.
  Geprüft mit Nextcloud 33. Hochladen in eine Nextcloud geht mit *WebDAV* erst
  seit 11.1.5.
* Nicht jeder Eintrag in der letzten Spalte ist ein Schema. `smb-coll` führt
  ausschließlich `password::sessioncredentials`, `wnd_custom_collaborative`
  führt es zusätzlich. Das ist der *Bezeichner* des Mechanismus *Anmeldedaten
  in Sitzung speichern*, dessen Schema `password` lautet. Die Oberfläche gleicht
  Backend und Mechanismus über Schema **oder** Bezeichner ab, deshalb wird an
  *SMB Kollaborative* genau dieser eine Mechanismus angeboten.
* `wnd_userprovided_db` und `wnd_logincredentials_db` laufen dagegen ins Leere:
  Die zugehörigen Mechanismen der App `wnd` (`wnd::userprovided` und
  `wnd::logincredentials_db`) tragen als Schema `password`, und kein Mechanismus
  trägt diese beiden Werte als Schema oder als Bezeichner. Sie ändern an der
  angebotenen Auswahl nichts.

## Authentifizierungsverfahren

Jeder Mechanismus gehört zu genau einem Schema. Die Oberfläche bietet an einem
Backend die Mechanismen an, deren Schema **oder** deren Bezeichner in der
Spalte oben steht. `occ files_external:create` vergleicht dagegen nur die
Schemata. Deshalb lässt sich `smb-coll` über die Kommandozeile nicht anlegen:
Der Befehl bricht mit „Authentication backend … not valid for storage backend …“
ab.

| Anzeigename | Bezeichner | Schema | Geliefert von |
| --- | --- | --- | --- |
| Keine | `null::null` | `null` | Kern |
| eingebaut | `builtin::builtin` | `builtin` | Kern |
| Benutzername und Passwort | `password::password` | `password` | Kern |
| Anmeldedaten in Sitzung speichern | `password::sessioncredentials` | `password` | Kern |
| OAuth1 | `oauth1::oauth1` | `oauth1` | `files_external` |
| OAuth2 | `oauth2::oauth2` | `oauth2` | `files_external` |
| RSA öffentlicher Schlüssel | `publickey::rsa` | `publickey` | `files_external` |
| OpenStack | `openstack::openstack` | `openstack` | `files_external` |
| Rackspace | `openstack::rackspace` | `openstack` | `files_external` |
| Access key | `amazons3::accesskey` | `amazons3_accesskey` | `files_external_s3` |
| Globale Anmeldedaten | `wnd::global_credentials` | `password` | `wnd` |
| Vom Benutzer eingegeben, in der Datenbank gespeichert | `wnd::userprovided` | `password` | `wnd` |
| Anmeldedaten, in der Datenbank gespeichert | `wnd::logincredentials_db` | `password` | `wnd` |
| Fest in der Konfigurationsdatei hinterlegte Anmeldedaten | `wnd::hardcoded_config` | `password` | `wnd` |
| Kerberos | `wnd::kerberos` | `wnd_kerberos` | `wnd` |

Daraus folgt für die Praxis:

* Die vier Passwort-Mechanismen der App `wnd` tragen das Schema `password` und
  stehen deshalb an jedem Backend mit Passwort-Schema zur Verfügung, nicht nur
  an den beiden Windows-Netzlaufwerken. Nur *Kerberos* hat ein eigenes Schema
  und erscheint ausschließlich dort.
* *Globale Anmeldedaten*, *Vom Benutzer eingegeben, in der Datenbank
  gespeichert*, *Fest in der Konfigurationsdatei hinterlegte Anmeldedaten* und
  *Kerberos* sind auf die Administrationsansicht beschränkt. In den
  persönlichen Einstellungen bietet die App `wnd` nur *Anmeldedaten, in der
  Datenbank gespeichert* an.
* Für `oauth1` und `openstack` bringt diese Auslieferung kein Backend mit. Die
  drei zugehörigen Mechanismen sind registriert, aber an keinem Backend
  auswählbar.
* *Anmeldedaten in Sitzung speichern* legt Benutzername und Passwort
  verschlüsselt in der Sitzung ab, sobald sich das Konto anmeldet. Ohne
  Anmeldung mit Passwort, etwa bei WebDAV-Zugriff mit App-Passwort, bei
  Single Sign-on oder im Cron-Lauf, sind die Daten nicht vorhanden, und der
  Speicher wird als nicht verfügbar eingehängt.

## Einbinden über die Oberfläche

**Einstellungen → Administration → Speicher**, Karte *Externer Speicher*.
Die Tabelle hat je Zeile die Spalten *Ordnername*, *Externer Speicher*,
*Authentifizierung*, *Konfiguration* und *Verfügbar für*. Die letzte Spalte
gibt es nur in der Administrationsansicht. Vorn in jeder angelegten Zeile
zeigt ein Knopf den Zustand der Verbindung, etwa „Verbunden“ oder
„Unzureichende Daten“; ein Klick darauf prüft die Verbindung erneut.

1. Unter *Externer Speicher* das Backend über *Speicher hinzufügen* wählen.
2. *Ordnername* setzen. Das ist der Einhängepunkt im Dateibaum.
3. Unter *Authentifizierung* einen der zum Backend passenden Mechanismen
   wählen und die Felder unter *Konfiguration* ausfüllen.
4. Unter *Verfügbar für* Konten oder Gruppen eintragen. Bleibt das Feld leer,
   gilt der Speicher für alle.

Über das Zahnrad einer Zeile öffnen sich die *Erweiterten Einstellungen* mit
den Einhängeoptionen. Sie entsprechen diesen Schlüsseln, die auch
`occ files_external:option` setzt:

| Beschriftung | Schlüssel | Vorgabe |
| --- | --- | --- |
| Verschlüsselung aktivieren | `encrypt` | `true` |
| Schreibgeschützt festlegen | `read_only` | `false` |
| Vorschau aktivieren | `previews` | `true` |
| Freigaben einschalten | `enable_sharing` | `false` |
| Auf Änderungen überprüfen | `filesystem_check_changes` | `1` (*Einmal bei jedem Direktzugriff*; `0` ist *Nie*) |
| Kompatibilität mit MAC NFD-Kodierung (langsam) | `encoding_compatibility` | `false` |

*Verschlüsselung aktivieren* wird nur eingeblendet, wenn auf der Instanz
Verschlüsselung aktiv ist. *Freigaben einschalten* erscheint in der
Administrationsansicht immer, in den persönlichen Einstellungen nur, solange
`allow_user_mount_sharing` auf `yes` steht. Bei *Anmeldedaten in Sitzung
speichern* ist *Freigaben einschalten* gesperrt; der Hinweis dazu lautet
„Freigabe kann aufgrund der gewählten Authentifizierungsmethode nicht aktiviert
werden“.

## Einbinden über occ

Die Befehle gehören zur App `files_external` und stehen nur zur Verfügung,
solange sie aktiv ist.

Sehen Sie sich zuerst die verfügbaren Bezeichner an. Der Befehl listet
Backends, Mechanismen und deren Parameter:

```bash
sudo -u www-data php8.4 occ files_external:backends
sudo -u www-data php8.4 occ files_external:backends storage smb
sudo -u www-data php8.4 occ files_external:backends authentication
```

Dann legen Sie die Einbindung an. Ohne `--user` entsteht ein Speicher für das
ganze System, mit `--user` ein persönlicher:

```bash
sudo -u www-data php8.4 occ files_external:create \
  /Projekte smb password::password \
  -c host=fileserver.example.com -c share=projekte -c domain=EXAMPLE \
  -c user=svc_cloud -c password=geheim
```

`--dry` legt nichts an, sondern zeigt nur, was entstehen würde. Bei Erfolg gibt
der Befehl die Speicher-ID aus; alle folgenden Befehle arbeiten mit dieser ID.
Ein Passwort, das Sie mit `-c` übergeben, steht danach in der Shell-Historie.

Zuständige Konten und Gruppen setzen, nur bei Systemspeichern möglich:

```bash
sudo -u www-data php8.4 occ files_external:applicable 3 --add-group projektteam
sudo -u www-data php8.4 occ files_external:applicable 3 --remove-user testkonto
sudo -u www-data php8.4 occ files_external:applicable 3 --remove-all
```

Backend-Konfiguration und Einhängeoptionen lesen und ändern. Ohne Wert wird der
bestehende ausgegeben:

```bash
sudo -u www-data php8.4 occ files_external:config 3 host
sudo -u www-data php8.4 occ files_external:config 3 root /abteilung/projekte
sudo -u www-data php8.4 occ files_external:option 3 read_only true
```

Die Verbindung gegen das Ziel prüfen. `-c` reicht Werte nach, die in der
gespeicherten Konfiguration fehlen. Bei Mechanismen, die Anmeldedaten aus der
Sitzung ziehen, ist das zwingend, weil `occ` keine Sitzung hat:

```bash
sudo -u www-data php8.4 occ files_external:verify 3
sudo -u www-data php8.4 occ files_external:verify 3 -c user=svc -c password=geheim
```

Bestand ansehen, sichern, zurückspielen und löschen:

```bash
# Systemspeicher
sudo -u www-data php8.4 occ files_external:list
# persönliche Speicher eines Kontos
sudo -u www-data php8.4 occ files_external:list maxmuster
# alle, inklusive Passwörter
sudo -u www-data php8.4 occ files_external:list --all --show-password

sudo -u www-data php8.4 occ files_external:export > speicher.json
sudo -u www-data php8.4 occ files_external:import speicher.json
sudo -u www-data php8.4 occ files_external:delete 3 --yes
```

`files_external:export` ist `files_external:list` mit fest gesetzten Optionen
(`--show-password`, `--full`, `--importable-format`, JSON) und enthält damit
Zugangsdaten im Klartext. Behandeln Sie die Datei entsprechend.
`files_external:import` liest wahlweise aus einer Datei oder mit `-` von der
Standardeingabe; das alte `mount.json`-Format weist der Befehl ab.

## Administrativ eingebunden oder persönlich

Beide Arten benutzen dieselben Backends, verhalten sich aber unterschiedlich.

| | Administrativ eingebunden | Persönlich |
| --- | --- | --- |
| Angelegt über | Administrationseinstellungen, `files_external:create` ohne `--user` | Persönliche Einstellungen, `files_external:create --user <uid>` |
| Gilt für | alle Konten oder die unter *Verfügbar für* gesetzten Konten und Gruppen | ausschließlich das anlegende Konto |
| Verschieben im Dateibaum | nein | ja |
| Entfernen durch das Konto | nein | ja |
| `files_external:applicable` | ja | nein, der Befehl bricht mit einer Meldung ab |

Damit Konten überhaupt selbst einbinden dürfen, sind zwei App-Werte nötig. Das
Kästchen *Benutzern erlauben, externen Speicher einzubinden* schreibt
`allow_user_mounting` in der App `files_external`. Die darunter unter
*Benutzern erlauben, den oder die folgenden externen Speicher einzubinden:*
angekreuzten Backends landen als Liste ihrer Bezeichner in
`user_mounting_backends`. Ist die Liste leer, bleibt das Einbinden gesperrt, auch
wenn `allow_user_mounting` auf `yes` steht. Ist das Einbinden gesperrt und hat
ein Konto keine eigenen Speicher, zeigen seine persönlichen Einstellungen keine
Karte *Externer Speicher*.

| App | Schlüssel | Vorgabe | Wirkung |
| --- | --- | --- | --- |
| `core` | `enable_external_storage` | `no` | schaltet die Funktion insgesamt frei |
| `files_external` | `allow_user_mounting` | `no` | erlaubt Konten eigene Einbindungen |
| `files_external` | `user_mounting_backends` | leer | Bezeichner der dafür zugelassenen Backends, durch Kommas getrennt |
| `core` | `allow_user_mount_sharing` | `yes` | erlaubt Freigaben auf selbst eingebundenen Speichern (in der Oberfläche: *Erlaube den Benutzern das Teilen extern hinzugefügter Speicher*) |

```bash
sudo -u www-data php8.4 occ config:app:set files_external allow_user_mounting --value yes
sudo -u www-data php8.4 occ config:app:set files_external user_mounting_backends --value smb,sftp,dav
sudo -u www-data php8.4 occ config:app:get core allow_user_mount_sharing
```

Steht `allow_user_mount_sharing` auf `no`, setzt owncloud.online beim Einhängen
jedes persönlichen Speichers `enable_sharing` auf `false`, unabhängig davon,
was in den Einhängeoptionen steht.

Die occ-Befehle prüfen diese Einstellungen nicht. `files_external:create --user`
legt eine persönliche Einbindung auch dann an, wenn `allow_user_mounting` auf
`no` steht.

## Speicher im eigenen Netz sperren {#speicher-im-eigenen-netz}

Ein externer Speicher darf ab Werk auf jeden Rechner zeigen, auch auf den Server
selbst und in das Netz dahinter. Für einen Dateiserver im eigenen Haus ist das so
gewollt. Es ist nicht gewollt, wenn Personen Speicher anlegen dürfen, die dieses
Netz nicht erreichen sollen: Konten mit `allow_user_mounting` oder Kunden mit
Verwaltungsrechten auf einer gehosteten Instanz. Für solche Instanzen gibt es ab
11.1.5 einen Schalter in der `config.php`. Ältere Versionen beachten ihn nicht:

```php
'files_external_allow_local_hosts' => false,
```

```bash
sudo -u www-data php8.4 occ config:system:set files_external_allow_local_hosts --value=false --type=boolean
```

| Speicher | Beim Speichern in der Oberfläche | Danach |
| --- | --- | --- |
| WebDAV, owncloud.online | geprüft | jede Verbindung und jede Weiterleitung geprüft, auch bei vorhandenen Einbindungen |
| SFTP, SMB, S3, Windows-Netzlaufwerk | geprüft | nicht geprüft |
| Anlegen und Ändern mit `occ` | nicht geprüft | wie oben |

Abgelehnt werden der Server selbst (auch unter seiner öffentlichen Adresse), die
Rückschleife, private Netze, Link-Local-Adressen, Rechnernamen ohne Domäne wie
`fileserver` und Namen, die sich nicht auflösen lassen. Zeigt ein Name später auf
eine interne Adresse, merkt das nur WebDAV. Für alle anderen Speicher bleibt die
ausgehende Firewall die Sperre, siehe
[Härtung](security-hardening.md#externe-speicher-ziele).

## Externer Speicher oder primärer Objektspeicher

Beides ist Speicher außerhalb des lokalen Dateisystems, aber die beiden Wege
haben nichts miteinander zu tun.

| | Externer Speicher | Primärer Objektspeicher |
| --- | --- | --- |
| App | `files_external` (+ `files_external_s3`, `wnd`) | `files_primary_s3` |
| Betrifft | einzelne Ordner, die zusätzlich eingehängt werden | sämtliche Dateien aller Konten |
| Eingerichtet über | Oberfläche oder `occ files_external:*` | `'objectstore'` in `config/config.php` |
| Änderbar im Betrieb | ja, jederzeit | nein, Entscheidung vor der Inbetriebnahme |
| Nachträglich umstellen | nicht nötig | vorhandene Dateien werden nicht automatisch verschoben |

Der primäre Objektspeicher ersetzt das Wurzel-Dateisystem der Instanz. Ist
`objectstore` beziehungsweise `objectstore_multibucket` gesetzt, richtet
owncloud.online beim Aufbau des Dateisystems statt des lokalen Wurzelspeichers
den Objektspeicher ein, und jedes Konto bekommt sein Heimatverzeichnis im
Objektspeicher.

Ein S3-Bucket lässt sich mit `files_external_s3` zusätzlich als gewöhnlicher
externer Speicher einbinden. Das ist der Unterschied zwischen „S3 ist ein
Ordner“ und „S3 ist der Datenspeicher der Instanz“. Über die Oberfläche und
über die Storages-API lässt sich ein Objektspeicher ausdrücklich nicht als
externer Speicher konfigurieren; die Anfrage wird mit *Objekt nicht erlaubt*
abgewiesen.

Zwei Befehle bringt `files_primary_s3` mit:

```bash
sudo -u www-data php8.4 occ s3:list
sudo -u www-data php8.4 occ s3:list mein-bucket
sudo -u www-data php8.4 occ s3:create-bucket mein-bucket
```

`s3:create-bucket` ist für Tests gedacht. Für den Betrieb legen Sie den Bucket
mit den Werkzeugen Ihres Anbieters an, damit Region, Verschlüsselung und
Lebenszyklus-Regeln in Ihrer Hand bleiben. Die Einrichtung beschreibt
[S3 Primary Object Storage](../plugins/apps/files_primary_s3.md).

## SMB im Besonderen

Für SMB und für die Windows-Netzlaufwerke der App `wnd` gilt zusätzlich:

* Benötigt wird entweder die PHP-Erweiterung `smbclient` (libsmbclient-php)
  oder das Kommandozeilenprogramm `smbclient` im `PATH`. Fehlt beides, meldet
  die Speicherseite, dass `smbclient` nicht installiert ist, und das Backend
  verschwindet aus der Auswahl.
* Ist das Feld *Domain* gefüllt (bei `wnd`: *Domäne*), setzt owncloud.online den
  Benutzernamen vor dem Verbindungsaufbau zu `DOMAIN\benutzer` zusammen. Tragen
  Sie die Domäne deshalb nicht zusätzlich in den Benutzernamen ein.
* Debug-Ausgaben für SMB-Zugriffe schaltet `'smb.logging.enable' => true` in
  `config/config.php` ein, für die App `wnd` ist es
  `'wnd.logging.enable' => true`. Ins Protokoll gelangen die Meldungen nur,
  wenn `loglevel` auf `0` steht.

Zur Groß- und Kleinschreibung: SMB-Server behandeln Dateinamen in aller Regel
ohne Unterscheidung von Groß- und Kleinschreibung, owncloud.online dagegen
unterscheidet. Zwei Stellen sind davon betroffen.

Erstens die Bezeichner. `files_external:create` schlägt Backend und
Mechanismus als exakte Zeichenketten nach. `smb` funktioniert, `SMB` nicht: Der
Befehl bricht mit „Storage backend with identifier … not found“ ab. Dasselbe
gilt für die Liste in `user_mounting_backends`.

Zweitens die Dateinamen. Liefert der Server auf eine Einzelabfrage keinen
Treffer, liest owncloud.online ersatzweise das übergeordnete Verzeichnis und
vergleicht die Namen exakt, also mit Unterscheidung von Groß- und
Kleinschreibung. Weicht die abgefragte Schreibweise von der auf der Freigabe ab,
findet dieser Ersatzweg die Datei nicht. Das gilt für die PHP-Erweiterung und
das Programm `smbclient` gleichermaßen.

Die App `wnd` bringt neben ihren Betriebsbefehlen (`wnd:listen`,
`wnd:notifications`, `wnd:process-queue`) einen Befehl mit, der eine
SMB-Freigabe unabhängig von jeder Einbindung prüft:

```bash
sudo -u www-data php8.4 occ wnd:test fileserver.example.com projekte svc_cloud --domain EXAMPLE --list
```

Wird das Passwort weggelassen, fragt der Befehl es verdeckt ab.

## SFTP im Besonderen

### Schlüssel des Servers

Ein SSH-Server weist sich mit einem Schlüssel aus. owncloud.online merkt sich den
Schlüssel der ersten Verbindung und vergleicht ihn danach vor jeder Anmeldung.
Zeigt der Server einen anderen, gehen weder Benutzername noch Passwort hinaus und
der Speicher ist nicht verfügbar. Unter der Adresse könnte ein fremder Rechner
antworten. Meist ist der Grund harmlos, etwa ein neu aufgesetzter Server.

War der Wechsel beabsichtigt:

1. Fingerabdrücke vergleichen. Den bekannten und den neuen nennen das Protokoll
   und `occ files_external:verify`. Auf dem SFTP-Server zeigt ihn zum Beispiel
   `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`.
2. Den neuen Schlüssel annehmen: in den Speichereinstellungen das Feld *Host*
   neu eingeben, auch wenn sich der Name nicht ändert, oder mit `occ`:

```bash
sudo -u www-data php8.4 occ files_external:verify --trust-host-key 3
```

Der bekannte Schlüssel gehört zu Adresse und Port. Er gilt gemeinsam für alle
Speicher, die die Administration eingebunden hat, und getrennt davon für jedes
Konto mit eigenen Speichern. Ein Konto bestätigt nur für sich. Bekommt der Server
einen Schlüssel weiterer Art dazu und behält den alten, ist nichts zu tun.

Antworten unter einer Adresse abwechselnd mehrere Server, etwa hinter einem
Lastverteiler, brauchen sie denselben Schlüssel. Geht das nicht, schaltet dieser
Eintrag in der `config.php` den Vergleich ab:

```php
'files_external_sftp_check_host_key' => false,
```

### Anmeldung mit Schlüssel

*Schlüssel erzeugen* legt ein RSA-Paar mit 3072 Bit an. Bis 11.1.4 waren es
1024 Bit. Vorhandene Paare gelten weiter, solange der SFTP-Server sie annimmt.
Wer sie ersetzen will, erzeugt ein neues Paar und trägt den öffentlichen
Schlüssel auf dem Server ein.

### Ausfall des Servers

Antwortet der Server nicht, gilt der Speicher als nicht verfügbar. Nach zehn
Minuten versucht es owncloud.online wieder, sofort mit einem Klick auf den Status
in den Speichereinstellungen oder mit `occ files_external:verify`. Dateinummern,
Freigaben, Links und Favoriten bleiben dabei erhalten, auch wenn währenddessen
`occ files:scan` oder der Hintergrundabgleich läuft.

Seit 11.1.5 gilt das ebenso für Speicher vom Typ WebDAV und owncloud.online und
für Freigaben von anderen Servern. Nimmt ein solcher Server Verbindungen an, ohne
zu antworten, wartet die erste Anfrage rund 20 Sekunden. Danach wird er
übersprungen. `occ` und die per Cron gestarteten Hintergrundaufgaben warten bis zu
fünf Minuten, damit der Server auch einen sehr großen Ordner auflisten kann.

## Papierkorb, Versionen und Verschlüsselung {#papierkorb-und-versionen}

Papierkorb und Versionen liegen auch für externe Speicher im Datenverzeichnis von
owncloud.online, nicht auf dem fremden Speicher. Daraus folgt:

* **Löschen**: Die Datei wird zuerst in den Papierkorb kopiert. Gelingt das nicht
  vollständig, etwa weil die Verbindung abbricht, bleibt sie ab 11.1.5 auf dem
  Speicher, und das Löschen endet mit einem Fehler. Dasselbe gilt für einen
  Ordner, in dem eine solche Datei liegt. Das Protokoll nennt die Datei; sie lässt
  sich dann einzeln löschen.
* **Versionen** gehören zu dem Konto, für das der Speicher eingebunden ist. Haben
  ihn mehrere Konten, sieht jedes die Versionen seiner eigenen Änderungen. Eine
  Änderung über eine Freigabe oder einen öffentlichen Link zählt zu dem Konto, das
  teilt.
* **Speicher umbenennen**: Frühere Versionen liegen unter dem alten Ordnernamen.
  Bekommt der Speicher in den Einstellungen einen neuen Namen, sind sie erst
  wieder zu sehen, wenn er wie vorher heißt. Benennt ein Konto seinen eigenen
  Speicher in der Dateiansicht um, ziehen die Versionen ab 11.1.5 mit.
* **Verschlüsselte Dateien**: Auch ihre Schlüssel liegen unter dem Ordnernamen. Ab
  11.1.5 ziehen sie bei jedem Umbenennen mit um. Mit älteren Versionen ließen sich
  die Dateien danach nicht mehr öffnen. Ist das schon passiert, benennen Sie den
  Speicher nach dem Update auf 11.1.5 zurück und dann noch einmal um.

## Fehlersuche

| Symptom | Ursache | Abhilfe |
| --- | --- | --- |
| Keine Karte *Externer Speicher* in den Einstellungen, kein `files_external:*` in `occ list` | App `files_external` deaktiviert | `occ app:enable files_external` |
| Karte vorhanden, aber kein Eintrag *Externer Speicher* in der Seitenleiste | `enable_external_storage` steht auf `no` | `occ config:app:set core enable_external_storage --value yes` |
| „Hinweis: "smbclient" ist nicht installiert. Das Hinzufügen von … ist nicht möglich.“ | weder die PHP-Erweiterung `smbclient` noch das gleichnamige Programm vorhanden | Erweiterung oder Programm installieren, PHP-FPM neu laden, Speicherseite neu laden |
| Backend fehlt in der Auswahl, obwohl die App aktiv ist | fehlende Abhängigkeit; die Speicherseite blendet Backends mit unerfüllten Abhängigkeiten aus | Abhängigkeit nachinstallieren; Meldung oberhalb der Tabelle beachten |
| *Lokal* wird nicht angeboten | `files_external_allow_create_new_local` ist nicht gesetzt | Schlüssel in `config/config.php` auf `true` setzen, oder ein anderes Backend wählen |
| „Dieser Rechner ist nicht erlaubt: Er ist dieser Server selbst, gehört zu einem internen Netz oder …" | `files_external_allow_local_hosts` steht auf `false` | öffentlich erreichbaren Rechner mit vollständigem Namen angeben; siehe [Speicher im eigenen Netz sperren](#speicher-im-eigenen-netz) |
| „Der Server weist sich mit einem anderen SSH-Schlüssel aus als bisher …" | der SFTP-Server hat neue Schlüssel oder unter der Adresse antwortet ein anderer Rechner | Fingerabdrücke vergleichen, dann bestätigen; siehe [Schlüssel des Servers](#schlussel-des-servers) |
| Rote Zeile, Dialog *Anmeldeinformationen benötigt* | Der Mechanismus erwartet Zugangsdaten je Konto und hat für dieses Konto noch keine | Zugangsdaten im Dialog eintragen. Er erscheint nur bei Mechanismen, die Eingaben je Konto entgegennehmen, etwa *Vom Benutzer eingegeben, in der Datenbank gespeichert*. Bei anderen Mechanismen lehnt der Server das Speichern mit „Speicher mit der ID "…" kann nicht vom Benutzer bearbeitet werden“ ab. |
| Rote Zeile in der Dateiliste, ein Klick darauf meldet „Unzureichende Daten“ | Mechanismus *Anmeldedaten in Sitzung speichern*, in der Sitzung liegen keine Anmeldedaten | ab- und wieder mit Passwort anmelden; für Zugriffe ohne Passwort-Anmeldung einen Mechanismus mit gespeicherten Zugangsdaten wählen |
| `files_external:verify` meldet fehlende Daten, die Oberfläche zeigt den Speicher grün | `occ` hat keine Sitzung, aus der ein sitzungsgebundener Mechanismus lesen könnte | Werte mit `-c user=… -c password=…` nachreichen |
| `Storage backend with identifier "…" not found` | Bezeichner falsch geschrieben, Groß- und Kleinschreibung beachtet | Schreibweise aus `occ files_external:backends storage` übernehmen |
| `Authentication backend "…" not valid for storage backend "…"` | Schema des Mechanismus passt nicht zum Backend | `occ files_external:backends storage <bezeichner>` zeigt unter `supported_authentication_backends` die zulässigen Werte |
| Konten sehen in ihren persönlichen Einstellungen keine Karte zum Selbst-Einbinden | `allow_user_mounting` auf `no` oder `user_mounting_backends` leer | beide Werte setzen |
| Selbst eingebundener Speicher lässt sich nicht teilen | `allow_user_mount_sharing` steht auf `no` und überschreibt `enable_sharing` | App-Wert auf `yes` setzen |
| *Freigaben einschalten* ist ausgegraut | Mechanismus *Anmeldedaten in Sitzung speichern* | einen Mechanismus mit gespeicherten Zugangsdaten wählen, wenn der Speicher geteilt werden soll |
| `files_external:applicable` bricht mit „Can't change applicables on personal mounts“ ab | Die ID gehört zu einem persönlichen Speicher | Persönliche Speicher haben immer genau ein zuständiges Konto; Systemspeicher verwenden |
| „Speicher ist vorübergehend nicht verfügbar“ | Der Server des Speichers hat nicht geantwortet. owncloud.online fragt ihn erst nach zehn Minuten wieder | Ursache beheben, dann auf den Status in den Speichereinstellungen klicken oder `occ files_external:verify <id>` aufrufen |
| Der Desktop-Client gleicht nichts mehr ab, solange ein Speicher ausfällt | Bis 11.1.4 hielt der Client die Meldung für den Wartungsmodus | auf 11.1.5 aktualisieren, danach überspringt er nur diesen Speicher |
| Dateien liegen weiter lokal, obwohl `objectstore` gesetzt ist | Der primäre Objektspeicher wurde nachträglich eingerichtet | owncloud.online verschiebt Bestandsdaten nicht selbst |

Verbindungsfehler stehen mit Ursache im Protokoll, siehe
[Serverprotokoll und Fehlermeldungen](logging.md). Eine Übersicht aller
`occ`-Befehle steht in der [occ-Referenz](occ-reference.md), Hinweise zur
Installation der Zusatz-Apps unter [Apps verwalten](apps-market.md).
