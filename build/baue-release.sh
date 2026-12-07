#!/usr/bin/env bash
#
# Baut das Kern-Paket owncloud-online-<version>.tar.gz/.zip samt
# release-manifest.json, removed-release-files.txt und SHA256SUMS.txt.
#
# Eine Quelle für beide Wege: der Release-Workflow ruft dieses Skript auf, und
# ein lokaler Bau (WSL) ruft genau dasselbe auf. So kann ein lokal gebautes
# Paket nicht still vom CI-Paket abweichen.
#
# Aufruf (aus der Wurzel eines Git-Arbeitsbaums):
#   bash build/baue-release.sh [--version <X.Y.Z>] [--tag <vX.Y.Z>]
#
#   --version  Soll-Version; muss gleich $OC_VersionString sein. Leer: aus
#              version.php.
#   --tag      Tag, aus dem gebaut wird; muss v<Version> heißen. Leer: kein
#              Tag-Bau (Dispatch, lokal).
#
# Ergebnis: build/release-artifacts/ (Pakete, Manifest, Streichbericht,
# Prüfsummen) und build/release/owncloud-online/owncloud (entpackter Stand für
# SBOM und Prüfungen). Rückgabe 0 nur, wenn alle Tore bestanden sind.
#
# Voraussetzungen: php 8.4, composer 2, make, rsync, tar, zip, node sowie
# terser 5.49.1 und clean-css-cli 5.6.3 (andere Fassungen erzeugen andere
# Bytes, dann schlägt das Minify-Tor grundlos an).
#
# Modified by BW-Tech GmbH for owncloud.online.
set -euo pipefail

cd "$(dirname "$0")/.."
WURZEL="$(pwd)"

fehler() {
	if [ -n "${GITHUB_ACTIONS:-}" ]; then
		echo "::error::$*" >&2
	else
		echo "FEHLER: $*" >&2
	fi
	exit 1
}

warnung() {
	if [ -n "${GITHUB_ACTIONS:-}" ]; then
		echo "::warning::$*" >&2
	else
		echo "WARNUNG: $*" >&2
	fi
}

version=""
tag=""
while [ $# -gt 0 ]; do
	case "$1" in
		--version) version="${2:-}"; shift 2 ;;
		--tag) tag="${2:-}"; shift 2 ;;
		*) fehler "Unbekannter Parameter: $1" ;;
	esac
done

git -C "$WURZEL" rev-parse --is-inside-work-tree >/dev/null 2>&1 \
	|| fehler "Kein Git-Arbeitsbaum: das Minify-Tor braucht git status."

# --- 1. Versionstor ----------------------------------------------------------
# Der Manager vergleicht Versionen nur auf Gleichheit: Tag, Paketname und
# $OC_VersionString müssen dieselbe Version tragen. Ein Paket, dessen Name
# eine andere Version nennt als version.php, gälte nach dem Update als
# veraltet und würde immer wieder aufgespielt.
version="${version#v}"
php_version="$(php -r 'require "version.php"; echo $OC_VersionString;')"
[ -n "$php_version" ] || fehler "version.php liefert keinen \$OC_VersionString."
if [ -z "$version" ] || [ "$version" = "main" ] || [ "$version" = "master" ]; then
	version="$php_version"
fi
[ "$version" = "$php_version" ] \
	|| fehler "Soll-Version $version passt nicht zu version.php ($php_version)."
if [ -n "$tag" ] && [ "$tag" != "v$version" ]; then
	fehler "Tag $tag passt nicht zur Version $version (erwartet v$version)."
fi
echo "Version: $version${tag:+ (Tag $tag)}"

# --- 2. Minify-Tor -----------------------------------------------------------
# Erzeugt die .min-Geschwister und den Stempel neu. Ändert sich dabei etwas,
# war eine Quelle geändert, ihr Gegenstück aber nicht: ausgeliefert würde die
# alte Fassung. git status sieht auch neu entstandene, unversionierte Dateien.
# Läuft vor allem anderen, solange nur der eingecheckte Baum da ist.
make minify-assets
status="$(git status --porcelain -- '*.min.js' '*.min.css' core/asset-stamp)"
if [ -n "$status" ]; then
	echo "$status"
	fehler "Veraltete oder unversionierte .min-Geschwister oder Stempel - 'make minify-assets' ausführen und einchecken."
fi

