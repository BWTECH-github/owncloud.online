# Backups und Updates

Backups müssen vor jedem Core- oder Plugin-Update erstellt werden.

## Backup

```bash
systemctl stop apache2
systemctl stop php8.4-fpm

tar -czf /root/owncloud-online-code-$(date +%F).tar.gz /var/www/owncloud.online
tar -czf /root/owncloud-online-data-$(date +%F).tar.gz /var/owncloud-online-data
mysqldump -u root -p owncloud_online > /root/owncloud-online-db-$(date +%F).sql

systemctl start php8.4-fpm
systemctl start apache2
```

## Update-Ablauf

Das neue Release wie unter
[Installation auf einem Linux-Server](../installation/linux-server.md#herunterladen)
herunterladen, die Prüfsumme vergleichen und das Programmverzeichnis damit
ersetzen. `config/config.php` und die Apps unter `apps-external/` bleiben
erhalten.

Danach:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ upgrade
sudo -u www-data php8.4 /var/www/owncloud.online/occ maintenance:repair
sudo -u www-data php8.4 /var/www/owncloud.online/occ app:list
```

### Update von 11.0 auf 11.1: Apps aus dem Marktplatz

Die Apps aus dem Marktplatz haben für jede Linie eigene Versionen, zum Beispiel
activity 2.8 für 11.0 und 3.0 für 11.1. `occ upgrade` holt beim Wechsel auf 11.1
die 11.1-Versionen gleich mit, wenn der Server den Marktplatz erreicht und
`upgrade.automatic-app-update` nicht auf `false` steht. Das gilt ab 11.1.2;
11.1.1 ließ die Apps noch auf ihrer 11.0-Version stehen. Instanzen, die mit
11.1.1 von 11.0 gekommen sind, bekommen die 11.1-Versionen mit dem Update auf
11.1.2. Danach prüfen, ob noch eine App ein Update anbietet:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ market:upgrade --list
```

Steht dort noch etwas, die Updates einspielen:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ market:upgrade --all --major
```

Ohne Zugang zum Marktplatz die Pakete von Hand einspielen, siehe
[Apps verwalten](apps-market.md).

### Wartungsmodus vor dem Austausch von Theme-Apps

Bis owncloud.online 11.0.11 lud der Kern Apps vom Typ `theme` (etwa
`theme-owncloudonline`), `session` und `license` schon beim Start jeder Anfrage,
auch beim Start von `occ` selbst. Wurde ein solches App-Verzeichnis durch eine
Version mit geänderter Haupt- oder Nebenversion ersetzt (etwa 1.2.x auf 3.0.0),
brach **jeder** `occ`-Aufruf mit `OC\NeedsUpdateException` ab, also auch das
`occ upgrade`, das die Lage auflösen soll:

```text
An unhandled exception has been thrown:
OC\NeedsUpdateException in lib/private/legacy/app.php:194
```

Seit 11.0.12 lädt der Kern diese Apps erst, wenn kein Update mehr aussteht, und
`occ upgrade` läuft durch. Patch-Versionen waren nie betroffen.

Unabhängig von der Version gilt beim automatisierten Ausrollen: Wartungsmodus
**vor** dem Austausch eines App-Verzeichnisses einschalten. Im Wartungsmodus
überspringt `OC_App::loadApps()` das Laden der Apps, `occ` startet also auch auf
älteren Versionen:

```bash
sudo -u www-data php8.4 occ maintenance:mode --on
# erst jetzt das neue App-Verzeichnis einspielen
sudo -u www-data php8.4 occ upgrade
sudo -u www-data php8.4 occ maintenance:mode --off
```

Ist `occ` schon blockiert, weil das Verzeichnis bereits getauscht wurde, hilft
der direkte Eintrag in `config/config.php`:

```php
'maintenance' => true,
```

Bricht ein App-Update ab, weil die Datenbank eine **neuere** Version meldet als
der ausgerollte Code, ist ein falsches oder älteres Paket ausgeliefert worden.
Die Meldung nennt beide Versionen; die in der Datenbank vermerkte Version bleibt
dabei unverändert. Richtiges Paket nachliefern und erneut aktualisieren.

## Rollback

1. Wartungsmodus aktivieren.
2. Code-Backup zurückspielen.
3. Datenbankdump zurückspielen.
4. Data-Verzeichnis zurückspielen.
5. `occ maintenance:repair` ausführen.
6. Wartungsmodus deaktivieren.

```bash
sudo -u www-data php8.4 occ maintenance:mode --on
sudo -u www-data php8.4 occ maintenance:mode --off
```
