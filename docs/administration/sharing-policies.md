# Freigaben steuern

owncloud.online bündelt die Freigabe-Regeln unter *Einstellungen →
Administration → Teilen*. Die Schalter dort schreiben App-Konfigurationswerte.
Deshalb lässt sich fast jede Einstellung genauso mit `occ config:app:set`
setzen, etwa bei der Ersteinrichtung, in Skripten oder für reproduzierbare
Konfigurationen. Einzige Ausnahme auf dieser Seite ist die Liste der
vertrauenswürdigen Verbund-Server: Sie liegt in einer eigenen Datenbanktabelle,
nicht in der App-Konfiguration.

Die `occ`-Befehle auf dieser Seite werden im Installationsverzeichnis
ausgeführt, zum Beispiel nach `cd /var/www/owncloud.online`.

## Wo die Einstellungen liegen

![Administration, Teilen: Schalter für die Share-API, öffentliche Links, Passwortzwang und Ablaufdaten](../assets/screenshots/de/admin-sharing.png)

Menüpfad: **Einstellungen → Administration → Teilen**.

Der Abschnitt wird aus mehreren Panels zusammengesetzt. Welche davon erscheinen,
hängt davon ab, welche Apps aktiv sind:

| Abschnitt | Herkunft | Erscheint |
| --- | --- | --- |
| **Teilen** | Kern (`settings/templates/panels/admin/filesharing.php`) | immer |
| **Vom Teilen ausgeschlossene Gruppen** | App `files_sharing` | immer (die App ist standardmäßig aktiv) |
| **Federated-Cloud-Sharing** | App `federatedfilesharing` | nur wenn die App aktiv ist |
| **Federation** | App `federation` | nur wenn die App aktiv ist |
| **Benutzerdefinierte Gruppen** | App `customgroups`, siehe [Benutzer und Gruppen](users-groups.md#benutzerdefinierte-gruppen) | nur wenn die App aktiv ist |
| **Gäste** | App `guests` | nur wenn die App aktiv ist |

Fast alle Schlüssel des Hauptabschnitts liegen in der App `core`, nicht in
`files_sharing`. Die Schlüssel für Verbund-Freigaben, für die
Empfänger-Sperrliste und für die Gruppen, die öffentliche Links anlegen dürfen,
liegen dagegen in `files_sharing`. Achten Sie beim Setzen per `occ` deshalb
genau auf den App-Namen.

Die Ja/Nein-Schalter des Hauptabschnitts **Teilen** speichern die Zeichenketten
`yes` und `no`, nicht `1` und `0` (`settings/js/admin.js`). Für die Panels der
Apps `guests` und `federation` gilt das nicht, siehe die jeweiligen Abschnitte
weiter unten.

## Freigabe überhaupt erlauben

Der oberste Schalter **Apps die Benutzung der Share-API erlauben** ist der
Hauptschalter. Steht er auf `no`, blendet die Oberfläche alle weiteren
Freigabe-Optionen aus, und der Server weist Zugriffe auf öffentliche Links ab
(`apps/files_sharing/lib/Middleware/SharingCheckMiddleware.php`).

| Schlüssel | App | Standard |
| --- | --- | --- |
| `shareapi_enabled` | `core` | `yes` |

```bash
sudo -u www-data php8.4 occ config:app:set core shareapi_enabled --value no
```

Die untergeordneten Werte bleiben dabei erhalten; sie werden lediglich nicht
mehr ausgewertet. Wird der Hauptschalter wieder auf `yes` gestellt, gilt sofort
wieder die zuvor gespeicherte Konfiguration.

## Öffentliche Links

**Benutzern erlauben, Inhalte über Links zu teilen** entscheidet, ob überhaupt
Link-Freigaben angelegt werden dürfen. Ist der Wert `no`, lehnt der Server das
Anlegen ab (`lib/private/Share20/Manager.php`, `linkCreateChecks`), und der
Zugriff auf bestehende Links wird blockiert.

| Beschriftung | Schlüssel (App `core`) | Standard |
| --- | --- | --- |
| Benutzern erlauben, Inhalte über Links zu teilen | `shareapi_allow_links` | `yes` |
| Öffentliches Hochladen erlauben | `shareapi_allow_public_upload` | `yes` |
| Benutzern erlauben, E-Mail-Benachrichtigungen für freigegebene Dateien zu senden | `shareapi_allow_public_notification` | `no` |
| Sprache für die Benachrichtigungs-Mail für geteilte Dateien | `shareapi_public_notification_lang` | `owner` |
| Benutzern erlauben, Inhalte über die sozialen Medien zu teilen | `shareapi_allow_social_share` | `yes` |

`shareapi_allow_public_upload` auf `no` lässt nur noch reine Lese-Links zu: Der
Server verwirft jede Link-Freigabe, die eine der Berechtigungen Anlegen, Ändern
oder Löschen enthält. Der Sprachschlüssel nimmt entweder einen Sprachcode oder
den Sonderwert `owner`. Dann gilt die Sprache des Eigentümers der Freigabe
(Beschriftung *Sprache des Anwenders*).

```bash
sudo -u www-data php8.4 occ config:app:set core shareapi_allow_links --value yes
sudo -u www-data php8.4 occ config:app:set core shareapi_allow_public_upload --value no
```

### Große Dateien über Upload-Links {#grosse-dateien-links}

Große Dateien schickt die Weboberfläche in Teilen. Bis alle Teile da sind, warten
sie im Ordner `cache` des Eigentümers, der nicht zu seinem Kontingent zählt.
Damit über einen Link niemand mehr ablegt, als der Eigentümer frei hat, gilt seit
11.1.5:

- Alle wartenden Teile zusammen müssen in den freien Platz des Eigentümers
  passen. Sonst antwortet der Server mit 507, und die Weboberfläche meldet, dass
  der Speicherplatz nicht reicht.
- Auch die Teile abgebrochener Uploads zählen mit, bis sie ablaufen: eine Stunde
  nach der Frist aus `cache_chunk_gc_ttl` in der `config.php`. Der Standard sind
  86400 Sekunden, also gut 25 Stunden nach dem Hochladen. Ein kleinerer Wert gilt
  für künftige Uploads und darf nicht unter der Dauer des längsten Uploads
  liegen.
- Ein Programm, das einen Teil ohne `Content-Length` schickt, bekommt 411.
  Browser geben die Länge immer an.

Speicher, die ihren freien Platz nicht nennen, haben keine solche Grenze. Das
gilt für Objektspeicher ohne Kontingent und für manche externen Speicher.

## Passwortzwang für Links

Der Passwortzwang wird nicht pauschal gesetzt, sondern je Link-Rolle. Der Server
vergleicht die Berechtigungen der Freigabe mit genau definierten Kombinationen
(`lib/private/Share20/Manager.php`, `passwordMustBeEnforced`):

| Beschriftung | Schlüssel (App `core`) | Standard | greift bei |
| --- | --- | --- | --- |
| Passwort für "nur lesen" Links erzwingen | `shareapi_enforce_links_password_read_only` | `no` | Lesen |
| Passwort für "lesen+schreiben" Links erzwingen | `shareapi_enforce_links_password_read_write` | `no` | Ordner: Lesen + Anlegen |
| Passwort für "lesen+schreiben+löschen" Links erzwingen | `shareapi_enforce_links_password_read_write_delete` | `no` | Ordner: Lesen + Ändern + Anlegen + Löschen, und Datei: Lesen + Ändern |
| Passwort für Upload-Links (File Drop) erzwingen | `shareapi_enforce_links_password_write_only` | `no` | nur Anlegen |

Die Prüfung greift beim Anlegen und beim Ändern einer Link-Freigabe. Wer alle
öffentlichen Links absichern will, setzt alle vier Schlüssel; jeder deckt nur
seine Rolle ab:

```bash
sudo -u www-data php8.4 occ config:app:set core shareapi_enforce_links_password_read_only --value yes
sudo -u www-data php8.4 occ config:app:set core shareapi_enforce_links_password_read_write --value yes
sudo -u www-data php8.4 occ config:app:set core shareapi_enforce_links_password_read_write_delete --value yes
sudo -u www-data php8.4 occ config:app:set core shareapi_enforce_links_password_write_only --value yes
```

Die vier Schalter erzwingen nur, dass überhaupt ein Passwort gesetzt wird. Wie
stark dieses Passwort sein muss, regelt die Passwortrichtlinie, siehe unten.

## Ablaufdatum

Es gibt vier unabhängige Sätze von Ablauf-Einstellungen: für Links, für
Benutzer-, für Gruppen- und für Verbund-Freigaben. Jeder Satz besteht aus drei
Schlüsseln: einschalten, Anzahl Tage, erzwingen.

| Freigabetyp | Standardmäßiges Ablaufdatum setzen | Ablauf nach … Tagen | Als spätestes Ablaufdatum erzwingen |
| --- | --- | --- | --- |
| Öffentliche Links | `shareapi_default_expire_date` | `shareapi_expire_after_n_days` | `shareapi_enforce_expire_date` |
| Benutzer-Freigaben | `shareapi_default_expire_date_user_share` | `shareapi_expire_after_n_days_user_share` | `shareapi_enforce_expire_date_user_share` |
| Gruppen-Freigaben | `shareapi_default_expire_date_group_share` | `shareapi_expire_after_n_days_group_share` | `shareapi_enforce_expire_date_group_share` |
| Verbund-Freigaben | `shareapi_default_expire_date_remote_share` | `shareapi_expire_after_n_days_remote_share` | `shareapi_enforce_expire_date_remote_share` |

Alle Schlüssel liegen in der App `core`. Die Schalter stehen im Standard auf
`no`, die Tageswerte auf `7`.

Wichtig ist die Reihenfolge: Der Erzwingen-Schalter wird nur ausgewertet, wenn
der zugehörige Standardablauf eingeschaltet ist. Im Code steht die Bedingung
ausdrücklich als Und-Verknüpfung (`shareApiLinkDefaultExpireDateEnforced` und
die entsprechenden Methoden für Benutzer-, Gruppen- und Verbund-Freigaben in
`lib/private/Share20/Manager.php`).

```bash
sudo -u www-data php8.4 occ config:app:set core shareapi_default_expire_date --value yes
sudo -u www-data php8.4 occ config:app:set core shareapi_expire_after_n_days --value 14
sudo -u www-data php8.4 occ config:app:set core shareapi_enforce_expire_date --value yes
```

Abgelaufene Freigaben verschwinden nicht sofort, sondern werden von einem
Hintergrund-Job entfernt, der einmal pro Tag läuft
(`apps/files_sharing/lib/ExpireSharesJob.php`). Ohne funktionierenden Cron
bleiben sie bestehen, siehe [Hintergrund-Jobs (Cron)](background-jobs.md).

## Weiterteilen

**Weiterverteilen erlauben** steuert, ob Empfänger einer Freigabe diese
ihrerseits weitergeben dürfen.

| Schlüssel | App | Standard |
| --- | --- | --- |
| `shareapi_allow_resharing` | `core` | `yes` |

```bash
sudo -u www-data php8.4 occ config:app:set core shareapi_allow_resharing --value no
```

Unabhängig davon können Link-Freigaben grundsätzlich keine Weitergabe-Rechte
tragen: Der Server weist eine Link-Freigabe mit der Berechtigung Teilen
ausdrücklich zurück.

## Freigabe an Gruppen und Empfängerkreis

| Beschriftung | Schlüssel | App | Standard |
| --- | --- | --- | --- |
| Mit Gruppen teilen erlauben | `shareapi_allow_group_sharing` | `core` | `yes` |
| Benutzer auf das Teilen mit Benutzern in ihren Gruppen beschränken | `shareapi_only_share_with_group_members` | `core` | `no` |
| Benutzer auf das Teilen mit Gruppen, in denen sie Mitglied sind beschränken | `shareapi_only_share_with_membership_groups` | `core` | `no` |
| Gruppen von Freigaben ausschließen | `shareapi_exclude_groups` | `core` | `no` |
| Von Freigaben ausgeschlossene Gruppen | `shareapi_exclude_groups_list` | `core` | leer |
| Gruppen vom Empfang von Freigaben ausschließen | `blacklisted_receiver_groups` | `files_sharing` | `[]` |
| Nur bestimmte Gruppen dürfen öffentliche Links erstellen | `public_share_sharers_groups_allowlist_enabled` | `files_sharing` | `no` |
| Gruppen, die öffentliche Links erstellen dürfen | `public_share_sharers_groups_allowlist` | `files_sharing` | `[]` |

Die drei Listen wirken unterschiedlich:

- `shareapi_exclude_groups_list` nimmt den Mitgliedern das Recht, Freigaben zu
  **erstellen**. Empfangen können sie weiterhin.
- `blacklisted_receiver_groups` nimmt Gruppen aus der Auswahl der
  **Empfänger**. Die Mitglieder dürfen weiter selbst freigeben und persönliche
  Freigaben empfangen.
- `public_share_sharers_groups_allowlist` schränkt ein, wer überhaupt
  öffentliche Links anlegen darf. Ist die Liste leer, aber der Schalter aktiv,
  gilt niemand als ausgeschlossen
  (`apps/files_sharing/lib/SharingAllowlist.php`).

Alle drei Gruppenlisten werden als JSON-Array gespeichert:

```bash
sudo -u www-data php8.4 occ config:app:set core shareapi_exclude_groups --value yes
sudo -u www-data php8.4 occ config:app:set core shareapi_exclude_groups_list --value '["extern","praktikanten"]'
sudo -u www-data php8.4 occ config:app:set files_sharing blacklisted_receiver_groups --value '["archiv"]'
```

Bei `shareapi_exclude_groups_list` verträgt der Server zusätzlich eine alte,
kommagetrennte Schreibweise: Er wandelt sie beim ersten Lesen selbst nach JSON
um und schreibt das Ergebnis zurück (`lib/private/Share20/Manager.php`,
`sharingDisabledForUser`). Verlassen Sie sich nicht darauf.

## Autovervollständigung der Empfänger

| Beschriftung | Schlüssel (App `core`) | Standard |
| --- | --- | --- |
| Die Auto-Vervollständigung von Benutzernamen im Teilen-Dialog erlauben. Wenn dies deaktiviert ist, muss der vollständige Benutzername eingegeben werden. | `shareapi_allow_share_dialog_user_enumeration` | `yes` |
| Aufzählung auf Gruppenmitglieder beschränken | `shareapi_share_dialog_user_enumeration_group_members` | `no` |
| Separates Feld zur Anzeige des Autovervollständigen-Ergebnisses | `user_additional_info_field` | leer |

Steht die Aufzählung auf `no`, liefert die Suche keine Trefferliste mehr; nur
noch eine exakte Eingabe von Benutzername, Anzeigename oder E-Mail-Adresse
führt zu einem Ergebnis (`apps/files_sharing/lib/Controller/ShareesController.php`).
Das ist die wirksamste Maßnahme gegen das systematische Auslesen der
Benutzerliste über den Teilen-Dialog.

Für `user_additional_info_field` sind genau drei Werte vorgesehen: leer
(Beschriftung *Keine*), `id` (*Benutzer-ID*) und `email` (*E-Mail-Adresse*).
Das Feld hilft bei gleichlautenden Anzeigenamen.

```bash
sudo -u www-data php8.4 occ config:app:set core shareapi_allow_share_dialog_user_enumeration --value no
sudo -u www-data php8.4 occ config:app:set core user_additional_info_field --value email
```

Einzelne Benutzer können sich zusätzlich selbst aus der Autovervollständigung
nehmen, unter *Einstellungen → Persönlich → Teilen* („Ermögliche die Suche nach
dir über die Autovervollständigung im Freigabedialog …“). Das ist eine
Benutzereinstellung der App `files_sharing`, kein App-Konfigurationswert, und
sie ist nur sichtbar, solange die globale Aufzählung aktiv ist
(`apps/files_sharing/lib/Panels/Personal/PersonalPanel.php`):

```bash
sudo -u www-data php8.4 occ user:setting maxine files_sharing allow_share_dialog_user_enumeration --value no
```

## Standardberechtigungen und automatische Annahme

| Beschriftung | Schlüssel (App `core`) | Standard |
| --- | --- | --- |
| Nutzer und Gruppen Standard-Berechtigungen für das Teilen | `shareapi_default_permissions` | `31` |
| Neue lokale Benutzerfreigaben automatisch akzeptieren | `shareapi_auto_accept_share` | `yes` |
| Benutzern erlauben, E-Mail-Benachrichtigungen für geteilte Dateien an andere Benutzer zu senden | `shareapi_allow_mail_notification` | `no` |

`shareapi_default_permissions` ist eine Bitmaske aus den Konstanten in
`lib/public/Constants.php`:

| Recht | Beschriftung | Wert |
| --- | --- | --- |
| Lesen | (immer gesetzt) | 1 |
| Ändern | Ändern | 2 |
| Anlegen | Anlegen | 4 |
| Löschen | Löschen | 8 |
| Teilen | Teilen | 16 |

Das Leserecht fügt die Oberfläche immer hinzu, unabhängig von der Auswahl. Der
Wert wird nur verwendet, wenn beim Anlegen einer Benutzer- oder
Gruppenfreigabe keine Berechtigungen mitgegeben werden; Link-Freigaben nutzen
ihn nicht (`apps/files_sharing/lib/Controller/Share20OcsController.php`).

```bash
# Lesen + Ändern + Anlegen + Löschen, aber kein Weitergeben (1+2+4+8)
sudo -u www-data php8.4 occ config:app:set core shareapi_default_permissions --value 15
```

Die automatische Annahme lässt sich global abschalten und zusätzlich je Benutzer
überschreiben. Die Benutzereinstellung wird nur ausgewertet, wenn die globale
aktiv ist:

```bash
sudo -u www-data php8.4 occ config:app:set core shareapi_auto_accept_share --value no
sudo -u www-data php8.4 occ user:setting maxine files_sharing auto_accept_share --value no
```

`shareapi_allow_mail_notification` betrifft die Benachrichtigung an interne
Empfänger und ist unabhängig von `shareapi_allow_public_notification`, das für
öffentliche Links gilt. Beide setzen einen funktionierenden Mailversand voraus,
siehe [E-Mail-Versand](email.md).

### Hinweis in den Benachrichtigungen

Wer eine Datei oder einen Ordner geteilt bekommt, sieht das in den
Benachrichtigungen (Glocke in der Kopfleiste): „… hat … mit dir geteilt“, mit
einem Link zur Datei. Voraussetzung ist die App `notifications`. Der Eintrag
verschwindet, wenn die Freigabe endet, der Besitzer die Datei löscht, der
Empfänger die Freigabe bei sich entfernt oder den Eintrag ausblendet. Eine Mail
gibt es dazu nur, wenn der Empfänger in seinen Einstellungen Mails für alle
Benachrichtigungen gewählt hat.

Ist die automatische Annahme abgeschaltet (global oder beim Empfänger), steht
an derselben Stelle die Anfrage mit „Akzeptieren“ und „Ablehnen“.

Bei einer Gruppenfreigabe bekommt jedes Mitglied einen eigenen Eintrag. Damit
das Teilen mit sehr großen Gruppen schnell bleibt, bekommen Gruppen mit mehr als
500 Mitgliedern keinen Hinweis. Die Grenze ist einstellbar; `0` schaltet den
Hinweis für Gruppenfreigaben ganz ab:

```bash
sudo -u www-data php8.4 occ config:app:set files_sharing share_notification_group_limit --value 1000
```

## Freigaben über Verbund

Der Abschnitt **Federated-Cloud-Sharing** stammt aus der App
`federatedfilesharing`, die Schlüssel liegen jedoch überwiegend in der App
`files_sharing`.

| Beschriftung | Schlüssel | App | Standard |
| --- | --- | --- | --- |
| Benutzern auf diesem Server das Senden von Freigaben an andere vertrauenswürdige Server erlauben | `outgoing_server2server_share_enabled` | `files_sharing` | `yes` |
| Benutzern auf diesem Server das Empfangen von Freigaben von anderen vertrauenswürdigen Servern erlauben | `incoming_server2server_share_enabled` | `files_sharing` | `yes` |
| Synchronisiere veraltete Federated-Shares für aktive Benutzer regelmäßig | `cronjob_scan_external_enabled` | `files_sharing` | `no` |
| Freigaben von vertrauenswürdigen Servern automatisch annehmen | `auto_accept_trusted` | `federatedfilesharing` | `no` |

```bash
sudo -u www-data php8.4 occ config:app:set files_sharing outgoing_server2server_share_enabled --value no
sudo -u www-data php8.4 occ config:app:set files_sharing incoming_server2server_share_enabled --value no
```

Die Liste der vertrauenswürdigen Server selbst pflegt die App `federation` im
Abschnitt **Vertrauenswürdige owncloud.online-Server**. Sie kennt einen eigenen
Schlüssel, der abweichend `0` und `1` speichert
(`apps/federation/lib/TrustedServers.php`):

| Beschriftung | Schlüssel | App | Standard |
| --- | --- | --- | --- |
| Füge einen mit owncloud.online Federation verbundenen Server automatisch hinzu, sobald die Verbindung einmal erfolgreich erstellt wurde | `autoAddServers` | `federation` | `0` |

Zwei Server sind verbunden, sobald jeder den anderen eingetragen hat und danach
auf beiden einige Male die Hintergrundaufgaben gelaufen sind. Die Liste zeigt
**Verbunden** aber erst nach dem ersten Abgleich der Adressbücher, also bis zu
einem Tag später. Dieser Befehl holt ihn sofort nach:

```bash
sudo -u www-data php8.4 occ federation:sync-addressbooks
```

Steht dort danach noch **Verbindung ausstehend**, entfernen Sie den anderen
Server aus der Liste und tragen ihn neu ein.

### Freigaben mit Nextcloud {#freigaben-mit-nextcloud}

Freigaben zwischen owncloud.online und Nextcloud funktionieren in beide
Richtungen, geprüft mit Nextcloud 33.

Eine Nextcloud nimmt von einem fremden Server nur wenige neue Freigaben innerhalb
von 20 Minuten an. Danach meldet owncloud.online, dass der andere Server im Moment
keine weiteren neuen Freigaben annimmt. Sollen viele Freigaben auf einmal
entstehen, hebt der Administrator der Nextcloud die Grenze dort an, hier auf 100
in 20 Minuten:

```bash
sudo -u www-data php occ config:system:set ratelimit_overwrite cloud_federation_api.requesthandler.addshare anon limit --value=100 --type=integer
sudo -u www-data php occ config:system:set ratelimit_overwrite cloud_federation_api.requesthandler.addshare anon period --value=1200 --type=integer
```

### Verwaiste Speicher entfernen

Verwaiste Speicher, die gelöschte Verbund-Freigaben hinterlassen, entfernt ein
eigener Befehl:

```bash
sudo -u www-data php8.4 occ sharing:cleanup-remote-storages
```

## Zusammenspiel mit der Passwortrichtlinie

Die App `password_policy` hängt sich in die Passwortprüfung des Kerns ein. Der
Kern löst beim Setzen eines Link-Passworts das Ereignis
`OCP\Share::validatePassword` aus (`lib/private/Share20/Manager.php`,
`verifyPassword`). Die App prüft das Passwort und lehnt es gegebenenfalls mit
einer Meldung ab.

Damit ergibt sich eine klare Arbeitsteilung:

- Die `shareapi_enforce_links_password_*`-Schalter entscheiden, **ob** ein
  Passwort verlangt wird.
- Die Richtlinie entscheidet, **wie** dieses Passwort aussehen muss.

Ist die App `password_policy` nicht installiert, findet keine Stärkeprüfung
statt. Der Kern selbst bringt keine mit.

Das Panel *Richtlinien für Passwörter und öffentliche Links* liegt nicht unter
*Teilen*, sondern unter **Einstellungen → Administration → Sicherheit**. Die
Mindestanforderungen gelten laut Abschnitt *Passwort-Mindestanforderungen für
Benutzerkonten und öffentliche Links* gemeinsam für Konten und Link-Passwörter.
Die Schlüssel liegen alle in der App `password_policy` und folgen dem Muster
`<name>_checked` und `<name>_value`. Der Wert, den die Oberfläche für einen
gesetzten Haken schreibt, ist `on`; ein abgewählter Haken wird als leerer Wert
gespeichert. Verwenden Sie beim Setzen per `occ` deshalb ausschließlich `on`:
Die Ablaufregeln vergleichen strikt gegen `on` (`lib/HooksHandler.php`),
während die Passwortprüfung jeden nicht leeren Wert als eingeschaltet ansieht
(`lib/Engine.php`, `yes`). Zum Abschalten löschen Sie den Schlüssel.

| Beschriftung | Schlüssel-Paar | Standardwert |
| --- | --- | --- |
| Mindestlänge | `spv_min_chars_checked` / `spv_min_chars_value` | 8 |
| Kleinbuchstaben | `spv_lowercase_checked` / `spv_lowercase_value` | 1 |
| Großbuchstaben | `spv_uppercase_checked` / `spv_uppercase_value` | 1 |
| Zahlen | `spv_numbers_checked` / `spv_numbers_value` | 1 |
| Sonderzeichen | `spv_special_chars_checked` / `spv_special_chars_value` | 1 |
| Auf diese Sonderzeichen beschränken: | `spv_def_special_chars_checked` / `spv_def_special_chars_value` | `#!` |

Zusätzlich bringt die App eigene Ablaufregeln für öffentliche Links mit, die
vom Passwort abhängen:

| Beschriftung | Schlüssel-Paar | Standardwert |
| --- | --- | --- |
| Maximale Anzahl Tage bis zum Ablaufen von Links, falls ein Passwort gesetzt ist | `spv_expiration_password_checked` / `spv_expiration_password_value` | 7 |
| Maximale Anzahl Tage bis zum Ablaufen von Links, falls kein Passwort gesetzt ist | `spv_expiration_nopassword_checked` / `spv_expiration_nopassword_value` | 7 |

Ist eine dieser Regeln aktiv, verlangt die App für Link-Freigaben zwingend ein
Ablaufdatum und lehnt jedes Datum ab, das über der eingestellten Zahl von Tagen
liegt (`lib/HooksHandler.php`, `updateLinkExpiry`). Das ist ein zweiter,
unabhängiger Mechanismus neben `shareapi_enforce_expire_date`; die schärfere
der beiden Regeln setzt sich durch.

```bash
sudo -u www-data php8.4 occ config:app:set password_policy spv_min_chars_checked --value on
sudo -u www-data php8.4 occ config:app:set password_policy spv_min_chars_value --value 12
```

## Zusammenspiel mit Gästen

Ist die App `guests` aktiv, erscheint im Abschnitt *Teilen* zusätzlich das
Panel **Gäste**. Gäste sind eigene Benutzerkonten, die über die
Benutzereinstellung `isGuest` markiert und in einer virtuellen Gruppe
zusammengefasst werden; eingeladen werden sie über den Teilen-Dialog per
E-Mail-Adresse.

| Beschriftung | Schlüssel (App `guests`) | Standard |
| --- | --- | --- |
| Gruppenname | `group` | `guest_app` |
| Diese Domain ist für Gäste Einladungen blockiert | `blockdomains` | leer |
| Gastzugriff auf eine App-Whitelist beschränken | `usewhitelist` | `true` |
| Erlaubte Apps für Gäste (erscheint bei eingeschaltetem Whitelist-Schalter) | `whitelist` | Liste in `lib/AppWhitelist.php` |

Der Schalter für die Whitelist speichert abweichend die Zeichenketten `true`
und `false`, nicht `yes` und `no`.

Die Domain-Sperrliste ist eine kommagetrennte Aufzählung und wird beim Anlegen
eines Gastes ausgewertet; verglichen wird die vollständige Domain hinter dem
`@`, ohne Beachtung der Groß- und Kleinschreibung
(`lib/Controller/UsersController.php`, `isDomainBlocked`).

```bash
sudo -u www-data php8.4 occ config:app:set guests blockdomains --value 'example.com,example.net'
```

Zwei Wechselwirkungen mit den Freigabe-Regeln sind zu beachten:

- Die Whitelist bestimmt, welche Apps ein Gast überhaupt sieht. Sie wird nur auf
  Konten angewandt, die ausdrücklich als Gast markiert sind
  (`lib/AppInfo/Application.php`). Fehlen `files_trashbin` oder
  `files_versions` in der Liste, haben Gäste weder Papierkorb noch Versionen.
- Die Beschränkung **Benutzer auf das Teilen mit Benutzern in ihren Gruppen
  beschränken** wird für Gäste bewusst übergangen: Der Server erlaubt die
  Freigabe an einen Gast auch dann, wenn keine gemeinsame Gruppe existiert
  (`lib/private/Share20/Manager.php`, `userCreateChecks`).

## Werte prüfen

```bash
# einzelnen Wert lesen
sudo -u www-data php8.4 occ config:app:get core shareapi_enabled

# alle Freigabe-Schlüssel des Kerns auf einen Blick
sudo -u www-data php8.4 occ config:list core

# einen Wert auf den eingebauten Standard zurücksetzen
sudo -u www-data php8.4 occ config:app:delete core shareapi_enforce_expire_date
```

`config:app:delete` ist dem Setzen des vermeintlichen Standardwerts vorzuziehen:
Danach greift wieder der im Code hinterlegte Vorgabewert, auch wenn dieser sich
in einer späteren Version ändert.

## Fehlersuche

| Symptom | Ursache | Abhilfe |
| --- | --- | --- |
| Erzwungenes Ablaufdatum wirkt nicht | `shareapi_enforce_expire_date` wird nur ausgewertet, wenn `shareapi_default_expire_date` auf `yes` steht | Beide Schlüssel setzen, nicht nur den Erzwingen-Schalter |
| Manche Links kommen weiter ohne Passwort durch | Der Passwortzwang gilt je Rolle; gesetzt wurde nur einer der vier `shareapi_enforce_links_password_*`-Schlüssel | Alle vier Schlüssel auf `yes` setzen |
| Abgelaufene Freigaben bleiben sichtbar | Der Aufräum-Job läuft einmal täglich und braucht einen funktionierenden Cron | Cron prüfen, siehe [Hintergrund-Jobs (Cron)](background-jobs.md) |
| Ausgeschlossene Gruppe darf weiter freigeben | `shareapi_exclude_groups_list` steht nicht als JSON-Array in der Konfiguration, oder `shareapi_exclude_groups` steht auf `no` | Liste als `'["gruppe"]'` setzen und den Schalter aktivieren |
| Gruppe kann weiter Freigaben erstellen, obwohl sie auf der Empfänger-Sperrliste steht | `blacklisted_receiver_groups` sperrt nur den Empfang, nicht das Freigeben | Zusätzlich `shareapi_exclude_groups_list` verwenden |
| Der Schalter für öffentliche Links ist gesetzt, trotzdem legt niemand Links an | `public_share_sharers_groups_allowlist_enabled` steht auf `yes`, und die Gruppe des Benutzers fehlt in `public_share_sharers_groups_allowlist` | Gruppe in `public_share_sharers_groups_allowlist` aufnehmen oder den Schalter deaktivieren |
| Desktop- oder Mobil-Client meldet eine Gruppenbeschränkung, die der Server nicht durchsetzt | Die Fähigkeitsauskunft meldet für `shareapi_only_share_with_group_members` und `shareapi_only_share_with_membership_groups` den Vorgabewert `yes`, während die Durchsetzung im Kern von `no` ausgeht | Beide Schlüssel ausdrücklich setzen, statt sich auf den Standard zu verlassen |
| Link-Passwort wird trotz erfüllter Länge abgelehnt | Die App `password_policy` prüft zusätzlich Zeichenklassen | Meldung im Dialog lesen und die Richtlinie unter *Administration → Sicherheit* anpassen |
| Link lässt sich nicht speichern, es fehle ein Ablaufdatum | Eine Ablaufregel der App `password_policy` ist aktiv und verlangt zwingend ein Datum | Ablaufdatum setzen oder `spv_expiration_password_checked` bzw. `spv_expiration_nopassword_checked` abschalten |
| Upload über einen Link meldet zu wenig Speicherplatz, obwohl der Eigentümer genug frei hat | Teile abgebrochener Uploads belegen den freien Platz, bis sie ablaufen | Abwarten oder, wenn kein Upload läuft, die Dateien `*-chunking-*` im Ordner `cache` des Eigentümers löschen, siehe [Große Dateien über Upload-Links](#grosse-dateien-links) |
| Gast kann nicht eingeladen werden | Die Domain steht in `guests`/`blockdomains` | Eintrag entfernen oder eine andere Adresse verwenden |
| Gast hat keinen Papierkorb und keine Versionen | `files_trashbin` bzw. `files_versions` fehlen in der Gast-Whitelist | Whitelist ergänzen oder `guests`/`usewhitelist` auf `false` setzen |
| Panel *Federated-Cloud-Sharing* fehlt | Die App `federatedfilesharing` ist nicht aktiv | App aktivieren oder die Schlüssel direkt per `occ` setzen |

## Weiterführend

- [Sicherheit und Setup-Warnungen](security-hardening.md)
- [Hintergrund-Jobs (Cron)](background-jobs.md)
- [Dateien und Freigaben](../user/files-sharing.md)
- Apps: [Passwortrichtlinie](../plugins/apps/password_policy.md),
  [Guests](../plugins/apps/guests.md),
  [Benutzerdefinierte Gruppen](../plugins/apps/customgroups.md)
