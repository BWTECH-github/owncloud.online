# Reverse-Proxy und TLS

Die meisten Produktivinstallationen von owncloud.online stehen hinter einem
Reverse-Proxy, der TLS terminiert. Der Anwendungsserver sieht dann nicht mehr
den Client, sondern den Proxy. Client-Adresse, Protokoll und Hostname kommen
nur noch über HTTP-Kopfzeilen an, und diesen Kopfzeilen vertraut der Server
erst, wenn Sie es ausdrücklich einstellen. Unten stehen die nötigen
Schlüssel, Beispiele für nginx und Apache und die typischen
Fehlkonfigurationen.

## Wie die Client-Adresse ermittelt wird

Maßgeblich ist `OC\AppFramework\Http\Request::getRemoteAddress()` in
`lib/private/AppFramework/Http/Request.php`:

1. Ausgangswert ist `$_SERVER['REMOTE_ADDR']`, die Adresse der Gegenstelle.
   Hinter einem Proxy ist das die Adresse des Proxys.
2. Steht diese Adresse in `trusted_proxies`, liest der Server die in
   `forwarded_for_headers` genannten Server-Variablen.
3. Er geht diese Variablen der Reihe nach durch und liest jede Liste von
   **rechts nach links**: Adressen aus `trusted_proxies` überspringt er, die
   erste andere Adresse gilt als Client. Ein Port hinter der Adresse stört nicht.
   Ein Eintrag, der keine IP-Adresse ist, beendet die Suche in dieser Variable.
   Findet der Server in keiner einen Client, gilt der äußerste Proxy, der darin
   steht. Steht auch keiner darin, bleibt es bei `REMOTE_ADDR`.

Drei Eigenheiten dieser Auswertung entscheiden über Erfolg oder Misserfolg:

- Der Abgleich mit `trusted_proxies` vergleicht **einzelne Adressen**.
  CIDR-Notation wie `10.0.0.0/24` wird nicht aufgelöst und trifft nie zu.
  Tragen Sie jede Proxy-Adresse einzeln ein. Bei IPv6 zählt die Adresse, nicht
  ihre Schreibweise: `2001:db8::5` trifft auch ausgeschrieben oder in
  Großbuchstaben. Eine IPv4-Adresse in IPv6-Schreibweise (`::ffff:10.0.0.5`)
  ist dagegen eine andere Adresse als `10.0.0.5`. Tragen Sie ein, was in
  `REMOTE_ADDR` ankommt.
- `forwarded_for_headers` enthält Namen von `$_SERVER`-Variablen, keine
  Kopfzeilennamen: Aus `X-Forwarded-For` wird `HTTP_X_FORWARDED_FOR`. Ist der
  Schlüssel nicht gesetzt, gilt nur `HTTP_X_FORWARDED_FOR`.
