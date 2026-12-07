<?php
/**
 * @author Noveen Sachdeva "noveen.sachdeva@research.iiit.ac.in"
 *
 * @license AGPL-3.0
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-08-10.
 * Changes:
 *   - Accessibility at ownCloud.online - WACG 2.1 AA Check [OC-WCAG-271,-272, -...
 */

script('settings', 'panels/cors');

?>

<div class="section" id="cors">
	<h2 class="app-name">CORS</h2>
	<?php /* Die Unterzeile stand fest auf Englisch („Cross-Origin Resource
			 Sharing“) – auch in der deutschen Oberfläche. Sie sagt jetzt in
			 der Kontosprache, worum es geht. */ ?>
	<span class="app-name"><?php p($l->t('Access from other websites')); ?></span>

	<h3><?php p($l->t('White-listed Domains')); ?></h3>
	<p id="noDomains" <?php if (!empty($_['domains'])) { ?>class="hidden"<?php } ?>>
		<?php p($l->t('No Domains.')); ?>
	</p>

	<?php /* Ohne Domains wuerde sonst die leere Tabelle samt Spaltenkopf NEBEN
			 der Meldung "Keine Domains" stehen: das Template rendert sie
			 unbedingt, und PersonalCors.render() blendet sie zwar aus, laeuft
			 beim ersten Seitenaufbau aber nicht. Assistive Technik kuendigt
			 dann eine Datentabelle ohne Daten an. */ ?>
	<table class="grid<?php if (empty($_['domains'])) { ?> hidden<?php } ?>">
		<thead>
		<tr>
			<th id="headerName" scope="col"><?php p($l->t('Domain')); ?></th>
			<?php /* Wie in der Benutzerliste: scope und ein Name fuer die Aktionsspalte,
					 sichtbar bleibt sie leer (1.3.1). */ ?>
			<th id="headerRemove" scope="col"><span class="hidden-visually"><?php p($l->t('Delete')); ?></span>&nbsp;</th>
		</tr>
		</thead>
		<tbody>
			<?php foreach ($_['domains'] as $id => $domain) { ?>
				<tr>
					<td><?php p($domain); ?></td>
					<td>
						<input data-domain="<?php p($domain) ?>" type="button" class="button icon-delete removeDomainButton" value="" aria-label="<?php p($l->t('Delete')); ?>">
					</td>
				</tr>
			<?php } ?>
		</tbody>
	</table>

	<h3><?php p($l->t('Add Domain')); ?></h3>
	<?php /* Das </form> stand hier ohne oeffnendes Gegenstueck - der Browser
			 verwarf es. Damit gehoerten Feld und Schaltflaeche zu keiner Form,
			 und die Eingabetaste im Domainfeld loeste nichts aus: der einzige
			 Handler haengt am Klick. Mit einer echten Form gilt wieder die
			 uebliche Erwartung. */ ?>
	<?php /* Die Beschriftung steht sichtbar über dem Feld (Feldpaar). Vorher
			 trug es nur den Platzhalter „Domain“, der beim Tippen verschwand
			 (WCAG 3.3.2). */ ?>
	<form id="corsAddDomain">
		<div class="oco-feldpaar">
			<label for="domain"><?php p($l->t('Domain')); ?></label>
			<input id="domain" name="domain" type="text">
		</div>
		<input id="corsAddNewDomain" type="submit" class="button oco-btn-primary" value="<?php p($l->t('Add')); ?>">
	</form>
</div>
