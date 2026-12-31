# Verschlüsselung

owncloud.online kann Dateien serverseitig verschlüsselt ablegen. Das schützt die
Inhalte auf dem Speicher, vor allem bei externem Speicher, der nicht unter
eigener Kontrolle steht. Es ist **keine** Ende-zu-Ende-Verschlüsselung: Der
Server verarbeitet die Schlüssel, ein Angreifer mit Zugriff auf den laufenden
Server kann Inhalte lesen.

!!! warning "Vor dem Aktivieren lesen"
    Verschlüsselung lässt sich nachträglich nur mit großem Aufwand rückgängig
    machen: Der Rückweg entschlüsselt jede Datei einmal, samt Versionen und
    Papierkorb, und braucht dafür die vollständige Schlüsselablage (siehe
    [Deaktivieren](#deaktivieren)). Bei Schlüsselverlust sind die Daten
    **endgültig** unlesbar. Vor der Aktivierung ein vollständiges Backup von
    Daten **und** Datenbank anlegen (siehe
    [Backups und Updates](backups-updates.md)) und die Wiederherstellung vorher
    testen.

## Wann sie sinnvoll ist

| Fall | Empfehlung |
| --- | --- |
| Externer Speicher (S3, SMB, andere Anbieter) | sinnvoll: Der fremde Speicher sieht nur verschlüsselte Daten |
| Eigener Server, eigene Festplatten | meist Festplattenverschlüsselung (LUKS) vorziehen: einfacher, keine Schlüsselverwaltung in der Anwendung |
| S3 als Primärspeicher (App `files_primary_s3`) | nicht möglich: Die Verschlüsselung lässt sich dann nicht einschalten, `encryption:enable` meldet „Storage encryption is not compatible with S3 Object Storage.“ Stattdessen die serverseitige Verschlüsselung des Buckets nutzen (`serversideencryption`) |
| Schutz gegen Server-Administratoren | ungeeignet: Der Server hat die Schlüssel |

## Aktivieren

Die App `encryption` heißt im Markt „Default encryption module“. Sie liegt nicht
im Release-Archiv des Servers, sondern kommt aus dem Marktplatz (öffentlich,
ohne API-Schlüssel). `market:install` lädt, installiert und aktiviert sie:

```bash
# App aus dem Marktplatz installieren und aktivieren
sudo -u www-data php8.4 /var/www/owncloud.online/occ market:install encryption

# Betriebsart Hauptschlüssel festlegen
sudo -u www-data php8.4 /var/www/owncloud.online/occ config:app:set encryption useMasterKey --value 1

# Verschlüsselung einschalten
sudo -u www-data php8.4 /var/www/owncloud.online/occ encryption:enable

# Status prüfen
sudo -u www-data php8.4 /var/www/owncloud.online/occ encryption:status
```

`encryption:enable` meldet am Ende das Standardmodul (`OC_DEFAULT_MODULE`).
Ist die Verschlüsselung eingeschaltet und noch keine Betriebsart gewählt, wählt
die App bei der nächsten Anfrage an den Server selbst den Hauptschlüssel. Der
Befehl `config:app:set` oben legt das ausdrücklich fest.

In der Weboberfläche liegt dasselbe unter **Einstellungen → Administration →
Verschlüsselung**:

1. Auf der Karte **Standard-Verschlüsselungs-Modul** unter **Schlüsselart** den
   Eintrag **Hauptschlüssel** wählen und mit **Diesen Modus immer verwenden**
   festlegen. Die Seite lädt neu.
2. Auf der Karte **Serverseitige Verschlüsselung** das Kästchen
   **Serverseitige Verschlüsselung aktivieren** ankreuzen, die Warnhinweise
   lesen und mit **Verschlüsselung aktivieren** bestätigen.

Danach zeigt die Seite „Verschlüsselungstyp: Hauptschlüssel“. Wer während der
Umstellung angemeldet ist, kann weiterarbeiten. Das gilt ab Version 3.0.5 der App.
Mit älteren Versionen kann eine Sitzung von vor der Umstellung Dateien
unbrauchbar machen. Aktualisieren Sie die App deshalb, bevor Sie die
Verschlüsselung einschalten.

Bereits vorhandene Dateien werden dabei **nicht** automatisch verschlüsselt,
nur neu geschriebene. Bestand nachträglich verschlüsseln:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ encryption:encrypt-all
```

Der Befehl fragt vor dem Start nach (`-y` überspringt die Frage). Während des
Laufs schaltet er selbst den Einzelbenutzermodus ein, in dem nur Mitglieder der
Gruppe `admin` die Weboberfläche erreichen, und schaltet den Papierkorb
vorübergehend ab. Den Wartungsmodus schalten Sie dafür **nicht** ein: Im
Wartungsmodus lädt `occ` keine Apps, das Verschlüsselungsmodul fehlt dann, und
der Befehl bricht ab.

Jede Datei liegt während der Umwandlung kurz doppelt vor. Dafür muss der Platz auf
der Platte **und** im Kontingent des Kontos reichen, sonst bleibt die Datei, wie
sie ist. Am Ende nennt der Befehl alle ausgelassenen Dateien und endet mit einem
Fehler. Schaffen Sie Platz oder heben Sie das Kontingent an und starten Sie ihn
noch einmal; schon verschlüsselte Dateien überspringt er.

!!! danger "Vorher die App aktualisieren"
    Die App bis Version 3.0.4 schneidet Dateien ab, für die der Platz nicht
    reicht, und meldet trotzdem Erfolg. Starten Sie `encrypt-all` und
    `recreate-master-key` nur mit Version 3.0.5 oder neuer.

Je nach Datenmenge dauert der Lauf lange. Starten Sie ihn in einer Sitzung, die
nicht abbricht (`screen`, `tmux` oder eine systemd-Unit). Bricht der Lauf hart
ab, etwa weil die Verbindung abreißt, bleiben Einzelbenutzermodus und
abgeschalteter Papierkorb stehen. So nehmen Sie beides zurück:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ config:system:set singleuser --value false --type boolean
sudo -u www-data php8.4 /var/www/owncloud.online/occ app:enable files_trashbin
```

## Hauptschlüssel oder Benutzerschlüssel

| | Hauptschlüssel | Benutzerschlüssel |
| --- | --- | --- |
| Auswahl in der Oberfläche | einzige angebotene Betriebsart | nicht mehr auswählbar, gilt als veraltet |
| Passwortwechsel eines Benutzers | unkritisch | privater Schlüssel wird mit dem neuen Passwort neu verschlüsselt |
| Passwort vergessen | Daten bleiben lesbar | Daten ohne Wiederherstellungsschlüssel verloren |
| Anmeldung ohne Passwort (OAuth2, OpenID Connect) | funktioniert | verschlüsselte Dateien sind in dieser Sitzung nicht lesbar |
| Freigaben, Federation | unproblematisch | eingeschränkt |
| Empfehlung | **Standard für owncloud.online** | nur für bestehende Installationen |

Benutzerschlüssel gibt es nur noch für Installationen, die sie schon nutzen. Ist
der App-Wert `userSpecificKey` gesetzt, zeigt die Einstellungsseite
„Verschlüsselungstyp: Nutzerspezifischer Schlüssel“ und den Hinweis, dass
diese Betriebsart veraltet ist.

Bei Benutzerschlüsseln unbedingt einen Wiederherstellungsschlüssel aktivieren,
sonst führt jedes vergessene Passwort zu Datenverlust. Der Schlüssel wird auf
der Karte **Standard-Verschlüsselungs-Modul** angelegt; jedes Konto stimmt der
Wiederherstellung unter **Einstellungen → Persönlich → Verschlüsselung** selbst
zu.

## Deaktivieren {#deaktivieren}

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ encryption:decrypt-all
sudo -u www-data php8.4 /var/www/owncloud.online/occ encryption:disable
```

`encryption:decrypt-all` schaltet die Verschlüsselung zu Beginn ab und
entschlüsselt die Dateien aller Konten, seit 11.0.27 auch Dateiversionen und
Papierkorb. Er arbeitet wie `encrypt-all` im Einzelbenutzermodus, ebenfalls
ohne Wartungsmodus. Die Rückfrage vor dem Start überspringt `-c yes`. Mit
Benutzerschlüsseln braucht der Befehl die Passwörter der Konten oder den
Wiederherstellungsschlüssel (`-m password` oder `-m recovery`).

Dateien, die ein Konto nur über eine Freigabe erreicht, überspringt der Lauf;
sie werden beim Eigentümer entschlüsselt. `encryption:disable` bricht ab,
solange der Dateicache noch eine verschlüsselte Datei kennt. Er meldet dann
„The system still has encrypted files. Please decrypt them all before
disabling encryption.“ und nennt bis zu 20 der betroffenen Pfade. Diese Reste
entschlüsseln Sie für das jeweilige Konto mit
`occ encryption:decrypt-all <konto>`. Antwortet der Befehl nur „Server side
encryption not enabled. Nothing to do.“, schalten Sie die Verschlüsselung
vorher mit `occ encryption:enable` wieder ein; nach einem Lauf für ein
einzelnes Konto bleibt sie eingeschaltet, bis `encryption:disable` durchläuft.

Auch beim Entschlüsseln liegt jede Datei kurz doppelt vor. Was sich nicht
entschlüsseln lässt, bleibt verschlüsselt; der Befehl nennt am Ende die
betroffenen Konten und Dateien und endet seit 11.1.5 mit einem Fehler. Mit
Benutzerschlüsseln überspringt er Konten, deren Schlüssel er nicht öffnen kann,
und nennt sie ebenso. Beheben Sie die Ursache, schalten Sie die Verschlüsselung
mit `occ encryption:enable` wieder ein und starten Sie den Befehl noch einmal;
schon entschlüsselte Dateien überspringt er.

Erst danach die App abschalten: Ohne aktive App sind verschlüsselte Restbestände
nicht mehr lesbar.

## Unlesbare Dateien reparieren {#unlesbare-dateien}

Bis 11.1.4 konnten einzelne verschlüsselte Dateien unlesbar werden: Dateien auf
externen Speichern, Dateien in einem Ordner, dessen Verschieben auf einen anderen
Speicher oder in eine Freigabe gescheitert ist, sowie Kopien, die eine App oder ein
Programm über die Adresse `remote.php/webdav` angelegt hat, auch in den Unterordnern
eines kopierten Ordners. 11.1.5 behebt die Ursachen. Was schon betroffen ist, lässt
sich nach dem Update meist zurückholen:

1. Dateien auf externen Speichern noch einmal öffnen. Liegt der Schlüssel an einer
   anderen Stelle, findet der Server ihn jetzt selbst.
2. Wurde der Speicher umbenannt, zurück- und dann noch einmal umbenennen, siehe
   [Externe Speicher](external-storage.md#papierkorb-und-versionen).
3. Bleibt „Bad Signature“ im Protokoll, das Konto reparieren. Der Befehl prüft jede
   Datei und ändert nur, was sich nicht lesen lässt; `-p <pfad>` beschränkt ihn. Er
   arbeitet nur mit dem Hauptschlüssel:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ encryption:fix-encrypted-version <konto>
```

Mit Benutzerschlüsseln löschen Sie eine unlesbare Kopie und legen sie neu an. Kommt
ein Empfänger nicht an die Dateien eines Ordners, der bis 11.1.4 in die Freigabe
verschoben wurde, hebt der Eigentümer die Freigabe auf und legt sie neu an.

Abgeschnittene Dateien und Dateien, deren Schlüssel es nicht mehr gibt, kommen nur
aus der Sicherung zurück. Bei Kopien, die bis 11.1.4 entstanden sind, bleiben die
übernommenen früheren Versionen unlesbar. Die Versionen der Vorlage sind nicht
betroffen.

## Betriebshinweise

- **Schlüssel mitsichern**: Sie liegen im Datenverzeichnis unter
  `files_encryption/` beziehungsweise `<benutzer>/files_encryption/`. Wurde die
  Ablage mit `encryption:change-key-storage-root` verlegt, liegen sie dort;
  `encryption:show-key-storage-root` zeigt den Ort.
- **`secret` mitsichern**: Der Wert `secret` aus `config/config.php` ist das
  Passwort des privaten Hauptschlüssels. Ein Backup ohne Schlüsselablage oder
  ohne `secret` ist wertlos.
- **Platzbedarf** steigt um gut ein Prozent (Blockstruktur und Kopfdaten je
  Datei).
- **Vorschaubilder** müssen serverseitig entschlüsselt werden. Das kostet CPU,
  siehe [Performance](performance.md).
- Fehler beim Ver- und Entschlüsseln stehen im Protokoll, siehe
  [Serverprotokoll und Fehlermeldungen](logging.md).

Optionen und Befehle der App sowie typische Fehlermeldungen beschreibt die
Plugin-Seite [Standard-Verschlüsselungs-Modul](../plugins/apps/encryption.md).
