# Sicherheit und Setup-Warnungen

Gelbe Setup-Warnungen dürfen bei Kundeninstallationen nicht ignoriert werden. Sie zeigen fehlende Produktionskonfiguration an.

## HTTPS

Produktivsysteme müssen über HTTPS laufen.

```bash
certbot --apache -d cloud.example.com
```

Danach setzen:

```bash
sudo -u www-data php8.4 occ config:system:set overwrite.cli.url --value https://cloud.example.com
```

## System-Cron

```bash
crontab -u www-data -e
```

Eintrag:

```cron
*/15 * * * * php8.4 -f /var/www/owncloud.online/cron.php
```

In owncloud.online:

```bash
sudo -u www-data php8.4 occ background:cron
```

## Memory Cache

APCu:

```bash
apt install -y php8.4-apcu
systemctl reload php8.4-fpm
```

`config/config.php`:

```php
'memcache.local' => '\\OC\\Memcache\\APCu',
```

Ohne gesetztes `memcache.local` fällt die Cache-Factory auf `NullCache` zurück
(`lib/private/Memcache/Factory.php`) – die fork-eigenen APCu-Optimierungen
(L10N-Cache, App-Info-Cache) bleiben dann wirkungslos, jede Sprachdatei und jede
`info.xml` wird pro Request neu geparst. Damit auch `occ` und `cron.php` nicht
cachelos laufen, muss APCu in der **CLI**-`php.ini` aktiv sein:

```ini
apc.enable_cli=1
```

## Transactional File Locking

