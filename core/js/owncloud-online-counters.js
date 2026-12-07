/**
 * owncloud.online — UI-Erweiterungen der Dateien-Ansichten (additiv, kein
 * Core-Eingriff).
 *
 *  - Sidebar-Zähler-Badges (Favoriten / Mit Dir geteilt / Von Dir geteilt /
 *    Link) = Anzahl DISTINKTER Dateien, auf derselben Grundlage wie die
 *    jeweilige Ansicht. Laufen auf JEDER Seite mit Seitenleiste (auch Start),
 *    überstehen jeden Seitenwechsel ohne Lücke (der gemerkte Stand wird
 *    sofort gemalt, die Neuberechnung ersetzt ihn) und ziehen nach Freigabe-
 *    wie Favoriten-Änderungen ohne Neuladen nach.
 *  - Farbige Datei-Typ-Icons (Badge statt grauem Mime-Icon).
 *
 * Nutzt nur OCS-Shares-API + DAV-Favoriten-REPORT. Rollback: addScript-Zeile in
 * lib/private/legacy/template.php + diese Datei + die body-Klasse im Template.
 */
(function () {
    'use strict';

    function ready(fn) {
        if (document.readyState !== 'loading') { fn(); }
        else { document.addEventListener('DOMContentLoaded', fn); }
    }

    ready(function () {
        var dateiApp = document.querySelector('#content.app-files');
        var seitenleiste = document.getElementById('oco-sidebar');
        // Ohne Seitenleiste (Gast- und Anmeldeseiten) und ausserhalb der
        // Dateien-App gibt es hier nichts zu tun.
        if (!dateiApp && !seitenleiste) { return; }

        // Hier stand die Messung der Such-Leiste (sie schrieb die CSS-Variable
        // --oco-files-search-bottom) und danach das Setzen der Klasse
        // oco-files-view. Beides ist ersatzlos entfallen, und zwar aus
        // demselben Grund: gelesen wurde es allein von
        // owncloud-online-modern.css - dem Blatt, das die Produktoberfläche
        // seit dem Umbau nicht mehr ausliefert
        // (TemplateLayout::dropLegacyDesignLayer). Skript und Blatt können
        // sich überhaupt nicht mehr begegnen: dropShellScripts nimmt dieses
        // Skript von jeder Seite, die NICHT renderAs 'user' ist, und
        // dropLegacyDesignLayer nimmt modern.css von genau der einen Seite,
        // die es ist. Die beiden Filter sind exakte Gegenstücke.
        //
        // Der Kommentar, der hier stand, war an zwei Stellen unwahr:
        // owncloud-online-screens.css kennt die Klasse gar nicht (kein
        // einziges Vorkommen), und der eine Treffer in
        // owncloud-online-shell.css stand als zweiter Wähler in demselben
        // Regelblock wie der klassenlose - er konnte nichts hinzufügen. Er
        // ist mit dieser Runde gelöscht.
        //
        // NACHGEMESSEN, bevor gelöscht wurde: Lage von form.searchbox ab dem
        // ersten Bild bis zur Ruhe, je in der Dateien-App und in den
        // Einstellungen, bei 1440 und bei 1024 Pixeln. Vier von vier Fällen
        // x/y/Breite unverändert - die Klasse kam zwar später dazu (bei
        // 1440 nach 278 ms), verschob aber nichts. Das befürchtete Aufblitzen
        // der Such-Leiste gibt es in der ausgelieferten Oberfläche nicht.

        // Idempotenz gegen versehentliche Doppel-Einbindung / Re-Init.
        if (window.__ocoFilesUiInit) { return; }
        window.__ocoFilesUiInit = true;

        /* ---------- 1) Sidebar-Zaehler-Badges ----------
         * Die Seitenleiste ist im Redesign eine Konstante: ausserhalb der
         * Dateien-App stehen ihre Ansichten serverseitig in #oco-fileviews,
         * innerhalb liefert die App ihr #app-navigation nach dem Laden.
         * Die Zaehler laufen deshalb auf JEDER Seite mit Seitenleiste -
         * vorher fehlten sie auf der Start-Ansicht, erst der Klick auf
         * "Alle Dateien" brachte sie. Auf die Eintraege wird gewartet,
         * hoechstens zehn Sekunden lang. */
        if (seitenleiste) {
            var navVersuche = 0;
            (function aufNavigationWarten() {
                if (document.querySelector(
                        '#oco-fileviews li[data-id], #app-navigation li[data-id]')) {
                    badgesAufbauen();
                    return;
                }
                if (navVersuche++ < 100) {
                    window.setTimeout(aufNavigationWarten, 100);
                }
            })();
        }

        function badgesAufbauen() {
        if (window.jQuery && window.OC && OC.linkToOCS) {
            // Frisch im Dokument suchen statt in einem gemerkten Knoten: die
            // Dateien-App kann ihre Navigation neu aufbauen, und ausserhalb
            // der App liegen die Ansichten in #oco-fileviews statt in
            // #app-navigation.
            var eintragAnker = function (dataId) {
                var li = document.querySelector(
                    '#oco-fileviews li[data-id="' + dataId + '"], '
                    + '#app-navigation li[data-id="' + dataId + '"]');
                return li ? li.querySelector('a') : null;
            };

            // Die Zaehlerspalte haengt sofort LEER an jedem Eintrag, der eine
            // Zahl bekommen kann. So ist ihr Platz reserviert, bevor die Zahl
            // eintrifft - nichts verschiebt sich, wenn sie kommt. Leer bleibt
            // die Spalte unsichtbar (owncloud-online-shell.css, :empty).
            var spalte = function (dataId) {
                var a = eintragAnker(dataId);
                if (!a) { return null; }
                var span = a.querySelector('.oco-nav-counter');
                if (!span) {
                    span = document.createElement('span');
                    span.className = 'oco-nav-counter';
                    a.appendChild(span);
                }
                return span;
            };
            ['favorites', 'sharingin', 'sharingout', 'sharinglinks'].forEach(spalte);

            var setBadge = function (dataId, count) {
                count = parseInt(count, 10);
                var span = spalte(dataId);
                if (!span) { return; }
                // Bei 0 bleibt die Spalte stehen, nur eben leer: so
                // verschiebt auch ein spaeterer Wechsel 0 -> n -> 0 nichts.
                var neu = (!count || count < 1) ? '' : String(count);
                var alt = span.firstChild ? (span.firstChild.textContent || '') : '';
                // Steht dieselbe Zahl schon da, bleibt sie unangetastet. Seit
                // der gemerkte Stand sofort gemalt wird, trifft die Antwort
                // meist auf denselben Wert; die Spalte trotzdem jedes Mal neu
                // aufzubauen hieße, zwei Elemente wegzuwerfen und gleich
                // wieder anzulegen, ohne dass sich etwas ändert. Eine Ansage
                // spart das nicht: die Spalte liegt in keiner Live-Region
                // (gemessen an der laufenden Instanz - kein Vorfahre mit
                // aria-live oder role="status"), ein Neuaufbau kündigt dort
                // also ohnehin nichts an.
                if (alt === neu) { return; }
                span.textContent = '';
                if (!neu) { return; }
                // Sichtbar bleibt die nackte Zahl. Die Sprachausgabe bekommt
                // sie mit Einheit, sonst liest sie "Favoriten 12" und laesst
                // offen, was 12 sein soll. n() statt t(), weil der Plural
                // abweicht; der Text steht in 110 der 115 Kataloge, der Rest
                // faellt aufs Englische zurueck.
                var zahl = document.createElement('span');
                zahl.setAttribute('aria-hidden', 'true');
                zahl.textContent = neu;
                var wort = document.createElement('span');
                wort.className = 'hidden-visually';
                wort.textContent = (typeof n === 'function')
                    ? n('core', '%n entry', '%n entries', count)
                    : String(count);
                span.appendChild(zahl);
                span.appendChild(wort);
            };

            var distinctFiles = function (shares, filterFn) {
                var seen = {};
                (shares || []).forEach(function (s) {
                    if (filterFn && !filterFn(s)) { return; }
                    var key = (s.file_source != null) ? s.file_source
                            : (s.item_source != null) ? s.item_source
                            : s.path;
                    if (key != null) { seen[key] = true; }
                });
                return Object.keys(seen).length;
            };
            var isLink = function (s) { return parseInt(s.share_type, 10) === 3; };
            var ocsData = function (res) { return (res && res.ocs && res.ocs.data) ? res.ocs.data : []; };
            var sharesUrl = OC.linkToOCS('apps/files_sharing/api/v1', 2) + 'shares';

            // Die Freigabe-Schnittstelle kennt weder einen Zähl-Endpunkt noch
            // ein Limit: für drei Zahlen in der Seitenleiste kommt jedes Mal
            // die vollständige Liste aller Freigaben des Benutzers über die
            // Leitung; die Favoriten kosten zusätzlich einen DAV-REPORT.
            // Gemessen an der laufenden Instanz kostet das je Seitenaufbau
            // drei Anfragen und 135 bis 246 ms Serverzeit - das Drei- bis
            // Fünffache der Seite, die die Zahlen schmücken. Und die Liste
            // wächst linear mit dem Konto.
            //
            // Bis hierher wurde bei JEDEM Seitenaufbau neu gezählt. Der Weg
            // Dateien -> Einstellungen -> Benutzer -> Dateien -> Start ->
            // Dateien kostete so 18 Anfragen (gemessen), die sechsmal
            // dasselbe Ergebnis ausrechneten.
            //
            // Jetzt wird gezählt, wenn es einen GRUND gibt, und sonst nur
            // gemalt. Gründe sind:
            //
            //   1. Es ist kein Stand da - erster Aufbau im Reiter, Konto
            //      gewechselt, oder ein Fehlschlag hat ihn verworfen. Ohne
            //      Stand gibt es nichts zu malen.
            //   2. Der Stand ist als fällig MARKIERT: es ist nachweislich
            //      etwas passiert, das die Zahl ändert. Die Marke wird
            //      gesetzt, BEVOR gezählt wird, und erst mit dem Ergebnis
            //      gelöscht - ein Seitenwechsel mitten in einer laufenden
            //      Zählung trägt die Fälligkeit deshalb mit hinüber, statt
            //      sie zu verlieren.
            //   3. Das Zeitnetz ist abgelaufen. Es ist je Zahl verschieden
            //      weit gespannt (siehe GRUPPEN) - das ist der Kern der
            //      Ersparnis: vorher lief der Verfall auf alle vier gleich
            //      und zog immer alle drei Anfragen nach.
            //   4. Ein ANDERER REITER hat eine Änderung gesehen. Der Wert
            //      liegt im sessionStorage und gilt nur für einen Reiter;
            //      ein reiner Zeitstempel im localStorage (siehe stempel)
            //      trägt die Nachricht hinüber, ohne Daten zu hinterlassen.
            //
            // Der Preis ist eine bewusst hingenommene Lücke, die hier stehen
            // soll, statt später als Fehler wiederentdeckt zu werden: ändert
            // sich etwas an einem ANDEREN Gerät - der Desktop-Client löscht
            // eine favorisierte Datei -, sieht dieser Reiter es erst, wenn
            // das Zeitnetz greift. Innerhalb des Browsers gibt es die Lücke
            // nicht; dort decken die Gründe 2 und 4 jede Änderung ab.
            //
            // Beim AUFBAU wird der gemerkte Stand weiter SOFORT gemalt, ohne
            // auf das Netz zu warten. Das war teuer erkauft und löst ein
            // anderes Problem: vorher stand die Seitenleiste bei jedem
            // Seitenwechsel erst einmal OHNE Zahlen da.
            //
            // GEDAECHTNIS ist nicht das Zeitnetz, sondern die äußere Grenze,
            // bis zu der ein gemerkter Stand überhaupt noch gemalt wird. Sie
            // ist weiter als jedes Zeitnetz, damit beim Malen keine Lücke
            // entsteht, und sie ist endlich, weil ein Stand ohne Grenze zur
            // Dauerauskunft wird: wird die OCS-Antwort dauerhaft mit 503
            // beantwortet, malte die Seitenleiste sonst bei jedem Aufbau
            // weiter die alte Zahl (gemessen: drei Aufrufe, dreimal dieselbe
            // falsche 5). Dagegen steht zusätzlich misslungen(): ein
            // Fehlschlag lässt das Gemalte stehen, wirft den Speicher aber
            // weg.
            var GEDAECHTNIS = 3600000;

            // Die drei Zählgruppen. Eine Gruppe ist eine ANFRAGE - deshalb
            // liegen sharingout und sharinglinks zusammen, sie kommen aus
            // demselben Aufruf.
            //
            // Die Netze sind verschieden weit, weil die Zahlen verschieden
            // fremdbestimmt sind:
            //   eingehend  fremde Freigaben kommen jederzeit von aussen, ohne
            //              dass dieser Reiter etwas davon sieht -> kurz.
            //   ausgehend  ändern sich ohne Zutun des Nutzers nur, wenn eine
            //              Freigabe abläuft -> weit.
            //   favoriten  können sich ohne den Nutzer gar nicht ändern, nur
            //              durch ihn selbst an einem anderen Gerät -> weit.
            var GRUPPEN = {
                eingehend: { badges: ['sharingin'], netz: 300000 },
                ausgehend: { badges: ['sharingout', 'sharinglinks'], netz: 900000 },
                favoriten: { badges: ['favorites'], netz: 900000 }
            };

            // Welche Zahlen eine Änderungsart fällig macht, und welche
            // Gruppen dafür zu zählen sind.
            var ART_BADGES = {
                freigaben: ['sharingin', 'sharingout', 'sharinglinks'],
                favoriten: ['favorites']
            };
            var ART_GRUPPEN = {
                freigaben: ['eingehend', 'ausgehend'],
                favoriten: ['favoriten']
            };

            // getCurrentUser() ist der gültige Weg; OC.currentUser ist in
            // core/js/js.js als veraltet vermerkt und steht nur als Rückfall.
            // Beide können leer ausgehen - getCurrentUser() liefert ohne
            // oc_user {uid: null}, OC.currentUser dann false.
            //
            // Der Schlüssel trägt die Kennung des angemeldeten Kontos: meldet
            // sich im selben Reiter jemand anderes an, sind es nicht mehr
            // seine Zahlen. Fehlt die Kennung, wird gar nicht gemerkt - ein
            // gemeinsames Fach für alle Konten wäre schlimmer als keins.
            var wer = (typeof OC.getCurrentUser === 'function'
                ? (OC.getCurrentUser() || {}).uid : null) || OC.currentUser || '';
            var schrank = function (schluessel) {
                return wer ? ('oco-zaehler-' + wer + '-' + schluessel) : null;
            };
            var merken = function (schluessel, wert) {
                var fach = schrank(schluessel);
                if (!fach) { return; }
                try {
                    window.sessionStorage.setItem(fach,
                        JSON.stringify({ wert: wert, zeit: Date.now() }));
                } catch (e) { /* ohne Speicher eben ohne */ }
            };
            var vergessen = function (schluessel) {
                var fach = schrank(schluessel);
                if (!fach) { return; }
                try {
                    window.sessionStorage.removeItem(fach);
                } catch (e) { /* ohne Speicher eben ohne */ }
            };
            // Der ganze Eintrag mit seiner Uhrzeit - die Entscheidung, ob neu
            // gezählt wird, braucht die Zeit, nicht nur den Wert.
            var eintrag = function (schluessel) {
                var fach = schrank(schluessel);
                if (!fach) { return null; }
                try {
                    var roh = window.sessionStorage.getItem(fach);
                    if (!roh) { return null; }
                    var e = JSON.parse(roh);
                    if (!e || (Date.now() - e.zeit) > GEDAECHTNIS) { return null; }
                    var zahl = parseInt(e.wert, 10);
                    return isNaN(zahl) ? null : { wert: zahl, zeit: e.zeit };
                } catch (e2) { return null; }
            };
            var erinnern = function (schluessel) {
                var e = eintrag(schluessel);
                return e ? e.wert : null;
            };

            // Die Fälligkeitsmarke. Sie liegt neben dem Wert im
            // sessionStorage und überlebt damit genau das, was sie überleben
            // muss: den Seitenwechsel im selben Reiter.
            var markeFach = function (id) { return 'faellig-' + id; };
            var markeLesen = function (id) {
                var fach = schrank(markeFach(id));
                if (!fach) { return false; }
                try { return window.sessionStorage.getItem(fach) === '1'; }
                catch (e) { return false; }
            };
            var markeLoeschen = function (id) {
                var fach = schrank(markeFach(id));
                if (!fach) { return; }
                try { window.sessionStorage.removeItem(fach); }
                catch (e) { /* ohne Speicher eben ohne */ }
            };
            // Der Zeitstempel im localStorage ist die einzige Nachricht an
            // die ANDEREN Reiter. Er trägt keine Zahl, nur eine Uhrzeit: wer
            // beim Aufbau einen Stempel findet, der jünger ist als sein
            // eigener Stand, zählt neu. Das kostet null Anfragen und
            // hinterlässt keine Daten im dauerhaften Speicher.
            var stempelFach = function (id) { return 'stempel-' + id; };
            var stempelSchreiben = function (id) {
                var fach = schrank(stempelFach(id));
                if (!fach) { return; }
                try { window.localStorage.setItem(fach, String(Date.now())); }
                catch (e) { /* ohne Speicher eben ohne */ }
            };
            var stempelLesen = function (id) {
                var fach = schrank(stempelFach(id));
                if (!fach) { return 0; }
                try { return parseInt(window.localStorage.getItem(fach), 10) || 0; }
                catch (e) { return 0; }
            };
            // verkuenden=false: die Marke kommt selbst aus einem anderen
            // Reiter. Würde sie den Stempel neu schreiben, schaukelten sich
            // zwei Reiter gegenseitig endlos hoch.
            var markeSetzen = function (id, verkuenden) {
                var fach = schrank(markeFach(id));
                if (fach) {
                    try { window.sessionStorage.setItem(fach, '1'); }
                    catch (e) { /* ohne Speicher eben ohne */ }
                }
                if (verkuenden !== false) { stempelSchreiben(id); }
            };

            // Jede Zählung bekommt eine Nummer. Trifft eine Antwort ein,
            // deren Nummer nicht mehr die letzte ist, wurde sie von einer
            // jüngeren Zählung überholt: sie wird verworfen, statt deren
            // Ergebnis zu überschreiben. Gemessen ohne diesen Schutz: eine
            // erste Antwort, die vier Sekunden brauchte, malte ihre veraltete
            // 7 über die 1 der zweiten - und schrieb sie zusätzlich in den
            // Speicher, wo sie den nächsten Seitenaufbau überstand.
            var laufNummer = {};
            var starten = function (schluessel) {
                laufNummer[schluessel] = (laufNummer[schluessel] || 0) + 1;
                return laufNummer[schluessel];
            };
            var aktuell = function (schluessel, nummer) {
                return laufNummer[schluessel] === nummer;
            };

            // Ein Zählergebnis: merken, malen, Marke löschen. Nur diese eine
            // Stelle schreibt in den Speicher, damit Gemerktes und Gezeigtes
            // nicht auseinanderlaufen können.
            var uebernehmen = function (schluessel, nummer, anzahl) {
                if (!aktuell(schluessel, nummer)) { return; }
                merken(schluessel, anzahl);
                markeLoeschen(schluessel);
                setBadge(schluessel, anzahl);
            };

            // Ein Fehlschlag: das Gemalte bleibt, der Speicher nicht. Die
            // Marke bleibt ebenfalls stehen - der nächste Aufbau soll es
            // noch einmal versuchen.
            var misslungen = function () {
                for (var i = 0; i < arguments.length; i++) {
                    vergessen(arguments[i]);
                }
            };

            // Der erste Anstrich, noch vor jeder Anfrage.
            ['favorites', 'sharingin', 'sharingout', 'sharinglinks'].forEach(function (id) {
                var gemerkt = erinnern(id);
                if (gemerkt !== null) { setBadge(id, gemerkt); }
            });

            // Eingehend -> "Mit Dir geteilt"
            var eingehendZaehlen = function () {
                var nummer = starten('sharingin');
                jQuery.ajax({
                    url: sharesUrl,
                    data: { format: 'json', shared_with_me: 'true', state: 'all' },
                    headers: { 'OCS-APIREQUEST': 'true' },
                    dataType: 'json'
                }).done(function (res) {
                    uebernehmen('sharingin', nummer, distinctFiles(ocsData(res)));
                }).fail(function () {
                    if (aktuell('sharingin', nummer)) { misslungen('sharingin'); }
                });
            };

            // Ausgehend: "Von Dir geteilt" + "Geteilt ueber einen Link" aus
            // EINEM Call.
            var ausgehendZaehlen = function () {
                var ausNummer = starten('sharingout');
                var linkNummer = starten('sharinglinks');
                jQuery.ajax({
                    url: sharesUrl,
                    data: { format: 'json' },
                    headers: { 'OCS-APIREQUEST': 'true' },
                    dataType: 'json'
                }).done(function (res) {
                    var data = ocsData(res);
                    // Die Ansicht "Von Dir geteilt" zeigt ALLE eigenen
                    // Freigaben, auch die per Link, je Datei eine Zeile
                    // (sharedfilelist.js fragt ohne share_types-Filter ab und
                    // buendelt je file_source). Die Zahl daneben zaehlt auf
                    // derselben Grundlage. Nur Nutzer- und Gruppen-Freigaben
                    // zu zaehlen stellte eine 2 neben eine Ansicht mit fuenf
                    // Zeilen.
                    uebernehmen('sharingout', ausNummer, distinctFiles(data));
                    uebernehmen('sharinglinks', linkNummer, distinctFiles(data, isLink));
                }).fail(function () {
                    if (aktuell('sharingout', ausNummer)) {
                        misslungen('sharingout', 'sharinglinks');
                    }
                });
            };

            // Favoriten -> DAV-REPORT über den OC.Files-Client.
            // getFilteredFiles resolved den Deferred IMMER als
            // (status, results) -> das zweite Argument ist die Liste. Der
            // Client kommt mit den Skripten der Dateien-App und ist nicht auf
            // jeder Seite sofort da; darauf wird gewartet, höchstens fünf
            // Sekunden lang.
            //
            // Es wartet immer nur EINE Schleife. Ohne diese Marke startete
            // ein Stern, der während des Wartens gesetzt wird, über
            // nachziehen() eine zweite: beide erhöhten denselben Zähler,
            // beide schickten am Ende einen REPORT. Gemessen (Startseite,
            // OC.Files künstlich zurückgehalten): zwei REPORTs statt einem.
            // Wer während des Wartens nachzählen lässt, bekommt das Ergebnis
            // der laufenden Schleife - sie zählt erst, wenn der Client da
            // ist, also nach der Änderung.
            var favVersuche = 0;
            var favWartet = false;
            var favoritenZaehlen = function () {
                if (!(window.OC && OC.Files && typeof OC.Files.getClient === 'function')) {
                    if (favWartet) { return; }
                    if (favVersuche++ < 50) {
                        favWartet = true;
                        window.setTimeout(function () {
                            favWartet = false;
                            favoritenZaehlen();
                        }, 100);
                    }
                    return;
                }
                var nummer = starten('favorites');
                try {
                    OC.Files.getClient()
                        .getFilteredFiles(
                            { favorite: true },
                            { properties: ['{http://owncloud.org/ns}fileid'] }
                        )
                        .then(function (status, list) {
                            uebernehmen('favorites', nummer, Array.isArray(list) ? list.length : 0);
                        }, function () {
                            if (aktuell('favorites', nummer)) { misslungen('favorites'); }
                        });
                } catch (e) { /* still */ }
            };

            var ZAEHLER = {
                eingehend: eingehendZaehlen,
                ausgehend: ausgehendZaehlen,
                favoriten: favoritenZaehlen
            };

            // Warum eine Gruppe fällig ist - oder null, wenn sie es nicht
            // ist. Der Grund wird zurückgegeben statt nur ein Ja/Nein, weil
            // er beim Nachmessen die einzige Auskunft ist, warum eine
            // Anfrage im Mitschnitt steht.
            // Hat der Benutzer die Seite neu geladen? Das ist die Geste
            // "sag mir, was jetzt gilt" - und der einzige Weg, mit dem er eine
            // Aenderung von aussen selbst holen kann. Ohne diese Bedingung
            // bliebe eine fremde Freigabe ueber beliebig viele Seitenaufbauten
            // unsichtbar, bis das Zeitnetz greift (fuenf bzw. fuenfzehn
            // Minuten); auch F5 haette daran nichts geaendert, und genau das
            // waere die Stelle, an der jemand an der Anzeige zweifelt.
            // Ein Seitenwechsel innerhalb der Anwendung faellt NICHT darunter -
            // dort gilt weiter der gemerkte Stand, und darin liegt die
            // Ersparnis.
            var neugeladen = (function () {
                try {
                    if (typeof performance !== 'undefined'
                        && typeof performance.getEntriesByType === 'function') {
                        var n = performance.getEntriesByType('navigation');
                        if (n && n.length) { return n[0].type === 'reload'; }
                    }
                    // Rueckfall fuer aeltere Browser: 1 == TYPE_RELOAD.
                    return !!(performance && performance.navigation
                        && performance.navigation.type === 1);
                } catch (e) {
                    return false;
                }
            }());

            var gruppeFaellig = function (name) {
                var g = GRUPPEN[name];
                var grund = null;
                if (neugeladen) { return 'neu geladen'; }
                g.badges.forEach(function (id) {
                    if (grund) { return; }
                    if (markeLesen(id)) { grund = 'Marke'; return; }
                    var e = eintrag(id);
                    if (!e) { grund = 'kein Stand'; return; }
                    if ((Date.now() - e.zeit) > g.netz) { grund = 'Zeitnetz'; return; }
                    if (stempelLesen(id) > e.zeit) { grund = 'anderer Reiter'; }
                });
                return grund;
            };
            var gruppeZaehlen = function (name) {
                // Vor dem Zählen markieren: bricht die Zählung ab oder wird
                // die Seite gewechselt, bleibt die Fälligkeit erhalten. Ohne
                // Verkündung - der eigene Reiter weiss es ja schon, und die
                // anderen haben keinen Anlass, deswegen zu zählen.
                GRUPPEN[name].badges.forEach(function (id) { markeSetzen(id, false); });
                ZAEHLER[name]();
            };

            // ---- der Aufbau: nur zählen, wo es einen Grund gibt ----
            //
            // __ocoZaehlGruende ist die einzige Auskunft darüber, WARUM eine
            // Anfrage im Netzmitschnitt steht. Ohne sie ist beim Nachmessen
            // nicht zu unterscheiden, ob eine Zählung wegen einer Marke, eines
            // abgelaufenen Netzes oder eines fehlenden Standes lief - und
            // damit auch nicht, ob die Regel greift. Sie kostet ein Objekt mit
            // drei Feldern und wird nirgends gelesen.
            window.__ocoZaehlGruende = {};
            ['favoriten', 'eingehend', 'ausgehend'].forEach(function (name) {
                var grund = gruppeFaellig(name);
                window.__ocoZaehlGruende[name] = grund;
                if (grund) { gruppeZaehlen(name); }
            });

            // Nach einer Änderung ziehen die Zahlen nach, ohne Neuladen. Hier
            // wird nur ZUGEHÖRT: jede schreibende jQuery-Anfrage an eine der
            // beiden Schnittstellen lässt gebündelt neu zählen.
            //
            //   .../apps/files_sharing/api/v1/shares   Teilen-Dialog und
            //       Link-Leiste, beide ueber jQuery beziehungsweise Backbone.
            //   .../apps/files/api/v1/files/<pfad>     der Stern. Er ist eine
            //       Schlagwort-Änderung: apps/files/js/tagsplugin.js schickt
            //       die neue Schlagwortliste per POST an diesen Endpunkt -
            //       für den Stern in der Zeile wie für den in der
            //       Detailleiste. Ohne diesen Horcher blieb die Favoriten-Zahl
            //       bis zum nächsten Seitenaufbau stehen.
            //   .../files_trashbin/ajax/undelete.php   Wiederherstellen aus
            //       dem Papierkorb. Es bringt Favoriten UND Freigaben zurück,
            //       und es ist ein $.post - anders als das Löschen, das roh
            //       über XMLHttpRequest geht und deshalb weiter unten vom
            //       Beobachter erledigt wird.
            //
            // Gebündelt wird nach Art: eine Freigabe-Änderung zieht die drei
            // Freigabe-Zahlen nach, ein Stern nur die Favoriten. Wer in einem
            // Zug beides tut, bekommt beides - die fälligen Arten sammeln
            // sich, bis der Sammler abläuft.
            var nachziehTimer = null;
            var nachziehFaellig = {};
            var nachziehen = function (art, verkuenden) {
                if (!ART_GRUPPEN[art]) { return; }
                // Die Marke SOFORT setzen, nicht erst wenn der Sammler
                // abläuft: wer in den 300 ms die Seite wechselt, nimmt die
                // Fälligkeit sonst nicht mit.
                ART_BADGES[art].forEach(function (id) { markeSetzen(id, verkuenden); });
                nachziehFaellig[art] = true;
                if (nachziehTimer) { window.clearTimeout(nachziehTimer); }
                nachziehTimer = window.setTimeout(function () {
                    nachziehTimer = null;
                    var faellig = nachziehFaellig;
                    nachziehFaellig = {};
                    Object.keys(faellig).forEach(function (a) {
                        ART_GRUPPEN[a].forEach(function (name) {
                            if (name === 'favoriten') {
                                // Eine wartende Schleife zählt ohnehin neu;
                                // nur wenn keine läuft, darf das Warten von
                                // vorn beginnen.
                                if (!favWartet) { favVersuche = 0; }
                            }
                            gruppeZaehlen(name);
                        });
                    });
                }, 300);
            };
            jQuery(document).ajaxComplete(function (ereignis, xhr, einstellungen) {
                var url = (einstellungen && einstellungen.url) || '';
                var art = String((einstellungen && einstellungen.type) || 'GET').toUpperCase();
                if (art === 'GET') { return; }
                if (url.indexOf('/apps/files_sharing/api/v1') !== -1
                    && url.indexOf('/shares') !== -1) {
                    nachziehen('freigaben');
                    return;
                }
                if (url.indexOf('/apps/files/api/v1/files/') !== -1) {
                    nachziehen('favoriten');
                    return;
                }
                if (url.indexOf('/files_trashbin/ajax/undelete.php') !== -1) {
                    // Wiederherstellen kann beides zurückbringen.
                    nachziehen('freigaben');
                    nachziehen('favoriten');
                }
            });

            // Ein anderer Reiter hat etwas gesehen. Ohne Verkündung
            // weiterreichen, sonst antworten sich zwei Reiter endlos.
            window.addEventListener('storage', function (e) {
                if (!e.key || !wer) { return; }
                if (e.key.indexOf('oco-zaehler-' + wer + '-stempel-') !== 0) { return; }
                var id = e.key.slice(('oco-zaehler-' + wer + '-stempel-').length);
                if (id === 'favorites') { nachziehen('favoriten', false); }
                else if (ART_BADGES.freigaben.indexOf(id) !== -1) { nachziehen('freigaben', false); }
            });

            /* ---------- Nulltarif: die Zahl aus der geladenen Liste ----------
             * Die Ansichten LADEN IHRE ZAHL BEREITS. Wer auf "Favoriten"
             * wechselt, löst ohnehin denselben DAV-REPORT aus, auf dem die
             * Zahl beruht; die drei Freigabe-Ansichten bündeln je file_source,
             * exakt die Grundlage von distinctFiles(). fileList.files ist die
             * VOLLSTÄNDIGE Liste (setFiles setzt sie vor dem Rendern, ohne zu
             * filtern) - ihre Länge IST die Zahl, zum Nulltarif.
             *
             * Das räumt genau den Fall ab, in dem eine falsche Zahl am
             * sichtbarsten wäre: neben der Liste, die die Wahrheit zeigt.
             *
             * NUR IN DER WURZEL der Ansicht. Wer in der Favoritenansicht in
             * einen Ordner klickt, sieht dessen Inhalt - files.length ist dann
             * etwas ganz anderes, und ohne diese Prüfung schriebe der
             * Nulltarif eine falsche Zahl in den Speicher, die den
             * Seitenwechsel überlebt.
             *
             * Über starten() wird der Wert zur jüngsten Zählung: eine noch
             * laufende Anfrage kann ihn nicht mehr überschreiben. Richtig so -
             * die Liste ist gerade eben geladen worden. */
            //
            // Die Liste wird NICHT aus dem Ereignis genommen, sondern beim
            // Namen: der Behaelter #app-content-view traegt die gerade
            // gezeigte Ansicht in data-view, und jede Ansicht haelt ihre
            // Liste an einer festen Stelle. Aus dem Ereignis genommen waere
            // sie zweimal falsch: 'fileActionsReady' feuert auch bei einer
            // einzelnen neu gezeichneten Zeile (dann waere ein spaeter
            // eintreffendes, aelteres Ergebnis das juengste), und eine LEERE
            // Ansicht feuert es gar nicht - gerade dort ist die alte Zahl
            // neben der leeren Liste am sichtbarsten falsch.
            //
            // ACHTUNG bei den Kennungen: sie sind gegenlaeufig benannt.
            // files_sharing/js/app.js:36 gibt der EINGEHENDEN Liste
            // ("Shared with you", sharedWithUser: true) die Kennung
            // 'shares.self', der AUSGEHENDEN 'shares.others'. Wer sich auf
            // den Namen verlaesst, vertauscht die beiden Zahlen.
            var ANSICHT_LISTE = {
                favorites: function () {
                    return window.OCA && OCA.Files && OCA.Files.FavoritesPlugin
                        ? OCA.Files.FavoritesPlugin.favoritesFileList : null;
                },
                sharingin: function () {
                    return window.OCA && OCA.Sharing && OCA.Sharing.App
                        ? OCA.Sharing.App._inFileList : null;
                },
                sharingout: function () {
                    return window.OCA && OCA.Sharing && OCA.Sharing.App
                        ? OCA.Sharing.App._outFileList : null;
                },
                sharinglinks: function () {
                    return window.OCA && OCA.Sharing && OCA.Sharing.App
                        ? OCA.Sharing.App._linkFileList : null;
                }
            };
            var ausListe = function () {
                var behaelter = document.getElementById('app-content-view');
                if (!behaelter) { return; }
                var id = behaelter.getAttribute('data-view');
                if (!ANSICHT_LISTE[id]) { return; }
                var liste = null;
                try { liste = ANSICHT_LISTE[id](); } catch (e) { return; }
                if (!liste || !liste.files || typeof liste.files.length !== 'number') { return; }
                if (typeof liste.getCurrentDirectory !== 'function'
                    || liste.getCurrentDirectory() !== '/') { return; }
                uebernehmen(id, starten(id), liste.files.length);
            };

            /* ---------- Beobachter: Löschen und Verschieben ----------
             * Für Löschen und Verschieben gibt es KEIN Ereignis. Das ist
             * gemessen, nicht vermutet: beim Bedienweg Zeilenmenü -> Löschen
             * -> Rückfrage bestätigen sieht ein reiner Zuhörer ausschliesslich
             * ein rohes XHR DELETE (das jQuery nicht sieht) und die
             * verschwundene Zeile. filelist.js remove() feuert nach aussen
             * nichts.
             *
             * Zum Vergleich, damit die Asymmetrie klar ist: UMBENENNEN feuert
             * sehr wohl ('fileActionsReady' aus updateRow) - ist für die vier
             * Zahlen aber völlig folgenlos, weil Favoritenmarke und Freigabe
             * an der fileid hängen und nicht am Namen. Darauf zu zählen wäre
             * reine Verschwendung. VERSCHIEBEN dagegen endet wieder in
             * remove() und feuert nichts.
             *
             * Der einzige präzise Weg ohne Eingriff in Abläufe ist deshalb ein
             * MutationObserver auf dem jeweils aktuellen #fileList. Er ist
             * reines Zuhören - und er liefert sogar mehr als ein Ereignis: die
             * entfernte Zeile trägt data-tags (Favorit), data-share-types und
             * data-share-owner. Man weiss also, WELCHE Zahl fällig ist, und
             * kann bei einer gewöhnlichen Datei ganz auf das Zählen
             * verzichten. Eine gewöhnliche Datei zu löschen kostet damit NULL
             * Anfragen; vorher kostete es drei beim nächsten Aufbau.
             *
             * getstoragestats.php taugt NICHT als Ersatzsignal, obwohl es beim
             * Löschen feuert und jQuery ist: es feuert auch bei jedem
             * Ordnerwechsel und alle fünf Minuten von selbst. Darauf zu zählen
             * erhöhte die Last. */
            var beobachter = null;
            var beobachteterKnoten = null;
            // Die Umbaumarke. #fileList wird bei JEDEM Ansichts- und
            // Ordnerwechsel komplett geleert - gemessen: ein Klick auf
            // "Favoriten" entfernte 11 Zeilen auf einen Schlag, davon 5 mit
            // data-tags. Ein ungefilterter Beobachter machte daraus 5
            // Nachzählungen, also MEHR Last als vorher.
            var umbau = false;
            var umbauUhr = null;
            var umbauZu;
            var umbauAuf = function () {
                umbau = true;
                if (umbauUhr) { window.clearTimeout(umbauUhr); }
                // Notausgang: bricht ein Abruf ab, feuert 'afterChangeDirectory'
                // nie (filelist.js kehrt bei status 0 vorher zurück). Ohne
                // diese Uhr stünde die Marke dann für immer offen und der
                // Beobachter wäre stumm.
                umbauUhr = window.setTimeout(function () { umbau = false; }, 10000);
            };
            umbauZu = function () {
                if (umbauUhr) { window.clearTimeout(umbauUhr); umbauUhr = null; }
                // NICHT sofort schliessen. Die Rückrufe des Beobachters sind
                // Mikrotasks: sie laufen nach der synchronen Ereigniskette, in
                // der die Zeilen verschwunden sind. Ein sofortiges Schliessen
                // wäre zu früh und liesse genau die Zeilen durch, gegen die
                // die Marke steht.
                window.setTimeout(function () { umbau = false; }, 0);
            };
            // Geöffnet wird die Marke nur von Ereignissen, deren Gegenstück
            // sicher folgt:
            //   changeDirectory / afterChangeDirectory - der Ordnerwechsel.
            //   hide / show am Behälter - der Ansichtswechsel. navigation.js
            //      feuert beide in _ansichtEinsetzen, unmittelbar um das
            //      .html(markup) herum; die Marke steht also nur für die
            //      Dauer dieses einen Aufrufs offen.
            //
            // 'urlChanged' und 'itemChanged' standen hier auch einmal - das
            // war ein Fehler, und zwar ein gemessener: sie feuern auch OHNE
            // folgenden Listenumbau (das Schliessen der Detailleiste schreibt
            // die Adresse um), und dann bleibt die Marke bis zum Notausgang
            // offen. In genau diesem Fenster wurde ein Verschieben
            // verschluckt: die Zeile verschwand, der Beobachter sah sie,
            // verwarf sie aber als Umbau - null Anfragen, wo zwei fällig
            // waren.
            //
            // hide/show sind sehr allgemeine Namen. Sie werden deshalb NICHT
            // am Dokument abgefangen, sondern mit dem Behälter als Filter -
            // ein 'show' aus irgendeinem Aufklappmenü darf die Marke nicht
            // anfassen.
            jQuery(document).on('changeDirectory', umbauAuf);
            jQuery(document).on('hide', '#app-content-view', umbauAuf);
            jQuery(document).on('afterChangeDirectory apprendered', umbauZu);
            jQuery(document).on('show', '#app-content-view', umbauZu);

            var artDerZeile = function (tr) {
                var tags = tr.getAttribute('data-tags') || '';
                if (tags.indexOf('_$!<Favorite>!$_') !== -1) { return 'favoriten'; }
                if (tr.getAttribute('data-share-types')
                    || tr.getAttribute('data-share-owner')) { return 'freigaben'; }
                return null;
            };

            var beobachterRueckruf = function (saetze) {
                // (1) Hängt der beobachtete Knoten noch? Beim Ansichtswechsel
                // ersetzt navigation.js den Inhalt per .html(markup) - der
                // alte #fileList ist dann abgehängt, und alles, was er noch
                // meldet, gehört zur abgeräumten Ansicht. Ohne diese Prüfung
                // meldete er ausserdem stumm nichts mehr: die klassische Form
                // eines grün meldenden Tests, der nichts mehr misst.
                if (beobachteterKnoten !== document.getElementById('fileList')
                    || !document.contains(beobachteterKnoten)) {
                    anhaengen();
                    return;
                }
                // (2) Umbau: der Ordnerwechsel leert die Liste. Er tut das in
                // EINEM Zug - empty() und das Neuzeichnen liegen in derselben
                // Aufgabe -, also in genau EINEM Rückruf. Der wird verworfen,
                // und damit ist die Marke erledigt: alles Weitere ist wieder
                // gewöhnliche Bedienung. Das ist genauer als auf die Uhr zu
                // warten - wer gleich nach dem Ordnerwechsel löscht, soll
                // nicht durchs Raster fallen.
                if (umbau) { umbauZu(); return; }

                var raus = [];
                var reinIds = {};
                saetze.forEach(function (satz) {
                    Array.prototype.forEach.call(satz.addedNodes, function (k) {
                        if (k.nodeType === 1 && k.tagName === 'TR' && k.getAttribute('data-file')) {
                            reinIds[k.getAttribute('data-id')] = true;
                        }
                    });
                    Array.prototype.forEach.call(satz.removedNodes, function (k) {
                        if (k.nodeType === 1 && k.tagName === 'TR' && k.getAttribute('data-file')) {
                            raus.push(k);
                        }
                    });
                });

                var faellig = {};
                raus.forEach(function (tr) {
                    // (3) Im selben Stapel mit derselben fileid wieder da? Dann
                    // wurde die Zeile nur neu gezeichnet. updateRow() nimmt sie
                    // heraus und setzt sie wieder ein - genau das passiert beim
                    // Umbenennen, beim Setzen des Sterns und beim Sortieren.
                    if (reinIds[tr.getAttribute('data-id')]) { return; }
                    var art = artDerZeile(tr);
                    if (art) { faellig[art] = true; }
                });
                Object.keys(faellig).forEach(function (art) { nachziehen(art); });
            };

            // Der #fileList-Knoten ÜBERLEBT den Ansichtswechsel nicht
            // (gemessen: nach dem Wechsel ist er weder derselbe Knoten noch
            // im Dokument). Der Beobachter muss deshalb dem jeweils aktuellen
            // Knoten folgen - ein einmal gesetzter hinge danach an einem
            // abgehängten Knoten und wäre stumm, ohne Fehlermeldung.
            var anhaengen = function () {
                if (!window.MutationObserver) { return; }
                var knoten = document.getElementById('fileList');
                if (!knoten || knoten === beobachteterKnoten) { return; }
                if (beobachter) { beobachter.disconnect(); }
                beobachteterKnoten = knoten;
                beobachter = new MutationObserver(beobachterRueckruf);
                beobachter.observe(knoten, { childList: true });
            };
            // Angehängt wird an denselben Ereignissen, an denen eine Ansicht
            // fertig ist. 'fileActionsReady' trägt zusätzlich die Liste - das
            // ist der Nulltarif oben.
            // 'updated' feuert am Ende von setFiles - also genau dann, wenn
            // eine Liste frisch geladen ist. Das ist der Augenblick fuer den
            // Nulltarif. 'fileActionsReady' und 'apprendered' haengen nur den
            // Beobachter nach.
            jQuery(document).on('updated', function () { anhaengen(); ausListe(); });
            jQuery(document).on('fileActionsReady apprendered afterChangeDirectory', anhaengen);
            anhaengen();
        }
        }

        // Alles Weitere ist Oberflaeche der Dateien-App selbst - auf anderen
        // Seiten gibt es weder Dateiliste noch Detailpanel noch Upload.
        if (!dateiApp) { return; }

        /* ---------- 2) Farbige Datei-Typ-Icons ---------- */
        var TYPE_MAP = {
            doc: 'DOC', docx: 'DOC', odt: 'DOC', rtf: 'DOC',
            xls: 'XLS', xlsx: 'XLS', ods: 'XLS',
            csv: 'CSV',
            ppt: 'PPT', pptx: 'PPT', odp: 'PPT',
            pdf: 'PDF',
            txt: 'TXT', md: 'TXT', log: 'TXT',
            zip: 'ZIP', rar: 'ZIP', gz: 'ZIP', '7z': 'ZIP', tar: 'ZIP',
            mp3: 'AUD', wav: 'AUD', flac: 'AUD', ogg: 'AUD',
            mp4: 'VID', mov: 'VID', avi: 'VID', mkv: 'VID', webm: 'VID',
            js: 'COD', ts: 'COD', php: 'COD', py: 'COD', json: 'COD',
            html: 'COD', css: 'COD', xml: 'COD', sh: 'COD'
        };
        var IMG_EXT = { jpg: 1, jpeg: 1, png: 1, gif: 1, svg: 1, webp: 1, bmp: 1, ico: 1 };

        function badgeFor(ext) {
            if (TYPE_MAP[ext]) { return { cls: 'oco-t-' + TYPE_MAP[ext].toLowerCase(), label: TYPE_MAP[ext] }; }
            return { cls: 'oco-t-generic', label: (ext || 'FILE').slice(0, 4).toUpperCase() };
        }
        // Die Typenkuerzel (TXT, PDF, DIR …) stammen aus der vorherigen Runde.
        // Der Entwurf zeigt an dieser Stelle das Dateisymbol, kein Kuerzel -
        // die Funktion bleibt als Aufrufziel bestehen und tut nichts mehr.
        // Die Typklassen an der Zeile werden weiter gesetzt; an ihnen haengen
        // die Regeln fuer die Vorschau von Bildern.
        function addLabel(thumb, label) {
        }
        function nameForTypeBadge(tr) {
            var nameWrap = tr.querySelector('td.filename .nametext');
            var name = '';

            if (nameWrap) {
                name = nameWrap.getAttribute('data-original-title')
                    || nameWrap.getAttribute('title')
                    || nameWrap.textContent
                    || '';
            }
            if (!name) {
                name = tr.getAttribute('data-file') || '';
            }

            name = name.replace(/^\.?\//, '').replace(/\.d\d+$/i, '');
            return name;
        }
        function colorizeRow(tr) {
            if (!tr || tr.classList.contains('oco-typed')) { return; }
            var thumb = tr.querySelector('td.filename .thumbnail');
            if (!thumb) { return; }
            if (tr.getAttribute('data-type') === 'dir') {
                tr.classList.add('oco-typed', 'oco-t-dir');
                addLabel(thumb, 'DIR');
                return;
            }
            var name = nameForTypeBadge(tr);
            // lastIndexOf>0 -> fuehrender Punkt von Dotfiles (.htaccess) zaehlt NICHT als Extension
            var dot = name.lastIndexOf('.');
            var ext = (dot > 0 ? name.slice(dot + 1) : '').toLowerCase();
            if (IMG_EXT[ext]) { return; }            // Bilder behalten ihre Vorschau
            var b = badgeFor(ext);
            tr.classList.add('oco-typed', b.cls);
            addLabel(thumb, b.label);
        }
        // Status-Chip "Geteilt" an geteilte Reihen (Share-Action ist .permanent/.shared-style).
        function markShared(tr) {
            if (tr.closest('#app-content-view[data-view="sharingin"]')) {
                var incomingChip = tr.querySelector('td.filename .oco-status-chip');
                if (incomingChip) { incomingChip.parentNode.removeChild(incomingChip); }
                return;
            }
            if (tr.querySelector('td.filename .oco-status-chip')) { return; }   // Chip schon da
            // NUR .shared-style = wirklich geteilt (.permanent ist auf JEDER Reihe)
            if (!tr.querySelector('.action-share.shared-style')) { return; }
            var nameWrap = tr.querySelector('td.filename a.name .nametext')
                        || tr.querySelector('td.filename a.name');
            if (!nameWrap) { return; }
            var chip = document.createElement('span');
            chip.className = 'oco-status-chip';
            // Kein fest verdrahtetes Deutsch: 'Shared' liegt im core-Katalog.
            // Das führende Leerzeichen trennt Name und Marke als Wörter („Notizen.md
            // Geteilt“ statt „Notizen.mdGeteilt“), damit der sichtbare Text Teil des
            // Namens „Notizen.md, Geteilt“ bleibt (WCAG 2.5.3); im inline-flex-Chip
            // wird es nicht gezeichnet.
            chip.textContent = ' ' + ((typeof t === 'function') ? t('core', 'Shared') : 'Shared');
            nameWrap.appendChild(chip);
        }
        /* Die Aktionsleiste wurde in "Mit Dir geteilt" frueher in die
         * Zustandszelle verschoben. In einer Tabellenzelle ist sie ein
         * Blockkind und fiel unter deren Text: Freigabesymbol und drei Punkte
         * standen als zweite Zeile UNTER "Geteilt von …", und der Name brach
         * auf 170 Pixeln mit Auslassungspunkten ab (gemessen 09.09.2026:
         * Name 134x15 auf y 204, Leiste 64x24 auf y 219).
         * Die Leiste bleibt jetzt in der Namenszelle - dort steht sie in allen
         * acht Ansichten, und dort traegt sie eine Flex-Reihe. Der Freigebende
         * hat dafuer eine eigene Spalte bekommen (sharedfilelist.js). */
        function colorizeAll(root) {
            root = root || document;
            var rows = root.querySelectorAll('#fileList tr[data-file]');
            for (var i = 0; i < rows.length; i++) {
                colorizeRow(rows[i]);
                markShared(rows[i]);
            }
        }

        var fileListRoot = document.getElementById('app-content') || document;
        var coObserver = null;
        function colorizeSafe() {
            // Observer waehrend des eigenen Mutierens pausieren -> kein Selbst-Retrigger.
            if (coObserver) { coObserver.disconnect(); }
            colorizeAll(fileListRoot);
            if (coObserver && fileListRoot && document.contains(fileListRoot)) {
                coObserver.observe(fileListRoot, {
                    attributes: true,
                    attributeFilter: ['class'],
                    childList: true,
                    subtree: true
                });
            }
        }
        if (fileListRoot && window.MutationObserver) {
            var coTimer = null;
            coObserver = new MutationObserver(function () {
                if (coTimer) { return; }
                coTimer = setTimeout(function () { coTimer = null; colorizeSafe(); }, 120);
            });
            colorizeSafe();                          // initialer Lauf + Observer-Start
        } else {
            colorizeAll();
        }

        /* Abschnitt 3 (Typkachel der Detailleiste) ist ersatzlos entfallen.
         *
         * Er färbte die Vorschaufläche der Detailleiste nach Dateityp ein:
         * Hintergrundbild weg, Klassen .oco-typed/.oco-t-* daran. Gestaltet
         * wurden diese Klassen ausschließlich in owncloud-online-modern.css,
         * und dieses Blatt wird in der Produktoberfläche nicht mehr
         * ausgeliefert (TemplateLayout::dropLegacyDesignLayer). Uebrig blieb
         * ein Skript, das das Dateisymbol weglöscht und nichts an seine
         * Stelle setzt - und ein Wettlauf mit der Ansicht selbst: gemessen
         * wurde bei 91 ms das formatfüllende Ordnersymbol und ab 227 ms die
         * leere Kachel. Beides war der Fehler. Das Symbol gestaltet jetzt
         * owncloud-online-screens.css über .oco-ohne-vorschau. */

        /* Die Loesch-Bestaetigung ist in owncloud-online-screens.js
         * umgezogen: sie fragt jetzt bei jedem Loeschvorgang (so das README)
         * und ihre Texte kommen aus der Uebersetzungsschicht. Zwei Wrapper
         * um dieselbe Funktion haetten zwei Rueckfragen ergeben. */
    });
})();
