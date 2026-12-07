/**
 * Traegt deutsche Uebersetzungen fuer neue Textbausteine nach.
 *
 * Aufruf: node tests/visual/de-nachtragen.js
 *
 * Nur die deutschen Sprachdateien (de, de_AT, de_CH, de_DE) werden bedient -
 * die Oberflaeche des Redesigns ist deutsch. Andere Sprachen holt Transifex.
 * Bereits vorhandene Schluessel bleiben unangetastet.
 */
const fs = require('fs');
const pfad = require('path');

const WURZEL = pfad.join(__dirname, '..', '..');
const SPRACHEN = ['de', 'de_AT', 'de_CH', 'de_DE'];

// App -> { englischer Schluessel: deutsche Fassung }
const TEXTE = {
	core: {
		// Runde "Detailleiste": die drei Symbolknöpfe einer Freigabezeile
		// trugen alle denselben Vorlesenamen, der Entfernen-Knopf am
		// Ablaufdatum gar keinen (er stand festverdrahtet auf Englisch).
		'Share settings': 'Freigabeeinstellungen',
		'Remove expiration date': 'Ablaufdatum entfernen',
		// Der Umschalter am Passwortfeld des Installers (core/templates/
		// installation.php) las auf einer Seite mit lang="de" englisch.
		'Show password': 'Passwort anzeigen',
		'Hide password': 'Passwort verbergen',
		// Passwortgenerator im Linkdialog (sharedialoglinkshareview.js).
		'Generate password': 'Passwort erzeugen',
		'Copy password to clipboard': 'Passwort in die Zwischenablage kopieren',
		'Password copied': 'Passwort kopiert',
		'Password generated': 'Passwort erzeugt',
		'Enter or generate a password first': 'Erst ein Passwort eingeben oder erzeugen',
		// Linkmail (sharedialogmailview.js, core/templates/mail.php).
		'Include the password in the email': 'Passwort in der E-Mail mitschicken',
		'Share & send': 'Teilen & senden',
		'Save & send': 'Speichern & senden',
		'Password: %s': 'Passwort: %s',
		// Ordnerwahl (oc-dialogs.js).
		'No subfolders here - pick a folder from the path above.':
			'Keine Unterordner – oben in der Pfadleiste einen Ordner wählen.',
		'This folder is empty': 'Dieser Ordner ist leer'
	},
	// Die versteckte Kopfzelle der Aktionsspalte in den beiden Tabellen von
	// settings/templates/panels/personal/tokens.php - gemessen las sie
	// "Actions" vor, während die Nachbarzellen deutsch waren.
	'apps/files_external': {
		'Status': 'Status'
	},
	// Der Schluessel ist der Pfad zur App, nicht ihr Name: die Kern-Apps
	// liegen unter apps/, und ein blosses "files" laeuft ins Leere - der
	// Ordner wird dann still uebersprungen und man haelt 0 nachgetragene
	// Zeilen fuer "war schon da".
	'apps/files': {
		// Abnahme der Detailleiste: der Vorschau-Anker im Kopf loest die
		// Standardaktion aus (Datei oeffnen), war aber namenlos.
		'Open {name}': '{name} öffnen',
		// Verschieben in den Ordner, in dem die Datei schon liegt (filelist.js).
		'"{file}" is already in this folder': '„{file}" ist bereits in diesem Ordner'
	},
	settings: {
		'Storage': 'Speicher',
		'Storage usage': 'Speicherbelegung',
		'used': 'belegt',
		'of %s used (%s %%)': 'von %s belegt (%s %%)',
		'Documents': 'Dokumente',
		'Images': 'Bilder',
		'Videos': 'Videos',
		'Other': 'Sonstiges',
		'Trash bin': 'Papierkorb',
		'File versions': 'Dateiversionen',
		'Not counted towards your quota.': 'Zählt nicht auf Ihr Kontingent.',
		'Largest folders': 'Größte Ordner',
		'Free up space': 'Platz schaffen',
		'Empty the trash bin — deleted files stay there until you remove them.':
			'Leeren Sie den Papierkorb — gelöschte Dateien bleiben dort, bis Sie sie entfernen.',
		'Delete old file versions you no longer need.':
			'Löschen Sie alte Dateiversionen, die Sie nicht mehr brauchen.',
		'Check the largest folders above for files you can archive.':
			'Sehen Sie in den größten Ordnern oben nach Dateien, die Sie auslagern können.',
		'Upgrade storage': 'Speicher erweitern',
		'Time zone': 'Zeitzone',
		'Time zone changed': 'Zeitzone geändert',
		'Unable to change your time zone': 'Zeitzone konnte nicht geändert werden',
		'Formats — preview': 'Formate — Vorschau',
		'This is how dates, times and numbers appear throughout the interface.':
			'So werden Datum, Uhrzeit und Zahlen überall in der Oberfläche angezeigt.',
		'Date, long': 'Datum lang',
		'Date, short': 'Datum kurz',
		'Time': 'Uhrzeit',
		'Numbers': 'Zahlen',
		'Filter apps': 'Apps filtern',
		'Search apps': 'Apps durchsuchen',
		'Enabled': 'Aktiviert',
		'Disabled': 'Deaktiviert',
		'Send test email': 'Test-E-Mail senden',
		'Port': 'Port',
		'SMTP Password': 'SMTP-Passwort',
		'Send mode': 'Sendemodus',
		'Encryption': 'Verschlüsselung',
		'From address': 'Absenderadresse',
		'Server address': 'Serveradresse',
		'Authentication method': 'Authentifizierungsmethode',
		'Authentication required': 'Authentifizierung erforderlich',
		'Credentials': 'Zugangsdaten',
		'Store credentials': 'Zugangsdaten speichern',
		'Version': 'Version',
		'Developed by the ownCloud community, further developed by %s. Source code licensed under AGPL.':
			'Entwickelt von der ownCloud-Gemeinschaft, weiterentwickelt von %s. Quellcode unter AGPL.',
		'This installation runs from a working copy — there are no updates to fetch.':
			'Diese Installation läuft aus einer Arbeitskopie — es gibt keine Aktualisierungen abzuholen.',
		'The update check is switched off in the configuration.':
			'Die Aktualisierungsprüfung ist in der Konfiguration abgeschaltet.',
		'The update check runs in the \"Updater\" card on this page.':
			'Die Aktualisierungsprüfung läuft in der Karte „Updater\" auf dieser Seite.',
		'Apps for your team': 'Apps für Ihr Team',
		'Desktop synchronisation for Windows, macOS and Linux, and the apps for iOS and Android.':
			'Desktop-Synchronisierung für Windows, macOS und Linux sowie die Apps für iOS und Android.',
		'Desktop': 'Desktop',
		// Versteckte Kopfzelle der Aktionsspalte (tokens.php, part.userlist.php).
		'Actions': 'Aktionen',
		// Hinweis am Schalter fuer Linkmails (filesharing.php).
		'Shown in the share dialog only when a mail server is set up (send mode SMTP or Sendmail).':
			'Erscheint im Teilen-Dialog nur, wenn ein E-Mail-Server eingerichtet ist (Sendemodus SMTP oder Sendmail).',
	},
	lib: {
		'No mail server is configured': 'Es ist kein E-Mail-Server eingerichtet',
	},
	'apps/files_sharing': {
		'No recipients given': 'Keine Empfänger angegeben',
		'Too many recipients (at most %s)': 'Zu viele Empfänger (höchstens %s)',
		'Invalid email address: %s': 'Ungültige E-Mail-Adresse: %s',
	},
};

