# Benutzerhandbuch

Sie arbeiten mit owncloud.online im Browser, mit dem Desktop-Client oder über
mobile Apps. Die Hauptbereiche sind Dateien, Freigaben, Papierkorb, Versionen,
Favoriten und externe Speicher.

Diese Seiten beschreiben die Weboberfläche von owncloud.online 11.1. Die
Beschriftungen zeigen die Sprache *Deutsch (Persönlich)*. Haben Sie unter
*Einstellungen → Sprache und Region* die Sprache *Deutsch (Förmlich: Sie)*
gewählt, lauten einzelne Beschriftungen anders, etwa *Mit Ihnen geteilt* statt
*Mit dir geteilt* oder *Mit anderen geteilt* statt *Von dir geteilt*.

Was sich gegenüber der bisherigen Oberfläche geändert hat und wo Sie alles
finden, zeigt [Das neue Design](redesign.md).

## Anmeldung

![Anmeldeseite von owncloud.online mit den Feldern für Benutzername oder E-Mail und Passwort](../assets/screenshots/de/login.png)

1. Adresse Ihrer Instanz im Browser öffnen.
2. Unter *Benutzername oder E-Mail* Ihren Benutzernamen oder Ihre
   E-Mail-Adresse eintragen.
3. Unter *Passwort* Ihr Passwort eintragen und auf *Anmelden* klicken.
4. Ist für Ihr Konto die Zwei-Faktor-Anmeldung eingeschaltet, fragt die nächste
   Seite einen Code aus Ihrer Authenticator-App ab. Code eintragen und auf
   *Bestätigen* klicken.

War das Passwort falsch, bietet die Seite den Link *Falsches Passwort. Soll es
zurückgesetzt werden?* an, sofern Ihre Instanz das Zurücksetzen erlaubt. Nach
mehreren Fehlversuchen von Ihrer Verbindung aus hält owncloud.online die
Anmeldung kurz an: Die Seite zeigt *Anmeldung kurz angehalten* und die
Wartezeit. Setzen Sie das Passwort dann zurück, statt weiter zu raten.

