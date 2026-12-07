#!/bin/bash
# Behebt den 403 auf /apps/<name>/.
#
# Ursache: "try_files $uri $uri/ /index.php$request_uri" findet unter
# /apps/dashboard/ ein ECHTES Verzeichnis im Dateisystem. nginx versucht dann
# ein Verzeichnislisting, das verboten ist - und antwortet mit 403, statt die
# Anfrage an ownCloud weiterzureichen.
#
# Die laufenden Instanzen loesen es mit "rewrite ^ /index.php$uri" - jede
# Anfrage, die kein Treffer der vorherigen Bloecke ist, geht an den
# Front-Controller, ohne dass nginx vorher im Dateisystem nachsieht.
set -euo pipefail
PORT=18130

sudo python3 - <<'PY'
import io
p = '/etc/nginx/sites-available/oco-schnell'
s = io.open(p, encoding='utf-8').read()
alt = '    location / { try_files $uri $uri/ /index.php$request_uri; }'
neu = ('    # Kein try_files: unter /apps/<name>/ liegt ein echtes Verzeichnis, und\n'
       '    # nginx antwortet darauf mit 403 (Listing verboten), statt an ownCloud\n'
       '    # weiterzureichen. Der Front-Controller bekommt alles, was die Bloecke\n'
       '    # darueber nicht schon beantwortet haben.\n'
       '    location / {\n'
       '        rewrite ^ /index.php$uri;\n'
       '    }')
assert alt in s, 'Zeile nicht gefunden'
io.open(p, 'w', encoding='utf-8', newline='\n').write(s.replace(alt, neu, 1))
print('location / ersetzt')
PY

# Auch die Regel fuer statische Dateien darf nicht ins Leere greifen: sie liegt
# VOR location / und faengt css/js/svg ab. try_files ist dort richtig, weil es
# echte Dateien sind - nur der Rueckfall muss an den Front-Controller gehen.
sudo nginx -t
sudo service nginx reload
echo "nginx neu geladen"
