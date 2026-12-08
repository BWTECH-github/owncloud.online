# Datenbank

owncloud.online läuft mit MariaDB/MySQL, PostgreSQL oder SQLite. Für den
produktiven Betrieb ist **MariaDB** die getestete Standardvariante; SQLite ist
nur für lokale Tests geeignet und bricht bei mehreren gleichzeitigen Zugriffen
ein.

## Empfohlene Einstellungen (MariaDB/MySQL)

Die Datenbank muss `utf8mb4` verwenden, sonst scheitern Dateinamen mit Emojis
oder seltenen Zeichen:

```sql
CREATE DATABASE owncloud_online
  CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
```

In `config.php` gehört dazu:

```php
'dbtype' => 'mysql',
'mysql.utf8mb4' => true,
```

Prüfen, ob eine bestehende Instanz schon umgestellt ist (erwartete Ausgabe:
`true`):

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ config:system:get mysql.utf8mb4
```

Die Umstellung selbst erledigt `db:convert-mysql-charset`: Der Befehl prüft, ob
der Datenbankserver `utf8mb4` kann, setzt `mysql.utf8mb4` in `config.php` und
wandelt alle Tabellen um. Vorher eine Sicherung anlegen und den Wartungsmodus
einschalten:

```bash
sudo -u www-data php8.4 /var/www/owncloud.online/occ maintenance:mode --on
sudo -u www-data php8.4 /var/www/owncloud.online/occ db:convert-mysql-charset
sudo -u www-data php8.4 /var/www/owncloud.online/occ maintenance:mode --off
```

## Von SQLite auf MariaDB umstellen

Eine Umwandlung an Ort und Stelle gibt es in dieser Fassung nicht. Der frühere
Befehl `db:convert-type` ist entfernt (Changelog: „This experimental command is
untested and unsupported and therefore removed."). Planen Sie MariaDB schon bei
der Installation ein.

Für eine bestehende SQLite-Instanz bleibt nur eine Neuinstallation mit MariaDB
und ein neuer Scan der Dateien. Dabei geht alles verloren, was nur in der
Datenbank steht, etwa Freigaben, Kommentare, Tags und App-Einstellungen. Den
Ablauf und die vollständige Liste beschreibt
[Umzug auf einen anderen Server](migration.md#sonderfall-wechsel-des-datenbanktyps).

## Wartung

Indizes und Spalten legt der Server über Migrationen an; einen eigenen Befehl
zum Nachziehen fehlender Indizes gibt es nicht.

```bash
# Migrationsstand ansehen
sudo -u www-data php8.4 /var/www/owncloud.online/occ migrations:status core

# ausstehende Migrationen ausführen
sudo -u www-data php8.4 /var/www/owncloud.online/occ migrations:migrate core

# einzelne Migration nachziehen
sudo -u www-data php8.4 /var/www/owncloud.online/occ migrations:execute core <Version>
```

!!! warning "Migrationen nach jedem Update"
    Nach einem Code-Update muss `occ upgrade` laufen. Fehlen die Migrationen,
    erwartet der Code Spalten, die es in der Datenbank noch nicht gibt — die
    Instanz antwortet dann an einzelnen Stellen mit Fehler 500. Siehe
    [Serverprotokoll und Fehlermeldungen](logging.md).

## Backup und Wiederherstellung

```bash
# Sicherung
mysqldump --single-transaction -u root -p owncloud_online > /root/oco-db-$(date +%F).sql

# Wiederherstellung (Instanz vorher in den Wartungsmodus)
mysql -u root -p owncloud_online < /root/oco-db-2026-08-06.sql
```

Datenbank- und Datensicherung gehören immer zum selben Zeitpunkt — sonst
verweisen Metadaten auf Dateien, die es nicht (mehr) gibt. Vollständiger Ablauf
unter [Backups und Updates](backups-updates.md).

## Häufige Probleme

| Symptom | Ursache und Abhilfe |
| --- | --- |
| „Fehler 500" nach einem Update | Migrationen fehlen → `occ upgrade` |
| Dateinamen mit Emojis schlagen fehl | Datenbank nicht auf `utf8mb4` → `db:convert-mysql-charset` |
| Sehr langsame Dateilisten | Indizes fehlen, weil Migrationen nicht gelaufen sind → `occ migrations:status core`, dann `occ migrations:migrate core` |
| „Database is locked" | SQLite im Mehrbenutzerbetrieb → mit MariaDB neu installieren, siehe oben |
| Verbindungsabbrüche unter Last | `max_connections` der Datenbank und PHP-FPM-Poolgröße aufeinander abstimmen, siehe [Performance](performance.md) |
