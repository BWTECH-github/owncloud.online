#!/bin/bash
# Zieht geaenderte Dateien aus dem Arbeitsbaum in die schnelle Instanz nach.
#
# Die Instanz unter /opt/oco-schnell ist eine KOPIE, kein Arbeitsbaum - das ist
# der Preis fuer die Geschwindigkeit (ext4 statt /mnt/c). Wer im Repo etwas
# aendert, sieht es dort erst nach diesem Aufruf.
#
# Aufruf:  bash nachziehen-18130.sh core/css/foo.css apps/files/js/bar.js ...
#          bash nachziehen-18130.sh --alle-css-js     (alle geaenderten CSS/JS)
set -euo pipefail
QUELLE=/mnt/c/git/owncloud.online-redesign
ZIEL=/opt/oco-schnell

if [ "${1:-}" = "--alle-css-js" ]; then
	cd "$QUELLE"
	# Alles, was git als geaendert kennt, plus die Minifikate dazu - und der
	# Build-Stempel, sonst behielten die Browser die alten Blaetter (?v=).
	mapfile -t DATEIEN < <(git status --porcelain | awk '{print $2}' | grep -E '\.(css|js|php)$|^core/asset-stamp$' || true)
else
	DATEIEN=("$@")
fi

if [ ${#DATEIEN[@]} -eq 0 ]; then
	echo "nichts nachzuziehen"
	exit 0
fi

for f in "${DATEIEN[@]}"; do
	if [ -f "$QUELLE/$f" ]; then
		sudo mkdir -p "$(dirname "$ZIEL/$f")"
		sudo cp "$QUELLE/$f" "$ZIEL/$f"
		sudo chown www-data:www-data "$ZIEL/$f"
		echo "  $f"
	fi
done
echo "${#DATEIEN[@]} Datei(en) nachgezogen."

# Opcache haelt uebersetzten Code bis zu 60 Sekunden (revalidate_freq). Damit
# eine Aenderung sofort sichtbar ist, wird FPM neu geladen - das leert ihn.
sudo service php8.4-fpm reload
echo "FPM neu geladen - Aenderung ist sofort sichtbar."
