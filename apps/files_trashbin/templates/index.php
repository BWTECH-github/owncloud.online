<?php /** @var $l \OCP\IL10N */ ?>
<?php
/*
 * Die Löschfrist in Tagen - oder 0, wenn es keine feste gibt.
 *
 * Gefragt wird die Klasse, die 'trashbin_retention_obligation' auswertet
 * (lib/Expiration.php). Sie ist der einzige Ort in der App, der die
 * Schreibweisen 'auto', 'disabled' und "min, max" auseinanderhält; eine
 * zweite Auswertung hier wäre eine Kopie, die beim nächsten Randfall
 * auseinanderläuft.
 *
 * Sie gibt die Frist nur als Zeitpunkt heraus ("älter als dieser Stempel wird
 * gelöscht"), gerechnet aus derselben Uhr - der Abstand zu jetzt ist also
 * wieder genau die Frist. \round() fängt die Sekunde ab, die zwischen beiden
 * Uhrenabfragen vergehen kann.
 *
 * 0 heißt: keine Frist, keine Spalte. Weder im Kopf noch in den Zeilen - eine
 * Spalte, die in jeder Zeile leer bliebe, gehört nicht in die Tabelle.
 */
$ocoRetentionCutoff = (new \OCA\Files_Trashbin\AppInfo\Application())->getContainer()
	->query('Expiration')->getMaxAgeAsTimestamp();
$ocoRetentionDays = $ocoRetentionCutoff === false ? 0 : (int)\round((\time() - $ocoRetentionCutoff) / 86400);
?>
<div id="controls">
	<div id="file_action_panel"></div>
</div>

<div id="emptycontent" class="hidden">
	<div class="icon-delete"></div>
	<h2><?php p($l->t('No deleted files')); ?></h2>
	<p><?php p($l->t('You will be able to recover deleted files from here')); ?></p>
</div>

<input type="hidden" name="dir" value="" id="dir">

<div class="nofilterresults hidden">
	<div class="icon-search"></div>
	<h2><?php p($l->t('No entries found in this folder')); ?></h2>
	<p></p>
</div>

<table id="filestable">
	<thead>
		<tr>
			<th id="headerName" scope="col" class="hidden column-name">
				<div id="headerName-container">
					<input type="checkbox" id="select_all_trash" class="select-all checkbox"/>
					<label for="select_all_trash">
						<span class="hidden-visually"><?php p($l->t('Select all'))?></span>
					</label>
					<?php /* Sortierkopf und Sammelaktionen waren Anker ohne href:
							 nicht fokussierbar und damit per Tastatur nicht zu
							 erreichen. Als <button> bringen sie Rolle, Fokus und
							 Tastendruck mit - so, wie apps/files es laengst macht.
							 Die Klassen bleiben, die Skripte haengen daran. */ ?>
					<button type="button" class="name sort columntitle" data-sort="name"><span><?php p($l->t('Name')); ?></span><span class="sort-indicator"></span></button>
					<span id="selectedActionsList" class='selectedActions'>
						<button type="button" class="undelete">
							<span class="icon icon-history"></span>
							<span><?php p($l->t('Restore'))?></span>
						</button>
						<button type="button" class="undelete mobile button" aria-label="<?php p($l->t('Restore'))?>">
							<span class="icon icon-history"></span>
						</button>
						<button type="button" class="delete-selected mobile button" aria-label="<?php p($l->t('Delete'))?>">
							<span class="icon icon-delete"></span>
						</button>
					</span>
				</div>
			</th>
			<?php /* Die beiden Zusatzspalten des Entwurfs stehen HIER und nicht
					 im Skript: Kopf und Zellen müssen im selben Augenblick da
					 sein. Angebaut hat sie früher ein Beobachter in
					 core/js/owncloud-online-screens.js, und bis er zuschlug -
					 gemessen 56 ms bei jedem Aufruf - hatte der Kopf vier
					 Spalten und die Zeile zwei: die Löschzeit stand 375 px
					 neben ihrer Überschrift. Der Kopf kommt jetzt vom Server,
					 die Zellen baut die Zeile selbst (js/filelist.js,
					 _createRow).

					 'hidden' wie bei den Nachbarn: solange der Papierkorb leer
					 ist, zeigt die Ansicht keinen Tabellenkopf
					 (js/filelist.js, updateEmptyContent). */ ?>
			<th class="hidden oco-col-origin" scope="col"><?php p($l->t('Original location')); ?></th>
			<?php if ($ocoRetentionDays > 0) : ?>
			<?php /* Die Frist steht am Kopf und nicht ein zweites Mal im
					 Skript: dieselbe Zahl, die über das Dasein der Spalte
					 entscheidet, rechnet auch die Zellen aus - so können Kopf
					 und Zeile nicht verschiedener Meinung sein. */ ?>
			<th class="hidden oco-col-left" scope="col" data-retention="<?php p($ocoRetentionDays); ?>"><?php p($l->t('Deleted in')); ?></th>
			<?php endif; ?>
			<th id="headerDate" scope="col" class="hidden column-mtime">
				<button type="button" class="columntitle" data-sort="mtime"><span><?php p($l->t('Deleted')); ?></span><span class="sort-indicator"></span></button>
				<span class="selectedActions">
					<button type="button" class="delete-selected">
						<span class="icon icon-delete"></span>
						<span><?php p($l->t('Delete'))?></span>
					</button>
				</span>
			</th>
		</tr>
	</thead>
	<tbody id="fileList">
	</tbody>
	<tfoot>
	</tfoot>
</table>