# --- 3. Composer-Abhängigkeiten ----------------------------------------------
# Getrennt und zuerst, nicht innerhalb von "make dist-dir": das Makefile
# führt lib/composer als Verzeichnis-Ziel. Bricht composer ab, bleibt das
# Verzeichnis mit halben Downloads (tmp-*.zip) zurück und ist jünger als
# composer.json - der nächste make-Lauf hielte es für erfüllt und packte die
# Reste ins Paket. So entstand das unbrauchbare 11.0.18-Archiv. Deshalb vor
# jedem Anlauf wegräumen; der Composer-Cache bleibt, jeder Anlauf kommt weiter.
# Fünf Anläufe, weil icewind/* per git clone von codeberg.org kommt.
#
# Als root schaltet composer in einer nicht-interaktiven Sitzung alle Plugins
# ab, darunter dg/composer-cleaner. Das Paket bekäme dann Hunderte Dateien
# mehr (README, .git der geklonten icewind-Pakete) als der CI-Bau - still.
if [ "$(id -u)" = "0" ] && [ -z "${COMPOSER_ALLOW_SUPERUSER:-}" ]; then
	fehler "Bau als root ohne COMPOSER_ALLOW_SUPERUSER=1: composer liefe ohne Plugins, das Paket wiche vom CI-Bau ab."
fi
for versuch in 1 2 3 4 5; do
	rm -rf lib/composer
	if composer install --no-dev --no-interaction --no-progress; then
		break
	fi
	if [ "$versuch" = "5" ]; then
		fehler "Composer-Abhängigkeiten nach fünf Anläufen nicht vollständig - siehe Meldungen oben."
	fi
	pause=$((versuch * 30))
	warnung "Composer-Anlauf ${versuch} fehlgeschlagen, neuer Versuch in ${pause}s"
	sleep "$pause"
done
[ -f lib/composer/autoload.php ] || fehler "lib/composer/autoload.php fehlt."
[ -f lib/composer/composer/installed.json ] || fehler "lib/composer/composer/installed.json fehlt."

# --- 4. Kernverteilung ---------------------------------------------------------
# -o build/node_modules: als erfüllt behandeln, nicht bauen. core/vendor hängt
# im Makefile an build/node_modules; ohne -o zöge "make dist-dir" verdeckt ein
# vollständiges "yarn install" nach. core/vendor ist eingecheckt und wird aus
# dem Repository kopiert, build/ gehört nicht zum Paket.
make -o build/node_modules dist-dir RELEASE_CHANNEL=bwtech

dist="build/dist/owncloud"
[ -d "$dist" ] || fehler "$dist fehlt nach make dist-dir."
[ -f "$dist/lib/composer/autoload.php" ] || fehler "autoload.php fehlt im Release-Baum."
[ -f "$dist/lib/composer/composer/installed.json" ] || fehler "installed.json fehlt im Release-Baum."
if find "$dist/lib/composer" -name 'tmp-*.zip' -print -quit | grep -q .; then
	fehler "Abgebrochene Composer-Downloads (tmp-*.zip) im Release-Baum."
fi

