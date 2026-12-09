# Administration

Die Administration umfasst Systemzustand, Apps, Cron, Cache, Datenbank,
Sicherheit, Backups und Updates.

## Tägliche Prüfungen

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ status
sudo -u www-data php8.4 /var/www/owncloud.online/occ app:list
sudo -u www-data php8.4 /var/www/owncloud.online/occ background:queue:status
```

## Wichtige Pfade

| Pfad | Zweck |
| --- | --- |
| `/var/www/owncloud.online` | Anwendungscode |
| `/var/oco-data` | Datenverzeichnis mit den Benutzerdaten |
| `/var/log/apache2` | Protokolle des Webservers Apache |
| `/var/log/php8.4-fpm.log` | Protokoll von PHP-FPM |
| `config/config.php` | Systemkonfiguration |

Die Pfade sind Beispiele und entsprechen der
[Installationsanleitung](../installation/linux-server.md). Wo das
Datenverzeichnis Ihrer Instanz liegt, steht in `config/config.php` unter
`datadirectory`:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ config:system:get datadirectory
```

## Die Verwaltungsoberfläche

![Einstellungen, Administration → Allgemein: links die Bereiche unter Persönlich und Administration, rechts die Karten Version und E-Mail-Server](../assets/screenshots/de/admin-general.png)

Sie öffnen sie über das Kontomenü unten in der Seitenleiste (Ihr Name mit dem
Zahnrad) unter *Einstellungen*. Die linke Spalte trennt persönliche
Einstellungen (*Persönlich*) von der *Administration*; alles unterhalb von
*Administration* wirkt auf die ganze Instanz. Jeder Bereich zeigt seine
Einstellungen als Karten. Bereiche, in denen es für Ihr Konto nichts
einzustellen gibt, führt die Spalte nicht auf.

Die Administration beginnt mit *Benutzer*, *Apps* und *Markt*. *Benutzer*
öffnet die Benutzerverwaltung, die auch im Kontomenü steht.
Gruppenadministratoren sehen unter *Administration* nur diesen Eintrag.

Unter *Administration → Apps* schalten Sie installierte Apps ein und aus. Manche
Apps lassen sich mit *Nur für bestimmte Gruppen aktivieren* auf einzelne
Gruppen beschränken.

## Apps und Markt

![Markt, Ansicht Entdecken mit App-Karten, links Installierte Apps, App-Bundles, Updates und die Kategorien](../assets/screenshots/de/market.png)

Den Markt öffnen Administratoren in der Seitenleiste unter *Menü* → *Markt*
oder in den Einstellungen unter *Administration → Markt*. Er zeigt unter
*Installierte Apps*, was in dieser Instanz vorhanden ist, mit Version, Autor,
Zustand und einem Hinweis, ob die App zur Serverversion passt. *Updates* listet
die Apps, für die eine neuere Fassung im Katalog liegt.

Steht im Markt „Installieren und Updaten von Apps nicht unterstützt!“, kann der
Server Apps nicht selbst installieren. Entweder fehlt dem Webserver das
Schreibrecht auf das Verzeichnis, das in `apps_paths` als `writable` markiert
ist (in der Regel `apps-external`), oder `operation.mode` steht auf
`clustered-instance`. Auch `occ market:install` bricht dann ab. Apps kommen in
diesem Fall als Paket von Hand auf den Server und werden mit `occ app:enable`
eingeschaltet, siehe
[Apps verwalten](apps-market.md#schreibrechte-auf-das-app-verzeichnis).
