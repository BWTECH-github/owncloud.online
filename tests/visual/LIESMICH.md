# Sichtprüfung der Oberfläche

Das Aussehen entsteht aus gestapelten CSS-Ebenen: Core-Blätter, die
Design-Ebene `core/css/owncloud-online-modern.css` und die Stylesheets der
Apps. Wer dort etwas ändert, sieht die Wirkung an einer Stelle — und übersieht
die Nebenwirkung an fünf anderen. Dieses Werkzeug macht die Nebenwirkung
sichtbar.

## Aufruf

```bash
node tests/visual/vergleich.js aufnehmen   # Referenz auf den aktuellen Stand setzen
node tests/visual/vergleich.js pruefen     # aktuellen Stand gegen die Referenz halten
```

Voraussetzung: eine laufende Instanz und `npm install` (Playwright ist als
Entwicklungsabhängigkeit eingetragen; die Browser kommen über
`npx playwright install chromium`, falls noch keine vorhanden sind).

Abweichende Instanz:

```bash
OC_URL=http://127.0.0.1:8088 OC_USER=admin OC_PASSWORD=… node tests/visual/vergleich.js pruefen
```

## Was verglichen wird

Acht Ansichten (Anmeldung, Dateien, Gelöschte Dateien, Persönlich, Verwaltung,
Benutzer, Apps, Markt), je acht tragende Elemente: Kopfzeile, Logo, Glocke,
Benutzermenü, Navigation, Inhalt, Karte, Hauptknopf. Verglichen werden Lage,
Größe, Farbe, Schriftgröße und Anzeigeart, dazu ein waagerechter Überlauf der
Seite.

Bewusst **kein** Bild-für-Bild-Vergleich: Schriftglättung und Zeitangaben
(„vor 2 Monaten") würden dauernd falschen Alarm auslösen. Die Bilder entstehen
trotzdem unter `tests/visual/bilder/` — zum Draufschauen, wenn eine Abweichung
gemeldet wird.

Abweichungen unter 3 Pixeln gelten als Rauschen.

## Wann man die Referenz neu aufnimmt

Nur, wenn die Änderung gewollt war. Der Ablauf ist immer: `pruefen`, Abweichung
lesen, entscheiden, ob sie gewollt ist — und erst dann `aufnehmen`.
