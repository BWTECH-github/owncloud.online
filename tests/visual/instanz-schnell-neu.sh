#!/bin/bash
# Baut eine SCHNELLE Testinstanz des Redesigns - so nah an einem echten Server
# wie es lokal geht.
#
# Warum nicht php -S wie bisher: der eingebaute Server ist ein einzelner Prozess
# ohne Opcache. PHP uebersetzt dort bei JEDER Anfrage jede Datei neu, und weil
# der Code unter /mnt/c liegt, kommt der langsame Dateizugriff von WSL2 dazu.
# Gemessen wurden 48 Sekunden bis eine Dateiliste stand.
#
# Diese Instanz nutzt stattdessen:
#   - nginx + php-fpm       mehrere Arbeiter, echte Prozessverwaltung
#   - Opcache               uebersetzter Code bleibt im Speicher
#   - Code im ext4          /opt statt /mnt/c, kein Umweg ueber das Windows-Dateisystem
#   - MariaDB               statt sqlite, das bei jedem Schreibzugriff die Datei sperrt
#   - Redis                 fuer Zwischenspeicher und Dateisperren
set -euo pipefail

PORT=18130
ZIEL=/opt/oco-schnell
DATEN=/opt/oco-schnell-data
QUELLE=/mnt/c/git/owncloud.online-redesign
DB=oco_schnell
DBUSER=oco_schnell
DBPASS='Schnell-2026!'
ADMIN=admin
ADMINPASS='Redesign-2026!'

echo "== 1/7 Code ins Linux-Dateisystem spiegeln =="
sudo mkdir -p "$ZIEL" "$DATEN"
# --delete haelt die Kopie sauber; .git und data bleiben draussen, sie gehoeren
# nicht zur Auslieferung und kosten nur Zeit.
sudo rsync -a --delete \
	--exclude '.git' --exclude 'data' --exclude 'node_modules' \
	--exclude 'tests/visual' --exclude '.github' \
	"$QUELLE/" "$ZIEL/"
sudo chown -R www-data:www-data "$ZIEL" "$DATEN"

echo "== 2/7 Datenbank anlegen =="
sudo mariadb -e "DROP DATABASE IF EXISTS $DB;
	CREATE DATABASE $DB CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
	CREATE USER IF NOT EXISTS '$DBUSER'@'localhost' IDENTIFIED BY '$DBPASS';
	GRANT ALL ON $DB.* TO '$DBUSER'@'localhost';
	FLUSH PRIVILEGES;"

echo "== 3/7 Opcache fuer FPM schaerfen =="
# Die Vorgaben sind fuer geteilte Webhoster gedacht. Auf einem Server, der EINE
# Anwendung traegt, darf der Zwischenspeicher deutlich groesser sein - ownCloud
# bringt ueber 20000 PHP-Dateien mit, und die Vorgabe von 10000 Eintraegen
# reicht dafuer nicht: ist der Speicher voll, wirft Opcache alles weg und faengt
# von vorn an.
sudo tee /etc/php/8.4/fpm/conf.d/99-oco-schnell.ini >/dev/null <<'INI'
opcache.enable=1
opcache.memory_consumption=512
opcache.interned_strings_buffer=32
opcache.max_accelerated_files=50000
opcache.revalidate_freq=60
opcache.save_comments=1
; validate_timestamps=1 bleibt an: sonst muesste FPM nach jeder Codeaenderung
; von Hand neu geladen werden. revalidate_freq=60 heisst, dass hoechstens
; einmal pro Minute nachgesehen wird - das kostet fast nichts.
opcache.validate_timestamps=1
opcache.jit=tracing
opcache.jit_buffer_size=128M
realpath_cache_size=8M
realpath_cache_ttl=600
memory_limit=1024M
upload_max_filesize=16G
post_max_size=16G
max_execution_time=3600
INI

echo "== 4/7 Eigener FPM-Pool mit mehr Arbeitern =="
# Ein eigener Pool, damit die uebrigen Instanzen unberuehrt bleiben.
sudo tee /etc/php/8.4/fpm/pool.d/oco-schnell.conf >/dev/null <<INI
[oco-schnell]
user = www-data
group = www-data
listen = /run/php/php8.4-fpm-oco-schnell.sock
listen.owner = www-data
listen.group = www-data
; static statt dynamic: die Arbeiter stehen sofort bereit, statt bei der ersten
; Anfrage erst erzeugt zu werden. Auf einer Testmaschine ist das der Unterschied
; zwischen "erster Aufruf dauert" und "erster Aufruf ist schon schnell".
pm = static
pm.max_children = 12
pm.max_requests = 0
php_admin_value[memory_limit] = 1024M
INI

