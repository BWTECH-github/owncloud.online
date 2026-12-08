# Willkommensfenster

Die App zeigt jedem Konto nach der ersten Anmeldung ein Begrüßungsfenster auf
der Startseite. Es verlinkt den Desktop-Client, Google Play, den App Store und
die Dokumentation. Wer das Fenster schließt, sieht es nicht wieder, kann es aber
in den persönlichen Einstellungen erneut öffnen. Gastkonten bekommen es nicht zu
sehen.

!!! note "Verfügbarkeit"
    Öffentlich im Marketplace, ohne API-Schlüssel. App-ID `firstrunwizard`,
    Version 2.0.5. Name im Markt: „First run wizard“.

## Voraussetzungen

| Bereich | Anforderung |
| --- | --- |
| owncloud.online | 11.1 oder neuer |
| PHP | 8.4 oder neuer |

## Installation

In der Weboberfläche: in der Seitenleiste unter **Menü** den **Markt** öffnen,
nach „First run wizard“ suchen und **Installieren** klicken.

Auf der Kommandozeile:

```bash
sudo -u www-data php8.4 occ market:install firstrunwizard
```

Ist die App schon vorhanden und nur abgeschaltet:

```bash
sudo -u www-data php8.4 occ app:enable firstrunwizard
```

Nach dem Einschalten sehen auch bestehende Konten das Fenster, und zwar beim
nächsten Öffnen der Startseite. Die App merkt sich nur, wer es geschlossen hat.

## Was Anwender sehen

| Bereich im Fenster | Inhalt |
| --- | --- |
| **Lade die Apps zur Synchronisierung deiner Daten herunter** | Links zum Desktop-Client, zu Google Play und zum App Store |
| **Dokumentation** | führt in diese Dokumentation |

Das Fenster passt sich dem Browserfenster an, auch auf dem Telefon. Anwender
schließen es über das Kreuz oben rechts, mit Esc oder per Klick daneben.
Danach erscheint es nicht wieder. Erneut öffnen lässt es sich unter
**Einstellungen → Persönlich → Zusätzlich** mit
**Den Einrichtungsassistenten erneut anzeigen**.

## Einrichtung

Eine Einstellungsseite hat die App nicht. Die Ziele der drei App-Links legen
Sie in `config/config.php` fest. Dieselben Ziele gelten für die App-Links unter
**Einstellungen → Persönlich → Zusätzlich**.

| Schlüssel | Link |
| --- | --- |
| `customclient_desktop` | Desktop-Client |
| `customclient_android` | Google Play |
| `customclient_ios` | App Store |

```bash
sudo -u www-data php8.4 occ config:system:set customclient_desktop --value 'https://example.com/download/'
```

Ohne eigene Werte gelten die Vorgaben des Servers beziehungsweise der aktiven
Theme-App.

Das Fenster erneut zeigen oder unterdrücken:

```bash
# allen Konten, die es geschlossen haben, noch einmal zeigen
sudo -u www-data php8.4 occ firstrunwizard:reset-all

# einem Konto noch einmal zeigen
sudo -u www-data php8.4 occ user:setting <konto> firstrunwizard show --value 1

# einem Konto nie zeigen, etwa einem Dienstkonto
sudo -u www-data php8.4 occ user:setting <konto> firstrunwizard show --value 0
```

`firstrunwizard:reset-all` eignet sich etwa nach einer größeren Änderung der
Oberfläche, wenn alle das Fenster noch einmal sehen sollen. Der Befehl erfasst
auch Konten, denen Sie das Fenster mit `show` und `0` abgeschaltet haben.

## Grenzen und Hinweise

- Das Fenster erscheint nur in der Weboberfläche und nur auf der Startseite.
  Desktop-Client und Mobil-Apps zeigen es nicht.
- Die Texte kommen aus den Übersetzungen der App und folgen der Sprache des
  Kontos.
- Eigene Texte oder Links im Fenster setzen eine eigene Theme-App voraus, die
  die Vorlage `apps/firstrunwizard/templates/wizard.php` überschreibt. Ändern
  Sie die Vorlage nicht im Verzeichnis der App selbst; ein Update überschreibt
  sie. Weil immer nur eine Theme-App aktiv sein kann, geht das nicht zusammen
  mit dem [owncloud.online Theme](theme-owncloudonline.md).
