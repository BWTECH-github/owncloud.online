# OpenID Connect

Die App meldet Personen über einen externen Identitätsanbieter an, der OpenID
Connect spricht, zum Beispiel Keycloak, AD FS oder Microsoft Entra ID.
Passwörter, Mehr-Faktor-Regeln und Kontosperren verwaltet dann der Anbieter;
owncloud.online prüft nur dessen Token. Desktop- und Mobil-Clients können sich
ebenfalls über den Anbieter anmelden.

!!! note "Verfügbarkeit"
    Öffentlich im Marketplace, ohne API-Schlüssel. App-ID `openidconnect`,
    Version 3.1.2. Name im Markt: „OpenID Connect“.

## Voraussetzungen

| Bereich | Anforderung |
| --- | --- |
| owncloud.online | 11.1 oder neuer |
| PHP | 8.4 |
| Speicher-Cache | Redis, Memcached oder APCu, eingetragen als `memcache.distributed`. Ohne ihn meldet die Verwaltungsseite die fehlende Voraussetzung und speichert nichts; die Weboberfläche bleibt erreichbar. |
| Identitätsanbieter | stellt unter `/.well-known/openid-configuration` ein Discovery-Dokument bereit und kennt owncloud.online als Client mit Client-ID und Secret |

Richten Sie den Speicher-Cache ein, bevor Sie die App konfigurieren, siehe
[Sicherheit und Setup-Warnungen](../../administration/security-hardening.md).

## Installation

In der Weboberfläche: in der Seitenleiste unter **Menü** den **Markt** öffnen, nach
„OpenID Connect“ suchen und **Installieren** klicken.

Auf der Kommandozeile:

```bash
sudo -u www-data php8.4 occ market:install openidconnect
```

`market:install` lädt die App, installiert sie und schaltet sie ein. Ist die App
schon vorhanden und nur abgeschaltet, genügt:

```bash
sudo -u www-data php8.4 occ app:enable openidconnect
```

## Beim Identitätsanbieter eintragen

Legen Sie beim Anbieter einen Client für owncloud.online an und tragen Sie diese
Adressen ein (`cloud.example.com` durch die eigene Adresse ersetzen):

| Zweck | Adresse |
| --- | --- |
| Rückleit-Adresse (Redirect URI) | `https://cloud.example.com/index.php/apps/openidconnect/redirect` |
| Abmeldung durch den Anbieter (Front-Channel-Logout) | `https://cloud.example.com/index.php/apps/openidconnect/logout` |

## Einrichtung

Die Werte lassen sich auf zwei Wegen pflegen: im Formular unter
**Einstellungen → Administration → OpenID Connect** oder in
`config/config.php`. Pflichtfelder tragen ein `*`. Gespeicherte Secrets zeigt
das Formular nicht an; ein leeres Feld behält den gespeicherten Wert.

Gespeicherte Formularwerte landen in der App-Konfiguration und haben Vorrang vor
`config/config.php`. Oben im Formular zeigt **Herkunft der Konfiguration**,
welche Quelle gilt: `appconfig` (Formular), `system` (`config.php`) oder
`empty`. **Systemkonfiguration verwenden** löscht die Formularwerte, danach gilt
wieder `config/config.php`.

### Wichtige Felder

