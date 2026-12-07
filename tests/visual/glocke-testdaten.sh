#!/bin/bash
# Testdaten fuer pruefe-glocke.js auf der schnellen Instanz (/opt/oco-schnell).
#
# Aufruf (in WSL):
#   bash glocke-testdaten.sh vorbereiten        Bruteforce-Tabelle leeren, alle
#                                               Benachrichtigungen von admin loeschen
#   bash glocke-testdaten.sh erzeugen BETREFF [LINK] [NACHRICHT]
#
# Laeuft ueber occ als www-data. Betreff ohne Leerzeichen halten: der Aufruf
# kommt aus node ueber wsl.exe, jede weitere Quoting-Schale kostet.
#
# @copyright Copyright (c) 2026, BW-Tech GmbH
# @license AGPL-3.0
set -euo pipefail
ZIEL=${OC_ZIEL:-/opt/oco-schnell}
cd "$ZIEL"
case "${1:-}" in
	vorbereiten)
		sudo -u www-data php8.4 -r '
			require "lib/base.php";
			$db = \OC::$server->getDatabaseConnection();
			$db->executeStatement("DELETE FROM *PREFIX*bruteforce_attempts");
			$n = $db->executeStatement("DELETE FROM *PREFIX*notifications WHERE user = ?", ["admin"]);
			echo "Bruteforce geleert, $n Benachrichtigungen von admin geloescht\n";
		'
		;;
	erzeugen)
		BETREFF=${2:?Betreff fehlt}
		LINK=${3:-}
		NACHRICHT=${4:-}
		ARGS=(notifications:generate -u admin)
		if [ -n "$LINK" ]; then
			ARGS+=(-l "$LINK")
		fi
		ARGS+=("$BETREFF")
		if [ -n "$NACHRICHT" ]; then
			ARGS+=("$NACHRICHT")
		fi
		sudo -u www-data php8.4 occ "${ARGS[@]}" > /dev/null
		echo "erzeugt: $BETREFF"
		;;
	*)
		echo "Aufruf: $0 vorbereiten | erzeugen BETREFF [LINK] [NACHRICHT]" >&2
		exit 2
		;;
esac
