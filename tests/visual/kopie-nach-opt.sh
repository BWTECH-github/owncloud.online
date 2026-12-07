#!/bin/bash
# Spiegelt den Arbeitsbaum ins Linux-Dateisystem.
#
# tar statt rsync: rsync geht Datei fuer Datei ueber die WSL-Grenze und braucht
# fuer die rund 20000 Dateien laenger als jedes Zeitlimit - zwei Anlaeufe sind
# daran gescheitert und haben einen halben Baum hinterlassen (lib/public/
# Constants.php fehlte, die Installation brach ab). tar schiebt alles in EINEM
# Strom.
set -euo pipefail
QUELLE=/mnt/c/git/owncloud.online-redesign
ZIEL=/opt/oco-schnell

echo "Alten, unvollstaendigen Spiegel entfernen..."
sudo rm -rf "$ZIEL"
sudo mkdir -p "$ZIEL"

echo "Kopieren..."
cd "$QUELLE"
# config/config.php bleibt draussen: sie gehoert der alten Instanz und wuerde
# die Neuinstallation als "schon eingerichtet" abbrechen lassen.
tar --exclude=.git --exclude=./data --exclude=node_modules \
	--exclude=./tests/visual --exclude=.github --exclude=./config/config.php \
	-cf - . | sudo tar -C "$ZIEL" -xf -

sudo chown -R www-data:www-data "$ZIEL"
echo "Dateien: $(sudo find "$ZIEL" -type f | wc -l)"
echo "Groesse: $(sudo du -sh "$ZIEL" | cut -f1)"
if sudo test -f "$ZIEL/lib/public/Constants.php"; then
	echo "Constants.php DA - Spiegel vollstaendig"
else
	echo "FEHLT: Constants.php - Spiegel unvollstaendig"
	exit 1
fi
