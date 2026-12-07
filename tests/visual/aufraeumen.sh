#!/bin/bash
#
# Entfernt die Spuren der Pruefskripte aus der Testinstanz - ueber WebDAV,
# nicht ueber das Dateisystem.
#
# Ein "rm" im Datenverzeichnis laesst den Dateicache mit Eintraegen zurueck,
# die es nicht mehr gibt; danach zeigt die Oberflaeche Reste oder gar nichts.
# Der Weg ueber WebDAV nimmt den Cache mit.
#
# Aufruf (aus WSL):  OC_PASSWORD='...' bash tests/visual/aufraeumen.sh
#
set -e
BASIS="${OC_URL:-http://127.0.0.1:18130}"
KONTO="${OC_USER:-admin}"

if [ -z "${OC_PASSWORD:-}" ]; then
	echo "OC_PASSWORD fehlt. Aufruf: OC_PASSWORD='...' bash tests/visual/aufraeumen.sh" >&2
	exit 2
fi

DAV="$BASIS/remote.php/dav/files/$KONTO"
# screens-probe ist die Probendatei aus pruefe-screens.js; sie trägt einen
# öffentlichen Link, den nur das Löschen der Datei wieder mitnimmt.
MUSTER='^(s3-|probe-|e7-|oco-|loeschprobe-|geteilt-|b9-|csp-probe|xss-probe|konflikt-probe|screens-probe|Testordner|zieh-)'

# Antwort und HTTP-Code in einem Zug holen. Ohne diese Prüfung endete eine
# Fehlanmeldung stumm: die 401-Seite enthält keine <d:href>, das letzte grep
# der Kette lieferte 1, und "set -e" beendete das Skript wortlos mit 1 – nicht
# zu unterscheiden von "nichts aufzuräumen".
antwort=$(curl -s -u "$KONTO:$OC_PASSWORD" -X PROPFIND -H 'Depth: 1' \
	-w '\n%{http_code}' "$DAV/") || true
code="${antwort##*$'\n'}"
rumpf="${antwort%$'\n'*}"

if [ "$code" != "207" ]; then
	echo "PROPFIND auf $DAV/ fehlgeschlagen (HTTP $code)." >&2
	echo "Adresse, Konto und OC_PASSWORD prüfen." >&2
	exit 2
fi

# grep endet mit 1, wenn das Verzeichnis leer ist. Das ist kein Fehler, darf
# also unter "set -e" nicht abbrechen.
namen=$(printf '%s' "$rumpf" \
	| grep -o '<d:href>[^<]*' | sed 's|<d:href>||' | sed "s|/remote.php/dav/files/$KONTO/||" \
	| sed 's|/$||' | grep -v '^$') || true

entfernt=0
fehler=0
for n in $namen; do
	klar=$(printf '%b' "${n//%/\x}")
	if printf '%s' "$klar" | grep -qE "$MUSTER"; then
		# curl meldet auch 403/423/500 als Erfolg, solange die Verbindung
		# stand. Gezählt wird deshalb nur, was der Server wirklich gelöscht
		# hat (204, notfalls 200/207).
		dcode=$(curl -s -u "$KONTO:$OC_PASSWORD" -X DELETE "$DAV/$n" \
			-o /dev/null -w '%{http_code}') || dcode=000
		case "$dcode" in
			2*) entfernt=$((entfernt+1)) ;;
			*)  echo "DELETE $klar fehlgeschlagen (HTTP $dcode)." >&2
			    fehler=$((fehler+1)) ;;
		esac
	fi
done

if [ "$fehler" -gt 0 ]; then
	echo "$entfernt Eintraege entfernt, $fehler Fehlschlaege."
	exit 1
fi

echo "$entfernt Eintraege entfernt."
