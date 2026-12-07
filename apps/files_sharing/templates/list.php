<?php /** @var $l \OCP\IL10N */ ?>

<div id="emptycontent" class="hidden"></div>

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
					<button type="button" class="name sort columntitle" data-sort="name"><span><?php p($l->t('Name')); ?></span><span class="sort-indicator"></span></button>
				</div>
			</th>
			<th id="headerShareOwner" scope="col" class="hidden column-shareowner">
				<?php /* Kein Knopf: nach dem Freigebenden wird nicht sortiert (kein
						 data-sort, kein Sortier-Indikator) - dieselbe Begründung wie
						 beim Ablaufdatum weiter unten. */ ?>
				<span class="columntitle"><span><?php p(\trim($l->t('Shared by'))); ?></span></span>
			</th>
			<th id="headerState" scope="col" class="hidden column-sharestate">
				<button type="button" class="columntitle" data-sort="sharestate"><span><?php p($l->t('State')); ?></span><span class="sort-indicator"></span></button>
			</th>
			<th id="headerDate" scope="col" class="hidden column-mtime">
				<button type="button" class="columntitle" data-sort="mtime"><span><?php p($l->t('Share time')); ?></span><span class="sort-indicator"></span></button>
			</th>
			<th id="headerExpiration" scope="col" class="hidden column-expiration">
				<?php /* Kein Button: nach dieser Spalte wird nicht sortiert (kein data-sort,
						 kein Sortier-Indikator). Ein fokussierbares Bedienelement ohne
						 Funktion waere fuer Tastatur und Sprachausgabe eine Sackgasse. */ ?>
				<span class="columntitle"><span><?php p($l->t('Expiration date')); ?></span></span>
			</th>
		</tr>
	</thead>
	<tbody id="fileList">
	</tbody>
	<tfoot>
	</tfoot>
</table>
