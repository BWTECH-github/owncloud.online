#!/bin/bash
#
# Liest oder setzt die Schalter der Spaltenauswahl in der Benutzerverwaltung.
#
# Sie liegen in der Datenbank (appconfig, App "core"), nicht im Browser - ein
# Prüflauf, der sie umlegt, verändert die Testinstanz dauerhaft. Deshalb
# dieses Skript: erst lesen, dann prüfen, danach zurückstellen.
#
#   bash tests/visual/spaltenschalter.sh lesen
#   bash tests/visual/spaltenschalter.sh setzen "false false false true false false"
#
WURZEL="${OC_ROOT:-/mnt/c/git/owncloud.online-redesign}"
cd "$WURZEL" || exit 1
SCHLUESSEL="umgmt_show_is_enabled umgmt_show_storage_location umgmt_show_creation_time umgmt_show_last_login umgmt_show_email umgmt_show_backend"

if [ "$1" = "setzen" ]; then
	set -- $2
	for k in $SCHLUESSEL; do
		php occ config:app:set core "$k" --value="$1" > /dev/null
		echo "$k = $1"
		shift
	done
	exit 0
fi

for k in $SCHLUESSEL; do
	w=$(php occ config:app:get core "$k" 2>/dev/null)
	echo "$k = ${w:-false}"
done