| Feld | Schlüssel in `config.php` | Bedeutung |
| --- | --- | --- |
| Adresse des Anbieters | `provider-url` | Adresse des Anbieters (Issuer) |
| Client-ID | `client-id` | Kennung, unter der owncloud.online beim Anbieter eingetragen ist |
| Client-Geheimnis | `client-secret` | das zugehörige Secret |
| Scopes | `scopes` | angefragte Scopes, Vorgabe `openid profile email` |
| Beschriftung des Anmeldeknopfs | `loginButtonName` | Text des Knopfs auf der Anmeldeseite |
| Konto zuordnen über | `mode` | **Benutzer-ID** (`userid`, Vorgabe): Der Claim wird mit der Benutzerkennung verglichen. **E-Mail-Adresse** (`email`): Die Suche läuft über die E-Mail-Adresse. |
| Claim für die Suche | `search-attribute` | Claim, der das Konto bestimmt, etwa `preferred_username` oder `email`; Vorgabe `email` |
| Erlaubte Benutzer-Backends | `allowed-user-backends` | Nur Konten dieser Benutzer-Backends dürfen sich anmelden. Ohne Eintrag dürfen alle; in `config.php` den Schlüssel dann weglassen, ein leeres Array sperrt alle. |
| Anmeldeseite automatisch zum Anbieter weiterleiten | `autoRedirectOnLoginPage` | Die Anmeldeseite leitet sofort zum Anbieter weiter. |
| Fehlende Konten bei der ersten Anmeldung anlegen | `auto-provision` → `enabled` | Unbekannte Personen bekommen bei der ersten Anmeldung ein Konto. |
| Gruppen | `auto-provision` → `groups` | Gruppen für neu angelegte Konten |
| Claim für das Profilbild | `auto-provision` → `picture-claim` | Claim mit der Adresse des Profilbilds, etwa `picture`. Die App lädt das Bild beim automatischen Anlegen eines Kontos, höchstens 5 MB. Scheitert das, entsteht das Konto ohne Bild. |
| E-Mail-Adresse und Anzeigenamen bei jeder Anmeldung aktualisieren | `auto-provision` → `update` → `enabled` | übernimmt E-Mail-Adresse und Anzeigenamen bei jeder Anmeldung |

Mit den Vorgaben vergleicht die App den Claim `email` mit der Benutzerkennung.
Das passt nur, wenn die Benutzerkennungen E-Mail-Adressen sind. Sonst stellen
Sie **Konto zuordnen über** auf **E-Mail-Adresse** oder wählen einen anderen
Claim.

**Claim zum Anlegen** und **Erforderlicher Wert zum Anlegen** (`provisioning-claim`,
`provisioning-attribute`) wirken zusammen als Filter: Ein Konto entsteht nur,
wenn der genannte Claim das Attribut enthält.

### Beispiel für config.php

```php
'openid-connect' => [
    'provider-url' => 'https://idp.example.com',
    'client-id' => 'owncloud-online',
    'client-secret' => '…',
    'loginButtonName' => 'Anmeldung mit dem Firmenkonto',
    'mode' => 'userid',
    'search-attribute' => 'preferred_username',
    'auto-provision' => [
        'enabled' => true,
        'groups' => ['oidc-users'],
        'email-claim' => 'email',
        'display-name-claim' => 'name',
        'update' => ['enabled' => true],
    ],
],
```

### Gruppen vom Anbieter

Auf Wunsch folgen Gruppen bei jeder Anmeldung den Werten eines Claims, etwa den
App-Rollen einer App-Registrierung in Microsoft Entra ID. Einstellen lässt sich
das im Formular unter **Gruppen vom Anbieter** oder in `config/config.php`:

```php
'openid-connect' => [
    // …
    'group-sync' => [
        'claim' => 'roles',
        'map' => [
            'Lehrkraft' => 'Lehrkräfte',
            'Verwaltung' => 'Verwaltung',
        ],
    ],
],
```

- Verwaltet werden nur die Gruppen aus `map`: Ein passender Wert nimmt das Konto
  auf, ein fehlender entfernt es. Andere Gruppen bleiben unberührt, angelegt
  wird keine.
- Im Formular steht jede Zuordnung als Zeile „Wert = Gruppe“. Getrennt wird am
  letzten „ = “ mit Leerzeichen, fehlt es, am letzten „=“. So bleiben
  Gruppennamen mit „=“ wie „Klasse=5a“ und Werte mit „=“ wie
  `CN=Lehrer,OU=Schule` erhalten. Zeilen, die Sie nicht ändern, behalten beim
  Speichern ihre Zuordnung.