Nach der Anmeldung öffnet sich in der Grundeinstellung die
[Startseite](#startseite). Ihre Administration kann eine andere Einstiegsseite
festlegen.

## Aufbau der Oberfläche {#oberflaeche}

Links steht die Seitenleiste. Rechts daneben liegt der Inhalt, darüber die
Kopfleiste mit dem Suchfeld.

| Element | Wofür |
| --- | --- |
| *Neu* | oben in der Seitenleiste: Dateien hochladen, Ordner und, je nach installierten Apps, weitere Dokumente anlegen. Siehe [Datei hochladen](files-sharing.md#datei-hochladen) |
| *Start* | die [Startseite](#startseite) |
| *Alle Dateien* bis *Gelöschte Dateien* | die Ansichten der [Dateien](#dateien) |
| *Menü* | klappt die übrigen Apps auf, etwa *Aktivität*, *Kalender* oder *Galerie*; Administratoren finden dort auch den *Markt*. Welche Apps erscheinen, hängt von Ihrer Instanz ab |
| *Speicher* | unten in der Seitenleiste: wie viel Ihres Speicherplatzes belegt ist |
| Ihr Name | ganz unten: das Kontomenü mit *Einstellungen* und *Abmelden*. Administratoren und Gruppenadministratoren finden dort außerdem *Benutzer* |
| Glocke | oben rechts: Ihre Benachrichtigungen, etwa zu Freigaben, die Sie annehmen müssen, oder zu neuen Ankündigungen. Die Glocke erscheint, wenn die App [Benachrichtigungen](../plugins/apps/notifications.md) installiert ist |

Auf schmalen Bildschirmen ist die Seitenleiste eingeklappt; das Menüsymbol oben
links öffnet sie. Unten steht dann eine Leiste mit *Start*, *Alle Dateien*,
*Mit dir geteilt* und *Gelöschte Dateien*, und *Neu* schwebt als Knopf über
dieser Leiste.

![Dateiliste auf einem schmalen Bildschirm: oben das Menüsymbol, unten die Leiste mit Start, Alle Dateien, Mit dir geteilt und Gelöschte Dateien, darüber der Knopf Neu](../assets/screenshots/de/mobile.png)

## Startseite {#startseite}

![Startseite mit den Kacheln unter Zuletzt verwendet, den Abschnitten Neu mit dir geteilt, Angeheftet und Meine Dateien, rechts die Aktivität](../assets/screenshots/de/start.png)

*Start* zeigt auf einer Seite, woran Sie zuletzt gearbeitet haben:

| Abschnitt | Inhalt |
| --- | --- |
| *Zuletzt verwendet* | Kacheln der Dateien, die Sie zuletzt geöffnet oder geändert haben. Über die Auswahl im Titel wechseln Sie zu *Zuletzt geändert*; dort zählen nur Änderungen. owncloud.online merkt sich die Wahl für Ihr Konto. Ein Klick auf eine Kachel öffnet die Datei |
| *Neu mit dir geteilt* | die jüngsten Freigaben an Sie. Ausstehende Freigaben nehmen Sie hier gleich mit *Freigabe annehmen* an; *Mit dir geteilt* führt zur ganzen Liste |
| *Angeheftet* | bis zu acht Ihrer Favoriten, also Dateien und Ordner mit Stern |
| *Meine Dateien* | die oberste Ebene Ihrer Dateien, Ordner zuerst, höchstens acht Einträge. *Alle Dateien* öffnet die vollständige Ansicht |
| *Aktivität* | rechts: was zuletzt mit Ihren Dateien geschah. *Alle Aktivitäten* öffnet die App Aktivität, wenn sie installiert ist |

Abschnitte ohne Inhalt entfallen. Ist ein festes Speicherkontingent zu
90 Prozent oder mehr belegt, steht oben ein Hinweis mit dem belegten Platz und
einem Verweis auf *Gelöschte Dateien*. Dateien, die Sie auf die Startseite
ziehen, lädt owncloud.online in den obersten Ordner hoch.

## Dateien {#dateien}

![Ansicht Alle Dateien mit Ordnern und Dateien, Größe und Änderungsdatum; geteilte Einträge tragen den Hinweis Geteilt, Favoriten einen Stern](../assets/screenshots/de/files-list.png)

Die Ansichten der Dateien stehen in der Seitenleiste:

| Ansicht | Inhalt |
| --- | --- |
| *Alle Dateien* | Ihre Ordner und Dateien |
| *Favoriten* | Dateien und Ordner, die Sie mit dem Stern markiert haben |
| *Mit dir geteilt* | Was andere mit Ihnen geteilt haben |
| *Von dir geteilt* | Was Sie mit anderen geteilt haben |
| *Per Link geteilt* | Ihre öffentlichen Links |
| *Tags* | Dateien, gefiltert nach Tags |
| *Externer Speicher* | Eingebundene Speicher, etwa Netzlaufwerke |
| *Gelöschte Dateien* | Der Papierkorb |

Hochladen, Ordner anlegen, die Detailleiste, die Bedienung mit der Tastatur und
das Zurückholen gelöschter Dateien beschreibt
[Dateien und Freigaben](files-sharing.md).

## Teilen

![Detailleiste mit dem Reiter Freigabe: Freigaben an Ben Weber und die Gruppe Team, bei Ben Weber sind Ablaufdatum und Rechte aufgeklappt, darunter die öffentlichen Links](../assets/screenshots/de/files-sharing-users.png)

Ein Klick auf das Teilen-Symbol in einer Zeile der Dateiliste öffnet rechts die
Detailleiste mit dem Reiter *Freigabe*. Dort gibt es untereinander zwei Wege:

* **Personen und Gruppen**: Namen in das Feld oben tippen, je nach Einrichtung
  beschriftet etwa mit *Freigabe für Benutzer, Gruppen oder Verbundbenutzer*,
  den Vorschlag übernehmen und die Rechte je Freigabe setzen, etwa *kann
  bearbeiten* und *kann teilen*.
* **Öffentliche Links**: für Empfänger ohne Konto. Ein Link lässt sich mit
  Passwort und Ablaufdatum versehen und auf reines Lesen oder auf Hochladen
  beschränken.

Bestehende Freigaben stehen in derselben Ansicht und lassen sich dort ändern
oder zurücknehmen. Die einzelnen Schritte stehen unter
[Freigabe erstellen](files-sharing.md#freigabe-erstellen) und
[Öffentlicher Link](files-sharing.md#oeffentlicher-link).

## Persönliche Einstellungen

![Persönliche Einstellungen, Profil: Profilbild, vollständiger Name, E-Mail-Adresse, Benutzername und Gruppen](../assets/screenshots/de/personal-general.png)

Ihre persönlichen Einstellungen öffnen Sie über Ihren Namen unten in der
Seitenleiste und *Einstellungen*. Links stehen unter *Persönlich* die Bereiche:

| Bereich | Inhalt |
| --- | --- |
| *Profil* | Profilbild, vollständiger Name, E-Mail-Adresse, Benutzername und Ihre Gruppen |
| *Sicherheit* | Passwort, Sitzungen, App-Passwörter und, wenn Ihre Instanz sie anbietet, die Zwei-Faktor-Anmeldung |
| *Teilen* | etwa, ob Freigaben an Sie ohne Rückfrage angenommen werden |
| *Speicher* | belegter Speicherplatz |
| *Sprache und Region* | Sprache und Zeitzone |
| *Zusätzlich* | Apps für Computer und Smartphone, die Version, das Kästchen *Versteckte Dateien anzeigen* und die WebDAV-Adresse |

Welche weiteren Bereiche erscheinen, etwa *Benachrichtigungen*, hängt von den
installierten Apps ab. An die E-Mail-Adresse schickt owncloud.online
Benachrichtigungen und den Link zum Zurücksetzen des Passworts. Je nach
Einrichtung Ihrer Instanz sind einzelne Felder gesperrt, etwa bei Konten aus
einem Verzeichnisdienst.

## Sicherheit

Für ein sicheres Konto:

- ein starkes Passwort verwenden, das Sie nirgends sonst nutzen,
- die Zwei-Faktor-Anmeldung einrichten, wenn Ihre Instanz sie anbietet,
- alte Browser-Sitzungen beenden,
- öffentliche Links regelmäßig prüfen (Ansicht *Per Link geteilt*).

### Zwei-Faktor-Anmeldung einrichten

![Persönliche Einstellungen, Sicherheit: TOTP-Zweifaktorauthentifizierung eingeschaltet, mit QR-Code und Feld für den Authentifizierungscode](../assets/screenshots/de/personal-2fa.png)

Sie brauchen dafür eine Authenticator-App auf dem Telefon. Auf der Instanz muss
die App für die Zwei-Faktor-Anmeldung installiert sein.

1. *Einstellungen → Sicherheit* öffnen.
2. Unter *TOTP-Zweifaktorauthentifizierung* das Kästchen *TOTP
   (zeitgesteuertes Einmalpasswort) aktivieren* setzen.
3. Den QR-Code mit der Authenticator-App scannen oder den angezeigten
   TOTP-Schlüssel in die App eintippen.
4. Den Code aus der App in das Feld *Authentifizierungscode* eintragen und auf
   *Bestätigen* klicken.

Erst mit dem bestätigten Code ist der zweite Faktor aktiv. Geht die Uhr Ihres
Telefons mehr als ein bis zwei Minuten falsch, passen die Codes nicht.

Programme, die sich mit Benutzername und Passwort anmelden, brauchen danach ein
App-Passwort. Der Desktop-Client braucht keins, er meldet sich im Browser an.

### Sitzungen und App-Passwörter

![Persönliche Einstellungen, Sicherheit: App-Passwörter mit zwei verbundenen Programmen, das Feld für ein neues App-Passwort, darunter die Sitzungen](../assets/screenshots/de/personal-security.png)

Unter *Einstellungen → Sicherheit* stehen außerdem:

| Abschnitt | Wofür |
| --- | --- |
| *OAuth 2.0 → Autorisierte Anwendungen* | Programme, die Sie über die Anmeldung im Browser verbunden haben, etwa den Desktop-Client. Das Papierkorb-Symbol entzieht den Zugriff. Den Abschnitt gibt es nur mit der App OAuth2. |
| *Sitzungen* | Browser und Clients, die gerade mit Ihrem Konto angemeldet sind. Das Papierkorb-Symbol beendet eine Sitzung. |
| *App-Passwörter / Token* | Eigene Passwörter für einzelne Programme. Ein gelöschtes App-Passwort gilt nicht mehr. |

Wann Sie ein App-Passwort brauchen und wie Sie es anlegen, steht unter
[Zwei-Faktor-Anmeldung und App-Passwörter](desktop-client.md#zwei-faktor-und-app-passwoerter).
