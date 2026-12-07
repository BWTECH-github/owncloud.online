<div id="emptycontent" class="hidden">
	<div class="icon-starred"></div>
	<h2><?php p($l->t('No favorites')); ?></h2>
	<p><?php p($l->t('Files and folders you mark as favorite will show up here')); ?></p>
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
					<button type="button" class="name sort columntitle" data-sort="name"><span><?php p($l->t('Name')); ?></span><span class="sort-indicator"></span></button>
				</div>
			</th>
			<th id="headerSize" scope="col" class="hidden column-size">
				<button type="button" class="size sort columntitle" data-sort="size"><span><?php p($l->t('Size')); ?></span><span class="sort-indicator"></span></button>
			</th>
			<th id="headerDate" scope="col" class="hidden column-mtime">
				<button type="button" class="columntitle" data-sort="mtime"><span><?php p($l->t('Modified')); ?></span><span class="sort-indicator"></span></button>
					<span class="selectedActions"><button type="button" class="delete-selected">
						<span class="icon icon-delete"></span>
						<span><?php p($l->t('Delete'))?></span>
					</button></span>
			</th>
		</tr>
	</thead>
	<tbody id="fileList">
	</tbody>
	<tfoot>
	</tfoot>
</table>