# Jede App mit composer.json unter apps-external braucht vendor/autoload.php:
# der SaaS-Base-Bau des Managers verlangt es und baute es sonst auf dem Manager
# mit composer nach (Netz, Zeitgrenze). market bringt composer.json mit, aber
# kein vendor/ (enthielt Dev-Pakete) und hat keine Laufzeitabhängigkeiten;
# composer legt hier nur den Autoloader an.
for app_composer in "$dist"/apps-external/*/composer.json; do
	[ -f "$app_composer" ] || continue
	app_dir="$(dirname "$app_composer")"
	if [ ! -f "$app_dir/vendor/autoload.php" ]; then
		composer install --no-dev --no-interaction --no-progress --working-dir="$app_dir"
	fi
	[ -f "$app_dir/vendor/autoload.php" ] || fehler "$(basename "$app_dir"): vendor/autoload.php fehlt."
done

# --- 5. Stage, Streichliste, Manifest, Pakete --------------------------------
artifact_dir="$WURZEL/build/release-artifacts"
release_stage="$WURZEL/build/release/owncloud-online"
rm -rf "$release_stage" "$artifact_dir"
mkdir -p "$release_stage" "$artifact_dir"

rsync -a "$dist/" "$release_stage/owncloud/"

prune_report="$artifact_dir/removed-release-files.txt"
: > "$prune_report"
(
	cd "$release_stage/owncloud"

	for path in README.md CHANGELOG.md; do
		if [ -e "$path" ]; then
			echo "$path" >> "$prune_report"
			rm -f "$path"
		fi
	done

	find . -type f \( \
		-name ".gitattributes" -o \
		-name ".gitignore" -o \
		-name ".gitkeep" -o \
		-name ".php-cs-fixer.php" -o \
		-name ".scrutinizer.yml" -o \
		-name ".travis.yml" -o \
		-name "phpcs.xml" -o \
		-name "phpstan.neon" -o \
		-name "phpunit.xml" -o \
		-name "psalm.xml" -o \
		-name "sonar-project.properties" -o \
		-name "package-lock.json" -o \
		-name "yarn.lock" -o \
		-name "npm-debug.log" -o \
		-name "yarn-error.log" \
		\) -print -delete >> "$prune_report"

	find . -depth -type d \( \
		-name ".github" -o \
		-name ".idea" -o \
		-name ".scannerwork" -o \
		-name ".vscode" -o \
		-name "coverage" -o \
		-name "node_modules" -o \
		-name "test" -o \
		-name "tests" -o \
		-name "vendor-bin" \
		\) -print -exec rm -rf {} + >> "$prune_report"
)

# Das tatsächlich gebaute Commit, als eigene Zuweisung vor dem Heredoc: der
# Rückgabewert einer Befehlsersetzung im Heredoc zählt nicht, ein Fehlschlag
# ergäbe dort still "commit": "".
gebaut="$(git -C "$WURZEL" rev-parse HEAD)"
[ -n "$gebaut" ] || fehler "Gebautes Commit nicht ermittelbar."
php_laufzeit="$(php -r 'echo PHP_VERSION;')"
cat > "$artifact_dir/release-manifest.json" <<EOF
{
  "product": "owncloud.online",
  "version": "${version}",
  "commit": "${gebaut}",
  "php": "${php_laufzeit}",
  "bundle": {
    "name": "owncloud-online",
    "description": "clean owncloud.online core release",
    "apps": []
  },
  "excludedCustomApps": true,
  "notes": [
    "No custom app packages are bundled.",
    "Only core ownCloud apps required by the distribution remain part of this release.",
    "Development, CI, test, cache and package-manager metadata files are pruned after the core distribution build."
  ]
}
EOF

paket="owncloud-online-${version}"
(
	cd "$release_stage"
	zip -rq "$artifact_dir/${paket}.zip" owncloud
	tar -czf "$artifact_dir/${paket}.tar.gz" owncloud
)

(
	cd "$artifact_dir"
	sha256sum ./*.tar.gz ./*.zip ./*.json | sed 's#  \./#  #' > SHA256SUMS.txt
)

# --- 6. Tore auf dem fertigen Paket ------------------------------------------
# Geprüft wird das Archiv selbst, nicht der Stage-Ordner: was hier besteht,
# ist genau das, was ein Base-Bau entpackt.
archiv="$artifact_dir/${paket}.tar.gz"
groesse="$(stat -c %s "$archiv")"
[ "$groesse" -gt 1048576 ] || fehler "$paket.tar.gz ist mit $groesse Byte verdächtig klein."

liste="$(mktemp)"
trap 'rm -f "$liste"' EXIT
tar -tzf "$archiv" > "$liste"
if grep -qv '^owncloud/' "$liste"; then
	fehler "Das Archiv enthält Einträge außerhalb von owncloud/."
fi
for pflicht in version.php occ .htaccess lib/composer/autoload.php lib/composer/composer/installed.json \
	apps-external/market/appinfo/info.xml resources/config/htaccess.dist; do
	grep -qx "owncloud/$pflicht" "$liste" || fehler "Pflichtdatei fehlt im Archiv: $pflicht"
done
for app_composer in $(grep '^owncloud/apps-external/[^/]*/composer\.json$' "$liste"); do
	grep -qx "${app_composer%composer.json}vendor/autoload.php" "$liste" \
		|| fehler "Im Archiv fehlt ${app_composer%composer.json}vendor/autoload.php."
done
if grep -q '^owncloud/lib/composer/.*tmp-[^/]*\.zip$' "$liste"; then
	fehler "tmp-*.zip im Archiv."
fi
if grep -qx 'owncloud/config/config.php' "$liste"; then
	fehler "config/config.php gehört nicht ins Paket: ein Update kopierte sie über den Mandanten."
fi
if grep -q '^owncloud/data/.' "$liste"; then
	fehler "Inhalt unter data/ gehört nicht ins Paket."
fi
archiv_version="$(tar -xzOf "$archiv" owncloud/version.php | php -r 'eval("?>" . stream_get_contents(STDIN)); echo $OC_VersionString;')"
[ "$archiv_version" = "$version" ] || fehler "version.php im Archiv nennt $archiv_version statt $version."
cmp -s "$release_stage/owncloud/.htaccess" "$release_stage/owncloud/resources/config/htaccess.dist" \
	|| fehler "resources/config/htaccess.dist weicht von der .htaccess des Pakets ab."

# Dieselbe Zeile, die der Base-Bau des Managers sucht: "<64 hex>  <Paket>".
zeile="$(awk -v asset="${paket}.tar.gz" '$2 == asset && $1 ~ /^[0-9a-fA-F]+$/ && length($1) == 64 { print; exit }' "$artifact_dir/SHA256SUMS.txt")"
[ -n "$zeile" ] || fehler "SHA256SUMS.txt hat keine passende Zeile für ${paket}.tar.gz."
(cd "$artifact_dir" && sha256sum --quiet -c SHA256SUMS.txt) || fehler "SHA256SUMS.txt stimmt nicht mit den Paketen überein."

echo "Fertig: $archiv ($groesse Byte, $(wc -l < "$liste") Einträge, Commit $gebaut)"
