#!/usr/bin/env bash
#
# Generate .min.js / .min.css siblings for core and settings assets.
#
# TemplateLayout::preferMinified() serves a foo.min.js when it sits next to
# foo.js (scoped to SERVERROOT = core + settings only). This script produces
# those siblings. It is best-effort: if a minifier is unavailable or fails on a
# file, the original is copied verbatim to the .min name so a valid sibling
# always exists and nothing breaks — the page just ships unminified for that file.
#
# Re-run this whenever core/settings JS or CSS changes:
#   make minify-assets
# Bei reinen Sprachdatei-Aenderungen genuegt der Stempel:
#   node build/asset-stempel.js
#
# Modified by BW-Tech GmbH for owncloud.online.
set -uo pipefail

ROOT="${1:-.}"

have() { command -v "$1" >/dev/null 2>&1; }

# Prefer the versions pinned in build/package.json (build/node_modules) so the
# output is reproducible; fall back to a global install, then npx.
TERSER=""
if [ -x "$ROOT/build/node_modules/.bin/terser" ]; then TERSER="$ROOT/build/node_modules/.bin/terser"; elif have terser; then TERSER="terser"; elif have npx; then TERSER="npx --no-install terser"; fi
CLEANCSS=""
if [ -x "$ROOT/build/node_modules/.bin/cleancss" ]; then CLEANCSS="$ROOT/build/node_modules/.bin/cleancss"; elif have cleancss; then CLEANCSS="cleancss"; elif have clean-css-cli; then CLEANCSS="clean-css-cli"; elif have npx; then CLEANCSS="npx --no-install clean-css-cli"; fi

minify_js() {
  local f="$1" out="${1%.js}.min.js"
  if [ -n "$TERSER" ] && $TERSER "$f" -c -m -o "$out" 2>/dev/null && [ -s "$out" ]; then
    return 0
  fi
  cp "$f" "$out"
}

minify_css() {
  local f="$1" out="${1%.css}.min.css"
  if [ -n "$CLEANCSS" ] && $CLEANCSS -o "$out" "$f" 2>/dev/null && [ -s "$out" ]; then
    return 0
  fi
  cp "$f" "$out"
}

count=0

# Abgedeckt sind die Orte mit Dateien, die wir selbst pflegen: core/js und die
# Kernsuche (core/search/js, core/search/css) – letztere kam vorher
# unminifiziert beim Browser an –, settings sowie die Kern-Apps unter apps/.
#
# Bewusst NICHT abgedeckt, obwohl auch von dort Unminifiziertes ausgeliefert
# wird:
# - apps-external: Im Repository liegt dort nur market, und dessen einziges
#   Skript ist das fertige Bündel (siehe unten). Alles andere unter
#   apps-external sind Erweiterungen aus ihren eigenen Repositories - im
#   Arbeitsbaum einer Testinstanz ebenso wie beim Paketbau. Sie laufen auf
#   dem Testserver unminifiziert, so werden sie geprüft. Ein .min daneben
#   liefert preferMinified bevorzugt aus, ohne das Alter zu vergleichen: es
#   überlebte jede spätere Fassung der Erweiterung und wäre nie getestet.
#   Weder das git-status-Tor noch der Stempel sähen es, weil die Ordner
#   ignoriert sind.
# - core/l10n (115 Kataloge): beim größten, de.js mit 42 KB, bringt die
#   Minifizierung roh 3 KB und nach der aktiven gzip-Auslieferung noch
#   240 Byte. Das wiegt 115 mitzupflegende .min-Geschwister nicht auf, die bei
#   jeder Übersetzungsaktualisierung still veralten können.
# - core/vendor als GANZES (1117 JS-Dateien): core/js/core.json lädt fast
#   überall die mitgelieferten .min-Fassungen. Ein Verzeichniseintrag hier
#   erzeugte tausend Dateien für den Nutzen von fünf. Die fünf, die der
#   Server wirklich unminifiziert ausliefert, stehen deshalb weiter unten
#   einzeln aufgeführt (VENDOR_DATEIEN / VENDOR_BLAETTER) - gezielt Datei
#   für Datei, wie es hier schon vorgesehen war.
JS_ORTE=("$ROOT"/core/js "$ROOT"/core/search/js "$ROOT"/settings/js "$ROOT"/apps/*/js)
CSS_ORTE=("$ROOT"/core/css "$ROOT"/core/search/css "$ROOT"/settings/css "$ROOT"/apps/*/css)

