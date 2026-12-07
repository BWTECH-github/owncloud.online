#!/bin/bash
#
# Startet den Entwicklungsserver der Testinstanz neu.
#
# Zwei Dinge, die sonst Stunden kosten:
#   - Ohne Neustart hält der Opcache alte PHP-Vorlagen fest; eine Änderung am
#     Template wirkt dann scheinbar nicht.
#   - Ohne Worker bedient der eingebaute Server nur eine Anfrage zur Zeit: die
#     Seite lädt, ihr eigener AJAX-Aufruf kommt nie dran, die Liste bleibt leer.
#
# Aufruf (aus WSL):  bash tests/visual/instanz-server-neu.sh
#
WURZEL="${OC_ROOT:-/mnt/c/git/owncloud.online-redesign}"
cd "$WURZEL" || exit 1

# 18121 ist die ALTE Entwicklerinstanz aus dem Arbeitsbaum. Die schnelle Instanz
# 18130 laeuft unter nginx/fpm aus /opt/oco-schnell - fuer die ist nicht dieses
# Skript zustaendig, sondern instanz-schnell-neu.sh. Ein "php -S" auf 18130
# wuerde am belegten Port scheitern.
ADRESSE="${OC_LISTEN:-127.0.0.1:18121}"

pkill -f "$ADRESSE" 2>/dev/null
sleep 1
PHP_CLI_SERVER_WORKERS=6 nohup php -d opcache.enable=0 -S "$ADRESSE" -t . \
	> /tmp/oco-server.log 2>&1 &
sleep 2
curl -s -o /dev/null -w "Server antwortet: %{http_code}\n" "http://$ADRESSE/index.php/login"
