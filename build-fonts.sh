#!/usr/bin/env bash
#
# Legt die beiden Schriften des Entwurfs lokal ab (CSP-konform, zur Laufzeit
# keine Anfragen an Dritte).
#
# Vorgeschichte, damit der Fehler nicht zurueckkommt:
#
# Die alte Fassung las Googles Blatt und wollte den lateinischen Block am
# Kommentar davor erkennen -- suchte ihn aber INNERHALB des Blocks
# (@font-face\s*{[^}]*}). Gefunden wurde nie einer, also griff die Vorgabe
# 'latin' und damit der erste Block: bei Google der kyrillische. Ergebnis war
# eine Inter.woff2 mit 149 kyrillischen Zeichen und aus dem Basis-Latein genau
# einem "A" -- jeder Text fiel stumm auf die Systemschrift zurueck.
#
# Beim Reparieren kam heraus: Google liefert diesem Skript inzwischen weder
# Subset-Kommentare noch unicode-range, sondern eine einzelne TrueType je
# Schnitt -- und auch die enthaelt kein Basis-Latein. Der Parser allein haette
# den Fehler also nicht behoben.
#
# Bezogen wird deshalb von fontsource (dieselben Schriften, gleiche Lizenz,
# stabile Adressen, fertige lateinische Subsets).
#
# Zum Cache: Der Schnitt im Dateinamen trennt nur die Schnitte voneinander,
# er ist KEIN Inhaltsstempel – eine ausgetauschte Schrift behält ihre Adresse.
# Getragen wird der Wechsel von der .htaccess: woff2 fällt dort unter
# "max-age=604800" OHNE 'immutable' (anders als css/js, die ein halbes Jahr
# immutable stehen und deshalb den ?v=-Stempel der Blätter brauchen). Eine
# ersetzte Schrift ist also nach spätestens einer Woche überall angekommen und
# lässt sich vorher per Neuladen mit leerem Cache erzwingen. Muss es schneller
# gehen, gehört ein Inhaltsstempel in den Dateinamen – dann müssen Blatt und
# Preload-Adresse mitgezogen werden.
#
# Voraussetzung: python3 mit fonttools (nur fuer die Gegenprobe).
#
set -e
cd "$(dirname "$0")"

# Familie | Zielordner | Blatt | CSS-Name | fontsource-Paket | Schnitte
#
# Die Schnitte sind die, die das Redesign wirklich setzt: Inter traegt
# Fliesstext (400), Hervorhebungen (500) und Spaltenkoepfe (600), Jakarta die
# Ueberschriften (500/600/700). Mehr zu laden hiesse nur, mehr zu uebertragen.
schriften=(
  "inter|core/fonts/inter|core/css/fonts-inter.css|Inter|inter|400 500 600"
  "jakarta|core/fonts/jakarta|core/css/fonts-jakarta.css|Plus Jakarta Sans|plus-jakarta-sans|500 600 700"
)

for eintrag in "${schriften[@]}"; do
  IFS='|' read -r kurz ordner blatt familie paket schnitte <<< "$eintrag"

  mkdir -p "$ordner"
  rm -f "$ordner"/*.woff2

  {
    echo "/* $familie -- lokal gehostet (CSP), lateinischer Zeichensatz."
    echo "   Erzeugt von build-fonts.sh. Nicht von Hand aendern. */"
  } > "$blatt"

  for schnitt in $schnitte; do
    datei="$paket-latin-$schnitt-normal.woff2"
    ziel="$ordner/${familie// /}-$schnitt.woff2"
    url="https://cdn.jsdelivr.net/npm/@fontsource/$paket@5/files/$datei"

    code=$(curl -sS -L -o "$ziel" -w '%{http_code}' "$url")
    if [ "$code" != "200" ]; then
      echo "FEHLER: $url -> HTTP $code" >&2
      exit 1
    fi

    rel="../fonts/$kurz/$(basename "$ziel")"
    cat >> "$blatt" <<EOF
@font-face {
  font-family: '$familie';
  font-style: normal;
  font-weight: $schnitt;
  font-display: swap;
  src: url('$rel') format('woff2');
}
EOF
  done

  echo "$familie: $(echo $schnitte | wc -w) Schnitte -> $blatt"
done

echo
echo "Gegenprobe:"
python3 - <<'PY'
import glob
from fontTools.ttLib import TTFont

probe = 'azAZ09äöüß€'
fehler = 0
for pfad in sorted(glob.glob('core/fonts/*/*.woff2')):
    cmap = TTFont(pfad).getBestCmap()
    ok = all(ord(x) in cmap for x in probe)
    if not ok:
        fehler += 1
    print('%s %-46s %4d Zeichen' % ('ok  ' if ok else 'FEHL', pfad, len(cmap)))
raise SystemExit(1 if fehler else 0)
PY
