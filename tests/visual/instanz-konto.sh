#!/bin/bash
#
# Setzt die Testinstanz auf den Stand, den die Prüfskripte erwarten:
# Adminkonto mit dem Passwort aus OC_PASSWORD und die Apps des Produktsatzes.
#
# Aufruf (aus WSL):  bash tests/visual/instanz-konto.sh
#
set -e
WURZEL="${OC_ROOT:-/mnt/c/git/owncloud.online-redesign}"
cd "$WURZEL" || exit 1

# Kein Vorgabewert: dieses Skript setzt das Administratorpasswort. Stuende es
# hier fest im Repository, waere es oeffentlich bekannt - und ein unbedachter
# Aufruf gegen die falsche Instanz haette sie stillschweigend darauf gesetzt.
if [ -z "${OC_PASSWORD:-}" ]; then
	echo "OC_PASSWORD fehlt. Aufruf: OC_PASSWORD='...' bash tests/visual/instanz-konto.sh" >&2
	exit 2
fi
PASSWORT="$OC_PASSWORD"

OC_PASS="$PASSWORT" php occ user:resetpassword admin --password-from-env

for a in market notifications activity announcementcenter customgroups \
         files_texteditor files_mediaviewer files_pdfviewer guests; do
	php occ app:enable "$a" || true
done

echo "=== aktiviert ==="
php occ app:list --output=json \
	| python3 -c "import json,sys; print(' '.join(sorted(json.load(sys.stdin)['enabled'])))"
