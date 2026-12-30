# Brute-Force-Schutz

Die App sperrt die Anmeldung vorübergehend, wenn von einer IP-Adresse zu viele
Fehlversuche für ein Konto kommen. Ein Angriff, der Passwörter durchprobiert,
läuft damit nach wenigen Versuchen ins Leere. Dasselbe gilt für Passwörter
öffentlicher Links.

!!! note "Verfügbarkeit"
    Öffentlich im Marktplatz, ohne API-Schlüssel. App-ID
    `brute_force_protection`, Version 2.0.1. Name im Markt:
    „Brute-Force Protection“.

## Voraussetzungen

| Bereich | Anforderung |
| --- | --- |
| owncloud.online | 11.1 oder neuer |
| PHP | 8.4 |
| Cron | Ein täglicher Hintergrund-Job räumt alte Einträge auf. Ohne Cron wächst die Tabelle der Fehlversuche. |
| Reverse-Proxy | Steht die Instanz hinter einem Proxy, muss `trusted_proxies` in `config/config.php` stimmen, siehe [Reverse-Proxy und TLS](../../administration/reverse-proxy.md). |

## Installation

In der Weboberfläche: in der Seitenleiste unter **Menü** den **Markt** öffnen,
nach „Brute-Force Protection“ suchen und **Installieren** klicken.

Auf der Kommandozeile:

```bash
sudo -u www-data php8.4 occ market:install brute_force_protection
```

`market:install` lädt die App, installiert sie und schaltet sie ein. Ist die App
schon vorhanden und nur abgeschaltet, genügt:

```bash
sudo -u www-data php8.4 occ app:enable brute_force_protection
```

Für Server ohne Internetzugang siehe [Apps verwalten](../../administration/apps-market.md).

## Wie die Sperre wirkt

Die App zählt fehlgeschlagene Anmeldungen je Kombination aus Anmeldename und
IP-Adresse. Groß- und Kleinschreibung des Anmeldenamens spielen dabei keine
Rolle. Erreicht die Zahl der Fehlversuche innerhalb des Zeitfensters den
eingestellten Wert, lehnt owncloud.online weitere Anmeldungen dieser Kombination
ab. Die Anmeldeseite meldet die Sperre und nennt die verbleibende Wartezeit.
Über WebDAV antwortet der Server ab owncloud.online 11.1.5 mit HTTP 429 und der
Kopfzeile `Retry-After`.

- Die Sperre endet nach der Sperrdauer, gerechnet ab dem letzten Fehlversuch.
  Versuche während der Sperre zählen nicht und verlängern sie nicht.
- Eine erfolgreiche Anmeldung setzt den Zähler für diese Kombination zurück.
- Andere Konten und andere IP-Adressen sind nicht betroffen.
- Bei öffentlichen Links zählt die App falsche Link-Passwörter je Link und
  IP-Adresse, mit denselben drei Werten.

Ist die App eingeschaltet, übernimmt sie die Bremse für die Anmeldung und für
Link-Passwörter vollständig. Die im Kern eingebaute Bremse zählt auf diesen
beiden Wegen nicht mehr mit. Wird die App abgeschaltet, greift wieder der Kern.

## Einrichtung

**Einstellungen → Administration → Sicherheit**, Abschnitt
**Brute-Force-Schutz**. Alle drei Werte müssen ganze Zahlen größer als 0 sein.
**Einstellungen speichern** oder die Eingabetaste übernimmt sie. Ungültige
Eingaben markiert die Seite am Feld. Steht in der Datenbank ein ungültiger Wert
(0, negativ oder keine Zahl), gilt die Vorgabe.

| Beschriftung | Schlüssel | Vorgabe | Bedeutung |
| --- | --- | --- | --- |
| „Fehlversuche innerhalb wie vieler Sekunden zählen?“ | `brute_force_protection_time_threshold` | 60 | Zeitfenster in Sekunden, in dem Fehlversuche gezählt werden |
| „Sperre nach wie vielen gescheiterten Versuchen?“ | `brute_force_protection_fail_tolerance` | 3 | Zahl der Fehlversuche im Zeitfenster, ab der gesperrt wird |
| „Für wie viele Sekunden sperren?“ | `brute_force_protection_ban_period` | 300 | Dauer der Sperre in Sekunden |

Dieselben Werte auf der Kommandozeile, hier 5 Fehlversuche in 120 Sekunden und
15 Minuten Sperre:

```bash
sudo -u www-data php8.4 occ config:app:set brute_force_protection brute_force_protection_fail_tolerance --value=5
sudo -u www-data php8.4 occ config:app:set brute_force_protection brute_force_protection_time_threshold --value=120
sudo -u www-data php8.4 occ config:app:set brute_force_protection brute_force_protection_ban_period --value=900
```

Eigene `occ`-Befehle hat die App nicht.