- Innerhalb der Kopfzeile gewinnt der **rechte** Eintrag, der keinem
  eingetragenen Proxy gehört. Jeder Proxy schreibt die Adresse seiner
  Gegenstelle ans rechte Ende. Was links davon steht, kann der Client
  mitgeschickt haben, deshalb bestimmt es die Adresse nicht. Der Proxy muss die
  Kopfzeile **setzen oder ergänzen**. Reicht er sie unverändert durch, bestimmt
  der Client seine Adresse selbst. Stehen mehrere Proxys hintereinander, gehören
  alle in `trusted_proxies` (siehe
  [Mehrere Proxys hintereinander](#mehrere-proxys)).

## Warum trusted_proxies sicherheitsrelevant ist

Die ermittelte Adresse ist kein reiner Protokollwert. Mehrere Schutzmechanismen
zählen über sie:

| Verwendung | Fundstelle |
| --- | --- |
| Bremse gegen Passwort-Raten bei der Anmeldung, gezählt pro (IP, Kontoname) | `lib/private/User/Manager.php` → `Throttler::rejectIfThrottled('login', …)` |
| Bremse für Passwörter öffentlicher Links, gezählt pro (IP, Freigabe-Token) | `lib/private/Share20/Manager.php` → `'share_password'` |
| Bremse am MCP-Endpunkt | `apps/oco_mcp/lib/Controller/McpController.php` → `'oco_mcp'` |
| Feld `remoteAddr` in jeder Protokollzeile | `lib/private/Log/Owncloud.php`, `lib/private/Log/Syslog.php` |
| Protokollwarnung „Trusted domain error“ beim Zugriff über einen unbekannten Hostnamen | `lib/base.php` |

Die Bremse in `lib/private/OCO/Security/Bruteforce/Throttler.php` zählt in drei
Dimensionen und wendet die strengste an: pro (Adresse, Kennung), pro Adresse über
alle Kennungen hinweg und pro Subnetz (`/24` bei IPv4, `/64` bei IPv6). Die
Subnetz-Zählung erkennt Angriffe, die Passwörter von vielen Adressen aus
durchprobieren (Password Spraying). Das Konto, dessen Anmeldung scheitert, wartet
höchstens zwei Minuten; alle anderen hinter derselben Adresse oder im selben
Subnetz höchstens 10 Sekunden. Eine falsche Adressquelle wirkt sich damit auf alle
drei Dimensionen aus.

| Konstellation | Folge |
| --- | --- |
| `trusted_proxies` korrekt gesetzt | Gezählt wird die echte Client-Adresse. Der Schutz wirkt, und im Protokoll steht eine verwertbare Adresse |
| `trusted_proxies` nicht gesetzt | Alle Anfragen zählen auf die Proxy-Adresse. Benutzer bremsen sich gegenseitig aus, und jede Protokollzeile nennt dieselbe Adresse. Die Setup-Warnungen weisen darauf hin |
| Der Proxy hängt an `X-Forwarded-For` an, statt es zu setzen | Unkritisch. Ausgewertet wird der rechte Eintrag, den der Proxy angehängt hat. Was der Client links davon mitschickt, bleibt unbeachtet. Bis 11.1.4 galt das nicht, siehe [Mehrere Proxys hintereinander](#mehrere-proxys) |
| Der Proxy reicht `X-Forwarded-For` unverändert durch | Die ganze Kopfzeile stammt vom Client. Ein Angreifer bekommt pro Anfrage eine neue „Adresse“, die Bremse greift nicht |
| Mehrere Proxys hintereinander, aber nicht alle in `trusted_proxies` | Als Client gilt der erste Proxy, der nicht eingetragen ist, vom Server aus gesehen. Alle Benutzer teilen sich dessen Adresse und bremsen sich gegenseitig aus |
| Benutzer hinter dem Proxy einer Firma, der `X-Forwarded-For` selbst mitschickt | Unkritisch. Es zählt die öffentliche Adresse der Firma, wie bei jedem Anschluss, den sich viele teilen |
| Eine Firewall davor ersetzt die Absenderadresse (Quell-NAT) | Alle Anfragen aus dem Internet zählen auf die Adresse der Firewall, mit denselben Folgen wie ohne `trusted_proxies`. Die Einstellung hilft hier nicht, und die Setup-Warnungen melden es nicht |
| In `trusted_proxies` steht eine Adresse, die nicht ausschließlich der Proxy belegt | Wer von dort aus Anfragen stellt, bestimmt seine Adresse über die Kopfzeile selbst, mit derselben Folge |
| Anwendungsserver direkt aus dem Netz erreichbar | Anfragen umgehen den Proxy. Die Client-Adresse bleibt echt, weil `REMOTE_ADDR` dann nicht in `trusted_proxies` steht. `X-Forwarded-Proto` und `X-Forwarded-Host` wertet der Server aber ohne diesen Abgleich aus: Das Protokoll erzeugter Links ist von außen setzbar, der Hostname auf jeden Namen aus `trusted_domains` |

Daraus folgen zwei Pflichten für die Inbetriebnahme:

1. `trusted_proxies` auf die **tatsächlichen** Adressen der Proxys setzen. Keine
   Bereiche „auf Verdacht“, kein `0.0.0.0/0` (das ohnehin nicht ausgewertet
   würde). Jede dort eingetragene Adresse darf die Client-Adresse frei
   behaupten. Stehen mehrere Proxys hintereinander, gehört jeder von ihnen in
   die Liste.
2. Den Anwendungsserver (PHP-FPM oder den HTTP-Server hinter dem Proxy) nie direkt
   erreichbar machen: Bindung an `127.0.0.1` oder eine Firewallregel, die nur
   den Proxy durchlässt.

Ist die App „Brute-Force-Schutz“ (`brute_force_protection`) installiert und
aktiv, überlässt ihr die eingebaute Bremse die Regeln für Anmeldung und
Link-Passwörter. Die übrigen Wege schützt weiter die eingebaute
Bremse. Auch die App zählt nach der Client-Adresse, an der Bedeutung von
`trusted_proxies` ändert sich also nichts.

## Werte setzen

```bash
sudo -u www-data php8.4 occ config:system:set trusted_proxies 0 --value 10.0.0.5
sudo -u www-data php8.4 occ config:system:set overwriteprotocol --value https
sudo -u www-data php8.4 occ config:system:set overwrite.cli.url \
  --value https://cloud.example.com
```

Der zweite Positionsparameter (`0`) ist der Index im Array. `config:system:set`
nimmt mehrere Namensteile entgegen und baut daraus verschachtelte Werte. Ein
zweiter Proxy bekommt entsprechend den Index `1`.

Gleichwertig direkt in `config/config.php`:

```php
'trusted_proxies' => ['10.0.0.5'],
'forwarded_for_headers' => ['HTTP_X_FORWARDED_FOR'],
'overwriteprotocol' => 'https',
'overwrite.cli.url' => 'https://cloud.example.com',
```

## Mehrere Proxys hintereinander {#mehrere-proxys}

Steht vor dem Reverse-Proxy ein weiterer Proxy, zum Beispiel ein Loadbalancer,
ein CDN oder ein zweiter Webserver, kommt beim Anwendungsserver eine Kette an.
Jeder Proxy hängt die Adresse seiner Gegenstelle an `X-Forwarded-For` an:

```text
Client 203.0.113.7  →  Loadbalancer 198.51.100.10  →  Proxy 10.0.0.5  →  Anwendungsserver

X-Forwarded-For: 203.0.113.7, 198.51.100.10
REMOTE_ADDR:     10.0.0.5
```

Der Server liest die Liste von rechts und hört bei der ersten Adresse auf, die
nicht in `trusted_proxies` steht. Deshalb gehören **alle** Proxys der Kette in
die Liste, nicht nur der letzte:

```php
'trusted_proxies' => ['10.0.0.5', '198.51.100.10'],
```

| In `trusted_proxies` | Ermittelte Adresse |
| --- | --- |
| `10.0.0.5` und `198.51.100.10` | `203.0.113.7`, der Client |
| nur `10.0.0.5` | `198.51.100.10`, der Loadbalancer. Alle Benutzer teilen sich diese Adresse: Die Bremse zählt sie gemeinsam, und jede Protokollzeile nennt dieselbe Adresse |

**Bis 11.1.4 wertete der Server den linken Eintrag aus. Dort genügte es, den
letzten Proxy einzutragen.** Ist Ihre Instanz so eingerichtet, tragen Sie die
übrigen Proxys nach. Sonst gilt nach dem Update die zweite Zeile der Tabelle.

!!! warning "Bis 11.1.4: die Kopfzeile im äußersten Proxy setzen"
    Bis 11.1.4 zählt der linke Eintrag. Hängt der äußerste Proxy nur an, stammt
    dieser Eintrag vom Client. Weder die Bremse gegen Passwort-Raten noch
    IP-Regeln der Datei-Firewall sind dann verlässlich. Setzen Sie die Kopfzeile
    dort auf die Adresse der Gegenstelle, in nginx mit `$remote_addr` statt
    `$proxy_add_x_forwarded_for`.

Für die Kette gilt:

- Der **äußerste** Proxy darf `X-Forwarded-For` setzen oder ergänzen. Setzen
  verwirft, was der Client mitgeschickt hat. Nötig ist das nicht, weil nur
  zählt, was ein eingetragener Proxy angehängt hat.
- Jeder **weitere** Proxy muss ergänzen, also die Liste weiterreichen und die
  Adresse seiner Gegenstelle anhängen. Setzt er die Kopfzeile neu, steht darin
  nur noch der Proxy vor ihm, und die Adresse des Clients ist verloren.
- Ein Eintrag, der keine IP-Adresse ist, etwa `unknown`, beendet die Suche in
  dieser Kopfzeile. Was links davon steht, liest der Server nicht. Als Client gilt
  dann der äußerste eingetragene Proxy rechts davon. Einen Port hinter der Adresse
  (`203.0.113.7:4711`, `[2001:db8::7]:4711`) trennt der Server ab.

Nennt der Betreiber eines vorgelagerten Dienstes, etwa eines CDN, nur
Netzbereiche, lassen sich dessen Adressen nicht eintragen. Dann ermittelt Ihr
letzter eigener Proxy die Client-Adresse und setzt `X-Forwarded-For` auf genau
diesen einen Wert. In nginx übernimmt das das Modul `ngx_http_realip_module`:

```nginx
# Netzbereiche des vorgelagerten Dienstes (Beispielwert)
set_real_ip_from  198.51.100.0/24;
real_ip_header    X-Forwarded-For;
real_ip_recursive on;

location / {
    proxy_pass http://127.0.0.1:8080;

    # $remote_addr ist jetzt die Adresse des Clients
    proxy_set_header X-Forwarded-For $remote_addr;
}
```

In `trusted_proxies` steht in diesem Fall nur dieser nginx.

## Die overwrite-Schlüssel

| Schlüssel | Wirkung | Beispiel |
| --- | --- | --- |
| `overwriteprotocol` | Ersetzt das erkannte Protokoll bei der URL-Erzeugung. Gültig sind nur `http` und `https` | `'https'` |
| `overwritehost` | Ersetzt den Hostnamen, bei Bedarf mit Port. Gilt im Code ausdrücklich als vertrauenswürdig und wird nicht gegen `trusted_domains` geprüft | `'cloud.example.com:8443'` |
| `overwritewebroot` | Unterpfad, unter dem die Instanz von außen erreichbar ist | `'/cloud'` |
| `overwritecondaddr` | Regulärer Ausdruck auf `REMOTE_ADDR`; begrenzt im ausgelieferten Code nur `overwriteprotocol` | `'^10\.0\.0\.5$'` |
| `overwrite.cli.url` | Basis-URL für Aufrufe ohne Request, also Cron und `occ` | `'https://cloud.example.com'` |

Zum Protokoll: Ist `overwriteprotocol` leer, wertet `getServerProtocol()` die
Kopfzeile `X-Forwarded-Proto` aus, und zwar **ohne** Abgleich mit
`trusted_proxies`. Dasselbe gilt für `X-Forwarded-Host` in
`getInsecureServerHost()`. Beide Kopfzeilen muss der Proxy deshalb selbst
setzen und dabei einen vom Client mitgeschickten Wert überschreiben.

Zum Host: Ohne `overwritehost` prüft der Server den Namen aus
`X-Forwarded-Host` bzw. `Host` gegen `trusted_domains`. Passt er nicht,
verwendet der Server den ersten Eintrag aus `trusted_domains`. Links zeigen
dann auf einen anderen Hostnamen, als der Benutzer aufgerufen hat.

Zu `overwritecondaddr` drei Punkte, die in der Praxis Zeit kosten:

- Geprüft wird `REMOTE_ADDR`, also die Adresse des **Proxys**, nicht die des
  Clients. Dort gehört die Proxy-Adresse hinein.
- Der Server setzt den Ausdruck ungeschützt zwischen zwei Schrägstriche. Punkte
  maskieren, Anker verwenden, keine Schrägstriche im Muster.
- `config/config.sample.php` schreibt, die Bedingung gelte für
  `overwritewebroot`, `overwriteprotocol` und `overwritehost`. Im Code trifft
  das nur auf `overwriteprotocol` zu: `isOverwriteCondition()` wird für Host,
  Webroot und Request-URI ohne Typangabe aufgerufen, und die letzte Bedingung
  `$type !== 'protocol'` macht das Ergebnis dann unabhängig vom Ausdruck immer
  wahr. Wer `overwritehost` per Adresse begrenzen will, erreicht das mit diesem
  Schlüssel nicht.

## nginx als TLS-Terminator

Die Kopfzeilen werden hier mit `proxy_set_header` gesetzt und überschreiben
damit alles, was der Client mitgeschickt hat. `X-Forwarded-For` steht auf
`$remote_addr`: Die Kopfzeile enthält dann genau einen Eintrag, die Adresse der
Gegenstelle. `$proxy_add_x_forwarded_for` hängt diese Adresse stattdessen an den
mitgeschickten Wert an. Das ist seit 11.1.5 ebenso sicher, weil der rechte Eintrag
zählt, und nötig, sobald vor diesem nginx ein weiterer Proxy steht (siehe
[Mehrere Proxys hintereinander](#mehrere-proxys)).

```nginx
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;
    server_name cloud.example.com;

    ssl_certificate     /etc/letsencrypt/live/cloud.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/cloud.example.com/privkey.pem;

    # nginx liest keine .htaccess; HSTS gehört deshalb hierher. Die Instanz
    # setzt den Header bei HTTPS selbst, er soll aber nur einmal ankommen.
    proxy_hide_header Strict-Transport-Security;
    add_header Strict-Transport-Security "max-age=15552000" always;

    # WebDAV-Umleitungen, siehe Abschnitt ".well-known"
    location ^~ /.well-known/carddav { return 301 /remote.php/dav/; }
    location ^~ /.well-known/caldav  { return 301 /remote.php/dav/; }

    # Grenzen für große Uploads
    client_max_body_size 0;
    client_body_timeout  300s;

    location / {
        proxy_pass http://127.0.0.1:8080;

        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-Host  $host;

        proxy_http_version 1.1;
        proxy_request_buffering off;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
```

Liefert nginx die Instanz selbst über PHP-FPM aus, gelten dieselben Punkte für
den FastCGI-Block. Dort muss zusätzlich die `Authorization`-Kopfzeile bei PHP
ankommen: `lib/base.php` baut `PHP_AUTH_USER` und `PHP_AUTH_PW` aus
`HTTP_AUTHORIZATION` bzw. `REDIRECT_HTTP_AUTHORIZATION` nach. Ohne diese
Kopfzeile scheitert jede Basic-Auth-Anmeldung von WebDAV-Clients. Den
HSTS-Header aus PHP blendet `fastcgi_hide_header` aus, weil ihn der
`server`-Block bereits für alle Antworten setzt.

```nginx
location ~ \.php(?:$|/) {
    fastcgi_pass unix:/run/php/php8.4-fpm.sock;
    include fastcgi_params;
    fastcgi_param HTTP_AUTHORIZATION $http_authorization;
    fastcgi_hide_header Strict-Transport-Security;
    fastcgi_read_timeout 3600s;
}
```

## Apache als TLS-Terminator

`RequestHeader unset X-Forwarded-For` entfernt zuerst einen vom Client
mitgeschickten Wert. mod_proxy trägt danach die tatsächliche Adresse der
Gegenstelle als einzigen Eintrag ein. Steht vor Apache ein weiterer Proxy,
entfällt diese Zeile: mod_proxy hängt die Adresse dann an die vorhandene Liste
an.

```apache
<VirtualHost *:443>
    ServerName cloud.example.com

    SSLEngine on
    SSLCertificateFile    /etc/letsencrypt/live/cloud.example.com/fullchain.pem
    SSLCertificateKeyFile /etc/letsencrypt/live/cloud.example.com/privkey.pem

    # HSTS der Instanz durch den eigenen ersetzen, damit er nur einmal ankommt
    Header      unset Strict-Transport-Security
    Header always set Strict-Transport-Security "max-age=15552000"

    RequestHeader unset X-Forwarded-For
    RequestHeader set   X-Forwarded-Proto "https"
    RequestHeader set   X-Forwarded-Host  "cloud.example.com"
    ProxyPreserveHost On

    RedirectMatch 301 ^/\.well-known/carddav /remote.php/dav/
    RedirectMatch 301 ^/\.well-known/caldav  /remote.php/dav/

    TimeOut      3600
    ProxyTimeout 3600
    LimitRequestBody 0

    ProxyPass        / http://127.0.0.1:8080/
    ProxyPassReverse / http://127.0.0.1:8080/
</VirtualHost>
```

Terminiert Apache das TLS und führt owncloud.online selbst aus, ist kein
Reverse-Proxy im Spiel. `mod_ssl` setzt dann die Umgebungsvariable
`HTTPS`, und die mitgelieferte `.htaccess` setzt den HSTS-Header selbst
(`env=HTTPS`). Setzen Sie HSTS in diesem Fall nicht zusätzlich im VirtualHost,
sonst steht der Header je nach Konfiguration doppelt in der Antwort.
Voraussetzung bleibt `AllowOverride All` für das Verzeichnis, sonst wirken
weder die Umleitungen noch die Sicherheits-Kopfzeilen aus der `.htaccess`.

## Zeitgrenzen für große Uploads

Große Dateien laden die Clients in Teilstücken nach
`/remote.php/dav/uploads/…` hoch und schließen den Vorgang mit einem `MOVE` ab.
Erst dieses `MOVE` setzt die Teile auf dem Server zusammen
(`apps/dav/lib/Upload/AssemblyStream.php`) und schreibt die Datei an ihren
Zielort. Der Abschluss ist damit eine einzelne, lange Anfrage ohne
Datenverkehr. Genau dieses Muster brechen Proxys nach ihrer Standard-Zeitgrenze
ab. Der Client meldet dann einen Fehler, obwohl alle Teile bereits übertragen
sind.

Die Weboberfläche schließt große Uploads asynchron ab: Der Server
antwortet sofort mit `202` und setzt die Datei danach zusammen. Sync-Clients
nutzen diesen Weg nur, wenn `dav.enable.async` eingeschaltet ist (Vorgabe:
`false`). Für sie bleibt der abschließende `MOVE` eine lange Anfrage, und die
Zeitgrenzen in der folgenden Tabelle müssen dazu passen.

| Ebene | Stellschraube |
| --- | --- |
| nginx (Proxy) | `client_max_body_size`, `client_body_timeout`, `proxy_read_timeout`, `proxy_send_timeout`, `proxy_request_buffering off` |
| nginx (FastCGI) | `fastcgi_read_timeout` |
| Apache | `TimeOut`, `ProxyTimeout`, `LimitRequestBody` |
| PHP-FPM | `request_terminate_timeout` im Pool |
| PHP | `upload_max_filesize`, `post_max_size`, `memory_limit`, `max_execution_time`, `max_input_time` |

Ein Stolperstein: Die mitgelieferte `.htaccess` enthält zwar
`php_value upload_max_filesize 513M` und `php_value post_max_size 513M`, aber
nur innerhalb von `<IfModule mod_php5.c>` und `<IfModule mod_php7.c>`. Unter
PHP-FPM, der für owncloud.online empfohlenen Betriebsart, greifen diese Zeilen
nie. Dort setzt die mitgelieferte `.user.ini` 513 MB. Höhere Werte gehören in
die `php.ini` oder die Pool-Konfiguration, denn die `.user.ini` wird bei jedem
Update mit dem Programmverzeichnis ersetzt.

## .well-known-Umleitungen

Kalender- und Kontakte-Clients suchen den DAV-Endpunkt über
`/.well-known/caldav` und `/.well-known/carddav`. Die mitgelieferte `.htaccess`
leitet beide dauerhaft auf den DAV-Endpunkt um:

```apache
RewriteRule ^\.well-known/carddav /remote.php/dav/ [R=301,L]
RewriteRule ^\.well-known/caldav  /remote.php/dav/ [R=301,L]
```

`/remote.php/dav` ist in `remote.php` fest verdrahtet, ebenso `webdav`,
`caldav`, `carddav` und `files`. Die Umleitungen zeigen also auf einen
Endpunkt, den keine App-Registrierung erst herstellen muss.

Zwei Punkte dazu:

- nginx liest keine `.htaccess`. Ohne die beiden `location`-Blöcke aus dem
  nginx-Beispiel fehlen die Umleitungen.
- Die `.htaccess` sperrt Pfade, die mit einem Punkt beginnen, per 404.
  Ausgenommen sind ausdrücklich `/.well-known/acme-challenge/` und
  `/.well-known/pki-validation/`. Wer die Zertifikatsausstellung über einen
  eigenen Pfad abwickelt, muss ihn selbst freigeben.

Die Weboberfläche prüft beide Umleitungen nach: **Einstellungen →
Administration → Allgemein** sendet ein `PROPFIND` auf
`/.well-known/caldav/` und `/.well-known/carddav/` und erwartet den Status 207.
Andernfalls erscheint der Hinweis „Ihr Webserver ist nicht richtig
konfiguriert, um … aufzulösen“. Stellen Sie die Umleitung bewusst nicht bereit,
lässt sich die Prüfung abschalten:

```bash
sudo -u www-data php8.4 occ config:system:set \
  check_for_working_wellknown_setup --type boolean --value false
```

## Prüfen

```bash
sudo -u www-data php8.4 occ config:system:get trusted_proxies
sudo -u www-data php8.4 occ config:system:get overwriteprotocol
sudo -u www-data php8.4 occ config:list system
sudo -u www-data php8.4 occ status
```

Ob die Umleitungen greifen, zeigt ein einzelner Aufruf:

```bash
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' \
  https://cloud.example.com/.well-known/caldav/
```

Erwartet wird `301` mit dem Ziel `/remote.php/dav/`.

Welche Adresse tatsächlich ankommt, verrät das Protokoll. Nach einer
fehlgeschlagenen Anmeldung steht sie im Feld `remoteAddr` und in der Meldung
selbst: `Login failed: '<konto>' (Remote IP: '<adresse>')`, siehe
[Serverprotokoll und Fehlermeldungen](logging.md). Erscheint dort die
Proxy-Adresse statt der Client-Adresse, stimmt `trusted_proxies` nicht. Bei
mehreren Proxys zeigt die Adresse, welcher fehlt: Steht dort ein vorgelagerter
Proxy, gehört er in die Liste.

Die Setup-Warnungen unter **Einstellungen → Administration → Allgemein** melden
zwei dieser Fehler von selbst und nennen die fehlende Adresse: `X-Forwarded-For`
kommt an, wird aber nicht ausgewertet, oder zwischen einem Client mit
öffentlicher Adresse und dem Server fehlt ein interner Proxy in der Liste. Öffnen Sie die Seite dafür über die
Adresse, die auch die Benutzer verwenden. Fehlt ein vorgelagerter Proxy mit
öffentlicher Adresse, etwa ein CDN, meldet die Seite das nicht; dann hilft nur der
Blick ins Protokoll.

## Fehlersuche

| Symptom | Ursache | Abhilfe |
| --- | --- | --- |
| Alle Protokollzeilen zeigen dieselbe Adresse in `remoteAddr` | `trusted_proxies` fehlt oder enthält nicht die Adresse, mit der der Proxy den Server anspricht | Adresse aus `REMOTE_ADDR` ermitteln und exakt eintragen |
| Alle Protokollzeilen zeigen die Adresse eines vorgelagerten Proxys, etwa des Loadbalancers | Dieser Proxy fehlt in `trusted_proxies`; der Server liest die Liste von rechts und hört bei ihm auf | Alle Proxys der Kette eintragen, siehe [Mehrere Proxys hintereinander](#mehrere-proxys) |
| Alle Protokollzeilen zeigen die Adresse der Firewall, obwohl alle Proxys eingetragen sind | Die Firewall ersetzt beim Weiterleiten die Absenderadresse (Quell-NAT). Die echte Adresse kommt nirgends an | Das für die eingehende Weiterleitung abschalten. Die Antworten müssen dann weiter über die Firewall laufen (Standard-Gateway), sonst kommen keine Verbindungen zustande |
| `trusted_proxies` ist gesetzt, wirkt aber nicht | Eintrag in CIDR-Notation; Netzbereiche löst der Server nicht auf | Jede Proxy-Adresse einzeln eintragen |
| Setup-Warnung „Anfragen erreichen diesen Server über einen Proxy mit der Adresse …“ | Der Proxy schickt `X-Forwarded-For`, seine Adresse fehlt aber in `trusted_proxies` | Ist es Ihr eigener Proxy, die genannte Adresse eintragen. Ist es der Proxy einer Firma, hinter der Sie selbst sitzen, nichts eintragen |
| Setup-Warnung „Die Kopfzeilen des Reverse Proxy sind falsch eingerichtet …“ | Die ermittelte Client-Adresse steht selbst in `trusted_proxies`: Der Proxy setzt kein `X-Forwarded-For`, `forwarded_for_headers` nennt eine Variable, die nicht ankommt, oder Sie rufen die Seite vom Proxy aus auf | Kopfzeile im Proxy setzen, `forwarded_for_headers` prüfen |
| Normale Benutzer bremsen sich gegenseitig aus | Die Bremse zählt auf die Proxy-Adresse statt auf den Client | `trusted_proxies` korrigieren |
| Erzeugte Links und Weiterleitungen beginnen mit `http://`, der Browser blockiert Inhalte | `overwriteprotocol` fehlt, der Proxy setzt kein `X-Forwarded-Proto` | `overwriteprotocol` auf `https` setzen |
| „Sie greifen auf den Server über eine nicht vertrauenswürdige Domain zu.“ | Der Proxy reicht `Host` bzw. `X-Forwarded-Host` nicht durch, oder der Name fehlt in `trusted_domains` | Kopfzeile setzen und den Namen in `trusted_domains` aufnehmen |
| Links zeigen auf einen anderen Hostnamen als den aufgerufenen | Host nicht in `trusted_domains`; der Server fällt auf den ersten Eintrag zurück | Hostnamen ergänzen oder `overwritehost` setzen |
| Bei Installation in einem Unterpfad fehlen Teile der Oberfläche | `overwritewebroot` nicht gesetzt | `overwritewebroot` auf den externen Pfad setzen |
| `overwritecondaddr` begrenzt `overwritehost` nicht | Der Code wertet die Bedingung nur für `overwriteprotocol` aus | Auf die Begrenzung verzichten oder die Unterscheidung im Proxy treffen |
| Setup-Warnung zu `/.well-known/caldav/` | nginx liest die `.htaccess` nicht, die Umleitungen fehlen | `location`-Blöcke ergänzen |
| WebDAV- oder Desktop-Client erhält 401 trotz richtiger Zugangsdaten | Die `Authorization`-Kopfzeile erreicht PHP nicht | Kopfzeile durchreichen, bei FastCGI `HTTP_AUTHORIZATION` setzen |
| Großer Upload bricht kurz vor dem Ende mit 504 ab | Das abschließende `MOVE` setzt die Teile zusammen und überschreitet die Zeitgrenze des Proxys | `proxy_read_timeout` bzw. `ProxyTimeout` und `request_terminate_timeout` erhöhen |
| Upload bricht bei fester Größe ab | Grenze im Proxy oder in PHP; die `php_value`-Zeilen der `.htaccess` gelten nur unter mod_php 5 und 7 | `client_max_body_size` bzw. `LimitRequestBody` sowie `php.ini` prüfen |
| Cron erzeugt Links mit falschem Host | `overwrite.cli.url` fehlt; ohne Request gibt es keine Kopfzeilen | `overwrite.cli.url` auf die externe Basis-URL setzen |

Weiterführend: [Sicherheit und Setup-Warnungen](security-hardening.md),
[Konfiguration (config.php)](config-reference.md) und
[Serverprotokoll und Fehlermeldungen](logging.md).