for dir in "${JS_ORTE[@]}"; do
  [ -d "$dir" ] || continue
  while IFS= read -r -d '' f; do
    case "$f" in */tests/*) continue;; esac
    # Manche Bibliotheken liefern ihre gekuerzte Fassung als "-min.js" statt
    # ".min.js". Sie noch einmal durch den Minifizierer zu schicken bringt
    # nichts und kann sie beschaedigen.
    case "$f" in *-min.js|*.min.js) continue;; esac
    # Fertige webpack-Bündel (apps-external/market/js/market.bundle.js) sind
    # schon die Produktionsfassung. Ein .min daneben brächte nichts und wäre
    # gefährlich: preferMinified liefert es aus, auch wenn ein neueres Bündel
    # daneben liegt - genau deshalb hat 62cd4c307a market.bundle.min.js
    # entfernt. Ohne diese Ausnahme legte jeder Lauf es wieder an, und der
    # Release-Bau brach an der unversionierten Datei samt neuem Stempel ab.
    case "$f" in *.bundle.js) continue;; esac
    minify_js "$f"; count=$((count+1))
  done < <(find "$dir" -type f -name '*.js' ! -name '*.min.js' -print0)
done
for dir in "${CSS_ORTE[@]}"; do
  [ -d "$dir" ] || continue
  while IFS= read -r -d '' f; do
    case "$f" in */tests/*) continue;; esac
    case "$f" in *-min.css|*.min.css) continue;; esac
    minify_css "$f"; count=$((count+1))
  done < <(find "$dir" -type f -name '*.css' ! -name '*.min.css' -print0)
done

# Gezielt einzelne Dateien aus core/vendor.
#
# Ein Verzeichniseintrag oben wuerde aus 1117 Vendor-JS-Dateien Minifikate
# machen - fuer den Nutzen einer Handvoll. Diese Handvoll steht deshalb hier,
# Datei fuer Datei: es sind genau die, die der Server im Alltag ausliefert und
# fuer die kein .min-Geschwister mitgeliefert wird.
#
# Gemessen an /index.php/apps/files/ (Redesign, angemeldet): zusammen 105 KB,
# die vorher unminifiziert ueber die Leitung gingen - auf JEDER Seite, denn
# alle fuenf haengen an core/js/core.json beziehungsweise an
# OC_Template::initTemplateEngine().
#
# Nicht aufgenommen: die moment-Locales. Die aktive Sprachdatei ist mit rund
# 3 KB zu klein, und es waeren 115 Geschwister, die bei jeder
# Uebersetzungsaktualisierung still veralten koennen.
VENDOR_DATEIEN=(
  "$ROOT"/core/vendor/bootstrap/js/tooltip.js
  "$ROOT"/core/vendor/bowser/src/bowser.js
  "$ROOT"/core/vendor/davclient.js/lib/client.js
)
VENDOR_BLAETTER=(
  "$ROOT"/core/vendor/jquery-ui/themes/base/jquery-ui.css
  "$ROOT"/core/vendor/select2/select2.css
)
for f in "${VENDOR_DATEIEN[@]}"; do
  [ -f "$f" ] || continue
  minify_js "$f"; count=$((count+1))
done
for f in "${VENDOR_BLAETTER[@]}"; do
  [ -f "$f" ] || continue
  minify_css "$f"; count=$((count+1))
done

echo "minify-assets: generated ${count} .min siblings under ${ROOT}/{core,settings,apps}"

# Die Hilfsskripte liegen neben diesem Skript - ausser wenn es als Kopie
# laeuft (build/pruefe-minifikate.sh startet eine bereinigte Kopie aus
# mktemp); dann gilt der build-Ordner des Baums.
HILFE="$(cd "$(dirname "$0")" && pwd)"
[ -f "$HILFE/asset-stempel.js" ] || HILFE="$ROOT/build"

# Erst die Sprachdateien pruefen, dann stempeln: der Stempel gibt sie fuer
# alle Browser frei (neues ?v=, danach ein halbes Jahr "immutable"). Am
# 15.09.2026 ging eine syntaktisch kaputte core/l10n/de.js genau so
# hinaus - jeder Kerntext im Browser war englisch, sieben Tage lang.
if ! command -v node >/dev/null 2>&1; then
  echo "minify-assets: FEHLER - node fehlt; Sprachdateien ungeprueft, Build-Stempel nicht gesetzt" >&2
  exit 1
fi
if ! node "$HILFE/pruefe-l10n.js" --wurzel "$ROOT"; then
  echo "minify-assets: FEHLER - Sprachdateien kaputt (siehe oben); Build-Stempel nicht gesetzt" >&2
  exit 1
fi

# Build-Stempel: lib/private/TemplateLayout.php mischt ihn in den ?v=-Hash der
# Stylesheets und Skripte. Ohne ihn bliebe der Hash bei CSS/JS- und
# Sprachaenderungen gleich (er kennt nur App- und Kernversion), und Browser
# hielten wegen Cache-Control "max-age=15778463, immutable" an der alten
# Fassung fest. Die Formel (Minifikate UND Sprachdateien, keine Uhrzeit)
# steht in build/asset-stempel.js - dort und nur dort.
if ! node "$HILFE/asset-stempel.js" --wurzel "$ROOT"; then
  echo "minify-assets: FEHLER - Build-Stempel konnte nicht nach core/asset-stamp geschrieben werden" >&2
  exit 1
fi
