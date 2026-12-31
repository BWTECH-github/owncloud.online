# Sicherheit und Setup-Warnungen

Die Setup-Warnungen unter **Einstellungen → Administration → Allgemein**
(„Sicherheits- & Einrichtungswarnungen“) zeigen fehlende
Produktionskonfiguration an. Auf einem Produktivsystem darf keine davon
ignoriert werden.

## HTTPS

Produktivsysteme müssen über HTTPS laufen.

```bash
certbot --apache -d cloud.example.com
```

Danach setzen:

```bash
sudo -u www-data php8.4 occ config:system:set overwrite.cli.url --value https://cloud.example.com
```

Steht die Instanz hinter einem Reverse-Proxy, gelten zusätzlich die Punkte unter
[Reverse-Proxy und TLS](reverse-proxy.md).

## System-Cron

```bash
crontab -u www-data -e
```

Eintrag:

```cron
*/15 * * * * /usr/bin/php8.4 /var/www/owncloud.online/occ system:cron
```

In owncloud.online auf Cron umstellen:

```bash
sudo -u www-data php8.4 occ background:cron
```

In der Weboberfläche entspricht das der Option „Cron“ unter **Einstellungen →
Administration → Allgemein**. Deren Beschreibung nennt `cron.php`.
`occ system:cron` führt dieselben Jobs aus, gibt aber nicht bei jedem Lauf einen
Hinweis aus, den Cron als Mail verschickt. Einzelheiten unter
[Hintergrund-Jobs (Cron)](background-jobs.md).

## Zwischenspeicher (APCu)

```bash
apt install -y php8.4-apcu
systemctl reload php8.4-fpm
```

`config/config.php`:

```php
'memcache.local' => '\\OC\\Memcache\\APCu',
```

Ohne gesetztes `memcache.local` fällt die Cache-Factory auf `NullCache` zurück
(`lib/private/Memcache/Factory.php`). Dann wirken auch die Zwischenspeicher für
Übersetzungen und App-Informationen nicht: Jede Sprachdatei und jede
`info.xml` wird bei jeder Anfrage neu eingelesen. Damit auch `occ` und
`cron.php` mit Zwischenspeicher laufen, muss APCu in der `php.ini` der **CLI**
aktiv sein:

```ini
apc.enable_cli=1
```

## Dateisperren mit Redis

Auf Produktivsystemen übernimmt Redis die transaktionalen Dateisperren:

```bash
apt install -y redis-server php8.4-redis
systemctl enable --now redis-server
systemctl reload php8.4-fpm
```

`config/config.php`:

```php
'memcache.locking' => '\\OC\\Memcache\\Redis',
'redis' => [
    'host' => '127.0.0.1',
    'port' => 6379,
    'timeout' => 1.5,
],
```

`timeout` begrenzt den Verbindungsaufbau auf 1,5 Sekunden. Ohne diesen Wert
wartet jede Anfrage bei einem nicht erreichbaren Redis bis zum TCP-Timeout des
Betriebssystems, siehe [Troubleshooting](troubleshooting.md).

## Datenbank

SQLite eignet sich nur für lokale Tests. Produktivsysteme nutzen MariaDB oder
MySQL, siehe [Datenbank](database.md).

## Integritätsprüfung {#integritaetspruefung}

owncloud.online wird auf dem Kanal `bwtech` ausgeliefert (`version.php`). Für
diesen Kanal erzwingt der Kern die Code-Integritätsprüfung nicht
(`$notSignedChannels` in `lib/private/IntegrityCheck/Checker.php`), und das
Release-Paket enthält keine Signaturdateien. Beide Prüfbefehle melden deshalb
**immer** Erfolg, ohne eine Datei zu prüfen:

```bash
sudo -u www-data php8.4 occ integrity:check-core
sudo -u www-data php8.4 occ integrity:check-app market
```

Als Kontrolle nach einem Update taugen sie nicht. Prüfen Sie stattdessen das
Release-Paket, bevor Sie es auspacken:

