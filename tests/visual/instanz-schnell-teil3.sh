#!/bin/bash
# Letzter Teil: der Spiegel steht bereits unter /opt/oco-schnell. Statt erneut
# ueber 20000 Dateien zu gehen (das rsync ueber die Windows-Grenze war der
# Grund, warum die beiden vorigen Laeufe ins Zeitlimit liefen), werden nur die
# drei geaenderten Blaetter samt Minifikaten nachgezogen.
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

echo "== Die drei geaenderten Blaetter nachziehen =="
for f in apps/files/css/files.css apps/files/css/files.min.css \
	core/css/owncloud-online-screens.css core/css/owncloud-online-screens.min.css \
	core/css/owncloud-online-shell.css core/css/owncloud-online-shell.min.css; do
	sudo cp "$QUELLE/$f" "$ZIEL/$f"
done

echo "== Fremde Konfiguration entfernen =="
sudo rm -f "$ZIEL/config/config.php"
sudo mkdir -p "$DATEN"
sudo chown -R www-data:www-data "$ZIEL" "$DATEN"

echo "== Datenbank =="
sudo mariadb -e "DROP DATABASE IF EXISTS $DB;
	CREATE DATABASE $DB CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
	CREATE USER IF NOT EXISTS '$DBUSER'@'localhost' IDENTIFIED BY '$DBPASS';
	GRANT ALL ON $DB.* TO '$DBUSER'@'localhost';
	FLUSH PRIVILEGES;"

echo "== Opcache =="
sudo tee /etc/php/8.4/fpm/conf.d/99-oco-schnell.ini >/dev/null <<'INI'
opcache.enable=1
opcache.memory_consumption=512
opcache.interned_strings_buffer=32
opcache.max_accelerated_files=50000
opcache.revalidate_freq=60
opcache.save_comments=1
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

echo "== FPM-Pool =="
sudo tee /etc/php/8.4/fpm/pool.d/oco-schnell.conf >/dev/null <<'INI'
[oco-schnell]
user = www-data
group = www-data
listen = /run/php/php8.4-fpm-oco-schnell.sock
listen.owner = www-data
listen.group = www-data
pm = static
pm.max_children = 12
pm.max_requests = 0
php_admin_value[memory_limit] = 1024M
INI

echo "== nginx =="
sudo tee /etc/nginx/sites-available/oco-schnell >/dev/null <<NGINX
server {
    listen $PORT;
    listen [::]:$PORT;
    server_name 127.0.0.1 localhost;
    root $ZIEL;
    index index.php;

    client_max_body_size 16G;
    # 128 x 16k = 2 MB Gesamtpuffer. busy_buffers muss kleiner sein als die
    # Summe minus einen Puffer - mit 64 x 4K (= 256 K) war 256k genau zu gross
    # und nginx verweigerte den Start.
    fastcgi_buffers 128 16k;
    fastcgi_buffer_size 32k;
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

    # html/json/map MUESSEN hier stehen: die Suche laedt ihre Vorlage
    # /core/search/templates/part.results.html per XHR. Ohne html lief das
    # durch den Front-Controller, die unbekannte Route antwortete mit 302 zur
    # Startseite, jQuery folgte der Umleitung und fuegte die KOMPLETTE
    # Dashboard-Seite als "Vorlage" ein - alle Kopfskripte liefen erneut
    # (jQuery neunmal), saemtliche Ereignis-Handler waren weg: Neu-Knopf tot,
    # Zeilenmenues tot, Einstellungs-Links tot, Begruessung auf jeder Seite.
    location ~ \.(?:css|js|svg|gif|png|jpg|ico|woff2?|html|json|map)\$ {
        try_files \$uri /index.php\$request_uri;
        add_header Cache-Control "public, max-age=15778463";
        access_log off;
    }

    location / { try_files \$uri \$uri/ /index.php\$request_uri; }
}
NGINX
sudo ln -sf /etc/nginx/sites-available/oco-schnell /etc/nginx/sites-enabled/oco-schnell
sudo nginx -t

echo "== Dienste =="
sudo service php8.4-fpm restart
sudo service nginx reload

echo "== Installieren =="
cd "$ZIEL"
sudo -u www-data php occ maintenance:install \
	--database mysql --database-name "$DB" \
	--database-user "$DBUSER" --database-pass "$DBPASS" \
	--admin-user "$ADMIN" --admin-pass "$ADMINPASS" \
	--data-dir "$DATEN"

sudo -u www-data php occ config:system:set memcache.local --value '\OC\Memcache\APCu'
sudo -u www-data php occ config:system:set memcache.locking --value '\OC\Memcache\Redis'
sudo -u www-data php occ config:system:set redis host --value 127.0.0.1
sudo -u www-data php occ config:system:set redis port --value 6379 --type integer
sudo -u www-data php occ config:system:set trusted_domains 1 --value "127.0.0.1:$PORT"
sudo -u www-data php occ config:system:set trusted_domains 2 --value "localhost:$PORT"
sudo -u www-data php occ config:system:set debug --value false --type boolean
sudo -u www-data php occ config:system:set loglevel --value 2 --type integer
sudo -u www-data php occ background:cron

echo "== Ein paar Testdateien, damit die Listen nicht leer sind =="
sudo -u www-data mkdir -p "$DATEN/$ADMIN/files/Beispielordner"
for i in 1 2 3 4 5 6 7 8; do
	echo "Probeinhalt $i" | sudo -u www-data tee "$DATEN/$ADMIN/files/probe-$i.txt" >/dev/null
done
echo "Inhalt im Ordner" | sudo -u www-data tee "$DATEN/$ADMIN/files/Beispielordner/inhalt.txt" >/dev/null
sudo -u www-data php occ files:scan "$ADMIN" >/dev/null

echo
echo "FERTIG  http://127.0.0.1:$PORT   $ADMIN / $ADMINPASS"
