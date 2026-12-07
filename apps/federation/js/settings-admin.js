/**
 * @author Björn Schießle <schiessle@owncloud.com>
 *
 * @copyright Copyright (c) 2018, ownCloud GmbH
 * @license AGPL-3.0
 *
 * This code is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License, version 3,
 * as published by the Free Software Foundation.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License, version 3,
 * along with this program.  If not, see <http://www.gnu.org/licenses/>
 *
 */

(function( $ ) {
 
    // ocFederationAddServer
    $.fn.ocFederationAddServer = function() {

        /* Go easy on jquery and define some vars
        ========================================================================== */

        var $wrapper = $(this),
            
            // Buttons
            $btnAddServer   = $wrapper.find("#ocFederationAddServerButton"),
            $btnSubmit      = $wrapper.find("#ocFederationSubmit"),
            
            // Inputs
            $inpServerUrl   = $wrapper.find("#serverUrl"),
            // Feld samt Beschriftung: gezeigt und versteckt wird beides
            $fldServerUrl   = $inpServerUrl.closest('.oco-feldpaar'),
            $inpAutoAddServers = $wrapper.find("#autoAddServers"),

            // misc
            $msgBox         = $wrapper.find("#ocFederationAddServer .msg"),
            $srvList        = $wrapper.find("#listOfTrustedServers");


        /* Interaction
        ========================================================================== */

        $btnAddServer.on('click', function() {
            $btnAddServer.addClass('hidden');
            $fldServerUrl.removeClass('hidden');
            $inpServerUrl.focus();
        });

        // trigger server removal
        $srvList.on('click', 'li > .icon-delete', function() {
            var $this = $(this).parent();
            var id = $this.attr('id');
            
            removeServer( id );
        });

        $inpAutoAddServers.on("change", function() {
            $.post(
                OC.generateUrl('/apps/federation/auto-add-servers'),
                {
                    autoAddServers: $(this).is(":checked")
                }
            );
        });

        $btnSubmit.on("click", function()
        {
            addServer($inpServerUrl.val());
        });

        $inpServerUrl.on("change keyup", function (e) {

            console.log("typing away");

            url = $(this).val();

            // toggle add-button visibility based on input length
            if ( url.length > 0 )
                $btnSubmit.removeClass("hidden")
            else
                $btnSubmit.addClass("hidden")

            // Enter fügt hinzu, nur nicht bei leerem Feld: Wer „+ Server
            // hinzufügen“ mit der Eingabetaste auslöst, hat den Fokus beim
            // Loslassen der Taste schon im Feld. Dieses keyup schickte eine
            // leere Adresse ab, gleich nach dem Öffnen stand eine Fehlermeldung da.
            if (e.keyCode === 13 && url.length > 0) { // add server on "enter"
                addServer(url);
            } else if (e.keyCode === 27) { // hide input filed again in ESC
                $btnAddServer.removeClass('hidden');
                $inpServerUrl.val("");
                $fldServerUrl.addClass('hidden');
                $btnSubmit.addClass('hidden');
                // Der Fokus stand im Feld, das jetzt verschwindet: zurück an den Auslöser
                $btnAddServer.focus();
            }
        });
    };
    
    /* private Functions
    ========================================================================== */

    function addServer( url ) {
        OC.msg.startSaving('#ocFederationAddServer .msg');

        $.post(
            OC.generateUrl('/apps/federation/trusted-servers'),
            {
                url: url
            }
        ).done(function (data) {
            $("#serverUrl").attr('value', '');
            // Die Adresse als Text, nicht als HTML: sie kommt so zurück, wie
            // sie eingegeben wurde. Löschen ist ein Knopf wie in der Vorlage
            // (templates/settings-admin.php).
            $("#listOfTrustedServers").prepend(
                $('<li>')
                    .attr('id', data.id)
                    .append($('<span class="oco-fedurl"></span>').text(data.url))
                    .append(document.createTextNode(' '))
                    .append($('<span class="oco-chip oco-fedstatus oco-fedstatus--pending"></span>')
                        .text(t('federation', 'Connection pending')))
                    .append(document.createTextNode(' '))
                    .append($('<button type="button" class="icon icon-delete"></button>')
                        .attr('aria-label', t('core', 'Delete') + ': ' + data.url))
            );
            OC.msg.finishedSuccess('#ocFederationAddServer .msg', data.message);
        })
        .fail(function (jqXHR) {
            OC.msg.finishedError('#ocFederationAddServer .msg', JSON.parse(jqXHR.responseText).message);
        });
    };

    function removeServer( id ) {
        $.ajax({
            url: OC.generateUrl('/apps/federation/trusted-servers/' + id),
            type: 'DELETE',
            success: function(response) {
                var $zeile = $("#ocFederationSettings").find("#" + id);
                // Der Fokus stand auf dem Löschknopf der Zeile, die jetzt
                // verschwindet: weiter zur nächsten Zeile, sonst zur
                // vorigen, sonst zum Knopf „+ Server hinzufügen“ - nicht
                // an den Anfang der Seite (WCAG 2.4.3).
                var hatteFokus = $zeile.find('.icon-delete').is(':focus');
                var $ziel = $zeile.next('li').find('.icon-delete');
                if (!$ziel.length) {
                    $ziel = $zeile.prev('li').find('.icon-delete');
                }
                if (!$ziel.length) {
                    $ziel = $("#ocFederationAddServerButton:visible, #serverUrl:visible").first();
                }
                $zeile.remove();
                if (hatteFokus) {
                    $ziel.focus();
                }
            }
        });
    }

 
})( jQuery );

$(document).ready(function () {

    $('#ocFederationSettings').ocFederationAddServer();
    
});