- `SHA256SUMS.txt` aus dem Release enthält die SHA-256-Prüfsummen der Archive.
  Der Abgleich mit `sha256sum --ignore-missing -c SHA256SUMS.txt` muss `OK`
  ausgeben, siehe
  [Installation: herunterladen und prüfen](../installation/linux-server.md#herunterladen).
- Zu den Release-Archiven gibt es eine signierte Bau-Bescheinigung (Build
  Provenance). Sie belegt, dass das Archiv aus dem öffentlichen Repository
  gebaut wurde. Prüfen lässt sie sich mit der GitHub-Kommandozeile `gh`:

    ```bash
    gh attestation verify owncloud-online-11.1.4.tar.gz \
      --repo BWTECH-github/owncloud.online
    ```

Apps aus dem Marktplatz installiert die Markt-App nur, wenn das
heruntergeladene Paket zur SHA-256-Prüfsumme aus dem Katalog passt und zur
gewählten App und Version gehört. Nennt der Katalog keine Prüfsumme,
installiert sie nichts; ohne Prüfsumme kommt nur ein eigener Katalog im
Dateisystem aus.

Eigene Änderungen an Dateien des Kerns, etwa für ein Branding, meldet die
Prüfung nicht. Halten Sie solche Änderungen schriftlich fest: Ein Update
ersetzt das Programmverzeichnis und damit auch die geänderten Dateien.

## Versionsinformationen verbergen

`status.php` liefert ohne Anmeldung die exakte Version und Edition aus, mit
`Access-Control-Allow-Origin: *`. Zusammen mit dem ausführlichen CHANGELOG
lassen sich so Instanzen ohne aktuelle Sicherheitskorrekturen leicht finden.
Für Produktivinstanzen empfohlen:

```php
'version.hide' => true,
```

Danach liefert `status.php` die Felder `version`, `versionstring`, `edition`,
`productname` und `product` leer aus. Der Preis: Eine Überwachung, die die
Version aus `status.php` liest, sieht sie dann nicht mehr.

Auch der Webserver nennt ab Werk seine Version in jeder Antwort. Unter nginx
schaltet `server_tokens off;` das ab, unter Apache `ServerTokens Prod` zusammen
mit `ServerSignature Off`.

## Update-Prüfung

Neue Versionen erscheinen unter
<https://github.com/BWTECH-github/owncloud.online/releases>. Der Server prüft nur
dann selbst darauf, wenn ein Update-Server eingetragen ist:

```php
'updater.server.url' => 'https://updates.example.com/server/',
```

Ohne diesen Eintrag geht seit 11.1.5 keine Anfrage hinaus, und die Karte „Version“
in der Verwaltung nennt die Prüfung abgeschaltet. Der eingetragene Server bekommt
Version, Installations- und Update-Zeitpunkt, Kanal, Edition und Build. Mit
`'updatechecker' => false` bleibt die Prüfung auch mit eingetragenem Server aus.

Bis 11.1.4 fragte der Server ohne Eintrag den Update-Server des Ursprungsprojekts.
Der kennt weder den Kanal `bwtech` noch die Versionen von owncloud.online, einen
Hinweis bekamen Betreiber so nie. Steht diese Adresse noch in Ihrer `config.php`,
entfernen Sie den Eintrag.

## PHP-Sicherheitsupdates

Die Sicherheits- und Einrichtungswarnungen melden eine PHP-Version ohne die
Korrekturen für CVE-2026-109618 und CVE-2026-109619. Über diese Lücken im
PHP-Interpreter können Angreifer ohne Anmeldung Code auf dem Server ausführen.
Für PHP 8.4 sind sie ab 8.4.27 behoben. Die Meldung beginnt mit „Dieser Server
läuft mit PHP …“.

Bei einem PHP ohne Zusatz in der Versionsnummer ist die Meldung ein Fehler. Bei
Paketen einer Distribution (Versionsnummer mit Zusatz, etwa von Debian oder
Ubuntu) ist sie nur eine Warnung, weil Distributionen solche Korrekturen oft
unter der alten Versionsnummer ausliefern. Ist die Korrektur auf diesem Weg
eingespielt, blendet dieser Eintrag die Meldung aus:

```php
'php_security_check' => false,
```

## HSTS (Strict-Transport-Security) {#hsts}

owncloud.online setzt HSTS selbst, und zwar nur über verschlüsselte
Verbindungen:

- PHP setzt den Header in jeder Antwort, die durch `base.php` läuft, sobald die
  Anfrage über HTTPS kommt (`OC_Response::addSecurityHeaders`). Hinter einem
  TLS-terminierenden Proxy erkennt PHP das an `overwriteprotocol` oder an der
  Kopfzeile `X-Forwarded-Proto`.
- Die ausgelieferte `.htaccess` setzt ihn, wenn Apache selbst TLS terminiert
  (`env=HTTPS`, von `mod_ssl` gesetzt). Den Header aus PHP ersetzt sie dabei.
  Fehlt `env=HTTPS`, entfernt sie ihn; ein Apache hinter einem Proxy liefert
  den Header also nicht aus.

```apache
Header      unset Strict-Transport-Security
Header always set Strict-Transport-Security "max-age=15552000" env=HTTPS
```

**Reverse-Proxy:** Der Proxy, der TLS terminiert, setzt den Header für alle
Antworten. Damit er nur einmal in der Antwort steht, entfernt der Proxy vorher
den Header aus der Antwort der Instanz. Unter nginx:

```nginx
proxy_hide_header Strict-Transport-Security;
add_header Strict-Transport-Security "max-age=15552000" always;
```

Vollständige Beispiele für nginx und Apache stehen unter
[Reverse-Proxy und TLS](reverse-proxy.md).

**nginx mit PHP-FPM:** nginx ignoriert die `.htaccess`. Setzt die
nginx-Konfiguration den Header im `server`-Block, entfernen Sie ihn im Block für
PHP aus der Antwort von PHP, sonst steht er dort doppelt:

```nginx
location ~ \.php(?:$|/) {
    # … übrige Zeilen unverändert
    fastcgi_hide_header Strict-Transport-Security;
}
```

Nachmessen, ob er genau einmal kommt (erwartet: `1`):

```bash
curl -sD - -o /dev/null https://cloud.example.com/index.php/login | grep -ci '^strict-transport-security:'
```

Die Instanz sendet den Header ohne `includeSubDomains`: Er gilt nur für ihren
eigenen Namen, und Browser halten sich für die Dauer von `max-age` (180 Tage)
daran. Mit `includeSubDomains` gälte er für alle Subdomains – läuft die Instanz
auf der Hauptdomain (`example.com`), wäre jede Subdomain ohne TLS
(`intranet.example.com`) für diese Zeit gesperrt. Setzen Sie den Zusatz deshalb
nur von Hand am Webserver oder Proxy und nur, wenn **alle** Subdomains dauerhaft
über HTTPS erreichbar sind. `preload` erst nach einem Test ergänzen.

## Reverse-Proxy: trusted_proxies

Hinter einem Reverse-Proxy sieht der Server als Absender jeder Anfrage den
Proxy. Die echte Client-Adresse steht dann in `X-Forwarded-For`. Diese
Kopfzeile wertet der Server **nur** für Adressen aus, die in `trusted_proxies`
eingetragen sind:

```php
'trusted_proxies' => ['10.0.0.5'],
'overwriteprotocol' => 'https',
```

Das ist sicherheitsrelevant, weil mehrere Schutzmechanismen die Client-Adresse
als Schlüssel benutzen, allen voran die Bremse gegen Passwort-Raten bei der
Anmeldung, bei Passwörtern öffentlicher Links und am MCP-Endpunkt. Sie zählt
Fehlversuche pro (IP, Konto).

| Konstellation | Folge |
| --- | --- |
| `trusted_proxies` korrekt gesetzt | Gezählt wird die echte Client-Adresse, der Schutz wirkt |
| `trusted_proxies` **nicht** gesetzt | Alle Anfragen zählen auf die Proxy-Adresse, legitime Benutzer bremsen sich gegenseitig aus. Die Setup-Warnungen weisen darauf hin |
| Mehrere Proxys hintereinander, aber nicht alle eingetragen | Alle Anfragen zählen auf die Adresse des ersten Proxys, der fehlt, mit derselben Folge |
| Der Proxy reicht `X-Forwarded-For` unverändert durch, statt die Adresse seiner Gegenstelle zu setzen oder anzuhängen | Die Kopfzeile stammt vom Client. Ein Angreifer bekommt pro Anfrage eine neue „Adresse“, die Bremse greift nicht. Bis 11.1.4 genügt auch Anhängen nicht, der Proxy muss die Kopfzeile setzen |
| App-Server **direkt** aus dem Netz erreichbar | Anfragen umgehen den Proxy. `X-Forwarded-Proto` und `X-Forwarded-Host` wertet der Server ohne Abgleich mit `trusted_proxies` aus, Protokoll und Hostname erzeugter Links lassen sich dann von außen beeinflussen |

Deshalb gehören zwei Punkte in die Inbetriebnahme:

1. `trusted_proxies` auf die **tatsächlichen** Proxy-Adressen setzen (keine
   Netzbereiche „auf Verdacht“, kein `0.0.0.0/0`). Stehen mehrere Proxys
   hintereinander, gehört jeder in die Liste, siehe
   [Mehrere Proxys hintereinander](reverse-proxy.md#mehrere-proxys).
2. Den PHP-FPM- oder App-Server **nie** direkt erreichbar machen. Er darf nur
   über den Reverse-Proxy erreichbar sein (Firewall oder Bindung an
   `127.0.0.1`).

Welche Adresse tatsächlich ankommt, zeigt das Protokoll: Nach einer
fehlgeschlagenen Anmeldung steht sie im Feld `remoteAddr`, siehe
[Serverprotokoll und Fehlermeldungen](logging.md). Erscheint dort die
Proxy-Adresse statt der Client-Adresse, ist `trusted_proxies` falsch. Alle
Einzelheiten stehen unter [Reverse-Proxy und TLS](reverse-proxy.md).

## Sitzungs-Cookie: Secure, SameSite, use_strict_mode {#sitzungs-cookie}

owncloud.online setzt die Eigenschaften des Sitzungs-Cookies selbst
(`lib/private/Session/Internal.php`):

| Eigenschaft | Wert | Bedingung |
| --- | --- | --- |
| `HttpOnly` | an | immer |
| `path` | Webroot | immer |
| `SameSite` | `Lax` | immer |
| `Secure` | an | **nur**, wenn die Anfrage über HTTPS kommt |
| `use_strict_mode` | `1` | immer |

`Secure` hängt bewusst an HTTPS: Ein `Secure`-Cookie über HTTP verwirft der
Browser, eine reine HTTP-Aufstellung (Testinstanz, Erstinstallation vor dem
TLS-Zertifikat) könnte sich dann nicht mehr anmelden. Hinter einem
TLS-terminierenden Proxy erkennt der Server HTTPS an `overwriteprotocol` oder
an der Kopfzeile `X-Forwarded-Proto`, siehe
[Reverse-Proxy und TLS](reverse-proxy.md).

`SameSite=Lax` statt `Strict`, weil `Strict` jede Rückkehr aus einer Mail oder
von einem fremden Verweis ohne Sitzung ankommen ließe. `use_strict_mode`
verhindert, dass PHP eine Sitzungskennung übernimmt, die es nicht selbst
vergeben hat.

Wer dieselben Werte zusätzlich in der `php.ini` festschreibt, schützt auch
PHP-Skripte, die nicht über owncloud.online laufen:

```ini
; /etc/php/8.4/fpm/php.ini
session.cookie_httponly = 1
session.cookie_samesite = Lax
session.use_strict_mode = 1
; nur auf einer Aufstellung, die ausschließlich HTTPS spricht:
session.cookie_secure = 1
```

```bash
sudo systemctl reload php8.4-fpm
# Nachmessen:
curl -sD - -o /dev/null https://cloud.example.com/index.php/login | grep -i '^set-cookie:'
```

`session.use_strict_mode = 1` verlangt einen Sitzungsspeicher, der Kennungen
prüfen kann (`validateId`). Der Vorgabespeicher `files` und aktuelle
Redis-Erweiterungen können das, ein selbst gebauter Speicher unter Umständen
nicht. Melden Sie sich nach der Umstellung einmal an und ab und prüfen Sie, dass
die Sitzung hält.

## Bremse gegen Passwort-Raten

Der Kern bremst wiederholte Fehlversuche bei der Anmeldung (Weboberfläche sowie
WebDAV und OCS mit HTTP-Basic), bei Passwörtern öffentlicher Links, bei den
Codes des zweiten Faktors und am MCP-Endpunkt. Er zählt die Fehlversuche der
letzten 12 Stunden in drei Dimensionen und wendet die strengste an:

| Gezählt pro | Ohne Wartezeit | Danach |
| --- | --- | --- |
| Adresse und Kennung (Kontoname oder Freigabe-Token) | 3 Fehlversuche | 5 Sekunden, bei jedem weiteren Fehlversuch doppelt so lang, höchstens 120 Sekunden |
| Adresse, über alle Kennungen | 20 Fehlversuche | höchstens 10 Sekunden |
| Subnetz (`/24` bei IPv4, `/64` bei IPv6) | 20 Fehlversuche | höchstens 10 Sekunden |

Bei den Codes des zweiten Faktors zählt der Kern zusätzlich je Konto über alle
Adressen hinweg; dort bleiben 10 Fehlversuche ohne Wartezeit, siehe
[Zwei-Faktor-Anmeldung](two-factor.md).

Viele Benutzer teilen sich oft eine Adresse, etwa in einem Büro oder einer
Schule. Probiert dort jemand Passwörter durch, wartet das angegriffene Konto bis
zu zwei Minuten, alle anderen hinter derselben Adresse höchstens 10 Sekunden.

Eine dauerhafte Sperre gibt es nicht, jede Wartezeit läuft von selbst ab. Die
Anmeldeseite zeigt währenddessen „Anmeldung kurz angehalten“ und die
verbleibende Zeit. Weitere Versuche weist der Server während der Wartezeit
sofort ab, statt die Anfrage warten zu lassen; über WebDAV, auf der
Passwortseite öffentlicher Links und am MCP-Endpunkt mit HTTP 429 und der
Kopfzeile `Retry-After`. Gedrosselte Anfragen halten damit keinen PHP-Prozess
fest.

Wer die Werte für Anmeldung und Link-Passwörter selbst einstellen will,
installiert aus dem Marktplatz die App
[Brute-Force-Schutz](../plugins/apps/brute_force_protection.md)
(`brute_force_protection`). Der Kern überlässt ihr dann die Regeln für diese
beiden Wege; alle übrigen, auch die Codes des zweiten Faktors, bremst weiter
der Kern. Die Einstellungen stehen unter **Einstellungen → Administration →
Sicherheit** im Abschnitt „Brute-Force-Schutz“:

| Feld | Bedeutung | Vorgabe |
| --- | --- | --- |
| „Fehlversuche innerhalb wie vieler Sekunden zählen?“ | Zeitfenster in Sekunden, in dem Fehlversuche zählen | 60 |
| „Sperre nach wie vielen gescheiterten Versuchen?“ | Zahl der Fehlversuche bis zur Sperre | 3 |
| „Für wie viele Sekunden sperren?“ | Dauer der Sperre in Sekunden | 300 |

## Passwort-Richtlinie

Mindestanforderungen an Passwörter setzt die App
[Passwortrichtlinie](../plugins/apps/password_policy.md) (`password_policy`) aus
dem Marktplatz:

```bash
sudo -u www-data php8.4 occ market:install password_policy
```

Die Einstellungen stehen unter **Einstellungen → Administration → Sicherheit**
im Abschnitt „Richtlinien für Passwörter und öffentliche Links“. Jede Regel
wirkt erst, wenn das Kästchen davor angehakt ist:

- Mindestlänge, Klein- und Großbuchstaben, Zahlen und Sonderzeichen, auf Wunsch
  beschränkt auf bestimmte Sonderzeichen. Das gilt für Konten und für
  Passwörter öffentlicher Links.
- Für Benutzerkonten: Sperre zuletzt benutzter Passwörter, Ablauf nach einer
  Zahl von Tagen, Erinnerung vor dem Ablauf und Passwortwechsel bei der ersten
  Anmeldung.
- Für öffentliche Links: höchste Zahl von Tagen bis zum Ablauf, getrennt für
  Links mit und ohne Passwort.

## PHP-Upload-Fortschritt

PHP kann den Fortschritt eines Formular-Uploads in der Sitzung mitschreiben
(`session.upload_progress.enabled`, ab Werk an). owncloud.online nutzt das
nicht, die Fortschrittsanzeige im Browser rechnet selbst. Solange die Funktion
an ist, schreibt PHP bei jedem Upload mit dem Formularfeld
`PHP_SESSION_UPLOAD_PROGRESS` Daten des Absenders in den Sitzungsspeicher, und
zwar ohne Anmeldung und bevor owncloud.online die Anfrage überhaupt sieht. Das
ist ein bekannter Baustein für Angriffe über eingebundene Dateien und füllt
nebenbei den Sitzungsspeicher.

Die mitgelieferte `.user.ini` (PHP-FPM, CGI) und die `.htaccess` (Apache mit
`mod_php`) schalten die Funktion ab. Beide gelten nur für das Verzeichnis von
owncloud.online, und PHP-FPM liest die `.user.ini` erst nach bis zu fünf
Minuten neu (`user_ini.cache_ttl`). Serverweit wirkt die Einstellung in der
`php.ini` oder im FPM-Pool, und zwar gleich nach
`systemctl reload php8.4-fpm`:

```ini
; php.ini
session.upload_progress.enabled = Off

; oder im Pool, z. B. /etc/php/8.4/fpm/pool.d/www.conf
php_admin_flag[session.upload_progress.enabled] = off
```

Maßgeblich ist der Wert, den `phpinfo()` im Abschnitt „session“ als „Local
Value“ zeigt. Die CLI (`php -i`, `occ`) hat ihre eigene `php.ini` und sagt
darüber nichts.

## Föderierte Freigaben: ausgehende Verbindungen {#foederierte-freigaben}

Bei einer föderierten Freigabe bestimmt der andere Server, welche Adresse Ihr
Server abruft. Ihr Server prüft deshalb jedes Ziel, bevor er eine Verbindung
aufbaut: beim Hinzufügen der Freigabe, bei jedem späteren Zugriff, bei jeder
Weiterleitung und bei jeder Nachricht an den anderen Server, etwa beim Annehmen
oder Ablehnen. Eine eingehende Freigabe speichert er gar nicht erst, wenn er auf
den anderen Server nicht zugreifen darf.

Abgelehnt werden die Rückschleife, private Netze, Link-Local-Adressen und alle
anderen Bereiche, die nicht öffentlich erreichbar sind. Erlaubt sind nur die
Ports 80 und 443. Eine Weiterleitung auf einen anderen Port könnte sonst über die
öffentliche Adresse Ihres Servers Dienste erreichen, die nur die Firewall nach
außen sperrt. Läuft der andere Server unter einem eigenen Port, etwa 8443, geht
das weiterhin, aber nur über HTTPS und nur für diesen Rechner.

Auch auf den Ports 80 und 443 lehnt Ihr Server Weiterleitungen ab, die von außen
auf ihn selbst zeigen. Manche Dienste geben Anfragen vom eigenen Rechner ohne
Rückfrage Auskunft, zum Beispiel die Statusseite von Apache mit `Require local`.
Eine zweite Instanz auf demselben Rechner bleibt über HTTPS erreichbar. Freigaben
an ein Konto derselben Instanz funktionieren über HTTPS auch dann, wenn ihr Name
im eigenen Netz auf eine interne Adresse zeigt.

Für die Benutzer sieht ein abgelehntes Ziel aus wie ein Server, der nicht
antwortet. Den Grund nennt eine Warnung im Protokoll („Federated sharing: access
to … was refused“).

**Föderieren Sie innerhalb Ihres eigenen Netzes, schalten Sie die Prüfung in der
`config.php` ab.** Bis 11.1.4 war das nur zum Hinzufügen einer solchen Freigabe
nötig. Seit 11.1.5 sind ohne diesen Eintrag auch vorhandene Freigaben nicht
erreichbar, deren Gegenstelle eine interne Adresse hat. Auch ein Server, der
Freigaben nur verschickt, braucht den Eintrag:

```php
'sharing.federation.allowLocalRemotes' => true,
```

Mit `occ` braucht der Wert den Typ, sonst speichert `occ` den Text „true“ und der
Schalter bleibt aus:

```bash
sudo -u www-data php8.4 occ config:system:set sharing.federation.allowLocalRemotes --value=true --type=boolean
```

Ohne den Eintrag bleibt eine solche Freigabe in der Dateiliste stehen, ihre
Dateien lassen sich aber nicht öffnen (Fehler 503). Gelöscht wird nichts. Nach
dem Eintragen kann es bis zu zehn Minuten dauern, bis die Freigabe wieder
erreichbar ist: So lange merkt sich der Server, dass sie nicht erreichbar war.

Die Prüfung ersetzt keine Firewall. Sie gilt für föderierte Freigaben, nicht für
jede ausgehende Verbindung. Hinter einem Proxy (`proxy` in der `config.php`) löst
der Proxy die Namen auf. Sperren Sie deshalb für die PHP-Prozesse ausgehend:

- private Netze (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `fc00::/7`),
- Link-Local-Adressen (`169.254.0.0/16`, `fe80::/10`), darunter der
  Metadaten-Dienst vieler Cloud-Anbieter (`169.254.169.254`),
- die Rückschleife (`127.0.0.0/8`, `::1`), soweit dort Dienste ohne Anmeldung
  antworten.

Ausgenommen bleiben die Dienste, die der Server braucht, zum Beispiel Datenbank,
Redis, Office-Server und Mailserver. Steht ein Proxy davor, gehört dieselbe Sperre
in den Proxy.

## Externe Speicher: Ziele im eigenen Netz {#externe-speicher-ziele}

Bei externen Speichern bestimmt, wer sie anlegt, welchen Rechner der Server
anspricht. Ab Werk ist jeder erlaubt, weil Betriebe damit ihre eigenen Dateiserver
einbinden. Dürfen Personen Speicher anlegen, die das Netz hinter dem Server nicht
erreichen sollen, gehört dieser Schalter in die `config.php`. Er wirkt ab 11.1.5,
ältere Versionen beachten ihn nicht:

```php
'files_external_allow_local_hosts' => false,
```

WebDAV-Speicher prüfen dann jede Verbindung und jede Weiterleitung, nach denselben
Regeln wie föderierte Freigaben, aber ohne Einschränkung der Ports. SFTP, SMB und
die Speicher anderer Apps werden nur beim Speichern geprüft; für sie bleibt die
ausgehende Sperre aus dem vorigen Abschnitt nötig. Was genau abgelehnt wird, steht
unter [Externe Speicher](external-storage.md#speicher-im-eigenen-netz).

## Dateirechte der Installation {#dateirechte}

Der Programmcode muss für den Benutzer des Webservers nur lesbar sein. Kann er
den Code ändern, kann das auch jede Lücke, die Schreibzugriff verschafft. Ein
Verzeichnisbaum mit `drwxrwxrwx` ist für den Betrieb nicht tragbar. Strenger als
die Grundinstallation lassen sich die Rechte so setzen:

```bash
# <code> = Installationsverzeichnis, <daten> = Datenverzeichnis
sudo chown -R root:www-data <code>
sudo find <code> -type d -exec chmod 0750 {} \;
sudo find <code> -type f -exec chmod 0640 {} \;

# Was der Server selbst schreiben muss:
sudo chown -R www-data:www-data <code>/apps-external <code>/config

sudo chown -R www-data:www-data <daten>
sudo chmod 0750 <daten>

# Nachmessen:
sudo -u www-data test -w <code>/lib/base.php && echo "SCHREIBBAR - falsch" || echo "nur lesbar - richtig"
```

Schreiben muss der Server in `apps-external`, wohin der Markt Apps installiert
und aktualisiert, und in `config` für die `config.php`. Nutzen Sie kurze URLs
(`htaccess.RewriteBase`), schreibt er außerdem die `.htaccess`:
`occ maintenance:update:htaccess` und `occ upgrade` ergänzen dort die Regeln
dafür. Nur in diesem Fall muss auch die `.htaccess` dem Benutzer `www-data`
gehören. Ein Update ersetzt das Programmverzeichnis; setzen Sie die Rechte
danach erneut.
