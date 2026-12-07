#!/bin/bash
#
# Legt einen Datenbestand an, der fuer Messungen taugt: eine Dateiliste mit
# mehr als einer Zeile, ein paar Ordner und Bilder fuer die Vorschau.
#
# Aufruf (aus WSL):  bash tests/visual/testdaten.sh
#
set -e
WURZEL="${OC_ROOT:-/mnt/c/git/owncloud.online-redesign}"
DATEN="${OC_DATA:-/root/oco-neu-data}"
KONTO="${OC_USER:-admin}"

ZIEL="$DATEN/$KONTO/files"
mkdir -p "$ZIEL/probe-ordner-eins" "$ZIEL/probe-ordner-zwei"

for i in $(seq 1 40); do
	echo "Inhalt der Probe $i" > "$ZIEL/probe-$i.txt"
done

# Ein paar Bilder, damit die Vorschau ueberhaupt etwas zu tun bekommt. Ein
# 1x1-PNG genuegt: gemessen wird, ob angefordert wird, nicht wie gross.
PNG='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
for i in $(seq 1 6); do
	echo "$PNG" | base64 -d > "$ZIEL/probe-bild-$i.png"
done

cd "$WURZEL"
php occ files:scan "$KONTO" | tail -3
