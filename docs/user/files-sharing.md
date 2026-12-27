# Dateien und Freigaben

Alle Schritte auf dieser Seite finden in der Weboberfläche statt, in den
Ansichten der Dateien. Wie die Oberfläche aufgebaut ist, steht im
[Benutzerhandbuch](index.md#oberflaeche).

## Datei hochladen {#datei-hochladen}

![Geöffnetes Menü Neu oben in der Seitenleiste mit Hochladen und Ordner](../assets/screenshots/de/files-new-menu.png)

1. In der Seitenleiste *Alle Dateien* öffnen und in den Zielordner wechseln.
2. Oben in der Seitenleiste auf *Neu* klicken und *Hochladen* wählen.
3. Eine oder mehrere Dateien auswählen.
4. Warten, bis das Hochladen abgeschlossen ist. Bis dahin zeigt ein Feld den
   Fortschritt und die Restzeit; dort lässt sich jede Datei einzeln abbrechen.

Dateien lassen sich auch aus dem Dateimanager Ihres Rechners in die
Dateiliste ziehen, mehrere auf einmal. Wo das geht, steht über der Liste
*Dateien hierher ziehen zum Hochladen*.

*Neu* steht auf der Startseite und in jeder Ansicht der Dateien an derselben
Stelle. Wo sich nichts anlegen lässt, etwa auf der Startseite, in *Favoriten*,
in *Gelöschte Dateien* oder in einem Ordner ohne Schreibrecht, landet die Datei
im obersten Ordner. Eine Meldung sagt das, etwa *In „Alle Dateien“
hochgeladen*, und *Öffnen* führt hin.

## Ordner anlegen

1. Den Ordner öffnen, in dem der neue Ordner entstehen soll.
2. Auf *Neu* klicken und *Ordner* wählen.
3. Ordnernamen eintragen. Vorgeschlagen ist *Neuer Ordner*.
4. Auf *Erstellen* klicken oder die Eingabetaste drücken.

Ein leerer Ordner bietet dafür auch die Knöpfe *Dateien hochladen* und *Ordner
erstellen* an.

## Die Dateiliste

Jede Zeile hat bis zu fünf Bedienelemente: den Stern für Favoriten, das
Kästchen zum Auswählen, den Namen, das Teilen-Symbol und das Menü *…*. Ein
Klick auf den Namen öffnet Datei oder Ordner. Ein Klick auf eine andere Stelle
der Zeile, bei Ordnern etwa auf Größe oder Datum, zeigt sie in der
[Detailleiste](#detailleiste). Der Hinweis
*Geteilt* am Namen markiert geteilte Dateien und Ordner.

Das Menü *…* einer Zeile enthält weitere Aktionen, darunter *Details*,
*Herunterladen*, *Umbenennen*, *Verschieben oder kopieren* und *Löschen*. Vor
dem Löschen fragt owncloud.online nach (*In „Gelöschte Dateien“ verschieben?*)
und nennt dabei alle betroffenen Dateien.

## Die Detailleiste {#detailleiste}

![Detailleiste von Bürogebäude.jpg mit Vorschau, Größe und Datum, darunter die Reiter Freigabe, Kommentare und Versionen](../assets/screenshots/de/files-details.png)

Rechts neben der Liste zeigt die Detailleiste eine Datei mit Vorschau, Name und
Angaben. Sie öffnet sich

* mit einem Klick auf die Zeile außerhalb des Namens,
* über *Details* im Menü *…* der Zeile,
* mit dem Teilen-Symbol der Zeile, dann gleich mit dem Reiter *Freigabe*.

Darunter stehen die Reiter:

| Reiter | Inhalt |
| --- | --- |
| *Freigabe* | Freigaben an Personen und Gruppen und öffentliche Links, siehe [Freigabe erstellen](#freigabe-erstellen) |
| *Aktivität* | was mit der Datei geschah; den Reiter bringt die App Aktivität mit. Ohne sie steht an dieser Stelle *Kommentare* |
| *Versionen* | ältere Stände der Datei, siehe [Ältere Version wiederherstellen](#version-wiederherstellen) |

Weitere Reiter, etwa *Kommentare* neben *Aktivität* oder *Tags*, öffnet der
Knopf *Mehr* rechts neben den Reitern. Das Kreuz oben rechts schließt die
Leiste.

*Details anheften* oben links in der Leiste hält sie offen: beim Wechsel des
Ordners, nach dem Neuladen und beim nächsten Besuch. Die angeheftete Leiste
zeigt immer eine Datei, ohne Auswahl die erste der Liste. owncloud.online merkt
sich das für Ihr Konto. Das gilt ab einer Fensterbreite von 1280 Pixeln, wo die
Leiste als eigene Spalte neben der Liste steht; auf schmaleren Fenstern liegt
sie über der Liste. Schließen Sie eine angeheftete Leiste mit dem Kreuz, löst
das auch die Anheftung.

## Mit der Tastatur {#tastatur}

| Taste | Wirkung |
| --- | --- |
| Tabulator, Umschalt+Tabulator | durch die Bedienelemente einer Zeile (Stern, Kästchen, Name, Teilen, Menü), dann in die nächste oder vorige Zeile |
| Pfeil nach unten oder oben | zum Namen der nächsten oder vorigen Zeile, schnell durch lange Listen |
| Pfeil nach rechts oder links | durch die Bedienelemente der Zeile; vom letzten weiter in die offene Detailleiste |
| Eingabe- oder Leertaste auf dem Namen | öffnet Datei oder Ordner |
| Escape in der Detailleiste | schließt die Leiste, der Fokus kehrt in die Zeile zurück. Eine angeheftete Leiste bleibt offen; der Fokus springt zurück auf den Namen der Zeile |

Ist die Detailleiste neben der Liste offen, zeigt sie die Datei, deren Name den
Fokus hat. In der Tabulator-Reihenfolge steht sie direkt hinter dieser Zeile:
Stern, Kästchen, Name, Teilen, Menü, Detailleiste, nächste Zeile.
Umschalt+Tabulator geht denselben Weg zurück. Menüs, das Umbenennen und
Eingabefelder in einer Zeile behalten ihre eigenen Tasten.

## Freigabe erstellen {#freigabe-erstellen}

![Reiter Freigabe für Protokoll Jour fixe.docx: Freigaben an Ben Weber und die Gruppe Team, bei Ben Weber sind Ablaufdatum und Rechte aufgeklappt](../assets/screenshots/de/files-sharing-users.png)

1. In der Dateiliste beim Ordner oder bei der Datei auf das Teilen-Symbol
   klicken. Rechts öffnet sich die Detailleiste mit dem Reiter *Freigabe*, der
   Fokus steht im Feld für Personen und Gruppen.
2. Den Namen einer Person oder Gruppe in das Feld tippen. Je nach Einrichtung
   ist es etwa mit *Freigabe für Benutzer, Gruppen oder Verbundbenutzer*
   beschriftet. Vorschläge erscheinen schon, wenn Sie in das Feld klicken oder
   mit dem Tabulator hineinspringen.
3. Den Treffer anklicken oder mit der Eingabetaste oder dem Tabulator
   übernehmen. Die Freigabe entsteht sofort, mit den Rechten, die Ihre
   Administration voreingestellt hat.
4. Auf das Zahnrad neben dem Namen klicken und Rechte sowie Ablaufdatum setzen.

Bei leerem Feld schließt der Tabulator nur die Vorschläge. Wer nur durch das
Feld springt, gibt also nichts frei.

| Einstellung | Wirkung |
| --- | --- |
| *kann teilen* | Die Person darf die Freigabe an andere weitergeben. |
| *kann bearbeiten* | Die Person darf Inhalte ändern. Bei Ordnern legen *erstellen*, *ändern* und *löschen* die Rechte einzeln fest, bei Dateien *ändern*. |
| *Ablaufdatum* | Die Freigabe gilt bis einschließlich dieses Tages. |

Apps können weitere Kästchen ergänzen, etwa *SecureView (nur ansehen, mit
Wasserzeichen, kein Download)* aus der App
[Office](../plugins/apps/oco_office.md). Das Papierkorb-Symbol neben dem Namen
hebt die Freigabe auf.

Was andere mit Ihnen teilen, steht unter *Mit dir geteilt*. Ist das
automatische Annehmen abgeschaltet, erscheinen neue Freigaben dort zuerst als
*Ausstehend*, bis Sie *Freigabe annehmen* oder *Freigabe ablehnen* wählen. Die
Startseite zeigt die jüngsten Freigaben unter *Neu mit dir geteilt*; ausstehende
nehmen Sie dort direkt an. Ob neue Freigaben ohne Rückfrage angenommen werden,
legt Ihre Administration fest; lässt sie die Wahl, stellen Sie es unter
*Einstellungen → Teilen* ein.

## Öffentlicher Link {#oeffentlicher-link}

![Dialog Geteilten Link bearbeiten für den Ordner Angebote: Name des Links, Rechte, Passwort und Ablaufdatum](../assets/screenshots/de/files-sharing-public-link.png)

Ein öffentlicher Link gibt eine Datei oder einen Ordner für Personen ohne Konto
frei.

1. Beim Ordner oder bei der Datei auf das Teilen-Symbol klicken. Die Links
   stehen im Reiter *Freigabe* unter der Überschrift *Öffentliche Links*.
2. Auf *Öffentlichen Link erstellen* klicken.
3. Im Dialog unter *Name des Links* einen Namen vergeben, die Rechte wählen
   und *Passwort* sowie *Ablaufdatum* setzen. *Passwort erzeugen* trägt ein
   zufälliges Passwort ein; mit *Passwort in die Zwischenablage kopieren*
   übernehmen Sie es, bevor Sie den Dialog schließen.
4. Mit *Teilen* bestätigen. Später ändern Sie den Link über das Zahnrad
   (*Bearbeiten*) und *Speichern*.
5. Den Link mit dem Symbol *In Zwischenablage kopieren* übernehmen und
   weitergeben.

Ein Ordner kann mehrere Links mit eigenen Einstellungen haben, etwa einen zum
Ansehen und einen zum Hochladen. Kleine Symbole neben dem Namen eines Links
zeigen, ob er ein Passwort hat und wann er abläuft. Für Ordner stehen diese
Rechte zur Wahl:

| Auswahl | Empfänger können |
| --- | --- |
| *Herunterladen / Ansehen* | Inhalte sehen und herunterladen |
| *Herunterladen / Ansehen / Hochladen* | Inhalte sehen, herunterladen und hochladen |
| *Herunterladen / Ansehen / Hochladen / Bearbeiten* | Inhalte sehen, herunterladen, ändern, löschen und hochladen |
| *Nur hochladen (Dateiablage)* | Dateien abgeben, ohne den Inhalt des Ordners zu sehen |

Bei Dateien gibt es *Herunterladen / Ansehen* und, sofern erlaubt,
*Herunterladen / Ansehen / Bearbeiten*. Welche Möglichkeiten erscheinen, legt
Ihre Administration fest.

Verwenden Sie für öffentliche Links ein Passwort und ein Ablaufdatum. Ohne
Passwort kommt jeder an die Inhalte, der den Link kennt, auch wenn der Link
weitergeleitet wurde. Ohne Ablaufdatum gilt der Link, bis Sie ihn löschen.
Ihre Administration kann beides vorschreiben; fehlt dann eine Angabe, meldet
der Dialog *Passwort erforderlich* oder *Ablaufdatum wird benötigt*.

Empfänger öffnen den Link im Browser, sehen die Dateien ohne Konto und laden sie
mit *Herunterladen*. Ist der Link mit einem Passwort geschützt, fragt die Seite
zuerst danach. Bei *Nur hochladen (Dateiablage)* sehen Empfänger nur das Feld
*Dateien auswählen oder Datei zum Hochladen hereinziehen*.

![Öffentliche Linkseite des Ordners Angebote mit drei PDF-Dateien und dem Knopf Herunterladen](../assets/screenshots/de/public-link-page.png)

## Versionen und Papierkorb

Gelöschte Dateien liegen im Papierkorb, der Ansicht *Gelöschte Dateien*.
Geänderte Dateien können Sie über Versionen wiederherstellen, wenn die App
Versionen (`files_versions`) aktiv ist. In der Grundeinstellung ist sie das,
ebenso der Papierkorb.

### Ältere Version wiederherstellen {#version-wiederherstellen}

![Reiter Versionen für Budget 2027.xlsx: der aktuelle Stand und zwei ältere Versionen](../assets/screenshots/de/files-versions.png)

1. Die Datei in der Detailleiste zeigen, etwa über *Details* im Menü *…*.
2. Den Reiter *Versionen* öffnen. Die oberste Zeile mit *aktuell* ist der
   jetzige Stand.
3. Beim gewünschten Stand auf das Symbol rechts klicken (*Wiederherstellen*).

Der bisherige Stand geht dabei nicht verloren: owncloud.online legt ihn vorher
als Version ab. Reicht Ihr Speicherplatz dafür nicht, bleibt die Datei ab
11.1.5, wie sie ist, und Sie sehen eine Fehlermeldung. Ein Klick auf die
Zeitangabe lädt eine Version herunter, ohne etwas zu ändern. Wiederherstellen
können Sie nur Dateien, die Sie bearbeiten dürfen.

Wie viele Versionen erhalten bleiben, hängt vom Alter ab:

| Alter der Version | Behalten wird |
| --- | --- |
| bis 10 Sekunden | eine Version alle 2 Sekunden |
| bis 1 Minute | eine alle 10 Sekunden |
| bis 1 Stunde | eine pro Minute |
| bis 24 Stunden | eine pro Stunde |
| bis 30 Tage | eine pro Tag |
| älter | eine pro Woche |

Hat Ihr Konto ein Speicherkontingent, belegen Versionen höchstens die Hälfte des
freien Platzes. Wird es knapp, löscht owncloud.online ältere Versionen früher.
Ihre Administration kann andere Aufbewahrungszeiten einstellen.

### Gelöschte Dateien wiederherstellen

![Ansicht Gelöschte Dateien mit drei Dateien, ihrem ursprünglichen Ort und der Aktion Wiederherstellen](../assets/screenshots/de/files-deleted.png)

1. In der Seitenleiste *Gelöschte Dateien* öffnen.
2. Bei der Datei auf *Wiederherstellen* klicken. Sie kehrt an ihren alten Ort
   zurück.

*Endgültig löschen* im Menü *…* einer Zeile entfernt eine Datei sofort, *Alle
endgültig löschen* über der Liste leert den Papierkorb nach einer Rückfrage.
Auch was Sie im Desktop-Client oder über WebDAV löschen, landet hier.

Wie lange gelöschte Dateien im Papierkorb bleiben, legt Ihre Administration
fest. Gilt eine feste Frist, nennen sie der Hinweis über der Liste und die
Rückfrage beim Löschen. In der Grundeinstellung gibt es keine feste Frist:
Gelöschte Dateien bleiben, bis der Platz knapp wird; dann kann owncloud.online
sie jederzeit endgültig löschen. Die Administration kann außerdem festlegen,
dass bestimmte Dateien, etwa sehr große, den Papierkorb überspringen und sofort
gelöscht werden.
