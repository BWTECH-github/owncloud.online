# Benutzerdefinierte Gruppen

!!! note "Öffentlich im Marktplatz"
    Die App steht ohne API-Schlüssel im Marktplatz. App-ID: `customgroups`. Diese Seite beschreibt Version 1.0.14.

Mit dieser App legen Anwender selbst Gruppen an, etwa für ein Projekt oder ein Team, und
teilen Dateien mit allen Mitgliedern auf einmal. Die Gruppen dienen nur dem Teilen, nicht
der Rechtevergabe. Administratoren müssen dafür keine zentralen Gruppen pflegen.

## Voraussetzungen

| Komponente | Anforderung |
| --- | --- |
| owncloud.online | 11.1 oder neuer |
| PHP | 8.4 |

Weitere Dienste braucht die App nicht. Hinweise auf neue Mitgliedschaften erscheinen,
wenn die App `notifications` eingeschaltet ist.

## Installation

In der Seitenleiste unter **Menü** den **Markt** öffnen, die App „Custom Groups“ aufrufen
und installieren. Im Markt trägt sie ihren englischen Namen. Auf der Kommandozeile:

```bash
sudo -u www-data php8.4 occ market:install customgroups
```

Der Befehl lädt das Paket und schaltet die App ein. Eine vorhandene, abgeschaltete App
schalten Sie mit `sudo -u www-data php8.4 occ app:enable customgroups` ein.

## Einrichtung

Zwei Schalter liegen unter *Einstellungen → Administration → Teilen* im Abschnitt
„Benutzerdefinierte Gruppen“:

| Kästchen | Schlüssel | Vorgabe | Wirkung |
| --- | --- | --- | --- |
| „Nur Gruppen-Administratoren sind berechtigt benutzerdefinierte Gruppen zu erstellen“ | `only_subadmin_can_create` | aus | Nur Administratoren und Gruppen-Administratoren legen Gruppen an |
| „Das Erstellen von mehreren Gruppen mit dem selben Namen erlauben“ | `allow_duplicate_names` | aus | Mehrere Gruppen dürfen denselben Namen tragen, auch den einer Gruppe aus der Benutzerverwaltung oder LDAP |

```bash
sudo -u www-data php8.4 occ config:app:set customgroups only_subadmin_can_create --value true
sudo -u www-data php8.4 occ config:app:set customgroups allow_duplicate_names --value true
```

Ist `allow_duplicate_names` aus, darf eine neue oder umbenannte Gruppe nicht so heißen
wie eine andere Gruppe, weder wie eine benutzerdefinierte noch wie eine Gruppe aus der
Benutzerverwaltung oder LDAP. Beim Vergleich zählen Groß- und Kleinschreibung, Art und
Anzahl der Leerzeichen, unsichtbare Zeichen und Unicode-Varianten wie Vollbreite nicht.
Gleich aussehende Buchstaben anderer Schriften, etwa ein kyrillisches „а“ statt „a“,
erkennt die Prüfung nicht. Vorhandene Gruppen bleiben, wie sie sind.

Ist unter *Einstellungen → Administration → Teilen* „Benutzer auf das Teilen mit
Benutzern in ihren Gruppen beschränken“ eingeschaltet, nimmt jede Person nur Konten auf,
mit denen sie mindestens eine Gruppe teilt.

Zwei weitere Einstellungen stehen in `config/config.php`:

| Schlüssel | Wirkung |
| --- | --- |
| `customgroups.disallowed-groups` | Mitglieder dieser Gruppen sehen die Karte „Benutzerdefinierte Gruppen“ nicht und legen keine Gruppen an, auch nicht per WebDAV |
| `customgroups.disallow-admin-access-all` | Mit `true` sehen Administratoren nur Gruppen, in denen sie Mitglied sind, und ändern nur die, deren Gruppenbesitzer sie sind |

```php
'customgroups.disallowed-groups' => ['extern'],
'customgroups.disallow-admin-access-all' => true,
```

## Nutzung

Die eigenen Gruppen verwalten Anwender unter *Einstellungen → Persönlich → Teilen* auf
der Karte „Benutzerdefinierte Gruppen“.

1. Einen Namen in „Gruppenname“ eingeben und „Gruppe erstellen“ wählen. Der Name ist 2
   bis 64 Zeichen lang, beginnt und endet nicht mit Leerraum oder einem unsichtbaren
   Zeichen und enthält keine Steuerzeichen und keine Zeichen, die die Leserichtung
   umschalten. Leerzeichen am Anfang und Ende entfernt die Seite vor dem Speichern selbst.
2. Die Gruppe anklicken. Rechts öffnet sich die Mitgliederliste. Im Feld „Benutzer zu
   dieser Gruppe hinzufügen“ Konten suchen und aufnehmen. Aufgenommen wird nur, wen Sie
   in der Vorschlagsliste auswählen; die Eingabetaste übernimmt nur passende Treffer.
   Suchen kann nur, wer Mitglieder aufnehmen darf, und die Liste zeigt höchstens 200
   Treffer.
3. Beim Teilen erscheint die Gruppe im Freigabedialog wie jede andere Gruppe.

Wer eine Gruppe anlegt, ist ihr Gruppenbesitzer. Es gibt zwei Rollen:

| Rolle | Darf |
| --- | --- |
| „Mitglied“ | mit der Gruppe teilen, die Mitgliederliste sehen, die Gruppe verlassen |
| „Gruppenbesitzer“ | zusätzlich Mitglieder aufnehmen und entfernen, die Gruppe umbenennen und löschen, Rollen ändern |

Jede Gruppe braucht mindestens einen Gruppenbesitzer. Der letzte kann die Gruppe nicht
verlassen und seine Rolle nicht abgeben. Eine Gruppe sehen nur ihre Mitglieder.
Administratoren sehen und ändern alle Gruppen, solange
`customgroups.disallow-admin-access-all` nicht gesetzt ist.

### Mitglieder als CSV

In der Mitgliederliste speichert „Als CSV exportieren“ die Mitglieder in eine Datei,
„Als CSV importieren“ nimmt Mitglieder aus einer Datei auf. Jede Zeile enthält
Benutzerkennung und Rolle, getrennt durch ein Komma. Die Rolle ist `member` für Mitglieder
und `admin` für Gruppenbesitzer:

```text
alice,admin
bob,member
```

Wer schon Mitglied ist, wird beim Import übersprungen. Konten, die sich nicht aufnehmen
ließen, nennt die App unter „Die folgenden Benutzer wurden nicht importiert“. Enthält die
Datei keine gültige Zeile, meldet die App einen Fehler.

## Grenzen und Hinweise

* Benutzerdefinierte Gruppen gelten nur für das Teilen. Sie erscheinen deshalb nicht in
  `occ group:list` und `occ user:list-groups`, obwohl es echte Gruppen sind. Ihre
  Kennungen beginnen mit `customgroup_`.
* Länge und Zeichen eines Gruppennamens prüft der Server auch beim Umbenennen und über
  WebDAV (`remote.php/dav/customgroups/`). Einen unzulässigen Namen lehnt er dort mit dem
  Status 422 ab.
* Auch Gastkonten der App [Guests](guests.md) lassen sich aufnehmen. Die Liste zeigt sie
  als „Benutzer (Gast)“. Selbst Gruppen anlegen können Gäste nicht.
* Wird das Konto des letzten Mitglieds gelöscht, verschwindet die Gruppe und mit ihr alle
  Freigaben an sie.
* Mitglieder erhalten eine Benachrichtigung, wenn jemand sie aufnimmt, entfernt oder ihre
  Rolle ändert.
