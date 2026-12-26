# MCP Connector (`oco_mcp`)

`oco_mcp` macht aus einer owncloud.online-Instanz einen **MCP-Server**
(Model Context Protocol). KI-Assistenten wie **Claude** (Desktop/Code),
Editoren oder eigene Agenten verbinden sich damit und arbeiten mit den
Dateien, Freigaben, Tags und Kommentaren des angemeldeten Nutzers — mit
exakt dessen Berechtigungen, standardmäßig **nur lesend**.

Die App liegt unter `apps/oco_mcp/` im Server-Repository und gehört zum Kern;
owncloud.online 11.1.5 bringt Version 1.1.3 mit. Eine Kurzfassung mit
Einrichtung steht unter [MCP Connector](apps/oco_mcp.md).

---

## Inhalt

1. [Was ist MCP?](#1-was-ist-mcp)
2. [Schnellstart](#2-schnellstart)
3. [Wie es funktioniert (Protokoll)](#3-wie-es-funktioniert-protokoll)
4. [Authentifizierung](#4-authentifizierung)
5. [Rechte-Modell](#5-rechte-modell)
6. [Werkzeug-Referenz (Tools)](#6-werkzeug-referenz-tools)
7. [Ressourcen (Dateien als Kontext)](#7-ressourcen-dateien-als-kontext)
8. [KI-Dokumentensuche `ai_ask` (optional)](#8-ki-dokumentensuche-ai_ask-optional)
9. [Clients anbinden](#9-clients-anbinden)
10. [Konfiguration](#10-konfiguration)
11. [Sicherheit](#11-sicherheit)
12. [Fehlerbehebung](#12-fehlerbehebung)
13. [Eigene Tools ergänzen](#13-eigene-tools-erganzen)

---

## 1. Was ist MCP? {#1-was-ist-mcp}

Das **Model Context Protocol** ist ein offener Standard, über den
KI-Modelle mit externen Systemen sprechen. Ein MCP-Server bietet dem
Modell drei Dinge an:

- **Tools** — aufrufbare Funktionen („liste meine Dateien", „lege einen
  öffentlichen Link an").
- **Ressourcen** — Inhalte, die der Client als Kontext anhängen kann
  (hier: die Dateien des Nutzers).
- **Sitzungen** — der Client initialisiert einmal und ruft dann beliebig
  viele Tools in dieser Sitzung auf.

`oco_mcp` implementiert die MCP-Transportvariante **Streamable HTTP**
(JSON-RPC 2.0 über `POST`). Das Modell sieht dadurch die Cloud des
Nutzers wie einen Werkzeugkasten: es kann suchen, lesen, (falls
freigeschaltet) schreiben und teilen — aber niemals mehr, als der
Nutzer selbst dürfte.

## 2. Schnellstart {#2-schnellstart}

```bash
# 1. App einschalten (sie liegt dem Server unter apps/oco_mcp bei)
occ app:enable oco_mcp

# 2. Optional: Schreib- und Verwaltungs-Tools freischalten (Standard: nur lesen).
#    BEIDE Schlüssel sind nötig: enable_write allein schaltet niemanden frei,
#    solange write_groups leer ist.
occ config:app:set oco_mcp enable_write --value=yes
occ config:app:set oco_mcp write_groups --value=mcp-schreiber

# 3. In owncloud.online ein App-Passwort erzeugen:
#    Einstellungen -> Persönlich -> Sicherheit -> App-Passwörter / Token
```

Endpoint: `POST https://<server>/apps/oco_mcp/mcp`
(ohne Rewrite-Regeln: `https://<server>/index.php/apps/oco_mcp/mcp`)

## 3. Wie es funktioniert (Protokoll) {#3-wie-es-funktioniert-protokoll}

Eine MCP-Sitzung besteht aus drei Schritten:

**Schritt 1 — `initialize`:** Der Client stellt sich vor, der Server
antwortet mit seinen Fähigkeiten und vergibt eine **Session-ID** im
Antwort-Header `Mcp-Session-Id`.

```bash
curl -u "benutzer:app-passwort" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -D - \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{
        "protocolVersion":"2025-11-25","capabilities":{},
        "clientInfo":{"name":"mein-client","version":"1.0"}}}' \
  https://cloud.example.com/apps/oco_mcp/mcp
```

Antwort (gekürzt) — die Session-ID steht im Header:

```
Mcp-Session-Id: f1fff858-70bc-49ed-bdfc-bed963d5b57b

{"jsonrpc":"2.0","id":1,"result":{
  "protocolVersion":"2025-11-25",
  "serverInfo":{"name":"owncloud.online","version":"1.1.3"},
  "instructions":"You are connected to an owncloud.online instance as user \"…\" …"}}
```

**Schritt 2 — Tools auflisten/aufrufen:** Jede weitere Anfrage schickt
die Session-ID im Header `Mcp-Session-Id` mit:

```bash
curl -u "benutzer:app-passwort" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "Mcp-Session-Id: f1fff858-…" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}' \
  https://cloud.example.com/apps/oco_mcp/mcp
```

Tool-Aufruf:

```bash
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{
        "name":"files_list","arguments":{"path":"/"}}}'
```

**Schritt 3 — Sitzung beenden (optional):** `DELETE` auf den Endpoint
mit der Session-ID beendet die Sitzung. Sitzungen verfallen sonst
automatisch nach **einer Stunde** Inaktivität (dateibasierter
Session-Store im Datenverzeichnis des Servers, Ordner
`oco_mcp-sessions`).

Eine Sitzung gilt nur für das Konto, das sie eröffnet hat. Je Konto gibt
es höchstens **50 Sitzungen**; die 51. beendet die am längsten unbenutzte.
Ist eine Sitzung beendet, verfallen oder die eines anderen Kontos,
antwortet der Server mit **404**. Der Client meldet sich dann mit
`initialize` neu an.

Fertige MCP-Clients (Claude, `mcp-remote`, MCP-SDKs) erledigen all das
automatisch — die curl-Beispiele zeigen nur, was unter der Haube
passiert.

## 4. Authentifizierung {#4-authentifizierung}

Der Endpoint akzeptiert **ausschließlich**:

- **Basic-Auth mit App-Passwort** (empfohlen):
  `Authorization: Basic base64("benutzer:app-passwort")`.
  App-Passwörter erzeugt jeder Nutzer selbst unter
  *Einstellungen → Persönlich → Sicherheit*, Abschnitt *App-Passwörter / Token*.

Die Basic-Zugangsdaten werden bei jeder Anfrage neu validiert. Reine
Browser-Cookie-Sitzungen, Bearer-Header und beliebige Platzhalter-Header werden
abgelehnt. Dadurch kann keine im Browser mitgeschickte Session heimlich
MCP-Aufrufe auslösen.

Das normale Kontopasswort wird ebenfalls abgelehnt. Nur ein widerrufbares
App-Passwort ist zulässig; dadurch bleibt eine aktive Zwei-Faktor-Pflicht erhalten.

## 5. Rechte-Modell {#5-rechte-modell}

| Ebene | Regel |
|---|---|
| Identität | Jeder Aufruf läuft **als der authentifizierte Nutzer** — gleiche Datei-Sichtbarkeit und -Rechte wie in der Web-Oberfläche. |
| Lesen/Schreiben | Standardmäßig **read-only**. Schreib-Tools (`files_write`, `shares_create_*`, `tags_assign`, …) werden erst angeboten, wenn **beides** zutrifft: ein Admin hat `enable_write` auf `yes` gesetzt **und** der aufrufende Nutzer ist Mitglied einer der in `write_groups` genannten Gruppen. Ist `write_groups` leer, schreibt **niemand** — auch kein Administrator. |
| Verwaltung | Die `users_*`- und `groups_*`-Tools werden **nur Administratoren** überhaupt angeboten; ein Nicht-Admin sieht sie gar nicht erst in `tools/list`. Die **ändernden** unter ihnen (`users_create`, `users_disable`, `users_enable`, `users_set_quota`, `groups_add_member`, `groups_remove_member`) brauchen zusätzlich den Schreibmodus aus der Zeile darüber — Admin allein genügt dafür nicht. |
| Grenzen | Eine Anfrage darf höchstens **2 MiB** groß sein, `files_write` nimmt höchstens **1 MiB** Inhalt an. `files_read` liefert standardmäßig **1 MB** (per `max_bytes` bis maximal **10 MB**); Bilder (`files_view_image`) und Ressourcen sind auf **5 MB** begrenzt. `files_delete` löscht über die normale Datei-API — mit aktiver Papierkorb-App (Standard) landet die Datei im **Papierkorb**. |

Fehler erscheinen als reguläre MCP-Tool-Fehler, die das Modell lesen
und dem Nutzer erklären kann — kein stiller Abbruch.

Pfade werden dabei **strikt** geprüft: `.` und `..` sind in jedem Tool
verboten (nicht aufgelöst, sondern abgelehnt), und zwar bevor der Server
überhaupt auf den Speicher zugreift. Fehler aus angebundenen Backends —
allen voran `ai_ask` — erreichen den Client nur als kurze, allgemeine
Meldung; die vollständige Ursache steht ausschließlich im
[Serverprotokoll](../administration/logging.md). So können weder
Gateway-Adressen noch Datenbankfehler oder interne Dateipfade über einen
MCP-Client abfließen.

**Neue Namen** müssen dieselben Regeln erfüllen wie über WebDAV. Die
Endungen `.part` und `.filepart` sind für unfertige Uploads reserviert und
im ganzen Zielpfad verboten, also auch als Ordner. Verboten sind außerdem
vom Server gesperrte Namen (Vorgabe: `.htaccess`), Steuerzeichen und Namen
über 255 Byte. Ein abgewiesener Aufruf legt nichts an, auch keine
Elternordner. Vorhandene Dateien und Ordner mit den beiden Endungen lassen
sich weiter lesen, umbenennen und löschen (`.part` ohne Papierkorb).

**Gesperrte Dateien:** Hat ein anderes Programm eine Datei per WebDAV
gesperrt (`LOCK`), etwa weil sie in einem Office-Programm geöffnet ist,
überschreiben, verschieben und löschen die Tools sie nicht. Ist ein Ordner
samt Inhalt gesperrt, legen sie darin auch nichts an. Aus einer gesperrten
Datei heraus kopieren geht. Eigene Sperren zählen ebenso, denn ein
MCP-Client kann kein Sperr-Token mitschicken.

## 6. Werkzeug-Referenz (Tools) {#6-werkzeug-referenz-tools}

**Dateien (lesend):**

| Tool | Zweck |
|---|---|
| `files_list` | Ordnerinhalt auflisten (`path`) |
| `files_info` | Metadaten einer Datei/eines Ordners |
| `files_read` | Textdatei lesen (Standard 1 MB, per `max_bytes` bis 10 MB) |
| `files_view_image` | Bild als visuellen Inhalt zurückgeben (das Modell „sieht" das Bild, bis 5 MB) |
| `files_search` | Dateien nach Name suchen |

**Dateien (schreibend):** setzt den Schreibmodus voraus — `enable_write=yes`
*und* eine passende Gruppe in `write_groups` (siehe Abschnitt 10). Dasselbe
gilt für alle weiter unten mit „schreibend" gekennzeichneten Tools.

| Tool | Zweck |
|---|---|
| `files_write` | Textdatei anlegen/überschreiben |
| `files_mkdir` | Ordner anlegen |
| `files_move` / `files_copy` | verschieben / kopieren, ohne ein vorhandenes Ziel zu überschreiben |
| `files_delete` | löschen (mit aktiver Papierkorb-App: in den Papierkorb) |

**Freigaben:**

| Tool | Zweck |
|---|---|
| `shares_list` | eigene Freigaben auflisten (lesend) |
| `shares_create_link` | öffentlichen Link erzeugen (schreibend) |
| `shares_create_user` | mit einem Benutzer teilen (schreibend) |
| `shares_delete` | Freigabe entfernen (schreibend) |

**Tags & Kommentare:**

| Tool | Zweck |
|---|---|
| `tags_list` | Tags einer Datei (lesend) |
| `tags_assign` / `tags_remove` | Tag setzen/entfernen (schreibend) |
| `comments_list` | Kommentare lesen |
| `comments_add` | Kommentar hinzufügen (schreibend) |

**Verwaltung (nur Administratoren):**

| Tool | Zweck |
|---|---|
| `users_list` / `users_get` | Benutzer auflisten / Details (lesend) |
| `users_create` / `users_disable` / `users_enable` / `users_set_quota` | Benutzer verwalten (schreibend) |
| `groups_list` / `groups_members` | Gruppen / Mitglieder (lesend) |
| `groups_add_member` / `groups_remove_member` | Mitglieder verwalten (schreibend) |

**Meta:**

| Tool | Zweck |
|---|---|
| `whoami` | Wer bin ich? (Nutzer, Anzeigename, Admin ja/nein) |
| `quota` | Speicherplatz/Belegung |
| `capabilities` | Server-Fähigkeiten |
| `ai_ask` | KI-Frage über die eigenen Dokumente — nur vorhanden, wenn die App `ai_documents` aktiv ist (siehe unten) |

Die genauen Parameter jedes Tools liefert `tools/list` als
JSON-Schema — MCP-Clients zeigen sie automatisch an.

## 7. Ressourcen (Dateien als Kontext) {#7-ressourcen-dateien-als-kontext}

Zusätzlich zu Tools exponiert der Server die Nutzer-Dateien als
MCP-**Ressourcen**, sodass Clients sie nativ durchstöbern und an den
Kontext anhängen können:

- `owncloud:///` — JSON-Auflistung des Wurzelordners; jeder Eintrag
  trägt eine `uri`, die direkt lesbar ist.
- `owncloud:///{pfad}` — beliebige Datei (Text oder binär) oder
  Ordnerliste per Pfad. **Wichtig:** Da URI-Template-Variablen nur ein
  Segment ohne Schrägstrich matchen, werden verschachtelte Pfade mit
  `%2F` statt `/` geschrieben (RFC 6570), z. B.
  `owncloud:///Dokumente%2Fbericht.txt`.

Binärdateien kommen als Base64, Text als UTF-8. Lesegrenze 5 MB,
strikt auf den Speicher des angemeldeten Nutzers beschränkt.

## 8. KI-Dokumentensuche `ai_ask` (optional) {#8-ki-dokumentensuche-ai_ask-optional}

Ist die optionale App **`ai_documents`** installiert und aktiv,
erscheint zusätzlich das Tool `ai_ask`: Retrieval-Augmented Generation
über die **indizierten Dokumente des Nutzers** (mit dessen Rechten),
Antwort inklusive zitierter Quellen.

Parameter: `question`, `scope` (`all` | `folder` | `selection`),
`path` (bei `folder`), `file_ids` (kommagetrennt, bei `selection`),
`mode` (`qa` | `summary` | `extract` | `report`).

`oco_mcp` hat **keine harte Abhängigkeit** auf ai_documents — auf
Servern ohne die App fehlt das Tool einfach (kein Fehler).

## 9. Clients anbinden {#9-clients-anbinden}

### Claude Desktop (über `mcp-remote`)

`claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "owncloud": {
      "command": "npx",
      "args": [
        "-y", "mcp-remote",
        "https://cloud.example.com/apps/oco_mcp/mcp",
        "--header", "Authorization: Basic <base64 von benutzer:app-passwort>",
        "--transport", "http-only"
      ]
    }
  }
}
```

`--transport http-only` passt zum Server: er antwortet mit
Streamable-HTTP-JSON und hat bewusst keinen SSE-GET-Stream.
End-to-end mit `mcp-remote` verifiziert (dieselbe Brücke, die Claude
Desktop nutzt): initialize → notifications/initialized → tools/list →
tools/call.

### Claude Code (CLI)

```bash
claude mcp add owncloud \
  --transport http \
  https://cloud.example.com/apps/oco_mcp/mcp \
  --header "Authorization: Basic <base64 von benutzer:app-passwort>"
```

### Eigener Client / Skript

Beliebige MCP-SDKs (TypeScript, Python, PHP, …) mit Transport
„Streamable HTTP" funktionieren; alternativ direkt JSON-RPC per HTTP
wie in [Abschnitt 3](#3-wie-es-funktioniert-protokoll).

**Base64 für den Basic-Header erzeugen:**

```bash
echo -n "benutzer:app-passwort" | base64
```

## 10. Konfiguration {#10-konfiguration}

| Schlüssel (occ `config:app:set oco_mcp …`) | Werte | Standard | Wirkung |
|---|---|---|---|
| `enable_write` | `yes` / `no` | `no` | Erster von **zwei** Schaltern für die schreibenden Tools (Datei-Schreiben, Freigaben, Tags/Kommentare schreiben, Benutzer-/Gruppenverwaltung). Allein bewirkt er nichts: ohne `write_groups` bleibt jede Verbindung read-only. |
| `write_groups` | Gruppen-IDs, kommagetrennt | *(leer)* | Zweiter Schalter: nur Mitglieder der genannten Gruppen erhalten den Schreibmodus. **Leer = niemand**, auch kein Administrator. Nicht-Mitglieder bleiben read-only. |

Beide Schlüssel müssen gesetzt sein, damit überhaupt jemand schreiben kann:

```bash
occ config:app:set oco_mcp enable_write --value=yes
occ config:app:set oco_mcp write_groups --value=mcp-schreiber
```

Der leere Wert bedeutet ausdrücklich **niemand**, nicht „alle". Eine
Konfiguration, die keine Gruppe nennt, darf niemandem etwas erlauben — sonst
bekäme jedes App- oder Gerätetoken eines beliebigen Kontos die Schreib-Tools
und jedes Admin-Token zusätzlich die Benutzer- und Gruppenverwaltung.

> **Bestandsinstallationen:** Wer bisher mit `enable_write=yes` und **ohne**
> `write_groups` gefahren ist, hat seit dieser Änderung keinen Schreibzugriff
> mehr. Das ist gewollt. Im Serverprotokoll steht dazu unter `app: oco_mcp`
> höchstens einmal am Tag eine Warnung, die den fehlenden Schlüssel nennt.
> Abhilfe: die berechtigte Gruppe in `write_groups` eintragen.

Mehr ist nicht zu konfigurieren — Authentifizierung und Rechte kommen
vollständig aus owncloud.online selbst.

## 11. Sicherheit {#11-sicherheit}

- **Kein Cookie-Zugriff:** Basic-Zugangsdaten werden pro Request geprüft;
  Browser-Sessions und beliebige Ersatz-Header werden abgelehnt → kein CSRF.
- **App-Passwörter statt Login-Passwort:** einzeln widerrufbar unter
  *Einstellungen → Persönlich → Sicherheit*.
- **Read-only als Standard:** Schreiben ist eine bewusste Admin-Entscheidung
  und braucht **zwei** Schalter — `enable_write=yes` und eine Gruppe in
  `write_groups`. Eine leere Gruppenliste erlaubt niemandem etwas; ein
  abhanden gekommenes Token einer nicht genannten Gruppe kann nichts ändern.
- **Nutzer-Scope:** Jedes Tool läuft mit der Identität und den Rechten
  des authentifizierten Nutzers — niemals darüber hinaus.
- **Protokoll:** Schreibende Aufrufe stehen mit Konto und Ziel im
  [Serverprotokoll](../administration/logging.md), Fehler mit ihrer Ursache.
  Kennwörter, Dateiinhalte, Kommentartexte und Fragen an die KI aus den
  Aufrufen schreibt der Connector nicht hinein, auch nicht mit `loglevel` 0
  oder 1.
- **Vendor-Isolation:** Die gebündelten Bibliotheken (MCP-SDK u. a.)
  werden **lazy** nur für MCP-Requests geladen und enthalten per
  composer-`replace` **kein Guzzle und keine psr/*-Duplikate** — sie
  können Core-Bibliotheken konstruktionsbedingt nicht überschatten.
- **Limits:** Anfragen höchstens 2 MiB, `files_write` höchstens 1 MiB, Lesegrenzen
  (1 MB Standard / 10 MB Maximum bei `files_read`, 5 MB bei Bildern und
  Ressourcen), Löschen geht bei aktiver Papierkorb-App
  in den Papierkorb.
- **Sitzungen:** Jede gehört einem Konto und verfällt nach 1 Stunde ohne
  Anfrage. Je Konto sind es höchstens 50 zu je höchstens 1 MiB — kein Konto
  kann das Datenverzeichnis damit füllen. Die Antworten der Tools stehen
  nicht in den Sitzungsdateien.

## 12. Fehlerbehebung {#12-fehlerbehebung}

| Symptom | Ursache / Lösung |
|---|---|
| `A valid session id is REQUIRED for non-initialize requests.` | Header `Mcp-Session-Id` fehlt. Erst `initialize` aufrufen, die ID aus dem Antwort-Header übernehmen und bei jeder Folge-Anfrage mitschicken. |
| HTTP 404, `Session not found or has expired.` | Die Sitzung ist verfallen (1 Stunde ohne Anfrage), wurde von neueren verdrängt (höchstens 50 je Konto) oder gehört einem anderen Konto. Mit `initialize` neu anmelden, notfalls den Client neu verbinden. Auch direkt nach einem Update kann das bei verbundenen Clients einmal auftreten. |
| HTTP 401 | Basic-Zugangsdaten falsch, Browser-Cookie verwendet oder Bearer-Header gesendet. Basic-Auth mit App-Passwort verwenden. |
| `MCP requires HTTP Basic authentication …` | Basic-Header fehlt oder ist ungültig. Loginname und App-Passwort senden. |
| `-32601` / „Tool not found" für `files_write`, `shares_create_*`, `tags_assign` … | Read-only-Modus: Schreib-Tools sind nicht sichtbar. Admin: **beide** Schlüssel setzen — `occ config:app:set oco_mcp enable_write --value=yes` und `occ config:app:set oco_mcp write_groups --value=<gruppe>` —, den aufrufenden Nutzer in diese Gruppe aufnehmen und den Client neu verbinden (initialize), damit die Tool-Liste neu geladen wird. |
| Schreib-Tools fehlen, obwohl `enable_write=yes` gesetzt ist | `write_groups` ist leer oder der aufrufende Nutzer gehört keiner der genannten Gruppen an. Leer heißt **niemand**. Im Protokoll steht dazu unter `app: oco_mcp` die Warnung „MCP write tools are unavailable: `enable_write` is set but `write_groups` is empty …" (höchstens einmal am Tag). |
| `-32601` / „Tool not found" für `users_*` / `groups_*` | Die lesenden (`users_list`, `users_get`, `groups_list`, `groups_members`) werden nur Administratoren angeboten — als Admin verbinden. Die ändernden brauchen zusätzlich den Schreibmodus (Zeilen darüber). |
| `Write access is disabled on this MCP connection.` / `This tool requires owncloud.online administrator privileges.` | Interne Schutzmeldung, falls ein Tool doch direkt erreicht wird (z. B. veraltete Session nach dem Umschalten von `enable_write` oder `write_groups`). Client neu verbinden. |
| Tool `ai_ask` fehlt | App `ai_documents` ist nicht installiert/aktiv — gewollt, kein Fehler. |
| `AI query failed. Ask an administrator to check the server log.` | Absichtlich allgemein gehalten. Die echte Ursache (Gateway nicht erreichbar, Modell/Key falsch, Index leer) steht mit vollem Stacktrace unter `app: oco_mcp` im [Serverprotokoll](../administration/logging.md). |
| `Relative path segments (".", "..") are forbidden.` | Der Client hat einen nicht-kanonischen Pfad geschickt. Pfade immer relativ zum Nutzer-Root und ohne `.`/`..` angeben. |
| `This extension is reserved for unfinished uploads and not allowed: …` / `This name is not allowed …` | Der Name ist auch über WebDAV verboten (siehe [Abschnitt 5](#5-rechte-modell)). Einen anderen wählen. Heißt ein vorhandener Ordner im Pfad so, ihn zuerst mit `files_move` umbenennen. |
| `The item is locked (WebDAV lock) and cannot be changed until the lock is released: …` | Ein anderes Programm hat die Datei oder einen Ordner darüber gesperrt. Dort schließen und erneut versuchen. Die Weboberfläche zeigt die Sperre in den Details der Datei unter **Sperre** und kann sie dort lösen. |
| Client meldet SSE-/Stream-Fehler | Transport auf HTTP(-only) stellen; der Server bietet keinen SSE-GET-Stream an. |

## 13. Eigene Tools ergänzen {#13-eigene-tools-erganzen}

Zwei Schritte, kein Framework-Kleber — ausführlich (mit Codebeispiel)
im englischen [README](https://github.com/BWTECH-github/owncloud.online/blob/main/apps/oco_mcp/README.md#extending-it--add-your-own-tool):

1. **Public-Methode** in einer Klasse unter `lib/Tools/` anlegen —
   Signatur + DocBlock werden automatisch zum Tool-Schema.
   Schreib-/Admin-Gating über `$this->assertWrite()` bzw.
   `$this->assertAdmin($this->isAdmin)`.
2. In `lib/Mcp/ServerFactory.php` registrieren:
   `$builder->addTool([FilesTool::class, 'countFiles'], 'files_count');`

Für Tools, die eine **optionale Fremd-App** anbinden, zeigt
`AiDocumentsTool` das Muster: Klassenname nur als String, `class_exists`-
Guard, Registrierung nur bei aktivierter App.

---

**Lizenz:** AGPL-3.0-only · **Autor:** BW-Tech GmbH ·
Modified by BW-Tech GmbH for owncloud.online (PHP 8.4).
