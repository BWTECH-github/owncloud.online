#!/bin/bash
#
# Meldet Minifikate, die nicht zu ihrer Quelle passen.
#
# Der Server liefert .min.css und .min.js aus, sobald sie neben der Quelle
# liegen -- und die Adresse ändert sich dabei nicht. Ein Minifikat, das eine
# Runde zu alt ist, wird deshalb stillschweigend ausgeliefert: die Quelle
# stimmt, die Oberfläche verhält sich trotzdem wie vorgestern. Genau so lief
# apps/files/js/app.min.js eine Weile ohne _viewerObserver.
#
# Verglichen werden Prüfsummen, nicht der Git-Status: unter WSL sieht git auf
# /mnt/c wegen der Zeilenenden Dateien als geändert, die es nicht sind (die
# eingecheckten Vendor-Minifikate). Wer danach ginge, bekäme jedes Mal
# denselben falschen Alarm.
#
# Aufruf:  bash build/pruefe-minifikate.sh
# Rückgabe: 0 alles passend, 1 mindestens eine Datei veraltet,
#           2 der Minifizierer selbst ist gescheitert (Aussage unbrauchbar).
#
set -u
cd "$(dirname "$0")/.."

VORHER=$(mktemp)
NACHHER=$(mktemp)
# Auch die bereinigte Kopie des Minifizierers kommt aus mktemp: ein fester
# Name in einem für alle schreibbaren /tmp lässt sich vorbelegen, und diese
# Prüfung würde die fremde Datei ausführen. mktemp legt privat und mit
# unvorhersagbarem Namen an.
SKRIPT=$(mktemp)
trap 'rm -f "$VORHER" "$NACHHER" "$SKRIPT"' EXIT

summen() {
	find core settings apps apps-external -name '*.min.css' -o -name '*.min.js' 2>/dev/null \
		| grep -v node_modules \
		| sort \
		| xargs md5sum 2>/dev/null
}

summen > "$VORHER"

# tr entfernt die CR: unter WSL trägt die Datei auf /mnt/c CRLF, bash stolpert
# sonst über das \r am Zeilenende.
tr -d '\r' < build/minify-assets.sh > "$SKRIPT"
if ! bash "$SKRIPT" . > /dev/null 2>&1; then
	echo "FEHLER: build/minify-assets.sh ist nicht durchgelaufen." >&2
	echo "Ohne frisch erzeugte Minifikate sagt der Prüfsummenvergleich nichts aus." >&2
	exit 2
fi

summen > "$NACHHER"

ABWEICHEND=$(diff "$VORHER" "$NACHHER" | grep '^>' | awk '{print $3}')
if [ -z "$ABWEICHEND" ]; then
	echo "Alle Minifikate passen zu ihrer Quelle."
	exit 0
fi

echo "Veraltete Minifikate (neu erzeugt, bitte einchecken):"
echo "$ABWEICHEND"
exit 1