Für Produktionssysteme Redis verwenden:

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
],
```

## Datenbank

SQLite ist nur für lokale Tests geeignet. Kundeninstallationen müssen MariaDB oder MySQL nutzen.

## Integritätsprüfung

Nach Updates:

```bash
sudo -u www-data php8.4 occ integrity:check-core
sudo -u www-data php8.4 occ integrity:check-app market
```

> **Achtung:** `integrity:check-core` ist für den Kanal `bwtech` **deaktiviert**
> (`lib/private/IntegrityCheck/Checker.php`, `$notSignedChannels`) und meldet
> daher **immer** Erfolg – der Core-Build ist nicht signiert. Der Befehl taugt
> auf diesem Kanal **nicht** als Update-Kontrolle. Verlassen Sie sich stattdessen
> auf die SHA256SUMS/SBOM-Artefakte des Releases; `integrity:check-app` für
> einzelne (signierte) Apps bleibt aussagekräftig.


Wenn lokale Branding-Dateien bewusst geändert wurden, muss die Abweichung dokumentiert und im Release-Prozess berücksichtigt werden.

## Versionsinformationen verbergen

`status.php` liefert unauthentifiziert die exakte Version/Edition aus (mit
`Access-Control-Allow-Origin: *`) – zusammen mit dem detaillierten CHANGELOG
ideal zum Fingerprinting ungepatchter Instanzen. Für Kundeninstanzen empfehlen:

```php
'version.hide' => true,
```

Danach lässt `status.php` `version`/`versionstring`/`edition` weg. Trade-off:
Monitoring, das die Version aus `status.php` parst, sieht sie dann nicht mehr.

## Update-Prüfung

Der Update-Checker fragt standardmäßig `updates.owncloud.com` mit dem Kanal
`bwtech` ab — ein Erbe aus der Herkunft des Codes. Der Dienst dort kennt weder
diesen Kanal noch unsere Versionen –
Betreiber erhalten so **nie** Update-Hinweise, senden aber Instanz-Metadaten an
einen Fremdserver. Daher entweder einen eigenen Endpoint hinterlegen
(`'updater.server.url' => '…'`) oder die Prüfung abschalten:

```php
'updatechecker' => false,
```

## HSTS (Strict-Transport-Security)

Die ausgelieferte `.htaccess` setzt HSTS **nur**, wenn Apache selbst TLS
terminiert (`env=HTTPS`, von `mod_ssl` gesetzt):

```apache
Header always set Strict-Transport-Security "max-age=15552000; includeSubDomains" env=HTTPS
```

**Seit 04.09.2026 setzt PHP den Header selbst** – in jeder Antwort, die durch
`base.php` läuft, und **nur** wenn die Anfrage über HTTPS kommt
(`OC_Response::addSecurityHeaders`). Hinter einem TLS-terminierenden Proxy
hängt das an `trusted_proxies` und `overwriteprotocol`; stimmen die, ist nichts
weiter zu tun.

**nginx / Reverse-Proxy:** Die `.htaccess` wird von nginx ignoriert. Den Header
dort **nur dann** zusätzlich setzen, wenn PHP das HTTPS nicht erkennen kann –
`add_header` hängt an, es entstünde sonst ein Doppel-Header (statische Dateien
laufen ohnehin am PHP vorbei und brauchen ihn):

```nginx
add_header Strict-Transport-Security "max-age=15552000; includeSubDomains" always;
```

Nachmessen, ob er genau einmal kommt:

```bash
curl -sD - -o /dev/null https://<host>/index.php/login | grep -ci '^strict-transport-security:'
```

Vor dem Setzen sicherstellen, dass **alle** Subdomains dauerhaft HTTPS können
(HSTS ist für `max-age` bindend). Optional `preload` erst nach Test ergänzen.

## Reverse-Proxy: trusted_proxies

Hinter einem Reverse-Proxy sieht der Server als Absender jeder Anfrage den
Proxy. Die echte Client-Adresse steht dann in `X-Forwarded-For` — und dieser
Header wird **nur** für Adressen ausgewertet, die als `trusted_proxies`
eingetragen sind:

```php
'trusted_proxies' => ['10.0.0.5'],
'overwriteprotocol' => 'https',
```

Das ist sicherheitsrelevant, weil mehrere Schutzmechanismen die Client-IP als
Schlüssel benutzen — allen voran die Bremse gegen Passwort-Raten bei Anmeldung,
Freigabe-Passwörtern und am MCP-Endpunkt. Sie zählt Fehlversuche pro
(IP, Konto).

| Konstellation | Folge |
| --- | --- |
| `trusted_proxies` korrekt gesetzt | Zählung trifft die echte Client-IP — Schutz wirkt |
| `trusted_proxies` **nicht** gesetzt | Alle Anfragen zählen auf die Proxy-IP — legitime Nutzer bremsen sich gegenseitig aus |
| App-Server **direkt** aus dem Netz erreichbar | Ein Angreifer setzt `X-Forwarded-For` selbst und bekommt pro Anfrage eine neue „IP" — die Bremse greift nie |

Deshalb gehören beide Punkte in die Inbetriebnahme:

1. `trusted_proxies` auf die **tatsächlichen** Proxy-Adressen setzen (keine
   Netzbereiche „auf Verdacht", keine `0.0.0.0/0`).
2. Den PHP-FPM-/App-Server **niemals** direkt exponieren — er darf nur über den
   Reverse-Proxy erreichbar sein (Firewall oder Bind an `127.0.0.1`).

Prüfen, welche Adresse tatsächlich ankommt: Nach einer fehlgeschlagenen
Anmeldung steht sie im Protokoll (`remoteAddr`), siehe
[Serverprotokoll und Fehlermeldungen](logging.md). Erscheint dort die Proxy-IP
statt der Client-IP, ist `trusted_proxies` falsch.

## Sitzungs-Cookie: Secure, SameSite, use_strict_mode

Die Anwendung setzt selbst (`lib/private/Session/Internal.php`):

| Attribut | Wert | Bedingung |
| --- | --- | --- |
| `HttpOnly` | an | immer |
| `path` | Webroot | immer |
| `SameSite` | `Lax` | immer |
| `Secure` | an | **nur** wenn die Anfrage über HTTPS kommt |
| `use_strict_mode` | `1` | immer |

`Secure` ist bewusst an HTTPS gekoppelt: Ein `Secure`-Cookie über HTTP wird vom
Browser verworfen — eine reine HTTP-Aufstellung (Testinstanz, Erstinstallation
vor dem TLS-Abschluss) könnte sich dann nicht mehr anmelden. Hinter einem
TLS-terminierenden Proxy erkennt der Server HTTPS nur, wenn `trusted_proxies`
und `overwriteprotocol` stimmen — siehe oben.

`SameSite=Lax` statt `Strict`, weil `Strict` jede Rückkehr aus einer Mail oder
von einem fremden Verweis abmeldet.

Wer die Werte zusätzlich in der `php.ini` festschreiben will (Gürtel und
Hosenträger, und wirksam auch für alles, was an der Anwendung vorbei läuft):

```ini
; /etc/php/8.4/fpm/php.ini
session.cookie_httponly = 1
session.cookie_samesite = Lax
session.use_strict_mode = 1
; nur auf einer Aufstellung, die ausschliesslich HTTPS spricht:
session.cookie_secure = 1
```

```bash
sudo systemctl reload php8.4-fpm
# Nachmessen:
curl -sD - -o /dev/null https://<host>/index.php/login | grep -i '^set-cookie:'
```

**Falle:** `session.use_strict_mode = 1` verlangt einen Sitzungsspeicher, der
`validateId` beherrscht. Der Vorgabespeicher (`files`) und aktuelle Redis-
Erweiterungen tun das; ein selbstgebauter Speicher unter Umständen nicht. Nach
dem Umstellen einmal an- und abmelden und prüfen, dass die Sitzung hält.

## Schutzkopfzeilen für statische Dateien (nginx)

PHP setzt die Schutzkopfzeilen für jede Antwort, die durch `base.php` läuft
(`OC_Response::addSecurityHeaders`) — Content-Security-Policy, `nosniff`,
`X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS bei HTTPS.
Statische Dateien liefert nginx aber **am PHP vorbei**; dort greift keine
davon. Die ausgelieferte `.htaccess` deckt den Apache-Fall ab, nginx braucht
einen eigenen Block:

Die dynamischen Antworten brauchen hier **nichts** – PHP setzt sie bereits.
`add_header` hängt an statt zu ersetzen, ein `server`-weiter Block erzeugte
also Doppel-Kopfzeilen. Deshalb steht alles im `location`-Block:

```nginx
server_tokens off;   # verraet sonst "nginx/1.18.0 (Ubuntu)"

location ~* \.(css|js|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot|map|json)$ {
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()" always;
    add_header Cache-Control "max-age=15778463, immutable" always;
}

# gehoert mit in die Sperrliste - liefert sonst die Werkzeugdatei aus
location = /package.json { deny all; }
```

**Falle:** In nginx ersetzt ein `add_header` in einem `location`-Block **alle**
geerbten `add_header` des `server`-Blocks — und gegenüber PHP hängt er an,
statt zu ersetzen. Beides zusammen heißt: Schutzkopfzeilen für dynamische
Antworten gehören ausschließlich ins PHP, die für statische Dateien
ausschließlich in diesen `location`-Block.

Nachmessen:

```bash
curl -sD - -o /dev/null https://<host>/core/css/styles.min.css \
  | grep -iE '^(x-content-type-options|x-frame-options|referrer-policy):'
```

## Dateirechte der Auslieferung

Der Code-Baum darf für den Webserver-Benutzer **nur lesbar** sein — sonst kann
jeder lokale Benutzer (und jede Lücke, die Schreibzugriff verschafft) Code
austauschen. Auf der Testaufstellung war der Baum `drwxrwxrwx`; das ist kein
tragfähiger Zustand für den Livegang.

```bash
# <code> = Installationsverzeichnis, <daten> = Datenverzeichnis
sudo chown -R root:www-data <code>
sudo find <code> -type d -exec chmod 0750 {} \;
sudo find <code> -type f -exec chmod 0640 {} \;

# Verzeichnisse, in die der Server schreiben koennen muss:
sudo chown -R www-data:www-data <code>/apps <code>/config
sudo chmod 0750 <code>/config
sudo chmod 0640 <code>/config/config.php

sudo chown -R www-data:www-data <daten>
sudo chmod 0770 <daten>

# Nachmessen:
sudo -u www-data test -w <code>/lib/base.php && echo "SCHREIBBAR - falsch" || echo "nur lesbar - richtig"
```

## Ausgelieferten vendor-Baum gegen den Lock erneuern

`composer.lock` und der ausgelieferte `lib/composer` dürfen nicht
auseinanderlaufen. Zuletzt gemessen: `rhukster/dom-sanitizer` lag als 1.0.11
im Auslieferungspfad, während der Lock 1.0.14 fordert — drei Freigaben
Rückstand am einzigen Filter, der SVG-Vorschauen säubert
(`lib/private/Preview/SVG.php`).

```bash
composer install --no-dev --optimize-autoloader
# Abgleich Lock gegen Auslieferung:
php -r '
$lock = json_decode(file_get_contents("composer.lock"), true)["packages"];
$inst = json_decode(file_get_contents("lib/composer/composer/installed.json"), true)["packages"];
$a = []; foreach ($lock as $p) { $a[$p["name"]] = $p["version"]; }
foreach ($inst as $p) {
    if (isset($a[$p["name"]]) && $a[$p["name"]] !== $p["version"]) {
        echo $p["name"], ": lock=", $a[$p["name"]], " ausgeliefert=", $p["version"], PHP_EOL;
    }
}
echo "Abgleich fertig.", PHP_EOL;'
```

Zusätzlich gehört die ImageMagick-Richtlinie des Wirts in die
Auslieferungsdoku: Ohne sie fällt die zweite Abschirmung der SVG-Vorschau weg.

```xml
<!-- /etc/ImageMagick-6/policy.xml -->
<policy domain="coder" rights="none" pattern="*"/>
<policy domain="coder" rights="read|write" pattern="{GIF,JPEG,PNG,WEBP}"/>
```