Die Karte nennt außerdem die Adresse, von der der Server Ihre Anfrage kommen
sieht. Ist das nicht Ihre eigene, ersetzt sie ein Proxy oder eine Firewall. Was
dann zu tun ist, steht im nächsten Abschnitt.

## Grenzen und Hinweise

- **Hinter einem Reverse-Proxy** sieht owncloud.online ohne korrektes
  `trusted_proxies` jede Anfrage mit der Adresse des Proxys. Eine Sperre trifft
  dann alle, die dasselbe Konto oder denselben Link benutzen: Drei falsche
  Kennwörter eines Fremden sperren auch den Inhaber des Kontos aus. Das ist die
  häufigste Fehlkonfiguration.
- **Hinter einer Firewall, die Absenderadressen ersetzt** (Quell-NAT), passiert
  dasselbe, und `trusted_proxies` hilft nicht: Die echte Adresse kommt gar nicht
  erst an. Das lässt sich nur in der Firewall beheben, siehe
  [Reverse-Proxy und TLS](../../administration/reverse-proxy.md).
- **Anmeldung mit der E-Mail-Adresse:** Bis owncloud.online 11.1.4 zählt sie als
  Fehlversuch, auch wenn das Kennwort stimmt. Ein Programm, das sich mit jeder
  Anfrage neu anmeldet, sperrt sich damit selbst aus. Bis zum Update auf 11.1.5
  hilft der Benutzername.
- **Gezählt wird nur je Konto und Adresse:** Wer von einer Adresse aus viele
  Konten mit je wenigen Passwörtern durchprobiert, bleibt unter der Grenze. Die
  Bremse im Kern zählt zusätzlich je Adresse über alle Konten und je Subnetz.
  Für Anmeldung und Link-Passwörter tritt sie zurück, solange die App
  eingeschaltet ist, siehe
  [Sicherheit und Setup-Warnungen](../../administration/security-hardening.md).
- **Keine vorzeitige Freigabe:** Es gibt keinen Befehl, der eine Sperre
  aufhebt. Sie endet nach der eingestellten Sperrdauer.
- **Link-Besucher:** Eine kleine Zahl erlaubter Fehlversuche trifft auch
  Besucher öffentlicher Links, die sich beim Link-Passwort vertippen.
- **Umzug von einer älteren Instanz:** Enthält die Datenbank noch die Werte der
  Vorgänger-App `security`, übernimmt die App sie beim ersten Einschalten. Eigene
  Werte überschreibt sie nie. Die Übernahme steht im Serverprotokoll.
- Die App ersetzt keine starken Passwörter. Sie ergänzt die
  [Passwortrichtlinie](password_policy.md) und die
  [Zwei-Faktor-Anmeldung](twofactor_totp.md). Falsche Codes der
  Zwei-Faktor-Anmeldung zählt sie nicht.
- Die App lässt sich nicht nur für einzelne Gruppen einschalten; sie wirkt immer
  für die ganze Instanz.

## Fehlersuche

| Symptom | Ursache | Abhilfe |
| --- | --- | --- |
| Ein Konto oder Link ist auch für Personen gesperrt, die sich nicht vertippt haben | Alle Anfragen kommen mit derselben Adresse an; die Karte in den Einstellungen zeigt sie. | `trusted_proxies` auf die Adresse des Proxys setzen; bei einer Firewall siehe oben |
| Ein Konto wird immer wieder gesperrt | Ein Gerät oder Programm meldet sich weiter mit dem alten Kennwort an. | Kennwort dort ändern; das Serverprotokoll nennt Zeit und Adresse |
| Ein Konto wird trotz richtigen Kennworts gesperrt | Anmeldung mit der E-Mail-Adresse bis owncloud.online 11.1.4 | mit dem Benutzernamen anmelden oder auf 11.1.5 aktualisieren |
| Ein Angriff wird nicht gesperrt, die Adresse wechselt bei jedem Versuch | Der Proxy reicht eine vom Client mitgeschickte `X-Forwarded-For`-Kopfzeile unverändert durch. Bis owncloud.online 11.1.4 reicht es auch, wenn er seine Adresse nur anhängt. | Im Proxy die Kopfzeile setzen (nginx: `$remote_addr` statt `$proxy_add_x_forwarded_for`), siehe [Reverse-Proxy und TLS](../../administration/reverse-proxy.md) |
| Tabellen `oc_bfp_failed_logins` und `oc_bfp_link_accesses` werden immer größer | Der tägliche Aufräum-Job läuft nicht. | Cron prüfen, siehe [Hintergrund-Jobs (Cron)](../../administration/background-jobs.md) |
| Speichern meldet „Eingaben müssen positive ganzzahlige Werte sein“ | Ein Feld ist leer oder enthält keine Zahl größer als 0. | ganze Zahlen größer als 0 eintragen |
