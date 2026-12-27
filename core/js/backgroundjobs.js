/**
* ownCloud
*
* @author Jakob Sack
* @copyright Copyright (c) 2012 Jakob Sack owncloud@jakobsack.de
*
* This library is free software; you can redistribute it and/or
* modify it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE
* License as published by the Free Software Foundation; either
* version 3 of the License, or any later version.
*
* This library is distributed in the hope that it will be useful,
* but WITHOUT ANY WARRANTY; without even the implied warranty of
* MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
* GNU AFFERO GENERAL PUBLIC LICENSE for more details.
*
* You should have received a copy of the GNU Affero General Public
* License along with this library.  If not, see <http://www.gnu.org/licenses/>.
*
* @copyright Copyright (c) 2026, BW-Tech GmbH
*
* Modified by BW-Tech GmbH on 2026-12-26.
* Changes:
*   - Do not run a job from the pages that ask for a login or a password
*
*/

// start worker once page has loaded
$(document).ready(function(){
	// Nicht auf den Seiten, auf denen man sich erst ausweist (Gast-Vorlage:
	// Anmeldung, zweiter Faktor, Kennwort eines Links). Wer dort sofort
	// abschickt, etwa ein Kennwortprogramm, bekommt eine neue Sitzungskennung,
	// während dieser Aufruf noch mit der alten unterwegs ist. Die alte gibt es
	// dann nicht mehr: Der Server beginnt für den Aufruf eine leere Sitzung, und
	// deren Cookie ersetzt das der Anmeldung - sie wäre sofort wieder weg.
	if (document.body.id === 'body-login') {
		return;
	}
	$.get( OC.webroot+'/cron.php' );
});