echo "== 5/7 nginx-Blatt =="
sudo tee /etc/nginx/sites-available/oco-schnell >/dev/null <<NGINX
server {
    listen $PORT;
    listen [::]:$PORT;
    server_name 127.0.0.1 localhost;
    root $ZIEL;
    index index.php;

    client_max_body_size 16G;
    fastcgi_buffers 64 4K;
    # Grosse Antworten nicht auf die Platte auslagern.
    fastcgi_buffer_size 128k;
    fastcgi_busy_buffers_size 256k;

    gzip on;
    gzip_vary on;
    gzip_comp_level 4;
    gzip_min_length 256;
    gzip_types text/css text/javascript application/javascript application/json image/svg+xml;

    location = /robots.txt { allow all; log_not_found off; access_log off; }
    location = /.well-known/carddav { return 301 \$scheme://\$http_host/remote.php/dav; }
    location = /.well-known/caldav  { return 301 \$scheme://\$http_host/remote.php/dav; }

    location ~ ^/(?:build|tests|config|lib|3rdparty|templates|data)/ { deny all; }
    location ~ ^/(?:\.|autotest|occ|issue|indie|db_|console) { deny all; }

    location ~ ^/(?:index|remote|public|cron|core/ajax/update|status|ocs/v[12]|updater/.+|ocs-provider/.+|ocm-provider/.+)\.php(?:\$|/) {
        # Nicht gierig (.+?): sonst trennt nginx am LETZTEN .php der Anfrage.
        # Bei /index.php/apps/richdocuments/documents.php/index waere das
        # documents.php - SCRIPT_NAME zeigte auf eine Datei, die es nicht gibt,
        # und der Front-Controller warf "cannot be processed by the script".
        # docs/installation/linux-server.md hat die Form laengst richtig.
        fastcgi_split_path_info ^(.+?\.php)(/.*)\$;
        include fastcgi_params;
        fastcgi_param SCRIPT_FILENAME \$document_root\$fastcgi_script_name;
        fastcgi_param PATH_INFO \$fastcgi_path_info;
        fastcgi_param front_controller_active true;
        fastcgi_pass unix:/run/php/php8.4-fpm-oco-schnell.sock;
        fastcgi_intercept_errors on;
        fastcgi_request_buffering off;
        fastcgi_read_timeout 3600;
    }

    # Statisches mit langer Frist: der Browser fragt nicht jedes Mal nach.
    location ~ \.(?:css|js|svg|gif|png|jpg|ico|woff2?)\$ {
        try_files \$uri /index.php\$request_uri;
        add_header Cache-Control "public, max-age=15778463";
        access_log off;
    }

    location / { try_files \$uri \$uri/ /index.php\$request_uri; }
}
NGINX
sudo ln -sf /etc/nginx/sites-available/oco-schnell /etc/nginx/sites-enabled/oco-schnell
sudo nginx -t

echo "== 6/7 Dienste neu laden =="
sudo service php8.4-fpm restart
sudo service nginx reload

echo "== 7/7 Installieren =="
cd "$ZIEL"
sudo -u www-data php occ maintenance:install \
	--database mysql --database-name "$DB" \
	--database-user "$DBUSER" --database-pass "$DBPASS" \
	--admin-user "$ADMIN" --admin-pass "$ADMINPASS" \
	--data-dir "$DATEN"

# Redis fuer Zwischenspeicher und Sperren - ohne das schreibt ownCloud beides
# in die Datenbank, und Dateisperren werden bei jedem Zugriff angefasst.
sudo -u www-data php occ config:system:set memcache.local --value '\OC\Memcache\APCu'
sudo -u www-data php occ config:system:set memcache.locking --value '\OC\Memcache\Redis'
sudo -u www-data php occ config:system:set redis host --value 127.0.0.1
sudo -u www-data php occ config:system:set redis port --value 6379 --type integer
sudo -u www-data php occ config:system:set trusted_domains 1 --value "127.0.0.1:$PORT"
sudo -u www-data php occ config:system:set trusted_domains 2 --value "localhost:$PORT"
# Fertige Auslieferung: keine Fehlersuche, kein Nachdenken ueber Debug-Ausgaben.
sudo -u www-data php occ config:system:set debug --value false --type boolean
sudo -u www-data php occ config:system:set loglevel --value 2 --type integer
sudo -u www-data php occ config:system:set filelocking.enabled --value true --type boolean
# Hintergrundarbeit ueber den Systemdienst statt ueber die Seite - sonst haengt
# jeder Seitenaufruf an einer Aufgabe, die nichts mit ihm zu tun hat.
sudo -u www-data php occ background:cron

echo
echo "FERTIG"
echo "  Adresse:  http://127.0.0.1:$PORT"
echo "  Anmeldung: $ADMIN / $ADMINPASS"
echo "  Code:     $ZIEL   (ext4, nicht /mnt/c)"
echo "  Daten:    $DATEN"