- Fehlt der Claim bei der Anmeldung im Browser, gilt das als „keine Rolle“.
  Scheitert der Abgleich, wird die Anmeldung abgewiesen.
- Nehmen Sie nur Werte, die allein Administratoren des Anbieters vergeben, etwa
  App-Rollen. Anzeigenamen von Gruppen, die Anwender selbst anlegen können,
  eignen sich nicht.

### Anbieter im eigenen Netz

Anfragen an den Anbieter prüfen das TLS-Zertifikat immer. Die frühere Option
`insecure` hat keine Wirkung mehr. Eine eigene Zertifizierungsstelle importieren
Sie mit `occ security:certificates:import <datei>`.

Mit `'openid-connect.restrict-outbound' => true,` in `config/config.php`
erreichen Anfragen an den Anbieter nur öffentliche Adressen, auch das Laden des
Profilbilds. Die Verbindung geht dabei nur an die geprüften Adressen. Einzelne
Hosts oder Netze im eigenen Rechenzentrum erlauben Sie dann mit
`'openid-connect.outbound-allow' => ['idp.intern.example', '10.20.0.0/16'],`.
Ohne diese Einstellung ist die Begrenzung aus, ein Anbieter im eigenen Netz
funktioniert also.

### Kommandozeile

Eigene `occ`-Befehle hat die App nicht. Die Kernbefehle genügen:

```bash
# Formularwerte ansehen
sudo -u www-data php8.4 occ config:app:get openidconnect openid-connect

# Formularwerte verwerfen; danach gilt wieder config.php
sudo -u www-data php8.4 occ config:app:delete openidconnect openid-connect

# den Block in config.php prüfen
sudo -u www-data php8.4 occ config:list system
```

### Desktop-Client

Der Desktop-Client fragt beim Einrichten eines Kontos
`/.well-known/openid-configuration` auf dem Server ab. Bekommt er keine Antwort,
meldet er sich stillschweigend über die App [OAuth2](oauth2.md) an statt über den
Anbieter. Der Webserver muss die Adresse deshalb auf
`/index.php/apps/openidconnect/config` umleiten. Die Regeln für Apache und nginx
stehen unter
[Anmeldung über OAuth2 und OpenID Connect](../../administration/single-sign-on.md).

## Nutzung

Auf der Anmeldeseite erscheint unter der Anmeldemaske ein Knopf mit dem
eingestellten Text. Ein Klick führt zum Anbieter; nach der Anmeldung dort ist man
in owncloud.online angemeldet und landet wieder auf der Seite, die man öffnen
wollte, etwa einem Dateilink. Mit **Anmeldeseite automatisch zum Anbieter
weiterleiten** geht es ohne Knopf direkt zum Anbieter. Abmelden in owncloud.online beendet auch die
Sitzung beim Anbieter, sofern dieser einen Abmelde-Endpunkt
(`end_session_endpoint`) anbietet.

## Grenzen und Hinweise

- **Lokale Anmeldung bei automatischer Weiterleitung:** Mit
  **Anmeldeseite automatisch zum Anbieter weiterleiten** führt die Anmeldeseite
  sofort zum Anbieter. Die Anmeldung mit Passwort bleibt über
  `https://cloud.example.com/index.php/login?direct=1` erreichbar, auch wenn
  der Anbieter ausfällt. Dorthin führt auch **Zurück zur Anmeldung** auf der
  Fehlerseite der App. Ganz abschalten lässt sich die Weiterleitung auf der
  Kommandozeile: `occ config:app:delete openidconnect openid-connect` verwirft
  die Formularwerte. Steht die Weiterleitung in `config/config.php`, entfernen
  Sie dort `autoRedirectOnLoginPage`.
- **Verschlüsselung:** Die Anmeldung über den Anbieter liefert kein
  Kontopasswort. Mit der [Verschlüsselung](../../administration/encryption.md)
  funktioniert deshalb nur der Hauptschlüssel.