/** Haengt Zeilen ans Ende des Uebersetzungsblocks an - nicht ans Dateiende. */
function anhaengen(roh, zeilen) {
	const treffer = /\n\}\s*,\s*(?:"pluralForm"|"nplurals)/.exec(roh);
	if (!treffer) { return null; }
	return roh.slice(0, treffer.index) + ',\n' + zeilen.join(',\n') + roh.slice(treffer.index);
}

let geschrieben = 0;
let uebersprungen = 0;
const kaputt = [];

for (const [app, tabelle] of Object.entries(TEXTE)) {
	const ordner = pfad.join(WURZEL, app, 'l10n');
	for (const sprache of SPRACHEN) {
		for (const name of [sprache + '.json', sprache + '.js']) {
			const p = pfad.join(ordner, name);
			if (!fs.existsSync(p)) { continue; }
			let roh = fs.readFileSync(p, 'utf8');
			const zeilen = [];
			for (const [schluessel, wert] of Object.entries(tabelle)) {
				if (roh.indexOf(JSON.stringify(schluessel) + ' :') >= 0
					|| roh.indexOf(JSON.stringify(schluessel) + ':') >= 0) { uebersprungen++; continue; }
				zeilen.push('    ' + JSON.stringify(schluessel) + ' : ' + JSON.stringify(wert));
			}
			if (!zeilen.length) { continue; }
			const neu = anhaengen(roh, zeilen);
			if (neu === null) { kaputt.push(name); continue; }
			fs.writeFileSync(p, neu, 'utf8');
			geschrieben += zeilen.length;
		}
		// Gegenprobe: die JSON muss gueltig bleiben.
		const jsonPfad = pfad.join(ordner, sprache + '.json');
		if (fs.existsSync(jsonPfad)) {
			try {
				const geprueft = JSON.parse(fs.readFileSync(jsonPfad, 'utf8'));
				for (const schluessel of Object.keys(tabelle)) {
					if (!geprueft.translations[schluessel]) { kaputt.push(sprache + '.json fehlt: ' + schluessel); }
				}
			} catch (e) { kaputt.push(sprache + '.json ist kaputt: ' + e.message); }
		}
	}
}

console.log('nachgetragen: ' + geschrieben + ' Zeilen, vorhanden: ' + uebersprungen);
if (kaputt.length) { console.log('KAPUTT: ' + kaputt.join(' | ')); process.exit(1); }
