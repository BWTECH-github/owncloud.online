# Als Benutzer anmelden

Mit dieser App melden sich Administratoren, auf Wunsch auch
Gruppenadministratoren, vorübergehend als ein anderes Konto an. Sie sehen dann
genau, was dieses Konto sieht. Das hilft bei Support-Anfragen, bei denen die
Beschreibung allein nicht weiterführt.

!!! note "Verfügbarkeit"
    Öffentlich im Marketplace, ohne API-Schlüssel. App-ID `impersonate`,
    Version 1.0.2. Name im Markt: „Impersonate“.

## Voraussetzungen

| Bereich | Anforderung |
| --- | --- |
| owncloud.online | 11.1 oder neuer |
| PHP | 8.4 |

## Installation

In der Weboberfläche: in der Seitenleiste unter **Menü** den **Markt** öffnen,
nach „Impersonate“ suchen und **Installieren** klicken.

Auf der Kommandozeile:

```bash
sudo -u www-data php8.4 occ market:install impersonate
```

`market:install` lädt die App, installiert sie und schaltet sie ein. Ist die App
schon vorhanden und nur abgeschaltet, genügt:

```bash
sudo -u www-data php8.4 occ app:enable impersonate
```

## Einrichtung

**Einstellungen → Administration → Nutzer-Authentifizierung**, Abschnitt
**Als Benutzer anmelden**, Auswahl „Wer darf sich als anderer Benutzer
anmelden“. Die Auswahl wird sofort gespeichert; Fehler meldet die Seite.

| Auswahl | Wer darf andere Konten übernehmen |
| --- | --- |
| „Nur Administratoren“ | nur Administratoren (Vorgabe) |
| „Auch Gruppenadministratoren, für Mitglieder ihrer Gruppen“ | zusätzlich alle Gruppenadministratoren, jeweils für die Mitglieder ihrer Gruppen |
| „Auch Gruppenadministratoren ausgewählter Gruppen, für Mitglieder dieser Gruppen“ | zusätzlich Gruppenadministratoren der Gruppen, die Sie im Feld darunter auswählen |

Administratoren dürfen in jedem Fall alle Konten übernehmen.

## Nutzung

1. Die Benutzerverwaltung öffnen: Kontomenü unten in der Seitenleiste →
   **Benutzer**.
2. Im Menü **…** in der Zeile des Kontos **Als Benutzer anmelden** wählen. Der
   Eintrag steht nur dort, wo Sie das Konto übernehmen dürfen.
   owncloud.online zeigt danach die Startseite dieses Kontos.
3. Solange Sie als anderes Konto angemeldet sind, zeigt eine Leiste
   „Angemeldet als …“ an.
4. **Zurück zu meinem Konto** in dieser Leiste führt zurück in das eigene
   Konto, ohne neue Anmeldung.

Ein Konto lässt sich nur übernehmen, wenn es sich mindestens einmal selbst
angemeldet hat. Sonst erscheint „Anmelden als dieser Benutzer ist nicht möglich“.

## Grenzen und Hinweise

- **Weitreichendes Recht:** Wer ein Konto übernimmt, sieht dessen Dateien,
  Freigaben und Einstellungen und kann darin handeln. Aktionen erscheinen unter
  dem übernommenen Konto. Setzen Sie die Funktion sparsam ein und beschränken Sie
  sie, wo es geht.
- **Nachvollziehbarkeit:** Jede Übernahme und jede Rückkehr schreibt eine Zeile
  ins Serverprotokoll (App `impersonate`, Stufe Warnung): „User <wer>
  impersonated user <wen>“ und „User <wer> stopped impersonating user <wen>“.
  Beides erscheint auch mit der Standardstufe, siehe
  [Serverprotokoll und Fehlermeldungen](../../administration/logging.md). Mit
  dem [Audit Log](audit_log.md) steht der Wechsel zusätzlich im
  Audit-Protokoll.
- **Administratoren sind geschützt:** Gruppenadministratoren können keine Konten
  mit Administratorrechten übernehmen und keine anderen Gruppenadministratoren.
- **Keine Verschachtelung:** Aus einem übernommenen Konto heraus lässt sich kein
  weiteres übernehmen.
- Die App lässt sich nicht nur für einzelne Gruppen einschalten; einschränken
  lässt sie sich über die Auswahl oben.
- Wer Gruppenadministratoren sind, legen Sie unter
  [Benutzer und Gruppen](../../administration/users-groups.md) fest.