- **Token anderer Clients:** Zugriffstoken müssen für diese Instanz ausgestellt
  sein (Prüfung `token-aud-check`, standardmäßig an). Token, die derselbe
  Anbieter für einen anderen Client ausgestellt hat, lehnt owncloud.online ab.
- **Mehrere Server-Knoten:** Damit eine Abmeldung durch den Anbieter überall
  wirkt, müssen alle Knoten denselben verteilten Cache nutzen.
- **Zusammen mit OAuth2:** Beide Apps können gleichzeitig aktiv sein. Lokale
  OAuth2-Clients und Anmeldung über den Anbieter laufen dann nebeneinander.

## Fehlersuche

| Symptom | Ursache | Abhilfe |
| --- | --- | --- |
| Die Verwaltungsseite meldet „OpenID Connect braucht einen verteilten Zwischenspeicher (memcache.distributed in config.php). …“ und speichert nicht | Kein `memcache.distributed` eingerichtet; bis dahin bleibt die Anmeldung über OpenID Connect aus | Redis, Memcached oder APCu als `memcache.distributed` eintragen |
| „Configuration issue in openidconnect app“ bei der Anmeldung | Konfiguration fehlt oder ist ungültig | `occ config:app:get openidconnect openid-connect` und `occ config:list system` prüfen |
| Seite „Die Anmeldung beim Identitätsanbieter ist gescheitert.“, im Protokoll „OpenID Connect provider request failed: …“ | Anbieter nicht erreichbar, Fehlerstatus oder kein brauchbares Discovery-Dokument. Anfragen an den Anbieter brechen nach 60 Sekunden ab. | DNS, Firewall, Proxy und TLS vom Server aus prüfen, etwa `curl https://idp.example.com/.well-known/openid-configuration` |
| Seite „Die Anmeldung beim Identitätsanbieter ist gescheitert.“, im Protokoll „Token cannot be verified“ | Signaturprüfung fehlgeschlagen: Uhrzeit, falscher Issuer oder Schlüssel des Anbieters nicht erreichbar | Zeitabgleich und Erreichbarkeit der `jwks_uri` des Anbieters prüfen |
| Seite „Die Anmeldung mit deinem externen Konto hat nicht geklappt.“, im Protokoll „OpenID::login: no account matches the identity and auto provisioning is off“ | Kein Konto passt zum Claim, und **Fehlende Konten bei der ersten Anmeldung anlegen** ist aus. | **Konto zuordnen über** und **Claim für die Suche** prüfen oder Konten automatisch anlegen lassen |
| Dieselbe Seite, im Protokoll „OpenID::login: several accounts match the identity“ | `mode` steht auf `email`, mehrere Konten haben dieselbe Adresse. | auf `userid` wechseln oder Konten bereinigen |
| Dieselbe Seite, im Protokoll „OpenID::login: the account belongs to a user backend that is not in allowed-user-backends (…)“ | `allowed-user-backends` schließt das Backend des Kontos aus; in Klammern steht das Backend. | Backend ergänzen oder die Einschränkung entfernen |
| Dieselbe Seite, im Protokoll „OpenID::login: the configured claim is missing in the user info (…)“ | Der Anbieter liefert den Claim aus **Claim für die Suche** nicht; in Klammern steht der Claim. | Claim beim Anbieter freigeben oder einen anderen Claim wählen |
| Änderungen an `config.php` wirken nicht | Formularwerte haben Vorrang. | **Systemkonfiguration verwenden** oder `occ config:app:delete openidconnect openid-connect` |
| Endlosschleife zwischen Anmeldeseite und Anbieter | automatische Weiterleitung, der Anbieter schickt ohne Sitzung zurück | über `/index.php/login?direct=1` mit Passwort anmelden und die Weiterleitung zum Testen abschalten |
| Desktop-Client meldet sich lokal an | `/.well-known/openid-configuration` liefert 404. | Umleitung im Webserver einrichten |

Ausführliche Meldungen der App stehen im Serverprotokoll, siehe
[Serverprotokoll und Fehlermeldungen](../../administration/logging.md).
